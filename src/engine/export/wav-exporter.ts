import {
  AUDIO_CONFIG,
  INSTRUMENT_CATALOG,
  LOCAL_SAMPLE_PACKS,
  PIANO_TONE_PROFILE_EQ,
  REVERB_PRESETS,
  type InstrumentId,
  type PianoToneProfile,
  type ReverbPresetId,
} from '../../config/audio';
import {
  computePitchPlaybackRate,
  computeVelocityGainAndCutoff,
  decodeAudioBufferCompat,
  findNearestSampleMidi,
} from '../audio/local-sampler';
import { schedulePercussionHit } from '../audio/percussion-kit';
import {
  computePianoReleaseSpec,
  computePlayerStereoPan,
  resolveVelocityLayerMix,
  type VelocityLayerId,
} from '../audio/piano-acoustics';
import { createSoftClipperCurve } from '../audio/instrument-engine';
import { generateImpulseResponseData } from '../audio/reverb';
import { midiToFrequency } from '../audio/synth';
import { safeFetchArrayBuffer } from '../net/safe-fetch';
import type { RecordingEvent, RecordingSession } from '../types';
import { encodePcmToWav } from './wav-encoder';

/** 单条录音离线渲染最长上限（10 分钟，防移动端内存溢出） */
export const MAX_EXPORT_DURATION_MS = 10 * 60 * 1000;

export interface AudioExportOptions {
  sampleRate?: number;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}

export interface ResolvedRenderNote {
  midi: number;
  velocity: number;
  instrument: InstrumentId;
  startSec: number;
  releaseSec: number;
  gainScale: number;
  trackId: number;
  voiceRole?: 'primary' | 'layer' | 'split-left';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }
}

function getInstrumentGainScale(id: InstrumentId): number {
  return INSTRUMENT_CATALOG.find((c) => c.id === id)?.defaultGainScale ?? 0.9;
}

function supportsSustain(id: InstrumentId): boolean {
  return LOCAL_SAMPLE_PACKS[id]?.supportsSustain ?? true;
}

/**
 * 结合 CC64 延音踏板状态机，将原始录音事件解析为精确起止时间的可调度音符列表
 */
export function resolveRecordingNotesWithPedal(
  session: RecordingSession,
  maxDurationMs = MAX_EXPORT_DURATION_MS
): { notes: ResolvedRenderNote[]; clampedDurationSec: number } {
  const defaultInstrument: InstrumentId =
    session.instrumentMeta?.primaryInstrument ?? 'grand_piano';
  const rawDurationMs = Math.max(
    400,
    Math.min(maxDurationMs, session.durationMs || 0)
  );
  const clampedDurationSec = rawDurationMs / 1000;

  const sorted = (session.events || [])
    .filter((ev) => (ev.offsetMs || 0) <= maxDurationMs)
    .map((ev, idx) => ({ ev, idx }))
    .sort((a, b) => {
      const dt = (a.ev.offsetMs || 0) - (b.ev.offsetMs || 0);
      if (dt !== 0) return dt;
      const rank = (t: RecordingEvent['type']) => (t === 'noteOff' ? 0 : t === 'cc' ? 1 : 2);
      const rt = rank(a.ev.type) - rank(b.ev.type);
      return rt !== 0 ? rt : a.idx - b.idx;
    });

  interface ActiveEntry {
    midi: number;
    velocity: number;
    instrument: InstrumentId;
    startSec: number;
    gainScale: number;
    trackId: number;
    voiceRole?: 'primary' | 'layer' | 'split-left';
    held: boolean;
    sustained: boolean;
  }

  const notes: ResolvedRenderNote[] = [];
  // Track pedal & active notes per trackId (default 1)
  const pedalDownByTrack = new Map<number, boolean>();
  const activeByKey = new Map<string, ActiveEntry[]>();

  const releaseEntry = (entry: ActiveEntry, atSec: number) => {
    const safeRelease = Math.max(entry.startSec + 0.04, Math.min(clampedDurationSec, atSec));
    notes.push({
      midi: entry.midi,
      velocity: entry.velocity,
      instrument: entry.instrument,
      startSec: entry.startSec,
      releaseSec: safeRelease,
      gainScale: entry.gainScale,
      trackId: entry.trackId,
      voiceRole: entry.voiceRole,
    });
  };

  for (const { ev } of sorted) {
    const tSec = Math.max(0, Math.min(clampedDurationSec, (ev.offsetMs || 0) / 1000));
    const trackId = ev.trackId ?? 1;
    const instrument = ev.instrument ?? defaultInstrument;

    if (ev.type === 'cc' && ev.controller === 64) {
      const isDown = (ev.value ?? 0) >= 64;
      const wasDown = pedalDownByTrack.get(trackId) ?? false;
      pedalDownByTrack.set(trackId, isDown);

      if (wasDown && !isDown) {
        const prefix = `${trackId}:`;
        for (const [key, list] of activeByKey.entries()) {
          if (!key.startsWith(prefix)) continue;
          const remaining: ActiveEntry[] = [];
          for (const item of list) {
            if (item.sustained && !item.held) {
              releaseEntry(item, tSec);
            } else {
              remaining.push(item);
            }
          }
          if (remaining.length > 0) {
            activeByKey.set(key, remaining);
          } else {
            activeByKey.delete(key);
          }
        }
      }
      continue;
    }

    if (ev.type === 'noteOn' && typeof ev.midi === 'number') {
      const midi = Math.max(21, Math.min(108, Math.round(ev.midi)));
      const velocity = Math.max(0, Math.min(127, Math.round(ev.velocity ?? 84)));
      const roleKey = ev.voiceRole ?? 'primary';
      const evGainScale =
        typeof ev.gainScale === 'number' && Number.isFinite(ev.gainScale) && ev.gainScale > 0
          ? ev.gainScale
          : 1;
      const key = `${trackId}:${instrument}:${roleKey}:${midi}`;

      if (velocity === 0) {
        // Treat velocity-0 noteOn as noteOff
        const list = activeByKey.get(key);
        if (list && list.length > 0) {
          const pedalDown = (pedalDownByTrack.get(trackId) ?? false) && supportsSustain(instrument);
          const target = list.find((item) => item.held);
          if (target) {
            target.held = false;
            if (pedalDown) {
              target.sustained = true;
            } else {
              releaseEntry(target, tSec);
              const idx = list.indexOf(target);
              if (idx >= 0) list.splice(idx, 1);
            }
          }
          if (list.length === 0) activeByKey.delete(key);
        }
        continue;
      }

      // Same note re-strike: close any previously sustained instance of same key
      const existing = activeByKey.get(key);
      if (existing && existing.length > 0) {
        const kept: ActiveEntry[] = [];
        for (const item of existing) {
          if (item.sustained && !item.held) {
            releaseEntry(item, tSec);
          } else {
            kept.push(item);
          }
        }
        if (kept.length > 0) activeByKey.set(key, kept);
        else activeByKey.delete(key);
      }

      const entry: ActiveEntry = {
        midi,
        velocity,
        instrument,
        startSec: tSec,
        gainScale: evGainScale,
        trackId,
        voiceRole: ev.voiceRole,
        held: true,
        sustained: false,
      };
      const bucket = activeByKey.get(key);
      if (bucket) bucket.push(entry);
      else activeByKey.set(key, [entry]);
      continue;
    }

    if (ev.type === 'noteOff' && typeof ev.midi === 'number') {
      const midi = Math.max(21, Math.min(108, Math.round(ev.midi)));
      const roleKey = ev.voiceRole ?? 'primary';
      const key = `${trackId}:${instrument}:${roleKey}:${midi}`;
      const list = activeByKey.get(key);
      if (list && list.length > 0) {
        const pedalDown = (pedalDownByTrack.get(trackId) ?? false) && supportsSustain(instrument);
        const target = list.find((item) => item.held);
        if (target) {
          target.held = false;
          if (pedalDown) {
            target.sustained = true;
          } else {
            releaseEntry(target, tSec);
            const idx = list.indexOf(target);
            if (idx >= 0) list.splice(idx, 1);
          }
        }
        if (list.length === 0) activeByKey.delete(key);
      }
    }
  }

  // Close all remaining held / sustained notes at recording end
  for (const list of activeByKey.values()) {
    for (const item of list) {
      releaseEntry(item, clampedDurationSec);
    }
  }

  const maxNoteEnd = notes.reduce((acc, n) => Math.max(acc, n.releaseSec), clampedDurationSec);
  return {
    notes,
    clampedDurationSec: Math.min(maxDurationMs / 1000, Math.max(clampedDurationSec, maxNoteEnd)),
  };
}

function createOfflineNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.max(1, Math.round(ctx.sampleRate * 0.45));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let state = 0x51a97f31;
  for (let i = 0; i < length; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    data[i] = (state / 0xffffffff) * 2 - 1;
  }
  return buffer;
}

/**
 * 离线物理谐波 / 打击乐合音兜底（用于 percussion 或任一采样加载失败场景）
 */
function scheduleOfflineFallbackVoice(
  ctx: OfflineAudioContext,
  destination: AudioNode,
  note: ResolvedRenderNote,
  noiseBuffer: AudioBuffer
): void {
  const gainScale = getInstrumentGainScale(note.instrument) * note.gainScale;
  const { gain: velGain, cutoffHz } = computeVelocityGainAndCutoff(note.velocity, gainScale, false);

  if (note.instrument === 'percussion') {
    schedulePercussionHit(
      ctx,
      destination,
      note.midi,
      note.velocity,
      note.startSec,
      gainScale,
      noiseBuffer
    );
    return;
  }

  const freq = midiToFrequency(note.midi);
  const start = note.startSec;
  const relSpec = computePianoReleaseSpec(note.midi, note.instrument === 'grand_piano');
  const releaseDur = relSpec.undamped ? 0.85 : Math.max(0.18, relSpec.releaseSec);
  const stopAt = Math.min(ctx.length / ctx.sampleRate - 0.02, note.releaseSec + releaseDur);
  if (stopAt <= start + 0.01) return;

  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(12000, cutoffHz), start);

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();

  if (note.instrument === 'strings') {
    osc1.type = 'triangle';
    osc1.detune.value = -6;
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq, start);
    osc2.detune.value = 6;
  } else if (note.instrument === 'organ') {
    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, start);
  } else if (note.instrument === 'celesta') {
    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 4, start);
  } else if (note.instrument === 'electric_piano') {
    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, start);
  } else {
    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, start);
  }
  osc1.frequency.setValueAtTime(freq, start);

  const subGain = ctx.createGain();
  subGain.gain.value = note.instrument === 'celesta' ? 0.22 : 0.34;

  const rawAttack = note.instrument === 'strings' ? 0.065 : 0.006;
  const attack = Math.min(rawAttack, Math.max(0.004, (note.releaseSec - start) * 0.45));
  const peakAmp = Math.max(0.03, Math.min(0.45, velGain * 0.42));
  const sustainAmp =
    note.instrument === 'strings' || note.instrument === 'organ'
      ? peakAmp * 0.78
      : peakAmp * 0.48;

  env.gain.setValueAtTime(0.0001, start);
  env.gain.linearRampToValueAtTime(peakAmp, start + attack);
  const decayEnd = Math.min(note.releaseSec, start + attack + 0.45);
  if (decayEnd > start + attack + 0.001) {
    env.gain.exponentialRampToValueAtTime(
      Math.max(0.0005, sustainAmp),
      decayEnd
    );
  }
  env.gain.setValueAtTime(
    Math.max(0.0005, sustainAmp),
    Math.max(note.releaseSec, start + attack)
  );
  env.gain.exponentialRampToValueAtTime(0.0001, stopAt);

  osc1.connect(filter);
  osc2.connect(subGain);
  subGain.connect(filter);
  filter.connect(env);

  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(computePlayerStereoPan(note.midi), start);
    env.connect(panner);
    panner.connect(destination);
  } else {
    env.connect(destination);
  }

  osc1.start(start);
  osc2.start(start);
  osc1.stop(stopAt + 0.02);
  osc2.stop(stopAt + 0.02);
}

/**
 * 基于 OfflineAudioContext 离线高保真渲染单条录音为立体声 AudioBuffer
 * - 可被 WAV 导出与瀑布流视频导出直接复用
 * - 还原本地采样、CC64 延音踏板、立体声场、算法卷积混响与防破音母带压限
 */
export async function renderRecordingToAudioBuffer(
  session: RecordingSession,
  options: AudioExportOptions = {}
): Promise<AudioBuffer> {
  const { sampleRate = 44100, signal, onProgress } = options;
  throwIfAborted(signal);

  const OfflineCtx =
    typeof OfflineAudioContext !== 'undefined'
      ? OfflineAudioContext
      : (globalThis as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
          .webkitOfflineAudioContext;

  if (!OfflineCtx) {
    throw new Error('OfflineAudioContext is not supported in this browser');
  }

  const { notes, clampedDurationSec } = resolveRecordingNotesWithPedal(session);
  const reverbPreset: ReverbPresetId = session.instrumentMeta?.reverbPreset ?? 'studio';
  const presetSpec = REVERB_PRESETS.find((r) => r.id === reverbPreset);
  const tailSec = Math.max(2.4, (presetSpec?.durationSec ?? 1.2) + 0.9);
  const totalSec = Math.max(1.2, clampedDurationSec + tailSec);
  const totalFrames = Math.ceil(totalSec * sampleRate);

  const offlineCtx = new OfflineCtx(2, totalFrames, sampleRate);
  onProgress?.(5);

  // 1. Collect exact minimal local sample points (supporting multi-velocity layers for grand piano)
  const sampleTasks: Array<{
    instrument: InstrumentId;
    layer: VelocityLayerId | 'base';
    midi: number;
    url: string;
  }> = [];
  const taskKeys = new Set<string>();
  const baseUrl = AUDIO_CONFIG.samplesBaseUrl.endsWith('/')
    ? AUDIO_CONFIG.samplesBaseUrl
    : `${AUDIO_CONFIG.samplesBaseUrl}/`;

  const enqueueTask = (
    instrument: InstrumentId,
    layer: VelocityLayerId | 'base',
    midi: number,
    url: string
  ) => {
    const key = `${instrument}:${layer}:${midi}`;
    if (taskKeys.has(key)) return;
    taskKeys.add(key);
    sampleTasks.push({ instrument, layer, midi, url });
  };

  for (const note of notes) {
    const pack = LOCAL_SAMPLE_PACKS[note.instrument];
    if (!pack || pack.mode !== 'pitched') continue;

    if (pack.velocityLayers && pack.velocityLayers.length > 0) {
      const layerIds = pack.velocityLayers.map((l) => l.id);
      const mix = resolveVelocityLayerMix(note.velocity, layerIds);
      for (const item of mix) {
        const layerSpec = pack.velocityLayers.find((l) => l.id === item.layer);
        if (!layerSpec) continue;
        const availMidis = Object.keys(layerSpec.notes)
          .map(Number)
          .sort((a, b) => a - b);
        const nearest = findNearestSampleMidi(note.midi, availMidis);
        if (nearest === null) continue;
        const file = layerSpec.notes[nearest];
        if (!file) continue;
        const prefix = layerSpec.subDir ? `${layerSpec.subDir}/` : '';
        enqueueTask(note.instrument, item.layer, nearest, `${baseUrl}${pack.id}/${prefix}${file}`);
      }
      continue;
    }

    if (!pack.notes) continue;
    const availMidis = Object.keys(pack.notes)
      .map(Number)
      .sort((a, b) => a - b);
    const nearest = findNearestSampleMidi(note.midi, availMidis);
    if (nearest === null) continue;
    const file = pack.notes[nearest];
    if (!file) continue;
    enqueueTask(note.instrument, 'base', nearest, `${baseUrl}${pack.id}/${file}`);
  }

  // 2. Fetch & decode needed samples concurrently (concurrency = 4)
  const decodedSamples = new Map<string, AudioBuffer>();
  const availableByInstrumentLayer = new Map<string, number[]>();
  const availableLayersByInstrument = new Map<InstrumentId, VelocityLayerId[]>();
  let completedTasks = 0;
  let cursor = 0;

  const worker = async () => {
    while (cursor < sampleTasks.length) {
      throwIfAborted(signal);
      const task = sampleTasks[cursor++];
      try {
        const arr = await safeFetchArrayBuffer(task.url, {
          timeoutMs: AUDIO_CONFIG.loadTimeoutMs,
          signal,
        });
        throwIfAborted(signal);
        const buf = await decodeAudioBufferCompat(
          offlineCtx as unknown as AudioContext,
          arr
        );
        decodedSamples.set(`${task.instrument}:${task.layer}:${task.midi}`, buf);
        const mapKey = `${task.instrument}:${task.layer}`;
        const list = availableByInstrumentLayer.get(mapKey) ?? [];
        list.push(task.midi);
        availableByInstrumentLayer.set(mapKey, list);
        if (task.layer !== 'base') {
          const layers = availableLayersByInstrument.get(task.instrument) ?? [];
          if (!layers.includes(task.layer)) {
            layers.push(task.layer);
            availableLayersByInstrument.set(task.instrument, layers);
          }
        }
      } catch {
        if (signal?.aborted) {
          throw new DOMException('Export cancelled', 'AbortError');
        }
        // Seamless fallback to offline synth if a sample is unavailable
      } finally {
        completedTasks += 1;
        const pct = 5 + Math.round((completedTasks / Math.max(1, sampleTasks.length)) * 50);
        onProgress?.(pct);
      }
    }
  };

  if (sampleTasks.length > 0) {
    const workerCount = Math.min(4, sampleTasks.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  } else {
    onProgress?.(55);
  }
  throwIfAborted(signal);

  for (const list of availableByInstrumentLayer.values()) {
    list.sort((a, b) => a - b);
  }

  // 3. Build offline audio bus matching real-time v1.2.0 DSP:
  //    Mix -> Sub HPF (36Hz) -> LowShelf (165Hz) -> MudCut (230Hz) -> MidPeak (2800Hz) -> HighShelf (7500Hz)
  //    -> Parallel Dry/Wet Real-IR (fallback Algo-IR) Reverb -> Loose Compressor (-4dB/1.8:1) -> SoftClipper (0.94) -> Destination
  const busInput = offlineCtx.createGain();
  busInput.gain.value = 0.92;

  const toneProfile: PianoToneProfile = session.instrumentMeta?.toneProfile ?? 'balanced';
  const eqSpec = PIANO_TONE_PROFILE_EQ[toneProfile] ?? PIANO_TONE_PROFILE_EQ.balanced;
  const rawEqOffset = session.instrumentMeta?.customEqOffset;
  const clampDb = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(-6, Math.min(6, v)) : 0;
  const eqLowOffset = clampDb(rawEqOffset?.lowDb);
  const eqMidOffset = clampDb(rawEqOffset?.midDb);
  const eqHighOffset = clampDb(rawEqOffset?.highDb);

  const subHighpass = offlineCtx.createBiquadFilter();
  subHighpass.type = 'highpass';
  subHighpass.frequency.setValueAtTime(36, 0);
  subHighpass.Q.setValueAtTime(0.7, 0);

  const toneLowShelf = offlineCtx.createBiquadFilter();
  toneLowShelf.type = 'lowshelf';
  toneLowShelf.frequency.setValueAtTime(165, 0);
  toneLowShelf.gain.setValueAtTime(eqSpec.lowShelfDb + eqLowOffset, 0);

  const toneMudCut = offlineCtx.createBiquadFilter();
  toneMudCut.type = 'peaking';
  toneMudCut.frequency.setValueAtTime(230, 0);
  toneMudCut.Q.setValueAtTime(1.6, 0);
  toneMudCut.gain.setValueAtTime(eqSpec.mudCutDb, 0);

  const toneMidPeak = offlineCtx.createBiquadFilter();
  toneMidPeak.type = 'peaking';
  toneMidPeak.frequency.setValueAtTime(2800, 0);
  toneMidPeak.Q.setValueAtTime(1.1, 0);
  toneMidPeak.gain.setValueAtTime(eqSpec.midPeakDb + eqMidOffset, 0);

  const toneHighShelf = offlineCtx.createBiquadFilter();
  toneHighShelf.type = 'highshelf';
  toneHighShelf.frequency.setValueAtTime(7500, 0);
  toneHighShelf.gain.setValueAtTime(eqSpec.highShelfDb + eqHighOffset, 0);

  busInput.connect(subHighpass);
  subHighpass.connect(toneLowShelf);
  toneLowShelf.connect(toneMudCut);
  toneMudCut.connect(toneMidPeak);
  toneMidPeak.connect(toneHighShelf);

  const compressor = offlineCtx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-4, 0);
  compressor.knee.setValueAtTime(18, 0);
  compressor.ratio.setValueAtTime(1.8, 0);
  compressor.attack.setValueAtTime(0.015, 0);
  compressor.release.setValueAtTime(0.22, 0);

  if (typeof offlineCtx.createWaveShaper === 'function') {
    const softClipper = offlineCtx.createWaveShaper();
    softClipper.curve = createSoftClipperCurve();
    softClipper.oversample = '2x';
    compressor.connect(softClipper);
    softClipper.connect(offlineCtx.destination);
  } else {
    compressor.connect(offlineCtx.destination);
  }

  const reverbWet = Math.max(
    0,
    Math.min(0.8, session.instrumentMeta?.reverbWet ?? (reverbPreset === 'dry' ? 0 : 0.18))
  );

  const dryGain = offlineCtx.createGain();
  const isDry = reverbPreset === 'dry' || reverbWet <= 0.005;
  dryGain.gain.setValueAtTime(isDry ? 1 : 1 - reverbWet * 0.28, 0);
  toneHighShelf.connect(dryGain);
  dryGain.connect(compressor);

  if (!isDry) {
    let irBuf: AudioBuffer | null = null;
    try {
      const irArr = await safeFetchArrayBuffer(`${baseUrl}ir/${reverbPreset}.mp3`, {
        timeoutMs: 8000,
        signal,
      });
      throwIfAborted(signal);
      irBuf = await decodeAudioBufferCompat(offlineCtx as unknown as AudioContext, irArr);
    } catch {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      // Seamless fallback to algorithmic IR if real hall IR is unavailable
    }

    if (!irBuf) {
      const irData = generateImpulseResponseData(sampleRate, reverbPreset);
      if (irData) {
        irBuf = offlineCtx.createBuffer(2, irData.left.length, irData.sampleRate);
        irBuf.copyToChannel(irData.left, 0);
        irBuf.copyToChannel(irData.right, 1);
      }
    }

    if (irBuf) {
      const convolver = offlineCtx.createConvolver();
      convolver.buffer = irBuf;

      const hpf = offlineCtx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.setValueAtTime(280, 0);
      hpf.Q.value = 0.7;

      const lpf = offlineCtx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(6200, 0);
      lpf.Q.value = 0.6;

      const wetGain = offlineCtx.createGain();
      wetGain.gain.setValueAtTime(reverbWet * 0.92, 0);

      toneHighShelf.connect(convolver);
      convolver.connect(hpf);
      hpf.connect(lpf);
      lpf.connect(wetGain);
      wetGain.connect(compressor);
    }
  }

  // 4. Schedule all resolved notes (supporting equal-power multi-velocity mix & studio mixer channelGains)
  const noiseBuffer = createOfflineNoiseBuffer(offlineCtx);
  const maxAudioEnd = totalSec - 0.02;
  const rawChGains = session.instrumentMeta?.channelGains;
  const clampCh = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1.5, v)) : 1;
  const chGains = rawChGains
    ? {
        primary: clampCh(rawChGains.primary),
        secondary: clampCh(rawChGains.secondary),
        track1: clampCh(rawChGains.track1),
        track2: clampCh(rawChGains.track2),
      }
    : null;

  for (let i = 0; i < notes.length; i++) {
    const rawNote = notes[i];
    const chMul = chGains
      ? (!rawNote.voiceRole || rawNote.voiceRole === 'primary'
          ? chGains.primary
          : chGains.secondary) * (rawNote.trackId === 2 ? chGains.track2 : chGains.track1)
      : 1;
    if (chMul <= 0.0001) continue;
    const note = chMul === 1 ? rawNote : { ...rawNote, gainScale: rawNote.gainScale * chMul };
    const parts: Array<{ buffer: AudioBuffer; playbackRate: number; weight: number }> = [];
    const availLayers = availableLayersByInstrument.get(note.instrument) ?? [];
    let hasMultiVelocity = false;

    if (availLayers.length > 0) {
      hasMultiVelocity = availLayers.length >= 2;
      const mix = resolveVelocityLayerMix(note.velocity, availLayers);
      for (const item of mix) {
        const layerMidis = availableByInstrumentLayer.get(`${note.instrument}:${item.layer}`);
        const nearest = layerMidis ? findNearestSampleMidi(note.midi, layerMidis) : null;
        const buf =
          nearest !== null
            ? decodedSamples.get(`${note.instrument}:${item.layer}:${nearest}`)
            : null;
        if (buf && nearest !== null) {
          parts.push({
            buffer: buf,
            playbackRate: computePitchPlaybackRate(note.midi, nearest),
            weight: item.weight,
          });
        }
      }
    } else {
      const baseMidis = availableByInstrumentLayer.get(`${note.instrument}:base`);
      const nearest = baseMidis ? findNearestSampleMidi(note.midi, baseMidis) : null;
      const buf =
        nearest !== null ? decodedSamples.get(`${note.instrument}:base:${nearest}`) : null;
      if (buf && nearest !== null) {
        parts.push({
          buffer: buf,
          playbackRate: computePitchPlaybackRate(note.midi, nearest),
          weight: 1,
        });
      }
    }

    if (parts.length === 0) {
      scheduleOfflineFallbackVoice(offlineCtx, busInput, note, noiseBuffer);
      continue;
    }

    const gainScale = getInstrumentGainScale(note.instrument) * note.gainScale;
    const { gain: velGain, cutoffHz } = computeVelocityGainAndCutoff(
      note.velocity,
      gainScale,
      hasMultiVelocity,
      note.midi
    );
    const relSpec = computePianoReleaseSpec(note.midi, note.instrument === 'grand_piano');

    for (const part of parts) {
      const src = offlineCtx.createBufferSource();
      src.buffer = part.buffer;
      src.playbackRate.setValueAtTime(part.playbackRate, note.startSec);

      const filter = offlineCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoffHz, note.startSec);
      filter.Q.setValueAtTime(0.52, note.startSec);

      const partGain = Math.max(0.005, velGain * part.weight);
      const env = offlineCtx.createGain();
      env.gain.setValueAtTime(0.0001, note.startSec);
      env.gain.linearRampToValueAtTime(partGain, note.startSec + 0.0004);

      const naturalEnd = note.startSec + part.buffer.duration / Math.max(0.1, part.playbackRate);

      if (relSpec.undamped) {
        const fadeEnd = Math.min(maxAudioEnd, naturalEnd);
        const fadeStart = Math.max(note.releaseSec, fadeEnd - 0.25);
        if (fadeEnd > fadeStart) {
          env.gain.setValueAtTime(partGain, fadeStart);
          env.gain.exponentialRampToValueAtTime(0.0001, fadeEnd);
        }
        src.start(note.startSec);
        src.stop(Math.min(maxAudioEnd, fadeEnd + 0.02));
      } else {
        const releaseDur = Math.max(0.14, relSpec.releaseSec);
        const releaseEnd = Math.min(maxAudioEnd, note.releaseSec + releaseDur);
        env.gain.setValueAtTime(partGain, note.releaseSec);
        env.gain.exponentialRampToValueAtTime(0.0001, Math.max(note.releaseSec + 0.02, releaseEnd));
        src.start(note.startSec);
        src.stop(Math.min(maxAudioEnd, releaseEnd + 0.03));
      }

      src.connect(filter);
      filter.connect(env);

      if (typeof offlineCtx.createStereoPanner === 'function') {
        const panner = offlineCtx.createStereoPanner();
        panner.pan.setValueAtTime(computePlayerStereoPan(note.midi), note.startSec);
        env.connect(panner);
        panner.connect(busInput);
      } else {
        env.connect(busInput);
      }
    }
  }

  onProgress?.(72);
  throwIfAborted(signal);

  const rendered = await offlineCtx.startRendering();
  throwIfAborted(signal);
  onProgress?.(100);
  return rendered;
}

/**
 * 将单条录音离线渲染并封装为标准无损 16-bit 立体声 WAV Blob
 */
export async function exportRecordingToWavBlob(
  session: RecordingSession,
  options: AudioExportOptions = {}
): Promise<Blob> {
  const buffer = await renderRecordingToAudioBuffer(session, options);
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const wavBytes = encodePcmToWav(left, right, buffer.sampleRate);
  const arrayBuf =
    wavBytes.byteOffset === 0 && wavBytes.byteLength === wavBytes.buffer.byteLength
      ? (wavBytes.buffer as ArrayBuffer)
      : wavBytes.slice().buffer;
  return new Blob([arrayBuf], { type: 'audio/wav' });
}

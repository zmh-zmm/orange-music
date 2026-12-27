import type { InstrumentId } from '../../config/audio';
import { safeFetchArrayBuffer } from '../net/safe-fetch';
import {
  MAX_ACTIVE_VOICES,
  computePianoReleaseSpec,
  computePlayerStereoPan,
  pickVoiceIndexToSteal,
  resolveVelocityLayerMix,
  type ActiveVoiceMeta,
  type VelocityLayerId,
} from './piano-acoustics';

export interface VelocityLayerSpec {
  id: VelocityLayerId;
  subDir: string;
  notes: Record<number, string>;
}

export interface LocalSamplePackSpec {
  id: InstrumentId;
  mode: 'pitched' | 'oneshot';
  notes?: Record<number, string>;
  defaultLayer?: VelocityLayerId;
  velocityLayers?: VelocityLayerSpec[];
  releaseSamples?: Record<number, string>;
  pedals?: {
    down: string;
    up?: string;
  };
  slots?: Array<{ name: string; file: string }>;
  supportsSustain: boolean;
}

export interface HdLayerProgressSnapshot {
  hdLayersReady: boolean;
  hdProgress: number;
}

export interface LocalNoteHandle {
  stop: (immediate?: boolean) => void;
  softFadeOut?: (durationSec?: number) => void;
  setSustained?: (sustained: boolean) => void;
  setGainScale?: (gainScale: number) => void;
}

interface LayeredBufferEntry {
  buffers: Map<number, AudioBuffer>;
  sortedMidis: number[];
}

interface VoiceRecord extends ActiveVoiceMeta {
  id: number;
  handle: LocalNoteHandle;
}

/**
 * 在已加载的采样音高列表中查找距离目标 MIDI 最近的采样点
 */
export function findNearestSampleMidi(
  targetMidi: number,
  availableMidis: readonly number[]
): number | null {
  if (availableMidis.length === 0) return null;
  let best = availableMidis[0];
  let bestDiff = Math.abs(best - targetMidi);
  for (let i = 1; i < availableMidis.length; i++) {
    const candidate = availableMidis[i];
    const diff = Math.abs(candidate - targetMidi);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}

/**
 * 精确十二平均律变调播放速率：playbackRate = 2 ^ ((target - nearest) / 12)
 */
export function computePitchPlaybackRate(targetMidi: number, sourceMidi: number): number {
  return Math.pow(2, (targetMidi - sourceMidi) / 12);
}

/**
 * 打击乐全键盘槽位映射（保证 37 键 / 88 键全音域敲击均对应有效鼓件 MP3）
 */
export function resolvePercussionSlotIndex(midi: number, slotCount: number): number {
  if (slotCount <= 0) return 0;
  return (((midi - 36) % slotCount) + slotCount) % slotCount;
}

/**
 * 力度响应曲线：兼顾轻弹温润与强奏颗粒感，并映射低通明亮度截止频率
 * - 多力度真采样就绪（hasMultiVelocity=true）时：
 *   - velocity >= 60 放宽至 16000–20000 Hz（近乎透明直通，保留低音铜弦金属泛音）
 *   - velocity < 50 温和柔化至 4800–12000 Hz
 *   - 低音区（midi < 60）额外给予宽松高频窗口，绝不比中音区更闷
 */
export function computeVelocityGainAndCutoff(
  velocity: number,
  gainScale = 1.0,
  hasMultiVelocity = false,
  midi?: number
): { gain: number; cutoffHz: number } {
  const vel = Math.max(1, Math.min(127, velocity));
  const velNorm = Math.max(0.05, Math.min(1, vel / 127));
  if (hasMultiVelocity) {
    const curved = Math.pow(velNorm, 1.18);
    const gain = Math.max(0.05, Math.min(1.15, curved * 0.94 * gainScale));
    let cutoffHz: number;
    if (vel < 50) {
      const t = Math.max(0, (vel - 1) / 49);
      cutoffHz = 4800 + Math.pow(t, 0.9) * (12000 - 4800);
    } else if (vel < 60) {
      const t = (vel - 50) / 10;
      cutoffHz = 12000 + t * (16000 - 12000);
    } else {
      const t = (vel - 60) / (127 - 60);
      cutoffHz = 16000 + t * (20000 - 16000);
    }
    if (typeof midi === 'number' && midi < 60) {
      const bassOpenBonus = ((60 - Math.max(21, midi)) / 39) * 1800;
      cutoffHz = Math.min(20000, cutoffHz + bassOpenBonus);
    }
    return { gain, cutoffHz: Math.round(Math.min(20000, cutoffHz)) };
  }
  const curved = Math.pow(velNorm, 1.32);
  const gain = Math.max(0.04, Math.min(1.15, curved * 0.92 * gainScale));
  let cutoffHz = 1600 + Math.pow(velNorm, 1.05) * 14400;
  if (typeof midi === 'number' && midi < 60) {
    const bassOpenBonus = ((60 - Math.max(21, midi)) / 39) * 1400;
    cutoffHz = Math.min(18500, cutoffHz + bassOpenBonus);
  }
  return { gain, cutoffHz: Math.round(cutoffHz) };
}

/**
 * 兼容新版 Promise 与早期 Safari 回调式 AudioContext.decodeAudioData
 */
export function decodeAudioBufferCompat(
  ctx: AudioContext,
  arrayBuffer: ArrayBuffer
): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    let settled = false;
    try {
      const maybePromise = ctx.decodeAudioData(
        arrayBuffer,
        (decoded) => {
          if (!settled) {
            settled = true;
            resolve(decoded);
          }
        },
        (err) => {
          if (!settled) {
            settled = true;
            reject(err ?? new Error('Audio decode failed'));
          }
        }
      );
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(
          (decoded) => {
            if (!settled) {
              settled = true;
              resolve(decoded);
            }
          },
          (err) => {
            if (!settled) {
              settled = true;
              reject(err ?? new Error('Audio decode failed'));
            }
          }
        );
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err);
      }
    }
  });
}

/**
 * 纯 TS 同源本地多点分层采样器
 * - 支持 Phase 1 首响优先层秒级就绪 + Phase 2 后台静默补全 3 力度层与踏板采样；
 * - 支持 3 力度层等功率交叉淡变、演奏者立体声场、分音域阻尼释放与高音无制音器余韵、56 复音智能抢占。
 */
export class LocalMultiSampler {
  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;
  private readonly spec: LocalSamplePackSpec;
  private readonly baseUrl: string;
  private readonly onProgress?: (loaded: number, total: number) => void;
  private readonly onHdProgress?: (snap: HdLayerProgressSnapshot) => void;
  private readonly isOutputMuted?: () => boolean;

  private pitchedBuffers = new Map<number, AudioBuffer>();
  private sortedMidis: number[] = [];
  private layeredBuffers = new Map<VelocityLayerId, LayeredBufferEntry>();
  private releaseBuffers = new Map<number, AudioBuffer>();
  private sortedReleaseMidis: number[] = [];
  private pedalBuffers = new Map<'down' | 'up', AudioBuffer>();
  private oneshotBuffers: AudioBuffer[] = [];

  private releaseNoiseGain = 0.55;
  private activeVoices: VoiceRecord[] = [];
  private nextVoiceId = 1;
  private hdSnapshot: HdLayerProgressSnapshot = { hdLayersReady: false, hdProgress: 0 };
  private disposed = false;
  private abortController = new AbortController();

  constructor(
    ctx: AudioContext,
    destination: AudioNode,
    spec: LocalSamplePackSpec,
    baseUrl = '/samples/',
    onProgress?: (loaded: number, total: number) => void,
    onHdProgress?: (snap: HdLayerProgressSnapshot) => void,
    isOutputMuted?: () => boolean
  ) {
    this.ctx = ctx;
    this.destination = destination;
    this.spec = spec;
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.onProgress = onProgress;
    this.onHdProgress = onHdProgress;
    this.isOutputMuted = isOutputMuted;
  }

  setReleaseNoiseGain(gain: number): void {
    this.releaseNoiseGain = Math.max(0, Math.min(1.5, gain));
  }

  getReleaseNoiseGain(): number {
    return this.releaseNoiseGain;
  }

  getReleaseSampleCount(): number {
    return this.releaseBuffers.size;
  }

  getHdProgressSnapshot(): HdLayerProgressSnapshot {
    return { ...this.hdSnapshot };
  }

  private updateHdSnapshot(hdLayersReady: boolean, hdProgress: number): void {
    this.hdSnapshot = {
      hdLayersReady,
      hdProgress: Math.max(0, Math.min(100, Math.round(hdProgress))),
    };
    this.onHdProgress?.({ ...this.hdSnapshot });
  }

  private async fetchAndDecode(url: string): Promise<AudioBuffer | null> {
    if (this.disposed) return null;
    try {
      const arr = await safeFetchArrayBuffer(url, {
        timeoutMs: 12_000,
        signal: this.abortController.signal,
      });
      if (this.disposed) return null;
      return await decodeAudioBufferCompat(this.ctx, arr);
    } catch {
      return null;
    }
  }

  private async loadNoteMap(
    entries: Array<{ midi: number; url: string }>,
    concurrency: number,
    onStep?: (done: number, total: number) => void
  ): Promise<LayeredBufferEntry | null> {
    const buffers = new Map<number, AudioBuffer>();
    let cursor = 0;
    let completed = 0;
    const total = entries.length;

    const worker = async () => {
      while (cursor < entries.length && !this.disposed) {
        const task = entries[cursor++];
        const buf = await this.fetchAndDecode(task.url);
        if (!this.disposed && buf) {
          buffers.set(task.midi, buf);
        }
        completed += 1;
        onStep?.(completed, total);
      }
    };

    const workers = Array.from(
      { length: Math.min(concurrency, Math.max(1, entries.length)) },
      () => worker()
    );
    await Promise.all(workers);

    if (this.disposed || buffers.size === 0) return null;
    const sortedMidis = Array.from(buffers.keys()).sort((a, b) => a - b);
    return { buffers, sortedMidis };
  }

  private async loadLayeredInstrument(): Promise<boolean> {
    const layers = this.spec.velocityLayers ?? [];
    if (layers.length === 0) return false;

    const primaryId = this.spec.defaultLayer ?? 'medium';
    const primaryLayer = layers.find((l) => l.id === primaryId) ?? layers[0];
    const remainingLayers = layers.filter((l) => l.id !== primaryLayer.id);

    const buildEntries = (layer: VelocityLayerSpec) => {
      const prefix = layer.subDir ? `${layer.subDir}/` : '';
      return Object.entries(layer.notes)
        .map(([midiStr, file]) => ({
          midi: Number(midiStr),
          url: `${this.baseUrl}${this.spec.id}/${prefix}${file}`,
        }))
        .filter((item) => Number.isFinite(item.midi) && Boolean(item.url));
    };

    // Phase 1: 优先加载主中音层 (concurrency = 6)，按距 C4 (MIDI 60) 从近到远排序优先解码常用音区
    const phase1Entries = buildEntries(primaryLayer).sort(
      (a, b) => Math.abs(a.midi - 60) - Math.abs(b.midi - 60)
    );
    const primaryEntry = await this.loadNoteMap(phase1Entries, 6, (done, total) => {
      this.onProgress?.(done, total);
    });

    if (this.disposed || !primaryEntry) {
      return false;
    }

    this.layeredBuffers.set(primaryLayer.id, primaryEntry);

    // 若只有一层且无踏板/释键增强，直接结束后台进度，但仅当 3 力度层齐全时才置 hdLayersReady = true
    const hasPedals = Boolean(this.spec.pedals?.down || this.spec.pedals?.up);
    const hasReleases = Boolean(
      this.spec.releaseSamples && Object.keys(this.spec.releaseSamples).length > 0
    );
    if (remainingLayers.length === 0 && !hasPedals && !hasReleases) {
      this.updateHdSnapshot(this.layeredBuffers.size >= 3, 100);
      return true;
    }

    // Phase 2: 后台低并发静默补全 soft / loud、释键声与踏板采样，不抢占实时发声线程
    this.updateHdSnapshot(false, 0);
    void this.loadEnhancementLayersInBackground(remainingLayers, buildEntries);
    return true;
  }

  private async loadEnhancementLayersInBackground(
    remainingLayers: VelocityLayerSpec[],
    buildEntries: (layer: VelocityLayerSpec) => Array<{ midi: number; url: string }>
  ): Promise<void> {
    const pedalTasks: Array<{ kind: 'down' | 'up'; url: string }> = [];
    if (this.spec.pedals?.down) {
      pedalTasks.push({ kind: 'down', url: `${this.baseUrl}${this.spec.id}/${this.spec.pedals.down}` });
    }
    if (this.spec.pedals?.up) {
      pedalTasks.push({ kind: 'up', url: `${this.baseUrl}${this.spec.id}/${this.spec.pedals.up}` });
    }

    const releaseTasks: Array<{ midi: number; url: string }> = [];
    if (this.spec.releaseSamples) {
      for (const [midiStr, file] of Object.entries(this.spec.releaseSamples)) {
        const midi = Number(midiStr);
        if (Number.isFinite(midi) && file) {
          releaseTasks.push({ midi, url: `${this.baseUrl}${this.spec.id}/${file}` });
        }
      }
      releaseTasks.sort((a, b) => Math.abs(a.midi - 60) - Math.abs(b.midi - 60));
    }

    const totalPhase2 =
      remainingLayers.reduce((acc, l) => acc + Object.keys(l.notes).length, 0) +
      pedalTasks.length +
      releaseTasks.length;
    let donePhase2 = 0;

    for (const layer of remainingLayers) {
      if (this.disposed) return;
      const entries = buildEntries(layer).sort(
        (a, b) => Math.abs(a.midi - 60) - Math.abs(b.midi - 60)
      );
      const result = await this.loadNoteMap(entries, 3, () => {
        donePhase2 += 1;
        if (!this.disposed && totalPhase2 > 0) {
          this.updateHdSnapshot(false, Math.min(99, (donePhase2 / totalPhase2) * 100));
        }
      });
      if (!this.disposed && result) {
        // 整层原子挂载，绝不中断正在发声的声部
        this.layeredBuffers.set(layer.id, result);
      }
    }

    for (const pt of pedalTasks) {
      if (this.disposed) return;
      const buf = await this.fetchAndDecode(pt.url);
      if (!this.disposed && buf) {
        this.pedalBuffers.set(pt.kind, buf);
      }
      donePhase2 += 1;
      if (!this.disposed && totalPhase2 > 0) {
        this.updateHdSnapshot(false, Math.min(99, (donePhase2 / totalPhase2) * 100));
      }
    }

    if (releaseTasks.length > 0 && !this.disposed) {
      const releaseEntry = await this.loadNoteMap(releaseTasks, 2, () => {
        donePhase2 += 1;
        if (!this.disposed && totalPhase2 > 0) {
          this.updateHdSnapshot(false, Math.min(99, (donePhase2 / totalPhase2) * 100));
        }
      });
      if (!this.disposed && releaseEntry) {
        this.releaseBuffers = releaseEntry.buffers;
        this.sortedReleaseMidis = releaseEntry.sortedMidis;
      }
    }

    if (!this.disposed) {
      this.updateHdSnapshot(this.layeredBuffers.size >= 3, 100);
    }
  }

  async load(): Promise<boolean> {
    if (this.disposed) return false;

    if (this.spec.mode === 'pitched' && this.spec.velocityLayers?.length) {
      return this.loadLayeredInstrument();
    }

    const tasks: Array<{ key: number; url: string }> = [];
    if (this.spec.mode === 'pitched' && this.spec.notes) {
      for (const [midiStr, file] of Object.entries(this.spec.notes)) {
        const midi = Number(midiStr);
        if (Number.isFinite(midi) && file) {
          tasks.push({ key: midi, url: `${this.baseUrl}${this.spec.id}/${file}` });
        }
      }
    } else if (this.spec.mode === 'oneshot' && this.spec.slots) {
      this.spec.slots.forEach((slot, idx) => {
        tasks.push({ key: idx, url: `${this.baseUrl}${this.spec.id}/${slot.file}` });
      });
    }

    if (tasks.length === 0) return false;

    let completed = 0;
    let decodedCount = 0;
    const total = tasks.length;
    const oneShotArray: Array<AudioBuffer | undefined> = new Array(total);

    const concurrency = 6;
    let cursor = 0;

    const worker = async () => {
      while (cursor < tasks.length && !this.disposed) {
        const task = tasks[cursor++];
        const audioBuf = await this.fetchAndDecode(task.url);
        if (!this.disposed && audioBuf) {
          if (this.spec.mode === 'pitched') {
            this.pitchedBuffers.set(task.key, audioBuf);
          } else {
            oneShotArray[task.key] = audioBuf;
          }
          decodedCount += 1;
        }
        completed += 1;
        this.onProgress?.(completed, total);
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker());
    await Promise.all(workers);

    if (this.disposed || decodedCount === 0) {
      return false;
    }

    if (this.spec.mode === 'pitched') {
      this.sortedMidis = Array.from(this.pitchedBuffers.keys()).sort((a, b) => a - b);
      this.updateHdSnapshot(true, 100);
      return this.sortedMidis.length > 0;
    }

    this.oneshotBuffers = oneShotArray.filter((b): b is AudioBuffer => Boolean(b));
    this.updateHdSnapshot(true, 100);
    return this.oneshotBuffers.length > 0;
  }

  private enforcePolyphonyLimit(): void {
    while (this.activeVoices.length >= MAX_ACTIVE_VOICES) {
      const victimIdx = pickVoiceIndexToSteal(this.activeVoices);
      if (victimIdx === null || victimIdx < 0) break;
      const [victim] = this.activeVoices.splice(victimIdx, 1);
      try {
        if (victim.handle.softFadeOut) {
          victim.handle.softFadeOut(0.045);
        } else {
          victim.handle.stop(true);
        }
      } catch {
        // ignore already stopped voice
      }
    }
  }

  start(opts: { note: number; velocity: number; gainScale?: number }): LocalNoteHandle | null {
    if (this.disposed) return null;

    const triggerParts: Array<{ buffer: AudioBuffer; playbackRate: number; weight: number }> = [];
    const isGrandPiano = this.spec.id === 'grand_piano';
    let hasMultiVelocity = false;

    if (this.spec.mode === 'oneshot') {
      if (this.oneshotBuffers.length === 0) return null;
      const slotIdx = resolvePercussionSlotIndex(opts.note, this.oneshotBuffers.length);
      const buffer = this.oneshotBuffers[slotIdx];
      if (!buffer) return null;
      triggerParts.push({ buffer, playbackRate: 1.0, weight: 1.0 });
    } else if (this.layeredBuffers.size > 0) {
      const availableLayers = Array.from(this.layeredBuffers.keys());
      hasMultiVelocity = availableLayers.length >= 2;
      const mix = resolveVelocityLayerMix(opts.velocity, availableLayers);
      for (const item of mix) {
        const entry = this.layeredBuffers.get(item.layer);
        if (!entry) continue;
        const nearestMidi = findNearestSampleMidi(opts.note, entry.sortedMidis);
        if (nearestMidi === null) continue;
        const buf = entry.buffers.get(nearestMidi);
        if (!buf) continue;
        triggerParts.push({
          buffer: buf,
          playbackRate: computePitchPlaybackRate(opts.note, nearestMidi),
          weight: item.weight,
        });
      }
    } else {
      const nearestMidi = findNearestSampleMidi(opts.note, this.sortedMidis);
      if (nearestMidi === null) return null;
      const buffer = this.pitchedBuffers.get(nearestMidi);
      if (!buffer) return null;
      triggerParts.push({
        buffer,
        playbackRate: computePitchPlaybackRate(opts.note, nearestMidi),
        weight: 1.0,
      });
    }

    if (triggerParts.length === 0) return null;

    this.enforcePolyphonyLimit();

    const now = this.ctx.currentTime;
    const { gain, cutoffHz } = computeVelocityGainAndCutoff(
      opts.velocity,
      opts.gainScale ?? 1.0,
      hasMultiVelocity,
      opts.note
    );
    const releaseSpec = computePianoReleaseSpec(opts.note, isGrandPiano);
    const panValue = isGrandPiano ? computePlayerStereoPan(opts.note) : 0;

    const voiceId = this.nextVoiceId++;
    const subNodes: Array<{
      src: AudioBufferSourceNode;
      filter: BiquadFilterNode;
      panner: StereoPannerNode | null;
      voiceGain: GainNode;
    }> = [];

    let stopped = false;
    let remainingEnded = triggerParts.length;

    const removeVoiceRecord = () => {
      const idx = this.activeVoices.findIndex((v) => v.id === voiceId);
      if (idx >= 0) {
        this.activeVoices.splice(idx, 1);
      }
    };

    const cleanupNodes = () => {
      removeVoiceRecord();
      for (const node of subNodes) {
        try {
          node.src.disconnect();
          node.filter.disconnect();
          node.panner?.disconnect();
          node.voiceGain.disconnect();
        } catch {
          // ignore already disconnected nodes
        }
      }
    };

    for (const part of triggerParts) {
      const src = this.ctx.createBufferSource();
      src.buffer = part.buffer;
      src.playbackRate.setValueAtTime(part.playbackRate, now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoffHz, now);
      filter.Q.value = 0.52;

      let panner: StereoPannerNode | null = null;
      if (isGrandPiano && typeof this.ctx.createStereoPanner === 'function') {
        panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(panValue, now);
      }

      const voiceGain = this.ctx.createGain();
      const targetPartGain = Math.max(0.01, gain * part.weight);
      voiceGain.gain.setValueAtTime(0.0005, now);
      // 0.4ms 极短淡入防零点爆音，同时完整保留低音琴槌敲弦瞬态颗粒感
      voiceGain.gain.linearRampToValueAtTime(targetPartGain, now + 0.0004);

      src.connect(filter);
      if (panner) {
        filter.connect(panner);
        panner.connect(voiceGain);
      } else {
        filter.connect(voiceGain);
      }
      voiceGain.connect(this.destination);

      src.onended = () => {
        remainingEnded -= 1;
        if (remainingEnded <= 0) {
          cleanupNodes();
        }
      };

      src.start(now);
      subNodes.push({ src, filter, panner, voiceGain });
    }

    const rampStopAllNodes = (fadeSec: number) => {
      const t = this.ctx.currentTime;
      for (const node of subNodes) {
        try {
          node.voiceGain.gain.cancelScheduledValues(t);
          node.voiceGain.gain.setValueAtTime(Math.max(0.0005, node.voiceGain.gain.value), t);
          node.voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + fadeSec);
          node.src.stop(t + fadeSec + 0.025);
        } catch {
          cleanupNodes();
        }
      }
    };

    const record: VoiceRecord = {
      id: voiceId,
      midi: opts.note,
      startedAt: now,
      velocity: opts.velocity,
      held: true,
      sustained: false,
      released: false,
      handle: {
        stop: (immediate = false) => {
          if (stopped) return;
          if (this.spec.mode === 'oneshot' && !immediate) {
            return;
          }
          record.held = false;
          record.sustained = false;
          record.released = true;

          // 高音无制音器区（F6–C8）：正常松键保留自然飘散余韵；仅在急停/静音切换时强制切断
          if (!immediate && releaseSpec.undamped) {
            return;
          }

          stopped = true;
          const releaseSec = immediate ? 0.032 : releaseSpec.releaseSec;
          rampStopAllNodes(releaseSec);

          // 正常释放大钢琴有制音器音键且按住 >= 0.06s 时，极克制叠加真实制音毡落弦释键声
          if (!immediate && isGrandPiano && !releaseSpec.undamped) {
            const heldDurationSec = Math.max(0, this.ctx.currentTime - record.startedAt);
            if (heldDurationSec >= 0.06) {
              this.playReleaseSample(opts.note, opts.velocity, heldDurationSec, panValue);
            }
          }
        },
        softFadeOut: (durationSec = 0.044) => {
          if (stopped) return;
          stopped = true;
          record.held = false;
          record.sustained = false;
          record.released = true;
          rampStopAllNodes(Math.max(0.02, durationSec));
        },
        setSustained: (sustained: boolean) => {
          if (stopped) return;
          if (sustained) {
            record.held = false;
            record.sustained = true;
          }
        },
        setGainScale: (nextGainScale: number) => {
          if (stopped) return;
          const { gain: nextGain } = computeVelocityGainAndCutoff(
            opts.velocity,
            nextGainScale,
            hasMultiVelocity,
            opts.note
          );
          const t = this.ctx.currentTime;
          for (let i = 0; i < subNodes.length; i++) {
            const node = subNodes[i];
            const part = triggerParts[i];
            if (!node || !part) continue;
            try {
              const targetPartGain = Math.max(0.005, nextGain * part.weight);
              node.voiceGain.gain.setTargetAtTime(targetPartGain, t, 0.015);
            } catch {
              // ignore stopped node
            }
          }
        },
      },
    };

    this.activeVoices.push(record);
    return record.handle;
  }

  /**
   * 极克制地触发真实制音毡回落释键声（峰值严格钳制在 0.015–0.11，静音硬锁开启时绝对零节点启动）
   */
  private playReleaseSample(
    midi: number,
    velocity: number,
    heldDurationSec: number,
    panValue: number
  ): void {
    if (this.disposed || this.isOutputMuted?.()) return;
    if (this.releaseNoiseGain <= 0.001 || this.sortedReleaseMidis.length === 0) return;
    const nearestMidi = findNearestSampleMidi(midi, this.sortedReleaseMidis);
    if (nearestMidi === null) return;
    const buffer = this.releaseBuffers.get(nearestMidi);
    if (!buffer) return;

    const velNorm = Math.max(0.15, Math.min(1, velocity / 127));
    const decayFactor = Math.max(0.35, Math.min(1, Math.exp(-heldDurationSec * 0.18)));
    const rawGain = 0.095 * velNorm * decayFactor * this.releaseNoiseGain;
    const safeGain = Math.max(0.015, Math.min(0.11, rawGain));

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(
      Math.max(0.75, Math.min(1.35, computePitchPlaybackRate(midi, nearestMidi))),
      now
    );

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.linearRampToValueAtTime(safeGain, now + 0.004);

    let panner: StereoPannerNode | null = null;
    if (typeof this.ctx.createStereoPanner === 'function') {
      panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(panValue, now);
      src.connect(panner);
      panner.connect(gain);
    } else {
      src.connect(gain);
    }
    gain.connect(this.destination);

    src.onended = () => {
      try {
        src.disconnect();
        panner?.disconnect();
        gain.disconnect();
      } catch {
        // ignore
      }
    };
    src.start(now);
  }

  /**
   * 极克制地触发真实延音踏板机械共鸣音（需外部确保未处于静音态）
   */
  playPedalSample(type: 'down' | 'up', gainAmount = 0.08): void {
    if (this.disposed || this.isOutputMuted?.() || gainAmount <= 0.001) return;
    const buffer = this.pedalBuffers.get(type);
    if (!buffer) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const gain = this.ctx.createGain();
    const safeGain = Math.max(0.01, Math.min(0.16, gainAmount));
    gain.gain.setValueAtTime(safeGain, now);

    src.connect(gain);
    gain.connect(this.destination);
    src.onended = () => {
      try {
        src.disconnect();
        gain.disconnect();
      } catch {
        // ignore
      }
    };
    src.start(now);
  }

  stop(immediate = false): void {
    for (const voice of [...this.activeVoices]) {
      voice.handle.stop(immediate);
    }
    if (immediate) {
      this.activeVoices = [];
    }
  }

  dispose(): void {
    this.disposed = true;
    this.abortController.abort();
    this.stop(true);
    this.pitchedBuffers.clear();
    this.sortedMidis = [];
    this.layeredBuffers.clear();
    this.releaseBuffers.clear();
    this.sortedReleaseMidis = [];
    this.pedalBuffers.clear();
    this.oneshotBuffers = [];
  }
}

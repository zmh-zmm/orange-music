/**
 * Orange Music 打击乐 12 槽单一真相源（纯 TypeScript，零框架依赖）
 * - 统一驱动：实时 Web Audio 合成（synth.ts）、离线 WAV/视频渲染（wav-exporter.ts）、
 *   试听示范（instrument-engine.ts）与标准 MIDI Channel 9 GM 鼓组导出（midi-exporter.ts）。
 */

export type PercussionSlotKind =
  | 'kick'
  | 'snare'
  | 'closed_hihat'
  | 'high_tom'
  | 'mid_tom'
  | 'low_tom'
  | 'kick_warm'
  | 'clap'
  | 'open_hihat'
  | 'kick_electro'
  | 'rimshot'
  | 'crash';

export interface PercussionSlotSpec {
  slot: number;
  kind: PercussionSlotKind;
  gmNote: number;
  label: string;
}

export const PERCUSSION_12_SLOTS: readonly PercussionSlotSpec[] = [
  { slot: 0, kind: 'kick', gmNote: 36, label: 'Acoustic Kick' },
  { slot: 1, kind: 'snare', gmNote: 38, label: 'Acoustic Snare' },
  { slot: 2, kind: 'closed_hihat', gmNote: 42, label: 'Closed Hi-Hat' },
  { slot: 3, kind: 'high_tom', gmNote: 48, label: 'High Tom' },
  { slot: 4, kind: 'mid_tom', gmNote: 45, label: 'Mid Tom' },
  { slot: 5, kind: 'low_tom', gmNote: 41, label: 'Low Floor Tom' },
  { slot: 6, kind: 'kick_warm', gmNote: 35, label: 'Warm Analog Kick' },
  { slot: 7, kind: 'clap', gmNote: 39, label: 'Hand Clap' },
  { slot: 8, kind: 'open_hihat', gmNote: 46, label: 'Open Hi-Hat' },
  { slot: 9, kind: 'kick_electro', gmNote: 36, label: 'Electro Punch Kick' },
  { slot: 10, kind: 'rimshot', gmNote: 37, label: 'Side Stick / Rimshot' },
  { slot: 11, kind: 'crash', gmNote: 49, label: 'Crash / Ride Cymbal' },
] as const;

/** 音色试听标准三连击：底鼓 (slot 0) → 军鼓 (slot 1) → 闭镲 (slot 2) */
export const PERCUSSION_PREVIEW_NOTES: readonly number[] = [36, 37, 38] as const;

export function resolvePercussionSlot(midi: number): PercussionSlotSpec {
  const safeMidi = Number.isFinite(midi) ? Math.round(midi) : 36;
  const idx = ((safeMidi % 12) + 12) % 12;
  return PERCUSSION_12_SLOTS[idx] ?? PERCUSSION_12_SLOTS[0];
}

export function mapToGmDrumNote(midi: number): number {
  return resolvePercussionSlot(midi).gmNote;
}

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();

export function getOrCreatePercussionNoiseBuffer(ctx: BaseAudioContext): AudioBuffer | null {
  const cached = noiseBufferCache.get(ctx);
  if (cached && cached.sampleRate === ctx.sampleRate) {
    return cached;
  }
  if (typeof ctx.createBuffer !== 'function') return null;
  const length = Math.max(1, Math.round(ctx.sampleRate * 0.5));
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 0x51a97f3b;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }
  noiseBufferCache.set(ctx, buf);
  return buf;
}

export interface ScheduledPercussionVoice {
  voiceGain: GainNode;
  stoppables: AudioScheduledSourceNode[];
  releaseSec: number;
}

/**
 * 兼容实时 AudioContext 与离线 OfflineAudioContext 的统一 12 槽打击乐合成器
 */
export function schedulePercussionHit(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  velocity: number,
  startTime: number,
  gainScale = 1.0,
  providedNoiseBuffer?: AudioBuffer | null
): ScheduledPercussionVoice {
  const now = Math.max(0, startTime);
  const velNorm = Math.max(0.15, Math.min(1, velocity / 127));
  const spec = resolvePercussionSlot(midi);
  const slot = spec.slot;

  const voiceGain = ctx.createGain();
  voiceGain.connect(dest);
  const stoppables: AudioScheduledSourceNode[] = [];
  const noiseBuf = providedNoiseBuffer ?? getOrCreatePercussionNoiseBuffer(ctx);

  const spawnNoiseBurst = (
    filterType: BiquadFilterType,
    cutoffHz: number,
    qVal: number,
    peakGain: number,
    decaySec: number
  ) => {
    if (!noiseBuf || typeof ctx.createBufferSource !== 'function') return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoffHz, now);
    filter.Q.value = qVal;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(Math.max(0.0005, peakGain), now);
    nGain.gain.exponentialRampToValueAtTime(0.0005, now + decaySec);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(voiceGain);
    src.start(now);
    src.stop(now + decaySec + 0.03);
    stoppables.push(src);
  };

  if (slot === 0 || slot === 6 || slot === 9) {
    // Kick variants (Acoustic / Warm Analog / Electro Punch)
    const startFreq = slot === 6 ? 128 : slot === 9 ? 165 : 148;
    const endFreq = slot === 6 ? 48 : slot === 9 ? 42 : 46;
    const dur = slot === 6 ? 0.24 : 0.3;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.11);
    voiceGain.gain.setValueAtTime(Math.max(0.0008, 0.5 * velNorm * gainScale), now);
    voiceGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    osc.connect(voiceGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    stoppables.push(osc);
    spawnNoiseBurst('lowpass', 1800, 0.7, 0.12 * velNorm * gainScale, 0.025);
    return { voiceGain, stoppables, releaseSec: 0.05 };
  }

  if (slot === 1 || slot === 7 || slot === 10) {
    // Snare / Hand Clap / Side Stick Rimshot
    const bodyStart = slot === 7 ? 225 : slot === 10 ? 205 : 185;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(bodyStart, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.085);
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(Math.max(0.0008, 0.32 * velNorm * gainScale), now);
    bodyGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
    osc.connect(bodyGain);
    bodyGain.connect(voiceGain);
    osc.start(now);
    osc.stop(now + 0.18);
    stoppables.push(osc);

    voiceGain.gain.setValueAtTime(1, now);
    spawnNoiseBurst(
      'bandpass',
      slot === 7 ? 2600 : 2100,
      0.9,
      0.42 * velNorm * gainScale,
      slot === 10 ? 0.22 : 0.17
    );
    return { voiceGain, stoppables, releaseSec: 0.04 };
  }

  if (slot === 2 || slot === 8 || slot === 11) {
    // Closed Hi-Hat / Open Hi-Hat / Crash Cymbal
    const decay = slot === 11 ? 0.34 : slot === 8 ? 0.26 : 0.075;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(slot === 11 ? 820 : 640, now);
    const metalFilter = ctx.createBiquadFilter();
    metalFilter.type = 'highpass';
    metalFilter.frequency.setValueAtTime(2800, now);
    const metalGain = ctx.createGain();
    metalGain.gain.setValueAtTime(Math.max(0.0005, 0.08 * velNorm * gainScale), now);
    metalGain.gain.exponentialRampToValueAtTime(0.0005, now + decay * 0.7);
    osc.connect(metalFilter);
    metalFilter.connect(metalGain);
    metalGain.connect(voiceGain);
    osc.start(now);
    osc.stop(now + decay + 0.02);
    stoppables.push(osc);

    voiceGain.gain.setValueAtTime(1, now);
    spawnNoiseBurst('highpass', slot === 11 ? 4200 : 5600, 0.8, 0.26 * velNorm * gainScale, decay);
    return { voiceGain, stoppables, releaseSec: 0.03 };
  }

  // Slots 3, 4, 5 -> Hi / Mid / Low Toms
  const tomFreqMap: Record<number, [number, number]> = {
    3: [235, 132],
    4: [176, 98],
    5: [132, 72],
  };
  const [hiF, loF] = tomFreqMap[slot] ?? [165, 92];
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(hiF, now);
  osc.frequency.exponentialRampToValueAtTime(loF, now + 0.14);
  voiceGain.gain.setValueAtTime(Math.max(0.0008, 0.36 * velNorm * gainScale), now);
  voiceGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);
  osc.connect(voiceGain);
  osc.start(now);
  osc.stop(now + 0.26);
  stoppables.push(osc);
  spawnNoiseBurst('bandpass', hiF * 3.2, 1.1, 0.09 * velNorm * gainScale, 0.045);
  return { voiceGain, stoppables, releaseSec: 0.04 };
}

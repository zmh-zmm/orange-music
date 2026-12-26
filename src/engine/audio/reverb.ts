import {
  REVERB_PRESETS,
  type ReverbPresetId,
  type ReverbPresetSpec,
} from '../../config/audio';
import { safeFetchArrayBuffer } from '../net/safe-fetch';
import { decodeAudioBufferCompat } from './local-sampler';

export interface GeneratedImpulseResponse {
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
  durationSec: number;
  sampleRate: number;
}

function getPresetSpec(id: ReverbPresetId): ReverbPresetSpec {
  return REVERB_PRESETS.find((p) => p.id === id) ?? REVERB_PRESETS[0];
}

function seededRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

/**
 * 纯 TypeScript 生成双频段分频衰减立体声冲激响应（真 IR 加载前 / 离线极端异常兜底）
 * - 高频空气吸声衰减速率约为低频木质共振的 2.4 倍，叠加柔和早反射扩散，消除白噪声高频毛刺感。
 */
export function generateImpulseResponseData(
  sampleRate: number,
  preset: ReverbPresetId
): GeneratedImpulseResponse | null {
  const spec = getPresetSpec(preset);
  if (preset === 'dry' || spec.durationSec <= 0) {
    return null;
  }

  const safeRate = Math.max(8000, Math.round(sampleRate));
  const length = Math.max(1, Math.round(safeRate * spec.durationSec));
  const left = new Float32Array(new ArrayBuffer(length * 4));
  const right = new Float32Array(new ArrayBuffer(length * 4));

  const randL = seededRand(0x4f52414e + preset.length * 97);
  const randR = seededRand(0x4d555349 + preset.length * 131);

  const preDelaySamples = Math.round(spec.preDelaySec * safeRate);

  // 1. 木质厅堂早期反射（密实微扩散）
  const earlyTapCount = preset === 'studio' ? 8 : 12;
  for (let t = 0; t < earlyTapCount; t++) {
    const tapDelayMs = 5 + t * (preset === 'golden' ? 12 : 8.5) + randL() * 4;
    const idxL = Math.min(length - 1, Math.round((tapDelayMs / 1000) * safeRate));
    const idxR = Math.min(
      length - 1,
      Math.round(((tapDelayMs + (t % 2 === 0 ? 2.8 : -2.4)) / 1000) * safeRate)
    );
    const tapAmp = spec.earlyMix * Math.pow(0.77, t) * (t % 2 === 0 ? 1 : -0.86);
    left[idxL] += tapAmp * 0.54;
    right[idxR] += tapAmp * 0.54;
  }

  // 2. 双频段分频漫反射（低频暖尾 vs 2.4x 高频空气吸声快速衰减）
  let lpLowL = 0;
  let lpLowR = 0;
  let lpMidL = 0;
  let lpMidR = 0;
  const lowAlpha = 0.08;
  const highAlpha = Math.max(0.18, Math.min(0.68, 1 - spec.damping * 0.8));

  for (let i = preDelaySamples; i < length; i++) {
    const progress = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
    const lowEnv = Math.pow(1 - progress, 1.85) * Math.exp(-2.6 * progress);
    const highEnv = Math.pow(1 - progress, 2.4) * Math.exp(-2.6 * 2.4 * progress);

    const whiteL = randL() * 2 - 1;
    const whiteR = randR() * 2 - 1;

    lpLowL = lpLowL + lowAlpha * (whiteL - lpLowL);
    lpLowR = lpLowR + lowAlpha * (whiteR - lpLowR);

    lpMidL = lpMidL + highAlpha * (whiteL - lpMidL);
    lpMidR = lpMidR + highAlpha * (whiteR - lpMidR);

    const highBandL = lpMidL - lpLowL;
    const highBandR = lpMidR - lpLowR;

    const mixedL = lpLowL * lowEnv * 0.72 + highBandL * highEnv * 0.42;
    const mixedR = lpLowR * lowEnv * 0.72 + highBandR * highEnv * 0.42;

    left[i] += (mixedL * 0.86 + mixedR * 0.14) * 0.42;
    right[i] += (mixedR * 0.86 + mixedL * 0.14) * 0.42;
  }

  let peak = 0;
  for (let i = 0; i < length; i++) {
    const absL = Math.abs(left[i]);
    const absR = Math.abs(right[i]);
    if (absL > peak) peak = absL;
    if (absR > peak) peak = absR;
  }
  if (peak > 0.85) {
    const norm = 0.85 / peak;
    for (let i = 0; i < length; i++) {
      left[i] *= norm;
      right[i] *= norm;
    }
  }

  return {
    left,
    right,
    durationSec: spec.durationSec,
    sampleRate: safeRate,
  };
}

/**
 * 并行 Dry / Wet 立体声纯算法双频段卷积混响总线
 * - 纯 TypeScript 生成双频段早反射 + 空气吸声衰减立体声冲激响应，零外部 IR 素材依赖；
 * - 湿声后置 HPF (135Hz) + LPF (5200Hz) 保持低频洁净与木质空气感，同时保留 loadCustomIR 扩展能力。
 */
export class StereoConvolutionReverb {
  readonly input: GainNode;
  readonly output: GainNode;

  private ctx: AudioContext;
  private dryGain: GainNode;
  private wetGain: GainNode;
  private convolver: ConvolverNode;
  private wetHighpass: BiquadFilterNode;
  private wetLowpass: BiquadFilterNode;

  private currentPreset: ReverbPresetId = 'studio';
  private wetAmount = 0.22;
  private wetBoost = 0;
  private bufferCache = new Map<string, AudioBuffer>();
  private disposed = false;

  constructor(ctx: AudioContext, initialPreset: ReverbPresetId = 'studio', initialWet = 0.22) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();
    this.convolver = ctx.createConvolver();

    this.wetHighpass = ctx.createBiquadFilter();
    this.wetHighpass.type = 'highpass';
    this.wetHighpass.frequency.setValueAtTime(135, ctx.currentTime);
    this.wetHighpass.Q.value = 0.7;

    this.wetLowpass = ctx.createBiquadFilter();
    this.wetLowpass.type = 'lowpass';
    this.wetLowpass.frequency.setValueAtTime(5200, ctx.currentTime);
    this.wetLowpass.Q.value = 0.6;

    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    this.input.connect(this.convolver);
    this.convolver.connect(this.wetHighpass);
    this.wetHighpass.connect(this.wetLowpass);
    this.wetLowpass.connect(this.wetGain);
    this.wetGain.connect(this.output);

    this.currentPreset = initialPreset;
    this.wetAmount = Math.max(0, Math.min(0.8, initialWet));
    this.applyPresetBuffer(initialPreset);
    this.applyMixRamped(true);
  }

  getPreset(): ReverbPresetId {
    return this.currentPreset;
  }

  getWet(): number {
    return this.wetAmount;
  }

  setPreset(preset: ReverbPresetId): void {
    if (this.currentPreset === preset) return;
    this.currentPreset = preset;
    this.applyPresetBuffer(preset);
    this.applyMixRamped(false);
  }

  setWet(wet: number): void {
    this.wetAmount = Math.max(0, Math.min(0.8, wet));
    this.applyMixRamped(false);
  }

  /**
   * 踏板共鸣临时湿声微调（例如踩下延音踏板时 +0.06）
   */
  setSustainWetBoost(boost: number): void {
    const safeBoost = Math.max(0, Math.min(0.15, boost));
    if (Math.abs(this.wetBoost - safeBoost) < 0.001) return;
    this.wetBoost = safeBoost;
    this.applyMixRamped(false);
  }

  async loadCustomIR(url: string): Promise<boolean> {
    if (this.disposed) return false;
    try {
      const cached = this.bufferCache.get(url);
      if (cached) {
        this.swapConvolverBufferSmoothly(cached);
        return true;
      }
      const arr = await safeFetchArrayBuffer(url, { timeoutMs: 8000 });
      if (this.disposed) return false;
      const decoded = await decodeAudioBufferCompat(this.ctx, arr);
      if (this.disposed) return false;
      this.bufferCache.set(url, decoded);
      this.swapConvolverBufferSmoothly(decoded);
      return true;
    } catch {
      return false;
    }
  }

  private swapConvolverBufferSmoothly(buffer: AudioBuffer): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const targetWet = this.computeTargetWet();
    this.wetGain.gain.cancelScheduledValues(now);
    this.wetGain.gain.setValueAtTime(this.wetGain.gain.value, now);
    this.wetGain.gain.linearRampToValueAtTime(0, now + 0.015);
    this.convolver.buffer = buffer;
    this.wetGain.gain.linearRampToValueAtTime(targetWet, now + 0.045);
  }

  private applyPresetBuffer(preset: ReverbPresetId): void {
    if (preset === 'dry') {
      return;
    }

    const cacheKey = `ir:${preset}:${this.ctx.sampleRate}`;
    let buffer = this.bufferCache.get(cacheKey);
    if (!buffer) {
      const data = generateImpulseResponseData(this.ctx.sampleRate, preset);
      if (data) {
        buffer = this.ctx.createBuffer(2, data.left.length, data.sampleRate);
        buffer.copyToChannel(data.left, 0);
        buffer.copyToChannel(data.right, 1);
        this.bufferCache.set(cacheKey, buffer);
      }
    }
    if (buffer) {
      this.convolver.buffer = buffer;
    }
  }

  private computeTargetDry(): number {
    const isDry = this.currentPreset === 'dry';
    const effectiveWet = isDry ? 0 : Math.min(0.88, this.wetAmount + this.wetBoost);
    return 1 - effectiveWet * 0.28;
  }

  private computeTargetWet(): number {
    const isDry = this.currentPreset === 'dry';
    const effectiveWet = isDry ? 0 : Math.min(0.88, this.wetAmount + this.wetBoost);
    return effectiveWet * 0.92;
  }

  private applyMixRamped(immediate: boolean): void {
    const targetDry = this.computeTargetDry();
    const targetWet = this.computeTargetWet();
    const now = this.ctx.currentTime;

    if (immediate) {
      this.dryGain.gain.setValueAtTime(targetDry, now);
      this.wetGain.gain.setValueAtTime(targetWet, now);
      return;
    }

    this.dryGain.gain.cancelScheduledValues(now);
    this.dryGain.gain.setValueAtTime(this.dryGain.gain.value, now);
    this.dryGain.gain.linearRampToValueAtTime(targetDry, now + 0.045);

    this.wetGain.gain.cancelScheduledValues(now);
    this.wetGain.gain.setValueAtTime(this.wetGain.gain.value, now);
    this.wetGain.gain.linearRampToValueAtTime(targetWet, now + 0.045);
  }

  dispose(): void {
    this.disposed = true;
    try {
      this.input.disconnect();
      this.dryGain.disconnect();
      this.convolver.disconnect();
      this.wetHighpass.disconnect();
      this.wetLowpass.disconnect();
      this.wetGain.disconnect();
      this.output.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.bufferCache.clear();
  }
}

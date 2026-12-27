import {
  AUDIO_CONFIG,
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

function hashPresetString(str: string, salt: number): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * 纯 TypeScript 生成双频段分频衰减立体声冲激响应（真 IR 加载前 / 离线极端异常兜底）
 * - 高频空气吸声衰减速率约为低频木质共振的 2.4 倍，叠加柔和早反射扩散，消除白噪声高频毛刺感；
 * - 一阶滤波系数按采样率做时间常数归一化（兼容 44.1k / 48k / 96k），种子基于完整 preset 字符串 FNV-1a 哈希防碰撞。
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

  const randL = seededRand(hashPresetString(preset, 0x4f52414e));
  const randR = seededRand(hashPresetString(preset, 0x4d555349));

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

  // 2. 双频段分频漫反射（低频暖尾 vs 2.4x 高频空气吸声快速衰减，按采样率归一化一阶阻尼时间常数）
  let lpLowL = 0;
  let lpLowR = 0;
  let lpMidL = 0;
  let lpMidR = 0;
  const rateScale = 44100 / safeRate;
  const baseLowAlpha = 0.08;
  const baseHighAlpha = Math.max(0.18, Math.min(0.68, 1 - spec.damping * 0.8));
  const lowAlpha = 1 - Math.pow(1 - baseLowAlpha, rateScale);
  const highAlpha = 1 - Math.pow(1 - baseHighAlpha, rateScale);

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
 * 并行 Dry / Wet 双 Convolver A/B 无爆音交叉淡变立体声卷积混响总线
 * - 维护两路并行卷积器（convolverA/wetGainA 与 convolverB/wetGainB），切换空间预设或自定义 IR 时
 *   仅向静音的非激活槽位载入新 buffer，随后 45ms 平滑交叉淡变，彻底消除切档咔嗒爆音与尾音骤断；
 * - 优先异步加载真实开源厅堂实录 IR（/samples/ir/{preset}.mp3），解码前或离线异常自动回退纯 TS 算法 IR；
 * - 湿声后置 HPF (280Hz) + LPF (6200Hz) 彻底清理低频泥浆同时保留音乐厅空气泛音。
 */
export class StereoConvolutionReverb {
  readonly input: GainNode;
  readonly output: GainNode;

  private ctx: AudioContext;
  private dryGain: GainNode;
  private convolverA: ConvolverNode;
  private convolverB: ConvolverNode;
  private wetGainA: GainNode;
  private wetGainB: GainNode;
  private wetHighpass: BiquadFilterNode;
  private wetLowpass: BiquadFilterNode;

  private activeSlot: 'A' | 'B' = 'A';
  private currentPreset: ReverbPresetId = 'studio';
  private wetAmount = 0.18;
  private wetBoost = 0;
  private bufferCache = new Map<string, AudioBuffer>();
  private realIrLoaded = new Set<ReverbPresetId>();
  private realIrLoading = new Set<ReverbPresetId>();
  private realIrFailed = new Set<ReverbPresetId>();
  private disposed = false;

  constructor(ctx: AudioContext, initialPreset: ReverbPresetId = 'studio', initialWet = 0.18) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dryGain = ctx.createGain();

    this.convolverA = ctx.createConvolver();
    this.convolverB = ctx.createConvolver();
    this.wetGainA = ctx.createGain();
    this.wetGainB = ctx.createGain();
    this.wetGainA.gain.value = 0;
    this.wetGainB.gain.value = 0;

    this.wetHighpass = ctx.createBiquadFilter();
    this.wetHighpass.type = 'highpass';
    this.wetHighpass.frequency.setValueAtTime(280, ctx.currentTime);
    this.wetHighpass.Q.value = 0.7;

    this.wetLowpass = ctx.createBiquadFilter();
    this.wetLowpass.type = 'lowpass';
    this.wetLowpass.frequency.setValueAtTime(6200, ctx.currentTime);
    this.wetLowpass.Q.value = 0.6;

    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    this.input.connect(this.convolverA);
    this.convolverA.connect(this.wetGainA);
    this.wetGainA.connect(this.wetHighpass);

    this.input.connect(this.convolverB);
    this.convolverB.connect(this.wetGainB);
    this.wetGainB.connect(this.wetHighpass);

    this.wetHighpass.connect(this.wetLowpass);
    this.wetLowpass.connect(this.output);

    this.currentPreset = initialPreset;
    this.wetAmount = Math.max(0, Math.min(0.8, initialWet));
    if (initialPreset !== 'dry') {
      const initialBuf = this.getOrCreatePresetBuffer(initialPreset);
      if (initialBuf) {
        this.convolverA.buffer = initialBuf;
      }
      void this.prefetchRealIr(initialPreset);
    }
    this.applyMixRamped(true);
  }

  getPreset(): ReverbPresetId {
    return this.currentPreset;
  }

  getWet(): number {
    return this.wetAmount;
  }

  getActiveSlot(): 'A' | 'B' {
    return this.activeSlot;
  }

  isRealIrLoaded(preset: ReverbPresetId): boolean {
    return this.realIrLoaded.has(preset);
  }

  setReverb(preset: ReverbPresetId, wet: number): void {
    const clampedWet = Math.max(0, Math.min(0.8, wet));
    this.wetAmount = clampedWet;
    if (this.currentPreset === preset) {
      this.applyMixRamped(false);
      if (preset !== 'dry' && !this.realIrLoaded.has(preset)) {
        void this.prefetchRealIr(preset);
      }
      return;
    }
    this.currentPreset = preset;

    if (preset === 'dry') {
      this.fadeOutActiveToDry();
      return;
    }

    const buffer = this.getOrCreatePresetBuffer(preset);
    if (buffer) {
      this.crossfadeToBuffer(buffer);
    } else {
      this.applyMixRamped(false);
    }
    if (!this.realIrLoaded.has(preset)) {
      void this.prefetchRealIr(preset);
    }
  }

  setPreset(preset: ReverbPresetId): void {
    if (this.currentPreset === preset) return;
    this.currentPreset = preset;

    if (preset === 'dry') {
      this.fadeOutActiveToDry();
      return;
    }

    const buffer = this.getOrCreatePresetBuffer(preset);
    if (buffer) {
      this.crossfadeToBuffer(buffer);
    } else {
      this.applyMixRamped(false);
    }
    if (!this.realIrLoaded.has(preset)) {
      void this.prefetchRealIr(preset);
    }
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

  private getActiveWetGain(): GainNode {
    return this.activeSlot === 'A' ? this.wetGainA : this.wetGainB;
  }

  private getInactiveWetGain(): GainNode {
    return this.activeSlot === 'A' ? this.wetGainB : this.wetGainA;
  }

  private swapConvolverBufferSmoothly(buffer: AudioBuffer): void {
    this.crossfadeToBuffer(buffer);
  }

  private crossfadeToBuffer(buffer: AudioBuffer): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const targetDry = this.computeTargetDry();
    const targetWet = this.computeTargetWet();

    const nextSlot: 'A' | 'B' = this.activeSlot === 'A' ? 'B' : 'A';
    const nextConvolver = nextSlot === 'A' ? this.convolverA : this.convolverB;
    const nextWetGain = nextSlot === 'A' ? this.wetGainA : this.wetGainB;
    const prevWetGain = this.activeSlot === 'A' ? this.wetGainA : this.wetGainB;

    // 1. 先把非激活槽位增益锁为 0，静音状态下写入新 IR buffer（100% 零爆音）
    nextWetGain.gain.cancelScheduledValues(now);
    nextWetGain.gain.setValueAtTime(0, now);
    nextConvolver.buffer = buffer;

    // 2. 45ms 内旧槽位平滑淡出、新槽位平滑淡入、干声同步平滑过渡
    prevWetGain.gain.cancelScheduledValues(now);
    prevWetGain.gain.setValueAtTime(prevWetGain.gain.value, now);
    prevWetGain.gain.linearRampToValueAtTime(0, now + 0.045);

    nextWetGain.gain.linearRampToValueAtTime(targetWet, now + 0.045);

    this.dryGain.gain.cancelScheduledValues(now);
    this.dryGain.gain.setValueAtTime(this.dryGain.gain.value, now);
    this.dryGain.gain.linearRampToValueAtTime(targetDry, now + 0.045);

    this.activeSlot = nextSlot;
  }

  private fadeOutActiveToDry(): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const targetDry = this.computeTargetDry();
    const activeWet = this.getActiveWetGain();
    const inactiveWet = this.getInactiveWetGain();

    activeWet.gain.cancelScheduledValues(now);
    activeWet.gain.setValueAtTime(activeWet.gain.value, now);
    activeWet.gain.linearRampToValueAtTime(0, now + 0.045);

    inactiveWet.gain.cancelScheduledValues(now);
    inactiveWet.gain.setValueAtTime(0, now);

    this.dryGain.gain.cancelScheduledValues(now);
    this.dryGain.gain.setValueAtTime(this.dryGain.gain.value, now);
    this.dryGain.gain.linearRampToValueAtTime(targetDry, now + 0.045);
  }

  private async prefetchRealIr(preset: ReverbPresetId): Promise<void> {
    if (
      this.disposed ||
      preset === 'dry' ||
      this.realIrLoaded.has(preset) ||
      this.realIrLoading.has(preset) ||
      this.realIrFailed.has(preset)
    ) {
      return;
    }
    if (typeof fetch !== 'function') {
      this.realIrFailed.add(preset);
      return;
    }

    this.realIrLoading.add(preset);
    const baseUrl = AUDIO_CONFIG.samplesBaseUrl.endsWith('/')
      ? AUDIO_CONFIG.samplesBaseUrl
      : `${AUDIO_CONFIG.samplesBaseUrl}/`;
    const url = `${baseUrl}ir/${preset}.mp3`;
    const cacheKey = `real:${preset}`;

    try {
      const arr = await safeFetchArrayBuffer(url, { timeoutMs: 8000 });
      if (this.disposed) return;
      const decoded = await decodeAudioBufferCompat(this.ctx, arr);
      if (this.disposed || !decoded) return;
      this.bufferCache.set(cacheKey, decoded);
      this.realIrLoaded.add(preset);
      if (this.currentPreset === preset) {
        this.crossfadeToBuffer(decoded);
      }
    } catch {
      this.realIrFailed.add(preset);
    } finally {
      this.realIrLoading.delete(preset);
    }
  }

  private getOrCreatePresetBuffer(preset: ReverbPresetId): AudioBuffer | null {
    if (preset === 'dry') {
      return null;
    }

    const realCached = this.bufferCache.get(`real:${preset}`);
    if (realCached) {
      return realCached;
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
    return buffer ?? null;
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
    const activeWet = this.getActiveWetGain();
    const inactiveWet = this.getInactiveWetGain();

    if (immediate) {
      this.dryGain.gain.setValueAtTime(targetDry, now);
      activeWet.gain.setValueAtTime(targetWet, now);
      inactiveWet.gain.setValueAtTime(0, now);
      return;
    }

    this.dryGain.gain.cancelScheduledValues(now);
    this.dryGain.gain.setTargetAtTime(targetDry, now, 0.015);

    activeWet.gain.cancelScheduledValues(now);
    activeWet.gain.setTargetAtTime(targetWet, now, 0.015);

    inactiveWet.gain.cancelScheduledValues(now);
    inactiveWet.gain.setTargetAtTime(0, now, 0.015);
  }

  dispose(): void {
    this.disposed = true;
    try {
      this.input.disconnect();
      this.dryGain.disconnect();
      this.convolverA.disconnect();
      this.convolverB.disconnect();
      this.wetGainA.disconnect();
      this.wetGainB.disconnect();
      this.wetHighpass.disconnect();
      this.wetLowpass.disconnect();
      this.output.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.bufferCache.clear();
    this.realIrLoaded.clear();
    this.realIrLoading.clear();
    this.realIrFailed.clear();
  }
}

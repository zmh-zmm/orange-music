import {
  AUDIO_CONFIG,
  INSTRUMENT_CATALOG,
  LOCAL_SAMPLE_PACKS,
  PIANO_TONE_PROFILE_EQ,
  type AudioEngineLoadStatus,
  type InstrumentId,
  type PianoToneProfile,
  type ReverbPresetId,
} from '../../config/audio';
import type { InstrumentRoutingConfig } from '../types';
import {
  LocalMultiSampler,
  type HdLayerProgressSnapshot,
  type LocalNoteHandle,
} from './local-sampler';
import { sharedMobileAudioUnlocker } from './mobile-audio-unlock';
import { PERCUSSION_PREVIEW_NOTES } from './percussion-kit';
import { StereoConvolutionReverb } from './reverb';
import { PianoSynthEngine } from './synth';

export interface ResolvedKeyVoice {
  role: 'primary' | 'layer' | 'split-left';
  instrument: InstrumentId;
  gainRatio: number;
}

export interface InstrumentEngineStatusSnapshot {
  status: AudioEngineLoadStatus;
  progress: number;
  loadedInstruments: InstrumentId[];
  hdLayersReady: boolean;
  hdProgress: number;
}

export interface CustomEqOffset {
  lowDb: number;
  midDb: number;
  highDb: number;
}

export interface ChannelGainMap {
  primary: number;
  secondary: number;
  track1: number;
  track2: number;
}

export interface MechanicalNoiseLevels {
  releaseGain: number;
  pedalGain: number;
}

export interface MasterPeakLevels {
  left: number;
  right: number;
}

export const MAX_RESIDENT_SAMPLERS = 2;

export function isLowMemoryOrMobileDevice(): boolean {
  const navMem =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined;
  return typeof navMem === 'number' && navMem <= 2;
}

export const DEFAULT_ROUTING_CONFIG: InstrumentRoutingConfig = {
  primaryInstrument: 'grand_piano',
  layerEnabled: false,
  layerInstrument: 'strings',
  layerMix: 0.42,
  splitEnabled: false,
  splitPointMidi: 60,
  leftInstrument: 'electric_piano',
};

/**
 * 透明防破音软限幅波形曲线（安全范围内近乎纯线性，仅在满手强奏逼近 0 dBFS 时温和压顶）
 */
export function createSoftClipperCurve(samples = 1024): Float32Array<ArrayBuffer> {
  const buf = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buf);
  const threshold = 0.94;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    const absX = Math.abs(x);
    if (absX <= threshold) {
      curve[i] = x;
    } else {
      const sign = x < 0 ? -1 : 1;
      const excess = (absX - threshold) / (1 - threshold);
      curve[i] = sign * (threshold + (1 - threshold) * Math.tanh(excess * 1.45) * 0.96);
    }
  }
  return curve;
}

export function resolveKeyVoices(
  midi: number,
  routing: InstrumentRoutingConfig
): ResolvedKeyVoice[] {
  const safeMix = Math.max(0, Math.min(1, routing.layerMix));

  if (routing.splitEnabled && midi < routing.splitPointMidi) {
    return [
      {
        role: 'split-left',
        instrument: routing.leftInstrument,
        gainRatio: 1.0,
      },
    ];
  }

  const voices: ResolvedKeyVoice[] = [
    {
      role: 'primary',
      instrument: routing.primaryInstrument,
      gainRatio: 1.0,
    },
  ];

  if (
    routing.layerEnabled &&
    safeMix > 0.01 &&
    routing.layerInstrument !== routing.primaryInstrument
  ) {
    voices.push({
      role: 'layer',
      instrument: routing.layerInstrument,
      gainRatio: safeMix,
    });
  }

  return voices;
}

export function resolvePercussionNoteIndex(midi: number, sampleNames: string[]): string | number {
  if (sampleNames.length === 0) {
    return 36 + (((midi - 36) % 12 + 12) % 12);
  }
  const index = (((midi - 36) % sampleNames.length) + sampleNames.length) % sampleNames.length;
  return sampleNames[index] ?? 36;
}

function getInstrumentGainScale(id: InstrumentId): number {
  return INSTRUMENT_CATALOG.find((c) => c.id === id)?.defaultGainScale ?? 1.0;
}

/**
 * Orange Music v1.2.0 Hi-Fi 音乐厅真钢音频引擎（零 Vue 依赖、零外网依赖）
 * - Phase 1 距 C4 由近及远秒级就绪 + Phase 2 后台静默加载 3 力度层、释键机械声与踏板采样；
 * - 36Hz 超低频高通 + 4 段声学 EQ（含 230Hz 低中频浑浊清理段）+ 真实大厅卷积混响（离线/加载前算法 IR 兜底）+ 宽松压限 + 0.94 软削波；
 * - 预留混音台 API（setCustomEqOffset / setChannelGains / setMechanicalNoiseLevels / getMasterPeakLevels）；
 * - `muted === true` 硬锁置于整条母带链末端紧贴 `ctx.destination`，保证测评模式 100% 绝对静音零漏声。
 */
export class InstrumentAudioEngine {
  private ctx: AudioContext | null = null;
  private instrumentBus: GainNode | null = null;
  private subHighpass: BiquadFilterNode | null = null;
  private toneLowShelf: BiquadFilterNode | null = null;
  private toneMudCut: BiquadFilterNode | null = null;
  private toneMidPeak: BiquadFilterNode | null = null;
  private toneHighShelf: BiquadFilterNode | null = null;
  private reverb: StereoConvolutionReverb | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private softClipper: WaveShaperNode | null = null;
  private masterGain: GainNode | null = null;
  private meterSplitter: ChannelSplitterNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private meterScratchL: Float32Array<ArrayBuffer> | null = null;
  private meterScratchR: Float32Array<ArrayBuffer> | null = null;

  private fallbackSynth = new PianoSynthEngine();

  private loadedSamplers = new Map<InstrumentId, LocalMultiSampler>();
  private loadingPromises = new Map<InstrumentId, Promise<void>>();
  private failedBackoffMap = new Map<InstrumentId, { failCount: number; nextRetryAt: number }>();
  private statusMap = new Map<InstrumentId, AudioEngineLoadStatus>();
  private progressMap = new Map<InstrumentId, number>();
  private hdMap = new Map<InstrumentId, HdLayerProgressSnapshot>();
  private accessSeq = 0;
  private lastUsedSeqMap = new Map<InstrumentId, number>();

  private activeSamplerHandles = new Map<
    string,
    Array<{
      handle: LocalNoteHandle;
      instrument: InstrumentId;
      role: ResolvedKeyVoice['role'];
      strikeId: number;
      sustained: boolean;
      channelId: string;
      voiceGainRatio: number;
      gainMultiplier: number;
    }>
  >();

  private nextStrikeId = 1;
  private previewTimers = new Set<number>();
  private pinnedPlaybackInstruments = new Set<InstrumentId>();

  private muted = false;
  private assessmentHardMute = false;
  private masterVolume = 0.72;
  private sustainByChannel = new Map<string, boolean>();
  private reverbPreset: ReverbPresetId = 'studio';
  private reverbWet = 0.18;
  private toneProfile: PianoToneProfile = 'balanced';
  private customEqOffset: CustomEqOffset = { lowDb: 0, midDb: 0, highDb: 0 };
  private channelGains: ChannelGainMap = {
    primary: 1.0,
    secondary: 1.0,
    track1: 1.0,
    track2: 1.0,
  };
  private mechanicalNoiseLevels: MechanicalNoiseLevels = {
    releaseGain: 0.55,
    pedalGain: 0.5,
  };
  private routing: InstrumentRoutingConfig = { ...DEFAULT_ROUTING_CONFIG };
  private forceGrandPianoOnly = false;

  private statusListeners = new Set<(snap: InstrumentEngineStatusSnapshot) => void>();
  private hardMuteListeners = new Set<(locked: boolean) => void>();
  private readonly boundContextResolver = (): AudioContext | null => this.ctx;
  private unregisterContextResolver: (() => void) | null = null;

  onHardMuteChange(cb: (locked: boolean) => void): () => void {
    this.hardMuteListeners.add(cb);
    return () => {
      this.hardMuteListeners.delete(cb);
    };
  }

  onStatusChange(cb: (snap: InstrumentEngineStatusSnapshot) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.getStatusSnapshot());
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  getStatusSnapshot(): InstrumentEngineStatusSnapshot {
    const primary = this.getEffectivePrimaryInstrument();
    const primaryStatus = this.statusMap.get(primary) ?? 'idle';
    const progress = this.progressMap.get(primary) ?? 0;
    const hd = this.hdMap.get(primary) ?? { hdLayersReady: false, hdProgress: 0 };
    const loaded: InstrumentId[] = [];
    for (const [id, st] of this.statusMap.entries()) {
      if (st === 'ready') loaded.push(id);
    }
    return {
      status: primaryStatus,
      progress,
      loadedInstruments: loaded,
      hdLayersReady: hd.hdLayersReady,
      hdProgress: hd.hdProgress,
    };
  }

  getEffectivePrimaryInstrument(): InstrumentId {
    return this.forceGrandPianoOnly ? 'grand_piano' : this.routing.primaryInstrument;
  }

  getResidentSamplerIds(): InstrumentId[] {
    return Array.from(this.loadedSamplers.keys());
  }

  private touchSamplerAccess(id: InstrumentId): void {
    this.lastUsedSeqMap.set(id, ++this.accessSeq);
  }

  private evictLeastRecentlyUsedSamplers(
    protectedIncomingId?: InstrumentId,
    maxCount = MAX_RESIDENT_SAMPLERS
  ): void {
    if (this.loadedSamplers.size <= maxCount) return;

    const protectedSet = new Set<InstrumentId>();
    protectedSet.add(this.getEffectivePrimaryInstrument());
    if (this.routing.layerEnabled) {
      protectedSet.add(this.routing.layerInstrument);
    }
    if (this.routing.splitEnabled) {
      protectedSet.add(this.routing.leftInstrument);
    }
    for (const pinned of this.pinnedPlaybackInstruments) {
      protectedSet.add(pinned);
    }
    if (protectedIncomingId) {
      protectedSet.add(protectedIncomingId);
    }

    while (this.loadedSamplers.size > maxCount) {
      let oldestId: InstrumentId | null = null;
      let oldestSeq = Number.POSITIVE_INFINITY;
      for (const id of this.loadedSamplers.keys()) {
        if (protectedSet.has(id)) continue;
        const seq = this.lastUsedSeqMap.get(id) ?? 0;
        if (seq < oldestSeq) {
          oldestSeq = seq;
          oldestId = id;
        }
      }
      if (!oldestId) break;

      const victim = this.loadedSamplers.get(oldestId);
      try {
        victim?.dispose();
      } catch {
        // ignore dispose error
      }
      this.loadedSamplers.delete(oldestId);
      this.statusMap.delete(oldestId);
      this.progressMap.delete(oldestId);
      this.hdMap.delete(oldestId);
      this.lastUsedSeqMap.delete(oldestId);

      for (const [key, list] of this.activeSamplerHandles.entries()) {
        const remaining = list.filter((item) => item.instrument !== oldestId);
        if (remaining.length === 0) {
          this.activeSamplerHandles.delete(key);
        } else if (remaining.length !== list.length) {
          this.activeSamplerHandles.set(key, remaining);
        }
      }
    }
  }

  private emitStatus(): void {
    const snap = this.getStatusSnapshot();
    for (const listener of this.statusListeners) {
      listener(snap);
    }
  }

  private resolveChannelGainMultiplier(
    role: ResolvedKeyVoice['role'],
    channelId: string
  ): number {
    const roleGain = role === 'primary' ? this.channelGains.primary : this.channelGains.secondary;
    let trackGain = 1.0;
    if (channelId === 'track1' || channelId.endsWith('-1')) {
      trackGain = this.channelGains.track1;
    } else if (channelId === 'track2' || channelId.endsWith('-2')) {
      trackGain = this.channelGains.track2;
    }
    return roleGain * trackGain;
  }

  private applyLiveChannelGains(): void {
    for (const list of this.activeSamplerHandles.values()) {
      for (const item of list) {
        const baseRatio =
          item.role === 'layer' && item.channelId === 'live'
            ? Math.max(0, Math.min(1, this.routing.layerMix))
            : item.voiceGainRatio;
        const chGain = this.resolveChannelGainMultiplier(item.role, item.channelId);
        const nextScaledGain = Math.max(
          0.02,
          Math.min(
            1.5,
            baseRatio * getInstrumentGainScale(item.instrument) * item.gainMultiplier * chGain
          )
        );
        item.handle.setGainScale?.(nextScaledGain);
      }
    }
  }

  private updateToneEqTargets(immediate = false): void {
    if (!this.ctx || !this.toneLowShelf || !this.toneMidPeak || !this.toneHighShelf) {
      return;
    }
    const spec = PIANO_TONE_PROFILE_EQ[this.toneProfile] ?? PIANO_TONE_PROFILE_EQ.balanced;
    const liveSustainDown = this.sustainByChannel.get('live') ?? false;
    // 踩踏板仅做极克制的 +0.25 dB 低频共鸣微调，不再让左手发糊
    const sustainWarmBoost =
      liveSustainDown && !this.muted && this.getEffectivePrimaryInstrument() === 'grand_piano'
        ? 0.25
        : 0;
    const targetLow = spec.lowShelfDb + this.customEqOffset.lowDb + sustainWarmBoost;
    const targetMud = spec.mudCutDb;
    const targetMid = spec.midPeakDb + this.customEqOffset.midDb;
    const targetHigh = spec.highShelfDb + this.customEqOffset.highDb;
    const now = this.ctx.currentTime;

    if (immediate) {
      this.toneLowShelf.gain.setValueAtTime(targetLow, now);
      this.toneMudCut?.gain.setValueAtTime(targetMud, now);
      this.toneMidPeak.gain.setValueAtTime(targetMid, now);
      this.toneHighShelf.gain.setValueAtTime(targetHigh, now);
      return;
    }

    this.toneLowShelf.gain.setTargetAtTime(targetLow, now, 0.032);
    this.toneMudCut?.gain.setTargetAtTime(targetMud, now, 0.032);
    this.toneMidPeak.gain.setTargetAtTime(targetMid, now, 0.032);
    this.toneHighShelf.gain.setTargetAtTime(targetHigh, now, 0.032);
  }

  private ensureAudioGraph(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.instrumentBus = this.ctx.createGain();
      this.instrumentBus.gain.value = 1;

      const eqSpec = PIANO_TONE_PROFILE_EQ[this.toneProfile] ?? PIANO_TONE_PROFILE_EQ.balanced;

      // 超低频高通（36 Hz），滤除无用次声波能量让低音更紧实不轰鸣
      this.subHighpass = this.ctx.createBiquadFilter();
      this.subHighpass.type = 'highpass';
      this.subHighpass.frequency.value = 36;
      this.subHighpass.Q.value = 0.7;

      this.toneLowShelf = this.ctx.createBiquadFilter();
      this.toneLowShelf.type = 'lowshelf';
      this.toneLowShelf.frequency.value = 165;
      this.toneLowShelf.gain.value = eqSpec.lowShelfDb + this.customEqOffset.lowDb;

      // 低中频浑浊清理段（230 Hz, Q=1.6），彻底消除 C4 以下纸箱共振感
      this.toneMudCut = this.ctx.createBiquadFilter();
      this.toneMudCut.type = 'peaking';
      this.toneMudCut.frequency.value = 230;
      this.toneMudCut.Q.value = 1.6;
      this.toneMudCut.gain.value = eqSpec.mudCutDb;

      this.toneMidPeak = this.ctx.createBiquadFilter();
      this.toneMidPeak.type = 'peaking';
      this.toneMidPeak.frequency.value = 2800;
      this.toneMidPeak.Q.value = 1.1;
      this.toneMidPeak.gain.value = eqSpec.midPeakDb + this.customEqOffset.midDb;

      this.toneHighShelf = this.ctx.createBiquadFilter();
      this.toneHighShelf.type = 'highshelf';
      this.toneHighShelf.frequency.value = 7500;
      this.toneHighShelf.gain.value = eqSpec.highShelfDb + this.customEqOffset.highDb;

      this.reverb = new StereoConvolutionReverb(this.ctx, this.reverbPreset, this.reverbWet);

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -4;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 1.8;
      this.compressor.attack.value = 0.015;
      this.compressor.release.value = 0.22;

      if (typeof this.ctx.createWaveShaper === 'function') {
        this.softClipper = this.ctx.createWaveShaper();
        this.softClipper.curve = createSoftClipperCurve();
        this.softClipper.oversample = '2x';
      } else {
        this.softClipper = null;
      }

      // 静音硬锁始终处于母带链末端紧贴 ctx.destination
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

      this.instrumentBus.connect(this.subHighpass);
      this.subHighpass.connect(this.toneLowShelf);
      this.toneLowShelf.connect(this.toneMudCut);
      this.toneMudCut.connect(this.toneMidPeak);
      this.toneMidPeak.connect(this.toneHighShelf);
      this.toneHighShelf.connect(this.reverb.input);
      this.reverb.output.connect(this.compressor);
      if (this.softClipper) {
        this.compressor.connect(this.softClipper);
        this.softClipper.connect(this.masterGain);
      } else {
        this.compressor.connect(this.masterGain);
      }
      this.masterGain.connect(this.ctx.destination);

      // 轻量立体声母带峰值监测分支（供第二棒混音台电平表使用，仅在环境支持时挂载）
      if (
        typeof this.ctx.createChannelSplitter === 'function' &&
        typeof this.ctx.createAnalyser === 'function'
      ) {
        this.meterSplitter = this.ctx.createChannelSplitter(2);
        this.analyserL = this.ctx.createAnalyser();
        this.analyserR = this.ctx.createAnalyser();
        this.analyserL.fftSize = 256;
        this.analyserR.fftSize = 256;
        this.meterScratchL = new Float32Array(new ArrayBuffer(this.analyserL.fftSize * 4));
        this.meterScratchR = new Float32Array(new ArrayBuffer(this.analyserR.fftSize * 4));
        this.masterGain.connect(this.meterSplitter);
        this.meterSplitter.connect(this.analyserL, 0);
        this.meterSplitter.connect(this.analyserR, 1);
      } else {
        this.meterSplitter = null;
        this.analyserL = null;
        this.analyserR = null;
        this.meterScratchL = null;
        this.meterScratchR = null;
      }

      this.fallbackSynth.attachExternalBus(this.ctx, this.instrumentBus);
      this.fallbackSynth.setMuted(this.muted);
      if (!this.unregisterContextResolver) {
        this.unregisterContextResolver = sharedMobileAudioUnlocker.registerContextResolver(
          this.boundContextResolver
        );
      }
    }

    if (this.ctx.state !== 'running') {
      sharedMobileAudioUnlocker.wakeAudioContextSync(this.ctx);
    }
    return this.ctx;
  }

  /**
   * 同步手势破冰解锁（必须在用户点击/触控事件首行、任何 await/setTimeout 前调用）
   * 严禁改写 this.muted 或 masterGain 静音硬锁。
   */
  unlockSync(): AudioContext | null {
    let resolvedCtx: AudioContext | null = null;
    sharedMobileAudioUnlocker.unlockSync(() => {
      resolvedCtx = this.ensureAudioGraph();
      return resolvedCtx;
    });
    if (!this.muted && resolvedCtx) {
      void this.ensureInstrumentLoaded(this.routing.primaryInstrument);
    }
    return resolvedCtx;
  }

  async unlock(): Promise<void> {
    const ctx = this.unlockSync();
    if (ctx && ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        // ignore deferred resume failure outside gesture
      }
    }
    if (!this.muted) {
      void this.ensureInstrumentLoaded(this.routing.primaryInstrument);
    }
  }

  preloadActive(): void {
    const ctx = this.ensureAudioGraph();
    if (!ctx) return;
    void this.ensureInstrumentLoaded(this.routing.primaryInstrument);
    if (this.routing.layerEnabled) {
      void this.ensureInstrumentLoaded(this.routing.layerInstrument);
    }
    if (this.routing.splitEnabled) {
      void this.ensureInstrumentLoaded(this.routing.leftInstrument);
    }
  }

  /**
   * 回放 / 叠录前预加载涉及的全部真采样乐器，并将其加入 LRU 保护集防止中途淘汰降级
   */
  async preloadInstruments(ids: InstrumentId[], timeoutMs = 4000): Promise<void> {
    const unique = Array.from(new Set(ids)).filter((id) => id !== 'percussion');
    this.pinnedPlaybackInstruments = new Set(unique);
    if (unique.length === 0) return;
    const ctx = this.ensureAudioGraph();
    if (!ctx) return;

    const loadAll = Promise.all(unique.map((id) => this.ensureInstrumentLoaded(id)));
    if (typeof window === 'undefined' || timeoutMs <= 0) {
      await loadAll;
      return;
    }
    let timerId: number | undefined;
    const timeout = new Promise<void>((resolve) => {
      timerId = window.setTimeout(resolve, timeoutMs);
    });
    try {
      await Promise.race([loadAll, timeout]);
    } finally {
      if (timerId !== undefined) window.clearTimeout(timerId);
    }
  }

  clearPinnedPlaybackInstruments(): void {
    this.pinnedPlaybackInstruments.clear();
  }

  /**
   * 引擎底层测评硬静音锁：
   * 锁定后任何 setMuted(false) / 音色切换 / 预设加载均无法解除静音，masterGain 强制维持 0。
   */
  setAssessmentHardMute(locked: boolean): void {
    const changed = this.assessmentHardMute !== locked;
    this.assessmentHardMute = locked;
    if (locked) {
      this.setMuted(true);
    }
    if (changed) {
      for (const listener of this.hardMuteListeners) {
        listener(locked);
      }
    }
  }

  isAssessmentHardMuted(): boolean {
    return this.assessmentHardMute;
  }

  setMuted(muted: boolean): void {
    const effectiveMuted = this.assessmentHardMute ? true : muted;
    this.muted = effectiveMuted;
    this.fallbackSynth.setMuted(effectiveMuted);
    if (effectiveMuted) {
      this.reverb?.setSustainWetBoost(0);
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(effectiveMuted ? 0 : this.masterVolume, now);
    }
    this.updateToneEqTargets(true);
    if (effectiveMuted) {
      this.stopAll(true);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    this.fallbackSynth.setVolume(this.masterVolume);
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  setToneProfile(profile: PianoToneProfile): void {
    if (this.toneProfile === profile) return;
    this.toneProfile = profile;
    this.updateToneEqTargets(false);
    // 确保即便切换音色性格也不会绕过静音硬锁
    if (this.muted && this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
    }
  }

  getToneProfile(): PianoToneProfile {
    return this.toneProfile;
  }

  setCustomEqOffset(offset: CustomEqOffset): void {
    const clampDb = (v: number) =>
      Number.isFinite(v) ? Math.max(-6, Math.min(6, v)) : 0;
    this.customEqOffset = {
      lowDb: clampDb(offset.lowDb),
      midDb: clampDb(offset.midDb),
      highDb: clampDb(offset.highDb),
    };
    this.updateToneEqTargets(false);
    if (this.muted && this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
    }
  }

  getCustomEqOffset(): CustomEqOffset {
    return { ...this.customEqOffset };
  }

  setChannelGains(gains: Partial<ChannelGainMap>): void {
    const clampGain = (v: number | undefined, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1.5, v)) : fallback;
    this.channelGains = {
      primary: clampGain(gains.primary, this.channelGains.primary),
      secondary: clampGain(gains.secondary, this.channelGains.secondary),
      track1: clampGain(gains.track1, this.channelGains.track1),
      track2: clampGain(gains.track2, this.channelGains.track2),
    };
    this.applyLiveChannelGains();
  }

  getChannelGains(): ChannelGainMap {
    return { ...this.channelGains };
  }

  setMechanicalNoiseLevels(opts: Partial<MechanicalNoiseLevels>): void {
    const clampLevel = (v: number | undefined, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1.5, v)) : fallback;
    this.mechanicalNoiseLevels = {
      releaseGain: clampLevel(opts.releaseGain, this.mechanicalNoiseLevels.releaseGain),
      pedalGain: clampLevel(opts.pedalGain, this.mechanicalNoiseLevels.pedalGain),
    };
    for (const sampler of this.loadedSamplers.values()) {
      sampler.setReleaseNoiseGain(this.mechanicalNoiseLevels.releaseGain);
    }
  }

  getMechanicalNoiseLevels(): MechanicalNoiseLevels {
    return { ...this.mechanicalNoiseLevels };
  }

  getMasterPeakLevels(): MasterPeakLevels {
    if (
      this.muted ||
      this.assessmentHardMute ||
      !this.analyserL ||
      !this.analyserR ||
      !this.meterScratchL ||
      !this.meterScratchR
    ) {
      return { left: 0, right: 0 };
    }
    const readPeak = (analyser: AnalyserNode, buf: Float32Array<ArrayBuffer>): number => {
      if (typeof analyser.getFloatTimeDomainData !== 'function') return 0;
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        const abs = Math.abs(buf[i]);
        if (abs > peak) peak = abs;
      }
      return Math.max(0, Math.min(1, peak));
    };
    return {
      left: readPeak(this.analyserL, this.meterScratchL),
      right: readPeak(this.analyserR, this.meterScratchR),
    };
  }

  setReverb(preset: ReverbPresetId, wet: number): void {
    this.reverbPreset = preset;
    this.reverbWet = Math.max(0, Math.min(0.8, wet));
    this.reverb?.setReverb(preset, this.reverbWet);
  }

  setReverbPreset(preset: ReverbPresetId): void {
    this.reverbPreset = preset;
    this.reverb?.setPreset(preset);
  }

  setReverbWet(wet: number): void {
    this.reverbWet = Math.max(0, Math.min(0.8, wet));
    this.reverb?.setWet(this.reverbWet);
  }

  getReverbPreset(): ReverbPresetId {
    return this.reverbPreset;
  }

  getReverbWet(): number {
    return this.reverbWet;
  }

  isForceGrandPianoOnly(): boolean {
    return this.forceGrandPianoOnly;
  }

  async loadCustomIR(url: string): Promise<boolean> {
    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.reverb) return false;
    return this.reverb.loadCustomIR(url);
  }

  setRouting(next: InstrumentRoutingConfig): void {
    const prevLayerMix = this.routing.layerMix;
    this.routing = { ...next };
    if (Math.abs(next.layerMix - prevLayerMix) > 0.001) {
      this.applyLiveChannelGains();
    }
    if (this.ctx) {
      void this.ensureInstrumentLoaded(this.routing.primaryInstrument);
      if (this.routing.layerEnabled) {
        void this.ensureInstrumentLoaded(this.routing.layerInstrument);
      }
      if (this.routing.splitEnabled) {
        void this.ensureInstrumentLoaded(this.routing.leftInstrument);
      }
    }
    this.emitStatus();
  }

  getRouting(): InstrumentRoutingConfig {
    return { ...this.routing };
  }

  setForceGrandPianoOnly(force: boolean): void {
    this.forceGrandPianoOnly = force;
    if (force && this.ctx) {
      void this.ensureInstrumentLoaded('grand_piano');
    }
    this.emitStatus();
  }

  isSustainDown(channelId = 'live'): boolean {
    return this.sustainByChannel.get(channelId) ?? false;
  }

  setSustain(down: boolean, channelId = 'live'): void {
    const wasDown = this.sustainByChannel.get(channelId) ?? false;
    this.sustainByChannel.set(channelId, down);
    this.fallbackSynth.setSustain(down, channelId);

    if (channelId === 'live') {
      const isGrand = this.getEffectivePrimaryInstrument() === 'grand_piano';
      if (!this.muted && isGrand) {
        if (!wasDown && down) {
          const grandSampler = this.loadedSamplers.get('grand_piano');
          const pedalVol = this.mechanicalNoiseLevels.pedalGain * 0.16;
          if (pedalVol > 0.001) {
            grandSampler?.playPedalSample('down', pedalVol);
          }
          this.reverb?.setSustainWetBoost(0.06);
        } else if (wasDown && !down) {
          this.reverb?.setSustainWetBoost(0);
        }
        this.updateToneEqTargets(false);
      } else {
        this.reverb?.setSustainWetBoost(0);
        this.updateToneEqTargets(true);
      }
    }

    if (wasDown && !down) {
      for (const [key, list] of this.activeSamplerHandles.entries()) {
        const remaining = list.filter((item) => {
          if (item.channelId === channelId && item.sustained) {
            try {
              item.handle.stop(false);
            } catch {
              // ignore stopped handle
            }
            return false;
          }
          return true;
        });
        if (remaining.length === 0) {
          this.activeSamplerHandles.delete(key);
        } else {
          this.activeSamplerHandles.set(key, remaining);
        }
      }
    }
  }

  stopChannel(channelId: string, immediate = true): void {
    for (const [key, list] of this.activeSamplerHandles.entries()) {
      const remaining = list.filter((item) => {
        if (item.channelId === channelId) {
          try {
            item.handle.stop(immediate);
          } catch {
            // ignore
          }
          return false;
        }
        return true;
      });
      if (remaining.length === 0) {
        this.activeSamplerHandles.delete(key);
      } else {
        this.activeSamplerHandles.set(key, remaining);
      }
    }
    this.fallbackSynth.stopChannel(channelId, immediate);
    this.sustainByChannel.delete(channelId);
    if (channelId === 'live') {
      this.reverb?.setSustainWetBoost(0);
      this.updateToneEqTargets(immediate);
    }
  }

  noteOn(
    midi: number,
    velocity = 88,
    overrideInstrument?: InstrumentId,
    gainMultiplier = 1.0,
    channelId = 'live'
  ): void {
    if (this.muted || velocity <= 0) return;
    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.instrumentBus) return;

    const effectiveRouting = this.forceGrandPianoOnly ? DEFAULT_ROUTING_CONFIG : this.routing;
    const voices: ResolvedKeyVoice[] = overrideInstrument
      ? [{ role: 'primary', instrument: overrideInstrument, gainRatio: 1.0 }]
      : resolveKeyVoices(midi, effectiveRouting);

    const groupKey = overrideInstrument
      ? `${channelId}:${midi}:ovr:${overrideInstrument}`
      : `${channelId}:${midi}`;
    const channelSustainDown = this.sustainByChannel.get(channelId) ?? false;

    // 同音复击柔化处理：踩踏板允许同一音高最多保留 2 次击键（按 strikeId 整组裁剪，避免只杀主音色留下副弦乐）
    const existing = this.activeSamplerHandles.get(groupKey);
    const retainedHandles: Array<{
      handle: LocalNoteHandle;
      instrument: InstrumentId;
      role: ResolvedKeyVoice['role'];
      strikeId: number;
      sustained: boolean;
      channelId: string;
      voiceGainRatio: number;
      gainMultiplier: number;
    }> = [];

    if (existing && existing.length > 0) {
      if (channelSustainDown) {
        const distinctStrikeIds: number[] = [];
        for (const item of existing) {
          if (!distinctStrikeIds.includes(item.strikeId)) {
            distinctStrikeIds.push(item.strikeId);
          }
        }
        const evictIds = new Set<number>();
        while (distinctStrikeIds.length > 1) {
          const oldestStrike = distinctStrikeIds.shift();
          if (oldestStrike !== undefined) {
            evictIds.add(oldestStrike);
          }
        }
        for (const item of existing) {
          if (evictIds.has(item.strikeId)) {
            try {
              if (item.handle.softFadeOut) {
                item.handle.softFadeOut(0.045);
              } else {
                item.handle.stop(true);
              }
            } catch {
              // ignore
            }
          } else {
            retainedHandles.push(item);
          }
        }
      } else {
        for (const item of existing) {
          try {
            if (item.handle.softFadeOut) {
              item.handle.softFadeOut(0.042);
            } else {
              item.handle.stop(true);
            }
          } catch {
            // ignore
          }
        }
      }
      this.activeSamplerHandles.delete(groupKey);
    }

    const strikeId = this.nextStrikeId++;
    const newHandles = [...retainedHandles];

    for (const voice of voices) {
      const chGain = this.resolveChannelGainMultiplier(voice.role, channelId);
      const scaledGain = Math.max(
        0.02,
        Math.min(
          1.5,
          voice.gainRatio * getInstrumentGainScale(voice.instrument) * gainMultiplier * chGain
        )
      );
      const sampler =
        this.statusMap.get(voice.instrument) === 'ready'
          ? this.loadedSamplers.get(voice.instrument)
          : undefined;

      if (sampler) {
        this.touchSamplerAccess(voice.instrument);
        try {
          const handle = sampler.start({
            note: midi,
            velocity,
            gainScale: scaledGain,
          });
          if (handle) {
            newHandles.push({
              handle,
              instrument: voice.instrument,
              role: voice.role,
              strikeId,
              sustained: false,
              channelId,
              voiceGainRatio: voice.gainRatio,
              gainMultiplier,
            });
            continue;
          }
        } catch {
          // 解码节点异常时无缝回退本地柔化合成器
        }
      } else {
        // 严禁在 noteOn 高频路径内部触发网络重试风暴；由加载管线或退避冷却窗口统一控制
      }

      this.fallbackSynth.noteOn(
        midi,
        velocity,
        voice.instrument,
        scaledGain,
        `${groupKey}:${voice.role}`,
        channelId
      );
    }

    if (newHandles.length > 0) {
      this.activeSamplerHandles.set(groupKey, newHandles);
    }
  }

  noteOff(midi: number, overrideInstrument?: InstrumentId, channelId = 'live'): void {
    const groupKey = overrideInstrument
      ? `${channelId}:${midi}:ovr:${overrideInstrument}`
      : `${channelId}:${midi}`;
    const channelSustainDown = this.sustainByChannel.get(channelId) ?? false;

    const list = this.activeSamplerHandles.get(groupKey);
    if (list) {
      const remaining = list.filter((item) => {
        const supportsSustain =
          INSTRUMENT_CATALOG.find((c) => c.id === item.instrument)?.supportsSustain ?? true;
        if (channelSustainDown && supportsSustain) {
          item.sustained = true;
          item.handle.setSustained?.(true);
          return true;
        }
        try {
          item.handle.stop(false);
        } catch {
          // ignore
        }
        return false;
      });
      if (remaining.length === 0) {
        this.activeSamplerHandles.delete(groupKey);
      } else {
        this.activeSamplerHandles.set(groupKey, remaining);
      }
    }

    this.fallbackSynth.releaseGroupPrefix(groupKey, channelId);
  }

  playDemoNote(midi: number, durationSec = 0.45, velocity = 82): void {
    if (this.muted) return;
    const override = this.forceGrandPianoOnly ? 'grand_piano' : undefined;
    this.noteOn(midi, velocity, override, 0.92, 'demo');
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        this.noteOff(midi, override, 'demo');
      }, Math.max(90, durationSec * 1000));
    }
  }

  cancelActivePreview(): void {
    if (typeof window !== 'undefined') {
      for (const tid of this.previewTimers) {
        window.clearTimeout(tid);
      }
    }
    this.previewTimers.clear();
    this.stopChannel('preview', true);
  }

  private schedulePreviewTimer(fn: () => void, delayMs: number): void {
    if (typeof window === 'undefined') return;
    const tid = window.setTimeout(() => {
      this.previewTimers.delete(tid);
      fn();
    }, delayMs);
    this.previewTimers.add(tid);
  }

  previewInstrumentChord(instrumentId: InstrumentId): void {
    if (this.muted || typeof window === 'undefined') return;
    this.cancelActivePreview();
    this.touchSamplerAccess(instrumentId);
    this.unlockSync();
    const notes =
      instrumentId === 'percussion' ? [...PERCUSSION_PREVIEW_NOTES] : [60, 64, 67, 71];
    const releaseMs = instrumentId === 'percussion' ? 220 : 650;
    notes.forEach((midi, idx) => {
      const triggerNote = () => {
        if (this.muted) return;
        this.noteOn(midi, 76, instrumentId, 0.85, 'preview');
        this.schedulePreviewTimer(() => {
          this.noteOff(midi, instrumentId, 'preview');
        }, releaseMs);
      };
      if (idx === 0) {
        triggerNote();
      } else {
        this.schedulePreviewTimer(triggerNote, idx * 75);
      }
    });
  }

  /**
   * 按当前完整路由（Primary + Layer + Split）试听，先取消前序试听且释放不受外部延音踏板锁死
   */
  previewActiveRouting(): void {
    if (this.muted || typeof window === 'undefined') return;
    this.cancelActivePreview();
    this.unlockSync();

    const effective = this.forceGrandPianoOnly ? DEFAULT_ROUTING_CONFIG : this.routing;
    this.touchSamplerAccess(effective.primaryInstrument);
    if (effective.layerEnabled) {
      this.touchSamplerAccess(effective.layerInstrument);
    }
    if (effective.splitEnabled) {
      this.touchSamplerAccess(effective.leftInstrument);
    }

    let sequence: Array<{ midi: number; delayMs: number; releaseMs: number; velocity: number }>;
    if (effective.splitEnabled) {
      const splitPt = effective.splitPointMidi;
      const bassLow = Math.max(36, splitPt - 12);
      const bassFifth = Math.max(40, splitPt - 5);
      sequence = [
        { midi: bassLow, delayMs: 0, releaseMs: 720, velocity: 78 },
        { midi: bassFifth, delayMs: 70, releaseMs: 650, velocity: 72 },
        { midi: splitPt, delayMs: 145, releaseMs: 650, velocity: 78 },
        { midi: splitPt + 4, delayMs: 220, releaseMs: 650, velocity: 76 },
        { midi: splitPt + 7, delayMs: 295, releaseMs: 650, velocity: 80 },
      ];
    } else if (effective.primaryInstrument === 'percussion') {
      sequence = PERCUSSION_PREVIEW_NOTES.map((midi, idx) => ({
        midi,
        delayMs: idx * 75,
        releaseMs: 220,
        velocity: 80,
      }));
    } else {
      sequence = [60, 64, 67, 71].map((midi, idx) => ({
        midi,
        delayMs: idx * 75,
        releaseMs: 650,
        velocity: 76,
      }));
    }

    for (const item of sequence) {
      const triggerNote = () => {
        if (this.muted) return;
        this.noteOn(item.midi, item.velocity, undefined, 0.85, 'preview');
        this.schedulePreviewTimer(() => {
          this.noteOff(item.midi, undefined, 'preview');
        }, item.releaseMs);
      };
      if (item.delayMs === 0) {
        triggerNote();
      } else {
        this.schedulePreviewTimer(triggerNote, item.delayMs);
      }
    }
  }

  stopAll(immediate = false): void {
    this.cancelActivePreview();
    for (const list of this.activeSamplerHandles.values()) {
      for (const item of list) {
        try {
          item.handle.stop(immediate);
        } catch {
          // ignore
        }
      }
    }
    this.activeSamplerHandles.clear();

    for (const sampler of this.loadedSamplers.values()) {
      try {
        sampler.stop(immediate);
      } catch {
        // ignore
      }
    }

    this.fallbackSynth.stopAll(immediate);
    this.sustainByChannel.clear();
    this.reverb?.setSustainWetBoost(0);
    this.updateToneEqTargets(immediate);
  }

  dispose(): void {
    this.stopAll(true);
    this.unregisterContextResolver?.();
    this.unregisterContextResolver = null;
    for (const sampler of this.loadedSamplers.values()) {
      try {
        sampler.dispose();
      } catch {
        // ignore
      }
    }
    this.loadedSamplers.clear();
    this.loadingPromises.clear();
    this.statusMap.clear();
    this.progressMap.clear();
    this.hdMap.clear();
    this.failedBackoffMap.clear();
    this.pinnedPlaybackInstruments.clear();
    this.lastUsedSeqMap.clear();
    this.reverb?.dispose();
    this.fallbackSynth.dispose();
    try {
      this.instrumentBus?.disconnect();
      this.subHighpass?.disconnect();
      this.toneLowShelf?.disconnect();
      this.toneMudCut?.disconnect();
      this.toneMidPeak?.disconnect();
      this.toneHighShelf?.disconnect();
      this.compressor?.disconnect();
      this.softClipper?.disconnect();
      this.masterGain?.disconnect();
      this.meterSplitter?.disconnect();
      this.analyserL?.disconnect();
      this.analyserR?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.instrumentBus = null;
    this.subHighpass = null;
    this.toneLowShelf = null;
    this.toneMudCut = null;
    this.toneMidPeak = null;
    this.toneHighShelf = null;
    this.reverb = null;
    this.compressor = null;
    this.softClipper = null;
    this.masterGain = null;
    this.meterSplitter = null;
    this.analyserL = null;
    this.analyserR = null;
    this.meterScratchL = null;
    this.meterScratchR = null;
    this.emitStatus();
  }

  private recordInstrumentLoadFailure(id: InstrumentId): void {
    const prev = this.failedBackoffMap.get(id);
    const failCount = (prev?.failCount ?? 0) + 1;
    const backoffDelays = [15_000, 30_000, 60_000];
    const delayMs = backoffDelays[Math.min(backoffDelays.length - 1, failCount - 1)];
    this.failedBackoffMap.set(id, {
      failCount,
      nextRetryAt: Date.now() + delayMs,
    });
  }

  private async ensureInstrumentLoaded(id: InstrumentId): Promise<void> {
    if (id === 'percussion') {
      // 打击乐由内置 Web Audio 纯合成引擎实时驱动，无需加载外部样本
      this.statusMap.set(id, 'ready');
      this.progressMap.set(id, 100);
      this.hdMap.set(id, { hdLayersReady: true, hdProgress: 100 });
      this.emitStatus();
      return;
    }

    const existingStatus = this.statusMap.get(id);
    if (existingStatus === 'ready') {
      this.touchSamplerAccess(id);
      return;
    }
    const inflight = this.loadingPromises.get(id);
    if (inflight) return inflight;

    const failState = this.failedBackoffMap.get(id);
    if (failState && Date.now() < failState.nextRetryAt) {
      if (existingStatus !== 'fallback') {
        this.statusMap.set(id, 'fallback');
        this.emitStatus();
      }
      return;
    }

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.instrumentBus) {
      this.statusMap.set(id, 'fallback');
      this.emitStatus();
      return;
    }

    this.evictLeastRecentlyUsedSamplers(id, MAX_RESIDENT_SAMPLERS - 1);

    this.statusMap.set(id, 'loading');
    this.progressMap.set(id, 5);
    this.hdMap.set(id, { hdLayersReady: false, hdProgress: 0 });
    this.emitStatus();

    const baseSpec = LOCAL_SAMPLE_PACKS[id];
    const useLowMemGrand = id === 'grand_piano' && isLowMemoryOrMobileDevice();
    const spec =
      useLowMemGrand && baseSpec.velocityLayers
        ? {
            ...baseSpec,
            velocityLayers: baseSpec.velocityLayers.filter(
              (l) => l.id === (baseSpec.defaultLayer ?? 'medium')
            ),
          }
        : baseSpec;
    const sampler = new LocalMultiSampler(
      ctx,
      this.instrumentBus,
      spec,
      AUDIO_CONFIG.samplesBaseUrl,
      (loaded, total) => {
        if (total > 0) {
          const pct = Math.min(99, Math.round((loaded / total) * 100));
          this.progressMap.set(id, pct);
          this.emitStatus();
        }
      },
      (hdSnap) => {
        this.hdMap.set(id, hdSnap);
        this.emitStatus();
      },
      () => this.muted || this.assessmentHardMute
    );
    sampler.setReleaseNoiseGain(this.mechanicalNoiseLevels.releaseGain);

    const task = (async () => {
      let timeoutTimer: number | undefined;
      try {
        const timeoutPromise = new Promise<boolean>((resolve) => {
          timeoutTimer = window.setTimeout(() => {
            sampler.dispose();
            resolve(false);
          }, AUDIO_CONFIG.loadTimeoutMs);
        });
        const loadedOk = await Promise.race([sampler.load(), timeoutPromise]);
        if (timeoutTimer !== undefined) {
          window.clearTimeout(timeoutTimer);
        }

        if (!loadedOk) {
          sampler.dispose();
          this.recordInstrumentLoadFailure(id);
          this.statusMap.set(id, 'fallback');
          this.progressMap.set(id, 0);
          this.hdMap.set(id, { hdLayersReady: false, hdProgress: 0 });
          this.emitStatus();
          return;
        }

        this.failedBackoffMap.delete(id);
        this.loadedSamplers.set(id, sampler);
        this.touchSamplerAccess(id);
        this.evictLeastRecentlyUsedSamplers(id);
        this.statusMap.set(id, 'ready');
        this.progressMap.set(id, 100);
        this.hdMap.set(id, sampler.getHdProgressSnapshot());
        this.emitStatus();
      } catch {
        sampler.dispose();
        this.recordInstrumentLoadFailure(id);
        this.statusMap.set(id, 'fallback');
        this.progressMap.set(id, 0);
        this.hdMap.set(id, { hdLayersReady: false, hdProgress: 0 });
        this.emitStatus();
      } finally {
        if (timeoutTimer !== undefined) {
          window.clearTimeout(timeoutTimer);
        }
        this.loadingPromises.delete(id);
      }
    })();

    this.loadingPromises.set(id, task);
    return task;
  }
}

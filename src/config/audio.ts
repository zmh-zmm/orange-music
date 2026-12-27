import type { LocalSamplePackSpec } from '../engine/audio/local-sampler';
import type { VelocityLayerId } from '../engine/audio/piano-acoustics';

/**
 * 音频采样、声学母带音色与混响预设全局配置（纯 TS，100% 本地同源 MP3 采样，零外网依赖）
 */

export type InstrumentId =
  | 'grand_piano'
  | 'electric_piano'
  | 'strings'
  | 'organ'
  | 'celesta'
  | 'percussion';

export type ReverbPresetId = 'dry' | 'studio' | 'hall' | 'concert' | 'golden';

export type PianoToneProfile = 'warm' | 'balanced' | 'bright';

export type AudioEngineLoadStatus = 'idle' | 'loading' | 'ready' | 'fallback';

export type MemoryPresetId = 'M1' | 'M2' | 'M3' | 'M4';

export interface ToneProfileEqSpec {
  id: PianoToneProfile;
  lowShelfDb: number;
  mudCutDb: number;
  midPeakDb: number;
  highShelfDb: number;
}

export interface InstrumentCatalogEntry {
  id: InstrumentId;
  defaultVelocity: number;
  supportsSustain: boolean;
  /** 是否在作为左手/副音色时适当衰减增益以免掩盖主钢琴 */
  defaultGainScale: number;
}

export interface ReverbPresetSpec {
  id: ReverbPresetId;
  defaultWet: number;
  durationSec: number;
  preDelaySec: number;
  damping: number;
  earlyMix: number;
}

export interface CustomEqOffsetConfig {
  lowDb: number;
  midDb: number;
  highDb: number;
}

export interface ChannelGainConfig {
  primary: number;
  secondary: number;
  track1: number;
  track2: number;
}

export interface MechanicalNoiseConfig {
  releaseGain: number;
  pedalGain: number;
}

export const DEFAULT_CUSTOM_EQ_OFFSET: CustomEqOffsetConfig = {
  lowDb: 0,
  midDb: 0,
  highDb: 0,
};

export const DEFAULT_CHANNEL_GAINS: ChannelGainConfig = {
  primary: 1,
  secondary: 1,
  track1: 1,
  track2: 1,
};

export const DEFAULT_MECHANICAL_NOISE: MechanicalNoiseConfig = {
  releaseGain: 0.55,
  pedalGain: 0.5,
};

export interface InstrumentPresetConfig {
  id: MemoryPresetId;
  nameZh: string;
  nameEn: string;
  primaryInstrument: InstrumentId;
  layerEnabled: boolean;
  layerInstrument: InstrumentId;
  layerMix: number;
  splitEnabled: boolean;
  splitPointMidi: number;
  leftInstrument: InstrumentId;
  reverbPreset: ReverbPresetId;
  reverbWet: number;
  toneProfile?: PianoToneProfile;
  customEqOffset?: CustomEqOffsetConfig;
  channelGains?: ChannelGainConfig;
  mechanicalNoise?: MechanicalNoiseConfig;
}

export const AUDIO_CONFIG = {
  /** 同源本地 MP3 真采样路径（零海外 CDN 依赖，PWA 离线可用） */
  samplesBaseUrl: '/samples/',
  /** 本地解码超时兜底阈值 */
  loadTimeoutMs: 12_000,
};

export const PIANO_TONE_PROFILE_EQ: Record<PianoToneProfile, ToneProfileEqSpec> = {
  warm: { id: 'warm', lowShelfDb: 0.6, mudCutDb: -0.8, midPeakDb: -0.6, highShelfDb: -2.0 },
  balanced: { id: 'balanced', lowShelfDb: 0.0, mudCutDb: -1.2, midPeakDb: 0.4, highShelfDb: 0.5 },
  bright: { id: 'bright', lowShelfDb: -0.4, mudCutDb: -1.6, midPeakDb: 1.2, highShelfDb: 2.2 },
};

const GRAND_PIANO_LAYER_NOTES: Record<number, string> = {
  21: 'A0.mp3',
  24: 'C1.mp3',
  27: 'Ds1.mp3',
  30: 'Fs1.mp3',
  33: 'A1.mp3',
  36: 'C2.mp3',
  39: 'Ds2.mp3',
  42: 'Fs2.mp3',
  45: 'A2.mp3',
  48: 'C3.mp3',
  51: 'Ds3.mp3',
  54: 'Fs3.mp3',
  57: 'A3.mp3',
  60: 'C4.mp3',
  63: 'Ds4.mp3',
  66: 'Fs4.mp3',
  69: 'A4.mp3',
  72: 'C5.mp3',
  75: 'Ds5.mp3',
  78: 'Fs5.mp3',
  81: 'A5.mp3',
  84: 'C6.mp3',
  87: 'Ds6.mp3',
  90: 'Fs6.mp3',
  93: 'A6.mp3',
  96: 'C7.mp3',
  99: 'Ds7.mp3',
  102: 'Fs7.mp3',
  105: 'A7.mp3',
};

const GRAND_PIANO_MEDIUM_FALLBACK_NOTES: Record<number, string> = Object.fromEntries(
  Object.entries(GRAND_PIANO_LAYER_NOTES).map(([midi, file]) => [midi, `medium/${file}`])
);

const GRAND_PIANO_RELEASE_NOTES: Record<number, string> = {
  24: 'release/C1.mp3',
  36: 'release/C2.mp3',
  48: 'release/C3.mp3',
  60: 'release/C4.mp3',
  72: 'release/C5.mp3',
  84: 'release/C6.mp3',
};

const SECONDARY_MINOR_THIRD_NOTES: Record<number, string> = {
  36: 'C2.mp3',
  39: 'Eb2.mp3',
  42: 'Gb2.mp3',
  45: 'A2.mp3',
  48: 'C3.mp3',
  51: 'Eb3.mp3',
  54: 'Gb3.mp3',
  57: 'A3.mp3',
  60: 'C4.mp3',
  63: 'Eb4.mp3',
  66: 'Gb4.mp3',
  69: 'A4.mp3',
  72: 'C5.mp3',
  75: 'Eb5.mp3',
  78: 'Gb5.mp3',
  81: 'A5.mp3',
  84: 'C6.mp3',
};

const GRAND_PIANO_DEFAULT_LAYER: VelocityLayerId = 'medium';

export const LOCAL_SAMPLE_PACKS: Record<InstrumentId, LocalSamplePackSpec> = {
  grand_piano: {
    id: 'grand_piano',
    mode: 'pitched',
    supportsSustain: true,
    defaultLayer: GRAND_PIANO_DEFAULT_LAYER,
    notes: GRAND_PIANO_MEDIUM_FALLBACK_NOTES,
    velocityLayers: [
      { id: 'soft', subDir: 'soft', notes: GRAND_PIANO_LAYER_NOTES },
      { id: 'medium', subDir: 'medium', notes: GRAND_PIANO_LAYER_NOTES },
      { id: 'loud', subDir: 'loud', notes: GRAND_PIANO_LAYER_NOTES },
    ],
    releaseSamples: GRAND_PIANO_RELEASE_NOTES,
    pedals: {
      down: 'pedals/down.mp3',
    },
  },
  electric_piano: {
    id: 'electric_piano',
    mode: 'pitched',
    supportsSustain: true,
    notes: { ...SECONDARY_MINOR_THIRD_NOTES },
  },
  strings: {
    id: 'strings',
    mode: 'pitched',
    supportsSustain: true,
    notes: { ...SECONDARY_MINOR_THIRD_NOTES },
  },
  organ: {
    id: 'organ',
    mode: 'pitched',
    supportsSustain: true,
    notes: { ...SECONDARY_MINOR_THIRD_NOTES },
  },
  celesta: {
    id: 'celesta',
    mode: 'pitched',
    supportsSustain: true,
    notes: { ...SECONDARY_MINOR_THIRD_NOTES },
  },
  percussion: {
    id: 'percussion',
    mode: 'oneshot',
    supportsSustain: false,
    slots: [],
  },
};

export const INSTRUMENT_CATALOG: InstrumentCatalogEntry[] = [
  {
    id: 'grand_piano',
    defaultVelocity: 92,
    supportsSustain: true,
    defaultGainScale: 1.0,
  },
  {
    id: 'electric_piano',
    defaultVelocity: 88,
    supportsSustain: true,
    defaultGainScale: 0.92,
  },
  {
    id: 'strings',
    defaultVelocity: 78,
    supportsSustain: true,
    defaultGainScale: 0.72,
  },
  {
    id: 'organ',
    defaultVelocity: 82,
    supportsSustain: true,
    defaultGainScale: 0.78,
  },
  {
    id: 'celesta',
    defaultVelocity: 90,
    supportsSustain: true,
    defaultGainScale: 0.9,
  },
  {
    id: 'percussion',
    defaultVelocity: 96,
    supportsSustain: false,
    defaultGainScale: 0.95,
  },
];

export const REVERB_PRESETS: ReverbPresetSpec[] = [
  { id: 'dry', defaultWet: 0, durationSec: 0, preDelaySec: 0, damping: 0.5, earlyMix: 0 },
  {
    id: 'studio',
    defaultWet: 0.18,
    durationSec: 0.95,
    preDelaySec: 0.012,
    damping: 0.42,
    earlyMix: 0.55,
  },
  {
    id: 'hall',
    defaultWet: 0.34,
    durationSec: 1.55,
    preDelaySec: 0.02,
    damping: 0.32,
    earlyMix: 0.45,
  },
  {
    id: 'concert',
    defaultWet: 0.44,
    durationSec: 2.2,
    preDelaySec: 0.028,
    damping: 0.26,
    earlyMix: 0.38,
  },
  {
    id: 'golden',
    defaultWet: 0.56,
    durationSec: 3.2,
    preDelaySec: 0.036,
    damping: 0.18,
    earlyMix: 0.32,
  },
];

export const DEFAULT_MEMORY_PRESETS: InstrumentPresetConfig[] = [
  {
    id: 'M1',
    nameZh: '独奏钢琴',
    nameEn: 'Solo Grand',
    primaryInstrument: 'grand_piano',
    layerEnabled: false,
    layerInstrument: 'strings',
    layerMix: 0.4,
    splitEnabled: false,
    splitPointMidi: 60,
    leftInstrument: 'electric_piano',
    reverbPreset: 'studio',
    reverbWet: 0.18,
  },
  {
    id: 'M2',
    nameZh: '钢琴+弦乐',
    nameEn: 'Grand+Strings',
    primaryInstrument: 'grand_piano',
    layerEnabled: true,
    layerInstrument: 'strings',
    layerMix: 0.45,
    splitEnabled: false,
    splitPointMidi: 60,
    leftInstrument: 'strings',
    reverbPreset: 'concert',
    reverbWet: 0.42,
  },
  {
    id: 'M3',
    nameZh: '温暖电钢',
    nameEn: 'Warm Electric Piano',
    primaryInstrument: 'electric_piano',
    layerEnabled: false,
    layerInstrument: 'celesta',
    layerMix: 0.3,
    splitEnabled: false,
    splitPointMidi: 60,
    leftInstrument: 'organ',
    reverbPreset: 'studio',
    reverbWet: 0.26,
  },
  {
    id: 'M4',
    nameZh: '金色分轨',
    nameEn: 'Golden Split',
    primaryInstrument: 'grand_piano',
    layerEnabled: false,
    layerInstrument: 'celesta',
    layerMix: 0.35,
    splitEnabled: true,
    splitPointMidi: 60,
    leftInstrument: 'strings',
    reverbPreset: 'golden',
    reverbWet: 0.56,
  },
];

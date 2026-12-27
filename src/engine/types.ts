import type {
  ChannelGainConfig,
  CustomEqOffsetConfig,
  InstrumentId,
  PianoToneProfile,
  ReverbPresetId,
} from '../config/audio';

/**
 * Orange Music 核心领域类型定义（纯 TypeScript，零框架依赖）
 */

export type { InstrumentId, PianoToneProfile, ReverbPresetId };

export type HandPart = 'left' | 'right' | 'both';
export type PlayMode = 'practice' | 'assessment';
export type PracticeAdvanceMode = 'wait' | 'tempo';
export type MidiSourceType = 'ble' | 'usb' | 'keyboard' | 'mock-ble';
export type MockPerformanceProfile = 'accurate' | 'flawed' | 'slow';
export type NoteJudgment = 'pending' | 'correct' | 'wrong' | 'missed';

export interface NoteEvent {
  type: 'noteOn' | 'noteOff';
  /** MIDI 音高 0-127（中央 C = 60） */
  midi: number;
  /** 力度 0-127 */
  velocity: number;
  /** 高精度单调时间戳（ms，通常来自 performance.now()） */
  timestampMs: number;
  source: MidiSourceType;
  channel?: number;
}

export interface ControlChangeEvent {
  controller: number;
  value: number;
  timestampMs: number;
  source: MidiSourceType;
  channel?: number;
}

export type ShortcutAction = 'restart' | 'pause' | 'toggle-mode' | 'next-page' | 'prev-page';

export interface ShortcutEvent {
  action: ShortcutAction;
  trigger: 'pedal-double-tap' | 'low-key' | 'ui';
  midi?: number;
  timestampMs: number;
}

export interface ScoreNote {
  id: string;
  midi: number;
  pitchName: string;
  measureIndex: number;
  measureNumber: number;
  /** 从乐曲起始算起的拍数（四分音符 = 1 拍） */
  beatStart: number;
  /** 时值（四分音符 = 1 拍） */
  durationBeats: number;
  /** 在曲谱目标速度下的理想起始秒数 */
  startTimeSec: number;
  /** 在曲谱目标速度下的理想持续秒数 */
  durationSec: number;
  hand: 'left' | 'right';
  voice: number;
  staff: number;
  /** 是否为延音线后续（不需要重新触发按键） */
  isTieStop?: boolean;
  /** 原谱强弱记号映射的参考 MIDI 力度（如 pp=42, mf=78, ff=106） */
  dynamicVelocity?: number;
  stepIndex: number;
}

export interface ScoreStep {
  stepIndex: number;
  beatStart: number;
  startTimeSec: number;
  measureIndex: number;
  measureNumber: number;
  notes: ScoreNote[];
}

export interface ScoreMeasureMeta {
  measureIndex: number;
  measureNumber: number;
  startBeat: number;
  endBeat: number;
  beats: number;
  beatType: number;
  bpm: number;
  firstStepIndex: number;
  lastStepIndex: number;
}

export interface ScorePedalEvent {
  type: 'start' | 'change' | 'stop';
  beatStart: number;
  startTimeSec: number;
  measureNumber: number;
}

export interface WeakMeasureZone {
  startMeasure: number;
  endMeasure: number;
  mistakeCount: number;
}

export interface ParsedScore {
  id: string;
  title: string;
  composer: string;
  targetBpm: number;
  timeSignature: {
    beats: number;
    beatType: number;
  };
  keySignatureFifths: number;
  totalMeasures: number;
  totalBeats: number;
  durationSec: number;
  /** 小节索引表（覆盖 1..totalMeasures） */
  measures: ScoreMeasureMeta[];
  /** 原谱延音踏板记号序列 */
  pedalEvents?: ScorePedalEvent[];
  /** 所有需演奏的音符（已按 beatStart 排序，不含 tieStop） */
  notes: ScoreNote[];
  /** 同时发声的步进序列（用于和弦/双手对齐与光标推进） */
  steps: ScoreStep[];
  /** 标准 MusicXML 原文，供 OSMD 渲染 */
  musicXml: string;
}

export interface PlayedNoteInput {
  midi: number;
  velocity: number;
  /** 相对于开始弹奏第一个有效音或起拍的时间（ms） */
  timestampMs: number;
  durationMs?: number;
}

export interface MatchedPerformanceNote {
  scoreNoteId: string;
  expectedMidi: number;
  playedMidi: number;
  expectedBeat: number;
  playedTimeMs: number;
  /** 相对局部拟合网格的偏移（ms） */
  timingOffsetMs: number;
  measureNumber: number;
}

export interface MistakeDetail {
  measureNumber: number;
  expectedMidi: number;
  expectedPitch: string;
  playedMidi?: number;
  playedPitch?: string;
  kind: 'wrong-note' | 'missed-note';
  beatStart: number;
}

export interface FiveDimensionScores {
  /** 音符准确率 0-100 */
  pitchAccuracy: number;
  /** 相对节奏 0-100 */
  relativeRhythm: number;
  /** 速度达标度 0-100 */
  tempoAdherence: number;
  /** 平稳度 0-100 */
  steadiness: number;
  /** 完整性 0-100 */
  completeness: number;
}

export interface AssessmentReport {
  id: string;
  scoreId: string;
  scoreTitle: string;
  curriculumItemId?: string;
  createdAt: number;
  dateKey: string;
  durationSec: number;
  targetBpm: number;
  detectedBpm: number;
  dimensions: FiveDimensionScores;
  overallScore: number;
  /** 星级 0-5 */
  stars: number;
  matchedCount: number;
  expectedCount: number;
  wrongCount: number;
  missedCount: number;
  mistakes: MistakeDetail[];
  weakZones?: WeakMeasureZone[];
  isDemo?: boolean;
}

export interface RecordingEvent {
  type: 'noteOn' | 'noteOff' | 'cc';
  midi?: number;
  velocity?: number;
  controller?: number;
  value?: number;
  offsetMs: number;
  /** 触发该事件的真实输入来源 */
  source?: MidiSourceType;
  /** v0.2 乐器台扩展：记录所属音轨与触发音色 */
  trackId?: 1 | 2;
  instrument?: InstrumentId;
  /** v1.0.9 扩展：保留 Layer / Split 多声部角色与混音比例（向后兼容旧档案） */
  voiceRole?: 'primary' | 'layer' | 'split-left';
  gainScale?: number;
}

export interface InstrumentRoutingConfig {
  primaryInstrument: InstrumentId;
  layerEnabled: boolean;
  layerInstrument: InstrumentId;
  layerMix: number;
  splitEnabled: boolean;
  splitPointMidi: number;
  leftInstrument: InstrumentId;
}

export interface InstrumentArchiveMeta {
  kind?: 'assessment' | 'freestyle';
  primaryInstrument: InstrumentId;
  layerEnabled?: boolean;
  layerInstrument?: InstrumentId;
  layerMix?: number;
  splitEnabled?: boolean;
  splitPointMidi?: number;
  leftInstrument?: InstrumentId;
  reverbPreset?: ReverbPresetId;
  reverbWet?: number;
  toneProfile?: PianoToneProfile;
  customEqOffset?: CustomEqOffsetConfig;
  channelGains?: ChannelGainConfig;
  trackCount?: number;
}

export interface RecordingSession {
  id: string;
  reportId: string;
  /** 明确区分测评盲测存档与乐器台自由即兴，后者绝不伪造 100 分/5★ 并排除出高分统计 */
  kind?: 'assessment' | 'freeplay';
  scoreId: string;
  scoreTitle: string;
  createdAt: number;
  durationMs: number;
  targetBpm: number;
  detectedBpm: number;
  overallScore: number;
  stars: number;
  source: MidiSourceType;
  events: RecordingEvent[];
  isDemo?: boolean;
  /** v0.2 扩展：即兴录音或测评使用到的音色、混响与双轨元数据 */
  instrumentMeta?: InstrumentArchiveMeta;
}

export interface PracticeActivityDay {
  dateKey: string;
  sessions: number;
  minutes: number;
  bestScore: number;
}

export interface UserSettings {
  userName: string;
  dailyGoalMinutes: number;
  /** 是否启用延音踏板双击触发重来 */
  enablePedalDoubleTap: boolean;
  /** 延音踏板双击动作 */
  pedalDoubleTapAction: 'restart' | 'next-page';
  /** 是否启用最低音区 A0 / A#0 / B0 快捷键 */
  enableLowKeyShortcuts: boolean;
  /** 电脑键盘八度偏移 (-2 .. +2) */
  keyboardOctaveShift: number;
  /** 默认音量 0..1 */
  masterVolume: number;
}

export interface DeviceStatus {
  bleConnected: boolean;
  bleDeviceName: string | null;
  usbConnected: boolean;
  usbDeviceNames: string[];
  mockBleConnected: boolean;
  keyboardEnabled: boolean;
}

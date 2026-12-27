import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { APP_CONFIG } from '../config/app';
import {
  DEFAULT_CHANNEL_GAINS,
  DEFAULT_CUSTOM_EQ_OFFSET,
  DEFAULT_MECHANICAL_NOISE,
  DEFAULT_MEMORY_PRESETS,
  type ChannelGainConfig,
  type CustomEqOffsetConfig,
  type InstrumentPresetConfig,
  type MechanicalNoiseConfig,
} from '../config/audio';
import { BUILTIN_SCORE_CATALOG } from '../data/score-catalog';
import { GRADED_CURRICULUM } from '../data/curriculum';
import type {
  AssessmentReport,
  InstrumentArchiveMeta,
  InstrumentId,
  MistakeDetail,
  PianoToneProfile,
  RecordingEvent,
  RecordingSession,
  ReverbPresetId,
  UserSettings,
} from '../engine/types';
import { calculateConsecutiveDays, formatDateKey, localDayTimestamp } from '../utils/date';

const DB_VERSION = 1;

export interface StoredCustomScore {
  id: string;
  title: string;
  composer: string;
  targetBpm: number;
  totalMeasures: number;
  musicXml: string;
  importedAt: number;
  sourceFormat?: 'musicxml' | 'midi';
}

export interface CurriculumProgressRecord {
  itemId: string;
  bestStars: number;
  bestScore: number;
  attempts: number;
  lastPracticedAt: number;
}

export interface OrangeMusicExportBundle {
  appId: string;
  version: string;
  exportedAt: number;
  settings: UserSettings;
  reports: AssessmentReport[];
  recordings: RecordingSession[];
  customScores: StoredCustomScore[];
  curriculumProgress: Record<string, CurriculumProgressRecord>;
  instrumentPresets?: InstrumentPresetConfig[];
  favoriteScoreIds?: string[];
}

const VALID_INSTRUMENT_IDS = new Set<InstrumentId>([
  'grand_piano',
  'electric_piano',
  'strings',
  'organ',
  'celesta',
  'percussion',
]);
const VALID_REVERB_PRESETS = new Set<ReverbPresetId>([
  'dry',
  'studio',
  'hall',
  'concert',
  'golden',
]);

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeCustomEqOffset(raw: unknown): CustomEqOffsetConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Partial<CustomEqOffsetConfig>;
  return {
    lowDb: clampFinite(rec.lowDb, -6, 6, DEFAULT_CUSTOM_EQ_OFFSET.lowDb),
    midDb: clampFinite(rec.midDb, -6, 6, DEFAULT_CUSTOM_EQ_OFFSET.midDb),
    highDb: clampFinite(rec.highDb, -6, 6, DEFAULT_CUSTOM_EQ_OFFSET.highDb),
  };
}

function sanitizeChannelGains(raw: unknown): ChannelGainConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Partial<ChannelGainConfig>;
  return {
    primary: clampFinite(rec.primary, 0, 1.5, DEFAULT_CHANNEL_GAINS.primary),
    secondary: clampFinite(rec.secondary, 0, 1.5, DEFAULT_CHANNEL_GAINS.secondary),
    track1: clampFinite(rec.track1, 0, 1.5, DEFAULT_CHANNEL_GAINS.track1),
    track2: clampFinite(rec.track2, 0, 1.5, DEFAULT_CHANNEL_GAINS.track2),
  };
}

function sanitizeMechanicalNoise(raw: unknown): MechanicalNoiseConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Partial<MechanicalNoiseConfig>;
  return {
    releaseGain: clampFinite(rec.releaseGain, 0, 1.5, DEFAULT_MECHANICAL_NOISE.releaseGain),
    pedalGain: clampFinite(rec.pedalGain, 0, 1.5, DEFAULT_MECHANICAL_NOISE.pedalGain),
  };
}

export function normalizeInstrumentPresets(
  raw: unknown
): InstrumentPresetConfig[] {
  const byId = new Map<string, InstrumentPresetConfig>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object' && 'id' in item && typeof item.id === 'string') {
        const defaults = DEFAULT_MEMORY_PRESETS.find((d) => d.id === item.id);
        if (defaults) {
          const rec = item as Partial<InstrumentPresetConfig>;
          const customEqOffset = sanitizeCustomEqOffset(rec.customEqOffset);
          const channelGains = sanitizeChannelGains(rec.channelGains);
          const mechanicalNoise = sanitizeMechanicalNoise(rec.mechanicalNoise);
          byId.set(item.id, {
            id: defaults.id,
            nameZh:
              typeof rec.nameZh === 'string' && rec.nameZh.trim()
                ? rec.nameZh.trim().slice(0, 40)
                : defaults.nameZh,
            nameEn:
              typeof rec.nameEn === 'string' && rec.nameEn.trim()
                ? rec.nameEn.trim().slice(0, 40)
                : defaults.nameEn,
            primaryInstrument:
              typeof rec.primaryInstrument === 'string' &&
              VALID_INSTRUMENT_IDS.has(rec.primaryInstrument as InstrumentId)
                ? (rec.primaryInstrument as InstrumentId)
                : defaults.primaryInstrument,
            layerEnabled:
              typeof rec.layerEnabled === 'boolean' ? rec.layerEnabled : defaults.layerEnabled,
            layerInstrument:
              typeof rec.layerInstrument === 'string' &&
              VALID_INSTRUMENT_IDS.has(rec.layerInstrument as InstrumentId)
                ? (rec.layerInstrument as InstrumentId)
                : defaults.layerInstrument,
            layerMix:
              typeof rec.layerMix === 'number' && Number.isFinite(rec.layerMix)
                ? Math.max(0, Math.min(1, rec.layerMix))
                : defaults.layerMix,
            splitEnabled:
              typeof rec.splitEnabled === 'boolean' ? rec.splitEnabled : defaults.splitEnabled,
            splitPointMidi:
              typeof rec.splitPointMidi === 'number' && Number.isFinite(rec.splitPointMidi)
                ? Math.max(21, Math.min(108, Math.round(rec.splitPointMidi)))
                : defaults.splitPointMidi,
            leftInstrument:
              typeof rec.leftInstrument === 'string' &&
              VALID_INSTRUMENT_IDS.has(rec.leftInstrument as InstrumentId)
                ? (rec.leftInstrument as InstrumentId)
                : defaults.leftInstrument,
            reverbPreset:
              typeof rec.reverbPreset === 'string' &&
              VALID_REVERB_PRESETS.has(rec.reverbPreset as ReverbPresetId)
                ? (rec.reverbPreset as ReverbPresetId)
                : defaults.reverbPreset,
            reverbWet:
              typeof rec.reverbWet === 'number' && Number.isFinite(rec.reverbWet)
                ? Math.max(0, Math.min(0.8, rec.reverbWet))
                : defaults.reverbWet,
            toneProfile:
              rec.toneProfile === 'warm' ||
              rec.toneProfile === 'balanced' ||
              rec.toneProfile === 'bright'
                ? rec.toneProfile
                : defaults.toneProfile,
            ...(customEqOffset ? { customEqOffset } : {}),
            ...(channelGains ? { channelGains } : {}),
            ...(mechanicalNoise ? { mechanicalNoise } : {}),
          });
        }
      }
    }
  }
  return DEFAULT_MEMORY_PRESETS.map((def) => byId.get(def.id) ?? { ...def });
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  userName: '钢琴练习者',
  dailyGoalMinutes: 20,
  enablePedalDoubleTap: true,
  pedalDoubleTapAction: 'restart',
  enableLowKeyShortcuts: true,
  keyboardOctaveShift: 0,
  masterVolume: 0.72,
};

/**
 * 历史老缓存用户名静默去标签迁移：仅替换旧默认名，绝不覆写用户自定义真实姓名
 */
export function migrateLegacyUserName(rawName: string | undefined): {
  userName: string;
  migrated: boolean;
} {
  const trimmed = rawName?.trim() ?? '';
  if (!trimmed) {
    return {
      userName: DEFAULT_USER_SETTINGS.userName,
      migrated: false,
    };
  }
  if (trimmed === '成人学琴练习者' || trimmed.toLowerCase() === 'adult pianist') {
    return {
      userName: DEFAULT_USER_SETTINGS.userName,
      migrated: true,
    };
  }
  return {
    userName: rawName!,
    migrated: false,
  };
}

/**
 * 在英文模式下将未自定义的默认中文昵称展示为 Piano Learner，不破坏已保存自定义昵称
 */
export function resolveDisplayUserName(
  rawName: string | undefined,
  locale: 'zh-CN' | 'en-US'
): string {
  const trimmed = rawName?.trim() ?? '';
  if (!trimmed || trimmed === DEFAULT_USER_SETTINGS.userName) {
    return locale === 'en-US' ? 'Piano Learner' : DEFAULT_USER_SETTINGS.userName;
  }
  return trimmed;
}

function resolveCanonicalScoreTitle(scoreId: string, fallback: string): string {
  const builtin = BUILTIN_SCORE_CATALOG.find((s) => s.id === scoreId);
  if (builtin) return builtin.title;
  const stage = GRADED_CURRICULUM.find((c) => c.id === scoreId);
  if (stage) return stage.title;
  return fallback;
}

function mergeCurriculumProgressRecords(
  base: Record<string, CurriculumProgressRecord>,
  incoming: Record<string, unknown>
): Record<string, CurriculumProgressRecord> {
  const out: Record<string, CurriculumProgressRecord> = { ...base };
  for (const [key, rawRec] of Object.entries(incoming)) {
    if (
      !key ||
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype' ||
      !rawRec ||
      typeof rawRec !== 'object'
    ) {
      continue;
    }
    const rec = rawRec as Partial<CurriculumProgressRecord>;
    const bestStars =
      typeof rec.bestStars === 'number' && Number.isFinite(rec.bestStars)
        ? Math.max(0, Math.min(5, Math.round(rec.bestStars)))
        : 0;
    const bestScore =
      typeof rec.bestScore === 'number' && Number.isFinite(rec.bestScore)
        ? Math.max(0, Math.min(100, Math.round(rec.bestScore)))
        : 0;
    const attempts =
      typeof rec.attempts === 'number' && Number.isFinite(rec.attempts)
        ? Math.max(0, Math.round(rec.attempts))
        : 0;
    const lastPracticedAt =
      typeof rec.lastPracticedAt === 'number' && Number.isFinite(rec.lastPracticedAt)
        ? rec.lastPracticedAt
        : 0;

    const prev = out[key];
    if (prev) {
      out[key] = {
        itemId: key,
        bestStars: Math.max(prev.bestStars, bestStars),
        bestScore: Math.max(prev.bestScore, bestScore),
        attempts: Math.max(prev.attempts, attempts),
        lastPracticedAt: Math.max(prev.lastPracticedAt, lastPracticedAt),
      };
    } else {
      out[key] = {
        itemId: key,
        bestStars,
        bestScore,
        attempts,
        lastPracticedAt,
      };
    }
  }
  return out;
}

function sanitizeImportedMistakes(raw: unknown): MistakeDetail[] {
  if (!Array.isArray(raw)) return [];
  const out: MistakeDetail[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Partial<MistakeDetail>;
    if (
      typeof m.expectedMidi !== 'number' ||
      !Number.isFinite(m.expectedMidi) ||
      typeof m.expectedPitch !== 'string' ||
      (m.kind !== 'wrong-note' && m.kind !== 'missed-note')
    ) {
      continue;
    }
    const clean: MistakeDetail = {
      measureNumber:
        typeof m.measureNumber === 'number' && Number.isFinite(m.measureNumber)
          ? Math.max(1, Math.round(m.measureNumber))
          : 1,
      expectedMidi: Math.max(0, Math.min(127, Math.round(m.expectedMidi))),
      expectedPitch: m.expectedPitch.slice(0, 12),
      kind: m.kind,
      beatStart:
        typeof m.beatStart === 'number' && Number.isFinite(m.beatStart)
          ? Math.max(0, m.beatStart)
          : 0,
    };
    if (typeof m.playedMidi === 'number' && Number.isFinite(m.playedMidi)) {
      clean.playedMidi = Math.max(0, Math.min(127, Math.round(m.playedMidi)));
    }
    if (typeof m.playedPitch === 'string') {
      clean.playedPitch = m.playedPitch.slice(0, 12);
    }
    out.push(clean);
  }
  return out;
}

function sanitizeImportedRecordingEvents(raw: unknown): RecordingEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: RecordingEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const ev = item as Partial<RecordingEvent>;
    if (ev.type !== 'noteOn' && ev.type !== 'noteOff' && ev.type !== 'cc') continue;
    if (typeof ev.offsetMs !== 'number' || !Number.isFinite(ev.offsetMs)) continue;
    const clean: RecordingEvent = {
      type: ev.type,
      offsetMs: Math.max(0, ev.offsetMs),
    };
    if (typeof ev.midi === 'number' && Number.isFinite(ev.midi)) {
      clean.midi = Math.max(0, Math.min(127, Math.round(ev.midi)));
    }
    if (typeof ev.velocity === 'number' && Number.isFinite(ev.velocity)) {
      clean.velocity = Math.max(0, Math.min(127, Math.round(ev.velocity)));
    }
    if (typeof ev.controller === 'number' && Number.isFinite(ev.controller)) {
      clean.controller = Math.max(0, Math.min(127, Math.round(ev.controller)));
    }
    if (typeof ev.value === 'number' && Number.isFinite(ev.value)) {
      clean.value = Math.max(0, Math.min(127, Math.round(ev.value)));
    }
    if (
      ev.source === 'ble' ||
      ev.source === 'usb' ||
      ev.source === 'mock-ble' ||
      ev.source === 'keyboard'
    ) {
      clean.source = ev.source;
    }
    if (ev.trackId === 1 || ev.trackId === 2) {
      clean.trackId = ev.trackId;
    }
    if (typeof ev.instrument === 'string' && VALID_INSTRUMENT_IDS.has(ev.instrument as InstrumentId)) {
      clean.instrument = ev.instrument as InstrumentId;
    }
    if (
      ev.voiceRole === 'primary' ||
      ev.voiceRole === 'layer' ||
      ev.voiceRole === 'split-left'
    ) {
      clean.voiceRole = ev.voiceRole;
    }
    if (typeof ev.gainScale === 'number' && Number.isFinite(ev.gainScale) && ev.gainScale > 0) {
      clean.gainScale = Math.max(0.01, Math.min(2, ev.gainScale));
    }
    out.push(clean);
  }
  return out;
}

const VALID_TONE_PROFILES = new Set<PianoToneProfile>(['warm', 'balanced', 'bright']);

function sanitizeImportedInstrumentMeta(raw: unknown): InstrumentArchiveMeta | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const meta = raw as Partial<InstrumentArchiveMeta>;
  const primaryInstrument: InstrumentId =
    typeof meta.primaryInstrument === 'string' &&
    VALID_INSTRUMENT_IDS.has(meta.primaryInstrument as InstrumentId)
      ? (meta.primaryInstrument as InstrumentId)
      : 'grand_piano';

  const clean: InstrumentArchiveMeta = {
    primaryInstrument,
  };
  if (meta.kind === 'assessment' || meta.kind === 'freestyle') {
    clean.kind = meta.kind;
  }
  if (typeof meta.layerEnabled === 'boolean') {
    clean.layerEnabled = meta.layerEnabled;
  }
  if (
    typeof meta.layerInstrument === 'string' &&
    VALID_INSTRUMENT_IDS.has(meta.layerInstrument as InstrumentId)
  ) {
    clean.layerInstrument = meta.layerInstrument as InstrumentId;
  }
  if (typeof meta.layerMix === 'number' && Number.isFinite(meta.layerMix)) {
    clean.layerMix = Math.max(0, Math.min(1, meta.layerMix));
  }
  if (typeof meta.splitEnabled === 'boolean') {
    clean.splitEnabled = meta.splitEnabled;
  }
  if (typeof meta.splitPointMidi === 'number' && Number.isFinite(meta.splitPointMidi)) {
    clean.splitPointMidi = Math.max(21, Math.min(108, Math.round(meta.splitPointMidi)));
  }
  if (
    typeof meta.leftInstrument === 'string' &&
    VALID_INSTRUMENT_IDS.has(meta.leftInstrument as InstrumentId)
  ) {
    clean.leftInstrument = meta.leftInstrument as InstrumentId;
  }
  if (
    typeof meta.reverbPreset === 'string' &&
    VALID_REVERB_PRESETS.has(meta.reverbPreset as ReverbPresetId)
  ) {
    clean.reverbPreset = meta.reverbPreset as ReverbPresetId;
  }
  if (typeof meta.reverbWet === 'number' && Number.isFinite(meta.reverbWet)) {
    clean.reverbWet = Math.max(0, Math.min(0.8, meta.reverbWet));
  }
  if (
    typeof meta.toneProfile === 'string' &&
    VALID_TONE_PROFILES.has(meta.toneProfile as PianoToneProfile)
  ) {
    clean.toneProfile = meta.toneProfile as PianoToneProfile;
  }
  const eqOffset = sanitizeCustomEqOffset(meta.customEqOffset);
  if (eqOffset) {
    clean.customEqOffset = eqOffset;
  }
  const chGains = sanitizeChannelGains(meta.channelGains);
  if (chGains) {
    clean.channelGains = chGains;
  }
  if (typeof meta.trackCount === 'number' && Number.isFinite(meta.trackCount)) {
    clean.trackCount = Math.max(1, Math.min(2, Math.round(meta.trackCount)));
  }
  return clean;
}

function sanitizeImportedSettings(raw: unknown): UserSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<UserSettings>;
  const rawName = typeof s.userName === 'string' ? s.userName.slice(0, 64) : undefined;
  return {
    userName: migrateLegacyUserName(rawName).userName,
    dailyGoalMinutes:
      typeof s.dailyGoalMinutes === 'number' && Number.isFinite(s.dailyGoalMinutes)
        ? Math.max(5, Math.min(180, Math.round(s.dailyGoalMinutes)))
        : DEFAULT_USER_SETTINGS.dailyGoalMinutes,
    enablePedalDoubleTap:
      typeof s.enablePedalDoubleTap === 'boolean'
        ? s.enablePedalDoubleTap
        : DEFAULT_USER_SETTINGS.enablePedalDoubleTap,
    pedalDoubleTapAction:
      s.pedalDoubleTapAction === 'next-page' || s.pedalDoubleTapAction === 'restart'
        ? s.pedalDoubleTapAction
        : DEFAULT_USER_SETTINGS.pedalDoubleTapAction,
    enableLowKeyShortcuts:
      typeof s.enableLowKeyShortcuts === 'boolean'
        ? s.enableLowKeyShortcuts
        : DEFAULT_USER_SETTINGS.enableLowKeyShortcuts,
    keyboardOctaveShift:
      typeof s.keyboardOctaveShift === 'number' && Number.isFinite(s.keyboardOctaveShift)
        ? Math.max(-2, Math.min(2, Math.round(s.keyboardOctaveShift)))
        : DEFAULT_USER_SETTINGS.keyboardOctaveShift,
    masterVolume:
      typeof s.masterVolume === 'number' && Number.isFinite(s.masterVolume)
        ? Math.max(0, Math.min(1, s.masterVolume))
        : DEFAULT_USER_SETTINGS.masterVolume,
  };
}

function sanitizeImportedReport(raw: unknown): AssessmentReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<AssessmentReport>;
  if (
    typeof r.id !== 'string' ||
    !r.id.trim() ||
    typeof r.scoreId !== 'string' ||
    !r.scoreId.trim() ||
    typeof r.scoreTitle !== 'string' ||
    typeof r.overallScore !== 'number' ||
    !Number.isFinite(r.overallScore) ||
    !r.dimensions ||
    typeof r.dimensions !== 'object'
  ) {
    return null;
  }
  const d = r.dimensions;
  if (
    typeof d.pitchAccuracy !== 'number' ||
    !Number.isFinite(d.pitchAccuracy) ||
    typeof d.relativeRhythm !== 'number' ||
    !Number.isFinite(d.relativeRhythm) ||
    typeof d.tempoAdherence !== 'number' ||
    !Number.isFinite(d.tempoAdherence) ||
    typeof d.steadiness !== 'number' ||
    !Number.isFinite(d.steadiness) ||
    typeof d.completeness !== 'number' ||
    !Number.isFinite(d.completeness)
  ) {
    return null;
  }
  const clampDim = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
  const createdAt =
    typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.now();
  return {
    id: r.id.trim(),
    scoreId: r.scoreId.trim(),
    scoreTitle: r.scoreTitle,
    curriculumItemId: typeof r.curriculumItemId === 'string' ? r.curriculumItemId : undefined,
    createdAt,
    dateKey:
      typeof r.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.dateKey)
        ? r.dateKey
        : formatDateKey(createdAt),
    durationSec:
      typeof r.durationSec === 'number' && Number.isFinite(r.durationSec) ? Math.max(0, r.durationSec) : 60,
    targetBpm:
      typeof r.targetBpm === 'number' && Number.isFinite(r.targetBpm) ? Math.max(30, Math.min(240, r.targetBpm)) : 88,
    detectedBpm:
      typeof r.detectedBpm === 'number' && Number.isFinite(r.detectedBpm) ? Math.max(20, Math.min(260, r.detectedBpm)) : 88,
    dimensions: {
      pitchAccuracy: clampDim(d.pitchAccuracy),
      relativeRhythm: clampDim(d.relativeRhythm),
      tempoAdherence: clampDim(d.tempoAdherence),
      steadiness: clampDim(d.steadiness),
      completeness: clampDim(d.completeness),
    },
    overallScore: Math.max(0, Math.min(100, Math.round(r.overallScore))),
    stars:
      typeof r.stars === 'number' && Number.isFinite(r.stars)
        ? Math.max(0, Math.min(5, Math.round(r.stars)))
        : 0,
    matchedCount: typeof r.matchedCount === 'number' && Number.isFinite(r.matchedCount) ? Math.max(0, Math.round(r.matchedCount)) : 0,
    expectedCount: typeof r.expectedCount === 'number' && Number.isFinite(r.expectedCount) ? Math.max(0, Math.round(r.expectedCount)) : 0,
    wrongCount: typeof r.wrongCount === 'number' && Number.isFinite(r.wrongCount) ? Math.max(0, Math.round(r.wrongCount)) : 0,
    missedCount: typeof r.missedCount === 'number' && Number.isFinite(r.missedCount) ? Math.max(0, Math.round(r.missedCount)) : 0,
    mistakes: sanitizeImportedMistakes(r.mistakes),
    isDemo: typeof r.isDemo === 'boolean' ? r.isDemo : undefined,
  };
}

function sanitizeImportedRecording(raw: unknown): RecordingSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Partial<RecordingSession>;
  if (
    typeof rec.id !== 'string' ||
    !rec.id.trim() ||
    typeof rec.scoreId !== 'string' ||
    !rec.scoreId.trim() ||
    !Array.isArray(rec.events)
  ) {
    return null;
  }
  const createdAt =
    typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
      ? rec.createdAt
      : Date.now();
  return {
    id: rec.id.trim(),
    reportId: typeof rec.reportId === 'string' ? rec.reportId : rec.id.trim(),
    kind: rec.kind === 'freeplay' || rec.kind === 'assessment' ? rec.kind : undefined,
    scoreId: rec.scoreId.trim(),
    scoreTitle: typeof rec.scoreTitle === 'string' ? rec.scoreTitle : 'Recording',
    createdAt,
    durationMs:
      typeof rec.durationMs === 'number' && Number.isFinite(rec.durationMs)
        ? Math.max(0, rec.durationMs)
        : 1000,
    targetBpm: typeof rec.targetBpm === 'number' && Number.isFinite(rec.targetBpm) ? rec.targetBpm : 88,
    detectedBpm: typeof rec.detectedBpm === 'number' && Number.isFinite(rec.detectedBpm) ? rec.detectedBpm : 88,
    overallScore:
      typeof rec.overallScore === 'number' && Number.isFinite(rec.overallScore)
        ? Math.max(0, Math.min(100, Math.round(rec.overallScore)))
        : 0,
    stars:
      typeof rec.stars === 'number' && Number.isFinite(rec.stars)
        ? Math.max(0, Math.min(5, Math.round(rec.stars)))
        : 0,
    source:
      rec.source === 'ble' ||
      rec.source === 'usb' ||
      rec.source === 'mock-ble' ||
      rec.source === 'keyboard'
        ? rec.source
        : 'keyboard',
    events: sanitizeImportedRecordingEvents(rec.events),
    isDemo: typeof rec.isDemo === 'boolean' ? rec.isDemo : undefined,
    instrumentMeta: sanitizeImportedInstrumentMeta(rec.instrumentMeta),
  };
}

function sanitizeImportedCustomScore(raw: unknown): StoredCustomScore | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<StoredCustomScore>;
  if (
    typeof s.id !== 'string' ||
    !s.id.trim() ||
    typeof s.musicXml !== 'string' ||
    !s.musicXml.trim()
  ) {
    return null;
  }
  return {
    id: s.id.trim(),
    title: typeof s.title === 'string' && s.title.trim() ? s.title : 'Imported Score',
    composer: typeof s.composer === 'string' ? s.composer : 'Imported',
    targetBpm:
      typeof s.targetBpm === 'number' && Number.isFinite(s.targetBpm) ? s.targetBpm : 92,
    totalMeasures:
      typeof s.totalMeasures === 'number' && Number.isFinite(s.totalMeasures)
        ? Math.max(1, s.totalMeasures)
        : 1,
    musicXml: s.musicXml,
    importedAt:
      typeof s.importedAt === 'number' && Number.isFinite(s.importedAt)
        ? s.importedAt
        : Date.now(),
    sourceFormat: s.sourceFormat === 'midi' || s.sourceFormat === 'musicxml' ? s.sourceFormat : undefined,
  };
}

function buildValidatedImportPayload(bundle: OrangeMusicExportBundle): {
  settings: UserSettings | null;
  reports: AssessmentReport[];
  recordings: RecordingSession[];
  customScores: StoredCustomScore[];
  curriculumProgress: Record<string, unknown> | null;
  instrumentPresets: InstrumentPresetConfig[] | null;
  favoriteScoreIds: string[] | null;
} {
  if (!bundle || typeof bundle !== 'object' || !Array.isArray(bundle.reports)) {
    throw new Error('导入的备份 JSON 文件格式无效。');
  }
  if (typeof bundle.appId === 'string' && bundle.appId && bundle.appId !== APP_CONFIG.id) {
    throw new Error('备份文件来源应用不匹配，已拒绝导入。');
  }

  const reports: AssessmentReport[] = [];
  for (const item of bundle.reports) {
    const clean = sanitizeImportedReport(item);
    if (!clean) {
      throw new Error('备份文件包含损坏的测评报告条目，已中止导入。');
    }
    reports.push(clean);
  }

  const recordings: RecordingSession[] = [];
  if (bundle.recordings !== undefined) {
    if (!Array.isArray(bundle.recordings)) {
      throw new Error('备份文件中的录音列表结构无效。');
    }
    for (const rec of bundle.recordings) {
      const clean = sanitizeImportedRecording(rec);
      if (!clean) {
        throw new Error('备份文件包含损坏的录音流条目，已中止导入。');
      }
      recordings.push(clean);
    }
  }

  const customScores: StoredCustomScore[] = [];
  if (bundle.customScores !== undefined) {
    if (!Array.isArray(bundle.customScores)) {
      throw new Error('备份文件中的自导入曲谱列表结构无效。');
    }
    for (const cs of bundle.customScores) {
      const clean = sanitizeImportedCustomScore(cs);
      if (!clean) {
        throw new Error('备份文件包含无效的乐谱内容，已中止导入。');
      }
      customScores.push(clean);
    }
  }

  let settings: UserSettings | null = null;
  if (bundle.settings !== undefined) {
    if (!bundle.settings || typeof bundle.settings !== 'object' || Array.isArray(bundle.settings)) {
      throw new Error('备份文件中的用户设置结构无效。');
    }
    settings = sanitizeImportedSettings(bundle.settings);
  }

  const curriculumProgress =
    bundle.curriculumProgress &&
    typeof bundle.curriculumProgress === 'object' &&
    !Array.isArray(bundle.curriculumProgress)
      ? (bundle.curriculumProgress as Record<string, unknown>)
      : null;

  const instrumentPresets = Array.isArray(bundle.instrumentPresets)
    ? normalizeInstrumentPresets(bundle.instrumentPresets)
    : null;

  const favoriteScoreIds = Array.isArray(bundle.favoriteScoreIds)
    ? Array.from(
        new Set(
          bundle.favoriteScoreIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          )
        )
      )
    : null;

  return {
    settings,
    reports,
    recordings,
    customScores,
    curriculumProgress,
    instrumentPresets,
    favoriteScoreIds,
  };
}

/**
 * 持久化仓库抽象接口（v0.8 基于 IndexedDB + 不可用时内存兜底，零阻塞白屏）
 */
export interface PracticeRepository {
  getReports(): Promise<AssessmentReport[]>;
  saveReport(report: AssessmentReport): Promise<void>;
  getRecordings(): Promise<RecordingSession[]>;
  saveRecording(recording: RecordingSession): Promise<void>;
  deleteRecording(id: string): Promise<void>;
  getCustomScores(): Promise<StoredCustomScore[]>;
  saveCustomScore(score: StoredCustomScore): Promise<void>;
  deleteCustomScore(id: string): Promise<void>;
  getSettings(): Promise<UserSettings>;
  saveSettings(settings: UserSettings): Promise<void>;
  getCurriculumProgress(): Promise<Record<string, CurriculumProgressRecord>>;
  updateCurriculumProgress(itemId: string, stars: number, score: number): Promise<void>;
  getInstrumentPresets(): Promise<InstrumentPresetConfig[]>;
  saveInstrumentPresets(presets: InstrumentPresetConfig[]): Promise<void>;
  getFavoriteScoreIds(): Promise<string[] | null>;
  saveFavoriteScoreIds(ids: string[]): Promise<void>;
  seedDemoHistoryIfEmpty(force?: boolean): Promise<boolean>;
  clearDemoData(): Promise<void>;
  clearAllData(): Promise<void>;
  exportBundle(): Promise<OrangeMusicExportBundle>;
  importBundle(bundle: OrangeMusicExportBundle, mode?: 'merge' | 'replace'): Promise<void>;
}

interface OrangeMusicDbSchema extends DBSchema {
  reports: {
    key: string;
    value: AssessmentReport;
    indexes: { 'by-createdAt': number };
  };
  recordings: {
    key: string;
    value: RecordingSession;
    indexes: { 'by-createdAt': number };
  };
  customScores: {
    key: string;
    value: StoredCustomScore;
  };
  meta: {
    key: string;
    value: {
      key: string;
      value: unknown;
    };
  };
}

const META_SETTINGS_KEY = 'user_settings';
const META_CURRICULUM_KEY = 'curriculum_progress';
const META_DEMO_INITIALIZED_KEY = 'demo_initialized';
const META_INSTRUMENT_PRESETS_KEY = 'instrument_presets';
const META_FAVORITES_KEY = 'favorite_score_ids';

function buildDemoRecordingEvents(targetBpm: number): RecordingEvent[] {
  const melody = [60, 60, 67, 67, 69, 69, 67, 65, 65, 64, 64, 62, 62, 60];
  const durations = [1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 2];
  const bass = [48, 52, 53, 52, 53, 48, 55, 48];
  const msPerBeat = 60000 / targetBpm;
  const events: RecordingEvent[] = [];

  let beat = 0;
  melody.forEach((midi, i) => {
    const durBeats = durations[i];
    const startMs = Math.round(beat * msPerBeat);
    const endMs = Math.round((beat + durBeats * 0.86) * msPerBeat);
    events.push({ type: 'noteOn', midi, velocity: 82 + (i % 3) * 5, offsetMs: startMs });
    events.push({ type: 'noteOff', midi, velocity: 0, offsetMs: endMs });
    if (i % 2 === 0 && bass[i / 2] !== undefined) {
      const bMidi = bass[i / 2];
      events.push({ type: 'noteOn', midi: bMidi, velocity: 68, offsetMs: startMs });
      events.push({
        type: 'noteOff',
        midi: bMidi,
        velocity: 0,
        offsetMs: Math.round((beat + 1.8) * msPerBeat),
      });
    }
    beat += durBeats;
  });

  events.sort((a, b) => a.offsetMs - b.offsetMs);
  return events;
}

function buildSeededDemoDataset(): {
  reports: AssessmentReport[];
  recordings: RecordingSession[];
  demoCurriculum: Record<string, CurriculumProgressRecord>;
} {
  const now = Date.now();
  const demoEntries: Array<{
    daysAgo: number;
    scoreId: string;
    fallbackTitle: string;
    curriculumItemId?: string;
    targetBpm: number;
    detectedBpm: number;
    dims: [number, number, number, number, number];
    durationSec: number;
  }> = [
    {
      daysAgo: 12,
      scoreId: 'stage-1-five-finger',
      fallbackTitle: 'Lv.1 C大调五指位独立训练',
      curriculumItemId: 'stage-1-five-finger',
      targetBpm: 76,
      detectedBpm: 71,
      dims: [84, 79, 86, 77, 90],
      durationSec: 185,
    },
    {
      daysAgo: 9,
      scoreId: 'builtin-twinkle',
      fallbackTitle: '小星星变奏入门（C大调）',
      targetBpm: 88,
      detectedBpm: 85,
      dims: [88, 84, 92, 82, 95],
      durationSec: 240,
    },
    {
      daysAgo: 6,
      scoreId: 'stage-1-five-finger',
      fallbackTitle: 'Lv.1 C大调五指位独立训练',
      curriculumItemId: 'stage-1-five-finger',
      targetBpm: 76,
      detectedBpm: 75,
      dims: [94, 91, 98, 90, 98],
      durationSec: 210,
    },
    {
      daysAgo: 4,
      scoreId: 'stage-4-scale',
      fallbackTitle: 'Lv.4 C大调音阶穿指与跑动',
      curriculumItemId: 'stage-4-scale',
      targetBpm: 84,
      detectedBpm: 80,
      dims: [89, 86, 91, 84, 94],
      durationSec: 320,
    },
    {
      daysAgo: 3,
      scoreId: 'builtin-minuet',
      fallbackTitle: 'G大调小步舞曲 BWV Anh. 114（完整版）',
      targetBpm: 96,
      detectedBpm: 88,
      dims: [87, 85, 86, 83, 92],
      durationSec: 410,
    },
    {
      daysAgo: 2,
      scoreId: 'builtin-twinkle',
      fallbackTitle: '小星星变奏入门（C大调）',
      targetBpm: 88,
      detectedBpm: 87,
      dims: [96, 93, 99, 91, 100],
      durationSec: 295,
    },
    {
      daysAgo: 1,
      scoreId: 'builtin-elise',
      fallbackTitle: '致爱丽丝 WoO 59（完整版含 B/C 难段）',
      targetBpm: 100,
      detectedBpm: 94,
      dims: [91, 88, 92, 86, 96],
      durationSec: 360,
    },
    {
      daysAgo: 0,
      scoreId: 'builtin-minuet',
      fallbackTitle: 'G大调小步舞曲 BWV Anh. 114（完整版）',
      targetBpm: 96,
      detectedBpm: 93,
      dims: [95, 92, 96, 89, 98],
      durationSec: 280,
    },
  ];

  const reports: AssessmentReport[] = [];
  const recordings: RecordingSession[] = [];
  const demoCurriculum: Record<string, CurriculumProgressRecord> = {};

  for (let idx = 0; idx < demoEntries.length; idx++) {
    const item = demoEntries[idx];
    const scoreTitle = resolveCanonicalScoreTitle(item.scoreId, item.fallbackTitle);
    const createdAt = localDayTimestamp(item.daysAgo, now, (idx % 3) * 15);
    const [pitchAccuracy, relativeRhythm, tempoAdherence, steadiness, completeness] =
      item.dims;
    const overallScore = Math.round(
      pitchAccuracy * 0.3 +
        relativeRhythm * 0.22 +
        tempoAdherence * 0.15 +
        steadiness * 0.15 +
        completeness * 0.18
    );
    const stars =
      overallScore >= 92 ? 5 : overallScore >= 82 ? 4 : overallScore >= 70 ? 3 : 2;
    const reportId = `demo-rpt-${idx + 1}`;

    reports.push({
      id: reportId,
      scoreId: item.scoreId,
      scoreTitle,
      curriculumItemId: item.curriculumItemId,
      createdAt,
      dateKey: formatDateKey(createdAt),
      durationSec: item.durationSec,
      targetBpm: item.targetBpm,
      detectedBpm: item.detectedBpm,
      dimensions: {
        pitchAccuracy,
        relativeRhythm,
        tempoAdherence,
        steadiness,
        completeness,
      },
      overallScore,
      stars,
      matchedCount: 42,
      expectedCount: 44,
      wrongCount: 2,
      missedCount: 2,
      mistakes: [
        {
          measureNumber: 3,
          expectedMidi: 67,
          expectedPitch: 'G4',
          playedMidi: 65,
          playedPitch: 'F4',
          kind: 'wrong-note',
          beatStart: 8,
        },
      ],
      isDemo: true,
    });

    if (item.curriculumItemId) {
      const prev = demoCurriculum[item.curriculumItemId];
      demoCurriculum[item.curriculumItemId] = {
        itemId: item.curriculumItemId,
        bestStars: prev ? Math.max(prev.bestStars, stars) : stars,
        bestScore: prev ? Math.max(prev.bestScore, overallScore) : overallScore,
        attempts: prev ? prev.attempts + 1 : 1,
        lastPracticedAt: now,
      };
    }

    if (idx === 5 || idx === 7) {
      const events = buildDemoRecordingEvents(item.detectedBpm);
      const lastOffset = events[events.length - 1]?.offsetMs ?? 8000;
      recordings.push({
        id: `demo-rec-${idx + 1}`,
        reportId,
        scoreId: item.scoreId,
        scoreTitle,
        createdAt,
        durationMs: lastOffset + 400,
        targetBpm: item.targetBpm,
        detectedBpm: item.detectedBpm,
        overallScore,
        stars,
        source: 'mock-ble',
        events,
        isDemo: true,
      });
    }
  }

  return { reports, recordings, demoCurriculum };
}

/**
 * 纯内存兜底仓库：当私密浏览/无 IndexedDB 环境开启时自动接管，确保全站永不白屏
 */
export class MemoryPracticeRepository implements PracticeRepository {
  private reports = new Map<string, AssessmentReport>();
  private recordings = new Map<string, RecordingSession>();
  private customScores = new Map<string, StoredCustomScore>();
  private settings: UserSettings = { ...DEFAULT_USER_SETTINGS };
  private curriculumProgress: Record<string, CurriculumProgressRecord> = {};
  private presets: InstrumentPresetConfig[] = normalizeInstrumentPresets(null);
  private favoriteScoreIds: string[] | null = null;
  private demoState: 'seeded' | 'dismissed' | null = null;

  async getReports(): Promise<AssessmentReport[]> {
    return Array.from(this.reports.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  async saveReport(report: AssessmentReport): Promise<void> {
    this.reports.set(report.id, report);
    if (!report.isDemo && report.curriculumItemId) {
      await this.updateCurriculumProgress(
        report.curriculumItemId,
        report.stars,
        report.overallScore
      );
    }
  }

  async getRecordings(): Promise<RecordingSession[]> {
    return Array.from(this.recordings.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  async saveRecording(recording: RecordingSession): Promise<void> {
    this.recordings.set(recording.id, recording);
  }

  async deleteRecording(id: string): Promise<void> {
    this.recordings.delete(id);
  }

  async getCustomScores(): Promise<StoredCustomScore[]> {
    return Array.from(this.customScores.values()).sort((a, b) => b.importedAt - a.importedAt);
  }

  async saveCustomScore(score: StoredCustomScore): Promise<void> {
    this.customScores.set(score.id, score);
  }

  async deleteCustomScore(id: string): Promise<void> {
    this.customScores.delete(id);
  }

  async getSettings(): Promise<UserSettings> {
    return { ...this.settings };
  }

  async saveSettings(next: UserSettings): Promise<void> {
    this.settings = { ...next };
  }

  async getCurriculumProgress(): Promise<Record<string, CurriculumProgressRecord>> {
    return { ...this.curriculumProgress };
  }

  async updateCurriculumProgress(
    itemId: string,
    stars: number,
    score: number
  ): Promise<void> {
    const prev = this.curriculumProgress[itemId];
    this.curriculumProgress[itemId] = {
      itemId,
      bestStars: prev ? Math.max(prev.bestStars, stars) : stars,
      bestScore: prev ? Math.max(prev.bestScore, score) : score,
      attempts: prev ? prev.attempts + 1 : 1,
      lastPracticedAt: Date.now(),
    };
  }

  async getInstrumentPresets(): Promise<InstrumentPresetConfig[]> {
    return normalizeInstrumentPresets(this.presets);
  }

  async saveInstrumentPresets(next: InstrumentPresetConfig[]): Promise<void> {
    this.presets = normalizeInstrumentPresets(next);
  }

  async getFavoriteScoreIds(): Promise<string[] | null> {
    return this.favoriteScoreIds === null ? null : [...this.favoriteScoreIds];
  }

  async saveFavoriteScoreIds(ids: string[]): Promise<void> {
    this.favoriteScoreIds = Array.from(
      new Set(ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
    );
  }

  async seedDemoHistoryIfEmpty(force = false): Promise<boolean> {
    if (!force && this.demoState === 'dismissed') return false;
    const existing = await this.getReports();
    if (!force && existing.length > 0) {
      const onlyDemo = existing.every((r) => r.isDemo);
      if (!onlyDemo) return false;
      if (calculateConsecutiveDays(existing.map((r) => r.dateKey)) > 0) {
        return false;
      }
      for (const r of existing) {
        if (r.isDemo) this.reports.delete(r.id);
      }
      for (const rec of this.recordings.values()) {
        if (rec.isDemo) this.recordings.delete(rec.id);
      }
    }
    const { reports, recordings } = buildSeededDemoDataset();
    for (const r of reports) this.reports.set(r.id, r);
    for (const rec of recordings) this.recordings.set(rec.id, rec);
    // 严格隔离：演示数据绝不写入真实 curriculumProgress 解锁状态
    this.demoState = 'seeded';
    return true;
  }

  async clearDemoData(): Promise<void> {
    const removedCurriculumIds = new Set<string>();
    for (const [id, r] of this.reports.entries()) {
      if (r.isDemo) {
        if (r.curriculumItemId) removedCurriculumIds.add(r.curriculumItemId);
        this.reports.delete(id);
      }
    }
    for (const [id, rec] of this.recordings.entries()) {
      if (rec.isDemo) this.recordings.delete(id);
    }
    for (const cid of removedCurriculumIds) {
      const realMatches = Array.from(this.reports.values()).filter(
        (r) => !r.isDemo && r.curriculumItemId === cid
      );
      if (realMatches.length === 0) {
        delete this.curriculumProgress[cid];
      } else {
        this.curriculumProgress[cid] = {
          itemId: cid,
          bestStars: Math.max(...realMatches.map((r) => r.stars)),
          bestScore: Math.max(...realMatches.map((r) => r.overallScore)),
          attempts: realMatches.length,
          lastPracticedAt: Math.max(...realMatches.map((r) => r.createdAt)),
        };
      }
    }
    this.demoState = 'dismissed';
  }

  async clearAllData(): Promise<void> {
    this.reports.clear();
    this.recordings.clear();
    this.customScores.clear();
    this.curriculumProgress = {};
    this.favoriteScoreIds = [];
    this.settings = { ...DEFAULT_USER_SETTINGS };
    this.presets = normalizeInstrumentPresets(null);
    this.demoState = 'dismissed';
  }

  async exportBundle(): Promise<OrangeMusicExportBundle> {
    return {
      appId: APP_CONFIG.id,
      version: APP_CONFIG.version,
      exportedAt: Date.now(),
      settings: await this.getSettings(),
      reports: await this.getReports(),
      recordings: await this.getRecordings(),
      customScores: await this.getCustomScores(),
      curriculumProgress: await this.getCurriculumProgress(),
      instrumentPresets: await this.getInstrumentPresets(),
      favoriteScoreIds: (await this.getFavoriteScoreIds()) ?? [],
    };
  }

  async importBundle(
    bundle: OrangeMusicExportBundle,
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<void> {
    const validated = buildValidatedImportPayload(bundle);
    if (mode === 'replace') {
      await this.clearAllData();
    }
    if (validated.settings) {
      this.settings = validated.settings;
    }
    for (const r of validated.reports) this.reports.set(r.id, r);
    for (const rec of validated.recordings) this.recordings.set(rec.id, rec);
    for (const cs of validated.customScores) this.customScores.set(cs.id, cs);
    if (validated.curriculumProgress) {
      const base = mode === 'replace' ? {} : this.curriculumProgress;
      this.curriculumProgress = mergeCurriculumProgressRecords(
        base,
        validated.curriculumProgress
      );
    }
    if (validated.instrumentPresets) {
      this.presets = validated.instrumentPresets;
    }
    if (validated.favoriteScoreIds) {
      const existing = this.favoriteScoreIds ?? [];
      this.favoriteScoreIds =
        mode === 'replace'
          ? [...validated.favoriteScoreIds]
          : Array.from(new Set([...existing, ...validated.favoriteScoreIds]));
    }
  }
}

export class IndexedDbPracticeRepository implements PracticeRepository {
  private dbPromise: Promise<IDBPDatabase<OrangeMusicDbSchema>> | null = null;
  private memoryFallback: MemoryPracticeRepository | null = null;

  private useFallback(): MemoryPracticeRepository {
    if (!this.memoryFallback) {
      this.memoryFallback = new MemoryPracticeRepository();
    }
    return this.memoryFallback;
  }

  private async getDbOrNull(): Promise<IDBPDatabase<OrangeMusicDbSchema> | null> {
    if (this.memoryFallback) return null;
    if (typeof indexedDB === 'undefined') {
      return null;
    }
    if (!this.dbPromise) {
      this.dbPromise = openDB<OrangeMusicDbSchema>(APP_CONFIG.storageDbName, DB_VERSION, {
        upgrade(db, oldVersion) {
          if (oldVersion < 1) {
            if (!db.objectStoreNames.contains('reports')) {
              const reportStore = db.createObjectStore('reports', { keyPath: 'id' });
              reportStore.createIndex('by-createdAt', 'createdAt');
            }
            if (!db.objectStoreNames.contains('recordings')) {
              const recStore = db.createObjectStore('recordings', { keyPath: 'id' });
              recStore.createIndex('by-createdAt', 'createdAt');
            }
            if (!db.objectStoreNames.contains('customScores')) {
              db.createObjectStore('customScores', { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains('meta')) {
              db.createObjectStore('meta', { keyPath: 'key' });
            }
          }
        },
        blocked: () => {
          // Allow newer versions to proceed cleanly on other tabs if needed
        },
        terminated: () => {
          this.dbPromise = null;
        },
      }).catch((err) => {
        this.dbPromise = null;
        console.warn('[Storage] Persistent store unavailable, switching to session memory:', err);
        throw err;
      });
    }
    try {
      return await this.dbPromise;
    } catch {
      return null;
    }
  }

  async getReports(): Promise<AssessmentReport[]> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().getReports();
    const all = await db.getAllFromIndex('reports', 'by-createdAt');
    return all.reverse();
  }

  async saveReport(report: AssessmentReport): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().saveReport(report);

    const tx = db.transaction(['reports', 'meta'], 'readwrite');
    await tx.objectStore('reports').put(report);
    // 严格遵守 OM-01：模拟演示报告标记 isDemo: true，绝不写入或解锁 curriculumProgress
    if (!report.isDemo && report.curriculumItemId) {
      const metaStore = tx.objectStore('meta');
      const row = await metaStore.get(META_CURRICULUM_KEY);
      const progress =
        row && typeof row.value === 'object' && row.value !== null
          ? { ...(row.value as Record<string, CurriculumProgressRecord>) }
          : {};
      const prev = progress[report.curriculumItemId];
      progress[report.curriculumItemId] = {
        itemId: report.curriculumItemId,
        bestStars: prev ? Math.max(prev.bestStars, report.stars) : report.stars,
        bestScore: prev ? Math.max(prev.bestScore, report.overallScore) : report.overallScore,
        attempts: prev ? prev.attempts + 1 : 1,
        lastPracticedAt: Date.now(),
      };
      await metaStore.put({ key: META_CURRICULUM_KEY, value: progress });
    }
    await tx.done;
  }

  async getRecordings(): Promise<RecordingSession[]> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().getRecordings();
    const all = await db.getAllFromIndex('recordings', 'by-createdAt');
    return all.reverse();
  }

  async saveRecording(recording: RecordingSession): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().saveRecording(recording);
    await db.put('recordings', recording);
  }

  async deleteRecording(id: string): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().deleteRecording(id);
    await db.delete('recordings', id);
  }

  async getCustomScores(): Promise<StoredCustomScore[]> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().getCustomScores();
    const all = await db.getAll('customScores');
    return all.sort((a, b) => b.importedAt - a.importedAt);
  }

  async saveCustomScore(score: StoredCustomScore): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().saveCustomScore(score);
    await db.put('customScores', score);
  }

  async deleteCustomScore(id: string): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().deleteCustomScore(id);
    await db.delete('customScores', id);
  }

  async getSettings(): Promise<UserSettings> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().getSettings();
    const row = await db.get('meta', META_SETTINGS_KEY);
    if (!row || typeof row.value !== 'object' || row.value === null) {
      return { ...DEFAULT_USER_SETTINGS };
    }
    const merged: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      ...(row.value as Partial<UserSettings>),
    };
    const { userName, migrated } = migrateLegacyUserName(merged.userName);
    if (migrated) {
      merged.userName = userName;
      void this.saveSettings(merged).catch(() => {});
    }
    return merged;
  }

  async saveSettings(settings: UserSettings): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().saveSettings(settings);
    await db.put('meta', {
      key: META_SETTINGS_KEY,
      value: { ...settings },
    });
  }

  async getCurriculumProgress(): Promise<Record<string, CurriculumProgressRecord>> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().getCurriculumProgress();
    const row = await db.get('meta', META_CURRICULUM_KEY);
    if (!row || typeof row.value !== 'object' || row.value === null) {
      return {};
    }
    return row.value as Record<string, CurriculumProgressRecord>;
  }

  async updateCurriculumProgress(
    itemId: string,
    stars: number,
    score: number
  ): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().updateCurriculumProgress(itemId, stars, score);
    const tx = db.transaction('meta', 'readwrite');
    const store = tx.objectStore('meta');
    const row = await store.get(META_CURRICULUM_KEY);
    const progress =
      row && typeof row.value === 'object' && row.value !== null
        ? { ...(row.value as Record<string, CurriculumProgressRecord>) }
        : {};
    const prev = progress[itemId];
    progress[itemId] = {
      itemId,
      bestStars: prev ? Math.max(prev.bestStars, stars) : stars,
      bestScore: prev ? Math.max(prev.bestScore, score) : score,
      attempts: prev ? prev.attempts + 1 : 1,
      lastPracticedAt: Date.now(),
    };
    await store.put({
      key: META_CURRICULUM_KEY,
      value: progress,
    });
    await tx.done;
  }

  async getInstrumentPresets(): Promise<InstrumentPresetConfig[]> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().getInstrumentPresets();
    const row = await db.get('meta', META_INSTRUMENT_PRESETS_KEY);
    return normalizeInstrumentPresets(row?.value);
  }

  async saveInstrumentPresets(presets: InstrumentPresetConfig[]): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().saveInstrumentPresets(presets);
    await db.put('meta', {
      key: META_INSTRUMENT_PRESETS_KEY,
      value: normalizeInstrumentPresets(presets),
    });
  }

  async getFavoriteScoreIds(): Promise<string[] | null> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().getFavoriteScoreIds();
    const row = await db.get('meta', META_FAVORITES_KEY);
    if (!row || !Array.isArray(row.value)) return null;
    return Array.from(
      new Set(
        row.value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      )
    );
  }

  async saveFavoriteScoreIds(ids: string[]): Promise<void> {
    const cleaned = Array.from(
      new Set(ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
    );
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().saveFavoriteScoreIds(cleaned);
    await db.put('meta', {
      key: META_FAVORITES_KEY,
      value: cleaned,
    });
  }

  async seedDemoHistoryIfEmpty(force = false): Promise<boolean> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().seedDemoHistoryIfEmpty(force);

    const existingReports = await db.getAll('reports');
    const demoFlag = await db.get('meta', META_DEMO_INITIALIZED_KEY);

    if (!force && demoFlag?.value === 'dismissed') {
      return false;
    }

    if (!force && existingReports.length > 0) {
      const onlyDemo = existingReports.every((r) => r.isDemo);
      if (!onlyDemo) {
        return false;
      }
      const currentStreak = calculateConsecutiveDays(existingReports.map((r) => r.dateKey));
      if (currentStreak > 0) {
        return false;
      }
    }

    const { reports, recordings } = buildSeededDemoDataset();
    const tx = db.transaction(['reports', 'recordings', 'meta'], 'readwrite');
    const reportStore = tx.objectStore('reports');
    const recStore = tx.objectStore('recordings');
    const metaStore = tx.objectStore('meta');

    if (!force && existingReports.length > 0) {
      const curRecs = await recStore.getAll();
      for (const r of existingReports) {
        if (r.isDemo) await reportStore.delete(r.id);
      }
      for (const rec of curRecs) {
        if (rec.isDemo) await recStore.delete(rec.id);
      }
    }

    for (const report of reports) {
      await reportStore.put(report);
    }
    for (const recording of recordings) {
      await recStore.put(recording);
    }

    // 严格隔离：演示数据绝不写入真实 curriculumProgress 解锁状态
    await metaStore.put({
      key: META_DEMO_INITIALIZED_KEY,
      value: 'seeded',
    });

    await tx.done;
    return true;
  }

  async clearDemoData(): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().clearDemoData();

    const tx = db.transaction(['reports', 'recordings', 'meta'], 'readwrite');
    const reportStore = tx.objectStore('reports');
    const recStore = tx.objectStore('recordings');
    const metaStore = tx.objectStore('meta');

    const reports = await reportStore.getAll();
    const removedCurriculumIds = new Set<string>();
    const remainingRealReports: AssessmentReport[] = [];

    for (const r of reports) {
      if (r.isDemo) {
        if (r.curriculumItemId) removedCurriculumIds.add(r.curriculumItemId);
        await reportStore.delete(r.id);
      } else {
        remainingRealReports.push(r);
      }
    }

    const recs = await recStore.getAll();
    for (const rec of recs) {
      if (rec.isDemo) await recStore.delete(rec.id);
    }

    if (removedCurriculumIds.size > 0) {
      const progRow = await metaStore.get(META_CURRICULUM_KEY);
      const progress =
        progRow && typeof progRow.value === 'object' && progRow.value !== null
          ? { ...(progRow.value as Record<string, CurriculumProgressRecord>) }
          : {};
      for (const cid of removedCurriculumIds) {
        const realMatches = remainingRealReports.filter((r) => r.curriculumItemId === cid);
        if (realMatches.length === 0) {
          delete progress[cid];
        } else {
          progress[cid] = {
            itemId: cid,
            bestStars: Math.max(...realMatches.map((r) => r.stars)),
            bestScore: Math.max(...realMatches.map((r) => r.overallScore)),
            attempts: realMatches.length,
            lastPracticedAt: Math.max(...realMatches.map((r) => r.createdAt)),
          };
        }
      }
      await metaStore.put({ key: META_CURRICULUM_KEY, value: progress });
    }

    await metaStore.put({
      key: META_DEMO_INITIALIZED_KEY,
      value: 'dismissed',
    });
    await tx.done;
  }

  async clearAllData(): Promise<void> {
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().clearAllData();

    const tx = db.transaction(['reports', 'recordings', 'customScores', 'meta'], 'readwrite');
    await tx.objectStore('reports').clear();
    await tx.objectStore('recordings').clear();
    await tx.objectStore('customScores').clear();
    const metaStore = tx.objectStore('meta');
    await metaStore.delete(META_CURRICULUM_KEY);
    await metaStore.put({ key: META_FAVORITES_KEY, value: [] });
    await metaStore.delete(META_SETTINGS_KEY);
    await metaStore.delete(META_INSTRUMENT_PRESETS_KEY);
    await metaStore.put({
      key: META_DEMO_INITIALIZED_KEY,
      value: 'dismissed',
    });
    await tx.done;
  }

  async exportBundle(): Promise<OrangeMusicExportBundle> {
    const [
      settings,
      reports,
      recordings,
      customScores,
      curriculumProgress,
      instrumentPresets,
      favoriteScoreIds,
    ] = await Promise.all([
      this.getSettings(),
      this.getReports(),
      this.getRecordings(),
      this.getCustomScores(),
      this.getCurriculumProgress(),
      this.getInstrumentPresets(),
      this.getFavoriteScoreIds(),
    ]);

    return {
      appId: APP_CONFIG.id,
      version: APP_CONFIG.version,
      exportedAt: Date.now(),
      settings,
      reports,
      recordings,
      customScores,
      curriculumProgress,
      instrumentPresets,
      favoriteScoreIds: favoriteScoreIds ?? [],
    };
  }

  async importBundle(
    bundle: OrangeMusicExportBundle,
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<void> {
    const validated = buildValidatedImportPayload(bundle);
    const db = await this.getDbOrNull();
    if (!db) return this.useFallback().importBundle(bundle, mode);

    const tx = db.transaction(['reports', 'recordings', 'customScores', 'meta'], 'readwrite');
    const reportStore = tx.objectStore('reports');
    const recStore = tx.objectStore('recordings');
    const customStore = tx.objectStore('customScores');
    const metaStore = tx.objectStore('meta');

    if (mode === 'replace') {
      await reportStore.clear();
      await recStore.clear();
      await customStore.clear();
      await metaStore.delete(META_CURRICULUM_KEY);
      await metaStore.put({ key: META_FAVORITES_KEY, value: [] });
      await metaStore.delete(META_SETTINGS_KEY);
      await metaStore.delete(META_INSTRUMENT_PRESETS_KEY);
      await metaStore.put({ key: META_DEMO_INITIALIZED_KEY, value: 'dismissed' });
    }

    if (validated.settings) {
      await metaStore.put({ key: META_SETTINGS_KEY, value: validated.settings });
    }

    for (const report of validated.reports) {
      await reportStore.put(report);
    }

    for (const rec of validated.recordings) {
      await recStore.put(rec);
    }

    for (const score of validated.customScores) {
      await customStore.put(score);
    }

    if (validated.curriculumProgress) {
      let existingProg: Record<string, CurriculumProgressRecord> = {};
      if (mode !== 'replace') {
        const curRow = await metaStore.get(META_CURRICULUM_KEY);
        if (curRow && typeof curRow.value === 'object' && curRow.value !== null) {
          existingProg = curRow.value as Record<string, CurriculumProgressRecord>;
        }
      }
      await metaStore.put({
        key: META_CURRICULUM_KEY,
        value: mergeCurriculumProgressRecords(existingProg, validated.curriculumProgress),
      });
    }

    if (validated.instrumentPresets) {
      await metaStore.put({
        key: META_INSTRUMENT_PRESETS_KEY,
        value: validated.instrumentPresets,
      });
    }

    if (validated.favoriteScoreIds) {
      let existingFavs: string[] = [];
      if (mode !== 'replace') {
        const favRow = await metaStore.get(META_FAVORITES_KEY);
        if (favRow && Array.isArray(favRow.value)) {
          existingFavs = favRow.value.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          );
        }
      }
      await metaStore.put({
        key: META_FAVORITES_KEY,
        value:
          mode === 'replace'
            ? [...validated.favoriteScoreIds]
            : Array.from(new Set([...existingFavs, ...validated.favoriteScoreIds])),
      });
    }

    await tx.done;
  }
}

export const practiceRepository: PracticeRepository = new IndexedDbPracticeRepository();

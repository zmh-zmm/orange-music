import { defineStore } from 'pinia';
import { ref, computed, shallowRef } from 'vue';
import { APP_CONFIG } from '../config/app';
import { safeFetchArrayBuffer } from '../engine/net/safe-fetch';
import {
  BUILTIN_SCORE_CATALOG,
  type ScoreDifficultyLevel,
  type ScoreEra,
  type ScoreSectionBookmark,
} from '../data/score-catalog';
import { GRADED_CURRICULUM, type CurriculumStageItem } from '../data/curriculum';
import { COURSES_CATALOG, findCourseScoreAsset } from '../data/courses';
import {
  extractMusicXmlFromMxlBuffer,
  parseMusicXml,
  readMusicXmlFromFile,
} from '../engine/score/musicxml-parser';
import { generateProceduralCoverMeta } from '../engine/score/cover-generator';
import { calculateConsecutiveDays } from '../utils/date';
import type {
  AssessmentReport,
  FiveDimensionScores,
  ParsedScore,
  PracticeActivityDay,
  RecordingSession,
  UserSettings,
} from '../engine/types';
import {
  DEFAULT_USER_SETTINGS,
  practiceRepository,
  resolveDisplayUserName,
  type CurriculumProgressRecord,
  type OrangeMusicExportBundle,
  type StoredCustomScore,
} from '../storage/repository';
import { useUiStore } from './ui';
import { useInstrumentStore } from './instrument';
import { useLocale, useMessages } from '../i18n';

export interface UnifiedScoreItem {
  id: string;
  title: string;
  titleEn?: string;
  composer: string;
  composerEn?: string;
  sourceKind: 'builtin' | 'curriculum' | 'custom';
  difficultyLevel?: ScoreDifficultyLevel;
  difficultyLabel: string;
  difficultyLabelEn?: string;
  era?: ScoreEra;
  measures?: number;
  targetBpm?: number;
  estimatedSec?: number;
  keyLabel?: string;
  timeSignatureLabel?: string;
  tags: string[];
  tagsEn?: string[];
  description: string;
  descriptionEn?: string;
  mxlUrl?: string;
  coverUrl?: string;
  coverAccent?: string;
  opusCode?: string;
  coverCredit?: string;
  sections?: ScoreSectionBookmark[];
  musicXml?: string;
  curriculumItem?: CurriculumStageItem;
}

const FAVORITES_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}favorite_scores_v1`;
const LEGACY_FAVORITES_STORAGE_KEY = 'orange_music_favorite_scores_v1';
const PRACTICE_GUIDE_KEY = `${APP_CONFIG.storageKeyPrefix}practice_guide_v1`;
const STAND_GUIDE_KEY = `${APP_CONFIG.storageKeyPrefix}stand_guide_v1`;

function readStoredFavoriteScoreIds(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw =
      localStorage.getItem(FAVORITES_STORAGE_KEY) ??
      (FAVORITES_STORAGE_KEY !== LEGACY_FAVORITES_STORAGE_KEY
        ? localStorage.getItem(LEGACY_FAVORITES_STORAGE_KEY)
        : null);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    return Array.from(new Set(arr.filter((v): v is string => typeof v === 'string' && v.length > 0)));
  } catch {
    return [];
  }
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name ?? '';
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

function writeStoredFavoriteScoreIds(ids: string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // ignore storage quota errors
  }
}

export const useLibraryStore = defineStore('library', () => {
  const initialized = ref(false);
  const loading = ref(false);
  const { locale } = useLocale();

  const reports = shallowRef<AssessmentReport[]>([]);
  const recordings = shallowRef<RecordingSession[]>([]);
  const customScores = shallowRef<StoredCustomScore[]>([]);
  const curriculumProgress = ref<Record<string, CurriculumProgressRecord>>({});
  const settings = ref<UserSettings>({ ...DEFAULT_USER_SETTINGS });

  const selectedScoreId = ref<string>('builtin-twinkle');
  const favoriteScoreIds = ref<string[]>(readStoredFavoriteScoreIds());

  function isFavoriteScore(scoreId: string): boolean {
    return favoriteScoreIds.value.includes(scoreId);
  }

  function toggleFavoriteScore(scoreId: string): boolean {
    if (!scoreId) return false;
    const set = new Set(favoriteScoreIds.value);
    let nextFavorited = false;
    if (set.has(scoreId)) {
      set.delete(scoreId);
      nextFavorited = false;
    } else {
      set.add(scoreId);
      nextFavorited = true;
    }
    const nextList = Array.from(set);
    favoriteScoreIds.value = nextList;
    writeStoredFavoriteScoreIds(nextList);
    void practiceRepository.saveFavoriteScoreIds(nextList).catch((err) => notifyStorageWriteError(err));
    return nextFavorited;
  }

  // 非深层响应式缓存解析后的曲谱对象，及去重并发懒加载池
  const parsedCache = new Map<string, ParsedScore>();
  const inflightLoadMap = new Map<string, Promise<ParsedScore | null>>();

  const allScores = computed<UnifiedScoreItem[]>(() => {
    const builtins: UnifiedScoreItem[] = BUILTIN_SCORE_CATALOG.map((b) => ({
      id: b.id,
      title: b.title,
      titleEn: b.titleEn,
      composer: b.composer,
      composerEn: b.composerEn,
      sourceKind: 'builtin',
      difficultyLevel: b.difficultyLevel,
      difficultyLabel: b.difficultyLabelZh,
      difficultyLabelEn: b.difficultyLabelEn,
      era: b.era,
      measures: b.measures,
      targetBpm: b.targetBpm,
      estimatedSec: b.estimatedSec,
      keyLabel: b.keyLabel,
      timeSignatureLabel: b.timeSignatureLabel,
      tags: b.techniquesZh,
      tagsEn: b.techniquesEn,
      description: b.descriptionZh,
      descriptionEn: b.descriptionEn,
      mxlUrl: b.mxlUrl,
      coverUrl: b.coverUrl,
      coverAccent: b.coverAccent,
      opusCode: b.opusCode,
      coverCredit: b.coverCredit,
      sections: b.sections,
    }));

    const custom: UnifiedScoreItem[] = customScores.value.map((c) => {
      const procedural = generateProceduralCoverMeta({
        id: c.id,
        title: c.title,
        bpm: c.targetBpm,
        measures: c.totalMeasures,
        format: c.sourceFormat,
      });
      const isMidi = c.sourceFormat === 'midi';
      const formatLabel = isMidi ? 'MIDI' : 'MusicXML';
      return {
        id: c.id,
        title: c.title,
        titleEn: c.title,
        composer: c.composer,
        composerEn: c.composer,
        sourceKind: 'custom',
        difficultyLabel: '本地导入',
        difficultyLabelEn: 'Imported',
        measures: c.totalMeasures,
        targetBpm: c.targetBpm,
        tags: [formatLabel, `${c.totalMeasures} 小节`, `${c.targetBpm} BPM`],
        tagsEn: [formatLabel, `${c.totalMeasures} bars`, `${c.targetBpm} BPM`],
        description: isMidi
          ? '由本地 .mid / .midi 演奏文件解析并量化生成'
          : '由本地 .musicxml / .mxl 乐谱文件导入',
        descriptionEn: isMidi
          ? 'Imported & quantized locally from .mid / .midi file'
          : 'Imported locally from MusicXML / MXL file',
        coverAccent: procedural.accentHex,
        opusCode: procedural.opusBadge,
        musicXml: c.musicXml,
      };
    });

    return [...builtins, ...custom];
  });

  const curriculumLevels = computed(() => {
    return GRADED_CURRICULUM.map((stage) => {
      const progress = curriculumProgress.value[stage.id];
      let unlocked = true;
      if (stage.unlockRequirement) {
        const prev = curriculumProgress.value[stage.unlockRequirement.prevItemId];
        unlocked = Boolean(prev && prev.bestStars >= stage.unlockRequirement.minStars);
      }
      return {
        ...stage,
        stars: progress?.bestStars ?? 0,
        bestScore: progress?.bestScore ?? 0,
        attempts: progress?.attempts ?? 0,
        unlocked,
      };
    });
  });

  const realReports = computed<AssessmentReport[]>(() =>
    reports.value.filter((r) => !r.isDemo)
  );

  const latestReport = computed<AssessmentReport | null>(() => {
    return realReports.value[0] ?? null;
  });

  const hasDemoOnlyData = computed(() => {
    return reports.value.length > 0 && realReports.value.length === 0;
  });

  const hasAnyDemoData = computed(() => reports.value.some((r) => r.isDemo));

  const averageDimensions = computed<FiveDimensionScores>(() => {
    const list = realReports.value;
    if (list.length === 0) {
      return {
        pitchAccuracy: 0,
        relativeRhythm: 0,
        tempoAdherence: 0,
        steadiness: 0,
        completeness: 0,
      };
    }
    const sum = list.reduce(
      (acc, r) => ({
        pitchAccuracy: acc.pitchAccuracy + r.dimensions.pitchAccuracy,
        relativeRhythm: acc.relativeRhythm + r.dimensions.relativeRhythm,
        tempoAdherence: acc.tempoAdherence + r.dimensions.tempoAdherence,
        steadiness: acc.steadiness + r.dimensions.steadiness,
        completeness: acc.completeness + r.dimensions.completeness,
      }),
      {
        pitchAccuracy: 0,
        relativeRhythm: 0,
        tempoAdherence: 0,
        steadiness: 0,
        completeness: 0,
      }
    );
    const n = list.length;
    return {
      pitchAccuracy: Math.round(sum.pitchAccuracy / n),
      relativeRhythm: Math.round(sum.relativeRhythm / n),
      tempoAdherence: Math.round(sum.tempoAdherence / n),
      steadiness: Math.round(sum.steadiness / n),
      completeness: Math.round(sum.completeness / n),
    };
  });

  const totalPracticeMinutes = computed(() => {
    const totalSec = realReports.value.reduce((acc, r) => acc + r.durationSec, 0);
    return Math.round(totalSec / 60);
  });

  const consecutiveDays = computed(() =>
    calculateConsecutiveDays(realReports.value.map((r) => r.dateKey))
  );

  const displayUserName = computed(() =>
    resolveDisplayUserName(settings.value.userName, locale.value)
  );

  const activityByDay = computed<PracticeActivityDay[]>(() => {
    const map = new Map<string, PracticeActivityDay>();
    for (const r of realReports.value) {
      const existing = map.get(r.dateKey);
      const mins = Math.max(1, Math.round(r.durationSec / 60));
      if (existing) {
        existing.sessions += 1;
        existing.minutes += mins;
        existing.bestScore = Math.max(existing.bestScore, r.overallScore);
      } else {
        map.set(r.dateKey, {
          dateKey: r.dateKey,
          sessions: 1,
          minutes: mins,
          bestScore: r.overallScore,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  });

  function notifyStorageWriteError(err: unknown): void {
    console.warn('[Library] Persistence error:', err);
    if (isQuotaError(err)) {
      try {
        const uiStore = useUiStore();
        const msg = useMessages();
        uiStore.showToast(msg.settings.quotaExceededWarn, 'warning', 2800);
      } catch {
        // ignore outside pinia UI context
      }
    }
  }

  async function init(): Promise<void> {
    if (initialized.value) return;
    loading.value = true;
    try {
      await practiceRepository.seedDemoHistoryIfEmpty(false);
      await refreshAll();
      initialized.value = true;
    } catch (err) {
      console.warn('[Library] Init fallback active:', err);
    } finally {
      loading.value = false;
    }
  }

  async function refreshAll(): Promise<void> {
    const [rpts, recs, custom, prog, userCfg, repoFavs] = await Promise.all([
      practiceRepository.getReports(),
      practiceRepository.getRecordings(),
      practiceRepository.getCustomScores(),
      practiceRepository.getCurriculumProgress(),
      practiceRepository.getSettings(),
      practiceRepository.getFavoriteScoreIds(),
    ]);
    reports.value = rpts;
    recordings.value = recs;
    customScores.value = custom;
    curriculumProgress.value = prog;
    settings.value = userCfg;
    if (repoFavs !== null) {
      favoriteScoreIds.value = repoFavs;
      writeStoredFavoriteScoreIds(repoFavs);
    } else if (favoriteScoreIds.value.length > 0) {
      await practiceRepository.saveFavoriteScoreIds(favoriteScoreIds.value);
    } else {
      favoriteScoreIds.value = [];
    }
  }

  function resolveLocalizedScoreTitle(
    scoreId: string,
    fallbackTitle: string,
    localeCode: 'zh-CN' | 'en-US'
  ): string {
    const entry = findScoreEntry(scoreId);
    if (entry) {
      return localeCode === 'en-US'
        ? entry.titleEn || fallbackTitle || entry.title
        : entry.title || fallbackTitle;
    }
    if (
      scoreId === 'studio-freestyle' &&
      (fallbackTitle === '乐器台双轨即兴创作' || fallbackTitle === 'Studio Dual-Track Improvisation')
    ) {
      return localeCode === 'en-US' ? 'Studio Dual-Track Improvisation' : '乐器台双轨即兴创作';
    }
    return fallbackTitle;
  }

  function findScoreEntry(id: string): UnifiedScoreItem | null {
    const inMain = allScores.value.find((s) => s.id === id);
    if (inMain) return inMain;

    const stage = GRADED_CURRICULUM.find((c) => c.id === id);
    if (stage) {
      return {
        id: stage.id,
        title: stage.title,
        titleEn: stage.titleEn,
        composer: 'Orange Music 阶梯课程',
        composerEn: 'Orange Music Graded Curriculum',
        sourceKind: 'curriculum',
        difficultyLabel: `Lv.${stage.levelNumber}`,
        tags: [stage.focusSkill, `${stage.targetBpm} BPM`],
        description: stage.subtitle,
        musicXml: stage.musicXml,
        curriculumItem: stage,
      };
    }

    const courseAsset = findCourseScoreAsset(id);
    if (courseAsset) {
      const { course, lesson } = courseAsset;
      return {
        id: lesson.scoreId,
        title: lesson.titleZh,
        titleEn: lesson.titleEn,
        composer: lesson.composerZh || course.titleZh,
        composerEn: lesson.composerEn || course.titleEn,
        sourceKind: 'curriculum',
        difficultyLevel: lesson.difficultyLevel,
        difficultyLabel: `Lv.${lesson.difficultyLevel}`,
        tags: [lesson.focusSkillZh],
        tagsEn: [lesson.focusSkillEn],
        description: lesson.subtitleZh,
        descriptionEn: lesson.subtitleEn,
        mxlUrl: lesson.mxlUrl,
      };
    }
    return null;
  }

  function getCourseLessonProgress(lessonId: string): {
    stars: number;
    bestScore: number;
    attempts: number;
  } {
    const p = curriculumProgress.value[lessonId];
    return {
      stars: p?.bestStars ?? 0,
      bestScore: p?.bestScore ?? 0,
      attempts: p?.attempts ?? 0,
    };
  }

  const courseModulesProgress = computed(() => {
    return COURSES_CATALOG.map((course) => {
      const lessons = course.lessons.map((lesson) => {
        const prog = getCourseLessonProgress(lesson.id);
        return {
          ...lesson,
          ...prog,
        };
      });
      const completedLessons = lessons.filter((l) => l.stars > 0).length;
      const earnedStars = lessons.reduce((acc, l) => acc + l.stars, 0);
      const maxStars = lessons.length * 5;
      return {
        ...course,
        lessons,
        completedLessons,
        totalLessons: lessons.length,
        earnedStars,
        maxStars,
      };
    });
  });

  function getParsedScore(id: string): ParsedScore | null {
    const cached = parsedCache.get(id);
    if (cached) return cached;

    const item = findScoreEntry(id);
    if (!item) return null;

    // 兜底首屏默认曲目 builtin-twinkle（复用已在 GRADED_CURRICULUM 打包的 8 小节 XML，零额外体积且支持纯离线同步单测）
    const inlineXml =
      item.musicXml ??
      (item.id === 'builtin-twinkle'
        ? GRADED_CURRICULUM.find((c) => c.id === 'stage-3-twinkle')?.musicXml
        : undefined);
    if (!inlineXml) return null;

    const parsed = parseMusicXml(inlineXml, {
      id: item.id,
      titleOverride: item.title,
      composerOverride: item.composer,
    });
    parsedCache.set(id, parsed);
    return parsed;
  }

  /**
   * 异步按需懒加载标准 `.mxl` 乐谱（命中缓存零耗时；未命中则从同源 `/scores/*.mxl` 拉取并解压解析）
   */
  async function ensureScoreLoaded(scoreId: string): Promise<ParsedScore | null> {
    const syncCached = getParsedScore(scoreId);
    if (syncCached) return syncCached;

    const inflight = inflightLoadMap.get(scoreId);
    if (inflight) return inflight;

    const item = findScoreEntry(scoreId);
    if (!item || !item.mxlUrl) return null;

    const task = (async (): Promise<ParsedScore | null> => {
      try {
        const buf = await safeFetchArrayBuffer(item.mxlUrl!, { timeoutMs: 12_000 });
        const xml = await extractMusicXmlFromMxlBuffer(buf);
        const parsed = parseMusicXml(xml, {
          id: item.id,
          titleOverride: item.title,
          composerOverride: item.composer,
        });
        parsedCache.set(scoreId, parsed);
        return parsed;
      } catch (err) {
        console.warn('[Library] Score load failed:', err);
        return null;
      } finally {
        inflightLoadMap.delete(scoreId);
      }
    })();

    inflightLoadMap.set(scoreId, task);
    return task;
  }

  async function importCustomScoreFile(file: File): Promise<UnifiedScoreItem> {
    const lower = file.name.toLowerCase();
    const isMidi = lower.endsWith('.mid') || lower.endsWith('.midi');
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    let parsed: ParsedScore;
    let musicXml: string;
    let sourceFormat: 'musicxml' | 'midi';

    if (isMidi) {
      const baseName = file.name.replace(/\.(mid|midi)$/i, '');
      const { parseMidiFileAsync } = await import('../engine/score/midi-import');
      const rawParsed = await parseMidiFileAsync(file, {
        scoreId: id,
        titleOverride: baseName,
      });
      musicXml = rawParsed.musicXml;
      // 与后续从持久层 getParsedScore() 二次加载同源解析，确保首会话与刷新后节奏/步骤完全一致
      parsed = parseMusicXml(musicXml, {
        id,
        titleOverride: rawParsed.title,
        composerOverride: rawParsed.composer,
      });
      sourceFormat = 'midi';
    } else {
      const xml = await readMusicXmlFromFile(file);
      const baseName = file.name.replace(/\.(musicxml|xml|mxl)$/i, '');
      parsed = parseMusicXml(xml, { id, titleOverride: baseName });
      musicXml = xml;
      sourceFormat = 'musicxml';
    }

    const stored: StoredCustomScore = {
      id,
      title: parsed.title,
      composer: parsed.composer,
      targetBpm: parsed.targetBpm,
      totalMeasures: parsed.totalMeasures,
      musicXml,
      importedAt: Date.now(),
      sourceFormat,
    };

    try {
      await practiceRepository.saveCustomScore(stored);
    } catch (err) {
      notifyStorageWriteError(err);
      throw err;
    }
    parsedCache.set(id, parsed);
    customScores.value = [stored, ...customScores.value.filter((c) => c.id !== stored.id)];

    return findScoreEntry(id)!;
  }

  async function importScoreFile(file: File): Promise<UnifiedScoreItem> {
    return importCustomScoreFile(file);
  }

  async function importCustomMusicXmlFile(file: File): Promise<UnifiedScoreItem> {
    return importCustomScoreFile(file);
  }

  async function deleteCustomScore(id: string): Promise<void> {
    try {
      await practiceRepository.deleteCustomScore(id);
    } catch (err) {
      notifyStorageWriteError(err);
    }
    parsedCache.delete(id);
    customScores.value = customScores.value.filter((c) => c.id !== id);
    if (favoriteScoreIds.value.includes(id)) {
      const nextFavs = favoriteScoreIds.value.filter((fid) => fid !== id);
      favoriteScoreIds.value = nextFavs;
      writeStoredFavoriteScoreIds(nextFavs);
      void practiceRepository
        .saveFavoriteScoreIds(nextFavs)
        .catch((err) => notifyStorageWriteError(err));
    }
    if (selectedScoreId.value === id) {
      selectedScoreId.value = 'builtin-twinkle';
    }
  }

  async function saveRecordingOnly(recording: RecordingSession): Promise<void> {
    try {
      await practiceRepository.saveRecording(recording);
    } catch (err) {
      notifyStorageWriteError(err);
    }
    recordings.value = [
      recording,
      ...recordings.value.filter((r) => r.id !== recording.id),
    ].sort((a, b) => b.createdAt - a.createdAt);
  }

  async function saveAssessmentOutcome(
    report: AssessmentReport,
    recording: RecordingSession
  ): Promise<void> {
    try {
      await Promise.all([
        practiceRepository.saveReport(report),
        practiceRepository.saveRecording(recording),
      ]);
    } catch (err) {
      notifyStorageWriteError(err);
    }
    reports.value = [
      report,
      ...reports.value.filter((r) => r.id !== report.id),
    ].sort((a, b) => b.createdAt - a.createdAt);
    recordings.value = [
      recording,
      ...recordings.value.filter((r) => r.id !== recording.id),
    ].sort((a, b) => b.createdAt - a.createdAt);

    if (!report.isDemo && report.curriculumItemId) {
      const prev = curriculumProgress.value[report.curriculumItemId];
      curriculumProgress.value = {
        ...curriculumProgress.value,
        [report.curriculumItemId]: {
          itemId: report.curriculumItemId,
          bestStars: prev ? Math.max(prev.bestStars, report.stars) : report.stars,
          bestScore: prev ? Math.max(prev.bestScore, report.overallScore) : report.overallScore,
          attempts: prev ? prev.attempts + 1 : 1,
          lastPracticedAt: Date.now(),
        },
      };
    }
  }

  async function deleteRecording(id: string): Promise<void> {
    try {
      await practiceRepository.deleteRecording(id);
    } catch (err) {
      notifyStorageWriteError(err);
    }
    recordings.value = recordings.value.filter((r) => r.id !== id);
  }

  async function updateSettings(partial: Partial<UserSettings>): Promise<void> {
    const next = { ...settings.value, ...partial };
    settings.value = next;
    try {
      await practiceRepository.saveSettings(next);
    } catch (err) {
      notifyStorageWriteError(err);
    }
  }

  async function seedDemoData(): Promise<void> {
    try {
      await practiceRepository.seedDemoHistoryIfEmpty(true);
      await refreshAll();
    } catch (err) {
      notifyStorageWriteError(err);
    }
  }

  async function clearDemoData(): Promise<void> {
    try {
      await practiceRepository.clearDemoData();
      await refreshAll();
    } catch (err) {
      notifyStorageWriteError(err);
    }
  }

  async function clearAllData(): Promise<void> {
    try {
      await practiceRepository.clearAllData();
    } catch (err) {
      notifyStorageWriteError(err);
    }
    reports.value = [];
    recordings.value = [];
    customScores.value = [];
    curriculumProgress.value = {};
    favoriteScoreIds.value = [];
    settings.value = { ...DEFAULT_USER_SETTINGS };
    parsedCache.clear();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(FAVORITES_STORAGE_KEY);
        localStorage.removeItem(LEGACY_FAVORITES_STORAGE_KEY);
        localStorage.removeItem(PRACTICE_GUIDE_KEY);
        localStorage.removeItem(STAND_GUIDE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    try {
      useInstrumentStore().resetToDefaults();
    } catch {
      // ignore outside pinia context
    }
  }

  async function exportBackup(): Promise<OrangeMusicExportBundle> {
    const bundle = await practiceRepository.exportBundle();
    return {
      ...bundle,
      favoriteScoreIds: Array.from(
        new Set([...(bundle.favoriteScoreIds ?? []), ...favoriteScoreIds.value])
      ),
    };
  }

  async function importBackup(
    bundle: OrangeMusicExportBundle,
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<void> {
    await practiceRepository.importBundle(bundle, mode);
    if (Array.isArray(bundle.favoriteScoreIds)) {
      const cleaned = bundle.favoriteScoreIds.filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0
      );
      const nextFavs =
        mode === 'replace'
          ? Array.from(new Set(cleaned))
          : Array.from(new Set([...favoriteScoreIds.value, ...cleaned]));
      favoriteScoreIds.value = nextFavs;
      writeStoredFavoriteScoreIds(nextFavs);
      await practiceRepository.saveFavoriteScoreIds(nextFavs);
    } else if (mode === 'replace') {
      favoriteScoreIds.value = [];
      writeStoredFavoriteScoreIds([]);
      await practiceRepository.saveFavoriteScoreIds([]);
    }
    parsedCache.clear();
    await refreshAll();
    try {
      await useInstrumentStore().reloadFromStorage();
    } catch {
      // ignore outside pinia context
    }
  }

  return {
    initialized,
    loading,
    reports,
    realReports,
    recordings,
    customScores,
    curriculumProgress,
    settings,
    displayUserName,
    selectedScoreId,
    favoriteScoreIds,
    allScores,
    isFavoriteScore,
    toggleFavoriteScore,
    curriculumLevels,
    courseModulesProgress,
    getCourseLessonProgress,
    latestReport,
    hasDemoOnlyData,
    hasAnyDemoData,
    averageDimensions,
    totalPracticeMinutes,
    consecutiveDays,
    activityByDay,
    init,
    refreshAll,
    findScoreEntry,
    resolveLocalizedScoreTitle,
    getParsedScore,
    ensureScoreLoaded,
    importCustomScoreFile,
    importCustomMusicXmlFile,
    importScoreFile,
    deleteCustomScore,
    saveRecordingOnly,
    saveAssessmentOutcome,
    deleteRecording,
    updateSettings,
    seedDemoData,
    clearDemoData,
    clearAllData,
    exportBackup,
    importBackup,
  };
});

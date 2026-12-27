// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP_CONFIG } from '../src/config/app';
import { DEFAULT_MEMORY_PRESETS } from '../src/config/audio';
import { formatDateKey } from '../src/engine/evaluator/scorer';
import type { AssessmentReport, RecordingSession } from '../src/engine/types';
import {
  DEFAULT_USER_SETTINGS,
  IndexedDbPracticeRepository,
  type OrangeMusicExportBundle,
  type StoredCustomScore,
} from '../src/storage/repository';

const activeRepos: IndexedDbPracticeRepository[] = [];

async function resetIndexedDb(): Promise<void> {
  for (const r of activeRepos.splice(0, activeRepos.length)) {
    const internal = r as unknown as { dbPromise: Promise<{ close: () => void }> | null };
    if (internal.dbPromise) {
      try {
        const db = await internal.dbPromise;
        db.close();
      } catch {
        // ignore close errors
      }
      internal.dbPromise = null;
    }
  }
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(APP_CONFIG.storageDbName);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

function createRepo(): IndexedDbPracticeRepository {
  const repo = new IndexedDbPracticeRepository();
  activeRepos.push(repo);
  return repo;
}

function makeReport(overrides: Partial<AssessmentReport> = {}): AssessmentReport {
  const createdAt = overrides.createdAt ?? Date.now();
  return {
    id: overrides.id ?? `rpt-${Math.random().toString(36).slice(2, 8)}`,
    scoreId: overrides.scoreId ?? 'builtin-twinkle',
    scoreTitle: overrides.scoreTitle ?? '小星星变奏入门（C大调）',
    createdAt,
    dateKey: formatDateKey(createdAt),
    durationSec: 120,
    targetBpm: 88,
    detectedBpm: 86,
    dimensions: {
      pitchAccuracy: 92,
      relativeRhythm: 88,
      tempoAdherence: 90,
      steadiness: 86,
      completeness: 95,
    },
    overallScore: 90,
    stars: 4,
    matchedCount: 40,
    expectedCount: 42,
    wrongCount: 1,
    missedCount: 1,
    mistakes: [],
    ...overrides,
  };
}

function makeRecording(overrides: Partial<RecordingSession> = {}): RecordingSession {
  const createdAt = overrides.createdAt ?? Date.now();
  return {
    id: overrides.id ?? `rec-${Math.random().toString(36).slice(2, 8)}`,
    reportId: overrides.reportId ?? 'rpt-1',
    scoreId: overrides.scoreId ?? 'builtin-twinkle',
    scoreTitle: overrides.scoreTitle ?? '小星星变奏入门（C大调）',
    createdAt,
    durationMs: 12_000,
    targetBpm: 88,
    detectedBpm: 86,
    overallScore: 90,
    stars: 4,
    source: 'ble',
    events: [
      { type: 'noteOn', midi: 60, velocity: 84, offsetMs: 100 },
      { type: 'noteOff', midi: 60, velocity: 0, offsetMs: 420 },
    ],
    ...overrides,
  };
}

describe('v0.9.1 IndexedDbPracticeRepository (fake-indexeddb)', () => {
  beforeEach(async () => {
    await resetIndexedDb();
  });

  afterEach(async () => {
    await resetIndexedDb();
  });

  it('1. 真实建库并完成 AssessmentReport / RecordingSession / UserSettings / CustomScore / favoriteScoreIds 读写', async () => {
    const repo = createRepo();

    // Reports 读写及按 createdAt 倒序排列
    const rOld = makeReport({ id: 'r-old', createdAt: 1_700_000_000_000, overallScore: 81 });
    const rNew = makeReport({ id: 'r-new', createdAt: 1_700_000_090_000, overallScore: 94 });
    await repo.saveReport(rOld);
    await repo.saveReport(rNew);
    const reports = await repo.getReports();
    expect(reports.map((r) => r.id)).toEqual(['r-new', 'r-old']);

    // Recordings 读写及删除
    const rec1 = makeRecording({ id: 'rec-1', createdAt: 1000, kind: 'assessment' });
    const rec2 = makeRecording({ id: 'rec-2', createdAt: 2000, kind: 'freeplay' });
    await repo.saveRecording(rec1);
    await repo.saveRecording(rec2);
    expect((await repo.getRecordings()).map((r) => r.id)).toEqual(['rec-2', 'rec-1']);
    await repo.deleteRecording('rec-1');
    expect((await repo.getRecordings()).map((r) => r.id)).toEqual(['rec-2']);

    // UserSettings 读写（含老默认用户名自动去标签迁移）
    await repo.saveSettings({
      ...DEFAULT_USER_SETTINGS,
      userName: '成人学琴练习者',
      dailyGoalMinutes: 35,
      masterVolume: 0.85,
    });
    const migratedSettings = await repo.getSettings();
    expect(migratedSettings.userName).toBe(DEFAULT_USER_SETTINGS.userName);
    expect(migratedSettings.dailyGoalMinutes).toBe(35);
    expect(migratedSettings.masterVolume).toBe(0.85);

    await repo.saveSettings({
      ...migratedSettings,
      userName: 'Clara',
    });
    expect((await repo.getSettings()).userName).toBe('Clara');

    // CustomScore 读写与删除
    const custom: StoredCustomScore = {
      id: 'custom-bach-1',
      title: 'Prelude Test',
      composer: 'J.S. Bach',
      targetBpm: 92,
      totalMeasures: 4,
      musicXml: '<score-partwise/>',
      importedAt: 5000,
      sourceFormat: 'midi',
    };
    await repo.saveCustomScore(custom);
    expect(await repo.getCustomScores()).toHaveLength(1);
    expect((await repo.getCustomScores())[0].sourceFormat).toBe('midi');
    await repo.deleteCustomScore('custom-bach-1');
    expect(await repo.getCustomScores()).toHaveLength(0);

    // favoriteScoreIds 去重持久化
    await repo.saveFavoriteScoreIds(['builtin-elise', 'builtin-twinkle', 'builtin-elise', '']);
    expect(await repo.getFavoriteScoreIds()).toEqual(['builtin-elise', 'builtin-twinkle']);
  });

  it('2. saveReport 隔离 isDemo: true 不解锁 curriculumProgress，真实报告只升不降更新最佳星级与高分', async () => {
    const repo = createRepo();

    // 演示高分报告绝不写入课程进度
    await repo.saveReport(
      makeReport({
        id: 'demo-5star',
        curriculumItemId: 'stage-1-five-finger',
        isDemo: true,
        stars: 5,
        overallScore: 99,
      })
    );
    expect(await repo.getReports()).toHaveLength(1);
    expect(await repo.getCurriculumProgress()).toEqual({});

    // 真实报告正确写入并刷新最大值
    await repo.saveReport(
      makeReport({
        id: 'real-first',
        curriculumItemId: 'stage-1-five-finger',
        isDemo: false,
        stars: 4,
        overallScore: 87,
      })
    );
    let prog = await repo.getCurriculumProgress();
    expect(prog['stage-1-five-finger']).toMatchObject({
      itemId: 'stage-1-five-finger',
      bestStars: 4,
      bestScore: 87,
      attempts: 1,
    });

    // 低分重练不覆盖历史最高
    await repo.saveReport(
      makeReport({
        id: 'real-lower',
        curriculumItemId: 'stage-1-five-finger',
        isDemo: false,
        stars: 2,
        overallScore: 68,
      })
    );
    prog = await repo.getCurriculumProgress();
    expect(prog['stage-1-five-finger'].bestStars).toBe(4);
    expect(prog['stage-1-five-finger'].bestScore).toBe(87);
    expect(prog['stage-1-five-finger'].attempts).toBe(2);

    // 更高分重练刷新最佳成绩
    await repo.saveReport(
      makeReport({
        id: 'real-best',
        curriculumItemId: 'stage-1-five-finger',
        isDemo: false,
        stars: 5,
        overallScore: 96,
      })
    );
    prog = await repo.getCurriculumProgress();
    expect(prog['stage-1-five-finger'].bestStars).toBe(5);
    expect(prog['stage-1-five-finger'].bestScore).toBe(96);
    expect(prog['stage-1-five-finger'].attempts).toBe(3);
  });

  it('3. exportBundle + importBundle 验证 merge Max 保留、replace 原子覆盖与非法/脏字段严格白名单清洗', async () => {
    const repo = createRepo();

    await repo.saveReport(
      makeReport({
        id: 'r-existing',
        curriculumItemId: 'stage-2-five-finger-g',
        overallScore: 95,
        stars: 5,
      })
    );
    await repo.saveFavoriteScoreIds(['builtin-minuet']);

    const exported = await repo.exportBundle();
    expect(exported.appId).toBe(APP_CONFIG.id);
    expect(exported.favoriteScoreIds).toEqual(['builtin-minuet']);
    expect(exported.reports.map((r) => r.id)).toEqual(['r-existing']);

    // 拒绝来源不匹配/坏条目
    await expect(
      repo.importBundle({
        ...exported,
        appId: 'foreign-app',
      })
    ).rejects.toThrow();

    await expect(
      repo.importBundle({
        ...exported,
        reports: [{ bad: true } as unknown as AssessmentReport],
      })
    ).rejects.toThrow();

    // merge 导入：包含低分旧进度 + 超限脏字段 + 新收藏 + 额外自定义未知属性
    const dirtyMergeBundle = {
      appId: APP_CONFIG.id,
      version: APP_CONFIG.version,
      exportedAt: Date.now(),
      settings: {
        ...DEFAULT_USER_SETTINGS,
        userName: 'MergedPlayer',
        dailyGoalMinutes: 999,
        masterVolume: -2,
        __injectedEvil: 'drop-me',
      } as unknown as OrangeMusicExportBundle['settings'],
      reports: [
        {
          ...makeReport({
            id: 'r-imported-clamped',
            overallScore: 145,
            stars: 9,
            dimensions: {
              pitchAccuracy: 120,
              relativeRhythm: -15,
              tempoAdherence: 85,
              steadiness: 88,
              completeness: 92,
            },
          }),
          extraMaliciousField: 'strip-me',
        } as unknown as AssessmentReport,
      ],
      recordings: [makeRecording({ id: 'rec-merged' })],
      customScores: [
        {
          id: 'cs-merged',
          title: 'Imported Waltz',
          composer: 'Chopin',
          targetBpm: 110,
          totalMeasures: 8,
          musicXml: '<score-partwise/>',
          importedAt: 8000,
        },
      ],
      curriculumProgress: {
        'stage-2-five-finger-g': {
          itemId: 'stage-2-five-finger-g',
          bestStars: 2,
          bestScore: 60,
          attempts: 1,
          lastPracticedAt: 10,
        },
        ['__proto__' as string]: {
          itemId: '__proto__',
          bestStars: 5,
          bestScore: 100,
          attempts: 1,
          lastPracticedAt: 1,
        },
      },
      instrumentPresets: [
        {
          ...DEFAULT_MEMORY_PRESETS[0],
          reverbWet: 88,
          unknownHack: true,
        } as unknown as (typeof DEFAULT_MEMORY_PRESETS)[number],
      ],
      favoriteScoreIds: ['builtin-elise', ''],
    } satisfies OrangeMusicExportBundle;

    await repo.importBundle(dirtyMergeBundle, 'merge');

    // merge 保留原有 r-existing 并纳入 r-imported-clamped，且脏/越界字段已被白名单清洗
    const mergedReports = await repo.getReports();
    expect(mergedReports.map((r) => r.id).sort()).toEqual(['r-existing', 'r-imported-clamped']);
    const clampedRpt = mergedReports.find((r) => r.id === 'r-imported-clamped')!;
    expect(clampedRpt.overallScore).toBe(100);
    expect(clampedRpt.stars).toBe(5);
    expect(clampedRpt.dimensions.pitchAccuracy).toBe(100);
    expect(clampedRpt.dimensions.relativeRhythm).toBe(0);
    expect((clampedRpt as unknown as Record<string, unknown>).extraMaliciousField).toBeUndefined();

    // merge 保留已有更高课程进度 (5★/95) 不被低分 (2★/60) 覆盖
    const mergedProg = await repo.getCurriculumProgress();
    expect(mergedProg['stage-2-five-finger-g'].bestStars).toBe(5);
    expect(mergedProg['stage-2-five-finger-g'].bestScore).toBe(95);
    expect(Object.prototype.hasOwnProperty.call(mergedProg, '__proto__')).toBe(false);

    // Settings 严格白名单裁剪与区间限制
    const cleanedSettings = await repo.getSettings();
    expect(cleanedSettings.userName).toBe('MergedPlayer');
    expect(cleanedSettings.dailyGoalMinutes).toBe(180);
    expect(cleanedSettings.masterVolume).toBe(0);
    expect((cleanedSettings as unknown as Record<string, unknown>).__injectedEvil).toBeUndefined();

    // Presets 清洗
    const cleanedPresets = await repo.getInstrumentPresets();
    expect(cleanedPresets[0].reverbWet).toBe(0.8);
    expect((cleanedPresets[0] as unknown as Record<string, unknown>).unknownHack).toBeUndefined();

    // Favorites 合并去重且剔除空串
    expect(((await repo.getFavoriteScoreIds()) ?? []).sort()).toEqual([
      'builtin-elise',
      'builtin-minuet',
    ]);

    // replace 原子覆盖所有旧数据
    await repo.importBundle(
      {
        appId: APP_CONFIG.id,
        version: APP_CONFIG.version,
        exportedAt: Date.now(),
        settings: { ...DEFAULT_USER_SETTINGS, userName: 'ReplacedOnly' },
        reports: [makeReport({ id: 'r-only-replaced', overallScore: 77, stars: 3 })],
        recordings: [],
        customScores: [],
        curriculumProgress: {
          'stage-3-twinkle': {
            itemId: 'stage-3-twinkle',
            bestStars: 3,
            bestScore: 77,
            attempts: 1,
            lastPracticedAt: 9999,
          },
        },
        favoriteScoreIds: ['builtin-claire'],
      },
      'replace'
    );

    expect((await repo.getReports()).map((r) => r.id)).toEqual(['r-only-replaced']);
    expect(await repo.getRecordings()).toHaveLength(0);
    expect(await repo.getCustomScores()).toHaveLength(0);
    expect(Object.keys(await repo.getCurriculumProgress())).toEqual(['stage-3-twinkle']);
    expect(await repo.getFavoriteScoreIds()).toEqual(['builtin-claire']);
    expect((await repo.getSettings()).userName).toBe('ReplacedOnly');
  });

  it('4. clearDemoData 精准清除演示记录并准确重算受影响课程进度，clearAllData 清空全部表含收藏夹', async () => {
    const repo = createRepo();

    // stage-1: 1 份真实低分 (3★, 78分) + 1 份演示高分 (5★, 99分)
    await repo.saveReport(
      makeReport({
        id: 'real-s1',
        curriculumItemId: 'stage-1-five-finger',
        isDemo: false,
        stars: 3,
        overallScore: 78,
        createdAt: 1000,
      })
    );
    await repo.saveReport(
      makeReport({
        id: 'demo-s1',
        curriculumItemId: 'stage-1-five-finger',
        isDemo: true,
        stars: 5,
        overallScore: 99,
        createdAt: 2000,
      })
    );

    // 模拟历史演示数据写入过 curriculumProgress 的情况
    await repo.updateCurriculumProgress('stage-1-five-finger', 5, 99);
    await repo.saveReport(
      makeReport({
        id: 'demo-only-s4',
        curriculumItemId: 'stage-4-scale',
        isDemo: true,
        stars: 4,
        overallScore: 88,
        createdAt: 3000,
      })
    );
    await repo.updateCurriculumProgress('stage-4-scale', 4, 88);

    await repo.saveRecording(makeRecording({ id: 'rec-demo', isDemo: true }));
    await repo.saveRecording(makeRecording({ id: 'rec-real', isDemo: false }));
    await repo.saveCustomScore({
      id: 'cs-keep',
      title: 'Keep Score',
      composer: 'Me',
      targetBpm: 90,
      totalMeasures: 4,
      musicXml: '<score-partwise/>',
      importedAt: 4000,
    });
    await repo.saveFavoriteScoreIds(['builtin-elise']);

    // clearDemoData 后：仅清演示数据、stage-1 重算回真实 3★/78、stage-4 清除、真实录音/自导入/收藏保留
    await repo.clearDemoData();
    expect((await repo.getReports()).map((r) => r.id)).toEqual(['real-s1']);
    expect((await repo.getRecordings()).map((r) => r.id)).toEqual(['rec-real']);
    expect(await repo.getCustomScores()).toHaveLength(1);
    expect(await repo.getFavoriteScoreIds()).toEqual(['builtin-elise']);

    const progAfterDemoClear = await repo.getCurriculumProgress();
    expect(progAfterDemoClear['stage-4-scale']).toBeUndefined();
    expect(progAfterDemoClear['stage-1-five-finger']).toMatchObject({
      itemId: 'stage-1-five-finger',
      bestStars: 3,
      bestScore: 78,
      attempts: 1,
    });

    // clearAllData 后：全部对象存储表、课程进度与收藏夹彻底归零
    await repo.saveSettings({ ...DEFAULT_USER_SETTINGS, userName: 'CustomUser' });
    await repo.clearAllData();
    expect(await repo.getReports()).toHaveLength(0);
    expect(await repo.getRecordings()).toHaveLength(0);
    expect(await repo.getCustomScores()).toHaveLength(0);
    expect(await repo.getCurriculumProgress()).toEqual({});
    expect(await repo.getFavoriteScoreIds()).toEqual([]);
    expect((await repo.getSettings()).userName).toBe(DEFAULT_USER_SETTINGS.userName);
  });
});

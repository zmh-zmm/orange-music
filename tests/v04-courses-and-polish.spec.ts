import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { COURSES_CATALOG, findCourseScoreAsset } from '../src/data/courses';
import { GRADED_CURRICULUM } from '../src/data/curriculum';
import { BUILTIN_SCORE_CATALOG } from '../src/data/score-catalog';
import { InstrumentAudioEngine } from '../src/engine/audio/instrument-engine';
import { ScoreAuditionController } from '../src/engine/audio/score-preview';
import {
  extractMusicXmlFromMxlBuffer,
  parseMusicXml,
} from '../src/engine/score/musicxml-parser';
import { enUSMessages } from '../src/i18n/en-US';
import { zhCNMessages } from '../src/i18n/zh-CN';
import {
  DEFAULT_USER_SETTINGS,
  migrateLegacyUserName,
} from '../src/storage/repository';
import { useDeviceStore, engineRuntime } from '../src/stores/device';
import { useLibraryStore } from '../src/stores/library';
import { useSessionStore } from '../src/stores/session';

const SCORES_DIR = path.resolve(__dirname, '../public/scores');

async function loadMxlFromDisk(mxlUrl: string) {
  const fileName = mxlUrl.replace(/^\/scores\//, '');
  const absPath = path.join(SCORES_DIR, fileName);
  expect(fs.existsSync(absPath), `Missing MXL file: ${absPath}`).toBe(true);
  const buf = fs.readFileSync(absPath);
  expect(buf.byteLength).toBeGreaterThan(500);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const xml = await extractMusicXmlFromMxlBuffer(ab);
  return { absPath, xml };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('v0.4 第二棒：老缓存迁移、两层公版微课程、分段独立分级与红线单测', () => {
  it('1. 老缓存「成人」用户名静默迁移：精准清理旧默认值，绝不覆写自定义真名', () => {
    expect(migrateLegacyUserName('成人学琴练习者')).toEqual({
      userName: '钢琴练习者',
      migrated: true,
    });
    expect(migrateLegacyUserName('Adult Pianist')).toEqual({
      userName: '钢琴练习者',
      migrated: true,
    });
    expect(migrateLegacyUserName('  adult pianist  ')).toEqual({
      userName: '钢琴练习者',
      migrated: true,
    });
    expect(migrateLegacyUserName('张蒋璋')).toEqual({
      userName: '张蒋璋',
      migrated: false,
    });
    expect(migrateLegacyUserName(undefined)).toEqual({
      userName: DEFAULT_USER_SETTINGS.userName,
      migrated: false,
    });
  });

  it('2. 全站零“成人 / Adult”限定标签审计', () => {
    expect(JSON.stringify(zhCNMessages)).not.toMatch(/成人/);
    expect(JSON.stringify(enUSMessages)).not.toMatch(/adult/i);
    expect(DEFAULT_USER_SETTINGS.userName).not.toMatch(/成人|adult/i);

    for (const stage of GRADED_CURRICULUM) {
      expect(stage.title).not.toMatch(/成人|adult/i);
      expect(stage.subtitle).not.toMatch(/成人|adult/i);
      expect(stage.focusSkill).not.toMatch(/成人|adult/i);
      expect(stage.stageGroup).not.toMatch(/成人|adult/i);
    }

    for (const course of COURSES_CATALOG) {
      expect(course.tierLabelZh).not.toMatch(/成人/);
      expect(course.tierLabelEn).not.toMatch(/adult/i);
      expect(course.titleZh).not.toMatch(/成人/);
      expect(course.titleEn).not.toMatch(/adult/i);
      expect(course.summaryZh).not.toMatch(/成人/);
      expect(course.summaryEn).not.toMatch(/adult/i);
      for (const lesson of course.lessons) {
        expect(lesson.titleZh).not.toMatch(/成人/);
        expect(lesson.titleEn).not.toMatch(/adult/i);
        expect(lesson.subtitleZh).not.toMatch(/成人/);
        expect(lesson.subtitleEn).not.toMatch(/adult/i);
        expect(lesson.prepTipsZh.join(' ')).not.toMatch(/成人/);
        expect(lesson.prepTipsEn.join(' ')).not.toMatch(/adult/i);
      }
    }
  });

  it('3. 两层课程结构完整性：覆盖 3 大分级段、>=6 门课程且无损保留全部 stage-1..stage-9', () => {
    const tiers = new Set(COURSES_CATALOG.map((c) => c.tierId));
    expect(tiers.has('starter')).toBe(true);
    expect(tiers.has('intermediate')).toBe(true);
    expect(tiers.has('mastery')).toBe(true);
    expect(COURSES_CATALOG.length).toBeGreaterThanOrEqual(6);

    const allLessonIds = new Set<string>();
    for (const course of COURSES_CATALOG) {
      expect([1, 2, 3, 4, 5]).toContain(course.difficultyLevel);
      expect(course.lessons.length).toBeGreaterThanOrEqual(3);
      for (const lesson of course.lessons) {
        expect([1, 2, 3, 4, 5]).toContain(lesson.difficultyLevel);
        expect(lesson.prepTipsZh.length).toBeGreaterThanOrEqual(2);
        expect(lesson.prepTipsEn.length).toBeGreaterThanOrEqual(2);
        expect(allLessonIds.has(lesson.id)).toBe(false);
        allLessonIds.add(lesson.id);

        if (lesson.sectionId) {
          const catalogItem = BUILTIN_SCORE_CATALOG.find(
            (b) => b.id === lesson.scoreId
          );
          expect(
            catalogItem?.sections.some((s) => s.id === lesson.sectionId),
            `Invalid sectionId ${lesson.sectionId} for ${lesson.scoreId}`
          ).toBe(true);
        }
        if (lesson.mxlUrl) {
          expect(findCourseScoreAsset(lesson.scoreId)?.lesson.id).toBe(lesson.id);
        }
      }
    }

    for (const stage of GRADED_CURRICULUM) {
      expect(allLessonIds.has(stage.id), `Missing legacy stage: ${stage.id}`).toBe(
        true
      );
    }
  });

  it('4. 新增公版经典教材 course-*.mxl 资产解析与音域合法性校验', async () => {
    const courseMxlLessons = COURSES_CATALOG.flatMap((c) =>
      c.lessons.filter((l) => Boolean(l.mxlUrl))
    );
    expect(courseMxlLessons.length).toBeGreaterThanOrEqual(4);

    for (const lesson of courseMxlLessons) {
      expect(lesson.mxlUrl).toMatch(/^\/scores\/course-[a-z0-9-]+\.mxl$/);
      const { xml } = await loadMxlFromDisk(lesson.mxlUrl!);
      const parsed = parseMusicXml(xml, {
        id: lesson.scoreId,
        titleOverride: lesson.titleZh,
      });
      expect(parsed.totalMeasures).toBeGreaterThanOrEqual(8);
      expect(parsed.steps.length).toBeGreaterThan(20);
      const hands = new Set(parsed.steps.flatMap((s) => s.notes.map((n) => n.hand)));
      expect(hands.has('right')).toBe(true);
      expect(hands.has('left')).toBe(true);
      for (const step of parsed.steps) {
        for (const note of step.notes) {
          expect(note.midi).toBeGreaterThanOrEqual(21);
          expect(note.midi).toBeLessThanOrEqual(108);
        }
      }
    }
  }, 20_000);

  it('5. 全部内置名曲乐段独立分级、小节边界与多级分化梯度核验', async () => {
    expect(BUILTIN_SCORE_CATALOG.length).toBeGreaterThanOrEqual(30);

    for (const item of BUILTIN_SCORE_CATALOG) {
      expect(item.sections.length).toBeGreaterThanOrEqual(2);
      const { xml } = await loadMxlFromDisk(item.mxlUrl);
      const parsed = parseMusicXml(xml, { id: item.id });

      for (const sec of item.sections) {
        expect([1, 2, 3, 4, 5]).toContain(sec.difficultyLevel);
        expect(sec.startMeasure).toBeGreaterThanOrEqual(1);
        expect(sec.endMeasure).toBeGreaterThanOrEqual(sec.startMeasure);
        expect(
          sec.endMeasure,
          `${item.id}:${sec.id} endMeasure=${sec.endMeasure} > total=${parsed.totalMeasures}`
        ).toBeLessThanOrEqual(parsed.totalMeasures);
      }
    }

    // 确认长难名曲内部存在真实分级分化
    for (const id of [
      'builtin-elise',
      'builtin-alla-turca',
      'builtin-clair-de-lune',
      'builtin-moonlight-3',
    ]) {
      const piece = BUILTIN_SCORE_CATALOG.find((b) => b.id === id)!;
      const levels = new Set(piece.sections.map((s) => s.difficultyLevel));
      expect(levels.size, `${id} should have multi-tier section levels`).toBeGreaterThanOrEqual(2);
    }
  }, 60_000);

  it('6. 乐段直达练琴（A-B 循环与慢速起手）、分段试听与测评无声红线保护', async () => {
    setActivePinia(createPinia());
    const sessionStore = useSessionStore();
    const deviceStore = useDeviceStore();
    const libraryStore = useLibraryStore();

    const eliseItem = BUILTIN_SCORE_CATALOG.find((b) => b.id === 'builtin-elise')!;
    const eliseXml = await loadMxlFromDisk(eliseItem.mxlUrl);
    const parsedElise = parseMusicXml(eliseXml.xml, { id: eliseItem.id });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => {
          const buf = fs.readFileSync(path.join(SCORES_DIR, 'builtin-elise.mxl'));
          return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        },
      }))
    );

    const loaded = await sessionStore.loadScore('builtin-elise');
    expect(loaded).toBe(true);
    expect(libraryStore.findScoreEntry('course-beyer-op101-15')?.mxlUrl).toBe(
      '/scores/course-beyer-op101-15.mxl'
    );

    const sectionC = eliseItem.sections.find((s) => s.id === 'sec-elise-c')!;
    sessionStore.applyPracticeSectionLaunch(sectionC, sectionC.recommendedSpeedRatio);

    expect(sessionStore.loopEnabled).toBe(true);
    expect(sessionStore.loopStartMeasure).toBe(sectionC.startMeasure);
    expect(sessionStore.loopEndMeasure).toBe(sectionC.endMeasure);
    expect(sessionStore.practiceBpm).toBe(
      Math.round(parsedElise.targetBpm * (sectionC.recommendedSpeedRatio ?? 0.7))
    );
    expect(sessionStore.currentMeasureNumber).toBe(sectionC.startMeasure);

    // 验证分段试听支持指定起止小节，且一旦切入测评模式硬锁绝不漏声
    const audioEngine = new InstrumentAudioEngine();
    const audition = new ScoreAuditionController({
      instrument: audioEngine,
      isHardMutedLocked: () => sessionStore.mode === 'assessment',
    });
    expect(
      audition.startPreview(parsedElise, {
        startMeasure: sectionC.startMeasure,
        endMeasure: sectionC.endMeasure,
      })
    ).toBe(true);
    audition.stopPreview();

    // 切入测评模式 -> 强制全曲双手 + 100% 原速 + 绝对静音 + 停止试听不绕过锁
    sessionStore.setMode('assessment');
    expect(sessionStore.loopEnabled).toBe(false);
    expect(sessionStore.handFilter).toBe('both');
    expect(sessionStore.practiceBpm).toBe(parsedElise.targetBpm);
    expect(sessionStore.isAudioOutputActive).toBe(false);
    expect(engineRuntime.instrument.isMuted()).toBe(true);
    expect(deviceStore.audioAllowed).toBe(false);
    expect(audition.startPreview(parsedElise)).toBe(false);
  });
});

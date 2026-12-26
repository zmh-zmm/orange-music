import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { BUILTIN_SCORE_CATALOG } from '../src/data/score-catalog';
import { ADULT_CURRICULUM } from '../src/data/curriculum';
import { ScoreAuditionController } from '../src/engine/audio/score-preview';
import { InstrumentAudioEngine } from '../src/engine/audio/instrument-engine';
import {
  generateProceduralCoverMeta,
  levelToRoman,
} from '../src/engine/score/cover-generator';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { enUSMessages } from '../src/i18n/en-US';
import { zhCNMessages } from '../src/i18n/zh-CN';
import { buildAppRoutes } from '../src/router/routes';
import { useLibraryStore } from '../src/stores/library';
import { useSessionStore } from '../src/stores/session';

const COVERS_DIR = path.resolve(__dirname, '../public/covers');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('orange_music_favorite_scores_v1');
  }
});

describe('v0.4 第一棒：曲馆封面体系、4-Tab 架构、收藏与试听防串音单测', () => {
  it('1. 全部内置名曲本地 .webp 封面资产完整性、体积上限与元数据审计', () => {
    expect(BUILTIN_SCORE_CATALOG.length).toBeGreaterThanOrEqual(30);
    let totalBytes = 0;

    for (const item of BUILTIN_SCORE_CATALOG) {
      expect(item.coverUrl).toMatch(/^\/covers\/[a-z0-9-]+\.webp$/);
      expect(item.coverUrl).not.toMatch(/^https?:\/\//i);
      expect(item.coverAccent).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(item.opusCode.trim().length).toBeGreaterThanOrEqual(2);
      expect(item.coverCredit.trim().length).toBeGreaterThanOrEqual(6);

      const fileName = item.coverUrl.replace(/^\/covers\//, '');
      const absPath = path.join(COVERS_DIR, fileName);
      expect(fs.existsSync(absPath), `Missing cover file: ${absPath}`).toBe(true);
      const size = fs.statSync(absPath).size;
      expect(size, `Cover too small: ${absPath}`).toBeGreaterThan(2 * 1024);
      totalBytes += size;
    }

    expect(totalBytes).toBeLessThanOrEqual(1400 * 1024);
  });

  it('2. 罗马数字难度映射与自导入声纹封面生成器（确定性、无 NaN）', () => {
    expect(levelToRoman(1)).toBe('I');
    expect(levelToRoman(2)).toBe('II');
    expect(levelToRoman(3)).toBe('III');
    expect(levelToRoman(4)).toBe('IV');
    expect(levelToRoman(5)).toBe('V');
    expect(levelToRoman(undefined)).toBe('III');
    expect(levelToRoman(99)).toBe('V');
    expect(levelToRoman(0)).toBe('I');

    const m1 = generateProceduralCoverMeta({
      id: 'custom-bach-1',
      title: 'Bach Invention No. 1',
      bpm: 108,
      measures: 22,
    });
    const m2 = generateProceduralCoverMeta({
      id: 'custom-bach-1',
      title: 'Bach Invention No. 1',
      bpm: 108,
      measures: 22,
    });

    expect(m1).toEqual(m2);
    expect(m1.bgFrom).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(m1.bgTo).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(m1.accentHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(m1.opusBadge).toBe('XML · 22M');
    expect(m1.curves.length).toBeGreaterThanOrEqual(3);
    for (const c of m1.curves) {
      expect(c.pathData).toContain('M ');
      expect(c.pathData).not.toContain('NaN');
      expect(Number.isFinite(c.amp)).toBe(true);
      expect(Number.isFinite(c.opacity)).toBe(true);
    }
  });

  it('3. 4-Tab 路由映射、/library 历史兼容重定向（保留 query）与双语底栏标签校验', async () => {
    const stub = { template: '<div />' };
    const testRouter = createRouter({
      history: createMemoryHistory(),
      routes: buildAppRoutes({
        library: stub,
        practice: stub,
        instrument: stub,
        archive: stub,
        recordings: stub,
        settings: stub,
      }),
    });

    await testRouter.push('/');
    expect(testRouter.currentRoute.value.name).toBe('library');

    await testRouter.push('/library?tab=curriculum&import=1');
    expect(testRouter.currentRoute.value.path).toBe('/');
    expect(testRouter.currentRoute.value.query).toEqual({
      tab: 'curriculum',
      import: '1',
    });

    await testRouter.push('/archive');
    expect(testRouter.currentRoute.value.name).toBe('archive');

    for (const p of ['/practice', '/instrument', '/recordings', '/settings']) {
      await testRouter.push(p);
      expect(testRouter.currentRoute.value.path).toBe(p);
    }

    expect(zhCNMessages.nav.tabLibrary).toBe('曲馆');
    expect(zhCNMessages.nav.tabPractice).toBe('练琴');
    expect(zhCNMessages.nav.tabInstrument).toBe('琴房');
    expect(zhCNMessages.nav.tabArchive).toBe('档案');

    expect(enUSMessages.nav.tabLibrary).toBe('Library');
    expect(enUSMessages.nav.tabPractice).toBe('Practice');
    expect(enUSMessages.nav.tabInstrument).toBe('Studio');
    expect(enUSMessages.nav.tabArchive).toBe('Archive');
  });

  it('4. 收藏曲目列表持久化读写与自动去重', () => {
    localStorage.setItem(
      'orange_music_favorite_scores_v1',
      JSON.stringify(['builtin-moonlight-1', 'builtin-moonlight-1', ''])
    );

    setActivePinia(createPinia());
    const lib1 = useLibraryStore();
    expect(lib1.favoriteScoreIds).toEqual(['builtin-moonlight-1']);
    expect(lib1.isFavoriteScore('builtin-moonlight-1')).toBe(true);

    const added = lib1.toggleFavoriteScore('builtin-clair-de-lune');
    expect(added).toBe(true);
    expect(lib1.isFavoriteScore('builtin-clair-de-lune')).toBe(true);

    const removed = lib1.toggleFavoriteScore('builtin-moonlight-1');
    expect(removed).toBe(false);
    expect(lib1.isFavoriteScore('builtin-moonlight-1')).toBe(false);

    // 模拟冷启动新建 Pinia 恢复持久化收藏列表
    setActivePinia(createPinia());
    const lib2 = useLibraryStore();
    expect(lib2.favoriteScoreIds).toEqual(['builtin-clair-de-lune']);
  });

  it('5. 开练弹层真钢试听控制器：关窗干净释放踏板 CC64=0，测评模式下严禁绕过静音硬锁', () => {
    vi.useFakeTimers();

    const fakeMasterGain = {
      gain: {
        value: 1,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn((val: number) => {
          fakeMasterGain.gain.value = val;
        }),
        linearRampToValueAtTime: vi.fn((val: number) => {
          fakeMasterGain.gain.value = val;
        }),
      },
      connect: vi.fn(),
    };
    const fakeCtx = {
      state: 'running',
      currentTime: 1,
      resume: vi.fn(async () => {}),
      createGain: vi.fn(() => ({ ...fakeMasterGain })),
      createDynamicsCompressor: vi.fn(() => ({
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        attack: { value: 0 },
        release: { value: 0 },
        connect: vi.fn(),
      })),
      createWaveShaper: vi.fn(() => ({ curve: null, oversample: 'none', connect: vi.fn() })),
      createBiquadFilter: vi.fn(() => ({
        type: 'lowshelf',
        frequency: { value: 0 },
        Q: { value: 0 },
        gain: { value: 0, setTargetAtTime: vi.fn() },
        connect: vi.fn(),
      })),
      createConvolver: vi.fn(() => ({ buffer: null, connect: vi.fn() })),
      createBuffer: vi.fn((channels: number, len: number) => ({
        numberOfChannels: channels,
        length: len,
        getChannelData: () => new Float32Array(len),
      })),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      })),
      destination: {},
    };

    const inst = new InstrumentAudioEngine();
    const internal = inst as unknown as { ctx: unknown; masterGain: typeof fakeMasterGain };
    internal.ctx = fakeCtx;
    internal.masterGain = fakeMasterGain;

    const sustainSpy = vi.spyOn(inst, 'setSustain');
    const stopAllSpy = vi.spyOn(inst, 'stopAll');

    setActivePinia(createPinia());
    const sessionStore = useSessionStore();
    const audition = new ScoreAuditionController({
      instrument: inst,
      isHardMutedLocked: () => sessionStore.mode === 'assessment',
    });

    const twinkleXml = ADULT_CURRICULUM.find((c) => c.id === 'stage-3-twinkle')!.musicXml;
    const score = parseMusicXml(twinkleXml, { id: 'builtin-twinkle' });

    const states: boolean[] = [];
    const started = audition.startPreview(score, {
      onPlayingChange: (p) => states.push(p),
    });
    expect(started).toBe(true);
    expect(audition.isPlaying()).toBe(true);
    expect(inst.isForceGrandPianoOnly()).toBe(true);

    // 推进 800ms 让前几个音符和踏板触发
    vi.advanceTimersByTime(800);
    audition.stopPreview();

    expect(audition.isPlaying()).toBe(false);
    expect(inst.isForceGrandPianoOnly()).toBe(false);
    expect(sustainSpy).toHaveBeenLastCalledWith(false);
    expect(stopAllSpy).toHaveBeenCalledWith(true);
    expect(states).toEqual([true, false]);

    // 切入测评模式并确保静音锁绝不被试听控制器绕过
    sessionStore.setMode('assessment');
    inst.setMuted(true);
    expect(fakeMasterGain.gain.value).toBe(0);
    const blockedStart = audition.startPreview(score);
    expect(blockedStart).toBe(false);
    expect(audition.isPlaying()).toBe(false);
    expect(inst.isMuted()).toBe(true);
    expect(fakeMasterGain.gain.value).toBe(0);
  });
});

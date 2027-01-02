// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { APP_CONFIG } from '../src/config/app';
import { InstrumentAudioEngine } from '../src/engine/audio/instrument-engine';
import { MobileAudioUnlocker } from '../src/engine/audio/mobile-audio-unlock';
import { PianoSynthEngine } from '../src/engine/audio/synth';
import {
  DEFAULT_USER_SETTINGS,
  IndexedDbPracticeRepository,
  MemoryPracticeRepository,
  type OrangeMusicExportBundle,
} from '../src/storage/repository';
import { engineRuntime } from '../src/stores/device';
import { useInstrumentStore } from '../src/stores/instrument';
import { useUiStore } from '../src/stores/ui';
import AppShell from '../src/components/layout/AppShell.vue';

const ROOT = resolve(__dirname, '..');

function makeMockAudioContext() {
  const makeParam = (initial = 1) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  const makeOsc = () => ({
    type: 'sine',
    frequency: makeParam(440),
    detune: makeParam(0),
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  });
  const makeBufferSource = () => ({
    buffer: null,
    playbackRate: makeParam(1),
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    onended: null,
  });
  return {
    state: 'running',
    currentTime: 0,
    sampleRate: 44100,
    destination: { connect: vi.fn() },
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    addEventListener: vi.fn(),
    createGain: vi.fn(() => ({ gain: makeParam(1), connect: vi.fn(), disconnect: vi.fn() })),
    createConvolver: vi.fn(() => ({ buffer: null, connect: vi.fn(), disconnect: vi.fn() })),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass',
      frequency: makeParam(1000),
      Q: makeParam(1),
      gain: makeParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: makeParam(-12),
      knee: makeParam(20),
      ratio: makeParam(2),
      attack: makeParam(0.01),
      release: makeParam(0.2),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createWaveShaper: vi.fn(() => ({
      curve: null,
      oversample: '2x',
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createOscillator: vi.fn(makeOsc),
    createBuffer: vi.fn((ch: number, len: number, rate: number) => ({
      numberOfChannels: ch,
      length: len,
      sampleRate: rate,
      copyToChannel: vi.fn(),
      getChannelData: vi.fn(() => new Float32Array(len)),
    })),
    createBufferSource: vi.fn(makeBufferSource),
  } as unknown as AudioContext;
}

describe('v1.1.0 Production Safety & P0 Hardening', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    engineRuntime.instrument.setAssessmentHardMute(false);
    engineRuntime.instrument.setMuted(false);
    engineRuntime.instrument.stopAll(true);
  });

  it('1. PWA 安全更新、AGPL 原文逐字节一致、THIRD_PARTY_NOTICES 与安全响应头门禁', () => {
    const viteCfg = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain("registerType: 'prompt'");
    expect(viteCfg).not.toContain("registerType: 'autoUpdate'");
    expect(viteCfg).toContain("orientation: 'any'");
    expect(viteCfg).not.toContain('includeAssets:');
    expect(viteCfg).toContain('includeManifestIcons: false');

    const rootLicense = readFileSync(resolve(ROOT, 'LICENSE'));
    const publicLicense = readFileSync(resolve(ROOT, 'public/LICENSE.txt'));
    expect(publicLicense.equals(rootLicense)).toBe(true);

    const notices = readFileSync(resolve(ROOT, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8');
    expect(notices).toContain('v1.3.5');
    expect(notices).toMatch(/vue-echarts[\s\S]{0,160}MIT License/);

    const headers = readFileSync(resolve(ROOT, 'public/_headers'), 'utf8');
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('Referrer-Policy: strict-origin-when-cross-origin');
    expect(headers).toContain('X-Frame-Options: SAMEORIGIN');
    expect(headers).toContain('Permissions-Policy: midi=(self), bluetooth=(self), microphone=()');
    expect(headers).toContain('/index.html');
    expect(headers).toContain('Cache-Control: public, max-age=0, must-revalidate');

    const vercel = readFileSync(resolve(ROOT, 'vercel.json'), 'utf8');
    expect(vercel).toContain('X-Content-Type-Options');
    expect(vercel).toContain('Permissions-Policy');

    const ci = readFileSync(resolve(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toContain('cmp -s LICENSE public/LICENSE.txt');
    expect(ci).toContain('cmp -s LICENSE dist/LICENSE.txt');
    expect(ci).toContain('THIRD_PARTY_NOTICES.txt');

    const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(indexHtml).not.toContain('interactive-widget=resizes-content');
  });

  it('2. AppShell 稳定布局视口隔离：平板 960px 聚焦输入框弹软键盘（visualViewport.height=360）不坍塌', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: { template: '<input id="probe-input" />' } }],
    });
    await router.push('/');
    await router.isReady();

    Object.defineProperty(window, 'innerWidth', { value: 960, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 640, configurable: true });
    let vvHeight = 640;
    const vvListeners: Array<() => void> = [];
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: {
        get width() {
          return 960;
        },
        get height() {
          return vvHeight;
        },
        addEventListener: (_: string, cb: () => void) => vvListeners.push(cb),
        removeEventListener: vi.fn(),
      },
    });

    const pinia = createPinia();
    setActivePinia(pinia);
    const uiStore = useUiStore();
    const wrapper = mount(AppShell, {
      attachTo: document.body,
      slots: {
        default: '<input id="probe-input" />',
      },
      global: { plugins: [pinia, router] },
    });
    await wrapper.vm.$nextTick();

    expect(uiStore.isWebStudioLayout).toBe(true);
    expect(uiStore.isCompactLandscape).toBe(false);

    // 聚焦输入框并模拟安卓平板软键盘压扁 visualViewport（甚至伴随 window.innerHeight 骤降）
    const input = wrapper.find('#probe-input').element as HTMLInputElement;
    input.focus();
    vvHeight = 360;
    Object.defineProperty(window, 'innerHeight', { value: 360, configurable: true });
    vvListeners.forEach((fn) => fn());
    await wrapper.vm.$nextTick();

    expect(uiStore.isWebStudioLayout).toBe(true);
    expect(uiStore.isCompactLandscape).toBe(false);
    expect(uiStore.standViewportHeight).toBe(360);

    wrapper.unmount();
  });

  it('3. 音频核心止血：dispose 清空状态表、unlockSync 零闭包泄漏、打击乐 oneshot 与离页取消预加载偷播', async () => {
    // 3.1 MobileAudioUnlocker 连续调用 20 次匿名闭包 activeResolvers 零增长
    const unlocker = new MobileAudioUnlocker();
    const mockCtx = makeMockAudioContext();
    const initialCount = unlocker.getResolverCount();
    for (let i = 0; i < 20; i++) {
      unlocker.unlockSync(() => mockCtx);
    }
    expect(unlocker.getResolverCount()).toBe(initialCount);

    // 3.2 InstrumentAudioEngine.dispose() 清空状态表（bfcache/重初始化不会误判 'ready'）
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function MockAudioCtx() {
        return makeMockAudioContext();
      })
    );
    const engine = new InstrumentAudioEngine();
    engine.setRouting({ ...engine.getRouting(), primaryInstrument: 'percussion' });
    engine.unlockSync();
    await new Promise((r) => setTimeout(r, 15));
    expect(engine.getStatusSnapshot().status).toBe('ready');
    engine.dispose();
    expect(engine.getStatusSnapshot().status).toBe('idle');
    expect(engine.getStatusSnapshot().loadedInstruments).toHaveLength(0);

    // 3.3 打击乐 oneshot 语义：非 immediate 的 noteOff 与 CC64 延音释放不得闷死鼓件
    const synth = new PianoSynthEngine();
    synth.noteOn(36, 100, 'percussion', 1, 'drum:36', 'live');
    synth.setSustain(true, 'live');
    synth.noteOff(36, 'drum:36', 'live');
    const activeMap = (synth as unknown as { activeVoices: Map<string, { oneshot?: boolean; sustained: boolean }> }).activeVoices;
    const drumVoice = activeMap.get('drum:36');
    expect(drumVoice?.oneshot).toBe(true);
    expect(drumVoice?.sustained).toBe(false);
    synth.setSustain(false, 'live');
    // 依然保留直到自然衰减或 immediate 急停
    expect(activeMap.has('drum:36')).toBe(true);
    synth.stopChannel('live', true);
    expect(activeMap.has('drum:36')).toBe(false);
    synth.dispose();

    // 3.4 useInstrumentStore 离页取消未完成的 startCombinedPlayback 预加载，绝不后台偷播
    const store = useInstrumentStore();
    store.enterInstrumentConsole();
    await store.startTrackRecord(1);
    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOn',
      midi: 60,
      velocity: 90,
      timestampMs: performance.now(),
      source: 'keyboard',
    });
    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOff',
      midi: 60,
      velocity: 0,
      timestampMs: performance.now() + 80,
      source: 'keyboard',
    });
    store.stopTrackRecord();

    let resolvePreload!: () => void;
    vi.spyOn(engineRuntime.instrument, 'preloadInstruments').mockImplementation(
      () =>
        new Promise<void>((res) => {
          resolvePreload = res;
        })
    );
    const playPromise = store.startCombinedPlayback();
    store.leaveInstrumentConsole();
    resolvePreload();
    await playPromise;
    expect(store.isPlayingBack).toBe(false);
  });

  it('4. 备份导入保留 Layer voiceRole/gainScale、清洗畸形 instrumentMeta/dateKey，且演示数据不污染 curriculumProgress', async () => {
    for (const repo of [new MemoryPracticeRepository(), new IndexedDbPracticeRepository()]) {
      // 4.1 seedDemoHistoryIfEmpty 绝不写入真实 curriculumProgress
      await repo.clearAllData();
      const seeded = await repo.seedDemoHistoryIfEmpty(true);
      expect(seeded).toBe(true);
      const reportsAfterSeed = await repo.getReports();
      expect(reportsAfterSeed.length).toBeGreaterThan(0);
      expect(reportsAfterSeed.every((r) => r.isDemo)).toBe(true);
      const progAfterSeed = await repo.getCurriculumProgress();
      expect(Object.keys(progAfterSeed)).toHaveLength(0);

      // 4.2 JSON 备份导入：保留合法 voiceRole/gainScale、清洗畸形 instrumentMeta 与 XSS dateKey
      const createdAt = Date.UTC(2026, 4, 1, 10, 0, 0);
      const maliciousBundle: OrangeMusicExportBundle = {
        appId: APP_CONFIG.id,
        version: APP_CONFIG.version,
        exportedAt: Date.now(),
        settings: { ...DEFAULT_USER_SETTINGS },
        customScores: [],
        curriculumProgress: {},
        reports: [
          {
            id: 'rpt-xss-test',
            scoreId: 'builtin-twinkle',
            scoreTitle: 'Twinkle',
            createdAt,
            dateKey: '2026-05-01<img src=x onerror=alert(1)>',
            durationSec: 60,
            targetBpm: 90,
            detectedBpm: 90,
            dimensions: {
              pitchAccuracy: 90,
              relativeRhythm: 88,
              tempoAdherence: 92,
              steadiness: 85,
              completeness: 95,
            },
            overallScore: 90,
            stars: 4,
            matchedCount: 10,
            expectedCount: 10,
            wrongCount: 0,
            missedCount: 0,
            mistakes: [],
          },
        ],
        recordings: [
          {
            id: 'rec-layer-sanitize',
            reportId: 'rpt-xss-test',
            kind: 'freeplay',
            scoreId: 'studio-freestyle',
            scoreTitle: 'Layer Test',
            createdAt,
            durationMs: 1200,
            targetBpm: 90,
            detectedBpm: 90,
            overallScore: 0,
            stars: 0,
            source: 'keyboard',
            events: [
              {
                type: 'noteOn',
                midi: 60,
                velocity: 88,
                offsetMs: 0,
                trackId: 1,
                instrument: 'grand_piano',
                voiceRole: 'primary',
                gainScale: 1,
              },
              {
                type: 'noteOn',
                midi: 60,
                velocity: 88,
                offsetMs: 0,
                trackId: 1,
                instrument: 'strings',
                voiceRole: 'layer',
                gainScale: 0.45,
              },
              {
                type: 'noteOn',
                midi: 64,
                velocity: 88,
                offsetMs: 100,
                trackId: 1,
                instrument: 'strings',
                voiceRole: 'invalid_role' as unknown as 'layer',
                gainScale: 99,
              },
            ],
            instrumentMeta: {
              kind: 'freestyle',
              primaryInstrument: 'bad_instrument' as unknown as 'grand_piano',
              layerEnabled: true,
              layerInstrument: 'strings',
              layerMix: 3.5,
              reverbPreset: 'invalid_hall' as unknown as 'studio',
              reverbWet: -2,
              toneProfile: 'neon' as unknown as 'warm',
              trackCount: 99,
            },
          },
        ],
      };

      await repo.importBundle(maliciousBundle, 'replace');
      const [savedReport] = await repo.getReports();
      expect(savedReport.dateKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(savedReport.dateKey).not.toContain('<img');

      const [savedRec] = await repo.getRecordings();
      expect(savedRec.events[0].voiceRole).toBe('primary');
      expect(savedRec.events[1].voiceRole).toBe('layer');
      expect(savedRec.events[1].gainScale).toBe(0.45);
      expect(savedRec.events[2].voiceRole).toBeUndefined();
      expect(savedRec.events[2].gainScale).toBe(2);

      expect(savedRec.instrumentMeta?.primaryInstrument).toBe('grand_piano');
      expect(savedRec.instrumentMeta?.layerInstrument).toBe('strings');
      expect(savedRec.instrumentMeta?.layerMix).toBe(1);
      expect(savedRec.instrumentMeta?.reverbPreset).toBeUndefined();
      expect(savedRec.instrumentMeta?.reverbWet).toBe(0);
      expect(savedRec.instrumentMeta?.toneProfile).toBeUndefined();
      expect(savedRec.instrumentMeta?.trackCount).toBe(2);
    }
  });

  it('5. 全仓版本号同步为 1.3.0 / v1.3.0 且 CREDITS 字节一致', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.5');
    expect(APP_CONFIG.version).toBe('v1.3.5');

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    expect(rootCredits).toBe(publicCredits);
    expect(rootCredits).toContain('v1.3.5');
    expect(rootCredits).toContain('vue-echarts');
    expect(rootCredits).toContain('MIT');
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.3.5');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.3.5');
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  MobileAudioUnlocker,
  ensureAudioSessionPlayback,
} from '../src/engine/audio/mobile-audio-unlock';
import { InstrumentAudioEngine } from '../src/engine/audio/instrument-engine';
import {
  collectLocaleKeys,
  enUSMessages,
  setLocale,
  zhCNMessages,
} from '../src/i18n';
import { engineRuntime, useDeviceStore } from '../src/stores/device';
import { useSessionStore } from '../src/stores/session';
import { useUiStore } from '../src/stores/ui';

function createMockAudioContext(initialState: AudioContextState) {
  let state: AudioContextState = initialState;
  const listeners = new Set<() => void>();
  const startedSources: Array<{ startTime: number }> = [];

  const mockCtx = {
    get state() {
      return state;
    },
    setStateForTest(next: AudioContextState) {
      state = next;
      for (const fn of listeners) fn();
    },
    sampleRate: 44100,
    destination: {} as AudioDestinationNode,
    resume: vi.fn(async () => {
      state = 'running';
      for (const fn of listeners) fn();
    }),
    createBuffer: vi.fn((_ch: number, _len: number, _sr: number) => ({} as AudioBuffer)),
    createBufferSource: vi.fn(() => ({
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
      start: vi.fn((when = 0) => {
        startedSources.push({ startTime: when });
      }),
    })),
    addEventListener: vi.fn((type: string, cb: () => void) => {
      if (type === 'statechange') listeners.add(cb);
    }),
    onstatechange: null as ((ev: Event) => void) | null,
    startedSources,
  };

  return mockCtx as unknown as AudioContext & {
    setStateForTest: (next: AudioContextState) => void;
    startedSources: Array<{ startTime: number }>;
  };
}

afterEach(() => {
  setLocale('zh-CN');
  vi.restoreAllMocks();
});

describe('iOS MobileAudioUnlocker & AudioSession Compatibility', () => {
  it('sets navigator.audioSession.type to playback safely and handles missing or readonly session', () => {
    const navOk = { audioSession: { type: 'ambient' } };
    expect(ensureAudioSessionPlayback(navOk)).toBe(true);
    expect(navOk.audioSession.type).toBe('playback');

    expect(ensureAudioSessionPlayback({})).toBe(false);

    const navThrowing = {
      get audioSession() {
        throw new Error('blocked');
      },
    };
    expect(ensureAudioSessionPlayback(navThrowing as unknown as { audioSession?: { type?: string } })).toBe(false);
  });

  it('synchronously wakes both iOS interrupted and suspended AudioContexts with a 1-sample silent buffer', () => {
    const unlocker = new MobileAudioUnlocker();

    // 1. iOS Safari 特有 interrupted 状态
    const interruptedCtx = createMockAudioContext('interrupted' as AudioContextState);
    unlocker.wakeAudioContextSync(interruptedCtx);
    expect(interruptedCtx.resume).toHaveBeenCalledTimes(1);
    expect(interruptedCtx.createBuffer).toHaveBeenCalledWith(1, 1, 44100);
    expect(interruptedCtx.startedSources).toHaveLength(1);

    // 2. suspended 状态
    const suspendedCtx = createMockAudioContext('suspended');
    unlocker.markNeedsResume();
    unlocker.wakeAudioContextSync(suspendedCtx);
    expect(suspendedCtx.resume).toHaveBeenCalledTimes(1);
    expect(suspendedCtx.startedSources).toHaveLength(1);

    // 3. 后台切回导致 statechange 再次进入 interrupted 时自动标记待唤醒
    interruptedCtx.setStateForTest('interrupted' as AudioContextState);
    expect(unlocker.hasPendingResume()).toBe(true);
    unlocker.wakeAudioContextSync(interruptedCtx);
    expect(interruptedCtx.resume).toHaveBeenCalledTimes(2);
  });

  it('gracefully skips CacheStorage in non-HTTPS LAN environments where caches is undefined', () => {
    const engine = new InstrumentAudioEngine();
    expect(() => engine.unlockSync()).not.toThrow();
    expect(engine.getStatusSnapshot().status).toBe('idle');
    engine.dispose();
  });
});

describe('Assessment Mode Hard Mute Guardrail with unlockSync', () => {
  it('never bypasses silent assessment lock or demo playback guard when unlockSync runs', () => {
    setActivePinia(createPinia());
    const deviceStore = useDeviceStore();
    const sessionStore = useSessionStore();

    sessionStore.loadScore('builtin-twinkle');
    sessionStore.setMode('assessment');
    expect(engineRuntime.instrument.isMuted()).toBe(true);
    expect(deviceStore.audioAllowed).toBe(false);

    // 模拟用户在测评页点击按钮首行调用同步解锁
    engineRuntime.instrument.unlockSync();
    engineRuntime.metronome.unlockSync();

    // 红线核验：硬件虽已同步唤醒，但主静音锁绝不被绕过
    expect(engineRuntime.instrument.isMuted()).toBe(true);
    expect(deviceStore.audioAllowed).toBe(false);

    const demoSpy = vi.spyOn(engineRuntime.synth, 'playDemoNote');
    sessionStore.playPracticeDemoNote();
    expect(demoSpy).not.toHaveBeenCalled();

    // 切回练习模式并开启练习琴声后恢复发声权限
    sessionStore.setMode('practice');
    sessionStore.setPracticeAudioEnabled(true);
    expect(engineRuntime.instrument.isMuted()).toBe(false);
    expect(deviceStore.audioAllowed).toBe(true);
  });
});

describe('Landscape Stand Geometry, Route Transition Mode & i18n Key Parity', () => {
  it('computes simulated landscape and compact stand flags across phone and desktop viewports', () => {
    setActivePinia(createPinia());
    const uiStore = useUiStore();

    // iPhone 竖屏 (390x844) 展开大谱架 -> 激活 90° 强制横屏 + 默认 37 键紧凑档
    uiStore.setViewportSize(390, 844);
    uiStore.setMusicStandExpanded(true);
    expect(uiStore.isMobilePortrait).toBe(true);
    expect(uiStore.isStandSimulatedLandscape).toBe(true);
    expect(uiStore.isCompactStandViewport).toBe(true);

    // 手机物理横屏 (844x390) 展开大谱架 -> 无需 CSS 90° 旋转，仍为紧凑 37 键默认
    uiStore.setViewportSize(844, 390);
    expect(uiStore.isMobilePortrait).toBe(false);
    expect(uiStore.isStandSimulatedLandscape).toBe(false);
    expect(uiStore.isCompactStandViewport).toBe(true);

    // 桌面宽屏 (1280x800) 展开大谱架 -> 正常宽屏 88 键默认
    uiStore.setViewportSize(1280, 800);
    expect(uiStore.isStandSimulatedLandscape).toBe(false);
    expect(uiStore.isCompactStandViewport).toBe(false);

    // 抽屉跳页与底栏切页过渡模式切换
    expect(uiStore.routeTransitionMode).toBe('tab-fade');
    uiStore.setRouteTransitionMode('page-turn');
    expect(uiStore.routeTransitionMode).toBe('page-turn');
    uiStore.setRouteTransitionMode('tab-fade');
    expect(uiStore.routeTransitionMode).toBe('tab-fade');
  });

  it('keeps 100% key parity across zh-CN and en-US including new drawer language & stand keys', () => {
    const zhKeys = collectLocaleKeys(zhCNMessages);
    const enKeys = collectLocaleKeys(enUSMessages);
    expect(zhKeys).toEqual(enKeys);

    expect(zhCNMessages.drawer.languageLabel).toBe('语言 / Language');
    expect(enUSMessages.drawer.languageLabel).toBe('语言 / Language');
    expect(zhCNMessages.drawer.langZhShort).toBe('中文');
    expect(enUSMessages.drawer.langEnShort).toBe('EN');
    expect(zhCNMessages.practice.range37Smart).toBeTruthy();
    expect(enUSMessages.practice.range88Full).toBeTruthy();
    expect(zhCNMessages.settings.pageSubtitle).not.toContain('中英双语');
  });
});

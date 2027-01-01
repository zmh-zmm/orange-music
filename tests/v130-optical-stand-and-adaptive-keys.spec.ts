// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('vue-echarts', () => ({
  default: {
    name: 'VChart',
    template: '<div class="vchart-stub" />',
  },
}));

import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { APP_CONFIG } from '../src/config/app';
import {
  computeStaffZoom,
  computeTwoSystemFitZoom,
} from '../src/engine/score/score-window';
import {
  computeAdaptiveKeyRange,
  getPianoRangeBounds,
} from '../src/engine/score/piano-geometry';
import {
  getKeyboardKeyHint,
  KeyboardPianoDriver,
} from '../src/engine/midi/keyboard-driver';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { BUILTIN_SCORES } from '../src/data/builtin-scores';
import AppToast from '../src/components/ui/AppToast.vue';
import AssessmentModal from '../src/components/AssessmentModal.vue';
import DeviceConnectModal from '../src/components/DeviceConnectModal.vue';
import JianpuScoreViewer from '../src/components/JianpuScoreViewer.vue';
import PianoKeyboard from '../src/components/PianoKeyboard.vue';
import PracticeView from '../src/views/PracticeView.vue';
import { setLocale } from '../src/i18n';
import { useDeviceStore } from '../src/stores/device';
import { useLibraryStore } from '../src/stores/library';
import { useSessionStore } from '../src/stores/session';
import { useUiStore } from '../src/stores/ui';
import type { AssessmentReport, NoteEvent } from '../src/engine/types';

const ROOT = resolve(__dirname, '..');

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/practice', component: { template: '<div />' } },
      { path: '/instrument', component: { template: '<div />' } },
      { path: '/recordings', component: { template: '<div />' } },
    ],
  });
}

describe('v1.3.0 Optical Stand, Adaptive Keys, LH Independent Octave & Practice Fixes', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    setLocale('zh-CN');
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    let host = document.getElementById('phone-overlay-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'phone-overlay-host';
      document.body.appendChild(host);
    }
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('1. computeStaffZoom 在 1440×900 / 1920×1080 与少小节曲目下显著放大并死守双系统同屏', () => {
    const narrowDesktop = computeStaffZoom(1024, 380, false, 1.0);
    const hd1440 = computeStaffZoom(1440, 560, false, 1.0);
    const hd1440Short = computeStaffZoom(1440, 560, false, 1.0, 8);
    const fhd1920Short = computeStaffZoom(1920, 680, false, 1.0, 8);

    expect(hd1440).toBeGreaterThan(narrowDesktop + 0.25);
    expect(hd1440Short).toBeGreaterThan(hd1440);
    expect(fhd1920Short).toBeGreaterThanOrEqual(hd1440Short);

    // 若放大后 2 个大谱表系统超过可用高度，computeTwoSystemFitZoom 必须优雅回落确保 2 系统同时完整可见
    const fitted = computeTwoSystemFitZoom({
      currentZoom: fhd1920Short,
      twoSystemsHeightPx: 760,
      containerHeightPx: 540,
      isMobile: false,
    });
    expect(fitted).toBeLessThan(fhd1920Short);
    expect(fitted).toBeGreaterThanOrEqual(0.6);
  });

  it('2. computeAdaptiveKeyRange：短音域曲目聚焦 37–49 键，宽音域围绕当前待弹音平滑滑动，瀑布流锁定 88 键', async () => {
    // 短音域（含 G2=43 到 A4=69）应完整囊括且键数在 [37, 49]
    const twinkleLike = [{ midi: 43 }, { midi: 60 }, { midi: 69 }];
    const shortBounds = computeAdaptiveKeyRange(twinkleLike, [{ midi: 43 }, { midi: 60 }], 37, 49);
    const shortCount = shortBounds.maxMidi - shortBounds.minMidi + 1;
    expect(shortCount).toBeGreaterThanOrEqual(37);
    expect(shortCount).toBeLessThanOrEqual(49);
    expect(shortBounds.minMidi).toBeLessThanOrEqual(43);
    expect(shortBounds.maxMidi).toBeGreaterThanOrEqual(69);

    // 宽音域（A0..C8 跨度 88 键）：围绕当前待弹音平滑滑动 49 键窗口
    const wideNotes = [{ midi: 24 }, { midi: 60 }, { midi: 96 }];
    const lowWindow = computeAdaptiveKeyRange(wideNotes, [{ midi: 48 }, { midi: 64 }], 37, 49);
    expect(lowWindow.maxMidi - lowWindow.minMidi + 1).toBeLessThanOrEqual(49);
    expect(lowWindow.minMidi).toBeLessThanOrEqual(48);
    expect(lowWindow.maxMidi).toBeGreaterThanOrEqual(64);

    const highWindow = computeAdaptiveKeyRange(wideNotes, [{ midi: 88 }, { midi: 96 }], 37, 49);
    expect(highWindow.maxMidi - highWindow.minMidi + 1).toBeLessThanOrEqual(49);
    expect(highWindow.maxMidi).toBeGreaterThanOrEqual(96);
    expect(highWindow.minMidi).toBeGreaterThan(lowWindow.minMidi);

    expect(getPianoRangeBounds('adaptive', lowWindow).totalWhites).toBeGreaterThanOrEqual(22);

    // PracticeView 在五线谱/简谱下桌面默认 adaptive，切到瀑布流后自动锁定 88 键
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    uiStore.setCoarseTouchDevice(false);
    uiStore.setScoreNotationMode('staff');

    const libraryStore = useLibraryStore();
    await libraryStore.init();
    const router = makeRouter();
    await router.push('/practice');
    await router.isReady();

    const wrapper = mount(PracticeView, {
      global: {
        plugins: [router],
        stubs: {
          ScoreViewer: true,
          JianpuScoreViewer: true,
          WaterfallScoreViewer: true,
          VisualMetronome: true,
          PracticeGuideTip: true,
          AssessmentModal: true,
          BottomSheet: true,
          PianoKeyboard: {
            props: ['rangeMode', 'adaptiveBounds', 'allowRangeToggle'],
            template:
              '<div data-testid="pk-stub" :data-range="rangeMode" :data-toggle="String(allowRangeToggle)" />',
          },
        },
      },
    });
    await flushPromises();

    expect(wrapper.get('[data-testid="pk-stub"]').attributes('data-range')).toBe('adaptive');
    expect(wrapper.get('[data-testid="pk-stub"]').attributes('data-toggle')).toBe('true');

    uiStore.setScoreNotationMode('waterfall');
    await flushPromises();
    expect(wrapper.get('[data-testid="pk-stub"]').attributes('data-range')).toBe('88');
    wrapper.unmount();
  }, 15_000);

  it('3. KeyboardPianoDriver：左手独立移八度（[ / ]）不影响右手 A–\' 映射，且完整返回白黑键字母', () => {
    const played: NoteEvent[] = [];
    const driver = new KeyboardPianoDriver({
      onNoteEvent: (ev) => {
        if (ev.type === 'noteOn') played.push(ev);
      },
      onControlChange: () => {},
    });
    driver.start();

    // 按 [ 降左手八度 (-1)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', bubbles: true }));
    expect(driver.getLeftOctaveShift()).toBe(-1);
    expect(driver.getOctaveShift()).toBe(0);

    // 左手数字 5 变为 G2 (43)，右手 A 仍稳在 C4 (60)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit5', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA', bubbles: true }));
    expect(played.map((e) => e.midi)).toEqual([43, 60]);

    // 验证黑白键 hint（包含右手 W/E/T/Y/U/O/P 与左手低音黑键 8/9/0 及动态偏移后的 5->G2）
    expect(getKeyboardKeyHint(61, 0, -1)).toBe('W');
    expect(getKeyboardKeyHint(63, 0, -1)).toBe('E');
    expect(getKeyboardKeyHint(66, 0, -1)).toBe('T');
    expect(getKeyboardKeyHint(68, 0, -1)).toBe('Y');
    expect(getKeyboardKeyHint(70, 0, -1)).toBe('U');
    expect(getKeyboardKeyHint(73, 0, -1)).toBe('O');
    expect(getKeyboardKeyHint(75, 0, -1)).toBe('P');
    expect(getKeyboardKeyHint(43, 0, -1)).toBe('5'); // G2
    expect(getKeyboardKeyHint(37, 0, -1)).toBe('8'); // C#2
    expect(getKeyboardKeyHint(42, 0, -1)).toBe('9'); // F#2
    expect(getKeyboardKeyHint(44, 0, -1)).toBe('0'); // G#2

    driver.stop();
  });

  it('4. PianoKeyboard & DeviceConnectModal：默认开启黑键音名、超界待弹提示按 [ 且测评静默、对照图渲染', async () => {
    const uiStore = useUiStore();
    const deviceStore = useDeviceStore();
    uiStore.setViewportSize(1440, 900);
    uiStore.setCoarseTouchDevice(false);
    deviceStore.keyboardEnabled = true;
    expect(uiStore.showBlackKeyLabels).toBe(true);

    // 练习模式下 G2 (43) 未被默认左手 C3–B3 覆盖 -> 在高亮琴键展示「按 [」引导
    const pkPractice = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [
          {
            id: 'g2',
            midi: 43,
            pitchName: 'G2',
            hand: 'left',
            measureIndex: 3,
            measureNumber: 4,
            beatStart: 12,
            durationBeats: 1,
            startTimeSec: 6,
            durationSec: 0.5,
            stepIndex: 12,
          },
        ],
        lastFeedback: null,
        rangeMode: 'adaptive',
        adaptiveBounds: { minMidi: 36, maxMidi: 72 },
        allowRangeToggle: true,
        isExpanded: true,
      },
    });
    await flushPromises();

    expect(pkPractice.find('[data-testid="keyboard-range-toggle"]').exists()).toBe(true);
    expect(pkPractice.find('[data-testid="keyboard-left-octave-controls"]').exists()).toBe(true);
    expect(pkPractice.find('[data-testid="keyboard-out-of-map-guide"]').text()).toBe('按 [');
    expect(pkPractice.findAll('[data-testid="black-key-label"]').length).toBeGreaterThan(0);
    expect(pkPractice.findAll('[data-testid="keyboard-pc-black-keycap"]').length).toBeGreaterThan(0);

    // 测评盲测模式绝不泄漏「按 [」或待弹键提示
    await pkPractice.setProps({ mode: 'assessment' });
    await flushPromises();
    expect(pkPractice.find('[data-testid="keyboard-out-of-map-guide"]').exists()).toBe(false);
    pkPractice.unmount();

    // 验证 DeviceConnectModal 含双排可视化迷你键位图
    deviceStore.showConnectModal = true;
    const modalWrapper = mount(DeviceConnectModal, {
      global: {
        stubs: {
          BottomSheet: {
            props: ['modelValue'],
            template: '<div v-if="modelValue"><slot /></div>',
          },
        },
      },
    });
    await flushPromises();
    expect(modalWrapper.find('[data-testid="keyboard-visual-map"]').exists()).toBe(true);
    modalWrapper.unmount();
  });

  it('5. AppToast 右下角避让 + AssessmentModal 无截断 + PracticeView 自定义速度回显与完成清高亮', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    uiStore.showToast('推荐速度已应用', 'info', 2500);

    const toastWrapper = mount(AppToast, { attachTo: document.body });
    await flushPromises();
    const toastEl = document.body.querySelector('[data-testid="app-toast"]') as HTMLElement | null;
    expect(toastEl?.getAttribute('data-placement')).toBe('desktop-bottom-right');
    expect(toastEl?.style.top).toBe('');
    expect(toastEl?.style.bottom).toBe('1.25rem');
    toastWrapper.unmount();

    // AssessmentModal 薄弱段描述去掉 truncate
    const report: AssessmentReport = {
      id: 'rep-1',
      scoreId: 'builtin-twinkle',
      scoreTitle: 'Twinkle',
      createdAt: Date.now(),
      dateKey: '2026-12-31',
      durationSec: 25,
      targetBpm: 90,
      detectedBpm: 88,
      dimensions: {
        pitchAccuracy: 82,
        relativeRhythm: 85,
        tempoAdherence: 84,
        steadiness: 80,
        completeness: 90,
      },
      overallScore: 84,
      stars: 3,
      matchedCount: 20,
      expectedCount: 24,
      wrongCount: 2,
      missedCount: 2,
      mistakes: [],
      weakZones: [{ startMeasure: 3, endMeasure: 5, mistakeCount: 3 }],
    };
    const modalWrapper = mount(AssessmentModal, {
      props: { visible: true, report, totalMeasures: 8 },
      global: {
        stubs: {
          VChart: { template: '<div />' },
          Teleport: true,
        },
      },
    });
    await flushPromises();
    const weakDesc = modalWrapper.get('[data-testid="assessment-weak-zone-desc"]');
    expect(weakDesc.classes()).not.toContain('truncate');
    modalWrapper.unmount();

    // PracticeView 非预设速度（90%）动态高亮回显
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    const sessionStore = useSessionStore();
    const parsed = parseMusicXml(BUILTIN_SCORES[0].musicXml, { id: 'builtin-twinkle' });
    await libraryStore.ensureScoreLoaded('builtin-twinkle');
    const router = makeRouter();
    await router.push('/practice?scoreId=builtin-twinkle&speedRatio=0.9');
    await router.isReady();

    const practiceWrapper = mount(PracticeView, {
      global: {
        plugins: [router],
        stubs: {
          ScoreViewer: true,
          JianpuScoreViewer: true,
          WaterfallScoreViewer: true,
          VisualMetronome: true,
          PracticeGuideTip: true,
          AssessmentModal: true,
          BottomSheet: true,
          PianoKeyboard: true,
        },
      },
    });
    await flushPromises();
    sessionStore.setSpeedRatio(0.9);
    await flushPromises();

    const customChip = practiceWrapper.find('[data-testid="desktop-speed-active-custom"]');
    expect(customChip.exists()).toBe(true);
    expect(customChip.text()).toBe('90%');
    expect(parsed.totalMeasures).toBeGreaterThan(0);

    // 练习完成态：JianpuScoreViewer 必须收到 practiceCompleted = true，不残留橙框
    sessionStore.practiceCompleted = true;
    await flushPromises();
    const jianpuOnly = mount(JianpuScoreViewer, {
      props: {
        score: parsed,
        currentStepIndex: 0,
        currentMeasureNumber: 1,
        noteJudgments: {},
        practiceCompleted: true,
      },
    });
    expect(jianpuOnly.findAll('[data-active-step="true"]').length).toBe(0);
    jianpuOnly.unmount();
    practiceWrapper.unmount();

    // 验证 PianoKeyboard 抬指 400ms 后清除绿键反馈
    vi.useFakeTimers();
    const pkTimer = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [],
        lastFeedback: null,
        rangeMode: '37',
      },
    });
    await pkTimer.setProps({
      lastFeedback: { midi: 60, judgment: 'correct', timestampMs: 100 },
    });
    await flushPromises();
    expect(pkTimer.findAll('.key-white-correct').length).toBe(1);
    vi.advanceTimersByTime(420);
    await flushPromises();
    expect(pkTimer.findAll('.key-white-correct').length).toBe(0);
    pkTimer.unmount();
  });

  it('6. v1.3.0 语义令牌、Hero 手写与格纹资产保留、合规文档与版本号同步', () => {
    const css = readFileSync(resolve(ROOT, 'src/style.css'), 'utf8');
    expect(css).toContain('--rule-editorial:');
    expect(css).toContain('--rule-editorial-strong:');
    expect(css).toContain('--surface-score-paper:');
    expect(css).toContain('OrangeHeroHandEn');
    expect(css).toContain('#faf7f1');
    expect(css).toContain('26px 26px');
    expect(css).not.toContain('.manuscript-home-canvas');

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.4');
    expect(APP_CONFIG.version).toBe('v1.3.4');

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    const notices = readFileSync(resolve(ROOT, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8');
    expect(rootCredits).toBe(publicCredits);
    expect(rootCredits).toContain('v1.3.4');
    expect(notices).toContain('v1.3.4');
  });
});

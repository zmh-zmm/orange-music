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
  computePianoKeySlots,
  mapRatioToViewportX,
  mapSpanToViewportWidth,
} from '../src/engine/score/piano-geometry';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import AppToast from '../src/components/ui/AppToast.vue';
import ScoreDetailSheet from '../src/components/ScoreDetailSheet.vue';
import CourseDetailSheet from '../src/components/CourseDetailSheet.vue';
import PianoKeyboard from '../src/components/PianoKeyboard.vue';
import JianpuScoreViewer from '../src/components/JianpuScoreViewer.vue';
import DashboardView from '../src/views/DashboardView.vue';
import { useLibraryStore } from '../src/stores/library';
import { useUiStore } from '../src/stores/ui';
import { zhCNMessages, enUSMessages } from '../src/i18n';

const ROOT = resolve(__dirname, '..');

function buildTwoMeasureMusicXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>4</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction><sound tempo="104"/></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><staff>1</staff></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>16</duration><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>`;
}

describe('v1.0.5 Final Design Polish & Accessibility Verification', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    let host = document.getElementById('phone-overlay-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'phone-overlay-host';
      document.body.appendChild(host);
    }
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('1. mapRatioToViewportX(): 37 键局部视窗映射 C4 音条与键盘位置精确一致', () => {
    const slots = computePianoKeySlots('37');
    const c4 = slots.get(60)!; // white index 7 / 22
    expect(c4).toBeDefined();

    // Full range [0, 1] on 360px canvas
    expect(mapRatioToViewportX(c4.leftRatio, 0, 1, 360)).toBeCloseTo(c4.leftRatio * 360, 4);

    // Partial viewport [0.25, 0.75] (half width visible -> 2x zoomed)
    const mappedX = mapRatioToViewportX(c4.leftRatio, 0.25, 0.75, 360);
    const mappedW = mapSpanToViewportWidth(c4.widthRatio, 0.25, 0.75, 360);
    expect(mappedX).toBeCloseTo(((c4.leftRatio - 0.25) / 0.5) * 360, 4);
    expect(mappedW).toBeCloseTo((c4.widthRatio / 0.5) * 360, 4);
  });

  it('2. useDialogA11y: ScoreDetailSheet 与 CourseDetailSheet 支持 Escape 关闭与 Tab 焦点不逃逸', async () => {
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    const sampleScore = libraryStore.allScores[0];

    const scoreWrapper = mount(ScoreDetailSheet, {
      props: {
        modelValue: true,
        score: sampleScore,
      },
      attachTo: document.body,
    });
    await flushPromises();

    // Dispatch Escape -> emits update:modelValue = false
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(scoreWrapper.emitted('update:modelValue')?.[0]).toEqual([false]);
    scoreWrapper.unmount();

    const courseId = libraryStore.courseModulesProgress[0]?.id ?? null;
    expect(courseId).toBeTruthy();

    const courseWrapper = mount(CourseDetailSheet, {
      props: {
        modelValue: true,
        courseId,
      },
      attachTo: document.body,
    });
    await flushPromises();

    const dialogEl = document.body.querySelector('.course-panel') as HTMLElement | null;
    expect(dialogEl).toBeTruthy();
    // Tab inside dialog stays trapped within dialog
    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    window.dispatchEvent(tabEvent);
    expect(dialogEl?.contains(document.activeElement)).toBe(true);

    // Escape closes CourseDetailSheet
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(courseWrapper.emitted('update:modelValue')?.[0]).toEqual([false]);
    courseWrapper.unmount();
  });

  it('3. AppToast.vue: 桌面端定位在 top: 76px 右上角安全区而非 bottom: 32px', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    uiStore.showToast('主题已切换', 'info', 3000);

    const wrapper = mount(AppToast, { attachTo: document.body });
    await flushPromises();

    const toastEl = document.body.querySelector('[data-testid="app-toast"]') as HTMLElement | null;
    expect(toastEl).toBeTruthy();
    expect(toastEl?.getAttribute('data-placement')).toBe('desktop-top-right');
    expect(toastEl?.style.top).toBe('4.25rem');
    expect(toastEl?.style.bottom).toBe('');
    wrapper.unmount();
  });

  it('4. PianoKeyboard.vue: 37 键无外接真琴时不渲染 A0–B0 快捷键提示，88 键时正常渲染', async () => {
    const w37 = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [],
        lastFeedback: null,
        rangeMode: '37',
        isExpanded: true,
        enableLowKeyShortcuts: true,
      },
    });
    expect(w37.find('[data-testid="keyboard-low-key-shortcuts-hint"]').exists()).toBe(false);
    w37.unmount();

    const w88 = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [],
        lastFeedback: null,
        rangeMode: '88',
        isExpanded: true,
        enableLowKeyShortcuts: true,
      },
    });
    expect(w88.find('[data-testid="keyboard-low-key-shortcuts-hint"]').exists()).toBe(true);
    w88.unmount();
  });

  it('5. DashboardView.vue: 无真实测评报告时不渲染冲突的「打磨 →」按钮', async () => {
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    libraryStore.reports = libraryStore.reports.filter((r) => r.isDemo);

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/archive', component: { template: '<div />' } },
        { path: '/practice', component: { template: '<div />' } },
        { path: '/settings', component: { template: '<div />' } },
        { path: '/recordings', component: { template: '<div />' } },
      ],
    });
    await router.push('/archive');
    await router.isReady();

    const wrapper = mount(DashboardView, {
      global: {
        plugins: [router],
        stubs: { VChart: true },
      },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="dashboard-radar-empty"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="dashboard-polish-btn"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('6. JianpuScoreViewer.vue: 谱眉展示 ♩=BPM 速度标记且末小节含终止双纵线标记', () => {
    const parsed = parseMusicXml(buildTwoMeasureMusicXml(), 'jianpu-barline-test');
    const wrapper = mount(JianpuScoreViewer, {
      props: {
        score: parsed,
        currentStepIndex: 0,
        currentMeasureNumber: 1,
        noteJudgments: {},
        notationMode: 'jianpu',
        jianpuKeyMode: 'fixed',
      },
    });

    expect(wrapper.find('[data-testid="jianpu-tempo-badge"]').text()).toContain('♩=104');
    expect(wrapper.findAll('[data-testid="jianpu-final-double-barline"]').length).toBe(1);
    wrapper.unmount();
  });

  it('7. 源码与合规核验: 深色 Hero mix-blend-lighten、动态设备图标、无 GATT UUID 暴露及 v1.0.5 版本同步', () => {
    const homeSrc = readFileSync(
      resolve(ROOT, 'src/components/desktop/DesktopEditorialHome.vue'),
      'utf8'
    );
    expect(homeSrc).toContain('mix-blend-lighten');
    expect(homeSrc).toContain('activeDeviceIcon');

    const shellSrc = readFileSync(resolve(ROOT, 'src/components/layout/AppShell.vue'), 'utf8');
    expect(shellSrc).toContain('activeDeviceIcon');

    // No raw GATT UUID exposed in user-facing i18n
    expect(zhCNMessages.devices.bleDesc).not.toContain('03b80e5a');
    expect(enUSMessages.devices.bleDesc).not.toContain('03b80e5a');

    // BottomSheet drag handle hidden on desktop
    const sheetSrc = readFileSync(resolve(ROOT, 'src/components/ui/BottomSheet.vue'), 'utf8');
    expect(sheetSrc).toContain('lg:hidden');

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.0.10');
    expect(APP_CONFIG.version).toBe('v1.0.10');
    expect(readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8')).toContain('v1.0.10');
    expect(readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8')).toContain('v1.0.10');
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.0.10');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.0.10');
  });
});

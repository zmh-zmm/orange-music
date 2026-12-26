// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineComponent } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('vue-echarts', () => ({
  default: defineComponent({
    name: 'VChart',
    props: ['option', 'autoresize'],
    template: '<div data-testid="stub-vchart" />',
  }),
}));

import AssessmentModal from '../src/components/AssessmentModal.vue';
import DesktopEditorialHome from '../src/components/desktop/DesktopEditorialHome.vue';
import type { AssessmentReport } from '../src/engine/types';
import { setLocale } from '../src/i18n';
import { useLibraryStore } from '../src/stores/library';
import DashboardView from '../src/views/DashboardView.vue';

const ROOT = resolve(__dirname, '..');

function walkVueFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkVueFiles(full));
    } else if (entry.endsWith('.vue')) {
      out.push(full);
    }
  }
  return out;
}

function makeSampleReport(): AssessmentReport {
  return {
    id: 'rpt-v093-test',
    createdAt: Date.now(),
    scoreId: 'builtin-twinkle',
    scoreTitle: '小星星变奏入门',
    mode: 'assessment',
    overallScore: 91,
    stars: 4,
    dimensions: {
      pitchAccuracy: 94,
      relativeRhythm: 88,
      tempoAdherence: 92,
      steadiness: 87,
      completeness: 95,
    },
    detectedBpm: 92,
    targetBpm: 92,
    matchedCount: 40,
    wrongCount: 2,
    missedCount: 1,
    mistakes: [
      { kind: 'wrong-note', measureNumber: 3, expectedPitch: 'G4', playedPitch: 'A4' },
      { kind: 'missed-note', measureNumber: 5, expectedPitch: 'E4' },
      { kind: 'wrong-note', measureNumber: 6, expectedPitch: 'D4', playedPitch: 'C4' },
      { kind: 'missed-note', measureNumber: 7, expectedPitch: 'C4' },
    ],
  };
}

describe('v0.9.3 Motion, Warm Overlays, Elegant Empty States & Design Tokens', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    setLocale('zh-CN');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. AssessmentModal: 具备 Transition 动效、role="dialog" / aria-modal、ESC 关闭与左对齐说明', async () => {
    const modalSrc = readFileSync(resolve(ROOT, 'src/components/AssessmentModal.vue'), 'utf8');
    expect(modalSrc).toContain('<Transition name="assess-modal">');
    expect(modalSrc).toContain('overlay-scrim');
    expect(modalSrc).toContain('md:max-w-[560px]');
    expect(modalSrc).toContain('assess-list-fade');

    const host = document.createElement('div');
    host.id = 'phone-overlay-host';
    document.body.appendChild(host);

    const wrapper = mount(AssessmentModal, {
      props: {
        visible: true,
        report: makeSampleReport(),
        totalMeasures: 8,
      },
      global: {
        stubs: {
          VChart: { template: '<div data-testid="stub-vchart" />' },
          Teleport: true,
        },
      },
    });
    await flushPromises();

    const dialog = wrapper.get('[role="dialog"]');
    expect(dialog.attributes('aria-modal')).toBe('true');

    const dynamicsNote = wrapper.get('[data-testid="assessment-dynamics-note"]');
    expect(dynamicsNote.classes()).toContain('text-left');
    expect(dynamicsNote.classes()).not.toContain('text-center');

    // ESC 键关闭弹窗
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(wrapper.emitted('close')).toHaveLength(1);

    wrapper.unmount();
    host.remove();
  });

  it('2. DashboardView & DesktopEditorialHome: 无真实测评报告时不画空雷达图、展示空态引导且消灭生硬 "--"', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const libraryStore = useLibraryStore();
    libraryStore.reports = [];
    libraryStore.activityByDay = [];

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/archive', component: { template: '<div />' } },
        { path: '/practice', component: { template: '<div />' } },
        { path: '/recordings', component: { template: '<div />' } },
        { path: '/settings', component: { template: '<div />' } },
      ],
    });
    await router.push('/archive');
    await router.isReady();

    const wrapper = mount(DashboardView, {
      global: {
        plugins: [pinia, router],
        stubs: {
          VChart: { template: '<div data-testid="stub-vchart" />' },
        },
      },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="dashboard-radar-chart"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="dashboard-radar-empty"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="dashboard-calendar-empty-hint"]').exists()).toBe(true);
    const latestText = wrapper.get('[data-testid="dashboard-latest-score"]').text().trim();
    expect(latestText).not.toContain('--');
    expect(latestText).toContain('暂无');
    wrapper.unmount();

    // 桌面首页档案 Tab 同样不含 "--" 并显示空态引导
    await router.push('/');
    const homeWrapper = mount(DesktopEditorialHome, {
      props: { isDraggingFiles: false, highlightImport: false, importedSeq: 0 },
      global: { plugins: [pinia, router] },
    });
    await flushPromises();
    const tabs = homeWrapper.findAll('button.editorial-tab-btn[role="tab"]');
    await tabs[4].trigger('click');
    await flushPromises();
    expect(homeWrapper.find('[data-testid="editorial-archive-radar-empty"]').exists()).toBe(true);
    expect(homeWrapper.get('[data-testid="editorial-archive-best-chip"]').text()).not.toContain('--');
    homeWrapper.unmount();
  });

  it('3. style.css & 弹层系统: 统一 .overlay-scrim / .focus-ring / --brand-focus，去除 rotateX 与 brightness 掉帧属性', () => {
    const styleCss = readFileSync(resolve(ROOT, 'src/style.css'), 'utf8');
    expect(styleCss).toContain('.overlay-scrim');
    expect(styleCss).toContain('.focus-ring:focus-visible');
    expect(styleCss).toContain('--brand-focus: #c2410c;');
    expect(styleCss).toContain('--brand-focus: #fb923c;');
    expect(styleCss).toContain('--brand-line: #ea580c;');
    expect(styleCss).not.toContain('rotateX(');
    expect(styleCss).not.toContain('brightness(0.9)');

    // 弹层与抽屉统一使用 .overlay-scrim 且桌面端改用居中缩放入场
    for (const rel of [
      'src/components/ui/BottomSheet.vue',
      'src/components/ScoreDetailSheet.vue',
      'src/components/CourseDetailSheet.vue',
      'src/components/AssessmentModal.vue',
      'src/components/layout/SideMenuDrawer.vue',
      'src/views/SettingsView.vue',
    ]) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8');
      expect(src, `${rel} should use .overlay-scrim`).toContain('overlay-scrim');
    }

    const bottomSheetSrc = readFileSync(resolve(ROOT, 'src/components/ui/BottomSheet.vue'), 'utf8');
    expect(bottomSheetSrc).toContain('@media (min-width: 1024px)');
    expect(bottomSheetSrc).toContain('scale(0.96) translateY(8px)');
  });

  it('4. 令牌收拢与移动端热区收口: 全仓 focus-visible:ring-[#C2410C] 已清零，低热区与 10px 编目字已抬升', () => {
    const vueFiles = walkVueFiles(resolve(ROOT, 'src'));
    let hardcodedRingCount = 0;
    for (const file of vueFiles) {
      const content = readFileSync(file, 'utf8');
      const matches = content.match(/focus-visible:ring-\[#C2410C\]/g);
      if (matches) hardcodedRingCount += matches.length;
    }
    expect(hardcodedRingCount).toBe(0);

    const keyboardSrc = readFileSync(resolve(ROOT, 'src/components/PianoKeyboard.vue'), 'utf8');
    expect(keyboardSrc).toContain('border-black/10');
    expect(keyboardSrc).not.toContain('border-stone-300/75');

    const coverSrc = readFileSync(resolve(ROOT, 'src/components/ui/ScoreCoverArt.vue'), 'utf8');
    expect(coverSrc).not.toContain('text-[10px]');

    const earSrc = readFileSync(resolve(ROOT, 'src/views/EarTrainingView.vue'), 'utf8');
    expect(earSrc).toContain('min-h-[42px] min-w-[42px]');

    const instSrc = readFileSync(resolve(ROOT, 'src/views/InstrumentView.vue'), 'utf8');
    expect(instSrc).toContain('data-testid="instrument-octave-down-btn"');
    expect(instSrc).toContain('w-10 h-10 lg:w-9 lg:h-9');

    const settingsSrc = readFileSync(resolve(ROOT, 'src/views/SettingsView.vue'), 'utf8');
    expect(settingsSrc).toContain('data-testid="settings-octave-down-btn"');
    expect(settingsSrc).toContain('w-10 h-10 lg:w-9 lg:h-9');

    const dashSrc = readFileSync(resolve(ROOT, 'src/views/DashboardView.vue'), 'utf8');
    expect(dashSrc).toContain('min-h-[40px] px-2 -mx-2');

    const railSrc = readFileSync(resolve(ROOT, 'src/components/ui/CuratedRail.vue'), 'utf8');
    expect(railSrc).toContain('min-h-[40px] px-2 -mx-2');
  });
});

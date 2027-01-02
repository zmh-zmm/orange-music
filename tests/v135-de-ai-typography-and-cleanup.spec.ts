// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('vue-echarts', () => ({
  default: { name: 'VChart', template: '<div class="vchart-stub" />' },
}));

import ScoreViewer from '../src/components/ScoreViewer.vue';
import StudioMixerPanel from '../src/components/StudioMixerPanel.vue';
import DesktopEditorialHome from '../src/components/desktop/DesktopEditorialHome.vue';
import { APP_CONFIG } from '../src/config/app';
import { setLocale } from '../src/i18n';
import { buildAppRoutes } from '../src/router/routes';
import { useInstrumentStore } from '../src/stores/instrument';
import { useLibraryStore } from '../src/stores/library';
import { useUiStore } from '../src/stores/ui';
import DashboardView from '../src/views/DashboardView.vue';
import InstrumentView from '../src/views/InstrumentView.vue';
import LibraryView from '../src/views/LibraryView.vue';
import PracticeView from '../src/views/PracticeView.vue';

const ROOT = resolve(__dirname, '..');

function makeTestRouter() {
  const stub = { template: '<div />' };
  return createRouter({
    history: createMemoryHistory(),
    routes: buildAppRoutes({
      library: LibraryView,
      practice: PracticeView,
      instrument: InstrumentView,
      archive: DashboardView,
      recordings: stub,
      settings: stub,
      earTraining: stub,
    }),
  });
}

describe('v1.3.5 De-AI Subtraction, Larger Typography & Editorial Restraint', () => {
  let testPinia: Pinia;

  beforeEach(() => {
    localStorage.clear();
    testPinia = createPinia();
    setActivePinia(testPinia);
    setLocale('zh-CN');
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 1440,
    });
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: 900,
    });
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. DesktopEditorialHome 精修：Hero 删副标题与第3按钮并放大手写 h1；01–05 去眉标/长段、曲馆去 BPM、课程去简介', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    const libraryStore = useLibraryStore();
    await libraryStore.init();

    const router = makeTestRouter();
    await router.push('/?tab=featured');
    await router.isReady();

    const featuredWrapper = mount(DesktopEditorialHome, {
      global: {
        plugins: [testPinia, router],
        stubs: { ScoreCoverArt: true },
      },
    });
    await flushPromises();

    const hero = featuredWrapper.get('[data-testid="editorial-hero-section"]');
    const heroHeading = featuredWrapper.get('[data-testid="editorial-hero-heading"]');
    expect(heroHeading.classes()).toContain('font-hero-art');
    expect(heroHeading.html()).toContain('text-[4.6rem]');
    expect(hero.text()).not.toContain('三力度真采样');
    expect(hero.find('[data-testid="editorial-hero-practice-btn"]').exists()).toBe(true);
    expect(hero.find('[data-testid="editorial-hero-repertoire-btn"]').exists()).toBe(true);
    expect(hero.find('[data-testid="editorial-hero-studio-btn"]').exists()).toBe(false);

    const featuredText = featuredWrapper.get('#editorial-tabpanel-featured').text();
    expect(featuredText).not.toContain('01 · 声学引擎');
    expect(featuredText).not.toContain('断网也能弹出真实三角钢琴质感');
    expect(featuredText).toContain('音乐厅三角钢琴');
    expect(featuredWrapper.get('footer').text()).not.toContain('全宽 88 键陶瓷键盘');
    featuredWrapper.unmount();

    // 曲馆：标牌去掉 BPM 碎字行
    await router.push('/?tab=repertoire');
    await flushPromises();
    const repWrapper = mount(DesktopEditorialHome, {
      global: {
        plugins: [testPinia, router],
        stubs: { ScoreCoverArt: true },
      },
    });
    await flushPromises();
    expect(repWrapper.get('#editorial-tabpanel-repertoire').text()).not.toContain('BPM');
    repWrapper.unmount();

    // 课程：横向大纲去掉两行简介
    await router.push('/?tab=courses');
    await flushPromises();
    const coursesWrapper = mount(DesktopEditorialHome, {
      global: {
        plugins: [testPinia, router],
        stubs: { ScoreCoverArt: true },
      },
    });
    await flushPromises();
    const coursePanel = coursesWrapper.get('#editorial-tabpanel-courses');
    expect(coursePanel.findAll('p').length).toBe(0);
    expect(coursePanel.html()).toContain('text-[17px]');
    coursesWrapper.unmount();
  });

  it('2. InstrumentView & StudioMixerPanel 精修：常态隐藏绿色就绪胶囊、去音色与推子冗余副标题并放大字阶', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    const instrumentStore = useInstrumentStore();
    await instrumentStore.init();
    instrumentStore.sampleStatus = 'ready';

    const router = makeTestRouter();
    await router.push('/instrument');
    await router.isReady();

    const instWrapper = mount(InstrumentView, {
      global: {
        plugins: [testPinia, router],
        stubs: { PianoKeyboard: true, StudioMixerPanel: true },
      },
    });
    await flushPromises();

    expect(instWrapper.find('[data-testid="instrument-status-badge"]').exists()).toBe(false);
    expect(instWrapper.text()).not.toContain('实时同步至练琴示范与演奏回放');
    expect(instWrapper.text()).not.toContain('音乐厅三力度真采样');
    expect(instWrapper.text()).not.toContain('按下琴键同时叠加第二声部氛围音色');
    instWrapper.unmount();

    const mixerWrapper = mount(StudioMixerPanel, {
      global: { plugins: [testPinia] },
    });
    await flushPromises();
    expect(mixerWrapper.text()).not.toContain('实时平衡主副音色');
    const faderAreaText = mixerWrapper.get('[data-testid="mixer-vertical-faders"]').text();
    expect(faderAreaText).not.toContain('未启用 · 可预调');
    expect(faderAreaText).not.toContain('总线音量');
    mixerWrapper.unmount();
  });

  it('3. PracticeView 精修：桌面首次进入默认不自动弹出 PracticeGuideTip，点击 ? 帮助按钮后才展开，且保留命中/错音徽章', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    uiStore.setCoarseTouchDevice(false);

    const libraryStore = useLibraryStore();
    await libraryStore.init();

    const router = makeTestRouter();
    await router.push('/practice?scoreId=builtin-twinkle&mode=practice');
    await router.isReady();

    const wrapper = mount(PracticeView, {
      global: {
        plugins: [testPinia, router],
        stubs: {
          PianoKeyboard: true,
          ScoreViewer: true,
          JianpuScoreViewer: true,
          WaterfallScoreViewer: true,
          VisualMetronome: true,
          AssessmentModal: true,
          BottomSheet: { template: '<div><slot /></div>' },
          PracticeGuideTip: {
            props: ['visible'],
            template: '<div v-if="visible" data-testid="v135-guide-banner" />',
          },
        },
      },
    });
    await flushPromises();

    // 默认收起，绝不抢戏弹出
    expect(wrapper.find('[data-testid="v135-guide-banner"]').exists()).toBe(false);

    // 保留五线谱/简谱/瀑布流与谱纸右上角命中/错音徽章传入
    expect(wrapper.text()).toContain('五线谱');
    expect(wrapper.text()).toContain('双手简谱');
    expect(wrapper.text()).toContain('瀑布流');
    const scoreViewer = wrapper.findComponent(ScoreViewer);
    expect(scoreViewer.exists()).toBe(true);
    expect(scoreViewer.props('correctCount')).toBe(0);
    expect(scoreViewer.props('wrongCount')).toBe(0);
    const viewerSrc = readFileSync(resolve(ROOT, 'src/components/ScoreViewer.vue'), 'utf8');
    expect(viewerSrc).toContain('msg.practice.scoreHits');
    expect(viewerSrc).toContain('msg.practice.scoreErrors');

    // 点击 ? 帮助按钮后按需展开
    const helpBtn = wrapper
      .findAll('button[aria-expanded]')
      .find((b) => b.attributes('aria-label')?.includes('键盘与练琴提示'));
    expect(helpBtn).toBeDefined();
    await helpBtn!.trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="v135-guide-banner"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('4. DashboardView 精修：删除冗余日历副标题与底部提示条，放大核心标题与指标字阶', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    libraryStore.reports = [];
    libraryStore.activityByDay = [];

    const router = makeTestRouter();
    await router.push('/archive');
    await router.isReady();

    const wrapper = mount(DashboardView, {
      global: { plugins: [testPinia, router] },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="dashboard-calendar-empty-hint"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('近 13 周投入分布');
    expect(wrapper.text()).not.toContain('暂无测评记录');
    expect(wrapper.get('h1').html()).toContain('lg:text-[2rem]');
    wrapper.unmount();
  });

  it('5. 保留 v1.3.0–v1.3.4 核心成果并完成全仓 1.3.5 / v1.3.5 版本与合规同步', () => {
    const css = readFileSync(resolve(ROOT, 'src/style.css'), 'utf8');
    expect(css).toContain('OrangeHeroHandEn');
    expect(css).toContain('OrangeHeroHandZh');
    expect(css).toContain('#faf7f1');
    expect(css).toContain('26px 26px');

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.5');
    expect(APP_CONFIG.version).toBe('v1.3.5');

    const rootLicense = readFileSync(resolve(ROOT, 'LICENSE'), 'utf8');
    const publicLicense = readFileSync(resolve(ROOT, 'public/LICENSE.txt'), 'utf8');
    expect(rootLicense).toBe(publicLicense);

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    expect(rootCredits).toBe(publicCredits);
    expect(rootCredits).toContain('v1.3.5');

    expect(readFileSync(resolve(ROOT, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8')).toContain(
      'v1.3.5'
    );
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.3.5');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.3.5');
  });
});

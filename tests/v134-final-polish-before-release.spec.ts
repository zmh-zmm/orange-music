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

import StudioMixerPanel from '../src/components/StudioMixerPanel.vue';
import DesktopEditorialHome from '../src/components/desktop/DesktopEditorialHome.vue';
import { APP_CONFIG } from '../src/config/app';
import { enUSMessages } from '../src/i18n/en-US';
import { setLocale } from '../src/i18n';
import { zhCNMessages } from '../src/i18n/zh-CN';
import { buildAppRoutes } from '../src/router/routes';
import { useInstrumentStore } from '../src/stores/instrument';
import { useLibraryStore } from '../src/stores/library';
import { useUiStore } from '../src/stores/ui';
import DashboardView from '../src/views/DashboardView.vue';
import LibraryView from '../src/views/LibraryView.vue';

const ROOT = resolve(__dirname, '..');

function makeTestRouter() {
  const stub = { template: '<div />' };
  return createRouter({
    history: createMemoryHistory(),
    routes: buildAppRoutes({
      library: LibraryView,
      practice: stub,
      instrument: stub,
      archive: DashboardView,
      recordings: stub,
      settings: stub,
      earTraining: stub,
    }),
  });
}

describe('v1.3.5 Final Polish Before Release', () => {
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

  it('1. DashboardView 精修：0 真实测评折叠示例时不显示演示横幅与清除按钮，展开后才显现', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    await libraryStore.seedDemoData();

    const router = makeTestRouter();
    await router.push('/archive');
    await router.isReady();

    const wrapper = mount(DashboardView, {
      global: { plugins: [testPinia, router] },
    });
    await flushPromises();

    // 默认折叠示例记录时：顶部不矛盾展示「当前仅含演示示例」与「清除演示示例」
    expect(wrapper.find('[data-testid="dashboard-reports-empty"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="dashboard-demo-only-hint"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="dashboard-clear-demo-btn"]').exists()).toBe(false);

    // 展开查看示例记录后：出现提示与清除演示示例按钮
    await wrapper.get('[data-testid="dashboard-demo-toggle"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="dashboard-demo-only-hint"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="dashboard-clear-demo-btn"]').exists()).toBe(true);

    // 清除演示示例后：全部演示提示收起
    await wrapper.get('[data-testid="dashboard-clear-demo-btn"]').trigger('click');
    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="dashboard-demo-only-hint"]').exists()).toBe(false);
    });
    expect(wrapper.find('[data-testid="dashboard-clear-demo-btn"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('2. DesktopEditorialHome 精修：切至曲馆/课程触发 scrollResetSeq 归零，且仅精选扉页显示左侧阅读进度轨', async () => {
    const uiStore = useUiStore();
    const libraryStore = useLibraryStore();
    await libraryStore.init();

    const router = makeTestRouter();
    await router.push('/?tab=featured');
    await router.isReady();

    const wrapper = mount(DesktopEditorialHome, {
      global: {
        plugins: [testPinia, router],
        stubs: { ScoreCoverArt: true },
      },
    });
    await flushPromises();

    // 精选扉页显示阅读进度轨
    expect(wrapper.find('[data-testid="editorial-reading-percent"]').exists()).toBe(true);
    const seqBefore = uiStore.scrollResetSeq;

    // 从精选扉页点击「进入曲馆」：触发 scrollResetSeq 递增 + 彻底隐藏左侧 00 进度轨
    await wrapper.get('[data-testid="editorial-hero-repertoire-btn"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('#editorial-tabpanel-repertoire').exists()).toBe(true);
    expect(uiStore.scrollResetSeq).toBeGreaterThan(seqBefore);
    expect(wrapper.find('[data-testid="editorial-reading-percent"]').exists()).toBe(false);

    // 再切到课程：继续递增 scrollResetSeq + 隐藏左侧 00 进度轨
    const seqRepertoire = uiStore.scrollResetSeq;
    await wrapper.get('#editorial-tab-courses').trigger('click');
    await flushPromises();
    expect(wrapper.find('#editorial-tabpanel-courses').exists()).toBe(true);
    expect(uiStore.scrollResetSeq).toBeGreaterThan(seqRepertoire);
    expect(wrapper.find('[data-testid="editorial-reading-percent"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('3. StudioMixerPanel & i18n 精修：精简副音色停用提示防截断，并加手机竖屏 5 轨横滑保护', async () => {
    expect(zhCNMessages.instrument.mixer.secondaryInactiveHint).toBe('未启用 · 可预调');
    expect(enUSMessages.instrument.mixer.secondaryInactiveHint).toBe('Off · Pre-mix');

    const instrumentStore = useInstrumentStore();
    await instrumentStore.init();

    const wrapper = mount(StudioMixerPanel, {
      global: { plugins: [testPinia] },
    });
    await flushPromises();

    const faderOuter = wrapper.get('[data-testid="mixer-vertical-faders"]');
    expect(faderOuter.classes()).toContain('overflow-x-auto');
    expect(faderOuter.classes()).toContain('hairline-scroll');
    expect(faderOuter.html()).toContain('min-w-[440px]');
    expect(faderOuter.html()).toContain('sm:min-w-0');
    expect(faderOuter.html()).toContain('未启用 · 可预调');
    wrapper.unmount();
  });

  it('4. LibraryView 手机端精修：渐隐遮罩收窄为 w-5 + 乐曲/课程改用 v-show 切换不销毁已加载封面', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(390, 844);
    const libraryStore = useLibraryStore();
    await libraryStore.init();

    const router = makeTestRouter();
    await router.push('/');
    await router.isReady();

    const wrapper = mount(LibraryView, {
      global: {
        plugins: [testPinia, router],
        stubs: { ScoreDetailSheet: true, CourseDetailSheet: true },
      },
    });
    await flushPromises();

    const fade = wrapper.get('[data-testid="mobile-filter-chips-fade"]');
    expect(fade.classes()).toContain('w-5');
    expect(fade.classes()).not.toContain('w-8');
    expect(wrapper.get('[data-testid="mobile-filter-chips-row"]').classes()).toContain('pr-4');

    // 验证切换到课程后，乐曲节点仍保留在 DOM（v-show），封面不卸载重构
    const initialCoverCount = wrapper.findAll('img').length;
    expect(initialCoverCount).toBeGreaterThan(0);

    const tabButtons = wrapper.findAll('[role="radio"]');
    expect(tabButtons.length).toBeGreaterThanOrEqual(2);
    await tabButtons[1].trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-testid="mobile-filter-chips-row"]').exists()).toBe(true);
    expect(wrapper.findAll('img').length).toBe(initialCoverCount);
    wrapper.unmount();
  });

  it('5. 完整保留 v1.3.0–v1.3.3 成果，并完成 1.3.5 / v1.3.5 版本与三方合规同步', () => {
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

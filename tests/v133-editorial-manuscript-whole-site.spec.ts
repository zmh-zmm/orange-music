// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('vue-echarts', () => ({
  default: { name: 'VChart', template: '<div class="vchart-stub" />' },
}));
import ScoreCoverArt from '../src/components/ui/ScoreCoverArt.vue';
import DesktopEditorialHome from '../src/components/desktop/DesktopEditorialHome.vue';
import { APP_CONFIG } from '../src/config/app';
import { setLocale } from '../src/i18n';
import { buildAppRoutes } from '../src/router/routes';
import { useLibraryStore } from '../src/stores/library';
import { useThemeStore } from '../src/stores/theme';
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

describe('v1.3.5 Editorial Manuscript Whole-Site Polish', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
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
    document.documentElement.removeAttribute('data-theme');
    vi.restoreAllMocks();
  });

  it('1. ScoreCoverArt 新增 cleanGallery 模式：曲馆无遮挡角标/暗角/厚斜切，常规模式保留徽章', () => {
    const cleanWrapper = mount(ScoreCoverArt, {
      props: {
        scoreId: 'builtin-moonlight-1',
        title: 'Moonlight Sonata',
        opusCode: 'OP.27-2',
        difficultyLevel: 4,
        coverUrl: '/covers/moonlight.webp',
        cleanGallery: true,
      },
    });
    const cleanText = cleanWrapper.text();
    expect(cleanText).not.toContain('OP.27-2');
    expect(cleanText).not.toContain('IV');
    expect(cleanWrapper.html()).toContain('rounded-[6px]');
    expect(cleanWrapper.html()).not.toContain('radial-gradient(circle at 50% 35%');
    expect(cleanWrapper.html()).toContain('loading="eager"');
    cleanWrapper.unmount();

    const fullWrapper = mount(ScoreCoverArt, {
      props: {
        scoreId: 'builtin-moonlight-1',
        title: 'Moonlight Sonata',
        opusCode: 'OP.27-2',
        difficultyLevel: 4,
        coverUrl: '/covers/moonlight.webp',
        cleanGallery: false,
      },
    });
    const fullText = fullWrapper.text();
    expect(fullText).toContain('OP.27-2');
    expect(fullText).toContain('IV');
    fullWrapper.unmount();
  });

  it('2. 精选首页 01–05 去重块化 + 02 暗色谱例自适应 + 移除页脚 orange 描边水印', async () => {
    const themeStore = useThemeStore();
    themeStore.setPreference('dark');
    const libraryStore = useLibraryStore();
    await libraryStore.init();

    const router = makeTestRouter();
    await router.push('/?tab=featured');
    await router.isReady();

    const wrapper = mount(DesktopEditorialHome, {
      global: {
        plugins: [router],
        stubs: { ScoreCoverArt: true },
      },
    });
    await flushPromises();

    const featured = wrapper.get('#editorial-tabpanel-featured');
    expect(featured.html()).not.toContain('rounded-[24px]');
    expect(featured.html()).not.toContain('shadow-card');
    expect(featured.findAll('article.roll-band').length).toBe(5);

    const notationPreview = wrapper.get('[data-testid="editorial-notation-preview"]');
    expect(notationPreview.attributes('style')).toContain('var(--surface-score-paper)');
    expect(notationPreview.html()).not.toContain('var(--paper-bg)');

    const footerHtml = wrapper.get('footer').html();
    expect(footerHtml).not.toContain('editorial-outline-mark');
    expect(wrapper.get('footer').text()).toContain('Open-Source Piano Studio');
    wrapper.unmount();
  });

  it('3. 曲馆网格采用 cleanGallery 去框陈列 + 悬停「直接练」入口 + 独立非截断作曲家行', async () => {
    const libraryStore = useLibraryStore();
    await libraryStore.init();

    const router = makeTestRouter();
    await router.push('/?tab=repertoire');
    await router.isReady();

    const wrapper = mount(DesktopEditorialHome, {
      global: {
        plugins: [router],
      },
    });
    await flushPromises();

    const quickBtns = wrapper.findAll('[data-testid="gallery-quick-practice-btn"]');
    expect(quickBtns.length).toBeGreaterThanOrEqual(10);
    expect(quickBtns[0].text()).toContain('直接练');

    const pushSpy = vi.spyOn(router, 'push');
    await quickBtns[0].trigger('click');
    expect(pushSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/practice',
        query: expect.objectContaining({ mode: 'practice' }),
      })
    );

    const firstArticleHtml = wrapper.get('#editorial-tabpanel-repertoire article').html();
    expect(firstArticleHtml).toContain('rounded-[6px]');
    expect(firstArticleHtml).not.toContain('editorial-desk-panel p-3.5');
    wrapper.unmount();
  });

  it('4. 课程标签采用横向「乐章小节线教学大纲」与分段小节进度条', async () => {
    const libraryStore = useLibraryStore();
    await libraryStore.init();

    const router = makeTestRouter();
    await router.push('/?tab=courses');
    await router.isReady();

    const wrapper = mount(DesktopEditorialHome, {
      global: {
        plugins: [router],
      },
    });
    await flushPromises();

    const panel = wrapper.get('#editorial-tabpanel-courses');
    expect(panel.findAll('[data-testid="editorial-course-tier-grid"]').length).toBe(0);
    expect(panel.findAll('[data-testid="editorial-course-syllabus"]').length).toBeGreaterThanOrEqual(3);
    const measureBars = panel.findAll('[data-testid="course-measure-progress"]');
    expect(measureBars.length).toBeGreaterThanOrEqual(4);
    expect(measureBars[0].html()).toContain('w-[22px]');
    expect(panel.text()).toContain('进入课程');
    expect(panel.html()).not.toContain('line-clamp-2');
    wrapper.unmount();
  });

  it('5. 练琴报告 DashboardView 全面轻刻线面板化、继续练习按钮不再截断曲名，且空态与演示记录诚实隔离', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    await libraryStore.seedDemoData();

    const router = makeTestRouter();
    await router.push('/archive');
    await router.isReady();

    const wrapper = mount(DashboardView, {
      global: {
        plugins: [router],
        stubs: { VChart: true },
      },
    });
    await flushPromises();

    const dashHtml = wrapper.html();
    expect(dashHtml).toContain('editorial-desk-panel');
    expect(dashHtml).not.toContain('piano-card');
    expect(dashHtml).not.toContain('studio-hero-card');

    const continueBtn = wrapper.get('[data-testid="dashboard-continue-btn"]');
    expect(continueBtn.classes()).toContain('md:min-w-[14rem]');
    expect(continueBtn.classes()).toContain('md:max-w-[26rem]');
    expect(continueBtn.text().trim()).toBe('继续练习');
    expect(wrapper.get('[data-testid="dashboard-continue-score-label"]').text().length).toBeGreaterThan(4);

    // 默认真实测评为空时，不混淆展示演示记录，给出空态 + 去测一曲 + 查看示例开关
    const emptyBox = wrapper.get('[data-testid="dashboard-reports-empty"]');
    expect(emptyBox.text()).toContain('暂无真实测评记录');
    expect(emptyBox.text()).toContain('去测一曲');

    const demoToggle = wrapper.get('[data-testid="dashboard-demo-toggle"]');
    expect(demoToggle.text()).toContain('查看示例记录');
    await demoToggle.trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-testid="dashboard-reports-empty"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="dashboard-demo-toggle"]').text()).toContain('隐藏示例');
    wrapper.unmount();
  });

  it('6. 完整保留 v1.3.0–v1.3.2 核心成果，并同步全仓 1.3.5 / v1.3.5 与合规一致性', () => {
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

    const notices = readFileSync(resolve(ROOT, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8');
    expect(notices).toContain('v1.3.5');
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.3.5');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.3.5');
  });
});

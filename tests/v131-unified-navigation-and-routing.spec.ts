// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DesktopEditorialHome from '../src/components/desktop/DesktopEditorialHome.vue';
import AppShell from '../src/components/layout/AppShell.vue';
import { APP_CONFIG } from '../src/config/app';
import {
  WELCOMED_HOME_STORAGE_KEY,
  resolveHomeInitialMode,
} from '../src/data/editorial-home';
import { setLocale } from '../src/i18n';
import { buildAppRoutes } from '../src/router/routes';
import { useLibraryStore } from '../src/stores/library';
import { useUiStore } from '../src/stores/ui';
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
      archive: stub,
      recordings: stub,
      settings: stub,
      earTraining: stub,
    }),
  });
}

describe('v1.3.1 Unified Editorial Navigation, Featured Welcome, Course Layout & Zero-Blank Routing', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    setLocale('zh-CN');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('1. 唯一顶栏验证：AppShell 在首页 / 与子路由均渲染同一条 54px 出版级顶栏，DesktopEditorialHome 不再自绘第二套顶栏', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1280, 800);

    const router = makeTestRouter();
    await router.push('/');
    await router.isReady();

    const shell = mount(AppShell, {
      slots: { default: '<div data-testid="slot-content" />' },
      global: {
        plugins: [router],
        stubs: { SideMenuDrawer: true, AppToast: true, Teleport: true },
      },
    });
    await flushPromises();

    // 首次访问 / （featured）：渲染统一顶栏，且 4 入口保持中立无误高亮
    const header = shell.find('[data-testid="web-studio-subroute-header"]');
    expect(header.exists()).toBe(true);
    expect(header.classes()).toContain('h-[3.375rem]');
    expect(header.find('[data-testid="subroute-device-pill"]').exists()).toBe(true);
    expect(header.find('[data-testid="header-lang-zh-btn"]').exists()).toBe(true);
    expect(header.find('[data-testid="header-lang-en-btn"]').exists()).toBe(true);
    expect(header.findAll('[aria-current="page"]')).toHaveLength(0);

    // 平板 960x580 仍沿用同一套网页顶栏
    uiStore.setViewportSize(960, 580);
    await flushPromises();
    expect(shell.find('[data-testid="web-studio-subroute-header"]').exists()).toBe(true);
    expect(shell.find('[data-testid="mobile-minimal-header"]').exists()).toBe(false);

    // 切到 /?tab=repertoire：曲馆激活高亮
    await router.push('/?tab=repertoire');
    await flushPromises();
    const activeLibBtn = header.find('[data-nav-target="/?tab=repertoire"]');
    expect(activeLibBtn.attributes('aria-current')).toBe('page');

    // 切到 /practice / /instrument / /archive 仍复用同一个顶栏并精确高亮对应入口
    for (const path of ['/practice', '/instrument', '/archive']) {
      await router.push(path);
      await flushPromises();
      expect(shell.find('[data-testid="web-studio-subroute-header"]').exists()).toBe(true);
      expect(shell.find(`[data-nav-target="${path}"]`).attributes('aria-current')).toBe('page');
    }

    // 单击左上 Logo 回到 /?tab=featured，并保留 1.1s 三连击火柴人彩蛋
    await header.get('[data-testid="desktop-sub-logo-btn"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/');
    expect(router.currentRoute.value.query.tab).toBe('featured');

    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1000);
    expect(uiStore.recordLogoTap(1000)).toBe(false);
    expect(uiStore.recordLogoTap(1200)).toBe(false);
    expect(uiStore.recordLogoTap(1400)).toBe(true);
    expect(uiStore.runnerEasterEggVisible).toBe(true);
    uiStore.dismissRunnerEasterEgg();
    shell.unmount();

    // DesktopEditorialHome 自身不再渲染 <header>
    const homeRouter = makeTestRouter();
    await homeRouter.push('/');
    await homeRouter.isReady();
    const homeWrapper = mount(DesktopEditorialHome, {
      global: { plugins: [homeRouter] },
    });
    expect(homeWrapper.find('header').exists()).toBe(false);
    homeWrapper.unmount();
  });

  it('2. 首次访问展示精选扉页，点击入口写 welcomed 标记后回访直达曲馆谱桌；query 精确覆盖', () => {
    expect(resolveHomeInitialMode({}, false)).toBe('featured');
    expect(resolveHomeInitialMode({}, true)).toBe('repertoire');
    expect(resolveHomeInitialMode({ tab: 'featured' }, true)).toBe('featured');
    expect(resolveHomeInitialMode({ tab: 'courses' }, false)).toBe('courses');
    expect(resolveHomeInitialMode({ tab: 'curriculum' }, false)).toBe('courses');
    expect(resolveHomeInitialMode({ courseId: 'course-beyer-101' }, false)).toBe('courses');
    expect(resolveHomeInitialMode({ tab: 'repertoire' }, false)).toBe('repertoire');
    expect(resolveHomeInitialMode({ import: '1' }, false)).toBe('repertoire');
  });

  it('3. 路由与 tab 重定向闭环：/studio、/?tab=studio -> /instrument，/?tab=archive -> /archive', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1280, 800);

    const router = makeTestRouter();
    await router.push('/studio');
    await router.isReady();
    expect(router.currentRoute.value.path).toBe('/instrument');

    await router.push('/?tab=studio');
    const libStudio = mount(LibraryView, {
      global: {
        plugins: [router],
        stubs: { ScoreDetailSheet: true, CourseDetailSheet: true },
      },
    });
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/instrument');
    libStudio.unmount();

    await router.push('/?tab=archive');
    const libArchive = mount(LibraryView, {
      global: {
        plugins: [router],
        stubs: { ScoreDetailSheet: true, CourseDetailSheet: true },
      },
    });
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/archive');
    libArchive.unmount();
  });

  it('4. 同步直达零白屏 & 消除 App.vue out-in 长等待：/?tab=repertoire 首帧即渲染曲馆且包含续练条', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1280, 800);
    const libraryStore = useLibraryStore();
    await libraryStore.init();

    const router = makeTestRouter();
    await router.push('/?tab=repertoire');
    await router.isReady();

    // 同步挂载后首帧立即呈现曲馆与续练条（不经异步悬空帧）
    const wrapper = mount(LibraryView, {
      global: {
        plugins: [router],
        stubs: { ScoreDetailSheet: true, CourseDetailSheet: true },
      },
    });

    expect(wrapper.find('#editorial-tabpanel-repertoire').exists()).toBe(true);
    expect(wrapper.find('[data-testid="editorial-continue-bar"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="editorial-hero-section"]').exists()).toBe(false);
    expect(localStorage.getItem(WELCOMED_HOME_STORAGE_KEY)).toBeNull();

    // 点击「课程」切换同步写 welcomed 标记与 ?tab=courses
    await wrapper.get('[data-testid="editorial-subtab-courses"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('#editorial-tabpanel-courses').exists()).toBe(true);
    expect(router.currentRoute.value.query.tab).toBe('courses');
    expect(localStorage.getItem(WELCOMED_HOME_STORAGE_KEY)).toBe('1');
    wrapper.unmount();

    // App.vue 已移除阻塞切屏的 mode="out-in"
    const appVue = readFileSync(resolve(ROOT, 'src/App.vue'), 'utf8');
    expect(appVue).not.toContain('out-in');
    const styleCss = readFileSync(resolve(ROOT, 'src/style.css'), 'utf8');
    expect(styleCss).toContain('.page-fade-enter-active');
    expect(styleCss).not.toContain('.page-fade-leave-active');
  });

  it('5. 课程 2 列满宽无 1/3 空洞，简介完整不截断，且新用户空缓存下课程初始完成数与星级严格为 0', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1280, 800);
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    await libraryStore.seedDemoData();

    // 即使存在演示数据，全新未练琴用户的真实课程进度仍严格为 0/N 节 · 0★
    for (const course of libraryStore.courseModulesProgress) {
      expect(course.completedLessons).toBe(0);
      expect(course.earnedStars).toBe(0);
    }

    const router = makeTestRouter();
    await router.push('/?tab=courses');
    await router.isReady();

    const wrapper = mount(LibraryView, {
      global: {
        plugins: [router],
        stubs: { ScoreDetailSheet: true, CourseDetailSheet: true },
      },
    });
    await flushPromises();

    const syllabi = wrapper.findAll('[data-testid="editorial-course-syllabus"]');
    expect(syllabi.length).toBeGreaterThanOrEqual(3);
    expect(wrapper.findAll('[data-testid="course-measure-progress"]').length).toBeGreaterThanOrEqual(4);

    const panelText = wrapper.get('#editorial-tabpanel-courses').text();
    expect(panelText).toContain('0 /');
    expect(panelText).toContain('0★');
    expect(wrapper.get('#editorial-tabpanel-courses').html()).not.toContain('line-clamp-2');
    wrapper.unmount();
  });

  it('6. 保留 v1.3.0 手写 Hero 字体与 #FAF7F1 方格纸，并完成全仓 1.3.1 / v1.3.1 版本与合规同步', () => {
    const css = readFileSync(resolve(ROOT, 'src/style.css'), 'utf8');
    expect(css).toContain('OrangeHeroHandEn');
    expect(css).toContain('#faf7f1');
    expect(css).toContain('26px 26px');
    expect(css).toContain('--bg-editorial-header:');

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.5');
    expect(APP_CONFIG.version).toBe('v1.3.5');

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    const notices = readFileSync(resolve(ROOT, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8');
    expect(rootCredits).toBe(publicCredits);
    expect(rootCredits).toContain('v1.3.5');
    expect(notices).toContain('v1.3.5');
  });
});

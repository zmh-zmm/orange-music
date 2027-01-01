// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
import AppShell from '../src/components/layout/AppShell.vue';
import LibraryView from '../src/views/LibraryView.vue';
import PracticeView from '../src/views/PracticeView.vue';
import { setLocale } from '../src/i18n';
import { useLibraryStore } from '../src/stores/library';
import { useUiStore } from '../src/stores/ui';

const ROOT = resolve(__dirname, '..');

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(css|vue|ts)$/i.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe('v1.0.7 Cross-Device Web Studio Scale (Tablet 768–1023px & Desktop >=1024px)', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    setLocale('zh-CN');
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
  });

  it('1. uiStore 视口判别：精准区分手机竖屏、手机自然横屏、横/竖屏平板与桌面，并导出 isWebStudioLayout', () => {
    const uiStore = useUiStore();

    // 手机竖屏 390x844
    uiStore.setViewportSize(390, 844);
    expect(uiStore.isCompactLandscape).toBe(false);
    expect(uiStore.isTabletLayout).toBe(false);
    expect(uiStore.isDesktopLayout).toBe(false);
    expect(uiStore.isWebStudioLayout).toBe(false);

    // 手机自然横屏 844x390 (height < 480)
    uiStore.setViewportSize(844, 390);
    expect(uiStore.isCompactLandscape).toBe(true);
    expect(uiStore.isTabletLayout).toBe(false);
    expect(uiStore.isDesktopLayout).toBe(false);
    expect(uiStore.isWebStudioLayout).toBe(false);

    // 横屏平板 960x560 (height >= 480，绝不误判为手机横屏)
    uiStore.setViewportSize(960, 560);
    expect(uiStore.isCompactLandscape).toBe(false);
    expect(uiStore.isTabletLayout).toBe(true);
    expect(uiStore.isDesktopLayout).toBe(false);
    expect(uiStore.isWebStudioLayout).toBe(true);

    // 竖屏平板 768x1024
    uiStore.setViewportSize(768, 1024);
    expect(uiStore.isCompactLandscape).toBe(false);
    expect(uiStore.isTabletLayout).toBe(true);
    expect(uiStore.isDesktopLayout).toBe(false);
    expect(uiStore.isWebStudioLayout).toBe(true);

    // 桌面笔记本 1280x720 & 1440x900
    for (const [w, h] of [
      [1280, 720],
      [1440, 900],
    ]) {
      uiStore.setViewportSize(w, h);
      expect(uiStore.isCompactLandscape).toBe(false);
      expect(uiStore.isTabletLayout).toBe(false);
      expect(uiStore.isDesktopLayout).toBe(true);
      expect(uiStore.isWebStudioLayout).toBe(true);
    }
  });

  it('2. src/style.css 4 档原生阶梯 html font-size（16px/12px/13px/14.5px）且全仓零 CSS zoom:', () => {
    const css = readFileSync(resolve(ROOT, 'src/style.css'), 'utf8');
    expect(css).toContain('font-size: 16px;');
    expect(css).toMatch(/@media \(min-width: 768px\) and \(min-height: 480px\)[\s\S]*?font-size:\s*12px;/);
    expect(css).toMatch(/@media \(min-width: 1024px\) and \(min-height: 480px\)[\s\S]*?font-size:\s*13px;/);
    expect(css).toMatch(/@media \(min-width: 1680px\) and \(min-height: 480px\)[\s\S]*?font-size:\s*14\.5px;/);

    // 严格禁止在 CSS 或样式块中使用 CSS zoom: 偷懒缩放整页
    for (const file of walkSourceFiles(resolve(ROOT, 'src'))) {
      const content = readFileSync(file, 'utf8');
      if (file.endsWith('.css')) {
        expect(content, `Forbidden CSS zoom in ${file}`).not.toMatch(/(?:^|[\s;{])zoom\s*:/m);
      } else if (file.endsWith('.vue')) {
        const styleBlocks = content.match(/<style[\s\S]*?<\/style>/g) ?? [];
        for (const blk of styleBlocks) {
          expect(blk, `Forbidden CSS zoom in ${file}`).not.toMatch(/(?:^|[\s;{])zoom\s*:/m);
        }
        expect(content, `Forbidden inline style zoom in ${file}`).not.toMatch(/style="[^"]*\bzoom\s*:/i);
      }
    }
  });

  it('3. AppShell.vue：平板 960x560 渲染纤薄网页顶栏且隐藏手机底栏；手机 390x844 保留极简顶栏（无小太阳）与底栏', async () => {
    const uiStore = useUiStore();
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/practice', component: { template: '<div />' } },
        { path: '/instrument', component: { template: '<div />' } },
        { path: '/archive', component: { template: '<div />' } },
        { path: '/settings', component: { template: '<div />' } },
      ],
    });
    await router.push('/practice');
    await router.isReady();

    const tabletShell = mount(AppShell, {
      slots: { default: '<div />' },
      global: {
        plugins: [router],
        stubs: { SideMenuDrawer: true, AppToast: true, Teleport: true },
      },
    });
    uiStore.setViewportSize(960, 560);
    await flushPromises();
    expect(tabletShell.find('[data-testid="web-studio-subroute-header"]').exists()).toBe(true);
    expect(tabletShell.find('[data-testid="mobile-bottom-tabbar"]').exists()).toBe(false);
    expect(tabletShell.find('[data-testid="mobile-minimal-header"]').exists()).toBe(false);
    tabletShell.unmount();

    const mobileShell = mount(AppShell, {
      slots: { default: '<div />' },
      global: {
        plugins: [router],
        stubs: { SideMenuDrawer: true, AppToast: true, Teleport: true },
      },
    });
    uiStore.setViewportSize(390, 844);
    await flushPromises();
    expect(mobileShell.find('[data-testid="web-studio-subroute-header"]').exists()).toBe(false);
    expect(mobileShell.find('[data-testid="mobile-minimal-header"]').exists()).toBe(true);
    expect(mobileShell.find('[data-testid="mobile-bottom-tabbar"]').exists()).toBe(true);
    // 手机顶栏严禁出现明暗主题小太阳/月亮按钮
    const mobileHeader = mobileShell.get('[data-testid="mobile-minimal-header"]');
    expect(mobileHeader.find('svg.lucide-sun, svg.lucide-moon').exists()).toBe(false);
    mobileShell.unmount();
  });

  it('4. LibraryView.vue：平板 960x560 直接渲染 DesktopEditorialHome，手机 390x844 维持手机端画廊', async () => {
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    const uiStore = useUiStore();
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/practice', component: { template: '<div />' } },
        { path: '/instrument', component: { template: '<div />' } },
        { path: '/settings', component: { template: '<div />' } },
      ],
    });
    await router.push('/');
    await router.isReady();

    uiStore.setViewportSize(960, 560);
    const tabletLib = mount(LibraryView, {
      global: {
        plugins: [router],
        stubs: {
          DesktopEditorialHome: { template: '<div data-testid="editorial-home-stub" />' },
          ScoreDetailSheet: true,
          CourseDetailSheet: true,
        },
      },
    });
    await flushPromises();
    expect(tabletLib.find('[data-testid="editorial-home-stub"]').exists()).toBe(true);
    tabletLib.unmount();

    uiStore.setViewportSize(390, 844);
    const mobileLib = mount(LibraryView, {
      global: {
        plugins: [router],
        stubs: {
          DesktopEditorialHome: { template: '<div data-testid="editorial-home-stub" />' },
          ScoreDetailSheet: true,
          CourseDetailSheet: true,
        },
      },
    });
    await flushPromises();
    expect(mobileLib.find('[data-testid="editorial-home-stub"]').exists()).toBe(false);
    mobileLib.unmount();
  });

  it('5. PracticeView.vue：平板 960x560 渲染单行 B1 控制台、隐藏手机底部大橙色栏，且默认触屏 37 键（桌面默认自适应音域）', async () => {
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    const uiStore = useUiStore();
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/practice', component: { template: '<div />' } },
      ],
    });
    await router.push('/practice');
    await router.isReady();

    const mountPractice = async (w: number, h: number) => {
      uiStore.setViewportSize(w, h);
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
              props: ['rangeMode', 'isExpanded'],
              template: '<div data-testid="kb-stub" :data-range="rangeMode" :data-expanded="String(isExpanded)" />',
            },
          },
        },
      });
      await flushPromises();
      return wrapper;
    };

    const tabletPractice = await mountPractice(960, 560);
    expect(tabletPractice.find('[data-testid="desktop-practice-toolbar"]').exists()).toBe(true);
    expect(tabletPractice.find('[data-testid="mobile-practice-action-bar"]').exists()).toBe(false);
    expect(tabletPractice.get('[data-testid="kb-stub"]').attributes('data-range')).toBe('37');
    tabletPractice.unmount();

    const desktopPractice = await mountPractice(1440, 900);
    expect(desktopPractice.find('[data-testid="desktop-practice-toolbar"]').exists()).toBe(true);
    expect(desktopPractice.get('[data-testid="kb-stub"]').attributes('data-range')).toBe('adaptive');
    desktopPractice.unmount();
  }, 15_000);

  it('6. 琴房/档案/设置 md: 多栏契约与全仓 v1.0.7 版本同步', () => {
    const instSrc = readFileSync(resolve(ROOT, 'src/views/InstrumentView.vue'), 'utf8');
    expect(instSrc).toContain('grid-cols-1 md:grid-cols-12');
    expect(instSrc).toContain('md:col-span-7');
    expect(instSrc).toContain('md:col-span-5');

    const dashSrc = readFileSync(resolve(ROOT, 'src/views/DashboardView.vue'), 'utf8');
    expect(dashSrc).toContain('grid-cols-1 md:grid-cols-12');
    expect(dashSrc).toContain('md:min-w-[14rem] md:max-w-[26rem]');

    const settingsSrc = readFileSync(resolve(ROOT, 'src/views/SettingsView.vue'), 'utf8');
    expect(settingsSrc).toContain('grid-cols-1 md:grid-cols-2');

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.4');
    expect(APP_CONFIG.version).toBe('v1.3.4');
    expect(readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8')).toContain('v1.3.4');
    expect(readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8')).toContain('v1.3.4');
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.3.4');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.3.4');
  });
});

// @vitest-environment jsdom
import { readFileSync, statSync } from 'node:fs';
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
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { resolveActiveNavIndex } from '../src/router/routes';
import AppShell from '../src/components/layout/AppShell.vue';
import SideMenuDrawer from '../src/components/layout/SideMenuDrawer.vue';
import DesktopEditorialHome from '../src/components/desktop/DesktopEditorialHome.vue';
import JianpuScoreViewer from '../src/components/JianpuScoreViewer.vue';
import WaterfallScoreViewer from '../src/components/WaterfallScoreViewer.vue';
import PianoKeyboard from '../src/components/PianoKeyboard.vue';
import StaffRunnerLoader from '../src/components/ui/StaffRunnerLoader.vue';
import { setLocale } from '../src/i18n';
import { useLibraryStore } from '../src/stores/library';
import { useThemeStore } from '../src/stores/theme';
import { useUiStore } from '../src/stores/ui';

const ROOT = resolve(__dirname, '..');

function buildRestJianpuXml(): string {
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
      <direction><sound tempo="96"/></direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><staff>1</staff></note>
      <note><rest/><duration>8</duration><staff>1</staff></note>
      <backup><duration>16</duration></backup>
      <note><rest/><duration>16</duration><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;
}

describe('v1.0.6 Final Bug Sweep & Pre-Release Polish', () => {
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

  it('1. 导航修复：桌面子页顶栏「曲馆」跳 /?tab=repertoire，DesktopEditorialHome 按 query.tab 切 Tab，手机底栏在 /ear-training 与 /settings 返回 -1', async () => {
    expect(resolveActiveNavIndex('/ear-training')).toBe(-1);

    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    const libraryStore = useLibraryStore();
    await libraryStore.init();

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/practice', component: { template: '<div />' } },
        { path: '/instrument', component: { template: '<div />' } },
        { path: '/archive', component: { template: '<div />' } },
        { path: '/settings', component: { template: '<div />' } },
        { path: '/ear-training', component: { template: '<div />' } },
      ],
    });

    await router.push('/practice');
    await router.isReady();

    const shellWrapper = mount(AppShell, {
      slots: { default: '<div class="stub-page" />' },
      global: {
        plugins: [router],
        stubs: { SideMenuDrawer: true, AppToast: true, Teleport: true },
      },
    });
    await flushPromises();

    // 桌面子页顶栏「曲馆」按钮带 /?tab=repertoire 且点击跳转至带 tab=repertoire 的首页
    const topLibraryBtn = shellWrapper.get('button[data-nav-target="/?tab=repertoire"]');
    expect(topLibraryBtn.attributes('data-nav-target')).toBe('/?tab=repertoire');
    await topLibraryBtn.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/');
    expect(router.currentRoute.value.query.tab).toBe('repertoire');

    // 手机视口访问 /ear-training 与 /settings 时底栏绝不高亮「曲馆」，且隐藏发光滑动胶囊
    uiStore.setViewportSize(390, 844);
    for (const nonTabRoute of ['/ear-training', '/settings']) {
      await router.push(nonTabRoute);
      await flushPromises();
      expect(shellWrapper.find('nav [aria-hidden="true"].pointer-events-none').exists()).toBe(false);
    }
    shellWrapper.unmount();

    // DesktopEditorialHome 响应 route.query.tab 自动切换至 乐曲 / 课程，?tab=archive 重定向至 /archive
    await router.push({ path: '/', query: { tab: 'repertoire' } });
    await flushPromises();
    const homeWrapper = mount(DesktopEditorialHome, {
      global: {
        plugins: [router],
        stubs: { Teleport: true, EditorialMotionDemo: true },
      },
    });
    await flushPromises();
    expect(homeWrapper.get('[role="tab"][aria-selected="true"]').text()).toContain('乐曲');

    await router.push({ path: '/', query: { tab: 'courses' } });
    await flushPromises();
    expect(homeWrapper.get('[role="tab"][aria-selected="true"]').text()).toContain('课程');

    await router.push({ path: '/', query: { tab: 'archive' } });
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/archive');
    homeWrapper.unmount();
  });

  it('2. 简谱对比度与 4 处残留暗色漏色清零：休止符与小节号使用 text-stone-700，暗色语义适配完整', () => {
    const parsed = parseMusicXml(buildRestJianpuXml(), {
      id: 'rest-test',
      title: 'Rest Check',
    });
    const wrapper = mount(JianpuScoreViewer, {
      props: {
        score: parsed,
        currentStepIndex: 0,
        currentMeasureNumber: 1,
        noteJudgments: {},
        notationMode: 'jianpu',
      },
    });

    const jianpuSrc = readFileSync(
      resolve(ROOT, 'src/components/JianpuScoreViewer.vue'),
      'utf8'
    );
    expect(jianpuSrc).not.toMatch(/v-if="col\.(?:right|left)Rest"[\s\S]{0,120}text-stone-400/);
    expect(jianpuSrc).toContain('text-stone-700 tabular-nums leading-none py-1');
    expect(wrapper.find('[data-jianpu-measure="true"]').exists()).toBe(true);
    wrapper.unmount();

    const homeSrc = readFileSync(
      resolve(ROOT, 'src/components/desktop/DesktopEditorialHome.vue'),
      'utf8'
    );
    expect(homeSrc).not.toContain('bg-white/85');
    expect(homeSrc).toContain('var(--surface-score-paper)');
    expect(homeSrc).toContain('dark:bg-amber-500/20 dark:text-amber-300');
    expect(homeSrc).not.toContain('text-[var(--text-muted)] opacity-70');

    const instSrc = readFileSync(resolve(ROOT, 'src/views/InstrumentView.vue'), 'utf8');
    expect(instSrc).not.toContain("backgroundColor: '#E0F2FE'");
    expect(instSrc).toContain('var(--color-lh-bg)');
  });

  it('3. WaterfallScoreViewer.vue：接入 StaffRunnerLoader、暗色半透顶栏徽章、.studio-slider 与 @input', () => {
    const wfSrc = readFileSync(
      resolve(ROOT, 'src/components/WaterfallScoreViewer.vue'),
      'utf8'
    );
    expect(wfSrc).toContain('<StaffRunnerLoader');
    expect(wfSrc).toContain('studio-slider');
    expect(wfSrc).toContain("@input=\"emit('seek-measure'");
    expect(wfSrc).not.toContain("@change=\"emit('seek-measure'");
    expect(wfSrc).toContain('bg-emerald-500/20 text-emerald-300');
    expect(wfSrc).toContain('bg-rose-500/20 text-rose-300');

    const wrapper = mount(WaterfallScoreViewer, {
      props: {
        score: null,
        loading: true,
        currentBeat: 0,
        currentMeasureNumber: 1,
        noteJudgments: {},
      },
    });
    expect(wrapper.find('[data-testid="staff-runner-loader"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('4. 手机隐藏键盘不压键、横屏 844x390 释放顶部图例与 1024px 练琴工具栏不折行', async () => {
    const kbSrc = readFileSync(resolve(ROOT, 'src/components/PianoKeyboard.vue'), 'utf8');
    expect(kbSrc).not.toContain('w-7 h-7 rounded-lg');

    const uiStore = useUiStore();
    // 手机竖屏常规练习：顶部独立操作行提供 min-h-[36px] 隐藏键（不压键）
    uiStore.setViewportSize(390, 844);
    const portraitKb = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [],
        lastFeedback: null,
        rangeMode: '37',
        isExpanded: false,
        collapsible: true,
      },
    });
    expect(portraitKb.find('[data-testid="hide-virtual-keyboard-btn"]').exists()).toBe(true);
    portraitKb.unmount();

    // 手机自然横屏展开大谱架：隐藏顶部 36px 图例栏释放给大谱表
    uiStore.setViewportSize(844, 390);
    const landscapeKb = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [],
        lastFeedback: null,
        rangeMode: '37',
        isExpanded: true,
        collapsible: true,
      },
    });
    expect(landscapeKb.find('[data-testid="hide-virtual-keyboard-btn"]').exists()).toBe(false);
    landscapeKb.unmount();

    const practiceSrc = readFileSync(resolve(ROOT, 'src/views/PracticeView.vue'), 'utf8');
    expect(practiceSrc).toContain('lg:max-w-[18rem] xl:max-w-[19rem]');
    expect(practiceSrc).toContain('min-w-[11.5rem] lg:min-w-[13rem] w-auto shrink-0');
  });

  it('5. SideMenuDrawer 接入 useDialogA11y，全站可见 <input> 补齐 aria-label，LibraryView:734 含 focus-ring 且小热区升级至 36px', async () => {
    const drawerSrc = readFileSync(
      resolve(ROOT, 'src/components/layout/SideMenuDrawer.vue'),
      'utf8'
    );
    expect(drawerSrc).toContain('useDialogA11y');
    expect(drawerSrc).toContain("toRef(uiStore, 'sideDrawerOpen')");

    const libraryStore = useLibraryStore();
    await libraryStore.init();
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
    await router.push('/');
    await router.isReady();

    uiStore.setSideDrawerOpen(true);
    const drawerWrapper = mount(SideMenuDrawer, {
      attachTo: document.body,
      global: {
        plugins: [router],
        stubs: { Teleport: true },
      },
    });
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(uiStore.sideDrawerOpen).toBe(false);
    drawerWrapper.unmount();

    // Verify zero bare visible <input> lacking aria-label across target files
    const inputFiles = [
      'src/components/desktop/DesktopEditorialHome.vue',
      'src/components/JianpuScoreViewer.vue',
      'src/components/ScoreViewer.vue',
      'src/components/WaterfallScoreViewer.vue',
      'src/views/InstrumentView.vue',
      'src/views/LibraryView.vue',
      'src/views/PracticeView.vue',
      'src/views/SettingsView.vue',
    ];
    for (const relPath of inputFiles) {
      const src = readFileSync(resolve(ROOT, relPath), 'utf8');
      const inputTags = src.match(/<input\b[^>]*>/g) ?? [];
      for (const tag of inputTags) {
        if (tag.includes('type="file"') || tag.includes('class="hidden"')) continue;
        expect(tag, `${relPath} missing aria-label on ${tag}`).toContain('aria-label');
      }
    }

    const libSrc = readFileSync(resolve(ROOT, 'src/views/LibraryView.vue'), 'utf8');
    expect(libSrc).not.toContain('w-6 h-6 rounded-full');
    expect(libSrc).not.toContain('w-7 h-7 rounded-full');
    expect(libSrc).not.toContain('w-full text-left focus:outline-none press-feedback');
    expect(libSrc).toContain('w-full rounded-[16px] text-left focus-ring press-feedback');

    const instSrc = readFileSync(resolve(ROOT, 'src/views/InstrumentView.vue'), 'utf8');
    expect(instSrc).not.toContain('h-7 px-2 lg:h-9');
  });

  it('6. 收官抛光：高清夜曲 WebP (>10KB)、双语 Runner aria、page-turn 延迟归零、#0E1015 主题栏与 v1.0.6 全仓同步', () => {
    const coverPath = resolve(ROOT, 'public/covers/builtin-chopin-nocturne-eb.webp');
    const coverSize = statSync(coverPath).size;
    const coverBuf = readFileSync(coverPath);
    expect(coverSize).toBeGreaterThan(10 * 1024);
    expect(coverBuf.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(coverBuf.subarray(8, 12).toString('ascii')).toBe('WEBP');

    // Bilingual StaffRunnerLoader default aria-label
    setLocale('zh-CN');
    const zhLoader = mount(StaffRunnerLoader);
    expect(zhLoader.get('[data-testid="staff-runner-loader"]').attributes('aria-label')).toBe('正在加载');
    zhLoader.unmount();
    setLocale('en-US');
    const enLoader = mount(StaffRunnerLoader);
    expect(enLoader.get('[data-testid="staff-runner-loader"]').attributes('aria-label')).toBe('Loading');
    enLoader.unmount();
    setLocale('zh-CN');

    // Dark theme-color calibration (#0E1015 matches --bg-shell)
    const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(indexHtml).toContain("setAttribute('content', '#0E1015')");
    expect(indexHtml).not.toContain('#111216');

    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = '#F6F2EA';
    document.head.appendChild(meta);
    const themeStore = useThemeStore();
    themeStore.setPreference('dark');
    expect(meta.getAttribute('content')).toBe('#0E1015');

    // page-turn scroll reset coordination
    const appShellSrc = readFileSync(
      resolve(ROOT, 'src/components/layout/AppShell.vue'),
      'utf8'
    );
    expect(appShellSrc).toContain("uiStore.routeTransitionMode !== 'page-turn'");
    expect(appShellSrc).toContain('uiStore.scrollResetSeq');

    // Version v1.0.9 / 1.0.9 sync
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

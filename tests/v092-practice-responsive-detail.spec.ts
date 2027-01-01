// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DesktopEditorialHome from '../src/components/desktop/DesktopEditorialHome.vue';
import JianpuScoreViewer from '../src/components/JianpuScoreViewer.vue';
import SettingsView from '../src/views/SettingsView.vue';
import { computeStaffZoom } from '../src/engine/score/score-window';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { useLibraryStore } from '../src/stores/library';
import { useUiStore } from '../src/stores/ui';
import { setLocale } from '../src/i18n';

const ROOT = resolve(__dirname, '..');

function buildSimpleMusicXml(measureCount: number): string {
  const measures = Array.from({ length: measureCount }, (_, idx) => {
    const num = idx + 1;
    const attrs =
      num === 1
        ? `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`
        : '';
    return `<measure number="${num}">${attrs}
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>1</staff></note>
      <backup><duration>4</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><type>whole</type><staff>2</staff></note>
    </measure>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">${measures}</part>
</score-partwise>`;
}

describe('v0.9.2 Practice-First Responsive, Solution A & Visual Hygiene', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    setLocale('zh-CN');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. B1 & B2: 手机自然横屏自动触发 isCompactLandscape 且不旋转；iPad 破除 480px 手机壳', () => {
    const uiStore = useUiStore();

    // 手机物理自然横屏 844×390
    uiStore.setViewportSize(844, 390);
    expect(uiStore.isCompactLandscape).toBe(true);
    expect(uiStore.isMobilePortrait).toBe(false);
    expect(uiStore.isTabletLayout).toBe(false);
    expect(uiStore.isStandSimulatedLandscape).toBe(false);

    // 手机竖屏 390×844 手动展开大谱架仍走 CSS 90° 模拟横屏
    uiStore.setViewportSize(390, 844);
    expect(uiStore.isCompactLandscape).toBe(false);
    expect(uiStore.isMobilePortrait).toBe(true);
    uiStore.setMusicStandExpanded(true);
    expect(uiStore.isStandSimulatedLandscape).toBe(true);
    uiStore.setMusicStandExpanded(false);

    // iPad 竖屏 768×1024 判定为平板，且 AppShell 不再锁死 md:max-w-[480px] / md:rounded-[34px]
    uiStore.setViewportSize(768, 1024);
    expect(uiStore.isCompactLandscape).toBe(false);
    expect(uiStore.isTabletLayout).toBe(true);

    const appShellSrc = readFileSync(resolve(ROOT, 'src/components/layout/AppShell.vue'), 'utf8');
    expect(appShellSrc).not.toContain('md:max-w-[480px]');
    expect(appShellSrc).not.toContain('md:rounded-[34px]');
    expect(appShellSrc).toContain('uiStore.isCompactLandscape');

    const bottomSheetSrc = readFileSync(resolve(ROOT, 'src/components/ui/BottomSheet.vue'), 'utf8');
    expect(bottomSheetSrc).toContain('md:max-w-[560px]');
  });

  it('2. B3 & B4: 五线谱桌面动态缩放解除 1.02 上限；简谱桌面字号放大且令牌化；瀑布流统一深色舞台底板', () => {
    expect(computeStaffZoom(1024, 380, false, 1.0)).toBeGreaterThanOrEqual(0.94);
    expect(computeStaffZoom(1024, 380, false, 1.0)).toBeLessThanOrEqual(1.02);
    expect(computeStaffZoom(1440, 560, false, 1.0)).toBeGreaterThan(1.1);
    expect(computeStaffZoom(1920, 680, false, 1.0)).toBeGreaterThanOrEqual(1.25);
    expect(computeStaffZoom(2400, 800, false, 1.0)).toBeGreaterThanOrEqual(1.34);
    expect(computeStaffZoom(3000, 900, false, 1.4)).toBeLessThanOrEqual(1.85);

    const parsed = parseMusicXml(buildSimpleMusicXml(4), 'zoom-test');
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);
    const desktopWrapper = mount(JianpuScoreViewer, {
      props: {
        score: parsed,
        currentStepIndex: 0,
        currentMeasureNumber: 1,
        noteJudgments: {},
        judgmentVersion: 0,
        notationMode: 'jianpu',
        jianpuKeyMode: 'fixed',
      },
    });
    const desktopWrap = desktopWrapper.get('[data-testid="jianpu-measures-wrap"]');
    expect(desktopWrap.attributes('style')).toContain('font-size: 19px');
    desktopWrapper.unmount();

    const jianpuSrc = readFileSync(resolve(ROOT, 'src/components/JianpuScoreViewer.vue'), 'utf8');
    expect(jianpuSrc).toContain('var(--color-rh-bg)');
    expect(jianpuSrc).toContain('var(--color-lh-bg)');
    expect(jianpuSrc).not.toContain('text-[9px]');

    const waterfallSrc = readFileSync(resolve(ROOT, 'src/components/WaterfallScoreViewer.vue'), 'utf8');
    expect(waterfallSrc).toContain("'#13161F'");
    expect(waterfallSrc).toContain('rgba(255, 255, 255, 0.14)');
  });

  it('3. 模块 A: 桌面首次访问显示 Hero 扉页，点击进入曲馆后自动收起 Hero 直达曲库', async () => {
    localStorage.clear();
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
      ],
    });
    await router.push('/');
    await router.isReady();

    const wrapper = mount(DesktopEditorialHome, {
      props: {
        isDraggingFiles: false,
        highlightImport: false,
        importedSeq: 0,
      },
      global: {
        plugins: [router],
      },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="editorial-hero-practice-btn"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="editorial-hero-section"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('®');

    await wrapper.get('[data-testid="editorial-hero-repertoire-btn"]').trigger('click');
    await flushPromises();

    // 切入「曲馆」后 Hero 收起，首屏直达唱片墙
    expect(wrapper.find('[data-testid="editorial-hero-section"]').exists()).toBe(false);
    expect(wrapper.find('#editorial-tabpanel-repertoire').exists()).toBe(true);
    wrapper.unmount();
  });

  it('4. C1–C6: 统一品牌标去 ®、椭圆封面有效 WebP、隐藏搜索原生取消键、真实 --font-mono、暗色谱纸与静默离线徽章', async () => {
    const styleCss = readFileSync(resolve(ROOT, 'src/style.css'), 'utf8');
    expect(styleCss).toContain('--font-mono: ui-monospace');
    expect(styleCss).not.toContain("--font-mono: 'Plus Jakarta Sans");
    expect(styleCss).toContain('input[type="search"]::-webkit-search-cancel-button');
    expect(styleCss).toContain('--paper-bg: #d8d1c2;');
    expect(styleCss).toContain('--paper-header: #ccc4b3;');
    expect(styleCss).toContain('--paper-border: #b8ae9a;');
    expect(styleCss).toContain('.score-paper-surface');

    // C1: 全端统一 BrandMark 且无 ®、手机顶栏无 OM 方块与 Piano Studio 副标
    const appShellSrc = readFileSync(resolve(ROOT, 'src/components/layout/AppShell.vue'), 'utf8');
    const drawerSrc = readFileSync(resolve(ROOT, 'src/components/layout/SideMenuDrawer.vue'), 'utf8');
    const homeSrc = readFileSync(resolve(ROOT, 'src/components/desktop/DesktopEditorialHome.vue'), 'utf8');
    expect(appShellSrc).toContain('BrandMark');
    expect(drawerSrc).toContain('BrandMark');
    expect(homeSrc).not.toContain('®');
    expect(appShellSrc).not.toContain('®');
    expect(appShellSrc).not.toContain('APP_CONFIG.subtitle');

    // C2: builtin-minuet.webp 为有效非空 WebP 文件
    const minuetBuf = readFileSync(resolve(ROOT, 'public/covers/builtin-minuet.webp'));
    expect(minuetBuf.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(minuetBuf.subarray(8, 12).toString('ascii')).toBe('WEBP');
    expect(minuetBuf.length).toBeGreaterThan(8000);

    // C5: main.ts onOfflineReady 静默写入 uiStore.setOfflineReady(true) 而非弹 Toast；AppToast 具备无障碍属性与 2 行防截断
    const mainSrc = readFileSync(resolve(ROOT, 'src/main.ts'), 'utf8');
    expect(mainSrc).toContain('ui.setOfflineReady(true)');
    expect(mainSrc).not.toContain('pwaOfflineReadyToast');

    const toastSrc = readFileSync(resolve(ROOT, 'src/components/ui/AppToast.vue'), 'utf8');
    expect(toastSrc).toContain('role="status"');
    expect(toastSrc).toContain('aria-live="polite"');
    expect(toastSrc).toContain('line-clamp-2');

    // C5 & C6: SettingsView 展示安静离线徽章 + 独立自定义目标行
    const uiStore = useUiStore();
    uiStore.setOfflineReady(true);
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/settings', component: SettingsView }],
    });
    await router.push('/settings');
    await router.isReady();
    const settingsWrapper = mount(SettingsView, { global: { plugins: [router] } });
    await flushPromises();
    expect(settingsWrapper.find('[data-testid="settings-offline-ready-badge"]').exists()).toBe(true);
    expect(settingsWrapper.find('[data-testid="settings-custom-goal-row"]').exists()).toBe(true);
    settingsWrapper.unmount();
  });
});

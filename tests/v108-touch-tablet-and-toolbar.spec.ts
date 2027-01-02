// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_CONFIG } from '../src/config/app';
import { enUSMessages } from '../src/i18n/en-US';
import { zhCNMessages } from '../src/i18n/zh-CN';
import { setLocale } from '../src/i18n';
import { useDeviceStore } from '../src/stores/device';
import { useUiStore } from '../src/stores/ui';
import PianoKeyboard from '../src/components/PianoKeyboard.vue';
import PracticeView from '../src/views/PracticeView.vue';

const ROOT = resolve(__dirname, '..');

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/practice', component: PracticeView },
      { path: '/instrument', component: { template: '<div />' } },
      { path: '/archive', component: { template: '<div />' } },
      { path: '/settings', component: { template: '<div />' } },
    ],
  });
}

describe('v1.0.8 Touch Tablet Perception & Practice Toolbar Polish', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    setLocale('zh-CN');
    localStorage.clear();
  });

  it('1. 练琴台 B1 模式分段使用对称短文案（练习模式 / 无声测评），70/85/100% 快捷降速在 lg: 启用', () => {
    expect(zhCNMessages.modes.practiceToolbar).toBe('练习模式');
    expect(zhCNMessages.modes.assessmentToolbar).toBe('无声测评');
    expect(enUSMessages.modes.practiceToolbar).toBe('Practice');
    expect(enUSMessages.modes.assessmentToolbar).toBe('Silent Test');

    const practiceSrc = readFileSync(resolve(ROOT, 'src/views/PracticeView.vue'), 'utf8');
    expect(practiceSrc).toContain(':options="toolbarModeOptions"');
    expect(practiceSrc).toContain('min-w-[11.5rem] lg:min-w-[13rem] w-auto shrink-0');
    expect(practiceSrc).toContain('min-w-[9rem] md:max-w-[13rem] lg:max-w-[18rem] xl:max-w-[19rem]');
    expect(practiceSrc).toMatch(/data-testid="desktop-speed-presets"[\s\S]*?hidden lg:flex/);

    const segSrc = readFileSync(resolve(ROOT, 'src/components/ui/SegmentedControl.vue'), 'utf8');
    expect(segSrc).toContain('min-h-[38px] text-xs md:min-h-[2.15rem] md:text-[0.875rem]');
    expect(segSrc).toContain('whitespace-nowrap');
  });

  it('2. uiStore.isCoarseTouchDevice 与 preferTouchFriendlyKeyboard 状态及 deviceStore 顶栏标签切换', () => {
    const uiStore = useUiStore();
    const deviceStore = useDeviceStore();

    // 默认 PC 桌面（1280x720, pointer: fine）
    uiStore.setViewportSize(1280, 720);
    uiStore.setCoarseTouchDevice(false);
    expect(uiStore.isDesktopLayout).toBe(true);
    expect(uiStore.preferTouchFriendlyKeyboard).toBe(false);
    expect(deviceStore.activeSourceLabel).toBe('电脑键盘映射');

    // 切换为大尺寸横屏触屏平板（1180x820, pointer: coarse）
    uiStore.setViewportSize(1180, 820);
    uiStore.setCoarseTouchDevice(true);
    expect(uiStore.isDesktopLayout).toBe(true);
    expect(uiStore.preferTouchFriendlyKeyboard).toBe(true);
    expect(deviceStore.activeSourceLabel).toBe('触屏弹奏');

    // 英文模式下返回 Touch Piano
    setLocale('en-US');
    expect(deviceStore.activeSourceLabel).toBe('Touch Piano');

    // 切回非触屏 PC 恢复 Computer Keyboard / 电脑键盘映射
    uiStore.setCoarseTouchDevice(false);
    expect(deviceStore.activeSourceLabel).toBe('Computer Keyboard');
    setLocale('zh-CN');
    expect(deviceStore.activeSourceLabel).toBe('电脑键盘映射');
  });

  it('3. 触屏大平板 1180x820 进入 PracticeView：不自动弹电脑键盘引导横幅、默认 37 键且支持手动切 88 键', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const uiStore = useUiStore();
    uiStore.setViewportSize(1180, 820);
    uiStore.setCoarseTouchDevice(true);

    const router = createTestRouter();
    await router.push('/practice');
    await router.isReady();

    const wrapper = mount(PracticeView, {
      global: {
        plugins: [pinia, router],
        stubs: {
          ScoreViewer: true,
          JianpuScoreViewer: true,
          WaterfallScoreViewer: true,
          VisualMetronome: true,
          AssessmentModal: true,
          BottomSheet: {
            template: '<div><slot /></div>',
          },
          PracticeGuideTip: {
            props: ['visible'],
            template: '<div v-if="visible" data-testid="mock-guide-banner" />',
          },
        },
      },
    });
    await flushPromises();

    // 不应自动弹出电脑键盘引导横幅
    expect(wrapper.find('[data-testid="mock-guide-banner"]').exists()).toBe(false);

    // B1 模式切换完整渲染「练习模式」与「无声测评」
    const segText = wrapper.find('[data-testid="desktop-mode-segment"]').text();
    expect(segText).toContain('练习模式');
    expect(segText).toContain('无声测评');
    expect(segText).not.toContain('测评模式 (无声)');

    // 默认渲染 37 键（37 键 = 22 白键 + 15 黑键 = 37 键，而非 88 键）
    const piano = wrapper.findComponent(PianoKeyboard);
    expect(piano.exists()).toBe(true);
    expect(piano.props('rangeMode')).toBe('37');

    // 手动切 88 键依然可用
    const range88Btn = wrapper
      .findAll('button[role="radio"]')
      .find((b) => b.text().includes('88 键'));
    expect(range88Btn).toBeDefined();
    await range88Btn!.trigger('click');
    await flushPromises();
    expect(piano.props('rangeMode')).toBe('88');

    wrapper.unmount();
  }, 15_000);

  it('4. PianoKeyboard 在触屏大平板下不渲染白键电脑键帽字母、未连真琴时不渲染 A0 提示；PC 88 键正常渲染', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const uiStore = useUiStore();
    const deviceStore = useDeviceStore();
    deviceStore.keyboardEnabled = true;

    // 1) 触屏平板：无电脑键帽字母、无 A0 重来提示
    uiStore.setViewportSize(1180, 820);
    uiStore.setCoarseTouchDevice(true);
    const touchWrapper = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [],
        lastFeedback: null,
        rangeMode: '88',
        isExpanded: true,
        enableLowKeyShortcuts: true,
      },
      global: { plugins: [pinia] },
    });
    await flushPromises();
    expect(touchWrapper.findAll('[data-testid="keyboard-pc-keycap"]').length).toBe(0);
    expect(touchWrapper.find('[data-testid="keyboard-low-key-shortcuts-hint"]').exists()).toBe(false);

    // 若连上蓝牙真琴，A0 快捷提示恢复展示
    deviceStore.bleConnected = true;
    await flushPromises();
    expect(touchWrapper.find('[data-testid="keyboard-low-key-shortcuts-hint"]').exists()).toBe(true);
    deviceStore.bleConnected = false;
    touchWrapper.unmount();

    // 2) 非触屏 PC 88 键：正常渲染紧凑键帽字母与 A0 提示
    uiStore.setViewportSize(1440, 900);
    uiStore.setCoarseTouchDevice(false);
    const pcWrapper = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [],
        lastFeedback: null,
        rangeMode: '88',
        isExpanded: true,
        enableLowKeyShortcuts: true,
      },
      global: { plugins: [pinia] },
    });
    await flushPromises();
    const keycaps = pcWrapper.findAll('[data-testid="keyboard-pc-keycap"]');
    expect(keycaps.length).toBeGreaterThan(0);
    expect(keycaps[0]!.classes()).toContain('text-[9px]');
    expect(pcWrapper.find('[data-testid="keyboard-low-key-shortcuts-hint"]').exists()).toBe(true);
    pcWrapper.unmount();
  }, 15_000);

  it('5. 全仓版本号同步为 1.0.8 / v1.0.8 且 CREDITS 保持字节一致', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.5');
    expect(APP_CONFIG.version).toBe('v1.3.5');

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    expect(rootCredits).toBe(publicCredits);
    expect(rootCredits).toContain('v1.3.5');
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.3.5');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.3.5');
  });
});

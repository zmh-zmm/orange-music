// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PianoKeyboard from '../src/components/PianoKeyboard.vue';
import StudioMixerPanel from '../src/components/StudioMixerPanel.vue';
import AppShell from '../src/components/layout/AppShell.vue';
import SegmentedControl from '../src/components/ui/SegmentedControl.vue';
import { APP_CONFIG } from '../src/config/app';
import { setLocale } from '../src/i18n';
import { buildAppRoutes } from '../src/router/routes';
import { useDeviceStore } from '../src/stores/device';
import { useInstrumentStore } from '../src/stores/instrument';
import { useLibraryStore } from '../src/stores/library';
import { useUiStore } from '../src/stores/ui';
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
      practice: stub,
      instrument: InstrumentView,
      archive: stub,
      recordings: stub,
      settings: stub,
      earTraining: stub,
    }),
  });
}

describe('v1.3.5 Editorial Vertical Mixer, Pinned Studio Keyboard & Mobile Landscape Rail', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    setLocale('zh-CN');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('1. StudioMixerPanel：5 轨竖向推子台与并排 L/R 立体声电平表正常联动，且卸载干净停止 rAF', async () => {
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');
    let nextRafId = 100;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => ++nextRafId);

    const instrumentStore = useInstrumentStore();
    const deviceStore = useDeviceStore();
    await instrumentStore.init();

    const wrapper = mount(StudioMixerPanel);
    await flushPromises();

    expect(wrapper.find('[data-testid="mixer-vertical-faders"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="mixer-stereo-meter"]').exists()).toBe(true);

    const faderTargets: Array<{
      id: 'primary' | 'secondary' | 'track1' | 'track2';
      val: string;
    }> = [
      { id: 'primary', val: '1.24' },
      { id: 'secondary', val: '0.62' },
      { id: 'track1', val: '0.88' },
      { id: 'track2', val: '1.12' },
    ];

    for (const item of faderTargets) {
      const input = wrapper.get(`[data-testid="mixer-fader-${item.id}"]`);
      expect(input.classes()).toContain('editorial-v-fader-input');
      await input.setValue(item.val);
      expect(instrumentStore.channelGains[item.id]).toBeCloseTo(Number(item.val), 2);
    }

    const masterInput = wrapper.get('[data-testid="mixer-fader-master"]');
    expect(masterInput.classes()).toContain('editorial-v-fader-input');
    const volumeSpy = vi.spyOn(deviceStore, 'setMasterVolume');
    await masterInput.setValue('0.45');
    expect(volumeSpy).toHaveBeenCalledWith(0.45);

    const cancelsBeforeUnmount = cancelSpy.mock.calls.length;
    wrapper.unmount();
    expect(cancelSpy.mock.calls.length).toBeGreaterThan(cancelsBeforeUnmount);
  });

  it('2. InstrumentView：1440x900 底部常驻钢琴，切换乐器台 ↔ 混音台同一 PianoKeyboard 实例不重建；844x390 紧凑控制条不截断 M1–M4', async () => {
    const uiStore = useUiStore();
    uiStore.setViewportSize(1440, 900);

    const router = makeTestRouter();
    await router.push('/instrument');
    await router.isReady();

    const wrapper = mount(InstrumentView, {
      global: { plugins: [router] },
    });
    await flushPromises();

    const kbContainer = wrapper.get('[data-testid="instrument-bottom-keyboard"]');
    expect(kbContainer.classes()).toContain('shrink-0');

    const kbBefore = wrapper.findComponent(PianoKeyboard);
    expect(kbBefore.exists()).toBe(true);
    const kbElBefore = kbBefore.element;

    const radios = wrapper.findAll('[data-testid="studio-tab-switcher"] [role="radio"]');
    await radios[1].trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-testid="mixer-vertical-faders"]').exists()).toBe(true);
    expect(wrapper.findComponent(PianoKeyboard).element).toBe(kbElBefore);
    expect(wrapper.get('[data-testid="instrument-bottom-keyboard"]').classes()).toContain('shrink-0');

    // 切到手机自然横屏 844x390：显示单行 44px 紧凑控制条且 M1–M4 仅展示短名不被截成“独奏…”
    uiStore.setViewportSize(844, 390);
    await flushPromises();
    const compactBar = wrapper.find('[data-testid="studio-compact-landscape-bar"]');
    expect(compactBar.exists()).toBe(true);
    expect(compactBar.get('[data-testid="preset-btn-M1"]').text().trim()).toBe('M1');
    expect(wrapper.text()).not.toContain('全局音色与声学空间');

    wrapper.unmount();
  });

  it('3. AppShell：手机横屏 844x390 渲染 56px 左侧图标轨且隐藏顶/底栏；竖屏恢复顶/底栏；平板 960x640 严格维持网页顶栏', async () => {
    const uiStore = useUiStore();
    const router = makeTestRouter();
    await router.push('/');
    await router.isReady();

    const shell = mount(AppShell, {
      slots: { default: '<div />' },
      global: {
        plugins: [router],
        stubs: { SideMenuDrawer: true, AppToast: true, Teleport: true },
      },
    });

    // 手机横屏 844x390
    uiStore.setViewportSize(844, 390);
    await flushPromises();
    expect(shell.find('[data-testid="mobile-landscape-rail"]').exists()).toBe(true);
    expect(shell.find('[data-testid="mobile-minimal-header"]').exists()).toBe(false);
    expect(shell.find('[data-testid="mobile-bottom-tabbar"]').exists()).toBe(false);
    expect(shell.find('[data-testid="web-studio-subroute-header"]').exists()).toBe(false);

    // 手机竖屏 390x844
    uiStore.setViewportSize(390, 844);
    await flushPromises();
    expect(shell.find('[data-testid="mobile-landscape-rail"]').exists()).toBe(false);
    expect(shell.find('[data-testid="mobile-minimal-header"]').exists()).toBe(true);
    expect(shell.find('[data-testid="mobile-bottom-tabbar"]').exists()).toBe(true);

    // 平板 960x640：维持网页版缩小方案顶栏，绝不退回侧轨或底栏
    uiStore.setViewportSize(960, 640);
    await flushPromises();
    expect(shell.find('[data-testid="web-studio-subroute-header"]').exists()).toBe(true);
    expect(shell.find('[data-testid="mobile-landscape-rail"]').exists()).toBe(false);
    expect(shell.find('[data-testid="mobile-bottom-tabbar"]').exists()).toBe(false);

    // /instrument 在桌面 1440x900 启用固定视口壳层 (flex flex-col overflow-hidden)
    uiStore.setViewportSize(1440, 900);
    await router.push('/instrument');
    await flushPromises();
    expect(shell.get('main').classes()).toContain('overflow-hidden');

    shell.unmount();
  });

  it('4. LibraryView & PracticeView：曲馆筛选条右侧渐隐、零 transition-all/boxShadow、手机练琴头部精简与 >=44px 触控热区', async () => {
    const uiStore = useUiStore();
    const libraryStore = useLibraryStore();
    await libraryStore.init();

    uiStore.setViewportSize(390, 844);
    const router = makeTestRouter();
    await router.push('/');
    await router.isReady();

    const libWrapper = mount(LibraryView, {
      global: {
        plugins: [router],
        stubs: { ScoreDetailSheet: true, CourseDetailSheet: true },
      },
    });
    await flushPromises();

    expect(libWrapper.find('[data-testid="mobile-filter-chips-fade"]').exists()).toBe(true);
    const chipButtons = libWrapper.findAll('[data-testid="mobile-filter-chips-row"] button');
    expect(chipButtons.length).toBeGreaterThanOrEqual(7);
    for (const btn of chipButtons) {
      expect(btn.classes()).toContain('min-h-[44px]');
      expect(btn.classes()).not.toContain('transition-all');
      expect(btn.classes()).not.toContain('press-feedback');
      expect(btn.attributes('style') ?? '').not.toContain('box-shadow');
    }
    libWrapper.unmount();

    const practiceSrc = readFileSync(resolve(ROOT, 'src/views/PracticeView.vue'), 'utf8');
    expect(practiceSrc).toContain('data-testid="mobile-practice-params-btn"');
    expect(practiceSrc).toContain('h-11 min-h-[44px]');
    expect(PracticeView).toBeTruthy();
  });

  it('5. SegmentedControl 滑块 data-active-index 与 aria-checked="true" 严格同步，且全仓版本同步 1.3.5', async () => {
    const wrapper = mount(SegmentedControl, {
      props: {
        modelValue: 'practice',
        size: 'sm',
        options: [
          { value: 'practice', label: '练习模式' },
          { value: 'assessment', label: '测评模式' },
          { value: 'waterfall', label: '瀑布流' },
        ],
      },
    });

    const thumb = wrapper.get('[data-testid="segment-thumb"]');
    expect(thumb.attributes('data-active-index')).toBe('0');
    expect(wrapper.findAll('[role="radio"]')[0].attributes('aria-checked')).toBe('true');

    await wrapper.setProps({ modelValue: 'waterfall' });
    await flushPromises();
    expect(thumb.attributes('data-active-index')).toBe('2');
    expect(thumb.attributes('style')).toContain('translateX(200%)');
    expect(wrapper.findAll('[role="radio"]')[2].attributes('aria-checked')).toBe('true');

    await wrapper.setProps({ modelValue: 'assessment' });
    await flushPromises();
    expect(thumb.attributes('data-active-index')).toBe('1');
    expect(thumb.attributes('style')).toContain('translateX(100%)');
    expect(wrapper.findAll('[role="radio"]')[1].attributes('aria-checked')).toBe('true');
    wrapper.unmount();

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

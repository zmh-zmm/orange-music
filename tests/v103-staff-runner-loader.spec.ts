// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { APP_CONFIG } from '../src/config/app';
import { createMultiTapTrigger } from '../src/components/ui/easter-egg-trigger';
import StaffRunnerLoader from '../src/components/ui/StaffRunnerLoader.vue';
import { useUiStore } from '../src/stores/ui';

const ROOT = resolve(__dirname, '..');

describe('v1.0.3 Staff Runner Loader, Splash & Logo Triple-Tap Easter Egg', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('1. createMultiTapTrigger(): 1.1s 窗口内三连击触发并自动重置，2 次点击与超时不误触发', () => {
    const trigger = createMultiTapTrigger({ requiredTaps: 3, windowMs: 1100 });

    // Only 2 taps: must not trigger
    expect(trigger.recordTap(1000)).toBe(false);
    expect(trigger.recordTap(1350)).toBe(false);

    // Timeout (> 1100ms after previous taps): resets window cleanly
    expect(trigger.recordTap(2600)).toBe(false);
    expect(trigger.recordTap(2950)).toBe(false);
    // 3rd tap within 1100ms of 2600 -> triggers!
    expect(trigger.recordTap(3400)).toBe(true);

    // Immediately after trigger, counter is reset (next 2 taps do not trigger)
    expect(trigger.recordTap(3500)).toBe(false);
    expect(trigger.recordTap(3700)).toBe(false);
    expect(trigger.recordTap(3900)).toBe(true);

    // Manual reset clears accumulated taps
    expect(trigger.recordTap(5000)).toBe(false);
    expect(trigger.recordTap(5200)).toBe(false);
    trigger.reset();
    expect(trigger.recordTap(5300)).toBe(false);
  });

  it('2. StaffRunnerLoader.vue: 渲染五线谱 + 火柴人 + 暖橙围巾 + 进度条，interactive 点击小跳并飘出 ♪', async () => {
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      });

    const wrapper = mount(StaffRunnerLoader, {
      props: {
        size: 'lg',
        progress: 64,
        label: '正在加载乐谱…',
        interactive: true,
      },
    });

    const root = wrapper.get('[data-testid="staff-runner-loader"]');
    expect(root.attributes('role')).toBe('status');
    expect(root.attributes('aria-live')).toBe('polite');
    expect(wrapper.findAll('.staff-lines line').length).toBe(5);
    expect(wrapper.findAll('.runner-hip').length).toBe(2);
    expect(wrapper.findAll('.runner-knee').length).toBe(2);
    expect(wrapper.findAll('.runner-shoulder').length).toBe(2);
    expect(wrapper.findAll('.runner-elbow').length).toBe(2);
    expect(wrapper.find('[data-testid="runner-scarf"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="staff-runner-progress-fill"]').attributes('style')).toContain(
      'width: 64%'
    );
    expect(wrapper.text()).toContain('正在加载乐谱…');

    // Tap runner -> jump active + floating ♪ note appears
    await wrapper.get('[data-testid="staff-runner-stage"]').trigger('click');
    expect(root.attributes('data-jumping')).toBe('true');
    expect(wrapper.findAll('[data-testid="runner-jump-note"]').length).toBe(1);
    expect(wrapper.find('[data-testid="runner-jump-note"]').text()).toBe('♪');

    // After jump & note timers elapse, state returns cleanly
    vi.advanceTimersByTime(370);
    await wrapper.vm.$nextTick();
    expect(root.attributes('data-jumping')).toBe('false');

    vi.advanceTimersByTime(400);
    await wrapper.vm.$nextTick();
    expect(wrapper.findAll('[data-testid="runner-jump-note"]').length).toBe(0);

    wrapper.unmount();
    rafSpy.mockRestore();
  });

  it('3. uiStore: 彩蛋定时自动关闭、手动关闭与重复触发无定时器泄漏', () => {
    const uiStore = useUiStore();
    expect(uiStore.bootSplashVisible).toBe(true);
    expect(uiStore.runnerEasterEggVisible).toBe(false);

    // 3 rapid logo taps trigger Easter egg
    expect(uiStore.recordLogoTap(100)).toBe(false);
    expect(uiStore.recordLogoTap(350)).toBe(false);
    expect(uiStore.recordLogoTap(600)).toBe(true);
    expect(uiStore.runnerEasterEggVisible).toBe(true);

    // Re-trigger resets timer without prematurely dismissing
    vi.advanceTimersByTime(1800);
    uiStore.triggerRunnerEasterEgg(2400);
    vi.advanceTimersByTime(1000);
    expect(uiStore.runnerEasterEggVisible).toBe(true);

    // Auto-dismisses cleanly after full duration
    vi.advanceTimersByTime(1500);
    expect(uiStore.runnerEasterEggVisible).toBe(false);

    // Manual dismiss immediately clears timer
    uiStore.triggerRunnerEasterEgg(2400);
    expect(uiStore.runnerEasterEggVisible).toBe(true);
    uiStore.dismissRunnerEasterEgg();
    expect(uiStore.runnerEasterEggVisible).toBe(false);
  });

  it('4. 集成接线检查: index.html 首帧防暗色白闪、App.vue、ScoreViewer / JianpuScoreViewer 复用与 v1.0.3 版本同步', () => {
    const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    expect(indexHtml).toContain('orange_music_theme_preference');
    expect(indexHtml).toContain("dataset.theme = 'dark'");

    const appVue = readFileSync(resolve(ROOT, 'src/App.vue'), 'utf8');
    expect(appVue).toContain('StaffRunnerLoader');
    expect(appVue).toContain('data-testid="staff-runner-splash"');
    expect(appVue).toContain('editorial-grid-canvas');
    expect(appVue).toContain('useDialogA11y');

    const scoreViewer = readFileSync(resolve(ROOT, 'src/components/ScoreViewer.vue'), 'utf8');
    expect(scoreViewer).toContain('StaffRunnerLoader');
    expect(scoreViewer).toContain('size="sm"');

    const jianpuViewer = readFileSync(resolve(ROOT, 'src/components/JianpuScoreViewer.vue'), 'utf8');
    expect(jianpuViewer).toContain('StaffRunnerLoader');
    expect(jianpuViewer).toContain('size="sm"');

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
      dependencies: Record<string, string>;
    };
    expect(pkg.version).toBe('1.3.4');
    expect(APP_CONFIG.version).toBe('v1.3.4');
    expect(Object.keys(pkg.dependencies).length).toBe(13);

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    expect(publicCredits).toBe(rootCredits);
    expect(rootCredits).toContain('v1.3.4');
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.3.4');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.3.4');
  });
});

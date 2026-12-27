<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterView, useRoute } from 'vue-router';
import AppShell from './components/layout/AppShell.vue';
import DeviceConnectModal from './components/DeviceConnectModal.vue';
import StaffRunnerLoader from './components/ui/StaffRunnerLoader.vue';
import { useDialogA11y } from './composables/useDialogA11y';
import { installGlobalAudioUnlock } from './engine/audio/mobile-audio-unlock';
import { useMessages } from './i18n';
import { useLibraryStore } from './stores/library';
import { engineRuntime, useDeviceStore } from './stores/device';
import { useThemeStore } from './stores/theme';
import { useInstrumentStore } from './stores/instrument';
import { useUiStore } from './stores/ui';

const route = useRoute();
const msg = useMessages();
const libraryStore = useLibraryStore();
const deviceStore = useDeviceStore();
const themeStore = useThemeStore();
const instrumentStore = useInstrumentStore();
const uiStore = useUiStore();

let uninstallAudioUnlock: (() => void) | null = null;
let idleWarmTimer: number | null = null;
let bootMidProgressTimer: number | null = null;
let bootFinishTimer: number | null = null;
let bootHardTimeout: number | null = null;
let easterEggRafId: number | null = null;

const bootProgress = ref<number>(18);
const easterEggProgress = ref<number>(0);
const splashOverlayRef = ref<HTMLElement | null>(null);

const isEasterEggActive = computed(() => uiStore.runnerEasterEggVisible);
const showSplashOverlay = computed(
  () => uiStore.bootSplashVisible || uiStore.runnerEasterEggVisible
);
const activeSplashProgress = computed(() =>
  isEasterEggActive.value ? easterEggProgress.value : bootProgress.value
);

useDialogA11y(
  () => uiStore.runnerEasterEggVisible,
  splashOverlayRef,
  () => uiStore.dismissRunnerEasterEgg()
);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function clearBootTimers(): void {
  if (bootMidProgressTimer !== null) {
    window.clearTimeout(bootMidProgressTimer);
    bootMidProgressTimer = null;
  }
  if (bootFinishTimer !== null) {
    window.clearTimeout(bootFinishTimer);
    bootFinishTimer = null;
  }
  if (bootHardTimeout !== null) {
    window.clearTimeout(bootHardTimeout);
    bootHardTimeout = null;
  }
}

function stopEasterEggProgress(): void {
  if (easterEggRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(easterEggRafId);
    easterEggRafId = null;
  }
}

function startEasterEggProgress(durationMs: number): void {
  stopEasterEggProgress();
  easterEggProgress.value = 6;
  if (typeof performance === 'undefined' || typeof requestAnimationFrame !== 'function') {
    easterEggProgress.value = 100;
    return;
  }
  const startTs = performance.now();
  const safeDuration = Math.max(300, durationMs - 140);
  const tick = (now: number) => {
    if (!uiStore.runnerEasterEggVisible) {
      easterEggRafId = null;
      return;
    }
    const ratio = Math.min(1, (now - startTs) / safeDuration);
    // Ease-out progress glide
    const eased = 1 - Math.pow(1 - ratio, 2);
    easterEggProgress.value = Math.round(6 + eased * 94);
    if (ratio < 1) {
      easterEggRafId = requestAnimationFrame(tick);
    } else {
      easterEggRafId = null;
    }
  };
  easterEggRafId = requestAnimationFrame(tick);
}

function handleOverlayBackdropClick(): void {
  if (uiStore.runnerEasterEggVisible) {
    uiStore.dismissRunnerEasterEgg();
  }
}

function handlePageHide(e: PageTransitionEvent): void {
  if (e.persisted) {
    // 进入 bfcache 往返缓存时仅止音挂起，保留已解码采样缓冲避免返回后真采样永久失效
    engineRuntime.instrument.stopAll(true);
    return;
  }
  engineRuntime.instrument.dispose();
}

themeStore.initTheme();

function handleRouteAfterEnter(): void {
  if (uiStore.routeTransitionMode === 'page-turn') {
    uiStore.requestMainScrollReset();
  }
  if (uiStore.routeTransitionMode !== 'tab-fade') {
    uiStore.setRouteTransitionMode('tab-fade');
  }
}

watch(
  () => route.path,
  (path) => {
    deviceStore.syncKeyboardRouteActive(path);
  },
  { immediate: true }
);

watch(
  () => [uiStore.runnerEasterEggVisible, uiStore.runnerEasterEggSeq] as const,
  ([visible]) => {
    if (visible) {
      startEasterEggProgress(uiStore.runnerEasterEggDurationMs);
    } else {
      stopEasterEggProgress();
    }
  }
);

onMounted(async () => {
  const bootStartTs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const reduced = prefersReducedMotion();
  const BOOT_SPLASH_SESSION_KEY = 'orange_music_boot_splash_shown';
  let isRepeatSessionLoad = false;
  try {
    if (typeof sessionStorage !== 'undefined') {
      isRepeatSessionLoad = sessionStorage.getItem(BOOT_SPLASH_SESSION_KEY) === '1';
      sessionStorage.setItem(BOOT_SPLASH_SESSION_KEY, '1');
    }
  } catch {
    // ignore private browsing sessionStorage restrictions
  }
  const minDisplayMs = isRepeatSessionLoad ? 0 : reduced ? 120 : 480;

  window.addEventListener('pagehide', handlePageHide);

  // 平滑推进首屏进度条 18% -> 72%，并设置 2500ms 硬兜底绝不卡死首屏
  bootMidProgressTimer = window.setTimeout(() => {
    if (uiStore.bootSplashVisible && bootProgress.value < 72) {
      bootProgress.value = 72;
    }
  }, 80);

  bootHardTimeout = window.setTimeout(() => {
    bootProgress.value = 100;
    uiStore.setBootSplashVisible(false);
    clearBootTimers();
  }, 2500);

  // 应用根部全局同步手势解锁音频与处理 iOS interrupted / 前后台切换状态
  uninstallAudioUnlock = installGlobalAudioUnlock(() => {
    engineRuntime.instrument.unlockSync();
    engineRuntime.metronome.unlockSync();
  });

  await Promise.allSettled([libraryStore.init(), instrumentStore.init()]);
  deviceStore.initDrivers(libraryStore.settings.keyboardOctaveShift);
  deviceStore.syncKeyboardRouteActive(route.path);
  deviceStore.setMasterVolume(libraryStore.settings.masterVolume);
  deviceStore.applyShortcutSettings({
    enablePedalDoubleTap: libraryStore.settings.enablePedalDoubleTap,
    pedalDoubleTapAction: libraryStore.settings.pedalDoubleTapAction,
    enableLowKeyShortcuts: libraryStore.settings.enableLowKeyShortcuts,
  });

  // 真实初始化就绪后：同会话二次刷新立即收起秒进；首次打开满最短优雅露脸时长后丝滑淡出
  if (uiStore.bootSplashVisible) {
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - bootStartTs;
    const waitMs = Math.max(0, minDisplayMs - elapsed);
    if (isRepeatSessionLoad && elapsed < 150) {
      bootProgress.value = 100;
      uiStore.setBootSplashVisible(false);
      clearBootTimers();
    } else {
      const finishHoldMs = reduced || isRepeatSessionLoad ? 40 : 100;
      bootFinishTimer = window.setTimeout(() => {
        bootProgress.value = 100;
        bootFinishTimer = window.setTimeout(() => {
          uiStore.setBootSplashVisible(false);
          clearBootTimers();
        }, finishHoldMs);
      }, waitMs);
    }
  }

  // 首屏空闲后仅静默预热轻量业务路由（严禁在首页预热含 osmd / charts 的重包）
  const scheduleLightWarmup = () => {
    void import('./views/InstrumentView.vue');
    void import('./views/SettingsView.vue');
    void import('./views/RecordingsView.vue');
  };
  const winWithIdle = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof winWithIdle.requestIdleCallback === 'function') {
    winWithIdle.requestIdleCallback(() => scheduleLightWarmup(), { timeout: 3000 });
  } else {
    idleWarmTimer = window.setTimeout(scheduleLightWarmup, 2500);
  }
});

onBeforeUnmount(() => {
  window.removeEventListener('pagehide', handlePageHide);
  clearBootTimers();
  stopEasterEggProgress();
  uiStore.dismissRunnerEasterEgg();
  if (idleWarmTimer !== null) {
    window.clearTimeout(idleWarmTimer);
    idleWarmTimer = null;
  }
  uninstallAudioUnlock?.();
  uninstallAudioUnlock = null;
  engineRuntime.instrument.dispose();
});
</script>

<template>
  <AppShell>
    <RouterView v-slot="{ Component, route }">
      <Transition
        :name="uiStore.routeTransitionMode === 'page-turn' ? 'page-turn' : 'page-fade'"
        :mode="uiStore.routeTransitionMode === 'page-turn' ? undefined : 'out-in'"
        @after-enter="handleRouteAfterEnter"
      >
        <component :is="Component" :key="route.path" class="route-view-frame" />
      </Transition>
    </RouterView>
  </AppShell>
  <DeviceConnectModal />

  <!-- 全屏方格「五线谱奔跑火柴人」开屏 Splash & Logo 三连击隐藏彩蛋浮层 -->
  <Transition name="splash-fade">
    <div
      v-if="showSplashOverlay"
      ref="splashOverlayRef"
      data-testid="staff-runner-splash"
      :data-mode="isEasterEggActive ? 'easter-egg' : 'boot'"
      :role="isEasterEggActive ? 'dialog' : 'status'"
      :aria-modal="isEasterEggActive ? 'true' : undefined"
      :tabindex="isEasterEggActive ? -1 : undefined"
      class="fixed inset-0 z-[100] editorial-grid-canvas flex flex-col items-center justify-center px-6 select-none focus:outline-none"
      :aria-label="msg.common.runnerLoadingAria"
      @click="handleOverlayBackdropClick"
    >
      <StaffRunnerLoader
        size="lg"
        :progress="activeSplashProgress"
        :interactive="isEasterEggActive"
      />
      <p
        v-if="isEasterEggActive"
        data-testid="staff-runner-easter-egg-hint"
        class="mt-6 text-[12px] font-medium tracking-wide text-[var(--text-body)] text-center"
      >
        {{ msg.common.runnerEasterEggHint }}
      </p>
    </div>
  </Transition>
</template>

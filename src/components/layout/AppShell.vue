<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  Disc3,
  Music,
  AudioWaveform,
  BookOpen,
  ArrowLeft,
  Bluetooth,
  Keyboard,
  Piano,
  Radio,
  Usb,
  Settings,
  Sun,
  Moon,
} from 'lucide-vue-next';
import { APP_CONFIG } from '../../config/app';
import { hasWelcomedHomeStorage, resolveHomeInitialMode } from '../../data/editorial-home';
import { useLocale, useMessages } from '../../i18n';
import { PRIMARY_NAV_ROUTES, resolveActiveNavIndex } from '../../router/routes';
import { useDeviceStore } from '../../stores/device';
import { useThemeStore } from '../../stores/theme';
import { useUiStore } from '../../stores/ui';
import AppToast from '../ui/AppToast.vue';
import BrandMark from '../ui/BrandMark.vue';
import SideMenuDrawer from './SideMenuDrawer.vue';

const route = useRoute();
const router = useRouter();
const msg = useMessages();
const { locale, setLocale } = useLocale();
const deviceStore = useDeviceStore();
const themeStore = useThemeStore();
const uiStore = useUiStore();

const mainScrollRef = ref<HTMLElement | null>(null);

const NAV_ICON_MAP = {
  library: Disc3,
  practice: Music,
  instrument: AudioWaveform,
  archive: BookOpen,
} as const;

const navItems = computed(() =>
  PRIMARY_NAV_ROUTES.map((spec) => ({
    ...spec,
    label:
      spec.id === 'library'
        ? msg.nav.tabLibrary
        : spec.id === 'practice'
          ? msg.nav.tabPractice
          : spec.id === 'instrument'
            ? msg.nav.tabInstrument
            : msg.nav.tabArchive,
    fullLabel:
      spec.id === 'library'
        ? msg.nav.library
        : spec.id === 'practice'
          ? msg.nav.practice
          : spec.id === 'instrument'
            ? msg.nav.instrument
            : msg.nav.dashboard,
    icon: NAV_ICON_MAP[spec.id],
  }))
);

const activeTabIndex = computed(() => resolveActiveNavIndex(route.path));

const homeDisplayMode = computed(() =>
  resolveHomeInitialMode(
    route.query as Record<string, unknown>,
    uiStore.welcomedHome || hasWelcomedHomeStorage()
  )
);

const desktopActiveNavIndex = computed(() => {
  if (route.path === '/' || route.path === '/library') {
    return homeDisplayMode.value === 'featured' ? -1 : 0;
  }
  return activeTabIndex.value;
});

const isStandExpanded = computed(
  () =>
    route.path === '/practice' &&
    (uiStore.musicStandExpanded || uiStore.isCompactLandscape)
);

const isSimulatedLandscape = computed(
  () =>
    route.path === '/practice' &&
    uiStore.musicStandExpanded &&
    uiStore.isStandSimulatedLandscape
);

const isPracticeRoute = computed(() => route.path === '/practice');

const isMobileLandscapeRail = computed(
  () => !isStandExpanded.value && uiStore.isCompactLandscape
);

const isFixedStageRoute = computed(
  () =>
    isPracticeRoute.value ||
    (route.path === '/instrument' &&
      (uiStore.isWebStudioLayout || uiStore.isCompactLandscape))
);

const isSecondaryDeepRoute = computed(
  () =>
    route.path.startsWith('/settings') ||
    route.path.startsWith('/recordings') ||
    route.path.startsWith('/ear-training')
);

const activeDeviceIcon = computed(() => {
  if (deviceStore.activeSource === 'ble') return Bluetooth;
  if (deviceStore.activeSource === 'usb') return Usb;
  if (deviceStore.activeSource === 'mock-ble') return Radio;
  if (uiStore.isCoarseTouchDevice) return Piano;
  return Keyboard;
});

function switchLanguage(next: 'zh-CN' | 'en-US'): void {
  if (locale.value === next) return;
  setLocale(next);
  uiStore.showToast(msg.common.langSwitchedToast, 'info', 1400);
}

function toggleQuickTheme(): void {
  const next = themeStore.toggleTheme();
  uiStore.showToast(
    next === 'dark' ? msg.common.themeDarkToast : msg.common.themeLightToast,
    'info',
    1400
  );
}

const shellInlineStyle = computed(() => {
  const desktopCanvas = uiStore.isWebStudioLayout && !isStandExpanded.value;
  const base: Record<string, string> = {
    color: 'var(--text-main)',
    boxShadow: 'none',
    transitionTimingFunction: 'var(--ease-spring)',
  };
  if (!desktopCanvas) {
    base.backgroundColor = 'var(--bg-shell)';
  }

  if (!isStandExpanded.value) {
    return base;
  }

  if (isSimulatedLandscape.value) {
    // 使用 visualViewport 真实可见宽高，精确避让 iOS Safari 悬浮地址栏伸缩偏移；
    // 顺时针旋转 90° 后，本地 left = 物理顶部灵动岛，本地 right = 物理底部横条
    const vvWidth = uiStore.standViewportWidth;
    const vvHeight = uiStore.standViewportHeight;
    return {
      ...base,
      position: 'fixed',
      top: '50%',
      left: '50%',
      width: `${vvHeight}px`,
      height: `${vvWidth}px`,
      transform: 'translate(-50%, -50%) rotate(90deg)',
      transformOrigin: 'center center',
      paddingLeft: 'env(safe-area-inset-top, 0px)',
      paddingRight: 'env(safe-area-inset-bottom, 0px)',
      paddingTop: 'env(safe-area-inset-left, 0px)',
      paddingBottom: 'env(safe-area-inset-right, 0px)',
    };
  }

  return {
    ...base,
    paddingLeft: 'env(safe-area-inset-left, 0px)',
    paddingRight: 'env(safe-area-inset-right, 0px)',
    paddingTop: 'env(safe-area-inset-top, 0px)',
    paddingBottom: 'env(safe-area-inset-bottom, 0px)',
  };
});

function isTextInputFocused(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable;
}

function syncViewportDimensions(): void {
  if (typeof window === 'undefined') return;
  const layoutW = Math.round(window.innerWidth);
  const layoutH = Math.round(window.innerHeight);
  const vv = window.visualViewport;
  const vvW = vv ? Math.round(vv.width) : layoutW;
  const vvH = vv ? Math.round(vv.height) : layoutH;

  // 大谱架旋转容器始终使用 visualViewport 真实可见尺寸
  uiStore.setStandViewportSize(vvW, vvH);

  // 壳层断点使用稳定的布局视口 window.innerWidth / innerHeight；
  // 若用户正在输入框打字且高度骤降超过 150px（软键盘弹出），保留上一稳定布局高度防整页卸载丢焦点
  const heightDrop = uiStore.viewportHeight - layoutH;
  if (isTextInputFocused() && heightDrop > 150) {
    return;
  }
  uiStore.setViewportSize(layoutW, layoutH);
}

let coarsePointerMediaQuery: MediaQueryList | null = null;
function handleCoarsePointerChange(ev: MediaQueryListEvent): void {
  uiStore.setCoarseTouchDevice(ev.matches);
}

onMounted(() => {
  syncViewportDimensions();
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    coarsePointerMediaQuery = window.matchMedia('(pointer: coarse) and (hover: none)');
    uiStore.setCoarseTouchDevice(coarsePointerMediaQuery.matches);
    coarsePointerMediaQuery.addEventListener?.('change', handleCoarsePointerChange);
  }
  window.addEventListener('resize', syncViewportDimensions, { passive: true });
  window.addEventListener('orientationchange', syncViewportDimensions, { passive: true });
  window.visualViewport?.addEventListener('resize', syncViewportDimensions, { passive: true });
});

onBeforeUnmount(() => {
  coarsePointerMediaQuery?.removeEventListener?.('change', handleCoarsePointerChange);
  coarsePointerMediaQuery = null;
  window.removeEventListener('resize', syncViewportDimensions);
  window.removeEventListener('orientationchange', syncViewportDimensions);
  window.visualViewport?.removeEventListener('resize', syncViewportDimensions);
});

function go(to: string | { path: string; query?: Record<string, string> }): void {
  const targetPath = typeof to === 'string' ? to : to.path;
  const targetTab = typeof to !== 'string' ? to.query?.tab : undefined;
  const hasQuery = typeof to !== 'string' && Boolean(to.query && Object.keys(to.query).length > 0);
  if (!hasQuery && targetPath === route.path) return;
  if (
    hasQuery &&
    targetPath === route.path &&
    targetTab &&
    route.query.tab === targetTab &&
    !route.query.courseId
  ) {
    mainScrollRef.value?.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  uiStore.setRouteTransitionMode('tab-fade');
  void router.push(to);
}

function navigateDesktopPrimary(item: { id: string; path: string }): void {
  uiStore.markHomeWelcomed();
  if (item.id === 'library') {
    go({ path: '/', query: { tab: 'repertoire' } });
  } else {
    go(item.path);
  }
}

function handleBrandLogoClick(): void {
  if (uiStore.recordLogoTap()) {
    return;
  }
  if (uiStore.isWebStudioLayout) {
    if (route.path === '/' && homeDisplayMode.value === 'featured') {
      mainScrollRef.value?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    go({ path: '/', query: { tab: 'featured' } });
    return;
  }
  go('/');
}

watch(
  () => route.path,
  (newPath) => {
    if (newPath !== '/practice' && uiStore.musicStandExpanded) {
      uiStore.setMusicStandExpanded(false);
    }
    if (uiStore.routeTransitionMode !== 'page-turn' && mainScrollRef.value) {
      mainScrollRef.value.scrollTop = 0;
    }
  }
);

watch(
  () => uiStore.scrollResetSeq,
  () => {
    if (mainScrollRef.value) {
      mainScrollRef.value.scrollTop = 0;
    }
  }
);
</script>

<template>
  <!-- 外层柔和声学环境渐变 -->
  <div
    class="min-h-[100dvh] w-full flex items-center justify-center overflow-hidden"
    style="
      background: linear-gradient(
        145deg,
        var(--bg-outer-from) 0%,
        var(--bg-outer-via) 52%,
        var(--bg-outer-to) 100%
      );
    "
  >
    <!-- 核心自适应外壳：手机竖屏/自然横屏/iPad 平板全幅原生铺满，>=1024px 杂志风无侧栏居中工作室 -->
    <div
      class="relative flex flex-col overflow-hidden"
      :class="[
        isStandExpanded
          ? isSimulatedLandscape
            ? 'rounded-none'
            : 'w-screen h-[100dvh] rounded-none'
          : 'w-full max-w-none h-[100dvh] rounded-none transition-all duration-300',
        uiStore.isWebStudioLayout && !isStandExpanded ? 'editorial-grid-canvas' : '',
      ]"
      :style="shellInlineStyle"
    >
      <!-- 全端统一浮层宿主：手机下贴壳全屏，桌面下覆盖整个声学工作室视口 -->
      <div
        id="phone-overlay-host"
        class="pointer-events-none absolute inset-0 z-50 overflow-hidden"
      />

      <!-- 全站工作区容器：手机横屏渲染贴左 56px 竖向图标轨；其余视口纵向布局（专注全屏时隐藏） -->
      <div
        class="relative flex-1 min-w-0 min-h-0 flex h-full"
        :class="isMobileLandscapeRail ? 'flex-row' : 'flex-col'"
      >
        <!-- 手机自然横屏（宽>高 且 高<480px）贴左 56px 竖向图标导航轨 -->
        <aside
          v-if="isMobileLandscapeRail"
          data-testid="mobile-landscape-rail"
          class="shrink-0 z-30 border-r backdrop-blur-md flex flex-col items-center justify-between py-1.5 select-none"
          :style="{
            width: 'calc(56px + env(safe-area-inset-left, 0px))',
            paddingLeft: 'env(safe-area-inset-left, 0px)',
            backgroundColor: 'var(--bg-header)',
            borderColor: 'var(--rule-editorial)',
          }"
        >
          <button
            type="button"
            data-testid="landscape-rail-drawer-btn"
            class="relative w-11 h-11 rounded-2xl flex items-center justify-center press-feedback text-[var(--text-main)] focus-ring"
            :aria-label="msg.drawer.openMenuAria"
            :title="msg.drawer.openMenuAria"
            @click="uiStore.setSideDrawerOpen(true)"
          >
            <span class="flex flex-col items-start gap-[4px]">
              <span class="w-[17px] h-[2px] rounded-full bg-current" />
              <span class="w-[12px] h-[2px] rounded-full bg-current" />
              <span class="w-[15px] h-[2px] rounded-full bg-current" />
            </span>
            <span
              v-if="deviceStore.hasAnyPianoConnected"
              class="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-header)]"
              aria-hidden="true"
            />
          </button>

          <nav
            class="flex flex-col items-center gap-1"
            :aria-label="msg.nav.primaryNavAria"
          >
            <button
              v-for="(item, idx) in navItems"
              :key="`rail-${item.path}`"
              type="button"
              :aria-current="activeTabIndex === idx ? 'page' : undefined"
              :aria-label="item.fullLabel"
              :title="item.fullLabel"
              class="w-11 h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors press-feedback focus-ring"
              :style="
                activeTabIndex === idx
                  ? {
                      backgroundColor: 'var(--brand-soft)',
                      color: 'var(--brand-ink)',
                    }
                  : {
                      color: 'var(--text-muted)',
                    }
              "
              @click="go(item.path)"
            >
              <component :is="item.icon" class="w-[18px] h-[18px] shrink-0" />
              <span class="text-[10px] font-semibold leading-none">{{ item.label }}</span>
            </button>
          </nav>

          <button
            type="button"
            data-testid="landscape-rail-logo-btn"
            class="w-11 h-11 rounded-xl flex items-center justify-center press-feedback focus-ring"
            :aria-label="APP_CONFIG.name"
            :title="APP_CONFIG.name"
            @click="handleBrandLogoClick"
          >
            <BrandMark size="sm" />
          </button>
        </aside>

        <div class="relative flex-1 min-w-0 min-h-0 flex flex-col h-full">
        <!-- A. 平板与桌面全站统一 54px 出版级细线顶栏 -->
        <header
          v-if="!isStandExpanded && uiStore.isWebStudioLayout"
          data-testid="web-studio-subroute-header"
          class="flex shrink-0 h-[3.375rem] z-30 items-center justify-between px-4 lg:px-6 border-b backdrop-blur-md select-none shadow-none"
          :style="{
            backgroundColor: 'var(--bg-editorial-header)',
            borderColor: 'var(--rule-editorial)',
          }"
        >
          <!-- 左侧 Orange Music 返回品牌扉页（仅二级深页展示 ← 返回图标；1.1s 内三连击召唤五线谱火柴人彩蛋） -->
          <button
            type="button"
            data-testid="desktop-sub-logo-btn"
            class="inline-flex items-center gap-2 text-[1rem] font-display font-bold tracking-tight text-[var(--text-main)] hover:opacity-80 press-feedback rounded-xl px-1 py-1 shrink-0 focus-ring"
            @click="handleBrandLogoClick"
          >
            <ArrowLeft
              v-if="isSecondaryDeepRoute"
              class="w-4 h-4 text-[var(--brand-ink)]"
            />
            <BrandMark size="sm" />
            <span>{{ APP_CONFIG.name }}</span>
          </button>

          <!-- 中间唯一 4 入口文字轻切换（曲馆 · 练琴 · 琴房 · 档案，与手机底栏共用 PRIMARY_NAV_ROUTES） -->
          <nav class="flex items-center gap-0.5 lg:gap-1" :aria-label="msg.nav.primaryNavAria">
            <template v-for="(item, idx) in navItems" :key="`top-${item.path}`">
              <span v-if="idx > 0" class="text-[var(--text-muted)] opacity-35 px-1 lg:px-1.5 select-none">·</span>
              <button
                type="button"
                :data-nav-target="item.id === 'library' ? '/?tab=repertoire' : item.path"
                :aria-current="desktopActiveNavIndex === idx ? 'page' : undefined"
                class="relative px-2.5 lg:px-3.5 py-1.5 rounded-xl font-sans text-[0.95rem] whitespace-nowrap transition-colors press-feedback focus-ring"
                :class="desktopActiveNavIndex === idx ? 'font-semibold' : 'font-medium'"
                :style="
                  desktopActiveNavIndex === idx
                    ? { color: 'var(--text-main)' }
                    : { color: 'var(--text-muted)' }
                "
                @click="navigateDesktopPrimary(item)"
              >
                <span>{{ item.label }}</span>
                <span
                  v-if="desktopActiveNavIndex === idx"
                  aria-hidden="true"
                  class="absolute left-2.5 right-2.5 lg:left-3.5 lg:right-3.5 bottom-0.5 h-[2px] rounded-full bg-[var(--brand-line)]"
                />
              </button>
            </template>
          </nav>

          <!-- 右侧统一顺序：[设备连接胶囊] [中 | EN] [明暗切换] [设置] -->
          <div class="flex items-center gap-1.5 lg:gap-2 shrink-0">
            <button
              type="button"
              data-testid="subroute-device-pill"
              :data-active-source="deviceStore.activeSource"
              :title="deviceStore.activeSourceLabel"
              :aria-label="deviceStore.activeSourceLabel"
              class="h-9 px-2.5 lg:px-3.5 rounded-full flex items-center gap-1.5 lg:gap-2 font-sans text-[0.875rem] font-medium border transition-colors press-feedback focus-ring"
              :style="
                deviceStore.hasAnyPianoConnected
                  ? {
                      backgroundColor: 'var(--color-correct-bg)',
                      borderColor: 'transparent',
                      color: 'var(--color-correct)',
                    }
                  : {
                      backgroundColor: 'var(--surface-score-paper)',
                      borderColor: 'var(--rule-editorial)',
                      color: 'var(--text-body)',
                    }
              "
              @click="deviceStore.showConnectModal = true"
            >
              <component :is="activeDeviceIcon" class="w-4 h-4 shrink-0" />
              <span class="hidden lg:inline max-w-[10rem] truncate">{{ deviceStore.activeSourceLabel }}</span>
              <span
                v-if="deviceStore.hasAnyPianoConnected"
                class="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
              />
            </button>

            <div
              class="inline-flex items-center gap-1 lg:gap-1.5 font-sans text-[0.875rem] font-semibold mx-0.5"
              role="group"
              :aria-label="msg.nav.toggleLang"
            >
              <button
                type="button"
                data-testid="header-lang-zh-btn"
                class="relative px-1.5 py-1 rounded-lg transition-colors focus-ring"
                :class="locale === 'zh-CN' ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'"
                @click="switchLanguage('zh-CN')"
              >
                中
                <span
                  v-if="locale === 'zh-CN'"
                  aria-hidden="true"
                  class="absolute left-0.5 right-0.5 bottom-0 h-[2px] rounded-full bg-[var(--brand-line)]"
                />
              </button>
              <span class="text-[var(--text-muted)] opacity-35">|</span>
              <button
                type="button"
                data-testid="header-lang-en-btn"
                class="relative px-1.5 py-1 rounded-lg transition-colors focus-ring"
                :class="locale === 'en-US' ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'"
                @click="switchLanguage('en-US')"
              >
                EN
                <span
                  v-if="locale === 'en-US'"
                  aria-hidden="true"
                  class="absolute left-0.5 right-0.5 bottom-0 h-[2px] rounded-full bg-[var(--brand-line)]"
                />
              </button>
            </div>

            <button
              type="button"
              class="w-9 h-9 rounded-full border flex items-center justify-center press-feedback focus-ring"
              :style="{
                backgroundColor: 'var(--surface-score-paper)',
                borderColor: 'var(--rule-editorial)',
                color: 'var(--text-body)',
              }"
              :aria-label="msg.nav.toggleTheme"
              :title="msg.nav.toggleTheme"
              @click="toggleQuickTheme"
            >
              <Sun v-if="themeStore.isDark" class="w-4 h-4" />
              <Moon v-else class="w-4 h-4" />
            </button>

            <button
              type="button"
              class="w-9 h-9 rounded-full border flex items-center justify-center press-feedback focus-ring"
              :style="
                route.path.startsWith('/settings')
                  ? {
                      backgroundColor: 'var(--brand-soft)',
                      borderColor: 'transparent',
                      color: 'var(--brand-ink)',
                    }
                  : {
                      backgroundColor: 'var(--surface-score-paper)',
                      borderColor: 'var(--rule-editorial)',
                      color: 'var(--text-body)',
                    }
              "
              :aria-label="msg.nav.settings"
              :title="msg.nav.settings"
              @click="go('/settings')"
            >
              <Settings class="w-4 h-4" />
            </button>
          </div>
        </header>

        <!-- B. 手机竖屏极简顶栏（仅 <768px 手机竖屏显示；手机横屏改走左侧 56px 图标轨） -->
        <header
          v-if="!isStandExpanded && !uiStore.isWebStudioLayout && !uiStore.isCompactLandscape"
          data-testid="mobile-minimal-header"
          class="shrink-0 z-30 flex items-center justify-between px-3.5 border-b backdrop-blur-md select-none"
          :style="{
            backgroundColor: 'var(--bg-header)',
            borderColor: 'var(--border-card)',
            paddingTop: 'env(safe-area-inset-top, 0px)',
            minHeight: 'calc(54px + env(safe-area-inset-top, 0px))',
          }"
        >
          <button
            type="button"
            class="relative w-10 h-10 -ml-1 rounded-2xl flex items-center justify-center press-feedback text-[var(--text-main)] focus-ring"
            :aria-label="msg.drawer.openMenuAria"
            :title="msg.drawer.openMenuAria"
            @click="uiStore.setSideDrawerOpen(true)"
          >
            <span class="flex flex-col items-start gap-[4.5px]">
              <span class="w-[18px] h-[2px] rounded-full bg-current" />
              <span class="w-[13px] h-[2px] rounded-full bg-current" />
              <span class="w-[16px] h-[2px] rounded-full bg-current" />
            </span>
            <span
              v-if="deviceStore.hasAnyPianoConnected"
              class="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-header)]"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            data-testid="mobile-top-logo-btn"
            class="flex items-center gap-2.5 min-h-[40px] rounded-xl px-1 text-right press-feedback min-w-0 focus-ring"
            @click="handleBrandLogoClick"
          >
            <span class="text-[15px] font-display font-bold tracking-tight text-[var(--text-main)] truncate">
              {{ APP_CONFIG.name }}
            </span>
            <BrandMark size="md" />
          </button>
        </header>

        <!-- 主内容滚动视图 -->
        <main
          ref="mainScrollRef"
          class="relative flex-1 min-h-0 overflow-x-hidden scroll-contain hairline-scroll"
          :class="isFixedStageRoute ? 'flex flex-col overflow-hidden' : 'overflow-y-auto'"
        >
          <slot />
        </main>

        <!-- C. 手机竖屏底部原生感 4-Tab 弹性发光胶囊导航栏（手机横屏与平板及以上隐藏） -->
        <nav
          v-if="!isStandExpanded && !uiStore.isWebStudioLayout && !uiStore.isCompactLandscape"
          data-testid="mobile-bottom-tabbar"
          :aria-label="msg.nav.primaryNavAria"
          class="shrink-0 z-30 border-t backdrop-blur-md select-none"
          :style="{
            backgroundColor: 'var(--bg-tabbar)',
            borderColor: 'var(--border-card)',
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          }"
        >
          <div class="relative grid grid-cols-4 px-2 py-1.5">
            <!-- 居中微光弹性滑动胶囊 -->
            <div
              v-if="activeTabIndex >= 0"
              aria-hidden="true"
              class="pointer-events-none absolute top-1.5 left-2 flex justify-center transition-transform"
              :style="{
                width: 'calc((100% - 16px) / 4)',
                transform: `translateX(${activeTabIndex * 100}%)`,
                transitionDuration: '230ms',
                transitionTimingFunction: 'cubic-bezier(0.28, 1.15, 0.42, 1)',
              }"
            >
              <div
                class="w-[54px] h-[30px] rounded-full"
                style="
                  background: linear-gradient(135deg, rgba(224, 90, 23, 0.18) 0%, rgba(194, 65, 12, 0.11) 100%);
                  box-shadow: inset 0 1px 0 rgba(255, 214, 170, 0.35), 0 4px 12px -4px rgba(194, 65, 12, 0.24);
                "
              />
            </div>

            <button
              v-for="(item, idx) in navItems"
              :key="item.path"
              type="button"
              :aria-current="activeTabIndex === idx ? 'page' : undefined"
              class="relative z-10 min-h-[46px] flex flex-col items-center justify-center gap-1 rounded-2xl text-[12px] font-semibold transition-colors press-feedback focus-ring"
              :style="{
                color:
                  activeTabIndex === idx
                    ? 'var(--brand-ink)'
                    : 'var(--text-muted)',
              }"
              @click="go(item.path)"
            >
              <span
                class="h-[26px] flex items-center justify-center transition-transform"
                :style="{
                  transform: activeTabIndex === idx ? 'translateY(-1px) scale(1.12)' : 'translateY(0) scale(1)',
                  transitionDuration: '350ms',
                  transitionTimingFunction: 'cubic-bezier(0.34, 1.48, 0.52, 1)',
                }"
              >
                <component
                  :is="item.icon"
                  class="w-[18px] h-[18px]"
                />
              </span>
              <span class="leading-none">{{ item.label }}</span>
            </button>
          </div>
        </nav>

        </div>
        <AppToast />
        <SideMenuDrawer />
      </div>
    </div>
  </div>
</template>

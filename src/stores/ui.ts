import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { APP_CONFIG } from '../config/app';
import { createMultiTapTrigger } from '../components/ui/easter-egg-trigger';
import {
  hasWelcomedHomeStorage,
  markWelcomedHomeStorage,
} from '../data/editorial-home';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';
export type RouteTransitionMode = 'tab-fade' | 'page-turn';
export type ScoreNotationMode = 'staff' | 'jianpu' | 'waterfall';
export type JianpuKeyMode = 'fixed' | 'movable';

const NOTATION_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}notation_prefs_v1`;
const PRACTICE_PREFS_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}practice_prefs_v1`;
const LEGACY_NOTATION_KEY = 'orange_music_notation_prefs_v1';
const LEGACY_PRACTICE_PREFS_KEY = 'orange_music_practice_prefs_v1';

interface PracticeDisplayPrefs {
  idleHintEnabled: boolean;
  showBlackKeyLabels: boolean;
  hideVirtualKeyboard: boolean;
}

function readNotationPrefs(): { notation: ScoreNotationMode; jianpuKey: JianpuKeyMode } {
  try {
    if (typeof localStorage === 'undefined') {
      return { notation: 'staff', jianpuKey: 'fixed' };
    }
    const raw =
      localStorage.getItem(NOTATION_STORAGE_KEY) ??
      (NOTATION_STORAGE_KEY !== LEGACY_NOTATION_KEY
        ? localStorage.getItem(LEGACY_NOTATION_KEY)
        : null);
    if (!raw) return { notation: 'staff', jianpuKey: 'fixed' };
    const parsed = JSON.parse(raw) as Partial<{ notation: string; jianpuKey: string }>;
    const notation: ScoreNotationMode =
      parsed.notation === 'jianpu'
        ? 'jianpu'
        : parsed.notation === 'waterfall'
          ? 'waterfall'
          : 'staff';
    return {
      notation,
      jianpuKey: parsed.jianpuKey === 'movable' ? 'movable' : 'fixed',
    };
  } catch {
    return { notation: 'staff', jianpuKey: 'fixed' };
  }
}

function readPracticeDisplayPrefs(): PracticeDisplayPrefs {
  try {
    if (typeof localStorage === 'undefined') {
      return {
        idleHintEnabled: true,
        showBlackKeyLabels: true,
        hideVirtualKeyboard: false,
      };
    }
    const raw =
      localStorage.getItem(PRACTICE_PREFS_STORAGE_KEY) ??
      (PRACTICE_PREFS_STORAGE_KEY !== LEGACY_PRACTICE_PREFS_KEY
        ? localStorage.getItem(LEGACY_PRACTICE_PREFS_KEY)
        : null);
    if (!raw) {
      return {
        idleHintEnabled: true,
        showBlackKeyLabels: true,
        hideVirtualKeyboard: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PracticeDisplayPrefs>;
    return {
      idleHintEnabled: parsed.idleHintEnabled !== false,
      showBlackKeyLabels: parsed.showBlackKeyLabels !== false,
      hideVirtualKeyboard: Boolean(parsed.hideVirtualKeyboard),
    };
  } catch {
    return {
      idleHintEnabled: true,
      showBlackKeyLabels: true,
      hideVirtualKeyboard: false,
    };
  }
}

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export function detectCoarseTouchDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  // 仅当主指针为粗略触控（无精准鼠标悬停）时判定为触屏设备；
  // 避免带触控屏的 Windows 笔记本（主指针为 fine 鼠标）被误判！
  return window.matchMedia('(pointer: coarse) and (hover: none)').matches;
}

export const useUiStore = defineStore('ui', () => {
  /** 是否在练琴台激活了「展开大谱架」全屏模式 */
  const musicStandExpanded = ref(false);
  /** 左侧全功能滑出抽屉开关状态 */
  const sideDrawerOpen = ref(false);
  /** 路由切换动画模式：底栏切换为轻淡入，左侧抽屉跳转为翻页推进 */
  const routeTransitionMode = ref<RouteTransitionMode>('tab-fade');
  /** page-turn 动画完成后的主滚动区归零信号（避免离场旧页同步闪跳回顶） */
  const scrollResetSeq = ref(0);
  const currentToast = ref<ToastItem | null>(null);
  /** PWA 离线资源已就绪（静默记录于设置页状态徽章，不在首屏弹 Toast 抢镜） */
  const offlineReady = ref(false);
  /** PWA 检测到新版本可供手动刷新（绝不在练琴/录音中途静默强刷） */
  const pwaUpdateAvailable = ref(false);
  let pwaUpdateAction: (() => void | Promise<void>) | null = null;
  /** 首屏冷启动五线谱火柴人全屏开屏状态（仅初始化期间展示一次） */
  const bootSplashVisible = ref(true);
  /** 隐藏 Logo 三连击召唤「五线谱奔跑火柴人」全屏彩蛋开关 */
  const runnerEasterEggVisible = ref(false);
  /** 彩蛋触发序号（重复触发时重置进度条与计时器） */
  const runnerEasterEggSeq = ref(0);
  const runnerEasterEggDurationMs = ref(2400);
  /** 是否已完成首次品牌扉页访问（回访 `/` 直达曲馆谱桌） */
  const welcomedHome = ref<boolean>(hasWelcomedHomeStorage());

  const initialPrefs = readNotationPrefs();
  /** 练琴谱面模式：五线谱 | 双手简谱（localStorage 持久化） */
  const scoreNotationMode = ref<ScoreNotationMode>(initialPrefs.notation);
  /** 简谱调式：固定调 (1=C) | 首调 (按曲谱调号)（localStorage 持久化） */
  const jianpuKeyMode = ref<JianpuKeyMode>(initialPrefs.jianpuKey);

  const initialPracticeDisplay = readPracticeDisplayPrefs();
  /** 练习模式 2 秒未弹自动柔和脉冲提示开关（测评模式严格禁用） */
  const idleHintEnabled = ref<boolean>(initialPracticeDisplay.idleHintEnabled);
  /** 黑键音名标注开关（C# / D# / F# / G# / A#） */
  const showBlackKeyLabels = ref<boolean>(initialPracticeDisplay.showBlackKeyLabels);
  /** 虚拟键盘一键隐藏/展开（适合外接真钢琴扩大看谱视野） */
  const hideVirtualKeyboard = ref<boolean>(initialPracticeDisplay.hideVirtualKeyboard);

  function persistNotationPrefs(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(
        NOTATION_STORAGE_KEY,
        JSON.stringify({
          notation: scoreNotationMode.value,
          jianpuKey: jianpuKeyMode.value,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }

  function persistPracticeDisplayPrefs(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(
        PRACTICE_PREFS_STORAGE_KEY,
        JSON.stringify({
          idleHintEnabled: idleHintEnabled.value,
          showBlackKeyLabels: showBlackKeyLabels.value,
          hideVirtualKeyboard: hideVirtualKeyboard.value,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }

  function setScoreNotationMode(mode: ScoreNotationMode): void {
    scoreNotationMode.value = mode;
    persistNotationPrefs();
  }

  function setJianpuKeyMode(mode: JianpuKeyMode): void {
    jianpuKeyMode.value = mode;
    persistNotationPrefs();
  }

  function setIdleHintEnabled(enabled: boolean): void {
    idleHintEnabled.value = enabled;
    persistPracticeDisplayPrefs();
  }

  function setShowBlackKeyLabels(enabled: boolean): void {
    showBlackKeyLabels.value = enabled;
    persistPracticeDisplayPrefs();
  }

  function setHideVirtualKeyboard(hidden: boolean): void {
    hideVirtualKeyboard.value = hidden;
    persistPracticeDisplayPrefs();
  }

  const viewportWidth = ref(
    typeof window !== 'undefined' ? window.innerWidth : 390
  );
  const viewportHeight = ref(
    typeof window !== 'undefined' ? window.innerHeight : 844
  );
  /** CSS 90° 旋转大谱架专用的 visualViewport 可见宽高（与壳层断点分离，避免软键盘弹起引发断点坍塌） */
  const standViewportWidth = ref(
    typeof window !== 'undefined' ? window.innerWidth : 390
  );
  const standViewportHeight = ref(
    typeof window !== 'undefined' ? window.innerHeight : 844
  );
  /** 原生粗略触屏指针感知（如 iPad / 安卓平板全屏浏览器，排除带鼠标的触屏笔记本） */
  const isCoarseTouchDevice = ref<boolean>(detectCoarseTouchDevice());

  const isMobilePortrait = computed(
    () => viewportWidth.value < 768 && viewportHeight.value > viewportWidth.value
  );

  /** 手机物理自然横屏（如 844×390 / 667×375）：宽大于高且可视高度 < 480px（避免误把 960×560 横屏平板或软键盘压扁视口判为手机横屏） */
  const isCompactLandscape = computed(
    () => viewportWidth.value > viewportHeight.value && viewportHeight.value < 480
  );

  const isTabletLayout = computed(
    () => viewportWidth.value >= 768 && viewportWidth.value < 1024 && !isCompactLandscape.value
  );

  const isDesktopLayout = computed(
    () => viewportWidth.value >= 1024 && !isCompactLandscape.value
  );

  /** 平板（768–1023px 非手机自然横屏）与桌面（>=1024px）统一启用「网页工作室版」 */
  const isWebStudioLayout = computed(
    () => isTabletLayout.value || isDesktopLayout.value
  );

  /** 手机竖屏（含竖屏锁）展开大谱架时自动启用 CSS 90° 强制横屏；桌面与横屏平板绝不旋转 */
  const isStandSimulatedLandscape = computed(
    () => musicStandExpanded.value && isMobilePortrait.value
  );

  const isCompactStandViewport = computed(() => !isWebStudioLayout.value);

  /** 是否优先呈现手指友好 37 键默认键盘（平板、触屏大平板或手机） */
  const preferTouchFriendlyKeyboard = computed(
    () => isTabletLayout.value || isCoarseTouchDevice.value || !isDesktopLayout.value
  );

  let toastTimer: number | null = null;
  let toastSeq = 0;
  let easterEggTimer: number | null = null;
  const logoTapTrigger = createMultiTapTrigger({ requiredTaps: 3, windowMs: 1100 });

  function setOfflineReady(ready: boolean): void {
    offlineReady.value = ready;
  }

  function setPwaUpdateAvailable(available: boolean): void {
    pwaUpdateAvailable.value = available;
  }

  function registerPwaUpdateAction(fn: (() => void | Promise<void>) | null): void {
    pwaUpdateAction = fn;
  }

  async function applyPwaUpdate(): Promise<void> {
    if (!pwaUpdateAction) return;
    const action = pwaUpdateAction;
    pwaUpdateAvailable.value = false;
    await action();
  }

  function setBootSplashVisible(visible: boolean): void {
    bootSplashVisible.value = visible;
  }

  function markHomeWelcomed(): void {
    welcomedHome.value = true;
    markWelcomedHomeStorage();
  }

  function recordLogoTap(nowMs?: number): boolean {
    if (logoTapTrigger.recordTap(nowMs)) {
      triggerRunnerEasterEgg();
      return true;
    }
    return false;
  }

  function triggerRunnerEasterEgg(durationMs = 2400): void {
    const safeDuration = Math.max(400, Math.round(durationMs));
    if (easterEggTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(easterEggTimer);
      easterEggTimer = null;
    }
    runnerEasterEggDurationMs.value = safeDuration;
    runnerEasterEggSeq.value += 1;
    runnerEasterEggVisible.value = true;
    if (typeof window !== 'undefined') {
      easterEggTimer = window.setTimeout(() => {
        runnerEasterEggVisible.value = false;
        easterEggTimer = null;
      }, safeDuration);
    }
  }

  function dismissRunnerEasterEgg(): void {
    if (easterEggTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(easterEggTimer);
      easterEggTimer = null;
    }
    runnerEasterEggVisible.value = false;
  }

  function setViewportSize(width: number, height: number): void {
    viewportWidth.value = width;
    viewportHeight.value = height;
  }

  function setStandViewportSize(width: number, height: number): void {
    standViewportWidth.value = width;
    standViewportHeight.value = height;
  }

  function setCoarseTouchDevice(val: boolean): void {
    isCoarseTouchDevice.value = val;
  }

  function setRouteTransitionMode(mode: RouteTransitionMode): void {
    routeTransitionMode.value = mode;
  }

  function requestMainScrollReset(): void {
    scrollResetSeq.value += 1;
  }

  function setMusicStandExpanded(expanded: boolean): void {
    musicStandExpanded.value = expanded;
    if (typeof window !== 'undefined') {
      const orientation = (
        window.screen as unknown as {
          orientation?: { lock?: (o: string) => Promise<void>; unlock?: () => void };
        }
      )?.orientation;
      if (expanded) {
        if (orientation?.lock) {
          void Promise.resolve(orientation.lock('landscape')).catch(() => {
            // Safari / 竖屏锁不支持时静默退化为 CSS 90° 旋转容器
          });
        }
      } else if (orientation?.unlock) {
        try {
          orientation.unlock();
        } catch {
          // ignore unsupported unlock
        }
      }
    }
  }

  function toggleMusicStandExpanded(): void {
    setMusicStandExpanded(!musicStandExpanded.value);
  }

  function setSideDrawerOpen(open: boolean): void {
    sideDrawerOpen.value = open;
  }

  function toggleSideDrawer(): void {
    sideDrawerOpen.value = !sideDrawerOpen.value;
  }

  function showToast(message: string, tone: ToastTone = 'info', durationMs = 2400): void {
    if (toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(toastTimer);
    }
    toastSeq += 1;
    currentToast.value = { id: toastSeq, message, tone };
    if (typeof window !== 'undefined') {
      toastTimer = window.setTimeout(() => {
        currentToast.value = null;
        toastTimer = null;
      }, durationMs);
    }
  }

  function dismissToast(): void {
    if (toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    currentToast.value = null;
  }

  return {
    musicStandExpanded,
    sideDrawerOpen,
    routeTransitionMode,
    scrollResetSeq,
    scoreNotationMode,
    jianpuKeyMode,
    idleHintEnabled,
    showBlackKeyLabels,
    hideVirtualKeyboard,
    currentToast,
    offlineReady,
    pwaUpdateAvailable,
    bootSplashVisible,
    welcomedHome,
    runnerEasterEggVisible,
    runnerEasterEggSeq,
    runnerEasterEggDurationMs,
    viewportWidth,
    viewportHeight,
    standViewportWidth,
    standViewportHeight,
    isCoarseTouchDevice,
    isMobilePortrait,
    isCompactLandscape,
    isTabletLayout,
    isDesktopLayout,
    isWebStudioLayout,
    isStandSimulatedLandscape,
    isCompactStandViewport,
    preferTouchFriendlyKeyboard,
    setOfflineReady,
    setPwaUpdateAvailable,
    registerPwaUpdateAction,
    applyPwaUpdate,
    setBootSplashVisible,
    markHomeWelcomed,
    recordLogoTap,
    triggerRunnerEasterEgg,
    dismissRunnerEasterEgg,
    setViewportSize,
    setStandViewportSize,
    setCoarseTouchDevice,
    setRouteTransitionMode,
    requestMainScrollReset,
    setScoreNotationMode,
    setJianpuKeyMode,
    setIdleHintEnabled,
    setShowBlackKeyLabels,
    setHideVirtualKeyboard,
    setMusicStandExpanded,
    toggleMusicStandExpanded,
    setSideDrawerOpen,
    toggleSideDrawer,
    showToast,
    dismissToast,
  };
});

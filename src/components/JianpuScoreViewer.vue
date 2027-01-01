<script setup lang="ts">
import {
  computed,
  ref,
  watch,
  onMounted,
  onActivated,
  onBeforeUnmount,
  nextTick,
} from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import {
  buildJianpuScore,
  type JianpuKeyMode,
  type JianpuMeasure,
} from '../engine/score/jianpu-converter';
import { computeScoreRenderWindow } from '../engine/score/score-window';
import type { NoteJudgment, ParsedScore } from '../engine/types';
import { useUiStore, type ScoreNotationMode } from '../stores/ui';
import { useMessages } from '../i18n';
import StaffRunnerLoader from './ui/StaffRunnerLoader.vue';

interface Props {
  score: ParsedScore | null;
  currentStepIndex: number;
  currentMeasureNumber: number;
  noteJudgments: Record<string, NoteJudgment>;
  judgmentVersion?: number;
  judgmentResetSeq?: number;
  notationMode?: ScoreNotationMode;
  jianpuKeyMode?: JianpuKeyMode;
  transposeSemitones?: number;
  idleHintText?: string;
  correctCount?: number;
  wrongCount?: number;
  loopEnabled?: boolean;
  loopStartMeasure?: number;
  loopEndMeasure?: number;
  zoom?: number;
  isExpanded?: boolean;
  isRotated?: boolean;
  loading?: boolean;
  canSeek?: boolean;
  practiceCompleted?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  judgmentVersion: 0,
  judgmentResetSeq: 0,
  notationMode: 'jianpu',
  jianpuKeyMode: 'fixed',
  transposeSemitones: 0,
  idleHintText: '',
  correctCount: 0,
  wrongCount: 0,
  loopEnabled: false,
  loopStartMeasure: 1,
  loopEndMeasure: 4,
  zoom: 1.0,
  isExpanded: false,
  isRotated: false,
  loading: false,
  canSeek: false,
  practiceCompleted: false,
});

const emit = defineEmits<{
  (e: 'seek-measure', measureNumber: number): void;
  (e: 'update:notationMode', mode: ScoreNotationMode): void;
  (e: 'update:jianpuKeyMode', mode: JianpuKeyMode): void;
}>();

const msg = useMessages();
const uiStore = useUiStore();
const scrollContainerRef = ref<HTMLElement | null>(null);
const hasMoreBelow = ref(false);
const hasMoreRight = ref(false);
const centerRegularVertically = ref(false);
const containerHeightPx = ref(0);
let resizeObserver: ResizeObserver | null = null;

// 手指滑谱拖拽与 1.8s 自动跟随缓停控制（与五线谱保持一致手感与 90° 旋转轴向）
let userTouching = false;
let mouseDragging = false;
let manualPauseUntil = 0;
let resumeFollowTimer: number | null = null;
let dragStartClientX = 0;
let dragStartClientY = 0;
let lastDragClientX = 0;
let lastDragClientY = 0;
let lastDragTime = 0;
let dragVelocity = 0;
let suppressNextClick = false;
let momentumRafId: number | null = null;
let scrollRafId: number | null = null;
let scrollTrailingTimer: number | null = null;
let lastAutoScrollMs = 0;

const JUDGMENT_COLOR: Record<NoteJudgment, string> = {
  pending: '#1C1917',
  correct: '#15803D',
  wrong: '#DC2626',
  missed: '#94A3B8',
};

const jianpuScore = computed(() => {
  if (!props.score) return null;
  return buildJianpuScore(props.score, props.jianpuKeyMode);
});

const renderWindow = computed(() => {
  const total = props.score?.totalMeasures ?? 1;
  // 超过 32 小节的曲目无论竖屏/大谱架均分窗渲染（每次至多 ~24 小节 DOM，保证 60fps 零卡顿）
  return computeScoreRenderWindow({
    totalMeasures: total,
    currentMeasure: props.currentMeasureNumber,
    isExpandedSingleLine: total > 32,
    loopEnabled: props.loopEnabled,
    loopStartMeasure: props.loopStartMeasure,
    loopEndMeasure: props.loopEndMeasure,
    longScoreThreshold: 32,
  });
});

const visibleMeasures = computed<JianpuMeasure[]>(() => {
  const data = jianpuScore.value;
  if (!data) return [];
  const win = renderWindow.value;
  if (!win.windowed) return data.measures;
  return data.measures.slice(Math.max(0, win.fromMeasure - 1), win.toMeasure);
});

const scaleStyle = computed(() => {
  const factor = Math.max(0.85, Math.min(1.25, props.zoom));
  const vw = uiStore.viewportWidth;
  const ch = containerHeightPx.value;
  const measureCount = visibleMeasures.value.length;

  let basePx =
    vw >= 1680
      ? 21
      : vw >= 1024
        ? 19
        : vw >= 768 && !uiStore.isCompactLandscape
          ? 17
          : 15;

  // 光学谱架宽屏纵向补偿：当真实容器高度充裕 (>= 380px) 时按屏幕宽度与小节数舒适放大简谱
  if (!props.isExpanded && ch >= 380 && vw >= 1024) {
    const heightBoost = Math.min(4, Math.floor((ch - 380) / 80));
    const desktopScaleBase = vw >= 1680 ? 23 : vw >= 1280 ? 21 : 19;
    const shortScoreBonus = measureCount > 0 && measureCount <= 12 ? 3 : measureCount <= 20 ? 1 : 0;
    basePx = Math.min(28, desktopScaleBase + heightBoost + shortScoreBonus);
  }

  // 常规多行视奏下，若容器可用高度较紧凑，温和收窄字号确保同时完整展示 ≥2 行简谱
  if (!props.isExpanded && ch > 0 && ch < 310) {
    const heightCap = ch < 230 ? 13 : ch < 270 ? 15 : 18;
    basePx = Math.min(basePx, heightCap);
  }
  return {
    fontSize: `${Math.round(basePx * factor)}px`,
  };
});

function resolveNoteColor(noteId: string): string {
  // 读取 judgmentVersion / judgmentResetSeq 建立轻量化版本号依赖，避免深层遍历 5000+ 键值
  void props.judgmentVersion;
  void props.judgmentResetSeq;
  const state = props.noteJudgments[noteId] ?? 'pending';
  return JUDGMENT_COLOR[state];
}

function isMeasureDimmed(measureNumber: number): boolean {
  return (
    props.loopEnabled &&
    (measureNumber < props.loopStartMeasure || measureNumber > props.loopEndMeasure)
  );
}

function isAutoScrollPaused(): boolean {
  return userTouching || mouseDragging || performance.now() < manualPauseUntil;
}

function scheduleManualScrollResumeCheck(): void {
  if (resumeFollowTimer !== null) {
    window.clearTimeout(resumeFollowTimer);
  }
  resumeFollowTimer = window.setTimeout(() => {
    resumeFollowTimer = null;
    if (!userTouching && !mouseDragging && performance.now() >= manualPauseUntil) {
      scrollActiveStepIntoView();
    }
  }, 1820);
}

function pauseAutoFollowTemporarily(): void {
  manualPauseUntil = performance.now() + 1800;
  scheduleManualScrollResumeCheck();
}

function scrollActiveStepIntoView(): void {
  if (isAutoScrollPaused()) return;
  if (scrollRafId !== null) return;

  const now = performance.now();
  const elapsed = now - lastAutoScrollMs;
  if (elapsed < 110) {
    if (scrollTrailingTimer === null) {
      scrollTrailingTimer = window.setTimeout(() => {
        scrollTrailingTimer = null;
        scrollActiveStepIntoView();
      }, Math.max(16, 110 - elapsed));
    }
    return;
  }

  scrollRafId = requestAnimationFrame(() => {
    scrollRafId = null;
    lastAutoScrollMs = performance.now();
    performScrollActiveStepIntoView();
  });
}

function performScrollActiveStepIntoView(): void {
  if (isAutoScrollPaused()) return;
  const container = scrollContainerRef.value;
  if (!container) return;
  const activeEl = container.querySelector<HTMLElement>('[data-active-step="true"]');
  if (!activeEl) return;

  const containerRect = container.getBoundingClientRect();
  const activeRect = activeEl.getBoundingClientRect();

  if (props.isExpanded) {
    const viewW = container.clientWidth;
    if (viewW <= 0) return;
    const relLeft = props.isRotated
      ? activeRect.top - containerRect.top
      : activeRect.left - containerRect.left;
    const lookaheadLeft = viewW * 0.2;
    const lookaheadRight = viewW * 0.54;
    if (relLeft < lookaheadLeft || relLeft > lookaheadRight) {
      const maxScroll = Math.max(0, container.scrollWidth - viewW);
      const desiredLeft = Math.max(
        0,
        Math.min(maxScroll, container.scrollLeft + relLeft - viewW * 0.34)
      );
      container.scrollTo({ left: desiredLeft, behavior: 'smooth' });
    }
    return;
  }

  if (containerRect.height <= 0) return;
  const rowAnchor =
    (activeEl.closest<HTMLElement>('[data-jianpu-measure]') ?? activeEl);
  const anchorRect = rowAnchor.getBoundingClientRect();
  const relTop = anchorRect.top - containerRect.top;
  // 弹上行、预读下行：活跃简谱行稳停顶部安全带（~14px），下一行完整露出在下半屏
  const upperBound = 4;
  const lowerBound = containerRect.height * 0.44;
  if (relTop < upperBound || relTop > lowerBound) {
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const desiredTop = Math.max(0, Math.min(maxScroll, container.scrollTop + relTop - 14));
    if (Math.abs(desiredTop - container.scrollTop) > 2) {
      container.scrollTo({ top: desiredTop, behavior: 'smooth' });
    }
  }
}

function scrollPage(direction: 'next' | 'prev'): void {
  const container = scrollContainerRef.value;
  if (!container) return;
  if (props.isExpanded) {
    const delta = container.clientWidth * 0.68 * (direction === 'next' ? 1 : -1);
    container.scrollBy({ left: delta, behavior: 'smooth' });
    return;
  }
  const delta = container.clientHeight * 0.72 * (direction === 'next' ? 1 : -1);
  container.scrollBy({ top: delta, behavior: 'smooth' });
}

defineExpose({ scrollPage });

function updateScrollHint(): void {
  const el = scrollContainerRef.value;
  if (!el) return;
  containerHeightPx.value = el.clientHeight;
  if (props.isExpanded) {
    hasMoreBelow.value = false;
    hasMoreRight.value = el.scrollWidth - el.scrollLeft - el.clientWidth > 14;
    centerRegularVertically.value = false;
  } else {
    hasMoreRight.value = false;
    hasMoreBelow.value = el.scrollHeight - el.scrollTop - el.clientHeight > 14;
    const wrap = el.querySelector<HTMLElement>('[data-testid="jianpu-measures-wrap"]');
    const contentH = wrap ? wrap.offsetHeight : el.scrollHeight;
    centerRegularVertically.value = contentH > 0 && contentH < el.clientHeight - 24;
  }
}

function stopMomentum(): void {
  if (momentumRafId !== null) {
    cancelAnimationFrame(momentumRafId);
    momentumRafId = null;
  }
}

function startMomentum(): void {
  stopMomentum();
  const container = scrollContainerRef.value;
  if (!container || Math.abs(dragVelocity) < 0.06) return;

  let prevTs = performance.now();
  const step = (now: number) => {
    const el = scrollContainerRef.value;
    if (!el || userTouching || mouseDragging) {
      momentumRafId = null;
      return;
    }
    const dt = Math.min(32, Math.max(4, now - prevTs));
    prevTs = now;

    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const nextLeft = el.scrollLeft + dragVelocity * dt;
    el.scrollLeft = Math.max(0, Math.min(maxScroll, nextLeft));
    dragVelocity *= Math.pow(0.92, dt / 16);

    if (
      Math.abs(dragVelocity) < 0.03 ||
      (nextLeft <= 0 && dragVelocity < 0) ||
      (nextLeft >= maxScroll && dragVelocity > 0)
    ) {
      momentumRafId = null;
      updateScrollHint();
      return;
    }
    momentumRafId = requestAnimationFrame(step);
  };
  momentumRafId = requestAnimationFrame(step);
}

function handleTouchStart(e: TouchEvent): void {
  if (!props.isExpanded || !props.isRotated || e.touches.length !== 1) return;
  stopMomentum();
  userTouching = true;
  pauseAutoFollowTemporarily();
  const t = e.touches[0];
  lastDragClientX = t.clientX;
  lastDragClientY = t.clientY;
  lastDragTime = performance.now();
  dragVelocity = 0;
}

function handleTouchMove(e: TouchEvent): void {
  if (!props.isExpanded || !props.isRotated || !userTouching || e.touches.length !== 1) return;
  const container = scrollContainerRef.value;
  if (!container) return;

  const t = e.touches[0];
  const now = performance.now();
  const dt = Math.max(8, now - lastDragTime);

  const deltaAlongStaff = t.clientY - lastDragClientY;

  if (e.cancelable) {
    e.preventDefault();
  }

  const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
  container.scrollLeft = Math.max(0, Math.min(maxScroll, container.scrollLeft - deltaAlongStaff));

  const instVel = -deltaAlongStaff / dt;
  dragVelocity = dragVelocity * 0.35 + instVel * 0.65;
  lastDragClientX = t.clientX;
  lastDragClientY = t.clientY;
  lastDragTime = now;
  pauseAutoFollowTemporarily();
  updateScrollHint();
}

function handleTouchEnd(): void {
  if (!props.isExpanded || !props.isRotated) return;
  userTouching = false;
  pauseAutoFollowTemporarily();
  startMomentum();
}

function handlePointerDown(e: PointerEvent): void {
  if (!props.isExpanded || e.pointerType !== 'mouse') return;
  stopMomentum();
  mouseDragging = true;
  suppressNextClick = false;
  dragStartClientX = e.clientX;
  dragStartClientY = e.clientY;
  lastDragClientX = e.clientX;
  lastDragClientY = e.clientY;
  lastDragTime = performance.now();
  dragVelocity = 0;
  pauseAutoFollowTemporarily();
}

function handlePointerMove(e: PointerEvent): void {
  if (!props.isExpanded || !mouseDragging || e.pointerType !== 'mouse') return;
  const container = scrollContainerRef.value;
  if (!container) return;
  if (
    Math.abs(e.clientX - dragStartClientX) > 6 ||
    Math.abs(e.clientY - dragStartClientY) > 6
  ) {
    suppressNextClick = true;
  }
  const now = performance.now();
  const dt = Math.max(8, now - lastDragTime);
  const delta = props.isRotated ? e.clientY - lastDragClientY : e.clientX - lastDragClientX;
  const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
  container.scrollLeft = Math.max(0, Math.min(maxScroll, container.scrollLeft - delta));
  dragVelocity = -delta / dt;
  lastDragClientX = e.clientX;
  lastDragClientY = e.clientY;
  lastDragTime = now;
  pauseAutoFollowTemporarily();
  updateScrollHint();
}

function handlePointerUp(): void {
  if (!mouseDragging) return;
  mouseDragging = false;
  if (suppressNextClick) {
    window.setTimeout(() => {
      suppressNextClick = false;
    }, 60);
  }
  pauseAutoFollowTemporarily();
  startMomentum();
}

function handleStepColumnClick(measureNumber: number): void {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  if (props.canSeek) {
    emit('seek-measure', measureNumber);
  }
}

function handleWheel(e: WheelEvent): void {
  if (!props.isExpanded) return;
  const container = scrollContainerRef.value;
  if (!container) return;
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(delta) > 0) {
    e.preventDefault();
    container.scrollLeft += delta;
    pauseAutoFollowTemporarily();
    updateScrollHint();
  }
}

watch(
  () => [props.currentStepIndex, props.currentMeasureNumber, props.isExpanded] as const,
  ([newStep, newMeasure], [prevStep]) => {
    void nextTick(() => {
      const container = scrollContainerRef.value;
      if (newStep === 0 && newMeasure === 1 && container) {
        manualPauseUntil = 0;
        lastAutoScrollMs = 0;
        container.scrollTop = 0;
        container.scrollLeft = 0;
        updateScrollHint();
        return;
      }
      if (Math.abs(newStep - prevStep) > 1) {
        lastAutoScrollMs = 0;
        performScrollActiveStepIntoView();
      } else {
        scrollActiveStepIntoView();
      }
      updateScrollHint();
    });
  }
);

watch(
  () => props.score?.id,
  () => {
    manualPauseUntil = 0;
    void nextTick(() => {
      const el = scrollContainerRef.value;
      if (el) {
        el.scrollTop = 0;
        el.scrollLeft = 0;
      }
      updateScrollHint();
    });
  }
);

onMounted(() => {
  void nextTick(() => {
    scrollActiveStepIntoView();
    updateScrollHint();
  });
  if (typeof ResizeObserver !== 'undefined' && scrollContainerRef.value) {
    resizeObserver = new ResizeObserver(() => {
      updateScrollHint();
    });
    resizeObserver.observe(scrollContainerRef.value);
  }
});

onActivated(() => {
  void nextTick(() => {
    scrollActiveStepIntoView();
    updateScrollHint();
  });
});

onBeforeUnmount(() => {
  stopMomentum();
  resizeObserver?.disconnect();
  resizeObserver = null;
  if (scrollRafId !== null) cancelAnimationFrame(scrollRafId);
  if (scrollTrailingTimer !== null) window.clearTimeout(scrollTrailingTimer);
  if (resumeFollowTimer !== null) window.clearTimeout(resumeFollowTimer);
});
</script>

<template>
  <div
    class="relative flex-1 min-h-0 flex flex-col overflow-hidden border rounded-xl"
    :style="{
      backgroundColor: 'var(--surface-score-paper)',
      borderColor: 'var(--rule-editorial)',
      color: '#1C1917',
    }"
  >
    <!-- 顶部极简纸感谱眉栏（平板/桌面随根字号紧凑释放曲谱纵向视野） -->
    <div
      class="flex items-center justify-between gap-1.5 border-b text-[12px] md:text-[0.8125rem] select-none shrink-0 flex-nowrap min-h-[42px] md:min-h-[2.35rem] px-2.5 py-1 md:py-0.5 lg:px-3.5"
      :style="{
        backgroundColor: 'var(--paper-header)',
        borderColor: 'var(--rule-editorial)',
      }"
    >
      <div class="flex items-center flex-nowrap gap-1 lg:gap-1.5 min-w-0 overflow-hidden">
        <span
          v-if="score"
          class="hidden lg:inline-flex px-2.5 py-1 rounded-md bg-stone-900/8 text-stone-800 font-medium tabular-nums shrink-0"
        >
          {{ score.timeSignature.beats }}/{{ score.timeSignature.beatType }}
        </span>
        <span
          v-if="score && score.targetBpm"
          data-testid="jianpu-tempo-badge"
          class="hidden sm:inline-flex px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-stone-900/8 text-stone-800 font-semibold tabular-nums shrink-0"
        >
          ♩={{ score.targetBpm }}
        </span>
        <button
          v-if="jianpuScore"
          type="button"
          class="min-h-[34px] px-2 py-0.5 lg:min-h-[32px] lg:px-2.5 lg:py-1 text-[12px] lg:text-[13px] rounded-md font-bold tabular-nums shrink-0 whitespace-nowrap inline-flex items-center transition-colors"
          :style="{ backgroundColor: 'var(--color-rh-bg)', color: 'var(--color-rh)' }"
          :title="msg.practice.jianpuKeyLabel"
          @click="emit('update:jianpuKeyMode', jianpuKeyMode === 'fixed' ? 'movable' : 'fixed')"
        >
          {{ jianpuScore.keyLabel }}
        </button>
        <span
          v-if="score"
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-stone-900/8 text-stone-900 font-semibold tabular-nums shrink-0 whitespace-nowrap"
        >
          {{ msg.practice.scoreMeasurePrefix }}{{ currentMeasureNumber }}{{ msg.practice.scoreMeasureSep }}{{ score.totalMeasures }}{{ msg.practice.scoreMeasureSuffix }}
        </span>
        <span
          v-if="loopEnabled"
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-[#FFEDD5] text-[#9A3412] font-semibold tabular-nums shrink-0"
        >
          M{{ loopStartMeasure }}-{{ loopEndMeasure }}
        </span>
        <span
          v-if="transposeSemitones !== 0"
          data-testid="score-transpose-badge"
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-[#FFEDD5] text-[#9A3412] font-bold tabular-nums shrink-0"
        >
          {{ msg.practice.transposeBadgePrefix }} {{ transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones }}
        </span>
        <span
          v-if="idleHintText"
          data-testid="score-idle-hint-pill"
          class="px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-[#C2410C] text-white font-bold tabular-nums shrink-0 shadow-xs"
        >
          {{ idleHintText }}
        </span>
        <div
          v-if="renderWindow.windowed"
          class="inline-flex items-center gap-0.5 rounded-md bg-stone-900/7 px-1 py-0.5 lg:px-1.5 lg:py-1 shrink-0"
        >
          <button
            v-if="canSeek && renderWindow.hasPrevWindow"
            type="button"
            class="min-w-[36px] min-h-[36px] lg:min-w-[32px] lg:min-h-[32px] inline-flex items-center justify-center rounded-md text-stone-700 hover:text-stone-950 font-semibold"
            :aria-label="msg.practice.prevWindowBtn"
            @click="emit('seek-measure', renderWindow.prevWindowTargetMeasure)"
          >
            <ChevronLeft class="w-4 h-4" />
          </button>
          <span class="text-[12px] lg:text-[13px] font-semibold text-stone-700 tabular-nums px-0.5">
            {{ msg.practice.windowRangePrefix }}{{ renderWindow.fromMeasure }}-{{ renderWindow.toMeasure }}
          </span>
          <button
            v-if="canSeek && renderWindow.hasNextWindow"
            type="button"
            class="min-w-[36px] min-h-[36px] lg:min-w-[32px] lg:min-h-[32px] inline-flex items-center justify-center rounded-md text-stone-700 hover:text-stone-950 font-semibold"
            :aria-label="msg.practice.nextWindowBtn"
            @click="emit('seek-measure', renderWindow.nextWindowTargetMeasure)"
          >
            <ChevronRight class="w-4 h-4" />
          </button>
        </div>
      </div>

      <div class="flex items-center gap-1 lg:gap-1.5 shrink-0 tabular-nums font-semibold">
        <!-- 五线谱 / 双手简谱 / 瀑布流 一键无缝切换胶囊 -->
        <div
          class="inline-flex flex-nowrap items-center rounded-md bg-stone-900/8 p-0.5 mr-0.5 shrink-0"
          role="group"
          :aria-label="msg.practice.notationLabel"
        >
          <button
            type="button"
            data-testid="notation-pill-staff"
            class="min-h-[34px] px-2.5 py-1 lg:min-h-[32px] lg:px-2.5 lg:py-1 rounded text-[12px] lg:text-[13px] font-semibold whitespace-nowrap inline-flex items-center justify-center transition-colors"
            :style="
              notationMode === 'staff'
                ? { backgroundColor: '#1C1917', color: '#FAF6EE' }
                : { color: '#57534E' }
            "
            @click="emit('update:notationMode', 'staff')"
          >
            {{ msg.practice.notationStaffShort }}
          </button>
          <button
            type="button"
            data-testid="notation-pill-jianpu"
            class="min-h-[34px] px-2.5 py-1 lg:min-h-[32px] lg:px-2.5 lg:py-1 rounded text-[12px] lg:text-[13px] font-semibold whitespace-nowrap inline-flex items-center justify-center transition-colors"
            :style="
              notationMode === 'jianpu'
                ? { backgroundColor: '#C2410C', color: '#FFFFFF' }
                : { color: '#57534E' }
            "
            @click="emit('update:notationMode', 'jianpu')"
          >
            {{ msg.practice.notationJianpuShort }}
          </button>
          <button
            type="button"
            data-testid="notation-pill-waterfall"
            class="min-h-[34px] px-2.5 py-1 lg:min-h-[32px] lg:px-2.5 lg:py-1 rounded text-[12px] lg:text-[13px] font-semibold whitespace-nowrap inline-flex items-center justify-center transition-colors"
            :style="
              notationMode === 'waterfall'
                ? { backgroundColor: '#C2410C', color: '#FFFFFF' }
                : { color: '#57534E' }
            "
            @click="emit('update:notationMode', 'waterfall')"
          >
            {{ msg.practice.notationWaterfallShort }}
          </button>
        </div>

        <span
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md transition-colors whitespace-nowrap"
          :class="[
            correctCount > 0
              ? 'inline-flex bg-[#DCFCE7] text-[#166534]'
              : 'hidden lg:inline-flex bg-stone-900/7 text-stone-700',
          ]"
        >
          {{ msg.practice.scoreHits }} {{ correctCount }}
        </span>
        <span
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md transition-colors whitespace-nowrap"
          :class="[
            wrongCount > 0
              ? 'inline-flex bg-[#FEE2E2] text-[#991B1B]'
              : 'hidden lg:inline-flex bg-stone-900/7 text-stone-700',
          ]"
        >
          {{ msg.practice.scoreErrors }} {{ wrongCount }}
        </span>
      </div>
    </div>

    <!-- 双手简谱画布承载区（支持竖屏多行折排、短曲垂直居中与横屏大谱架单行横向滑谱） -->
    <div
      ref="scrollContainerRef"
      class="score-paper-surface jianpu-scroll-host hairline-scroll scroll-contain relative flex-1 min-h-0"
      :class="
        isExpanded
          ? 'overflow-x-auto overflow-y-hidden px-3 py-1.5 flex items-center cursor-grab active:cursor-grabbing'
          : 'overflow-y-auto overflow-x-hidden px-2.5 sm:px-5 py-3 flex flex-col'
      "
      :style="isExpanded && isRotated ? { touchAction: 'none' } : undefined"
      @scroll="updateScrollHint"
      @touchstart="handleTouchStart"
      @touchmove="handleTouchMove"
      @touchend="handleTouchEnd"
      @touchcancel="handleTouchEnd"
      @pointerdown="handlePointerDown"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @pointercancel="handlePointerUp"
      @wheel="handleWheel"
    >
      <div
        v-if="loading"
        data-testid="jianpu-viewer-loading-overlay"
        class="absolute inset-0 z-10 flex items-center justify-center backdrop-blur-[2px]"
        style="background-color: color-mix(in srgb, var(--paper-bg) 90%, transparent)"
      >
        <StaffRunnerLoader size="sm" :label="msg.practice.scoreLoadingLabel" />
      </div>

      <div
        v-if="visibleMeasures.length > 0"
        data-testid="jianpu-measures-wrap"
        :class="
          isExpanded
            ? 'flex flex-nowrap items-stretch gap-1 lg:gap-2 min-w-max pr-10'
            : centerRegularVertically
              ? 'flex flex-wrap items-stretch gap-y-4 lg:gap-y-5 gap-x-2 lg:gap-x-3.5 my-auto'
              : 'flex flex-wrap items-stretch gap-y-4 lg:gap-y-5 gap-x-2 lg:gap-x-3.5'
        "
        :style="scaleStyle"
      >
        <div
          v-for="measure in visibleMeasures"
          :key="measure.measureNumber"
          data-jianpu-measure="true"
          class="relative flex items-stretch pr-2 lg:pr-3.5 transition-opacity"
          :class="[
            isExpanded ? 'shrink-0 py-1' : 'py-1 lg:py-1.5',
            score && measure.measureNumber === score.totalMeasures
              ? 'pr-3 lg:pr-4'
              : 'border-r border-stone-400/55',
            isMeasureDimmed(measure.measureNumber) ? 'opacity-35' : 'opacity-100',
          ]"
        >
          <!-- 小节左上角小节号与左右手轨标 R / L（使用语义令牌） -->
          <div class="flex flex-col justify-between items-center mr-1 lg:mr-2 py-0.5 select-none shrink-0 w-5 lg:w-6">
            <span class="text-[11px] lg:text-[12px] font-bold text-stone-700 tabular-nums leading-none">
              {{ measure.measureNumber }}
            </span>
            <span
              class="text-[10px] lg:text-[11.5px] font-bold px-1 rounded leading-tight"
              :style="{ backgroundColor: 'var(--color-rh-bg)', color: 'var(--color-rh)' }"
            >
              {{ msg.practice.jianpuRightHand }}
            </span>
            <span class="h-[1px]" />
            <span
              class="text-[10px] lg:text-[11.5px] font-bold px-1 rounded leading-tight"
              :style="{ backgroundColor: 'var(--color-lh-bg)', color: 'var(--color-lh)' }"
            >
              {{ msg.practice.jianpuLeftHand }}
            </span>
          </div>

          <!-- 拍位列纵向严格对齐：上行右手 R，下行左手 L -->
          <div class="flex items-stretch gap-1.5 lg:gap-2.5 xl:gap-3">
            <div
              v-for="(col, colIdx) in measure.columns"
              :key="`${measure.measureNumber}-${col.stepIndex}-${colIdx}`"
              :data-active-step="!practiceCompleted && col.stepIndex === currentStepIndex ? 'true' : undefined"
              class="flex flex-col justify-between items-center px-1 py-0.5 rounded-lg transition-colors min-w-[20px]"
              :class="
                !practiceCompleted && col.stepIndex === currentStepIndex
                  ? 'bg-[#C2410C]/14 ring-1 ring-[#C2410C]/45'
                  : ''
              "
              @click="handleStepColumnClick(measure.measureNumber)"
            >
              <!-- 上行：右手 -->
              <div class="flex flex-col items-center justify-end min-h-[28px] gap-0.5">
                <span
                  v-if="col.rightRest"
                  class="text-[12px] font-semibold text-stone-700 tabular-nums leading-none py-1"
                >
                  0
                </span>
                <div
                  v-for="rNote in col.rightNotes"
                  :key="rNote.noteId"
                  class="jianpu-note-cell inline-flex flex-col items-center leading-none"
                  :style="{ color: resolveNoteColor(rNote.noteId) }"
                >
                  <!-- 高音点 -->
                  <div class="h-[6px] flex items-end justify-center gap-[1.5px]">
                    <template v-if="rNote.pitch.octaveDots > 0">
                      <span
                        v-for="d in Math.min(3, rNote.pitch.octaveDots)"
                        :key="d"
                        class="w-[3px] h-[3px] rounded-full bg-current"
                      />
                    </template>
                  </div>
                  <!-- 音符主干：升降号 + 数字 + 附点 + 增时横线 -->
                  <div class="inline-flex items-baseline whitespace-nowrap">
                    <span
                      v-if="rNote.pitch.accidental"
                      class="text-[0.62em] font-bold -translate-y-[0.22em] mr-[0.5px]"
                    >
                      {{ rNote.pitch.accidental }}
                    </span>
                    <span class="font-bold tabular-nums text-[1em] leading-none">
                      {{ rNote.pitch.degree }}
                    </span>
                    <span
                      v-if="rNote.rhythm.dotted"
                      class="font-black text-[0.85em] ml-[1px] leading-none"
                    >
                      ·
                    </span>
                    <span
                      v-if="rNote.rhythm.dashes > 0"
                      class="ml-1 font-bold text-stone-600 tracking-[2px] text-[0.9em]"
                    >
                      {{ '-'.repeat(rNote.rhythm.dashes) }}
                    </span>
                  </div>
                  <!-- 减时线 -->
                  <div
                    v-if="rNote.rhythm.underlines > 0"
                    class="flex flex-col items-center gap-[1.5px] mt-[1.5px] w-full px-[1px]"
                  >
                    <span
                      v-for="u in rNote.rhythm.underlines"
                      :key="u"
                      class="w-full h-[1.5px] bg-current rounded-full"
                    />
                  </div>
                  <!-- 低音点 -->
                  <div class="h-[6px] flex items-start justify-center gap-[1.5px] mt-[1.5px]">
                    <template v-if="rNote.pitch.octaveDots < 0">
                      <span
                        v-for="d in Math.min(3, Math.abs(rNote.pitch.octaveDots))"
                        :key="d"
                        class="w-[3px] h-[3px] rounded-full bg-current"
                      />
                    </template>
                  </div>
                </div>
              </div>

              <!-- 中隔微线，视觉区分双手上下谱 -->
              <div class="w-full h-[1px] bg-stone-300/65 my-0.5" />

              <!-- 下行：左手 -->
              <div class="flex flex-col items-center justify-start min-h-[28px] gap-0.5">
                <span
                  v-if="col.leftRest"
                  class="text-[12px] font-semibold text-stone-700 tabular-nums leading-none py-1"
                >
                  0
                </span>
                <div
                  v-for="lNote in col.leftNotes"
                  :key="lNote.noteId"
                  class="jianpu-note-cell inline-flex flex-col items-center leading-none"
                  :style="{ color: resolveNoteColor(lNote.noteId) }"
                >
                  <!-- 高音点 -->
                  <div class="h-[6px] flex items-end justify-center gap-[1.5px]">
                    <template v-if="lNote.pitch.octaveDots > 0">
                      <span
                        v-for="d in Math.min(3, lNote.pitch.octaveDots)"
                        :key="d"
                        class="w-[3px] h-[3px] rounded-full bg-current"
                      />
                    </template>
                  </div>
                  <!-- 音符主干 -->
                  <div class="inline-flex items-baseline whitespace-nowrap">
                    <span
                      v-if="lNote.pitch.accidental"
                      class="text-[0.62em] font-bold -translate-y-[0.22em] mr-[0.5px]"
                    >
                      {{ lNote.pitch.accidental }}
                    </span>
                    <span class="font-bold tabular-nums text-[1em] leading-none">
                      {{ lNote.pitch.degree }}
                    </span>
                    <span
                      v-if="lNote.rhythm.dotted"
                      class="font-black text-[0.85em] ml-[1px] leading-none"
                    >
                      ·
                    </span>
                    <span
                      v-if="lNote.rhythm.dashes > 0"
                      class="ml-1 font-bold text-stone-600 tracking-[2px] text-[0.9em]"
                    >
                      {{ '-'.repeat(lNote.rhythm.dashes) }}
                    </span>
                  </div>
                  <!-- 减时线 -->
                  <div
                    v-if="lNote.rhythm.underlines > 0"
                    class="flex flex-col items-center gap-[1.5px] mt-[1.5px] w-full px-[1px]"
                  >
                    <span
                      v-for="u in lNote.rhythm.underlines"
                      :key="u"
                      class="w-full h-[1.5px] bg-current rounded-full"
                    />
                  </div>
                  <!-- 低音点 -->
                  <div class="h-[6px] flex items-start justify-center gap-[1.5px] mt-[1.5px]">
                    <template v-if="lNote.pitch.octaveDots < 0">
                      <span
                        v-for="d in Math.min(3, Math.abs(lNote.pitch.octaveDots))"
                        :key="d"
                        class="w-[3px] h-[3px] rounded-full bg-current"
                      />
                    </template>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 全曲末小节标准终止双纵线（细线 + 间距 + 粗线） -->
          <div
            v-if="score && measure.measureNumber === score.totalMeasures"
            data-testid="jianpu-final-double-barline"
            aria-hidden="true"
            class="pointer-events-none absolute right-0 top-1 bottom-1 flex items-stretch gap-[2.5px]"
          >
            <span class="w-[1px] bg-stone-600/80" />
            <span class="w-[3px] bg-stone-800/90 rounded-[0.5px]" />
          </div>
        </div>
      </div>
    </div>

    <!-- 竖屏态：底部暖白纸面渐隐遮罩 -->
    <div
      v-if="hasMoreBelow && !isExpanded"
      class="pointer-events-none absolute inset-x-0 bottom-0 h-8"
      style="background: linear-gradient(to top, var(--paper-bg) 18%, transparent 100%)"
    />

    <!-- 横屏大谱架态：右侧渐隐遮罩 -->
    <div
      v-if="hasMoreRight && isExpanded"
      class="pointer-events-none absolute inset-y-0 right-0 top-10 w-10"
      style="background: linear-gradient(to left, var(--paper-bg) 18%, transparent 100%)"
    />

    <!-- 长曲迷你小节定位进度条（>= 16 小节且练习模式下可拖跳小节） -->
    <div
      v-if="score && score.totalMeasures >= 16 && canSeek"
      class="flex items-center gap-2 border-t px-3 lg:px-3.5 shrink-0 select-none"
      :class="isExpanded ? 'h-7 md:h-[1.85rem]' : 'h-8 md:h-[2rem]'"
      :style="{
        backgroundColor: 'var(--paper-header)',
        borderColor: 'var(--rule-editorial)',
      }"
    >
      <span class="text-[12px] lg:text-[13px] font-semibold text-stone-700 tabular-nums shrink-0">
        M{{ currentMeasureNumber }}/{{ score.totalMeasures }}
      </span>
      <input
        type="range"
        min="1"
        :max="score.totalMeasures"
        step="1"
        :value="currentMeasureNumber"
        :aria-label="msg.practice.measureSeekAria"
        class="flex-1 studio-slider"
        :style="{
          background: `linear-gradient(90deg, #C2410C ${Math.round(((currentMeasureNumber - 1) / Math.max(1, score.totalMeasures - 1)) * 100)}%, rgba(28,25,23,0.14) ${Math.round(((currentMeasureNumber - 1) / Math.max(1, score.totalMeasures - 1)) * 100)}%)`,
        }"
        @input="emit('seek-measure', Number(($event.target as HTMLInputElement).value))"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  evaluateRailPointerDrag,
  shouldSuppressRailClick,
} from '../../engine/score/rail-drag';
import { useMessages } from '../../i18n';
import ScoreCoverArt from './ScoreCoverArt.vue';

export interface CuratedRailCardItem {
  id: string;
  title: string;
  subtitle: string;
  coverUrl?: string;
  coverAccent?: string;
  opusCode?: string;
  difficultyLevel?: number;
  sourceKind?: 'builtin' | 'curriculum' | 'custom';
  bpm?: number;
  measures?: number;
  isFavorite?: boolean;
}

interface Props {
  title: string;
  subtitle?: string;
  items: CuratedRailCardItem[];
  headerActionLabel?: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  (e: 'select-item', item: CuratedRailCardItem): void;
  (e: 'view-all'): void;
}>();

const msg = useMessages();
const trackRef = ref<HTMLElement | null>(null);
const canScrollLeft = ref(false);
const canScrollRight = ref(false);
const isDragging = ref(false);

let dragPointerId: number | null = null;
let dragStartX = 0;
let dragStartScrollLeft = 0;
let maxMovedPx = 0;
let suppressNextClick = false;
let resizeObserver: ResizeObserver | null = null;

function syncScrollEdges(): void {
  const el = trackRef.value;
  if (!el) return;
  canScrollLeft.value = el.scrollLeft > 8;
  canScrollRight.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 8;
}

function scrollByCards(direction: -1 | 1): void {
  const el = trackRef.value;
  if (!el) return;
  const step = Math.max(260, Math.round(el.clientWidth * 0.62));
  el.scrollBy({ left: direction * step, behavior: 'smooth' });
}

function onPointerDown(e: PointerEvent): void {
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  const el = trackRef.value;
  if (!el) return;
  dragPointerId = e.pointerId;
  dragStartX = e.clientX;
  dragStartScrollLeft = el.scrollLeft;
  maxMovedPx = 0;
  suppressNextClick = false;
  isDragging.value = false;
}

function onWindowPointerMove(e: PointerEvent): void {
  if (dragPointerId === null || e.pointerId !== dragPointerId) return;
  const el = trackRef.value;
  if (!el) return;
  const state = evaluateRailPointerDrag(dragStartX, e.clientX, dragStartScrollLeft);
  maxMovedPx = Math.max(maxMovedPx, state.movedDistance);
  if (state.isDragActive) {
    isDragging.value = true;
    el.scrollLeft = state.nextScrollLeft;
    syncScrollEdges();
  }
}

function onWindowPointerUp(e: PointerEvent): void {
  if (dragPointerId === null || e.pointerId !== dragPointerId) return;
  suppressNextClick = shouldSuppressRailClick(maxMovedPx);
  dragPointerId = null;
  isDragging.value = false;
  if (suppressNextClick) {
    window.setTimeout(() => {
      suppressNextClick = false;
    }, 50);
  }
}

function handleClickCapture(e: MouseEvent): void {
  if (suppressNextClick) {
    e.preventDefault();
    e.stopPropagation();
    suppressNextClick = false;
  }
}

onMounted(async () => {
  await nextTick();
  syncScrollEdges();
  window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerUp);
  if (typeof ResizeObserver !== 'undefined' && trackRef.value) {
    resizeObserver = new ResizeObserver(() => syncScrollEdges());
    resizeObserver.observe(trackRef.value);
  }
});

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onWindowPointerMove);
  window.removeEventListener('pointerup', onWindowPointerUp);
  window.removeEventListener('pointercancel', onWindowPointerUp);
  resizeObserver?.disconnect();
});

watch(
  () => props.items.length,
  async () => {
    await nextTick();
    syncScrollEdges();
  }
);
</script>

<template>
  <section class="space-y-2.5">
    <!-- 轨道标题行 -->
    <div class="flex items-end justify-between gap-2 px-0.5">
      <div class="min-w-0">
        <h2 class="font-display text-[16px] lg:text-[18px] font-bold tracking-tight text-[var(--text-main)] truncate">
          {{ title }}
        </h2>
        <p v-if="subtitle" class="text-[11px] lg:text-xs text-[var(--text-muted)] truncate mt-0.5">
          {{ subtitle }}
        </p>
      </div>

      <button
        type="button"
        data-testid="rail-view-all-btn"
        class="min-h-[40px] px-2 -mx-2 inline-flex items-center gap-0.5 rounded-lg text-xs font-semibold shrink-0 press-feedback focus-ring"
        :style="{ color: 'var(--brand-ink)' }"
        @click="emit('view-all')"
      >
        <span>{{ headerActionLabel || msg.library.railViewAll }}</span>
        <ChevronRight class="w-3.5 h-3.5" />
      </button>
    </div>

    <!-- 横拉轨道容器（严格锁在父容器安全内边距内，右侧柔和羽化遮罩 + 桌面端悬停翻页箭头 & 鼠标拖拽） -->
    <div class="relative group/rail overflow-hidden">
      <div
        ref="trackRef"
        class="flex gap-3 lg:gap-4 overflow-x-auto no-scrollbar pb-1 mx-0 px-0 scroll-pl-0 select-none"
        :class="isDragging ? 'cursor-grabbing' : 'snap-x scroll-smooth lg:cursor-grab'"
        @scroll.passive="syncScrollEdges"
        @pointerdown="onPointerDown"
        @click.capture="handleClickCapture"
      >
        <!-- 至多 5 张单排作品卡片 -->
        <button
          v-for="item in items.slice(0, 5)"
          :key="item.id"
          type="button"
          class="group w-[144px] lg:w-[180px] xl:w-[188px] shrink-0 snap-start rounded-[18px] text-left focus-ring press-feedback"
          @click="emit('select-item', item)"
        >
          <ScoreCoverArt
            class="w-full"
            size="md"
            :score-id="item.id"
            :title="item.title"
            :cover-url="item.coverUrl"
            :cover-accent="item.coverAccent"
            :opus-code="item.opusCode"
            :difficulty-level="item.difficultyLevel"
            :source-kind="item.sourceKind"
            :bpm="item.bpm"
            :measures="item.measures"
            :is-favorite="item.isFavorite"
          />
          <div class="mt-2 px-0.5">
            <div class="text-[13px] font-semibold text-[var(--text-main)] line-clamp-2 leading-[1.35]">
              {{ item.title }}
            </div>
            <div class="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
              {{ item.subtitle }}
            </div>
          </div>
        </button>
      </div>

      <!-- 手机/平板右侧柔和羽化渐隐遮罩（紧贴视口内缘，仅右侧仍有卡片时显现，滚到底自动消隐） -->
      <div
        aria-hidden="true"
        class="pointer-events-none absolute top-0 bottom-6 right-0 w-7 transition-opacity duration-200 lg:hidden"
        :class="canScrollRight ? 'opacity-100' : 'opacity-0'"
        style="
          background: linear-gradient(
            90deg,
            transparent 0%,
            var(--bg-shell) 96%
          );
        "
      />

      <!-- 桌面端左右轻毛玻璃翻页微箭头（悬停浮现） -->
      <button
        v-if="canScrollLeft"
        type="button"
        class="hidden lg:flex absolute left-2 top-[72px] xl:top-[76px] z-20 w-9 h-9 rounded-full items-center justify-center backdrop-blur-md shadow-lg opacity-0 group-hover/rail:opacity-100 transition-opacity press-feedback"
        :style="{
          backgroundColor: 'var(--bg-card)',
          color: 'var(--text-main)',
          boxShadow: '0 8px 20px rgba(0, 0, 0, 0.18), inset 0 0 0 1px var(--border-card)',
        }"
        :aria-label="msg.library.railScrollLeftAria"
        @click="scrollByCards(-1)"
      >
        <ChevronLeft class="w-4 h-4" />
      </button>

      <button
        v-if="canScrollRight"
        type="button"
        class="hidden lg:flex absolute right-2 top-[72px] xl:top-[76px] z-20 w-9 h-9 rounded-full items-center justify-center backdrop-blur-md shadow-lg opacity-0 group-hover/rail:opacity-100 transition-opacity press-feedback"
        :style="{
          backgroundColor: 'var(--bg-card)',
          color: 'var(--text-main)',
          boxShadow: '0 8px 20px rgba(0, 0, 0, 0.18), inset 0 0 0 1px var(--border-card)',
        }"
        :aria-label="msg.library.railScrollRightAria"
        @click="scrollByCards(1)"
      >
        <ChevronRight class="w-4 h-4" />
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { X } from 'lucide-vue-next';
import { useDialogA11y } from '../../composables/useDialogA11y';
import { useMessages } from '../../i18n';
import { useUiStore } from '../../stores/ui';

interface Props {
  modelValue: boolean;
  title?: string;
  subtitle?: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
}>();
const msg = useMessages();
const uiStore = useUiStore();

const scrollAreaRef = ref<HTMLElement | null>(null);
const sheetDialogRef = ref<HTMLElement | null>(null);
const isCompactSheet = computed(
  () => uiStore.musicStandExpanded && uiStore.isCompactStandViewport
);

let touchStartX = 0;
let lastTouchX = 0;
let isRotatedDragging = false;

function close(): void {
  emit('update:modelValue', false);
}

useDialogA11y(() => props.modelValue, sheetDialogRef, close);

function handleSheetTouchStart(e: TouchEvent): void {
  if (!uiStore.isStandSimulatedLandscape || e.touches.length !== 1) return;
  touchStartX = e.touches[0].clientX;
  lastTouchX = touchStartX;
  isRotatedDragging = false;
}

function handleSheetTouchMove(e: TouchEvent): void {
  if (!uiStore.isStandSimulatedLandscape || e.touches.length !== 1) return;
  const el = scrollAreaRef.value;
  if (!el) return;
  const x = e.touches[0].clientX;
  if (!isRotatedDragging && Math.abs(x - touchStartX) > 8) {
    isRotatedDragging = true;
  }
  if (isRotatedDragging) {
    // 顺时针旋转 90° 后，本地向下滚动(+Y)对应屏幕物理向左(-X)
    const deltaX = x - lastTouchX;
    el.scrollTop += deltaX;
    if (e.cancelable) {
      e.preventDefault();
    }
  }
  lastTouchX = x;
}

function handleSheetTouchEnd(): void {
  isRotatedDragging = false;
}
</script>

<template>
  <Teleport defer to="#phone-overlay-host">
    <Transition name="sheet-fade">
      <div
        v-if="modelValue"
        class="pointer-events-auto absolute inset-0 z-50 flex items-end lg:items-center justify-center lg:p-6 overlay-scrim isolate"
        @click.self="close"
      >
        <div
          ref="sheetDialogRef"
          role="dialog"
          aria-modal="true"
          :aria-label="title || msg.common.confirm"
          tabindex="-1"
          class="relative w-full flex flex-col rounded-t-[24px] lg:rounded-[24px] shadow-2xl overflow-hidden border-t border-x lg:border bg-[#FFFFFF] dark:bg-[#191B22] focus:outline-none"
          :class="
            uiStore.musicStandExpanded || uiStore.isCompactLandscape
              ? 'max-w-[min(620px,92%)] max-h-[88%]'
              : 'max-w-full sm:max-w-[480px] md:max-w-[560px] lg:max-w-[620px] max-h-[84%] lg:max-h-[86vh]'
          "
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-card)',
            color: 'var(--text-main)',
          }"
        >
          <!-- 顶部抓手横条（仅手机端显示，桌面居中弹窗隐藏） -->
          <div
            data-testid="bottom-sheet-drag-handle"
            class="flex lg:hidden justify-center shrink-0"
            :class="isCompactSheet ? 'pt-1.5 pb-0.5' : 'pt-2.5 pb-1'"
            @click="close"
          >
            <span
              class="w-10 h-1 rounded-full"
              :style="{ backgroundColor: 'var(--border-strong)' }"
            />
          </div>

          <!-- 标题栏 -->
          <div
            v-if="title"
            class="flex items-center justify-between px-4 lg:px-6 lg:pt-5 border-b shrink-0"
            :class="isCompactSheet ? 'pb-2' : 'pb-3'"
            :style="{ borderColor: 'var(--border-card)' }"
          >
            <div class="min-w-0">
              <h3 class="text-[15px] lg:text-[18px] font-semibold truncate">{{ title }}</h3>
              <p v-if="subtitle" class="text-[11px] lg:text-[13.5px] text-[var(--text-muted)] truncate mt-0.5">
                {{ subtitle }}
              </p>
            </div>
            <button
              type="button"
              class="w-8 h-8 lg:w-9 lg:h-9 rounded-full flex items-center justify-center press-feedback text-[var(--text-muted)]"
              :style="{ backgroundColor: 'var(--bg-subtle)' }"
              :aria-label="msg.common.close"
              @click="close"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- 内部滚动内容区 -->
          <div
            ref="scrollAreaRef"
            class="flex-1 min-h-0 overflow-y-auto scroll-contain hairline-scroll px-4 lg:px-6"
            :class="isCompactSheet ? 'pt-2.5' : 'pt-3.5'"
            :style="{
              paddingBottom: isCompactSheet
                ? '16px'
                : 'calc(18px + env(safe-area-inset-bottom, 0px))',
            }"
            @touchstart.passive="handleSheetTouchStart"
            @touchmove="handleSheetTouchMove"
            @touchend.passive="handleSheetTouchEnd"
            @touchcancel.passive="handleSheetTouchEnd"
          >
            <slot />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sheet-fade-enter-active {
  transition: opacity 220ms ease;
}
.sheet-fade-leave-active {
  transition: opacity var(--ease-exit);
}
.sheet-fade-enter-from,
.sheet-fade-leave-to {
  opacity: 0;
}

@media (max-width: 1023px) {
  .sheet-fade-enter-active > div {
    transition: transform var(--spring-glide);
  }
  .sheet-fade-leave-active > div {
    transition: transform var(--ease-exit);
  }
  .sheet-fade-enter-from > div,
  .sheet-fade-leave-to > div {
    transform: translateY(100%);
  }
}

@media (min-width: 1024px) {
  .sheet-fade-enter-active > div {
    transition:
      transform 200ms var(--ease-spring),
      opacity 160ms ease;
  }
  .sheet-fade-leave-active > div {
    transition:
      transform 150ms var(--ease-exit),
      opacity 140ms ease;
  }
  .sheet-fade-enter-from > div {
    transform: scale(0.96) translateY(8px);
    opacity: 0;
  }
  .sheet-fade-leave-to > div {
    transform: scale(0.98);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sheet-fade-enter-from > div,
  .sheet-fade-leave-to > div {
    transform: none;
  }
}
</style>

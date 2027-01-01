<script setup lang="ts">
import { computed } from 'vue';
import { CheckCircle2, AlertTriangle, Info } from 'lucide-vue-next';
import { useUiStore } from '../../stores/ui';

const uiStore = useUiStore();

const toneIcon = computed(() => {
  const tone = uiStore.currentToast?.tone;
  if (tone === 'success') return CheckCircle2;
  if (tone === 'warning' || tone === 'error') return AlertTriangle;
  return Info;
});

const toneAccent = computed(() => {
  const tone = uiStore.currentToast?.tone;
  if (tone === 'success') return 'text-emerald-400';
  if (tone === 'warning') return 'text-amber-400';
  if (tone === 'error') return 'text-rose-400';
  return 'text-[#FF8A57]';
});

const placement = computed<'desktop-bottom-right' | 'stand-top' | 'mobile-bottom'>(() => {
  if (uiStore.isWebStudioLayout) return 'desktop-bottom-right';
  if (uiStore.musicStandExpanded || uiStore.isCompactLandscape) return 'stand-top';
  return 'mobile-bottom';
});

const wrapperStyle = computed((): Record<string, string> => {
  if (placement.value === 'desktop-bottom-right') {
    return { bottom: '1.25rem', right: '1.5rem', left: '1.5rem' };
  }
  if (placement.value === 'stand-top') {
    return { top: '52px', left: '16px', right: '16px' };
  }
  return {
    bottom: 'calc(92px + env(safe-area-inset-bottom, 0px))',
    left: '16px',
    right: '16px',
  };
});
</script>

<template>
  <Teleport defer to="#phone-overlay-host">
    <Transition :name="placement === 'stand-top' ? 'toast-pop-down' : 'toast-pop-up'">
      <div
        v-if="uiStore.currentToast"
        :key="uiStore.currentToast.id"
        data-testid="app-toast"
        :data-placement="placement"
        role="status"
        aria-live="polite"
        class="pointer-events-none absolute z-[60] flex"
        :class="placement === 'desktop-bottom-right' ? 'justify-end' : 'justify-center'"
        :style="wrapperStyle"
      >
        <div
          class="pointer-events-auto inline-flex items-center gap-2 max-w-[min(92vw,420px)] px-4 py-2.5 rounded-2xl bg-[#1C1917] dark:bg-[#272A34] text-white text-[13px] font-medium shadow-lg border border-white/10 cursor-pointer"
          @click="uiStore.dismissToast()"
        >
          <component :is="toneIcon" class="w-4 h-4 shrink-0" :class="toneAccent" />
          <span class="line-clamp-2 leading-snug">{{ uiStore.currentToast.message }}</span>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.toast-pop-up-enter-active,
.toast-pop-up-leave-active,
.toast-pop-down-enter-active,
.toast-pop-down-leave-active {
  transition: opacity 180ms ease, transform 240ms var(--ease-spring);
}
.toast-pop-up-enter-from,
.toast-pop-up-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.96);
}
.toast-pop-down-enter-from,
.toast-pop-down-leave-to {
  opacity: 0;
  transform: translateY(-8px) scale(0.96);
}
</style>

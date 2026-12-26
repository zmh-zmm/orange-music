<script setup lang="ts">
import { Keyboard, X } from 'lucide-vue-next';
import { useMessages } from '../i18n';

interface Props {
  visible: boolean;
  isExpanded?: boolean;
}

withDefaults(defineProps<Props>(), {
  isExpanded: false,
});

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'open-params'): void;
}>();

const msg = useMessages();
</script>

<template>
  <transition name="page-fade">
    <div
      v-if="visible"
      role="status"
      class="piano-card px-3 py-2 lg:px-4 lg:py-2.5 shrink-0 space-y-1.5"
      :style="{
        backgroundColor: 'var(--bg-card)',
      }"
    >
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0 flex-1 text-[12px] lg:text-[14px] leading-tight text-[var(--text-body)]">
          <Keyboard
            class="w-4 h-4 shrink-0"
            :style="{ color: 'var(--brand-ink)' }"
          />
          <span class="truncate">
            <strong class="font-semibold text-[var(--text-main)]">{{ msg.practice.guideKeyboardLabel }}</strong>{{ msg.practice.guideKeyboardDesc }}
          </span>
        </div>

        <div class="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            class="min-h-[36px] px-3 text-[12px] lg:h-9 lg:px-3.5 lg:text-[13.5px] rounded-lg font-semibold press-feedback"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
            @click="emit('open-params')"
          >
            {{ msg.common.goToSettings }}
          </button>
          <button
            type="button"
            class="w-9 h-9 rounded-lg flex items-center justify-center press-feedback text-[var(--text-muted)]"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
            :aria-label="msg.common.close"
            @click="emit('close')"
          >
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>

      <!-- 手机竖屏收纳的琴键色点图例，按需随 ? 提示展开查看 -->
      <div class="lg:hidden flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] font-medium text-[var(--text-body)] pt-0.5 border-t" :style="{ borderColor: 'var(--border-card)' }">
        <span class="inline-flex items-center gap-1">
          <span class="w-2.5 h-2.5 rounded-sm bg-[#C2410C]" />{{ msg.practice.legendRight }}
        </span>
        <span class="inline-flex items-center gap-1">
          <span class="w-2.5 h-2.5 rounded-sm bg-[#355C7D]" />{{ msg.practice.legendLeft }}
        </span>
        <span class="inline-flex items-center gap-1">
          <span class="w-2.5 h-2.5 rounded-sm bg-[#166534]" />{{ msg.practice.legendHit }}
        </span>
        <span class="inline-flex items-center gap-1">
          <span class="w-2.5 h-2.5 rounded-sm bg-[#B91C1C]" />{{ msg.practice.legendError }}
        </span>
      </div>
    </div>
  </transition>
</template>

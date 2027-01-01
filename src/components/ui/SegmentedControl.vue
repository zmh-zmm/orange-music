<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

export interface SegmentOption {
  value: string;
  label: string;
  badge?: string | number;
  activeAccent?: 'brand' | 'amber';
}

interface Props {
  modelValue: string;
  options: SegmentOption[];
  size?: 'sm' | 'md';
  ariaLabel?: string;
}

const props = withDefaults(defineProps<Props>(), {
  size: 'md',
});

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
}>();

const optionRefs = ref<Array<HTMLButtonElement | null>>([]);

function setOptionRef(idx: number, el: unknown): void {
  optionRefs.value[idx] = el instanceof HTMLButtonElement ? el : null;
}

const hasExactMatch = computed(() =>
  props.options.some((o) => o.value === props.modelValue)
);

const activeIndex = computed(() => {
  const idx = props.options.findIndex((o) => o.value === props.modelValue);
  return idx >= 0 ? idx : 0;
});

const activeOption = computed(() => props.options[activeIndex.value]);

const thumbStyle = computed(() => {
  if (activeOption.value?.activeAccent === 'amber') {
    return {
      backgroundColor: '#F59E0B',
      color: '#1C1917',
      boxShadow: '0 2px 6px rgba(245, 158, 11, 0.25)',
    };
  }
  return {
    backgroundColor: 'var(--segment-thumb)',
    color: 'var(--text-main)',
    boxShadow: 'var(--segment-thumb-shadow)',
  };
});

function selectAt(index: number): void {
  if (props.options.length === 0) return;
  const normalized = ((index % props.options.length) + props.options.length) % props.options.length;
  const opt = props.options[normalized];
  if (!opt) return;
  emit('update:modelValue', opt.value);
  optionRefs.value[normalized]?.focus();
  void nextTick(() => {
    optionRefs.value[normalized]?.focus();
  });
}

function handleRadioKeydown(e: KeyboardEvent, idx: number): void {
  if (props.options.length === 0) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault();
    selectAt(idx + 1);
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault();
    selectAt(idx - 1);
  } else if (e.key === 'Home') {
    e.preventDefault();
    selectAt(0);
  } else if (e.key === 'End') {
    e.preventDefault();
    selectAt(props.options.length - 1);
  }
}
</script>

<template>
  <div
    role="radiogroup"
    :aria-label="ariaLabel"
    class="relative grid w-full rounded-[14px] p-1 select-none"
    :style="{
      gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))`,
      backgroundColor: 'var(--bg-subtle)',
    }"
  >
    <!-- 弹簧滑动胶囊 -->
    <div
      data-testid="segment-thumb"
      :data-active-index="activeIndex"
      class="pointer-events-none absolute top-1 bottom-1 left-1 rounded-[10px] transition-transform"
      :style="{
        ...thumbStyle,
        width: `calc((100% - 8px) / ${Math.max(1, options.length)})`,
        transform: `translateX(${activeIndex * 100}%)`,
        transition: 'transform var(--spring-snap), background-color 180ms ease',
      }"
    />

    <button
      v-for="(opt, idx) in options"
      :key="opt.value"
      :ref="(el) => setOptionRef(idx, el)"
      type="button"
      role="radio"
      :aria-checked="modelValue === opt.value"
      :tabindex="modelValue === opt.value || (!hasExactMatch && idx === 0) ? 0 : -1"
      class="relative z-10 flex items-center justify-center gap-1 rounded-[10px] transition-colors press-feedback whitespace-nowrap truncate px-2 focus-ring"
      :class="[
        size === 'sm'
          ? 'min-h-[38px] text-xs md:min-h-[2.15rem] md:text-[0.875rem]'
          : 'min-h-[44px] text-[13px] lg:min-h-[44px] lg:text-[15px]',
        modelValue === opt.value ? 'font-semibold' : 'font-medium',
      ]"
      :style="{
        color:
          modelValue === opt.value
            ? opt.activeAccent === 'amber'
              ? '#1C1917'
              : 'var(--text-main)'
            : 'var(--text-body)',
      }"
      @click="emit('update:modelValue', opt.value)"
      @keydown="handleRadioKeydown($event, idx)"
    >
      <span class="truncate">{{ opt.label }}</span>
      <span
        v-if="opt.badge !== undefined"
        class="text-[11px] lg:text-[13px] font-semibold px-1.5 lg:px-2 py-0.5 rounded-full tabular-nums leading-none"
        :style="
          modelValue === opt.value
            ? { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
            : { backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }
        "
      >
        {{ opt.badge }}
      </span>
    </button>
  </div>
</template>

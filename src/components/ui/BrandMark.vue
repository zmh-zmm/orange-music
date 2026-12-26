<script setup lang="ts">
import { computed } from 'vue';

interface Props {
  size?: 'sm' | 'md' | 'lg';
}

const props = withDefaults(defineProps<Props>(), {
  size: 'md',
});

const outerClass = computed(() => {
  if (props.size === 'sm') return 'w-6 h-6 border-[2px]';
  if (props.size === 'lg') return 'w-8 h-8 border-[2.5px]';
  return 'w-7 h-7 border-[2.5px]';
});

const dotClass = computed(() => {
  if (props.size === 'sm') return 'w-2 h-2';
  if (props.size === 'lg') return 'w-3 h-3';
  return 'w-2.5 h-2.5';
});
</script>

<template>
  <span
    data-testid="brand-mark"
    class="rounded-full border-[var(--brand-line)] flex items-center justify-center shrink-0"
    :class="outerClass"
    aria-hidden="true"
  >
    <span class="rounded-full bg-[var(--brand-line)]" :class="dotClass" />
  </span>
</template>

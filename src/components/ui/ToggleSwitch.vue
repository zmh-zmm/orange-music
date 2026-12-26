<script setup lang="ts">
interface Props {
  modelValue: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

const props = withDefaults(defineProps<Props>(), {
  disabled: false,
  ariaLabel: '切换开关',
});

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
}>();

function toggle(): void {
  if (props.disabled) return;
  emit('update:modelValue', !props.modelValue);
}
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="ariaLabel"
    :disabled="disabled"
    class="relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 press-feedback disabled:opacity-45 before:content-[''] before:absolute before:-inset-y-2 before:-inset-x-1"
    :style="{
      backgroundColor: modelValue ? 'var(--brand-primary)' : 'var(--bg-elevated)',
      border: modelValue ? '1px solid transparent' : '1px solid var(--border-strong)',
    }"
    @click="toggle"
  >
    <span
      class="inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm"
      :style="{
        transform: modelValue ? 'translateX(20px)' : 'translateX(0px)',
        transition: 'transform var(--spring-snap)',
      }"
    />
  </button>
</template>

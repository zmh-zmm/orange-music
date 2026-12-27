<script setup lang="ts">
import { computed, ref } from 'vue';
import { Monitor, Moon, Palette, Sun } from 'lucide-vue-next';
import { useMessages } from '../../i18n';
import { useThemeStore, type ThemePreference } from '../../stores/theme';
import { useUiStore } from '../../stores/ui';

const msg = useMessages();
const themeStore = useThemeStore();
const uiStore = useUiStore();

const buttonRefs = ref<Array<HTMLButtonElement | null>>([]);

const options = computed(() => [
  {
    value: 'system' as ThemePreference,
    label: msg.settings.themeSystem,
    icon: Monitor,
  },
  {
    value: 'light' as ThemePreference,
    label: msg.settings.themeLight,
    icon: Sun,
  },
  {
    value: 'dark' as ThemePreference,
    label: msg.settings.themeDark,
    icon: Moon,
  },
]);

const activeIndex = computed(() => {
  const idx = options.value.findIndex((o) => o.value === themeStore.preference);
  return idx >= 0 ? idx : 0;
});

const dynamicSubtitle = computed(() => {
  if (themeStore.preference === 'light') return msg.settings.themeSubLight;
  if (themeStore.preference === 'dark') return msg.settings.themeSubDark;
  return themeStore.isDark
    ? msg.settings.themeSubSystemDark
    : msg.settings.themeSubSystemLight;
});

function selectPreference(pref: ThemePreference): void {
  if (themeStore.preference === pref) return;
  themeStore.setPreference(pref);
  const label = options.value.find((o) => o.value === pref)?.label ?? pref;
  uiStore.showToast(`${msg.settings.themeToastPrefix}${label}`, 'info', 1800);
}

function selectAtIndex(index: number): void {
  const count = options.value.length;
  const clamped = Math.max(0, Math.min(count - 1, index));
  const nextOpt = options.value[clamped];
  if (nextOpt) {
    selectPreference(nextOpt.value);
    buttonRefs.value[clamped]?.focus();
  }
}

function handleArrowKey(currentIdx: number, delta: number): void {
  const count = options.value.length;
  const nextIdx = (currentIdx + delta + count) % count;
  selectAtIndex(nextIdx);
}
</script>

<template>
  <section class="piano-card p-4 lg:p-5 space-y-3">
    <!-- 外层卡片头部：Palette + 外观 -->
    <div class="flex items-center gap-2.5 min-w-0">
      <span
        class="w-7 h-7 rounded-xl flex items-center justify-center shrink-0"
        :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
      >
        <Palette class="w-4 h-4" />
      </span>
      <h2 class="text-[15px] lg:text-[17px] font-bold tracking-tight text-[var(--text-main)] truncate">
        {{ msg.settings.appearanceTitle }}
      </h2>
    </div>

    <!-- 内层圆角嵌套栏：主题状态文案 + 三图标物理弹簧胶囊 -->
    <div
      class="rounded-2xl px-3.5 py-2.5 lg:px-4 lg:py-3 flex items-center justify-between gap-3"
      :style="{ backgroundColor: 'var(--bg-subtle)' }"
    >
      <div class="min-w-0 flex-1">
        <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)] leading-tight">
          {{ msg.settings.appearanceThemeLabel }}
        </div>
        <div class="text-[11px] lg:text-[13.5px] font-medium text-[var(--text-muted)] truncate mt-0.5">
          {{ dynamicSubtitle }}
        </div>
      </div>

      <div
        role="radiogroup"
        :aria-label="msg.settings.themeAriaGroup"
        class="relative grid grid-cols-3 p-1 rounded-full shrink-0 select-none w-[114px] h-9 lg:w-[132px] lg:h-10"
        :style="{
          backgroundColor: 'var(--bg-elevated)',
          boxShadow: 'inset 0 1px 2px rgba(28, 25, 23, 0.06)',
        }"
      >
        <div
          aria-hidden="true"
          class="pointer-events-none absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-300"
          :style="{
            width: 'calc((100% - 8px) / 3)',
            transform: `translateX(${activeIndex * 100}%)`,
            transitionTimingFunction: 'var(--ease-spring)',
            backgroundColor: 'var(--segment-thumb)',
            boxShadow: 'var(--segment-thumb-shadow)',
          }"
        />

        <button
          v-for="(opt, idx) in options"
          :key="opt.value"
          :ref="(el) => (buttonRefs[idx] = el as HTMLButtonElement | null)"
          type="button"
          role="radio"
          :aria-checked="themeStore.preference === opt.value"
          :aria-label="opt.label"
          :title="opt.label"
          :tabindex="themeStore.preference === opt.value ? 0 : -1"
          class="relative z-10 flex items-center justify-center rounded-full transition-colors focus-ring press-feedback"
          :style="{
            color:
              themeStore.preference === opt.value
                ? 'var(--brand-ink)'
                : 'var(--text-muted)',
          }"
          @click="selectPreference(opt.value)"
          @keydown.left.prevent="handleArrowKey(idx, -1)"
          @keydown.right.prevent="handleArrowKey(idx, 1)"
          @keydown.up.prevent="handleArrowKey(idx, -1)"
          @keydown.down.prevent="handleArrowKey(idx, 1)"
          @keydown.home.prevent="selectAtIndex(0)"
          @keydown.end.prevent="selectAtIndex(options.length - 1)"
        >
          <component :is="opt.icon" class="w-4 h-4" />
        </button>
      </div>
    </div>
  </section>
</template>

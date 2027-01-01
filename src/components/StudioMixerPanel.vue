<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  AudioLines,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-vue-next';
import SegmentedControl, { type SegmentOption } from './ui/SegmentedControl.vue';
import {
  DEFAULT_CHANNEL_GAINS,
  DEFAULT_MECHANICAL_NOISE,
  REVERB_PRESETS,
  type ChannelGainConfig,
  type CustomEqOffsetConfig,
  type MechanicalNoiseConfig,
  type PianoToneProfile,
} from '../config/audio';
import { useMessages } from '../i18n';
import { engineRuntime, useDeviceStore } from '../stores/device';
import { useInstrumentStore } from '../stores/instrument';
import { useLibraryStore } from '../stores/library';
import { useUiStore } from '../stores/ui';

const msg = useMessages();
const deviceStore = useDeviceStore();
const instrumentStore = useInstrumentStore();
const libraryStore = useLibraryStore();
const uiStore = useUiStore();

const peakLeft = ref(0);
const peakRight = ref(0);
const prefersReducedMotion = ref(false);
const localMasterVolume = ref(libraryStore.settings.masterVolume);

watch(
  () => libraryStore.settings.masterVolume,
  (next) => {
    localMasterVolume.value = next;
  }
);

let rafId: number | null = null;
let lastSampleTime = 0;
let mediaQuery: MediaQueryList | null = null;

function stopMeterLoop(): void {
  if (rafId !== null && typeof window !== 'undefined') {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function shouldRunMeterLoop(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (prefersReducedMotion.value) return false;
  return document.visibilityState === 'visible';
}

function stepMeterLoop(now: number): void {
  rafId = null;
  if (!shouldRunMeterLoop()) return;
  if (now - lastSampleTime >= 32) {
    lastSampleTime = now;
    const raw = engineRuntime.instrument.getMasterPeakLevels();
    const clampedL = Math.max(0, Math.min(1, raw.left));
    const clampedR = Math.max(0, Math.min(1, raw.right));
    peakLeft.value = clampedL >= peakLeft.value ? clampedL : Math.max(0, peakLeft.value * 0.86);
    peakRight.value = clampedR >= peakRight.value ? clampedR : Math.max(0, peakRight.value * 0.86);
  }
  rafId = window.requestAnimationFrame(stepMeterLoop);
}

function syncMeterLoopState(): void {
  if (shouldRunMeterLoop()) {
    if (rafId === null) {
      lastSampleTime = 0;
      rafId = window.requestAnimationFrame(stepMeterLoop);
    }
  } else {
    stopMeterLoop();
  }
}

function handleVisibilityChange(): void {
  syncMeterLoopState();
}

function handleReducedMotionChange(ev: MediaQueryListEvent): void {
  prefersReducedMotion.value = ev.matches;
  if (ev.matches) {
    peakLeft.value = 0;
    peakRight.value = 0;
  }
  syncMeterLoopState();
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReducedMotion.value = mediaQuery.matches;
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleReducedMotionChange);
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  syncMeterLoopState();
});

onBeforeUnmount(() => {
  stopMeterLoop();
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  }
  if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
    mediaQuery.removeEventListener('change', handleReducedMotionChange);
  }
  mediaQuery = null;
});

function sliderFillBg(value: number, min: number, max: number): string {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  return `linear-gradient(90deg, var(--brand-primary) ${pct.toFixed(1)}%, var(--bg-subtle) ${pct.toFixed(1)}%)`;
}

function verticalPct(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
}

function verticalMeterStyle(level: number): Record<string, string> {
  const pct = Math.max(0, Math.min(100, Math.round(level * 100)));
  const bg =
    level >= 0.88
      ? 'linear-gradient(0deg, #16A34A 0%, #F59E0B 68%, #DC2626 100%)'
      : level >= 0.55
        ? 'linear-gradient(0deg, #16A34A 0%, #EA580C 100%)'
        : '#16A34A';
  return {
    height: `${pct}%`,
    background: bg,
  };
}

function meterColorStyle(level: number): Record<string, string> {
  const pct = Math.max(0, Math.min(100, Math.round(level * 100)));
  const bg =
    level >= 0.88
      ? 'linear-gradient(90deg, #16A34A 0%, #F59E0B 68%, #DC2626 100%)'
      : level >= 0.55
        ? 'linear-gradient(90deg, #16A34A 0%, #EA580C 100%)'
        : '#16A34A';
  return {
    width: `${pct}%`,
    background: bg,
  };
}

function formatDb(val: number): string {
  if (Math.abs(val) < 0.05) return '0.0 dB';
  return `${val > 0 ? '+' : ''}${val.toFixed(1)} dB`;
}

const isSecondaryActive = computed(
  () => instrumentStore.routing.layerEnabled || instrumentStore.routing.splitEnabled
);

const secondarySubtitle = computed(() => {
  if (instrumentStore.routing.layerEnabled && instrumentStore.routing.splitEnabled) {
    return `${msg.instrument.timbreNames[instrumentStore.routing.layerInstrument]} / ${msg.instrument.timbreNames[instrumentStore.routing.leftInstrument]}`;
  }
  if (instrumentStore.routing.layerEnabled) {
    return msg.instrument.timbreNames[instrumentStore.routing.layerInstrument];
  }
  if (instrumentStore.routing.splitEnabled) {
    return msg.instrument.timbreNames[instrumentStore.routing.leftInstrument];
  }
  return msg.instrument.mixer.secondaryInactiveHint;
});

const toneProfileOptions = computed<SegmentOption[]>(() => [
  { value: 'warm', label: msg.instrument.toneProfiles.warm },
  { value: 'balanced', label: msg.instrument.toneProfiles.balanced },
  { value: 'bright', label: msg.instrument.toneProfiles.bright },
]);

const channelRows = computed<
  Array<{
    key: keyof ChannelGainConfig;
    label: string;
    shortLabel: string;
    subtitle: string;
    trackId?: 1 | 2;
    dimmed?: boolean;
  }>
>(() => [
  {
    key: 'primary',
    label: msg.instrument.mixer.primaryChannel,
    shortLabel: msg.instrument.mixer.primaryChannel,
    subtitle: msg.instrument.timbreNames[instrumentStore.routing.primaryInstrument],
  },
  {
    key: 'secondary',
    label: msg.instrument.mixer.secondaryChannel,
    shortLabel: msg.instrument.mixer.secondaryChannel.split('（')[0].split(' (')[0],
    subtitle: secondarySubtitle.value,
    dimmed: !isSecondaryActive.value,
  },
  {
    key: 'track1',
    label: msg.instrument.mixer.track1Channel,
    shortLabel: 'T1',
    subtitle:
      instrumentStore.track1.noteCount > 0
        ? `${instrumentStore.track1.noteCount} ${msg.instrument.notesCountSuffix} · ${msg.instrument.timbreNames[instrumentStore.track1.instrument]}`
        : msg.instrument.trackEmpty,
    trackId: 1,
    dimmed: instrumentStore.track1.muted,
  },
  {
    key: 'track2',
    label: msg.instrument.mixer.track2Channel,
    shortLabel: 'T2',
    subtitle:
      instrumentStore.track2.noteCount > 0
        ? `${instrumentStore.track2.noteCount} ${msg.instrument.notesCountSuffix} · ${msg.instrument.timbreNames[instrumentStore.track2.instrument]}`
        : msg.instrument.trackEmpty,
    trackId: 2,
    dimmed: instrumentStore.track2.muted,
  },
]);

const eqRows = computed<Array<{ key: keyof CustomEqOffsetConfig; label: string }>>(() => [
  { key: 'lowDb', label: msg.instrument.mixer.eqLow },
  { key: 'midDb', label: msg.instrument.mixer.eqMid },
  { key: 'highDb', label: msg.instrument.mixer.eqHigh },
]);

const mechanicalRows = computed<
  Array<{ key: keyof MechanicalNoiseConfig; label: string; defaultVal: number }>
>(() => [
  {
    key: 'releaseGain',
    label: msg.instrument.mixer.releaseNoiseLabel,
    defaultVal: DEFAULT_MECHANICAL_NOISE.releaseGain,
  },
  {
    key: 'pedalGain',
    label: msg.instrument.mixer.pedalNoiseLabel,
    defaultVal: DEFAULT_MECHANICAL_NOISE.pedalGain,
  },
]);

function handleChannelInput(key: keyof ChannelGainConfig, value: number): void {
  instrumentStore.setChannelGain(key, value);
}

function resetChannel(key: keyof ChannelGainConfig): void {
  instrumentStore.setChannelGain(key, DEFAULT_CHANNEL_GAINS[key]);
}

function handleMasterInput(value: number): void {
  const clamped = Math.max(0, Math.min(1, value));
  localMasterVolume.value = clamped;
  deviceStore.setMasterVolume(clamped);
}

function handleMasterCommit(): void {
  void libraryStore.updateSettings({ masterVolume: localMasterVolume.value });
}

function resetMasterVolume(): void {
  localMasterVolume.value = 0.72;
  deviceStore.setMasterVolume(0.72);
  void libraryStore.updateSettings({ masterVolume: 0.72 });
}

function handlePreviewMix(): void {
  engineRuntime.instrument.unlockSync();
  engineRuntime.instrument.previewActiveRouting();
}

function handleResetMix(): void {
  instrumentStore.resetMixerParams();
  uiStore.showToast(msg.instrument.mixer.resetMixToast, 'info', 1600);
}
</script>

<template>
  <div class="grid grid-cols-1 md:grid-cols-12 gap-3 lg:gap-3.5 md:items-start">
    <!-- 左主区（7 栏）：01 出版级手稿谱桌 5 轨竖向推子台 + 并排立体声 L/R 竖向电平表 -->
    <section
      data-testid="mixer-channel-strips"
      class="md:col-span-7 editorial-desk-panel p-3 lg:p-3.5 space-y-2.5"
    >
      <div class="flex items-center justify-between gap-2 pb-2 border-b" :style="{ borderColor: 'var(--rule-editorial)' }">
        <div class="min-w-0 flex items-center gap-2">
          <SlidersHorizontal class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
          <div class="min-w-0">
            <h2 class="text-[14px] lg:text-[15px] font-semibold text-[var(--text-main)] truncate">
              {{ msg.instrument.mixer.channelsTitle }}
            </h2>
            <p v-if="!uiStore.isCompactLandscape" class="text-[11px] lg:text-[12.5px] text-[var(--text-muted)] truncate">
              {{ msg.instrument.mixer.channelsSubtitle }}
            </p>
          </div>
        </div>
      </div>

      <!-- 6 列并排竖向推子与立体声电平表（手机竖屏外层横滑保护 + 单轨 >=82px 舒适宽度，sm+ 铺满免滑） -->
      <div
        data-testid="mixer-vertical-faders"
        class="overflow-x-auto hairline-scroll -mx-1 px-1"
      >
        <div class="min-w-[440px] sm:min-w-0 grid grid-cols-5 md:grid-cols-6 gap-1.5 lg:gap-2 pt-1">
        <!-- 1–4 通道竖向推子 -->
        <div
          v-for="row in channelRows"
          :key="row.key"
          class="flex flex-col items-center justify-between gap-1.5 py-1 rounded-xl border transition-opacity"
          :class="row.dimmed ? 'opacity-70' : ''"
          :style="{
            borderColor: 'var(--rule-editorial)',
            backgroundColor: 'var(--bg-card)',
          }"
        >
          <span
            class="text-[11px] lg:text-[12px] font-mono font-bold tabular-nums text-[var(--text-main)] cursor-pointer select-none"
            :title="row.label"
            @dblclick="resetChannel(row.key)"
          >
            {{ Math.round(instrumentStore.channelGains[row.key] * 100) }}%
          </span>

          <!-- 竖向滑槽与实体推子帽 -->
          <div class="relative h-[148px] w-full flex items-center justify-center touch-none select-none">
            <!-- 刻度参考线 -->
            <div
              class="pointer-events-none absolute left-1/2 -translate-x-1/2 w-[2px] h-full rounded-full"
              :style="{ backgroundColor: 'var(--rule-editorial)' }"
            />
            <span
              aria-hidden="true"
              class="pointer-events-none absolute left-1/2 -translate-x-1/2 w-3 h-[1px]"
              :style="{ bottom: '66.7%', backgroundColor: 'var(--rule-editorial-strong)' }"
            />
            <span
              aria-hidden="true"
              class="pointer-events-none absolute left-1/2 -translate-x-1/2 w-2.5 h-[1px]"
              :style="{ bottom: '33.3%', backgroundColor: 'var(--rule-editorial)' }"
            />
            <!-- 底部向上激活填充 -->
            <div
              class="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 w-[3px] rounded-full"
              :style="{
                height: `${verticalPct(instrumentStore.channelGains[row.key], 0, 1.5)}%`,
                backgroundColor: 'var(--brand-line)',
              }"
            />
            <!-- 实体推子帽 -->
            <div
              aria-hidden="true"
              class="pointer-events-none absolute left-1/2 -translate-x-1/2 w-7 h-3.5 rounded-[3px] bg-[#1C1917] dark:bg-[#F4F4F5] flex items-center justify-center shadow-sm"
              :style="{
                bottom: `calc(${verticalPct(instrumentStore.channelGains[row.key], 0, 1.5)}% - 7px)`,
              }"
            >
              <span class="w-4 h-[1px] bg-white/80 dark:bg-[#1C1917]/80" />
            </div>

            <input
              type="range"
              min="0"
              max="1.5"
              step="0.02"
              :data-testid="`mixer-fader-${row.key}`"
              :value="instrumentStore.channelGains[row.key]"
              :aria-label="row.label"
              class="editorial-v-fader-input relative z-10 w-11 min-w-[44px] h-full m-0 opacity-0 cursor-ns-resize focus-ring"
              @input="handleChannelInput(row.key, Number(($event.target as HTMLInputElement).value))"
            />
          </div>

          <div class="w-full px-1 text-center space-y-1">
            <div class="text-[11px] lg:text-[12px] font-semibold text-[var(--text-main)] truncate" :title="row.label">
              {{ row.shortLabel }}
            </div>
            <div class="text-[10px] text-[var(--text-muted)] truncate leading-tight" :title="row.subtitle">
              {{ row.subtitle }}
            </div>
            <div class="flex items-center justify-center gap-1 pt-0.5">
              <button
                v-if="row.trackId"
                type="button"
                class="w-7 h-7 rounded-lg border flex items-center justify-center press-feedback focus-ring"
                :style="{
                  borderColor: 'var(--rule-editorial)',
                  backgroundColor: 'var(--surface-score-paper)',
                  color:
                    (row.trackId === 1 ? instrumentStore.track1.muted : instrumentStore.track2.muted)
                      ? 'var(--text-muted)'
                      : 'var(--text-main)',
                }"
                :aria-label="
                  (row.trackId === 1 ? instrumentStore.track1.muted : instrumentStore.track2.muted)
                    ? msg.instrument.unmuteTrackAria
                    : msg.instrument.muteTrackAria
                "
                @click="instrumentStore.toggleTrackMute(row.trackId)"
              >
                <VolumeX
                  v-if="row.trackId === 1 ? instrumentStore.track1.muted : instrumentStore.track2.muted"
                  class="w-3.5 h-3.5"
                />
                <Volume2 v-else class="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                class="w-7 h-7 rounded-lg border flex items-center justify-center press-feedback focus-ring text-[var(--text-muted)]"
                :style="{
                  borderColor: 'var(--rule-editorial)',
                  backgroundColor: 'var(--surface-score-paper)',
                }"
                :aria-label="`${msg.instrument.mixer.resetChannelAria}: ${row.label}`"
                @click="resetChannel(row.key)"
              >
                <RotateCcw class="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        <!-- 第 5 轨：总线 MASTER（焦橙强调） -->
        <div
          class="flex flex-col items-center justify-between gap-1.5 py-1 rounded-xl border"
          :style="{
            backgroundColor: 'var(--brand-soft)',
            borderColor: 'var(--brand-line)',
          }"
        >
          <span
            class="text-[11px] lg:text-[12px] font-mono font-bold tabular-nums text-[var(--brand-ink)] cursor-pointer select-none"
            :title="msg.instrument.mixer.masterChannel"
            @dblclick="resetMasterVolume"
          >
            {{ Math.round(localMasterVolume * 100) }}%
          </span>

          <div class="relative h-[148px] w-full flex items-center justify-center touch-none select-none">
            <div
              class="pointer-events-none absolute left-1/2 -translate-x-1/2 w-[2px] h-full rounded-full"
              :style="{ backgroundColor: 'var(--rule-editorial-strong)' }"
            />
            <div
              class="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 w-[3px] rounded-full"
              :style="{
                height: `${verticalPct(localMasterVolume, 0, 1)}%`,
                backgroundColor: 'var(--brand-primary)',
              }"
            />
            <div
              aria-hidden="true"
              class="pointer-events-none absolute left-1/2 -translate-x-1/2 w-7 h-3.5 rounded-[3px] flex items-center justify-center shadow-sm"
              :style="{
                bottom: `calc(${verticalPct(localMasterVolume, 0, 1)}% - 7px)`,
                backgroundColor: 'var(--brand-primary)',
              }"
            >
              <span class="w-4 h-[1px] bg-white/90" />
            </div>

            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              data-testid="mixer-fader-master"
              :value="localMasterVolume"
              :aria-label="msg.instrument.mixer.masterChannel"
              class="editorial-v-fader-input relative z-10 w-11 min-w-[44px] h-full m-0 opacity-0 cursor-ns-resize focus-ring"
              @input="handleMasterInput(Number(($event.target as HTMLInputElement).value))"
              @change="handleMasterCommit"
            />
          </div>

          <div class="w-full px-1 text-center space-y-1">
            <div class="text-[11px] lg:text-[12px] font-bold text-[var(--brand-ink)] truncate">
              MASTER
            </div>
            <div class="text-[10px] text-[var(--brand-ink)] opacity-80 truncate leading-tight">
              {{ msg.instrument.mixer.masterChannel }}
            </div>
            <div class="flex items-center justify-center pt-0.5">
              <button
                type="button"
                class="w-7 h-7 rounded-lg border flex items-center justify-center press-feedback focus-ring text-[var(--brand-ink)]"
                :style="{
                  borderColor: 'var(--rule-editorial)',
                  backgroundColor: 'var(--bg-card)',
                }"
                :aria-label="`${msg.instrument.mixer.resetChannelAria}: ${msg.instrument.mixer.masterChannel}`"
                @click="resetMasterVolume"
              >
                <RotateCcw class="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        <!-- 第 6 列：并排立体声 L / R 竖向峰值电平表 -->
        <div
          role="status"
          :aria-label="msg.instrument.mixer.meterLabel"
          data-testid="mixer-stereo-meter"
          class="col-span-5 md:col-span-1 flex md:flex-col items-center justify-between gap-2 py-1.5 px-2 md:px-1 rounded-xl border"
          :style="{
            borderColor: 'var(--rule-editorial)',
            backgroundColor: 'var(--bg-card)',
          }"
        >
          <span
            v-if="prefersReducedMotion"
            class="text-[10px] font-medium text-[var(--text-muted)] text-center leading-tight"
          >
            {{ msg.instrument.mixer.meterReducedMotionHint }}
          </span>
          <span
            v-else
            class="text-[11px] font-mono font-bold tabular-nums text-[var(--text-main)] whitespace-nowrap"
          >
            L {{ Math.round(peakLeft * 100) }} · R {{ Math.round(peakRight * 100) }}
          </span>

          <!-- 平板与桌面：148px 并排双柱竖向电平表 -->
          <div class="hidden md:flex items-end justify-center gap-2.5 h-[148px] w-full">
            <div class="flex flex-col items-center gap-1 h-full">
              <div
                class="relative w-2.5 flex-1 rounded-full overflow-hidden flex items-end"
                :style="{ backgroundColor: 'var(--bg-subtle)' }"
              >
                <div
                  class="w-full rounded-full transition-[height] duration-75"
                  :style="verticalMeterStyle(prefersReducedMotion ? 0 : peakLeft)"
                />
              </div>
              <span class="text-[10px] font-mono font-bold text-[var(--text-muted)]">L</span>
            </div>
            <div class="flex flex-col items-center gap-1 h-full">
              <div
                class="relative w-2.5 flex-1 rounded-full overflow-hidden flex items-end"
                :style="{ backgroundColor: 'var(--bg-subtle)' }"
              >
                <div
                  class="w-full rounded-full transition-[height] duration-75"
                  :style="verticalMeterStyle(prefersReducedMotion ? 0 : peakRight)"
                />
              </div>
              <span class="text-[10px] font-mono font-bold text-[var(--text-muted)]">R</span>
            </div>
          </div>

          <!-- 手机竖屏：紧凑双条水平电平表 -->
          <div class="flex-1 md:hidden space-y-1">
            <div class="flex items-center gap-1.5">
              <span class="w-3 text-[10px] font-mono font-bold text-[var(--text-muted)]">L</span>
              <div class="flex-1 h-2 rounded-full overflow-hidden" :style="{ backgroundColor: 'var(--bg-subtle)' }">
                <div
                  class="h-full rounded-full transition-[width] duration-75"
                  :style="meterColorStyle(prefersReducedMotion ? 0 : peakLeft)"
                />
              </div>
            </div>
            <div class="flex items-center gap-1.5">
              <span class="w-3 text-[10px] font-mono font-bold text-[var(--text-muted)]">R</span>
              <div class="flex-1 h-2 rounded-full overflow-hidden" :style="{ backgroundColor: 'var(--bg-subtle)' }">
                <div
                  class="h-full rounded-full transition-[width] duration-75"
                  :style="meterColorStyle(prefersReducedMotion ? 0 : peakRight)"
                />
              </div>
            </div>
          </div>

          <div class="hidden md:block text-center">
            <div class="text-[11px] font-semibold text-[var(--text-main)]">
              L / R
            </div>
            <div class="text-[10px] text-[var(--text-muted)] leading-tight">
              {{ msg.instrument.mixer.meterLabel }}
            </div>
          </div>
        </div>
        </div>
      </div>

      <!-- 底部紧凑一行操作栏 -->
      <div class="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          data-testid="mixer-preview-btn"
          class="flex-1 h-9 lg:h-10 rounded-xl text-xs lg:text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback focus-ring"
          :style="{ backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }"
          @click="handlePreviewMix"
        >
          <Play class="w-3.5 h-3.5 fill-current" />
          <span>{{ msg.instrument.mixer.previewMixBtn }}</span>
        </button>

        <button
          type="button"
          data-testid="mixer-reset-btn"
          class="h-9 lg:h-10 px-4 rounded-xl border text-xs lg:text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback focus-ring"
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--rule-editorial)',
            color: 'var(--text-main)',
          }"
          @click="handleResetMix"
        >
          <RotateCcw class="w-3.5 h-3.5" />
          <span>{{ msg.instrument.mixer.resetMixBtn }}</span>
        </button>
      </div>
    </section>

    <!-- 右窄栏（5 栏）：压缩行高与左栏等高 · 真实空间混响 + 3 段 EQ + 机械声微调 -->
    <div class="md:col-span-5 flex flex-col gap-2.5">
      <!-- 空间混响 -->
      <section class="editorial-desk-panel p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <Waves class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
            <h2 class="text-[13.5px] lg:text-[14.5px] font-semibold text-[var(--text-main)] truncate">
              {{ msg.instrument.mixer.reverbTitle }}
            </h2>
          </div>
          <span class="text-xs font-mono font-semibold tabular-nums text-[var(--brand-ink)] shrink-0">
            {{ Math.round(instrumentStore.reverbWet * 100) }}%
          </span>
        </div>

        <div class="grid grid-cols-5 gap-1">
          <button
            v-for="rp in REVERB_PRESETS"
            :key="rp.id"
            type="button"
            :aria-pressed="instrumentStore.reverbPreset === rp.id"
            class="min-h-[32px] py-0.5 px-1 rounded-lg text-[11px] lg:text-[12px] font-semibold leading-tight flex items-center justify-center text-center transition-colors press-feedback focus-ring"
            :style="
              instrumentStore.reverbPreset === rp.id
                ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
            "
            @click="instrumentStore.setReverbPreset(rp.id)"
          >
            {{ msg.instrument.reverbPresets[rp.id] }}
          </button>
        </div>

        <div class="flex items-center gap-2.5">
          <span class="text-[11px] lg:text-[12px] text-[var(--text-muted)] shrink-0">
            {{ msg.instrument.reverbWetLabel }}
          </span>
          <input
            type="range"
            min="0"
            max="0.8"
            step="0.02"
            :value="instrumentStore.reverbWet"
            :aria-label="msg.instrument.reverbWetLabel"
            class="flex-1 studio-slider"
            :style="{
              background: sliderFillBg(instrumentStore.reverbWet, 0, 0.8),
            }"
            @input="
              instrumentStore.setReverbWet(Number(($event.target as HTMLInputElement).value))
            "
          />
        </div>
      </section>

      <!-- 3 段自定义 EQ + 机械声微调 -->
      <section class="editorial-desk-panel p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <AudioLines class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
            <h2 class="text-[13.5px] lg:text-[14.5px] font-semibold text-[var(--text-main)] truncate">
              {{ msg.instrument.mixer.sculptTitle }}
            </h2>
          </div>
          <div class="w-[165px] shrink-0">
            <SegmentedControl
              :model-value="instrumentStore.toneProfile"
              :options="toneProfileOptions"
              :aria-label="msg.instrument.toneProfileTitle"
              size="sm"
              @update:model-value="
                engineRuntime.instrument.unlockSync();
                instrumentStore.setToneProfile($event as PianoToneProfile);
              "
            />
          </div>
        </div>

        <div
          class="pt-2 border-t space-y-1.5"
          :style="{ borderColor: 'var(--rule-editorial)' }"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-[12px] font-semibold text-[var(--text-main)]">
              {{ msg.instrument.mixer.eqTitle }}
            </span>
            <button
              type="button"
              data-testid="mixer-eq-reset-btn"
              class="h-7 px-2.5 rounded-full border text-[11px] font-semibold press-feedback focus-ring"
              :style="{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--rule-editorial)',
                color: 'var(--text-body)',
              }"
              @click="instrumentStore.resetCustomEqOffset()"
            >
              {{ msg.instrument.mixer.eqResetBtn }}
            </button>
          </div>

          <div v-for="band in eqRows" :key="band.key" class="flex items-center gap-2">
            <span
              class="w-[96px] shrink-0 text-[11.5px] lg:text-[12px] text-[var(--text-body)] font-medium truncate"
              @dblclick="instrumentStore.setCustomEqOffset({ [band.key]: 0 })"
            >
              {{ band.label }}
            </span>
            <input
              type="range"
              min="-6"
              max="6"
              step="0.5"
              :data-testid="`mixer-eq-${band.key}`"
              :value="instrumentStore.customEqOffset[band.key]"
              :aria-label="band.label"
              class="flex-1 min-w-0 studio-slider"
              :style="{
                background: sliderFillBg(instrumentStore.customEqOffset[band.key], -6, 6),
              }"
              @input="
                instrumentStore.setCustomEqOffset({
                  [band.key]: Number(($event.target as HTMLInputElement).value),
                })
              "
            />
            <span class="w-[54px] text-right text-[11px] font-mono tabular-nums font-semibold text-[var(--brand-ink)] shrink-0">
              {{ formatDb(instrumentStore.customEqOffset[band.key]) }}
            </span>
          </div>
        </div>

        <div
          class="pt-2 border-t space-y-1.5"
          :style="{ borderColor: 'var(--rule-editorial)' }"
        >
          <div class="text-[12px] font-semibold text-[var(--text-main)]">
            {{ msg.instrument.mixer.mechanicalTitle }}
          </div>

          <div v-for="item in mechanicalRows" :key="item.key" class="flex items-center gap-2">
            <span
              class="w-[96px] shrink-0 text-[11.5px] lg:text-[12px] text-[var(--text-body)] font-medium truncate"
              @dblclick="instrumentStore.setMechanicalNoiseLevel(item.key, item.defaultVal)"
            >
              {{ item.label }}
            </span>
            <input
              type="range"
              min="0"
              max="1.5"
              step="0.05"
              :data-testid="`mixer-mech-${item.key}`"
              :value="instrumentStore.mechanicalNoise[item.key]"
              :aria-label="item.label"
              class="flex-1 min-w-0 studio-slider"
              :style="{
                background: sliderFillBg(instrumentStore.mechanicalNoise[item.key], 0, 1.5),
              }"
              @input="
                instrumentStore.setMechanicalNoiseLevel(
                  item.key,
                  Number(($event.target as HTMLInputElement).value)
                )
              "
            />
            <span class="w-[54px] text-right text-[11px] font-mono tabular-nums font-semibold text-[var(--brand-ink)] shrink-0">
              {{ Math.round(instrumentStore.mechanicalNoise[item.key] * 100) }}%
            </span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

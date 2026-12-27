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

function meterColorStyle(level: number): Record<string, string> {
  const pct = Math.max(0, Math.min(100, Math.round(level * 100)));
  const bg =
    level >= 0.88
      ? 'linear-gradient(90deg, #16A34A 0%, #F59E0B 68%, #DC2626 100%)'
      : level >= 0.55
        ? 'linear-gradient(90deg, #16A34A 0%, #FF6B2C 100%)'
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
    subtitle: string;
    trackId?: 1 | 2;
    dimmed?: boolean;
  }>
>(() => [
  {
    key: 'primary',
    label: msg.instrument.mixer.primaryChannel,
    subtitle: msg.instrument.timbreNames[instrumentStore.routing.primaryInstrument],
  },
  {
    key: 'secondary',
    label: msg.instrument.mixer.secondaryChannel,
    subtitle: secondarySubtitle.value,
    dimmed: !isSecondaryActive.value,
  },
  {
    key: 'track1',
    label: msg.instrument.mixer.track1Channel,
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
    <!-- 卡片 A（7 栏）：分轨推子台与立体声实时电平表 -->
    <section
      data-testid="mixer-channel-strips"
      class="md:col-span-7 piano-card p-3.5 lg:p-3 space-y-3"
    >
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <SlidersHorizontal class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
            <h2 class="text-[14px] lg:text-[15.5px] font-semibold text-[var(--text-main)] truncate">
              {{ msg.instrument.mixer.channelsTitle }}
            </h2>
          </div>
          <p class="text-[11px] lg:text-[13px] text-[var(--text-body)] mt-0.5">
            {{ msg.instrument.mixer.channelsSubtitle }}
          </p>
        </div>
      </div>

      <!-- 顶部立体声输出电平表（L / R Peak Meter） -->
      <div
        class="rounded-2xl p-2.5 lg:p-3 space-y-1.5"
        :style="{ backgroundColor: 'var(--bg-subtle)' }"
      >
        <div class="flex items-center justify-between text-[11px] lg:text-[12px] text-[var(--text-muted)]">
          <span class="font-medium">{{ msg.instrument.mixer.meterLabel }}</span>
          <span v-if="prefersReducedMotion" class="text-[11px]">
            {{ msg.instrument.mixer.meterReducedMotionHint }}
          </span>
          <span v-else class="tabular-nums">
            L {{ Math.round(peakLeft * 100) }}% · R {{ Math.round(peakRight * 100) }}%
          </span>
        </div>

        <div class="space-y-1.5" role="status" :aria-label="msg.instrument.mixer.meterLabel">
          <div class="flex items-center gap-2">
            <span class="w-3 text-[11px] font-semibold text-[var(--text-muted)] shrink-0">L</span>
            <div
              class="flex-1 h-2 rounded-full overflow-hidden"
              :style="{ backgroundColor: 'var(--bg-card)' }"
            >
              <div
                class="h-full rounded-full transition-[width] duration-75"
                :style="meterColorStyle(prefersReducedMotion ? 0 : peakLeft)"
              />
            </div>
          </div>
          <div class="flex items-center gap-2">
            <span class="w-3 text-[11px] font-semibold text-[var(--text-muted)] shrink-0">R</span>
            <div
              class="flex-1 h-2 rounded-full overflow-hidden"
              :style="{ backgroundColor: 'var(--bg-card)' }"
            >
              <div
                class="h-full rounded-full transition-[width] duration-75"
                :style="meterColorStyle(prefersReducedMotion ? 0 : peakRight)"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- 4 路分轨推子 + 第 5 路总线 Master -->
      <div class="space-y-2.5">
        <div
          v-for="row in channelRows"
          :key="row.key"
          class="rounded-2xl px-3 py-2 space-y-1"
          :class="row.dimmed ? 'opacity-75' : ''"
          :style="{ backgroundColor: 'var(--bg-subtle)' }"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0 flex-1" @dblclick="resetChannel(row.key)">
              <div class="text-[12.5px] lg:text-[13.5px] font-semibold text-[var(--text-main)] truncate">
                {{ row.label }}
              </div>
              <div class="text-[11px] lg:text-[12px] text-[var(--text-muted)] truncate">
                {{ row.subtitle }}
              </div>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              <button
                v-if="row.trackId"
                type="button"
                class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center press-feedback focus-ring"
                :style="{
                  backgroundColor: 'var(--bg-card)',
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
                  class="w-3.5 h-3.5 lg:w-4 lg:h-4"
                />
                <Volume2 v-else class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
              </button>

              <button
                type="button"
                class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center press-feedback focus-ring text-[var(--text-muted)]"
                :style="{ backgroundColor: 'var(--bg-card)' }"
                :aria-label="`${msg.instrument.mixer.resetChannelAria}: ${row.label}`"
                @click="resetChannel(row.key)"
              >
                <RotateCcw class="w-3.5 h-3.5" />
              </button>

              <span class="min-w-[44px] text-right text-xs lg:text-[13px] font-semibold tabular-nums text-[var(--brand-ink)]">
                {{ Math.round(instrumentStore.channelGains[row.key] * 100) }}%
              </span>
            </div>
          </div>

          <div class="min-h-[36px] flex items-center">
            <input
              type="range"
              min="0"
              max="1.5"
              step="0.02"
              :data-testid="`mixer-fader-${row.key}`"
              :value="instrumentStore.channelGains[row.key]"
              :aria-label="row.label"
              class="w-full studio-slider"
              :style="{
                background: sliderFillBg(instrumentStore.channelGains[row.key], 0, 1.5),
              }"
              @input="handleChannelInput(row.key, Number(($event.target as HTMLInputElement).value))"
            />
          </div>
        </div>

        <!-- 第 5 路：总线 Master 音量 -->
        <div
          class="rounded-2xl px-3 py-2 space-y-1 border"
          :style="{ backgroundColor: 'var(--brand-soft)', borderColor: 'transparent' }"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0 flex-1" @dblclick="resetMasterVolume">
              <div class="text-[12.5px] lg:text-[13.5px] font-semibold text-[var(--brand-ink)] truncate">
                {{ msg.instrument.mixer.masterChannel }}
              </div>
              <div class="text-[11px] lg:text-[12px] text-[var(--text-body)] truncate">
                {{ msg.instrument.mixer.masterSubtitle }}
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center press-feedback focus-ring text-[var(--brand-ink)]"
                :style="{ backgroundColor: 'var(--bg-card)' }"
                :aria-label="`${msg.instrument.mixer.resetChannelAria}: ${msg.instrument.mixer.masterChannel}`"
                @click="resetMasterVolume"
              >
                <RotateCcw class="w-3.5 h-3.5" />
              </button>
              <span class="min-w-[44px] text-right text-xs lg:text-[13px] font-bold tabular-nums text-[var(--brand-ink)]">
                {{ Math.round(localMasterVolume * 100) }}%
              </span>
            </div>
          </div>
          <div class="min-h-[36px] flex items-center">
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              data-testid="mixer-fader-master"
              :value="localMasterVolume"
              :aria-label="msg.instrument.mixer.masterChannel"
              class="w-full studio-slider"
              :style="{
                background: sliderFillBg(localMasterVolume, 0, 1),
              }"
              @input="handleMasterInput(Number(($event.target as HTMLInputElement).value))"
              @change="handleMasterCommit"
            />
          </div>
        </div>
      </div>

      <!-- 底部轻量操作栏 -->
      <div class="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          data-testid="mixer-preview-btn"
          class="flex-1 h-10 rounded-2xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback focus-ring"
          :style="{ backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }"
          @click="handlePreviewMix"
        >
          <Play class="w-3.5 h-3.5 lg:w-4 lg:h-4 fill-current" />
          <span>{{ msg.instrument.mixer.previewMixBtn }}</span>
        </button>

        <button
          type="button"
          data-testid="mixer-reset-btn"
          class="h-10 px-4 rounded-2xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback focus-ring"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          @click="handleResetMix"
        >
          <RotateCcw class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
          <span>{{ msg.instrument.mixer.resetMixBtn }}</span>
        </button>
      </div>
    </section>

    <!-- 右栏（5 栏）：卡片 B 音乐厅真实空间混响 + 卡片 C 钢琴声学雕塑 -->
    <div class="md:col-span-5 flex flex-col gap-3 md:gap-2.5">
      <!-- 卡片 B：空间混响 -->
      <section class="piano-card p-3.5 lg:p-3 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <Waves class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
            <h2 class="text-[14px] lg:text-[15px] font-semibold text-[var(--text-main)] truncate">
              {{ msg.instrument.mixer.reverbTitle }}
            </h2>
          </div>
          <span class="text-xs lg:text-[13.5px] font-semibold tabular-nums text-[var(--brand-ink)] shrink-0">
            {{ Math.round(instrumentStore.reverbWet * 100) }}%
          </span>
        </div>

        <div class="grid grid-cols-5 gap-1 lg:gap-1.5">
          <button
            v-for="rp in REVERB_PRESETS"
            :key="rp.id"
            type="button"
            :aria-pressed="instrumentStore.reverbPreset === rp.id"
            class="min-h-[36px] py-1 px-1 lg:px-1.5 rounded-xl text-[11.5px] lg:text-[12.5px] font-semibold leading-[1.15] flex items-center justify-center text-center transition-colors press-feedback focus-ring"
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

        <div class="space-y-0.5">
          <div class="flex items-center justify-between text-[11px] lg:text-[13px] text-[var(--text-muted)]">
            <span>{{ msg.instrument.reverbWetLabel }}</span>
          </div>
          <div class="min-h-[36px] flex items-center">
            <input
              type="range"
              min="0"
              max="0.8"
              step="0.02"
              :value="instrumentStore.reverbWet"
              :aria-label="msg.instrument.reverbWetLabel"
              class="w-full studio-slider"
              :style="{
                background: sliderFillBg(instrumentStore.reverbWet, 0, 0.8),
              }"
              @input="
                instrumentStore.setReverbWet(Number(($event.target as HTMLInputElement).value))
              "
            />
          </div>
        </div>
      </section>

      <!-- 卡片 C：钢琴声学雕塑（3 段自定义 EQ + 机械共鸣细节） -->
      <section class="piano-card p-3.5 lg:p-3 space-y-3">
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <AudioLines class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
              <h2 class="text-[14px] lg:text-[15px] font-semibold text-[var(--text-main)] truncate">
                {{ msg.instrument.mixer.sculptTitle }}
              </h2>
            </div>
          </div>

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

        <!-- 3 段精细 EQ 偏移 -->
        <div
          class="pt-2.5 border-t space-y-2"
          :style="{ borderColor: 'var(--border-card)' }"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-[12px] lg:text-[13.5px] font-semibold text-[var(--text-main)]">
              {{ msg.instrument.mixer.eqTitle }}
            </span>
            <button
              type="button"
              data-testid="mixer-eq-reset-btn"
              class="h-8 px-2.5 rounded-full text-[11px] lg:text-[12px] font-semibold press-feedback focus-ring"
              :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }"
              @click="instrumentStore.resetCustomEqOffset()"
            >
              {{ msg.instrument.mixer.eqResetBtn }}
            </button>
          </div>

          <div v-for="band in eqRows" :key="band.key" class="space-y-0.5">
            <div class="flex items-center justify-between text-[11.5px] lg:text-[13px]">
              <span
                class="text-[var(--text-body)] font-medium"
                @dblclick="instrumentStore.setCustomEqOffset({ [band.key]: 0 })"
              >
                {{ band.label }}
              </span>
              <span class="tabular-nums font-semibold text-[var(--brand-ink)]">
                {{ formatDb(instrumentStore.customEqOffset[band.key]) }}
              </span>
            </div>
            <div class="min-h-[36px] flex items-center">
              <input
                type="range"
                min="-6"
                max="6"
                step="0.5"
                :data-testid="`mixer-eq-${band.key}`"
                :value="instrumentStore.customEqOffset[band.key]"
                :aria-label="band.label"
                class="w-full studio-slider"
                :style="{
                  background: sliderFillBg(instrumentStore.customEqOffset[band.key], -6, 6),
                }"
                @input="
                  instrumentStore.setCustomEqOffset({
                    [band.key]: Number(($event.target as HTMLInputElement).value),
                  })
                "
              />
            </div>
          </div>
        </div>

        <!-- 机械细节微调 -->
        <div
          class="pt-2.5 border-t space-y-2"
          :style="{ borderColor: 'var(--border-card)' }"
        >
          <div class="text-[12px] lg:text-[13.5px] font-semibold text-[var(--text-main)]">
            {{ msg.instrument.mixer.mechanicalTitle }}
          </div>

          <div v-for="item in mechanicalRows" :key="item.key" class="space-y-0.5">
            <div class="flex items-center justify-between text-[11.5px] lg:text-[13px]">
              <span
                class="text-[var(--text-body)] font-medium"
                @dblclick="instrumentStore.setMechanicalNoiseLevel(item.key, item.defaultVal)"
              >
                {{ item.label }}
              </span>
              <span class="tabular-nums font-semibold text-[var(--brand-ink)]">
                {{ Math.round(instrumentStore.mechanicalNoise[item.key] * 100) }}%
              </span>
            </div>
            <div class="min-h-[36px] flex items-center">
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                :data-testid="`mixer-mech-${item.key}`"
                :value="instrumentStore.mechanicalNoise[item.key]"
                :aria-label="item.label"
                class="w-full studio-slider"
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
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

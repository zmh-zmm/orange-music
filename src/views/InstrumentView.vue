<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  Archive,
  ArrowRight,
  AudioLines,
  Bell,
  BookmarkPlus,
  Drum,
  Layers,
  Mic,
  Piano,
  Play,
  RotateCcw,
  Sliders,
  Split,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Waves,
  Zap,
} from 'lucide-vue-next';
import PianoKeyboard from '../components/PianoKeyboard.vue';
import StudioMixerPanel from '../components/StudioMixerPanel.vue';
import SegmentedControl, { type SegmentOption } from '../components/ui/SegmentedControl.vue';
import ToggleSwitch from '../components/ui/ToggleSwitch.vue';
import {
  DEFAULT_MEMORY_PRESETS,
  INSTRUMENT_CATALOG,
  REVERB_PRESETS,
  type InstrumentId,
  type MemoryPresetId,
  type PianoToneProfile,
} from '../config/audio';
import { midiToPitchName } from '../engine/score/musicxml-parser';
import { formatActiveStudioSummary, useLocale, useMessages } from '../i18n';
import { engineRuntime, useDeviceStore } from '../stores/device';
import { useInstrumentStore } from '../stores/instrument';
import { useLibraryStore } from '../stores/library';
import { useUiStore } from '../stores/ui';

const route = useRoute();
const router = useRouter();
const msg = useMessages();
const { locale } = useLocale();
const deviceStore = useDeviceStore();
const instrumentStore = useInstrumentStore();
const libraryStore = useLibraryStore();
const uiStore = useUiStore();

const activeStudioTab = ref<'instruments' | 'mixer'>(
  route.query.tab === 'mixer' ? 'mixer' : 'instruments'
);

const studioTabOptions = computed<SegmentOption[]>(() => [
  { value: 'instruments', label: msg.instrument.tabInstruments },
  { value: 'mixer', label: msg.instrument.tabMixer },
]);

function setStudioTab(val: string): void {
  const next: 'instruments' | 'mixer' = val === 'mixer' ? 'mixer' : 'instruments';
  activeStudioTab.value = next;
  if (route.query.tab !== (next === 'mixer' ? 'mixer' : undefined)) {
    const nextQuery = { ...route.query };
    if (next === 'mixer') {
      nextQuery.tab = 'mixer';
    } else {
      delete nextQuery.tab;
    }
    void router.replace({ query: nextQuery });
  }
}

watch(
  () => route.query.tab,
  (tab) => {
    activeStudioTab.value = tab === 'mixer' ? 'mixer' : 'instruments';
  }
);

const savePresetMode = ref(false);
const savingToArchive = ref(false);
const archiveTitleInput = ref('');
const dualTrackSectionRef = ref<HTMLElement | null>(null);
let longPressTimer: number | null = null;
let longPressTriggered = false;
let longPressStartX = 0;
let longPressStartY = 0;

const splitPointPresets = [48, 55, 60, 64, 67];

const timbreIcons: Record<InstrumentId, typeof Piano> = {
  grand_piano: Piano,
  electric_piano: Zap,
  strings: AudioLines,
  organ: Sliders,
  celesta: Bell,
  percussion: Drum,
};

const statusBadge = computed(() => {
  const st = instrumentStore.sampleStatus;
  if (st === 'ready') {
    if (instrumentStore.routing.primaryInstrument === 'grand_piano') {
      if (instrumentStore.hdLayersReady) {
        return {
          text: msg.instrument.statusReady3Layer,
          style: { backgroundColor: 'var(--color-correct-bg)', color: 'var(--color-correct)' },
        };
      }
      if (instrumentStore.hdProgress < 100) {
        return {
          text: `${msg.instrument.statusEnhancingPrefix} ${instrumentStore.hdProgress}%`,
          style: { backgroundColor: 'var(--color-correct-bg)', color: 'var(--color-correct)' },
        };
      }
    }
    return {
      text: msg.instrument.statusReady,
      style: { backgroundColor: 'var(--color-correct-bg)', color: 'var(--color-correct)' },
    };
  }
  if (st === 'loading') {
    return {
      text: `${msg.instrument.statusLoading} ${instrumentStore.sampleProgress}%`,
      style: { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' },
    };
  }
  if (st === 'fallback') {
    return {
      text: msg.instrument.statusFallback,
      style: { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' },
    };
  }
  return {
    text: msg.instrument.statusIdle,
    style: { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' },
  };
});

const toneProfileOptions = computed<SegmentOption[]>(() => [
  { value: 'warm', label: msg.instrument.toneProfiles.warm },
  { value: 'balanced', label: msg.instrument.toneProfiles.balanced },
  { value: 'bright', label: msg.instrument.toneProfiles.bright },
]);

const activeStudioSummary = computed(() =>
  formatActiveStudioSummary(
    instrumentStore.routing,
    instrumentStore.reverbPreset,
    instrumentStore.reverbWet,
    msg
  )
);

const hasRecordedNotes = computed(
  () => instrumentStore.track1.noteCount > 0 || instrumentStore.track2.noteCount > 0
);

const hasUnmutedAudio = computed(
  () =>
    (!instrumentStore.track1.muted && instrumentStore.track1.noteCount > 0) ||
    (!instrumentStore.track2.muted && instrumentStore.track2.noteCount > 0)
);

const allRecordedTracksMuted = computed(
  () => hasRecordedNotes.value && !hasUnmutedAudio.value
);

const keyboardRoutingSummary = computed(() => {
  const primary = msg.instrument.timbreNames[instrumentStore.routing.primaryInstrument];
  const hasLayer =
    instrumentStore.routing.layerEnabled &&
    instrumentStore.routing.layerInstrument !== instrumentStore.routing.primaryInstrument;
  const rightPart = hasLayer
    ? `${primary} + ${msg.instrument.timbreNames[instrumentStore.routing.layerInstrument]}`
    : primary;
  if (instrumentStore.routing.splitEnabled) {
    return `${msg.instrument.splitShortLeft}: ${msg.instrument.timbreNames[instrumentStore.routing.leftInstrument]} | ${msg.instrument.splitShortRight}: ${rightPart}`;
  }
  return rightPart;
});

const showSplitC3Hint = computed(
  () =>
    instrumentStore.routing.splitEnabled &&
    activeStudioRange.value === '37' &&
    deviceStore.keyboardOctaveShift === 0 &&
    instrumentStore.routing.splitPointMidi <= 48
);

function formatTrackDuration(ms: number): string {
  if (ms <= 0) return '0:00';
  const sec = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getPresetTitle(id: MemoryPresetId): string {
  const preset = instrumentStore.presets.find((p) => p.id === id);
  if (!preset) return id;
  const factory = DEFAULT_MEMORY_PRESETS.find((p) => p.id === id);
  const matchesFactory =
    factory &&
    factory.primaryInstrument === preset.primaryInstrument &&
    factory.layerEnabled === preset.layerEnabled &&
    factory.layerInstrument === preset.layerInstrument &&
    factory.splitEnabled === preset.splitEnabled &&
    factory.leftInstrument === preset.leftInstrument &&
    factory.reverbPreset === preset.reverbPreset;
  if (matchesFactory) {
    return locale.value === 'en-US' ? preset.nameEn : preset.nameZh;
  }
  const primary = msg.instrument.timbreNames[preset.primaryInstrument];
  if (preset.layerEnabled && preset.layerInstrument !== preset.primaryInstrument) {
    return `${primary}+${msg.instrument.timbreNames[preset.layerInstrument]}`;
  }
  if (preset.splitEnabled) {
    return `${primary}${msg.instrument.presetSplitSuffix}`;
  }
  return primary;
}

function toggleSavePresetMode(): void {
  savePresetMode.value = !savePresetMode.value;
}

async function handleResetPresets(e?: MouseEvent): Promise<void> {
  blurIfMouseClick(e);
  savePresetMode.value = false;
  await instrumentStore.resetPresetsToDefault();
  uiStore.showToast(msg.instrument.presetsResetToast, 'info', 1600);
}

function handlePresetPointerDown(id: MemoryPresetId, e: PointerEvent): void {
  if (e.button !== 0) return;
  clearLongPress();
  longPressTriggered = false;
  longPressStartX = e.clientX;
  longPressStartY = e.clientY;
  if (typeof window === 'undefined') return;
  longPressTimer = window.setTimeout(async () => {
    longPressTriggered = true;
    await instrumentStore.saveCurrentToPreset(id);
    savePresetMode.value = false;
    uiStore.showToast(`${msg.instrument.presetSavedToast} ${id}`, 'success', 1600);
  }, 550);
}

function handlePresetPointerMove(e: PointerEvent): void {
  if (longPressTimer === null) return;
  if (Math.hypot(e.clientX - longPressStartX, e.clientY - longPressStartY) > 8) {
    clearLongPress();
  }
}

function clearLongPress(): void {
  if (longPressTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(longPressTimer);
    longPressTimer = null;
  }
}

function blurIfMouseClick(e?: Event): void {
  if (e && 'detail' in e && (e as MouseEvent).detail > 0) {
    (e.currentTarget as HTMLElement | null)?.blur();
  }
}

async function handlePresetClick(id: MemoryPresetId, e?: MouseEvent): Promise<void> {
  blurIfMouseClick(e);
  engineRuntime.instrument.unlockSync();
  clearLongPress();
  if (longPressTriggered) {
    longPressTriggered = false;
    return;
  }
  if (savePresetMode.value) {
    await instrumentStore.saveCurrentToPreset(id);
    savePresetMode.value = false;
    uiStore.showToast(`${msg.instrument.presetSavedToast} ${id}`, 'success', 1600);
    return;
  }
  instrumentStore.applyPreset(id);
  uiStore.showToast(`${msg.instrument.presetAppliedToast} ${id}`, 'info', 1400);
}

function stepOctave(delta: number): void {
  const next = Math.max(-2, Math.min(2, deviceStore.keyboardOctaveShift + delta));
  deviceStore.setOctaveShift(next);
  void libraryStore.updateSettings({ keyboardOctaveShift: next });
}

function handleSelectPrimaryInstrument(id: InstrumentId, e?: MouseEvent): void {
  blurIfMouseClick(e);
  engineRuntime.instrument.unlockSync();
  instrumentStore.selectPrimaryInstrument(id, true);
}

function handleToggleRecord(trackId: 1 | 2, e?: MouseEvent): void {
  blurIfMouseClick(e);
  engineRuntime.instrument.unlockSync();
  if (instrumentStore.recordingTrackId === trackId) {
    instrumentStore.stopTrackRecord();
  } else {
    void instrumentStore.startTrackRecord(trackId);
  }
}

function handleCombinedPlaybackClick(e?: MouseEvent): void {
  blurIfMouseClick(e);
  void instrumentStore.startCombinedPlayback();
}

async function handleSaveArchive(): Promise<void> {
  if (savingToArchive.value) return;
  if (!hasUnmutedAudio.value) {
    uiStore.showToast(
      allRecordedTracksMuted.value
        ? msg.instrument.allTracksMutedHint
        : msg.instrument.archiveEmptyWarn,
      'warning'
    );
    return;
  }
  savingToArchive.value = true;
  try {
    const title = archiveTitleInput.value.trim() || msg.instrument.freestyleTitleDefault;
    const ok = await instrumentStore.saveRecordingToArchive(title);
    if (ok) {
      archiveTitleInput.value = '';
      uiStore.showToast(msg.instrument.archiveSavedToast, 'success', 2200);
    } else {
      uiStore.showToast(msg.instrument.archiveEmptyWarn, 'warning');
    }
  } finally {
    savingToArchive.value = false;
  }
}

async function scrollToFocusSectionIfRequested(): Promise<void> {
  if (route.query.focus === 'recorder') {
    await nextTick();
    dualTrackSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

const studioRangeMode = ref<'37' | '88'>(
  uiStore.isDesktopLayout && !uiStore.isCoarseTouchDevice ? '88' : '37'
);
const userToggledStudioRange = ref(false);
const activeStudioRange = computed<'37' | '88'>(() => {
  if (uiStore.isWebStudioLayout) return studioRangeMode.value;
  return '37';
});

const isPinnedStudioViewport = computed(
  () => uiStore.isWebStudioLayout || uiStore.isCompactLandscape
);

function setStudioRangeMode(range: '37' | '88'): void {
  userToggledStudioRange.value = true;
  studioRangeMode.value = range;
}

watch(
  [() => uiStore.isDesktopLayout, () => uiStore.isCoarseTouchDevice],
  ([isDesktop, isTouch]) => {
    if (!userToggledStudioRange.value) {
      studioRangeMode.value = isDesktop && !isTouch ? '88' : '37';
    }
  }
);

watch(
  () => route.query.focus,
  () => {
    void scrollToFocusSectionIfRequested();
  }
);

let unmounted = false;

onMounted(async () => {
  unmounted = false;
  await instrumentStore.init();
  if (unmounted) return;
  deviceStore.initDrivers(libraryStore.settings.keyboardOctaveShift);
  instrumentStore.enterInstrumentConsole();
  await scrollToFocusSectionIfRequested();
});

onBeforeUnmount(() => {
  unmounted = true;
  clearLongPress();
  instrumentStore.leaveInstrumentConsole();
});
</script>

<template>
  <div
    class="w-full md:w-[94%] lg:w-[88%] xl:w-[82%] 2xl:w-[76%] max-w-[1800px] mx-auto px-3.5 md:px-4 lg:px-6"
    :class="
      uiStore.isCompactLandscape
        ? 'flex flex-col h-full min-h-0 gap-1.5 py-1.5'
        : isPinnedStudioViewport
          ? 'flex flex-col h-full min-h-0 gap-2 lg:gap-2.5 py-2 lg:py-2.5'
          : 'py-3 space-y-3'
    "
  >
    <!-- 0. 手机自然横屏（844x390）：单行 44px 极简控制条，隐藏长副标且 M1–M4 显示清晰短名不截断 -->
    <div
      v-if="uiStore.isCompactLandscape"
      data-testid="studio-compact-landscape-bar"
      class="shrink-0 min-h-[44px] flex items-center gap-1.5"
    >
      <div class="w-[144px] shrink-0" data-testid="studio-tab-switcher">
        <SegmentedControl
          :model-value="activeStudioTab"
          :options="studioTabOptions"
          :aria-label="`${msg.instrument.tabInstruments} / ${msg.instrument.tabMixer}`"
          size="sm"
          @update:model-value="setStudioTab"
        />
      </div>

      <div class="grid grid-cols-4 gap-1 flex-1 min-w-0">
        <button
          v-for="preset in instrumentStore.presets"
          :key="`ls-${preset.id}`"
          type="button"
          :data-testid="`preset-btn-${preset.id}`"
          :aria-pressed="instrumentStore.activePresetId === preset.id"
          class="min-h-[38px] px-1 rounded-xl text-xs font-bold tabular-nums text-center transition-colors press-feedback focus-ring"
          :style="
            savePresetMode
              ? {
                  backgroundColor: 'var(--brand-soft)',
                  color: 'var(--brand-ink)',
                  boxShadow: 'inset 0 0 0 1px var(--brand-primary)',
                }
              : instrumentStore.activePresetId === preset.id
                ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
          "
          @pointerdown="handlePresetPointerDown(preset.id, $event)"
          @pointermove="handlePresetPointerMove($event)"
          @pointerup="clearLongPress"
          @pointerleave="clearLongPress"
          @pointercancel="clearLongPress"
          @click="handlePresetClick(preset.id, $event)"
        >
          {{ preset.id }}
        </button>
      </div>

      <button
        type="button"
        class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 press-feedback focus-ring"
        :style="
          savePresetMode
            ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
            : { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
        "
        :aria-label="savePresetMode ? msg.instrument.savePresetPickHint : msg.instrument.savePresetBtn"
        :title="savePresetMode ? msg.instrument.savePresetPickHint : msg.instrument.savePresetBtn"
        @click="toggleSavePresetMode"
      >
        <BookmarkPlus class="w-4 h-4" />
      </button>

      <button
        type="button"
        class="h-10 px-2.5 rounded-xl inline-flex items-center gap-1 text-xs font-bold shrink-0 whitespace-nowrap press-feedback focus-ring"
        :style="{
          backgroundColor: 'var(--brand-soft)',
          color: 'var(--brand-ink)',
        }"
        @click="router.push('/practice')"
      >
        <Play class="w-3.5 h-3.5 fill-current" />
        <span>{{ msg.nav.tabPractice }}</span>
      </button>
    </div>

    <!-- 1. 桌面 / 平板 / 手机竖屏顶部区（shrink-0 绝不随中间工作区滚出首屏） -->
    <div v-else class="shrink-0 space-y-2">
      <div class="px-1 flex flex-col md:flex-row md:items-center md:justify-between gap-2 md:gap-4">
        <div class="space-y-0.5 min-w-0">
          <div class="flex items-center gap-2.5 lg:gap-3">
            <h1 class="text-[18px] md:font-display md:text-[1.45rem] lg:text-[1.5rem] font-bold tracking-tight text-[var(--text-main)] truncate">
              {{ msg.instrument.pageTitle }}
            </h1>
            <span
              class="px-2.5 py-1 lg:px-3 lg:py-1 rounded-full text-[11px] md:text-[0.8rem] font-semibold shrink-0 tabular-nums"
              :style="statusBadge.style"
            >
              {{ statusBadge.text }}
            </span>
          </div>
          <p class="text-xs md:text-[0.85rem] text-[var(--text-body)]">
            {{ msg.instrument.pageSubtitle }}
          </p>
        </div>

        <!-- 快捷联动入口（平板与桌面端右置） -->
        <button
          type="button"
          class="w-full md:w-auto md:min-w-[16rem] lg:min-w-[18rem] rounded-2xl px-3.5 py-2 md:px-4 md:py-2 flex items-center justify-between gap-3 text-left press-feedback"
          :style="{
            backgroundColor: 'var(--brand-soft)',
            color: 'var(--brand-ink)',
          }"
          @click="router.push('/practice')"
        >
          <div class="flex items-center gap-2 min-w-0 flex-1">
            <Play class="w-3.5 h-3.5 lg:w-4 lg:h-4 fill-current shrink-0" />
            <span class="text-xs md:text-[0.875rem] font-semibold leading-snug tabular-nums truncate">
              {{ activeStudioSummary }}
            </span>
          </div>
          <span class="inline-flex items-center gap-1 text-xs md:text-[0.875rem] font-bold shrink-0">
            <span>{{ msg.instrument.goPracticeBtn }}</span>
            <ArrowRight class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
          </span>
        </button>
      </div>

      <!-- 琴房双视图切换（乐器台 | 混音台） + 共用 M1-M4 记忆预设栏（切视图零闪烁零断音） -->
      <div class="flex flex-col md:flex-row md:items-center gap-2.5">
        <div class="w-full md:w-[220px] shrink-0" data-testid="studio-tab-switcher">
          <SegmentedControl
            :model-value="activeStudioTab"
            :options="studioTabOptions"
            :aria-label="`${msg.instrument.tabInstruments} / ${msg.instrument.tabMixer}`"
            size="sm"
            @update:model-value="setStudioTab"
          />
        </div>

        <section class="editorial-desk-panel flex-1 p-2 lg:px-3 lg:py-1.5 flex flex-col sm:flex-row sm:items-center gap-2">
          <div class="flex items-center justify-between sm:justify-start gap-2 shrink-0">
            <span class="text-xs lg:text-[13px] font-semibold text-[var(--text-body)] truncate">
              {{ msg.instrument.presetsTitle }}
            </span>
            <div class="flex items-center gap-1.5 shrink-0 sm:hidden">
              <button
                type="button"
                class="inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11.5px] font-medium shrink-0 press-feedback focus-ring"
                :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }"
                @click="handleResetPresets($event)"
              >
                <RotateCcw class="w-3 h-3" />
                <span>{{ msg.instrument.resetPresetsBtn }}</span>
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11.5px] font-semibold shrink-0 press-feedback focus-ring"
                :style="
                  savePresetMode
                    ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                    : { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
                "
                @click="toggleSavePresetMode"
              >
                <BookmarkPlus class="w-3.5 h-3.5" />
                <span>{{ savePresetMode ? msg.instrument.savePresetPickHint : msg.instrument.savePresetBtn }}</span>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-4 gap-1.5 flex-1 min-w-0">
            <button
              v-for="preset in instrumentStore.presets"
              :key="preset.id"
              type="button"
              :data-testid="`preset-btn-${preset.id}`"
              :aria-pressed="instrumentStore.activePresetId === preset.id"
              class="rounded-xl px-1.5 py-1.5 text-center transition-colors press-feedback focus-ring"
              :style="
                savePresetMode
                  ? {
                      backgroundColor: 'var(--brand-soft)',
                      color: 'var(--brand-ink)',
                      boxShadow: 'inset 0 0 0 1px var(--brand-primary)',
                    }
                  : instrumentStore.activePresetId === preset.id
                    ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                    : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
              "
              @pointerdown="handlePresetPointerDown(preset.id, $event)"
              @pointermove="handlePresetPointerMove($event)"
              @pointerup="clearLongPress"
              @pointerleave="clearLongPress"
              @pointercancel="clearLongPress"
              @click="handlePresetClick(preset.id, $event)"
            >
              <div class="text-xs lg:text-[13px] font-bold tabular-nums leading-none">{{ preset.id }}</div>
              <div
                class="text-[11px] lg:text-[11.5px] truncate mt-0.5 leading-tight"
                :class="
                  instrumentStore.activePresetId === preset.id && !savePresetMode
                    ? 'text-white font-medium'
                    : 'text-[var(--text-muted)]'
                "
              >
                {{ getPresetTitle(preset.id) }}
              </div>
            </button>
          </div>

          <div class="hidden sm:flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="reset-presets-btn"
              class="inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11.5px] lg:text-[12.5px] font-medium shrink-0 press-feedback focus-ring"
              :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }"
              @click="handleResetPresets($event)"
            >
              <RotateCcw class="w-3 h-3 lg:w-3.5 lg:h-3.5" />
              <span>{{ msg.instrument.resetPresetsBtn }}</span>
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-1 h-8 px-3 rounded-full text-[12px] lg:text-[12.5px] font-semibold shrink-0 press-feedback focus-ring"
              :style="
                savePresetMode
                  ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                  : { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
              "
              @click="toggleSavePresetMode"
            >
              <BookmarkPlus class="w-3.5 h-3.5" />
              <span>{{ savePresetMode ? msg.instrument.savePresetPickHint : msg.instrument.savePresetBtn }}</span>
            </button>
          </div>
        </section>
      </div>
    </div>

    <!-- 中部可滚动声学工作区（桌面/平板/手机横屏自动flex-1独立滚动，绝不挤掉底部常驻钢琴） -->
    <div :class="isPinnedStudioViewport ? 'flex-1 min-h-0 overflow-y-auto hairline-scroll pr-0.5' : ''">
    <!-- 混音台视图 -->
    <StudioMixerPanel v-if="activeStudioTab === 'mixer'" />

    <!-- 乐器台视图：平板与桌面双栏声学工作台（7:5 紧凑配比） -->
    <div v-else class="grid grid-cols-1 md:grid-cols-12 gap-3 lg:gap-3.5 md:items-start">
      <!-- 左栏（7 栏）：3. 6 大乐器音色库 + 4. 混响与音色性格 -->
      <div class="md:col-span-7 space-y-3 md:space-y-2.5 lg:space-y-2">

    <!-- 3. 2×3 乐器音色网格 -->
    <section class="piano-card p-3.5 lg:p-2.5 space-y-1.5">
      <div class="text-xs lg:text-[14px] font-semibold text-[var(--text-body)]">
        {{ msg.instrument.timbreGridTitle }}
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-3 gap-2">
        <button
          v-for="entry in INSTRUMENT_CATALOG"
          :key="entry.id"
          type="button"
          :aria-pressed="instrumentStore.routing.primaryInstrument === entry.id"
          class="rounded-2xl p-2.5 lg:p-2 flex items-center gap-2.5 text-left transition-all press-feedback focus-ring"
          :style="
            instrumentStore.routing.primaryInstrument === entry.id
              ? {
                  backgroundColor: 'var(--brand-soft)',
                  color: 'var(--brand-ink)',
                  boxShadow: 'inset 0 0 0 1.5px var(--brand-primary)',
                }
              : {
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-main)',
                }
          "
          @click="handleSelectPrimaryInstrument(entry.id, $event)"
        >
          <div
            class="w-9 h-9 lg:w-10 lg:h-10 rounded-xl flex items-center justify-center shrink-0"
            :style="
              instrumentStore.routing.primaryInstrument === entry.id
                ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                : { backgroundColor: 'var(--bg-card)', color: 'var(--brand-ink)' }
            "
          >
            <component :is="timbreIcons[entry.id]" class="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-[13px] lg:text-[15px] font-semibold truncate">
              {{ msg.instrument.timbreNames[entry.id] }}
            </div>
            <div class="text-[11px] lg:text-[13px] text-[var(--text-body)] truncate mt-0.5">
              {{ msg.instrument.timbreSubtitles[entry.id] }}
            </div>
          </div>
        </button>
      </div>
    </section>

    <!-- 4. 音乐厅空间混响 & 钢琴性格卡片 -->
    <section class="piano-card p-3.5 lg:p-2.5 space-y-2">
      <!-- 4.1 5 档空间混响 -->
      <div class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 lg:gap-2 min-w-0">
            <Waves class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
            <span class="text-[14px] lg:text-[15px] font-semibold text-[var(--text-main)] truncate">
              {{ msg.instrument.reverbTitle }}
            </span>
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
            class="min-h-[36px] lg:min-h-[34px] py-1 px-1 lg:px-2 rounded-xl text-[11.5px] lg:text-[13px] font-semibold leading-[1.15] flex items-center justify-center text-center transition-colors press-feedback focus-ring"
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

        <div class="space-y-1">
          <div class="flex items-center justify-between text-[11px] lg:text-[13.5px] text-[var(--text-muted)]">
            <span>{{ msg.instrument.reverbWetLabel }}</span>
          </div>
          <input
            type="range"
            min="0"
            max="0.8"
            step="0.02"
            :value="instrumentStore.reverbWet"
            :aria-label="msg.instrument.reverbWetLabel"
            class="w-full studio-slider"
            :style="{
              background: `linear-gradient(90deg, var(--brand-primary) ${Math.round((instrumentStore.reverbWet / 0.8) * 100)}%, var(--bg-subtle) ${Math.round((instrumentStore.reverbWet / 0.8) * 100)}%)`,
            }"
            @input="
              instrumentStore.setReverbWet(Number(($event.target as HTMLInputElement).value))
            "
          />
        </div>
      </div>

      <!-- 4.1.5 钢琴音色性格 3 档调音（温润 / 均衡 / 明亮） -->
      <div
        class="pt-2.5 lg:pt-3 border-t space-y-2"
        :style="{ borderColor: 'var(--border-card)' }"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="text-[12px] lg:text-[15px] font-semibold text-[var(--text-main)]">
            {{ msg.instrument.toneProfileTitle }}
          </span>
          <span class="text-[11px] lg:text-[12.5px] text-[var(--text-muted)] truncate">
            {{ msg.instrument.toneProfileBusHint }}
          </span>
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
    </section>
      </div>

    <!-- 右栏（5 栏）：Layer/Split 高级音色路由独立卡 + 5. 双轨自由录音台 -->
    <div class="md:col-span-5 flex flex-col gap-3 md:gap-2.5">
    <section class="piano-card p-3.5 lg:p-3 space-y-2.5">
      <!-- 4.2 双音色叠加 Layer -->
      <div class="space-y-2.5 lg:space-y-3">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-start gap-2 min-w-0 flex-1">
            <Layers class="w-4 h-4 lg:w-[18px] lg:h-[18px] shrink-0 mt-0.5" :style="{ color: 'var(--brand-ink)' }" />
            <div class="min-w-0 flex-1">
              <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                {{ msg.instrument.layerTitle }}
              </div>
              <div class="text-[11px] lg:text-[13.5px] text-[var(--text-body)] leading-snug">
                {{ msg.instrument.layerDesc }}
              </div>
            </div>
          </div>
          <ToggleSwitch
            :model-value="instrumentStore.routing.layerEnabled"
            :aria-label="msg.instrument.layerTitle"
            @update:model-value="instrumentStore.setLayerEnabled($event)"
          />
        </div>

        <div v-if="instrumentStore.routing.layerEnabled" class="space-y-2.5 pt-1">
          <div class="text-[11px] lg:text-[13.5px] font-medium text-[var(--text-muted)]">
            {{ msg.instrument.layerTimbreLabel }}
          </div>
          <div class="grid grid-cols-3 gap-1.5 lg:gap-2">
            <button
              v-for="entry in INSTRUMENT_CATALOG"
              :key="entry.id"
              type="button"
              :disabled="entry.id === instrumentStore.routing.primaryInstrument"
              :aria-pressed="instrumentStore.routing.layerInstrument === entry.id"
              class="h-9 min-h-[36px] px-1.5 lg:px-2.5 rounded-xl text-xs lg:text-[13.5px] font-semibold truncate text-center disabled:opacity-35 press-feedback focus-ring"
              :style="
                instrumentStore.routing.layerInstrument === entry.id
                  ? { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)', boxShadow: 'inset 0 0 0 1px var(--brand-primary)' }
                  : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
              "
              @click="instrumentStore.setLayerInstrument(entry.id)"
            >
              {{ msg.instrument.timbreNames[entry.id] }}
            </button>
          </div>

          <div class="space-y-1">
            <div class="flex items-center justify-between text-[11px] lg:text-[13.5px] text-[var(--text-muted)]">
              <span>{{ msg.instrument.layerMixLabel }}</span>
              <span class="tabular-nums">{{ Math.round(instrumentStore.routing.layerMix * 100) }}%</span>
            </div>
            <input
              type="range"
              min="0.1"
              max="1"
              step="0.05"
              :value="instrumentStore.routing.layerMix"
              :aria-label="msg.instrument.layerMixLabel"
              class="w-full studio-slider"
              :style="{
                background: `linear-gradient(90deg, var(--brand-primary) ${Math.round(((instrumentStore.routing.layerMix - 0.1) / 0.9) * 100)}%, var(--bg-subtle) ${Math.round(((instrumentStore.routing.layerMix - 0.1) / 0.9) * 100)}%)`,
              }"
              @input="
                instrumentStore.setLayerMix(Number(($event.target as HTMLInputElement).value))
              "
            />
          </div>
        </div>
      </div>

      <!-- 4.3 键盘分离 Split -->
      <div
        class="pt-3 lg:pt-4 border-t space-y-2.5 lg:space-y-3"
        :style="{ borderColor: 'var(--border-card)' }"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-start gap-2 min-w-0 flex-1">
            <Split class="w-4 h-4 lg:w-[18px] lg:h-[18px] shrink-0 mt-0.5" :style="{ color: 'var(--brand-ink)' }" />
            <div class="min-w-0 flex-1">
              <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                {{ msg.instrument.splitTitle }}
              </div>
              <div class="text-[11px] lg:text-[13.5px] text-[var(--text-body)] leading-snug">
                {{ msg.instrument.splitDesc }}
              </div>
            </div>
          </div>
          <ToggleSwitch
            :model-value="instrumentStore.routing.splitEnabled"
            :aria-label="msg.instrument.splitTitle"
            @update:model-value="instrumentStore.setSplitEnabled($event)"
          />
        </div>

        <div v-if="instrumentStore.routing.splitEnabled" class="space-y-2.5 pt-1">
          <div class="space-y-1.5">
            <div class="text-[11px] lg:text-[13.5px] font-medium text-[var(--text-muted)]">
              {{ msg.instrument.splitPointLabel }}
            </div>
            <div data-testid="split-point-grid" class="grid grid-cols-5 gap-1 lg:gap-1.5">
              <button
                v-for="midi in splitPointPresets"
                :key="midi"
                type="button"
                :aria-pressed="instrumentStore.routing.splitPointMidi === midi"
                class="h-9 px-1 lg:px-2 rounded-lg text-[11px] lg:text-[13px] font-semibold tabular-nums text-center press-feedback focus-ring"
                :style="
                  instrumentStore.routing.splitPointMidi === midi
                    ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                    : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
                "
                @click="instrumentStore.setSplitPointMidi(midi)"
              >
                {{ midiToPitchName(midi) }}
              </button>
            </div>
            <p
              v-if="showSplitC3Hint"
              class="text-[11px] text-[var(--brand-ink)] leading-snug"
            >
              {{ msg.instrument.splitC3Hint }}
            </p>
          </div>

          <div class="space-y-1">
            <div class="text-[11px] lg:text-[13.5px] font-medium text-[var(--text-muted)]">
              {{ msg.instrument.leftTimbreLabel }}
            </div>
            <div class="grid grid-cols-3 gap-1.5 lg:gap-2">
              <button
                v-for="entry in INSTRUMENT_CATALOG"
                :key="entry.id"
                type="button"
                :aria-pressed="instrumentStore.routing.leftInstrument === entry.id"
                class="h-9 min-h-[36px] px-1.5 lg:px-2.5 rounded-xl text-xs lg:text-[13.5px] font-semibold truncate text-center press-feedback focus-ring"
                :style="
                  instrumentStore.routing.leftInstrument === entry.id
                    ? { backgroundColor: 'var(--color-lh-bg)', color: 'var(--color-lh)', boxShadow: 'inset 0 0 0 1px var(--color-lh)' }
                    : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
                "
                @click="instrumentStore.setLeftInstrument(entry.id)"
              >
                {{ msg.instrument.timbreNames[entry.id] }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 5. 双轨自由录音控制台 -->
    <section
      id="dual-track-section"
      ref="dualTrackSectionRef"
      class="piano-card p-3.5 lg:p-3 flex flex-col gap-3"
    >
      <div class="space-y-3 lg:space-y-3.5">
        <div>
          <h2 class="text-[14px] lg:text-[17px] font-semibold text-[var(--text-main)]">
            {{ msg.instrument.recorderTitle }}
          </h2>
          <p class="text-[11px] lg:text-[13.5px] text-[var(--text-body)] mt-0.5">
            {{ msg.instrument.recorderSubtitle }}
          </p>
        </div>

        <div
          v-if="instrumentStore.recordingTrackId === 2 && instrumentStore.track1.noteCount > 0 && !instrumentStore.track1.muted"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13.5px] font-semibold"
          :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
        >
          {{ msg.instrument.overdubHint }}
        </div>

        <!-- Track 1 / Track 2 状态槽 -->
        <div class="space-y-2 lg:space-y-2.5">
          <div
            v-for="tItem in [
              { id: 1 as const, label: msg.instrument.track1Label, data: instrumentStore.track1 },
              { id: 2 as const, label: msg.instrument.track2Label, data: instrumentStore.track2 },
            ]"
            :key="tItem.id"
            class="rounded-2xl px-2.5 py-2 lg:px-3.5 lg:py-3 flex items-center justify-between gap-1.5 lg:gap-2"
            :style="
              instrumentStore.recordingTrackId === tItem.id
                ? { backgroundColor: 'var(--color-wrong-bg)', boxShadow: 'inset 0 0 0 1px var(--color-wrong)' }
                : { backgroundColor: 'var(--bg-subtle)' }
            "
          >
            <div class="min-w-0 flex-1">
              <div class="text-xs lg:text-[14.5px] font-semibold text-[var(--text-main)] truncate">
                {{ tItem.label }}
              </div>
              <div class="text-[11px] lg:text-[13px] text-[var(--text-muted)] tabular-nums mt-0.5 truncate">
                <template v-if="tItem.data.noteCount > 0 || instrumentStore.recordingTrackId === tItem.id">
                  {{ formatTrackDuration(tItem.data.durationMs) }} · {{ tItem.data.noteCount }} {{ msg.instrument.notesCountSuffix }}
                  · {{ msg.instrument.timbreNames[tItem.data.instrument] }}
                </template>
                <template v-else>{{ msg.instrument.trackEmpty }}</template>
              </div>
            </div>

            <div class="flex items-center gap-1 lg:gap-1.5 shrink-0">
              <button
                type="button"
                class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center press-feedback focus-ring"
                :style="{
                  backgroundColor: 'var(--bg-card)',
                  color: tItem.data.muted ? 'var(--text-muted)' : 'var(--text-main)',
                }"
                :aria-label="tItem.data.muted ? msg.instrument.unmuteTrackAria : msg.instrument.muteTrackAria"
                @click="instrumentStore.toggleTrackMute(tItem.id)"
              >
                <VolumeX v-if="tItem.data.muted" class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
                <Volume2 v-else class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
              </button>

              <button
                v-if="tItem.data.noteCount > 0"
                type="button"
                class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center press-feedback focus-ring text-[var(--text-muted)] hover:text-rose-600"
                :style="{ backgroundColor: 'var(--bg-card)' }"
                :aria-label="msg.common.clear"
                @click="instrumentStore.clearTrack(tItem.id)"
              >
                <Trash2 class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
              </button>

              <button
                type="button"
                class="h-9 min-h-[36px] min-w-[36px] px-2.5 lg:h-10 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center gap-1 press-feedback focus-ring"
                :style="
                  instrumentStore.recordingTrackId === tItem.id
                    ? { backgroundColor: '#DC2626', color: '#FFFFFF' }
                    : { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                "
                @click="handleToggleRecord(tItem.id, $event)"
              >
                <Square v-if="instrumentStore.recordingTrackId === tItem.id" class="w-3 h-3 lg:w-3.5 lg:h-3.5 fill-current" />
                <Mic v-else class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
                <span>
                  {{
                    instrumentStore.recordingTrackId === tItem.id
                      ? msg.instrument.stopRecordBtn
                      : msg.instrument.recordTrackBtn
                  }} T{{ tItem.id }}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 回放进度条 -->
      <div v-if="instrumentStore.isPlayingBack" class="space-y-1">
        <div
          class="w-full h-1.5 rounded-full overflow-hidden"
          :style="{ backgroundColor: 'var(--bg-subtle)' }"
        >
          <div
            class="h-full rounded-full transition-all duration-75"
            :style="{
              width: `${Math.min(100, (instrumentStore.playbackProgressMs / Math.max(1, instrumentStore.playbackDurationMs)) * 100)}%`,
              backgroundColor: 'var(--brand-primary)',
            }"
          />
        </div>
      </div>

      <!-- 作品命名框 + 合轨试听 + 存入档案 -->
      <div class="space-y-2.5 pt-0.5">
        <div
          v-if="allRecordedTracksMuted"
          data-testid="all-tracks-muted-hint"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13px] font-medium"
          :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
        >
          {{ msg.instrument.allTracksMutedHint }}
        </div>

        <input
          v-if="hasRecordedNotes"
          v-model="archiveTitleInput"
          type="text"
          :aria-label="msg.instrument.freestyleTitleDefault"
          :placeholder="msg.instrument.freestyleTitleDefault"
          class="w-full h-10 lg:h-11 rounded-xl px-3 text-[16px] md:text-[0.95rem] font-medium border focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/35"
          :style="{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-main)',
          }"
        />

        <div class="flex items-center gap-2 lg:gap-2.5">
          <button
            type="button"
            data-testid="combined-playback-btn"
            :disabled="!hasUnmutedAudio && !instrumentStore.isPlayingBack"
            class="flex-1 h-10 lg:h-11 rounded-2xl text-xs lg:text-[14.5px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 press-feedback focus-ring"
            :style="
              instrumentStore.isPlayingBack
                ? { backgroundColor: '#DC2626', color: '#FFFFFF' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
            "
            @click="handleCombinedPlaybackClick($event)"
          >
            <Square v-if="instrumentStore.isPlayingBack" class="w-3.5 h-3.5 lg:w-4 lg:h-4 fill-current" />
            <Play v-else class="w-3.5 h-3.5 lg:w-4 lg:h-4 fill-current" />
            <span>
              {{
                instrumentStore.isPlayingBack
                  ? msg.instrument.stopPlayBtn
                  : msg.instrument.combinedPlayBtn
              }}
            </span>
          </button>

          <button
            type="button"
            data-testid="save-archive-btn"
            :disabled="!hasUnmutedAudio || savingToArchive"
            class="flex-1 h-10 lg:h-11 rounded-2xl text-xs lg:text-[14.5px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 press-feedback focus-ring"
            :style="
              hasUnmutedAudio
                ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }
            "
            @click="handleSaveArchive"
          >
            <Archive class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>{{ msg.instrument.saveArchiveBtn }}</span>
          </button>
        </div>
      </div>
    </section>
    </div>
    </div>
    </div>

    <!-- 6. 底部固定常驻实时演奏键盘（桌面/平板/手机横屏固定视口底端永不卸载） + 八度调节 -->
    <div
      data-testid="instrument-bottom-keyboard"
      :class="
        isPinnedStudioViewport
          ? 'shrink-0 border-t border-[var(--rule-editorial)] pt-1.5 space-y-1'
          : 'space-y-2'
      "
    >
      <div class="flex items-center justify-between px-1 text-xs lg:text-[14px]">
        <span class="font-medium text-[var(--text-muted)] truncate pr-2">
          {{ keyboardRoutingSummary }}
        </span>
        <div class="flex items-center gap-1.5 lg:gap-2">
          <!-- 平板与桌面快捷 37 / 88 键切换 -->
          <div
            v-if="uiStore.isWebStudioLayout"
            data-testid="instrument-range-switcher"
            class="inline-flex items-center rounded-xl p-0.5 mr-1"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <button
              type="button"
              class="min-h-[36px] min-w-[36px] px-2.5 rounded-lg text-xs font-semibold press-feedback focus-ring"
              :style="
                studioRangeMode === '37'
                  ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                  : { color: 'var(--text-body)' }
              "
              @click="setStudioRangeMode('37')"
            >
              {{ msg.practice.range37Label }}
            </button>
            <button
              type="button"
              class="min-h-[36px] min-w-[36px] px-2.5 rounded-lg text-xs font-semibold press-feedback focus-ring"
              :style="
                studioRangeMode === '88'
                  ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                  : { color: 'var(--text-body)' }
              "
              @click="setStudioRangeMode('88')"
            >
              {{ msg.practice.range88Label }}
            </button>
          </div>
          <button
            type="button"
            data-testid="instrument-octave-down-btn"
            class="w-10 h-10 lg:w-9 lg:h-9 rounded-xl lg:text-[15px] font-bold press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', boxShadow: 'var(--shadow-card)' }"
            :aria-label="msg.instrument.octaveDownAria"
            @click="stepOctave(-1)"
          >
            -
          </button>
          <span class="min-w-[54px] lg:min-w-[66px] text-center text-[11px] lg:text-[13.5px] font-semibold tabular-nums text-[var(--text-main)]">
            {{ deviceStore.keyboardOctaveShift === 0 ? 'C4' : `${deviceStore.keyboardOctaveShift > 0 ? '+' : ''}${deviceStore.keyboardOctaveShift} ${msg.instrument.octaveLabel}` }}
          </span>
          <button
            type="button"
            data-testid="instrument-octave-up-btn"
            class="w-10 h-10 lg:w-9 lg:h-9 rounded-xl lg:text-[15px] font-bold press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', boxShadow: 'var(--shadow-card)' }"
            :aria-label="msg.instrument.octaveUpAria"
            @click="stepOctave(1)"
          >
            +
          </button>
        </div>
      </div>

      <PianoKeyboard
        mode="practice"
        :expected-next-notes="[]"
        :last-feedback="null"
        :range-mode="activeStudioRange"
        :is-expanded="uiStore.isWebStudioLayout"
        :show-black-key-labels="uiStore.showBlackKeyLabels"
        :studio-mode="true"
        :split-enabled="instrumentStore.routing.splitEnabled"
        :split-point-midi="instrumentStore.routing.splitPointMidi"
        :external-active-midis="instrumentStore.activePlaybackMidis"
      />
    </div>
  </div>
</template>

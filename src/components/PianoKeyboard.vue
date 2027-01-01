<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { EyeOff } from 'lucide-vue-next';
import type { PlayMode, ScoreNote } from '../engine/types';
import { midiToPitchName } from '../engine/score/musicxml-parser';
import { getKeyboardKeyHint } from '../engine/midi/keyboard-driver';
import { engineRuntime, useDeviceStore } from '../stores/device';
import { useUiStore } from '../stores/ui';
import { useMessages } from '../i18n';

interface Props {
  mode: PlayMode;
  expectedNextNotes: ScoreNote[];
  lastFeedback: {
    midi: number;
    judgment: 'correct' | 'wrong';
    timestampMs: number;
  } | null;
  rangeMode?: '37' | '88' | 'adaptive';
  adaptiveBounds?: { minMidi: number; maxMidi: number } | null;
  allowRangeToggle?: boolean;
  isExpanded?: boolean;
  enableLowKeyShortcuts?: boolean;
  idlePromptActive?: boolean;
  showBlackKeyLabels?: boolean;
  collapsible?: boolean;
  /** v0.2 乐器台扩展：自由即兴、Split 分界标示与合轨回放高亮 */
  studioMode?: boolean;
  splitEnabled?: boolean;
  splitPointMidi?: number;
  externalActiveMidis?: Set<number>;
}

const props = withDefaults(defineProps<Props>(), {
  rangeMode: '37',
  adaptiveBounds: null,
  allowRangeToggle: false,
  isExpanded: false,
  enableLowKeyShortcuts: true,
  idlePromptActive: false,
  showBlackKeyLabels: true,
  collapsible: false,
  studioMode: false,
  splitEnabled: false,
  splitPointMidi: 60,
});

const emit = defineEmits<{
  (e: 'hide'): void;
  (e: 'viewport-change', payload: { startRatio: number; endRatio: number }): void;
  (e: 'update:rangeMode', mode: 'adaptive' | '88'): void;
}>();

const msg = useMessages();

const deviceStore = useDeviceStore();
const uiStore = useUiStore();
const scrollTrackRef = ref<HTMLElement | null>(null);

const pressedNotesVersion = shallowRef(0);
const pressedMidisSet = new Set<number>();
const activePointers = new Map<number, number>();
const recentFeedbackMap = new Map<
  number,
  { judgment: 'correct' | 'wrong'; seq: number; timerId: number }
>();

let feedbackSeqCounter = 0;
let busUnsub: (() => void) | null = null;
let viewportResizeObserver: ResizeObserver | null = null;
let lastViewportStart = -1;
let lastViewportEnd = -1;

const isFullWidthStretch = computed(
  () => props.rangeMode === '88' || props.rangeMode === 'adaptive'
);

function emitViewportRatio(force = false): void {
  const track = scrollTrackRef.value;
  if (!track) return;
  if (isFullWidthStretch.value) {
    if (!force && lastViewportStart === 0 && lastViewportEnd === 1) return;
    lastViewportStart = 0;
    lastViewportEnd = 1;
    emit('viewport-change', { startRatio: 0, endRatio: 1 });
    return;
  }
  const sw = Math.max(1, track.scrollWidth);
  const cw = Math.max(1, track.clientWidth);
  const startRatio = Math.max(0, Math.min(1, track.scrollLeft / sw));
  const endRatio = Math.max(
    Math.min(1, startRatio + 0.05),
    Math.min(1, (track.scrollLeft + cw) / sw)
  );
  if (
    !force &&
    Math.abs(startRatio - lastViewportStart) < 0.0005 &&
    Math.abs(endRatio - lastViewportEnd) < 0.0005
  ) {
    return;
  }
  lastViewportStart = startRatio;
  lastViewportEnd = endRatio;
  emit('viewport-change', { startRatio, endRatio });
}

interface PianoKeyMeta {
  midi: number;
  isBlack: boolean;
  label: string;
  whiteIndexBefore: number;
}

const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function buildKeyRange(minMidi: number, maxMidi: number): {
  whiteKeys: PianoKeyMeta[];
  blackKeys: PianoKeyMeta[];
} {
  const whiteKeys: PianoKeyMeta[] = [];
  const blackKeys: PianoKeyMeta[] = [];
  let whiteCounter = 0;

  for (let midi = minMidi; midi <= maxMidi; midi++) {
    const pc = midi % 12;
    const octave = Math.floor(midi / 12) - 1;
    const isBlack = BLACK_SEMITONES.has(pc);
    const label = `${NOTE_NAMES[pc]}${octave}`;

    if (isBlack) {
      blackKeys.push({
        midi,
        isBlack: true,
        label,
        whiteIndexBefore: whiteCounter,
      });
    } else {
      whiteKeys.push({
        midi,
        isBlack: false,
        label,
        whiteIndexBefore: whiteCounter,
      });
      whiteCounter++;
    }
  }
  return { whiteKeys, blackKeys };
}

const range37 = buildKeyRange(48, 84); // 22 white keys (C3..C6)
const range88 = buildKeyRange(21, 108); // 52 white keys (A0..C8)

const range37Bounds = computed(() => {
  if (!props.studioMode) {
    return { minMidi: 48, maxMidi: 84 };
  }
  const rawMin = 48 + deviceStore.keyboardOctaveShift * 12;
  const minMidi = Math.max(21, Math.min(108 - 36, rawMin));
  return { minMidi, maxMidi: minMidi + 36 };
});

const activeBounds = computed(() => {
  if (props.rangeMode === '88') {
    return { minMidi: 21, maxMidi: 108 };
  }
  if (props.rangeMode === 'adaptive') {
    if (props.adaptiveBounds) {
      const minMidi = Math.max(21, Math.min(96, Math.round(props.adaptiveBounds.minMidi)));
      const maxMidi = Math.max(minMidi + 11, Math.min(108, Math.round(props.adaptiveBounds.maxMidi)));
      return { minMidi, maxMidi };
    }
    return { minMidi: 48, maxMidi: 84 };
  }
  return range37Bounds.value;
});

const activeRange = computed(() => {
  if (props.rangeMode === '88') return range88;
  const { minMidi, maxMidi } = activeBounds.value;
  if (minMidi === 48 && maxMidi === 84) return range37;
  return buildKeyRange(minMidi, maxMidi);
});
const whiteKeys = computed(() => activeRange.value.whiteKeys);
const blackKeys = computed(() => activeRange.value.blackKeys);
const totalWhites = computed(() => whiteKeys.value.length);

const whiteKeyPx = computed(() => (props.isExpanded ? 28 : 22));

const expectedHandMap = computed(() => {
  const map = new Map<number, 'left' | 'right'>();
  // 严格红线：测评模式绝不提前提示下一个应按的键
  if (props.mode === 'assessment') return map;
  for (const note of props.expectedNextNotes) {
    map.set(note.midi, note.hand);
  }
  return map;
});

const outOfRangeChip = computed<{ zone: 'low' | 'high'; pitch: string } | null>(() => {
  if (props.rangeMode === '88') return null;
  const { minMidi, maxMidi } = activeBounds.value;
  if (props.mode === 'practice') {
    for (const n of props.expectedNextNotes) {
      if (n.midi < minMidi) return { zone: 'low', pitch: n.pitchName };
      if (n.midi > maxMidi) return { zone: 'high', pitch: n.pitchName };
    }
  }
  if (
    props.lastFeedback &&
    performance.now() - props.lastFeedback.timestampMs < 900
  ) {
    const m = props.lastFeedback.midi;
    if (m < minMidi) return { zone: 'low', pitch: midiToPitchName(m) };
    if (m > maxMidi) return { zone: 'high', pitch: midiToPitchName(m) };
  }
  return null;
});

const showPcKeycaps = computed(
  () =>
    props.isExpanded &&
    deviceStore.keyboardEnabled &&
    !uiStore.isCoarseTouchDevice &&
    !deviceStore.hasAnyPianoConnected
);

function getPcKeycap(midi: number): string | null {
  return getKeyboardKeyHint(
    midi,
    deviceStore.keyboardOctaveShift,
    deviceStore.leftOctaveShift
  );
}

function getUnmappedGuide(midi: number): string | null {
  if (
    props.studioMode ||
    props.mode !== 'practice' ||
    !deviceStore.keyboardEnabled ||
    deviceStore.hasAnyPianoConnected ||
    uiStore.isCoarseTouchDevice
  ) {
    return null;
  }
  const hand = expectedHandMap.value.get(midi);
  if (!hand) return null;
  if (getPcKeycap(midi)) return null;

  const lhBaseC3 = 48 + (deviceStore.keyboardOctaveShift + deviceStore.leftOctaveShift) * 12;
  const lhTopB3 = lhBaseC3 + 11;
  const rhBaseC4 = 60 + deviceStore.keyboardOctaveShift * 12;
  const rhTopF5 = rhBaseC4 + 17;

  if (midi < lhBaseC3) {
    return deviceStore.leftOctaveShift > -2
      ? msg.practice.keyGuidePressLeftBracket
      : msg.practice.keyGuidePressZ;
  }
  if (hand === 'left' && midi > lhTopB3 && deviceStore.leftOctaveShift < 1) {
    return msg.practice.keyGuidePressRightBracket;
  }
  if (midi < rhBaseC4) {
    return deviceStore.leftOctaveShift > -2 && hand === 'left'
      ? msg.practice.keyGuidePressLeftBracket
      : msg.practice.keyGuidePressZ;
  }
  if (midi > rhTopF5) {
    return msg.practice.keyGuidePressX;
  }
  return null;
}

const lhOctaveDisplayLabel = computed(() => {
  const lhC = 3 + deviceStore.keyboardOctaveShift + deviceStore.leftOctaveShift;
  return `C${lhC}–B${lhC}`;
});

function getActiveFeedback(midi: number): 'correct' | 'wrong' | null {
  const fb = recentFeedbackMap.get(midi);
  return fb ? fb.judgment : null;
}

function getWhiteKeyStyle(midi: number): string {
  void pressedNotesVersion.value;
  const activeFb = getActiveFeedback(midi);
  const isExternallyLit = Boolean(props.externalActiveMidis?.has(midi));
  const isPressed = pressedMidisSet.has(midi);

  // 点按错音/对音瞬态反馈在抬指后仍保留约 400ms，确保错音键红灯立即可见
  if (activeFb === 'wrong') return 'key-white-wrong';
  if (activeFb === 'correct') return 'key-white-correct';
  if (isPressed || isExternallyLit) return 'key-white-active';

  if (props.studioMode && props.splitEnabled) {
    return midi < props.splitPointMidi ? 'key-white-split-lh' : 'key-white-split-rh';
  }

  if (!props.studioMode && props.mode === 'practice') {
    const hand = expectedHandMap.value.get(midi);
    if (hand === 'right') {
      return props.idlePromptActive
        ? 'key-white-hint-rh key-idle-pulse-rh'
        : 'key-white-hint-rh';
    }
    if (hand === 'left') {
      return props.idlePromptActive
        ? 'key-white-hint-lh key-idle-pulse-lh'
        : 'key-white-hint-lh';
    }
  }

  return 'key-white-idle';
}

function getBlackKeyStyle(midi: number): string {
  void pressedNotesVersion.value;
  const activeFb = getActiveFeedback(midi);
  const isExternallyLit = Boolean(props.externalActiveMidis?.has(midi));
  const isPressed = pressedMidisSet.has(midi);

  if (activeFb === 'wrong') return 'key-black-wrong';
  if (activeFb === 'correct') return 'key-black-correct';
  if (isPressed || isExternallyLit) return 'key-black-active';

  if (props.studioMode && props.splitEnabled) {
    return midi < props.splitPointMidi ? 'key-black-split-lh' : 'key-black-split-rh';
  }

  if (!props.studioMode && props.mode === 'practice') {
    const hand = expectedHandMap.value.get(midi);
    if (hand === 'right') {
      return props.idlePromptActive
        ? 'key-black-hint-rh key-idle-pulse-rh'
        : 'key-black-hint-rh';
    }
    if (hand === 'left') {
      return props.idlePromptActive
        ? 'key-black-hint-lh key-idle-pulse-lh'
        : 'key-black-hint-lh';
    }
  }

  return 'key-black-idle';
}

function getBlackLeftCss(whiteIndexBefore: number): string {
  // 无论 37 键（弹性铺满）还是 88 键，白键均均分容器宽度，百分比定位保证黑键在任意宽屏/横屏下永不偏移
  return `${((whiteIndexBefore - 0.34) / totalWhites.value) * 100}%`;
}

function getBlackWidthCss(): string {
  return `${(0.66 / totalWhites.value) * 100}%`;
}

function getMidiCenterPx(midi: number): number {
  const { minMidi, maxMidi } = activeBounds.value;
  const clamped = Math.max(minMidi, Math.min(maxMidi, midi));
  const totalPx = totalWhites.value * whiteKeyPx.value;
  const ratio = (clamped - minMidi) / Math.max(1, maxMidi - minMidi);
  return ratio * totalPx;
}

/**
 * 智能确保目标音群（含双手低高音同时入镜）位于可视窗口内，避免 C3 左手首音被裁切
 */
function ensureMidisVisible(midis: number[]): void {
  const track = scrollTrackRef.value;
  if (!track || isFullWidthStretch.value || midis.length === 0) return;

  const totalPx = totalWhites.value * whiteKeyPx.value;
  const viewWidth = track.clientWidth;
  if (totalPx <= viewWidth || viewWidth <= 0) return;

  const minPx = Math.max(0, getMidiCenterPx(Math.min(...midis)) - 22);
  const maxPx = Math.min(totalPx, getMidiCenterPx(Math.max(...midis)) + 22);
  const curLeft = track.scrollLeft;
  const curRight = curLeft + viewWidth;

  // 若全部目标音都已完整落在视口内部，不产生多余滚动抖动
  if (minPx >= curLeft && maxPx <= curRight) return;

  let nextScrollLeft: number;
  if (maxPx - minPx <= viewWidth - 20) {
    // 将目标音群中心对齐到视口中心，保证左右手低高音同时完整入镜
    const groupCenter = (minPx + maxPx) / 2;
    nextScrollLeft = groupCenter - viewWidth / 2;
  } else {
    // 跨度极大时优先保证低音起音可见
    nextScrollLeft = minPx - 12;
  }

  track.scrollTo({
    left: Math.max(0, Math.min(totalPx - viewWidth, nextScrollLeft)),
    behavior: 'smooth',
  });
  emitViewportRatio();
}

function clearAllVisualFeedback(): void {
  for (const entry of recentFeedbackMap.values()) {
    window.clearTimeout(entry.timerId);
  }
  if (recentFeedbackMap.size > 0) {
    recentFeedbackMap.clear();
    pressedNotesVersion.value += 1;
  }
}

function recordVisualFeedback(midi: number, judgment: 'correct' | 'wrong'): void {
  const existing = recentFeedbackMap.get(midi);
  if (existing) {
    window.clearTimeout(existing.timerId);
  }
  const seq = ++feedbackSeqCounter;
  const timerId = window.setTimeout(() => {
    const cur = recentFeedbackMap.get(midi);
    if (cur && cur.seq === seq) {
      recentFeedbackMap.delete(midi);
      pressedNotesVersion.value += 1;
    }
  }, 400);

  recentFeedbackMap.set(midi, { judgment, seq, timerId });
  pressedNotesVersion.value += 1;
}

watch(
  () => props.expectedNextNotes,
  (notes) => {
    if (props.mode === 'practice' && notes.length > 0) {
      ensureMidisVisible(notes.map((n) => n.midi));
    }
  },
  { immediate: true }
);

watch(
  () => props.lastFeedback,
  (fb) => {
    if (!fb) {
      clearAllVisualFeedback();
      return;
    }
    recordVisualFeedback(fb.midi, fb.judgment);
    if (props.mode === 'assessment') {
      ensureMidisVisible([fb.midi]);
    }
  }
);

function handlePointerDown(midi: number, e: PointerEvent): void {
  engineRuntime.instrument.unlockSync();
  e.preventDefault();
  const prevMidi = activePointers.get(e.pointerId);
  if (prevMidi !== undefined && prevMidi !== midi) {
    activePointers.delete(e.pointerId);
    deviceStore.triggerVirtualKey(prevMidi, false);
  }
  activePointers.set(e.pointerId, midi);
  deviceStore.triggerVirtualKey(midi, true);
}

function handlePointerUp(midi: number, e?: PointerEvent): void {
  if (!e) return;
  if (activePointers.get(e.pointerId) !== midi) return;
  activePointers.delete(e.pointerId);
  deviceStore.triggerVirtualKey(midi, false);
}

function releaseHeldVirtualKeys(): void {
  if (activePointers.size === 0) return;
  for (const midi of activePointers.values()) {
    deviceStore.triggerVirtualKey(midi, false);
  }
  activePointers.clear();
}

watch(
  [activeBounds, () => props.rangeMode],
  () => {
    releaseHeldVirtualKeys();
  },
  { flush: 'sync' }
);

watch(
  () => props.mode,
  () => {
    clearAllVisualFeedback();
  }
);

watch(
  () => [props.rangeMode, props.isExpanded],
  () => {
    void nextTick(() => emitViewportRatio(true));
  }
);

onMounted(() => {
  // 首次挂载确保当前待弹音群（或中央默认 C3-C5）完整入镜，消除 430px 桌面壳裁去 C3 问题
  void nextTick(() => {
    if (props.mode === 'practice' && props.expectedNextNotes.length > 0) {
      ensureMidisVisible(props.expectedNextNotes.map((n) => n.midi));
    } else if (scrollTrackRef.value) {
      scrollTrackRef.value.scrollLeft = 0;
    }
    emitViewportRatio(true);
    if (typeof ResizeObserver !== 'undefined' && scrollTrackRef.value) {
      viewportResizeObserver = new ResizeObserver(() => emitViewportRatio());
      viewportResizeObserver.observe(scrollTrackRef.value);
    }
  });

  busUnsub = engineRuntime.inputBus.onNote((ev) => {
    if (ev.type === 'noteOn' && ev.velocity > 0) {
      pressedMidisSet.add(ev.midi);
    } else {
      pressedMidisSet.delete(ev.midi);
    }
    pressedNotesVersion.value += 1;
  });
});

const isCompactStandExpanded = computed(
  () => props.isExpanded && uiStore.isCompactStandViewport
);

const showTopLegendBar = computed(() => {
  if (isCompactStandExpanded.value) {
    return false;
  }
  return (
    props.studioMode ||
    props.isExpanded ||
    props.collapsible ||
    uiStore.isWebStudioLayout ||
    props.mode === 'assessment' ||
    Boolean(outOfRangeChip.value) ||
    deviceStore.sustainDown
  );
});

const keyTrackHeightClass = computed(() => {
  if (uiStore.isCompactLandscape) {
    return 'h-[76px]';
  }
  if (props.isExpanded && uiStore.isCompactStandViewport) {
    return 'h-[78px]';
  }
  if (uiStore.isTabletLayout) {
    return 'h-[80px]';
  }
  if (uiStore.isDesktopLayout) {
    return 'h-[88px] 2xl:h-[96px]';
  }
  return 'h-[102px]';
});

onBeforeUnmount(() => {
  releaseHeldVirtualKeys();
  busUnsub?.();
  viewportResizeObserver?.disconnect();
  viewportResizeObserver = null;
  clearAllVisualFeedback();
});
</script>

<template>
  <div
    class="editorial-desk-panel w-full select-none shrink-0"
    :class="isExpanded || !showTopLegendBar ? 'p-1.5 sm:p-2' : 'p-2'"
  >
    <!-- 键盘顶栏图例、左手独立移八度微调与音域开关 -->
    <div
      v-if="showTopLegendBar"
      class="flex flex-wrap items-center justify-between gap-1.5 px-1 text-[12px] md:text-[0.8125rem]"
      :class="isExpanded || uiStore.isWebStudioLayout ? 'pb-1.5' : 'pb-1.5'"
    >
      <div class="flex items-center gap-3 text-[var(--text-body)] font-medium">
        <template v-if="studioMode">
          <template v-if="splitEnabled">
            <span class="inline-flex items-center gap-1.5">
              <span class="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" />{{ msg.instrument.splitLegendLeft }}
            </span>
            <span class="inline-flex items-center gap-1.5">
              <span class="w-2.5 h-2.5 rounded-sm bg-[#C2410C]" />{{ msg.instrument.splitLegendRight }}
            </span>
            <span class="text-[var(--text-muted)] tabular-nums">
              {{ msg.instrument.splitAtPrefix }} {{ midiToPitchName(splitPointMidi) }}
            </span>
          </template>
          <span v-else class="text-[var(--text-muted)]">
            {{ uiStore.isCoarseTouchDevice ? msg.devices.sourceTouch : msg.devices.keyboardTitle }}
          </span>
        </template>
        <template v-else-if="mode === 'practice'">
          <span class="inline-flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-sm bg-[#C2410C]" />{{ msg.practice.legendRight }}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" />{{ msg.practice.legendLeft }}
          </span>
        </template>
        <span
          v-else
          class="font-semibold text-[#92400E] dark:text-amber-300"
        >
          {{ msg.practice.legendBlind }}
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <span
          v-if="outOfRangeChip"
          class="px-2 py-0.5 rounded-full font-semibold tabular-nums"
          :style="{
            backgroundColor: 'var(--brand-soft)',
            color: 'var(--brand-ink)',
          }"
        >
          {{ outOfRangeChip.zone === 'low' ? msg.practice.outOfRangeLow : msg.practice.outOfRangeHigh }} {{ outOfRangeChip.pitch }}
        </span>
        <span
          v-if="deviceStore.sustainDown"
          class="px-2 py-0.5 rounded-full font-semibold"
          :style="{
            backgroundColor: 'var(--brand-soft)',
            color: 'var(--brand-ink)',
          }"
        >
          {{ msg.practice.sustainLabel }}
        </span>
        <!-- 左手数字行 1–7 独立八度微调胶囊 -->
        <div
          v-if="
            !studioMode &&
            uiStore.isWebStudioLayout &&
            deviceStore.keyboardEnabled &&
            !deviceStore.hasAnyPianoConnected &&
            !uiStore.isCoarseTouchDevice
          "
          data-testid="keyboard-left-octave-controls"
          class="hidden md:inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 border text-[11.5px] tabular-nums"
          :style="{
            borderColor: 'var(--rule-editorial)',
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-body)',
          }"
        >
          <span class="font-medium text-[var(--text-muted)] pl-1">
            {{ msg.practice.leftOctaveLabel }}
          </span>
          <button
            type="button"
            data-testid="left-octave-down-btn"
            :disabled="deviceStore.leftOctaveShift <= -2"
            :aria-label="msg.practice.leftOctaveDownAria"
            class="w-5 h-5 rounded-full font-bold inline-flex items-center justify-center disabled:opacity-35 hover:bg-black/5 dark:hover:bg-white/10"
            @click="deviceStore.setLeftOctaveShift(deviceStore.leftOctaveShift - 1)"
          >
            [
          </button>
          <span class="font-semibold text-[var(--text-main)] px-0.5">
            {{ lhOctaveDisplayLabel }}
          </span>
          <button
            type="button"
            data-testid="left-octave-up-btn"
            :disabled="deviceStore.leftOctaveShift >= 1"
            :aria-label="msg.practice.leftOctaveUpAria"
            class="w-5 h-5 rounded-full font-bold inline-flex items-center justify-center disabled:opacity-35 hover:bg-black/5 dark:hover:bg-white/10"
            @click="deviceStore.setLeftOctaveShift(deviceStore.leftOctaveShift + 1)"
          >
            ]
          </button>
        </div>

        <!-- 桌面练琴台一键切换：自适应音域 | 88 键全景 -->
        <div
          v-if="allowRangeToggle"
          data-testid="keyboard-range-toggle"
          role="group"
          :aria-label="msg.practice.keyboardRangeTitle"
          class="inline-flex items-center rounded-full p-0.5 border"
          :style="{
            borderColor: 'var(--rule-editorial)',
            backgroundColor: 'var(--bg-subtle)',
          }"
        >
          <button
            type="button"
            data-testid="keyboard-range-adaptive-btn"
            class="min-h-[26px] px-2.5 rounded-full text-[11.5px] font-semibold transition-colors press-feedback"
            :style="
              rangeMode !== '88'
                ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                : { color: 'var(--text-body)' }
            "
            @click="emit('update:rangeMode', 'adaptive')"
          >
            {{ msg.practice.rangeAdaptiveLabel }}
          </button>
          <button
            type="button"
            data-testid="keyboard-range-88-btn"
            class="min-h-[26px] px-2.5 rounded-full text-[11.5px] font-semibold transition-colors press-feedback"
            :style="
              rangeMode === '88'
                ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                : { color: 'var(--text-body)' }
            "
            @click="emit('update:rangeMode', '88')"
          >
            {{ msg.practice.range88FullBanner }}
          </button>
        </div>

        <span
          v-if="
            isExpanded &&
            enableLowKeyShortcuts &&
            !studioMode &&
            (deviceStore.hasAnyPianoConnected ||
              (rangeMode === '88' && !uiStore.isCoarseTouchDevice))
          "
          data-testid="keyboard-low-key-shortcuts-hint"
          class="hidden md:inline text-[var(--text-muted)]"
        >
          {{ msg.practice.legendLowKeys }}
        </span>
        <button
          v-if="collapsible"
          type="button"
          data-testid="hide-virtual-keyboard-btn"
          class="inline-flex items-center gap-1 min-h-[36px] md:min-h-[2rem] px-3 lg:px-3.5 rounded-full text-[12px] md:text-[0.8125rem] font-semibold border transition-colors press-feedback"
          :style="{
            borderColor: 'var(--rule-editorial)',
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-body)',
          }"
          @click="emit('hide')"
        >
          <EyeOff class="w-3.5 h-3.5" />
          <span>{{ msg.practice.hideKeyboardBtn }}</span>
        </button>
      </div>
    </div>

    <!-- 柔和细刻线钢琴键槽 -->
    <div
      class="relative rounded-lg p-[2px] border bg-[#E8E1D3] dark:bg-[#0B0C10]"
      :style="{ borderColor: 'var(--rule-editorial)' }"
    >
      <div
        ref="scrollTrackRef"
        class="no-scrollbar relative w-full rounded-[6px] overflow-x-auto overflow-y-hidden bg-[#ECE6DA] dark:bg-[#16171C]"
        :class="keyTrackHeightClass"
        @scroll.passive="emitViewportRatio()"
      >
        <div
          class="relative h-full flex"
          :style="{
            width: isFullWidthStretch ? '100%' : `${totalWhites * whiteKeyPx}px`,
            minWidth: '100%',
          }"
        >
          <!-- 白键 -->
          <button
            v-for="wk in whiteKeys"
            :key="wk.midi"
            type="button"
            class="relative h-full border-r border-black/10 last:border-r-0 flex flex-col justify-end items-center pb-1.5 focus-ring transition-transform duration-75"
            :class="[
              getWhiteKeyStyle(wk.midi),
              isFullWidthStretch ? 'flex-1' : 'shrink-0',
            ]"
            :style="
              isFullWidthStretch
                ? undefined
                : { width: `${whiteKeyPx}px`, flex: '1 0 auto' }
            "
            :title="wk.label"
            :aria-label="wk.label"
            @pointerdown="handlePointerDown(wk.midi, $event)"
            @pointerup="handlePointerUp(wk.midi, $event)"
            @pointerleave="handlePointerUp(wk.midi, $event)"
            @pointercancel="handlePointerUp(wk.midi, $event)"
          >
            <span
              v-if="getUnmappedGuide(wk.midi)"
              data-testid="keyboard-out-of-map-guide"
              class="px-1 py-[1px] rounded bg-[#1C1917] text-white text-[9px] font-bold leading-none mb-0.5 whitespace-nowrap"
            >
              {{ getUnmappedGuide(wk.midi) }}
            </span>
            <span
              v-if="showPcKeycaps && getPcKeycap(wk.midi)"
              data-testid="keyboard-pc-keycap"
              class="text-[9px] lg:text-[10.5px] font-bold opacity-75 leading-none mb-0.5 hidden lg:inline"
            >
              {{ getPcKeycap(wk.midi) }}
            </span>
            <span
              v-if="wk.label.startsWith('C') && !wk.label.startsWith('C#')"
              class="text-[11px] font-semibold leading-none tabular-nums"
            >
              {{ wk.label }}
            </span>
          </button>

          <!-- 黑键 -->
          <button
            v-for="bk in blackKeys"
            :key="bk.midi"
            type="button"
            class="absolute top-0 h-[60%] z-10 rounded-b-[4px] border shadow-sm flex flex-col justify-end items-center pb-1 overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FB923C] focus-visible:ring-inset transition-transform duration-75"
            :class="getBlackKeyStyle(bk.midi)"
            :style="{
              left: getBlackLeftCss(bk.whiteIndexBefore),
              width: getBlackWidthCss(),
            }"
            :title="bk.label"
            :aria-label="bk.label"
            @pointerdown="handlePointerDown(bk.midi, $event)"
            @pointerup="handlePointerUp(bk.midi, $event)"
            @pointerleave="handlePointerUp(bk.midi, $event)"
            @pointercancel="handlePointerUp(bk.midi, $event)"
          >
            <span
              v-if="getUnmappedGuide(bk.midi)"
              data-testid="keyboard-out-of-map-guide"
              class="pointer-events-none select-none px-0.5 rounded bg-white text-[#1C1917] text-[8px] font-bold leading-tight mb-0.5 whitespace-nowrap"
            >
              {{ getUnmappedGuide(bk.midi) }}
            </span>
            <span
              v-if="showPcKeycaps && getPcKeycap(bk.midi)"
              data-testid="keyboard-pc-black-keycap"
              class="pointer-events-none select-none font-bold leading-none text-amber-200 mb-0.5 hidden lg:inline"
              :class="rangeMode === '88' ? 'text-[8px] xl:text-[9px]' : 'text-[10px]'"
            >
              {{ getPcKeycap(bk.midi) }}
            </span>
            <span
              v-if="showBlackKeyLabels"
              data-testid="black-key-label"
              class="pointer-events-none select-none font-semibold tracking-tighter text-white/85 leading-none"
              :class="rangeMode === '88' ? 'text-[7px] xl:text-[8px] text-white/80' : 'text-[9px]'"
            >
              {{ bk.label.replace(/\d+$/, '') }}
            </span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 立体陶瓷象牙白键 & 三段乌木黑键材质（按下实体下陷 2px，深色模式柔和防刺眼） */
.key-white-idle {
  background: linear-gradient(180deg, #faf7f2 0%, #ffffff 74%, #eae2d4 100%);
  color: #57534e;
  box-shadow:
    inset 0 -4px 0 rgba(28, 25, 23, 0.08),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
}
:global([data-theme='dark']) .key-white-idle {
  background: linear-gradient(180deg, #e8e3d9 0%, #dfd8ca 68%, #d5cdc0 100%);
  color: #44403c;
  box-shadow:
    inset 0 -4px 0 rgba(0, 0, 0, 0.22),
    inset 0 1px 0 rgba(255, 250, 240, 0.45);
}
.key-white-hint-rh {
  background: linear-gradient(180deg, #ffedd5 0%, #fed7aa 100%);
  color: #9a3412;
  box-shadow: inset 0 -3px 0 #c2410c;
}
.key-white-hint-lh {
  background: linear-gradient(180deg, #eff6ff 0%, #dbeafe 100%);
  color: #1e40af;
  box-shadow: inset 0 -3px 0 #2563eb;
}
.key-white-split-lh {
  background: linear-gradient(180deg, #eff6ff 0%, #ffffff 74%, #dbeafe 100%);
  color: #1e40af;
  box-shadow: inset 0 -3px 0 #2563eb;
}
.key-white-split-rh {
  background: linear-gradient(180deg, #faf7f2 0%, #ffffff 74%, #f8eadb 100%);
  color: #9a3412;
  box-shadow: inset 0 -3px 0 #c2410c;
}
.key-white-active {
  background: linear-gradient(180deg, #ea580c 0%, #c2410c 100%);
  color: #ffffff;
  transform: translateY(2px);
}
.key-white-correct {
  background: linear-gradient(180deg, #22c55e 0%, #15803d 100%);
  color: #ffffff;
  transform: translateY(2px);
}
.key-white-wrong {
  background: linear-gradient(180deg, #ef4444 0%, #b91c1c 100%);
  color: #ffffff;
  transform: translateY(2px);
}

.key-black-idle {
  background: linear-gradient(180deg, #3a3632 0%, #1c1917 68%, #100e0d 100%);
  border-color: #090807;
  box-shadow:
    inset 0 -3px 0 rgba(255, 244, 230, 0.14),
    inset 0 1px 0 rgba(255, 255, 255, 0.12),
    0 3px 6px rgba(0, 0, 0, 0.34);
}
.key-black-hint-rh {
  background: linear-gradient(180deg, #ea580c 0%, #9a3412 100%);
  border-color: #7c2d12;
}
.key-black-hint-lh {
  background: linear-gradient(180deg, #3b82f6 0%, #1d4ed8 100%);
  border-color: #1e40af;
}
.key-black-split-lh {
  background: linear-gradient(180deg, #2b4470 0%, #1b2c4a 78%, #111b2e 100%);
  border-color: #2563eb;
}
.key-black-split-rh {
  background: linear-gradient(180deg, #3e2e27 0%, #211915 78%, #120d0b 100%);
  border-color: #4f3122;
}
.key-black-active {
  background: linear-gradient(180deg, #fb923c 0%, #c2410c 100%);
  border-color: #9a3412;
  transform: translateY(2px);
}
.key-black-correct {
  background: linear-gradient(180deg, #22c55e 0%, #15803d 100%);
  border-color: #166534;
  transform: translateY(2px);
}
.key-black-wrong {
  background: linear-gradient(180deg, #ef4444 0%, #b91c1c 100%);
  border-color: #991b1b;
  transform: translateY(2px);
}

/* 练习模式 2 秒未弹柔和呼吸脉冲（测评模式严格禁用） */
.key-idle-pulse-rh {
  animation: key-pulse-rh 1.4s ease-in-out infinite;
  z-index: 2;
}
.key-idle-pulse-lh {
  animation: key-pulse-lh 1.4s ease-in-out infinite;
  z-index: 2;
}
.key-black-hint-rh.key-idle-pulse-rh,
.key-black-hint-lh.key-idle-pulse-lh {
  z-index: 12;
}
@keyframes key-pulse-rh {
  0%,
  100% {
    filter: brightness(1);
    box-shadow:
      inset 0 -3px 0 #c2410c,
      0 0 0 0 rgba(234, 88, 12, 0.25);
  }
  50% {
    filter: brightness(1.06);
    box-shadow:
      inset 0 -3px 0 #c2410c,
      0 0 12px 2px rgba(234, 88, 12, 0.55);
  }
}
@keyframes key-pulse-lh {
  0%,
  100% {
    filter: brightness(1);
    box-shadow:
      inset 0 -3px 0 #2563eb,
      0 0 0 0 rgba(37, 99, 235, 0.25);
  }
  50% {
    filter: brightness(1.06);
    box-shadow:
      inset 0 -3px 0 #2563eb,
      0 0 12px 2px rgba(37, 99, 235, 0.55);
  }
}
@media (prefers-reduced-motion: reduce) {
  .key-idle-pulse-rh {
    animation: none;
    outline: 2px solid #ea580c;
    outline-offset: -2px;
  }
  .key-idle-pulse-lh {
    animation: none;
    outline: 2px solid #2563eb;
    outline-offset: -2px;
  }
}
</style>

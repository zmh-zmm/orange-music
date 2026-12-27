<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  ArrowLeft,
  Ear,
  Lightbulb,
  Play,
  RotateCw,
  Sparkles,
  Volume2,
} from 'lucide-vue-next';
import PianoKeyboard from '../components/PianoKeyboard.vue';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import {
  evaluateEarAttempt,
  generateEarChallenge,
  type EarChallenge,
  type EarScaleMode,
} from '../engine/ear/ear-training';
import { engineRuntime, useDeviceStore } from '../stores/device';
import { useInstrumentStore } from '../stores/instrument';
import { useLibraryStore } from '../stores/library';
import { useUiStore } from '../stores/ui';
import { useMessages } from '../i18n';

const router = useRouter();
const msg = useMessages();

function goBack(): void {
  if (typeof window !== 'undefined' && window.history.length > 1) {
    router.back();
  } else {
    void router.push('/');
  }
}
const deviceStore = useDeviceStore();
const instrumentStore = useInstrumentStore();
const libraryStore = useLibraryStore();
const uiStore = useUiStore();

const KEY_ROOT_OPTIONS = [
  { root: 0, label: 'C' },
  { root: 2, label: 'D' },
  { root: 4, label: 'E' },
  { root: 5, label: 'F' },
  { root: 7, label: 'G' },
  { root: 9, label: 'A' },
  { root: 11, label: 'B' },
] as const;

const keyRoot = ref<number>(0);
const scaleMode = ref<EarScaleMode>('major');
const noteCount = ref<3 | 4 | 5 | 6>(4);
const keyboardRange = ref<'37' | '88'>(
  uiStore.isDesktopLayout && !uiStore.isCoarseTouchDevice ? '88' : '37'
);
const userToggledRange = ref(false);

function setKeyboardRange(val: '37' | '88'): void {
  userToggledRange.value = true;
  keyboardRange.value = val;
}

watch(
  [() => uiStore.isDesktopLayout, () => uiStore.isCoarseTouchDevice],
  ([isDesktop, isTouch]) => {
    if (!userToggledRange.value) {
      keyboardRange.value = isDesktop && !isTouch ? '88' : '37';
    }
  }
);

const challenge = ref<EarChallenge>(
  generateEarChallenge({
    keyRoot: keyRoot.value,
    scaleMode: scaleMode.value,
    noteCount: noteCount.value,
  })
);
const currentIndex = ref<number>(0);
const hintedIndex = ref<number | null>(null);
const lastFeedback = ref<{
  midi: number;
  judgment: 'correct' | 'wrong';
  timestampMs: number;
} | null>(null);
const statusBanner = ref<'idle' | 'playing' | 'listening' | 'wrong' | 'completed'>('idle');
const playingSlotIndex = ref<number | null>(null);
const hasPlayedCurrent = ref<boolean>(false);

// 练习战绩统计
const streak = ref<number>(0);
const solvedCount = ref<number>(0);
const totalAttempts = ref<number>(0);
const correctAttempts = ref<number>(0);

const accuracyPercent = computed<number | null>(() =>
  totalAttempts.value > 0
    ? Math.round((correctAttempts.value / totalAttempts.value) * 100)
    : null
);

const scaleOptions = computed(() => [
  { value: 'major', label: msg.ear.scaleMajor },
  { value: 'minor', label: msg.ear.scaleMinor },
]);

const noteCountOptions = computed(() => [
  { value: '3', label: `3${msg.ear.noteUnitSuffix}` },
  { value: '4', label: `4${msg.ear.noteUnitSuffix}` },
  { value: '5', label: `5${msg.ear.noteUnitSuffix}` },
  { value: '6', label: `6${msg.ear.noteUnitSuffix}` },
]);

const rangeOptions = computed(() => [
  { value: '37', label: msg.practice.range37Label },
  { value: '88', label: msg.practice.range88Label },
]);

const playbackTimers = new Set<number>();
let nextChallengeTimer: number | null = null;
let busUnsub: (() => void) | null = null;

function clearPlaybackTimers(): void {
  for (const tid of playbackTimers) {
    window.clearTimeout(tid);
  }
  playbackTimers.clear();
  playingSlotIndex.value = null;
  engineRuntime.instrument.stopChannel('ear-demo', true);
}

function clearNextChallengeTimer(): void {
  if (nextChallengeTimer !== null) {
    window.clearTimeout(nextChallengeTimer);
    nextChallengeTimer = null;
  }
}

function createNextChallenge(autoPlay = false): void {
  clearPlaybackTimers();
  clearNextChallengeTimer();
  challenge.value = generateEarChallenge({
    keyRoot: keyRoot.value,
    scaleMode: scaleMode.value,
    noteCount: noteCount.value,
  });
  currentIndex.value = 0;
  hintedIndex.value = null;
  lastFeedback.value = null;
  statusBanner.value = 'idle';
  hasPlayedCurrent.value = false;

  if (autoPlay) {
    playMelody();
  }
}

function selectKeyRoot(root: number): void {
  keyRoot.value = root;
  createNextChallenge(false);
}

function setScaleMode(mode: string): void {
  scaleMode.value = mode === 'minor' ? 'minor' : 'major';
  createNextChallenge(false);
}

function setNoteCount(raw: string): void {
  const n = Number(raw);
  if (n === 3 || n === 4 || n === 5 || n === 6) {
    noteCount.value = n;
    createNextChallenge(false);
  }
}

function ensureAudioReady(): void {
  engineRuntime.inputBus.setLowKeyShortcutsSuspended(true);
  engineRuntime.instrument.setForceGrandPianoOnly(true);
  deviceStore.setAudioAllowed(true);
  engineRuntime.instrument.setMuted(false);
  engineRuntime.instrument.unlockSync();
  engineRuntime.instrument.preloadInstruments(['grand_piano']);
}

function playSingleTone(midi: number, durationMs = 460): void {
  ensureAudioReady();
  engineRuntime.instrument.noteOn(midi, 86, 'grand_piano', 1.0, 'ear-demo');
  const offTid = window.setTimeout(() => {
    playbackTimers.delete(offTid);
    engineRuntime.instrument.noteOff(midi, 'grand_piano', 'ear-demo');
  }, durationMs);
  playbackTimers.add(offTid);
}

function playMelody(): void {
  ensureAudioReady();
  clearPlaybackTimers();
  statusBanner.value = 'playing';
  hasPlayedCurrent.value = true;

  const seq = challenge.value.targetMidis;
  const stepMs = 540;

  seq.forEach((midi, idx) => {
    const startTid = window.setTimeout(() => {
      playbackTimers.delete(startTid);
      playingSlotIndex.value = idx;
      engineRuntime.instrument.noteOn(midi, 88, 'grand_piano', 1.0, 'ear-demo');

      const stopTid = window.setTimeout(() => {
        playbackTimers.delete(stopTid);
        engineRuntime.instrument.noteOff(midi, 'grand_piano', 'ear-demo');
        if (idx === seq.length - 1) {
          playingSlotIndex.value = null;
          if (statusBanner.value === 'playing') {
            statusBanner.value = 'listening';
          }
        }
      }, 420);
      playbackTimers.add(stopTid);
    }, idx * stepMs);
    playbackTimers.add(startTid);
  });
}

function revealCurrentHint(): void {
  const target = challenge.value.targetMidis[currentIndex.value];
  if (target === undefined) return;
  hintedIndex.value = currentIndex.value;
  playSingleTone(target, 480);
}

function handlePlayedMidi(midi: number): void {
  if (statusBanner.value === 'completed' || statusBanner.value === 'playing') return;

  totalAttempts.value += 1;
  const outcome = evaluateEarAttempt(
    challenge.value.targetMidis,
    currentIndex.value,
    midi
  );

  if (outcome === 'wrong') {
    streak.value = 0;
    lastFeedback.value = {
      midi,
      judgment: 'wrong',
      timestampMs: performance.now(),
    };
    statusBanner.value = 'wrong';
    return;
  }

  correctAttempts.value += 1;
  lastFeedback.value = {
    midi,
    judgment: 'correct',
    timestampMs: performance.now(),
  };

  if (outcome === 'completed') {
    currentIndex.value = challenge.value.targetMidis.length;
    streak.value += 1;
    solvedCount.value += 1;
    statusBanner.value = 'completed';
    clearNextChallengeTimer();
    nextChallengeTimer = window.setTimeout(() => {
      nextChallengeTimer = null;
      createNextChallenge(true);
    }, 1150);
    return;
  }

  currentIndex.value += 1;
  hintedIndex.value = null;
  statusBanner.value = 'listening';
}

onMounted(() => {
  void instrumentStore.init();
  deviceStore.initDrivers(libraryStore.settings.keyboardOctaveShift);
  ensureAudioReady();

  busUnsub = engineRuntime.inputBus.onNote((ev) => {
    if (ev.type === 'noteOn' && ev.velocity > 0) {
      handlePlayedMidi(ev.midi);
    }
  });
});

onBeforeUnmount(() => {
  clearPlaybackTimers();
  clearNextChallengeTimer();
  busUnsub?.();
  busUnsub = null;
  engineRuntime.inputBus.setLowKeyShortcutsSuspended(false);
  engineRuntime.instrument.setForceGrandPianoOnly(false);
  engineRuntime.instrument.stopAll(true);
});
</script>

<template>
  <div
    data-testid="ear-training-view"
    class="w-full md:w-[94%] lg:w-[84%] xl:w-[78%] 2xl:w-[72%] max-w-[1520px] mx-auto px-3.5 sm:px-5 lg:px-0 py-4 md:py-5 lg:py-6 space-y-4 lg:space-y-5"
  >
    <!-- 顶部页眉 + 统计战绩条 -->
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <div class="flex items-center gap-2.5">
          <button
            type="button"
            class="w-10 h-10 rounded-full flex items-center justify-center shrink-0 press-feedback focus-ring"
            :style="{
              backgroundColor: 'var(--bg-card)',
              boxShadow: 'var(--shadow-card)',
              color: 'var(--text-main)',
            }"
            :aria-label="msg.common.back"
            @click="goBack"
          >
            <ArrowLeft class="w-4 h-4" />
          </button>
          <span
            class="w-9 h-9 rounded-2xl flex items-center justify-center shrink-0"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
          >
            <Ear class="w-5 h-5" />
          </span>
          <h1 class="text-[22px] lg:font-display lg:text-[32px] font-bold tracking-tight text-[var(--text-main)]">
            {{ msg.ear.pageTitle }}
          </h1>
        </div>
        <p class="text-[13px] lg:text-[15px] text-[var(--text-body)] mt-1">
          {{ msg.ear.pageSubtitle }}
        </p>
      </div>

      <div class="flex items-center gap-2 tabular-nums">
        <div class="piano-card px-3 py-1.5 lg:px-4 lg:py-2 rounded-2xl text-center">
          <div class="text-[11px] font-semibold text-[var(--text-muted)]">{{ msg.ear.streakLabel }}</div>
          <div class="text-[15px] lg:text-[18px] font-bold text-[var(--brand-focus)]">{{ streak }}</div>
        </div>
        <div class="piano-card px-3 py-1.5 lg:px-4 lg:py-2 rounded-2xl text-center">
          <div class="text-[11px] font-semibold text-[var(--text-muted)]">{{ msg.ear.accuracyLabel }}</div>
          <div
            data-testid="ear-accuracy-value"
            class="text-[15px] lg:text-[18px] font-bold text-[var(--text-main)]"
          >
            {{ accuracyPercent === null ? '--' : `${accuracyPercent}%` }}
          </div>
        </div>
        <div class="piano-card px-3 py-1.5 lg:px-4 lg:py-2 rounded-2xl text-center">
          <div class="text-[11px] font-semibold text-[var(--text-muted)]">{{ msg.ear.completedLabel }}</div>
          <div class="text-[15px] lg:text-[18px] font-bold text-[var(--text-main)]">{{ solvedCount }}</div>
        </div>
      </div>
    </div>

    <!-- 参数配置条（调性 / 大小调 / 音数） -->
    <section class="piano-card p-3.5 lg:p-5 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-xs lg:text-[13.5px] font-semibold text-[var(--text-muted)] mr-1">
            {{ msg.ear.keyLabel }}
          </span>
          <button
            v-for="item in KEY_ROOT_OPTIONS"
            :key="item.root"
            type="button"
            data-testid="ear-key-root-btn"
            :aria-pressed="keyRoot === item.root"
            class="min-h-[42px] min-w-[42px] lg:min-h-[38px] lg:min-w-[38px] px-2.5 rounded-xl text-xs lg:text-[13.5px] font-bold transition-colors press-feedback focus-ring"
            :style="
              keyRoot === item.root
                ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }
            "
            @click="selectKeyRoot(item.root)"
          >
            {{ item.label }}
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <div class="w-[144px] lg:w-[168px]">
            <SegmentedControl
              size="sm"
              :aria-label="msg.ear.scaleLabel"
              :model-value="scaleMode"
              :options="scaleOptions"
              @update:model-value="setScaleMode($event)"
            />
          </div>
          <div class="w-[180px] lg:w-[210px]">
            <SegmentedControl
              size="sm"
              :aria-label="msg.ear.notesCountLabel"
              :model-value="String(noteCount)"
              :options="noteCountOptions"
              @update:model-value="setNoteCount($event)"
            />
          </div>
        </div>
      </div>
    </section>

    <!-- 中央旋律槽位舞台 -->
    <section class="piano-card p-4 lg:p-7 space-y-5">
      <!-- 音符槽位 -->
      <div class="flex items-center justify-center flex-wrap gap-2.5 sm:gap-3.5">
        <div
          v-for="(midi, idx) in challenge.targetMidis"
          :key="`${challenge.id}-${idx}`"
          data-testid="ear-note-slot"
          class="w-[62px] sm:w-[76px] lg:w-[88px] h-[74px] sm:h-[88px] lg:h-[96px] rounded-2xl border-2 flex flex-col items-center justify-center transition-all select-none"
          :style="
            idx < currentIndex
              ? {
                  backgroundColor: 'var(--color-correct-bg)',
                  borderColor: 'var(--color-correct)',
                  color: 'var(--color-correct)',
                }
              : playingSlotIndex === idx
                ? {
                    backgroundColor: 'var(--brand-soft)',
                    borderColor: 'var(--brand-line)',
                    color: 'var(--brand-ink)',
                    transform: 'scale(1.05)',
                  }
                : idx === currentIndex
                  ? {
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor:
                        statusBanner === 'wrong' ? 'var(--color-wrong)' : 'var(--brand-line)',
                      color: 'var(--text-main)',
                    }
                  : {
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-card)',
                      color: 'var(--text-muted)',
                    }
          "
        >
          <template v-if="idx < currentIndex">
            <span class="text-[17px] lg:text-[21px] font-bold tabular-nums leading-none">
              {{ challenge.pitchNames[idx] }}
            </span>
            <span class="text-[11px] lg:text-[13px] font-semibold opacity-80 mt-1 tabular-nums">
              {{ challenge.degreeLabels[idx] }}
            </span>
          </template>
          <template v-else-if="idx === hintedIndex">
            <span class="text-[16px] lg:text-[20px] font-bold text-[var(--brand-focus)] tabular-nums leading-none">
              {{ challenge.pitchNames[idx] }}
            </span>
            <span class="text-[11px] font-semibold opacity-75 mt-1 tabular-nums">
              {{ challenge.degreeLabels[idx] }}
            </span>
          </template>
          <template v-else>
            <span
              class="text-[22px] lg:text-[26px] font-bold leading-none"
              :data-midi-hint="midi"
            >
              ?
            </span>
          </template>
        </div>
      </div>

      <!-- 状态反馈提示 -->
      <div class="text-center min-h-[24px] flex items-center justify-center">
        <span
          v-if="statusBanner === 'completed'"
          class="inline-flex items-center gap-1.5 text-xs lg:text-[14px] font-bold text-[var(--color-correct)]"
        >
          <Sparkles class="w-4 h-4" />
          {{ msg.ear.feedbackCompleted }}
        </span>
        <span
          v-else-if="statusBanner === 'wrong'"
          data-testid="ear-feedback-wrong"
          class="text-xs lg:text-[14px] font-semibold text-[var(--color-wrong)]"
        >
          {{ msg.ear.feedbackWrong }}
        </span>
        <span
          v-else-if="statusBanner === 'playing'"
          class="inline-flex items-center gap-1.5 text-xs lg:text-[14px] font-semibold text-[var(--brand-focus)]"
        >
          <Volume2 class="w-4 h-4" />
          {{ msg.ear.playingMelodyBtn }}
        </span>
        <span
          v-else-if="currentIndex > 0"
          class="text-xs lg:text-[14px] font-semibold text-[var(--color-correct)]"
        >
          {{ msg.ear.feedbackCorrect }}
        </span>
        <span
          v-else
          class="text-xs lg:text-[14px] font-medium text-[var(--text-muted)]"
        >
          {{ hasPlayedCurrent ? msg.ear.promptPlayHint : msg.ear.promptListenHint }}
        </span>
      </div>

      <!-- 主操作按钮栏 -->
      <div class="flex flex-wrap items-center justify-center gap-2.5 lg:gap-3">
        <button
          type="button"
          data-testid="ear-play-melody-btn"
          class="btn-brand-glow h-11 lg:h-12 px-5 lg:px-7 rounded-2xl text-[13.5px] lg:text-[15px] font-bold inline-flex items-center gap-2 focus-ring"
          @click="playMelody"
        >
          <Play class="w-4 h-4 fill-current" />
          <span>{{ hasPlayedCurrent ? msg.ear.replayMelodyBtn : msg.ear.playMelodyBtn }}</span>
        </button>

        <button
          type="button"
          data-testid="ear-hint-btn"
          class="h-11 lg:h-12 px-4 rounded-2xl text-[13px] lg:text-[14.5px] font-semibold inline-flex items-center gap-1.5 press-feedback focus-ring"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          @click="revealCurrentHint"
        >
          <Lightbulb class="w-4 h-4 text-[var(--brand-line)]" />
          <span>{{ msg.ear.hintCurrentBtn }}</span>
        </button>

        <button
          type="button"
          data-testid="ear-next-btn"
          class="h-11 lg:h-12 px-4 rounded-2xl text-[13px] lg:text-[14.5px] font-semibold inline-flex items-center gap-1.5 press-feedback focus-ring"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          @click="createNextChallenge(false)"
        >
          <RotateCw class="w-4 h-4" />
          <span>{{ msg.ear.nextQuestionBtn }}</span>
        </button>
      </div>
    </section>

    <!-- 底部全硬件交互键盘（平板默认 37 键且支持 37/88 自由切换） -->
    <div class="space-y-2">
      <div v-if="uiStore.isWebStudioLayout" class="flex items-center justify-end gap-2">
        <span class="text-xs font-semibold text-[var(--text-muted)]">
          {{ msg.ear.pianoRangeLabel }}
        </span>
        <div class="w-[152px]">
          <SegmentedControl
            size="sm"
            :aria-label="msg.ear.pianoRangeLabel"
            :model-value="keyboardRange"
            :options="rangeOptions"
            @update:model-value="setKeyboardRange($event as '37' | '88')"
          />
        </div>
      </div>

      <PianoKeyboard
        :studio-mode="false"
        mode="practice"
        :expected-next-notes="[]"
        :last-feedback="lastFeedback"
        :range-mode="uiStore.isWebStudioLayout ? keyboardRange : '37'"
        :is-expanded="uiStore.isWebStudioLayout"
        :show-black-key-labels="uiStore.showBlackKeyLabels"
      />
    </div>
  </div>
</template>

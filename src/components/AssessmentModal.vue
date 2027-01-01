<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import VChart from 'vue-echarts';
import { Star, X, RotateCcw, Archive, BookOpenCheck, Flame } from 'lucide-vue-next';
import { useDialogA11y } from '../composables/useDialogA11y';
import { ensureEchartsRegistered } from '../lib/echarts';
import { useThemeStore } from '../stores/theme';
import { useUiStore } from '../stores/ui';
import { extractWeakMeasureZones } from '../engine/evaluator/scorer';
import type { AssessmentReport, WeakMeasureZone } from '../engine/types';
import { useMessages } from '../i18n';

ensureEchartsRegistered();

interface Props {
  visible: boolean;
  report: AssessmentReport | null;
  totalMeasures?: number;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'retry'): void;
  (e: 'practice'): void;
  (e: 'open-archive'): void;
  (e: 'drill-weak-zone', zone: WeakMeasureZone): void;
}>();

const msg = useMessages();
const themeStore = useThemeStore();
const uiStore = useUiStore();

const modalDialogRef = ref<HTMLElement | null>(null);
const displayedScore = ref<number>(0);
let scoreRafId: number | null = null;

function cancelScoreAnimation(): void {
  if (scoreRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(scoreRafId);
  }
  scoreRafId = null;
}

function animateScoreCountUp(target: number): void {
  cancelScoreAnimation();
  const clamped = Math.max(0, Math.round(target));
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (
    prefersReduced ||
    clamped === 0 ||
    typeof requestAnimationFrame !== 'function' ||
    typeof performance === 'undefined'
  ) {
    displayedScore.value = clamped;
    return;
  }

  displayedScore.value = 0;
  const durationMs = 450;
  const startMs = performance.now();

  const step = (now: number) => {
    const progress = Math.min(1, (now - startMs) / durationMs);
    const eased = 1 - Math.pow(1 - progress, 3);
    displayedScore.value = Math.round(clamped * eased);
    if (progress < 1) {
      scoreRafId = requestAnimationFrame(step);
    } else {
      displayedScore.value = clamped;
      scoreRafId = null;
    }
  };
  scoreRafId = requestAnimationFrame(step);
}

useDialogA11y(
  () => Boolean(props.visible && props.report),
  modalDialogRef,
  () => emit('close')
);

watch(
  () => [props.visible, props.report?.id, props.report?.overallScore] as const,
  ([isVisible, _id, score]) => {
    if (isVisible && props.report) {
      animateScoreCountUp(score ?? props.report.overallScore);
    } else {
      cancelScoreAnimation();
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  cancelScoreAnimation();
});

const weakZones = computed<WeakMeasureZone[]>(() => {
  const r = props.report;
  if (!r) return [];
  if (r.weakZones && r.weakZones.length > 0) {
    return r.weakZones;
  }
  if (r.mistakes.length === 0) return [];
  let maxMistakeBar = 1;
  for (const m of r.mistakes) {
    const bar = m.measureNumber || 1;
    if (bar > maxMistakeBar) {
      maxMistakeBar = bar;
    }
  }
  const totalBars = Math.max(props.totalMeasures ?? 0, maxMistakeBar);
  return extractWeakMeasureZones(r.mistakes, totalBars, 3);
});

const topWeakZone = computed<WeakMeasureZone | null>(() => weakZones.value[0] ?? null);

const radarOption = computed(() => {
  const r = props.report;
  if (!r) return {};
  const d = r.dimensions;
  const dark = themeStore.isDark;
  return {
    animationDuration: 220,
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      backgroundColor: dark ? '#181A20' : '#1C1917',
      borderColor: 'rgba(255,255,255,0.12)',
      textStyle: {
        color: '#FAF7F2',
        fontSize: 12,
        fontFamily: "'Plus Jakarta Sans Variable', 'Noto Sans SC', sans-serif",
      },
    },
    radar: {
      radius: '56%',
      center: ['50%', '50%'],
      splitNumber: 4,
      indicator: [
        { name: msg.dimensions.pitchAccuracy, max: 100 },
        { name: msg.dimensions.relativeRhythm, max: 100 },
        { name: msg.dimensions.tempoAdherence, max: 100 },
        { name: msg.dimensions.steadiness, max: 100 },
        { name: msg.dimensions.completeness, max: 100 },
      ],
      axisName: {
        color: dark ? '#E4E4E7' : '#3F3A36',
        fontSize: uiStore.isDesktopLayout ? 13 : 11.5,
        fontFamily: "'Plus Jakarta Sans Variable', 'Noto Sans SC', sans-serif",
      },
      splitArea: {
        areaStyle: {
          color: dark
            ? ['rgba(255,255,255,0.02)', 'rgba(255,255,255,0.04)']
            : ['rgba(194,65,12,0.025)', 'rgba(194,65,12,0.05)'],
        },
      },
      axisLine: {
        lineStyle: { color: dark ? 'rgba(255,255,255,0.12)' : 'rgba(28,25,23,0.12)' },
      },
      splitLine: {
        lineStyle: { color: dark ? 'rgba(255,255,255,0.1)' : 'rgba(28,25,23,0.09)' },
      },
    },
    series: [
      {
        type: 'radar',
        data: [
          {
            value: [
              d.pitchAccuracy,
              d.relativeRhythm,
              d.tempoAdherence,
              d.steadiness,
              d.completeness,
            ],
            name: msg.assessmentModal.seriesTitle,
            symbol: 'circle',
            symbolSize: 5,
            lineStyle: { color: dark ? '#FB923C' : '#C2410C', width: 2 },
            itemStyle: { color: dark ? '#FB923C' : '#C2410C' },
            areaStyle: {
              color: dark ? 'rgba(251, 146, 60, 0.25)' : 'rgba(194, 65, 12, 0.22)',
            },
          },
        ],
      },
    ],
  };
});

const dimensionCards = computed(() => {
  const r = props.report;
  if (!r) return [];
  return [
    { label: msg.dimensions.pitchAccuracy, value: r.dimensions.pitchAccuracy },
    { label: msg.dimensions.relativeRhythm, value: r.dimensions.relativeRhythm },
    { label: msg.dimensions.tempoAdherence, value: r.dimensions.tempoAdherence },
    { label: msg.dimensions.steadiness, value: r.dimensions.steadiness },
    { label: msg.dimensions.completeness, value: r.dimensions.completeness },
  ];
});

const zeroMistakeSummary = computed(() => {
  const r = props.report;
  if (!r) {
    return { text: '', strong: false };
  }
  const strong =
    r.overallScore >= 85 &&
    r.dimensions.relativeRhythm >= 75 &&
    r.dimensions.steadiness >= 75;
  if (strong) {
    return {
      text: msg.assessmentModal.zeroMistakeStrong,
      strong: true,
    };
  }
  return {
    text: msg.assessmentModal.zeroMistakeRhythmHint,
    strong: false,
  };
});
</script>

<template>
  <Teleport defer to="#phone-overlay-host">
    <Transition name="assess-modal">
      <div
        v-if="visible && report"
        class="pointer-events-auto absolute inset-0 z-50 flex items-end sm:items-center justify-center overlay-scrim p-2.5 sm:p-4 isolate"
        @click.self="emit('close')"
      >
        <div
          ref="modalDialogRef"
          role="dialog"
          aria-modal="true"
          :aria-label="msg.assessmentModal.title"
          tabindex="-1"
          class="assess-panel w-full max-w-[410px] md:max-w-[560px] lg:max-w-[760px] max-h-[90%] flex flex-col rounded-[24px] shadow-2xl overflow-hidden border focus:outline-none"
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-card)',
            color: 'var(--text-main)',
          }"
        >
        <div
          class="flex items-center justify-between px-4 py-3 lg:px-5 lg:py-3.5 border-b shrink-0"
          :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <h2 class="text-[15px] lg:text-[18px] font-bold">{{ msg.assessmentModal.title }}</h2>
              <span
                v-if="report.isDemo"
                data-testid="assessment-demo-badge"
                class="text-[11px] lg:text-[13px] px-2 lg:px-2.5 py-0.5 rounded-full font-semibold"
                :style="{
                  backgroundColor: 'var(--brand-soft)',
                  color: 'var(--brand-ink)',
                }"
              >
                {{ msg.assessmentModal.demoReportTag }}
              </span>
              <span
                v-else
                data-testid="assessment-saved-badge"
                class="text-[11px] lg:text-[13px] px-2 lg:px-2.5 py-0.5 rounded-full font-semibold"
                :style="{
                  backgroundColor: 'var(--color-correct-bg)',
                  color: 'var(--color-correct)',
                }"
              >
                {{ msg.assessmentModal.autoSavedTag }}
              </span>
            </div>
            <p class="text-xs lg:text-[14px] text-[var(--text-muted)] truncate mt-0.5 tabular-nums">
              {{ report.scoreTitle }} · {{ msg.assessmentModal.measuredPrefix }} {{ report.detectedBpm }}/{{ report.targetBpm }} {{ msg.common.bpm }}
            </p>
          </div>

          <button
            type="button"
            class="w-8 h-8 lg:w-9 lg:h-9 rounded-full flex items-center justify-center shrink-0 press-feedback text-[var(--text-muted)]"
            :style="{ backgroundColor: 'var(--bg-card)' }"
            :aria-label="msg.assessmentModal.closeAria"
            @click="emit('close')"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <div class="flex-1 overflow-y-auto scroll-contain hairline-scroll px-4 py-3.5 lg:p-6 space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start">
          <div class="lg:col-span-5 space-y-3">
            <div class="flex items-center justify-between">
              <div class="flex items-baseline gap-1.5">
                <span
                  data-testid="assessment-overall-score"
                  class="text-4xl font-bold tabular-nums leading-none"
                >
                  {{ displayedScore }}
                </span>
                <span class="text-xs lg:text-[14px] text-[var(--text-muted)]">/ 100 {{ msg.common.scoreUnit }}</span>
              </div>

              <div class="flex items-center gap-1">
                <Star
                  v-for="s in 5"
                  :key="s"
                  class="w-4 h-4"
                  :class="s <= report.stars ? '' : 'text-stone-300 dark:text-zinc-700'"
                  :style="
                    s <= report.stars
                      ? { color: 'var(--brand-focus)', fill: 'var(--brand-focus)' }
                      : undefined
                  "
                />
              </div>
            </div>

            <div class="w-full h-[222px]">
              <VChart :option="radarOption" autoresize />
            </div>

            <p
              data-testid="assessment-dynamics-note"
              class="text-[12px] lg:text-[13px] leading-relaxed text-[var(--text-body)] text-left"
            >
              {{ msg.assessmentModal.dynamicsPedalNote }}
            </p>
          </div>

          <div class="lg:col-span-7 space-y-3.5">
            <div class="grid grid-cols-3 gap-2 lg:gap-2.5">
            <div
              v-for="item in dimensionCards"
              :key="item.label"
              class="rounded-xl px-2.5 py-2 lg:px-3 lg:py-2.5"
              :style="{ backgroundColor: 'var(--bg-subtle)' }"
            >
              <div class="text-[11px] lg:text-[13px] text-[var(--text-muted)] truncate">{{ item.label }}</div>
              <div class="text-[15px] lg:text-[17px] font-bold tabular-nums mt-0.5">
                {{ item.value }}<span class="text-[11px] lg:text-[12.5px] font-normal text-[var(--text-muted)]">{{ msg.common.scoreUnit }}</span>
              </div>
            </div>

            <div
              class="rounded-xl px-2.5 py-2 lg:px-3 lg:py-2.5"
              :style="{ backgroundColor: 'var(--bg-subtle)' }"
            >
              <div class="text-[11px] lg:text-[13px] text-[var(--text-muted)]">{{ msg.assessmentModal.hitWrongMissed }}</div>
              <div class="text-xs lg:text-[14px] font-bold tabular-nums mt-1">
                <span :style="{ color: 'var(--color-correct)' }">{{ report.matchedCount }}</span>
                <span class="mx-0.5 text-[var(--text-muted)]">/</span>
                <span :style="{ color: 'var(--color-wrong)' }">{{ report.wrongCount }}</span>
                <span class="mx-0.5 text-[var(--text-muted)]">/</span>
                <span class="text-[var(--text-muted)]">{{ report.missedCount }}</span>
              </div>
            </div>
          </div>

          <!-- 薄弱小节一键回炉特训闭环 -->
          <div
            v-if="topWeakZone"
            class="rounded-2xl p-3 lg:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            :style="{ backgroundColor: 'var(--brand-soft)' }"
          >
            <div class="min-w-0 flex-1">
              <div class="text-xs lg:text-[14px] font-bold tabular-nums" :style="{ color: 'var(--brand-ink)' }">
                M{{ topWeakZone.startMeasure }}–M{{ topWeakZone.endMeasure }} · {{ topWeakZone.mistakeCount }} {{ msg.assessmentModal.weakZoneCountSuffix }}
              </div>
              <div
                data-testid="assessment-weak-zone-desc"
                class="text-[11px] lg:text-[13px] text-[var(--text-body)] mt-0.5 leading-snug break-words"
              >
                {{ msg.assessmentModal.weakZoneDesc }}
              </div>
            </div>
            <button
              type="button"
              class="h-8 px-3 lg:h-10 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center press-feedback"
              :style="{ backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }"
              @click="emit('drill-weak-zone', topWeakZone)"
            >
              <Flame class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
              <span>{{ msg.assessmentModal.weakZoneBtnPrefix }}（M{{ topWeakZone.startMeasure }}–M{{ topWeakZone.endMeasure }}）</span>
            </button>
          </div>

          <div
            class="rounded-xl p-3 lg:p-3.5"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <div class="text-xs lg:text-[14px] font-semibold text-[var(--text-body)] mb-2">
              {{ msg.assessmentModal.mistakesTitlePrefix }} {{ report.mistakes.length }} {{ msg.assessmentModal.mistakesTitleSuffix }}
            </div>
            <div
              v-if="report.mistakes.length === 0"
              class="text-xs lg:text-[13.5px] py-2 text-center font-medium leading-relaxed"
              :style="{
                color: zeroMistakeSummary.strong ? 'var(--color-correct)' : 'var(--text-body)',
              }"
            >
              {{ zeroMistakeSummary.text }}
            </div>
            <div v-else class="relative">
              <ul
                data-testid="assessment-mistakes-list"
                class="space-y-1.5 max-h-32 overflow-y-auto hairline-scroll text-xs lg:text-[13.5px]"
                :class="report.mistakes.length > 3 ? 'pb-4 assess-list-fade' : ''"
              >
                <li
                  v-for="(m, idx) in report.mistakes.slice(0, 12)"
                  :key="idx"
                  class="flex items-center justify-between px-2.5 py-1.5 rounded-lg"
                  :style="{ backgroundColor: 'var(--bg-card)' }"
                >
                  <span class="text-[var(--text-muted)] tabular-nums">
                    {{ msg.assessmentModal.measurePrefix }}{{ m.measureNumber }}{{ msg.assessmentModal.measureSuffix }}
                  </span>
                  <span v-if="m.kind === 'wrong-note'" :style="{ color: 'var(--color-wrong)' }">
                    <strong>{{ m.expectedPitch }}</strong> · {{ msg.assessmentModal.playedLabel }}
                    <strong>{{ m.playedPitch }}</strong>
                  </span>
                  <span v-else class="text-[var(--text-body)]">
                    {{ msg.assessmentModal.missedLabel }} <strong>{{ m.expectedPitch }}</strong>
                  </span>
                </li>
              </ul>
              <div
                v-if="report.mistakes.length > 3"
                aria-hidden="true"
                class="pointer-events-none absolute inset-x-0 bottom-0 h-6 rounded-b-lg"
                style="background: linear-gradient(to bottom, transparent 0%, var(--bg-subtle) 100%)"
              />
            </div>
            </div>
          </div>
        </div>

        <div
          class="px-4 py-3 lg:px-5 lg:py-3.5 border-t flex items-center gap-2 lg:gap-2.5 shrink-0"
          :style="{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-card)',
            paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
          }"
        >
          <button
            type="button"
            class="h-9 px-3 lg:h-11 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback"
            :style="{
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-main)',
            }"
            @click="emit('open-archive')"
          >
            <Archive class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>{{ msg.assessmentModal.archiveReplayBtn }}</span>
          </button>

          <button
            type="button"
            class="h-9 px-3 lg:h-11 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback"
            :style="{
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-main)',
            }"
            @click="emit('practice')"
          >
            <BookOpenCheck class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>{{ msg.assessmentModal.backPracticeBtn }}</span>
          </button>

          <button
            type="button"
            class="flex-1 h-9 lg:h-11 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback"
            :style="{ backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }"
            @click="emit('retry')"
          >
            <RotateCcw class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>{{ msg.assessmentModal.retryBtn }}</span>
          </button>
        </div>
      </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.assess-modal-enter-active {
  transition: opacity 220ms ease;
}
.assess-modal-leave-active {
  transition: opacity var(--ease-exit);
}
.assess-modal-enter-from,
.assess-modal-leave-to {
  opacity: 0;
}

@media (max-width: 1023px) {
  .assess-modal-enter-active .assess-panel {
    transition:
      transform 320ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 220ms ease;
  }
  .assess-modal-leave-active .assess-panel {
    transition:
      transform var(--ease-exit),
      opacity 150ms ease;
  }
  .assess-modal-enter-from .assess-panel,
  .assess-modal-leave-to .assess-panel {
    transform: translateY(24px);
    opacity: 0;
  }
}

@media (min-width: 1024px) {
  .assess-modal-enter-active .assess-panel {
    transition:
      transform 220ms var(--ease-spring),
      opacity 180ms ease;
  }
  .assess-modal-leave-active .assess-panel {
    transition:
      transform 150ms var(--ease-exit),
      opacity 140ms ease;
  }
  .assess-modal-enter-from .assess-panel {
    transform: scale(0.96) translateY(8px);
    opacity: 0;
  }
  .assess-modal-leave-to .assess-panel {
    transform: scale(0.98);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .assess-modal-enter-from .assess-panel,
  .assess-modal-leave-to .assess-panel {
    transform: none;
  }
}

.assess-list-fade {
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 16px), transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 16px), transparent 100%);
}
</style>

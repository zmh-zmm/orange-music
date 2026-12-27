<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  Check,
  Heart,
  Loader2,
  Pause,
  Play,
  Star,
  Target,
  X,
} from 'lucide-vue-next';
import type { ScoreSectionBookmark } from '../data/score-catalog';
import { ScoreAuditionController } from '../engine/audio/score-preview';
import { levelToRoman } from '../engine/score/cover-generator';
import { useLocale, useMessages } from '../i18n';
import { engineRuntime } from '../stores/device';
import { useLibraryStore, type UnifiedScoreItem } from '../stores/library';
import { useSessionStore } from '../stores/session';
import { useUiStore, type ScoreNotationMode } from '../stores/ui';
import { useDialogA11y } from '../composables/useDialogA11y';
import SegmentedControl from './ui/SegmentedControl.vue';
import ScoreCoverArt from './ui/ScoreCoverArt.vue';

interface Props {
  modelValue: boolean;
  score: UnifiedScoreItem | null;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (
    e: 'launch',
    payload: {
      score: UnifiedScoreItem;
      mode: 'practice' | 'assessment';
      sectionId?: string;
      speedRatio?: number;
    }
  ): void;
}>();

const msg = useMessages();
const { locale } = useLocale();
const libraryStore = useLibraryStore();
const sessionStore = useSessionStore();
const uiStore = useUiStore();

const dialogRef = ref<HTMLElement | null>(null);
const isPreviewLoading = ref(false);
const isPreviewPlaying = ref(false);
const selectedSectionId = ref<string | null>(null);
let auditionReqSeq = 0;

const auditionController = new ScoreAuditionController({
  instrument: engineRuntime.instrument,
  isHardMutedLocked: () => sessionStore.mode === 'assessment',
});

const displayTitle = computed(() => {
  if (!props.score) return '';
  return locale.value === 'en-US'
    ? props.score.titleEn || props.score.title
    : props.score.title;
});

const displayComposer = computed(() => {
  if (!props.score) return '';
  const raw =
    locale.value === 'en-US'
      ? props.score.composerEn || props.score.composer
      : props.score.composer;
  return raw.replace(/（Public Domain）|\(Public Domain\)/g, '').trim();
});

const displayTags = computed(() => {
  if (!props.score) return [];
  const tags =
    locale.value === 'en-US'
      ? props.score.tagsEn || props.score.tags
      : props.score.tags;
  return tags.slice(0, 3);
});

const isFavorite = computed(() =>
  props.score ? libraryStore.isFavoriteScore(props.score.id) : false
);

const romanLevel = computed(() =>
  props.score ? levelToRoman(props.score.difficultyLevel) : 'III'
);

const formattedDuration = computed(() => {
  const sec = props.score?.estimatedSec;
  if (!sec || sec <= 0) return '';
  if (sec < 60) return `${sec}${locale.value === 'en-US' ? 's' : '秒'}`;
  return `${locale.value === 'en-US' ? '~' : '约 '}${Math.max(1, Math.round(sec / 60))} ${msg.common.minShort}`;
});

const bestScoreSummary = computed(() => {
  if (!props.score) return null;
  const matching = libraryStore.reports.filter(
    (r) => r.scoreId === props.score!.id && !r.isDemo
  );
  if (matching.length === 0) return null;
  const best = matching.reduce((a, b) => (b.overallScore > a.overallScore ? b : a));
  return {
    score: best.overallScore,
    stars: best.stars,
  };
});

const scoreSections = computed<ScoreSectionBookmark[]>(
  () => props.score?.sections ?? []
);

const selectedSection = computed<ScoreSectionBookmark | null>(() => {
  if (!selectedSectionId.value) return null;
  return scoreSections.value.find((s) => s.id === selectedSectionId.value) ?? null;
});

function selectSectionOption(sectionId: string | null): void {
  if (selectedSectionId.value === sectionId) return;
  selectedSectionId.value = sectionId;
  if (isPreviewPlaying.value || isPreviewLoading.value) {
    stopPreview();
  }
}

const notationOptions = computed(() => [
  { value: 'staff', label: msg.practice.notationStaff },
  { value: 'jianpu', label: msg.practice.notationJianpu },
  { value: 'waterfall', label: msg.practice.notationWaterfall },
]);

const glowStyle = computed(() => {
  const hex = props.score?.coverAccent || '#C2410C';
  return {
    background: `radial-gradient(circle at 50% 24%, ${hex}48 0%, ${hex}18 46%, transparent 78%)`,
  };
});

function stopPreview(): void {
  auditionReqSeq += 1;
  isPreviewLoading.value = false;
  isPreviewPlaying.value = false;
  auditionController.stopPreview();
}

async function togglePreview(): Promise<void> {
  if (!props.score) return;
  if (isPreviewPlaying.value || isPreviewLoading.value) {
    stopPreview();
    return;
  }

  engineRuntime.instrument.unlockSync();
  const reqId = ++auditionReqSeq;
  isPreviewLoading.value = true;
  try {
    const parsed = await libraryStore.ensureScoreLoaded(props.score.id);
    if (reqId !== auditionReqSeq || !props.modelValue || !parsed) {
      isPreviewLoading.value = false;
      if (reqId === auditionReqSeq && props.modelValue && !parsed) {
        uiStore.showToast(msg.practice.scoreLoadFailedLabel, 'error');
      }
      return;
    }
    isPreviewLoading.value = false;
    auditionController.startPreview(parsed, {
      startMeasure: selectedSection.value?.startMeasure,
      endMeasure: selectedSection.value?.endMeasure,
      onPlayingChange: (playing) => {
        isPreviewPlaying.value = playing;
      },
    });
  } catch {
    if (reqId === auditionReqSeq) {
      isPreviewLoading.value = false;
      isPreviewPlaying.value = false;
      if (props.modelValue) {
        uiStore.showToast(msg.practice.scoreLoadFailedLabel, 'error');
      }
    }
  }
}

function handleToggleFavorite(): void {
  if (!props.score) return;
  const added = libraryStore.toggleFavoriteScore(props.score.id);
  uiStore.showToast(
    added ? msg.library.detailFavoritedToast : msg.library.detailUnfavoritedToast,
    'info',
    1500
  );
}

function close(): void {
  stopPreview();
  emit('update:modelValue', false);
}

function launch(mode: 'practice' | 'assessment'): void {
  if (!props.score) return;
  const selected = props.score;
  const chosenSec = mode === 'practice' ? selectedSection.value : null;
  stopPreview();
  emit('update:modelValue', false);
  emit('launch', {
    score: selected,
    mode,
    sectionId: chosenSec?.id,
    speedRatio: chosenSec?.recommendedSpeedRatio,
  });
}

watch(
  () => [props.modelValue, props.score?.id],
  () => {
    selectedSectionId.value = null;
    stopPreview();
  }
);

onBeforeUnmount(() => {
  stopPreview();
});

useDialogA11y(
  () => Boolean(props.modelValue && props.score),
  dialogRef,
  close
);
</script>

<template>
  <Teleport defer to="#phone-overlay-host">
    <Transition name="detail-sheet">
      <div
        v-if="modelValue && score"
        class="pointer-events-auto absolute inset-0 z-50 flex items-end md:items-center justify-center md:p-6 overlay-scrim isolate"
        role="dialog"
        aria-modal="true"
        :aria-label="displayTitle"
        @click.self="close"
      >
        <div
          ref="dialogRef"
          tabindex="-1"
          class="detail-panel relative w-full max-w-[430px] md:max-w-[780px] lg:max-w-[840px] max-h-[90%] md:max-h-[86vh] lg:max-h-[84vh] flex flex-col md:grid md:grid-cols-12 rounded-t-[28px] md:rounded-[28px] overflow-hidden shadow-2xl border-t border-x md:border focus:outline-none"
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-card)',
            color: 'var(--text-main)',
          }"
        >
          <!-- 1. 顶部 / 平板桌面左栏：封面氛围取色与沉浸试听区 -->
          <div class="relative pt-3 pb-4 px-4 md:col-span-5 md:py-5 md:px-5 lg:py-6 lg:px-6 md:border-r md:flex md:flex-col md:justify-center overflow-hidden shrink-0" :style="{ borderColor: 'var(--border-card)' }">
            <div class="pointer-events-none absolute inset-0" :style="glowStyle" />

            <!-- 抓手条 + 收藏心形 + 收起键 -->
            <div class="relative z-10 flex items-center justify-between md:absolute md:top-4 md:left-4 md:right-4">
              <button
                type="button"
                class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center backdrop-blur-md transition-transform press-feedback focus-ring"
                :style="{
                  backgroundColor: isFavorite ? 'rgba(225, 29, 72, 0.16)' : 'var(--bg-subtle)',
                  color: isFavorite ? '#E11D48' : 'var(--text-body)',
                }"
                :aria-label="msg.library.detailFavoriteAria"
                @click="handleToggleFavorite"
              >
                <Heart
                  class="w-4 h-4 transition-transform"
                  :class="isFavorite ? 'fill-current scale-110' : 'scale-100'"
                  style="transition-duration: 350ms; transition-timing-function: cubic-bezier(0.34, 1.48, 0.52, 1)"
                />
              </button>

              <span
                class="w-10 h-1 rounded-full md:hidden"
                :style="{ backgroundColor: 'var(--border-strong)' }"
              />

              <button
                type="button"
                class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center press-feedback text-[var(--text-muted)] focus-ring md:hidden"
                :style="{ backgroundColor: 'var(--bg-subtle)' }"
                :aria-label="msg.common.close"
                @click="close"
              >
                <X class="w-4 h-4" />
              </button>
            </div>

            <!-- 176x176 (桌面 212x212) 景深黑胶唱片封面 + 中央悬浮真钢试听按键 -->
            <div class="relative z-10 mt-3 md:mt-8 flex flex-col items-center">
              <div class="relative w-[176px] h-[176px] md:w-[196px] md:h-[196px] lg:w-[212px] lg:h-[212px]">
                <ScoreCoverArt
                  class="w-full h-full"
                  size="lg"
                  :score-id="score.id"
                  :title="displayTitle"
                  :cover-url="score.coverUrl"
                  :cover-accent="score.coverAccent"
                  :opus-code="score.opusCode"
                  :difficulty-level="score.difficultyLevel"
                  :source-kind="score.sourceKind"
                  :bpm="score.targetBpm"
                  :measures="score.measures"
                  :show-favorite-badge="false"
                >
                  <div class="absolute inset-0 flex items-center justify-center">
                    <button
                      type="button"
                      class="w-12 h-12 rounded-full flex items-center justify-center backdrop-blur-md transition-all press-feedback focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                      :class="isPreviewPlaying ? 'ring-2 ring-[#FB923C]/90 scale-105' : 'ring-1 ring-white/35'"
                      :style="{
                        backgroundColor: isPreviewPlaying
                          ? 'rgba(194, 65, 12, 0.88)'
                          : 'rgba(17, 18, 22, 0.62)',
                        color: '#FFFFFF',
                        boxShadow: isPreviewPlaying
                          ? '0 0 24px rgba(234, 88, 12, 0.55)'
                          : '0 8px 20px rgba(0, 0, 0, 0.35)',
                      }"
                      :aria-label="
                        isPreviewPlaying
                          ? msg.library.detailPreviewPause
                          : msg.library.detailPreviewPlay
                      "
                      @click.stop="togglePreview"
                    >
                      <Loader2 v-if="isPreviewLoading" class="w-5 h-5 animate-spin" />
                      <Pause v-else-if="isPreviewPlaying" class="w-5 h-5 fill-current" />
                      <Play v-else class="w-5 h-5 fill-current ml-0.5" />
                    </button>
                  </div>
                </ScoreCoverArt>
              </div>

              <div
                class="mt-3 text-[11px] lg:text-[13px] font-medium tabular-nums text-center max-w-full line-clamp-2 leading-snug px-2"
                :style="{ color: isPreviewPlaying ? 'var(--brand-ink)' : 'var(--text-muted)' }"
              >
                {{
                  isPreviewPlaying
                    ? msg.library.detailPreviewPlaying
                    : score.coverCredit || msg.library.detailPreviewPlay
                }}
              </div>
            </div>
          </div>

          <!-- 2 & 3. 右栏（移动中底部）：极简信息、独立分段选择与开练控制台 -->
          <div class="flex-1 min-h-0 flex flex-col md:col-span-7 md:h-full overflow-hidden">
            <div class="hidden md:flex items-center justify-end px-6 pt-4 shrink-0">
              <button
                type="button"
                class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center press-feedback text-[var(--text-muted)] focus-ring"
                :style="{ backgroundColor: 'var(--bg-subtle)' }"
                :aria-label="msg.common.close"
                @click="close"
              >
                <X class="w-4 h-4" />
              </button>
            </div>

            <div class="flex-1 min-h-0 overflow-y-auto hairline-scroll px-5 md:px-6 pb-4 md:pt-1 text-center md:text-left space-y-3 md:space-y-3.5">
            <div>
              <h2 class="text-[18px] md:font-display md:text-[21px] lg:text-[22px] font-bold tracking-tight text-[var(--text-main)] leading-snug">
                {{ displayTitle }}
              </h2>
              <p class="text-xs md:text-[13.5px] lg:text-[14px] text-[var(--text-muted)] mt-1 truncate">
                {{ displayComposer }}
              </p>
              <div class="mt-2 flex flex-wrap items-center justify-center md:justify-start gap-x-2 gap-y-1 text-xs md:text-[13.5px] lg:text-[14px] font-medium text-[var(--text-body)] tabular-nums">
                <span>{{ msg.library.detailLevelPrefix }} {{ romanLevel }}</span>
                <span v-if="score.measures">· {{ score.measures }} {{ msg.library.barsUnit }}</span>
                <span v-if="formattedDuration">· {{ formattedDuration }}</span>
                <span v-if="score.targetBpm">· {{ score.targetBpm }} {{ msg.common.bpm }}</span>
              </div>
            </div>

            <div v-if="displayTags.length > 0" class="flex flex-wrap items-center justify-center md:justify-start gap-1.5 md:gap-2">
              <span
                v-for="tag in displayTags"
                :key="tag"
                class="px-2.5 py-1 lg:px-3 rounded-full text-[11px] lg:text-[13px] font-medium"
                :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }"
              >
                {{ tag }}
              </span>
            </div>

            <div class="pt-0.5 flex justify-center md:justify-start">
              <div
                v-if="bestScoreSummary"
                class="inline-flex items-center gap-2 px-3 py-1.5 lg:px-3.5 rounded-full text-xs lg:text-[13.5px] font-semibold tabular-nums"
                :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
              >
                <span>{{ msg.library.detailBestScorePrefix }} {{ bestScoreSummary.score }} {{ msg.common.scoreUnit }}</span>
                <span class="inline-flex items-center gap-0.5">
                  <Star
                    v-for="s in 5"
                    :key="s"
                    class="w-3 h-3 lg:w-3.5 lg:h-3.5"
                    :class="s <= bestScoreSummary.stars ? 'fill-current' : 'opacity-30'"
                  />
                </span>
              </div>
              <span
                v-else
                class="text-[12px] lg:text-[13.5px] font-medium text-[var(--text-muted)]"
              >
                {{ msg.library.detailNoAssessmentYet }}
              </span>
            </div>

            <!-- 分段独立罗马分级选择器（当曲目拆出分段时显示） -->
            <div
              v-if="scoreSections.length > 0"
              class="pt-2 text-left space-y-2"
            >
              <div class="flex items-center justify-between px-0.5">
                <span class="text-xs lg:text-[14.5px] font-bold text-[var(--text-main)]">
                  {{ msg.library.detailSelectSectionTitle }}
                </span>
                <span class="text-[11px] lg:text-[13px] font-medium text-[var(--text-muted)] tabular-nums">
                  {{ scoreSections.length }} {{ msg.library.sectionsCountSuffix }}
                </span>
              </div>

              <div class="space-y-1.5 lg:space-y-2">
                <!-- 全曲完整版默认项 -->
                <button
                  type="button"
                  class="w-full px-3 py-2 lg:px-3.5 lg:py-3 rounded-xl border flex items-center justify-between gap-2 text-left press-feedback focus-ring"
                  :style="
                    selectedSectionId === null
                      ? {
                          backgroundColor: 'var(--brand-soft)',
                          borderColor: 'var(--brand-primary)',
                        }
                      : {
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'transparent',
                        }
                  "
                  @click="selectSectionOption(null)"
                >
                  <div class="flex items-center gap-2 lg:gap-2.5 min-w-0">
                    <span
                      class="w-6 h-6 lg:w-7 lg:h-7 rounded-lg text-[11px] lg:text-[13px] font-serif font-bold tracking-widest flex items-center justify-center shrink-0"
                      :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--brand-ink)' }"
                    >
                      {{ romanLevel }}
                    </span>
                    <span class="text-xs lg:text-[14px] font-semibold text-[var(--text-main)] truncate">
                      {{ msg.library.detailFullScoreOption }}
                    </span>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <span v-if="score.measures" class="text-[11px] lg:text-[13px] font-medium tabular-nums text-[var(--text-muted)]">
                      1–{{ score.measures }} {{ msg.library.barsUnit }}
                    </span>
                    <Check
                      v-if="selectedSectionId === null"
                      class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0"
                      :style="{ color: 'var(--brand-ink)' }"
                    />
                  </div>
                </button>

                <!-- 各个乐段卡片（显示本段独立罗马等级） -->
                <button
                  v-for="sec in scoreSections"
                  :key="sec.id"
                  type="button"
                  class="w-full px-3 py-2 lg:px-3.5 lg:py-3 rounded-xl border flex items-center justify-between gap-2 text-left press-feedback focus-ring"
                  :style="
                    selectedSectionId === sec.id
                      ? {
                          backgroundColor: 'var(--brand-soft)',
                          borderColor: 'var(--brand-primary)',
                        }
                      : {
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'transparent',
                        }
                  "
                  @click="selectSectionOption(sec.id)"
                >
                  <div class="flex items-center gap-2 lg:gap-2.5 min-w-0">
                    <span
                      class="w-6 h-6 lg:w-7 lg:h-7 rounded-lg text-[11px] lg:text-[13px] font-serif font-bold tracking-widest flex items-center justify-center shrink-0"
                      :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--brand-ink)' }"
                    >
                      {{ levelToRoman(sec.difficultyLevel) }}
                    </span>
                    <span class="text-xs lg:text-[14px] font-semibold text-[var(--text-main)] truncate">
                      {{ locale === 'en-US' ? sec.labelEn : sec.labelZh }}
                    </span>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <span class="text-[11px] lg:text-[13px] font-medium tabular-nums text-[var(--text-muted)]">
                      M{{ sec.startMeasure }}–{{ sec.endMeasure }}
                    </span>
                    <Check
                      v-if="selectedSectionId === sec.id"
                      class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0"
                      :style="{ color: 'var(--brand-ink)' }"
                    />
                  </div>
                </button>
              </div>

              <!-- 选中乐段后展示精简练琴要点与建议起手速度 -->
              <div
                v-if="selectedSection"
                class="rounded-xl px-3 py-2.5 lg:px-3.5 lg:py-3 text-[11px] lg:text-[13.5px] leading-relaxed space-y-1"
                :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--text-body)' }"
              >
                <div class="flex items-center justify-between gap-2 font-semibold" :style="{ color: 'var(--brand-ink)' }">
                  <span>
                    {{ levelToRoman(selectedSection.difficultyLevel) }} · {{ locale === 'en-US' ? selectedSection.labelEn : selectedSection.labelZh }}
                  </span>
                  <span v-if="selectedSection.recommendedSpeedRatio" class="tabular-nums">
                    {{ msg.library.detailRecommendedSpeedPrefix }} {{ Math.round(selectedSection.recommendedSpeedRatio * 100) }}%
                  </span>
                </div>
                <p v-if="locale === 'en-US' ? selectedSection.focusHintEn : selectedSection.focusHintZh">
                  {{ locale === 'en-US' ? selectedSection.focusHintEn : selectedSection.focusHintZh }}
                </p>
              </div>
            </div>
          </div>

          <!-- 3. 底部双模式开练控制台 -->
          <div
            class="shrink-0 px-4 lg:px-6 pt-3 border-t space-y-2.5 lg:space-y-3"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              paddingBottom: 'calc(18px + env(safe-area-inset-bottom, 0px))',
            }"
          >
            <div class="flex items-center justify-between gap-3">
              <span class="text-xs lg:text-[14px] font-semibold text-[var(--text-body)] shrink-0">
                {{ msg.library.detailDefaultNotation }}
              </span>
              <div class="w-[216px] lg:w-[270px]">
                <SegmentedControl
                  size="sm"
                  :model-value="uiStore.scoreNotationMode"
                  :options="notationOptions"
                  @update:model-value="uiStore.setScoreNotationMode($event as ScoreNotationMode)"
                />
              </div>
            </div>

            <div class="flex items-center gap-2.5 lg:gap-3">
              <button
                type="button"
                class="btn-brand-glow flex-[1.35] h-11 lg:h-12 rounded-2xl text-[13px] lg:text-[15px] font-bold flex items-center justify-center gap-1.5 focus-ring"
                @click="launch('practice')"
              >
                <Play class="w-4 h-4 fill-current shrink-0" />
                <span>{{ msg.library.detailStartPractice }}</span>
              </button>

              <button
                type="button"
                class="flex-1 h-11 lg:h-12 rounded-2xl text-[13px] lg:text-[15px] font-semibold flex items-center justify-center gap-1.5 press-feedback focus-ring"
                :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
                @click="launch('assessment')"
              >
                <Target class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
                <span>{{ msg.library.detailStartAssessment }}</span>
              </button>
            </div>
          </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.detail-sheet-enter-active {
  transition: opacity 220ms ease;
}
.detail-sheet-leave-active {
  transition: opacity var(--ease-exit);
}
.detail-sheet-enter-from,
.detail-sheet-leave-to {
  opacity: 0;
}

@media (max-width: 767px) {
  .detail-sheet-enter-active .detail-panel {
    transition: transform var(--spring-glide);
  }
  .detail-sheet-leave-active .detail-panel {
    transition: transform var(--ease-exit);
  }
  .detail-sheet-enter-from .detail-panel,
  .detail-sheet-leave-to .detail-panel {
    transform: translateY(100%);
  }
}

@media (min-width: 768px) {
  .detail-sheet-enter-active .detail-panel {
    transition:
      transform 200ms var(--ease-spring),
      opacity 160ms ease;
  }
  .detail-sheet-leave-active .detail-panel {
    transition:
      transform 150ms var(--ease-exit),
      opacity 140ms ease;
  }
  .detail-sheet-enter-from .detail-panel {
    transform: scale(0.96) translateY(8px);
    opacity: 0;
  }
  .detail-sheet-leave-to .detail-panel {
    transform: scale(0.98);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .detail-sheet-enter-from .detail-panel,
  .detail-sheet-leave-to .detail-panel {
    transform: none;
  }
}
</style>

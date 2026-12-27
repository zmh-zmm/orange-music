<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Play,
  Sparkles,
  Star,
  Target,
  X,
} from 'lucide-vue-next';
import { levelToRoman } from '../engine/score/cover-generator';
import { useLocale, useMessages } from '../i18n';
import { useLibraryStore } from '../stores/library';
import { useThemeStore } from '../stores/theme';
import { useUiStore, type ScoreNotationMode } from '../stores/ui';
import { useDialogA11y } from '../composables/useDialogA11y';
import type { CourseLessonItem } from '../data/courses';
import SegmentedControl from './ui/SegmentedControl.vue';

interface Props {
  modelValue: boolean;
  courseId: string | null;
  initialLessonId?: string | null;
}

export interface CourseLaunchPayload {
  scoreId: string;
  curriculumId: string;
  mode: 'practice' | 'assessment';
  sectionId?: string;
  speedRatio?: number;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'launch', payload: CourseLaunchPayload): void;
}>();

const msg = useMessages();
const { locale } = useLocale();
const libraryStore = useLibraryStore();
const themeStore = useThemeStore();
const uiStore = useUiStore();

const dialogRef = ref<HTMLElement | null>(null);
const selectedLessonId = ref<string | null>(null);

const course = computed(() => {
  if (!props.courseId) return null;
  return libraryStore.courseModulesProgress.find((c) => c.id === props.courseId) ?? null;
});

const selectedLesson = computed(() => {
  if (!course.value) return null;
  return (
    course.value.lessons.find((l) => l.id === selectedLessonId.value) ??
    course.value.lessons[0] ??
    null
  );
});

const glowStyle = computed(() => {
  const hex = course.value?.accentHex || '#C2410C';
  return {
    background: `radial-gradient(circle at 18% 12%, ${hex}44 0%, ${hex}15 48%, transparent 80%)`,
  };
});

const notationOptions = computed(() => [
  { value: 'staff', label: msg.practice.notationStaff },
  { value: 'jianpu', label: msg.practice.notationJianpu },
  { value: 'waterfall', label: msg.practice.notationWaterfall },
]);

function romanTintStyle(level: number): Record<string, string> {
  if (themeStore.isDark) {
    if (level <= 1) {
      return { backgroundColor: 'rgba(34, 197, 94, 0.16)', color: '#86EFAC' };
    }
    if (level === 2) {
      return { backgroundColor: 'rgba(132, 204, 22, 0.16)', color: '#BEF264' };
    }
    if (level === 3) {
      return { backgroundColor: 'rgba(245, 158, 11, 0.18)', color: '#FDE68A' };
    }
    if (level === 4) {
      return { backgroundColor: 'rgba(249, 115, 22, 0.2)', color: '#FDBA74' };
    }
    return { backgroundColor: 'rgba(234, 88, 12, 0.24)', color: '#FED7AA' };
  }
  if (level <= 1) {
    return { backgroundColor: 'rgba(20, 83, 45, 0.14)', color: '#14532D' };
  }
  if (level === 2) {
    return { backgroundColor: 'rgba(54, 83, 20, 0.14)', color: '#365314' };
  }
  if (level === 3) {
    return { backgroundColor: 'rgba(146, 64, 14, 0.14)', color: '#92400E' };
  }
  if (level === 4) {
    return { backgroundColor: 'rgba(154, 52, 18, 0.16)', color: '#9A3412' };
  }
  return { backgroundColor: 'rgba(124, 45, 18, 0.18)', color: '#7C2D12' };
}

function pickRecommendedLesson(lessons: Array<CourseLessonItem & { stars: number }>): string | null {
  const nextPending = lessons.find((l) => l.stars === 0);
  return (nextPending ?? lessons[0])?.id ?? null;
}

watch(
  () => [props.modelValue, props.courseId, props.initialLessonId] as const,
  ([visible]) => {
    if (visible && course.value) {
      if (
        props.initialLessonId &&
        course.value.lessons.some((l) => l.id === props.initialLessonId)
      ) {
        selectedLessonId.value = props.initialLessonId;
      } else {
        selectedLessonId.value = pickRecommendedLesson(course.value.lessons);
      }
    }
  },
  { immediate: true }
);

function close(): void {
  emit('update:modelValue', false);
}

useDialogA11y(
  () => Boolean(props.modelValue && course.value),
  dialogRef,
  close
);

function launchLesson(mode: 'practice' | 'assessment'): void {
  const lesson = selectedLesson.value;
  if (!lesson) return;
  emit('update:modelValue', false);
  emit('launch', {
    scoreId: lesson.scoreId,
    curriculumId: lesson.id,
    mode,
    sectionId: mode === 'practice' ? lesson.sectionId : undefined,
    speedRatio: mode === 'practice' ? lesson.recommendedSpeedRatio : undefined,
  });
}
</script>

<template>
  <Teleport defer to="#phone-overlay-host">
    <Transition name="course-sheet">
      <div
        v-if="modelValue && course"
        class="pointer-events-auto absolute inset-0 z-50 flex items-end md:items-center justify-center md:p-6 overlay-scrim isolate"
        role="dialog"
        aria-modal="true"
        :aria-label="locale === 'en-US' ? course.titleEn : course.titleZh"
        @click.self="close"
      >
        <div
          ref="dialogRef"
          tabindex="-1"
          class="course-panel relative w-full max-w-[430px] md:max-w-[820px] lg:max-w-[880px] max-h-[92%] md:max-h-[86vh] lg:max-h-[84vh] flex flex-col md:grid md:grid-cols-12 rounded-t-[28px] md:rounded-[28px] overflow-hidden shadow-2xl border-t border-x md:border focus:outline-none"
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-card)',
            color: 'var(--text-main)',
          }"
        >
          <!-- 1. 顶部 / 平板桌面左栏：课程总分级与当前选中课节弹前要点 -->
          <div class="relative pt-3 pb-4 px-4 md:col-span-5 md:p-5 lg:p-6 md:flex md:flex-col md:justify-between overflow-hidden shrink-0 border-b md:border-b-0 md:border-r" :style="{ borderColor: 'var(--border-card)' }">
            <div class="pointer-events-none absolute inset-0" :style="glowStyle" />

            <div class="relative z-10">
              <div class="flex items-center justify-between gap-2">
                <div class="inline-flex items-center gap-1.5 lg:gap-2">
                  <span
                    class="px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-full text-[11px] lg:text-[13px] font-serif font-bold tracking-widest"
                    :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                  >
                    {{ levelToRoman(course.difficultyLevel) }}
                  </span>
                  <span class="text-[11px] lg:text-[13px] font-mono font-semibold tracking-wider text-[var(--text-muted)]">
                    {{ course.coverCode }}
                  </span>
                </div>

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

              <div class="mt-3 space-y-1.5 lg:space-y-2">
                <div class="text-[11px] lg:text-[13px] font-semibold" :style="{ color: 'var(--brand-ink)' }">
                  {{ locale === 'en-US' ? course.tierLabelEn : course.tierLabelZh }}
                </div>
                <h2 class="text-[18px] lg:font-display lg:text-[21px] font-bold tracking-tight text-[var(--text-main)] leading-snug">
                  {{ locale === 'en-US' ? course.titleEn : course.titleZh }}
                </h2>
                <p class="text-xs lg:text-[14px] leading-relaxed text-[var(--text-muted)]">
                  {{ locale === 'en-US' ? course.summaryEn : course.summaryZh }}
                </p>

                <!-- 课程总完成进度条 -->
                <div class="pt-2">
                  <div class="flex items-center justify-between text-[11px] lg:text-[13px] font-semibold tabular-nums">
                    <span class="text-[var(--text-body)]">
                      {{ msg.library.courseCompletedPrefix }} {{ course.completedLessons }} / {{ course.totalLessons }} {{ msg.library.courseLessonCountSuffix }}
                    </span>
                    <span :style="{ color: 'var(--brand-ink)' }">
                      {{ course.earnedStars }} / {{ course.maxStars }} ★
                    </span>
                  </div>
                  <div
                    class="mt-1.5 h-1.5 lg:h-2 w-full rounded-full overflow-hidden"
                    :style="{ backgroundColor: 'var(--bg-subtle)' }"
                  >
                    <div
                      class="h-full rounded-full transition-all duration-300"
                      :style="{
                        width: `${Math.round((course.completedLessons / Math.max(1, course.totalLessons)) * 100)}%`,
                        backgroundColor: 'var(--brand-primary)',
                      }"
                    />
                  </div>
                </div>
              </div>
            </div>

            <!-- 平板与桌面左栏底部高亮当前选中课节的 30 秒弹前要点 -->
            <div
              v-if="selectedLesson"
              class="hidden md:block relative z-10 mt-4 rounded-2xl p-3.5 lg:p-4 border space-y-2 lg:space-y-2.5"
              :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="inline-flex items-center gap-1.5 text-[11px] lg:text-[13.5px] font-bold" :style="{ color: 'var(--brand-ink)' }">
                  <Sparkles class="w-3 h-3 lg:w-3.5 lg:h-3.5 shrink-0" />
                  {{ msg.library.coursePrepTipsTitle }}
                </span>
                <span
                  v-if="selectedLesson.recommendedSpeedRatio"
                  class="px-2 py-0.5 lg:px-2.5 rounded-full text-[10px] lg:text-[12.5px] font-semibold tabular-nums"
                  :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                >
                  {{ msg.library.courseRecommendSpeedPrefix }} {{ Math.round(selectedLesson.recommendedSpeedRatio * 100) }}%
                </span>
              </div>
              <ol class="space-y-1.5 lg:space-y-2">
                <li
                  v-for="(tip, tIdx) in locale === 'en-US' ? selectedLesson.prepTipsEn : selectedLesson.prepTipsZh"
                  :key="tIdx"
                  class="flex items-start gap-2 text-[11px] lg:text-[13.5px] leading-relaxed text-[var(--text-body)]"
                >
                  <span
                    class="w-4 h-4 lg:w-5 lg:h-5 rounded-full text-[10px] lg:text-[12px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums"
                    :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--brand-ink)' }"
                  >
                    {{ tIdx + 1 }}
                  </span>
                  <span class="flex-1">{{ tip }}</span>
                </li>
              </ol>
            </div>
          </div>

          <!-- 2 & 3. 右栏（移动下区）：可展开递进课节清单 + 底部操作台 -->
          <div class="flex-1 min-h-0 flex flex-col md:col-span-7 overflow-hidden">
            <div class="hidden md:flex items-center justify-between px-5 pt-4 pb-1 shrink-0">
              <span class="text-xs lg:text-[14px] font-bold text-[var(--text-muted)]">
                {{ course.lessons.length }} {{ msg.library.courseLessonCountSuffix }}
              </span>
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

            <div class="flex-1 min-h-0 overflow-y-auto hairline-scroll px-3.5 py-3 lg:px-5 lg:py-3.5 space-y-2.5 lg:space-y-3">
            <div
              v-for="(lesson, idx) in course.lessons"
              :key="lesson.id"
              class="rounded-2xl border transition-all overflow-hidden"
              :style="
                selectedLesson?.id === lesson.id
                  ? {
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--brand-primary)',
                      boxShadow: '0 8px 20px -10px rgba(194, 65, 12, 0.25)',
                    }
                  : {
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-card)',
                    }
              "
            >
              <button
                type="button"
                class="w-full px-3 py-3 lg:px-4 lg:py-3.5 flex items-start gap-2.5 lg:gap-3 text-left press-feedback focus-ring"
                @click="selectedLessonId = lesson.id"
              >
                <!-- 左侧课节独立罗马数字徽章 -->
                <div
                  class="w-10 h-10 lg:w-12 lg:h-12 rounded-xl flex flex-col items-center justify-center shrink-0 mt-0.5"
                  :style="romanTintStyle(lesson.difficultyLevel)"
                >
                  <span class="text-[13px] lg:text-[15px] font-serif font-bold tracking-widest leading-none">
                    {{ levelToRoman(lesson.difficultyLevel) }}
                  </span>
                  <span class="text-[9px] lg:text-[12px] font-sans tabular-nums font-semibold leading-none mt-1">
                    {{ String(idx + 1).padStart(2, '0') }}
                  </span>
                </div>

                <!-- 中部标题、技法标签与历史最佳星级 -->
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    <span class="text-[13px] lg:text-[15px] font-bold text-[var(--text-main)] truncate">
                      {{ locale === 'en-US' ? lesson.titleEn : lesson.titleZh }}
                    </span>
                    <CheckCircle2
                      v-if="lesson.stars > 0"
                      class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                    />
                  </div>
                  <p class="text-[11px] lg:text-[13.5px] text-[var(--text-muted)] line-clamp-2 mt-0.5 leading-relaxed">
                    {{ locale === 'en-US' ? lesson.subtitleEn : lesson.subtitleZh }}
                  </p>
                  <div class="flex flex-wrap items-center gap-1.5 lg:gap-2 mt-1.5 lg:mt-2">
                    <span
                      class="px-2 py-0.5 lg:px-2.5 rounded-md text-[10px] lg:text-[12.5px] font-semibold"
                      :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-body)' }"
                    >
                      {{ locale === 'en-US' ? lesson.focusSkillEn : lesson.focusSkillZh }}
                    </span>
                    <span class="inline-flex items-center gap-1 text-[10px] lg:text-[12.5px] font-medium text-[var(--text-muted)] tabular-nums">
                      <Clock class="w-2.5 h-2.5 lg:w-3 lg:h-3" />
                      {{ lesson.estimatedMinutes }} {{ msg.library.courseEstMinSuffix }}
                    </span>
                    <span
                      v-if="lesson.stars > 0"
                      class="inline-flex items-center gap-0.5 text-[10px] lg:text-[12.5px] font-semibold tabular-nums"
                      :style="{ color: 'var(--brand-ink)' }"
                    >
                      <Star class="w-3 h-3 lg:w-3.5 lg:h-3.5 fill-current" />
                      {{ lesson.stars }} · {{ lesson.bestScore }} {{ msg.common.scoreUnit }}
                    </span>
                  </div>
                </div>

                <ChevronRight
                  class="w-4 h-4 shrink-0 text-[var(--text-muted)] mt-1 transition-transform duration-200"
                  :class="
                    selectedLesson?.id === lesson.id
                      ? 'max-md:rotate-90 text-[var(--brand-ink)]'
                      : ''
                  "
                />
              </button>

              <!-- 移动端展开后的 30 秒弹前实操要点卡（平板与桌面已在左栏直出，避免重复占位） -->
              <div
                v-if="selectedLesson?.id === lesson.id"
                class="md:hidden px-3 pb-3 pt-1 border-t space-y-2"
                :style="{ borderColor: 'var(--border-card)' }"
              >
                <div class="flex items-center justify-between gap-2 pt-1">
                  <span class="inline-flex items-center gap-1 text-[11px] font-bold" :style="{ color: 'var(--brand-ink)' }">
                    <Sparkles class="w-3 h-3 shrink-0" />
                    {{ msg.library.coursePrepTipsTitle }}
                  </span>
                  <span
                    v-if="lesson.recommendedSpeedRatio"
                    class="px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums"
                    :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                  >
                    {{ msg.library.courseRecommendSpeedPrefix }} {{ Math.round(lesson.recommendedSpeedRatio * 100) }}%
                  </span>
                </div>

                <ol class="space-y-1.5">
                  <li
                    v-for="(tip, tIdx) in locale === 'en-US' ? lesson.prepTipsEn : lesson.prepTipsZh"
                    :key="tIdx"
                    class="flex items-start gap-2 text-[11px] leading-relaxed text-[var(--text-body)]"
                  >
                    <span
                      class="w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums"
                      :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--brand-ink)' }"
                    >
                      {{ tIdx + 1 }}
                    </span>
                    <span class="flex-1">{{ tip }}</span>
                  </li>
                </ol>
              </div>
            </div>
          </div>

          <!-- 3. 底部固定控制台：谱面预选 + 按建议速度练习 + 原速无声盲测 -->
          <div
            v-if="selectedLesson"
            class="shrink-0 px-4 lg:px-5 pt-3 border-t space-y-2.5 lg:space-y-3"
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
                class="btn-brand-glow flex-[1.4] h-11 lg:h-12 px-3 rounded-2xl text-[13px] lg:text-[14.5px] font-bold flex items-center justify-center gap-1.5 focus-ring"
                @click="launchLesson('practice')"
              >
                <Play class="w-4 h-4 fill-current shrink-0" />
                <span class="truncate">
                  {{ msg.library.coursePracticeWithSpeed }}
                  <template v-if="selectedLesson.recommendedSpeedRatio && selectedLesson.recommendedSpeedRatio < 1">
                    ({{ Math.round(selectedLesson.recommendedSpeedRatio * 100) }}%)
                  </template>
                </span>
              </button>

              <button
                type="button"
                class="flex-1 h-11 lg:h-12 px-3 rounded-2xl text-[12px] lg:text-[14.5px] font-semibold flex items-center justify-center gap-1.5 press-feedback focus-ring"
                :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
                @click="launchLesson('assessment')"
              >
                <Target class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
                <span class="truncate">{{ msg.library.courseAssessFullTempo }}</span>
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
.course-sheet-enter-active {
  transition: opacity 220ms ease;
}
.course-sheet-leave-active {
  transition: opacity var(--ease-exit);
}
.course-sheet-enter-from,
.course-sheet-leave-to {
  opacity: 0;
}

@media (max-width: 767px) {
  .course-sheet-enter-active .course-panel {
    transition: transform var(--spring-glide);
  }
  .course-sheet-leave-active .course-panel {
    transition: transform var(--ease-exit);
  }
  .course-sheet-enter-from .course-panel,
  .course-sheet-leave-to .course-panel {
    transform: translateY(100%);
  }
}

@media (min-width: 768px) {
  .course-sheet-enter-active .course-panel {
    transition:
      transform 200ms var(--ease-spring),
      opacity 160ms ease;
  }
  .course-sheet-leave-active .course-panel {
    transition:
      transform 150ms var(--ease-exit),
      opacity 140ms ease;
  }
  .course-sheet-enter-from .course-panel {
    transform: scale(0.96) translateY(8px);
    opacity: 0;
  }
  .course-sheet-leave-to .course-panel {
    transform: scale(0.98);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .course-sheet-enter-from .course-panel,
  .course-sheet-leave-to .course-panel {
    transform: none;
  }
}
</style>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import VChart from 'vue-echarts';
import {
  Play,
  Target,
  Sparkles,
  Star,
  ArrowRight,
  Lightbulb,
  Settings,
} from 'lucide-vue-next';
import { ensureEchartsRegistered } from '../lib/echarts';
import { useLibraryStore } from '../stores/library';
import { useThemeStore } from '../stores/theme';
import { useUiStore } from '../stores/ui';
import { useLocale, useMessages } from '../i18n';
import { formatDateKey } from '../utils/date';

ensureEchartsRegistered();

const router = useRouter();
const libraryStore = useLibraryStore();
const themeStore = useThemeStore();
const uiStore = useUiStore();
const msg = useMessages();
const { locale } = useLocale();

const latest = computed(() => libraryStore.latestReport);
const avgDims = computed(() => libraryStore.averageDimensions);
const isDark = computed(() => themeStore.isDark);

const showDemoReports = ref(false);
const hasRealReports = computed(() => libraryStore.realReports.length > 0);
const hasDemoReports = computed(() => libraryStore.reports.some((r) => r.isDemo));
const displayedReports = computed(() => {
  if (hasRealReports.value) {
    return libraryStore.realReports.slice(0, 5);
  }
  if (showDemoReports.value) {
    return libraryStore.reports.filter((r) => r.isDemo).slice(0, 5);
  }
  return [];
});

const continueScoreId = computed(
  () => latest.value?.scoreId || libraryStore.selectedScoreId || 'builtin-twinkle'
);

const continueScoreTitle = computed(() => {
  return libraryStore.resolveLocalizedScoreTitle(
    continueScoreId.value,
    'Twinkle Twinkle (C Major)',
    locale.value
  );
});

const latestLocalizedTitle = computed(() => {
  if (!latest.value) return '';
  return libraryStore.resolveLocalizedScoreTitle(
    latest.value.scoreId,
    latest.value.scoreTitle,
    locale.value
  );
});

const greetingText = computed(() => {
  const hour = new Date().getHours();
  if (hour < 12) return msg.dashboard.greetingMorning;
  if (hour < 18) return msg.dashboard.greetingAfternoon;
  return msg.dashboard.greetingEvening;
});

const calendarRange = computed(() => {
  const end = new Date();
  const start = new Date(end.getTime() - 90 * 86_400_000);
  // 对齐至起点所在周的周一，消除最左侧第一列缺格不齐
  const daysFromMonday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - daysFromMonday);
  return [formatDateKey(start.getTime()), formatDateKey(end.getTime())];
});

const weeklySessionCount = computed(() => {
  const cutoff = Date.now() - 7 * 86_400_000;
  return libraryStore.realReports.filter((r) => r.createdAt >= cutoff).length;
});

const calendarOption = computed(() => {
  const dark = isDark.value;
  const data = libraryStore.activityByDay.map((d) => [d.dateKey, d.minutes, d.sessions]);
  return {
    animationDuration: 220,
    backgroundColor: 'transparent',
    tooltip: {
      position: 'top',
      backgroundColor: dark ? '#181A20' : '#1C1917',
      borderColor: dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.15)',
      textStyle: {
        color: '#FAF7F2',
        fontSize: 12,
        fontFamily: "'Plus Jakarta Sans Variable', 'Noto Sans SC', sans-serif",
      },
      formatter: (params: { value: [string, number, number] }) => {
        const [date, mins, sessions] = params.value;
        return `${date}<br/>${msg.dashboard.calendarTooltipMinutes} ${mins} ${msg.common.minUnit} · ${sessions} ${msg.dashboard.calendarTooltipSessions}`;
      },
    },
    visualMap: {
      min: 1,
      max: 25,
      show: false,
      inRange: {
        color: dark
          ? ['#7C3214', '#B84314', '#EA580C', '#FB923C']
          : ['#FED7AA', '#FB923C', '#EA580C', '#C2410C'],
      },
      outOfRange: {
        color: dark ? '#FB923C' : '#C2410C',
      },
    },
    calendar: {
      top: 24,
      left: locale.value === 'en-US' ? 34 : 22,
      right: 4,
      bottom: 4,
      cellSize: ['auto', 14],
      range: calendarRange.value,
      splitLine: { show: false },
      itemStyle: {
        color: dark ? '#22252E' : '#EDE7DC',
        borderWidth: 2.5,
        borderColor: dark ? '#181B23' : '#FAF7F1',
        borderRadius: 3,
      },
      yearLabel: { show: false },
      monthLabel: {
        color: dark ? '#A1A1AA' : '#57534E',
        fontSize: uiStore.isDesktopLayout ? 13 : 11,
        fontFamily: "'Plus Jakarta Sans Variable', 'Noto Sans SC', sans-serif",
        margin: 6,
        nameMap: [...msg.dashboard.calendarMonths],
      },
      dayLabel: {
        color: dark ? '#A1A1AA' : '#57534E',
        fontSize: uiStore.isDesktopLayout ? 13 : 11,
        fontFamily: "'Plus Jakarta Sans Variable', 'Noto Sans SC', sans-serif",
        firstDay: 1,
        margin: 5,
        nameMap: [...msg.dashboard.calendarWeekdays],
      },
    },
    series: [
      {
        type: 'heatmap',
        coordinateSystem: 'calendar',
        data,
      },
    ],
  };
});

const radarOption = computed(() => {
  const dark = isDark.value;
  const target = latest.value?.dimensions ?? avgDims.value;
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
        lineStyle: { color: dark ? 'rgba(255,255,255,0.09)' : 'rgba(28,25,23,0.09)' },
      },
    },
    series: [
      {
        type: 'radar',
        data: [
          {
            value: [
              avgDims.value.pitchAccuracy,
              avgDims.value.relativeRhythm,
              avgDims.value.tempoAdherence,
              avgDims.value.steadiness,
              avgDims.value.completeness,
            ],
            name: msg.dashboard.radarSeriesAvg,
            symbolSize: 3,
            lineStyle: { color: dark ? '#71717A' : '#78716C', width: 1.5, type: 'dashed' },
            itemStyle: { color: dark ? '#71717A' : '#78716C' },
            areaStyle: { color: dark ? 'rgba(113,113,122,0.12)' : 'rgba(120,113,108,0.12)' },
          },
          {
            value: [
              target.pitchAccuracy,
              target.relativeRhythm,
              target.tempoAdherence,
              target.steadiness,
              target.completeness,
            ],
            name: msg.dashboard.radarSeriesLatest,
            symbolSize: 5,
            lineStyle: { color: dark ? '#FB923C' : '#C2410C', width: 2 },
            itemStyle: { color: dark ? '#FB923C' : '#C2410C' },
            areaStyle: { color: dark ? 'rgba(251,146,60,0.24)' : 'rgba(194,65,12,0.22)' },
          },
        ],
      },
    ],
  };
});

const weakestSuggestion = computed(() => {
  const dims = latest.value?.dimensions ?? avgDims.value;
  if (libraryStore.realReports.length === 0) {
    return msg.dashboard.tipNoData;
  }
  const entries = [
    { key: 'pitchAccuracy', score: dims.pitchAccuracy, tip: msg.dashboard.tipPitch },
    { key: 'relativeRhythm', score: dims.relativeRhythm, tip: msg.dashboard.tipRhythm },
    { key: 'tempoAdherence', score: dims.tempoAdherence, tip: msg.dashboard.tipTempo },
    { key: 'steadiness', score: dims.steadiness, tip: msg.dashboard.tipSteadiness },
    { key: 'completeness', score: dims.completeness, tip: msg.dashboard.tipCompleteness },
  ];
  entries.sort((a, b) => a.score - b.score);
  return entries[0].score >= 92 ? msg.dashboard.tipExcellent : entries[0].tip;
});

function startContinuing(targetMode: 'practice' | 'assessment' = 'practice'): void {
  libraryStore.selectedScoreId = continueScoreId.value;
  void router.push({
    path: '/practice',
    query: {
      scoreId: continueScoreId.value,
      curriculumId: latest.value?.curriculumItemId,
      mode: targetMode,
    },
  });
}

function openScoreFromReport(scoreId: string, curriculumItemId?: string): void {
  libraryStore.selectedScoreId = scoreId;
  void router.push({
    path: '/practice',
    query: { scoreId, curriculumId: curriculumItemId },
  });
}

async function handleSeedDemo(): Promise<void> {
  await libraryStore.seedDemoData();
  uiStore.showToast(msg.dashboard.seedDemoToast, 'success');
}

async function handleClearDemo(): Promise<void> {
  showDemoReports.value = false;
  await libraryStore.clearDemoData();
  uiStore.showToast(msg.common.clearDemoToast, 'success');
}

function formatTime(epoch: number): string {
  const d = new Date(epoch);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}
</script>

<template>
  <div class="w-full md:w-[94%] lg:w-[88%] xl:w-[82%] 2xl:w-[76%] max-w-[1800px] mx-auto px-3.5 md:px-5 lg:px-6 xl:px-8 py-3.5 md:py-4 lg:py-5 space-y-4">
    <!-- 极简「练琴档案」页眉 + 仅手机端右上齿轮（平板与桌面顶栏已有设置齿轮，不重复渲染） -->
    <div class="flex items-center justify-between gap-2">
      <div class="min-w-0">
        <h1 class="text-[19px] md:font-display md:text-[1.5rem] lg:text-[1.625rem] font-bold tracking-tight text-[var(--text-main)] truncate">
          {{ msg.nav.dashboard }}
        </h1>
      </div>

      <button
        v-if="!uiStore.isWebStudioLayout"
        type="button"
        class="w-10 h-10 rounded-full flex items-center justify-center press-feedback focus-ring"
        :style="{
          backgroundColor: 'var(--bg-card)',
          boxShadow: 'var(--shadow-card)',
          color: 'var(--text-body)',
        }"
        :aria-label="msg.nav.settings"
        :title="msg.nav.settings"
        @click="router.push('/settings')"
      >
        <Settings class="w-4 h-4" />
      </button>
    </div>

    <!-- 1. 出版级手稿 Hero 成长面板（1px 炭墨细边框 + 清爽指标带） -->
    <section class="editorial-desk-panel p-4 lg:p-6">
      <div class="flex items-start justify-between gap-2 mb-3 lg:mb-4">
        <div class="min-w-0">
          <div class="text-xs lg:text-[14px] font-medium text-[var(--text-body)]">
            {{ greetingText }} · {{ msg.dashboard.dailyGoalLabel }} {{ libraryStore.settings.dailyGoalMinutes }} {{ msg.common.minUnit }}
          </div>
          <div class="text-[18px] lg:text-[22px] font-bold tracking-tight truncate mt-0.5 text-[var(--text-main)]">
            {{ libraryStore.displayUserName }}
          </div>
        </div>

        <button
          v-if="libraryStore.reports.length === 0"
          type="button"
          class="inline-flex items-center gap-1 px-2.5 py-1 lg:px-3.5 lg:py-1.5 rounded-full text-[11px] lg:text-[13px] font-semibold shrink-0 press-feedback"
          :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
          @click="handleSeedDemo"
        >
          <Sparkles class="w-3 h-3 lg:w-3.5 lg:h-3.5" />
          <span>{{ msg.dashboard.seedDemoBtn }}</span>
        </button>
        <div
          v-else-if="(showDemoReports || hasRealReports) && (libraryStore.hasDemoOnlyData || libraryStore.hasAnyDemoData)"
          class="flex flex-wrap items-center justify-end gap-2 shrink-0"
        >
          <span
            v-if="libraryStore.hasDemoOnlyData"
            data-testid="dashboard-demo-only-hint"
            class="inline-flex items-center px-2.5 py-1 lg:px-3 lg:py-1 rounded-full text-[11px] lg:text-[12.5px] font-medium shrink-0"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }"
          >
            {{ msg.dashboard.demoOnlyHint }}
          </span>
          <button
            v-if="libraryStore.hasAnyDemoData"
            type="button"
            data-testid="dashboard-clear-demo-btn"
            class="inline-flex items-center px-2.5 py-1 lg:px-3 lg:py-1 rounded-full text-[11px] lg:text-[12.5px] font-semibold shrink-0 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
            @click="handleClearDemo"
          >
            {{ msg.common.clearDemoBtn }}
          </button>
        </div>
      </div>

      <!-- 中部 3 列横向核心指标 -->
      <div
        class="grid grid-cols-3 gap-2 rounded-xl px-3 py-2.5 lg:px-4 lg:py-3.5 mb-3.5 border"
        :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--rule-editorial)' }"
      >
        <div class="min-w-0">
          <div class="text-[11px] lg:text-[13.5px] font-medium text-[var(--text-muted)] truncate">{{ msg.dashboard.streakLabel }}</div>
          <div class="text-lg lg:text-2xl font-bold tabular-nums leading-tight mt-0.5 text-[var(--text-main)]">
            {{ libraryStore.consecutiveDays }}
            <span class="text-xs lg:text-[14px] font-normal text-[var(--text-muted)]">{{ msg.common.dayUnit }}</span>
          </div>
          <div
            v-if="libraryStore.consecutiveDays === 0"
            class="text-[11px] font-medium truncate mt-0.5"
            :style="{ color: 'var(--brand-ink)' }"
          >
            {{ msg.dashboard.streakZeroHint }}
          </div>
        </div>

        <div
          class="min-w-0 border-x px-2 lg:px-4"
          :style="{ borderColor: 'var(--rule-editorial)' }"
        >
          <div class="text-[11px] lg:text-[13.5px] font-medium text-[var(--text-muted)] truncate">{{ msg.dashboard.totalMinutesLabel }}</div>
          <div class="text-lg lg:text-2xl font-bold tabular-nums leading-tight mt-0.5 text-[var(--text-main)]">
            {{ libraryStore.totalPracticeMinutes }}
            <span class="text-xs lg:text-[14px] font-normal text-[var(--text-muted)]">{{ msg.common.minShort }}</span>
          </div>
        </div>

        <div class="min-w-0 pl-1 lg:pl-2">
          <div class="text-[11px] lg:text-[13.5px] font-medium text-[var(--text-muted)] truncate">{{ msg.dashboard.latestAssessmentLabel }}</div>
          <div
            data-testid="dashboard-latest-score"
            class="flex items-baseline gap-1 mt-0.5 text-[var(--text-main)] leading-tight"
          >
            <template v-if="latest">
              <span class="text-lg lg:text-2xl font-bold tabular-nums">
                {{ latest.overallScore }}
              </span>
              <span class="text-xs lg:text-[14px] font-normal text-[var(--text-muted)] tabular-nums">
                {{ msg.common.scoreUnit }} · {{ latest.stars }}★
              </span>
            </template>
            <span
              v-else
              class="text-base lg:text-xl font-semibold text-[var(--text-body)]"
            >
              {{ msg.dashboard.latestEmptyLabel }}
            </span>
          </div>
        </div>
      </div>

      <!-- 当前练习曲目清晰标题条 + 双行动按钮（不硬塞长曲名在按钮内） -->
      <div class="space-y-2.5">
        <div
          data-testid="dashboard-continue-score-label"
          class="text-xs lg:text-[14px] font-medium text-[var(--text-body)] flex items-baseline gap-1.5"
        >
          <span class="text-[var(--text-muted)] shrink-0">{{ msg.library.todayFocusLabel }}:</span>
          <span class="font-display font-semibold text-[var(--text-main)]">{{ continueScoreTitle }}</span>
        </div>

        <div class="flex items-center gap-2 md:flex-wrap md:gap-3">
          <button
            type="button"
            data-testid="dashboard-continue-btn"
            class="btn-brand-glow flex-1 md:flex-none md:min-w-[14rem] md:max-w-[26rem] min-w-0 h-10 md:h-11 px-4 md:px-6 rounded-xl text-xs md:text-[0.9rem] font-bold flex items-center justify-center gap-2 whitespace-nowrap"
            @click="startContinuing('practice')"
          >
            <Play class="w-3.5 h-3.5 md:w-4 md:h-4 fill-current shrink-0" />
            <span>{{ msg.dashboard.continuePractice }}</span>
            <ArrowRight class="w-3.5 h-3.5 md:w-4 md:h-4 shrink-0" />
          </button>

          <button
            type="button"
            class="h-10 md:h-11 px-3.5 md:px-6 rounded-xl text-xs md:text-[0.9rem] font-semibold flex items-center justify-center gap-1.5 shrink-0 press-feedback border"
            :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--rule-editorial)', color: 'var(--text-main)' }"
            @click="startContinuing('assessment')"
          >
            <Target class="w-3.5 h-3.5 md:w-4 md:h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
            <span>{{ msg.dashboard.goAssessment }}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- 平板与桌面双栏总览（左 5 栏五维雷达 + 右 7 栏年度热力图与近期测评） -->
    <div class="grid grid-cols-1 md:grid-cols-12 gap-3.5 lg:gap-5 md:items-start">
      <!-- 2. 五维演奏能力雷达卡（左 5 栏） -->
      <section class="md:col-span-5 editorial-desk-panel p-4 lg:p-5 space-y-2.5 md:order-1">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <h2 class="text-[15px] lg:text-[17px] font-semibold text-[var(--text-main)]">{{ msg.dashboard.radarTitle }}</h2>
            <p class="text-xs lg:text-[13.5px] text-[var(--text-body)] truncate mt-0.5">
              {{ latest ? `${msg.dashboard.radarLatestPrefix}: ${latestLocalizedTitle}` : msg.dashboard.radarNoRecord }}
            </p>
          </div>
          <div
            v-if="latest"
            class="flex items-center gap-2.5 text-[11px] lg:text-[13px] font-medium text-[var(--text-body)] shrink-0"
          >
            <span class="inline-flex items-center gap-1">
              <span class="w-2 h-2 rounded-full" :style="{ backgroundColor: 'var(--brand-focus)' }" />{{ msg.dashboard.radarLegendLatest }}
            </span>
            <span class="inline-flex items-center gap-1">
              <span class="w-2 h-2 rounded-full bg-stone-500" />{{ msg.dashboard.radarLegendAvg }}
            </span>
          </div>
        </div>

        <div v-if="latest" data-testid="dashboard-radar-chart" class="w-full h-[232px] lg:h-[296px]">
          <VChart :key="locale" :option="radarOption" autoresize />
        </div>
        <div
          v-else
          data-testid="dashboard-radar-empty"
          class="w-full h-[232px] lg:h-[296px] rounded-2xl border border-dashed px-5 py-6 flex flex-col items-center justify-center text-center gap-3"
          :style="{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--bg-subtle)',
          }"
        >
          <span
            class="w-11 h-11 rounded-2xl flex items-center justify-center"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
          >
            <Target class="w-5 h-5" />
          </span>
          <p class="text-[13px] lg:text-[14px] leading-relaxed text-[var(--text-body)] max-w-[26ch]">
            {{ msg.dashboard.radarEmptyDesc }}
          </p>
          <button
            type="button"
            class="h-10 px-4 rounded-xl text-xs lg:text-[13.5px] font-semibold inline-flex items-center gap-1.5 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
            @click="startContinuing('assessment')"
          >
            <Target class="w-3.5 h-3.5" />
            <span>{{ msg.dashboard.radarEmptyActionBtn }}</span>
          </button>
        </div>

        <div
          v-if="latest"
          class="flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 lg:px-4 lg:py-3 text-xs lg:text-[14px]"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }"
        >
          <div class="flex items-start gap-2 min-w-0">
            <Lightbulb
              class="w-4 h-4 shrink-0 mt-0.5"
              :style="{ color: 'var(--brand-ink)' }"
            />
            <span class="leading-relaxed">{{ weakestSuggestion }}</span>
          </div>
          <button
            type="button"
            data-testid="dashboard-polish-btn"
            class="shrink-0 min-h-[40px] px-2 -mx-2 inline-flex items-center gap-0.5 lg:text-[14px] font-semibold rounded-lg press-feedback focus-ring"
            :style="{ color: 'var(--brand-ink)' }"
            @click="startContinuing('practice')"
          >
            <span>{{ msg.dashboard.radarPolishBtn }}</span>
            <ArrowRight class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
          </button>
        </div>
      </section>

      <!-- 右 7 栏：3. 练琴日历热力图 + 4. 近期测评记录 -->
      <div class="md:col-span-7 space-y-3.5 lg:space-y-5 md:order-2">
        <section class="editorial-desk-panel p-4 lg:p-5">
          <div class="flex items-center justify-between gap-2 mb-1">
            <div>
              <h2 class="text-[15px] lg:text-[17px] font-semibold text-[var(--text-main)]">{{ msg.dashboard.calendarTitle }}</h2>
              <p class="text-xs lg:text-[13.5px] text-[var(--text-body)] mt-0.5">
                {{ msg.dashboard.calendarSubPrefix }} {{ weeklySessionCount }} {{ msg.dashboard.calendarSubMid }}
              </p>
            </div>

            <div class="flex items-center gap-1 text-[11px] lg:text-[13px] font-medium text-[var(--text-muted)] shrink-0">
              <span>{{ msg.dashboard.calendarLess }}</span>
              <span
                class="w-2.5 h-2.5 rounded-[2px]"
                :style="{ backgroundColor: isDark ? '#22252E' : '#EDE7DC' }"
              />
              <span
                class="w-2.5 h-2.5 rounded-[2px]"
                :style="{ backgroundColor: isDark ? '#B84314' : '#FB923C' }"
              />
              <span
                class="w-2.5 h-2.5 rounded-[2px]"
                :style="{ backgroundColor: isDark ? '#FB923C' : '#C2410C' }"
              />
              <span>{{ msg.dashboard.calendarMore }}</span>
            </div>
          </div>

          <div class="w-full h-[152px] lg:h-[168px]">
            <VChart :key="locale" :option="calendarOption" autoresize />
          </div>

          <p
            v-if="libraryStore.activityByDay.length === 0"
            data-testid="dashboard-calendar-empty-hint"
            class="mt-2 rounded-xl px-3 py-2 text-xs lg:text-[13.5px] leading-relaxed text-[var(--text-body)]"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            {{ msg.dashboard.calendarEmptyHint }}
          </p>
        </section>

        <!-- 近期测评记录卡（空态诚实留白 + 可切换示例数据隔离） -->
        <section class="editorial-desk-panel overflow-hidden">
          <div
            class="px-4 py-3 lg:px-5 lg:py-3.5 border-b flex items-center justify-between gap-2"
            :style="{ borderColor: 'var(--rule-editorial)' }"
          >
            <h2 class="text-[15px] lg:text-[17px] font-semibold text-[var(--text-main)]">{{ msg.dashboard.recentReportsTitle }}</h2>
            <div class="flex items-center gap-3 shrink-0">
              <button
                v-if="!hasRealReports && hasDemoReports"
                type="button"
                data-testid="dashboard-demo-toggle"
                class="min-h-[36px] px-2.5 rounded-full text-xs lg:text-[13px] font-semibold border transition-colors press-feedback focus-ring"
                :style="{
                  backgroundColor: showDemoReports ? 'var(--brand-soft)' : 'var(--bg-subtle)',
                  borderColor: 'var(--rule-editorial)',
                  color: showDemoReports ? 'var(--brand-ink)' : 'var(--text-body)',
                }"
                @click="showDemoReports = !showDemoReports"
              >
                {{ showDemoReports ? msg.dashboard.hideDemoReportsBtn : msg.dashboard.viewDemoReportsBtn }}
              </button>
              <button
                type="button"
                data-testid="dashboard-all-archives-btn"
                class="min-h-[40px] px-2 -mx-2 inline-flex items-center gap-0.5 text-xs lg:text-[14px] font-semibold rounded-lg press-feedback focus-ring"
                :style="{ color: 'var(--brand-ink)' }"
                @click="router.push('/recordings')"
              >
                <span>{{ msg.dashboard.allArchivesBtn }}</span>
                <ArrowRight class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
              </button>
            </div>
          </div>

          <div
            v-if="displayedReports.length === 0"
            data-testid="dashboard-reports-empty"
            class="p-6 text-center space-y-3"
          >
            <p class="text-xs lg:text-[14px] text-[var(--text-body)] leading-relaxed">
              {{ msg.dashboard.noRealReportsHint }}
            </p>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl text-xs lg:text-[13.5px] font-semibold press-feedback focus-ring"
              :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
              @click="startContinuing('assessment')"
            >
              <Target class="w-3.5 h-3.5" />
              <span>{{ msg.dashboard.goAssessOneBtn }}</span>
            </button>
          </div>

          <div v-else class="divide-y" :style="{ borderColor: 'var(--rule-editorial)' }">
            <div
              v-for="rpt in displayedReports"
              :key="rpt.id"
              class="px-4 py-3 lg:px-5 lg:py-3.5 flex items-center justify-between gap-2.5"
              :style="{ borderColor: 'var(--rule-editorial)' }"
            >
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)] truncate">
                    {{ libraryStore.resolveLocalizedScoreTitle(rpt.scoreId, rpt.scoreTitle, locale) }}
                  </span>
                  <span
                    v-if="rpt.isDemo"
                    class="text-[11px] lg:text-[12.5px] font-medium px-1.5 lg:px-2 py-0.5 rounded-full shrink-0"
                    :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }"
                  >
                    {{ msg.common.demoTag }}
                  </span>
                </div>
                <div class="text-xs lg:text-[13.5px] text-[var(--text-muted)] mt-0.5 tabular-nums truncate">
                  {{ formatTime(rpt.createdAt) }} · {{ msg.dashboard.measuredPrefix }} {{ rpt.detectedBpm }}/{{ rpt.targetBpm }} {{ msg.common.bpm }}
                </div>
              </div>

              <div class="flex items-center gap-2.5 shrink-0">
                <div class="text-right">
                  <div class="text-[15px] lg:text-[17px] font-bold tabular-nums text-[var(--text-main)] leading-none">
                    {{ rpt.overallScore }} <span class="text-[11px] lg:text-[13px] font-normal text-[var(--text-muted)]">{{ msg.common.scoreUnit }}</span>
                  </div>
                  <div class="flex items-center justify-end gap-0.5 mt-1">
                    <Star
                      v-for="s in 5"
                      :key="s"
                      class="w-3 h-3"
                      :class="s <= rpt.stars ? '' : 'text-stone-300 dark:text-zinc-700'"
                      :style="
                        s <= rpt.stars
                          ? { color: 'var(--brand-focus)', fill: 'var(--brand-focus)' }
                          : undefined
                      "
                    />
                  </div>
                </div>

                <button
                  type="button"
                  class="h-8 px-3 lg:h-9 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold press-feedback"
                  :style="{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-main)',
                  }"
                  @click="openScoreFromReport(rpt.scoreId, rpt.curriculumItemId)"
                >
                  {{ msg.dashboard.repracticeBtn }}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

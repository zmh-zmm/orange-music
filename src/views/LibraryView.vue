<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  BookOpen,
  ChevronRight,
  Flame,
  Heart,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-vue-next';
import CourseDetailSheet, { type CourseLaunchPayload } from '../components/CourseDetailSheet.vue';
import ScoreDetailSheet from '../components/ScoreDetailSheet.vue';
import CuratedRail, { type CuratedRailCardItem } from '../components/ui/CuratedRail.vue';
import ScoreCoverArt from '../components/ui/ScoreCoverArt.vue';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import type { CourseTierId } from '../data/courses';
import {
  CONCERT_RAIL_IDS,
  ESSENTIAL_RAIL_IDS,
  buildMethodRailItems,
  matchesScoreFilter,
  type CuratedLibraryFilter,
} from '../data/curated-rails';
import { formatDateKey } from '../utils/date';
import { levelToRoman } from '../engine/score/cover-generator';
import { MAX_IMPORT_FILE_BYTES } from '../config/import-limits';
import DesktopEditorialHome from '../components/desktop/DesktopEditorialHome.vue';
import { useLocale, useMessages } from '../i18n';
import { useLibraryStore, type UnifiedScoreItem } from '../stores/library';
import { useUiStore } from '../stores/ui';

const route = useRoute();
const router = useRouter();
const libraryStore = useLibraryStore();
const uiStore = useUiStore();
const msg = useMessages();
const { locale } = useLocale();

const activeTab = ref<'repertoire' | 'curriculum'>('repertoire');
const activeFilter = ref<CuratedLibraryFilter>('all');
const showSearch = ref(false);
const searchQuery = ref('');
const isDragging = ref(false);
const highlightImport = ref(false);
const importedSwitchSeq = ref(0);
const fileInputRef = ref<HTMLInputElement | null>(null);
const searchInputRef = ref<HTMLInputElement | null>(null);
const allLibrarySectionRef = ref<HTMLElement | null>(null);
const libraryTopRef = ref<HTMLElement | null>(null);

const selectedDetailScore = ref<UnifiedScoreItem | null>(null);
const showDetailSheet = ref(false);

const selectedCourseId = ref<string | null>(null);
const selectedCourseLessonId = ref<string | null>(null);
const showCourseSheet = ref(false);

const tabOptions = computed(() => [
  { value: 'repertoire', label: msg.library.tabSongs },
  { value: 'curriculum', label: msg.library.tabCourses },
]);

const filterChips = computed(() => {
  const chips: Array<{ id: CuratedLibraryFilter; label: string; isFav?: boolean }> = [
    { id: 'all', label: msg.library.filterAll },
    { id: 'favorites', label: msg.library.filterFavorites, isFav: true },
    { id: 'roman-1', label: msg.library.filterRomanI },
    { id: 'roman-2', label: msg.library.filterRomanII },
    { id: 'roman-3', label: msg.library.filterRomanIII },
    { id: 'roman-4', label: msg.library.filterRomanIV },
    { id: 'roman-5', label: msg.library.filterRomanV },
    { id: 'roman-adv', label: msg.library.filterRomanAdvanced },
  ];
  if (libraryStore.customScores.length > 0) {
    chips.push({ id: 'custom', label: msg.library.filterImported });
  }
  return chips;
});

function getDisplayTitle(item: UnifiedScoreItem): string {
  return locale.value === 'en-US' ? item.titleEn || item.title : item.title;
}

function getDisplayComposer(item: UnifiedScoreItem): string {
  const raw = locale.value === 'en-US' ? item.composerEn || item.composer : item.composer;
  return raw.replace(/（Public Domain）|\(Public Domain\)/g, '').trim();
}

const isFiltering = computed(
  () => activeFilter.value !== 'all' || searchQuery.value.trim().length > 0
);

const filteredScores = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  const favSet = new Set(libraryStore.favoriteScoreIds);
  const f = activeFilter.value;

  return libraryStore.allScores.filter((item) => {
    if (!matchesScoreFilter(item, f, favSet)) return false;
    if (!q) return true;
    const hay = [
      item.title,
      item.titleEn,
      item.composer,
      item.composerEn,
      item.opusCode,
      ...item.tags,
      ...(item.tagsEn ?? []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
});

// 「今日聚焦 · 继续练习」封面卡数据
const todayFocusScore = computed<UnifiedScoreItem | null>(() => {
  const preferredId =
    libraryStore.latestReport?.scoreId || libraryStore.selectedScoreId || 'builtin-twinkle';
  const direct = libraryStore.allScores.find((s) => s.id === preferredId);
  if (direct) return direct;
  const resolved = libraryStore.findScoreEntry(preferredId);
  if (resolved) return resolved;
  if (preferredId.includes('twinkle')) {
    return libraryStore.allScores.find((s) => s.id === 'builtin-twinkle') ?? libraryStore.allScores[0] ?? null;
  }
  if (preferredId.includes('elise')) {
    return libraryStore.allScores.find((s) => s.id === 'builtin-elise') ?? libraryStore.allScores[0] ?? null;
  }
  return (
    libraryStore.allScores.find((s) => s.id === 'builtin-twinkle') ??
    libraryStore.allScores[0] ??
    null
  );
});

const todayMinutes = computed(() => {
  const key = formatDateKey(Date.now());
  return libraryStore.activityByDay.find((d) => d.dateKey === key)?.minutes ?? 0;
});

function toRailCard(item: UnifiedScoreItem): CuratedRailCardItem {
  return {
    id: item.id,
    title: getDisplayTitle(item),
    subtitle: getDisplayComposer(item),
    coverUrl: item.coverUrl,
    coverAccent: item.coverAccent,
    opusCode: item.opusCode,
    difficultyLevel: item.difficultyLevel,
    sourceKind: item.sourceKind,
    bpm: item.targetBpm,
    measures: item.measures,
    isFavorite: libraryStore.isFavoriteScore(item.id),
  };
}

// 轨道 1：精选必弹（单排 5 首跨级代表作）
const mustPlayScores = computed(() => {
  const byId = new Map(libraryStore.allScores.map((s) => [s.id, s]));
  return ESSENTIAL_RAIL_IDS.map((id) => byId.get(id)).filter(
    (item): item is UnifiedScoreItem => Boolean(item)
  );
});

const mustPlayRailCards = computed<CuratedRailCardItem[]>(() =>
  mustPlayScores.value.slice(0, 5).map(toRailCard)
);

// 轨道 2：音乐会高难长曲 IV–V（单排 5 首）
const concertRailCards = computed<CuratedRailCardItem[]>(() => {
  const byId = new Map(libraryStore.allScores.map((s) => [s.id, s]));
  const picked = CONCERT_RAIL_IDS.map((id) => byId.get(id)).filter(
    (item): item is UnifiedScoreItem => Boolean(item)
  );
  const fallback = libraryStore.allScores.filter((s) => (s.difficultyLevel ?? 0) >= 4);
  return (picked.length > 0 ? picked : fallback).slice(0, 5).map(toRailCard);
});

// 轨道 3：经典教材精选 · 拜厄 / 车尔尼 / 布格缪勒 / 巴赫（单排 5 首直达所属课程详情）
const methodRailResolved = buildMethodRailItems();
const methodLookupMap = new Map(
  methodRailResolved.map((entry) => [
    entry.lesson.id,
    { courseId: entry.course.id, lessonId: entry.lesson.id },
  ])
);

const methodRailCards = computed<CuratedRailCardItem[]>(() =>
  methodRailResolved.slice(0, 5).map((entry) => ({
    id: entry.lesson.id,
    title: locale.value === 'en-US' ? entry.lesson.titleEn : entry.lesson.titleZh,
    subtitle: locale.value === 'en-US' ? entry.lesson.focusSkillEn : entry.lesson.focusSkillZh,
    coverAccent: entry.accentHex,
    opusCode: entry.opusCode,
    difficultyLevel: entry.lesson.difficultyLevel,
    sourceKind: 'curriculum',
    bpm: 88,
    measures: 24,
  }))
);

function openScoreDetail(item: UnifiedScoreItem): void {
  selectedDetailScore.value = item;
  showDetailSheet.value = true;
}

function openScoreDetailById(scoreId: string): void {
  const found = libraryStore.allScores.find((s) => s.id === scoreId);
  if (found) openScoreDetail(found);
}

function handleMethodRailSelect(card: CuratedRailCardItem): void {
  const target = methodLookupMap.get(card.id);
  if (target) {
    openCourseDetail(target.courseId, target.lessonId);
  }
}

function scrollToAllLibrary(): void {
  allLibrarySectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function jumpToAdvancedFilter(): void {
  activeFilter.value = 'roman-adv';
  libraryTopRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function jumpToCoursesTab(): void {
  activeTab.value = 'curriculum';
  libraryTopRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function launchScore(
  scoreId: string,
  mode: 'practice' | 'assessment' = 'practice',
  curriculumId?: string,
  extra?: { sectionId?: string; speedRatio?: number }
): void {
  uiStore.markHomeWelcomed();
  libraryStore.selectedScoreId = scoreId;
  const query: Record<string, string> = { scoreId, mode };
  if (curriculumId) query.curriculumId = curriculumId;
  if (mode === 'practice' && extra?.sectionId) {
    query.sectionId = extra.sectionId;
  }
  if (mode === 'practice' && typeof extra?.speedRatio === 'number') {
    query.speedRatio = String(extra.speedRatio);
  }
  void router.push({ path: '/practice', query });
}

function handleDetailLaunch(payload: {
  score: UnifiedScoreItem;
  mode: 'practice' | 'assessment';
  sectionId?: string;
  speedRatio?: number;
}): void {
  launchScore(payload.score.id, payload.mode, payload.score.curriculumItem?.id, {
    sectionId: payload.sectionId,
    speedRatio: payload.speedRatio,
  });
}

function openCourseDetail(courseId: string, lessonId?: string): void {
  selectedCourseId.value = courseId;
  selectedCourseLessonId.value = lessonId ?? null;
  showCourseSheet.value = true;
}

function handleCourseLaunch(payload: CourseLaunchPayload): void {
  launchScore(payload.scoreId, payload.mode, payload.curriculumId, {
    sectionId: payload.sectionId,
    speedRatio: payload.speedRatio,
  });
}

async function toggleSearchBar(): Promise<void> {
  if (showSearch.value) {
    showSearch.value = false;
    searchQuery.value = '';
    return;
  }
  activeTab.value = 'repertoire';
  showSearch.value = true;
  await nextTick();
  searchInputRef.value?.focus();
}

const COURSE_TIER_ORDER: CourseTierId[] = ['starter', 'intermediate', 'mastery'];

const courseTierGroups = computed(() => {
  return COURSE_TIER_ORDER.map((tierId) => {
    const courses = libraryStore.courseModulesProgress.filter((c) => c.tierId === tierId);
    const label =
      locale.value === 'en-US'
        ? courses[0]?.tierLabelEn || tierId
        : courses[0]?.tierLabelZh || tierId;
    return { tierId, label, courses };
  }).filter((g) => g.courses.length > 0);
});

async function applyLibraryRouteQuery(): Promise<void> {
  if (route.query.tab === 'studio') {
    void router.replace('/instrument');
    return;
  }
  if (route.query.tab === 'archive') {
    void router.replace('/archive');
    return;
  }
  if (route.query.tab === 'curriculum' || route.query.tab === 'courses') {
    activeTab.value = 'curriculum';
  } else if (route.query.tab === 'repertoire' || route.query.import === '1') {
    activeTab.value = 'repertoire';
  }
  if (typeof route.query.courseId === 'string' && route.query.courseId) {
    activeTab.value = 'curriculum';
    openCourseDetail(route.query.courseId);
  }
  if (route.query.import === '1') {
    highlightImport.value = true;
    uiStore.showToast(msg.drawer.importHintToast, 'info', 2400);
    window.setTimeout(() => {
      highlightImport.value = false;
    }, 2400);
  }
}

onMounted(() => {
  void applyLibraryRouteQuery();
});

watch(
  () => [route.query.tab, route.query.import, route.query.courseId],
  () => {
    void applyLibraryRouteQuery();
  }
);

watch(
  () => libraryStore.customScores.length,
  (len) => {
    if (len === 0 && activeFilter.value === 'custom') {
      activeFilter.value = 'all';
    }
  }
);

async function handleFiles(files: FileList | null): Promise<void> {
  if (!files || files.length === 0) return;
  const file = files[0];
  const lower = file.name.toLowerCase();
  const isMidi = lower.endsWith('.mid') || lower.endsWith('.midi');
  const isXml =
    lower.endsWith('.musicxml') ||
    lower.endsWith('.xml') ||
    lower.endsWith('.mxl');

  if (!isMidi && !isXml) {
    uiStore.showToast(msg.library.importFormatWarn, 'warning');
    return;
  }

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    uiStore.showToast(msg.library.importTooLargeWarn, 'warning');
    return;
  }

  try {
    uiStore.showToast(
      isMidi ? msg.library.importParsingMidi : msg.practice.scoreLoadingLabel,
      'info',
      2200
    );
    await nextTick();
    if (typeof requestAnimationFrame === 'function') {
      await new Promise<void>((resolveFrame) => {
        requestAnimationFrame(() => resolveFrame());
      });
    }
    const imported = await libraryStore.importCustomScoreFile(file);
    const toastTitle =
      locale.value === 'en-US'
        ? `${msg.library.importSuccessPrefix} "${imported.title}"`
        : `${msg.library.importSuccessPrefix}《${imported.title}》`;
    uiStore.showToast(toastTitle, 'success');
    activeTab.value = 'repertoire';
    activeFilter.value = 'custom';
    importedSwitchSeq.value += 1;
  } catch (err) {
    console.warn('[LibraryView] Import score failed:', err);
    uiStore.showToast(msg.library.importFail, 'error');
  }
}

function onDragOver(e: DragEvent): void {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  isDragging.value = true;
}

function onDrop(e: DragEvent): void {
  isDragging.value = false;
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  void handleFiles(e.dataTransfer?.files ?? null);
}

function onFileChange(e: Event): void {
  const input = e.target as HTMLInputElement;
  void handleFiles(input.files);
  input.value = '';
}
</script>

<template>
  <div
    ref="libraryTopRef"
    class="w-full min-h-full"
    @dragover="onDragOver"
    @dragleave.prevent="isDragging = false"
    @drop="onDrop"
  >
    <input
      ref="fileInputRef"
      type="file"
      accept=".musicxml,.xml,.mxl,.mid,.midi"
      class="hidden"
      @change="onFileChange"
    />

    <!-- >= 768px 平板（非手机自然横屏）与桌面：统一「网页工作室版」编辑杂志风居中单栏杂志中轴主页 -->
    <DesktopEditorialHome
      v-if="uiStore.isWebStudioLayout"
      :is-dragging-files="isDragging"
      :highlight-import="highlightImport"
      :imported-seq="importedSwitchSeq"
      @select-score="openScoreDetail"
      @select-course="openCourseDetail"
      @trigger-import="fileInputRef?.click()"
      @delete-custom="libraryStore.deleteCustomScore"
    />

    <!-- < 1024px 手机与竖屏平板：手机紧凑全幅，iPad/平板自动舒展 3 列与留白 -->
    <div
      v-else
      class="w-full max-w-[1220px] mx-auto px-3.5 md:px-6 py-3 md:py-4 space-y-4 min-h-full"
    >

    <!-- 1. 极简顶行：左 `乐曲 | 课程` 双态胶囊 + 右搜索放大镜 & `+` 导入曲谱 -->
    <div class="flex items-center justify-between gap-2">
      <div class="w-[152px] shrink-0">
        <SegmentedControl
          size="sm"
          :model-value="activeTab"
          :options="tabOptions"
          @update:model-value="activeTab = $event as 'repertoire' | 'curriculum'"
        />
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          class="w-11 h-11 rounded-full flex items-center justify-center press-feedback focus-ring"
          :style="
            showSearch
              ? { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
              : { backgroundColor: 'var(--bg-card)', boxShadow: 'var(--shadow-card)', color: 'var(--text-body)' }
          "
          :aria-label="msg.library.searchAria"
          :title="msg.library.searchAria"
          @click="toggleSearchBar"
        >
          <X v-if="showSearch" class="w-4 h-4" />
          <Search v-else class="w-4 h-4" />
        </button>

        <button
          type="button"
          class="w-11 h-11 rounded-full flex items-center justify-center press-feedback focus-ring"
          :style="
            highlightImport || isDragging
              ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
              : { backgroundColor: 'var(--bg-card)', boxShadow: 'var(--shadow-card)', color: 'var(--text-body)' }
          "
          :aria-label="msg.library.importBtnAria"
          :title="msg.library.importBtnAria"
          @click="fileInputRef?.click()"
        >
          <Plus class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- 拖拽导入提示态 -->
    <div
      v-if="isDragging || highlightImport"
      class="rounded-2xl border-2 border-dashed px-4 py-3 flex items-center gap-3 transition-all"
      :style="{
        backgroundColor: 'var(--brand-soft)',
        borderColor: 'var(--brand-primary)',
        color: 'var(--brand-ink)',
      }"
      @click="fileInputRef?.click()"
    >
      <Upload class="w-4 h-4 shrink-0" />
      <div class="min-w-0">
        <div class="text-xs font-bold">{{ msg.library.importTitle }}</div>
        <div class="text-[11px] opacity-85 truncate">{{ msg.library.importDesc }}</div>
      </div>
    </div>

    <!-- 2. 「乐曲」主画廊视图（v-show 保留已解码油画封面，消除反复切换乐曲/课程闪烁黑块） -->
    <div v-show="activeTab === 'repertoire'" class="space-y-4">
      <!-- 可展开极简实时搜索框 -->
      <div
        v-if="showSearch"
        class="piano-card px-3 h-10 flex items-center gap-2"
      >
        <Search class="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
        <input
          ref="searchInputRef"
          v-model="searchQuery"
          type="search"
          :aria-label="msg.library.searchAria"
          :placeholder="msg.library.searchPlaceholder"
          class="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
        <button
          v-if="searchQuery"
          type="button"
          :aria-label="msg.common.clear"
          class="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-muted)] press-feedback focus-ring"
          @click="searchQuery = ''"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>

      <!-- 2.1 「今日聚焦 · 继续练习」多光斑氛围 Hero 卡（桌面宽屏横向舒展大气布局） -->
      <section
        v-if="todayFocusScore && !isFiltering"
        class="studio-hero-card"
      >
        <div class="p-3.5 lg:p-5 flex items-center gap-3 lg:gap-5">
          <button
            type="button"
            class="group w-[74px] h-[74px] lg:w-[92px] lg:h-[92px] shrink-0 press-feedback focus-ring rounded-[15px]"
            @click="openScoreDetail(todayFocusScore)"
          >
            <ScoreCoverArt
              class="w-full h-full"
              size="xs"
              :score-id="todayFocusScore.id"
              :title="getDisplayTitle(todayFocusScore)"
              :cover-url="todayFocusScore.coverUrl"
              :cover-accent="todayFocusScore.coverAccent"
              :opus-code="todayFocusScore.opusCode"
              :difficulty-level="todayFocusScore.difficultyLevel"
              :source-kind="todayFocusScore.sourceKind"
              :bpm="todayFocusScore.targetBpm"
              :measures="todayFocusScore.measures"
              :show-favorite-badge="false"
            />
          </button>

          <div
            class="min-w-0 flex-1 cursor-pointer"
            @click="openScoreDetail(todayFocusScore)"
          >
            <div class="text-[11px] font-semibold uppercase tracking-wide" :style="{ color: 'var(--brand-ink)' }">
              {{ msg.library.todayFocusLabel }}
            </div>
            <h2 class="font-display text-[16px] lg:text-[20px] font-bold text-[var(--text-main)] line-clamp-2 mt-0.5 leading-snug">
              {{ getDisplayTitle(todayFocusScore) }}
            </h2>
            <p class="text-xs lg:text-sm text-[var(--text-body)] truncate mt-0.5">
              {{ getDisplayComposer(todayFocusScore) }}
            </p>
          </div>

          <button
            type="button"
            class="btn-brand-glow h-10 lg:h-11 px-3.5 lg:px-5 rounded-full text-xs lg:text-[13px] font-bold inline-flex items-center gap-1.5 shrink-0 focus-ring"
            @click="launchScore(todayFocusScore.id, 'practice')"
          >
            <Play class="w-3.5 h-3.5 lg:w-4 lg:h-4 fill-current" />
            <span>{{ msg.library.continueBtn }}</span>
          </button>
        </div>

        <button
          type="button"
          class="w-full min-h-[40px] px-3.5 py-2 border-t flex items-center justify-between text-[12px] font-medium tabular-nums transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.03] focus-ring"
          :style="{ borderColor: 'var(--border-card)', color: 'var(--text-body)' }"
          @click="router.push('/archive')"
        >
          <span class="inline-flex items-center gap-1.5">
            <Flame class="w-3.5 h-3.5 text-[var(--brand-line)] shrink-0" />
            <span>
              {{ msg.dashboard.streakLabel }} {{ libraryStore.consecutiveDays }} {{ msg.common.dayUnit }}
              · {{ msg.library.todayProgressSep }} {{ todayMinutes }} / {{ libraryStore.settings.dailyGoalMinutes }} {{ msg.common.minShort }}
            </span>
          </span>
          <ChevronRight class="w-3.5 h-3.5 shrink-0 opacity-75" />
        </button>
      </section>

      <!-- 2.2 极简罗马数字难度筛选行（静态原子态 + isolate overflow-hidden，杜绝移动端横滑层 GPU 瓦片撕裂；右侧渐隐提示可滑） -->
      <div class="relative">
        <div
          data-testid="mobile-filter-chips-row"
          class="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 pr-4"
        >
          <button
            v-for="chip in filterChips"
            :key="chip.id"
            type="button"
            class="min-h-[44px] px-3.5 rounded-full border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 overflow-hidden isolate active:opacity-80 transition-opacity duration-100 focus-ring"
            :class="
              activeFilter === chip.id
                ? 'bg-[var(--brand-primary)] text-white border-transparent'
                : 'bg-[var(--bg-card)] text-[var(--text-body)] border-[var(--border-card)]'
            "
            @click="activeFilter = chip.id"
          >
            <Heart
              v-if="chip.isFav"
              class="w-3 h-3"
              :class="activeFilter === 'favorites' ? 'fill-current' : ''"
            />
            <span>{{ chip.label }}</span>
          </button>
        </div>
        <div
          data-testid="mobile-filter-chips-fade"
          aria-hidden="true"
          class="pointer-events-none absolute inset-y-0 right-0 w-5"
          :style="{
            background: 'linear-gradient(to left, var(--bg-shell) 8%, transparent 100%)',
          }"
        />
      </div>

      <!-- 2.3 未筛选默认策展层级（3 条单排 5 首横拉轨道 + 末尾查看全部直达分类/教材 + 下方多列全部曲库） -->
      <template v-if="!isFiltering">
        <!-- 轨道 1：精选必弹（5 首 + 右上角查看全部） -->
        <CuratedRail
          :title="msg.library.curatedMustPlay"
          :subtitle="msg.library.railEssentialSub"
          :items="mustPlayRailCards"
          :header-action-label="msg.library.railViewAll"
          @select-item="openScoreDetailById($event.id)"
          @view-all="scrollToAllLibrary"
        />

        <!-- 轨道 2：音乐会高难长曲 · IV–V（5 首 + 右上角查看全部跳转 IV–V 分类） -->
        <CuratedRail
          :title="msg.library.curatedConcert"
          :subtitle="msg.library.railConcertSub"
          :items="concertRailCards"
          :header-action-label="msg.library.railViewAll"
          @select-item="openScoreDetailById($event.id)"
          @view-all="jumpToAdvancedFilter"
        />

        <!-- 轨道 3：经典教材精选 · 拜厄 / 车尔尼 / 布格缪勒 / 巴赫（5 首 + 右上角查看全部跳转课程 Tab） -->
        <CuratedRail
          :title="msg.library.railCoursePicksTitle"
          :subtitle="msg.library.railCoursePicksSub"
          :items="methodRailCards"
          :header-action-label="msg.library.railViewAll"
          @select-item="handleMethodRailSelect"
          @view-all="jumpToCoursesTab"
        />

        <!-- 全部曲库多列自适应封面墙（手机 2 列 / 平板 3 列 / 桌面 4–5 列） -->
        <section ref="allLibrarySectionRef" class="space-y-2.5 pb-2 scroll-mt-4">
          <div class="flex items-center justify-between px-0.5">
            <h2 class="text-[15px] lg:text-[17px] font-bold tracking-tight text-[var(--text-main)]">
              {{ msg.library.curatedAll }}
            </h2>
            <span class="text-xs font-semibold tabular-nums text-[var(--text-muted)]">
              {{ libraryStore.allScores.length }} {{ msg.library.matchedCountSuffix }}
            </span>
          </div>

          <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 lg:gap-5">
            <div
              v-for="item in libraryStore.allScores"
              :key="item.id"
              class="group relative"
            >
              <button
                type="button"
                class="w-full rounded-[16px] text-left focus-ring press-feedback"
                @click="openScoreDetail(item)"
              >
                <ScoreCoverArt
                  class="w-full"
                  size="md"
                  :score-id="item.id"
                  :title="getDisplayTitle(item)"
                  :cover-url="item.coverUrl"
                  :cover-accent="item.coverAccent"
                  :opus-code="item.opusCode"
                  :difficulty-level="item.difficultyLevel"
                  :source-kind="item.sourceKind"
                  :bpm="item.targetBpm"
                  :measures="item.measures"
                  :is-favorite="libraryStore.isFavoriteScore(item.id)"
                />
                <div class="mt-2 px-0.5">
                  <div class="text-[13px] font-semibold text-[var(--text-main)] line-clamp-2 leading-[1.35]">
                    {{ getDisplayTitle(item) }}
                  </div>
                  <div class="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                    {{ getDisplayComposer(item) }}
                  </div>
                </div>
              </button>

              <button
                v-if="item.sourceKind === 'custom'"
                type="button"
                class="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/55 backdrop-blur-sm text-white/90 hover:text-rose-300 flex items-center justify-center press-feedback focus-ring"
                :aria-label="msg.library.deleteCustomAria"
                @click.stop="libraryStore.deleteCustomScore(item.id)"
              >
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>
      </template>

      <!-- 2.4 筛选 / 搜索匹配结果 2 列封面墙 -->
      <section v-else class="space-y-3 pb-2">
        <div class="flex items-center justify-between px-0.5">
          <h2 class="text-[15px] font-bold tracking-tight text-[var(--text-main)]">
            {{ filterChips.find((c) => c.id === activeFilter)?.label || msg.library.curatedAll }}
          </h2>
          <span class="text-xs font-semibold tabular-nums" :style="{ color: 'var(--brand-ink)' }">
            {{ filteredScores.length }} {{ msg.library.matchedCountSuffix }}
          </span>
        </div>

        <div
          v-if="filteredScores.length === 0"
          class="piano-card p-6 text-center text-xs text-[var(--text-muted)]"
        >
          {{ msg.library.emptyFilterHint }}
        </div>

        <div v-else class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 lg:gap-5">
          <div
            v-for="item in filteredScores"
            :key="item.id"
            class="group relative"
          >
            <button
              type="button"
              class="w-full rounded-[16px] text-left focus-ring press-feedback"
              @click="openScoreDetail(item)"
            >
              <ScoreCoverArt
                class="w-full"
                size="md"
                :score-id="item.id"
                :title="getDisplayTitle(item)"
                :cover-url="item.coverUrl"
                :cover-accent="item.coverAccent"
                :opus-code="item.opusCode"
                :difficulty-level="item.difficultyLevel"
                :source-kind="item.sourceKind"
                :bpm="item.targetBpm"
                :measures="item.measures"
                :is-favorite="libraryStore.isFavoriteScore(item.id)"
              />
              <div class="mt-2 px-0.5">
                <div class="text-[13px] font-semibold text-[var(--text-main)] line-clamp-2 leading-[1.35]">
                  {{ getDisplayTitle(item) }}
                </div>
                <div class="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                  {{ getDisplayComposer(item) }}
                </div>
              </div>
            </button>

            <button
              v-if="item.sourceKind === 'custom'"
              type="button"
              class="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/55 backdrop-blur-sm text-white/90 hover:text-rose-300 flex items-center justify-center press-feedback focus-ring"
              :aria-label="msg.library.deleteCustomAria"
              @click.stop="libraryStore.deleteCustomScore(item.id)"
            >
              <Trash2 class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>
    </div>

    <!-- 3. 「课程」两层分级公版经典微课程视图（v-show 常驻切换零闪烁，外层按 3 大等级展示课程大卡片） -->
    <div v-show="activeTab === 'curriculum'" class="space-y-5 pb-3">
      <section
        v-for="tier in courseTierGroups"
        :key="tier.tierId"
        class="space-y-2.5"
      >
        <div class="flex items-center justify-between px-0.5">
          <h2 class="text-[14px] font-bold tracking-tight text-[var(--text-main)]">
            {{ tier.label }}
          </h2>
          <span class="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
            {{ tier.courses.length }}
          </span>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 lg:gap-5">
          <button
            v-for="course in tier.courses"
            :key="course.id"
            type="button"
            class="w-full text-left piano-card overflow-hidden flex flex-col justify-between press-feedback focus-ring"
            @click="openCourseDetail(course.id)"
          >
            <!-- 顶部声纹氛围条 -->
            <div
              class="relative px-3.5 pt-3 pb-2.5 overflow-hidden"
              :style="{
                background: `linear-gradient(120deg, ${course.accentHex}24 0%, ${course.accentHex}08 65%, transparent 100%)`,
              }"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="inline-flex items-center gap-1.5">
                  <span
                    class="px-2 py-0.5 rounded-full text-[11px] font-serif font-bold tracking-widest"
                    :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                  >
                    {{ levelToRoman(course.difficultyLevel) }}
                  </span>
                  <span class="text-[11px] font-mono font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    {{ course.coverCode }}
                  </span>
                </div>

                <span
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums"
                  :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-body)' }"
                >
                  <BookOpen class="w-3 h-3" :style="{ color: 'var(--brand-ink)' }" />
                  {{ course.totalLessons }} {{ msg.library.courseLessonCountSuffix }}
                </span>
              </div>

              <h3 class="mt-2 text-[15px] font-bold text-[var(--text-main)] leading-snug">
                {{ locale === 'en-US' ? course.titleEn : course.titleZh }}
              </h3>
              <p class="mt-1 text-xs text-[var(--text-body)] line-clamp-2 leading-relaxed">
                {{ locale === 'en-US' ? course.summaryEn : course.summaryZh }}
              </p>
            </div>

            <!-- 底部课程进度条 + 进入课程 -->
            <div
              class="px-3.5 py-2.5 border-t space-y-2"
              :style="{ borderColor: 'var(--border-card)' }"
            >
              <div class="flex items-center justify-between text-[11px] font-medium tabular-nums">
                <span class="text-[var(--text-muted)]">
                  {{ msg.library.courseCompletedPrefix }} {{ course.completedLessons }} / {{ course.totalLessons }} {{ msg.library.courseLessonCountSuffix }} · {{ course.earnedStars }}★
                </span>
                <span class="inline-flex items-center gap-0.5 font-semibold" :style="{ color: 'var(--brand-ink)' }">
                  {{ msg.library.courseEnterBtn }}
                  <ChevronRight class="w-3.5 h-3.5" />
                </span>
              </div>

              <div
                class="h-1.5 w-full rounded-full overflow-hidden"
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
          </button>
        </div>
      </section>
    </div>
    </div>

    <!-- 沉浸式开练控制台 Sheet（封面大气晕染 + 真钢分段试听 + 分段独立分级 + 五线谱/简谱预选） -->
    <ScoreDetailSheet
      v-model="showDetailSheet"
      :score="selectedDetailScore"
      @launch="handleDetailLaunch"
    />

    <!-- 两层分级公版微课程详情 Sheet（课节递进清单 + 独立分级 + 30 秒弹前要点） -->
    <CourseDetailSheet
      v-model="showCourseSheet"
      :course-id="selectedCourseId"
      :initial-lesson-id="selectedCourseLessonId"
      @launch="handleCourseLaunch"
    />
  </div>
</template>

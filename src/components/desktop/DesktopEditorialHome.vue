<script setup lang="ts">
import {
  ArrowRight,
  Flame,
  Heart,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { APP_CONFIG, resolvePublicDocUrl } from '../../config/app';
import type { PianoToneProfile } from '../../config/audio';
import type { CourseTierId } from '../../data/courses';
import { matchesScoreFilter, type CuratedLibraryFilter } from '../../data/curated-rails';
import {
  EDITORIAL_CLASSIC_COURSE_IDS,
  EDITORIAL_DIRECTORY_LINKS,
  EDITORIAL_FAN_SCORE_IDS,
  computeReadingProgressPercent,
  hasWelcomedHomeStorage,
  resolveHomeInitialMode,
  type HomeDisplayMode,
} from '../../data/editorial-home';
import { formatDateKey } from '../../utils/date';
import { levelToRoman } from '../../engine/score/cover-generator';
import { useLocale, useMessages } from '../../i18n';
import { engineRuntime, useDeviceStore } from '../../stores/device';
import { useInstrumentStore } from '../../stores/instrument';
import { useLibraryStore, type UnifiedScoreItem } from '../../stores/library';
import { useThemeStore } from '../../stores/theme';
import { useUiStore } from '../../stores/ui';
import ScoreCoverArt from '../ui/ScoreCoverArt.vue';

interface Props {
  isDraggingFiles?: boolean;
  highlightImport?: boolean;
  importedSeq?: number;
}

const props = withDefaults(defineProps<Props>(), {
  isDraggingFiles: false,
  highlightImport: false,
  importedSeq: 0,
});

const emit = defineEmits<{
  (e: 'select-score', score: UnifiedScoreItem): void;
  (e: 'select-course', courseId: string, lessonId?: string): void;
  (e: 'trigger-import'): void;
  (e: 'delete-custom', scoreId: string): void;
}>();

const route = useRoute();
const router = useRouter();
const msg = useMessages();
const { locale } = useLocale();
const libraryStore = useLibraryStore();
const instrumentStore = useInstrumentStore();
const deviceStore = useDeviceStore();
const themeStore = useThemeStore();
const uiStore = useUiStore();

const rootRef = ref<HTMLElement | null>(null);
const repertoireTabBtnRef = ref<HTMLButtonElement | null>(null);
const coursesTabBtnRef = ref<HTMLButtonElement | null>(null);

const activeMode = ref<HomeDisplayMode>(
  resolveHomeInitialMode(
    route.query as Record<string, unknown>,
    uiStore.welcomedHome || hasWelcomedHomeStorage()
  )
);
const readingPercent = ref<string>('00');
const previewNotationMode = ref<'staff' | 'jianpu'>('staff');
const activeFilter = ref<CuratedLibraryFilter>('all');
const searchQuery = ref('');
const showCreditsDrawer = ref(false);

// Hero 轻视差偏移
const heroParallax = ref<{ x: number; y: number }>({ x: 0, y: 0 });

// 精选 01 迷你真钢键盘按压态
const activeMiniKeys = shallowRef<Set<number>>(new Set());

interface MiniPianoKey {
  midi: number;
  label: string;
  isBlack: boolean;
  whiteIndex: number; // 对于黑键，表示其左侧紧邻白键的序号
}

const MINI_WHITE_KEYS_12: MiniPianoKey[] = [
  { midi: 60, label: 'C4', isBlack: false, whiteIndex: 0 },
  { midi: 62, label: 'D4', isBlack: false, whiteIndex: 1 },
  { midi: 64, label: 'E4', isBlack: false, whiteIndex: 2 },
  { midi: 65, label: 'F4', isBlack: false, whiteIndex: 3 },
  { midi: 67, label: 'G4', isBlack: false, whiteIndex: 4 },
  { midi: 69, label: 'A4', isBlack: false, whiteIndex: 5 },
  { midi: 71, label: 'B4', isBlack: false, whiteIndex: 6 },
];

const MINI_BLACK_KEYS_12: MiniPianoKey[] = [
  { midi: 61, label: 'C#4', isBlack: true, whiteIndex: 0 },
  { midi: 63, label: 'D#4', isBlack: true, whiteIndex: 1 },
  { midi: 66, label: 'F#4', isBlack: true, whiteIndex: 3 },
  { midi: 68, label: 'G#4', isBlack: true, whiteIndex: 4 },
  { midi: 70, label: 'A#4', isBlack: true, whiteIndex: 5 },
];

function getDisplayTitle(item: UnifiedScoreItem): string {
  return locale.value === 'en-US' ? item.titleEn || item.title : item.title;
}

function getDisplayComposer(item: UnifiedScoreItem): string {
  const raw = locale.value === 'en-US' ? item.composerEn || item.composer : item.composer;
  return raw.replace(/（Public Domain）|\(Public Domain\)/g, '').trim();
}

function handleHeroPointerMove(e: PointerEvent): void {
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  const target = e.currentTarget as HTMLElement | null;
  if (!target) return;
  const rect = target.getBoundingClientRect();
  const relX = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
  const relY = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
  heroParallax.value = {
    x: Math.round(relX * 10),
    y: Math.round(relY * 8),
  };
}

function resetHeroParallax(): void {
  heroParallax.value = { x: 0, y: 0 };
}

function setHomeMode(nextMode: HomeDisplayMode): void {
  if (activeMode.value === nextMode) return;
  activeMode.value = nextMode;
  readingPercent.value = '00';
  uiStore.requestMainScrollReset();
  const host = scrollHost ?? (rootRef.value?.closest('main') as HTMLElement | null);
  if (host) {
    host.scrollTop = 0;
  }
}

function selectWorkspaceTab(mode: 'repertoire' | 'courses'): void {
  uiStore.markHomeWelcomed();
  setHomeMode(mode);
  const nextQuery: Record<string, string> = {};
  if (typeof route.query.import === 'string' && route.query.import) {
    nextQuery.import = route.query.import;
  }
  nextQuery.tab = mode;
  if (route.query.tab !== mode || route.query.courseId) {
    void router.replace({ query: nextQuery });
  }
}

function handleWorkspaceTabKeydown(
  e: KeyboardEvent,
  currentMode: 'repertoire' | 'courses'
): void {
  if (
    e.key !== 'ArrowRight' &&
    e.key !== 'ArrowLeft' &&
    e.key !== 'Home' &&
    e.key !== 'End'
  ) {
    return;
  }
  e.preventDefault();
  const nextMode: 'repertoire' | 'courses' =
    e.key === 'Home'
      ? 'repertoire'
      : e.key === 'End'
        ? 'courses'
        : currentMode === 'repertoire'
          ? 'courses'
          : 'repertoire';
  selectWorkspaceTab(nextMode);
  if (nextMode === 'repertoire') {
    repertoireTabBtnRef.value?.focus();
  } else {
    coursesTabBtnRef.value?.focus();
  }
}

function openWorkspaceMode(mode: 'repertoire' | 'courses'): void {
  selectWorkspaceTab(mode);
  rootRef.value?.closest('main')?.scrollTo({ top: 0, behavior: 'smooth' });
}

function navigateFromHome(
  to: string | { path: string; query?: Record<string, string> }
): void {
  uiStore.markHomeWelcomed();
  uiStore.setRouteTransitionMode('tab-fade');
  void router.push(to);
}

function handleScoreSelect(score: UnifiedScoreItem): void {
  uiStore.markHomeWelcomed();
  emit('select-score', score);
}

function handleCourseSelect(courseId: string, lessonId?: string): void {
  uiStore.markHomeWelcomed();
  emit('select-course', courseId, lessonId);
}

function pressMiniKey(midi: number): void {
  deviceStore.setAudioAllowed(true);
  engineRuntime.instrument.unlockSync();
  engineRuntime.instrument.noteOn(midi, 94);
  const next = new Set(activeMiniKeys.value);
  next.add(midi);
  activeMiniKeys.value = next;
}

function releaseMiniKey(midi: number): void {
  if (!activeMiniKeys.value.has(midi)) return;
  engineRuntime.instrument.noteOff(midi);
  const next = new Set(activeMiniKeys.value);
  next.delete(midi);
  activeMiniKeys.value = next;
}

function releaseAllMiniKeys(): void {
  if (activeMiniKeys.value.size === 0) return;
  for (const midi of Array.from(activeMiniKeys.value)) {
    engineRuntime.instrument.noteOff(midi);
  }
  activeMiniKeys.value = new Set();
}

function handleMiniKeyDown(e: KeyboardEvent, midi: number): void {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  if (e.repeat) return;
  pressMiniKey(midi);
}

function handleMiniKeyUp(e: KeyboardEvent, midi: number): void {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  releaseMiniKey(midi);
}

function selectFeaturedToneProfile(profile: PianoToneProfile): void {
  deviceStore.setAudioAllowed(true);
  engineRuntime.instrument.unlockSync();
  instrumentStore.setToneProfile(profile);
  if (instrumentStore.routing.primaryInstrument !== 'grand_piano') {
    instrumentStore.selectPrimaryInstrument('grand_piano', false);
  }
  engineRuntime.instrument.noteOn(60, 88);
  window.setTimeout(() => engineRuntime.instrument.noteOff(60), 260);
}

// 03 扇形叠放的 3 张公版名画封套
const fanShowcaseScores = computed(() => {
  const byId = new Map(libraryStore.allScores.map((s) => [s.id, s]));
  return EDITORIAL_FAN_SCORE_IDS.map((id) => byId.get(id)).filter(
    (s): s is UnifiedScoreItem => Boolean(s)
  );
});

// 04 5 维能力真实/基线展示数据
const dimensionShowcaseRows = computed(() => {
  const dims =
    libraryStore.latestReport?.dimensions ?? libraryStore.averageDimensions;
  const hasReal = Boolean(libraryStore.latestReport);
  return [
    { key: 'pitch', label: msg.dimensions.pitchAccuracy, val: hasReal ? dims.pitchAccuracy : 94 },
    { key: 'rhythm', label: msg.dimensions.relativeRhythm, val: hasReal ? dims.relativeRhythm : 88 },
    { key: 'tempo', label: msg.dimensions.tempoAdherence, val: hasReal ? dims.tempoAdherence : 91 },
    { key: 'steady', label: msg.dimensions.steadiness, val: hasReal ? dims.steadiness : 85 },
    { key: 'complete', label: msg.dimensions.completeness, val: hasReal ? dims.completeness : 92 },
  ];
});

// 05 百年公版经典 4 门代表微课程
const classicCourseBadges = computed(() => {
  const byId = new Map(libraryStore.courseModulesProgress.map((c) => [c.id, c]));
  return EDITORIAL_CLASSIC_COURSE_IDS.map((id) => byId.get(id)).filter(
    (c): c is NonNullable<typeof c> => Boolean(c)
  );
});

// 02 曲馆筛选 & 搜索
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

// 03 课程分组
const COURSE_TIER_ORDER: CourseTierId[] = ['starter', 'intermediate', 'mastery'];
const courseTierGroups = computed(() =>
  COURSE_TIER_ORDER.map((tierId) => {
    const courses = libraryStore.courseModulesProgress.filter((c) => c.tierId === tierId);
    const label =
      locale.value === 'en-US'
        ? courses[0]?.tierLabelEn || tierId
        : courses[0]?.tierLabelZh || tierId;
    return { tierId, label, courses };
  }).filter((g) => g.courses.length > 0)
);

// 今日聚焦 · 继续上次练习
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

// 04 琴房音色状态（精选 01 试弹用）
const toneProfileOptions = computed<Array<{ value: PianoToneProfile; label: string }>>(() => [
  { value: 'warm', label: msg.instrument.toneProfiles.warm },
  { value: 'balanced', label: msg.instrument.toneProfiles.balanced },
  { value: 'bright', label: msg.instrument.toneProfiles.bright },
]);

function syncReadingProgress(): void {
  const scrollMain = rootRef.value?.closest('main') as HTMLElement | null;
  if (scrollMain && scrollMain.scrollHeight > scrollMain.clientHeight + 2) {
    readingPercent.value = computeReadingProgressPercent(
      scrollMain.scrollTop,
      scrollMain.scrollHeight,
      scrollMain.clientHeight
    );
    return;
  }
  if (typeof document !== 'undefined') {
    const doc = document.documentElement;
    const top = window.scrollY || doc.scrollTop || 0;
    readingPercent.value = computeReadingProgressPercent(
      top,
      doc.scrollHeight,
      window.innerHeight || doc.clientHeight
    );
  }
}

let scrollHost: HTMLElement | null = null;
let rollObserver: IntersectionObserver | null = null;
let rollFallbackTimer: number | null = null;

function clearRollFallbackTimer(): void {
  if (rollFallbackTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(rollFallbackTimer);
    rollFallbackTimer = null;
  }
}

function observeRollBands(): void {
  clearRollFallbackTimer();
  if (!rootRef.value) return;
  const bands = Array.from(rootRef.value.querySelectorAll<HTMLElement>('.roll-band'));
  if (bands.length === 0) return;

  if (typeof IntersectionObserver === 'undefined') {
    bands.forEach((b) => b.classList.add('is-visible'));
    return;
  }

  rollObserver?.disconnect();
  rollObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          (entry.target as HTMLElement).classList.add('is-visible');
        }
      }
    },
    {
      root: scrollHost ?? null,
      threshold: 0.08,
      rootMargin: '0px 0px -24px 0px',
    }
  );

  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  for (const band of bands) {
    const rect = band.getBoundingClientRect();
    if (rect.top < vh * 0.92) {
      band.classList.add('is-visible');
    }
    rollObserver.observe(band);
  }

  // 1200ms 兜底：避免低视口/锚点直达/异常场景下内容块永久停留在未揭示态
  if (typeof window !== 'undefined') {
    rollFallbackTimer = window.setTimeout(() => {
      rollFallbackTimer = null;
      if (!rootRef.value) return;
      rootRef.value.querySelectorAll<HTMLElement>('.roll-band:not(.is-visible)').forEach((el) => {
        el.classList.add('is-visible');
      });
    }, 1200);
  }
}

function applyEditorialRouteQuery(): void {
  const rawTab = typeof route.query.tab === 'string' ? route.query.tab : '';
  if (rawTab === 'studio') {
    void router.replace('/instrument');
    return;
  }
  if (rawTab === 'archive') {
    void router.replace('/archive');
    return;
  }
  setHomeMode(
    resolveHomeInitialMode(
      route.query as Record<string, unknown>,
      uiStore.welcomedHome || hasWelcomedHomeStorage()
    )
  );
}

watch(
  () => [route.query.tab, route.query.import, route.query.courseId],
  () => {
    applyEditorialRouteQuery();
  },
  { immediate: true }
);

watch(
  () => props.importedSeq,
  (seq) => {
    if (seq > 0) {
      uiStore.markHomeWelcomed();
      setHomeMode('repertoire');
      activeFilter.value = 'custom';
    }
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

watch([activeMode, locale], async () => {
  await nextTick();
  syncReadingProgress();
  observeRollBands();
});

onMounted(async () => {
  applyEditorialRouteQuery();
  void instrumentStore.init();
  await nextTick();
  scrollHost = rootRef.value?.closest('main') as HTMLElement | null;
  if (scrollHost) {
    scrollHost.addEventListener('scroll', syncReadingProgress, { passive: true });
  }
  window.addEventListener('scroll', syncReadingProgress, { passive: true });
  window.addEventListener('resize', syncReadingProgress, { passive: true });
  window.addEventListener('blur', releaseAllMiniKeys);
  syncReadingProgress();
  observeRollBands();
});

onBeforeUnmount(() => {
  releaseAllMiniKeys();
  scrollHost?.removeEventListener('scroll', syncReadingProgress);
  window.removeEventListener('scroll', syncReadingProgress);
  window.removeEventListener('resize', syncReadingProgress);
  window.removeEventListener('blur', releaseAllMiniKeys);
  rollObserver?.disconnect();
  rollObserver = null;
  clearRollFallbackTimer();
});
</script>

<template>
  <div ref="rootRef" class="relative w-full min-h-full">
    <!-- ① 左侧固定垂直极细阅读进度轨（仅精选扉页桌面视口显现，曲馆/课程页彻底隐藏避免边缘 00 杂讯） -->
    <aside
      v-if="activeMode === 'featured'"
      aria-hidden="true"
      class="fixed left-3 xl:left-5 top-1/2 -translate-y-1/2 hidden lg:flex flex-col items-center gap-3 z-20 pointer-events-none select-none"
    >
      <div
        class="relative w-[1.5px] h-[116px] rounded-full overflow-hidden"
        :style="{ backgroundColor: 'var(--border-strong)' }"
      >
        <div
          class="absolute top-0 left-0 right-0 rounded-full transition-[height] duration-100 ease-out"
          :style="{
            height: `${Number(readingPercent)}%`,
            backgroundColor: 'var(--brand-line)',
          }"
        />
      </div>
      <span
        data-testid="editorial-reading-percent"
        class="text-[13px] font-sans font-semibold tracking-wider tabular-nums text-[var(--text-muted)]"
      >
        {{ readingPercent }}
      </span>
    </aside>

    <!-- 宽幅自适应居中网页中轴（平板 94% · 笔记本 88% · 宽屏 82% · 超宽 76%） -->
    <div class="w-full md:w-[94%] lg:w-[88%] xl:w-[82%] 2xl:w-[76%] max-w-[1800px] mx-auto px-4 md:px-5 lg:px-6 xl:px-8 pt-4 lg:pt-6 pb-16">
      <!-- 拖拽导入提示条（仅在文件拖入或 ?import=1 时显形） -->
      <div
        v-if="props.isDraggingFiles || props.highlightImport"
        class="mb-6 rounded-2xl border-2 border-dashed px-5 py-4 flex items-center gap-3.5 cursor-pointer transition-all"
        :style="{
          backgroundColor: 'var(--brand-soft)',
          borderColor: 'var(--brand-primary)',
          color: 'var(--brand-ink)',
        }"
        @click="emit('trigger-import')"
      >
        <Upload class="w-5 h-5 shrink-0" />
        <div class="min-w-0">
          <div class="text-[14.5px] font-bold">{{ msg.library.importTitle }}</div>
          <div class="text-[13.5px] opacity-85 truncate mt-0.5">{{ msg.library.importDesc }}</div>
        </div>
      </div>

      <!-- ==================== ① 精选品牌扉页（首次访问 `/` 或点击左上 Logo `/?tab=featured` 展示） ==================== -->
      <template v-if="activeMode === 'featured'">
        <!-- 居中抱团双栏 Hero 首屏 -->
        <section
          data-testid="editorial-hero-section"
          class="pt-2 pb-5 lg:pt-3 lg:pb-6 xl:pt-5 xl:pb-8"
          @pointermove="handleHeroPointerMove"
          @pointerleave="resetHeroParallax"
        >
          <div class="max-w-full lg:max-w-[1080px] xl:max-w-[1160px] mx-auto flex items-center justify-center gap-5 lg:gap-8 xl:gap-12">
            <!-- 左侧品牌文字块 -->
            <div class="shrink-0 w-[44%] min-w-[230px] lg:w-[24.5rem] xl:w-[27.5rem] space-y-4">
              <div>
                <h1
                  data-testid="editorial-hero-heading"
                  class="font-hero-art text-[3.9rem] lg:text-[4.75rem] xl:text-[5.35rem] 2xl:text-[5.85rem] font-bold leading-[1.08] tracking-[0.02em] text-[var(--text-main)] select-none"
                >
                  <span class="block">Orange</span>
                  <span class="block mt-0.5">{{ locale === 'en-US' ? 'plays' : '弹响' }}</span>
                  <span class="block mt-0.5">
                    {{ locale === 'en-US' ? 'music' : '真钢琴' }}<span class="text-[var(--brand-focus)]">.</span>
                  </span>
                </h1>
                <svg
                  data-testid="hero-sketch-underline"
                  aria-hidden="true"
                  viewBox="0 0 260 18"
                  fill="none"
                  class="mt-1.5 w-[11.5rem] lg:w-[14rem] xl:w-[15.5rem] h-auto pointer-events-none select-none overflow-visible opacity-80"
                  :style="{ color: 'var(--brand-line)' }"
                >
                  <path
                    class="hero-sketch-underline-path"
                    d="M4 12.5 C 68 3.5, 168 2.5, 254 10.5"
                    stroke="currentColor"
                    stroke-width="2.6"
                    stroke-linecap="round"
                  />
                </svg>
              </div>

              <p class="text-[0.95rem] xl:text-[1rem] font-sans font-medium tracking-[0.04em] leading-relaxed text-[var(--text-muted)]">
                <template v-if="locale === 'en-US'">
                  Concert Grand · 3-Velocity Sampling · Blind&nbsp;Assessment
                </template>
                <template v-else>
                  音乐厅三角钢琴 · 三力度真采样 · 无声盲测
                </template>
              </p>

              <div class="pt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  data-testid="editorial-hero-practice-btn"
                  class="btn-brand-glow h-10 lg:h-11 px-6 rounded-full text-[0.95rem] font-sans font-semibold inline-flex items-center gap-2 focus-ring"
                  @click="navigateFromHome('/practice')"
                >
                  <span>{{ locale === 'en-US' ? 'Practice' : '练琴台' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>

                <button
                  type="button"
                  data-testid="editorial-hero-repertoire-btn"
                  class="h-10 lg:h-11 px-5 rounded-full border text-[0.95rem] font-sans font-semibold inline-flex items-center gap-2 text-[var(--text-main)] hover:border-[var(--brand-focus)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring"
                  :style="{
                    backgroundColor: 'var(--surface-score-paper)',
                    borderColor: 'var(--rule-editorial)',
                  }"
                  @click="openWorkspaceMode('repertoire')"
                >
                  <span>{{ locale === 'en-US' ? 'Browse Scores' : '进入曲馆' }}</span>
                </button>

                <button
                  type="button"
                  data-testid="editorial-hero-studio-btn"
                  class="h-10 lg:h-11 px-5 rounded-full border text-[0.95rem] font-sans font-semibold inline-flex items-center gap-2 text-[var(--text-main)] hover:border-[var(--brand-focus)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring"
                  :style="{
                    backgroundColor: 'var(--surface-score-paper)',
                    borderColor: 'var(--rule-editorial)',
                  }"
                  @click="navigateFromHome('/instrument')"
                >
                  <span>{{ locale === 'en-US' ? 'Acoustic Studio' : '声学琴房' }}</span>
                </button>
              </div>
            </div>

            <!-- 右侧手绘素描动画风火柴人弹三角钢琴主视觉（随明暗主题无缝同构位切换） -->
            <div class="flex-1 min-w-0 max-w-[54%] lg:max-w-[34rem] xl:max-w-[38rem] pointer-events-none select-none">
              <div
                class="w-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                :style="{ transform: `translate3d(${heroParallax.x}px, ${heroParallax.y}px, 0)` }"
              >
                <img
                  :src="themeStore.isDark ? '/hero/grand-piano-hero-dark.webp?v=2' : '/hero/grand-piano-hero-light.webp?v=2'"
                  :alt="locale === 'en-US' ? 'Hand-drawn pencil sketch of a stick-figure pianist playing a grand piano' : '手绘铅笔素描火柴人弹奏三角大钢琴主视觉'"
                  width="1200"
                  height="780"
                  loading="eager"
                  decoding="async"
                  fetchpriority="high"
                  draggable="false"
                  class="w-full h-auto block select-none object-contain"
                  :class="themeStore.isDark ? 'mix-blend-lighten' : 'mix-blend-multiply'"
                  :style="{
                    maskImage:
                      'radial-gradient(ellipse 48% 48% at 50% 50%, #000 76%, rgba(0, 0, 0, 0.65) 89%, transparent 100%)',
                    WebkitMaskImage:
                      'radial-gradient(ellipse 48% 48% at 50% 50%, #000 76%, rgba(0, 0, 0, 0.65) 89%, transparent 100%)',
                  }"
                />
              </div>
            </div>
          </div>
        </section>

        <!-- 精选扉页 01–05：全宽 1px 炭墨分割线 + 丰富版式构图（直接落于稿纸之上，无重复白卡套盒） -->
        <div
          id="editorial-tabpanel-featured"
          class="mt-8 space-y-12"
        >
          <!-- 01 · 声学引擎：7/5 非对称布局（交互琴键直接落于方格纸面） -->
          <article class="roll-band pt-8 lg:pt-10 border-t" :style="{ borderColor: 'var(--rule-editorial)' }">
            <div class="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 xl:gap-12 items-center">
              <!-- 左 7 栏：迷你真钢 12 键 + 3 档音色性格（无外围卡片套盒） -->
              <div class="md:col-span-7 space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b" :style="{ borderColor: 'var(--rule-editorial)' }">
                  <span class="inline-flex items-center gap-2 text-[14px] font-semibold text-[var(--text-body)] min-w-0">
                    <Volume2 class="w-4 h-4 text-[var(--brand-focus)] shrink-0" />
                    <span class="truncate">{{ locale === 'en-US' ? 'Tap keys · Live Grand' : '点击试弹 · 三力度真钢' }}</span>
                  </span>
                  <div
                    class="inline-flex flex-nowrap rounded-full p-1 gap-1 shrink-0 border"
                    :style="{ backgroundColor: 'var(--surface-score-paper)', borderColor: 'var(--rule-editorial)' }"
                  >
                    <button
                      v-for="opt in toneProfileOptions"
                      :key="`f01-${opt.value}`"
                      type="button"
                      class="h-9 px-3 xl:px-4 rounded-full text-[13px] xl:text-[14px] font-semibold whitespace-nowrap shrink-0 transition-colors focus-ring"
                      :style="
                        instrumentStore.toneProfile === opt.value
                          ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                          : { color: 'var(--text-muted)' }
                      "
                      @click="selectFeaturedToneProfile(opt.value)"
                    >
                      {{ opt.label }}
                    </button>
                  </div>
                </div>

                <!-- 12 键可发声迷你陶瓷键盘 -->
                <div class="relative h-[142px] select-none">
                  <div class="grid grid-cols-7 gap-[3px] h-full">
                    <button
                      v-for="wk in MINI_WHITE_KEYS_12"
                      :key="`wk12-${wk.midi}`"
                      type="button"
                      :data-testid="`editorial-mini-key-${wk.midi}`"
                      :aria-label="wk.label"
                      class="relative rounded-b-[10px] rounded-t-[4px] border border-black/15 flex items-end justify-center pb-2 text-[13px] font-sans tabular-nums font-medium transition-transform focus-ring"
                      :style="
                        activeMiniKeys.has(wk.midi)
                          ? {
                              backgroundColor: '#FFEDD5',
                              color: '#9A3412',
                              transform: 'translateY(2px)',
                            }
                          : {
                              backgroundColor: themeStore.isDark ? '#DFD8CA' : '#FFFFFF',
                              color: '#57534E',
                              boxShadow: '0 3px 0 rgba(28, 25, 23, 0.14)',
                            }
                      "
                      @pointerdown.prevent="pressMiniKey(wk.midi)"
                      @pointerup="releaseMiniKey(wk.midi)"
                      @pointerleave="releaseMiniKey(wk.midi)"
                      @pointercancel="releaseMiniKey(wk.midi)"
                      @keydown="handleMiniKeyDown($event, wk.midi)"
                      @keyup="handleMiniKeyUp($event, wk.midi)"
                      @blur="releaseMiniKey(wk.midi)"
                    >
                      {{ wk.label }}
                    </button>
                  </div>

                  <button
                    v-for="bk in MINI_BLACK_KEYS_12"
                    :key="`bk12-${bk.midi}`"
                    type="button"
                    :data-testid="`editorial-mini-key-${bk.midi}`"
                    class="absolute top-0 h-[62%] w-[10%] rounded-b-[7px] border border-black/45 transition-transform focus-ring z-10"
                    :style="{
                      left: `${((bk.whiteIndex + 1) / 7) * 100 - 5}%`,
                      background: activeMiniKeys.has(bk.midi)
                        ? 'var(--brand-primary)'
                        : 'linear-gradient(180deg, #2E2B28 0%, #141210 100%)',
                      transform: activeMiniKeys.has(bk.midi) ? 'translateY(2px)' : 'none',
                      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22), 0 4px 10px rgba(0,0,0,0.34)',
                    }"
                    :aria-label="bk.label"
                    @pointerdown.prevent="pressMiniKey(bk.midi)"
                    @pointerup="releaseMiniKey(bk.midi)"
                    @pointerleave="releaseMiniKey(bk.midi)"
                    @pointercancel="releaseMiniKey(bk.midi)"
                    @keydown="handleMiniKeyDown($event, bk.midi)"
                    @keyup="handleMiniKeyUp($event, bk.midi)"
                    @blur="releaseMiniKey(bk.midi)"
                  />
                </div>
              </div>

              <!-- 右 5 栏文案 -->
              <div class="md:col-span-5 space-y-4">
                <div class="text-[13px] font-sans font-semibold tracking-[0.08em] text-[var(--brand-ink)]">
                  {{ locale === 'en-US' ? '01 · ACOUSTIC ENGINE' : '01 · 声学引擎' }}
                </div>
                <h3 class="font-display text-[1.5rem] xl:text-[1.625rem] font-bold tracking-tight text-[var(--text-main)] leading-[1.3]">
                  {{ locale === 'en-US' ? '3-Velocity Concert Grand Engine' : '音乐厅三角钢琴 · 三力度真采样引擎' }}
                </h3>
                <p class="font-sans font-normal text-[1rem] leading-[1.7] text-[var(--text-body)] max-w-[52ch]">
                  <template v-if="locale === 'en-US'">
                    Bundled 3-velocity Salamander Grand MP3 layers, damper pedal resonance, and <span class="whitespace-nowrap">4 algorithmic</span> hall reverbs running <span class="whitespace-nowrap">100%</span> locally.
                  </template>
                  <template v-else>
                    内置轻 / 中 / 强三层本地采样、制音踏板共鸣与 <span class="whitespace-nowrap">4 组</span>立体声算法卷积混响，断网也能弹出真实三角钢琴质感。
                  </template>
                </p>
                <button
                  type="button"
                  class="inline-flex items-center gap-2 rounded-lg px-1 py-0.5 text-[1rem] font-sans font-semibold text-[var(--text-main)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring"
                  @click="navigateFromHome('/instrument')"
                >
                  <span>{{ locale === 'en-US' ? 'Open Acoustic Studio' : '打开乐器琴房' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>
            </div>
          </article>

          <!-- 02 · 双谱视奏：上标题简介 / 下横贯谱卷（深色模式自适应用于 var(--surface-score-paper)） -->
          <article class="roll-band pt-8 lg:pt-10 border-t" :style="{ borderColor: 'var(--rule-editorial)' }">
            <div class="space-y-6">
              <div class="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div class="space-y-2.5 max-w-[64ch]">
                  <div class="text-[13px] font-sans font-semibold tracking-[0.08em] text-[var(--brand-ink)]">
                    {{ locale === 'en-US' ? '02 · DUAL NOTATION' : '02 · 双谱视奏' }}
                  </div>
                  <h3 class="font-display text-[1.5rem] xl:text-[1.625rem] font-bold tracking-tight text-[var(--text-main)] leading-[1.3]">
                    {{ locale === 'en-US' ? 'Seamless Staff & Dual-Hand Jianpu' : '五线谱 ↔ 双手简谱无痛双切' }}
                  </h3>
                  <p class="font-sans font-normal text-[1rem] leading-[1.7] text-[var(--text-body)]">
                    {{
                      locale === 'en-US'
                        ? 'Switch live between engraved MusicXML staff and aligned left/right numbered notation in Fixed-C or Movable-Do.'
                        : '同一个曲谱实时在 OSMD 五线谱与对齐双手简谱间切换，支持固定调与首调，跟谱光标同步高亮不错位。'
                    }}
                  </p>
                </div>

                <button
                  type="button"
                  class="inline-flex items-center gap-2 rounded-lg px-1 py-0.5 text-[1rem] font-sans font-semibold text-[var(--text-main)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring shrink-0 self-start md:self-end"
                  @click="navigateFromHome('/practice')"
                >
                  <span>{{ locale === 'en-US' ? 'Enter Sheet Music Stand' : '进入练琴大谱架' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>

              <!-- 横贯通栏五线谱 / 双手简谱实时切换卷（自适应明暗谱纸令牌） -->
              <div
                data-testid="editorial-notation-preview"
                class="rounded-[14px] p-5 border space-y-4 transition-colors"
                :style="{
                  backgroundColor: 'var(--surface-score-paper)',
                  borderColor: 'var(--rule-editorial)',
                  color: 'var(--text-main)',
                }"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-[13.5px] font-serif font-bold tracking-wide text-[var(--text-muted)]">
                    Für Elise · Op. WoO 59
                  </span>
                  <div
                    class="inline-flex flex-nowrap rounded-full p-1 gap-1 shrink-0 border"
                    :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--rule-editorial)' }"
                  >
                    <button
                      type="button"
                      class="h-9 px-3 xl:px-4 rounded-full text-[13px] xl:text-[14px] font-semibold whitespace-nowrap shrink-0 transition-colors focus-ring"
                      :style="
                        previewNotationMode === 'staff'
                          ? {
                              backgroundColor: themeStore.isDark ? '#F5EFE6' : '#1C1917',
                              color: themeStore.isDark ? '#181B23' : '#FAF7F1',
                            }
                          : { color: 'var(--text-muted)' }
                      "
                      @click="previewNotationMode = 'staff'"
                    >
                      {{ msg.practice.notationStaffShort }}
                    </button>
                    <button
                      type="button"
                      class="h-9 px-3 xl:px-4 rounded-full text-[13px] xl:text-[14px] font-semibold whitespace-nowrap shrink-0 transition-colors focus-ring"
                      :style="
                        previewNotationMode === 'jianpu'
                          ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                          : { color: 'var(--text-muted)' }
                      "
                      @click="previewNotationMode = 'jianpu'"
                    >
                      {{ msg.practice.notationJianpu }}
                    </button>
                  </div>
                </div>

                <!-- 五线谱微缩预览 -->
                <div
                  v-if="previewNotationMode === 'staff'"
                  class="rounded-xl px-4 py-3 border"
                  :style="{
                    backgroundColor: themeStore.isDark ? 'rgba(255, 255, 255, 0.025)' : 'rgba(255, 253, 248, 0.65)',
                    borderColor: 'var(--rule-editorial)',
                  }"
                >
                  <svg viewBox="0 0 280 96" class="w-full h-[112px]" fill="none">
                    <g :stroke="themeStore.isDark ? '#F4F4F5' : '#292524'" stroke-opacity="0.34" stroke-width="0.95">
                      <line x1="8" y1="14" x2="272" y2="14" />
                      <line x1="8" y1="21" x2="272" y2="21" />
                      <line x1="8" y1="28" x2="272" y2="28" />
                      <line x1="8" y1="35" x2="272" y2="35" />
                      <line x1="8" y1="42" x2="272" y2="42" />
                      <line x1="8" y1="62" x2="272" y2="62" />
                      <line x1="8" y1="69" x2="272" y2="69" />
                      <line x1="8" y1="76" x2="272" y2="76" />
                      <line x1="8" y1="83" x2="272" y2="83" />
                      <line x1="8" y1="90" x2="272" y2="90" />
                    </g>
                    <line x1="12" y1="14" x2="12" y2="90" :stroke="themeStore.isDark ? '#F4F4F5' : '#1C1917'" stroke-width="1.35" />
                    <line x1="138" y1="14" x2="138" y2="90" :stroke="themeStore.isDark ? '#F4F4F5' : '#1C1917'" stroke-opacity="0.5" stroke-width="1" />
                    <line x1="270" y1="14" x2="270" y2="90" :stroke="themeStore.isDark ? '#F4F4F5' : '#1C1917'" stroke-width="1.35" />
                    <text x="18" y="34" font-size="19" :fill="themeStore.isDark ? '#F4F4F5' : '#1C1917'" font-family="serif">𝄞</text>
                    <text x="18" y="81" font-size="16" :fill="themeStore.isDark ? '#F4F4F5' : '#1C1917'" font-family="serif">𝄢</text>
                    <g :fill="themeStore.isDark ? '#F4F4F5' : '#1C1917'">
                      <ellipse cx="62" cy="18" rx="3.9" ry="2.8" />
                      <ellipse cx="82" cy="21" rx="3.9" ry="2.8" />
                      <ellipse cx="102" cy="18" rx="3.9" ry="2.8" />
                      <ellipse cx="122" cy="21" rx="3.9" ry="2.8" />
                      <ellipse cx="156" cy="18" rx="4.2" ry="3" fill="var(--brand-line)" />
                      <ellipse cx="178" cy="28" rx="3.9" ry="2.8" />
                      <ellipse cx="200" cy="21" rx="3.9" ry="2.8" />
                      <ellipse cx="222" cy="25" rx="3.9" ry="2.8" />
                      <ellipse cx="246" cy="31" rx="3.9" ry="2.8" />
                    </g>
                    <path d="M65 18 V4 M85 21 V4 M105 18 V4 M125 21 V4 M65 4 H125" :stroke="themeStore.isDark ? '#F4F4F5' : '#1C1917'" stroke-width="1.25" />
                    <path d="M159 18 V4 M181 28 V4 M203 21 V4 M225 25 V4 M159 4 H225" :stroke="themeStore.isDark ? '#F4F4F5' : '#1C1917'" stroke-width="1.25" />
                    <g :fill="themeStore.isDark ? '#7DD3FC' : '#075985'">
                      <ellipse cx="156" cy="76" rx="3.9" ry="2.8" />
                      <ellipse cx="182" cy="69" rx="3.9" ry="2.8" />
                      <ellipse cx="208" cy="62" rx="3.9" ry="2.8" />
                    </g>
                  </svg>
                </div>

                <!-- 双手简谱微缩预览 -->
                <div
                  v-else
                  class="rounded-xl px-4 py-3.5 border font-sans tabular-nums space-y-2.5"
                  :style="{
                    backgroundColor: themeStore.isDark ? 'rgba(255, 255, 255, 0.025)' : 'rgba(255, 253, 248, 0.65)',
                    borderColor: 'var(--rule-editorial)',
                  }"
                >
                  <div class="flex items-center justify-between text-[13px] text-[var(--text-muted)] pb-1.5 border-b" :style="{ borderColor: 'var(--rule-editorial)' }">
                    <span>1 = C · 3/8</span>
                    <span class="text-[var(--brand-ink)] font-semibold">Fixed / Movable</span>
                  </div>
                  <div class="flex items-center gap-2.5 text-[15px]">
                    <span
                      class="px-2 py-0.5 rounded font-bold text-[13px]"
                      :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                    >R</span>
                    <span class="tracking-wide font-semibold text-[var(--text-main)]">
                      3̇ ♯2̇ | <span class="text-[var(--brand-focus)] underline decoration-2">3̇</span> ♯2̇ 3̇ 7 2̇ 1̇ | 6 -
                    </span>
                  </div>
                  <div class="flex items-center gap-2.5 text-[15px]">
                    <span
                      class="px-2 py-0.5 rounded font-bold text-[13px]"
                      :class="themeStore.isDark ? 'bg-sky-900/40 text-sky-300' : 'bg-[#E0F2FE] text-[#075985]'"
                    >L</span>
                    <span class="tracking-wide text-[var(--text-body)]">
                      0 · | 6̣ 3 6 · | 0 ·
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </article>

          <!-- 03 · 名画馆藏：开放散落扇形展台直接浮在纸面上（无盒状框体） -->
          <article class="roll-band pt-8 lg:pt-10 border-t" :style="{ borderColor: 'var(--rule-editorial)' }">
            <div class="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 xl:gap-12 items-center">
              <div class="md:col-span-6 py-4 flex items-center justify-center">
                <div class="relative flex items-center justify-center h-[236px] w-full">
                  <button
                    v-for="(score, idx) in fanShowcaseScores"
                    :key="score.id"
                    type="button"
                    class="group relative w-[180px] xl:w-[196px] rounded-[22px] transition-all duration-300 hover:-translate-y-2.5 hover:z-30 focus-ring"
                    :style="{
                      marginLeft: idx === 0 ? '0px' : '-34px',
                      transform:
                        idx === 0
                          ? 'rotate(-7deg) translateY(8px)'
                          : idx === 1
                            ? 'translateY(-4px)'
                            : 'rotate(7deg) translateY(8px)',
                      zIndex: idx === 1 ? 20 : 10,
                    }"
                    :title="getDisplayTitle(score)"
                    @click="handleScoreSelect(score)"
                  >
                    <ScoreCoverArt
                      class="w-full shadow-xl"
                      size="lg"
                      :score-id="score.id"
                      :title="getDisplayTitle(score)"
                      :cover-url="score.coverUrl"
                      :cover-accent="score.coverAccent"
                      :opus-code="score.opusCode"
                      :difficulty-level="score.difficultyLevel"
                      :source-kind="score.sourceKind"
                      :show-favorite-badge="false"
                    />
                  </button>
                </div>
              </div>

              <div class="md:col-span-6 space-y-4">
                <div class="text-[13px] font-sans font-semibold tracking-[0.08em] text-[var(--brand-ink)]">
                  {{ locale === 'en-US' ? '03 · MUSEUM REPERTOIRE' : '03 · 名画馆藏' }}
                </div>
                <h3 class="font-display text-[1.5rem] xl:text-[1.625rem] font-bold tracking-tight text-[var(--text-main)] leading-[1.3]">
                  {{ locale === 'en-US' ? '30 Masterworks & 201-Bar Sonatas' : '30 首名画馆藏与 201 小节名曲' }}
                </h3>
                <p class="font-sans font-normal text-[1rem] leading-[1.7] text-[var(--text-body)] max-w-[52ch]">
                  {{
                    locale === 'en-US'
                      ? 'Art Institute of Chicago CC0 sleeves paired with genuine MusicXML scores, per-section difficulty badges, and instant Concert Grand audition.'
                      : '芝加哥艺术博物馆 CC0 名画唱片封套，每首长曲均设独立乐段难度与建议慢速，点击左侧任一封套即可弹出控制台试听。'
                  }}
                </p>
                <button
                  type="button"
                  class="inline-flex items-center gap-2 rounded-lg px-1 py-0.5 text-[1rem] font-sans font-semibold text-[var(--text-main)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring"
                  @click="openWorkspaceMode('repertoire')"
                >
                  <span>{{ locale === 'en-US' ? 'Browse All 30 Scores' : '逛全部 30 首曲馆' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>
            </div>
          </article>

          <!-- 04 · 无声盲测：左文案宣言 / 右 5 维细横线直方条 -->
          <article class="roll-band pt-8 lg:pt-10 border-t" :style="{ borderColor: 'var(--rule-editorial)' }">
            <div class="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 xl:gap-12 items-center">
              <div class="md:col-span-6 space-y-4">
                <div class="text-[13px] font-sans font-semibold tracking-[0.08em] text-[var(--brand-ink)]">
                  {{ locale === 'en-US' ? '04 · SILENT BLIND TEST' : '04 · 无声盲测' }}
                </div>
                <h3 class="font-display text-[1.5rem] xl:text-[1.625rem] font-bold tracking-tight text-[var(--text-main)] leading-[1.3]">
                  {{ locale === 'en-US' ? 'Silent Blind Test & 5D Diagnostics' : '无声盲测与 5 维能力诊断' }}
                </h3>
                <p class="font-sans font-normal text-[1rem] leading-[1.7] text-[var(--text-body)] max-w-[52ch]">
                  <template v-if="locale === 'en-US'">
                    Hardware-locked muted output, visual count-in, and zero key spoilers—then target weak bars automatically at <span class="whitespace-nowrap">75%</span> tempo.
                  </template>
                  <template v-else>
                    考场级绝对静音与纯视觉节拍器、隐藏下一键提示；交卷即得 <span class="whitespace-nowrap">5 维</span>雷达评分与错漏小节 <span class="whitespace-nowrap">75%</span> 慢速回炉。
                  </template>
                </p>
                <button
                  type="button"
                  class="inline-flex items-center gap-2 rounded-lg px-1 py-0.5 text-[1rem] font-sans font-semibold text-[var(--text-main)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring"
                  @click="navigateFromHome({ path: '/practice', query: { mode: 'assessment' } })"
                >
                  <span>{{ locale === 'en-US' ? 'Start a Silent Blind Test' : '发起一次无声盲测' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>

              <div class="md:col-span-6 space-y-4 md:border-l md:pl-8" :style="{ borderColor: 'var(--rule-editorial)' }">
                <div class="flex items-center justify-between gap-2 pb-2 border-b" :style="{ borderColor: 'var(--rule-editorial)' }">
                  <span
                    class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[13.5px] font-bold bg-[#FEF3C7] text-[#92400E] dark:bg-amber-500/20 dark:text-amber-300"
                  >
                    <Sparkles class="w-4 h-4" />
                    {{ locale === 'en-US' ? '100% Muted · Blind Keys' : '全程无声 · 盲测不提示' }}
                  </span>
                  <span class="text-[14px] font-sans tabular-nums font-semibold text-[var(--text-muted)]">
                    M61–83 · 75%
                  </span>
                </div>

                <div class="space-y-3">
                  <div
                    v-for="row in dimensionShowcaseRows"
                    :key="row.key"
                    class="flex items-center gap-3 text-[14px]"
                  >
                    <span class="w-28 shrink-0 font-semibold text-[var(--text-body)] truncate">
                      {{ row.label }}
                    </span>
                    <div
                      class="flex-1 h-1.5 rounded-full overflow-hidden"
                      :style="{ backgroundColor: 'var(--rule-editorial)' }"
                    >
                      <div
                        class="h-full rounded-full transition-all duration-500"
                        :style="{
                          width: `${row.val}%`,
                          backgroundColor: row.val >= 90 ? 'var(--brand-primary)' : '#D97706',
                        }"
                      />
                    </div>
                    <span class="w-8 text-right font-sans font-semibold tabular-nums text-[var(--text-main)]">
                      {{ row.val }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </article>

          <!-- 05 · 公版课程：左两栏细线目录 / 右文案 -->
          <article class="roll-band pt-8 lg:pt-10 border-t" :style="{ borderColor: 'var(--rule-editorial)' }">
            <div class="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 xl:gap-12 items-center">
              <div class="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                <button
                  v-for="course in classicCourseBadges"
                  :key="course.id"
                  type="button"
                  class="py-3.5 px-2 -mx-2 rounded-xl border-b text-left transition-colors hover:bg-[var(--surface-score-paper)] press-feedback focus-ring"
                  :style="{ borderColor: 'var(--rule-editorial)' }"
                  @click="handleCourseSelect(course.id)"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[12.5px] font-serif font-bold tracking-widest text-[var(--brand-ink)]">
                      LV. {{ levelToRoman(course.difficultyLevel) }} · {{ course.coverCode }}
                    </span>
                    <span class="text-[12.5px] font-sans tabular-nums text-[var(--text-muted)]">
                      {{ course.totalLessons }} {{ msg.library.courseLessonCountSuffix }}
                    </span>
                  </div>
                  <div class="mt-1.5 font-display text-[15.5px] font-semibold text-[var(--text-main)] leading-snug">
                    {{ locale === 'en-US' ? course.titleEn : course.titleZh }}
                  </div>
                </button>
              </div>

              <div class="md:col-span-5 space-y-4">
                <div class="text-[13px] font-sans font-semibold tracking-[0.08em] text-[var(--brand-ink)]">
                  {{ locale === 'en-US' ? '05 · PUBLIC-DOMAIN CURRICULUM' : '05 · 公版课程' }}
                </div>
                <h3 class="font-display text-[1.5rem] xl:text-[1.625rem] font-bold tracking-tight text-[var(--text-main)] leading-[1.3]">
                  {{ locale === 'en-US' ? 'Classical Method Micro-Courses' : '百年公版经典分级微课程' }}
                </h3>
                <p class="font-sans font-normal text-[1rem] leading-[1.7] text-[var(--text-body)] max-w-[52ch]">
                  <template v-if="locale === 'en-US'">
                    Six progressive tracks spanning Beyer Op.101, Czerny Op.599, Burgmüller Op.100, and Bach with <span class="whitespace-nowrap">30-second</span> prep checklists.
                  </template>
                  <template v-else>
                    覆盖拜厄 Op.101、车尔尼 599、布格缪勒 Op.100 与巴赫前奏曲 <span class="whitespace-nowrap">6 大</span>阶梯体系，每课附 <span class="whitespace-nowrap">30 秒</span>弹前手型要点卡与建议速度。
                  </template>
                </p>
                <button
                  type="button"
                  class="inline-flex items-center gap-2 rounded-lg px-1 py-0.5 text-[1rem] font-sans font-semibold text-[var(--text-main)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring"
                  @click="openWorkspaceMode('courses')"
                >
                  <span>{{ locale === 'en-US' ? 'Explore All 6 Courses' : '浏览 6 门分级课程' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>
            </div>
          </article>
        </div>

        <!-- 精选扉页底部极简快捷目录（工作室导航索引）+ 极简页脚 -->
        <footer class="mt-16 pt-9 border-t" :style="{ borderColor: 'var(--rule-editorial)' }">
          <div class="text-[14px] font-sans font-semibold tracking-[0.14em] text-[var(--text-muted)] mb-4">
            {{ locale === 'en-US' ? 'STUDIO DIRECTORY' : '工作室快捷目录' }}
          </div>

          <div class="divide-y border-y" :style="{ borderColor: 'var(--rule-editorial)' }">
            <div
              v-for="item in EDITORIAL_DIRECTORY_LINKS"
              :key="`dir-${item.num}`"
              class="transition-colors"
              :style="{ borderColor: 'var(--rule-editorial)' }"
            >
              <button
                type="button"
                class="w-full py-5 px-1 rounded-xl flex items-center justify-between gap-4 text-left group focus-ring"
                @click="item.num === '04' ? (showCreditsDrawer = !showCreditsDrawer) : navigateFromHome(item.path)"
              >
                <div class="flex items-baseline gap-6 min-w-0">
                  <span class="text-[15px] font-sans font-semibold text-[var(--brand-focus)] tabular-nums shrink-0">
                    {{ item.num }}
                  </span>
                  <div class="min-w-0">
                    <div class="font-display text-[18px] font-semibold text-[var(--text-main)] group-hover:text-[var(--brand-focus)] transition-colors truncate">
                      {{ locale === 'en-US' ? item.titleEn : item.titleZh }}
                    </div>
                    <div class="text-[14.5px] font-sans text-[var(--text-muted)] truncate mt-1">
                      {{ locale === 'en-US' ? item.subtitleEn : item.subtitleZh }}
                    </div>
                  </div>
                </div>
                <ArrowRight class="w-5 h-5 text-[var(--text-muted)] group-hover:translate-x-1 group-hover:text-[var(--brand-focus)] transition-all shrink-0" />
              </button>

              <!-- 04 行可展开公版与开源合规说明，附协议清单与直达 /settings 链接 -->
              <div
                v-if="item.num === '04' && showCreditsDrawer"
                class="pb-5 pl-10 pr-2 text-[14px] text-[var(--text-muted)] space-y-2.5 leading-relaxed"
              >
                <p>
                  {{
                    locale === 'en-US'
                      ? 'AGPL-3.0 Open-Source Project. Bundled samples: Salamander Grand Piano V3 (CC-BY 3.0) & FluidR3_GM (MIT). Reverb & drum kit use pure TypeScript algorithmic DSP / Web Audio synthesis. Album covers: Art Institute of Chicago CC0. Scores: Public Domain / MIT (dacapo) / GPL-3.0 (Rexiano).'
                      : '本项目遵循 GNU AGPL-3.0 开源协议。本地音频致谢 Salamander Grand Piano V3 (CC-BY 3.0) 与 FluidR3_GM (MIT)；混响与鼓组为纯 TypeScript / Web Audio 算法生成；唱片名画来自芝加哥艺术博物馆 CC0 馆藏；曲谱源自公共领域名曲库及 MIT / GPL-3.0 教学开源仓。'
                  }}
                </p>
                <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] font-medium">
                  <a
                    :href="resolvePublicDocUrl('/LICENSE.txt')"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="rounded px-1 text-[var(--text-body)] hover:text-[var(--brand-focus)] underline-offset-4 hover:underline"
                  >
                    LICENSE.txt
                  </a>
                  <a
                    :href="resolvePublicDocUrl('/THIRD_PARTY_NOTICES.txt')"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="rounded px-1 text-[var(--text-body)] hover:text-[var(--brand-focus)] underline-offset-4 hover:underline"
                  >
                    THIRD_PARTY_NOTICES.txt
                  </a>
                  <a
                    :href="resolvePublicDocUrl('/CREDITS.md')"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="rounded px-1 text-[var(--text-body)] hover:text-[var(--brand-focus)] underline-offset-4 hover:underline"
                  >
                    CREDITS.md
                  </a>
                  <a
                    :href="APP_CONFIG.repoUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="rounded px-1 text-[var(--text-body)] hover:text-[var(--brand-focus)] underline-offset-4 hover:underline"
                  >
                    GitHub ↗
                  </a>
                </div>
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 font-bold text-[var(--brand-focus)] hover:underline focus-ring"
                  @click="navigateFromHome('/settings')"
                >
                  <span>{{ locale === 'en-US' ? 'Open Profile, Backup & Settings →' : '前往偏好设置与本地离线备份 →' }}</span>
                </button>
              </div>
            </div>
          </div>

          <div class="mt-9 pt-4">
            <div class="text-[14px] font-sans text-[var(--text-muted)]">
              © 2026 Orange Music · Open-Source Piano Studio
            </div>
          </div>
        </footer>
      </template>

      <!-- ==================== ② 曲馆谱桌工作区（乐曲 | 课程 统一子切换 + 搜索/导入） ==================== -->
      <template v-else>
        <!-- 清爽出版级细线工作区顶条：左 `乐曲 | 课程` 子切换 + 右 搜索框 & `+ 导入乐谱` -->
        <div
          data-testid="editorial-workspace-bar"
          class="pb-3.5 border-b flex flex-wrap items-center justify-between gap-3.5"
          :style="{ borderColor: 'var(--rule-editorial)' }"
        >
          <div
            class="inline-flex items-baseline gap-6"
            role="tablist"
            :aria-label="msg.library.tabRepertoire"
          >
            <button
              id="editorial-tab-repertoire"
              ref="repertoireTabBtnRef"
              type="button"
              role="tab"
              data-testid="editorial-subtab-repertoire"
              :aria-selected="activeMode === 'repertoire'"
              aria-controls="editorial-tabpanel-repertoire"
              :tabindex="activeMode === 'repertoire' ? 0 : -1"
              class="relative pb-2 px-0.5 font-display text-[1.45rem] lg:text-[1.625rem] font-bold tracking-tight transition-colors focus-ring"
              :class="
                activeMode === 'repertoire'
                  ? 'text-[var(--text-main)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              "
              @click="selectWorkspaceTab('repertoire')"
              @keydown="handleWorkspaceTabKeydown($event, 'repertoire')"
            >
              <span>{{ msg.library.tabSongs }}</span>
              <span
                v-if="activeMode === 'repertoire'"
                aria-hidden="true"
                class="absolute left-0 right-0 bottom-0 h-[2px] rounded-full bg-[var(--brand-line)]"
              />
            </button>

            <button
              id="editorial-tab-courses"
              ref="coursesTabBtnRef"
              type="button"
              role="tab"
              data-testid="editorial-subtab-courses"
              :aria-selected="activeMode === 'courses'"
              aria-controls="editorial-tabpanel-courses"
              :tabindex="activeMode === 'courses' ? 0 : -1"
              class="relative pb-2 px-0.5 font-display text-[1.45rem] lg:text-[1.625rem] font-bold tracking-tight transition-colors focus-ring"
              :class="
                activeMode === 'courses'
                  ? 'text-[var(--text-main)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              "
              @click="selectWorkspaceTab('courses')"
              @keydown="handleWorkspaceTabKeydown($event, 'courses')"
            >
              <span>{{ msg.library.tabCourses }}</span>
              <span
                v-if="activeMode === 'courses'"
                aria-hidden="true"
                class="absolute left-0 right-0 bottom-0 h-[2px] rounded-full bg-[var(--brand-line)]"
              />
            </button>
          </div>

          <div class="flex items-center gap-2.5 ml-auto">
            <div
              class="h-10 px-3.5 rounded-full border flex items-center gap-2 w-[220px] lg:w-[240px] focus-within:ring-2 focus-within:ring-[var(--brand-focus)] transition-shadow"
              :style="{
                backgroundColor: 'var(--surface-score-paper)',
                borderColor: 'var(--rule-editorial)',
              }"
            >
              <Search class="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              <input
                v-model="searchQuery"
                type="search"
                :aria-label="msg.library.searchAria"
                :placeholder="locale === 'en-US' ? 'Search scores…' : '搜索曲目…'"
                class="flex-1 min-w-0 bg-transparent text-[14px] text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none focus-visible:outline-none"
                @input="activeMode !== 'repertoire' && selectWorkspaceTab('repertoire')"
              />
              <button
                v-if="searchQuery"
                type="button"
                :aria-label="msg.common.clear"
                class="min-w-[36px] min-h-[36px] -mr-2 flex items-center justify-center rounded-full text-[var(--text-muted)] focus-ring"
                @click="searchQuery = ''"
              >
                <X class="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              data-testid="editorial-import-btn"
              class="h-10 px-4 rounded-full text-[14px] font-semibold inline-flex items-center gap-1.5 border press-feedback focus-ring"
              :style="{
                backgroundColor: 'var(--surface-score-paper)',
                borderColor: 'var(--rule-editorial)',
                color: 'var(--text-main)',
              }"
              @click="emit('trigger-import')"
            >
              <Plus class="w-4 h-4 text-[var(--brand-focus)]" />
              <span>{{ msg.nav.studioImportShortcut }}</span>
            </button>
          </div>
        </div>

        <!-- 子视图 1 · 乐曲（续练细条 + 筛选 + 名画唱片网格） -->
        <div
          v-if="activeMode === 'repertoire'"
          id="editorial-tabpanel-repertoire"
          role="tabpanel"
          aria-labelledby="editorial-tab-repertoire"
          class="mt-6 space-y-6"
        >
          <!-- 精炼「继续上次练习」出版级细线续练条 -->
          <section
            v-if="todayFocusScore && !searchQuery.trim() && activeFilter === 'all'"
            data-testid="editorial-continue-bar"
            class="editorial-desk-panel px-4 py-3.5 lg:px-5 lg:py-4 flex flex-wrap items-center justify-between gap-4"
          >
            <div class="flex items-center gap-4 min-w-0 flex-1">
              <button
                type="button"
                class="w-[62px] h-[62px] rounded-[12px] shrink-0 press-feedback focus-ring"
                @click="handleScoreSelect(todayFocusScore)"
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
                class="min-w-0 cursor-pointer"
                @click="handleScoreSelect(todayFocusScore)"
              >
                <div class="flex flex-wrap items-center gap-2.5 text-[12.5px] font-semibold tabular-nums">
                  <span class="uppercase tracking-wider text-[var(--brand-ink)]">
                    {{ msg.library.todayFocusLabel }}
                  </span>
                  <span class="text-[var(--text-muted)] opacity-50">·</span>
                  <span class="inline-flex items-center gap-1 text-[var(--text-muted)] font-medium">
                    <Flame class="w-3.5 h-3.5 text-[var(--brand-line)] shrink-0" />
                    {{ msg.dashboard.streakLabel }} {{ libraryStore.consecutiveDays }} {{ msg.common.dayUnit }}
                    · {{ msg.library.todayProgressSep }} {{ todayMinutes }} / {{ libraryStore.settings.dailyGoalMinutes }} {{ msg.common.minShort }}
                  </span>
                </div>
                <h2 class="font-display text-[1.15rem] lg:text-[1.25rem] font-bold text-[var(--text-main)] truncate mt-0.5 leading-snug">
                  {{ getDisplayTitle(todayFocusScore) }}
                </h2>
                <p class="text-[13.5px] text-[var(--text-muted)] truncate">
                  {{ getDisplayComposer(todayFocusScore) }}
                </p>
              </div>
            </div>

            <div class="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                class="h-10 px-4 rounded-full border text-[13.5px] font-semibold text-[var(--text-body)] hover:border-[var(--brand-focus)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring"
                :style="{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--rule-editorial)',
                }"
                @click="navigateFromHome({ path: '/practice', query: { scoreId: todayFocusScore.id, mode: 'assessment' } })"
              >
                {{ msg.library.detailStartAssessment }}
              </button>

              <button
                type="button"
                class="btn-brand-glow h-10 px-5 rounded-full text-[13.5px] font-bold inline-flex items-center gap-1.5 focus-ring"
                @click="navigateFromHome({ path: '/practice', query: { scoreId: todayFocusScore.id, mode: 'practice' } })"
              >
                <Play class="w-3.5 h-3.5 fill-current" />
                <span>{{ msg.library.continueBtn }}</span>
              </button>
            </div>
          </section>

          <!-- 筛选胶囊行 -->
          <div class="flex flex-wrap items-center gap-2">
            <button
              v-for="chip in filterChips"
              :key="`ed-${chip.id}`"
              type="button"
              class="h-9 px-3.5 rounded-full border text-[13.5px] font-semibold inline-flex items-center gap-1.5 overflow-hidden isolate active:opacity-80 transition-opacity duration-100 focus-ring"
              :class="
                activeFilter === chip.id
                  ? 'bg-[var(--brand-primary)] text-white border-transparent'
                  : 'text-[var(--text-body)]'
              "
              :style="
                activeFilter === chip.id
                  ? undefined
                  : { backgroundColor: 'var(--surface-score-paper)', borderColor: 'var(--rule-editorial)' }
              "
              @click="activeFilter = chip.id"
            >
              <Heart
                v-if="chip.isFav"
                class="w-3.5 h-3.5"
                :class="activeFilter === 'favorites' ? 'fill-current' : ''"
              />
              <span>{{ chip.label }}</span>
            </button>
          </div>

          <div
            v-if="filteredScores.length === 0"
            class="editorial-desk-panel p-10 text-center text-[14.5px] text-[var(--text-muted)]"
          >
            {{ msg.library.emptyFilterHint }}
          </div>

          <div v-else class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-8">
            <article
              v-for="item in filteredScores"
              :key="`ed-score-${item.id}`"
              class="group relative flex flex-col"
            >
              <div class="relative">
                <button
                  type="button"
                  class="w-full block rounded-[6px] text-left focus-ring press-feedback"
                  @click="handleScoreSelect(item)"
                >
                  <ScoreCoverArt
                    clean-gallery
                    class="w-full"
                    size="lg"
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
                </button>

                <!-- 悬停 / 键盘聚焦底部直达入口 -->
                <div
                  class="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-200 absolute inset-x-0 bottom-0 p-2.5 flex items-center justify-end bg-gradient-to-t from-black/55 via-black/20 to-transparent rounded-b-[6px]"
                >
                  <button
                    type="button"
                    data-testid="gallery-quick-practice-btn"
                    class="pointer-events-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12.5px] font-semibold bg-[var(--brand-primary)] text-white shadow-sm hover:brightness-110 press-feedback focus-ring"
                    @click.stop="navigateFromHome({ path: '/practice', query: { scoreId: item.id, mode: 'practice' } })"
                  >
                    <Play class="w-3 h-3 fill-current" />
                    <span>{{ msg.library.quickPracticeBtn }}</span>
                  </button>
                </div>

                <button
                  v-if="item.sourceKind === 'custom'"
                  type="button"
                  class="absolute top-2.5 right-2.5 w-9 h-9 min-w-[36px] min-h-[36px] rounded-full bg-black/55 backdrop-blur-sm text-white/90 hover:text-rose-300 flex items-center justify-center press-feedback focus-ring"
                  :aria-label="msg.library.deleteCustomAria"
                  @click.stop="emit('delete-custom', item.id)"
                >
                  <Trash2 class="w-4 h-4" />
                </button>
              </div>

              <!-- 展品下沿 4 行美术馆陈列签（全曲与作曲家独立成行完整可读） -->
              <button
                type="button"
                class="mt-2.5 pt-2.5 border-t text-left focus-ring space-y-1"
                :style="{ borderColor: 'var(--rule-editorial)' }"
                @click="handleScoreSelect(item)"
              >
                <div class="flex items-center justify-between gap-2 text-[11.5px] font-mono tracking-wider text-[var(--text-muted)] uppercase">
                  <span class="truncate">
                    LV. {{ levelToRoman(item.difficultyLevel) }} · {{ item.opusCode || 'PUBLIC DOMAIN' }}
                  </span>
                  <Heart
                    v-if="libraryStore.isFavoriteScore(item.id)"
                    class="w-3.5 h-3.5 text-[#FB7185] fill-current shrink-0"
                  />
                </div>
                <div class="font-display text-[17px] xl:text-[18px] font-semibold text-[var(--text-main)] leading-[1.35] group-hover:text-[var(--brand-focus)] transition-colors">
                  {{ getDisplayTitle(item) }}
                </div>
                <div class="text-[13.5px] font-sans text-[var(--text-body)] leading-snug">
                  {{ getDisplayComposer(item) }}
                </div>
                <div class="text-[12.5px] font-medium font-sans text-[var(--text-muted)] tabular-nums">
                  {{ item.measures }} {{ msg.library.barsUnit }} · {{ item.targetBpm }} BPM
                </div>
              </button>
            </article>
          </div>
        </div>

        <!-- 子视图 2 · 课程（横向「乐章小节线教学大纲」，1px 细分割线分组，无 02 数字水印，完整介绍不截断） -->
        <div
          v-else
          id="editorial-tabpanel-courses"
          role="tabpanel"
          aria-labelledby="editorial-tab-courses"
          class="mt-8 space-y-10"
        >
          <section
            v-for="tier in courseTierGroups"
            :key="`ed-tier-${tier.tierId}`"
            class="space-y-1"
          >
            <div class="flex items-baseline pb-3 border-b" :style="{ borderColor: 'var(--rule-editorial)' }">
              <h3 class="font-display text-[1.25rem] font-bold tracking-tight text-[var(--text-main)]">
                {{ tier.label }}
              </h3>
            </div>

            <div
              data-testid="editorial-course-syllabus"
              class="divide-y border-b"
              :style="{ borderColor: 'var(--rule-editorial)' }"
            >
              <button
                v-for="course in tier.courses"
                :key="`ed-course-${course.id}`"
                type="button"
                class="group w-full py-5 px-2 -mx-2 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-4 items-center text-left transition-colors hover:bg-[var(--surface-score-paper)] focus-ring"
                :style="{ borderColor: 'var(--rule-editorial)' }"
                @click="handleCourseSelect(course.id)"
              >
                <!-- 列 1：等级 + 作品编号 -->
                <div class="md:col-span-2 flex md:flex-col items-baseline md:items-start gap-2">
                  <span class="font-serif font-bold text-[14px] tracking-widest text-[var(--brand-ink)]">
                    LV. {{ levelToRoman(course.difficultyLevel) }}
                  </span>
                  <span class="text-[12.5px] font-mono font-semibold text-[var(--text-muted)] uppercase">
                    {{ course.coverCode }}
                  </span>
                </div>

                <!-- 列 2：课程主标题与完整摘要（严禁单行截断） -->
                <div class="md:col-span-5 space-y-1.5 min-w-0">
                  <h4 class="font-display text-[1.125rem] xl:text-[1.2rem] font-bold text-[var(--text-main)] leading-snug group-hover:text-[var(--brand-focus)] transition-colors">
                    {{ locale === 'en-US' ? course.titleEn : course.titleZh }}
                  </h4>
                  <p class="font-sans text-[14px] text-[var(--text-body)] leading-[1.65]">
                    {{ locale === 'en-US' ? course.summaryEn : course.summaryZh }}
                  </p>
                </div>

                <!-- 列 3：小节线分段进度条 -->
                <div class="md:col-span-3 space-y-2" data-testid="course-measure-progress">
                  <div class="flex items-center gap-1 flex-wrap">
                    <span
                      v-for="lessonIdx in Math.min(course.totalLessons, 12)"
                      :key="lessonIdx"
                      class="inline-block h-[4px] w-[22px] rounded-full transition-colors"
                      :style="{
                        backgroundColor:
                          lessonIdx <=
                          Math.round(
                            (course.completedLessons / Math.max(1, course.totalLessons)) *
                              Math.min(course.totalLessons, 12)
                          )
                            ? 'var(--brand-line)'
                            : 'var(--rule-editorial-strong)',
                      }"
                    />
                  </div>
                  <div class="text-[13px] font-sans font-semibold tabular-nums text-[var(--text-muted)]">
                    {{ course.completedLessons }} / {{ course.totalLessons }} {{ msg.library.courseLessonCountSuffix }} · {{ course.earnedStars }}★
                  </div>
                </div>

                <!-- 列 4：进入课程 CTA -->
                <div class="md:col-span-2 flex md:justify-end">
                  <span class="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[var(--text-main)] group-hover:text-[var(--brand-focus)] whitespace-nowrap">
                    <span>{{ locale === 'en-US' ? 'Open Course' : '进入课程' }}</span>
                    <ArrowRight class="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </div>
              </button>
            </div>
          </section>
        </div>
      </template>
    </div>
  </div>
</template>

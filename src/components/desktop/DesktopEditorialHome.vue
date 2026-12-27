<script setup lang="ts">
import {
  ArrowRight,
  ArrowUpRight,
  AudioWaveform,
  Bluetooth,
  BookOpen,
  Flame,
  Heart,
  Keyboard,
  Moon,
  Music,
  Piano,
  Plus,
  Radio,
  Search,
  Settings,
  Sliders,
  Sparkles,
  Star,
  Sun,
  Target,
  Trash2,
  Upload,
  Usb,
  Volume2,
  X,
} from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { APP_CONFIG, resolvePublicDocUrl } from '../../config/app';
import {
  INSTRUMENT_CATALOG,
  REVERB_PRESETS,
  type InstrumentId,
  type MemoryPresetId,
  type PianoToneProfile,
  type ReverbPresetId,
} from '../../config/audio';
import type { CourseTierId } from '../../data/courses';
import { matchesScoreFilter, type CuratedLibraryFilter } from '../../data/curated-rails';
import {
  EDITORIAL_CLASSIC_COURSE_IDS,
  EDITORIAL_DIRECTORY_LINKS,
  EDITORIAL_FAN_SCORE_IDS,
  EDITORIAL_HOME_TABS,
  computeReadingProgressPercent,
  resolveEditorialTabWatermark,
  type EditorialTabId,
} from '../../data/editorial-home';
import { formatDateKey } from '../../utils/date';
import { levelToRoman } from '../../engine/score/cover-generator';
import { useLocale, useMessages } from '../../i18n';
import { engineRuntime, useDeviceStore } from '../../stores/device';
import { useInstrumentStore } from '../../stores/instrument';
import { useLibraryStore, type UnifiedScoreItem } from '../../stores/library';
import { useThemeStore } from '../../stores/theme';
import { useUiStore } from '../../stores/ui';
import BrandMark from '../ui/BrandMark.vue';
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
const { locale, setLocale } = useLocale();
const libraryStore = useLibraryStore();
const instrumentStore = useInstrumentStore();
const deviceStore = useDeviceStore();
const themeStore = useThemeStore();
const uiStore = useUiStore();

const rootRef = ref<HTMLElement | null>(null);
const tabsSectionRef = ref<HTMLElement | null>(null);
const tabListRef = ref<HTMLElement | null>(null);
const tabButtonRefs = new Map<EditorialTabId, HTMLButtonElement>();

const activeEditorialTab = ref<EditorialTabId>('featured');
const tabDirection = ref<'forward' | 'backward'>('forward');
const tabIndicator = ref<{
  left: number;
  width: number;
  ready: boolean;
  animated: boolean;
}>({
  left: 0,
  width: 0,
  ready: false,
  animated: false,
});
const readingPercent = ref<string>('00');
const hasScrolledPastHero = ref(false);
const activeDeviceIcon = computed(() => {
  if (deviceStore.activeSource === 'ble') return Bluetooth;
  if (deviceStore.activeSource === 'usb') return Usb;
  if (deviceStore.activeSource === 'mock-ble') return Radio;
  if (uiStore.isCoarseTouchDevice) return Piano;
  return Keyboard;
});
const previewNotationMode = ref<'staff' | 'jianpu'>('staff');
const activeFilter = ref<CuratedLibraryFilter>('all');
const searchQuery = ref('');
const showCreditsDrawer = ref(false);

// Hero 轻视差偏移
const heroParallax = ref<{ x: number; y: number }>({ x: 0, y: 0 });

// 精选 01 & 琴房 04 迷你真钢键盘按压态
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

// 琴房 Tab 17 键 (C4 - E5)
const STUDIO_WHITE_KEYS_17: MiniPianoKey[] = [
  ...MINI_WHITE_KEYS_12,
  { midi: 72, label: 'C5', isBlack: false, whiteIndex: 7 },
  { midi: 74, label: 'D5', isBlack: false, whiteIndex: 8 },
  { midi: 76, label: 'E5', isBlack: false, whiteIndex: 9 },
];

const STUDIO_BLACK_KEYS_17: MiniPianoKey[] = [
  ...MINI_BLACK_KEYS_12,
  { midi: 73, label: 'C#5', isBlack: true, whiteIndex: 7 },
  { midi: 75, label: 'D#5', isBlack: true, whiteIndex: 8 },
];

const activeWatermark = computed(() =>
  resolveEditorialTabWatermark(activeEditorialTab.value)
);

const tabTransitionName = computed(() =>
  tabDirection.value === 'forward'
    ? 'editorial-tab-forward'
    : 'editorial-tab-backward'
);

const tabIndicatorStyle = computed(() => ({
  transform: `translate3d(${tabIndicator.value.left}px, 0, 0)`,
  width: `${tabIndicator.value.width}px`,
  opacity: tabIndicator.value.ready ? 1 : 0,
}));

function setTabButtonRef(tabId: EditorialTabId, el: unknown): void {
  if (el instanceof HTMLButtonElement) {
    tabButtonRefs.set(tabId, el);
  } else {
    tabButtonRefs.delete(tabId);
  }
}

function updateTabIndicator(): void {
  const btn = tabButtonRefs.get(activeEditorialTab.value);
  if (!btn) return;
  const nextLeft = Math.round(btn.offsetLeft - 2);
  const nextWidth = Math.round(btn.offsetWidth + 4);
  if (nextWidth <= 4) return;
  const firstMeasure = !tabIndicator.value.ready;
  tabIndicator.value = {
    left: nextLeft,
    width: nextWidth,
    ready: true,
    animated: !firstMeasure && tabIndicator.value.animated,
  };
  if (firstMeasure && typeof window !== 'undefined') {
    window.requestAnimationFrame(() => {
      tabIndicator.value = {
        ...tabIndicator.value,
        animated: true,
      };
    });
  }
}

function handleTabAfterEnter(): void {
  syncReadingProgress();
  observeRollBands();
}

function getDisplayTitle(item: UnifiedScoreItem): string {
  return locale.value === 'en-US' ? item.titleEn || item.title : item.title;
}

function getDisplayComposer(item: UnifiedScoreItem): string {
  const raw = locale.value === 'en-US' ? item.composerEn || item.composer : item.composer;
  return raw.replace(/（Public Domain）|\(Public Domain\)/g, '').trim();
}

function switchLanguage(next: 'zh-CN' | 'en-US'): void {
  if (locale.value === next) return;
  setLocale(next);
  uiStore.showToast(msg.common.langSwitchedToast, 'info', 1400);
}

function toggleQuickTheme(): void {
  const next = themeStore.toggleTheme();
  uiStore.showToast(
    next === 'dark' ? msg.common.themeDarkToast : msg.common.themeLightToast,
    'info',
    1400
  );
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

function scrollToTabs(): void {
  tabsSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function selectEditorialTab(tabId: EditorialTabId): void {
  activeEditorialTab.value = tabId;
  if (route.query.tab !== tabId) {
    void router.replace({ query: { ...route.query, tab: tabId } });
  }
}

function handleEditorialTabKeydown(e: KeyboardEvent, currentTabId: EditorialTabId): void {
  const currentIdx = EDITORIAL_HOME_TABS.findIndex((t) => t.id === currentTabId);
  if (currentIdx === -1) return;
  let nextIdx = -1;
  if (e.key === 'ArrowRight') {
    nextIdx = (currentIdx + 1) % EDITORIAL_HOME_TABS.length;
  } else if (e.key === 'ArrowLeft') {
    nextIdx = (currentIdx - 1 + EDITORIAL_HOME_TABS.length) % EDITORIAL_HOME_TABS.length;
  } else if (e.key === 'Home') {
    nextIdx = 0;
  } else if (e.key === 'End') {
    nextIdx = EDITORIAL_HOME_TABS.length - 1;
  }
  if (nextIdx === -1) return;
  e.preventDefault();
  const nextTab = EDITORIAL_HOME_TABS[nextIdx];
  if (!nextTab) return;
  selectEditorialTab(nextTab.id);
  tabButtonRefs.get(nextTab.id)?.focus();
}

function switchTabAndScrollTop(tabId: EditorialTabId): void {
  selectEditorialTab(tabId);
  scrollToTabs();
}

function handleDesktopHomeLogoClick(): void {
  if (uiStore.recordLogoTap()) {
    return;
  }
  switchTabAndScrollTop('featured');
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

// 04 琴房音色状态
const toneProfileOptions = computed<Array<{ value: PianoToneProfile; label: string }>>(() => [
  { value: 'warm', label: msg.instrument.toneProfiles.warm },
  { value: 'balanced', label: msg.instrument.toneProfiles.balanced },
  { value: 'bright', label: msg.instrument.toneProfiles.bright },
]);

function applyStudioPreset(id: MemoryPresetId): void {
  deviceStore.setAudioAllowed(true);
  const loaded = instrumentStore.applyPreset(id, true);
  if (loaded) {
    const name = locale.value === 'en-US' ? loaded.nameEn : loaded.nameZh;
    uiStore.showToast(`${msg.instrument.presetAppliedToast} ${id} · ${name}`, 'info', 1600);
  }
}

function selectStudioVoice(id: InstrumentId): void {
  deviceStore.setAudioAllowed(true);
  instrumentStore.selectPrimaryInstrument(id, true);
}

function selectStudioReverb(id: ReverbPresetId): void {
  deviceStore.setAudioAllowed(true);
  engineRuntime.instrument.unlockSync();
  instrumentStore.setReverbPreset(id);
  engineRuntime.instrument.previewInstrumentChord(
    instrumentStore.routing.primaryInstrument
  );
}

// 05 档案统计与近期测评
const todayMinutes = computed(() => {
  const key = formatDateKey(Date.now());
  return libraryStore.activityByDay.find((d) => d.dateKey === key)?.minutes ?? 0;
});

const bestAssessmentScore = computed(() => {
  const realReports = libraryStore.reports.filter((r) => !r.isDemo);
  if (realReports.length === 0) return null;
  return Math.max(...realReports.map((r) => r.overallScore));
});

const practicedScoreCount = computed(() => {
  const ids = new Set(libraryStore.realReports.map((r) => r.scoreId));
  return ids.size;
});

const recentArchiveReports = computed(() => libraryStore.realReports.slice(0, 4));

function formatReportDate(epoch: number): string {
  const d = new Date(epoch);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

function syncReadingProgress(): void {
  const scrollMain = rootRef.value?.closest('main') as HTMLElement | null;
  if (scrollMain && scrollMain.scrollHeight > scrollMain.clientHeight + 2) {
    hasScrolledPastHero.value = scrollMain.scrollTop > 320;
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
    hasScrolledPastHero.value = top > 320;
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
let tabResizeObserver: ResizeObserver | null = null;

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

const VALID_EDITORIAL_TABS = new Set<EditorialTabId>([
  'featured',
  'repertoire',
  'courses',
  'studio',
  'archive',
]);

function applyEditorialRouteQuery(): void {
  const rawTab = typeof route.query.tab === 'string' ? route.query.tab : '';
  if (VALID_EDITORIAL_TABS.has(rawTab as EditorialTabId)) {
    activeEditorialTab.value = rawTab as EditorialTabId;
  } else if (rawTab === 'curriculum') {
    activeEditorialTab.value = 'courses';
  } else if (route.query.import === '1') {
    activeEditorialTab.value = 'repertoire';
  }
  if (typeof route.query.courseId === 'string' && route.query.courseId) {
    activeEditorialTab.value = 'courses';
  }
}

watch(
  () => [route.query.tab, route.query.import, route.query.courseId],
  () => {
    applyEditorialRouteQuery();
  }
);

watch(
  () => props.importedSeq,
  (seq) => {
    if (seq > 0) {
      activeEditorialTab.value = 'repertoire';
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

watch(
  activeEditorialTab,
  (next, prev) => {
    if (prev && next !== prev) {
      const prevIdx = EDITORIAL_HOME_TABS.findIndex((t) => t.id === prev);
      const nextIdx = EDITORIAL_HOME_TABS.findIndex((t) => t.id === next);
      tabDirection.value = nextIdx >= prevIdx ? 'forward' : 'backward';
    }
  },
  { flush: 'sync' }
);

watch([activeEditorialTab, locale], async () => {
  await nextTick();
  updateTabIndicator();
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
  if (typeof ResizeObserver !== 'undefined' && tabListRef.value) {
    tabResizeObserver = new ResizeObserver(() => updateTabIndicator());
    tabResizeObserver.observe(tabListRef.value);
  }
  void document.fonts?.ready?.then(() => {
    updateTabIndicator();
  });
  updateTabIndicator();
  syncReadingProgress();
  observeRollBands();
});

onBeforeUnmount(() => {
  releaseAllMiniKeys();
  scrollHost?.removeEventListener('scroll', syncReadingProgress);
  window.removeEventListener('scroll', syncReadingProgress);
  window.removeEventListener('resize', syncReadingProgress);
  window.removeEventListener('blur', releaseAllMiniKeys);
  tabResizeObserver?.disconnect();
  tabResizeObserver = null;
  rollObserver?.disconnect();
  rollObserver = null;
  clearRollFallbackTimer();
});
</script>

<template>
  <div ref="rootRef" class="relative w-full min-h-full">
    <!-- ① 左侧固定垂直极细阅读进度轨（>=1024px 桌面视口显现，随 scrollTop 00 → 100 实时同步） -->
    <aside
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
    <div class="w-full md:w-[94%] lg:w-[88%] xl:w-[82%] 2xl:w-[76%] max-w-[1800px] mx-auto px-4 md:px-5 lg:px-6 xl:px-8 pb-16">
      <!-- ② 非吸顶极简顶栏（高 4rem，平板 48px / 笔记本 52px） -->
      <header class="h-[4rem] flex items-center justify-between select-none">
        <button
          type="button"
          data-testid="desktop-home-logo-btn"
          class="inline-flex items-center gap-2.5 rounded-xl px-1 py-1 text-left press-feedback shrink-0 focus-ring"
          @click="handleDesktopHomeLogoClick"
        >
          <BrandMark size="md" />
          <span class="text-[1.125rem] font-display font-bold tracking-tight text-[var(--text-main)]">
            {{ APP_CONFIG.name }}
          </span>
        </button>

        <div class="flex items-center gap-2 lg:gap-2.5 shrink-0">
          <!-- 简洁「练琴台」快捷胶囊：切至非「精选」Tab 或滚过 Hero 后平滑显现，避免首屏与 Hero 主按钮重复 -->
          <button
            v-show="activeEditorialTab !== 'featured' || hasScrolledPastHero"
            type="button"
            data-testid="editorial-top-practice-btn"
            class="h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-[0.9rem] font-semibold whitespace-nowrap shrink-0 press-feedback focus-ring"
            :style="{
              backgroundColor: 'var(--brand-soft)',
              color: 'var(--brand-ink)',
            }"
            @click="router.push('/practice')"
          >
            <Music class="w-4 h-4 shrink-0" />
            <span>{{ locale === 'en-US' ? 'Practice' : '练琴台' }}</span>
            <ArrowRight class="w-3.5 h-3.5 shrink-0 opacity-80" />
          </button>

          <!-- 统一顶栏右侧控件顺序：[设备] [中 | EN] [明暗] [设置]（平板 768–1023px 隐藏设备长文案防拥挤） -->
          <button
            type="button"
            data-testid="editorial-device-pill"
            :data-active-source="deviceStore.activeSource"
            :title="deviceStore.activeSourceLabel"
            :aria-label="deviceStore.activeSourceLabel"
            class="h-9 px-2.5 lg:px-3.5 rounded-full flex items-center gap-1.5 lg:gap-2 text-[0.9rem] font-semibold border transition-colors press-feedback focus-ring"
            :style="
              deviceStore.hasAnyPianoConnected
                ? {
                    backgroundColor: 'var(--color-correct-bg)',
                    borderColor: 'transparent',
                    color: 'var(--color-correct)',
                  }
                : {
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-body)',
                  }
            "
            @click="deviceStore.showConnectModal = true"
          >
            <component :is="activeDeviceIcon" class="w-4 h-4 shrink-0" />
            <span class="hidden lg:inline max-w-[10.5rem] truncate">{{ deviceStore.activeSourceLabel }}</span>
            <span
              v-if="deviceStore.hasAnyPianoConnected"
              class="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
            />
          </button>

          <!-- 中 | EN 暖橙底线切换 -->
          <div
            class="inline-flex items-center gap-1.5 lg:gap-2 text-[0.9rem] font-semibold mx-0.5"
            role="group"
            :aria-label="msg.nav.toggleLang"
          >
            <button
              type="button"
              class="relative px-1.5 py-1 rounded-lg transition-colors focus-ring"
              :class="locale === 'zh-CN' ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'"
              @click="switchLanguage('zh-CN')"
            >
              中
              <span
                v-if="locale === 'zh-CN'"
                aria-hidden="true"
                class="absolute left-0.5 right-0.5 bottom-0 h-[2.5px] rounded-full bg-[var(--brand-line)]"
              />
            </button>
            <span class="text-[var(--text-muted)] opacity-35">|</span>
            <button
              type="button"
              class="relative px-1.5 py-1 rounded-lg transition-colors focus-ring"
              :class="locale === 'en-US' ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'"
              @click="switchLanguage('en-US')"
            >
              EN
              <span
                v-if="locale === 'en-US'"
                aria-hidden="true"
                class="absolute left-0.5 right-0.5 bottom-0 h-[2.5px] rounded-full bg-[var(--brand-line)]"
              />
            </button>
          </div>

          <button
            type="button"
            class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center border transition-colors press-feedback focus-ring"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              color: 'var(--text-body)',
            }"
            :aria-label="msg.nav.toggleTheme"
            :title="msg.nav.toggleTheme"
            @click="toggleQuickTheme"
          >
            <Sun v-if="themeStore.isDark" class="w-4 h-4" />
            <Moon v-else class="w-4 h-4" />
          </button>

          <button
            type="button"
            class="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center border transition-colors press-feedback focus-ring"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              color: 'var(--text-body)',
            }"
            :aria-label="msg.nav.settings"
            :title="msg.nav.settings"
            @click="router.push('/settings')"
          >
            <Settings class="w-4 h-4" />
          </button>
        </div>
      </header>

      <!-- ③ 居中抱团双栏 Hero 首屏（仅在默认「精选」Tab 展示；切入曲馆/课程/琴房/档案自动收起让首屏直达核心内容） -->
      <section
        v-if="activeEditorialTab === 'featured'"
        data-testid="editorial-hero-section"
        class="pt-2 pb-5 lg:pt-3 lg:pb-6 xl:pt-5 xl:pb-8"
        @pointermove="handleHeroPointerMove"
        @pointerleave="resetHeroParallax"
      >
        <div class="max-w-full lg:max-w-[1080px] xl:max-w-[1160px] mx-auto flex items-center justify-center gap-5 lg:gap-8 xl:gap-12">
          <!-- 左侧品牌文字块 -->
          <div class="shrink-0 w-[44%] min-w-[230px] lg:w-[24.5rem] xl:w-[27.5rem] space-y-4">
            <h1
              class="font-display text-[3.5rem] lg:text-[4.25rem] xl:text-[4.75rem] 2xl:text-[5.25rem] font-bold leading-[1.12] tracking-[-0.02em] text-[var(--text-main)] select-none"
            >
              <span class="block">Orange</span>
              <span class="block mt-0.5">{{ locale === 'en-US' ? 'plays' : '弹响' }}</span>
              <span class="block mt-0.5">
                {{ locale === 'en-US' ? 'music' : '真钢琴' }}<span class="text-[var(--brand-focus)]">.</span>
              </span>
            </h1>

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
                class="btn-brand-glow h-10 lg:h-11 px-6 rounded-full text-[0.95rem] font-sans font-semibold inline-flex items-center gap-2 focus-ring"
                @click="router.push('/practice')"
              >
                <span>{{ locale === 'en-US' ? 'Practice' : '练琴台' }}</span>
                <ArrowRight class="w-4 h-4" />
              </button>

              <button
                type="button"
                class="h-10 lg:h-11 px-5 rounded-full border text-[0.95rem] font-sans font-semibold inline-flex items-center gap-2 text-[var(--text-main)] hover:border-[var(--brand-focus)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring"
                :style="{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-card)',
                }"
                @click="router.push('/instrument')"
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

      <!-- ④ 超大号居中暖橙荧光笔 5-Tab 杂志切换栏 + 贴右原地空心数字水印 01–05 -->
      <section
        ref="tabsSectionRef"
        class="scroll-mt-4"
        :class="activeEditorialTab === 'featured' ? 'pt-3' : 'pt-5'"
      >
        <div class="relative pb-4 border-b" :style="{ borderColor: 'var(--border-card)' }">
          <!-- 右侧背景大号空心水印 01–05（原地微翻数，平板下温和降低透明度防贴近第 5 个 Tab） -->
          <Transition name="watermark-flip" mode="out-in">
            <span
              :key="activeWatermark"
              aria-hidden="true"
              data-testid="editorial-tab-watermark"
              class="editorial-outline-mark font-sans pointer-events-none select-none absolute -top-4 lg:-top-6 xl:-top-9 right-0 z-0 text-[2.5rem] lg:text-[3.5rem] xl:text-[6.25rem] 2xl:text-[7.5rem] opacity-25 lg:opacity-40 xl:opacity-75 font-bold leading-none tracking-tighter"
            >
              {{ activeWatermark }}
            </span>
          </Transition>

          <!-- 居中聚拢超大粗体横向 5-Tab + 唯一滑动荧光笔指示条 -->
          <div
            ref="tabListRef"
            class="relative z-10 flex flex-wrap items-baseline justify-center gap-4 md:gap-6 lg:gap-7 xl:gap-11"
            role="tablist"
          >
            <button
              v-for="tab in EDITORIAL_HOME_TABS"
              :key="tab.id"
              :id="`editorial-tab-${tab.id}`"
              :ref="(el) => setTabButtonRef(tab.id, el)"
              type="button"
              role="tab"
              :aria-selected="activeEditorialTab === tab.id"
              :aria-controls="`editorial-tabpanel-${tab.id}`"
              :tabindex="activeEditorialTab === tab.id ? 0 : -1"
              class="editorial-tab-btn relative pb-2 px-1.5 rounded-xl font-display text-[1.65rem] lg:text-[2rem] xl:text-[2.25rem] font-bold leading-[1.18] tracking-[-0.015em] focus-ring"
              :class="
                activeEditorialTab === tab.id
                  ? 'text-[var(--text-main)] opacity-100'
                  : 'text-[var(--text-main)] opacity-65 hover:opacity-90'
              "
              @click="selectEditorialTab(tab.id)"
              @keydown="handleEditorialTabKeydown($event, tab.id)"
            >
              <span>{{ locale === 'en-US' ? tab.labelEn : tab.labelZh }}</span>
            </button>

            <span
              aria-hidden="true"
              data-testid="editorial-tab-indicator"
              class="pointer-events-none absolute bottom-0.5 left-0 h-[7px] rounded-sm bg-[var(--brand-soft)] border-b-2 border-[var(--brand-line)]"
              :class="tabIndicator.animated ? 'editorial-tab-highlighter' : ''"
              :style="tabIndicatorStyle"
            />
          </div>
        </div>

        <!-- 拖拽导入提示条（仅在文件拖入或 ?import=1 时显形） -->
        <div
          v-if="props.isDraggingFiles || props.highlightImport"
          class="mt-6 rounded-2xl border-2 border-dashed px-5 py-4 flex items-center gap-3.5 cursor-pointer transition-all"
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

        <!-- ==================== 5 大 Tab 内容区（方向感知轻滑淡入，快切可打断） ==================== -->
        <Transition :name="tabTransitionName" mode="out-in" @after-enter="handleTabAfterEnter">
          <!-- TAB 01 · 精选（5 张左右交替精装展示大卡片 01–05） -->
          <div
            v-if="activeEditorialTab === 'featured'"
            id="editorial-tabpanel-featured"
            key="featured"
            role="tabpanel"
            aria-labelledby="editorial-tab-featured"
            class="mt-8 space-y-6"
          >
          <!-- 卡 01：左画框（可真弹 12 键迷你钢琴 + 3 档音色性格）/ 右文案 -->
          <article
            class="roll-band relative w-full rounded-[24px] p-5 md:p-6 lg:p-7 xl:p-8 border overflow-hidden"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <div class="grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-8 xl:gap-10 items-center relative z-10">
              <!-- 左画框：迷你真钢 12 键 + 温润/均衡/明亮 -->
              <div
                class="md:col-span-6 rounded-[18px] p-5 border space-y-4"
                :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="inline-flex items-center gap-2 text-[14px] font-semibold text-[var(--text-body)] min-w-0">
                    <Volume2 class="w-4 h-4 text-[var(--brand-focus)] shrink-0" />
                    <span class="truncate">{{ locale === 'en-US' ? 'Tap keys · Live Grand' : '点击试弹 · 三力度真钢' }}</span>
                  </span>
                  <div class="inline-flex flex-nowrap rounded-full p-1 gap-1 shrink-0" :style="{ backgroundColor: 'var(--bg-card)' }">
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
                <div class="relative h-[136px] select-none">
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

              <!-- 右文案 -->
              <div class="md:col-span-6 space-y-4">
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
                  @click="router.push('/instrument')"
                >
                  <span>{{ locale === 'en-US' ? 'Open Acoustic Studio' : '打开乐器琴房' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>
            </div>
          </article>

          <!-- 卡 02：左文案 / 右画框（五线谱 ↔ 双手简谱无痛双切） -->
          <article
            class="roll-band relative w-full rounded-[24px] p-5 md:p-6 lg:p-7 xl:p-8 border overflow-hidden"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <div class="grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-8 xl:gap-10 items-center relative z-10">
              <div class="md:col-span-6 space-y-4">
                <div class="text-[13px] font-sans font-semibold tracking-[0.08em] text-[var(--brand-ink)]">
                  {{ locale === 'en-US' ? '02 · DUAL NOTATION' : '02 · 双谱视奏' }}
                </div>
                <h3 class="font-display text-[1.5rem] xl:text-[1.625rem] font-bold tracking-tight text-[var(--text-main)] leading-[1.3]">
                  {{ locale === 'en-US' ? 'Seamless Staff & Dual-Hand Jianpu' : '五线谱 ↔ 双手简谱无痛双切' }}
                </h3>
                <p class="font-sans font-normal text-[1rem] leading-[1.7] text-[var(--text-body)] max-w-[52ch]">
                  {{
                    locale === 'en-US'
                      ? 'Switch live between engraved MusicXML staff and aligned left/right numbered notation in Fixed-C or Movable-Do.'
                      : '同一个曲谱实时在 OSMD 五线谱与对齐双手简谱间切换，支持固定调与首调，跟谱光标同步高亮不错位。'
                  }}
                </p>
                <button
                  type="button"
                  class="inline-flex items-center gap-2 rounded-lg px-1 py-0.5 text-[1rem] font-sans font-semibold text-[var(--text-main)] hover:text-[var(--brand-focus)] transition-colors press-feedback focus-ring"
                  @click="router.push('/practice')"
                >
                  <span>{{ locale === 'en-US' ? 'Enter Sheet Music Stand' : '进入练琴大谱架' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>

              <!-- 右画框：微型五线谱 / 双手简谱实时切换卡 -->
              <div
                class="md:col-span-6 rounded-[18px] p-5 border space-y-4"
                :style="{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--paper-border)', color: '#1C1917' }"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-[13.5px] font-serif font-bold tracking-wide text-[#57534E]">
                    Für Elise · Op. WoO 59
                  </span>
                  <div class="inline-flex flex-nowrap rounded-full p-1 gap-1 bg-[#E7E0D3] shrink-0">
                    <button
                      type="button"
                      class="h-9 px-3 xl:px-4 rounded-full text-[13px] xl:text-[14px] font-semibold whitespace-nowrap shrink-0 transition-colors focus-ring"
                      :style="
                        previewNotationMode === 'staff'
                          ? { backgroundColor: '#1C1917', color: '#FAF7F1' }
                          : { color: '#57534E' }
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
                          : { color: '#57534E' }
                      "
                      @click="previewNotationMode = 'jianpu'"
                    >
                      {{ msg.practice.notationJianpu }}
                    </button>
                  </div>
                </div>

                <!-- 五线谱微缩预览 -->
                <div v-if="previewNotationMode === 'staff'" class="rounded-xl bg-[var(--paper-bg)] px-4 py-3 border border-[var(--paper-border)]">
                  <svg viewBox="0 0 280 96" class="w-full h-[108px]" fill="none">
                    <g stroke="#292524" stroke-opacity="0.34" stroke-width="0.95">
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
                    <line x1="12" y1="14" x2="12" y2="90" stroke="#1C1917" stroke-width="1.35" />
                    <line x1="138" y1="14" x2="138" y2="90" stroke="#1C1917" stroke-opacity="0.5" stroke-width="1" />
                    <line x1="270" y1="14" x2="270" y2="90" stroke="#1C1917" stroke-width="1.35" />
                    <text x="18" y="34" font-size="19" fill="#1C1917" font-family="serif">𝄞</text>
                    <text x="18" y="81" font-size="16" fill="#1C1917" font-family="serif">𝄢</text>
                    <g fill="#1C1917">
                      <ellipse cx="62" cy="18" rx="3.9" ry="2.8" />
                      <ellipse cx="82" cy="21" rx="3.9" ry="2.8" />
                      <ellipse cx="102" cy="18" rx="3.9" ry="2.8" />
                      <ellipse cx="122" cy="21" rx="3.9" ry="2.8" />
                      <ellipse cx="156" cy="18" rx="4.2" ry="3" fill="#EA580C" />
                      <ellipse cx="178" cy="28" rx="3.9" ry="2.8" />
                      <ellipse cx="200" cy="21" rx="3.9" ry="2.8" />
                      <ellipse cx="222" cy="25" rx="3.9" ry="2.8" />
                      <ellipse cx="246" cy="31" rx="3.9" ry="2.8" />
                    </g>
                    <path d="M65 18 V4 M85 21 V4 M105 18 V4 M125 21 V4 M65 4 H125" stroke="#1C1917" stroke-width="1.25" />
                    <path d="M159 18 V4 M181 28 V4 M203 21 V4 M225 25 V4 M159 4 H225" stroke="#1C1917" stroke-width="1.25" />
                    <g fill="#075985">
                      <ellipse cx="156" cy="76" rx="3.9" ry="2.8" />
                      <ellipse cx="182" cy="69" rx="3.9" ry="2.8" />
                      <ellipse cx="208" cy="62" rx="3.9" ry="2.8" />
                    </g>
                  </svg>
                </div>

                <!-- 双手简谱微缩预览 -->
                <div v-else class="rounded-xl bg-[var(--paper-bg)] px-4 py-3.5 border border-[var(--paper-border)] font-sans tabular-nums space-y-2.5">
                  <div class="flex items-center justify-between text-[13px] text-[#57534E] pb-1.5 border-b border-[#E5DCCB]">
                    <span>1 = C · 3/8</span>
                    <span class="text-[#C2410C] font-semibold">Fixed / Movable</span>
                  </div>
                  <div class="flex items-center gap-2.5 text-[15px]">
                    <span class="px-2 py-0.5 rounded bg-[#FFEDD5] text-[#9A3412] font-bold text-[13px]">R</span>
                    <span class="tracking-wide font-semibold text-[#1C1917]">
                      3̇ ♯2̇ | <span class="text-[#C2410C] underline decoration-2">3̇</span> ♯2̇ 3̇ 7 2̇ 1̇ | 6 -
                    </span>
                  </div>
                  <div class="flex items-center gap-2.5 text-[15px]">
                    <span class="px-2 py-0.5 rounded bg-[#E0F2FE] text-[#075985] font-bold text-[13px]">L</span>
                    <span class="tracking-wide text-[#3F3A36]">
                      0 · | 6̣ 3 6 · | 0 ·
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </article>

          <!-- 卡 03：左画框（3 张扇形错落叠放名画唱片封套）/ 右文案 -->
          <article
            class="roll-band relative w-full rounded-[24px] p-5 md:p-6 lg:p-7 xl:p-8 border overflow-hidden"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <div class="grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-8 xl:gap-10 items-center relative z-10">
              <!-- 3 张扇形错落名画唱片（宽屏画廊比例） -->
              <div
                class="md:col-span-6 rounded-[18px] px-5 py-7 border flex items-center justify-center"
                :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
              >
                <div class="relative flex items-center justify-center h-[230px] w-full">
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
                    @click="emit('select-score', score)"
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
                  @click="switchTabAndScrollTop('repertoire')"
                >
                  <span>{{ locale === 'en-US' ? 'Browse All 30 Scores' : '逛全部 30 首曲馆' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>
            </div>
          </article>

          <!-- 卡 04：左文案 / 右画框（无声盲测规则标牌 + 5 维得分条） -->
          <article
            class="roll-band relative w-full rounded-[24px] p-5 md:p-6 lg:p-7 xl:p-8 border overflow-hidden"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <div class="grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-8 xl:gap-10 items-center relative z-10">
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
                  @click="router.push({ path: '/practice', query: { mode: 'assessment' } })"
                >
                  <span>{{ locale === 'en-US' ? 'Start a Silent Blind Test' : '发起一次无声盲测' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>

              <div
                class="md:col-span-6 rounded-[18px] p-5 border space-y-4"
                :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
              >
                <div class="flex items-center justify-between gap-2">
                  <span
                    class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[14px] font-bold bg-[#FEF3C7] text-[#92400E] dark:bg-amber-500/20 dark:text-amber-300"
                  >
                    <Sparkles class="w-4 h-4" />
                    {{ locale === 'en-US' ? '100% Muted · Blind Keys' : '全程无声 · 盲测不提示' }}
                  </span>
                  <span class="text-[14px] font-sans tabular-nums font-semibold text-[var(--text-muted)]">
                    M61–83 · 75%
                  </span>
                </div>

                <div class="space-y-2.5">
                  <div
                    v-for="row in dimensionShowcaseRows"
                    :key="row.key"
                    class="flex items-center gap-3 text-[14px]"
                  >
                    <span class="w-28 shrink-0 font-semibold text-[var(--text-body)] truncate">
                      {{ row.label }}
                    </span>
                    <div
                      class="flex-1 h-2 rounded-full overflow-hidden"
                      :style="{ backgroundColor: 'var(--bg-card)' }"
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

          <!-- 卡 05：左画框（4 枚经典公版课程标签）/ 右文案 -->
          <article
            class="roll-band relative w-full rounded-[24px] p-5 md:p-6 lg:p-7 xl:p-8 border overflow-hidden"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <div class="grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-8 xl:gap-10 items-center relative z-10">
              <div class="md:col-span-6 grid grid-cols-2 gap-3.5">
                <button
                  v-for="course in classicCourseBadges"
                  :key="course.id"
                  type="button"
                  class="rounded-[16px] p-4 border text-left transition-all hover:-translate-y-0.5 press-feedback focus-ring"
                  :style="{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-card)',
                  }"
                  @click="emit('select-course', course.id)"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span
                      class="px-2.5 py-0.5 rounded-full text-[13px] font-serif font-bold"
                      :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                    >
                      {{ levelToRoman(course.difficultyLevel) }}
                    </span>
                    <span class="text-[13px] font-sans tabular-nums text-[var(--text-muted)]">
                      {{ course.totalLessons }} {{ msg.library.courseLessonCountSuffix }}
                    </span>
                  </div>
                  <div class="mt-3 font-display text-[15px] font-semibold text-[var(--text-main)] line-clamp-2 leading-snug">
                    {{ locale === 'en-US' ? course.titleEn : course.titleZh }}
                  </div>
                  <div class="mt-1.5 text-[13px] font-sans tabular-nums text-[var(--text-muted)]">
                    {{ course.coverCode }}
                  </div>
                </button>
              </div>

              <div class="md:col-span-6 space-y-4">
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
                  @click="switchTabAndScrollTop('courses')"
                >
                  <span>{{ locale === 'en-US' ? 'Explore All 6 Courses' : '浏览 6 门分级课程' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>
            </div>
          </article>
        </div>

        <!-- ==================== TAB 02 · 曲馆（居中 1120px 三列大画幅名画唱片网格） ==================== -->
        <div
          v-else-if="activeEditorialTab === 'repertoire'"
          id="editorial-tabpanel-repertoire"
          key="repertoire"
          role="tabpanel"
          aria-labelledby="editorial-tab-repertoire"
          class="mt-7 space-y-6"
        >
          <!-- 筛选行 + 搜索 + 导入 -->
          <div class="flex flex-wrap items-center justify-between gap-3.5">
            <div class="flex flex-wrap items-center gap-2">
              <button
                v-for="chip in filterChips"
                :key="`ed-${chip.id}`"
                type="button"
                class="h-10 px-4 rounded-full text-[14px] font-semibold inline-flex items-center gap-1.5 transition-all press-feedback focus-ring"
                :style="
                  activeFilter === chip.id
                    ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                    : {
                        backgroundColor: 'var(--bg-card)',
                        boxShadow: 'inset 0 0 0 1px var(--border-card)',
                        color: 'var(--text-body)',
                      }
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

            <div class="flex items-center gap-2.5 ml-auto">
              <div
                class="h-10 px-3.5 rounded-full border flex items-center gap-2 w-[230px] focus-within:ring-2 focus-within:ring-[var(--brand-focus)] transition-shadow"
                :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }"
              >
                <Search class="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <input
                  v-model="searchQuery"
                  type="search"
                  :aria-label="msg.library.searchAria"
                  :placeholder="locale === 'en-US' ? 'Search scores…' : '搜索曲目…'"
                  class="flex-1 min-w-0 bg-transparent text-[14px] text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none focus-visible:outline-none"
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
                class="h-10 px-4 rounded-full text-[14px] font-semibold inline-flex items-center gap-1.5 border press-feedback focus-ring"
                :style="{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-card)',
                  color: 'var(--text-main)',
                }"
                @click="emit('trigger-import')"
              >
                <Plus class="w-4 h-4 text-[var(--brand-focus)]" />
                <span>{{ msg.nav.studioImportShortcut }}</span>
              </button>
            </div>
          </div>

          <div
            v-if="filteredScores.length === 0"
            class="rounded-[22px] p-10 border text-center text-[14.5px] text-[var(--text-muted)]"
            :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }"
          >
            {{ msg.library.emptyFilterHint }}
          </div>

          <div v-else class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 lg:gap-5 xl:gap-6">
            <div
              v-for="item in filteredScores"
              :key="`ed-score-${item.id}`"
              class="group relative rounded-[22px] p-4 border transition-shadow hover:shadow-md"
              :style="{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-card)',
                boxShadow: 'var(--shadow-card)',
              }"
            >
              <button
                type="button"
                class="w-full rounded-[16px] text-left focus-ring press-feedback"
                @click="emit('select-score', item)"
              >
                <ScoreCoverArt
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
                <div class="mt-3.5 px-1 space-y-1.5">
                  <div class="font-display text-[17px] xl:text-[18px] font-semibold text-[var(--text-main)] line-clamp-2 leading-[1.35]">
                    {{ getDisplayTitle(item) }}
                  </div>
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[14px] font-sans text-[var(--text-muted)] truncate">
                      {{ getDisplayComposer(item) }}
                    </span>
                    <span class="text-[13px] font-medium font-sans text-[var(--text-muted)] tabular-nums shrink-0">
                      {{ item.measures }} {{ msg.library.barsUnit }} · {{ item.targetBpm }} BPM
                    </span>
                  </div>
                </div>
              </button>

              <button
                v-if="item.sourceKind === 'custom'"
                type="button"
                class="absolute top-6 right-6 w-9 h-9 min-w-[36px] min-h-[36px] rounded-full bg-black/55 backdrop-blur-sm text-white/90 hover:text-rose-300 flex items-center justify-center press-feedback focus-ring"
                :aria-label="msg.library.deleteCustomAria"
                @click.stop="emit('delete-custom', item.id)"
              >
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <!-- ==================== TAB 03 · 课程（细分割线分组 2 列网格） ==================== -->
        <div
          v-else-if="activeEditorialTab === 'courses'"
          id="editorial-tabpanel-courses"
          key="courses"
          role="tabpanel"
          aria-labelledby="editorial-tab-courses"
          class="mt-8 space-y-9"
        >
          <section
            v-for="tier in courseTierGroups"
            :key="`ed-tier-${tier.tierId}`"
            class="space-y-5"
          >
            <div class="flex items-baseline justify-between pb-3 border-b" :style="{ borderColor: 'var(--border-card)' }">
              <h3 class="font-display text-[1.25rem] font-bold tracking-tight text-[var(--text-main)]">
                {{ tier.label }}
              </h3>
              <span class="text-[14px] font-sans font-semibold text-[var(--text-muted)] tabular-nums">
                {{ String(tier.courses.length).padStart(2, '0') }}
              </span>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 xl:gap-6">
              <button
                v-for="course in tier.courses"
                :key="`ed-course-${course.id}`"
                type="button"
                class="group rounded-[22px] p-7 border text-left flex flex-col justify-between gap-5 transition-all hover:-translate-y-0.5 press-feedback focus-ring"
                :style="{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-card)',
                  boxShadow: 'var(--shadow-card)',
                }"
                @click="emit('select-course', course.id)"
              >
                <div class="space-y-3">
                  <div class="flex items-center justify-between gap-3">
                    <div class="inline-flex items-center gap-2.5">
                      <span
                        class="px-3 py-1 rounded-full text-[13.5px] font-serif font-bold tracking-widest"
                        :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                      >
                        {{ levelToRoman(course.difficultyLevel) }}
                      </span>
                      <span class="text-[13.5px] font-sans tabular-nums font-semibold text-[var(--text-muted)] uppercase">
                        {{ course.coverCode }}
                      </span>
                    </div>

                    <span
                      class="w-10 h-10 rounded-full border flex items-center justify-center text-[var(--text-muted)] group-hover:border-[var(--brand-line)] group-hover:text-[var(--brand-line)] transition-colors shrink-0"
                      :style="{ borderColor: 'var(--border-card)' }"
                    >
                      <ArrowUpRight class="w-[18px] h-[18px]" />
                    </span>
                  </div>

                  <h4 class="font-display text-[1.1875rem] xl:text-[1.25rem] font-bold text-[var(--text-main)] leading-snug">
                    {{ locale === 'en-US' ? course.titleEn : course.titleZh }}
                  </h4>
                  <p class="font-sans text-[14.5px] text-[var(--text-body)] line-clamp-2 leading-[1.68] max-w-[54ch]">
                    {{ locale === 'en-US' ? course.summaryEn : course.summaryZh }}
                  </p>
                </div>

                <div class="space-y-2.5 pt-3 border-t" :style="{ borderColor: 'var(--border-card)' }">
                  <div class="flex items-center justify-between text-[14px] font-semibold tabular-nums text-[var(--text-muted)]">
                    <span class="inline-flex items-center gap-1.5">
                      <BookOpen class="w-4 h-4 text-[var(--brand-line)]" />
                      {{ course.completedLessons }} / {{ course.totalLessons }} {{ msg.library.courseLessonCountSuffix }}
                    </span>
                    <span>{{ course.earnedStars }}★</span>
                  </div>
                  <div class="h-2 w-full rounded-full overflow-hidden" :style="{ backgroundColor: 'var(--bg-subtle)' }">
                    <div
                      class="h-full rounded-full transition-all duration-300"
                      :style="{
                        width: `${Math.round((course.completedLessons / Math.max(1, course.totalLessons)) * 100)}%`,
                        backgroundColor: 'var(--brand-line)',
                      }"
                    />
                  </div>
                </div>
              </button>
            </div>
          </section>
        </div>

        <!-- ==================== TAB 04 · 琴房（1120px 中轴精装声学预览卡） ==================== -->
        <div
          v-else-if="activeEditorialTab === 'studio'"
          id="editorial-tabpanel-studio"
          key="studio"
          role="tabpanel"
          aria-labelledby="editorial-tab-studio"
          class="mt-8"
        >
          <div
            class="rounded-[24px] p-8 xl:p-9 border space-y-7"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <!-- 顶状态行 + M1–M4 记忆槽 -->
            <div class="flex flex-wrap items-center justify-between gap-4 pb-5 border-b" :style="{ borderColor: 'var(--border-card)' }">
              <div class="space-y-1">
                <div class="inline-flex items-center gap-2 font-display text-[20px] font-bold text-[var(--text-main)]">
                  <AudioWaveform class="w-5 h-5 text-[var(--brand-line)]" />
                  <span>{{ msg.instrument.pageTitle }}</span>
                </div>
                <div class="text-[14px] text-[var(--text-muted)]">
                  {{
                    instrumentStore.hdLayersReady
                      ? msg.instrument.statusReady3Layer
                      : msg.instrument.statusReady
                  }}
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <button
                  v-for="preset in instrumentStore.presets"
                  :key="`ed-preset-${preset.id}`"
                  type="button"
                  class="h-10 px-4 rounded-full text-[14px] font-semibold transition-colors press-feedback focus-ring"
                  :style="
                    instrumentStore.activePresetId === preset.id
                      ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                      : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }
                  "
                  @click="applyStudioPreset(preset.id)"
                >
                  {{ preset.id }} · {{ locale === 'en-US' ? preset.nameEn : preset.nameZh }}
                </button>
              </div>
            </div>

            <!-- 6 大音色网格 -->
            <div class="space-y-3">
              <div class="text-[15.5px] font-bold text-[var(--text-main)]">
                {{ msg.instrument.timbreGridTitle }}
              </div>
              <div class="grid grid-cols-3 gap-3.5">
                <button
                  v-for="entry in INSTRUMENT_CATALOG"
                  :key="`ed-inst-${entry.id}`"
                  type="button"
                  class="rounded-[16px] px-5 py-4 border text-left transition-all press-feedback focus-ring"
                  :style="
                    instrumentStore.routing.primaryInstrument === entry.id
                      ? {
                          backgroundColor: 'var(--brand-soft)',
                          borderColor: 'var(--brand-primary)',
                          color: 'var(--brand-ink)',
                        }
                      : {
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-card)',
                          color: 'var(--text-main)',
                        }
                  "
                  @click="selectStudioVoice(entry.id)"
                >
                  <div class="text-[16px] font-bold">
                    {{ msg.instrument.timbreNames[entry.id] }}
                  </div>
                  <div class="text-[13.5px] opacity-80 mt-1 truncate">
                    {{ msg.instrument.timbreSubtitles[entry.id] }}
                  </div>
                </button>
              </div>
            </div>

            <!-- 混响 5 档 + 3 档性格 -->
            <div class="grid grid-cols-12 gap-6 items-center">
              <div class="col-span-7 space-y-3">
                <div class="text-[15.5px] font-bold text-[var(--text-main)] flex items-center gap-2">
                  <Sliders class="w-4 h-4 text-[var(--brand-focus)]" />
                  {{ msg.instrument.reverbTitle }}
                </div>
                <div class="flex flex-wrap gap-2">
                  <button
                    v-for="rev in REVERB_PRESETS"
                    :key="`ed-rev-${rev.id}`"
                    type="button"
                    class="h-10 px-4 rounded-full text-[14px] font-semibold whitespace-nowrap shrink-0 transition-colors press-feedback focus-ring"
                    :style="
                      instrumentStore.reverbPreset === rev.id
                        ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                        : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }
                    "
                    @click="selectStudioReverb(rev.id)"
                  >
                    {{ msg.instrument.reverbPresets[rev.id] }}
                  </button>
                </div>
              </div>

              <div class="col-span-5 space-y-3">
                <div class="text-[15.5px] font-bold text-[var(--text-main)]">
                  {{ msg.instrument.toneProfileTitle }}
                </div>
                <div class="flex flex-wrap gap-2">
                  <button
                    v-for="opt in toneProfileOptions"
                    :key="`ed-tone-${opt.value}`"
                    type="button"
                    class="flex-1 h-10 px-4 rounded-full text-[14px] font-semibold whitespace-nowrap shrink-0 transition-colors press-feedback focus-ring"
                    :style="
                      instrumentStore.toneProfile === opt.value
                        ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                        : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }
                    "
                    @click="selectFeaturedToneProfile(opt.value)"
                  >
                    {{ opt.label }}
                  </button>
                </div>
              </div>
            </div>

            <!-- 一行可弹 17 键实时试音键盘（168px 桌面级键高） -->
            <div
              class="rounded-[18px] p-4 border"
              :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
            >
              <div class="relative h-[168px] select-none">
                <div class="grid grid-cols-10 gap-[3px] h-full">
                  <button
                    v-for="wk in STUDIO_WHITE_KEYS_17"
                    :key="`swk-${wk.midi}`"
                    type="button"
                    :aria-label="wk.label"
                    class="relative rounded-b-[10px] rounded-t-[4px] border border-black/15 flex items-end justify-center pb-2.5 text-[13px] font-sans tabular-nums font-medium transition-transform focus-ring"
                    :style="
                      activeMiniKeys.has(wk.midi)
                        ? { backgroundColor: '#FFEDD5', color: '#9A3412', transform: 'translateY(2px)' }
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
                  v-for="bk in STUDIO_BLACK_KEYS_17"
                  :key="`sbk-${bk.midi}`"
                  type="button"
                  class="absolute top-0 h-[60%] w-[7%] rounded-b-[7px] border border-black/45 transition-transform focus-ring z-10"
                  :style="{
                    left: `${((bk.whiteIndex + 1) / 10) * 100 - 3.5}%`,
                    background: activeMiniKeys.has(bk.midi)
                      ? 'var(--brand-primary)'
                      : 'linear-gradient(180deg, #2E2B28 0%, #141210 100%)',
                    transform: activeMiniKeys.has(bk.midi) ? 'translateY(2px)' : 'none',
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22), 0 5px 10px rgba(0,0,0,0.34)',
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

            <div class="pt-1 flex justify-end">
              <button
                type="button"
                class="btn-brand-glow h-12 px-6 rounded-full text-[15px] font-bold inline-flex items-center gap-2 focus-ring"
                @click="router.push('/instrument')"
              >
                <span>{{ locale === 'en-US' ? 'Open Full Dual-Track Studio' : '进入完整双轨录音琴房' }}</span>
                <ArrowRight class="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <!-- ==================== TAB 05 · 档案（个人练琴手账） ==================== -->
        <div
          v-else-if="activeEditorialTab === 'archive'"
          id="editorial-tabpanel-archive"
          key="archive"
          role="tabpanel"
          aria-labelledby="editorial-tab-archive"
          class="mt-8 space-y-6"
        >
          <div
            class="rounded-[24px] p-8 xl:p-9 border space-y-6"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }"
          >
            <div class="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div class="text-[13px] font-sans font-semibold tracking-[0.08em] text-[var(--brand-ink)]">
                  {{ locale === 'en-US' ? 'PRACTICE JOURNAL' : '练琴手账' }}
                </div>
                <h3 class="font-display text-[1.625rem] font-bold tracking-tight text-[var(--text-main)] mt-1">
                  {{ libraryStore.displayUserName }}
                </h3>
              </div>

              <div class="flex items-center gap-3">
                <button
                  type="button"
                  class="h-10 px-5 rounded-full text-[15px] font-semibold border press-feedback focus-ring"
                  :style="{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-main)',
                  }"
                  @click="router.push('/settings')"
                >
                  {{ locale === 'en-US' ? 'Preferences' : '打开偏好设置' }}
                </button>
                <button
                  type="button"
                  class="btn-brand-glow h-10 px-5 rounded-full text-[15px] font-semibold inline-flex items-center gap-2 focus-ring"
                  @click="router.push('/archive')"
                >
                  <span>{{ locale === 'en-US' ? 'Full 5D Radar & Takes' : '完整雷达图与演奏档案' }}</span>
                  <ArrowRight class="w-4 h-4" />
                </button>
              </div>
            </div>

            <!-- 5 枚圆角胶囊标签 -->
            <div class="flex flex-wrap gap-2.5">
              <span
                class="inline-flex items-center gap-2 h-9 px-4 rounded-full text-[14px] font-semibold tabular-nums"
                :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
              >
                <Flame class="w-4 h-4 text-[var(--brand-focus)]" />
                <template v-if="libraryStore.consecutiveDays > 0">
                  {{ msg.dashboard.streakLabel }} {{ libraryStore.consecutiveDays }} {{ msg.common.dayUnit }}
                </template>
                <template v-else>
                  {{ msg.dashboard.streakZeroHint }}
                </template>
              </span>
              <span
                class="inline-flex items-center gap-2 h-9 px-4 rounded-full text-[14px] font-semibold tabular-nums"
                :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
              >
                {{ msg.dashboard.dailyGoalLabel }} {{ todayMinutes }} / {{ libraryStore.settings.dailyGoalMinutes }} {{ msg.common.minShort }}
              </span>
              <span
                class="inline-flex items-center gap-2 h-9 px-4 rounded-full text-[14px] font-semibold tabular-nums"
                :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
              >
                {{ msg.dashboard.totalMinutesLabel }} {{ libraryStore.totalPracticeMinutes }} {{ msg.common.minUnit }}
              </span>
              <span
                data-testid="editorial-archive-best-chip"
                class="inline-flex items-center gap-2 h-9 px-4 rounded-full text-[14px] font-semibold tabular-nums"
                :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
              >
                <Star class="w-4 h-4 text-[var(--brand-focus)]" />
                {{ locale === 'en-US' ? 'Best ' : '最高 ' }}{{ bestAssessmentScore !== null ? `${bestAssessmentScore} ${msg.common.scoreUnit}` : msg.dashboard.latestEmptyLabel }}
              </span>
              <span
                class="inline-flex items-center gap-2 h-9 px-4 rounded-full text-[14px] font-semibold tabular-nums"
                :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
              >
                {{ locale === 'en-US' ? 'Pieces Practiced' : '已练曲目' }} {{ practicedScoreCount }} {{ msg.library.matchedCountSuffix }}
              </span>
            </div>

            <!-- 无真实测评记录时展示柔和空态引导容器 -->
            <div
              v-if="!libraryStore.latestReport"
              data-testid="editorial-archive-radar-empty"
              class="rounded-2xl border border-dashed px-6 py-6 flex flex-wrap items-center justify-between gap-4"
              :style="{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-subtle)',
              }"
            >
              <div class="flex items-center gap-3.5 min-w-0">
                <span
                  class="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                  :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                >
                  <Target class="w-5 h-5" />
                </span>
                <div class="min-w-0">
                  <div class="text-[15px] font-bold text-[var(--text-main)]">
                    {{ msg.dashboard.radarTitle }}
                  </div>
                  <p class="text-[14px] text-[var(--text-body)] mt-0.5">
                    {{ msg.dashboard.radarEmptyDesc }}
                  </p>
                </div>
              </div>
              <button
                type="button"
                class="h-10 px-4 rounded-xl text-[14px] font-semibold inline-flex items-center gap-1.5 shrink-0 press-feedback focus-ring"
                :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                @click="router.push({ path: '/practice', query: { mode: 'assessment' } })"
              >
                <Target class="w-4 h-4" />
                <span>{{ msg.dashboard.radarEmptyActionBtn }}</span>
              </button>
            </div>

            <!-- 近期测评细分割线记录 -->
            <div class="pt-4 border-t space-y-2" :style="{ borderColor: 'var(--border-card)' }">
              <div class="text-[16px] font-bold text-[var(--text-main)] pb-1">
                {{ msg.dashboard.recentReportsTitle }}
              </div>

              <div v-if="recentArchiveReports.length === 0" class="py-8 text-center text-[14px] text-[var(--text-muted)]">
                {{ msg.dashboard.noReportsHint }}
              </div>

              <button
                v-for="(rep, rIdx) in recentArchiveReports"
                :key="rep.id"
                type="button"
                class="w-full py-4 px-1 rounded-xl border-b last:border-b-0 flex items-center justify-between gap-4 text-left hover:opacity-80 transition-opacity focus-ring"
                :style="{ borderColor: 'var(--border-card)' }"
                @click="router.push({ path: '/practice', query: { scoreId: rep.scoreId } })"
              >
                <div class="flex items-center gap-5 min-w-0">
                  <span class="editorial-outline-mark font-sans text-[30px] font-bold tabular-nums leading-none shrink-0">
                    {{ String(rIdx + 1).padStart(2, '0') }}
                  </span>
                  <div class="min-w-0">
                    <div class="font-display text-[16px] font-semibold text-[var(--text-main)] truncate">
                      {{ libraryStore.resolveLocalizedScoreTitle(rep.scoreId, rep.scoreTitle, locale) }}
                    </div>
                    <div class="text-[14px] font-sans text-[var(--text-muted)] tabular-nums mt-0.5">
                      {{ formatReportDate(rep.createdAt) }} · {{ rep.detectedBpm }} BPM
                    </div>
                  </div>
                </div>

                <div class="flex items-center gap-4 shrink-0 tabular-nums">
                  <span class="text-[15px] font-semibold text-[var(--brand-focus)]">
                    {{ rep.overallScore }} {{ msg.common.scoreUnit }}
                  </span>
                  <span class="text-[14px] font-semibold text-[var(--text-muted)]">
                    {{ rep.stars }}★
                  </span>
                  <ArrowRight class="w-4 h-4 text-[var(--text-muted)]" />
                </div>
              </button>
            </div>
          </div>
        </div>
        </Transition>
      </section>

      <!-- ⑤ 底部极简快捷目录（工作室导航索引）+ 极简页脚 -->
      <footer class="mt-16 pt-9 border-t" :style="{ borderColor: 'var(--border-card)' }">
        <div class="text-[14px] font-sans font-semibold tracking-[0.14em] text-[var(--text-muted)] mb-4">
          {{ locale === 'en-US' ? 'STUDIO DIRECTORY' : '工作室快捷目录' }}
        </div>

        <div class="divide-y border-y" :style="{ borderColor: 'var(--border-card)' }">
          <div
            v-for="item in EDITORIAL_DIRECTORY_LINKS"
            :key="`dir-${item.num}`"
            class="transition-colors"
            :style="{ borderColor: 'var(--border-card)' }"
          >
            <button
              type="button"
              class="w-full py-5 px-1 rounded-xl flex items-center justify-between gap-4 text-left group focus-ring"
              @click="item.num === '04' ? (showCreditsDrawer = !showCreditsDrawer) : router.push(item.path)"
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
                @click="router.push('/settings')"
              >
                <span>{{ locale === 'en-US' ? 'Open Profile, Backup & Settings →' : '前往偏好设置与本地离线备份 →' }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="relative mt-9 pt-4 flex items-end justify-between gap-4 overflow-hidden">
          <div class="text-[14px] font-sans text-[var(--text-muted)]">
            © 2026 Orange Music · Open-Source Piano Studio
          </div>
          <span
            aria-hidden="true"
            class="editorial-outline-mark font-sans pointer-events-none select-none text-[62px] font-bold tracking-tighter leading-none -mb-2"
          >
            orange
          </span>
        </div>
      </footer>
    </div>
  </div>
</template>

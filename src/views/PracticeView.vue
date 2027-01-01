<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import {
  Play,
  Pause,
  RotateCcw,
  SlidersHorizontal,
  Maximize2,
  Minimize2,
  Flag,
  HelpCircle,
  Volume2,
  VolumeX,
  ChevronDown,
  Music2,
  Check,
  PlayCircle,
  CheckCircle2,
  AudioWaveform,
  ArrowLeft,
  ArrowRight,
  Eye,
  Keyboard,
  AlertTriangle,
} from 'lucide-vue-next';
import ScoreViewer from '../components/ScoreViewer.vue';
import JianpuScoreViewer from '../components/JianpuScoreViewer.vue';
import WaterfallScoreViewer from '../components/WaterfallScoreViewer.vue';
import PianoKeyboard from '../components/PianoKeyboard.vue';
import VisualMetronome from '../components/VisualMetronome.vue';
const AssessmentModal = defineAsyncComponent(() => import('../components/AssessmentModal.vue'));
import PracticeGuideTip from '../components/PracticeGuideTip.vue';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import BottomSheet from '../components/ui/BottomSheet.vue';
import ToggleSwitch from '../components/ui/ToggleSwitch.vue';
import { useSessionStore } from '../stores/session';
import { useLibraryStore } from '../stores/library';
import { useDeviceStore, engineRuntime } from '../stores/device';
import { useInstrumentStore } from '../stores/instrument';
import { useUiStore, type JianpuKeyMode, type ScoreNotationMode } from '../stores/ui';
import { APP_CONFIG } from '../config/app';
import { formatActiveStudioSummary, useLocale, useMessages } from '../i18n';
import type { MemoryPresetId } from '../config/audio';
import { COURSES_CATALOG } from '../data/courses';
import type { ScoreSectionBookmark } from '../data/score-catalog';
import { levelToRoman } from '../engine/score/cover-generator';
import {
  computeAdaptiveKeyRange,
  type PianoRangeMode,
} from '../engine/score/piano-geometry';
import type { MockPerformanceProfile, PlayMode, WeakMeasureZone } from '../engine/types';

const route = useRoute();
const router = useRouter();
const sessionStore = useSessionStore();
const libraryStore = useLibraryStore();
const deviceStore = useDeviceStore();
const instrumentStore = useInstrumentStore();
const uiStore = useUiStore();
const msg = useMessages();
const { locale } = useLocale();

const PRACTICE_GUIDE_KEY = `${APP_CONFIG.storageKeyPrefix}practice_guide_v1`;
const STAND_GUIDE_KEY = `${APP_CONFIG.storageKeyPrefix}stand_guide_v1`;

const scoreViewerRef = ref<InstanceType<typeof ScoreViewer> | null>(null);
const jianpuViewerRef = ref<InstanceType<typeof JianpuScoreViewer> | null>(null);
const waterfallViewerRef = ref<InstanceType<typeof WaterfallScoreViewer> | null>(null);
const showParamsSheet = ref(false);
const showScorePickerSheet = ref(false);
const showQuickGuide = ref(false);
const scoreZoom = ref(1.0);
const expandedRangeMode = ref<PianoRangeMode>(
  uiStore.isCompactStandViewport || uiStore.isCoarseTouchDevice ? '37' : 'adaptive'
);
const desktopRangeMode = ref<PianoRangeMode>(
  uiStore.isCoarseTouchDevice ? '37' : 'adaptive'
);
const userToggledDesktopRange = ref(false);
const tabletRangeMode = ref<PianoRangeMode>('37');
const keyboardViewport = ref({ startRatio: 0, endRatio: 1 });
const paramsSectionFilter = ref<'all' | 'tempo' | 'display' | 'studio'>('all');

const paramsSectionTabs = computed(() => [
  { id: 'all' as const, label: locale.value === 'en-US' ? 'All' : '全部' },
  { id: 'tempo' as const, label: locale.value === 'en-US' ? 'Tempo & Loop' : '控速与选段' },
  { id: 'display' as const, label: locale.value === 'en-US' ? 'Display' : '谱面显示' },
  { id: 'studio' as const, label: locale.value === 'en-US' ? 'Audio & MIDI' : '音色与外设' },
]);

const subtleActionBtnStyle = {
  backgroundColor: 'var(--bg-elevated)',
  border: '1px solid var(--border-card)',
  color: 'var(--text-main)',
} as const;

function handleKeyboardViewportChange(payload: { startRatio: number; endRatio: number }): void {
  if (activeKeyboardRange.value === '88' || uiStore.hideVirtualKeyboard) {
    keyboardViewport.value = { startRatio: 0, endRatio: 1 };
    return;
  }
  keyboardViewport.value = payload;
}
const idlePromptActive = ref(false);
const assessConfirmVisible = ref(false);
const pendingModeSwitch = ref<PlayMode | null>(null);
const pendingLeavePath = ref<string | null>(null);
let bypassAssessmentRouteGuard = false;
let shortcutSubCleanup: (() => void) | null = null;
let idleTimer: number | null = null;
let idleBusUnsub: (() => void) | null = null;

const canScheduleIdleHint = computed(
  () =>
    sessionStore.mode === 'practice' &&
    uiStore.idleHintEnabled &&
    sessionStore.isSessionActive &&
    !sessionStore.isPaused &&
    !sessionStore.practiceCompleted &&
    !deviceStore.mockPlaying &&
    sessionStore.expectedNextNotes.length > 0
);

const idleHintHeaderText = computed(() => {
  if (!idlePromptActive.value || !canScheduleIdleHint.value) return '';
  const uniquePitches = Array.from(
    new Set(sessionStore.expectedNextNotes.map((n) => n.pitchName))
  );
  if (uniquePitches.length === 0) return '';
  return `${msg.practice.idleHintPrefix}${uniquePitches.join(' · ')}`;
});

function clearIdleTimer(): void {
  if (idleTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(idleTimer);
    idleTimer = null;
  }
  idlePromptActive.value = false;
}

function resetIdleTimer(): void {
  clearIdleTimer();
  if (!canScheduleIdleHint.value || typeof window === 'undefined') return;
  idleTimer = window.setTimeout(() => {
    idleTimer = null;
    if (canScheduleIdleHint.value) {
      idlePromptActive.value = true;
    }
  }, 2000);
}

const isExpanded = computed(
  () => uiStore.musicStandExpanded || uiStore.isCompactLandscape
);

const activeKeyboardRange = computed<PianoRangeMode>(() => {
  // 瀑布流视图严守 1:1 琴键轨道对齐（网页/大谱架锁定 88 键全景，手机竖屏维持 37 键局部视窗）
  if (uiStore.scoreNotationMode === 'waterfall') {
    return uiStore.isWebStudioLayout || isExpanded.value ? '88' : '37';
  }
  if (isExpanded.value) return expandedRangeMode.value;
  if (uiStore.isDesktopLayout) return desktopRangeMode.value;
  if (uiStore.isTabletLayout) return tabletRangeMode.value;
  return '37';
});

const adaptiveKeyBounds = computed(() =>
  computeAdaptiveKeyRange(
    sessionStore.parsedScore?.notes ?? [],
    sessionStore.practiceCompleted ? [] : sessionStore.expectedNextNotes,
    37,
    49
  )
);

const allowKeyboardRangeToggle = computed(
  () => uiStore.isWebStudioLayout && uiStore.scoreNotationMode !== 'waterfall'
);

function handleKeyboardRangeToggle(nextMode: 'adaptive' | '88'): void {
  if (isExpanded.value) {
    expandedRangeMode.value = nextMode;
    return;
  }
  if (uiStore.isDesktopLayout) {
    userToggledDesktopRange.value = true;
    desktopRangeMode.value = nextMode;
    return;
  }
  if (uiStore.isTabletLayout) {
    tabletRangeMode.value = nextMode;
  }
}

const keyboardRangeModel = computed<PianoRangeMode>({
  get: () => {
    if (isExpanded.value) return expandedRangeMode.value;
    if (uiStore.isDesktopLayout) return desktopRangeMode.value;
    return tabletRangeMode.value;
  },
  set: (val) => {
    if (isExpanded.value) {
      expandedRangeMode.value = val;
    } else if (uiStore.isDesktopLayout) {
      userToggledDesktopRange.value = true;
      desktopRangeMode.value = val;
    } else {
      tabletRangeMode.value = val;
    }
  },
});

watch(
  () => uiStore.isCoarseTouchDevice,
  (isTouch) => {
    if (!userToggledDesktopRange.value) {
      desktopRangeMode.value = isTouch ? '37' : 'adaptive';
    }
  }
);

const modeOptions = computed(() => [
  { value: 'practice', label: msg.modes.practice, activeAccent: 'brand' as const },
  { value: 'assessment', label: msg.modes.assessment, activeAccent: 'amber' as const },
]);

const toolbarModeOptions = computed(() => [
  { value: 'practice', label: msg.modes.practiceToolbar, activeAccent: 'brand' as const },
  { value: 'assessment', label: msg.modes.assessmentToolbar, activeAccent: 'amber' as const },
]);

const compactModeOptions = computed(() => [
  { value: 'practice', label: msg.modes.practiceShort, activeAccent: 'brand' as const },
  { value: 'assessment', label: msg.modes.assessmentShort, activeAccent: 'amber' as const },
]);

const standKeyboardRangeOptions = computed(() =>
  uiStore.isCoarseTouchDevice || uiStore.isTabletLayout
    ? [
        { value: '37', label: msg.practice.range37Smart },
        { value: '88', label: msg.practice.range88Full },
      ]
    : [
        { value: 'adaptive', label: msg.practice.rangeAdaptiveSmart },
        { value: '88', label: msg.practice.range88Full },
      ]
);

const advanceOptions = computed(() => [
  { value: 'wait', label: msg.practice.advanceWait },
  { value: 'tempo', label: msg.practice.advanceTempo },
]);

const handOptions = computed(() => [
  { value: 'both', label: msg.practice.handBoth },
  { value: 'right', label: msg.practice.handRight },
  { value: 'left', label: msg.practice.handLeft },
]);

const mockProfileOptions = computed(() => [
  { value: 'accurate', label: msg.practice.mockProfileAccurate },
  { value: 'flawed', label: msg.practice.mockProfileFlawed },
  { value: 'slow', label: msg.practice.mockProfileSlow },
]);

const notationOptions = computed(() => [
  { value: 'staff', label: msg.practice.notationStaff },
  { value: 'jianpu', label: msg.practice.notationJianpu },
  { value: 'waterfall', label: msg.practice.notationWaterfall },
]);

const jianpuKeyOptions = computed(() => [
  { value: 'fixed', label: msg.practice.jianpuKeyFixed },
  { value: 'movable', label: msg.practice.jianpuKeyMovable },
]);

const isPercussionGuarded = computed(() => {
  const r = instrumentStore.routing;
  return (
    r.primaryInstrument === 'percussion' ||
    (r.layerEnabled && r.layerInstrument === 'percussion') ||
    (r.splitEnabled && r.leftInstrument === 'percussion')
  );
});

function syncPracticePercussionGuard(): void {
  engineRuntime.instrument.setForceGrandPianoOnly(isPercussionGuarded.value);
}

const currentBeat = computed(() => {
  const f = sessionStore.follower;
  if (!f) return 0;
  const steps = f.getFilteredSteps();
  const idx = sessionStore.currentStepIndex;
  if (idx >= steps.length) {
    return steps[steps.length - 1]?.beatStart ?? 0;
  }
  return steps[idx]?.beatStart ?? 0;
});

const scorePickerItems = computed(() => {
  const fromMain = libraryStore.allScores.map((s) => ({
    id: s.id,
    label: locale.value === 'en-US' ? s.titleEn || s.title : s.title,
    sub:
      locale.value === 'en-US'
        ? `${s.composerEn || s.composer}${s.measures ? ` · ${s.measures} bars` : ''}`
        : `${s.composer}${s.measures ? ` · ${s.measures} 小节` : ''}`,
    tag: locale.value === 'en-US' ? s.difficultyLabelEn || s.difficultyLabel : s.difficultyLabel,
    curriculumId: undefined as string | undefined,
  }));
  const fromCurr = libraryStore.curriculumLevels.map((c) => ({
    id: c.id,
    label: locale.value === 'en-US' ? c.titleEn || c.title : c.title,
    sub: `${locale.value === 'en-US' ? c.focusSkillEn : c.focusSkill} · ${c.targetBpm} BPM`,
    tag: `Lv.${c.levelNumber}`,
    curriculumId: c.id,
  }));
  const fromCourseAssets = COURSES_CATALOG.flatMap((course) =>
    course.lessons
      .filter((l) => Boolean(l.mxlUrl))
      .map((l) => ({
        id: l.scoreId,
        label: locale.value === 'en-US' ? l.titleEn : l.titleZh,
        sub: locale.value === 'en-US' ? l.focusSkillEn : l.focusSkillZh,
        tag: levelToRoman(l.difficultyLevel),
        curriculumId: l.id,
      }))
  );
  return [...fromMain, ...fromCourseAssets, ...fromCurr];
});

const activeCatalogSections = computed<ScoreSectionBookmark[]>(() => {
  const entry = libraryStore.findScoreEntry(sessionStore.activeScoreId);
  return entry?.sections ?? [];
});

const speedPresets = [0.5, 0.7, 0.85, 1.0] as const;

function isSpeedRatioActive(ratio: number): boolean {
  const target = sessionStore.parsedScore?.targetBpm;
  if (!target) return false;
  const expectedBpm = Math.max(40, Math.min(180, Math.round(target * ratio)));
  return Math.abs(sessionStore.practiceBpm - expectedBpm) <= 1;
}

const currentSpeedRatioPercent = computed<number | null>(() => {
  const target = sessionStore.parsedScore?.targetBpm;
  if (!target || target <= 0) return null;
  return Math.max(25, Math.min(250, Math.round((sessionStore.practiceBpm / target) * 100)));
});

const isCustomSpeedOutsideToolbarPresets = computed(() => {
  if ([0.7, 0.85, 1.0].some((r) => isSpeedRatioActive(r))) return false;
  return currentSpeedRatioPercent.value !== null;
});

const activeScoreTitle = computed(() => {
  return (
    scorePickerItems.value.find((i) => i.id === sessionStore.activeScoreId)?.label ||
    sessionStore.parsedScore?.title ||
    msg.practice.pickScoreFallback
  );
});

async function selectScoreFromPicker(id: string, curriculumId?: string): Promise<void> {
  libraryStore.selectedScoreId = id;
  showScorePickerSheet.value = false;
  const ok = await sessionStore.loadScore(id, curriculumId);
  uiStore.showToast(
    ok ? `${msg.practice.switchedScoreToast}: ${activeScoreTitle.value}` : msg.practice.scoreLoadFailedLabel,
    ok ? 'info' : 'error',
    1600
  );
}

function handleSelectSection(section: ScoreSectionBookmark): void {
  sessionStore.selectSectionBookmark(section);
  showParamsSheet.value = false;
}

function handleDrillWeakZone(zone: WeakMeasureZone): void {
  sessionStore.startWeakZoneDrill(zone);
  uiStore.showToast(`${msg.practice.weakZoneToastPrefix}${zone.startMeasure}-M${zone.endMeasure}`, 'info', 2200);
}

function handleStartOrResume(): void {
  engineRuntime.instrument.unlockSync();
  engineRuntime.metronome.unlockSync();
  if (sessionStore.isSessionActive) {
    sessionStore.togglePause();
  } else {
    sessionStore.startSession({ withMockAutoPlay: false });
  }
}

function handleMockDemoAction(): void {
  engineRuntime.instrument.unlockSync();
  engineRuntime.metronome.unlockSync();
  if (deviceStore.mockPlaying) {
    deviceStore.stopMockPlayback();
    return;
  }
  if (!deviceStore.mockBleConnected) {
    deviceStore.toggleMockBle(true, true);
    uiStore.showToast(msg.practice.mockStartedToast, 'success', 2000);
  }
  sessionStore.startSession({ withMockAutoPlay: true });
}

function handleHearExpectedNote(): void {
  engineRuntime.instrument.unlockSync();
  sessionStore.playPracticeDemoNote();
}

function switchToAssessmentFromCompletion(): void {
  sessionStore.setMode('assessment');
  sessionStore.startSession({ withMockAutoPlay: false });
}

function readGuideSeen(key: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === 'seen';
  } catch {
    return false;
  }
}

function markGuideSeen(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, 'seen');
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function toggleQuickGuide(): void {
  showQuickGuide.value = !showQuickGuide.value;
  if (!showQuickGuide.value) {
    markGuideSeen(PRACTICE_GUIDE_KEY);
    if (isExpanded.value) {
      markGuideSeen(STAND_GUIDE_KEY);
    }
  }
}

function dismissQuickGuide(): void {
  showQuickGuide.value = false;
  markGuideSeen(PRACTICE_GUIDE_KEY);
  if (isExpanded.value) {
    markGuideSeen(STAND_GUIDE_KEY);
  }
}

function openParamsFromGuide(): void {
  dismissQuickGuide();
  showParamsSheet.value = true;
}

const activeStudioSummary = computed(() =>
  formatActiveStudioSummary(
    instrumentStore.routing,
    instrumentStore.reverbPreset,
    instrumentStore.reverbWet,
    msg
  )
);

const desktopStudioSummary = computed(() => {
  const primary = msg.instrument.timbreNames[instrumentStore.routing.primaryInstrument];
  const space = msg.instrument.reverbPresets[instrumentStore.reverbPreset];
  return `${primary} · ${space}`;
});

const studioSampleBadgeText = computed(() => {
  if (instrumentStore.sampleStatus === 'ready') {
    if (instrumentStore.routing.primaryInstrument === 'grand_piano') {
      return instrumentStore.hdLayersReady
        ? msg.instrument.statusReady3Layer
        : `${msg.instrument.statusEnhancingPrefix} ${instrumentStore.hdProgress}%`;
    }
    return msg.instrument.statusReady;
  }
  if (instrumentStore.sampleStatus === 'loading') {
    return `${msg.instrument.statusLoading} ${instrumentStore.sampleProgress}%`;
  }
  if (instrumentStore.sampleStatus === 'fallback') return msg.instrument.statusFallback;
  return msg.instrument.statusIdle;
});

function handleQuickPresetInPractice(id: MemoryPresetId): void {
  engineRuntime.instrument.unlockSync();
  const isAssess = sessionStore.mode === 'assessment';
  instrumentStore.applyPreset(id, !isAssess);
  syncPracticePercussionGuard();
  uiStore.showToast(
    isAssess
      ? `${msg.practice.presetSwitchedSilentToast} (${id})`
      : `${msg.practice.presetSwitchedToast} ${id}`,
    'info',
    1600
  );
}

function goTuneInInstrumentStudio(): void {
  showParamsSheet.value = false;
  uiStore.setMusicStandExpanded(false);
  void router.push('/instrument');
}

function reopenQuickGuide(): void {
  showParamsSheet.value = false;
  showQuickGuide.value = true;
}

watch(
  () => sessionStore.emptyAssessmentRejectedSeq,
  (seq) => {
    if (seq > 0) {
      uiStore.showToast(msg.practice.emptyAssessmentIgnoredToast, 'warning', 2400);
    }
  }
);

async function applyRouteParams(): Promise<void> {
  const qScoreId =
    (typeof route.query.scoreId === 'string' && route.query.scoreId) ||
    libraryStore.selectedScoreId ||
    'builtin-twinkle';
  const qCurrId =
    typeof route.query.curriculumId === 'string' ? route.query.curriculumId : undefined;
  const qSectionId =
    typeof route.query.sectionId === 'string' && route.query.sectionId
      ? route.query.sectionId
      : undefined;
  const qSpeedRatioRaw =
    typeof route.query.speedRatio === 'string' ? Number(route.query.speedRatio) : undefined;
  const qSpeedRatio =
    typeof qSpeedRatioRaw === 'number' &&
    Number.isFinite(qSpeedRatioRaw) &&
    qSpeedRatioRaw > 0 &&
    qSpeedRatioRaw <= 1
      ? qSpeedRatioRaw
      : undefined;

  if (route.query.mode === 'assessment' || route.query.mode === 'practice') {
    sessionStore.setMode(route.query.mode);
  }
  if (qScoreId !== sessionStore.activeScoreId || !sessionStore.parsedScore) {
    const ok = await sessionStore.loadScore(qScoreId, qCurrId);
    if (!ok) {
      uiStore.showToast(msg.practice.scoreLoadFailedLabel, 'error', 2400);
      return;
    }
  } else if (qCurrId !== undefined) {
    sessionStore.activeCurriculumId = qCurrId;
  }

  if (sessionStore.mode === 'practice' && sessionStore.parsedScore) {
    if (qSectionId) {
      const entry = libraryStore.findScoreEntry(qScoreId);
      const matched = entry?.sections?.find((s) => s.id === qSectionId);
      if (matched) {
        const appliedRatio = qSpeedRatio ?? matched.recommendedSpeedRatio;
        sessionStore.applyPracticeSectionLaunch(matched, appliedRatio);
        const label = locale.value === 'en-US' ? matched.labelEn : matched.labelZh;
        const speedSuffix =
          typeof appliedRatio === 'number' && appliedRatio < 1
            ? ` · ${msg.practice.sectionRecommendedSep} ${Math.round(appliedRatio * 100)}%`
            : '';
        uiStore.showToast(
          `${msg.practice.sectionLaunchedToastPrefix} ${label} · M${matched.startMeasure}-${matched.endMeasure}${speedSuffix}`,
          'info',
          2200
        );
      }
    } else {
      if (sessionStore.loopEnabled) {
        sessionStore.clearLoopToFullScore();
      }
      if (typeof qSpeedRatio === 'number') {
        sessionStore.setSpeedRatio(qSpeedRatio);
        if (qSpeedRatio < 1) {
          uiStore.showToast(
            `${msg.practice.sectionRecommendedSep} ${Math.round(qSpeedRatio * 100)}% · ${sessionStore.practiceBpm} ${msg.common.bpm}`,
            'info',
            2000
          );
        }
      } else if (sessionStore.parsedScore) {
        sessionStore.setPracticeBpm(sessionStore.parsedScore.targetBpm);
      }
    }
  }
}

watch(
  [
    isPercussionGuarded,
    () => instrumentStore.activePresetId,
    () => instrumentStore.sampleStatus,
  ],
  () => {
    syncPracticePercussionGuard();
  },
  { immediate: true, flush: 'post' }
);

onMounted(() => {
  sessionStore.setPracticeViewMounted(true);
  void instrumentStore.init().then(() => {
    syncPracticePercussionGuard();
  });
  deviceStore.initDrivers(libraryStore.settings.keyboardOctaveShift);
  syncPracticePercussionGuard();
  deviceStore.applyShortcutSettings({
    enablePedalDoubleTap: libraryStore.settings.enablePedalDoubleTap,
    pedalDoubleTapAction: libraryStore.settings.pedalDoubleTapAction,
    enableLowKeyShortcuts: libraryStore.settings.enableLowKeyShortcuts,
  });

  void applyRouteParams();
  sessionStore.ensureBusSubscriptions();
  sessionStore.syncAudioLock();
  if (!engineRuntime.instrument.isMuted()) {
    engineRuntime.instrument.preloadActive();
  }

  if (
    uiStore.isDesktopLayout &&
    !uiStore.isCoarseTouchDevice &&
    !readGuideSeen(PRACTICE_GUIDE_KEY) &&
    !deviceStore.bleConnected &&
    !deviceStore.usbConnected &&
    sessionStore.mode === 'practice'
  ) {
    showQuickGuide.value = true;
  }

  shortcutSubCleanup = engineRuntime.inputBus.onShortcut((sc) => {
    const activeViewer =
      uiStore.scoreNotationMode === 'jianpu'
        ? jianpuViewerRef.value
        : uiStore.scoreNotationMode === 'waterfall'
          ? waterfallViewerRef.value
          : scoreViewerRef.value;
    if (sc.action === 'next-page') {
      activeViewer?.scrollPage('next');
    } else if (sc.action === 'prev-page') {
      activeViewer?.scrollPage('prev');
    }
  });

  idleBusUnsub = engineRuntime.inputBus.onNote((ev) => {
    if (ev.type === 'noteOn') {
      resetIdleTimer();
    }
  });
});

watch(
  [
    canScheduleIdleHint,
    () => sessionStore.currentStepIndex,
    () => sessionStore.activeScoreId,
  ],
  () => {
    resetIdleTimer();
  },
  { immediate: true }
);

watch(
  () => [
    route.query.scoreId,
    route.query.curriculumId,
    route.query.mode,
    route.query.sectionId,
    route.query.speedRatio,
  ],
  () => {
    void applyRouteParams();
  }
);

watch(isExpanded, (expanded) => {
  if (expanded) {
    // 手机横屏与触屏平板大谱架默认使用宽大好点的 37 键智能追踪，非触屏桌面默认自适应曲目音域
    expandedRangeMode.value =
      uiStore.isCompactStandViewport || uiStore.isCoarseTouchDevice ? '37' : 'adaptive';
  }
  if (
    expanded &&
    !uiStore.isCompactStandViewport &&
    !uiStore.isCoarseTouchDevice &&
    !readGuideSeen(STAND_GUIDE_KEY) &&
    sessionStore.mode === 'practice' &&
    !sessionStore.isSessionActive
  ) {
    showQuickGuide.value = true;
  }
});

function requestModeSwitch(nextMode: PlayMode): void {
  if (nextMode === sessionStore.mode) return;
  if (sessionStore.hasRecordedAssessmentNotes) {
    pendingModeSwitch.value = nextMode;
    pendingLeavePath.value = null;
    assessConfirmVisible.value = true;
    return;
  }
  sessionStore.setMode(nextMode);
}

async function resolveAssessConfirm(action: 'finish' | 'discard' | 'stay'): Promise<void> {
  const targetMode = pendingModeSwitch.value;
  const targetRoute = pendingLeavePath.value;
  assessConfirmVisible.value = false;
  pendingModeSwitch.value = null;
  pendingLeavePath.value = null;

  if (action === 'stay') return;

  if (action === 'finish') {
    await sessionStore.finishAssessment(true);
    return;
  }

  // discard
  sessionStore.stopSession(false);
  if (targetMode) {
    sessionStore.setMode(targetMode);
    return;
  }
  if (targetRoute) {
    bypassAssessmentRouteGuard = true;
    await router.push(targetRoute);
    bypassAssessmentRouteGuard = false;
  }
}

function retryLoadScore(): void {
  void sessionStore.loadScore(
    sessionStore.activeScoreId,
    sessionStore.activeCurriculumId
  );
}

onBeforeRouteLeave((to) => {
  if (bypassAssessmentRouteGuard) return true;
  if (sessionStore.hasRecordedAssessmentNotes) {
    pendingModeSwitch.value = null;
    pendingLeavePath.value = to.fullPath;
    assessConfirmVisible.value = true;
    return false;
  }
  if (sessionStore.mode === 'assessment' && sessionStore.isSessionActive) {
    sessionStore.stopSession(false);
  }
  return true;
});

onBeforeUnmount(() => {
  shortcutSubCleanup?.();
  idleBusUnsub?.();
  idleBusUnsub = null;
  clearIdleTimer();
  sessionStore.setPracticeViewMounted(false);
  sessionStore.stopSession(false);
  sessionStore.disposeBusSubscriptions();
  uiStore.setMusicStandExpanded(false);
});
</script>

<template>
  <div
    class="flex-1 min-h-0 flex flex-col h-full w-full"
    :class="
      isExpanded
        ? 'px-2.5 py-1.5 sm:px-4 sm:py-2 gap-1.5 sm:gap-2'
        : uiStore.isWebStudioLayout
          ? 'px-3 lg:px-5 py-2 lg:py-2.5 gap-2'
          : 'px-3 py-2.5 gap-2'
    "
  >
    <!-- A. 横屏大谱架极致单行极简顶栏（手机物理横屏自动触发或手动展开大谱架，桌面全屏 lg: 舒展尺度） -->
    <div
      v-if="isExpanded"
      data-testid="practice-expanded-bar"
      class="editorial-desk-panel min-h-[42px] sm:min-h-[44px] lg:h-13 px-2 py-0.5 sm:px-2.5 lg:px-4 flex flex-nowrap items-center justify-between gap-1.5 lg:gap-2.5 shrink-0 overflow-hidden"
    >
      <div class="flex flex-nowrap items-center gap-1.5 lg:gap-2 min-w-0 flex-1 overflow-hidden">
        <button
          v-if="uiStore.musicStandExpanded"
          type="button"
          class="inline-flex items-center gap-1 lg:gap-1.5 h-9 px-2.5 lg:px-3.5 rounded-xl text-xs lg:text-[14px] font-semibold shrink-0 whitespace-nowrap press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          :aria-label="msg.practice.backToShell"
          @click="uiStore.setMusicStandExpanded(false)"
        >
          <Minimize2 class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0" />
          <span>{{ msg.practice.standCompactExit }}</span>
        </button>
        <button
          v-else
          type="button"
          class="inline-flex items-center gap-1 h-9 px-2.5 rounded-xl text-xs font-semibold shrink-0 whitespace-nowrap press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          :aria-label="msg.common.back"
          @click="router.push('/')"
        >
          <ArrowLeft class="w-3.5 h-3.5 shrink-0" />
          <span>{{ msg.common.back }}</span>
        </button>

        <button
          type="button"
          class="inline-flex items-center justify-between gap-1 lg:gap-2 h-9 px-2.5 lg:px-3.5 rounded-xl text-xs lg:text-[14px] font-semibold flex-1 max-w-[140px] sm:max-w-[210px] lg:max-w-[280px] min-w-0 press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          @click="showScorePickerSheet = true"
        >
          <span class="truncate">{{ activeScoreTitle }}</span>
          <ChevronDown class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0 text-[var(--text-muted)]" />
        </button>

        <div class="w-[100px] sm:w-[126px] lg:w-[168px] shrink-0">
          <SegmentedControl
            size="sm"
            :model-value="sessionStore.mode"
            :options="compactModeOptions"
            @update:model-value="requestModeSwitch($event as PlayMode)"
          />
        </div>
      </div>

      <div class="flex flex-nowrap items-center gap-1.5 lg:gap-2 shrink-0">
        <button
          v-if="!(sessionStore.mode === 'assessment' && sessionStore.isSessionActive)"
          type="button"
          class="h-9 px-2.5 sm:px-3 lg:px-3.5 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center gap-1 lg:gap-1.5 whitespace-nowrap shrink-0 press-feedback"
          :style="{
            backgroundColor:
              sessionStore.mode === 'assessment' ? '#F59E0B' : 'var(--brand-primary)',
            color: sessionStore.mode === 'assessment' ? '#1C1917' : '#FFFFFF',
          }"
          @click="handleStartOrResume"
        >
          <Pause v-if="sessionStore.isSessionActive && !sessionStore.isPaused" class="w-3.5 h-3.5 lg:w-4 lg:h-4 fill-current shrink-0" />
          <Play v-else class="w-3.5 h-3.5 lg:w-4 lg:h-4 fill-current shrink-0" />
          <span>
            {{
              sessionStore.isSessionActive
                ? sessionStore.isPaused
                  ? msg.common.resume
                  : msg.common.pause
                : sessionStore.mode === 'assessment'
                  ? msg.practice.startAssessment
                  : msg.practice.startPractice
            }}
          </span>
        </button>

        <button
          v-if="sessionStore.mode === 'assessment' && sessionStore.isSessionActive"
          type="button"
          class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          :aria-label="msg.practice.restartTitle"
          :title="msg.practice.restartTitle"
          @click="sessionStore.restartSession()"
        >
          <RotateCcw class="w-4 h-4" />
        </button>

        <button
          v-if="sessionStore.mode === 'assessment' && sessionStore.isSessionActive && !deviceStore.mockPlaying"
          type="button"
          class="h-9 px-2.5 lg:px-3.5 rounded-xl text-xs lg:text-[14px] font-semibold bg-amber-400 text-[#1C1917] inline-flex items-center gap-1 lg:gap-1.5 whitespace-nowrap shrink-0 press-feedback"
          @click="sessionStore.stopSession(true)"
        >
          <Flag class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0" />
          <span>{{ msg.practice.submitAssessmentMobile }}</span>
        </button>

        <button
          v-else
          type="button"
          class="h-9 px-2.5 lg:px-3.5 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center gap-1 lg:gap-1.5 whitespace-nowrap shrink-0 press-feedback"
          :style="
            deviceStore.mockPlaying
              ? { backgroundColor: '#DC2626', color: '#FFFFFF' }
              : { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
          "
          @click="handleMockDemoAction"
        >
          <PlayCircle class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0" />
          <span>{{ deviceStore.mockPlaying ? msg.practice.mockStop : msg.practice.mockPlay }}</span>
        </button>

        <button
          type="button"
          class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          :title="msg.practice.paramsAria"
          :aria-label="msg.practice.paramsAria"
          @click="showParamsSheet = true"
        >
          <SlidersHorizontal class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- B. 非全屏态控制：平板与桌面统一纤薄单行控制台，仅手机竖屏保留紧凑两行控制 -->
    <template v-else>
      <!-- B1. 平板（768–1023px）与桌面（>=1024px）统一单行网页控制台 -->
      <div
        v-if="uiStore.isWebStudioLayout"
        data-testid="desktop-practice-toolbar"
        class="flex flex-nowrap items-center justify-between gap-2 lg:gap-2.5 editorial-desk-panel px-2.5 lg:px-3.5 py-1.5 shrink-0"
      >
        <div class="flex items-center gap-2 lg:gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            data-testid="desktop-score-picker-btn"
            class="h-8 lg:h-9 px-2.5 lg:px-3 rounded-xl flex items-center justify-between gap-1.5 text-left min-w-[9rem] md:max-w-[13rem] lg:max-w-[18rem] xl:max-w-[19rem] press-feedback"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            @click="showScorePickerSheet = true"
          >
            <span class="flex items-center gap-1.5 min-w-0">
              <Music2 class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
              <span class="text-[0.875rem] font-semibold truncate">{{ activeScoreTitle }}</span>
            </span>
            <ChevronDown class="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
          </button>

          <div
            data-testid="desktop-mode-segment"
            class="min-w-[11.5rem] lg:min-w-[13rem] w-auto shrink-0"
          >
            <SegmentedControl
              size="sm"
              :model-value="sessionStore.mode"
              :options="toolbarModeOptions"
              @update:model-value="requestModeSwitch($event as PlayMode)"
            />
          </div>

          <div
            v-if="sessionStore.mode === 'practice'"
            data-testid="desktop-speed-presets"
            class="hidden lg:flex items-center gap-1 rounded-xl p-0.5 shrink-0"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <span
              v-if="isCustomSpeedOutsideToolbarPresets && currentSpeedRatioPercent !== null"
              data-testid="desktop-speed-active-custom"
              class="h-7 px-2.5 rounded-lg text-[0.85rem] font-bold tabular-nums inline-flex items-center"
              :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
            >
              {{ currentSpeedRatioPercent }}%
            </span>
            <button
              v-for="ratio in [0.7, 0.85, 1.0]"
              :key="`dt-spd-${ratio}`"
              type="button"
              class="h-7 px-2.5 rounded-lg text-[0.85rem] font-semibold tabular-nums transition-colors press-feedback"
              :style="
                isSpeedRatioActive(ratio)
                  ? { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
                  : { color: 'var(--text-body)' }
              "
              @click="sessionStore.setSpeedRatio(ratio)"
            >
              {{ Math.round(ratio * 100) }}%
            </button>
          </div>

          <button
            type="button"
            class="hidden xl:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-[0.85rem] font-medium shrink-0 whitespace-nowrap press-feedback"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }"
            :title="
              isPercussionGuarded && sessionStore.mode !== 'assessment'
                ? msg.practice.percussionGuardHint
                : activeStudioSummary
            "
            @click="showParamsSheet = true"
          >
            <AudioWaveform class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
            <span class="tabular-nums">
              {{
                isPercussionGuarded && sessionStore.mode !== 'assessment'
                  ? msg.practice.percussionGuardHint
                  : desktopStudioSummary
              }}
            </span>
          </button>
        </div>

        <div class="flex items-center gap-1.5 lg:gap-2 shrink-0">
          <button
            v-if="!(sessionStore.mode === 'assessment' && sessionStore.isSessionActive)"
            type="button"
            class="h-8 lg:h-9 px-3 lg:px-3.5 rounded-xl text-[0.875rem] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm press-feedback"
            :style="{
              backgroundColor:
                sessionStore.mode === 'assessment' ? '#F59E0B' : 'var(--brand-primary)',
              color: sessionStore.mode === 'assessment' ? '#1C1917' : '#FFFFFF',
            }"
            @click="handleStartOrResume"
          >
            <Pause
              v-if="sessionStore.isSessionActive && !sessionStore.isPaused"
              class="w-3.5 h-3.5 fill-current"
            />
            <Play v-else class="w-3.5 h-3.5 fill-current" />
            <span>
              {{
                sessionStore.isSessionActive
                  ? sessionStore.isPaused
                    ? msg.practice.resumePlay
                    : msg.common.pause
                  : sessionStore.mode === 'assessment'
                    ? msg.practice.startAssessment
                    : msg.practice.startPractice
              }}
            </span>
          </button>

          <button
            v-if="sessionStore.isSessionActive || sessionStore.currentStepIndex > 0"
            type="button"
            class="w-8 h-8 lg:w-9 lg:h-9 rounded-xl flex items-center justify-center press-feedback"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            :aria-label="msg.practice.restartTitle"
            :title="msg.practice.restartTitle"
            @click="sessionStore.restartSession()"
          >
            <RotateCcw class="w-4 h-4" />
          </button>

          <button
            v-if="sessionStore.mode === 'assessment' && sessionStore.isSessionActive && !deviceStore.mockPlaying"
            type="button"
            class="h-8 lg:h-9 px-3 rounded-xl text-[0.875rem] font-bold bg-amber-400 text-[#1C1917] inline-flex items-center gap-1.5 whitespace-nowrap press-feedback"
            @click="sessionStore.stopSession(true)"
          >
            <Flag class="w-4 h-4" />
            <span>{{ msg.practice.submitAssessmentMobile }}</span>
          </button>

          <button
            v-else
            type="button"
            class="h-8 lg:h-9 px-2.5 lg:px-3 rounded-xl text-[0.85rem] font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap press-feedback"
            :style="
              deviceStore.mockPlaying
                ? { backgroundColor: '#DC2626', borderColor: 'transparent', color: '#FFFFFF' }
                : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--text-body)' }
            "
            @click="handleMockDemoAction"
          >
            <PlayCircle class="w-4 h-4" />
            <span>{{ deviceStore.mockPlaying ? msg.practice.mockStop : msg.practice.mockPlay }}</span>
          </button>

          <button
            v-if="sessionStore.mode === 'practice'"
            type="button"
            class="w-8 h-8 lg:w-9 lg:h-9 rounded-xl flex items-center justify-center press-feedback"
            :style="
              showQuickGuide
                ? { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
            "
            :aria-label="msg.practice.guideAria"
            :aria-expanded="showQuickGuide"
            :title="msg.practice.guideAria"
            @click="toggleQuickGuide"
          >
            <HelpCircle class="w-4 h-4" />
          </button>

          <button
            type="button"
            class="w-8 h-8 lg:w-9 lg:h-9 rounded-xl flex items-center justify-center press-feedback"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            :aria-label="msg.practice.paramsAria"
            :title="msg.practice.paramsAria"
            @click="showParamsSheet = true"
          >
            <SlidersHorizontal class="w-4 h-4" />
          </button>

          <button
            type="button"
            class="h-8 lg:h-9 px-2.5 lg:px-3.5 rounded-xl inline-flex items-center gap-1.5 text-[0.875rem] font-bold whitespace-nowrap press-feedback"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            :aria-label="msg.practice.focusFullscreenBtn"
            @click="uiStore.setMusicStandExpanded(true)"
          >
            <Maximize2 class="w-4 h-4" />
            <span>{{ msg.practice.focusFullscreenBtn }}</span>
          </button>
        </div>
      </div>

      <!-- B2. 仅手机竖屏顶部精简两行控制（44px 触控热区，音色/状态合并入参数按钮释放谱面高度） -->
      <div v-else class="space-y-1.5 shrink-0">
      <div class="flex items-center gap-1.5 shrink-0 min-h-[44px]">
        <button
          type="button"
          class="flex-1 min-w-0 h-11 min-h-[44px] rounded-xl px-3 flex items-center justify-between gap-2 text-left border press-feedback"
          :style="{
            backgroundColor: 'var(--surface-score-paper)',
            borderColor: 'var(--rule-editorial)',
            color: 'var(--text-main)',
          }"
          @click="showScorePickerSheet = true"
        >
          <span class="flex items-center gap-2 min-w-0">
            <Music2 class="w-3.5 h-3.5 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
            <span class="text-xs font-semibold truncate">{{ activeScoreTitle }}</span>
          </span>
          <ChevronDown class="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
        </button>

        <button
          type="button"
          data-testid="mobile-practice-params-btn"
          class="relative h-11 min-h-[44px] px-2.5 rounded-xl border inline-flex items-center gap-1 shrink-0 press-feedback"
          :style="{
            backgroundColor: 'var(--surface-score-paper)',
            borderColor: 'var(--rule-editorial)',
            color: 'var(--text-main)',
          }"
          :aria-label="msg.practice.paramsAria"
          :title="`${msg.practice.paramsAria} · ${activeStudioSummary}`"
          @click="showParamsSheet = true"
        >
          <SlidersHorizontal class="w-4 h-4" />
          <VolumeX
            v-if="sessionStore.mode === 'assessment'"
            class="w-3.5 h-3.5 text-amber-600 dark:text-amber-400"
          />
          <span
            v-else-if="instrumentStore.activePresetId"
            class="text-[11px] font-bold tabular-nums"
            :style="{ color: 'var(--brand-ink)' }"
          >
            {{ instrumentStore.activePresetId }}
          </span>
          <span
            v-else
            class="w-1.5 h-1.5 rounded-full bg-[var(--brand-line)]"
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          class="h-11 min-h-[44px] px-2.5 rounded-xl border inline-flex items-center gap-1 text-xs font-semibold shrink-0 whitespace-nowrap press-feedback"
          :style="{
            backgroundColor: 'var(--surface-score-paper)',
            borderColor: 'var(--rule-editorial)',
            color: 'var(--text-main)',
          }"
          :aria-label="msg.practice.openStandAria"
          @click="uiStore.setMusicStandExpanded(true)"
        >
          <Maximize2 class="w-3.5 h-3.5" />
          <span>{{ msg.practice.openStandBtn }}</span>
        </button>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <SegmentedControl
          size="sm"
          class="flex-1 min-w-0"
          :model-value="sessionStore.mode"
          :options="modeOptions"
          @update:model-value="requestModeSwitch($event as PlayMode)"
        />

        <button
          v-if="sessionStore.mode === 'practice'"
          type="button"
          data-testid="practice-guide-toggle-btn"
          class="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center shrink-0 press-feedback"
          :style="
            showQuickGuide
              ? {
                  backgroundColor: 'var(--brand-soft)',
                  borderColor: 'var(--rule-editorial)',
                  color: 'var(--brand-ink)',
                }
              : {
                  backgroundColor: 'var(--surface-score-paper)',
                  borderColor: 'var(--rule-editorial)',
                  color: 'var(--text-main)',
                }
          "
          :aria-label="msg.practice.guideAria"
          :aria-expanded="showQuickGuide"
          :title="msg.practice.guideAria"
          @click="toggleQuickGuide"
        >
          <HelpCircle class="w-4 h-4" />
        </button>
      </div>
      </div>
    </template>

    <!-- 首次上手与键盘/选段轻量引导气泡（手机端默认收起、点 ? 展开；桌面按关闭记忆显示） -->
    <PracticeGuideTip
      :visible="
        showQuickGuide &&
        !(isExpanded && uiStore.isCompactStandViewport) &&
        sessionStore.mode === 'practice' &&
        !sessionStore.practiceCompleted
      "
      :is-expanded="isExpanded"
      @close="dismissQuickGuide"
      @open-params="openParamsFromGuide"
    />

    <!-- 测评模式视觉节拍条 -->
    <VisualMetronome
      v-if="sessionStore.mode === 'assessment'"
      class="shrink-0"
      :mode="sessionStore.mode"
      :beats-per-bar="sessionStore.parsedScore?.timeSignature.beats || 4"
      :current-beat-in-bar="sessionStore.currentBeatInBar"
      :beat-pulse-seq="sessionStore.beatPulseSeq"
      :is-accent-beat="sessionStore.isAccentBeat"
      :is-session-active="sessionStore.isSessionActive"
      :is-counting-in="sessionStore.isCountingIn"
      :count-in-number="sessionStore.countInNumber"
      :bpm="sessionStore.parsedScore?.targetBpm || 90"
      :audio-click-enabled="false"
    />

    <!-- 曲目加载失败恢复态（OM-15：绝不用旧谱配新标题，提供清晰中文/英文重试与选曲入口） -->
    <div
      v-if="sessionStore.scoreLoadError && !sessionStore.scoreLoading"
      data-testid="score-load-error-card"
      class="flex-1 min-h-0 flex flex-col items-center justify-center text-center p-6 rounded-[20px] border gap-3"
      :style="{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-card)',
        boxShadow: 'var(--shadow-card)',
      }"
    >
      <span
        class="w-11 h-11 rounded-2xl flex items-center justify-center"
        :style="{ backgroundColor: 'var(--color-wrong-bg)', color: 'var(--color-wrong)' }"
      >
        <AlertTriangle class="w-5 h-5" />
      </span>
      <div class="space-y-1 max-w-[360px]">
        <div class="text-[15px] lg:text-[17px] font-bold text-[var(--text-main)]">
          {{ msg.practice.scoreLoadFailedLabel }}
        </div>
        <p class="text-xs lg:text-[14px] text-[var(--text-muted)] leading-relaxed">
          {{ msg.practice.scoreLoadFailedDesc }}
        </p>
      </div>
      <div class="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        <button
          type="button"
          data-testid="score-load-retry-btn"
          class="btn-brand-glow h-9 lg:h-10 px-4 rounded-xl text-xs lg:text-[14px] font-bold inline-flex items-center gap-1.5"
          @click="retryLoadScore"
        >
          <RotateCcw class="w-3.5 h-3.5" />
          <span>{{ msg.practice.scoreLoadRetryBtn }}</span>
        </button>
        <button
          type="button"
          data-testid="score-load-pick-btn"
          class="h-9 lg:h-10 px-4 rounded-xl text-xs lg:text-[14px] font-semibold press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          @click="showScorePickerSheet = true"
        >
          {{ msg.practice.scoreLoadPickOtherBtn }}
        </button>
      </div>
    </div>

    <!-- 五线谱 / 双手简谱 / 60fps 瀑布流 无缝切换视口（五线谱 v-show 保活零重建，其余两视图 KeepAlive） -->
    <ScoreViewer
      v-show="!sessionStore.scoreLoadError && uiStore.scoreNotationMode === 'staff'"
      ref="scoreViewerRef"
      :score="sessionStore.parsedScore"
      :loading="sessionStore.scoreLoading"
      :can-seek="sessionStore.mode === 'practice'"
      :current-beat="currentBeat"
      :current-measure-number="sessionStore.currentMeasureNumber"
      :note-judgments="sessionStore.noteJudgments"
      :judgment-version="sessionStore.judgmentVersion"
      :judgment-reset-seq="sessionStore.judgmentResetSeq"
      :get-judgment-changes-since="sessionStore.getJudgmentChangesSince"
      :notation-mode="uiStore.scoreNotationMode"
      :transpose-semitones="sessionStore.effectiveTransposeSemitones"
      :idle-hint-text="idleHintHeaderText"
      :correct-count="sessionStore.correctPressCount"
      :wrong-count="sessionStore.wrongPressCount"
      :loop-enabled="sessionStore.mode === 'practice' && sessionStore.loopEnabled"
      :loop-start-measure="sessionStore.loopStartMeasure"
      :loop-end-measure="sessionStore.loopEndMeasure"
      :zoom="scoreZoom"
      :is-expanded="isExpanded"
      :is-rotated="uiStore.isStandSimulatedLandscape"
      @update:notation-mode="uiStore.setScoreNotationMode($event)"
      @seek-measure="sessionStore.seekToMeasure($event)"
    />
    <KeepAlive v-if="!sessionStore.scoreLoadError">
      <JianpuScoreViewer
        v-if="uiStore.scoreNotationMode === 'jianpu'"
        ref="jianpuViewerRef"
        :score="sessionStore.parsedScore"
        :loading="sessionStore.scoreLoading"
        :can-seek="sessionStore.mode === 'practice'"
        :practice-completed="sessionStore.practiceCompleted"
        :current-step-index="sessionStore.currentGlobalStepIndex"
        :current-measure-number="sessionStore.currentMeasureNumber"
        :note-judgments="sessionStore.noteJudgments"
        :judgment-version="sessionStore.judgmentVersion"
        :judgment-reset-seq="sessionStore.judgmentResetSeq"
        :notation-mode="uiStore.scoreNotationMode"
        :jianpu-key-mode="uiStore.jianpuKeyMode"
        :transpose-semitones="sessionStore.effectiveTransposeSemitones"
        :idle-hint-text="idleHintHeaderText"
        :correct-count="sessionStore.correctPressCount"
        :wrong-count="sessionStore.wrongPressCount"
        :loop-enabled="sessionStore.mode === 'practice' && sessionStore.loopEnabled"
        :loop-start-measure="sessionStore.loopStartMeasure"
        :loop-end-measure="sessionStore.loopEndMeasure"
        :zoom="scoreZoom"
        :is-expanded="isExpanded"
        :is-rotated="uiStore.isStandSimulatedLandscape"
        @update:notation-mode="uiStore.setScoreNotationMode($event)"
        @update:jianpu-key-mode="uiStore.setJianpuKeyMode($event)"
        @seek-measure="sessionStore.seekToMeasure($event)"
      />
      <WaterfallScoreViewer
        v-else-if="uiStore.scoreNotationMode === 'waterfall'"
        ref="waterfallViewerRef"
        :score="sessionStore.parsedScore"
        :loading="sessionStore.scoreLoading"
        :can-seek="sessionStore.mode === 'practice'"
        :current-beat="currentBeat"
        :current-step-index="sessionStore.currentGlobalStepIndex"
        :current-measure-number="sessionStore.currentMeasureNumber"
        :note-judgments="sessionStore.noteJudgments"
        :judgment-version="sessionStore.judgmentVersion"
        :judgment-reset-seq="sessionStore.judgmentResetSeq"
        :notation-mode="uiStore.scoreNotationMode"
        :range-mode="activeKeyboardRange"
        :viewport-start-ratio="keyboardViewport.startRatio"
        :viewport-end-ratio="keyboardViewport.endRatio"
        :hide-virtual-keyboard="uiStore.hideVirtualKeyboard"
        :show-black-key-labels="uiStore.showBlackKeyLabels"
        :transpose-semitones="sessionStore.effectiveTransposeSemitones"
        :idle-hint-text="idleHintHeaderText"
        :correct-count="sessionStore.correctPressCount"
        :wrong-count="sessionStore.wrongPressCount"
        :loop-enabled="sessionStore.mode === 'practice' && sessionStore.loopEnabled"
        :loop-start-measure="sessionStore.loopStartMeasure"
        :loop-end-measure="sessionStore.loopEndMeasure"
        :zoom="scoreZoom"
        :is-expanded="isExpanded"
        :is-rotated="uiStore.isStandSimulatedLandscape"
        @update:notation-mode="uiStore.setScoreNotationMode($event)"
        @seek-measure="sessionStore.seekToMeasure($event)"
      />
    </KeepAlive>

    <!-- 立体追踪钢琴（桌面五线谱/简谱默认自适应曲目音域 37–49 键，支持一键切换 88 键全景；瀑布流锁定 88 键） -->
    <PianoKeyboard
      v-if="!uiStore.hideVirtualKeyboard"
      :mode="sessionStore.mode"
      :expected-next-notes="sessionStore.practiceCompleted ? [] : sessionStore.expectedNextNotes"
      :last-feedback="sessionStore.lastFeedback"
      :range-mode="activeKeyboardRange"
      :adaptive-bounds="adaptiveKeyBounds"
      :allow-range-toggle="allowKeyboardRangeToggle"
      :is-expanded="isExpanded || uiStore.isWebStudioLayout"
      :enable-low-key-shortcuts="libraryStore.settings.enableLowKeyShortcuts"
      :idle-prompt-active="idlePromptActive"
      :show-black-key-labels="uiStore.showBlackKeyLabels"
      :collapsible="true"
      @viewport-change="handleKeyboardViewportChange"
      @update:range-mode="handleKeyboardRangeToggle($event)"
      @hide="uiStore.setHideVirtualKeyboard(true)"
    />
    <div
      v-else
      data-testid="restore-virtual-keyboard-bar"
      class="editorial-desk-panel min-h-[44px] py-1 px-3.5 rounded-xl flex items-center justify-between gap-2 shrink-0 select-none"
    >
      <span class="text-[12px] lg:text-[13px] font-medium text-[var(--text-muted)] truncate">
        {{ msg.practice.keyboardHiddenHint }}
      </span>
      <button
        type="button"
        data-testid="restore-virtual-keyboard-btn"
        class="inline-flex items-center gap-1 min-h-[36px] px-3.5 rounded-full text-[12px] lg:text-[13px] font-semibold shrink-0 press-feedback"
        :style="{
          backgroundColor: 'var(--brand-soft)',
          color: 'var(--brand-ink)',
        }"
        @click="uiStore.setHideVirtualKeyboard(false)"
      >
        <Eye class="w-3.5 h-3.5" />
        <span>{{ msg.practice.showKeyboardBtn }}</span>
      </button>
    </div>

    <!-- 练习完成引导条（非循环练习到达曲末时显示） -->
    <div
      v-if="sessionStore.mode === 'practice' && sessionStore.practiceCompleted"
      class="editorial-desk-panel px-3.5 py-2.5 lg:px-4 lg:py-3 flex items-center justify-between gap-2.5 shrink-0"
      :style="{ backgroundColor: 'var(--color-correct-bg)', borderColor: 'var(--rule-editorial)' }"
    >
      <div class="flex items-center gap-2 min-w-0">
        <CheckCircle2
          class="w-4 h-4 lg:w-5 lg:h-5 shrink-0"
          :style="{ color: 'var(--color-correct)' }"
        />
        <div class="min-w-0">
          <div class="text-xs lg:text-[14.5px] font-semibold truncate" :style="{ color: 'var(--color-correct)' }">
            {{ msg.practice.completedTitle }}
          </div>
          <div class="text-[11px] lg:text-[13.5px] tabular-nums text-[var(--text-body)] truncate">
            {{ msg.practice.completedStatsPrefix }} {{ sessionStore.correctPressCount }} · {{ msg.practice.completedStatsWrong }} {{ sessionStore.wrongPressCount }}
          </div>
        </div>
      </div>

      <div class="flex items-center gap-1.5 lg:gap-2 shrink-0">
        <button
          type="button"
          class="h-8 px-2.5 lg:h-9 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold press-feedback"
          :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }"
          @click="sessionStore.restartSession()"
        >
          {{ msg.practice.retryRound }}
        </button>
        <button
          type="button"
          class="h-8 px-2.5 lg:h-9 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold press-feedback"
          :style="{ backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }"
          @click="switchToAssessmentFromCompletion"
        >
          {{ msg.practice.goBlindTest }}
        </button>
      </div>
    </div>

    <!-- 手机壳态底部双主行动栏（平板与桌面端均已上提至单行顶部控制台） -->
    <div
      v-if="!isExpanded && !uiStore.isWebStudioLayout"
      data-testid="mobile-practice-action-bar"
      class="flex items-center gap-2 shrink-0 pt-0.5"
    >
      <button
        v-if="!(sessionStore.mode === 'assessment' && sessionStore.isSessionActive)"
        type="button"
        class="flex-1 h-11 rounded-2xl text-[13px] font-semibold flex items-center justify-center gap-1.5 shadow-sm press-feedback"
        :style="{
          backgroundColor:
            sessionStore.mode === 'assessment' ? '#F59E0B' : 'var(--brand-primary)',
          color: sessionStore.mode === 'assessment' ? '#1C1917' : '#FFFFFF',
        }"
        @click="handleStartOrResume"
      >
        <Pause
          v-if="sessionStore.isSessionActive && !sessionStore.isPaused"
          class="w-4 h-4 fill-current"
        />
        <Play v-else class="w-4 h-4 fill-current" />
        <span>
          {{
            sessionStore.isSessionActive
              ? sessionStore.isPaused
                ? msg.practice.resumePlay
                : msg.common.pause
              : sessionStore.mode === 'assessment'
                ? msg.practice.startAssessment
                : msg.practice.startPractice
          }}
        </span>
      </button>

      <button
        v-if="sessionStore.isSessionActive || sessionStore.currentStepIndex > 0"
        type="button"
        class="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 press-feedback"
        :style="{
          backgroundColor: 'var(--bg-card)',
          boxShadow: 'var(--shadow-card)',
          color: 'var(--text-main)',
        }"
        :aria-label="msg.practice.restartTitle"
        :title="msg.practice.restartTitle"
        @click="sessionStore.restartSession()"
      >
        <RotateCcw class="w-4 h-4" />
      </button>

      <button
        v-if="sessionStore.mode === 'assessment' && sessionStore.isSessionActive && !deviceStore.mockPlaying"
        type="button"
        class="flex-1 h-11 px-3.5 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm press-feedback bg-amber-400 text-[#1C1917]"
        @click="sessionStore.stopSession(true)"
      >
        <Flag class="w-4 h-4" />
        <span>{{ msg.practice.submitAssessmentMobile }}</span>
      </button>

      <button
        v-else
        type="button"
        class="h-11 px-3.5 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 press-feedback"
        :style="
          deviceStore.mockPlaying
            ? { backgroundColor: '#DC2626', color: '#FFFFFF' }
            : {
                backgroundColor: 'var(--bg-card)',
                boxShadow: 'var(--shadow-card)',
                color: 'var(--brand-ink)',
              }
        "
        @click="handleMockDemoAction"
      >
        <PlayCircle class="w-3.5 h-3.5" />
        <span>{{ deviceStore.mockPlaying ? msg.practice.mockStop : msg.practice.mockPlay }}</span>
      </button>
    </div>

    <!-- 曲目快速切换 BottomSheet -->
    <BottomSheet
      v-model="showScorePickerSheet"
      :title="msg.practice.pickScoreTitle"
      :subtitle="msg.practice.pickScoreSubtitle"
    >
      <div class="divide-y" :style="{ borderColor: 'var(--border-card)' }">
        <button
          v-for="item in scorePickerItems"
          :key="item.id"
          type="button"
          class="w-full py-3 lg:py-3.5 flex items-center justify-between gap-3 text-left press-feedback"
          :style="{ borderColor: 'var(--border-card)' }"
          @click="selectScoreFromPicker(item.id, item.curriculumId)"
        >
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span
                class="text-[11px] lg:text-[12.5px] font-semibold px-2 lg:px-2.5 py-0.5 rounded-full shrink-0"
                :style="
                  item.id === sessionStore.activeScoreId
                    ? { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
                    : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }
                "
              >
                {{ item.tag }}
              </span>
              <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)] truncate">
                {{ item.label }}
              </span>
            </div>
            <div class="text-xs lg:text-[13.5px] text-[var(--text-muted)] truncate mt-1">
              {{ item.sub }}
            </div>
          </div>

          <Check
            v-if="item.id === sessionStore.activeScoreId"
            class="w-4 h-4 shrink-0"
            :style="{ color: 'var(--brand-ink)' }"
          />
        </button>
      </div>
    </BottomSheet>

    <!-- 练琴参数与辅助 BottomSheet 抽屉 -->
    <BottomSheet
      v-model="showParamsSheet"
      :title="msg.practice.paramsTitle"
      :subtitle="
        sessionStore.mode === 'assessment'
          ? msg.practice.paramsSubtitleAssess
          : msg.practice.paramsSubtitlePractice
      "
    >
      <div class="space-y-4 text-xs lg:text-[13.5px]">
        <!-- 顶部 3 组快捷筛选分段（大幅减少长弹窗滚动） -->
        <div
          data-testid="practice-params-group-tabs"
          class="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
        >
          <button
            v-for="tab in paramsSectionTabs"
            :key="tab.id"
            type="button"
            class="h-8 px-3 rounded-full border text-[12px] lg:text-[13px] font-semibold whitespace-nowrap shrink-0 overflow-hidden isolate active:opacity-80 transition-opacity duration-100 focus-ring"
            :class="
              paramsSectionFilter === tab.id
                ? 'bg-[var(--brand-primary)] text-white border-transparent'
                : 'bg-[var(--bg-subtle)] text-[var(--text-body)] border-transparent'
            "
            @click="paramsSectionFilter = tab.id"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- 琴房音色与空间联动区块 -->
        <div
          v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'studio'"
          class="rounded-2xl p-3.5 lg:p-4 space-y-2.5 lg:space-y-3"
          :style="{ backgroundColor: 'var(--bg-subtle)' }"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                <AudioWaveform class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
                <span class="truncate">{{ msg.practice.studioLinkTitle }}</span>
              </div>
              <div class="text-xs lg:text-[13.5px] font-medium text-[var(--text-body)] mt-1 truncate tabular-nums">
                {{ activeStudioSummary }}
              </div>
            </div>

            <button
              type="button"
              class="min-h-[36px] px-3 lg:h-9 lg:px-3.5 rounded-full text-[12px] lg:text-[13.5px] font-semibold inline-flex items-center gap-1 shrink-0 press-feedback"
              :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
              @click="goTuneInInstrumentStudio"
            >
              <span>{{ msg.practice.studioTuneLink }}</span>
              <ArrowRight class="w-3.5 h-3.5" />
            </button>
          </div>

          <div class="flex items-center justify-between gap-2">
            <span
              class="px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-full text-[11px] lg:text-[13px] font-semibold tabular-nums"
              :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-body)' }"
            >
              {{ studioSampleBadgeText }}
            </span>
          </div>

          <div class="grid grid-cols-4 gap-1.5 lg:gap-2">
            <button
              v-for="preset in instrumentStore.presets"
              :key="preset.id"
              type="button"
              class="h-9 rounded-xl text-[12px] lg:text-[13.5px] font-bold tabular-nums transition-colors press-feedback"
              :style="
                instrumentStore.activePresetId === preset.id
                  ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                  : subtleActionBtnStyle
              "
              @click="handleQuickPresetInPractice(preset.id)"
            >
              {{ preset.id }}
            </button>
          </div>

          <div
            v-if="sessionStore.mode === 'assessment'"
            class="rounded-xl px-2.5 py-2 lg:px-3 lg:py-2.5 text-[11px] lg:text-[13px] font-medium leading-relaxed"
            :style="{ backgroundColor: 'var(--color-wrong-bg)', color: 'var(--color-wrong)' }"
          >
            {{ msg.practice.studioAssessMutedHint }}
          </div>
          <div
            v-else-if="isPercussionGuarded"
            class="rounded-xl px-2.5 py-2 lg:px-3 lg:py-2.5 text-[11px] lg:text-[13px] font-medium leading-relaxed"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
          >
            {{ msg.practice.percussionGuardHint }}
          </div>
        </div>

        <div
          v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'studio'"
          class="rounded-2xl p-3.5 lg:p-4 space-y-2.5 lg:space-y-3"
          :style="{ backgroundColor: 'var(--bg-subtle)' }"
        >
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                {{ msg.practice.mockDeviceCardTitle }}
              </div>
              <div class="text-xs lg:text-[13.5px] text-[var(--text-muted)]">
                {{ msg.practice.mockDeviceCardDesc }}
              </div>
            </div>
            <ToggleSwitch
              :model-value="deviceStore.mockBleConnected"
              :aria-label="msg.practice.mockDeviceCardTitle"
              @update:model-value="deviceStore.toggleMockBle($event)"
            />
          </div>

          <SegmentedControl
            size="sm"
            :model-value="deviceStore.mockProfile"
            :options="mockProfileOptions"
            @update:model-value="deviceStore.setMockProfile($event as MockPerformanceProfile)"
          />
        </div>

        <template v-if="sessionStore.mode === 'practice'">
          <!-- 长曲乐段书签快速跳转（练习模式下直接锁定该段 A-B 循环并定标） -->
          <div
            v-if="activeCatalogSections.length > 0"
            v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'tempo'"
            class="rounded-2xl p-3.5 lg:p-4 space-y-2 lg:space-y-2.5"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">{{ msg.practice.sectionsLabel }}</span>
              <button
                v-if="sessionStore.loopEnabled"
                type="button"
                class="min-h-[36px] px-2.5 lg:h-9 lg:px-3.5 rounded-lg text-[12px] lg:text-[13.5px] font-semibold press-feedback"
                :style="{ ...subtleActionBtnStyle, color: 'var(--brand-ink)' }"
                @click="sessionStore.clearLoopToFullScore()"
              >
                {{ msg.practice.fullScoreBtn }}
              </button>
            </div>
            <div class="flex flex-wrap gap-1.5 lg:gap-2">
              <button
                v-for="sec in activeCatalogSections"
                :key="sec.id"
                type="button"
                class="min-h-[36px] py-1 px-2.5 lg:h-9 lg:px-3.5 rounded-xl text-[12px] lg:text-[13.5px] font-semibold tabular-nums inline-flex items-center gap-1.5 transition-colors press-feedback"
                :style="
                  sessionStore.loopEnabled &&
                  sessionStore.loopStartMeasure === sec.startMeasure &&
                  sessionStore.loopEndMeasure === sec.endMeasure
                    ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                    : subtleActionBtnStyle
                "
                @click="handleSelectSection(sec)"
              >
                <span class="font-serif font-bold opacity-80">
                  {{ levelToRoman(sec.difficultyLevel) }}
                </span>
                <span>
                  {{ locale === 'en-US' ? sec.labelEn : sec.labelZh }} · M{{ sec.startMeasure }}-{{ sec.endMeasure }}
                </span>
              </button>
            </div>
          </div>

          <div v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'tempo'" class="space-y-1.5">
            <div class="text-xs lg:text-[14px] font-semibold text-[var(--text-body)]">{{ msg.practice.advanceLabel }}</div>
            <SegmentedControl
              size="sm"
              :model-value="sessionStore.practiceAdvanceMode"
              :options="advanceOptions"
              @update:model-value="sessionStore.setPracticeAdvanceMode($event as 'wait' | 'tempo')"
            />
          </div>

          <div v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'tempo'" class="space-y-1.5">
            <div class="text-xs lg:text-[14px] font-semibold text-[var(--text-body)]">{{ msg.practice.handLabel }}</div>
            <SegmentedControl
              size="sm"
              :model-value="sessionStore.handFilter"
              :options="handOptions"
              @update:model-value="sessionStore.setHandFilter($event as 'both' | 'right' | 'left')"
            />
          </div>

          <div
            v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'studio'"
            class="rounded-2xl p-3.5 lg:p-4 space-y-3"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Volume2
                  v-if="sessionStore.practiceAudioEnabled"
                  class="w-4 h-4 text-[#166534] dark:text-[#86EFAC]"
                />
                <VolumeX v-else class="w-4 h-4 text-[var(--text-muted)]" />
                <div>
                  <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">{{ msg.practice.demoSoundTitle }}</div>
                  <div class="text-xs lg:text-[13.5px] text-[var(--text-muted)]">{{ msg.practice.demoSoundDesc }}</div>
                </div>
              </div>
              <ToggleSwitch
                :model-value="sessionStore.practiceAudioEnabled"
                :aria-label="msg.practice.demoSoundTitle"
                @update:model-value="sessionStore.setPracticeAudioEnabled($event)"
              />
            </div>

            <button
              type="button"
              class="w-full h-9 lg:h-10 rounded-xl text-xs lg:text-[14px] font-semibold flex items-center justify-center gap-1.5 press-feedback"
              :style="subtleActionBtnStyle"
              @click="handleHearExpectedNote"
            >
              <HelpCircle class="w-3.5 h-3.5 lg:w-4 lg:h-4" :style="{ color: 'var(--brand-ink)' }" />
              <span>{{ msg.practice.hearExpectedBtn }}</span>
            </button>
          </div>

          <div
            v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'tempo'"
            class="rounded-2xl p-3.5 lg:p-4 space-y-2.5 lg:space-y-3"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <div class="flex items-center justify-between">
              <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">{{ msg.practice.metronomeTitle }}</span>
              <ToggleSwitch
                :model-value="sessionStore.metronomeEnabled"
                :aria-label="msg.practice.metronomeTitle"
                @update:model-value="sessionStore.setMetronomeEnabled($event)"
              />
            </div>

            <div class="flex items-center justify-between pt-1">
              <span class="text-xs lg:text-[13.5px] text-[var(--text-muted)]">{{ msg.practice.bpmLabel }}</span>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="w-9 h-9 lg:w-10 rounded-xl text-xs lg:text-[14px] font-semibold press-feedback"
                  :style="subtleActionBtnStyle"
                  @click="sessionStore.setPracticeBpm(sessionStore.practiceBpm - 5)"
                >
                  -5
                </button>
                <span class="w-10 lg:w-12 text-center text-sm lg:text-[15px] font-bold tabular-nums text-[var(--text-main)]">
                  {{ sessionStore.practiceBpm }}
                </span>
                <button
                  type="button"
                  class="w-9 h-9 lg:w-10 rounded-xl text-xs lg:text-[14px] font-semibold press-feedback"
                  :style="subtleActionBtnStyle"
                  @click="sessionStore.setPracticeBpm(sessionStore.practiceBpm + 5)"
                >
                  +5
                </button>
              </div>
            </div>

            <!-- 50% / 70% / 85% / 100% 快捷降速档（保持纯原音高，不改变采样音调） -->
            <div class="flex items-center justify-between gap-2 pt-1">
              <span class="text-xs lg:text-[13.5px] text-[var(--text-muted)] shrink-0">{{ msg.practice.speedPresetLabel }}</span>
              <div class="grid grid-cols-4 gap-1.5 flex-1 max-w-[230px] lg:max-w-[260px]">
                <button
                  v-for="ratio in speedPresets"
                  :key="ratio"
                  type="button"
                  class="h-9 rounded-lg text-[12px] lg:text-[13.5px] font-semibold tabular-nums transition-colors press-feedback"
                  :style="
                    isSpeedRatioActive(ratio)
                      ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                      : subtleActionBtnStyle
                  "
                  @click="sessionStore.setSpeedRatio(ratio)"
                >
                  {{ Math.round(ratio * 100) }}%
                </button>
              </div>
            </div>
          </div>

          <!-- 乐谱移调（-12 ~ +12 半音，仅练习模式可用，测评自动锁回原调） -->
          <div
            v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'tempo'"
            class="rounded-2xl p-3.5 lg:p-4 space-y-2.5"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                  {{ msg.practice.transposeTitle }}
                </div>
                <div class="text-[11px] lg:text-[13px] text-[var(--text-muted)] mt-0.5">
                  {{ msg.practice.transposeDesc }}
                </div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="transpose-minus-btn"
                  :disabled="sessionStore.transposeSemitones <= -12"
                  class="w-9 h-9 lg:w-10 rounded-xl text-xs lg:text-[14px] font-semibold disabled:opacity-40 press-feedback"
                  :style="subtleActionBtnStyle"
                  @click="sessionStore.setTransposeSemitones(sessionStore.transposeSemitones - 1)"
                >
                  -1
                </button>
                <button
                  type="button"
                  data-testid="transpose-value-btn"
                  class="min-w-[54px] lg:min-w-[64px] h-9 px-2 rounded-xl text-xs lg:text-[14px] font-bold tabular-nums transition-colors press-feedback"
                  :style="
                    sessionStore.transposeSemitones !== 0
                      ? { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
                      : subtleActionBtnStyle
                  "
                  :title="msg.practice.transposeResetTitle"
                  @click="sessionStore.setTransposeSemitones(0)"
                >
                  {{
                    sessionStore.transposeSemitones === 0
                      ? msg.practice.transposeOriginal
                      : sessionStore.transposeSemitones > 0
                        ? `+${sessionStore.transposeSemitones}`
                        : `${sessionStore.transposeSemitones}`
                  }}
                </button>
                <button
                  type="button"
                  data-testid="transpose-plus-btn"
                  :disabled="sessionStore.transposeSemitones >= 12"
                  class="w-9 h-9 lg:w-10 rounded-xl text-xs lg:text-[14px] font-semibold disabled:opacity-40 press-feedback"
                  :style="subtleActionBtnStyle"
                  @click="sessionStore.setTransposeSemitones(sessionStore.transposeSemitones + 1)"
                >
                  +1
                </button>
              </div>
            </div>
          </div>

          <div
            v-if="sessionStore.parsedScore"
            v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'tempo'"
            class="rounded-2xl p-3.5 lg:p-4 space-y-2.5 lg:space-y-3"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <div class="flex items-center justify-between">
              <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">{{ msg.practice.abLoopTitle }}</span>
              <ToggleSwitch
                :model-value="sessionStore.loopEnabled"
                :aria-label="msg.practice.abLoopTitle"
                @update:model-value="
                  sessionStore.setLoopRange(
                    $event,
                    sessionStore.loopStartMeasure,
                    sessionStore.loopEndMeasure
                  )
                "
              />
            </div>

            <div class="flex items-center gap-2 text-xs lg:text-[13.5px] text-[var(--text-body)]">
              <span>{{ msg.practice.loopMeasureFrom }}</span>
              <input
                type="number"
                min="1"
                inputmode="numeric"
                :max="sessionStore.parsedScore.totalMeasures"
                :value="sessionStore.loopStartMeasure"
                :aria-label="msg.practice.loopStartAria"
                class="w-14 h-9 lg:w-16 rounded-xl px-2 text-center text-base font-semibold tabular-nums"
                :style="{
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-main)',
                }"
                @change="
                  sessionStore.setLoopRange(
                    true,
                    Number(($event.target as HTMLInputElement).value),
                    sessionStore.loopEndMeasure
                  )
                "
              />
              <span>{{ msg.practice.loopMeasureMid }}</span>
              <input
                type="number"
                min="1"
                inputmode="numeric"
                :max="sessionStore.parsedScore.totalMeasures"
                :value="sessionStore.loopEndMeasure"
                :aria-label="msg.practice.loopEndAria"
                class="w-14 h-9 lg:w-16 rounded-xl px-2 text-center text-base font-semibold tabular-nums"
                :style="{
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-main)',
                }"
                @change="
                  sessionStore.setLoopRange(
                    true,
                    sessionStore.loopStartMeasure,
                    Number(($event.target as HTMLInputElement).value)
                  )
                "
              />
              <span v-if="msg.practice.loopMeasureEnd">{{ msg.practice.loopMeasureEnd }}</span>
            </div>
            <p class="text-[11px] lg:text-[13.5px] leading-relaxed text-[var(--text-muted)]">
              {{ msg.practice.abLoopHint }}
            </p>
          </div>
        </template>

        <div
          v-else
          class="rounded-2xl p-3.5 lg:p-4 text-xs lg:text-[13.5px] leading-relaxed"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }"
        >
          {{ msg.practice.assessRuleNote }}
        </div>

        <!-- 键盘键数切换（大谱架、平板与桌面宽屏支持 37 键与 88 键自由切换） -->
        <div
          v-if="isExpanded || uiStore.isWebStudioLayout"
          v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'display'"
          class="rounded-2xl p-3.5 lg:p-4 space-y-2"
          :style="{ backgroundColor: 'var(--bg-subtle)' }"
        >
          <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
            {{ msg.practice.keyboardRangeTitle }}
          </div>
          <SegmentedControl
            size="sm"
            v-model="keyboardRangeModel"
            :options="standKeyboardRangeOptions"
          />
        </div>

        <!-- 键盘与显示辅助开关（2 秒未弹提示 · 黑键音名标注 · 隐藏虚拟键盘） -->
        <div
          v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'display'"
          class="rounded-2xl p-3.5 lg:p-4 space-y-3"
          :style="{ backgroundColor: 'var(--bg-subtle)' }"
        >
          <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
            {{ msg.practice.keyboardDisplayTitle }}
          </div>

          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs lg:text-[14px] font-semibold text-[var(--text-main)]">
                {{ msg.practice.idleHintTitle }}
              </div>
              <div class="text-[11px] lg:text-[13px] text-[var(--text-muted)]">
                {{ msg.practice.idleHintDesc }}
              </div>
            </div>
            <ToggleSwitch
              :model-value="uiStore.idleHintEnabled"
              :aria-label="msg.practice.idleHintTitle"
              @update:model-value="uiStore.setIdleHintEnabled($event)"
            />
          </div>

          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs lg:text-[14px] font-semibold text-[var(--text-main)]">
                {{ msg.practice.blackKeyLabelsTitle }}
              </div>
              <div class="text-[11px] lg:text-[13px] text-[var(--text-muted)]">
                {{ msg.practice.blackKeyLabelsDesc }}
              </div>
            </div>
            <ToggleSwitch
              :model-value="uiStore.showBlackKeyLabels"
              :aria-label="msg.practice.blackKeyLabelsTitle"
              @update:model-value="uiStore.setShowBlackKeyLabels($event)"
            />
          </div>

          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-xs lg:text-[14px] font-semibold text-[var(--text-main)]">
                {{ msg.practice.hideVirtualKeyboardTitle }}
              </div>
              <div class="text-[11px] lg:text-[13px] text-[var(--text-muted)]">
                {{ msg.practice.hideVirtualKeyboardDesc }}
              </div>
            </div>
            <ToggleSwitch
              :model-value="uiStore.hideVirtualKeyboard"
              :aria-label="msg.practice.hideVirtualKeyboardTitle"
              @update:model-value="uiStore.setHideVirtualKeyboard($event)"
            />
          </div>
        </div>

        <!-- 乐谱样式与简谱调式（五线谱 / 双手简谱） -->
        <div
          v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'display'"
          class="rounded-2xl p-3.5 lg:p-4 space-y-2.5"
          :style="{ backgroundColor: 'var(--bg-subtle)' }"
        >
          <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
            {{ msg.practice.notationLabel }}
          </div>
          <SegmentedControl
            size="sm"
            :model-value="uiStore.scoreNotationMode"
            :options="notationOptions"
            @update:model-value="uiStore.setScoreNotationMode($event as ScoreNotationMode)"
          />
          <template v-if="uiStore.scoreNotationMode === 'jianpu'">
            <div class="text-xs lg:text-[13.5px] font-semibold text-[var(--text-body)] pt-0.5">
              {{ msg.practice.jianpuKeyLabel }}
            </div>
            <SegmentedControl
              size="sm"
              :model-value="uiStore.jianpuKeyMode"
              :options="jianpuKeyOptions"
              @update:model-value="uiStore.setJianpuKeyMode($event as JianpuKeyMode)"
            />
          </template>
        </div>

        <div
          v-show="paramsSectionFilter === 'all' || paramsSectionFilter === 'display'"
          class="rounded-2xl p-3.5 lg:p-4 flex items-center justify-between"
          :style="{ backgroundColor: 'var(--bg-subtle)' }"
        >
          <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">{{ msg.practice.scoreZoomLabel }}</span>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="w-9 h-9 lg:w-10 rounded-xl text-sm lg:text-[15px] font-semibold press-feedback"
              :style="subtleActionBtnStyle"
              @click="scoreZoom = Math.max(0.8, +(scoreZoom - 0.1).toFixed(1))"
            >
              -
            </button>
            <span class="w-11 lg:w-12 text-center lg:text-[14px] font-bold tabular-nums text-[var(--text-main)]">
              {{ Math.round(scoreZoom * 100) }}%
            </span>
            <button
              type="button"
              class="w-9 h-9 lg:w-10 rounded-xl text-sm lg:text-[15px] font-semibold press-feedback"
              :style="subtleActionBtnStyle"
              @click="scoreZoom = Math.min(1.4, +(scoreZoom + 0.1).toFixed(1))"
            >
              +
            </button>
          </div>
        </div>

        <button
          v-if="sessionStore.mode === 'practice'"
          type="button"
          class="w-full h-10 lg:h-11 rounded-2xl text-xs lg:text-[14px] font-semibold flex items-center justify-center gap-1.5 press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
          @click="reopenQuickGuide"
        >
          <Keyboard class="w-3.5 h-3.5 lg:w-4 lg:h-4" :style="{ color: 'var(--brand-ink)' }" />
          <span>{{ msg.practice.reopenGuideBtn }}</span>
        </button>
      </div>
    </BottomSheet>

    <BottomSheet
      v-model="assessConfirmVisible"
      :title="msg.modes.assessmentCompact"
    >
      <div class="space-y-4">
        <p class="text-sm lg:text-[15px] text-[var(--text-body)] leading-relaxed">
          {{ msg.practice.assessLeaveConfirmPrompt }}
        </p>
        <div class="flex flex-col gap-2">
          <button
            type="button"
            class="btn-brand-glow h-11 rounded-2xl text-sm font-bold"
            @click="resolveAssessConfirm('finish')"
          >
            {{ msg.practice.assessLeaveFinishBtn }}
          </button>
          <button
            type="button"
            class="h-11 rounded-2xl text-sm font-semibold press-feedback"
            :style="{ backgroundColor: 'var(--color-wrong-bg)', color: 'var(--color-wrong)' }"
            @click="resolveAssessConfirm('discard')"
          >
            {{ msg.practice.assessLeaveDiscardBtn }}
          </button>
          <button
            type="button"
            class="h-11 rounded-2xl text-sm font-semibold press-feedback"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            @click="resolveAssessConfirm('stay')"
          >
            {{ msg.practice.assessLeaveStayBtn }}
          </button>
        </div>
      </div>
    </BottomSheet>

    <AssessmentModal
      :visible="sessionStore.showAssessmentModal"
      :report="sessionStore.latestAssessmentReport"
      :total-measures="sessionStore.parsedScore?.totalMeasures"
      @close="sessionStore.showAssessmentModal = false"
      @retry="
        sessionStore.showAssessmentModal = false;
        sessionStore.startSession();
      "
      @practice="
        sessionStore.showAssessmentModal = false;
        sessionStore.setMode('practice');
      "
      @drill-weak-zone="handleDrillWeakZone($event)"
      @open-archive="
        sessionStore.showAssessmentModal = false;
        uiStore.setMusicStandExpanded(false);
        router.push('/recordings');
      "
    />
  </div>
</template>

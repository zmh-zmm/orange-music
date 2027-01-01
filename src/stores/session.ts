import { defineStore } from 'pinia';
import { ref, shallowRef, computed } from 'vue';
import { ScoreFollower, type FollowerSnapshot } from '../engine/score/score-follower';
import {
  clampTransposeSemitones,
  transposeParsedScore,
} from '../engine/score/transpose';
import type { ScoreSectionBookmark } from '../data/score-catalog';
import type {
  AssessmentReport,
  HandPart,
  MidiSourceType,
  NoteEvent,
  NoteJudgment,
  ParsedScore,
  PlayMode,
  PracticeAdvanceMode,
  RecordingEvent,
  RecordingSession,
  ScoreNote,
  WeakMeasureZone,
} from '../engine/types';
import { engineRuntime, useDeviceStore } from './device';
import { useLibraryStore } from './library';

export const useSessionStore = defineStore('session', () => {
  const deviceStore = useDeviceStore();
  const libraryStore = useLibraryStore();

  const activeScoreId = ref<string>('builtin-twinkle');
  const activeCurriculumId = ref<string | undefined>(undefined);
  const rawParsedScore = shallowRef<ParsedScore | null>(null);
  const transposeSemitones = ref<number>(0);
  const scoreLoading = ref<boolean>(false);
  const scoreLoadError = ref<string | null>(null);
  const follower = shallowRef<ScoreFollower | null>(null);
  const practiceViewMounted = ref<boolean>(false);
  let practiceViewHasMounted = false;
  const recordedAssessmentNoteCount = ref<number>(0);
  let loadSeq = 0;

  const mode = ref<PlayMode>('practice');
  const practiceAdvanceMode = ref<PracticeAdvanceMode>('wait');
  const handFilter = ref<HandPart>('both');
  /** 练习模式发声开关（测评模式强行无视此项，绝对静音） */
  const practiceAudioEnabled = ref<boolean>(true);
  const metronomeEnabled = ref<boolean>(false);
  const practiceBpm = ref<number>(88);

  // A-B 选段循环（仅练习模式有效）
  const loopEnabled = ref<boolean>(false);
  const loopStartMeasure = ref<number>(1);
  const loopEndMeasure = ref<number>(4);

  // 运行态
  const isSessionActive = ref<boolean>(false);
  const isPaused = ref<boolean>(false);
  const isCountingIn = ref<boolean>(false);
  const countInNumber = ref<number>(0);
  const currentBeatInBar = ref<number>(1);
  const beatPulseSeq = ref<number>(0);
  const isAccentBeat = ref<boolean>(false);

  // 高频更新走浅层状态
  const currentStepIndex = ref<number>(0);
  const currentGlobalStepIndex = ref<number>(0);
  const totalSteps = ref<number>(0);
  const currentMeasureNumber = ref<number>(1);
  const progressRatio = ref<number>(0);
  const expectedNextNotes = shallowRef<ScoreNote[]>([]);
  const noteJudgments = shallowRef<Record<string, NoteJudgment>>({});
  const judgmentVersion = ref<number>(0);
  const judgmentResetSeq = ref<number>(0);
  const lastFeedback = shallowRef<FollowerSnapshot['lastFeedback']>(null);
  const correctPressCount = ref<number>(0);
  const wrongPressCount = ref<number>(0);

  // 测评结果弹窗与防空交信号
  const latestAssessmentReport = shallowRef<AssessmentReport | null>(null);
  const showAssessmentModal = ref<boolean>(false);
  const practiceCompleted = ref<boolean>(false);
  const demoPlayQueuedForAssessment = ref<boolean>(false);
  const emptyAssessmentRejectedSeq = ref<number>(0);

  // 录音流水（用于测评结束自动存档回放）
  let recordingStartMs = 0;
  let recordingEvents: RecordingEvent[] = [];
  let recordingPrimarySource: MidiSourceType = 'keyboard';
  let sessionUsedMockInput = false;
  let lastCountedFeedbackSeq = 0;
  let busNoteUnsub: (() => void) | null = null;
  let busCcUnsub: (() => void) | null = null;
  let busShortcutUnsub: (() => void) | null = null;
  let practiceTempoTimer: number | null = null;
  let tempoCurrentBeat = 0;
  let lastTempoTickMs = 0;
  let explicitSeekMeasure: number | null = null;

  const hasRecordedAssessmentNotes = computed(
    () =>
      mode.value === 'assessment' &&
      isSessionActive.value &&
      recordedAssessmentNoteCount.value > 0
  );

  const isAudioOutputActive = computed(() => {
    // 严格区分：测评模式强制完全无声！
    if (mode.value === 'assessment') return false;
    return practiceAudioEnabled.value;
  });

  // 测评模式强制锁回原调 (0)；切回练习模式自动恢复此前设好的移调值
  const effectiveTransposeSemitones = computed(() =>
    mode.value === 'assessment' ? 0 : transposeSemitones.value
  );

  const parsedScore = computed<ParsedScore | null>(() =>
    rawParsedScore.value
      ? transposeParsedScore(rawParsedScore.value, effectiveTransposeSemitones.value)
      : null
  );

  function syncAudioLock(): void {
    if (!practiceViewMounted.value && practiceViewHasMounted) {
      // 练琴台已卸载或正在离场：仅释放练琴测评硬静音并关闭练琴节拍器音频，
      // 严禁调用 deviceStore.setAudioAllowed(...) 或 setLowKeyShortcutsSuspended(...) 覆盖刚挂载的目标页（如琴房/练耳）！
      engineRuntime.instrument.setAssessmentHardMute(false);
      engineRuntime.metronome.setAudioEnabled(false);
      if (deviceStore.audioAllowed) {
        engineRuntime.instrument.setMuted(false);
      }
      return;
    }

    engineRuntime.instrument.setAssessmentHardMute(
      mode.value === 'assessment' && practiceViewMounted.value
    );
    deviceStore.setAudioAllowed(isAudioOutputActive.value);
    engineRuntime.metronome.setAudioEnabled(
      mode.value === 'practice' && metronomeEnabled.value
    );
    engineRuntime.inputBus.setLowKeyShortcutsSuspended(
      mode.value === 'assessment' && isSessionActive.value
    );
  }

  function setPracticeViewMounted(mounted: boolean): void {
    if (mounted) {
      practiceViewHasMounted = true;
    }
    practiceViewMounted.value = mounted;
    syncAudioLock();
  }

  function disposeBusSubscriptions(): void {
    busNoteUnsub?.();
    busNoteUnsub = null;
    busCcUnsub?.();
    busCcUnsub = null;
    busShortcutUnsub?.();
    busShortcutUnsub = null;
  }

  async function loadScore(scoreId: string, curriculumItemId?: string): Promise<boolean> {
    stopSession(false);
    const reqSeq = ++loadSeq;
    activeScoreId.value = scoreId;
    activeCurriculumId.value = curriculumItemId;
    scoreLoadError.value = null;

    let parsed = libraryStore.getParsedScore(scoreId);
    if (!parsed) {
      scoreLoading.value = true;
      try {
        parsed = await libraryStore.ensureScoreLoaded(scoreId);
      } finally {
        if (reqSeq === loadSeq) {
          scoreLoading.value = false;
        }
      }
    } else {
      scoreLoading.value = false;
    }

    // 竞态保护：连续快速切曲时丢弃过期的旧异步结果，杜绝串谱
    if (reqSeq !== loadSeq) return false;
    if (!parsed) {
      rawParsedScore.value = null;
      follower.value = null;
      totalSteps.value = 0;
      expectedNextNotes.value = [];
      noteJudgments.value = {};
      scoreLoadError.value = 'load-failed';
      return false;
    }

    rawParsedScore.value = parsed;
    transposeSemitones.value = 0;
    explicitSeekMeasure = null;
    practiceBpm.value = parsed.targetBpm;
    loopEnabled.value = false;
    loopStartMeasure.value = 1;
    loopEndMeasure.value = Math.min(parsed.totalMeasures, 4);
    if (mode.value === 'assessment') {
      handFilter.value = 'both';
    }
    syncAudioLock();
    rebuildFollower();
    return true;
  }

  function rebuildFollower(initialMeasure?: number): void {
    const score = parsedScore.value;
    if (!score) return;

    const isPractice = mode.value === 'practice';
    const f = new ScoreFollower({
      steps: score.steps,
      mode: mode.value,
      practiceAdvanceMode: isPractice ? practiceAdvanceMode.value : 'wait',
      handFilter: isPractice ? handFilter.value : 'both',
      startMeasure: isPractice && loopEnabled.value ? loopStartMeasure.value : undefined,
      endMeasure: isPractice && loopEnabled.value ? loopEndMeasure.value : undefined,
      loopEnabled: isPractice && loopEnabled.value,
      initialMeasure: isPractice && !loopEnabled.value ? initialMeasure : undefined,
      onLoopRestart: () => {
        if (practiceAdvanceMode.value === 'tempo') {
          tempoCurrentBeat = follower.value?.getCurrentStep()?.beatStart ?? 0;
          lastTempoTickMs = performance.now();
        }
      },
      onComplete: () => {
        if (mode.value === 'assessment') {
          void finishAssessment(false);
        } else {
          // 练习非循环模式完成后保持完成反馈并显示进入测评引导
          isSessionActive.value = false;
          practiceCompleted.value = true;
          expectedNextNotes.value = [];
          stopPracticeTempoLoop();
          engineRuntime.metronome.stop();
          deviceStore.stopMockPlayback();
        }
      },
    });

    follower.value = f;
    practiceCompleted.value = false;
    correctPressCount.value = 0;
    wrongPressCount.value = 0;
    applyFollowerSnapshot(f.getSnapshot());
  }

  function applyFollowerSnapshot(snap: FollowerSnapshot): void {
    currentStepIndex.value = snap.currentStepIndex;
    currentGlobalStepIndex.value = snap.currentGlobalStepIndex;
    totalSteps.value = snap.totalSteps;
    currentMeasureNumber.value = snap.currentMeasureNumber;
    progressRatio.value = snap.progressRatio;
    expectedNextNotes.value =
      practiceCompleted.value || snap.completed ? [] : snap.expectedNextNotes;
    noteJudgments.value = snap.noteJudgments;
    judgmentVersion.value = snap.judgmentVersion;
    judgmentResetSeq.value = snap.judgmentResetSeq;
    lastFeedback.value = snap.lastFeedback;
  }

  function getJudgmentChangesSince(sinceVersion: number) {
    return follower.value?.getJudgmentChangesSince(sinceVersion) ?? [];
  }

  function setMode(nextMode: PlayMode): void {
    if (mode.value === nextMode) return;
    stopSession(false);
    explicitSeekMeasure = null;
    mode.value = nextMode;
    if (nextMode === 'assessment') {
      // 测评模式强制全曲双手、目标原速、关闭声音与提示
      handFilter.value = 'both';
      loopEnabled.value = false;
      if (parsedScore.value) {
        practiceBpm.value = parsedScore.value.targetBpm;
      }
    }
    syncAudioLock();
    rebuildFollower();
  }

  function setPracticeAudioEnabled(enabled: boolean): void {
    practiceAudioEnabled.value = enabled;
    syncAudioLock();
  }

  function setMetronomeEnabled(enabled: boolean): void {
    metronomeEnabled.value = enabled;
    syncAudioLock();
    if (mode.value === 'practice' && isSessionActive.value) {
      if (enabled && !engineRuntime.metronome.isRunning()) {
        startMetronomeForMode(false);
      } else if (!enabled && engineRuntime.metronome.isRunning()) {
        engineRuntime.metronome.stop();
      }
    }
  }

  function setPracticeBpm(bpm: number): void {
    practiceBpm.value = Math.max(40, Math.min(180, bpm));
    engineRuntime.metronome.setBpm(practiceBpm.value);
  }

  function setHandFilter(hand: HandPart): void {
    if (mode.value === 'assessment' || handFilter.value === hand) return;
    stopSession(false);
    handFilter.value = hand;
    rebuildFollower();
  }

  function setPracticeAdvanceMode(adv: PracticeAdvanceMode): void {
    if (practiceAdvanceMode.value === adv) return;
    stopSession(false);
    practiceAdvanceMode.value = adv;
    rebuildFollower();
  }

  function setTransposeSemitones(semitones: number): void {
    if (mode.value !== 'practice') return;
    const clamped = clampTransposeSemitones(semitones);
    if (transposeSemitones.value === clamped) return;
    stopSession(false);
    transposeSemitones.value = clamped;
    rebuildFollower();
  }

  function setLoopRange(enabled: boolean, startM: number, endM: number): void {
    stopSession(false);
    loopEnabled.value = enabled;
    explicitSeekMeasure = null;
    const maxM = parsedScore.value?.totalMeasures ?? 1;
    loopStartMeasure.value = Math.max(1, Math.min(maxM, startM));
    loopEndMeasure.value = Math.max(loopStartMeasure.value, Math.min(maxM, endM));
    rebuildFollower();
  }

  /**
   * 长曲练习模式跳至指定小节（小节进度条或视窗分页导航；若模拟演示正在播放则无缝从新小节继续示范）
   */
  function seekToMeasure(measureNumber: number): void {
    if (mode.value !== 'practice' || !follower.value || !parsedScore.value) return;
    const clamped = Math.max(1, Math.min(parsedScore.value.totalMeasures, Math.round(measureNumber)));
    const wasMockPlaying = deviceStore.mockPlaying;
    explicitSeekMeasure = clamped;
    stopPracticeTempoLoop();
    deviceStore.stopMockPlayback();
    engineRuntime.synth.stopAll(true);
    practiceCompleted.value = false;
    const snap = follower.value.seekToMeasure(clamped);
    applyFollowerSnapshot(snap);
    tempoCurrentBeat = follower.value.getCurrentStep()?.beatStart ?? 0;
    lastTempoTickMs = performance.now();
    if (practiceAdvanceMode.value === 'tempo' && isSessionActive.value && !isPaused.value) {
      startPracticeTempoLoop();
    }
    if (wasMockPlaying && isSessionActive.value && !isPaused.value) {
      const score = parsedScore.value;
      const speedMult = practiceBpm.value / Math.max(1, score.targetBpm);
      deviceStore.startMockPlayback(score, {
        profileOverride: 'accurate',
        handFilter: handFilter.value,
        startMeasure: loopEnabled.value
          ? Math.max(loopStartMeasure.value, clamped)
          : clamped,
        endMeasure: loopEnabled.value ? loopEndMeasure.value : undefined,
        speedMultiplier: speedMult,
        initialDelayMs: 140,
        enableAutoPedal: true,
      });
    }
  }

  /**
   * 选择乐段书签：立即锁定为 A-B 循环区间并将光标定位至段首
   */
  function selectSectionBookmark(section: ScoreSectionBookmark): void {
    if (mode.value !== 'practice') {
      setMode('practice');
    }
    stopSession(false);
    setLoopRange(true, section.startMeasure, section.endMeasure);
  }

  /**
   * 退出乐段/循环，恢复全曲练习
   */
  function clearLoopToFullScore(): void {
    if (!parsedScore.value) return;
    stopSession(false);
    explicitSeekMeasure = null;
    loopEnabled.value = false;
    loopStartMeasure.value = 1;
    loopEndMeasure.value = Math.min(parsedScore.value.totalMeasures, 4);
    rebuildFollower();
  }

  /**
   * 快捷降速倍率档位（50% / 70% / 85% / 100%）
   */
  function setSpeedRatio(ratio: number): void {
    const score = parsedScore.value;
    if (!score || mode.value === 'assessment') return;
    setPracticeBpm(Math.round(score.targetBpm * ratio));
  }

  /**
   * 从曲馆或课程详情页按乐段直达练习：仅练习模式锁定该段 A-B 循环并设好起手建议速度
   */
  function applyPracticeSectionLaunch(
    section: ScoreSectionBookmark,
    speedRatio?: number
  ): void {
    if (mode.value !== 'practice') return;
    selectSectionBookmark(section);
    if (
      typeof speedRatio === 'number' &&
      Number.isFinite(speedRatio) &&
      speedRatio > 0 &&
      speedRatio <= 1
    ) {
      setSpeedRatio(speedRatio);
    }
  }

  /**
   * 测评结束后的「薄弱小节一键回炉特训」闭环：
   * 切回练习模式 -> 开启 A-B 循环锁定薄弱区间 -> 设 75% 慢速（不低于 40 BPM）-> 光标就位
   */
  function startWeakZoneDrill(zone: WeakMeasureZone): void {
    stopSession(false);
    showAssessmentModal.value = false;
    mode.value = 'practice';
    handFilter.value = 'both';
    loopEnabled.value = true;
    const maxM = parsedScore.value?.totalMeasures ?? zone.endMeasure;
    loopStartMeasure.value = Math.max(1, Math.min(maxM, zone.startMeasure));
    loopEndMeasure.value = Math.max(loopStartMeasure.value, Math.min(maxM, zone.endMeasure));
    const targetBpm = parsedScore.value?.targetBpm ?? 88;
    setPracticeBpm(Math.max(40, Math.round(targetBpm * 0.75)));
    syncAudioLock();
    rebuildFollower();
  }

  function ensureBusSubscriptions(): void {
    if (!busNoteUnsub) {
      busNoteUnsub = engineRuntime.inputBus.onNote((ev) => {
        handleIncomingNote(ev);
      });
    }
    if (!busCcUnsub) {
      busCcUnsub = engineRuntime.inputBus.onControlChange((cc) => {
        if (
          mode.value === 'assessment' &&
          isSessionActive.value &&
          !isCountingIn.value &&
          !isPaused.value
        ) {
          recordingEvents.push({
            type: 'cc',
            controller: cc.controller,
            value: cc.value,
            offsetMs: Math.max(0, Math.round(cc.timestampMs - recordingStartMs)),
          });
        }
      });
    }
    if (!busShortcutUnsub) {
      busShortcutUnsub = engineRuntime.inputBus.onShortcut((sc) => {
        if (mode.value === 'assessment' && sc.action === 'pause') {
          return;
        }
        if (
          mode.value === 'assessment' &&
          isSessionActive.value &&
          (sc.action === 'restart' || sc.action === 'toggle-mode')
        ) {
          return;
        }
        if (sc.action === 'restart') {
          restartSession();
        } else if (sc.action === 'pause') {
          togglePause();
        } else if (sc.action === 'toggle-mode') {
          setMode(mode.value === 'practice' ? 'assessment' : 'practice');
        }
      });
    }
  }

  function startMetronomeForMode(withCountIn: boolean): void {
    const score = parsedScore.value;
    if (!score) return;

    const beatsPerBar = score.timeSignature.beats;
    const isAssessment = mode.value === 'assessment';
    const bpm = isAssessment ? score.targetBpm : practiceBpm.value;

    engineRuntime.metronome.start({
      bpm,
      beatsPerBar,
      // 核心底线：测评模式绝对静音，纯视觉节拍器
      audioEnabled: !isAssessment && metronomeEnabled.value,
      countInBeats: withCountIn ? 4 : 0,
      onTick: (tick) => {
        currentBeatInBar.value = tick.beatInBar;
        isAccentBeat.value = tick.isAccent;
        beatPulseSeq.value += 1;
        if (tick.isCountIn) {
          isCountingIn.value = true;
          countInNumber.value = tick.countInNumber;
        }
      },
      onCountInComplete: () => {
        isCountingIn.value = false;
        countInNumber.value = 0;
        recordingStartMs = performance.now();
        if (demoPlayQueuedForAssessment.value && parsedScore.value) {
          demoPlayQueuedForAssessment.value = false;
          deviceStore.startMockPlayback(parsedScore.value, {
            initialDelayMs: 60,
            enableAutoPedal: false,
          });
        }
      },
    });
  }

  function startPracticeTempoLoop(): void {
    stopPracticeTempoLoop();
    if (mode.value !== 'practice' || practiceAdvanceMode.value !== 'tempo') return;
    tempoCurrentBeat = follower.value?.getCurrentStep()?.beatStart ?? 0;
    lastTempoTickMs = performance.now();

    practiceTempoTimer = window.setInterval(() => {
      const now = performance.now();
      if (!isSessionActive.value || isPaused.value || !follower.value) {
        lastTempoTickMs = now;
        return;
      }
      const dtSec = Math.max(0, Math.min(0.25, (now - lastTempoTickMs) / 1000));
      lastTempoTickMs = now;
      tempoCurrentBeat += dtSec * (practiceBpm.value / 60);
      follower.value.advanceToBeat(tempoCurrentBeat);
      const snap = follower.value.getSnapshot();
      if (
        snap.currentStepIndex !== currentStepIndex.value ||
        snap.judgmentVersion !== judgmentVersion.value
      ) {
        applyFollowerSnapshot(snap);
      }
    }, 40);
  }

  function stopPracticeTempoLoop(): void {
    if (practiceTempoTimer !== null) {
      window.clearInterval(practiceTempoTimer);
      practiceTempoTimer = null;
    }
  }

  function startSession(options?: { withMockAutoPlay?: boolean; restartFromBeginning?: boolean }): void {
    engineRuntime.instrument.unlockSync();
    engineRuntime.metronome.unlockSync();
    const score = parsedScore.value;
    if (!score) return;

    deviceStore.initDrivers(libraryStore.settings.keyboardOctaveShift);
    ensureBusSubscriptions();
    const startFromSeekMeasure =
      !options?.restartFromBeginning &&
      mode.value === 'practice' &&
      !loopEnabled.value &&
      !practiceCompleted.value &&
      explicitSeekMeasure !== null &&
      explicitSeekMeasure > 1
        ? explicitSeekMeasure
        : undefined;
    stopSession(false);
    rebuildFollower(startFromSeekMeasure);

    isPaused.value = false;
    practiceCompleted.value = false;
    isSessionActive.value = true;
    recordingEvents = [];
    recordedAssessmentNoteCount.value = 0;
    lastCountedFeedbackSeq = 0;
    sessionUsedMockInput = Boolean(options?.withMockAutoPlay);
    recordingStartMs = performance.now();
    syncAudioLock();
    recordingPrimarySource = deviceStore.bleConnected
      ? 'ble'
      : deviceStore.usbConnected
        ? 'usb'
        : deviceStore.mockBleConnected || options?.withMockAutoPlay
          ? 'mock-ble'
          : 'keyboard';

    if (mode.value === 'assessment') {
      // 测评模式：开弹前 4 拍纯视觉预备倒数 + 全程无声
      isCountingIn.value = true;
      countInNumber.value = 4;
      demoPlayQueuedForAssessment.value = Boolean(options?.withMockAutoPlay);
      startMetronomeForMode(true);
    } else {
      isCountingIn.value = false;
      countInNumber.value = 0;
      if (metronomeEnabled.value) {
        startMetronomeForMode(false);
      }
      if (practiceAdvanceMode.value === 'tempo') {
        startPracticeTempoLoop();
      }
      if (options?.withMockAutoPlay) {
        const speedMult = practiceBpm.value / Math.max(1, score.targetBpm);
        const startM = loopEnabled.value
          ? loopStartMeasure.value
          : startFromSeekMeasure;
        deviceStore.startMockPlayback(score, {
          profileOverride: 'accurate',
          handFilter: handFilter.value,
          startMeasure: startM,
          endMeasure: loopEnabled.value ? loopEndMeasure.value : undefined,
          speedMultiplier: speedMult,
          initialDelayMs: 180,
          enableAutoPedal: true,
        });
      }
    }
  }

  function restartSession(): void {
    const wasMock = deviceStore.mockPlaying;
    explicitSeekMeasure = null;
    startSession({ withMockAutoPlay: wasMock, restartFromBeginning: true });
  }

  function togglePause(): void {
    if (!isSessionActive.value || mode.value === 'assessment') return;
    isPaused.value = !isPaused.value;
    if (isPaused.value) {
      engineRuntime.metronome.stop();
      deviceStore.stopMockPlayback();
    } else {
      lastTempoTickMs = performance.now();
      if (metronomeEnabled.value) {
        startMetronomeForMode(false);
      }
    }
  }

  function stopSession(finalizeAssessmentIfActive = false): void {
    if (
      finalizeAssessmentIfActive &&
      mode.value === 'assessment' &&
      isSessionActive.value
    ) {
      void finishAssessment(true);
      return;
    }

    isSessionActive.value = false;
    isPaused.value = false;
    isCountingIn.value = false;
    countInNumber.value = 0;
    demoPlayQueuedForAssessment.value = false;
    recordedAssessmentNoteCount.value = 0;
    stopPracticeTempoLoop();
    engineRuntime.metronome.stop();
    deviceStore.stopMockPlayback();
    engineRuntime.synth.stopAll(true);
    syncAudioLock();
  }

  function handleIncomingNote(event: NoteEvent): void {
    ensureBusSubscriptions();

    // 仅在练琴视图活跃挂载时响应直接弹琴自动激活练习，避免离开页面后后台误启动节拍器
    if (
      !isSessionActive.value &&
      practiceViewMounted.value &&
      mode.value === 'practice' &&
      event.type === 'noteOn'
    ) {
      isSessionActive.value = true;
      syncAudioLock();
      if (metronomeEnabled.value && !engineRuntime.metronome.isRunning()) {
        startMetronomeForMode(false);
      }
      if (practiceAdvanceMode.value === 'tempo' && practiceTempoTimer === null) {
        startPracticeTempoLoop();
      }
    }

    if (!isSessionActive.value || isPaused.value || isCountingIn.value) {
      return;
    }

    if (event.source === 'mock-ble') {
      sessionUsedMockInput = true;
    }

    // 测评模式下记录完整 MIDI 事件流用于演奏档案回放
    if (mode.value === 'assessment') {
      if (recordingEvents.length === 0) {
        recordingStartMs = event.timestampMs;
        recordingPrimarySource = event.source;
      }
      recordingEvents.push({
        type: event.type,
        midi: event.midi,
        velocity: event.velocity,
        offsetMs: Math.max(0, Math.round(event.timestampMs - recordingStartMs)),
      });
      if (event.type === 'noteOn' && event.velocity > 0) {
        recordedAssessmentNoteCount.value += 1;
      }
    }

    if (!follower.value || event.type !== 'noteOn') return;
    const snap = follower.value.handleNoteEvent(event);
    if (snap.lastFeedback && snap.feedbackSeq !== lastCountedFeedbackSeq) {
      lastCountedFeedbackSeq = snap.feedbackSeq;
      if (snap.lastFeedback.judgment === 'correct') {
        correctPressCount.value += 1;
      } else {
        wrongPressCount.value += 1;
      }
    }
    applyFollowerSnapshot(snap);
  }

  async function finishAssessment(stoppedEarly: boolean): Promise<boolean> {
    if (!follower.value || !parsedScore.value) return false;

    const validNoteOnCount = recordingEvents.filter((e) => e.type === 'noteOn').length;
    const isDemo = sessionUsedMockInput;

    isSessionActive.value = false;
    isPaused.value = false;
    isCountingIn.value = false;
    countInNumber.value = 0;
    demoPlayQueuedForAssessment.value = false;
    recordedAssessmentNoteCount.value = 0;
    stopPracticeTempoLoop();
    engineRuntime.metronome.stop();
    deviceStore.stopMockPlayback();
    engineRuntime.synth.stopAll(true);
    syncAudioLock();

    // 0 音符防空交保护：严禁生成 0 分/0★ 脏报告污染首页指标与雷达图
    if (validNoteOnCount === 0) {
      recordingEvents = [];
      showAssessmentModal.value = false;
      emptyAssessmentRejectedSeq.value += 1;
      rebuildFollower();
      return false;
    }

    if (stoppedEarly) {
      follower.value.finalizeRemainingAsMissed();
    }

    const perf = follower.value.getMatchedPerformanceData();
    const expectedNotes = follower.value.getAllExpectedNotes();
    const score = parsedScore.value;

    const { evaluatePerformance } = await import('../engine/evaluator/scorer');
    const report: AssessmentReport = {
      ...evaluatePerformance({
        scoreId: score.id,
        scoreTitle: score.title,
        curriculumItemId: activeCurriculumId.value,
        targetBpm: score.targetBpm,
        expectedNotes,
        playedRecords: perf.playedRecords,
        mistakes: perf.mistakes,
        noteJudgments: perf.noteJudgments,
      }),
      isDemo,
    };

    const lastOffset = recordingEvents[recordingEvents.length - 1]?.offsetMs ?? 1000;
    const recording: RecordingSession = {
      id: `rec-${report.createdAt}-${Math.random().toString(36).slice(2, 6)}`,
      reportId: report.id,
      kind: 'assessment',
      scoreId: score.id,
      scoreTitle: score.title,
      createdAt: report.createdAt,
      durationMs: Math.max(1000, lastOffset + 350),
      targetBpm: score.targetBpm,
      detectedBpm: report.detectedBpm,
      overallScore: report.overallScore,
      stars: report.stars,
      source: recordingPrimarySource,
      events: [...recordingEvents],
      isDemo,
    };

    latestAssessmentReport.value = report;
    showAssessmentModal.value = true;

    try {
      await libraryStore.saveAssessmentOutcome(report, recording);
    } catch {
      // 存储配额/私密模式兜底：报告弹窗仍可完整呈现
    }
    return true;
  }

  function playPracticeDemoNote(): void {
    engineRuntime.instrument.unlockSync();
    if (mode.value === 'assessment') return;
    syncAudioLock();
    const notes = expectedNextNotes.value;
    if (notes.length === 0) return;
    void engineRuntime.synth.unlock();
    for (const n of notes) {
      engineRuntime.synth.playDemoNote(n.midi, Math.min(0.8, n.durationSec), 84);
    }
  }

  return {
    activeScoreId,
    activeCurriculumId,
    parsedScore,
    transposeSemitones,
    effectiveTransposeSemitones,
    scoreLoading,
    scoreLoadError,
    follower,
    mode,
    practiceAdvanceMode,
    handFilter,
    practiceAudioEnabled,
    metronomeEnabled,
    practiceBpm,
    loopEnabled,
    loopStartMeasure,
    loopEndMeasure,
    isSessionActive,
    isPaused,
    isCountingIn,
    countInNumber,
    currentBeatInBar,
    beatPulseSeq,
    isAccentBeat,
    currentStepIndex,
    currentGlobalStepIndex,
    totalSteps,
    currentMeasureNumber,
    progressRatio,
    expectedNextNotes,
    noteJudgments,
    judgmentVersion,
    judgmentResetSeq,
    getJudgmentChangesSince,
    lastFeedback,
    correctPressCount,
    wrongPressCount,
    latestAssessmentReport,
    showAssessmentModal,
    practiceCompleted,
    emptyAssessmentRejectedSeq,
    isAudioOutputActive,
    hasRecordedAssessmentNotes,
    loadScore,
    rebuildFollower,
    setPracticeViewMounted,
    disposeBusSubscriptions,
    handleIncomingNote,
    setMode,
    setPracticeAudioEnabled,
    setMetronomeEnabled,
    setPracticeBpm,
    setHandFilter,
    setPracticeAdvanceMode,
    setTransposeSemitones,
    setLoopRange,
    seekToMeasure,
    selectSectionBookmark,
    applyPracticeSectionLaunch,
    clearLoopToFullScore,
    setSpeedRatio,
    startWeakZoneDrill,
    startSession,
    restartSession,
    togglePause,
    stopSession,
    finishAssessment,
    ensureBusSubscriptions,
    playPracticeDemoNote,
    syncAudioLock,
  };
});

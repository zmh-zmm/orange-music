import type {
  HandPart,
  MistakeDetail,
  NoteEvent,
  NoteJudgment,
  PlayMode,
  PracticeAdvanceMode,
  ScoreNote,
  ScoreStep,
} from '../types';
import { midiToPitchName } from './musicxml-parser';

export interface FollowerStepView {
  stepIndex: number;
  globalStepIndex: number;
  beatStart: number;
  measureIndex: number;
  measureNumber: number;
  notes: ScoreNote[];
}

export interface FollowerSnapshot {
  mode: PlayMode;
  currentStepIndex: number;
  currentGlobalStepIndex: number;
  totalSteps: number;
  currentMeasureNumber: number;
  progressRatio: number;
  completed: boolean;
  /** 练习模式下待弹音符（测评模式永远返回空数组，绝不提前提示） */
  expectedNextNotes: ScoreNote[];
  /** 每个音符的实时判色状态（零拷贝引用） */
  noteJudgments: Record<string, NoteJudgment>;
  /** 本次事件刚变更的音符判色列表，供渲染器 O(1) 增量更新 */
  dirtyJudgments: Array<{ noteId: string; judgment: NoteJudgment }>;
  /** 判色日志单调版本号（结合 judgmentResetSeq 实现帧合并增量更新） */
  judgmentVersion: number;
  /** 重置 / 跳小节版本号（变化时代表需要全量重刷谱面判色） */
  judgmentResetSeq: number;
  /** 本次即时反馈（用于屏幕琴键瞬时亮绿/亮红） */
  lastFeedback: {
    midi: number;
    judgment: 'correct' | 'wrong';
    timestampMs: number;
  } | null;
  /** 单调递增反馈序号（根治同 timestampMs 批量和弦重复计数） */
  feedbackSeq: number;
}

export interface ScoreFollowerOptions {
  steps: ScoreStep[];
  mode: PlayMode;
  practiceAdvanceMode?: PracticeAdvanceMode;
  handFilter?: HandPart;
  startMeasure?: number;
  endMeasure?: number;
  loopEnabled?: boolean;
  initialMeasure?: number;
  onStepAdvance?: (step: FollowerStepView, prevStep: FollowerStepView | null) => void;
  onNoteJudged?: (noteId: string, judgment: NoteJudgment, midi: number) => void;
  onLoopRestart?: () => void;
  onComplete?: () => void;
}

/**
 * 乐谱跟随状态机（纯 TS）
 * - 练习模式：支持「等待弹对才推进」和「定速推进」，支持单手过滤与 A-B 循环
 * - 测评模式：随弹奏速度动态推进（你快它快，你停它停；允许跳音容错并标记漏弹灰），绝不提前提示待弹音符
 */
export class ScoreFollower {
  private filteredSteps: FollowerStepView[] = [];
  private mode: PlayMode;
  private practiceAdvanceMode: PracticeAdvanceMode;
  private handFilter: HandPart;
  private loopEnabled: boolean;

  private currentStepIdx = 0;
  private currentStepMatchedNoteIds = new Set<string>();
  private noteJudgments = new Map<string, NoteJudgment>();
  private noteJudgmentsObj: Record<string, NoteJudgment> = {};
  private judgmentLog: Array<{ noteId: string; judgment: NoteJudgment }> = [];
  private lastDirtyBatch: Array<{ noteId: string; judgment: NoteJudgment }> = [];
  private judgmentResetSeq = 0;
  private pendingAheadQueue: Array<{
    stepIdx: number;
    note: ScoreNote;
    event: NoteEvent;
    tentativeJudgmentNoteId?: string | null;
  }> = [];
  private pendingAssessRealignQueue: Array<{
    stepIdx: number;
    note: ScoreNote;
    event: NoteEvent;
    tentativePlayedIdx: number;
    tentativeMistakeIdx: number | null;
    tentativeJudgmentNoteId: string | null;
  }> = [];

  // 测评统计流水
  private sessionStartTimeMs: number | null = null;
  private playedEvents: Array<{
    midi: number;
    velocity: number;
    timestampMs: number;
    matchedNote?: ScoreNote;
    judgment: 'correct' | 'wrong';
  }> = [];
  private mistakes: MistakeDetail[] = [];

  private callbacks: Pick<
    ScoreFollowerOptions,
    'onStepAdvance' | 'onNoteJudged' | 'onLoopRestart' | 'onComplete'
  >;
  private completed = false;
  private lastFeedback: FollowerSnapshot['lastFeedback'] = null;
  private feedbackSeq = 0;

  private recordFeedback(
    midi: number,
    judgment: 'correct' | 'wrong',
    timestampMs: number
  ): void {
    this.feedbackSeq += 1;
    this.lastFeedback = { midi, judgment, timestampMs };
  }

  constructor(options: ScoreFollowerOptions) {
    this.mode = options.mode;
    this.practiceAdvanceMode = options.practiceAdvanceMode ?? 'wait';
    this.handFilter = options.handFilter ?? 'both';
    this.loopEnabled = options.loopEnabled ?? false;
    this.callbacks = {
      onStepAdvance: options.onStepAdvance,
      onNoteJudged: options.onNoteJudged,
      onLoopRestart: options.onLoopRestart,
      onComplete: options.onComplete,
    };

    this.buildFilteredSteps(options.steps, options.startMeasure, options.endMeasure);
    this.reset();
    if (options.initialMeasure && options.initialMeasure > 1) {
      this.seekToMeasure(options.initialMeasure);
    }
  }

  private buildFilteredSteps(
    steps: ScoreStep[],
    startMeasure?: number,
    endMeasure?: number
  ): void {
    const out: FollowerStepView[] = [];
    for (const step of steps) {
      if (startMeasure && step.measureNumber < startMeasure) continue;
      if (endMeasure && step.measureNumber > endMeasure) continue;

      const notes = step.notes.filter((n) => {
        if (this.handFilter === 'both') return true;
        return n.hand === this.handFilter;
      });
      if (notes.length > 0) {
        out.push({
          stepIndex: out.length,
          globalStepIndex: step.stepIndex,
          beatStart: step.beatStart,
          measureIndex: step.measureIndex,
          measureNumber: step.measureNumber,
          notes,
        });
      }
    }
    this.filteredSteps = out;
  }

  private setNoteJudgment(noteId: string, judgment: NoteJudgment): void {
    const prev = this.noteJudgments.get(noteId);
    this.noteJudgments.set(noteId, judgment);
    this.noteJudgmentsObj[noteId] = judgment;
    if (prev !== judgment) {
      const entry = { noteId, judgment };
      this.judgmentLog.push(entry);
      this.lastDirtyBatch.push(entry);
    }
  }

  getJudgmentChangesSince(sinceVersion: number): Array<{ noteId: string; judgment: NoteJudgment }> {
    return this.judgmentLog.slice(Math.max(0, sinceVersion));
  }

  reset(): void {
    this.currentStepIdx = 0;
    this.currentStepMatchedNoteIds.clear();
    this.noteJudgments.clear();
    this.noteJudgmentsObj = {};
    for (const step of this.filteredSteps) {
      for (const n of step.notes) {
        this.noteJudgments.set(n.id, 'pending');
        this.noteJudgmentsObj[n.id] = 'pending';
      }
    }
    this.judgmentLog = [];
    this.lastDirtyBatch = [];
    this.judgmentResetSeq += 1;
    this.pendingAheadQueue = [];
    this.pendingAssessRealignQueue = [];
    this.sessionStartTimeMs = null;
    this.playedEvents = [];
    this.mistakes = [];
    this.completed = this.filteredSteps.length === 0;
    this.lastFeedback = null;
  }

  /**
   * 跳转定位到指定小节（主要用于长难曲练习模式下的小节进度条拖拽与乐段跳转）
   */
  seekToMeasure(measureNumber: number): FollowerSnapshot {
    if (this.filteredSteps.length === 0) {
      return this.getSnapshot();
    }
    const targetIdx = this.filteredSteps.findIndex((s) => s.measureNumber >= measureNumber);
    const resolvedIdx = targetIdx >= 0 ? targetIdx : this.filteredSteps.length - 1;
    const prev = this.filteredSteps[this.currentStepIdx] ?? null;

    this.currentStepIdx = resolvedIdx;
    this.currentStepMatchedNoteIds.clear();
    this.noteJudgments.clear();
    this.noteJudgmentsObj = {};
    for (const step of this.filteredSteps) {
      for (const n of step.notes) {
        this.noteJudgments.set(n.id, 'pending');
        this.noteJudgmentsObj[n.id] = 'pending';
      }
    }
    this.judgmentLog = [];
    this.lastDirtyBatch = [];
    this.judgmentResetSeq += 1;
    this.pendingAheadQueue = [];
    this.pendingAssessRealignQueue = [];
    this.sessionStartTimeMs = null;
    this.playedEvents = [];
    this.mistakes = [];
    this.completed = false;
    this.lastFeedback = null;

    const next = this.filteredSteps[this.currentStepIdx];
    if (next && next !== prev) {
      this.callbacks.onStepAdvance?.(next, prev);
    }
    return this.getSnapshot();
  }

  getFilteredSteps(): FollowerStepView[] {
    return this.filteredSteps;
  }

  getAllExpectedNotes(): ScoreNote[] {
    return this.filteredSteps.flatMap((s) => s.notes);
  }

  getCurrentStep(): FollowerStepView | null {
    return this.filteredSteps[this.currentStepIdx] ?? null;
  }

  getMatchedPerformanceData(): {
    playedRecords: Array<{
      midi: number;
      velocity: number;
      timestampMs: number;
      matchedNote?: ScoreNote;
      judgment: 'correct' | 'wrong';
    }>;
    noteJudgments: Map<string, NoteJudgment>;
    mistakes: MistakeDetail[];
    startTimeMs: number;
    endTimeMs: number;
  } {
    const startTimeMs = this.sessionStartTimeMs ?? 0;
    const lastPlayed = this.playedEvents[this.playedEvents.length - 1];
    const endTimeMs = lastPlayed ? lastPlayed.timestampMs : startTimeMs;
    return {
      playedRecords: [...this.playedEvents],
      noteJudgments: new Map(this.noteJudgments),
      mistakes: [...this.mistakes],
      startTimeMs,
      endTimeMs,
    };
  }

  /**
   * 练习「定速推进」模式下，由外部节拍器/播放头按时间推进调用，
   * 将当前拍位之前尚未完成的步进推进过去
   */
  advanceToBeat(currentBeat: number): void {
    if (this.mode !== 'practice' || this.practiceAdvanceMode !== 'tempo' || this.completed) {
      return;
    }
    this.lastDirtyBatch = [];

    while (this.currentStepIdx < this.filteredSteps.length) {
      const step = this.filteredSteps[this.currentStepIdx];
      if (step.beatStart <= currentBeat + 0.05) {
        const allMatched = step.notes.every((n) => this.currentStepMatchedNoteIds.has(n.id));
        if (!allMatched && step.beatStart + 0.45 < currentBeat) {
          // 已经明显走过该步进拍位，标记未弹到的音符为 missed 并推进光标
          const prevStepIdx = this.currentStepIdx;
          this.markRemainingAsMissed(step);
          this.moveNextStep();
          if (this.currentStepIdx <= prevStepIdx) {
            break;
          }
        } else {
          break;
        }
      } else {
        break;
      }
    }
  }

  private commitLookaheadRecovery(
    currentStep: FollowerStepView,
    lookIdx: number,
    futureMatch: ScoreNote,
    event: NoteEvent,
    priorHits: Array<{ stepIdx: number; note: ScoreNote; event: NoteEvent }> = []
  ): FollowerSnapshot {
    const prematchedIds = new Set<string>(priorHits.map((h) => h.note.id));
    prematchedIds.add(futureMatch.id);

    // 先处理先序前瞻已命中的音符，再将其余未弹到的步进音符标灰为 missed
    for (const hit of priorHits) {
      this.setNoteJudgment(hit.note.id, 'correct');
      this.callbacks.onNoteJudged?.(hit.note.id, 'correct', hit.event.midi);
      this.playedEvents.push({
        midi: hit.event.midi,
        velocity: hit.event.velocity,
        timestampMs: hit.event.timestampMs,
        matchedNote: hit.note,
        judgment: 'correct',
      });
    }

    for (let skipIdx = this.currentStepIdx; skipIdx < lookIdx; skipIdx++) {
      const skippedStep = this.filteredSteps[skipIdx];
      for (const note of skippedStep.notes) {
        if (skipIdx === this.currentStepIdx && this.currentStepMatchedNoteIds.has(note.id)) {
          continue;
        }
        if (prematchedIds.has(note.id)) {
          continue;
        }
        const prevJudgment = this.noteJudgments.get(note.id);
        if (prevJudgment !== 'correct' && prevJudgment !== 'wrong') {
          this.setNoteJudgment(note.id, 'missed');
          this.callbacks.onNoteJudged?.(note.id, 'missed', note.midi);
          this.mistakes.push({
            measureNumber: skippedStep.measureNumber,
            expectedMidi: note.midi,
            expectedPitch: note.pitchName,
            kind: 'missed-note',
            beatStart: skippedStep.beatStart,
          });
        }
      }
    }

    const futureStep = this.filteredSteps[lookIdx];
    this.currentStepIdx = lookIdx;
    this.currentStepMatchedNoteIds.clear();
    for (const hit of priorHits) {
      if (hit.stepIdx === lookIdx) {
        this.currentStepMatchedNoteIds.add(hit.note.id);
      }
    }
    this.currentStepMatchedNoteIds.add(futureMatch.id);
    this.setNoteJudgment(futureMatch.id, 'correct');
    this.callbacks.onNoteJudged?.(futureMatch.id, 'correct', event.midi);
    this.playedEvents.push({
      midi: event.midi,
      velocity: event.velocity,
      timestampMs: event.timestampMs,
      matchedNote: futureMatch,
      judgment: 'correct',
    });
    this.recordFeedback(event.midi, 'correct', event.timestampMs);
    this.pendingAheadQueue = [];
    this.pendingAssessRealignQueue = [];

    const futureDone = futureStep.notes.every((n) => this.currentStepMatchedNoteIds.has(n.id));
    if (futureDone) {
      this.moveNextStep();
    } else {
      this.callbacks.onStepAdvance?.(futureStep, currentStep);
    }
    return this.getSnapshot();
  }

  handleNoteEvent(event: NoteEvent): FollowerSnapshot {
    if (event.type !== 'noteOn' || event.velocity <= 0 || this.completed) {
      return this.getSnapshot();
    }

    this.lastDirtyBatch = [];

    if (this.sessionStartTimeMs === null) {
      this.sessionStartTimeMs = event.timestampMs;
    }

    const currentStep = this.filteredSteps[this.currentStepIdx];
    if (!currentStep) {
      this.completed = true;
      return this.getSnapshot();
    }

    // 1. 先检查是否命中当前步进中尚未匹配的预期音符
    const matchedInCurrent = currentStep.notes.find(
      (n) => n.midi === event.midi && !this.currentStepMatchedNoteIds.has(n.id)
    );

    if (matchedInCurrent) {
      this.pendingAheadQueue = [];
      this.pendingAssessRealignQueue = [];
      this.currentStepMatchedNoteIds.add(matchedInCurrent.id);
      this.setNoteJudgment(matchedInCurrent.id, 'correct');
      this.callbacks.onNoteJudged?.(matchedInCurrent.id, 'correct', event.midi);
      this.playedEvents.push({
        midi: event.midi,
        velocity: event.velocity,
        timestampMs: event.timestampMs,
        matchedNote: matchedInCurrent,
        judgment: 'correct',
      });
      this.recordFeedback(event.midi, 'correct', event.timestampMs);

      // 检查当前步进是否全部匹配完成（含双手/和弦多音）
      const stepDone = currentStep.notes.every((n) => this.currentStepMatchedNoteIds.has(n.id));
      if (stepDone) {
        this.moveNextStep();
      }
      return this.getSnapshot();
    }

    // 2A. 测评随速模式两级自适应重对齐：
    // - 近距前瞻（+1..+2 步）：单音命中立即对齐
    // - 远距滑窗重对齐（+3..+12 步）：连续 2 音按非递减步进命中（且非同一音符 ID）确认跳位并回撤暂存错音
    let pendingAssessCandidate: {
      stepIdx: number;
      note: ScoreNote;
      event: NoteEvent;
    } | null = null;

    if (this.mode === 'assessment') {
      const nearLimit = Math.min(this.filteredSteps.length - 1, this.currentStepIdx + 2);
      for (let lookIdx = this.currentStepIdx + 1; lookIdx <= nearLimit; lookIdx++) {
        const futureStep = this.filteredSteps[lookIdx];
        const futureMatch = futureStep.notes.find((n) => n.midi === event.midi);
        if (futureMatch) {
          return this.commitLookaheadRecovery(currentStep, lookIdx, futureMatch, event);
        }
      }

      const farStart = this.currentStepIdx + 3;
      const farBaseEnd = Math.min(this.filteredSteps.length - 1, this.currentStepIdx + 12);

      if (this.pendingAssessRealignQueue.length >= 1) {
        const prevCandidate =
          this.pendingAssessRealignQueue[this.pendingAssessRealignQueue.length - 1];
        const searchEnd = Math.min(
          this.filteredSteps.length - 1,
          Math.max(farBaseEnd, prevCandidate.stepIdx + 2)
        );
        let foundSecond: { stepIdx: number; note: ScoreNote } | null = null;

        for (let lookIdx = prevCandidate.stepIdx; lookIdx <= searchEnd; lookIdx++) {
          const futureStep = this.filteredSteps[lookIdx];
          const futureMatch = futureStep.notes.find(
            (n) => n.midi === event.midi && n.id !== prevCandidate.note.id
          );
          if (futureMatch) {
            foundSecond = { stepIdx: lookIdx, note: futureMatch };
            break;
          }
        }

        if (foundSecond) {
          if (
            prevCandidate.tentativePlayedIdx >= 0 &&
            prevCandidate.tentativePlayedIdx < this.playedEvents.length
          ) {
            this.playedEvents.splice(prevCandidate.tentativePlayedIdx, 1);
          }
          if (
            prevCandidate.tentativeMistakeIdx !== null &&
            prevCandidate.tentativeMistakeIdx >= 0 &&
            prevCandidate.tentativeMistakeIdx < this.mistakes.length
          ) {
            this.mistakes.splice(prevCandidate.tentativeMistakeIdx, 1);
          }
          if (prevCandidate.tentativeJudgmentNoteId) {
            this.setNoteJudgment(prevCandidate.tentativeJudgmentNoteId, 'pending');
          }
          return this.commitLookaheadRecovery(
            currentStep,
            foundSecond.stepIdx,
            foundSecond.note,
            event,
            [
              {
                stepIdx: prevCandidate.stepIdx,
                note: prevCandidate.note,
                event: prevCandidate.event,
              },
            ]
          );
        }

        // 未能在下一击命中前方递增步进：清空远距挂起队列，按正常错音处理
        this.pendingAssessRealignQueue = [];
      } else if (farStart <= farBaseEnd) {
        for (let lookIdx = farStart; lookIdx <= farBaseEnd; lookIdx++) {
          const futureStep = this.filteredSteps[lookIdx];
          const futureMatch = futureStep.notes.find((n) => n.midi === event.midi);
          if (futureMatch) {
            pendingAssessCandidate = { stepIdx: lookIdx, note: futureMatch, event };
            break;
          }
        }
      }
    }

    // 2B. 练习等待模式防死锁纠偏：
    // - 模拟演示流（mock-ble）漏音后若命中后续 1-2 步，立即标灰漏音步进并恢复对齐
    // - 真人弹奏若连续两击命中后续 currentStepIdx + 1..2 步进，同样自动标灰卡住步进并推进，彻底杜绝永久卡死
    let pendingWaitAheadEntry: {
      stepIdx: number;
      note: ScoreNote;
      event: NoteEvent;
      tentativeJudgmentNoteId?: string | null;
    } | null = null;
    if (this.mode === 'practice' && this.practiceAdvanceMode === 'wait') {
      const lookaheadLimit = Math.min(this.filteredSteps.length - 1, this.currentStepIdx + 2);
      if (event.source === 'mock-ble') {
        for (let lookIdx = this.currentStepIdx + 1; lookIdx <= lookaheadLimit; lookIdx++) {
          const futureStep = this.filteredSteps[lookIdx];
          const futureMatch = futureStep.notes.find((n) => n.midi === event.midi);
          if (futureMatch) {
            return this.commitLookaheadRecovery(currentStep, lookIdx, futureMatch, event);
          }
        }
      } else {
        const prevAhead = this.pendingAheadQueue[this.pendingAheadQueue.length - 1];
        const searchStartIdx = prevAhead ? prevAhead.stepIdx : this.currentStepIdx + 1;
        const matchedAheadIds = new Set(this.pendingAheadQueue.map((h) => h.note.id));
        let foundAhead: { stepIdx: number; note: ScoreNote } | null = null;

        for (let lookIdx = searchStartIdx; lookIdx <= lookaheadLimit; lookIdx++) {
          const futureStep = this.filteredSteps[lookIdx];
          const futureMatch = futureStep.notes.find(
            (n) => n.midi === event.midi && !matchedAheadIds.has(n.id)
          );
          if (futureMatch) {
            foundAhead = { stepIdx: lookIdx, note: futureMatch };
            break;
          }
        }

        if (foundAhead) {
          if (this.pendingAheadQueue.length >= 1) {
            const priorHits = this.pendingAheadQueue;
            // 若前一次试探性跳步前该音符从未被真正弹错（由前瞻第一击暂标 wrong），回滚为 pending 让跳步将其准确标灰 missed；
            // 若此前已有真实错音（tentativeJudgmentNoteId 为 null），则永久保留红色 wrong！
            for (const prior of priorHits) {
              if (prior.tentativeJudgmentNoteId) {
                this.setNoteJudgment(prior.tentativeJudgmentNoteId, 'pending');
              }
            }
            return this.commitLookaheadRecovery(
              currentStep,
              foundAhead.stepIdx,
              foundAhead.note,
              event,
              priorHits
            );
          }
          pendingWaitAheadEntry = {
            stepIdx: foundAhead.stepIdx,
            note: foundAhead.note,
            event,
          };
          this.pendingAheadQueue.push(pendingWaitAheadEntry);
        } else {
          this.pendingAheadQueue = [];
        }
      }
    }

    // 3. 弹错音：归因到当前步进中音高最接近实弹音的待弹声部，避免左手音被误判为右手错音
    const pendingNotes = currentStep.notes.filter(
      (n) => !this.currentStepMatchedNoteIds.has(n.id)
    );
    const closestPending =
      pendingNotes.sort(
        (a, b) => Math.abs(a.midi - event.midi) - Math.abs(b.midi - event.midi)
      )[0] ?? currentStep.notes[0];

    const tentativePlayedIdx = this.playedEvents.length;
    this.playedEvents.push({
      midi: event.midi,
      velocity: event.velocity,
      timestampMs: event.timestampMs,
      judgment: 'wrong',
    });
    this.recordFeedback(event.midi, 'wrong', event.timestampMs);

    let tentativeMistakeIdx: number | null = null;
    if (closestPending) {
      tentativeMistakeIdx = this.mistakes.length;
      this.mistakes.push({
        measureNumber: currentStep.measureNumber,
        expectedMidi: closestPending.midi,
        expectedPitch: closestPending.pitchName,
        playedMidi: event.midi,
        playedPitch: midiToPitchName(event.midi),
        kind: 'wrong-note',
        beatStart: currentStep.beatStart,
      });
    }

    // 仅记录一次暂态错音颜色（待弹对后会自动覆盖为 correct 绿）
    let tentativeJudgmentNoteId: string | null = null;
    if (closestPending && this.noteJudgments.get(closestPending.id) === 'pending') {
      this.setNoteJudgment(closestPending.id, 'wrong');
      this.callbacks.onNoteJudged?.(closestPending.id, 'wrong', event.midi);
      tentativeJudgmentNoteId = closestPending.id;
    }

    if (pendingWaitAheadEntry) {
      pendingWaitAheadEntry.tentativeJudgmentNoteId = tentativeJudgmentNoteId;
    }

    if (pendingAssessCandidate) {
      this.pendingAssessRealignQueue.push({
        ...pendingAssessCandidate,
        tentativePlayedIdx,
        tentativeMistakeIdx,
        tentativeJudgmentNoteId,
      });
    }

    return this.getSnapshot();
  }

  /**
   * 测评中途提前结束时，将剩余未弹到的音符标记为漏弹 (missed)
   */
  finalizeRemainingAsMissed(): void {
    this.lastDirtyBatch = [];
    for (let i = this.currentStepIdx; i < this.filteredSteps.length; i++) {
      this.markRemainingAsMissed(this.filteredSteps[i]);
    }
    this.completed = true;
  }

  private markRemainingAsMissed(step: FollowerStepView): void {
    for (const note of step.notes) {
      if (!this.currentStepMatchedNoteIds.has(note.id)) {
        const prevJudgment = this.noteJudgments.get(note.id);
        if (prevJudgment !== 'correct' && prevJudgment !== 'wrong') {
          this.setNoteJudgment(note.id, 'missed');
          this.callbacks.onNoteJudged?.(note.id, 'missed', note.midi);
          this.mistakes.push({
            measureNumber: step.measureNumber,
            expectedMidi: note.midi,
            expectedPitch: note.pitchName,
            kind: 'missed-note',
            beatStart: step.beatStart,
          });
        }
      }
    }
  }

  private moveNextStep(): void {
    const prev = this.filteredSteps[this.currentStepIdx] ?? null;
    this.currentStepMatchedNoteIds.clear();
    this.currentStepIdx++;

    if (this.currentStepIdx >= this.filteredSteps.length) {
      if (this.mode === 'practice' && this.loopEnabled) {
        this.reset();
        this.callbacks.onLoopRestart?.();
        const first = this.filteredSteps[0];
        if (first) {
          this.callbacks.onStepAdvance?.(first, prev);
        }
      } else {
        this.completed = true;
        this.callbacks.onComplete?.();
      }
      return;
    }

    const next = this.filteredSteps[this.currentStepIdx];
    this.pendingAssessRealignQueue = [];
    this.callbacks.onStepAdvance?.(next, prev);
  }

  getSnapshot(): FollowerSnapshot {
    const step = this.filteredSteps[this.currentStepIdx];
    const totalSteps = this.filteredSteps.length;
    const currentGlobalStepIndex = step
      ? step.globalStepIndex
      : totalSteps > 0
        ? this.filteredSteps[totalSteps - 1].globalStepIndex + 1
        : 0;
    const expectedNextNotes =
      this.mode === 'practice' && step && !this.completed
        ? step.notes.filter((n) => !this.currentStepMatchedNoteIds.has(n.id))
        : [];

    return {
      mode: this.mode,
      currentStepIndex: Math.min(this.currentStepIdx, totalSteps),
      currentGlobalStepIndex,
      totalSteps,
      currentMeasureNumber: step
        ? step.measureNumber
        : this.filteredSteps[totalSteps - 1]?.measureNumber ?? 1,
      progressRatio: totalSteps > 0 ? Math.min(1, this.currentStepIdx / totalSteps) : 1,
      completed: this.completed,
      expectedNextNotes,
      noteJudgments: this.noteJudgmentsObj,
      dirtyJudgments: [...this.lastDirtyBatch],
      judgmentVersion: this.judgmentLog.length,
      judgmentResetSeq: this.judgmentResetSeq,
      lastFeedback: this.lastFeedback,
      feedbackSeq: this.feedbackSeq,
    };
  }
}

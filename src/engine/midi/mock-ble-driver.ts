import type {
  ControlChangeEvent,
  HandPart,
  MockPerformanceProfile,
  NoteEvent,
  ParsedScore,
  ScoreNote,
} from '../types';
import {
  buildScorePedalActions,
  computeLegatoDurationMs,
  shapeExpressiveVelocity,
} from './expressive-shaper';

export interface MockPlaybackOptions {
  profile: MockPerformanceProfile;
  handFilter?: HandPart;
  /** 可选小节范围（1-based，含首尾），用于 A-B 选段演示 */
  startMeasure?: number;
  endMeasure?: number;
  /** 自定义速度倍率（仅练习模式；测评模式忽略） */
  speedMultiplier?: number;
  /** 开弹前延迟（如测评 4 拍视觉预备倒数） */
  initialDelayMs?: number;
  /** 是否开启智能滞后换踏板（仅练习模式示范时为 true，测评模式严格为 false） */
  enableAutoPedal?: boolean;
  /** 曲谱演奏完成回调 */
  onComplete?: () => void;
  /** 进度回调 */
  onProgress?: (playedSteps: number, totalSteps: number) => void;
}

export interface ScheduledDriverEvent {
  delayMs: number;
  eventType: 'noteOff' | 'cc64' | 'noteOn' | 'complete';
  priority: 0 | 1 | 2 | 3;
  midi?: number;
  velocity?: number;
  stepIdx?: number;
  ccValue?: number;
}

function deterministicNoise(index: number, seed = 42): number {
  const x = Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * O(N) 倒序单趟扫描：计算每一步进中每个音高下一次同音敲击时间 `nextSameMidiOnMs`，
 * 彻底取代 O(N²) 嵌套搜索，确保 201 小节 / 5,000+ 音符启动耗时 < 2ms。
 */
export function computeNextSameMidiOnMsMap(
  preparedSteps: Array<{
    stepOnMs: number;
    preparedNotes: Array<{ midiToPlay: number }>;
  }>
): Array<Map<number, number>> {
  const result = new Array<Map<number, number>>(preparedSteps.length);
  const nextMidiOnMsMap = new Map<number, number>();

  for (let sIdx = preparedSteps.length - 1; sIdx >= 0; sIdx--) {
    const step = preparedSteps[sIdx];
    const stepLookup = new Map<number, number>();
    for (let i = 0; i < step.preparedNotes.length; i++) {
      const midi = step.preparedNotes[i].midiToPlay;
      const nextMs = nextMidiOnMsMap.get(midi);
      if (nextMs !== undefined) {
        stepLookup.set(midi, nextMs);
      }
    }
    result[sIdx] = stepLookup;
    for (let i = 0; i < step.preparedNotes.length; i++) {
      nextMidiOnMsMap.set(step.preparedNotes[i].midiToPlay, step.stepOnMs);
    }
  }

  return result;
}

/**
 * 将驱动事件按触发时间严格升序排序；同一时刻按 `noteOff(0) -> cc64(1) -> noteOn(2) -> complete(3)` 排序。
 */
export function sortScheduledDriverEvents(
  events: ScheduledDriverEvent[]
): ScheduledDriverEvent[] {
  return [...events].sort(
    (a, b) =>
      a.delayMs - b.delayMs ||
      a.priority - b.priority ||
      (a.stepIdx ?? 0) - (b.stepIdx ?? 0)
  );
}

interface DriverEventWaiter {
  timerId: number | null;
}

/**
 * 模拟蓝牙钢琴驱动（无琴测试与音乐化示范演示核心模块）
 * 采用 O(N) 同音前瞻 + 单链前瞻调度器（同一时刻仅挂 1 个 head 定时器），
 * 彻底消灭 8,000+ 并发定时器与心跳抢跑竞争，并保证 accurate 模式下步进单调、同和弦同帧同步触发。
 */
export class MockBlePianoDriver {
  private emitNote: (event: NoteEvent) => void;
  private emitControlChange?: (cc: ControlChangeEvent) => void;
  private headWaiter: DriverEventWaiter = { timerId: null };
  private scheduledEvents: ScheduledDriverEvent[] = [];
  private eventCursor = 0;
  private playbackOriginMs = 0;
  private totalSteps = 0;
  private activeOptions: MockPlaybackOptions | null = null;

  private activeMidis = new Set<number>();
  private pedalDown = false;
  private playing = false;
  private connected = false;

  constructor(
    emitNote: (event: NoteEvent) => void,
    emitControlChange?: (cc: ControlChangeEvent) => void
  ) {
    this.emitNote = emitNote;
    this.emitControlChange = emitControlChange;
  }

  connect(): void {
    this.connected = true;
  }

  disconnect(): void {
    this.stop();
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  /** 当前活跃定时器数量（单链前瞻至多 1 个 head 定时器），用于单测与性能监控 */
  getActiveTimerCount(): number {
    return this.headWaiter.timerId !== null ? 1 : 0;
  }

  /** 当前已编译事件流（已按时间与事件优先级单调排好序） */
  getScheduledEventsSnapshot(): readonly ScheduledDriverEvent[] {
    return this.scheduledEvents;
  }

  startPlayback(score: ParsedScore, options: MockPlaybackOptions): void {
    if (!this.connected) {
      this.connected = true;
    }
    this.stop();

    const handFilter = options.handFilter ?? 'both';
    const filteredNotes = score.notes.filter((n) => {
      if (handFilter !== 'both' && n.hand !== handFilter) return false;
      if (options.startMeasure && n.measureNumber < options.startMeasure) return false;
      if (options.endMeasure && n.measureNumber > options.endMeasure) return false;
      return true;
    });

    if (filteredNotes.length === 0) {
      options.onComplete?.();
      return;
    }

    const baseTimeSec = filteredNotes[0].startTimeSec;

    let tempoFactor = options.speedMultiplier ?? 1;
    if (options.profile === 'slow') {
      tempoFactor = 0.65;
    } else if (options.profile === 'flawed') {
      tempoFactor = 0.96;
    }

    const measureFirstBeat = new Map<number, number>();
    const stepMap = new Map<number, ScoreNote[]>();
    for (const note of filteredNotes) {
      const prevBeat = measureFirstBeat.get(note.measureNumber);
      if (prevBeat === undefined || note.beatStart < prevBeat) {
        measureFirstBeat.set(note.measureNumber, note.beatStart);
      }
      const list = stepMap.get(note.stepIndex) ?? [];
      list.push(note);
      stepMap.set(note.stepIndex, list);
    }

    const sortedSteps = Array.from(stepMap.entries()).sort((a, b) => a[0] - b[0]);
    const initialDelay = options.initialDelayMs ?? 120;
    let cumulativeDriftMs = 0;

    const preparedSteps = sortedSteps.map(([, stepNotes], idx) => {
      const idealRelSec = Math.max(0, stepNotes[0].startTimeSec - baseTimeSec);
      let jitterMs = 0;

      if (options.profile === 'accurate') {
        jitterMs = (deterministicNoise(idx, 11) - 0.5) * 10;
      } else if (options.profile === 'slow') {
        jitterMs = (deterministicNoise(idx, 23) - 0.5) * 28;
      } else if (options.profile === 'flawed') {
        const r = deterministicNoise(idx, 77);
        if (idx > 2 && idx % 9 === 4) {
          cumulativeDriftMs += 130;
        }
        jitterMs = (r - 0.42) * 110;
      }

      const stepOnMs = Math.max(
        initialDelay,
        initialDelay + (idealRelSec * 1000) / tempoFactor + jitterMs + cumulativeDriftMs
      );

      const preparedNotes: Array<{ note: ScoreNote; midiToPlay: number }> = [];
      for (let nIdx = 0; nIdx < stepNotes.length; nIdx++) {
        const note = stepNotes[nIdx];
        let midiToPlay = note.midi;

        if (options.profile === 'flawed' && idx >= 2) {
          if (idx % 8 === 5 && nIdx === 0) {
            midiToPlay = Math.min(108, note.midi + (idx % 2 === 0 ? 1 : 2));
          } else if (idx % 11 === 9 && nIdx === 0) {
            continue;
          }
        }
        preparedNotes.push({ note, midiToPlay });
      }

      return {
        stepIdx: idx + 1,
        stepOnMs,
        measureNumber: stepNotes[0].measureNumber,
        preparedNotes,
      };
    });

    // 精准范奏模式保证相邻步进严格单调递增（>= +8ms），杜绝任何抖动引起的前后步跨序抢跑
    if (options.profile === 'accurate') {
      let prevStepOnMs = initialDelay - 8;
      for (let i = 0; i < preparedSteps.length; i++) {
        if (preparedSteps[i].stepOnMs <= prevStepOnMs + 8) {
          preparedSteps[i].stepOnMs = prevStepOnMs + 8;
        }
        prevStepOnMs = preparedSteps[i].stepOnMs;
      }
    }

    // O(N) 计算每个音高下一次同音时间，避免百万次内层遍历
    const nextSameMidiByStep = computeNextSameMidiOnMsMap(preparedSteps);

    const rawEvents: ScheduledDriverEvent[] = [];
    const beatsPerBar = Math.max(1, score.timeSignature.beats);
    let lastScheduledOffMs = initialDelay;
    const seenBars = new Set<number>();
    const barDownbeatMsList: number[] = [];

    for (let sIdx = 0; sIdx < preparedSteps.length; sIdx++) {
      const step = preparedSteps[sIdx];
      if (!seenBars.has(step.measureNumber)) {
        seenBars.add(step.measureNumber);
        barDownbeatMsList.push(step.stepOnMs);
      }

      const rhMidis = step.preparedNotes
        .filter((p) => p.note.hand === 'right')
        .map((p) => p.midiToPlay);
      const stepRightHandMaxMidi = rhMidis.length > 0 ? Math.max(...rhMidis) : null;
      const stepLookup = nextSameMidiByStep[sIdx];

      for (const item of step.preparedNotes) {
        const { note, midiToPlay } = item;
        const mStartBeat = measureFirstBeat.get(note.measureNumber) ?? note.beatStart;
        const beatInMeasure = Math.max(0, note.beatStart - mStartBeat);

        const vel = shapeExpressiveVelocity({
          note,
          stepRightHandMaxMidi,
          rightHandNoteCount: rhMidis.length,
          beatInMeasure,
          beatsPerBar,
          profile: options.profile,
        });

        const nextSameMidiOnMs = stepLookup.get(midiToPlay) ?? null;
        const durMs = computeLegatoDurationMs(
          note.durationSec,
          tempoFactor,
          step.stepOnMs,
          nextSameMidiOnMs,
          options.profile
        );

        rawEvents.push({
          delayMs: step.stepOnMs,
          eventType: 'noteOn',
          priority: 2,
          midi: midiToPlay,
          velocity: vel,
          stepIdx: step.stepIdx,
        });
        rawEvents.push({
          delayMs: step.stepOnMs + durMs,
          eventType: 'noteOff',
          priority: 0,
          midi: midiToPlay,
          velocity: 0,
          stepIdx: step.stepIdx,
        });
        if (step.stepOnMs + durMs > lastScheduledOffMs) {
          lastScheduledOffMs = step.stepOnMs + durMs;
        }
      }
    }

    if (options.enableAutoPedal && this.emitControlChange) {
      const pedalActions = buildScorePedalActions({
        pedalEvents: score.pedalEvents,
        barDownbeatMsList,
        baseTimeSec,
        tempoFactor,
        initialDelayMs: initialDelay,
        finalReleaseMs: lastScheduledOffMs + 140,
        startMeasure: options.startMeasure,
        endMeasure: options.endMeasure,
      });
      for (const pAction of pedalActions) {
        rawEvents.push({
          delayMs: Math.max(0, pAction.delayMs),
          eventType: 'cc64',
          priority: 1,
          ccValue: pAction.value,
        });
      }
    }

    rawEvents.push({
      delayMs: Math.max(0, lastScheduledOffMs + 350),
      eventType: 'complete',
      priority: 3,
    });

    this.scheduledEvents = sortScheduledDriverEvents(rawEvents);
    this.eventCursor = 0;
    this.totalSteps = sortedSteps.length;
    this.activeOptions = options;
    this.playbackOriginMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.playing = true;

    // 仅挂载 1 个头部前瞻定时器，严格按数组下标顺序逐批发射，杜绝任何定时器竞争越序
    this.scheduleNextHeadTimer();
  }

  private scheduleNextHeadTimer(): void {
    if (!this.playing || this.eventCursor >= this.scheduledEvents.length) {
      return;
    }
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsedMs = nowMs - this.playbackOriginMs;
    const nextEv = this.scheduledEvents[this.eventCursor];
    const waitMs = Math.max(0, Math.round(nextEv.delayMs - elapsedMs));

    this.headWaiter.timerId = window.setTimeout(() => {
      this.headWaiter.timerId = null;
      this.consumeDueBatches();
    }, waitMs);
  }

  private consumeDueBatches(): void {
    if (!this.playing) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsedMs = nowMs - this.playbackOriginMs;

    while (this.playing && this.eventCursor < this.scheduledEvents.length) {
      const firstEv = this.scheduledEvents[this.eventCursor];
      if (firstEv.delayMs > elapsedMs + 1.5) {
        break;
      }

      const batch: ScheduledDriverEvent[] = [firstEv];
      this.eventCursor += 1;
      while (this.eventCursor < this.scheduledEvents.length) {
        const nextEv = this.scheduledEvents[this.eventCursor];
        if (Math.abs(nextEv.delayMs - firstEv.delayMs) < 0.8) {
          batch.push(nextEv);
          this.eventCursor += 1;
        } else {
          break;
        }
      }

      this.dispatchEventBatch(batch);
    }

    if (this.playing && this.eventCursor < this.scheduledEvents.length) {
      this.scheduleNextHeadTimer();
    }
  }

  private dispatchEventBatch(batch: ScheduledDriverEvent[]): void {
    const opts = this.activeOptions;
    for (let i = 0; i < batch.length; i++) {
      if (!this.playing) return;
      const ev = batch[i];
      const scheduledTimestampMs = this.playbackOriginMs + Math.max(0, ev.delayMs);

      if (ev.eventType === 'noteOff' && ev.midi !== undefined) {
        this.activeMidis.delete(ev.midi);
        this.emitNote({
          type: 'noteOff',
          midi: ev.midi,
          velocity: 0,
          timestampMs: scheduledTimestampMs,
          source: 'mock-ble',
        });
      } else if (ev.eventType === 'cc64' && ev.ccValue !== undefined) {
        this.pedalDown = ev.ccValue >= 64;
        this.emitControlChange?.({
          controller: 64,
          value: ev.ccValue,
          timestampMs: scheduledTimestampMs,
          source: 'mock-ble',
        });
      } else if (ev.eventType === 'noteOn' && ev.midi !== undefined) {
        this.activeMidis.add(ev.midi);
        if (ev.stepIdx !== undefined) {
          opts?.onProgress?.(ev.stepIdx, this.totalSteps);
        }
        this.emitNote({
          type: 'noteOn',
          midi: ev.midi,
          velocity: ev.velocity ?? 80,
          timestampMs: scheduledTimestampMs,
          source: 'mock-ble',
        });
      } else if (ev.eventType === 'complete') {
        this.clearSchedulerTimers();
        this.playing = false;
        this.releasePedalIfDown();
        this.activeOptions = null;
        opts?.onComplete?.();
        return;
      }
    }
  }

  private clearSchedulerTimers(): void {
    if (this.headWaiter.timerId !== null) {
      window.clearTimeout(this.headWaiter.timerId);
      this.headWaiter.timerId = null;
    }
    this.scheduledEvents = [];
    this.eventCursor = 0;
  }

  private releasePedalIfDown(): void {
    if (!this.pedalDown || !this.emitControlChange) return;
    this.pedalDown = false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.emitControlChange({
      controller: 64,
      value: 0,
      timestampMs: now,
      source: 'mock-ble',
    });
  }

  stop(): void {
    this.playing = false;
    this.activeOptions = null;
    this.clearSchedulerTimers();
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const midi of this.activeMidis) {
      this.emitNote({
        type: 'noteOff',
        midi,
        velocity: 0,
        timestampMs: now,
        source: 'mock-ble',
      });
    }
    this.activeMidis.clear();
    this.releasePedalIfDown();
  }
}

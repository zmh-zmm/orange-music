import type {
  ControlChangeEvent,
  InstrumentArchiveMeta,
  InstrumentId,
  MidiSourceType,
  NoteEvent,
  RecordingEvent,
  RecordingSession,
  ReverbPresetId,
} from '../types';

export type DualTrackId = 1 | 2;

export interface DualTrackData {
  id: DualTrackId;
  events: RecordingEvent[];
  durationMs: number;
  noteCount: number;
  muted: boolean;
  instrument: InstrumentId;
}

export interface InstrumentPatchSnapshot {
  primaryInstrument: InstrumentId;
  layerEnabled: boolean;
  layerInstrument: InstrumentId;
  layerMix: number;
  splitEnabled: boolean;
  splitPointMidi: number;
  leftInstrument: InstrumentId;
  reverbPreset: ReverbPresetId;
  reverbWet: number;
}

function createEmptyTrack(id: DualTrackId, instrument: InstrumentId = 'grand_piano'): DualTrackData {
  return {
    id,
    events: [],
    durationMs: 0,
    noteCount: 0,
    muted: false,
    instrument,
  };
}

/**
 * 判断演奏档案是否为自由即兴录音（兼容 v0.2 旧数据），绝不计入测评分数或高分筛选
 */
export function isFreeplayRecording(
  rec: Pick<RecordingSession, 'kind' | 'instrumentMeta'>
): boolean {
  return rec.kind === 'freeplay' || rec.instrumentMeta?.kind === 'freestyle';
}

/**
 * 根据实际录制到的事件源推断输入方式（优先真实硬件与手动触键，防止被误标为模拟琴）
 */
export function deriveRecordedSource(
  tracks: [DualTrackData, DualTrackData],
  fallbackSource: MidiSourceType = 'keyboard'
): MidiSourceType {
  const sources = new Set<MidiSourceType>();
  for (const track of tracks) {
    if (track.muted) continue;
    for (const ev of track.events) {
      if (ev.source) sources.add(ev.source);
    }
  }
  if (sources.has('ble')) return 'ble';
  if (sources.has('usb')) return 'usb';
  if (sources.has('keyboard')) return 'keyboard';
  if (sources.has('mock-ble')) return 'mock-ble';
  return fallbackSource;
}

/**
 * 纯 TS 合并 Track 1 / Track 2 为标准 IndexedDB 演奏档案对象
 * 自动过滤静音轨道，按时间戳升序合流并保留音色/混响元数据，明确设为自由即兴（不伪造 100 分 5★）。
 */
export function buildMergedArchiveSession(params: {
  tracks: [DualTrackData, DualTrackData];
  title: string;
  snapshot: InstrumentPatchSnapshot;
  source?: MidiSourceType;
  createdAt?: number;
}): RecordingSession {
  const createdAt = params.createdAt ?? Date.now();
  const activeTracks = params.tracks.filter((t) => !t.muted && t.events.length > 0);
  const mergedEvents: RecordingEvent[] = [];

  for (const track of activeTracks) {
    for (const ev of track.events) {
      mergedEvents.push({
        ...ev,
        trackId: track.id,
        instrument: ev.instrument ?? track.instrument,
      });
    }
  }

  mergedEvents.sort((a, b) => a.offsetMs - b.offsetMs);

  const lastEventMs = mergedEvents[mergedEvents.length - 1]?.offsetMs ?? 0;
  const maxTrackMs = activeTracks.reduce((max, t) => Math.max(max, t.durationMs), 0);
  const durationMs = Math.max(1000, maxTrackMs, lastEventMs + 300);
  const resolvedSource = deriveRecordedSource(params.tracks, params.source ?? 'keyboard');

  const meta: InstrumentArchiveMeta = {
    kind: 'freestyle',
    primaryInstrument: params.snapshot.primaryInstrument,
    layerEnabled: params.snapshot.layerEnabled,
    layerInstrument: params.snapshot.layerInstrument,
    layerMix: params.snapshot.layerMix,
    splitEnabled: params.snapshot.splitEnabled,
    splitPointMidi: params.snapshot.splitPointMidi,
    leftInstrument: params.snapshot.leftInstrument,
    reverbPreset: params.snapshot.reverbPreset,
    reverbWet: params.snapshot.reverbWet,
    trackCount: activeTracks.length,
  };

  return {
    id: `rec-studio-${createdAt}-${Math.random().toString(36).slice(2, 6)}`,
    reportId: `studio-freestyle-${createdAt}`,
    kind: 'freeplay',
    scoreId: 'studio-freestyle',
    scoreTitle: params.title,
    createdAt,
    durationMs,
    targetBpm: 90,
    detectedBpm: 90,
    overallScore: 0,
    stars: 0,
    source: resolvedSource,
    events: mergedEvents,
    isDemo: false,
    instrumentMeta: meta,
  };
}

/**
 * 纯 TS 双轨自由叠录引擎（零 Vue 依赖）
 * - Track 1 记录第一层伴奏/声部；
 * - 录制 Track 2 时若 Track 1 非空且未静音，自动回放 Track 1 伴奏实现实时双轨叠录；
 * - 支持任意轨道静音、清空、同步合轨回放。
 */
export class DualTrackRecorder {
  private track1: DualTrackData = createEmptyTrack(1);
  private track2: DualTrackData = createEmptyTrack(2);

  private activeRecordingTrack: DualTrackId | null = null;
  private recordStartMs = 0;
  private openNotes = new Map<number, InstrumentId>();
  private accompanimentTimers: number[] = [];
  private playbackTimers: number[] = [];
  private playingBack = false;

  getTrack(id: DualTrackId): DualTrackData {
    const t = id === 1 ? this.track1 : this.track2;
    return {
      ...t,
      events: [...t.events],
    };
  }

  getActiveRecordingTrack(): DualTrackId | null {
    return this.activeRecordingTrack;
  }

  isPlayingBack(): boolean {
    return this.playingBack;
  }

  setTrackMuted(id: DualTrackId, muted: boolean): void {
    const t = id === 1 ? this.track1 : this.track2;
    t.muted = muted;
  }

  clearTrack(id: DualTrackId): void {
    if (this.activeRecordingTrack === id) {
      this.stopRecording(typeof performance !== 'undefined' ? performance.now() : Date.now());
    }
    if (id === 1) {
      this.track1 = createEmptyTrack(1, this.track1.instrument);
    } else {
      this.track2 = createEmptyTrack(2, this.track2.instrument);
    }
  }

  startRecording(
    id: DualTrackId,
    nowMs: number,
    instrument: InstrumentId,
    onAccompanimentEvent?: (ev: RecordingEvent, trackInstrument: InstrumentId) => void,
    onAccompanimentComplete?: () => void
  ): void {
    this.stopPlayback();
    if (this.activeRecordingTrack !== null) {
      this.stopRecording(nowMs);
    }

    const fresh = createEmptyTrack(id, instrument);
    if (id === 1) {
      this.track1 = fresh;
    } else {
      this.track2 = fresh;
    }

    this.activeRecordingTrack = id;
    this.recordStartMs = nowMs;
    this.openNotes.clear();

    // 录制第 2 轨时若第 1 轨有伴奏内容且未静音，同步触发第 1 轨伴奏回放
    if (id === 2 && !this.track1.muted && this.track1.events.length > 0 && onAccompanimentEvent) {
      this.scheduleEventsPlayback(
        this.track1.events,
        this.track1.instrument,
        this.accompanimentTimers,
        onAccompanimentEvent,
        this.track1.durationMs,
        onAccompanimentComplete
      );
    }
  }

  recordNoteEvent(ev: NoteEvent, instrument: InstrumentId): void {
    if (this.activeRecordingTrack === null) return;
    const track = this.activeRecordingTrack === 1 ? this.track1 : this.track2;
    const offsetMs = Math.max(0, Math.round(ev.timestampMs - this.recordStartMs));

    if (ev.type === 'noteOn' && ev.velocity > 0) {
      this.openNotes.set(ev.midi, instrument);
      track.noteCount += 1;
    } else {
      this.openNotes.delete(ev.midi);
    }

    track.events.push({
      type: ev.type,
      midi: ev.midi,
      velocity: ev.velocity,
      offsetMs,
      source: ev.source,
      trackId: this.activeRecordingTrack,
      instrument,
    });
    if (offsetMs > track.durationMs) {
      track.durationMs = offsetMs;
    }
  }

  recordControlChange(cc: ControlChangeEvent): void {
    if (this.activeRecordingTrack === null) return;
    const track = this.activeRecordingTrack === 1 ? this.track1 : this.track2;
    const offsetMs = Math.max(0, Math.round(cc.timestampMs - this.recordStartMs));

    track.events.push({
      type: 'cc',
      controller: cc.controller,
      value: cc.value,
      offsetMs,
      trackId: this.activeRecordingTrack,
    });
    if (offsetMs > track.durationMs) {
      track.durationMs = offsetMs;
    }
  }

  stopRecording(nowMs: number, onStopCleanup?: () => void): DualTrackData | null {
    if (this.activeRecordingTrack === null) return null;
    const id = this.activeRecordingTrack;
    const track = id === 1 ? this.track1 : this.track2;
    const finalOffset = Math.max(track.durationMs, Math.max(0, Math.round(nowMs - this.recordStartMs)));

    for (const [midi, instrument] of this.openNotes.entries()) {
      track.events.push({
        type: 'noteOff',
        midi,
        velocity: 0,
        offsetMs: finalOffset,
        trackId: id,
        instrument,
      });
    }
    this.openNotes.clear();
    track.durationMs = finalOffset;

    this.clearTimers(this.accompanimentTimers);
    onStopCleanup?.();
    this.activeRecordingTrack = null;
    return this.getTrack(id);
  }

  startCombinedPlayback(
    onEvent: (ev: RecordingEvent, fallbackInstrument: InstrumentId) => void,
    onComplete: () => void
  ): number {
    this.stopPlayback();

    const activeTracks = [this.track1, this.track2].filter((t) => !t.muted && t.events.length > 0);
    if (activeTracks.length === 0) {
      onComplete();
      return 0;
    }

    const totalMs = Math.max(
      1000,
      ...activeTracks.map((t) =>
        Math.max(t.durationMs, t.events[t.events.length - 1]?.offsetMs ?? 0)
      )
    );

    this.playingBack = true;
    for (const track of activeTracks) {
      this.scheduleEventsPlayback(track.events, track.instrument, this.playbackTimers, onEvent);
    }

    if (typeof window !== 'undefined') {
      const endId = window.setTimeout(() => {
        this.playingBack = false;
        onComplete();
      }, totalMs + 280);
      this.playbackTimers.push(endId);
    } else {
      this.playingBack = false;
      onComplete();
    }

    return totalMs;
  }

  stopPlayback(onStop?: () => void): void {
    this.playingBack = false;
    this.clearTimers(this.playbackTimers);
    onStop?.();
  }

  hasAnyAudio(): boolean {
    return (
      (!this.track1.muted && this.track1.events.length > 0) ||
      (!this.track2.muted && this.track2.events.length > 0)
    );
  }

  getTotalPlaybackDurationMs(): number {
    const t1 = !this.track1.muted && this.track1.events.length > 0 ? this.track1.durationMs : 0;
    const t2 = !this.track2.muted && this.track2.events.length > 0 ? this.track2.durationMs : 0;
    return Math.max(t1, t2);
  }

  exportMergedArchive(
    title: string,
    snapshot: InstrumentPatchSnapshot,
    source: MidiSourceType = 'keyboard',
    createdAt?: number
  ): RecordingSession {
    return buildMergedArchiveSession({
      tracks: [this.getTrack(1), this.getTrack(2)],
      title,
      snapshot,
      source,
      createdAt,
    });
  }

  dispose(): void {
    this.clearTimers(this.accompanimentTimers);
    this.clearTimers(this.playbackTimers);
    this.activeRecordingTrack = null;
    this.playingBack = false;
    this.openNotes.clear();
  }

  private scheduleEventsPlayback(
    events: RecordingEvent[],
    trackInstrument: InstrumentId,
    timerPool: number[],
    onEvent: (ev: RecordingEvent, trackInstrument: InstrumentId) => void,
    totalDurationMs?: number,
    onDone?: () => void
  ): void {
    if (typeof window === 'undefined') return;
    for (const ev of events) {
      const tid = window.setTimeout(() => {
        onEvent(ev, ev.instrument ?? trackInstrument);
      }, Math.max(0, ev.offsetMs));
      timerPool.push(tid);
    }
    if (onDone && totalDurationMs !== undefined) {
      const endId = window.setTimeout(onDone, Math.max(200, totalDurationMs + 200));
      timerPool.push(endId);
    }
  }

  private clearTimers(pool: number[]): void {
    if (typeof window !== 'undefined') {
      for (const id of pool) {
        window.clearTimeout(id);
      }
    }
    pool.length = 0;
  }
}

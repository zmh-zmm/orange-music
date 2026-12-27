import type {
  ChannelGainConfig,
  CustomEqOffsetConfig,
} from '../../config/audio';
import type {
  ControlChangeEvent,
  InstrumentArchiveMeta,
  InstrumentId,
  MidiSourceType,
  NoteEvent,
  PianoToneProfile,
  RecordingEvent,
  RecordingSession,
  ReverbPresetId,
} from '../types';
import type { ResolvedKeyVoice } from './instrument-engine';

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
  toneProfile?: PianoToneProfile;
  customEqOffset?: CustomEqOffsetConfig;
  channelGains?: ChannelGainConfig;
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
    toneProfile: params.snapshot.toneProfile,
    ...(params.snapshot.customEqOffset
      ? { customEqOffset: { ...params.snapshot.customEqOffset } }
      : {}),
    ...(params.snapshot.channelGains
      ? { channelGains: { ...params.snapshot.channelGains } }
      : {}),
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
interface OpenRecordedVoice {
  midi: number;
  instrument: InstrumentId;
  voiceRole?: 'primary' | 'layer' | 'split-left';
  gainScale?: number;
}

interface HeartbeatStream {
  trackId: DualTrackId;
  events: RecordingEvent[];
  fallbackInstrument: InstrumentId;
  cursor: number;
}

export class DualTrackRecorder {
  private track1: DualTrackData = createEmptyTrack(1);
  private track2: DualTrackData = createEmptyTrack(2);

  private activeRecordingTrack: DualTrackId | null = null;
  private recordStartMs = 0;
  private recordingSustainDown = false;
  private openNotes = new Map<string, OpenRecordedVoice>();
  private heartbeatId: number | null = null;
  private heartbeatStartEpoch = 0;
  private heartbeatTotalMs = 0;
  private heartbeatStreams: HeartbeatStream[] = [];
  private heartbeatOnEvent: ((ev: RecordingEvent, fallbackInstrument: InstrumentId) => void) | null = null;
  private heartbeatOnComplete: (() => void) | null = null;
  private onTrackChannelStop: ((trackId: DualTrackId) => void) | null = null;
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
    if (muted) {
      this.onTrackChannelStop?.(id);
    }
  }

  clearTrack(id: DualTrackId): void {
    if (this.activeRecordingTrack === id) {
      this.stopRecording(typeof performance !== 'undefined' ? performance.now() : Date.now());
    }
    this.onTrackChannelStop?.(id);
    if (id === 1) {
      this.track1 = createEmptyTrack(1, this.track1.instrument);
    } else {
      this.track2 = createEmptyTrack(2, this.track2.instrument);
    }
    // 同步移除正在心跳回放中的已清空轨道流
    this.heartbeatStreams = this.heartbeatStreams.filter((s) => s.trackId !== id);
  }

  startRecording(
    id: DualTrackId,
    nowMs: number,
    instrument: InstrumentId,
    onAccompanimentEvent?: (ev: RecordingEvent, trackInstrument: InstrumentId) => void,
    onAccompanimentComplete?: () => void,
    onChannelStop?: (trackId: DualTrackId) => void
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
    this.recordingSustainDown = false;
    this.openNotes.clear();
    this.onTrackChannelStop = onChannelStop ?? null;

    // 录制第 2 轨时若第 1 轨有伴奏内容且未静音，使用单心跳前瞻调度同步回放第 1 轨伴奏
    if (id === 2 && !this.track1.muted && this.track1.events.length > 0 && onAccompanimentEvent) {
      this.startHeartbeatScheduler(
        [
          {
            trackId: 1,
            events: [...this.track1.events].sort((a, b) => a.offsetMs - b.offsetMs),
            fallbackInstrument: this.track1.instrument,
            cursor: 0,
          },
        ],
        Math.max(200, this.track1.durationMs + 200),
        onAccompanimentEvent,
        () => {
          onAccompanimentComplete?.();
        }
      );
    }
  }

  recordNoteVoices(ev: NoteEvent, voices: ResolvedKeyVoice[]): void {
    if (this.activeRecordingTrack === null || voices.length === 0) return;
    for (const voice of voices) {
      this.recordNoteEvent(ev, voice.instrument, {
        voiceRole: voice.role,
        gainScale: voice.gainRatio,
      });
    }
  }

  recordNoteEvent(
    ev: NoteEvent,
    instrument: InstrumentId,
    opts?: {
      voiceRole?: 'primary' | 'layer' | 'split-left';
      gainScale?: number;
    }
  ): void {
    if (this.activeRecordingTrack === null) return;
    const track = this.activeRecordingTrack === 1 ? this.track1 : this.track2;
    const offsetMs = Math.max(0, Math.round(ev.timestampMs - this.recordStartMs));
    const voiceRole = opts?.voiceRole;
    const gainScale = opts?.gainScale;
    const openKey = `${ev.midi}:${voiceRole ?? 'primary'}:${instrument}`;

    if (ev.type === 'noteOn' && ev.velocity > 0) {
      this.openNotes.set(openKey, {
        midi: ev.midi,
        instrument,
        voiceRole,
        gainScale,
      });
      // 按真实击键计数：开启 Layer 时不重复累加副音色音符数
      if (voiceRole !== 'layer') {
        track.noteCount += 1;
      }
    } else {
      this.openNotes.delete(openKey);
    }

    const recEvent: RecordingEvent = {
      type: ev.type,
      midi: ev.midi,
      velocity: ev.velocity,
      offsetMs,
      source: ev.source,
      trackId: this.activeRecordingTrack,
      instrument,
    };
    if (voiceRole !== undefined) {
      recEvent.voiceRole = voiceRole;
    }
    if (gainScale !== undefined && gainScale !== 1) {
      recEvent.gainScale = gainScale;
    }

    track.events.push(recEvent);
    if (offsetMs > track.durationMs) {
      track.durationMs = offsetMs;
    }
  }

  recordControlChange(cc: ControlChangeEvent): void {
    if (this.activeRecordingTrack === null) return;
    const track = this.activeRecordingTrack === 1 ? this.track1 : this.track2;
    const offsetMs = Math.max(0, Math.round(cc.timestampMs - this.recordStartMs));
    if (cc.controller === 64) {
      this.recordingSustainDown = cc.value >= 64;
    }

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

    for (const open of this.openNotes.values()) {
      const closeEv: RecordingEvent = {
        type: 'noteOff',
        midi: open.midi,
        velocity: 0,
        offsetMs: finalOffset,
        trackId: id,
        instrument: open.instrument,
      };
      if (open.voiceRole !== undefined) closeEv.voiceRole = open.voiceRole;
      if (open.gainScale !== undefined && open.gainScale !== 1) closeEv.gainScale = open.gainScale;
      track.events.push(closeEv);
    }
    this.openNotes.clear();

    // 停录闭合延音踏板：若停录时踏板仍踩下，末尾自动补发 CC64=0 防下次叠录全程糊音
    if (this.recordingSustainDown) {
      track.events.push({
        type: 'cc',
        controller: 64,
        value: 0,
        offsetMs: finalOffset,
        trackId: id,
      });
      this.recordingSustainDown = false;
    }
    track.durationMs = finalOffset;

    this.stopHeartbeatScheduler();
    this.onTrackChannelStop = null;
    onStopCleanup?.();
    this.activeRecordingTrack = null;
    return this.getTrack(id);
  }

  startCombinedPlayback(
    onEvent: (ev: RecordingEvent, fallbackInstrument: InstrumentId) => void,
    onComplete: () => void,
    onChannelStop?: (trackId: DualTrackId) => void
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
    this.onTrackChannelStop = onChannelStop ?? null;
    const streams: HeartbeatStream[] = activeTracks.map((t) => ({
      trackId: t.id,
      events: [...t.events].sort((a, b) => a.offsetMs - b.offsetMs),
      fallbackInstrument: t.instrument,
      cursor: 0,
    }));

    this.startHeartbeatScheduler(
      streams,
      totalMs + 280,
      onEvent,
      () => {
        this.playingBack = false;
        this.onTrackChannelStop = null;
        onComplete();
      }
    );

    return totalMs;
  }

  stopPlayback(onStop?: () => void): void {
    this.playingBack = false;
    this.stopHeartbeatScheduler();
    this.onTrackChannelStop = null;
    onStop?.();
  }

  getReferencedInstruments(): InstrumentId[] {
    const ids = new Set<InstrumentId>();
    for (const track of [this.track1, this.track2]) {
      if (track.muted || track.events.length === 0) continue;
      ids.add(track.instrument);
      for (const ev of track.events) {
        if (ev.instrument) ids.add(ev.instrument);
      }
    }
    return Array.from(ids);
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
    this.stopHeartbeatScheduler();
    this.activeRecordingTrack = null;
    this.recordingSustainDown = false;
    this.playingBack = false;
    this.onTrackChannelStop = null;
    this.openNotes.clear();
  }

  private startHeartbeatScheduler(
    streams: HeartbeatStream[],
    totalDurationMs: number,
    onEvent: (ev: RecordingEvent, fallbackInstrument: InstrumentId) => void,
    onDone: () => void
  ): void {
    this.stopHeartbeatScheduler();
    if (typeof window === 'undefined') {
      onDone();
      return;
    }

    this.heartbeatStreams = streams;
    this.heartbeatStartEpoch = performance.now();
    this.heartbeatTotalMs = Math.max(200, totalDurationMs);
    this.heartbeatOnEvent = onEvent;
    this.heartbeatOnComplete = onDone;

    const tick = () => {
      const elapsedMs = performance.now() - this.heartbeatStartEpoch;
      const lookaheadMs = elapsedMs + 22;

      for (const stream of this.heartbeatStreams) {
        const track = stream.trackId === 1 ? this.track1 : this.track2;
        while (
          stream.cursor < stream.events.length &&
          stream.events[stream.cursor].offsetMs <= lookaheadMs
        ) {
          const ev = stream.events[stream.cursor++];
          // 实时检查轨道静音状态：静音中直接跳过，绝不发幽灵音
          if (track.muted) continue;
          this.heartbeatOnEvent?.(ev, ev.instrument ?? stream.fallbackInstrument);
        }
      }

      if (elapsedMs >= this.heartbeatTotalMs) {
        const doneCb = this.heartbeatOnComplete;
        this.stopHeartbeatScheduler();
        doneCb?.();
      }
    };

    tick();
    if (this.heartbeatStreams.length > 0) {
      this.heartbeatId = window.setInterval(tick, 20);
    }
  }

  private stopHeartbeatScheduler(): void {
    if (this.heartbeatId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.heartbeatId);
    }
    this.heartbeatId = null;
    this.heartbeatStreams = [];
    this.heartbeatOnEvent = null;
    this.heartbeatOnComplete = null;
  }
}

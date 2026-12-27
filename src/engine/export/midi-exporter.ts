import type { InstrumentId } from '../../config/audio';
import { mapToGmDrumNote } from '../audio/percussion-kit';
import type { RecordingEvent, RecordingSession } from '../types';

/**
 * 纯 TypeScript 标准 MIDI 文件（SMF Format 0 / Format 1）编码器
 * - 零 Vue / DOM 依赖，100% 离线同步生成
 * - 支持双轨（SMF Format 1）、Tempo Meta、GM Program Change、CC64 延音踏板、悬空音符自动闭合
 * - 生成的字节流可直接回导至项目自带 `parseMidiArrayBuffer()` 零损还原
 */

const PPQ = 480;

const GM_PROGRAM_MAP: Record<InstrumentId, number> = {
  grand_piano: 0, // Acoustic Grand Piano
  electric_piano: 4, // Electric Piano 1
  strings: 48, // String Ensemble 1
  organ: 16, // Drawbar Organ
  celesta: 8, // Celesta
  percussion: 0, // Routed to MIDI Channel 9 (GM Percussion)
};

/** 每种乐器分配独立固定 MIDI Channel，根治单轨 Split/Layer 共享 Channel 0 时 Program Change 打架 */
const INSTRUMENT_MIDI_CHANNEL: Record<InstrumentId, number> = {
  grand_piano: 0,
  electric_piano: 1,
  strings: 2,
  organ: 3,
  celesta: 4,
  percussion: 9,
};

/**
 * 标准 MIDI 可变长度数值（Variable-Length Quantity, VLQ）编码
 */
export function encodeVlq(value: number): number[] {
  const safe = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  const bytes: number[] = [safe & 0x7f];
  let remaining = safe >>> 7;
  while (remaining > 0) {
    bytes.push((remaining & 0x7f) | 0x80);
    remaining >>>= 7;
  }
  bytes.reverse();
  return bytes;
}

/**
 * 清洗导出文件名：移除非法路径/系统保留字符，保留中英文可读性并防空文件名
 */
export function sanitizeExportFilename(rawTitle: string, ext: string): string {
  const cleanExt = ext.replace(/^\.+/, '').trim().toLowerCase() || 'bin';
  const cleaned = (rawTitle || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\.+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);

  const base = cleaned || 'orange-music-recording';
  return `${base}.${cleanExt}`;
}

function encodeUtf8(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function pushUint16BE(target: number[], value: number): void {
  const v = value & 0xffff;
  target.push((v >>> 8) & 0xff, v & 0xff);
}

function pushUint32BE(target: number[], value: number): void {
  const v = value >>> 0;
  target.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}

function pushAscii(target: number[], text: string): void {
  for (let i = 0; i < text.length; i++) {
    target.push(text.charCodeAt(i) & 0x7f);
  }
}

function wrapTrackChunk(trackBody: number[]): number[] {
  const chunk: number[] = [];
  pushAscii(chunk, 'MTrk');
  pushUint32BE(chunk, trackBody.length);
  for (let i = 0; i < trackBody.length; i++) {
    chunk.push(trackBody[i]);
  }
  return chunk;
}

function clampMidiByte(value: number, min = 0, max = 127): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function resolveBpm(session: RecordingSession): number {
  const raw = session.detectedBpm || session.targetBpm || 90;
  if (!Number.isFinite(raw) || raw <= 0) return 90;
  return Math.max(30, Math.min(240, raw));
}

function msToTicks(offsetMs: number, bpm: number): number {
  const safeMs = Math.max(0, Number.isFinite(offsetMs) ? offsetMs : 0);
  const ticksPerMs = (PPQ * bpm) / 60_000;
  return Math.round(safeMs * ticksPerMs);
}

interface ScheduledTrackMessage {
  tick: number;
  order: number;
  bytes: number[];
}

function pushMetaEvent(body: number[], deltaTick: number, metaType: number, payload: Uint8Array | number[]): void {
  body.push(...encodeVlq(deltaTick));
  body.push(0xff, metaType & 0xff);
  body.push(...encodeVlq(payload.length));
  for (let i = 0; i < payload.length; i++) {
    body.push(payload[i] & 0xff);
  }
}

function buildTempoTrack(session: RecordingSession, bpm: number): number[] {
  const body: number[] = [];
  const trackName = encodeUtf8((session.scoreTitle || 'Orange Music Recording').trim());
  if (trackName.length > 0) {
    pushMetaEvent(body, 0, 0x03, trackName);
  }

  // 4/4 Time Signature default meta
  pushMetaEvent(body, 0, 0x58, [4, 2, 24, 8]);

  // Tempo Meta (FF 51 03 tt tt tt)
  const usPerQuarter = Math.max(100_000, Math.round(60_000_000 / bpm));
  pushMetaEvent(body, 0, 0x51, [
    (usPerQuarter >>> 16) & 0xff,
    (usPerQuarter >>> 8) & 0xff,
    usPerQuarter & 0xff,
  ]);

  // End of Track
  body.push(0x00, 0xff, 0x2f, 0x00);
  return wrapTrackChunk(body);
}

function resolveEventInstrument(
  ev: RecordingEvent,
  defaultInstrument: InstrumentId
): InstrumentId {
  return ev.instrument ?? defaultInstrument;
}

function resolveChannelForInstrument(
  instrument: InstrumentId
): number {
  return INSTRUMENT_MIDI_CHANNEL[instrument] ?? 0;
}

function buildMusicTrack(params: {
  trackName: string;
  events: RecordingEvent[];
  defaultInstrument: InstrumentId;
  bpm: number;
  endTick: number;
  includeTempoMeta: boolean;
}): number[] {
  const {
    trackName,
    events,
    defaultInstrument,
    bpm,
    endTick,
    includeTempoMeta,
  } = params;

  const body: number[] = [];
  const nameBytes = encodeUtf8(trackName);
  if (nameBytes.length > 0) {
    pushMetaEvent(body, 0, 0x03, nameBytes);
  }

  if (includeTempoMeta) {
    pushMetaEvent(body, 0, 0x58, [4, 2, 24, 8]);
    const usPerQuarter = Math.max(100_000, Math.round(60_000_000 / bpm));
    pushMetaEvent(body, 0, 0x51, [
      (usPerQuarter >>> 16) & 0xff,
      (usPerQuarter >>> 8) & 0xff,
      usPerQuarter & 0xff,
    ]);
  }

  // Sort input events stably by offsetMs (noteOff before noteOn on identical timestamp)
  const sorted = events
    .map((ev, idx) => ({ ev, idx }))
    .sort((a, b) => {
      const dt = (a.ev.offsetMs || 0) - (b.ev.offsetMs || 0);
      if (dt !== 0) return dt;
      const rank = (t: RecordingEvent['type']) => (t === 'noteOff' ? 0 : t === 'cc' ? 1 : 2);
      const rt = rank(a.ev.type) - rank(b.ev.type);
      return rt !== 0 ? rt : a.idx - b.idx;
    });

  const messages: ScheduledTrackMessage[] = [];
  let seq = 0;

  // 预扫描本轨全部非打击乐乐器通道集合，于 tick 0 统一发送 Program Change
  const channelProgram = new Map<number, number>();
  const nonPercussionChannels: number[] = [];
  const preScannedInstruments = new Set<InstrumentId>();
  preScannedInstruments.add(defaultInstrument);
  for (const { ev } of sorted) {
    preScannedInstruments.add(resolveEventInstrument(ev, defaultInstrument));
  }
  for (const inst of preScannedInstruments) {
    const ch = resolveChannelForInstrument(inst);
    if (ch === 9) continue;
    const prog = GM_PROGRAM_MAP[inst] ?? 0;
    if (!channelProgram.has(ch)) {
      channelProgram.set(ch, prog);
      nonPercussionChannels.push(ch);
      messages.push({
        tick: 0,
        order: seq++,
        bytes: [0xc0 | ch, prog],
      });
    }
  }

  // Active note count per `${channel}:${midi}` for dangling-note auto-closing
  const activeNotes = new Map<string, number>();
  const pedalDownChannels = new Set<number>();
  let maxEventTick = 0;

  for (const { ev } of sorted) {
    const tick = msToTicks(ev.offsetMs, bpm);
    if (tick > maxEventTick) maxEventTick = tick;

    const inst = resolveEventInstrument(ev, defaultInstrument);
    const channel = resolveChannelForInstrument(inst);

    if (channel !== 9) {
      const desiredProgram = GM_PROGRAM_MAP[inst] ?? 0;
      if (channelProgram.get(channel) !== desiredProgram) {
        channelProgram.set(channel, desiredProgram);
        messages.push({
          tick,
          order: seq++,
          bytes: [0xc0 | channel, desiredProgram],
        });
      }
    }

    if (ev.type === 'noteOn' && typeof ev.midi === 'number') {
      const rawMidi = clampMidiByte(ev.midi, 0, 127);
      const midi = channel === 9 ? clampMidiByte(mapToGmDrumNote(rawMidi), 0, 127) : rawMidi;
      const rawVel = clampMidiByte(ev.velocity ?? 84, 0, 127);
      const scale =
        typeof ev.gainScale === 'number' && Number.isFinite(ev.gainScale) && ev.gainScale > 0
          ? ev.gainScale
          : 1;
      const velocity = rawVel === 0 ? 0 : clampMidiByte(Math.round(rawVel * scale), 1, 127);
      const key = `${channel}:${midi}`;

      if (velocity === 0) {
        const count = activeNotes.get(key) ?? 0;
        if (count > 0) {
          activeNotes.set(key, count - 1);
          messages.push({
            tick,
            order: seq++,
            bytes: [0x80 | channel, midi, 0],
          });
        }
      } else {
        activeNotes.set(key, (activeNotes.get(key) ?? 0) + 1);
        messages.push({
          tick,
          order: seq++,
          bytes: [0x90 | channel, midi, velocity],
        });
      }
    } else if (ev.type === 'noteOff' && typeof ev.midi === 'number') {
      const rawMidi = clampMidiByte(ev.midi, 0, 127);
      const midi = channel === 9 ? clampMidiByte(mapToGmDrumNote(rawMidi), 0, 127) : rawMidi;
      const key = `${channel}:${midi}`;
      const count = activeNotes.get(key) ?? 0;
      if (count > 0) {
        activeNotes.set(key, count - 1);
      }
      messages.push({
        tick,
        order: seq++,
        bytes: [0x80 | channel, midi, 0],
      });
    } else if (ev.type === 'cc' && typeof ev.controller === 'number') {
      const cc = clampMidiByte(ev.controller, 0, 127);
      const val = clampMidiByte(ev.value ?? 0, 0, 127);
      // CC64 延音仅广播至本轨预扫描出的非打击乐声部通道集合，绝不向 Channel 9 鼓组发 CC64
      const targetChannels =
        cc === 64 ? nonPercussionChannels : channel === 9 ? [] : [channel];
      for (const ch of targetChannels) {
        if (cc === 64) {
          if (val >= 64) {
            pedalDownChannels.add(ch);
          } else {
            pedalDownChannels.delete(ch);
          }
        }
        messages.push({
          tick,
          order: seq++,
          bytes: [0xb0 | ch, cc, val],
        });
      }
    }
  }

  // Auto-close any dangling notes & reset sustain pedal at endTick
  const closeTick = Math.max(endTick, maxEventTick + 60);
  for (const [key, count] of activeNotes.entries()) {
    if (count <= 0) continue;
    const [chStr, midiStr] = key.split(':');
    const channel = Number(chStr) & 0x0f;
    const midi = Number(midiStr) & 0x7f;
    for (let i = 0; i < count; i++) {
      messages.push({
        tick: closeTick,
        order: seq++,
        bytes: [0x80 | channel, midi, 0],
      });
    }
  }

  for (const channel of pedalDownChannels) {
    messages.push({
      tick: closeTick,
      order: seq++,
      bytes: [0xb0 | channel, 64, 0],
    });
  }

  messages.sort((a, b) => (a.tick !== b.tick ? a.tick - b.tick : a.order - b.order));

  let prevTick = 0;
  for (const msg of messages) {
    const delta = Math.max(0, msg.tick - prevTick);
    prevTick = msg.tick;
    body.push(...encodeVlq(delta));
    for (let i = 0; i < msg.bytes.length; i++) {
      body.push(msg.bytes[i] & 0xff);
    }
  }

  // End of Track meta event (00 FF 2F 00)
  body.push(0x00, 0xff, 0x2f, 0x00);
  return wrapTrackChunk(body);
}

/**
 * 将单条 `RecordingSession` 编码为标准 MIDI 字节流（SMF Format 0 或多轨 Format 1）
 */
export function exportRecordingToMidiBytes(session: RecordingSession): Uint8Array {
  const bpm = resolveBpm(session);
  const defaultInstrument: InstrumentId =
    session.instrumentMeta?.primaryInstrument ?? 'grand_piano';
  const events = Array.isArray(session.events) ? session.events : [];
  const endTick = Math.max(PPQ, msToTicks(session.durationMs || 0, bpm));

  // Detect distinct trackIds (e.g. dual-track overdub Track 1 & Track 2)
  const trackMap = new Map<number, RecordingEvent[]>();
  for (const ev of events) {
    const tid = ev.trackId ?? 1;
    const bucket = trackMap.get(tid);
    if (bucket) {
      bucket.push(ev);
    } else {
      trackMap.set(tid, [ev]);
    }
  }

  const trackIds = Array.from(trackMap.keys()).sort((a, b) => a - b);
  const useMultiTrack = trackIds.length > 1;
  const chunks: number[][] = [];

  if (useMultiTrack) {
    chunks.push(buildTempoTrack(session, bpm));
    trackIds.forEach((tid) => {
      const trackEvents = trackMap.get(tid) ?? [];
      const firstInstrument =
        trackEvents.find((e) => e.instrument)?.instrument ?? defaultInstrument;
      chunks.push(
        buildMusicTrack({
          trackName: `Track ${tid}`,
          events: trackEvents,
          defaultInstrument: firstInstrument,
          bpm,
          endTick,
          includeTempoMeta: false,
        })
      );
    });
  } else {
    chunks.push(
      buildMusicTrack({
        trackName: (session.scoreTitle || 'Orange Music Recording').trim(),
        events,
        defaultInstrument,
        bpm,
        endTick,
        includeTempoMeta: true,
      })
    );
  }

  // Assemble MThd + MTrk chunks
  const format = useMultiTrack ? 1 : 0;
  const output: number[] = [];
  pushAscii(output, 'MThd');
  pushUint32BE(output, 6);
  pushUint16BE(output, format);
  pushUint16BE(output, chunks.length);
  pushUint16BE(output, PPQ);

  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      output.push(chunk[i]);
    }
  }

  return new Uint8Array(output);
}

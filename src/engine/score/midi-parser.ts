import type {
  ParsedScore,
  ScoreMeasureMeta,
  ScoreNote,
  ScorePedalEvent,
  ScoreStep,
} from '../types';
import { midiToPitchName } from './musicxml-parser';

export interface ParseMidiOptions {
  id?: string;
  titleOverride?: string;
  composerOverride?: string;
}

interface RawMidiNote {
  trackIndex: number;
  channel: number;
  midi: number;
  velocity: number;
  startTick: number;
  endTick: number;
}

interface RawTempoChange {
  tick: number;
  bpm: number;
}

interface RawTimeSigChange {
  tick: number;
  beats: number;
  beatType: number;
}

interface RawPedalTick {
  tick: number;
  type: 'start' | 'stop';
}

const PITCH_CLASS_TO_XML_SHARP: Array<{ step: string; alter: number }> = [
  { step: 'C', alter: 0 },
  { step: 'C', alter: 1 },
  { step: 'D', alter: 0 },
  { step: 'D', alter: 1 },
  { step: 'E', alter: 0 },
  { step: 'F', alter: 0 },
  { step: 'F', alter: 1 },
  { step: 'G', alter: 0 },
  { step: 'G', alter: 1 },
  { step: 'A', alter: 0 },
  { step: 'A', alter: 1 },
  { step: 'B', alter: 0 },
];

const PITCH_CLASS_TO_XML_FLAT: Array<{ step: string; alter: number }> = [
  { step: 'C', alter: 0 },
  { step: 'D', alter: -1 },
  { step: 'D', alter: 0 },
  { step: 'E', alter: -1 },
  { step: 'E', alter: 0 },
  { step: 'F', alter: 0 },
  { step: 'G', alter: -1 },
  { step: 'G', alter: 0 },
  { step: 'A', alter: -1 },
  { step: 'A', alter: 0 },
  { step: 'B', alter: -1 },
  { step: 'B', alter: 0 },
];

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clampBpm(bpm: number): number {
  return Math.max(24, Math.min(240, bpm));
}

function clampMidi(midi: number): number {
  return Math.max(21, Math.min(108, Math.round(midi)));
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

function decodeText(bytes: Uint8Array): string {
  try {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0/g, '').trim();
    }
  } catch {
    // fallback to latin1
  }
  return readAscii(bytes, 0, bytes.length).replace(/\0/g, '').trim();
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 8) | bytes[offset + 1]) >>> 0;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
      0)
  );
}

function readVlq(bytes: Uint8Array, cursor: { pos: number }, end: number): number {
  let value = 0;
  for (let i = 0; i < 4 && cursor.pos < end; i++) {
    const byte = bytes[cursor.pos++];
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) break;
  }
  return value;
}

interface DurationChunk {
  ticks: number;
  type: 'whole' | 'half' | 'quarter' | 'eighth' | '16th';
  dotted: boolean;
}

const CHUNK_TABLE: DurationChunk[] = [
  { ticks: 16, type: 'whole', dotted: false },
  { ticks: 12, type: 'half', dotted: true },
  { ticks: 8, type: 'half', dotted: false },
  { ticks: 6, type: 'quarter', dotted: true },
  { ticks: 4, type: 'quarter', dotted: false },
  { ticks: 3, type: 'eighth', dotted: true },
  { ticks: 2, type: 'eighth', dotted: false },
  { ticks: 1, type: '16th', dotted: false },
];

function decomposeTicksIntoChunks(totalTicks: number): DurationChunk[] {
  let rem = Math.max(1, Math.round(totalTicks));
  const out: DurationChunk[] = [];
  while (rem > 0) {
    const match = CHUNK_TABLE.find((c) => c.ticks <= rem) ?? CHUNK_TABLE[CHUNK_TABLE.length - 1];
    out.push(match);
    rem -= match.ticks;
  }
  return out;
}

function midiToXmlPitch(midi: number, preferFlats: boolean): {
  step: string;
  alter: number;
  octave: number;
} {
  const safe = clampMidi(midi);
  const pc = safe % 12;
  const octave = Math.floor(safe / 12) - 1;
  const table = preferFlats ? PITCH_CLASS_TO_XML_FLAT : PITCH_CLASS_TO_XML_SHARP;
  const entry = table[pc];
  return {
    step: entry.step,
    alter: entry.alter,
    octave,
  };
}

function renderXmlRestChunks(
  ticks: number,
  voice: number,
  staff: number
): string {
  if (ticks <= 0) return '';
  const chunks = decomposeTicksIntoChunks(ticks);
  return chunks
    .map(
      (ch) =>
        `      <note>\n` +
        `        <rest/>\n` +
        `        <duration>${ch.ticks}</duration>\n` +
        `        <voice>${voice}</voice>\n` +
        `        <type>${ch.type}</type>\n` +
        (ch.dotted ? `        <dot/>\n` : '') +
        `        <staff>${staff}</staff>\n` +
        `      </note>`
    )
    .join('\n');
}

function renderXmlChordEvent(
  midis: number[],
  ticks: number,
  voice: number,
  staff: number,
  preferFlats: boolean
): string {
  const chunks = decomposeTicksIntoChunks(ticks);
  const sorted = [...midis].sort((a, b) => a - b);
  const blocks: string[] = [];

  chunks.forEach((ch, cIdx) => {
    const tieStart = cIdx < chunks.length - 1;
    const tieStop = cIdx > 0;
    sorted.forEach((midi, nIdx) => {
      const p = midiToXmlPitch(midi, preferFlats);
      const notationsLines: string[] = [];
      if (tieStop) notationsLines.push('<tied type="stop"/>');
      if (tieStart) notationsLines.push('<tied type="start"/>');

      blocks.push(
        `      <note>\n` +
          (nIdx > 0 ? `        <chord/>\n` : '') +
          `        <pitch><step>${p.step}</step>` +
          (p.alter !== 0 ? `<alter>${p.alter}</alter>` : '') +
          `<octave>${p.octave}</octave></pitch>\n` +
          `        <duration>${ch.ticks}</duration>\n` +
          (tieStop ? `        <tie type="stop"/>\n` : '') +
          (tieStart ? `        <tie type="start"/>\n` : '') +
          `        <voice>${voice}</voice>\n` +
          `        <type>${ch.type}</type>\n` +
          (ch.dotted ? `        <dot/>\n` : '') +
          `        <staff>${staff}</staff>\n` +
          (notationsLines.length > 0
            ? `        <notations>${notationsLines.join('')}</notations>\n`
            : '') +
          `      </note>`
      );
    });
  });

  return blocks.join('\n');
}

function renderSingleStaffMeasureXml(
  staffNotes: ScoreNote[],
  measureStartBeat: number,
  measureTicks: number,
  voice: number,
  staff: number,
  preferFlats: boolean
): string {
  if (staffNotes.length === 0) {
    return renderXmlRestChunks(measureTicks, voice, staff);
  }

  // 将该小节该声部的音符量化到 16 分音符网格 (divisions = 4)
  const grouped = new Map<number, ScoreNote[]>();
  for (const n of staffNotes) {
    const relTicks = Math.round((n.beatStart - measureStartBeat) * 4);
    const startTick = Math.max(0, Math.min(measureTicks - 1, relTicks));
    const list = grouped.get(startTick);
    if (list) {
      list.push(n);
    } else {
      grouped.set(startTick, [n]);
    }
  }

  const onsetTicks = Array.from(grouped.keys()).sort((a, b) => a - b);
  const parts: string[] = [];
  let cursor = 0;

  for (let i = 0; i < onsetTicks.length; i++) {
    const startTick = onsetTicks[i];
    if (startTick > cursor) {
      parts.push(renderXmlRestChunks(startTick - cursor, voice, staff));
      cursor = startTick;
    }

    const nextOnset = i + 1 < onsetTicks.length ? onsetTicks[i + 1] : measureTicks;
    const maxAvail = Math.max(1, nextOnset - startTick);
    const groupNotes = grouped.get(startTick)!;
    const desiredTicks = Math.max(
      1,
      Math.round(
        Math.min(...groupNotes.map((g) => Math.max(0.25, g.durationBeats) * 4))
      )
    );
    const actualDur = Math.min(maxAvail, desiredTicks);
    const uniqueMidis = Array.from(new Set(groupNotes.map((g) => g.midi)));

    parts.push(renderXmlChordEvent(uniqueMidis, actualDur, voice, staff, preferFlats));
    cursor += actualDur;
  }

  if (cursor < measureTicks) {
    parts.push(renderXmlRestChunks(measureTicks - cursor, voice, staff));
  }

  return parts.filter(Boolean).join('\n');
}

export interface QuantizedXmlMeta {
  title: string;
  composer: string;
  targetBpm: number;
  timeSignature: { beats: number; beatType: number };
  keySignatureFifths: number;
  measures: ScoreMeasureMeta[];
}

/**
 * 将已解析/量化的数据构建为标准双谱表 MusicXML（divisions = 4，支持 OSMD 五线谱渲染与二次 parseMusicXml）
 */
export function buildQuantizedMusicXmlFromParsed(
  meta: QuantizedXmlMeta,
  notes: readonly ScoreNote[]
): string {
  const preferFlats = meta.keySignatureFifths < 0;
  const divisions = 4;
  const totalMeasures = Math.max(1, meta.measures.length);

  // 按小节索引桶，提升长曲序列化性能
  const notesByMeasure = new Map<number, ScoreNote[]>();
  for (const n of notes) {
    const arr = notesByMeasure.get(n.measureNumber);
    if (arr) arr.push(n);
    else notesByMeasure.set(n.measureNumber, [n]);
  }

  const measureXmlBlocks: string[] = [];
  let prevBeats = -1;
  let prevBeatType = -1;
  let prevBpm = -1;

  for (let i = 0; i < totalMeasures; i++) {
    const m = meta.measures[i] ?? {
      measureIndex: i,
      measureNumber: i + 1,
      startBeat: i * meta.timeSignature.beats * (4 / meta.timeSignature.beatType),
      endBeat: (i + 1) * meta.timeSignature.beats * (4 / meta.timeSignature.beatType),
      beats: meta.timeSignature.beats,
      beatType: meta.timeSignature.beatType,
      bpm: meta.targetBpm,
      firstStepIndex: 0,
      lastStepIndex: 0,
    };

    const mBeats = Math.max(0.25, m.endBeat - m.startBeat);
    const measureTicks = Math.max(1, Math.round(mBeats * divisions));
    const lines: string[] = [];
    lines.push(`    <measure number="${m.measureNumber}">`);

    const needTime = i === 0 || m.beats !== prevBeats || m.beatType !== prevBeatType;
    if (i === 0 || needTime) {
      lines.push('      <attributes>');
      if (i === 0) {
        lines.push(`        <divisions>${divisions}</divisions>`);
        lines.push(`        <key><fifths>${meta.keySignatureFifths}</fifths></key>`);
      }
      if (needTime) {
        lines.push(
          `        <time><beats>${m.beats}</beats><beat-type>${m.beatType}</beat-type></time>`
        );
      }
      if (i === 0) {
        lines.push('        <staves>2</staves>');
        lines.push('        <clef number="1"><sign>G</sign><line>2</line></clef>');
        lines.push('        <clef number="2"><sign>F</sign><line>4</line></clef>');
      }
      lines.push('      </attributes>');
    }

    if (i === 0 || Math.abs(m.bpm - prevBpm) >= 1) {
      lines.push(
        `      <direction placement="above"><direction-type><words/></direction-type><sound tempo="${Math.round(m.bpm)}"/></direction>`
      );
      prevBpm = m.bpm;
    }

    const mNotes = notesByMeasure.get(m.measureNumber) ?? [];
    const rhNotes = mNotes.filter((n) => n.hand === 'right');
    const lhNotes = mNotes.filter((n) => n.hand === 'left');

    lines.push(
      renderSingleStaffMeasureXml(rhNotes, m.startBeat, measureTicks, 1, 1, preferFlats)
    );
    lines.push(`      <backup><duration>${measureTicks}</duration></backup>`);
    lines.push(
      renderSingleStaffMeasureXml(lhNotes, m.startBeat, measureTicks, 2, 2, preferFlats)
    );

    lines.push('    </measure>');
    measureXmlBlocks.push(lines.join('\n'));

    prevBeats = m.beats;
    prevBeatType = m.beatType;
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<score-partwise version="3.1">',
    `  <work><work-title>${escapeXml(meta.title)}</work-title></work>`,
    `  <identification><creator type="composer">${escapeXml(meta.composer)}</creator></identification>`,
    '  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>',
    '  <part id="P1">',
    measureXmlBlocks.join('\n'),
    '  </part>',
    '</score-partwise>',
  ].join('\n');
}

function classifyTrackHands(
  notes: RawMidiNote[],
  trackNames: Map<number, string>
): Map<number, 'left' | 'right'> {
  const byTrack = new Map<number, { count: number; pitchSum: number }>();
  for (const n of notes) {
    const stat = byTrack.get(n.trackIndex) ?? { count: 0, pitchSum: 0 };
    stat.count += 1;
    stat.pitchSum += n.midi;
    byTrack.set(n.trackIndex, stat);
  }

  const activeTracks = Array.from(byTrack.entries()).map(([trackIndex, s]) => ({
    trackIndex,
    avgPitch: s.pitchSum / Math.max(1, s.count),
    name: (trackNames.get(trackIndex) ?? '').toLowerCase(),
  }));

  const assignment = new Map<number, 'left' | 'right'>();
  if (activeTracks.length <= 1) {
    return assignment;
  }

  // 先按轨道名显式语义，未命中再按平均音高高低拆分
  const explicitLeft = new Set<number>();
  const explicitRight = new Set<number>();
  for (const t of activeTracks) {
    if (/(left|\blh\b|bass|accomp|左手|低音)/.test(t.name)) {
      explicitLeft.add(t.trackIndex);
    } else if (/(right|\brh\b|treble|melody|右手|高音)/.test(t.name)) {
      explicitRight.add(t.trackIndex);
    }
  }

  if (explicitLeft.size > 0 && explicitRight.size > 0) {
    for (const t of activeTracks) {
      if (explicitLeft.has(t.trackIndex)) assignment.set(t.trackIndex, 'left');
      else if (explicitRight.has(t.trackIndex)) assignment.set(t.trackIndex, 'right');
      else assignment.set(t.trackIndex, t.avgPitch >= 60 ? 'right' : 'left');
    }
    return assignment;
  }

  activeTracks.sort((a, b) => b.avgPitch - a.avgPitch);
  const splitIdx = Math.max(1, Math.floor(activeTracks.length / 2));
  activeTracks.forEach((t, idx) => {
    assignment.set(t.trackIndex, idx < splitIdx ? 'right' : 'left');
  });
  return assignment;
}

/**
 * 解析 Standard MIDI File（Type 0 / Type 1）ArrayBuffer 为统一 ParsedScore，
 * 并同时生成可由 OSMD 渲染的量化双谱表 MusicXML
 */
export function parseMidiArrayBuffer(
  buffer: ArrayBuffer,
  options: ParseMidiOptions = {}
): ParsedScore {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 14 || readAscii(bytes, 0, 4) !== 'MThd') {
    throw new Error('MIDI 文件解析失败：未找到有效的 MThd 文件头。');
  }

  const headerLen = readUint32BE(bytes, 4);
  if (headerLen < 6 || 8 + headerLen > bytes.length) {
    throw new Error('MIDI 文件头长度损坏。');
  }

  const format = readUint16BE(bytes, 8);
  if (format > 2) {
    throw new Error(`暂不支持的 MIDI 格式类型 (${format})。`);
  }

  const declaredTracks = readUint16BE(bytes, 10);
  const divisionRaw = readUint16BE(bytes, 12);
  let ticksPerQuarter = 480;
  if ((divisionRaw & 0x8000) === 0) {
    ticksPerQuarter = Math.max(1, divisionRaw);
  } else {
    // SMPTE 帧率模式兜底换算为等效 ticks/quarter
    const fpsRaw = ((divisionRaw >> 8) & 0x7f) || 25;
    const ticksPerFrame = divisionRaw & 0xff || 40;
    ticksPerQuarter = Math.max(24, Math.round((fpsRaw * ticksPerFrame) / 2));
  }

  const trackNames = new Map<number, string>();
  const rawNotes: RawMidiNote[] = [];
  const rawTempoChanges: RawTempoChange[] = [];
  const rawTimeSigs: RawTimeSigChange[] = [];
  const rawPedals: RawPedalTick[] = [];
  let keySignatureFifths = 0;
  let keySigFound = false;

  let offset = 8 + headerLen;
  let parsedTrackCount = 0;

  while (offset + 8 <= bytes.length && parsedTrackCount < Math.max(1, declaredTracks)) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkLen = readUint32BE(bytes, offset + 4);
    const trackStart = offset + 8;
    const trackEnd = Math.min(bytes.length, trackStart + chunkLen);
    offset = trackEnd;

    if (chunkId !== 'MTrk') {
      continue;
    }

    const trackIndex = parsedTrackCount++;
    const cursor = { pos: trackStart };
    let absTick = 0;
    let runningStatus = 0;
    const activeNotes = new Map<string, Array<{ startTick: number; velocity: number }>>();

    while (cursor.pos < trackEnd) {
      absTick += readVlq(bytes, cursor, trackEnd);
      if (cursor.pos >= trackEnd) break;

      let status = bytes[cursor.pos];
      if (status < 0x80) {
        if (runningStatus === 0) {
          cursor.pos++;
          continue;
        }
        status = runningStatus;
      } else {
        cursor.pos++;
        if (status < 0xf0) {
          runningStatus = status;
        } else {
          runningStatus = 0;
        }
      }

      if (status === 0xff) {
        if (cursor.pos >= trackEnd) break;
        const metaType = bytes[cursor.pos++];
        const metaLen = readVlq(bytes, cursor, trackEnd);
        const dataStart = cursor.pos;
        const dataEnd = Math.min(trackEnd, dataStart + metaLen);
        cursor.pos = dataEnd;

        if (metaType === 0x03 && dataEnd > dataStart) {
          const text = decodeText(bytes.subarray(dataStart, dataEnd));
          if (text && !trackNames.has(trackIndex)) {
            trackNames.set(trackIndex, text);
          }
        } else if (metaType === 0x51 && dataEnd - dataStart >= 3) {
          const usPerQuarter =
            (bytes[dataStart] << 16) | (bytes[dataStart + 1] << 8) | bytes[dataStart + 2];
          if (usPerQuarter > 0) {
            rawTempoChanges.push({
              tick: absTick,
              bpm: clampBpm(60_000_000 / usPerQuarter),
            });
          }
        } else if (metaType === 0x58 && dataEnd - dataStart >= 2) {
          const nn = Math.max(1, bytes[dataStart]);
          const ddPow = Math.min(6, bytes[dataStart + 1]);
          const dd = Math.pow(2, ddPow);
          rawTimeSigs.push({ tick: absTick, beats: nn, beatType: dd });
        } else if (metaType === 0x59 && dataEnd - dataStart >= 2 && !keySigFound) {
          const sf = bytes[dataStart] > 127 ? bytes[dataStart] - 256 : bytes[dataStart];
          keySignatureFifths = Math.max(-7, Math.min(7, sf));
          keySigFound = true;
        } else if (metaType === 0x2f) {
          break;
        }
        continue;
      }

      if (status === 0xf0 || status === 0xf7) {
        const syxLen = readVlq(bytes, cursor, trackEnd);
        cursor.pos = Math.min(trackEnd, cursor.pos + syxLen);
        continue;
      }

      const eventType = status & 0xf0;
      const channel = status & 0x0f;

      // Program change (0xC0) & Channel pressure (0xD0) only have 1 byte
      if (eventType === 0xc0 || eventType === 0xd0) {
        cursor.pos = Math.min(trackEnd, cursor.pos + 1);
        continue;
      }

      if (cursor.pos + 1 >= trackEnd) break;
      const d1 = bytes[cursor.pos++];
      const d2 = bytes[cursor.pos++];

      if (eventType === 0x90 && d2 > 0) {
        const key = `${channel}:${d1}`;
        const stack = activeNotes.get(key) ?? [];
        stack.push({ startTick: absTick, velocity: d2 });
        activeNotes.set(key, stack);
      } else if (eventType === 0x80 || (eventType === 0x90 && d2 === 0)) {
        const key = `${channel}:${d1}`;
        const stack = activeNotes.get(key);
        const startItem = stack?.shift();
        if (startItem) {
          rawNotes.push({
            trackIndex,
            channel,
            midi: clampMidi(d1),
            velocity: startItem.velocity,
            startTick: startItem.startTick,
            endTick: Math.max(startItem.startTick + 1, absTick),
          });
        }
      } else if (eventType === 0xb0 && d1 === 64) {
        rawPedals.push({
          tick: absTick,
          type: d2 >= 64 ? 'start' : 'stop',
        });
      }
    }

    // 兜底闭合未配对的悬挂音符
    for (const [key, stack] of activeNotes.entries()) {
      const channel = Number.parseInt(key.split(':')[0] || '0', 10);
      const midi = Number.parseInt(key.split(':')[1] || '60', 10);
      for (const item of stack) {
        rawNotes.push({
          trackIndex,
          channel,
          midi: clampMidi(midi),
          velocity: item.velocity,
          startTick: item.startTick,
          endTick: Math.max(item.startTick + ticksPerQuarter, absTick),
        });
      }
    }
  }

  // 自动忽略第 10 通道鼓组，除非整个文件只有鼓组音符
  const nonDrumNotes = rawNotes.filter((n) => n.channel !== 9);
  const candidateNotes = nonDrumNotes.length > 0 ? nonDrumNotes : rawNotes;

  if (candidateNotes.length === 0) {
    throw new Error('MIDI 文件中未检测到有效钢琴音符。');
  }
  if (candidateNotes.length > 50_000) {
    throw new Error('MIDI 文件音符数量超过 50,000 个安全上限，请精简音轨或分乐章后再导入。');
  }

  // 构建 Tempo Map
  rawTempoChanges.sort((a, b) => a.tick - b.tick);
  const tempoSegments: Array<{ startTick: number; startSec: number; bpm: number }> = [
    { startTick: 0, startSec: 0, bpm: 120 },
  ];
  for (const tc of rawTempoChanges) {
    const prev = tempoSegments[tempoSegments.length - 1];
    if (tc.tick <= prev.startTick) {
      prev.bpm = tc.bpm;
      continue;
    }
    const deltaBeats = (tc.tick - prev.startTick) / ticksPerQuarter;
    const elapsedSec = (deltaBeats * 60) / prev.bpm;
    tempoSegments.push({
      startTick: tc.tick,
      startSec: prev.startSec + elapsedSec,
      bpm: tc.bpm,
    });
  }

  const tickToSec = (tick: number): number => {
    const safe = Math.max(0, tick);
    let idx = 0;
    for (let i = 1; i < tempoSegments.length; i++) {
      if (tempoSegments[i].startTick <= safe) idx = i;
      else break;
    }
    const seg = tempoSegments[idx];
    const beats = (safe - seg.startTick) / ticksPerQuarter;
    return seg.startSec + (beats * 60) / seg.bpm;
  };

  // 清洗 <20ms 毛刺音符
  const cleanedNotes = candidateNotes.filter((n) => {
    const durSec = tickToSec(n.endTick) - tickToSec(n.startTick);
    return durSec >= 0.02;
  });
  const finalRawNotes = cleanedNotes.length > 0 ? cleanedNotes : candidateNotes;

  // 加权主速度
  let maxEndTick = ticksPerQuarter * 4;
  for (let i = 0; i < finalRawNotes.length; i++) {
    if (finalRawNotes[i].endTick > maxEndTick) {
      maxEndTick = finalRawNotes[i].endTick;
    }
  }
  let weightedBpmSum = 0;
  let totalTickSpan = 0;
  for (let i = 0; i < tempoSegments.length; i++) {
    const segStart = tempoSegments[i].startTick;
    const segEnd =
      i + 1 < tempoSegments.length ? tempoSegments[i + 1].startTick : maxEndTick;
    const span = Math.max(0, segEnd - segStart);
    weightedBpmSum += tempoSegments[i].bpm * span;
    totalTickSpan += span;
  }
  const targetBpm = Math.round(
    clampBpm(totalTickSpan > 0 ? weightedBpmSum / totalTickSpan : tempoSegments[0].bpm)
  );

  // 拍号表与小节索引表
  rawTimeSigs.sort((a, b) => a.tick - b.tick);
  const timeSigMap: Array<{ startBeat: number; beats: number; beatType: number }> = [
    { startBeat: 0, beats: 4, beatType: 4 },
  ];
  for (const ts of rawTimeSigs) {
    const beat = ts.tick / ticksPerQuarter;
    const prev = timeSigMap[timeSigMap.length - 1];
    if (beat <= prev.startBeat + 0.01) {
      prev.beats = ts.beats;
      prev.beatType = ts.beatType;
    } else {
      timeSigMap.push({ startBeat: beat, beats: ts.beats, beatType: ts.beatType });
    }
  }
  const initialTimeSig = {
    beats: timeSigMap[0].beats,
    beatType: timeSigMap[0].beatType,
  };

  let maxBeatEnd = initialTimeSig.beats * (4 / initialTimeSig.beatType);
  for (let i = 0; i < finalRawNotes.length; i++) {
    const endBeat = finalRawNotes[i].endTick / ticksPerQuarter;
    if (endBeat > maxBeatEnd) {
      maxBeatEnd = endBeat;
    }
  }

  const getBpmAtBeat = (beat: number): number => {
    const tick = beat * ticksPerQuarter;
    let bpm = tempoSegments[0].bpm;
    for (const seg of tempoSegments) {
      if (seg.startTick <= tick + 1) bpm = seg.bpm;
      else break;
    }
    return Math.round(bpm);
  };

  const getTimeSigAtBeat = (beat: number): { beats: number; beatType: number } => {
    let cur = timeSigMap[0];
    for (const ts of timeSigMap) {
      if (ts.startBeat <= beat + 0.01) cur = ts;
      else break;
    }
    return { beats: cur.beats, beatType: cur.beatType };
  };

  const measures: ScoreMeasureMeta[] = [];
  let cursorBeat = 0;
  let measureIdx = 0;
  while (cursorBeat < maxBeatEnd - 0.01 || measureIdx === 0) {
    if (measureIdx >= 1000) {
      throw new Error('MIDI 文件小节数超过 1,000 小节安全上限，请分段后再导入。');
    }
    const ts = getTimeSigAtBeat(cursorBeat);
    const mLen = Math.max(0.25, ts.beats * (4 / ts.beatType));
    measures.push({
      measureIndex: measureIdx,
      measureNumber: measureIdx + 1,
      startBeat: cursorBeat,
      endBeat: cursorBeat + mLen,
      beats: ts.beats,
      beatType: ts.beatType,
      bpm: getBpmAtBeat(cursorBeat),
      firstStepIndex: -1,
      lastStepIndex: -1,
    });
    cursorBeat += mLen;
    measureIdx++;
  }

  const findMeasureForBeat = (beat: number): ScoreMeasureMeta => {
    let lo = 0;
    let hi = measures.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (beat < measures[mid].endBeat - 0.005) {
        hi = mid;
      } else {
        lo = mid + 1;
      }
    }
    return measures[lo] ?? measures[measures.length - 1];
  };

  // 智能左右手分配
  const trackHandMap = classifyTrackHands(finalRawNotes, trackNames);
  const scoreNotes: ScoreNote[] = finalRawNotes.map((raw, idx) => {
    const beatStart = raw.startTick / ticksPerQuarter;
    const durationBeats = Math.max(0.06, (raw.endTick - raw.startTick) / ticksPerQuarter);
    const startTimeSec = tickToSec(raw.startTick);
    const durationSec = Math.max(0.02, tickToSec(raw.endTick) - startTimeSec);
    const mMeta = findMeasureForBeat(beatStart);
    const hand: 'left' | 'right' =
      trackHandMap.get(raw.trackIndex) ?? (raw.midi >= 60 ? 'right' : 'left');

    return {
      id: `midi-${idx}`,
      midi: raw.midi,
      pitchName: midiToPitchName(raw.midi),
      measureIndex: mMeta.measureIndex,
      measureNumber: mMeta.measureNumber,
      beatStart,
      durationBeats,
      startTimeSec,
      durationSec,
      hand,
      voice: hand === 'right' ? 1 : 2,
      staff: hand === 'right' ? 1 : 2,
      dynamicVelocity: raw.velocity,
      stepIndex: 0,
    };
  });

  scoreNotes.sort((a, b) => {
    if (Math.abs(a.beatStart - b.beatStart) > 0.004) {
      return a.beatStart - b.beatStart;
    }
    return a.midi - b.midi;
  });

  // 和弦聚簇容差 ~0.04 拍
  const CHORD_CLUSTER_TOLERANCE_BEAT = 0.04;
  const steps: ScoreStep[] = [];
  for (const n of scoreNotes) {
    let lastStep = steps[steps.length - 1];
    if (
      !lastStep ||
      Math.abs(n.beatStart - lastStep.beatStart) > CHORD_CLUSTER_TOLERANCE_BEAT
    ) {
      lastStep = {
        stepIndex: steps.length,
        beatStart: n.beatStart,
        startTimeSec: n.startTimeSec,
        measureIndex: n.measureIndex,
        measureNumber: n.measureNumber,
        notes: [],
      };
      steps.push(lastStep);
    }
    n.stepIndex = lastStep.stepIndex;
    lastStep.notes.push(n);
  }

  const stepBoundsByMeasure = new Map<number, { first: number; last: number }>();
  for (const step of steps) {
    const cur = stepBoundsByMeasure.get(step.measureNumber);
    if (!cur) {
      stepBoundsByMeasure.set(step.measureNumber, {
        first: step.stepIndex,
        last: step.stepIndex,
      });
    } else {
      cur.last = step.stepIndex;
    }
  }

  for (const m of measures) {
    const bounds = stepBoundsByMeasure.get(m.measureNumber);
    m.firstStepIndex = bounds?.first ?? -1;
    m.lastStepIndex = bounds?.last ?? -1;
  }

  rawPedals.sort((a, b) => a.tick - b.tick);
  const pedalEvents: ScorePedalEvent[] = rawPedals.map((p) => {
    const beatStart = p.tick / ticksPerQuarter;
    const mMeta = findMeasureForBeat(beatStart);
    return {
      type: p.type,
      beatStart,
      startTimeSec: tickToSec(p.tick),
      measureNumber: mMeta.measureNumber,
    };
  });

  const firstTrackName = trackNames.get(0);
  const title =
    options.titleOverride?.trim() || firstTrackName || 'MIDI Piano Piece';
  const composer = options.composerOverride?.trim() || 'Imported MIDI';

  const totalBeats = measures[measures.length - 1]?.endBeat ?? 4;
  let lastNoteEndSec = (totalBeats * 60) / Math.max(1, targetBpm);
  for (let i = 0; i < scoreNotes.length; i++) {
    const endSec = scoreNotes[i].startTimeSec + scoreNotes[i].durationSec;
    if (endSec > lastNoteEndSec) {
      lastNoteEndSec = endSec;
    }
  }

  const musicXml = buildQuantizedMusicXmlFromParsed(
    {
      title,
      composer,
      targetBpm,
      timeSignature: initialTimeSig,
      keySignatureFifths,
      measures,
    },
    scoreNotes
  );

  return {
    id: options.id ?? `midi-${Date.now()}`,
    title,
    composer,
    targetBpm,
    timeSignature: initialTimeSig,
    keySignatureFifths,
    totalMeasures: measures.length,
    totalBeats,
    durationSec: lastNoteEndSec,
    measures,
    pedalEvents: pedalEvents.length > 0 ? pedalEvents : undefined,
    notes: scoreNotes,
    steps,
    musicXml,
  };
}

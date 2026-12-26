// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  computeOctaveGuideLines,
  computePianoKeySlots,
  getPianoRangeBounds,
} from '../src/engine/score/piano-geometry';
import { parseMidiArrayBuffer } from '../src/engine/score/midi-parser';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { buildJianpuScore } from '../src/engine/score/jianpu-converter';
import { ScoreFollower } from '../src/engine/score/score-follower';
import {
  evaluateEarAttempt,
  generateEarChallenge,
} from '../src/engine/ear/ear-training';
import { useUiStore } from '../src/stores/ui';
import { EDITORIAL_DIRECTORY_LINKS } from '../src/data/editorial-home';
import { buildAppRoutes } from '../src/router/routes';
import { zhCNMessages } from '../src/i18n/zh-CN';
import { enUSMessages } from '../src/i18n/en-US';

const ROOT = resolve(__dirname, '..');

function writeUint32BE(val: number): number[] {
  return [(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff];
}

function writeUint16BE(val: number): number[] {
  return [(val >>> 8) & 0xff, val & 0xff];
}

function encodeVlq(val: number): number[] {
  const bytes: number[] = [val & 0x7f];
  let v = val >>> 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  return bytes;
}

function buildTrackChunk(events: number[]): number[] {
  // Append End-of-Track (00 FF 2F 00)
  const full = [...events, 0x00, 0xff, 0x2f, 0x00];
  return [
    0x4d,
    0x54,
    0x72,
    0x6b, // MTrk
    ...writeUint32BE(full.length),
    ...full,
  ];
}

/**
 * 构造标准 Type 1 多轨 MIDI 字节流：
 * - Set Tempo = 120 BPM (500,000 us/quarter)
 * - Time Signature = 4/4
 * - Key Signature = D 大调 (fifths = 2)
 * - Track 0: 右手高音双音和弦 + 旋律 + CC64 延音踏板
 * - Track 1: 左手低音伴奏
 */
function buildSampleType1Midi(): ArrayBuffer {
  const ppq = 480;
  // MThd: format 1, 2 tracks, 480 tpq
  const header = [
    0x4d,
    0x54,
    0x68,
    0x64,
    ...writeUint32BE(6),
    ...writeUint16BE(1),
    ...writeUint16BE(2),
    ...writeUint16BE(ppq),
  ];

  // Track 0 (Right Hand)
  const t0: number[] = [
    // Meta Track Name "RH Melody"
    0x00,
    0xff,
    0x03,
    9,
    ...Array.from('RH Melody').map((c) => c.charCodeAt(0)),
    // Meta Set Tempo 120 BPM -> 500000 = 0x07A120
    0x00,
    0xff,
    0x51,
    0x03,
    0x07,
    0xa1,
    0x20,
    // Meta Time Signature 4/4 -> nn=4, dd=2(4), cc=24, bb=8
    0x00,
    0xff,
    0x58,
    0x04,
    0x04,
    0x02,
    0x18,
    0x08,
    // Meta Key Signature D major -> fifths=+2, mode=0
    0x00,
    0xff,
    0x59,
    0x02,
    0x02,
    0x00,
    // CC64 sustain down at tick 0
    0x00,
    0xb0,
    64,
    127,
    // Chord F#4(66) + A4(69) at tick 0, 2nd note shifted +12 ticks (~0.025 beat <= 0.04 cluster tol)
    0x00,
    0x90,
    66,
    84,
    ...encodeVlq(12),
    0x90,
    69,
    84,
    // NoteOff both after ~1 beat
    ...encodeVlq(468),
    0x80,
    66,
    0,
    0x00,
    0x80,
    69,
    0,
    // Next melody D5(74) for 1 beat
    0x00,
    0x90,
    74,
    90,
    ...encodeVlq(480),
    0x80,
    74,
    0,
    // CC64 sustain up
    0x00,
    0xb0,
    64,
    0,
  ];

  // Track 1 (Left Hand Bass)
  const t1: number[] = [
    0x00,
    0xff,
    0x03,
    7,
    ...Array.from('LH Bass').map((c) => c.charCodeAt(0)),
    // D3(50) at beat 0 for 2 beats
    0x00,
    0x91,
    50,
    72,
    ...encodeVlq(960),
    0x81,
    50,
    0,
    // A2(45) at beat 2 for 2 beats
    0x00,
    0x91,
    45,
    72,
    ...encodeVlq(960),
    0x81,
    45,
    0,
  ];

  const all = [...header, ...buildTrackChunk(t0), ...buildTrackChunk(t1)];
  return new Uint8Array(all).buffer;
}

describe('v0.7.0 Waterfall, MIDI Import & Ear Training', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('1. 琴键几何模型精确对齐 37 键 (22 白键) 与 88 键 (52 白键)', () => {
    const slots37 = computePianoKeySlots('37');
    const bounds37 = getPianoRangeBounds('37');
    expect(bounds37.totalWhites).toBe(22);
    expect(slots37.size).toBe(37);

    const slots88 = computePianoKeySlots('88');
    const bounds88 = getPianoRangeBounds('88');
    expect(bounds88.totalWhites).toBe(52);
    expect(slots88.size).toBe(88);

    for (const s of slots88.values()) {
      expect(s.leftRatio).toBeGreaterThanOrEqual(0);
      expect(s.leftRatio + s.widthRatio).toBeLessThanOrEqual(1.0001);
    }

    // 验证黑键 C#4 (61) 精确跨在 C4 (60) 与 D4 (62) 交界处
    const c4 = slots37.get(60)!;
    const cs4 = slots37.get(61)!;
    const d4 = slots37.get(62)!;
    expect(c4.isBlack).toBe(false);
    expect(cs4.isBlack).toBe(true);
    expect(cs4.leftRatio).toBeLessThan(d4.leftRatio);
    expect(cs4.leftRatio + cs4.widthRatio).toBeGreaterThan(c4.leftRatio + c4.widthRatio - 0.001);

    const octLines = computeOctaveGuideLines('37');
    expect(octLines.map((o) => o.label)).toEqual(['C3', 'C4', 'C5', 'C6']);
  });

  it('2. MIDI 二进制解析提取 BPM/拍号/调号/左右手/和弦聚簇/踏板并生成可二次解析的量化 MusicXML', () => {
    const midiBuf = buildSampleType1Midi();
    const parsed = parseMidiArrayBuffer(midiBuf, { titleOverride: 'Test D Major MIDI' });

    expect(parsed.title).toBe('Test D Major MIDI');
    expect(parsed.targetBpm).toBe(120);
    expect(parsed.timeSignature).toEqual({ beats: 4, beatType: 4 });
    expect(parsed.keySignatureFifths).toBe(2);
    expect(parsed.pedalEvents?.length).toBe(2);

    // 验证左右手拆分正确
    const rhNotes = parsed.notes.filter((n) => n.hand === 'right');
    const lhNotes = parsed.notes.filter((n) => n.hand === 'left');
    expect(rhNotes.map((n) => n.midi)).toContain(66);
    expect(rhNotes.map((n) => n.midi)).toContain(74);
    expect(lhNotes.map((n) => n.midi)).toEqual([50, 45]);

    // 验证和弦聚簇（66 与延迟 12 tick 的 69 合并入第 0 步）
    expect(parsed.steps[0].notes.map((n) => n.midi)).toContain(66);
    expect(parsed.steps[0].notes.map((n) => n.midi)).toContain(69);

    // 生成的 MusicXML 可被 parseMusicXml 无报错二次解析，并被 Jianpu + ScoreFollower 消费
    const reparsed = parseMusicXml(parsed.musicXml, { id: 'reparse-check' });
    expect(reparsed.targetBpm).toBe(120);
    expect(reparsed.keySignatureFifths).toBe(2);
    expect(reparsed.timeSignature).toEqual({ beats: 4, beatType: 4 });
    expect(reparsed.notes.length).toBeGreaterThanOrEqual(4);

    const jianpu = buildJianpuScore(reparsed, 'movable');
    expect(jianpu.measures.length).toBeGreaterThanOrEqual(1);

    const follower = new ScoreFollower({
      steps: reparsed.steps,
      mode: 'practice',
      practiceAdvanceMode: 'wait',
      handFilter: 'both',
    });
    expect(follower.getSnapshot().totalSteps).toBeGreaterThanOrEqual(2);
  });

  it('3. 听音练耳引擎满足大小调音阶合法性、无全同音与逐步判分状态机', () => {
    const major = generateEarChallenge({
      keyRoot: 0,
      scaleMode: 'major',
      noteCount: 5,
    });
    expect(major.targetMidis).toHaveLength(5);
    expect(new Set(major.targetMidis).size).toBeGreaterThan(1);
    const cMajorPcs = new Set([0, 2, 4, 5, 7, 9, 11]);
    for (const m of major.targetMidis) {
      expect(cMajorPcs.has(m % 12)).toBe(true);
    }

    const minor = generateEarChallenge({
      keyRoot: 9, // A natural minor
      scaleMode: 'minor',
      noteCount: 4,
    });
    expect(minor.targetMidis).toHaveLength(4);

    // 逐步作答：按错 -> correct -> completed
    expect(evaluateEarAttempt([60, 64, 67], 0, 61)).toBe('wrong');
    expect(evaluateEarAttempt([60, 64, 67], 0, 60)).toBe('correct');
    expect(evaluateEarAttempt([60, 64, 67], 1, 64)).toBe('correct');
    expect(evaluateEarAttempt([60, 64, 67], 2, 67)).toBe('completed');
  });

  it('4. 谱面三选一切换、MIDI 导入入口与听音练耳双端入口均正确接入且严守测评红线', () => {
    const uiStore = useUiStore();
    uiStore.setScoreNotationMode('waterfall');
    expect(uiStore.scoreNotationMode).toBe('waterfall');
    uiStore.setScoreNotationMode('staff');

    const practiceSrc = readFileSync(resolve(ROOT, 'src/views/PracticeView.vue'), 'utf8');
    const waterfallSrc = readFileSync(
      resolve(ROOT, 'src/components/WaterfallScoreViewer.vue'),
      'utf8'
    );
    const pianoSrc = readFileSync(
      resolve(ROOT, 'src/components/PianoKeyboard.vue'),
      'utf8'
    );
    const librarySrc = readFileSync(resolve(ROOT, 'src/views/LibraryView.vue'), 'utf8');
    const drawerSrc = readFileSync(
      resolve(ROOT, 'src/components/layout/SideMenuDrawer.vue'),
      'utf8'
    );

    expect(practiceSrc).toContain('WaterfallScoreViewer');
    expect(practiceSrc).toContain('idleHintHeaderText');
    expect(waterfallSrc).toContain('notation-pill-waterfall');
    expect(pianoSrc).toContain("if (props.mode === 'assessment') return map;");
    expect(librarySrc).toContain('.mid,.midi');
    expect(drawerSrc).toContain('/ear-training');

    expect(EDITORIAL_DIRECTORY_LINKS.some((l) => l.path === '/ear-training')).toBe(true);

    const dummy = { template: '<div />' };
    const routes = buildAppRoutes({
      library: dummy,
      practice: dummy,
      instrument: dummy,
      archive: dummy,
      recordings: dummy,
      settings: dummy,
      earTraining: dummy,
    });
    expect(routes.some((r) => r.path === '/ear-training')).toBe(true);

    // 校验双语词条完整
    expect(zhCNMessages.practice.notationWaterfall).toBeTruthy();
    expect(enUSMessages.practice.notationWaterfall).toBeTruthy();
    expect(zhCNMessages.ear.pageTitle).toBeTruthy();
    expect(enUSMessages.ear.pageTitle).toBeTruthy();
  });
});

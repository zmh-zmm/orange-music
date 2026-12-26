import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { BUILTIN_SCORE_CATALOG } from '../src/data/score-catalog';
import { extractWeakMeasureZones } from '../src/engine/evaluator/scorer';
import { shapeExpressiveVelocity } from '../src/engine/midi/expressive-shaper';
import { MockBlePianoDriver } from '../src/engine/midi/mock-ble-driver';
import {
  extractMusicXmlFromMxlBuffer,
  parseMusicXml,
} from '../src/engine/score/musicxml-parser';
import { ScoreFollower } from '../src/engine/score/score-follower';
import { computeScoreRenderWindow } from '../src/engine/score/score-window';
import type { MistakeDetail, NoteEvent } from '../src/engine/types';
import { engineRuntime, useDeviceStore } from '../src/stores/device';
import { useLibraryStore } from '../src/stores/library';
import { useSessionStore } from '../src/stores/session';

const SCORES_DIR = path.resolve(__dirname, '../public/scores');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('v0.3 长难经典曲库与长曲练琴引擎单测', () => {
  it('1. 全量内置曲库 .mxl 完整性与真实度审计（含 >=6 首 Lv.4-5 大曲与合法书签）', async () => {
    expect(BUILTIN_SCORE_CATALOG.length).toBeGreaterThanOrEqual(14);
    const advancedAndMaster = BUILTIN_SCORE_CATALOG.filter((c) => c.difficultyLevel >= 4);
    expect(advancedAndMaster.length).toBeGreaterThanOrEqual(6);

    for (const item of BUILTIN_SCORE_CATALOG) {
      const fileName = item.mxlUrl.replace(/^\/scores\//, '');
      const absPath = path.join(SCORES_DIR, fileName);
      expect(fs.existsSync(absPath), `Missing .mxl on disk: ${absPath}`).toBe(true);
      const buf = fs.readFileSync(absPath);
      expect(buf.byteLength, `File too small: ${absPath}`).toBeGreaterThan(500);

      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const xml = await extractMusicXmlFromMxlBuffer(ab);
      const parsed = parseMusicXml(xml, {
        id: item.id,
        titleOverride: item.title,
        composerOverride: item.composer,
      });

      expect(parsed.totalMeasures).toBe(item.measures);
      expect(parsed.measures.length).toBe(parsed.totalMeasures);
      expect(parsed.notes.some((n) => n.hand === 'right')).toBe(true);
      expect(parsed.notes.some((n) => n.hand === 'left')).toBe(true);
      for (const n of parsed.notes) {
        expect(n.midi).toBeGreaterThanOrEqual(21);
        expect(n.midi).toBeLessThanOrEqual(108);
      }

      if (item.difficultyLevel >= 4) {
        expect(parsed.totalMeasures).toBeGreaterThanOrEqual(30);
        expect(parsed.notes.length).toBeGreaterThanOrEqual(240);
      }

      for (const sec of item.sections) {
        expect(sec.startMeasure).toBeGreaterThanOrEqual(1);
        expect(sec.startMeasure).toBeLessThanOrEqual(sec.endMeasure);
        expect(sec.endMeasure).toBeLessThanOrEqual(parsed.totalMeasures);
      }
    }
  }, 60_000);

  it('2. 长曲解析器升级：三连音拍点、中途变速 Tempo Map、强弱记号、踏板记号与单调小节索引', () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Long Parser Feature Check</work-title></work>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>6</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
      </attributes>
      <direction><direction-type><dynamics><pp/></dynamics></direction-type><sound tempo="60"/></direction>
      <direction><direction-type><pedal type="start"/></direction-type></direction>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification><staff>1</staff></note>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>24</duration></backup>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>24</duration><voice>2</voice><type>whole</type><staff>2</staff></note>
    </measure>
    <measure number="2">
      <direction><direction-type><dynamics><ff/></dynamics></direction-type><sound tempo="120"/></direction>
      <direction><direction-type><pedal type="change"/></direction-type></direction>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>6</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>12</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <direction><direction-type><pedal type="stop"/></direction-type></direction>
      <backup><duration>24</duration></backup>
      <note><pitch><step>G</step><octave>2</octave></pitch><duration>24</duration><voice>2</voice><type>whole</type><staff>2</staff></note>
    </measure>
  </part>
</score-partwise>`;

    const parsed = parseMusicXml(sampleXml, { id: 'parser-check' });
    expect(parsed.totalMeasures).toBe(2);
    expect(parsed.measures).toHaveLength(2);
    expect(parsed.measures[0]).toMatchObject({
      measureNumber: 1,
      startBeat: 0,
      endBeat: 4,
      bpm: 60,
    });
    expect(parsed.measures[1]).toMatchObject({
      measureNumber: 2,
      startBeat: 4,
      endBeat: 8,
      bpm: 120,
    });

    // 三连音拍点精确 0, 2/3, 4/3，小节 1 以 60BPM 用时 4.0s；小节 2 以 120BPM 每拍 0.5s
    const m1RightNotes = parsed.notes.filter((n) => n.measureNumber === 1 && n.hand === 'right');
    expect(m1RightNotes[1].beatStart).toBeCloseTo(2 / 3, 4);
    expect(m1RightNotes[2].beatStart).toBeCloseTo(4 / 3, 4);
    expect(m1RightNotes[0].dynamicVelocity).toBe(42); // pp

    const m2RightNotes = parsed.notes.filter((n) => n.measureNumber === 2 && n.hand === 'right');
    expect(m2RightNotes[0].startTimeSec).toBeCloseTo(4.0, 3);
    expect(m2RightNotes[1].startTimeSec).toBeCloseTo(4.5, 3); // 120 BPM = 0.5s/beat
    expect(m2RightNotes[0].dynamicVelocity).toBe(106); // ff

    // 原谱踏板记号完整提取
    expect(parsed.pedalEvents?.map((p) => p.type)).toEqual(['start', 'change', 'stop']);
  });

  it('3. 动态强弱联动示范演奏：ff 段输出力度显著高于 pp 段', () => {
    const dynXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>
      <direction><direction-type><dynamics><pp/></dynamics></direction-type><sound tempo="120"/></direction>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
    </measure>
    <measure number="2">
      <direction><direction-type><dynamics><ff/></dynamics></direction-type></direction>
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
    </measure>
  </part>
</score-partwise>`;

    const parsed = parseMusicXml(dynXml, { id: 'dyn-test' });
    const ppVel = shapeExpressiveVelocity({
      note: parsed.notes[0],
      stepRightHandMaxMidi: parsed.notes[0].midi,
      rightHandNoteCount: 1,
      beatInMeasure: 0,
      beatsPerBar: 4,
      profile: 'accurate',
    });
    const ffVel = shapeExpressiveVelocity({
      note: parsed.notes[2],
      stepRightHandMaxMidi: parsed.notes[2].midi,
      rightHandNoteCount: 1,
      beatInMeasure: 0,
      beatsPerBar: 4,
      profile: 'accurate',
    });
    expect(ffVel - ppVel).toBeGreaterThanOrEqual(45);

    vi.useFakeTimers();
    const played: NoteEvent[] = [];
    const driver = new MockBlePianoDriver((ev) => {
      if (ev.type === 'noteOn') played.push(ev);
    });
    driver.connect();
    driver.startPlayback(parsed, { profile: 'accurate', initialDelayMs: 20 });
    vi.advanceTimersByTime(6000);
    expect(played.length).toBe(4);
    expect(played[2].velocity - played[0].velocity).toBeGreaterThanOrEqual(45);
  });

  it('4. 薄弱小节聚合 (extractWeakMeasureZones)：相邻聚合、前后缓冲、降序排列与边界裁剪', () => {
    const mistakes: MistakeDetail[] = [
      { measureNumber: 1, expectedMidi: 60, expectedPitch: 'C4', kind: 'wrong-note', beatStart: 0 },
      { measureNumber: 34, expectedMidi: 64, expectedPitch: 'E4', kind: 'wrong-note', beatStart: 132 },
      { measureNumber: 34, expectedMidi: 67, expectedPitch: 'G4', kind: 'missed-note', beatStart: 133 },
      { measureNumber: 35, expectedMidi: 65, expectedPitch: 'F4', kind: 'wrong-note', beatStart: 136 },
      { measureNumber: 37, expectedMidi: 69, expectedPitch: 'A4', kind: 'missed-note', beatStart: 144 },
      { measureNumber: 78, expectedMidi: 72, expectedPitch: 'C5', kind: 'wrong-note', beatStart: 300 },
      { measureNumber: 100, expectedMidi: 76, expectedPitch: 'E5', kind: 'missed-note', beatStart: 396 },
    ];

    const zones = extractWeakMeasureZones(mistakes, 100, 3);
    expect(zones.length).toBeLessThanOrEqual(3);
    // [34, 35, 37] 合并且前后各扩 1 小节 -> 33..38 (4 处错漏，排第一)
    expect(zones[0]).toEqual({ startMeasure: 33, endMeasure: 38, mistakeCount: 4 });
    // 第 1 小节向左侧裁剪不得低于 1
    expect(zones.some((z) => z.startMeasure === 1 && z.endMeasure === 2)).toBe(true);
    for (const z of zones) {
      expect(z.startMeasure).toBeGreaterThanOrEqual(1);
      expect(z.endMeasure).toBeLessThanOrEqual(100);
    }
  });

  it('5. 长谱安全窗口计算 (computeScoreRenderWindow)：短曲全量、长曲 <=24 小节分页、跨窗推进、循环锁定', () => {
    const shortWin = computeScoreRenderWindow({
      totalMeasures: 34,
      currentMeasure: 12,
      isExpandedSingleLine: true,
    });
    expect(shortWin.windowed).toBe(false);
    expect(shortWin.fromMeasure).toBe(1);
    expect(shortWin.toMeasure).toBe(34);

    const w0 = computeScoreRenderWindow({
      totalMeasures: 120,
      currentMeasure: 10,
      isExpandedSingleLine: true,
    });
    expect(w0.windowed).toBe(true);
    expect(w0.fromMeasure).toBe(1);
    expect(w0.toMeasure).toBe(24);
    expect(w0.toMeasure - w0.fromMeasure + 1).toBeLessThanOrEqual(24);

    // 当光标推进到当前窗第 24 小节，自动切换到下一窗口 [23..46]
    const w1 = computeScoreRenderWindow({
      totalMeasures: 120,
      currentMeasure: 24,
      isExpandedSingleLine: true,
    });
    expect(w1.fromMeasure).toBe(23);
    expect(w1.toMeasure).toBe(46);

    // 开启 A-B 循环时优先锁定循环区间（含前后 1 小节缓冲）
    const loopWin = computeScoreRenderWindow({
      totalMeasures: 120,
      currentMeasure: 35,
      isExpandedSingleLine: true,
      loopEnabled: true,
      loopStartMeasure: 33,
      loopEndMeasure: 38,
    });
    expect(loopWin.fromMeasure).toBe(32);
    expect(loopWin.toMeasure).toBe(39);
  });

  it('6. 跳小节定位与降速倍率：从致爱丽丝完整版第 40 小节起弹，进度与判音准确无误', async () => {
    const buf = fs.readFileSync(path.join(SCORES_DIR, 'builtin-elise.mxl'));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const xml = await extractMusicXmlFromMxlBuffer(ab);
    const parsed = parseMusicXml(xml, { id: 'builtin-elise' });

    const follower = new ScoreFollower({
      steps: parsed.steps,
      mode: 'practice',
      practiceAdvanceMode: 'wait',
      handFilter: 'both',
    });

    const seeked = follower.seekToMeasure(40);
    expect(seeked.currentMeasureNumber).toBeGreaterThanOrEqual(40);
    expect(seeked.progressRatio).toBeGreaterThan(0.25);
    expect(seeked.expectedNextNotes.length).toBeGreaterThan(0);

    // 弹对第 40 小节第一个待弹音并推进光标
    const expected = seeked.expectedNextNotes[0];
    const afterPlay = follower.handleNoteEvent({
      type: 'noteOn',
      midi: expected.midi,
      velocity: 84,
      timestampMs: 500,
      source: 'keyboard',
    });
    expect(afterPlay.lastFeedback?.judgment).toBe('correct');
    expect(afterPlay.currentStepIndex).toBeGreaterThanOrEqual(seeked.currentStepIndex);
  });

  it('7. 测评模式核心红线回归：切入长难曲测评时强制全曲双手、原速、绝对静音与零提前提示', async () => {
    setActivePinia(createPinia());
    const libraryStore = useLibraryStore();
    const deviceStore = useDeviceStore();
    const sessionStore = useSessionStore();

    const moonlightBuf = fs.readFileSync(path.join(SCORES_DIR, 'builtin-moonlight-1.mxl'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () =>
          moonlightBuf.buffer.slice(
            moonlightBuf.byteOffset,
            moonlightBuf.byteOffset + moonlightBuf.byteLength
          ),
      }))
    );

    const loadedOk = await sessionStore.loadScore('builtin-moonlight-1');
    expect(loadedOk).toBe(true);
    expect(libraryStore.getParsedScore('builtin-moonlight-1')).not.toBeNull();

    // 练习态先开启单手、70% 降速和 A-B 循环
    sessionStore.setHandFilter('right');
    sessionStore.setLoopRange(true, 10, 20);
    sessionStore.setSpeedRatio(0.7);
    expect(sessionStore.practiceBpm).toBeLessThan(sessionStore.parsedScore!.targetBpm);

    // 切到测评模式：必须强制收回全曲双手、取消循环、恢复 100% 原速、锁定静音且不提示下一键
    sessionStore.setMode('assessment');
    expect(sessionStore.handFilter).toBe('both');
    expect(sessionStore.loopEnabled).toBe(false);
    expect(sessionStore.practiceBpm).toBe(sessionStore.parsedScore!.targetBpm);
    expect(sessionStore.expectedNextNotes).toEqual([]);
    expect(deviceStore.audioAllowed).toBe(false);
    expect(engineRuntime.instrument.isMuted()).toBe(true);

    // 0 音符空交测评绝不写入 0 分报告
    sessionStore.startSession();
    const accepted = await sessionStore.finishAssessment(true);
    expect(accepted).toBe(false);
    expect(libraryStore.reports).toHaveLength(0);
  });
});

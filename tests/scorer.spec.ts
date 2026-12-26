import { describe, expect, it, vi } from 'vitest';
import {
  evaluatePerformance,
  scoreToStars,
  type EvaluatedPlayRecord,
} from '../src/engine/evaluator/scorer';
import { MockBlePianoDriver } from '../src/engine/midi/mock-ble-driver';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { ScoreFollower } from '../src/engine/score/score-follower';
import { BUILTIN_SCORES } from '../src/data/builtin-scores';
import type { ScoreNote } from '../src/engine/types';

function makeMockScoreNotes(count = 16, bpm = 100): ScoreNote[] {
  const secPerBeat = 60 / bpm;
  return Array.from({ length: count }, (_, i) => ({
    id: `note-${i}`,
    midi: 60 + (i % 8),
    pitchName: 'C4',
    measureIndex: Math.floor(i / 4),
    measureNumber: Math.floor(i / 4) + 1,
    beatStart: i,
    durationBeats: 1,
    startTimeSec: i * secPerBeat,
    durationSec: secPerBeat,
    hand: 'right',
    voice: 1,
    staff: 1,
    stepIndex: i,
  }));
}

describe('随速五维测评算分引擎 (scorer.ts)', () => {
  it('精准演奏场景：按目标速度稳定弹对全部音符，五维均应接近满分且获 5 星', () => {
    const notes = makeMockScoreNotes(16, 100);
    const msPerBeat = 600; // 100 BPM
    const records: EvaluatedPlayRecord[] = notes.map((n, i) => ({
      midi: n.midi,
      velocity: 88,
      timestampMs: 1000 + i * msPerBeat + (i % 2 === 0 ? 4 : -4),
      matchedNote: n,
      judgment: 'correct',
    }));

    const report = evaluatePerformance({
      scoreId: 'test-accurate',
      scoreTitle: 'Test Accurate',
      targetBpm: 100,
      expectedNotes: notes,
      playedRecords: records,
    });

    expect(report.dimensions.pitchAccuracy).toBe(100);
    expect(report.dimensions.relativeRhythm).toBeGreaterThanOrEqual(98);
    expect(report.dimensions.tempoAdherence).toBe(100);
    expect(report.dimensions.steadiness).toBeGreaterThanOrEqual(98);
    expect(report.dimensions.completeness).toBe(100);
    expect(report.overallScore).toBeGreaterThanOrEqual(98);
    expect(report.stars).toBe(5);
  });

  it('整体偏慢但节奏稳定场景：拟合演奏者自身局部速度，相对节奏与平稳度应保持高分', () => {
    const notes = makeMockScoreNotes(16, 100);
    // 演奏者以 65 BPM 稳定演奏（明显慢于目标 100 BPM）
    const slowMsPerBeat = 60000 / 65;
    const records: EvaluatedPlayRecord[] = notes.map((n, i) => ({
      midi: n.midi,
      velocity: 84,
      timestampMs: 500 + i * slowMsPerBeat + (i % 3 === 0 ? 6 : -5),
      matchedNote: n,
      judgment: 'correct',
    }));

    const report = evaluatePerformance({
      scoreId: 'test-slow',
      scoreTitle: 'Test Slow Steady',
      targetBpm: 100,
      expectedNotes: notes,
      playedRecords: records,
    });

    expect(report.detectedBpm).toBeGreaterThanOrEqual(63);
    expect(report.detectedBpm).toBeLessThanOrEqual(67);
    expect(report.dimensions.pitchAccuracy).toBe(100);
    // 核心断言：不能因为整体偏慢就把相对节奏判低分
    expect(report.dimensions.relativeRhythm).toBeGreaterThanOrEqual(94);
    expect(report.dimensions.steadiness).toBeGreaterThanOrEqual(94);
    // 速度达标度应诚实反映 35% 偏离（斜率 220 下约 34 分）
    expect(report.dimensions.tempoAdherence).toBeLessThan(65);
    expect(report.dimensions.tempoAdherence).toBeGreaterThan(25);
  });

  it('速度在 ±5% 容差内（如 96 BPM vs 目标 100 BPM）速度达标度应给满分 100', () => {
    const notes = makeMockScoreNotes(12, 100);
    const msPerBeat = 60000 / 96;
    const records: EvaluatedPlayRecord[] = notes.map((n, i) => ({
      midi: n.midi,
      velocity: 85,
      timestampMs: i * msPerBeat,
      matchedNote: n,
      judgment: 'correct',
    }));

    const report = evaluatePerformance({
      scoreId: 'test-tolerance',
      scoreTitle: 'Test Tolerance',
      targetBpm: 100,
      expectedNotes: notes,
      playedRecords: records,
    });

    expect(report.dimensions.tempoAdherence).toBe(100);
  });

  it('错音与漏音场景：音符准确率、完整性与总分合理下降', () => {
    const notes = makeMockScoreNotes(16, 100);
    const msPerBeat = 600;
    const records: EvaluatedPlayRecord[] = [];

    for (let i = 0; i < 12; i++) {
      if (i === 3 || i === 7) {
        // 错音记录
        records.push({
          midi: notes[i].midi + 1,
          velocity: 80,
          timestampMs: i * msPerBeat,
          judgment: 'wrong',
        });
      }
      if (i !== 7) {
        // 第 7 个音漏弹，其余弹对（前 12 个后 4 个全漏）
        records.push({
          midi: notes[i].midi,
          velocity: 85,
          timestampMs: i * msPerBeat,
          matchedNote: notes[i],
          judgment: 'correct',
        });
      }
    }

    const report = evaluatePerformance({
      scoreId: 'test-mistakes',
      scoreTitle: 'Test Mistakes',
      targetBpm: 100,
      expectedNotes: notes,
      playedRecords: records,
    });

    expect(report.matchedCount).toBe(11);
    expect(report.wrongCount).toBe(2);
    expect(report.missedCount).toBe(5);
    expect(report.dimensions.pitchAccuracy).toBeLessThan(85);
    expect(report.dimensions.completeness).toBeLessThan(80);
  });

  it('忽快忽慢/卡顿场景：相对节奏与平稳度显著降低', () => {
    const notes = makeMockScoreNotes(12, 100);
    // 刻意制造剧烈波动的拍间隔（220ms -> 1350ms -> 260ms -> 1180ms）
    const erraticIntervals = [0, 220, 1350, 260, 1180, 300, 1400, 250, 1100, 310, 1300, 280];
    let accTime = 0;
    const records: EvaluatedPlayRecord[] = notes.map((n, i) => {
      accTime += erraticIntervals[i];
      return {
        midi: n.midi,
        velocity: 85,
        timestampMs: accTime,
        matchedNote: n,
        judgment: 'correct',
      };
    });

    const report = evaluatePerformance({
      scoreId: 'test-erratic',
      scoreTitle: 'Test Erratic',
      targetBpm: 100,
      expectedNotes: notes,
      playedRecords: records,
    });

    expect(report.dimensions.steadiness).toBeLessThan(45);
    expect(report.dimensions.relativeRhythm).toBeLessThan(65);
  });

  it('空演奏记录时安全返回 0 分且不产生 NaN', () => {
    const notes = makeMockScoreNotes(8, 90);
    const report = evaluatePerformance({
      scoreId: 'test-empty',
      scoreTitle: 'Test Empty',
      targetBpm: 90,
      expectedNotes: notes,
      playedRecords: [],
    });

    expect(report.overallScore).toBe(0);
    expect(report.stars).toBe(0);
    expect(Number.isNaN(report.dimensions.pitchAccuracy)).toBe(false);
    expect(Number.isNaN(report.dimensions.relativeRhythm)).toBe(false);
  });

  it('模拟演示琴 accurate / slow / flawed 档位端到端通过 ScoreFollower 评分达到真实预期', () => {
    vi.useFakeTimers();
    try {
      const twinkle = parseMusicXml(BUILTIN_SCORES[0].musicXml, { id: 'twinkle-mock-test' });

      const runMockAssessment = (profile: 'accurate' | 'slow' | 'flawed') => {
        const follower = new ScoreFollower({
          steps: twinkle.steps,
          mode: 'assessment',
          handFilter: 'both',
        });
        const driver = new MockBlePianoDriver((ev) => {
          follower.handleNoteEvent(ev);
        });
        driver.connect();
        driver.startPlayback(twinkle, {
          profile,
          initialDelayMs: 60,
        });
        vi.advanceTimersByTime(60_000);
        driver.stop();
        follower.finalizeRemainingAsMissed();
        const perf = follower.getMatchedPerformanceData();
        return evaluatePerformance({
          scoreId: twinkle.id,
          scoreTitle: twinkle.title,
          targetBpm: twinkle.targetBpm,
          expectedNotes: follower.getAllExpectedNotes(),
          playedRecords: perf.playedRecords,
          mistakes: perf.mistakes,
          noteJudgments: perf.noteJudgments,
        });
      };

      const accurateReport = runMockAssessment('accurate');
      expect(accurateReport.dimensions.pitchAccuracy).toBe(100);
      expect(accurateReport.dimensions.relativeRhythm).toBeGreaterThanOrEqual(95);
      expect(accurateReport.dimensions.tempoAdherence).toBe(100);
      expect(accurateReport.dimensions.steadiness).toBeGreaterThanOrEqual(95);
      expect(accurateReport.overallScore).toBeGreaterThanOrEqual(96);
      expect(accurateReport.stars).toBe(5);

      const slowReport = runMockAssessment('slow');
      expect(slowReport.dimensions.pitchAccuracy).toBe(100);
      expect(slowReport.dimensions.relativeRhythm).toBeGreaterThanOrEqual(90);
      expect(slowReport.dimensions.steadiness).toBeGreaterThanOrEqual(90);
      expect(slowReport.dimensions.tempoAdherence).toBeLessThan(65);

      const flawedReport = runMockAssessment('flawed');
      expect(flawedReport.mistakes.length).toBeGreaterThan(0);
      expect(flawedReport.overallScore).toBeLessThan(accurateReport.overallScore);
    } finally {
      vi.useRealTimers();
    }
  });

  it('v0.9.0 F-08/F-09/F-29 校准：全曲只弹 3 个对音总分 <= 20（0★）、±25%/±50% 阻尼与短板限星', () => {
    // 1. 80 音全曲只弹对 3 个音（样本置信度折减 + F1 低召回），绝不能拿到 50+ 分
    const fullSong = makeMockScoreNotes(80, 100);
    const msPerBeat = 60000 / 100;
    const onlyThree: EvaluatedPlayRecord[] = fullSong.slice(0, 3).map((n, i) => ({
      midi: n.midi,
      velocity: 88,
      timestampMs: 500 + i * msPerBeat,
      matchedNote: n,
      judgment: 'correct',
    }));
    const tinyReport = evaluatePerformance({
      scoreId: 'f08-3notes',
      scoreTitle: 'F08 3-Note Guard',
      targetBpm: 100,
      expectedNotes: fullSong,
      playedRecords: onlyThree,
    });
    expect(tinyReport.overallScore).toBeLessThanOrEqual(20);
    expect(tinyReport.stars).toBe(0);

    // 2. ±25% 降速但其他满分 -> overallScore <= 86
    const mediumSong = makeMockScoreNotes(20, 100);
    const slow25Ms = 60000 / 75;
    const slow25Report = evaluatePerformance({
      scoreId: 'f09-slow25',
      scoreTitle: 'Slow 25%',
      targetBpm: 100,
      expectedNotes: mediumSong,
      playedRecords: mediumSong.map((n, i) => ({
        midi: n.midi,
        velocity: 85,
        timestampMs: 200 + i * slow25Ms,
        matchedNote: n,
        judgment: 'correct',
      })),
    });
    expect(slow25Report.overallScore).toBeLessThanOrEqual(86);

    // ±50% 降速但其他满分 -> overallScore <= 72
    const slow50Ms = 60000 / 50;
    const slow50Report = evaluatePerformance({
      scoreId: 'f09-slow50',
      scoreTitle: 'Slow 50%',
      targetBpm: 100,
      expectedNotes: mediumSong,
      playedRecords: mediumSong.map((n, i) => ({
        midi: n.midi,
        velocity: 85,
        timestampMs: 200 + i * slow50Ms,
        matchedNote: n,
        judgment: 'correct',
      })),
    });
    expect(slow50Report.overallScore).toBeLessThanOrEqual(72);

    // 3. 短板限星校验：四维 98 分但单维显著短板时绝不给 5 星
    expect(
      scoreToStars(95, {
        pitchAccuracy: 98,
        relativeRhythm: 98,
        tempoAdherence: 98,
        steadiness: 98,
        completeness: 35,
      })
    ).toBeLessThan(5);
  });
});

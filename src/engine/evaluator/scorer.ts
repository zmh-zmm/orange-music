import type {
  AssessmentReport,
  FiveDimensionScores,
  MistakeDetail,
  NoteJudgment,
  ScoreNote,
  WeakMeasureZone,
} from '../types';
import { midiToPitchName } from '../score/musicxml-parser';

export interface EvaluatedPlayRecord {
  midi: number;
  velocity: number;
  timestampMs: number;
  matchedNote?: ScoreNote;
  judgment: 'correct' | 'wrong';
}

export interface EvaluatePerformanceInput {
  scoreId: string;
  scoreTitle: string;
  curriculumItemId?: string;
  targetBpm: number;
  expectedNotes: ScoreNote[];
  playedRecords: EvaluatedPlayRecord[];
  mistakes?: MistakeDetail[];
  noteJudgments?: Map<string, NoteJudgment>;
  createdAt?: number;
}

function clamp100(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const avg = mean(values);
  const variance = values.reduce((acc, v) => acc + (v - avg) * (v - avg), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * 简单最小二乘线性拟合 y = slope * x + intercept
 */
function fitLinearRegression(points: Array<{ x: number; y: number }>): {
  slope: number;
  intercept: number;
} {
  if (points.length === 0) return { slope: 600, intercept: 0 };
  if (points.length === 1) return { slope: 600, intercept: points[0].y };

  const avgX = mean(points.map((p) => p.x));
  const avgY = mean(points.map((p) => p.y));

  let num = 0;
  let den = 0;
  for (const p of points) {
    const dx = p.x - avgX;
    num += dx * (p.y - avgY);
    den += dx * dx;
  }

  const slope = den > 1e-6 ? num / den : 600;
  const intercept = avgY - slope * avgX;
  return { slope, intercept };
}

export function formatDateKey(epochMs: number): string {
  const d = new Date(epochMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * 将「距今天数」稳定锚定到对应本地自然日的时间戳（避免跨零点或夏令时偏移导致连练天数归零）
 */
export function localDayTimestamp(daysAgo: number, nowMs = Date.now(), offsetMin = 0): number {
  const d = new Date(nowMs);
  if (daysAgo === 0) {
    const todayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 1, 0, 0).getTime();
    return Math.max(todayStart, nowMs - Math.max(0, offsetMin) * 60_000);
  }
  const anchored = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - daysAgo,
    12,
    Math.max(0, 30 - offsetMin),
    0,
    0
  );
  return anchored.getTime();
}

/**
 * 基于本地日历日期集合计算连续练琴天数（今天或昨天有记录即保持连胜）
 */
export function calculateConsecutiveDays(
  dateKeys: Iterable<string>,
  referenceNowMs = Date.now()
): number {
  const activeDates = new Set(dateKeys);
  if (activeDates.size === 0) return 0;

  const base = new Date(referenceNowMs);
  const todayKey = formatDateKey(base.getTime());
  let cursorOffset = activeDates.has(todayKey) ? 0 : 1;
  let streak = 0;

  while (cursorOffset < 365) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - cursorOffset, 12, 0, 0, 0);
    const key = formatDateKey(d.getTime());
    if (activeDates.has(key)) {
      streak++;
      cursorOffset++;
    } else {
      break;
    }
  }
  return streak;
}

export function scoreToStars(
  overallScore: number,
  dimensions?: Partial<FiveDimensionScores>
): number {
  if (overallScore >= 92) {
    const meetsFiveStarFloor =
      !dimensions ||
      ((dimensions.pitchAccuracy ?? 100) >= 90 &&
        (dimensions.tempoAdherence ?? 100) >= 80 &&
        (dimensions.completeness ?? 100) >= 85);
    if (meetsFiveStarFloor) return 5;
  }
  if (overallScore >= 82) {
    const meetsFourStarFloor = !dimensions || (dimensions.completeness ?? 100) >= 70;
    if (meetsFourStarFloor) return 4;
  }
  if (overallScore >= 70) return 3;
  if (overallScore >= 55) return 2;
  if (overallScore >= 35) return 1;
  return 0;
}

/**
 * 随速测评五维算分引擎（纯 TS，无副作用）
 * 1. 音符准确率：基于弹对/错音/漏弹计算的 F1 综合分
 * 2. 相对节奏：先拟合演奏者自身局部速度，再计算相对自身节拍网格的时间偏移标准差
 * 3. 速度达标度：演奏平均 BPM 与曲谱目标 BPM 的贴合度（±5% 容差内满分）
 * 4. 平稳度：相邻节拍瞬时速度间隔的变异系数（CV）
 * 5. 完整性：演奏进度覆盖率与未漏弹率的综合得分
 */
export function evaluatePerformance(input: EvaluatePerformanceInput): AssessmentReport {
  const createdAt = input.createdAt ?? Date.now();
  const expectedCount = input.expectedNotes.length;

  // 统计每个预期音符的匹配情况
  const matchedByNoteId = new Map<string, EvaluatedPlayRecord>();
  const wrongRecords: EvaluatedPlayRecord[] = [];

  for (const rec of input.playedRecords) {
    if (rec.judgment === 'correct' && rec.matchedNote) {
      if (!matchedByNoteId.has(rec.matchedNote.id)) {
        matchedByNoteId.set(rec.matchedNote.id, rec);
      }
    } else if (rec.judgment === 'wrong') {
      wrongRecords.push(rec);
    }
  }

  const matchedCount = matchedByNoteId.size;
  const wrongCount = wrongRecords.length;
  const missedCount = Math.max(0, expectedCount - matchedCount);

  // 1. 音符准确率 (F1)
  const totalPlayed = matchedCount + wrongCount;
  const precision = totalPlayed > 0 ? matchedCount / totalPlayed : 0;
  const recall = expectedCount > 0 ? matchedCount / expectedCount : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const pitchAccuracy = clamp100(f1 * 100);

  // 按步进聚合命中事件，准备时序拟合点 (beatStart -> actualTimeMs)
  const expectedById = new Map<string, ScoreNote>();
  const uniqueStepSet = new Set<number>();
  let maxStepIdx = 0;
  let maxExpectedMeasure = 1;
  for (const n of input.expectedNotes) {
    expectedById.set(n.id, n);
    uniqueStepSet.add(n.stepIndex);
    if (n.stepIndex > maxStepIdx) {
      maxStepIdx = n.stepIndex;
    }
    if (n.measureNumber > maxExpectedMeasure) {
      maxExpectedMeasure = n.measureNumber;
    }
  }

  const stepTimeGroups = new Map<
    number,
    { beat: number; stepIndex: number; times: number[] }
  >();
  let maxStepReached = -1;

  for (const [noteId, rec] of matchedByNoteId.entries()) {
    const note = expectedById.get(noteId) ?? rec.matchedNote;
    if (!note) continue;
    if (note.stepIndex > maxStepReached) {
      maxStepReached = note.stepIndex;
    }
    const existing = stepTimeGroups.get(note.stepIndex);
    if (existing) {
      existing.times.push(rec.timestampMs);
    } else {
      stepTimeGroups.set(note.stepIndex, {
        beat: note.beatStart,
        stepIndex: note.stepIndex,
        times: [rec.timestampMs],
      });
    }
  }

  const stepPoints = Array.from(stepTimeGroups.values())
    .sort((a, b) => a.beat - b.beat)
    .map((g) => ({
      x: g.beat,
      y: mean(g.times),
      stepIndex: g.stepIndex,
    }));

  // 去重同一拍位的多个同时发声点，避免除零
  const distinctBeatPoints: Array<{ x: number; y: number }> = [];
  for (const pt of stepPoints) {
    const last = distinctBeatPoints[distinctBeatPoints.length - 1];
    if (!last || pt.x - last.x > 0.02) {
      distinctBeatPoints.push({ x: pt.x, y: pt.y });
    }
  }

  const targetMsPerBeat = 60000 / Math.max(20, input.targetBpm);
  let detectedBpm = 0;
  let relativeRhythm = 0;
  let tempoAdherence = 0;
  let steadiness = 0;

  if (distinctBeatPoints.length >= 2) {
    const globalFit = fitLinearRegression(distinctBeatPoints);
    const globalMsPerBeat = Math.max(180, Math.min(3500, globalFit.slope));
    detectedBpm = Math.round(60000 / globalMsPerBeat);

    // 2. 相对节奏：先拟合局部滑动窗口内的演奏者自身速度，再算时间偏移标准差
    const normalizedOffsets: number[] = [];
    const windowRadius = 3;

    for (let i = 0; i < distinctBeatPoints.length; i++) {
      const start = Math.max(0, i - windowRadius);
      const end = Math.min(distinctBeatPoints.length, i + windowRadius + 1);
      const localSlice = distinctBeatPoints.slice(start, end);

      const localFit =
        localSlice.length >= 3 ? fitLinearRegression(localSlice) : globalFit;
      const localMsPerBeat =
        localFit.slope > 150 && localFit.slope < 3500 ? localFit.slope : globalMsPerBeat;

      const predictedY = localFit.slope * distinctBeatPoints[i].x + localFit.intercept;
      const offsetMs = distinctBeatPoints[i].y - predictedY;
      normalizedOffsets.push(offsetMs / localMsPerBeat);
    }

    const offsetStdRatio = stdDev(normalizedOffsets);
    if (offsetStdRatio <= 0.025) {
      relativeRhythm = 100;
    } else {
      relativeRhythm = clamp100(
        100 * Math.exp(-Math.pow((offsetStdRatio - 0.025) / 0.16, 1.5))
      );
    }

    // 3. 速度达标度：±5% 容差内满分，超出后斜率 220 惩罚（偏离 25% ≈ 56 分，偏离 50% ≈ 1 分）
    const tempoRelDiff = Math.abs(detectedBpm - input.targetBpm) / Math.max(1, input.targetBpm);
    if (tempoRelDiff <= 0.05) {
      tempoAdherence = 100;
    } else {
      const excess = tempoRelDiff - 0.05;
      tempoAdherence = clamp100(100 - excess * 220);
    }

    // 4. 平稳度：相邻节拍瞬时速度间隔（ms/beat）的变异系数 CV
    const localRates: number[] = [];
    for (let i = 1; i < distinctBeatPoints.length; i++) {
      const dBeat = distinctBeatPoints[i].x - distinctBeatPoints[i - 1].x;
      const dTime = distinctBeatPoints[i].y - distinctBeatPoints[i - 1].y;
      if (dBeat > 0.05 && dTime >= 0) {
        localRates.push(dTime / dBeat);
      }
    }

    if (localRates.length >= 2) {
      const meanRate = mean(localRates);
      const cv = meanRate > 0 ? stdDev(localRates) / meanRate : 1;
      if (cv <= 0.03) {
        steadiness = 100;
      } else {
        steadiness = clamp100(
          100 * Math.exp(-Math.pow((cv - 0.03) / 0.22, 1.35))
        );
      }
    } else {
      steadiness = clamp100(relativeRhythm * 0.9);
    }
  } else if (matchedCount === 1) {
    detectedBpm = input.targetBpm;
    relativeRhythm = 40;
    tempoAdherence = 40;
    steadiness = 40;
  }

  // 防极少音符虚高（F-08）：样本数不足有效基线时，对节奏/速度/平稳施加覆盖率折减
  const minEffectiveNotes = Math.min(
    expectedCount,
    Math.max(8, Math.ceil(expectedCount * 0.2))
  );
  const sampleConfidence =
    expectedCount > 0 ? Math.min(1, matchedCount / Math.max(1, minEffectiveNotes)) : 0;
  if (sampleConfidence < 1) {
    relativeRhythm = clamp100(relativeRhythm * sampleConfidence);
    tempoAdherence = clamp100(tempoAdherence * sampleConfidence);
    steadiness = clamp100(steadiness * sampleConfidence);
  }

  // 5. 完整性：覆盖率与未漏弹率综合分
  const uniqueStepsTotal = uniqueStepSet.size;
  if (uniqueStepsTotal === 0) {
    maxStepIdx = 0;
  }
  const coverageRatio =
    maxStepReached >= 0 && maxStepIdx >= 0
      ? Math.min(1, (maxStepReached + 1) / (maxStepIdx + 1))
      : 0;
  const nonMissedRatio = expectedCount > 0 ? matchedCount / expectedCount : 0;
  const completeness = clamp100(
    (0.7 * nonMissedRatio + 0.3 * Math.min(coverageRatio, nonMissedRatio * 1.5)) * 100
  );

  // 构建未弹/错音明细
  const mistakes: MistakeDetail[] = input.mistakes ? [...input.mistakes] : [];
  if (!input.mistakes) {
    for (const expected of input.expectedNotes) {
      if (!matchedByNoteId.has(expected.id)) {
        mistakes.push({
          measureNumber: expected.measureNumber,
          expectedMidi: expected.midi,
          expectedPitch: expected.pitchName,
          kind: 'missed-note',
          beatStart: expected.beatStart,
        });
      }
    }
    for (const w of wrongRecords) {
      mistakes.push({
        measureNumber: 1,
        expectedMidi: 0,
        expectedPitch: '-',
        playedMidi: w.midi,
        playedPitch: midiToPitchName(w.midi),
        kind: 'wrong-note',
        beatStart: 0,
      });
    }
  }

  const dimensions: FiveDimensionScores = {
    pitchAccuracy,
    relativeRhythm,
    tempoAdherence,
    steadiness,
    completeness,
  };

  const rawWeightedOverall =
    dimensions.pitchAccuracy * 0.3 +
    dimensions.relativeRhythm * 0.2 +
    dimensions.tempoAdherence * 0.2 +
    dimensions.steadiness * 0.14 +
    dimensions.completeness * 0.16;
  const tempoShortfall = Math.max(0, 80 - dimensions.tempoAdherence);
  const tempoDampingFactor = tempoShortfall > 0 ? 1 - tempoShortfall / 320 : 1;
  const overallScore = clamp100(rawWeightedOverall * tempoDampingFactor);

  const firstTime = input.playedRecords[0]?.timestampMs ?? 0;
  const lastTime =
    input.playedRecords[input.playedRecords.length - 1]?.timestampMs ?? firstTime;
  const durationSec = Math.max(
    1,
    Math.round(
      (lastTime > firstTime
        ? lastTime - firstTime
        : (expectedCount * targetMsPerBeat) / 1000) / 1000
    )
  );

  let totalBars = maxExpectedMeasure;
  for (const m of mistakes) {
    const bar = Math.round(m.measureNumber || 1);
    if (bar > totalBars) {
      totalBars = bar;
    }
  }
  const weakZones = extractWeakMeasureZones(mistakes, totalBars, 3);

  return {
    id: `rpt-${createdAt}-${Math.random().toString(36).slice(2, 7)}`,
    scoreId: input.scoreId,
    scoreTitle: input.scoreTitle,
    curriculumItemId: input.curriculumItemId,
    createdAt,
    dateKey: formatDateKey(createdAt),
    durationSec,
    targetBpm: input.targetBpm,
    detectedBpm: detectedBpm || input.targetBpm,
    dimensions,
    overallScore,
    stars: scoreToStars(overallScore, dimensions),
    matchedCount,
    expectedCount,
    wrongCount,
    missedCount,
    mistakes: mistakes.slice(0, 60),
    ...(weakZones.length > 0 ? { weakZones } : {}),
  };
}

/**
 * 薄弱小节区间聚合（纯 TS）：
 * 将错音与漏音按小节聚合，合并相邻或间隔 <= 2 小节的错段，
 * 自动向前后各扩展 1 小节作为起弹缓冲并裁剪到 [1, totalMeasures]，
 * 最终按错漏总数降序返回最多 maxZones 个高价值特训区间。
 */
export function extractWeakMeasureZones(
  mistakes: readonly MistakeDetail[],
  totalMeasures: number,
  maxZones = 3
): WeakMeasureZone[] {
  if (mistakes.length === 0 || totalMeasures <= 0 || maxZones <= 0) {
    return [];
  }

  const countsByMeasure = new Map<number, number>();
  for (const m of mistakes) {
    const bar = Math.max(1, Math.min(totalMeasures, Math.round(m.measureNumber || 1)));
    countsByMeasure.set(bar, (countsByMeasure.get(bar) ?? 0) + 1);
  }

  const sortedBars = Array.from(countsByMeasure.keys()).sort((a, b) => a - b);
  if (sortedBars.length === 0) return [];

  // 1. 聚合相邻或近邻（差 <= 2 小节）的原始错音小节
  const clusters: Array<{ start: number; end: number; count: number }> = [];
  for (const bar of sortedBars) {
    const cnt = countsByMeasure.get(bar) ?? 0;
    const prev = clusters[clusters.length - 1];
    if (prev && bar <= prev.end + 2) {
      prev.end = bar;
      prev.count += cnt;
    } else {
      clusters.push({ start: bar, end: bar, count: cnt });
    }
  }

  // 2. 向前后各扩 1 小节作为起弹缓冲，再次合并因扩展导致的重叠区间
  const expanded = clusters.map((c) => ({
    startMeasure: Math.max(1, c.start - 1),
    endMeasure: Math.min(totalMeasures, c.end + 1),
    mistakeCount: c.count,
  }));

  const merged: WeakMeasureZone[] = [];
  for (const z of expanded) {
    const prev = merged[merged.length - 1];
    if (prev && z.startMeasure <= prev.endMeasure) {
      prev.endMeasure = Math.max(prev.endMeasure, z.endMeasure);
      prev.mistakeCount += z.mistakeCount;
    } else {
      merged.push({ ...z });
    }
  }

  return merged
    .sort((a, b) => {
      if (b.mistakeCount !== a.mistakeCount) {
        return b.mistakeCount - a.mistakeCount;
      }
      return a.startMeasure - b.startMeasure;
    })
    .slice(0, maxZones);
}

import type { MockPerformanceProfile, ScoreNote, ScorePedalEvent } from '../types';

export interface VelocityShapeContext {
  note: ScoreNote;
  stepRightHandMaxMidi: number | null;
  rightHandNoteCount: number;
  beatInMeasure: number;
  beatsPerBar: number;
  profile: MockPerformanceProfile;
}

export interface ScheduledPedalAction {
  delayMs: number;
  value: 0 | 127;
}

function clampVelocity(vel: number): number {
  return Math.max(24, Math.min(120, Math.round(vel)));
}

/**
 * 节拍自然律动重音偏移（按拍号区分强、弱、次强）
 */
export function computeMetricAccentOffset(beatInMeasure: number, beatsPerBar: number): number {
  const roundedBeat = Math.round(beatInMeasure);
  if (roundedBeat === 0) {
    return 5; // 每小节第一拍强拍柔和重音
  }
  if (beatsPerBar === 4 && roundedBeat === 2) {
    return 2; // 4/4 拍第三拍次强拍
  }
  if (beatsPerBar === 6 && roundedBeat === 3) {
    return 2; // 6/8 拍第四八分音符次强拍
  }
  return -4; // 其余弱拍自然退让
}

/**
 * 4 小节乐句呼吸弧线起伏（起句轻入 -> 句腹微扬 -> 句尾柔收）
 */
export function computeFourBarPhraseArc(
  measureNumber: number,
  beatInMeasure: number,
  beatsPerBar: number
): number {
  const barInPhrase = (Math.max(1, measureNumber) - 1) % 4;
  const progress = Math.max(
    0,
    Math.min(1, (barInPhrase + beatInMeasure / Math.max(1, beatsPerBar)) / 4)
  );
  return Math.round(Math.sin(progress * Math.PI) * 10 - 4);
}

/**
 * 音乐化演奏力度整形（支持与 MusicXML `<dynamics>` 强弱记号联动）：
 * - 当曲谱附带 `dynamicVelocity`（如 pp=42, f=92, ff=106）时以原谱记号为动态锚点；
 * - 维持右手主旋律显著浮出、左手伴奏温和衬托，叠加节拍重音与 4 小节乐句弧线。
 */
export function shapeExpressiveVelocity(ctx: VelocityShapeContext): number {
  const metric = computeMetricAccentOffset(ctx.beatInMeasure, ctx.beatsPerBar);
  const phrase = computeFourBarPhraseArc(
    ctx.note.measureNumber,
    ctx.beatInMeasure,
    ctx.beatsPerBar
  );

  const hasScoreDyn = typeof ctx.note.dynamicVelocity === 'number';
  const dynAnchor = ctx.note.dynamicVelocity ?? 88;

  if (ctx.note.hand === 'left') {
    const bassRootBonus = ctx.beatInMeasure < 0.25 ? 2 : 0;
    const rawBase = hasScoreDyn ? dynAnchor * 0.76 : 64;
    const base = rawBase + metric * 0.45 + phrase * 0.4 + bassRootBonus;
    const scale = ctx.profile === 'slow' ? 0.94 : 1.0;
    return clampVelocity(base * scale);
  }

  const isChordTopMelody =
    ctx.rightHandNoteCount > 1 &&
    ctx.stepRightHandMaxMidi !== null &&
    ctx.note.midi === ctx.stepRightHandMaxMidi;
  const melodyHighlight = isChordTopMelody ? 6 : 0;

  if (hasScoreDyn) {
    const base = dynAnchor + metric * 0.5 + phrase * 0.35 + melodyHighlight;
    return clampVelocity(base);
  }

  const base = 88 + metric + phrase + melodyHighlight;
  return clampVelocity(base);
}

/**
 * 自然连奏时值与同音防粘连计算：
 * - 将生硬的 0.85x 提升为 0.95x–0.98x 自然连奏时值
 * - 若同一 MIDI 音高在后续紧接着重复出现，前音尾部强制留出 32–40ms 换气间隙
 */
export function computeLegatoDurationMs(
  rawNoteDurationSec: number,
  tempoFactor: number,
  curOnMs: number,
  nextSameMidiOnMs: number | null,
  profile: MockPerformanceProfile
): number {
  const articulationRatio = profile === 'flawed' ? 0.9 : 0.96;
  const idealDurMs =
    ((rawNoteDurationSec * 1000) / Math.max(0.25, tempoFactor)) * articulationRatio;
  let durMs = Math.max(90, Math.min(4500, idealDurMs));

  if (nextSameMidiOnMs !== null && nextSameMidiOnMs > curOnMs) {
    const breathGapMs = 36;
    const maxNonOverlap = nextSameMidiOnMs - curOnMs - breathGapMs;
    if (maxNonOverlap > 0) {
      durMs = Math.min(durMs, Math.max(55, maxNonOverlap));
    }
  }

  return Math.round(durMs);
}

/**
 * 智能滞后换踏板（无原谱 `<pedal>` 记号时兜底使用）
 */
export function buildSyncopatedPedalActions(
  barDownbeatMsList: readonly number[],
  finalReleaseMs: number
): ScheduledPedalAction[] {
  if (barDownbeatMsList.length === 0) return [];

  const actions: ScheduledPedalAction[] = [];
  const firstBar = Math.max(0, barDownbeatMsList[0]);
  actions.push({ delayMs: firstBar + 22, value: 127 });

  for (let i = 1; i < barDownbeatMsList.length; i++) {
    const barMs = barDownbeatMsList[i];
    if (barMs <= firstBar + 40) continue;
    actions.push({ delayMs: barMs, value: 0 });
    if (barMs + 35 < finalReleaseMs - 40) {
      actions.push({ delayMs: barMs + 35, value: 127 });
    }
  }

  actions.push({ delayMs: Math.max(firstBar + 60, finalReleaseMs), value: 0 });
  return actions;
}

/**
 * 优先按 MusicXML 原谱 `<pedal>` 事件生成精准踏板序列；若无原谱踏板记号，回退智能滞后换踏板
 */
export function buildScorePedalActions(opts: {
  pedalEvents?: readonly ScorePedalEvent[];
  barDownbeatMsList: readonly number[];
  baseTimeSec: number;
  tempoFactor: number;
  initialDelayMs: number;
  finalReleaseMs: number;
  startMeasure?: number;
  endMeasure?: number;
}): ScheduledPedalAction[] {
  const {
    pedalEvents,
    barDownbeatMsList,
    baseTimeSec,
    tempoFactor,
    initialDelayMs,
    finalReleaseMs,
    startMeasure,
    endMeasure,
  } = opts;

  if (!pedalEvents || pedalEvents.length === 0) {
    return buildSyncopatedPedalActions(barDownbeatMsList, finalReleaseMs);
  }

  const scoped = pedalEvents.filter((p) => {
    if (startMeasure && p.measureNumber < startMeasure) return false;
    if (endMeasure && p.measureNumber > endMeasure) return false;
    return true;
  });

  if (scoped.length === 0) {
    return buildSyncopatedPedalActions(barDownbeatMsList, finalReleaseMs);
  }

  const actions: ScheduledPedalAction[] = [];
  const safeTempo = Math.max(0.25, tempoFactor);
  for (const ev of scoped) {
    const relSec = Math.max(0, ev.startTimeSec - baseTimeSec);
    const delayMs = Math.max(0, Math.round(initialDelayMs + (relSec * 1000) / safeTempo));
    if (delayMs >= finalReleaseMs - 20) continue;

    if (ev.type === 'start') {
      actions.push({ delayMs, value: 127 });
    } else if (ev.type === 'stop') {
      actions.push({ delayMs, value: 0 });
    } else if (ev.type === 'change') {
      actions.push({ delayMs, value: 0 });
      if (delayMs + 35 < finalReleaseMs - 30) {
        actions.push({ delayMs: delayMs + 35, value: 127 });
      }
    }
  }

  if (actions.length === 0) {
    return buildSyncopatedPedalActions(barDownbeatMsList, finalReleaseMs);
  }

  actions.sort((a, b) => a.delayMs - b.delayMs);
  actions.push({ delayMs: Math.max(initialDelayMs + 60, finalReleaseMs), value: 0 });
  return actions;
}

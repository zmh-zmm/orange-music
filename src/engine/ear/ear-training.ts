import { midiToPitchName } from '../score/musicxml-parser';

export type EarScaleMode = 'major' | 'minor';

export interface EarTrainingConfig {
  /** 0 = C .. 11 = B */
  keyRoot: number;
  scaleMode: EarScaleMode;
  noteCount: 3 | 4 | 5 | 6;
  minMidi?: number;
  maxMidi?: number;
}

export interface EarChallenge {
  id: string;
  keyRoot: number;
  scaleMode: EarScaleMode;
  targetMidis: number[];
  pitchNames: string[];
  /** 首调简谱音级（1..7，含升降前缀如 #4 / b3） */
  degreeLabels: string[];
}

export type EarAttemptOutcome = 'correct' | 'wrong' | 'completed';

const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11] as const;
const MINOR_INTERVALS = [0, 2, 3, 5, 7, 8, 10] as const;

const DEGREE_MAJOR_LABELS = ['1', '2', '3', '4', '5', '6', '7'] as const;
const DEGREE_MINOR_LABELS = ['6', '7', '1', '2', '3', '4', '5'] as const;

function normalizeKeyRoot(keyRoot: number): number {
  const r = Math.round(keyRoot) % 12;
  return r < 0 ? r + 12 : r;
}

/**
 * 计算指定调号、大小调与音域内所有合法 MIDI 音级候选
 */
export function buildScaleMidiPool(
  keyRoot: number,
  scaleMode: EarScaleMode,
  minMidi = 60,
  maxMidi = 76
): Array<{ midi: number; degreeIndex: number; degreeLabel: string }> {
  const root = normalizeKeyRoot(keyRoot);
  const intervals = scaleMode === 'major' ? MAJOR_INTERVALS : MINOR_INTERVALS;
  const degreeLabels =
    scaleMode === 'major' ? DEGREE_MAJOR_LABELS : DEGREE_MINOR_LABELS;

  const pool: Array<{ midi: number; degreeIndex: number; degreeLabel: string }> = [];
  for (let midi = minMidi; midi <= maxMidi; midi++) {
    const semitoneFromRoot = (midi - root + 120) % 12;
    const degIdx = intervals.indexOf(semitoneFromRoot as never);
    if (degIdx !== -1) {
      pool.push({
        midi,
        degreeIndex: degIdx,
        degreeLabel: degreeLabels[degIdx],
      });
    }
  }

  // 若用户极窄音域导致候选不足，兜底至少覆盖当前主音八度 C4..C5
  if (pool.length < 3) {
    const fallbackRoot = 60 + root;
    return intervals.map((iv, idx) => ({
      midi: fallbackRoot + iv,
      degreeIndex: idx,
      degreeLabel: degreeLabels[idx],
    }));
  }

  return pool;
}

/**
 * 生成一段自然悦耳的旋律听音题：
 * - 首音倾向主音(0)、三音(2)或属音(4)建立调性感
 * - 相邻音程限制在 4 个音阶阶步以内（避免无意义的超大跳进）
 * - 绝不生成全部相同音高
 */
export function generateEarChallenge(
  config: EarTrainingConfig,
  rng: () => number = Math.random
): EarChallenge {
  const keyRoot = normalizeKeyRoot(config.keyRoot);
  const noteCount = Math.max(3, Math.min(6, Math.round(config.noteCount))) as 3 | 4 | 5 | 6;
  const minMidi = config.minMidi ?? 60; // C4
  const maxMidi = config.maxMidi ?? 74; // D5

  const pool = buildScaleMidiPool(keyRoot, config.scaleMode, minMidi, maxMidi);
  const anchorCandidates = pool
    .map((item, idx) => ({ item, idx }))
    .filter(
      ({ item }) =>
        item.degreeIndex === 0 || item.degreeIndex === 2 || item.degreeIndex === 4
    );

  const firstPool = anchorCandidates.length > 0 ? anchorCandidates : pool.map((item, idx) => ({ item, idx }));
  let currentPoolIdx = firstPool[Math.floor(rng() * firstPool.length)].idx;

  const pickedIndices: number[] = [currentPoolIdx];

  for (let i = 1; i < noteCount; i++) {
    const maxStepLeap = 3; // 最多四度以内听辨跨度
    const candidateIndices: number[] = [];
    for (let j = 0; j < pool.length; j++) {
      if (Math.abs(j - currentPoolIdx) <= maxStepLeap) {
        // 降低连续同音概率，但保留极少邻近重复以贴近真实旋律
        if (j === currentPoolIdx && rng() > 0.16) continue;
        candidateIndices.push(j);
      }
    }
    if (candidateIndices.length === 0) {
      candidateIndices.push(Math.min(pool.length - 1, currentPoolIdx + 1));
    }
    const nextIdx =
      candidateIndices[Math.floor(rng() * candidateIndices.length)];
    pickedIndices.push(nextIdx);
    currentPoolIdx = nextIdx;
  }

  // 防御性确保绝不出现全同音
  const allSame = pickedIndices.every((idx) => idx === pickedIndices[0]);
  if (allSame && pool.length > 1) {
    const altIdx = pickedIndices[0] + 1 < pool.length ? pickedIndices[0] + 1 : pickedIndices[0] - 1;
    pickedIndices[pickedIndices.length - 1] = altIdx;
  }

  const targetMidis = pickedIndices.map((idx) => pool[idx].midi);
  const pitchNames = targetMidis.map((m) => midiToPitchName(m));
  const degreeLabels = pickedIndices.map((idx) => pool[idx].degreeLabel);

  return {
    id: `ear-${Date.now()}-${Math.floor(rng() * 10000)}`,
    keyRoot,
    scaleMode: config.scaleMode,
    targetMidis,
    pitchNames,
    degreeLabels,
  };
}

/**
 * 逐步判定用户的听音模弹按键：
 * - `'wrong'`：按错当前期望音（保持 currentIndex 不动，可继续重试）
 * - `'correct'`：命中当前期望音但序列尚未结束
 * - `'completed'`：命中最后一个音，整题通过
 */
export function evaluateEarAttempt(
  targetMidis: readonly number[],
  currentIndex: number,
  playedMidi: number
): EarAttemptOutcome {
  if (
    targetMidis.length === 0 ||
    currentIndex < 0 ||
    currentIndex >= targetMidis.length
  ) {
    return 'wrong';
  }
  const expectedMidi = targetMidis[currentIndex];
  if (Math.round(playedMidi) !== Math.round(expectedMidi)) {
    return 'wrong';
  }
  return currentIndex + 1 >= targetMidis.length ? 'completed' : 'correct';
}

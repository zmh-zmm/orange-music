export type PianoRangeMode = '37' | '88' | 'adaptive';

export interface AdaptiveKeyBounds {
  minMidi: number;
  maxMidi: number;
}

export interface PianoKeySlot {
  midi: number;
  leftRatio: number;
  widthRatio: number;
  isBlack: boolean;
  label: string;
  whiteIndexBefore: number;
}

export interface PianoOctaveLine {
  midi: number;
  label: string;
  leftRatio: number;
}

const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function countWhiteKeysBetween(minMidi: number, maxMidi: number): number {
  let count = 0;
  for (let m = minMidi; m <= maxMidi; m++) {
    if (!BLACK_SEMITONES.has(m % 12)) count++;
  }
  return Math.max(1, count);
}

/**
 * 自适应曲目音域键盘窗口计算（纯 TS，零 Vue/DOM 依赖）
 * - 常规 37–49 键窗口，起止对齐 C 或 B 边界，使单白键宽阔舒适
 * - 短音域曲目（含双手低高音在内 <= maxKeys）一次性完整囊括全部曲目音符
 * - 跨度 > maxKeys 的大曲围绕当前 expectedNextNotes 所在八度平滑滑动，确保双手待弹音完整入镜
 */
export function computeAdaptiveKeyRange(
  scoreNotes: ReadonlyArray<{ midi: number }>,
  expectedNextNotes: ReadonlyArray<{ midi: number }>,
  minKeys = 37,
  maxKeys = 49
): AdaptiveKeyBounds {
  const safeMinKeys = Math.max(24, Math.min(88, Math.round(minKeys)));
  const safeMaxKeys = Math.max(safeMinKeys, Math.min(88, Math.round(maxKeys)));

  const floorToC = (midi: number): number => {
    const clamped = Math.max(21, Math.min(108, Math.round(midi)));
    if (clamped < 24) return 21;
    return Math.max(24, Math.floor(clamped / 12) * 12);
  };
  const ceilToC = (midi: number): number => {
    const clamped = Math.max(21, Math.min(108, Math.round(midi)));
    return Math.min(108, Math.ceil(clamped / 12) * 12);
  };

  const pool = scoreNotes.length > 0 ? scoreNotes : expectedNextNotes;
  if (pool.length === 0) {
    return { minMidi: 48, maxMidi: 84 };
  }

  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (let i = 0; i < pool.length; i++) {
    const m = pool[i].midi;
    if (m < rawMin) rawMin = m;
    if (m > rawMax) rawMax = m;
  }

  const snappedMin = floorToC(rawMin);
  const snappedMax = ceilToC(rawMax);

  if (snappedMax - snappedMin + 1 <= safeMaxKeys) {
    let minMidi = snappedMin;
    let maxMidi = Math.max(snappedMax, Math.min(108, minMidi + safeMinKeys - 1));
    if (maxMidi - minMidi + 1 < safeMinKeys) {
      minMidi = Math.max(21, maxMidi - safeMinKeys + 1);
    }
    if (rawMin < minMidi) {
      minMidi = floorToC(rawMin);
    }
    if (rawMax > maxMidi) {
      maxMidi = ceilToC(rawMax);
    }
    if (maxMidi - minMidi + 1 > safeMaxKeys) {
      maxMidi = Math.min(108, minMidi + safeMaxKeys - 1);
    }
    return { minMidi, maxMidi };
  }

  // 跨度大于 maxKeys：围绕 expectedNextNotes 平滑聚焦
  const focusPool = expectedNextNotes.length > 0 ? expectedNextNotes : pool;
  let expMin = Infinity;
  let expMax = -Infinity;
  for (let i = 0; i < focusPool.length; i++) {
    const m = focusPool[i].midi;
    if (m < expMin) expMin = m;
    if (m > expMax) expMax = m;
  }

  const expCenter = (expMin + expMax) / 2;
  let winMin = floorToC(Math.round(expCenter - (safeMaxKeys - 1) / 2));
  winMin = Math.max(snappedMin, winMin);
  let winMax = Math.min(108, winMin + safeMaxKeys - 1);
  if (winMax > snappedMax) {
    winMax = snappedMax;
    winMin = Math.max(21, winMax - safeMaxKeys + 1);
  }

  if (expMin < winMin) {
    winMin = Math.max(21, floorToC(expMin));
    winMax = Math.min(108, winMin + safeMaxKeys - 1);
  }
  if (expMax > winMax) {
    winMax = Math.min(108, ceilToC(expMax));
    winMin = Math.max(21, winMax - safeMaxKeys + 1);
  }

  return { minMidi: winMin, maxMidi: winMax };
}

export function getPianoRangeBounds(
  rangeMode: PianoRangeMode,
  adaptiveBounds?: AdaptiveKeyBounds | null
): {
  minMidi: number;
  maxMidi: number;
  totalWhites: number;
} {
  if (rangeMode === '88') {
    return { minMidi: 21, maxMidi: 108, totalWhites: 52 };
  }
  if (rangeMode === 'adaptive' && adaptiveBounds) {
    const minMidi = Math.max(21, Math.min(96, Math.round(adaptiveBounds.minMidi)));
    const maxMidi = Math.max(minMidi + 11, Math.min(108, Math.round(adaptiveBounds.maxMidi)));
    return {
      minMidi,
      maxMidi,
      totalWhites: countWhiteKeysBetween(minMidi, maxMidi),
    };
  }
  return { minMidi: 48, maxMidi: 84, totalWhites: 22 };
}

/**
 * 计算与 PianoKeyboard.vue 完全一致的 1:1 琴键水平几何槽位（零 Vue 依赖）
 */
export function computePianoKeySlots(
  rangeMode: PianoRangeMode,
  adaptiveBounds?: AdaptiveKeyBounds | null
): Map<number, PianoKeySlot> {
  const { minMidi, maxMidi, totalWhites } = getPianoRangeBounds(rangeMode, adaptiveBounds);
  const slots = new Map<number, PianoKeySlot>();
  let whiteCounter = 0;

  for (let midi = minMidi; midi <= maxMidi; midi++) {
    const pc = midi % 12;
    const octave = Math.floor(midi / 12) - 1;
    const isBlack = BLACK_SEMITONES.has(pc);
    const label = `${NOTE_NAMES[pc]}${octave}`;

    if (isBlack) {
      slots.set(midi, {
        midi,
        leftRatio: (whiteCounter - 0.34) / totalWhites,
        widthRatio: 0.66 / totalWhites,
        isBlack: true,
        label,
        whiteIndexBefore: whiteCounter,
      });
    } else {
      slots.set(midi, {
        midi,
        leftRatio: whiteCounter / totalWhites,
        widthRatio: 1 / totalWhites,
        isBlack: false,
        label,
        whiteIndexBefore: whiteCounter,
      });
      whiteCounter++;
    }
  }

  return slots;
}

/**
 * 导出 C 音八度分组参考线水平比例，用于瀑布流绘制极淡泳道背景
 */
export function computeOctaveGuideLines(
  rangeMode: PianoRangeMode
): PianoOctaveLine[] {
  const slots = computePianoKeySlots(rangeMode);
  const lines: PianoOctaveLine[] = [];
  for (const slot of slots.values()) {
    if (!slot.isBlack && slot.midi % 12 === 0) {
      lines.push({
        midi: slot.midi,
        label: slot.label,
        leftRatio: slot.leftRatio,
      });
    }
  }
  return lines;
}

/**
 * 将全键盘比例坐标 [0, 1] 线性映射到当前可视琴键窗口 [startRatio, endRatio] 对应的画布 X 像素
 */
export function mapRatioToViewportX(
  ratio: number,
  startRatio: number,
  endRatio: number,
  width: number
): number {
  const span = Math.max(0.05, endRatio - startRatio);
  return ((ratio - startRatio) / span) * width;
}

/**
 * 将全键盘比例宽度线性映射为当前可视琴键窗口下的画布像素宽度
 */
export function mapSpanToViewportWidth(
  widthRatio: number,
  startRatio: number,
  endRatio: number,
  width: number
): number {
  const span = Math.max(0.05, endRatio - startRatio);
  return (widthRatio / span) * width;
}

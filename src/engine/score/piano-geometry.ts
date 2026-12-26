export type PianoRangeMode = '37' | '88';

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

export function getPianoRangeBounds(rangeMode: PianoRangeMode): {
  minMidi: number;
  maxMidi: number;
  totalWhites: number;
} {
  return rangeMode === '88'
    ? { minMidi: 21, maxMidi: 108, totalWhites: 52 }
    : { minMidi: 48, maxMidi: 84, totalWhites: 22 };
}

/**
 * 计算与 PianoKeyboard.vue 完全一致的 1:1 琴键水平几何槽位（零 Vue 依赖）
 */
export function computePianoKeySlots(
  rangeMode: PianoRangeMode
): Map<number, PianoKeySlot> {
  const { minMidi, maxMidi, totalWhites } = getPianoRangeBounds(rangeMode);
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

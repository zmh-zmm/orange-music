import type { ParsedScore, ScoreNote } from '../types';
import { midiToPitchName } from './musicxml-parser';

/**
 * 音高半音级 (0=C .. 11=B) 映射到最简五度圈调号 [-6, +6]
 */
const PITCH_CLASS_TO_FIFTHS: Readonly<Record<number, number>> = {
  0: 0,
  1: -5,
  2: 2,
  3: -3,
  4: 4,
  5: -1,
  6: 6,
  7: 1,
  8: -4,
  9: 3,
  10: -2,
  11: 5,
};

/**
 * 将移调半音数取整并钳制到 [-12, +12]
 */
export function clampTransposeSemitones(semitones: number): number {
  if (!Number.isFinite(semitones)) return 0;
  const clamped = Math.max(-12, Math.min(12, Math.round(semitones)));
  return clamped === 0 ? 0 : clamped;
}

/**
 * 根据原调五度圈调号与移调半音数，映射到最简五度圈调号 [-6, +6]
 */
export function transposeKeyFifths(keyFifths: number, semitones: number): number {
  const shifted = clampTransposeSemitones(semitones);
  const baseFifths = Number.isFinite(keyFifths) ? Math.round(keyFifths) : 0;
  if (shifted === 0) return Math.max(-7, Math.min(7, baseFifths));

  const origTonicPc = (((baseFifths * 7) % 12) + 12) % 12;
  const nextTonicPc = (((origTonicPc + shifted) % 12) + 12) % 12;

  if (nextTonicPc === 6 && shifted < 0 && baseFifths <= 0) {
    return -6;
  }
  return PITCH_CLASS_TO_FIFTHS[nextTonicPc] ?? 0;
}

/**
 * 不可变移调：
 * - semitones === 0 时直接返回原引用（零拷贝）
 * - semitones !== 0 时平移 notes 与 steps 中所有音符 midi（钳制 [21, 108]），保留 note.id 并更新调号
 */
export function transposeParsedScore(
  score: ParsedScore,
  semitones: number
): ParsedScore {
  const shifted = clampTransposeSemitones(semitones);
  if (shifted === 0) return score;

  const shiftedById = new Map<string, ScoreNote>();
  const notes = score.notes.map((n) => {
    const newMidi = Math.max(21, Math.min(108, Math.round(n.midi + shifted)));
    const nextNote: ScoreNote = {
      ...n,
      midi: newMidi,
      pitchName: midiToPitchName(newMidi),
    };
    shiftedById.set(n.id, nextNote);
    return nextNote;
  });

  const steps = score.steps.map((step) => ({
    ...step,
    notes: step.notes.map((n) => {
      const existing = shiftedById.get(n.id);
      if (existing) return existing;
      const newMidi = Math.max(21, Math.min(108, Math.round(n.midi + shifted)));
      return {
        ...n,
        midi: newMidi,
        pitchName: midiToPitchName(newMidi),
      };
    }),
  }));

  return {
    ...score,
    keySignatureFifths: transposeKeyFifths(score.keySignatureFifths, shifted),
    notes,
    steps,
  };
}

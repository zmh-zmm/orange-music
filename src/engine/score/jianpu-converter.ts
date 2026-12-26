import type { ParsedScore } from '../types';

export type JianpuKeyMode = 'fixed' | 'movable';

export interface JianpuPitchSymbol {
  degree: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  accidental: '' | '#' | 'b';
  octaveDots: number;
}

export interface JianpuRhythmSymbol {
  dashes: number;
  dotted: boolean;
  underlines: 0 | 1 | 2 | 3;
}

export interface JianpuRenderNote {
  noteId: string;
  midi: number;
  pitchName: string;
  hand: 'left' | 'right';
  pitch: JianpuPitchSymbol;
  rhythm: JianpuRhythmSymbol;
  durationBeats: number;
  isTieStop?: boolean;
}

export interface JianpuBeatColumn {
  stepIndex: number;
  beatStart: number;
  rightNotes: JianpuRenderNote[];
  leftNotes: JianpuRenderNote[];
  rightRest: boolean;
  leftRest: boolean;
}

export interface JianpuMeasure {
  measureNumber: number;
  beatCount: number;
  timeSignature: { beats: number; beatType: number };
  columns: JianpuBeatColumn[];
}

export interface JianpuScoreData {
  keyLabel: string;
  keyMode: JianpuKeyMode;
  tonicRefMidi: number;
  preferFlats: boolean;
  measures: JianpuMeasure[];
}

interface ScaleEntry {
  degree: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  accidental: '' | '#' | 'b';
}

const CHROMATIC_SHARP: readonly ScaleEntry[] = [
  { degree: 1, accidental: '' },
  { degree: 1, accidental: '#' },
  { degree: 2, accidental: '' },
  { degree: 2, accidental: '#' },
  { degree: 3, accidental: '' },
  { degree: 4, accidental: '' },
  { degree: 4, accidental: '#' },
  { degree: 5, accidental: '' },
  { degree: 5, accidental: '#' },
  { degree: 6, accidental: '' },
  { degree: 6, accidental: '#' },
  { degree: 7, accidental: '' },
];

const CHROMATIC_FLAT: readonly ScaleEntry[] = [
  { degree: 1, accidental: '' },
  { degree: 2, accidental: 'b' },
  { degree: 2, accidental: '' },
  { degree: 3, accidental: 'b' },
  { degree: 3, accidental: '' },
  { degree: 4, accidental: '' },
  { degree: 5, accidental: 'b' },
  { degree: 5, accidental: '' },
  { degree: 6, accidental: 'b' },
  { degree: 6, accidental: '' },
  { degree: 7, accidental: 'b' },
  { degree: 7, accidental: '' },
];

const FIFTHS_TO_MAJOR_KEY_NAME: Record<number, string> = {
  [-7]: 'Cb',
  [-6]: 'Gb',
  [-5]: 'Db',
  [-4]: 'Ab',
  [-3]: 'Eb',
  [-2]: 'Bb',
  [-1]: 'F',
  [0]: 'C',
  [1]: 'G',
  [2]: 'D',
  [3]: 'A',
  [4]: 'E',
  [5]: 'B',
  [6]: 'F#',
  [7]: 'C#',
};

export function resolveTonicRefMidi(
  keyFifths = 0,
  keyMode: JianpuKeyMode = 'fixed'
): number {
  if (keyMode === 'fixed') {
    return 60; // 中央 C4 恒为中音 1
  }
  const tonicPc = ((keyFifths * 7) % 12 + 12) % 12;
  return 60 + tonicPc;
}

export function formatJianpuKeyLabel(
  keyFifths = 0,
  keyMode: JianpuKeyMode = 'fixed'
): string {
  if (keyMode === 'fixed') {
    return '1=C';
  }
  const clamped = Math.max(-7, Math.min(7, Math.round(keyFifths)));
  return `1=${FIFTHS_TO_MAJOR_KEY_NAME[clamped] ?? 'C'}`;
}

export interface MidiToJianpuOptions {
  keyFifths?: number;
  keyMode?: JianpuKeyMode;
  preferFlats?: boolean;
}

/**
 * 将 MIDI 音高精准转换为简谱音高符号（度数 1-7 + 临时升降 + 高/低音点）
 * - 固定调（默认）：C4 = 1（0点）
 * - 首调：按曲谱调号主音映射为 1（如 G 大调 G4 -> 1 (0点), F#4 -> 7 (-1点)）
 */
export function midiToJianpuNote(
  midi: number,
  options: MidiToJianpuOptions = {}
): JianpuPitchSymbol {
  const keyFifths = options.keyFifths ?? 0;
  const keyMode = options.keyMode ?? 'fixed';
  const preferFlats = options.preferFlats ?? keyFifths < 0;

  const tonicRefMidi = resolveTonicRefMidi(keyFifths, keyMode);
  const diff = Math.round(midi) - tonicRefMidi;
  const octaveDots = Math.floor(diff / 12);
  const semitone = ((diff % 12) + 12) % 12;

  const table = preferFlats ? CHROMATIC_FLAT : CHROMATIC_SHARP;
  const entry = table[semitone];
  return {
    degree: entry.degree,
    accidental: entry.accidental,
    octaveDots,
  };
}

/**
 * 将四分音符拍数映射为简谱增时线 `-`、附点 `·` 与减时线数量（0-3 条）
 */
export function durationBeatsToJianpuRhythm(
  durationBeats: number
): JianpuRhythmSymbol {
  if (durationBeats >= 3.75) {
    return { dashes: 3, dotted: false, underlines: 0 };
  }
  if (durationBeats >= 2.75) {
    return { dashes: 2, dotted: false, underlines: 0 };
  }
  if (durationBeats >= 1.75) {
    return { dashes: 1, dotted: false, underlines: 0 };
  }
  if (durationBeats >= 1.35) {
    return { dashes: 0, dotted: true, underlines: 0 };
  }
  if (durationBeats >= 0.85) {
    return { dashes: 0, dotted: false, underlines: 0 };
  }
  if (durationBeats >= 0.65) {
    return { dashes: 0, dotted: true, underlines: 1 };
  }
  if (durationBeats >= 0.40) {
    return { dashes: 0, dotted: false, underlines: 1 };
  }
  if (durationBeats >= 0.20) {
    return { dashes: 0, dotted: false, underlines: 2 };
  }
  return { dashes: 0, dotted: false, underlines: 3 };
}

/**
 * 将 ParsedScore 整曲（含 9 关阶梯、15 首名曲及任意自导入 MusicXML）转为双手对照简谱结构。
 */
export function buildJianpuScore(
  score: ParsedScore,
  keyMode: JianpuKeyMode = 'fixed'
): JianpuScoreData {
  const keyFifths = score.keySignatureFifths ?? 0;
  const preferFlats = keyFifths < 0;
  const tonicRefMidi = resolveTonicRefMidi(keyFifths, keyMode);
  const keyLabel = formatJianpuKeyLabel(keyFifths, keyMode);

  const stepsByMeasure = new Map<number, typeof score.steps>();
  for (let i = 0; i < score.steps.length; i++) {
    const step = score.steps[i];
    let list = stepsByMeasure.get(step.measureNumber);
    if (!list) {
      list = [];
      stepsByMeasure.set(step.measureNumber, list);
    }
    list.push(step);
  }

  const measureMetaList =
    score.measures && score.measures.length > 0
      ? score.measures
      : Array.from({ length: Math.max(1, score.totalMeasures) }, (_, idx) => ({
          measureNumber: idx + 1,
          startBeat: idx * score.timeSignature.beats,
          endBeat: (idx + 1) * score.timeSignature.beats,
          beats: score.timeSignature.beats,
          beatType: score.timeSignature.beatType,
          targetBpm: score.targetBpm,
        }));

  const measures: JianpuMeasure[] = measureMetaList.map((meta) => {
    const mSteps = stepsByMeasure.get(meta.measureNumber) ?? [];
    const columns: JianpuBeatColumn[] =
      mSteps.length > 0
        ? mSteps.map((step) => {
            const rightNotes: JianpuRenderNote[] = [];
            const leftNotes: JianpuRenderNote[] = [];

            for (let nIdx = 0; nIdx < step.notes.length; nIdx++) {
              const n = step.notes[nIdx];
              const mapped: JianpuRenderNote = {
                noteId: n.id,
                midi: n.midi,
                pitchName: n.pitchName,
                hand: n.hand,
                pitch: midiToJianpuNote(n.midi, {
                  keyFifths,
                  keyMode,
                  preferFlats,
                }),
                rhythm: durationBeatsToJianpuRhythm(n.durationBeats),
                durationBeats: n.durationBeats,
                isTieStop: n.isTieStop,
              };
              if (n.hand === 'left') {
                leftNotes.push(mapped);
              } else {
                rightNotes.push(mapped);
              }
            }

            // 和弦高音在上、低音在下垂直叠排
            rightNotes.sort((a, b) => b.midi - a.midi);
            leftNotes.sort((a, b) => b.midi - a.midi);

            return {
              stepIndex: step.stepIndex,
              beatStart: step.beatStart,
              rightNotes,
              leftNotes,
              rightRest: rightNotes.length === 0,
              leftRest: leftNotes.length === 0,
            };
          })
        : [
            {
              stepIndex: -1,
              beatStart: meta.startBeat,
              rightNotes: [],
              leftNotes: [],
              rightRest: true,
              leftRest: true,
            },
          ];

    return {
      measureNumber: meta.measureNumber,
      beatCount: Math.max(0.5, meta.endBeat - meta.startBeat),
      timeSignature: {
        beats: meta.beats,
        beatType: meta.beatType,
      },
      columns,
    };
  });

  return {
    keyLabel,
    keyMode,
    tonicRefMidi,
    preferFlats,
    measures,
  };
}

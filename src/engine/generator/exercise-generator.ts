export type ExerciseCategory =
  | 'five-finger'
  | 'scale'
  | 'arpeggio'
  | 'chord-rhythm';

export interface ExerciseGenerationParams {
  id?: string;
  title: string;
  category: ExerciseCategory;
  /** 主音起始音高 MIDI (默认 60 = C4) */
  rootMidi?: number;
  /** 调号升降号数量 (-5..+5)，默认 0 (C大调) */
  fifths?: number;
  /** 目标速度 BPM */
  bpm?: number;
  /** 小节数 */
  measures?: number;
  /** 拍号 */
  beatsPerBar?: 3 | 4;
}

export interface GeneratedExerciseResult {
  musicXml: string;
  title: string;
  category: ExerciseCategory;
  targetBpm: number;
  totalMeasures: number;
}

interface XmlPitch {
  step: string;
  alter: number;
  octave: number;
}

const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11, 12];

const SHARP_PITCH_TABLE: Array<{ step: string; alter: number }> = [
  { step: 'C', alter: 0 },
  { step: 'C', alter: 1 },
  { step: 'D', alter: 0 },
  { step: 'D', alter: 1 },
  { step: 'E', alter: 0 },
  { step: 'F', alter: 0 },
  { step: 'F', alter: 1 },
  { step: 'G', alter: 0 },
  { step: 'G', alter: 1 },
  { step: 'A', alter: 0 },
  { step: 'A', alter: 1 },
  { step: 'B', alter: 0 },
];

const FLAT_PITCH_TABLE: Array<{ step: string; alter: number }> = [
  { step: 'C', alter: 0 },
  { step: 'D', alter: -1 },
  { step: 'D', alter: 0 },
  { step: 'E', alter: -1 },
  { step: 'E', alter: 0 },
  { step: 'F', alter: 0 },
  { step: 'G', alter: -1 },
  { step: 'G', alter: 0 },
  { step: 'A', alter: -1 },
  { step: 'A', alter: 0 },
  { step: 'B', alter: -1 },
  { step: 'B', alter: 0 },
];

function midiToXmlPitch(midi: number, preferFlats = false): XmlPitch {
  const clamped = Math.max(21, Math.min(108, Math.round(midi)));
  const octave = Math.floor(clamped / 12) - 1;
  const pc = clamped % 12;
  const entry = preferFlats ? FLAT_PITCH_TABLE[pc] : SHARP_PITCH_TABLE[pc];
  return { step: entry.step, alter: entry.alter, octave };
}

function renderNoteXml(opts: {
  midi?: number;
  durationDivisions: number;
  type: 'whole' | 'half' | 'quarter' | 'eighth';
  staff: 1 | 2;
  voice: number;
  isChord?: boolean;
  isRest?: boolean;
  preferFlats?: boolean;
}): string {
  const lines: string[] = ['      <note>'];
  if (opts.isChord) {
    lines.push('        <chord/>');
  }
  if (opts.isRest || opts.midi === undefined) {
    lines.push('        <rest/>');
  } else {
    const p = midiToXmlPitch(opts.midi, opts.preferFlats);
    lines.push('        <pitch>');
    lines.push(`          <step>${p.step}</step>`);
    if (p.alter !== 0) {
      lines.push(`          <alter>${p.alter}</alter>`);
    }
    lines.push(`          <octave>${p.octave}</octave>`);
    lines.push('        </pitch>');
  }
  lines.push(`        <duration>${opts.durationDivisions}</duration>`);
  lines.push(`        <voice>${opts.voice}</voice>`);
  lines.push(`        <type>${opts.type}</type>`);
  lines.push(`        <staff>${opts.staff}</staff>`);
  lines.push('      </note>');
  return lines.join('\n');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 程序生成全年龄阶梯钢琴关卡练习曲（输出标准 MusicXML 3.1 大谱表）
 * 支持四种核心技术模块：
 * 1. five-finger: 五指位手指独立与双手协调练习
 * 2. scale: 音阶流畅度与双手同向/反向跑动
 * 3. arpeggio: 三和弦分解琶音与跨指控制
 * 4. chord-rhythm: 现代伴奏织体（低音根五音 / 柱式和弦 + 旋律节奏）
 */
export function generateExerciseMusicXml(
  params: ExerciseGenerationParams
): GeneratedExerciseResult {
  const rootMidi = params.rootMidi ?? 60; // 默认 C4
  const fifths = params.fifths ?? 0;
  const preferFlats = fifths < 0;
  const bpm = Math.max(40, Math.min(180, params.bpm ?? 84));
  const beatsPerBar = params.beatsPerBar ?? 4;
  const divisions = 4; // 1 四分音符 = 4 ticks
  const measureTicks = beatsPerBar * divisions;
  const totalMeasures = Math.max(2, Math.min(16, params.measures ?? 4));

  const scaleDegree = (degreeIndex: number, octaveOffset = 0): number => {
    const wrapped = ((degreeIndex % 7) + 7) % 7;
    const oct = Math.floor(degreeIndex / 7) + octaveOffset;
    return rootMidi + MAJOR_SCALE_INTERVALS[wrapped] + oct * 12;
  };

  const measureXmlBlocks: string[] = [];

  for (let m = 0; m < totalMeasures; m++) {
    const rightHandNotes: string[] = [];
    const leftHandNotes: string[] = [];

    if (params.category === 'five-finger') {
      // 五指位：1-2-3-4-5-4-3-2 模式，交替小节或双手平行八度
      if (beatsPerBar === 4) {
        const rhPatterns = [
          [0, 1, 2, 3],
          [4, 3, 2, 1],
          [0, 2, 4, 2],
          [4, 2, 1, 0],
        ];
        const pat = rhPatterns[m % rhPatterns.length];
        for (const deg of pat) {
          rightHandNotes.push(
            renderNoteXml({
              midi: scaleDegree(deg, 0),
              durationDivisions: 4,
              type: 'quarter',
              staff: 1,
              voice: 1,
              preferFlats,
            })
          );
        }
        if (m % 2 === 0) {
          // 左手稳固五度支撑二分音符
          leftHandNotes.push(
            renderNoteXml({
              midi: scaleDegree(0, -1),
              durationDivisions: 8,
              type: 'half',
              staff: 2,
              voice: 2,
              preferFlats,
            }),
            renderNoteXml({
              midi: scaleDegree(4, -1),
              durationDivisions: 8,
              type: 'half',
              staff: 2,
              voice: 2,
              preferFlats,
            })
          );
        } else {
          // 左手五指位同步镜像四分音符
          for (const deg of pat) {
            leftHandNotes.push(
              renderNoteXml({
                midi: scaleDegree(deg, -1),
                durationDivisions: 4,
                type: 'quarter',
                staff: 2,
                voice: 2,
                preferFlats,
              })
            );
          }
        }
      } else {
        const pat = m % 2 === 0 ? [0, 2, 4] : [4, 2, 0];
        for (const deg of pat) {
          rightHandNotes.push(
            renderNoteXml({
              midi: scaleDegree(deg, 0),
              durationDivisions: 4,
              type: 'quarter',
              staff: 1,
              voice: 1,
              preferFlats,
            })
          );
          leftHandNotes.push(
            renderNoteXml({
              midi: scaleDegree(deg, -1),
              durationDivisions: 4,
              type: 'quarter',
              staff: 2,
              voice: 2,
              preferFlats,
            })
          );
        }
      }
    } else if (params.category === 'scale') {
      // 音阶：八分音符上行 -> 下行，双手平行八度或左手和弦托底
      const degreesUp = [0, 1, 2, 3, 4, 5, 6, 7];
      const degreesDown = [7, 6, 5, 4, 3, 2, 1, 0];
      const seq = m % 2 === 0 ? degreesUp : degreesDown;
      const sliced = beatsPerBar === 4 ? seq : seq.slice(0, 6);

      for (const deg of sliced) {
        rightHandNotes.push(
          renderNoteXml({
            midi: scaleDegree(deg, 0),
            durationDivisions: 2,
            type: 'eighth',
            staff: 1,
            voice: 1,
            preferFlats,
          })
        );
      }

      const lhDegs =
        m === totalMeasures - 1 ? [0, 4] : m % 2 === 0 ? [0, 4] : [3, 4];
      if (beatsPerBar === 4) {
        leftHandNotes.push(
          renderNoteXml({
            midi: scaleDegree(lhDegs[0], -1),
            durationDivisions: 8,
            type: 'half',
            staff: 2,
            voice: 2,
            preferFlats,
          }),
          renderNoteXml({
            midi: scaleDegree(lhDegs[1], -1),
            durationDivisions: 8,
            type: 'half',
            staff: 2,
            voice: 2,
            preferFlats,
          })
        );
      } else {
        leftHandNotes.push(
          renderNoteXml({
            midi: scaleDegree(lhDegs[0], -1),
            durationDivisions: 8,
            type: 'half',
            staff: 2,
            voice: 2,
            preferFlats,
          }),
          renderNoteXml({
            midi: scaleDegree(lhDegs[1], -1),
            durationDivisions: 4,
            type: 'quarter',
            staff: 2,
            voice: 2,
            preferFlats,
          })
        );
      }
    } else if (params.category === 'arpeggio') {
      // 琶音练习：I - IV - V - I 和声进行的分解琶音
      const progressionRoots = [0, 3, 4, 0];
      const baseDeg = progressionRoots[m % progressionRoots.length];
      const triadRh =
        beatsPerBar === 4
          ? [baseDeg, baseDeg + 2, baseDeg + 4, baseDeg + 7]
          : [baseDeg, baseDeg + 2, baseDeg + 4];
      const triadLh =
        beatsPerBar === 4
          ? [baseDeg, baseDeg + 4, baseDeg + 2, baseDeg + 4]
          : [baseDeg, baseDeg + 2, baseDeg + 4];

      for (const deg of triadRh) {
        rightHandNotes.push(
          renderNoteXml({
            midi: scaleDegree(deg, 0),
            durationDivisions: 4,
            type: 'quarter',
            staff: 1,
            voice: 1,
            preferFlats,
          })
        );
      }

      for (const deg of triadLh) {
        leftHandNotes.push(
          renderNoteXml({
            midi: scaleDegree(deg, -1),
            durationDivisions: 4,
            type: 'quarter',
            staff: 2,
            voice: 2,
            preferFlats,
          })
        );
      }
    } else {
      // chord-rhythm: 流行现代柱式与半分解和弦节奏 (I - vi - IV - V)
      const prog = [0, 5, 3, 4];
      const deg = prog[m % prog.length];
      const rootTone = scaleDegree(deg, 0);
      const thirdTone = scaleDegree(deg + 2, 0);
      const fifthTone = scaleDegree(deg + 4, 0);

      // 右手：四分柱式和弦律动
      const hits = beatsPerBar;
      for (let b = 0; b < hits; b++) {
        rightHandNotes.push(
          renderNoteXml({
            midi: rootTone,
            durationDivisions: 4,
            type: 'quarter',
            staff: 1,
            voice: 1,
            preferFlats,
          }),
          renderNoteXml({
            midi: thirdTone,
            durationDivisions: 4,
            type: 'quarter',
            staff: 1,
            voice: 1,
            isChord: true,
            preferFlats,
          }),
          renderNoteXml({
            midi: fifthTone,
            durationDivisions: 4,
            type: 'quarter',
            staff: 1,
            voice: 1,
            isChord: true,
            preferFlats,
          })
        );
      }

      // 左手：根音 + 五度交替节奏
      if (beatsPerBar === 4) {
        leftHandNotes.push(
          renderNoteXml({
            midi: scaleDegree(deg, -1),
            durationDivisions: 8,
            type: 'half',
            staff: 2,
            voice: 2,
            preferFlats,
          }),
          renderNoteXml({
            midi: scaleDegree(deg + 4, -1),
            durationDivisions: 8,
            type: 'half',
            staff: 2,
            voice: 2,
            preferFlats,
          })
        );
      } else {
        leftHandNotes.push(
          renderNoteXml({
            midi: scaleDegree(deg, -1),
            durationDivisions: 4,
            type: 'quarter',
            staff: 2,
            voice: 2,
            preferFlats,
          }),
          renderNoteXml({
            midi: scaleDegree(deg + 4, -1),
            durationDivisions: 4,
            type: 'quarter',
            staff: 2,
            voice: 2,
            preferFlats,
          }),
          renderNoteXml({
            midi: scaleDegree(deg + 2, -1),
            durationDivisions: 4,
            type: 'quarter',
            staff: 2,
            voice: 2,
            preferFlats,
          })
        );
      }
    }

    const attrBlock =
      m === 0
        ? `      <attributes>
        <divisions>${divisions}</divisions>
        <key>
          <fifths>${fifths}</fifths>
        </key>
        <time>
          <beats>${beatsPerBar}</beats>
          <beat-type>4</beat-type>
        </time>
        <staves>2</staves>
        <clef number="1">
          <sign>G</sign>
          <line>2</line>
        </clef>
        <clef number="2">
          <sign>F</sign>
          <line>4</line>
        </clef>
      </attributes>
      <direction placement="above">
        <direction-type>
          <metronome>
            <beat-unit>quarter</beat-unit>
            <per-minute>${bpm}</per-minute>
          </metronome>
        </direction-type>
        <sound tempo="${bpm}"/>
      </direction>\n`
        : '';

    const barlineBlock =
      m === totalMeasures - 1
        ? `      <barline location="right">
        <bar-style>light-heavy</bar-style>
      </barline>\n`
        : '';

    measureXmlBlocks.push(
      `    <measure number="${m + 1}">\n${attrBlock}${rightHandNotes.join('\n')}\n      <backup>\n        <duration>${measureTicks}</duration>\n      </backup>\n${leftHandNotes.join('\n')}\n${barlineBlock}    </measure>`
    );
  }

  const musicXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtd/partwise.dtd">
<score-partwise version="3.1">
  <work>
    <work-title>${escapeXml(params.title)}</work-title>
  </work>
  <identification>
    <creator type="composer">Orange Music Curriculum Generator</creator>
  </identification>
  <part-list>
    <score-part id="P1">
      <part-name>Piano</part-name>
    </score-part>
  </part-list>
  <part id="P1">
${measureXmlBlocks.join('\n')}
  </part>
</score-partwise>`;

  return {
    musicXml,
    title: params.title,
    category: params.category,
    targetBpm: bpm,
    totalMeasures,
  };
}

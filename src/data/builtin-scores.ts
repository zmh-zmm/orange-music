/**
 * 内置无版权公有领域标准 MusicXML 曲谱（Grand Staff 双手大谱表）
 * 1. 小星星主题入门（C大调，4/4拍，8小节）
 * 2. G大调小步舞曲片段（BWV Anh. 114，G大调，3/4拍，8小节）
 * 3. 致爱丽丝主题精选（WoO 59，a小调，3/8拍，8小节）
 */

export interface BuiltinScoreMeta {
  id: string;
  title: string;
  composer: string;
  difficulty: '入门' | '初级' | '中级';
  difficultyLevel: 1 | 2 | 3;
  tags: string[];
  description: string;
  musicXml: string;
}

function xmlWrap(
  title: string,
  composer: string,
  measuresXml: string
): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtd/partwise.dtd">
<score-partwise version="3.1">
  <work>
    <work-title>${title}</work-title>
  </work>
  <identification>
    <creator type="composer">${composer}</creator>
  </identification>
  <part-list>
    <score-part id="P1">
      <part-name>Piano</part-name>
    </score-part>
  </part-list>
  <part id="P1">
${measuresXml}
  </part>
</score-partwise>`;
}

function n(
  step: string,
  octave: number,
  dur: number,
  type: string,
  staff: 1 | 2,
  voice: number,
  alter = 0,
  opts?: { chord?: boolean; dot?: boolean }
): string {
  return `      <note>
${opts?.chord ? '        <chord/>\n' : ''}        <pitch>
          <step>${step}</step>
${alter !== 0 ? `          <alter>${alter}</alter>\n` : ''}          <octave>${octave}</octave>
        </pitch>
        <duration>${dur}</duration>
        <voice>${voice}</voice>
        <type>${type}</type>
${opts?.dot ? '        <dot/>\n' : ''}        <staff>${staff}</staff>
      </note>`;
}

function rest(dur: number, type: string, staff: 1 | 2, voice: number): string {
  return `      <note>
        <rest/>
        <duration>${dur}</duration>
        <voice>${voice}</voice>
        <type>${type}</type>
        <staff>${staff}</staff>
      </note>`;
}

function grandAttributes(
  divisions: number,
  fifths: number,
  beats: number,
  beatType: number,
  bpm: number
): string {
  return `      <attributes>
        <divisions>${divisions}</divisions>
        <key><fifths>${fifths}</fifths></key>
        <time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="above">
        <direction-type>
          <metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome>
        </direction-type>
        <sound tempo="${bpm}"/>
      </direction>`;
}

// 1. 《小星星》主题入门（C大调，4/4，divisions=2，每小节 8 ticks，8 小节）
const twinkleMeasures = [
  // M1: C4 C4 G4 G4 | LH: C3(h) E3(h)
  `    <measure number="1">
${grandAttributes(2, 0, 4, 4, 88)}
${n('C', 4, 2, 'quarter', 1, 1)}
${n('C', 4, 2, 'quarter', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
      <backup><duration>8</duration></backup>
${n('C', 3, 4, 'half', 2, 2)}
${n('E', 3, 4, 'half', 2, 2)}
    </measure>`,
  // M2: A4 A4 G4(h) | LH: F3(h) E3(h)
  `    <measure number="2">
${n('A', 4, 2, 'quarter', 1, 1)}
${n('A', 4, 2, 'quarter', 1, 1)}
${n('G', 4, 4, 'half', 1, 1)}
      <backup><duration>8</duration></backup>
${n('F', 3, 4, 'half', 2, 2)}
${n('E', 3, 4, 'half', 2, 2)}
    </measure>`,
  // M3: F4 F4 E4 E4 | LH: D3(h) C3(h)
  `    <measure number="3">
${n('F', 4, 2, 'quarter', 1, 1)}
${n('F', 4, 2, 'quarter', 1, 1)}
${n('E', 4, 2, 'quarter', 1, 1)}
${n('E', 4, 2, 'quarter', 1, 1)}
      <backup><duration>8</duration></backup>
${n('D', 3, 4, 'half', 2, 2)}
${n('C', 3, 4, 'half', 2, 2)}
    </measure>`,
  // M4: D4 D4 C4(h) | LH: G2(h) C3(h)
  `    <measure number="4">
${n('D', 4, 2, 'quarter', 1, 1)}
${n('D', 4, 2, 'quarter', 1, 1)}
${n('C', 4, 4, 'half', 1, 1)}
      <backup><duration>8</duration></backup>
${n('G', 2, 4, 'half', 2, 2)}
${n('C', 3, 4, 'half', 2, 2)}
    </measure>`,
  // M5: G4 G4 F4 F4 | LH: E3(h) D3(h)
  `    <measure number="5">
${n('G', 4, 2, 'quarter', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
${n('F', 4, 2, 'quarter', 1, 1)}
${n('F', 4, 2, 'quarter', 1, 1)}
      <backup><duration>8</duration></backup>
${n('E', 3, 4, 'half', 2, 2)}
${n('D', 3, 4, 'half', 2, 2)}
    </measure>`,
  // M6: E4 E4 D4(h) | LH: C3(h) G2(h)
  `    <measure number="6">
${n('E', 4, 2, 'quarter', 1, 1)}
${n('E', 4, 2, 'quarter', 1, 1)}
${n('D', 4, 4, 'half', 1, 1)}
      <backup><duration>8</duration></backup>
${n('C', 3, 4, 'half', 2, 2)}
${n('G', 2, 4, 'half', 2, 2)}
    </measure>`,
  // M7: C4 C4 G4 G4 | LH: C3(h) E3(h)
  `    <measure number="7">
${n('C', 4, 2, 'quarter', 1, 1)}
${n('C', 4, 2, 'quarter', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
      <backup><duration>8</duration></backup>
${n('C', 3, 4, 'half', 2, 2)}
${n('E', 3, 4, 'half', 2, 2)}
    </measure>`,
  // M8: A4 A4 G4(h) | LH: F3(h) C3(h) -> 收尾回到主音 C4 改为 F4 E4 D4 C4? 经典前8小节结束句：D4 D4 C4(h)
  `    <measure number="8">
${n('D', 4, 2, 'quarter', 1, 1)}
${n('D', 4, 2, 'quarter', 1, 1)}
${n('C', 4, 4, 'half', 1, 1)}
      <backup><duration>8</duration></backup>
${n('G', 2, 4, 'half', 2, 2)}
${n('C', 3, 4, 'half', 2, 2)}
      <barline location="right"><bar-style>light-heavy</bar-style></barline>
    </measure>`,
].join('\n');

// 2. 《G大调小步舞曲》片段（Christian Petzold / BWV Anh. 114，3/4拍，divisions=2，每小节 6 ticks）
const minuetMeasures = [
  // M1: D5(q) G4(8) A4(8) B4(8) C5(8) | LH: G3(h) B3(q)
  `    <measure number="1">
${grandAttributes(2, 1, 3, 4, 96)}
${n('D', 5, 2, 'quarter', 1, 1)}
${n('G', 4, 1, 'eighth', 1, 1)}
${n('A', 4, 1, 'eighth', 1, 1)}
${n('B', 4, 1, 'eighth', 1, 1)}
${n('C', 5, 1, 'eighth', 1, 1)}
      <backup><duration>6</duration></backup>
${n('G', 3, 4, 'half', 2, 2)}
${n('B', 3, 2, 'quarter', 2, 2)}
    </measure>`,
  // M2: D5(q) G4(q) G4(q) | LH: G3(h.)
  `    <measure number="2">
${n('D', 5, 2, 'quarter', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
      <backup><duration>6</duration></backup>
${n('G', 3, 6, 'half', 2, 2, 0, { dot: true })}
    </measure>`,
  // M3: E5(q) C5(8) D5(8) E5(8) F#5(8) | LH: C4(h.)
  `    <measure number="3">
${n('E', 5, 2, 'quarter', 1, 1)}
${n('C', 5, 1, 'eighth', 1, 1)}
${n('D', 5, 1, 'eighth', 1, 1)}
${n('E', 5, 1, 'eighth', 1, 1)}
${n('F', 5, 1, 'eighth', 1, 1, 1)}
      <backup><duration>6</duration></backup>
${n('C', 4, 6, 'half', 2, 2, 0, { dot: true })}
    </measure>`,
  // M4: G5(q) G4(q) G4(q) | LH: B3(h.)
  `    <measure number="4">
${n('G', 5, 2, 'quarter', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
      <backup><duration>6</duration></backup>
${n('B', 3, 6, 'half', 2, 2, 0, { dot: true })}
    </measure>`,
  // M5: C5(q) D5(8) C5(8) B4(8) A4(8) | LH: A3(h.)
  `    <measure number="5">
${n('C', 5, 2, 'quarter', 1, 1)}
${n('D', 5, 1, 'eighth', 1, 1)}
${n('C', 5, 1, 'eighth', 1, 1)}
${n('B', 4, 1, 'eighth', 1, 1)}
${n('A', 4, 1, 'eighth', 1, 1)}
      <backup><duration>6</duration></backup>
${n('A', 3, 6, 'half', 2, 2, 0, { dot: true })}
    </measure>`,
  // M6: B4(q) C5(8) B4(8) A4(8) G4(8) | LH: G3(h.)
  `    <measure number="6">
${n('B', 4, 2, 'quarter', 1, 1)}
${n('C', 5, 1, 'eighth', 1, 1)}
${n('B', 4, 1, 'eighth', 1, 1)}
${n('A', 4, 1, 'eighth', 1, 1)}
${n('G', 4, 1, 'eighth', 1, 1)}
      <backup><duration>6</duration></backup>
${n('G', 3, 6, 'half', 2, 2, 0, { dot: true })}
    </measure>`,
  // M7: F#4(q) G4(8) A4(8) B4(8) G4(8) | LH: D3(h) F#3(q)
  `    <measure number="7">
${n('F', 4, 2, 'quarter', 1, 1, 1)}
${n('G', 4, 1, 'eighth', 1, 1)}
${n('A', 4, 1, 'eighth', 1, 1)}
${n('B', 4, 1, 'eighth', 1, 1)}
${n('G', 4, 1, 'eighth', 1, 1)}
      <backup><duration>6</duration></backup>
${n('D', 3, 4, 'half', 2, 2)}
${n('F', 3, 2, 'quarter', 2, 2, 1)}
    </measure>`,
  // M8: A4(h.) | LH: D3(h) G3(q) -> 改为经典收束 A4(h) G4(q) | D3(h) G2(q)
  `    <measure number="8">
${n('A', 4, 4, 'half', 1, 1)}
${n('G', 4, 2, 'quarter', 1, 1)}
      <backup><duration>6</duration></backup>
${n('D', 3, 4, 'half', 2, 2)}
${n('G', 2, 2, 'quarter', 2, 2)}
      <barline location="right"><bar-style>light-heavy</bar-style></barline>
    </measure>`,
].join('\n');

// 3. 《致爱丽丝》主题精选（Beethoven WoO 59，a小调，3/8拍，divisions=4 -> quarter=4, eighth=2, 16th=1，每小节 6 ticks）
const eliseMeasures = [
  // M1: quarter rest(4) + E5(1) D#5(1) | LH: quarter rest(4) + eighth rest(2)
  `    <measure number="1">
${grandAttributes(4, 0, 3, 8, 100)}
${rest(4, 'quarter', 1, 1)}
${n('E', 5, 1, '16th', 1, 1)}
${n('D', 5, 1, '16th', 1, 1, 1)}
      <backup><duration>6</duration></backup>
${rest(4, 'quarter', 2, 2)}
${rest(2, 'eighth', 2, 2)}
    </measure>`,
  // M2: E5 D#5 E5 B4 D5 C5 (6 x 16th) | LH: rest(6)
  `    <measure number="2">
${n('E', 5, 1, '16th', 1, 1)}
${n('D', 5, 1, '16th', 1, 1, 1)}
${n('E', 5, 1, '16th', 1, 1)}
${n('B', 4, 1, '16th', 1, 1)}
${n('D', 5, 1, '16th', 1, 1)}
${n('C', 5, 1, '16th', 1, 1)}
      <backup><duration>6</duration></backup>
${rest(4, 'quarter', 2, 2)}
${rest(2, 'eighth', 2, 2)}
    </measure>`,
  // M3: A4(8=2) + rest(16th=1) + C4(1) E4(1) A4(1) | LH: A2(1) E3(1) A3(1) + rest(3)
  `    <measure number="3">
${n('A', 4, 2, 'eighth', 1, 1)}
${rest(1, '16th', 1, 1)}
${n('C', 4, 1, '16th', 1, 1)}
${n('E', 4, 1, '16th', 1, 1)}
${n('A', 4, 1, '16th', 1, 1)}
      <backup><duration>6</duration></backup>
${n('A', 2, 1, '16th', 2, 2)}
${n('E', 3, 1, '16th', 2, 2)}
${n('A', 3, 1, '16th', 2, 2)}
${rest(1, '16th', 2, 2)}
${rest(2, 'eighth', 2, 2)}
    </measure>`,
  // M4: B4(2) + rest(1) + E4(1) G#4(1) B4(1) | LH: E2(1) E3(1) G#3(1) + rest(3)
  `    <measure number="4">
${n('B', 4, 2, 'eighth', 1, 1)}
${rest(1, '16th', 1, 1)}
${n('E', 4, 1, '16th', 1, 1)}
${n('G', 4, 1, '16th', 1, 1, 1)}
${n('B', 4, 1, '16th', 1, 1)}
      <backup><duration>6</duration></backup>
${n('E', 2, 1, '16th', 2, 2)}
${n('E', 3, 1, '16th', 2, 2)}
${n('G', 3, 1, '16th', 2, 2, 1)}
${rest(1, '16th', 2, 2)}
${rest(2, 'eighth', 2, 2)}
    </measure>`,
  // M5: C5(2) + rest(1) + E4(1) E5(1) D#5(1) | LH: A2(1) E3(1) A3(1) + rest(3)
  `    <measure number="5">
${n('C', 5, 2, 'eighth', 1, 1)}
${rest(1, '16th', 1, 1)}
${n('E', 4, 1, '16th', 1, 1)}
${n('E', 5, 1, '16th', 1, 1)}
${n('D', 5, 1, '16th', 1, 1, 1)}
      <backup><duration>6</duration></backup>
${n('A', 2, 1, '16th', 2, 2)}
${n('E', 3, 1, '16th', 2, 2)}
${n('A', 3, 1, '16th', 2, 2)}
${rest(1, '16th', 2, 2)}
${rest(2, 'eighth', 2, 2)}
    </measure>`,
  // M6: E5 D#5 E5 B4 D5 C5 | LH: rest(6)
  `    <measure number="6">
${n('E', 5, 1, '16th', 1, 1)}
${n('D', 5, 1, '16th', 1, 1, 1)}
${n('E', 5, 1, '16th', 1, 1)}
${n('B', 4, 1, '16th', 1, 1)}
${n('D', 5, 1, '16th', 1, 1)}
${n('C', 5, 1, '16th', 1, 1)}
      <backup><duration>6</duration></backup>
${rest(4, 'quarter', 2, 2)}
${rest(2, 'eighth', 2, 2)}
    </measure>`,
  // M7: A4(2) + rest(1) + C4(1) E4(1) A4(1) | LH: A2(1) E3(1) A3(1) + rest(3)
  `    <measure number="7">
${n('A', 4, 2, 'eighth', 1, 1)}
${rest(1, '16th', 1, 1)}
${n('C', 4, 1, '16th', 1, 1)}
${n('E', 4, 1, '16th', 1, 1)}
${n('A', 4, 1, '16th', 1, 1)}
      <backup><duration>6</duration></backup>
${n('A', 2, 1, '16th', 2, 2)}
${n('E', 3, 1, '16th', 2, 2)}
${n('A', 3, 1, '16th', 2, 2)}
${rest(1, '16th', 2, 2)}
${rest(2, 'eighth', 2, 2)}
    </measure>`,
  // M8: B4(2) + rest(1) + E4(1) C5(1) B4(1) -> 收尾改为 C5(1) B4(1) A4(4) 结束
  `    <measure number="8">
${n('B', 4, 1, '16th', 1, 1)}
${n('C', 5, 1, '16th', 1, 1)}
${n('B', 4, 1, '16th', 1, 1)}
${n('A', 4, 3, 'eighth', 1, 1, 0, { dot: true })}
      <backup><duration>6</duration></backup>
${n('E', 2, 1, '16th', 2, 2)}
${n('G', 3, 1, '16th', 2, 2, 1)}
${n('E', 3, 1, '16th', 2, 2)}
${n('A', 2, 3, 'eighth', 2, 2, 0, { dot: true })}
      <barline location="right"><bar-style>light-heavy</bar-style></barline>
    </measure>`,
].join('\n');

export const BUILTIN_SCORES: BuiltinScoreMeta[] = [
  {
    id: 'builtin-twinkle',
    title: '小星星变奏入门（C大调）',
    composer: 'W. A. Mozart / 传统名曲（Public Domain）',
    difficulty: '入门',
    difficultyLevel: 1,
    tags: ['双手配合', 'C大调', '四分音符'],
    description: '经典的四四拍双手分句练习，左手保持二分音符稳固和声，右手建立稳定指法触键感。',
    musicXml: xmlWrap(
      '小星星变奏入门（C大调）',
      'Public Domain',
      twinkleMeasures
    ),
  },
  {
    id: 'builtin-minuet',
    title: 'G大调小步舞曲（片段）',
    composer: 'Christian Petzold / J.S. Bach Notebook',
    difficulty: '初级',
    difficultyLevel: 2,
    tags: ['3/4拍', '巴洛克复调', 'G大调'],
    description: '三拍子强弱律动与左右手独立声部对话经典曲目，训练优雅清晰的句法呼吸。',
    musicXml: xmlWrap(
      'G大调小步舞曲（片段）',
      'Christian Petzold (Public Domain)',
      minuetMeasures
    ),
  },
  {
    id: 'builtin-elise',
    title: '致爱丽丝（主题精选）',
    composer: 'Ludwig van Beethoven（WoO 59）',
    difficulty: '中级',
    difficultyLevel: 3,
    tags: ['3/8拍', '十六分音符', '左右手交替'],
    description: '贝多芬标志性的轻盈三八拍交替琶音，重点训练左右手流畅衔接与弱指颗粒感。',
    musicXml: xmlWrap(
      '致爱丽丝（主题精选）',
      'Ludwig van Beethoven (Public Domain)',
      eliseMeasures
    ),
  },
];

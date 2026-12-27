import { generateExerciseMusicXml } from '../engine/generator/exercise-generator';
import { BUILTIN_SCORES } from './builtin-scores';

export interface CurriculumStageItem {
  id: string;
  levelNumber: number;
  stageGroup: '筑基 · 触键与音区' | '进阶 · 音阶与琶音' | '实战 · 律动与名曲';
  title: string;
  titleEn?: string;
  subtitle: string;
  subtitleEn: string;
  focusSkill: string;
  focusSkillEn: string;
  targetBpm: number;
  estimatedMinutes: number;
  unlockRequirement?: {
    prevItemId: string;
    minStars: number;
  };
  musicXml: string;
}

const lv1 = generateExerciseMusicXml({
  title: 'Lv.1 C大调五指位独立训练',
  category: 'five-finger',
  rootMidi: 60,
  fifths: 0,
  bpm: 76,
  measures: 4,
  beatsPerBar: 4,
});

const lv2 = generateExerciseMusicXml({
  title: 'Lv.2 G大调五指镜像协调',
  category: 'five-finger',
  rootMidi: 67,
  fifths: 1,
  bpm: 80,
  measures: 4,
  beatsPerBar: 4,
});

const lv4 = generateExerciseMusicXml({
  title: 'Lv.4 C大调音阶穿指与跑动',
  category: 'scale',
  rootMidi: 60,
  fifths: 0,
  bpm: 84,
  measures: 4,
  beatsPerBar: 4,
});

const lv5 = generateExerciseMusicXml({
  title: 'Lv.5 三和弦分解琶音流畅度',
  category: 'arpeggio',
  rootMidi: 60,
  fifths: 0,
  bpm: 84,
  measures: 4,
  beatsPerBar: 4,
});

const lv7 = generateExerciseMusicXml({
  title: 'Lv.7 流行柱式和弦律动（I-vi-IV-V）',
  category: 'chord-rhythm',
  rootMidi: 60,
  fifths: 0,
  bpm: 88,
  measures: 4,
  beatsPerBar: 4,
});

const lv8 = generateExerciseMusicXml({
  title: 'Lv.8 F大调 3/4 拍抒情分解琶音',
  category: 'arpeggio',
  rootMidi: 65,
  fifths: -1,
  bpm: 78,
  measures: 4,
  beatsPerBar: 3,
});

const twinkle = BUILTIN_SCORES.find((s) => s.id === 'builtin-twinkle')!;
const minuet = BUILTIN_SCORES.find((s) => s.id === 'builtin-minuet')!;
const elise = BUILTIN_SCORES.find((s) => s.id === 'builtin-elise')!;

export const GRADED_CURRICULUM: CurriculumStageItem[] = [
  {
    id: 'stage-1-five-finger',
    levelNumber: 1,
    stageGroup: '筑基 · 触键与音区',
    title: lv1.title,
    titleEn: 'Lv.1 C Major 5-Finger Drill',
    subtitle: '五指原位独立控制，克服无名指与小指联动粘连',
    subtitleEn: 'Independent 5-finger control in C position to free the 4th and 5th fingers',
    focusSkill: '五指位 · 四分音符',
    focusSkillEn: '5-Finger C · Quarter Notes',
    targetBpm: lv1.targetBpm,
    estimatedMinutes: 5,
    musicXml: lv1.musicXml,
  },
  {
    id: 'stage-2-five-finger-g',
    levelNumber: 2,
    stageGroup: '筑基 · 触键与音区',
    title: lv2.title,
    titleEn: 'Lv.2 G Major Mirror 5-Finger',
    subtitle: '移调至 G大调，建立 F# 黑键定位意识与双手同步',
    subtitleEn: 'Transpose to G major to build F# black-key awareness and hand sync',
    focusSkill: '五指位 · G大调',
    focusSkillEn: '5-Finger G · Black-Key Shift',
    targetBpm: lv2.targetBpm,
    estimatedMinutes: 6,
    musicXml: lv2.musicXml,
  },
  {
    id: 'stage-3-twinkle',
    levelNumber: 3,
    stageGroup: '筑基 · 触键与音区',
    title: 'Lv.3 小星星变奏入门（C大调）',
    titleEn: 'Lv.3 Twinkle Variations (C Major)',
    subtitle: '完整应用五指位置完成第一首经典双手乐曲',
    subtitleEn: 'Apply 5-finger positions to perform your first complete two-hand piece',
    focusSkill: '双手分句 · 4/4拍',
    focusSkillEn: 'Two-Hand Phrasing · 4/4',
    targetBpm: 88,
    estimatedMinutes: 8,
    musicXml: twinkle.musicXml,
  },
  {
    id: 'stage-4-scale',
    levelNumber: 4,
    stageGroup: '进阶 · 音阶与琶音',
    title: lv4.title,
    titleEn: 'Lv.4 C Major Scale Thumb Pass',
    subtitle: '八分音符上下行音阶训练大拇指穿指与手臂横向转移',
    subtitleEn: 'Eighth-note ascending and descending scales for smooth thumb-under shifts',
    focusSkill: '音阶 · 八分音符',
    focusSkillEn: 'Scales · Eighth Notes',
    targetBpm: lv4.targetBpm,
    estimatedMinutes: 7,
    musicXml: lv4.musicXml,
  },
  {
    id: 'stage-5-arpeggio',
    levelNumber: 5,
    stageGroup: '进阶 · 音阶与琶音',
    title: lv5.title,
    titleEn: 'Lv.5 Triad Broken Arpeggio',
    subtitle: 'I-IV-V-I 级三和弦扩展手位，建立宽音域手腕放松感',
    subtitleEn: 'I-IV-V-I broken triads across extended spans with relaxed wrist rotation',
    focusSkill: '分解琶音 · 和声进行',
    focusSkillEn: 'Broken Arpeggios · Harmony',
    targetBpm: lv5.targetBpm,
    estimatedMinutes: 8,
    musicXml: lv5.musicXml,
  },
  {
    id: 'stage-6-minuet',
    levelNumber: 6,
    stageGroup: '进阶 · 音阶与琶音',
    title: 'Lv.6 G大调小步舞曲（片段）',
    titleEn: 'Lv.6 Minuet in G Major (Excerpt)',
    subtitle: '挑战巴洛克三拍子优雅律动与左右手独立声部配合',
    subtitleEn: 'Baroque triple-meter elegance with independent contrapuntal lines',
    focusSkill: '复调声部 · 3/4拍',
    focusSkillEn: 'Baroque Polyphony · 3/4',
    targetBpm: 96,
    estimatedMinutes: 10,
    musicXml: minuet.musicXml,
  },
  {
    id: 'stage-7-chord-rhythm',
    levelNumber: 7,
    stageGroup: '实战 · 律动与名曲',
    title: lv7.title,
    titleEn: 'Lv.7 Pop Block Chord Groove (I-vi-IV-V)',
    subtitle: '掌握流行弹唱与现代钢琴最常用的柱式和弦重心控制',
    subtitleEn: 'Balance chord voicings and pulse control for modern accompaniment grooves',
    focusSkill: '和弦律动 · 伴奏织体',
    focusSkillEn: 'Block Chords · Accompaniment',
    targetBpm: lv7.targetBpm,
    estimatedMinutes: 8,
    musicXml: lv7.musicXml,
  },
  {
    id: 'stage-8-f-arpeggio',
    levelNumber: 8,
    stageGroup: '实战 · 律动与名曲',
    title: lv8.title,
    titleEn: 'Lv.8 F Major 3/4 Lyric Arpeggio',
    subtitle: '适应降 B调号与三拍子摇曳呼吸感，打造温润音色',
    subtitleEn: 'Adapt to Bb key signature and lyrical 3/4 breathing for warm tone',
    focusSkill: '降号调 · 3/4琶音',
    focusSkillEn: 'Flat Key (F) · 3/4 Arpeggio',
    targetBpm: lv8.targetBpm,
    estimatedMinutes: 8,
    musicXml: lv8.musicXml,
  },
  {
    id: 'stage-9-elise',
    levelNumber: 9,
    stageGroup: '实战 · 律动与名曲',
    title: 'Lv.9 致爱丽丝（主题精选）',
    titleEn: 'Lv.9 Für Elise (Main Theme)',
    subtitle: '3/8 拍双手交替十六分音符，检验独立与颗粒均匀度',
    subtitleEn: '3/8 alternating 16th-note patterns testing finger evenness and handoffs',
    focusSkill: '3/8拍 · 双手交替',
    focusSkillEn: '3/8 Meter · Hand Alternation',
    targetBpm: 100,
    estimatedMinutes: 12,
    musicXml: elise.musicXml,
  },
];

/** @deprecated 请优先使用全年龄通用名 GRADED_CURRICULUM */
export const ADULT_CURRICULUM = GRADED_CURRICULUM;

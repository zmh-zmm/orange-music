import { describe, expect, it } from 'vitest';
import {
  generateExerciseMusicXml,
  type ExerciseCategory,
} from '../src/engine/generator/exercise-generator';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';

describe('全年龄阶梯关卡 MusicXML 程序化生成器 (exercise-generator.ts)', () => {
  const categories: ExerciseCategory[] = [
    'five-finger',
    'scale',
    'arpeggio',
    'chord-rhythm',
  ];

  it.each(categories)(
    '能够生成格式合法且可被 MusicXML 解析器解析的 %s 大谱表练习曲',
    (category) => {
      const result = generateExerciseMusicXml({
        title: `Test ${category}`,
        category,
        rootMidi: 60,
        fifths: 0,
        bpm: 88,
        measures: 4,
        beatsPerBar: 4,
      });

      // 1. 验证 XML 格式无语法错误
      const doc = new DOMParser().parseFromString(result.musicXml, 'application/xml');
      expect(doc.querySelector('parsererror')).toBeNull();
      expect(doc.querySelector('score-partwise')).not.toBeNull();
      expect(doc.querySelectorAll('measure')).toHaveLength(4);

      // 2. 验证每个小节左右手时值严格等于 16 divisions (4/4 拍 * divisions=4)
      const measures = Array.from(doc.querySelectorAll('measure'));
      for (const m of measures) {
        const backupDur = Number(m.querySelector('backup > duration')?.textContent || '0');
        expect(backupDur).toBe(16);
      }

      // 3. 验证通过核心解析器解析为双手 ParsedScore
      const parsed = parseMusicXml(result.musicXml, { id: `test-${category}` });
      expect(parsed.title).toBe(`Test ${category}`);
      expect(parsed.targetBpm).toBe(88);
      expect(parsed.totalMeasures).toBe(4);
      expect(parsed.notes.length).toBeGreaterThan(8);
      expect(parsed.steps.length).toBeGreaterThan(4);
      expect(parsed.notes.some((n) => n.hand === 'right')).toBe(true);
      expect(parsed.notes.some((n) => n.hand === 'left')).toBe(true);
    }
  );

  it('支持 3/4 拍与带升降号调号（如 F 大调 / G 大调）', () => {
    const fMajor = generateExerciseMusicXml({
      title: 'F Major 3/4 Arpeggio',
      category: 'arpeggio',
      rootMidi: 65,
      fifths: -1,
      bpm: 72,
      measures: 4,
      beatsPerBar: 3,
    });

    const parsed = parseMusicXml(fMajor.musicXml);
    expect(parsed.timeSignature).toEqual({ beats: 3, beatType: 4 });
    expect(parsed.keySignatureFifths).toBe(-1);
    expect(parsed.targetBpm).toBe(72);
    expect(parsed.notes[0].midi).toBeGreaterThanOrEqual(41);
  });
});

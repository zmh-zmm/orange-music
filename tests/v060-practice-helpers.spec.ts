import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it } from 'vitest';
import { BUILTIN_SCORES } from '../src/data/builtin-scores';
import { buildJianpuScore } from '../src/engine/score/jianpu-converter';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { ScoreFollower } from '../src/engine/score/score-follower';
import {
  clampTransposeSemitones,
  transposeKeyFifths,
  transposeParsedScore,
} from '../src/engine/score/transpose';
import { useLibraryStore } from '../src/stores/library';
import { useSessionStore } from '../src/stores/session';

const PROJECT_ROOT = resolve(__dirname, '..');

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(PROJECT_ROOT, relPath), 'utf8');
}

describe('v0.6.0 练琴台 4 项实用微功能单测（移调 / 2 秒提示 / 黑键标注 / 虚拟键盘显隐）', () => {
  const twinkle = parseMusicXml(BUILTIN_SCORES[0].musicXml, { id: 'twinkle' });

  it('1. 移调算法 clampTransposeSemitones 与 transposeKeyFifths 边界与调号映射准确', () => {
    expect(clampTransposeSemitones(-15)).toBe(-12);
    expect(clampTransposeSemitones(18)).toBe(12);
    expect(clampTransposeSemitones(2.4)).toBe(2);
    expect(clampTransposeSemitones(Number.NaN)).toBe(0);

    // C 大调移调测试
    expect(transposeKeyFifths(0, 2)).toBe(2); // D 大调
    expect(transposeKeyFifths(0, 5)).toBe(-1); // F 大调
    expect(transposeKeyFifths(0, -2)).toBe(-2); // Bb 大调
    expect(transposeKeyFifths(2, -2)).toBe(0); // D -> C 大调
  });

  it('2. transposeParsedScore 保持原谱不可变、0 半音零拷贝、±12 同步平移 notes/steps 且保留 note.id', () => {
    expect(transposeParsedScore(twinkle, 0)).toBe(twinkle);

    const origFirstMidi = twinkle.notes[0].midi;
    const origFirstId = twinkle.notes[0].id;
    const shifted = transposeParsedScore(twinkle, 2);

    expect(shifted).not.toBe(twinkle);
    expect(twinkle.notes[0].midi).toBe(origFirstMidi);
    expect(shifted.keySignatureFifths).toBe(2);
    expect(shifted.notes[0].midi).toBe(origFirstMidi + 2);
    expect(shifted.notes[0].id).toBe(origFirstId);
    expect(shifted.steps[0].notes[0].midi).toBe(twinkle.steps[0].notes[0].midi + 2);
    expect(shifted.steps[0].notes[0].id).toBe(twinkle.steps[0].notes[0].id);

    // 极限音域 [21, 108] 钳制不越界
    const clampedDown = transposeParsedScore(twinkle, -100);
    expect(clampedDown.notes.every((n) => n.midi >= 21 && n.midi <= 108)).toBe(true);
    const clampedUp = transposeParsedScore(twinkle, 100);
    expect(clampedUp.notes.every((n) => n.midi >= 21 && n.midi <= 108)).toBe(true);
  });

  it('3. 移调与双手简谱转换及 ScoreFollower 判定全链路联动', () => {
    const shifted = transposeParsedScore(twinkle, 2);
    const jianpuFixed = buildJianpuScore(shifted, 'fixed');
    const jianpuMovable = buildJianpuScore(shifted, 'movable');

    // 小星星 C4 移调 +2 -> D4，在固定调中度数为 2，在首调中调号变为 1=D
    expect(jianpuFixed.keyLabel).toBe('1=C');
    expect(jianpuMovable.keyLabel).toBe('1=D');
    expect(jianpuFixed.measures[0].columns[0].rightNotes[0].pitch.degree).toBe(2);

    // ScoreFollower：移调 +2 后，按新音高判对、按旧音高判错
    const follower = new ScoreFollower({
      steps: shifted.steps,
      mode: 'practice',
      practiceAdvanceMode: 'wait',
      handFilter: 'right',
    });
    const expectedMidi = follower.getSnapshot().expectedNextNotes[0].midi;
    expect(expectedMidi).toBe(twinkle.steps[0].notes.find((n) => n.hand === 'right')!.midi + 2);

    const wrongOrigSnap = follower.handleNoteEvent({
      type: 'noteOn',
      midi: expectedMidi - 2,
      velocity: 80,
      timestampMs: 100,
      source: 'keyboard',
    });
    expect(wrongOrigSnap.lastFeedback?.judgment).toBe('wrong');
    expect(wrongOrigSnap.currentStepIndex).toBe(0);

    const correctShiftedSnap = follower.handleNoteEvent({
      type: 'noteOn',
      midi: expectedMidi,
      velocity: 88,
      timestampMs: 200,
      source: 'keyboard',
    });
    expect(correctShiftedSnap.lastFeedback?.judgment).toBe('correct');
    expect(correctShiftedSnap.currentStepIndex).toBe(1);
  });

  it('4. sessionStore 在测评模式下强制锁回原调 (effectiveTransposeSemitones === 0)，切回练习模式恢复', () => {
    setActivePinia(createPinia());
    const libraryStore = useLibraryStore();
    libraryStore.customScores.push();
    const sessionStore = useSessionStore();

    // 练习模式调至 +3
    sessionStore.setMode('practice');
    sessionStore.setTransposeSemitones(3);
    expect(sessionStore.transposeSemitones).toBe(3);
    expect(sessionStore.effectiveTransposeSemitones).toBe(3);

    // 切到测评模式：移调强制锁回 0，且不可在测评下修改
    sessionStore.setMode('assessment');
    expect(sessionStore.effectiveTransposeSemitones).toBe(0);
    sessionStore.setTransposeSemitones(5);
    expect(sessionStore.effectiveTransposeSemitones).toBe(0);

    // 切回练习模式：自动恢复 +3
    sessionStore.setMode('practice');
    expect(sessionStore.effectiveTransposeSemitones).toBe(3);
  });

  it('5. 视图与组件已完整接入 4 项实用微功能，补齐双语词条且严禁实时快/慢微标', () => {
    const scoreViewer = readProjectFile('src/components/ScoreViewer.vue');
    const jianpuViewer = readProjectFile('src/components/JianpuScoreViewer.vue');
    const pianoKeyboard = readProjectFile('src/components/PianoKeyboard.vue');
    const practiceView = readProjectFile('src/views/PracticeView.vue');
    const instrumentView = readProjectFile('src/views/InstrumentView.vue');
    const uiStore = readProjectFile('src/stores/ui.ts');
    const zhCn = readProjectFile('src/i18n/zh-CN.ts');
    const enUs = readProjectFile('src/i18n/en-US.ts');

    // 五线谱 OSMD 原生移调 + 谱眉徽章
    expect(scoreViewer).toContain('TransposeCalculator');
    expect(scoreViewer).toContain('osmd.Sheet.Transpose');
    expect(scoreViewer).toContain('TransposedPitch');
    expect(scoreViewer).toContain('score-transpose-badge');
    expect(scoreViewer).toContain('score-idle-hint-pill');
    expect(jianpuViewer).toContain('score-transpose-badge');
    expect(jianpuViewer).toContain('score-idle-hint-pill');

    // 键盘标注、脉冲、折叠按钮与恢复条
    expect(uiStore).toContain('idleHintEnabled');
    expect(uiStore).toContain('showBlackKeyLabels');
    expect(uiStore).toContain('hideVirtualKeyboard');
    expect(pianoKeyboard).toContain('key-idle-pulse-rh');
    expect(pianoKeyboard).toContain('showBlackKeyLabels');
    expect(pianoKeyboard).toContain('hide-virtual-keyboard-btn');
    expect(practiceView).toContain('2000');
    expect(practiceView).toContain('restore-virtual-keyboard-bar');
    expect(practiceView).toContain('transpose-plus-btn');
    expect(instrumentView).toContain(':show-black-key-labels="uiStore.showBlackKeyLabels"');

    // 双语词条完备
    expect(zhCn).toContain('乐谱移调（半音）');
    expect(enUs).toContain('Score Transpose (Semitones)');
    expect(zhCn).toContain('隐藏键盘');
    expect(enUs).toContain('Hide');

    // 明确不做红线：严禁加入实时偏快/偏慢动态微标
    expect(practiceView).not.toContain('偏快');
    expect(practiceView).not.toContain('偏慢');
    expect(scoreViewer).not.toContain('偏快');
    expect(scoreViewer).not.toContain('偏慢');
  });
});

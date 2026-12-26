import { describe, expect, it } from 'vitest';
import { BUILTIN_SCORES } from '../src/data/builtin-scores';
import { GRADED_CURRICULUM } from '../src/data/curriculum';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { ScoreFollower } from '../src/engine/score/score-follower';
import { PianoInputBus } from '../src/engine/midi/input-bus';

describe('内置曲谱与阶梯闯关乐谱解析校验', () => {
  it.each(BUILTIN_SCORES.map((s) => [s.id, s]))(
    '内置曲谱 %s 能够无错解析且包含左右手双声部',
    (id, score) => {
      const parsed = parseMusicXml(score.musicXml, { id });
      expect(parsed.totalMeasures).toBe(8);
      expect(parsed.notes.length).toBeGreaterThan(16);
      expect(parsed.notes.some((n) => n.hand === 'right')).toBe(true);
      expect(parsed.notes.some((n) => n.hand === 'left')).toBe(true);
    }
  );

  it.each(GRADED_CURRICULUM.map((c) => [c.id, c]))(
    '阶梯闯关关卡 %s 能够无错解析',
    (id, stage) => {
      const parsed = parseMusicXml(stage.musicXml, { id });
      expect(parsed.totalMeasures).toBeGreaterThanOrEqual(4);
      expect(parsed.steps.length).toBeGreaterThan(4);
    }
  );
});

describe('ScoreFollower 练习与测评模式核心状态机', () => {
  const twinkle = parseMusicXml(BUILTIN_SCORES[0].musicXml, { id: 'twinkle' });

  it('练习模式提供待弹提示，弹错等待不推进，弹对推进', () => {
    const follower = new ScoreFollower({
      steps: twinkle.steps,
      mode: 'practice',
      practiceAdvanceMode: 'wait',
      handFilter: 'right',
    });

    const snap0 = follower.getSnapshot();
    expect(snap0.expectedNextNotes.length).toBeGreaterThan(0);
    const firstExpectedMidi = snap0.expectedNextNotes[0].midi;

    // 弹错音不推进
    const snapWrong = follower.handleNoteEvent({
      type: 'noteOn',
      midi: firstExpectedMidi + 1,
      velocity: 80,
      timestampMs: 100,
      source: 'keyboard',
    });
    expect(snapWrong.currentStepIndex).toBe(0);
    expect(snapWrong.lastFeedback?.judgment).toBe('wrong');

    // 弹对音推进到第 1 步
    const snapCorrect = follower.handleNoteEvent({
      type: 'noteOn',
      midi: firstExpectedMidi,
      velocity: 85,
      timestampMs: 250,
      source: 'keyboard',
    });
    expect(snapCorrect.currentStepIndex).toBe(1);
    expect(snapCorrect.lastFeedback?.judgment).toBe('correct');
  });

  it('测评模式绝不提前暴露 expectedNextNotes，且支持随速推进与漏音标灰', () => {
    const follower = new ScoreFollower({
      steps: twinkle.steps,
      mode: 'assessment',
      handFilter: 'both',
    });

    const initial = follower.getSnapshot();
    expect(initial.expectedNextNotes).toEqual([]);

    // 故意跳过第 0 步（C3+C4）和第 1 步（C4），直接弹第 2 步高音 G4 验证前瞻对齐与漏音标灰
    const step0 = twinkle.steps[0];
    const step1 = twinkle.steps[1];
    const step2 = twinkle.steps[2];
    const g4Note = step2.notes.find((n) => n.midi === 67)!;
    const snapAfterSkip = follower.handleNoteEvent({
      type: 'noteOn',
      midi: g4Note.midi,
      velocity: 85,
      timestampMs: 500,
      source: 'ble',
    });

    expect(snapAfterSkip.expectedNextNotes).toEqual([]);
    expect(snapAfterSkip.currentStepIndex).toBe(2);
    for (const n of [...step0.notes, ...step1.notes]) {
      expect(snapAfterSkip.noteJudgments[n.id]).toBe('missed');
    }
  });
});

describe('PianoInputBus 琴上免触控快捷键', () => {
  it('支持最低音域 A0/A#0/B0 快捷键并屏蔽音符漏入评测流', () => {
    const bus = new PianoInputBus();
    const shortcuts: string[] = [];
    const notes: number[] = [];

    bus.onShortcut((s) => shortcuts.push(s.action));
    bus.onNote((n) => notes.push(n.midi));

    bus.emitNoteEvent({ type: 'noteOn', midi: 21, velocity: 80, timestampMs: 100, source: 'usb' });
    bus.emitNoteEvent({ type: 'noteOn', midi: 22, velocity: 80, timestampMs: 200, source: 'usb' });
    bus.emitNoteEvent({ type: 'noteOn', midi: 23, velocity: 80, timestampMs: 300, source: 'usb' });
    bus.emitNoteEvent({ type: 'noteOn', midi: 60, velocity: 80, timestampMs: 400, source: 'usb' });

    expect(shortcuts).toEqual(['restart', 'pause', 'toggle-mode']);
    expect(notes).toEqual([60]);
  });

  it('支持 CC64 延音踏板双击触发重来', () => {
    const bus = new PianoInputBus();
    const triggers: string[] = [];
    bus.onShortcut((s) => triggers.push(`${s.action}:${s.trigger}`));

    bus.emitControlChange({ controller: 64, value: 127, timestampMs: 1000, source: 'ble' });
    bus.emitControlChange({ controller: 64, value: 0, timestampMs: 1120, source: 'ble' });
    bus.emitControlChange({ controller: 64, value: 127, timestampMs: 1260, source: 'ble' });

    expect(triggers).toEqual(['restart:pedal-double-tap']);
  });
});

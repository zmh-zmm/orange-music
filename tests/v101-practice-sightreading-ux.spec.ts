// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import PianoKeyboard from '../src/components/PianoKeyboard.vue';
import ScoreViewer from '../src/components/ScoreViewer.vue';
import { ScoreFollower } from '../src/engine/score/score-follower';
import { computeTwoSystemFitZoom } from '../src/engine/score/score-window';
import type { ScoreStep } from '../src/engine/types';
import { zhCNMessages } from '../src/i18n';
import { useSessionStore } from '../src/stores/session';
import { useUiStore } from '../src/stores/ui';

vi.mock('opensheetmusicdisplay', () => {
  class MockTransposeCalculator {
    transposeKey() {}
  }
  class MockOSMD {
    Zoom = 1;
    TransposeCalculator: unknown = null;
    EngravingRules: Record<string, number> = {};
    Sheet: Record<string, unknown> = {};
    GraphicSheet = { MusicPages: [] };
    cursor = {
      reset: vi.fn(),
      next: vi.fn(),
      show: vi.fn(),
      Iterator: { EndReached: true, currentTimeStamp: { RealValue: 0 } },
      GNotesUnderCursor: () => [],
      cursorElement: null,
    };
    setOptions = vi.fn();
    load = vi.fn(async () => {});
    updateGraphic = vi.fn();
    render = vi.fn();
    clear = vi.fn();
  }
  return {
    OpenSheetMusicDisplay: MockOSMD,
    TransposeCalculator: MockTransposeCalculator,
  };
});

function makeSteps(midis: number[]): ScoreStep[] {
  return midis.map((midi, idx) => ({
    stepIndex: idx,
    globalStepIndex: idx,
    measureIndex: Math.floor(idx / 4),
    measureNumber: Math.floor(idx / 4) + 1,
    beatStart: idx,
    notes: [
      {
        id: `n-${idx}`,
        midi,
        pitchName: `M${midi}`,
        hand: 'right',
        measureIndex: Math.floor(idx / 4),
        measureNumber: Math.floor(idx / 4) + 1,
        beatStart: idx,
        durationBeats: 1,
        startTimeSec: idx * 0.5,
        durationSec: 0.5,
        stepIndex: idx,
      },
    ],
  }));
}

describe('v1.0.1 Practice Sightreading UX Polish', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('A: 声光节拍器默认关闭，调用 setMetronomeEnabled(true) 后正常开启', () => {
    const sessionStore = useSessionStore();
    expect(sessionStore.metronomeEnabled).toBe(false);

    sessionStore.setMetronomeEnabled(true);
    expect(sessionStore.metronomeEnabled).toBe(true);

    sessionStore.setMetronomeEnabled(false);
    expect(sessionStore.metronomeEnabled).toBe(false);
  });

  it('B2: ScoreFollower 弹错标 wrong 后跳步或推进不被 missed 覆盖，练习等待纠错弹对后立即变绿', () => {
    // 1. 测评模式：第 0 步弹错标 red ('wrong')，随后跳步命中第 1 步触发 commitLookaheadRecovery -> 第 0 步必须保持 'wrong'
    const steps = makeSteps([60, 62, 64, 65]);
    const assessFollower = new ScoreFollower({
      steps,
      mode: 'assessment',
      handFilter: 'both',
    });

    assessFollower.handleNoteEvent({
      type: 'noteOn',
      midi: 70, // 错音
      velocity: 80,
      timestampMs: 100,
      source: 'keyboard',
    });
    expect(assessFollower.getSnapshot().noteJudgments['n-0']).toBe('wrong');

    // 跳步命中第 1 步（midi 62）
    assessFollower.handleNoteEvent({
      type: 'noteOn',
      midi: 62,
      velocity: 82,
      timestampMs: 320,
      source: 'keyboard',
    });
    expect(assessFollower.getSnapshot().noteJudgments['n-0']).toBe('wrong');
    expect(assessFollower.getSnapshot().noteJudgments['n-1']).toBe('correct');

    // 第 2 步弹错标 wrong，提前结束触发 finalizeRemainingAsMissed -> 第 2 步保持 wrong，未弹过的第 3 步标 missed
    assessFollower.handleNoteEvent({
      type: 'noteOn',
      midi: 71,
      velocity: 80,
      timestampMs: 520,
      source: 'keyboard',
    });
    expect(assessFollower.getSnapshot().noteJudgments['n-2']).toBe('wrong');
    assessFollower.finalizeRemainingAsMissed();
    expect(assessFollower.getSnapshot().noteJudgments['n-2']).toBe('wrong');
    expect(assessFollower.getSnapshot().noteJudgments['n-3']).toBe('missed');

    // 2. 练习等待模式：弹错立刻变红 ('wrong')，随即纠正弹对覆盖变绿 ('correct')
    const waitFollower = new ScoreFollower({
      steps,
      mode: 'practice',
      practiceAdvanceMode: 'wait',
      handFilter: 'both',
    });
    waitFollower.handleNoteEvent({
      type: 'noteOn',
      midi: 61, // 错音
      velocity: 80,
      timestampMs: 100,
      source: 'keyboard',
    });
    expect(waitFollower.getSnapshot().noteJudgments['n-0']).toBe('wrong');
    expect(waitFollower.getSnapshot().currentStepIndex).toBe(0);

    waitFollower.handleNoteEvent({
      type: 'noteOn',
      midi: 60, // 纠正弹对
      velocity: 84,
      timestampMs: 260,
      source: 'keyboard',
    });
    expect(waitFollower.getSnapshot().noteJudgments['n-0']).toBe('correct');
    expect(waitFollower.getSnapshot().currentStepIndex).toBe(1);

    // 3. 练习定速推进模式：弹错标 wrong 后超时推进 markRemainingAsMissed 仍保持 wrong
    const tempoFollower = new ScoreFollower({
      steps,
      mode: 'practice',
      practiceAdvanceMode: 'tempo',
      handFilter: 'both',
    });
    tempoFollower.handleNoteEvent({
      type: 'noteOn',
      midi: 73,
      velocity: 80,
      timestampMs: 100,
      source: 'keyboard',
    });
    expect(tempoFollower.getSnapshot().noteJudgments['n-0']).toBe('wrong');
    tempoFollower.advanceToBeat(1.0);
    expect(tempoFollower.getSnapshot().noteJudgments['n-0']).toBe('wrong');

    // 4. 练习等待模式：先真正弹错再两连击跳步 -> 仍保留红色 wrong 不被灰覆盖
    const waitSkipAfterWrong = new ScoreFollower({
      steps,
      mode: 'practice',
      practiceAdvanceMode: 'wait',
      handFilter: 'both',
    });
    waitSkipAfterWrong.handleNoteEvent({
      type: 'noteOn',
      midi: 75, // 真实错音
      velocity: 80,
      timestampMs: 100,
      source: 'keyboard',
    });
    waitSkipAfterWrong.handleNoteEvent({
      type: 'noteOn',
      midi: 62, // 跳到第 1 步
      velocity: 80,
      timestampMs: 220,
      source: 'keyboard',
    });
    waitSkipAfterWrong.handleNoteEvent({
      type: 'noteOn',
      midi: 64, // 连对第 2 步触发跳步恢复
      velocity: 80,
      timestampMs: 360,
      source: 'keyboard',
    });
    expect(waitSkipAfterWrong.getSnapshot().noteJudgments['n-0']).toBe('wrong');
    expect(waitSkipAfterWrong.getSnapshot().noteJudgments['n-1']).toBe('correct');
    expect(waitSkipAfterWrong.getSnapshot().noteJudgments['n-2']).toBe('correct');
  });

  it('C: computeTwoSystemFitZoom 在超出高度时精准回缩、容得下时不缩水，并严格遵守桌面/移动端下限', () => {
    // 容得下（twoSystemsHeightPx <= containerHeightPx - 16）-> 原样保留不缩水
    expect(
      computeTwoSystemFitZoom({
        currentZoom: 1.18,
        twoSystemsHeightPx: 360,
        containerHeightPx: 420,
        isMobile: false,
      })
    ).toBe(1.18);

    // 超出容器高度 -> 温和收敛：(400 - 16) / 560 * 0.96 * 1.2 ≈ 0.79
    const shrunk = computeTwoSystemFitZoom({
      currentZoom: 1.2,
      twoSystemsHeightPx: 560,
      containerHeightPx: 400,
      isMobile: false,
    });
    expect(shrunk).toBeLessThan(1.2);
    expect(shrunk).toBeGreaterThanOrEqual(0.6);
    expect(shrunk).toBeCloseTo(0.79, 2);

    // 极端拥挤 -> 桌面端守住 0.60 下限，移动端守住 0.50 下限
    expect(
      computeTwoSystemFitZoom({
        currentZoom: 1.25,
        twoSystemsHeightPx: 1400,
        containerHeightPx: 300,
        isMobile: false,
      })
    ).toBe(0.6);

    expect(
      computeTwoSystemFitZoom({
        currentZoom: 0.72,
        twoSystemsHeightPx: 980,
        containerHeightPx: 260,
        isMobile: true,
      })
    ).toBe(0.5);
  });

  it('B1: PianoKeyboard 练习模式仅留右手/左手图例（无命中/错音），ScoreViewer 谱眉右上角保留命中/错音计数徽章', () => {
    const uiStore = useUiStore();
    uiStore.viewportWidth = 1440;

    const keyboardWrapper = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [],
        lastFeedback: null,
        rangeMode: '88',
        isExpanded: true,
      },
    });
    const kbText = keyboardWrapper.text();
    expect(kbText).toContain(zhCNMessages.practice.legendRight);
    expect(kbText).toContain(zhCNMessages.practice.legendLeft);
    expect(kbText).not.toContain(zhCNMessages.practice.legendHit);
    expect(kbText).not.toContain(zhCNMessages.practice.legendError);

    const scoreWrapper = mount(ScoreViewer, {
      props: {
        score: null,
        currentBeat: 0,
        currentMeasureNumber: 1,
        noteJudgments: {},
        correctCount: 5,
        wrongCount: 2,
      },
    });
    const scoreText = scoreWrapper.text();
    expect(scoreText).toContain(`${zhCNMessages.practice.scoreHits} 5`);
    expect(scoreText).toContain(`${zhCNMessages.practice.scoreErrors} 2`);
  });
});

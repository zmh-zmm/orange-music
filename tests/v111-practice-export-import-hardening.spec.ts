// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_CONFIG } from '../src/config/app';
import { evaluatePerformance } from '../src/engine/evaluator/scorer';
import { exportRecordingToMidiBytes } from '../src/engine/export/midi-exporter';
import { renderRecordingToAudioBuffer } from '../src/engine/export/wav-exporter';
import { parseMidiArrayBuffer } from '../src/engine/score/midi-parser';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import { generateProceduralCoverMeta } from '../src/engine/score/cover-generator';
import type { ParsedScore, RecordingSession, ScoreNote } from '../src/engine/types';
import { useLibraryStore } from '../src/stores/library';
import { useSessionStore } from '../src/stores/session';
import { useDeviceStore, engineRuntime } from '../src/stores/device';
import { practiceRepository } from '../src/storage/repository';
import JianpuScoreViewer from '../src/components/JianpuScoreViewer.vue';
import PianoKeyboard from '../src/components/PianoKeyboard.vue';

const ROOT = resolve(__dirname, '..');

function makeSynthetic36MeasureScore(): ParsedScore {
  const measures = Array.from({ length: 36 }, (_, idx) => ({
    measureIndex: idx,
    measureNumber: idx + 1,
    startBeat: idx * 4,
    endBeat: (idx + 1) * 4,
    beats: 4,
    beatType: 4,
    bpm: 90,
    firstStepIndex: idx,
    lastStepIndex: idx,
  }));
  const notes: ScoreNote[] = measures.map((m, idx) => ({
    id: `n-${idx}`,
    midi: 60 + (idx % 8),
    pitchName: 'C4',
    measureIndex: idx,
    measureNumber: idx + 1,
    beatStart: m.startBeat,
    durationBeats: 1,
    startTimeSec: idx * 0.6,
    durationSec: 0.5,
    hand: 'right',
    voice: 1,
    staff: 1,
    stepIndex: idx,
  }));
  const steps = notes.map((n) => ({
    stepIndex: n.stepIndex,
    beatStart: n.beatStart,
    startTimeSec: n.startTimeSec,
    measureIndex: n.measureIndex,
    measureNumber: n.measureNumber,
    notes: [n],
  }));
  return {
    id: 'synthetic-36-bars',
    title: 'Synthetic 36 Bars',
    composer: 'Test',
    targetBpm: 90,
    timeSignature: { beats: 4, beatType: 4 },
    keySignatureFifths: 0,
    totalMeasures: 36,
    totalBeats: 144,
    durationSec: 96,
    measures,
    notes,
    steps,
    musicXml: '<score-partwise/>',
  };
}

function buildMidiWithEmptyMeasure(): ArrayBuffer {
  const pushVlq = (arr: number[], val: number) => {
    const out: number[] = [val & 0x7f];
    let v = val >>> 7;
    while (v > 0) {
      out.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    arr.push(...out.reverse());
  };

  // PPQ = 480, 4/4 time -> Measure 1: tick 0..1920, Measure 2: 1920..3840 (empty!), Measure 3: 3840..5760
  const trackBody: number[] = [];
  // Measure 1 C4 noteOn @ tick 0, noteOff @ tick 480
  pushVlq(trackBody, 0);
  trackBody.push(0x90, 60, 84);
  pushVlq(trackBody, 480);
  trackBody.push(0x80, 60, 0);
  // Jump delta 3360 to tick 3840 (Measure 3)
  pushVlq(trackBody, 3360);
  trackBody.push(0x90, 64, 84);
  pushVlq(trackBody, 480);
  trackBody.push(0x80, 64, 0);
  // End of track
  trackBody.push(0x00, 0xff, 0x2f, 0x00);

  const bytes: number[] = [
    // MThd
    0x4d, 0x54, 0x68, 0x64,
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x00,
    0x00, 0x01,
    0x01, 0xe0, // 480 PPQ
    // MTrk
    0x4d, 0x54, 0x72, 0x6b,
    (trackBody.length >>> 24) & 0xff,
    (trackBody.length >>> 16) & 0xff,
    (trackBody.length >>> 8) & 0xff,
    trackBody.length & 0xff,
    ...trackBody,
  ];
  return new Uint8Array(bytes).buffer;
}

describe('v1.1.1 Practice, Export, Archive, Import & Studio Hardening', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    if (typeof ResizeObserver === 'undefined') {
      (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
        observe() {}
        disconnect() {}
      };
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. 测评模式 togglePause 不冻结倒数，定速推进增量积分在暂停/调速/跳小节下平滑无跳飞', async () => {
    vi.useFakeTimers();
    const session = useSessionStore();
    const loaded = await session.loadScore('builtin-twinkle');
    expect(loaded).toBe(true);

    // A. 测评模式禁止暂停与快捷键 pause
    session.setMode('assessment');
    session.startSession({ withMockAutoPlay: false });
    expect(session.isSessionActive).toBe(true);
    expect(session.isCountingIn).toBe(true);

    session.togglePause();
    expect(session.isPaused).toBe(false);
    engineRuntime.inputBus.emitShortcut({ action: 'pause', timestampMs: performance.now() });
    expect(session.isPaused).toBe(false);
    session.stopSession(false);

    // B. 练习定速推进：单调增量积分 -> 暂停冻结、恢复不批量漏判、调速不跳飞、跳小节准确定位
    session.setMode('practice');
    session.setPracticeAdvanceMode('tempo');
    session.setPracticeBpm(60); // 1 beat/sec
    session.startSession({ withMockAutoPlay: false });

    vi.advanceTimersByTime(1600);
    const stepBeforePause = session.currentStepIndex;
    expect(stepBeforePause).toBeGreaterThanOrEqual(1);

    session.togglePause();
    expect(session.isPaused).toBe(true);
    vi.advanceTimersByTime(6000);
    expect(session.currentStepIndex).toBe(stepBeforePause);

    // 恢复并在新速度下推进 800ms，不能瞬间跳越刚才暂停的 6 秒
    session.togglePause();
    expect(session.isPaused).toBe(false);
    session.setPracticeBpm(120);
    vi.advanceTimersByTime(800);
    expect(session.currentStepIndex - stepBeforePause).toBeLessThanOrEqual(4);

    // 跳转第 5 小节并继续平滑推进
    session.seekToMeasure(5);
    expect(session.currentMeasureNumber).toBe(5);
    vi.advanceTimersByTime(600);
    expect(session.currentMeasureNumber).toBeGreaterThanOrEqual(5);

    session.stopSession(false);
  });

  it('2. JianpuScoreViewer 36 小节曲目点击下一窗真实翻入后半段', async () => {
    const score = makeSynthetic36MeasureScore();
    const wrapper = mount(JianpuScoreViewer, {
      props: {
        score,
        currentStepIndex: 0,
        currentMeasureNumber: 1,
        noteJudgments: {},
        canSeek: true,
      },
    });

    expect(wrapper.text()).toContain('1-24');
    const nextBtn = wrapper.find('button[aria-label="下一段"]');
    expect(nextBtn.exists()).toBe(true);

    await nextBtn.trigger('click');
    const emitted = wrapper.emitted('seek-measure');
    expect(emitted?.[0]?.[0]).toBe(24);

    await wrapper.setProps({ currentMeasureNumber: 24 });
    expect(wrapper.text()).toContain('23-36');
    wrapper.unmount();
  });

  it('3. scorer.ts 基于全量错音聚合 weakZones 且超长音符数组不爆栈', () => {
    const expectedNotes: ScoreNote[] = [];
    for (let bar = 1; bar <= 75; bar++) {
      for (let b = 0; b < 2; b++) {
        const idx = expectedNotes.length;
        expectedNotes.push({
          id: `n-${idx}`,
          midi: 60 + (b % 4),
          pitchName: 'C4',
          measureIndex: bar - 1,
          measureNumber: bar,
          beatStart: (bar - 1) * 4 + b,
          durationBeats: 1,
          startTimeSec: idx * 0.4,
          durationSec: 0.35,
          hand: 'right',
          voice: 1,
          staff: 1,
          stepIndex: idx,
        });
      }
    }

    // 前 60 小节仅第 1 拍命中（累计 60 条漏音占满前 60），而第 68-70 小节共 6 个音全漏，验证 weakZones 不会被 mistakes.slice(0, 60) 截掉
    const playedRecords = expectedNotes
      .filter((n) => !(n.measureNumber >= 68 && n.measureNumber <= 70) && n.stepIndex % 2 === 0)
      .map((n, idx) => ({
        midi: n.midi,
        velocity: 84,
        timestampMs: idx * 450,
        matchedNote: n,
        judgment: 'correct' as const,
      }));

    // 前段 15 个互不相邻小节（间隔 4 小节，每节 4 条错音 -> 共 60 条占满 mistakes 前 60 条），
    // 而后段第 70-71 小节有 12 条密集错音，验证 weakZones 基于全量错音聚合而不被 slice(0, 60) 截掉
    const mistakes = [
      ...Array.from({ length: 60 }, (_, i) => ({
        measureNumber: 1 + Math.floor(i / 4) * 4,
        expectedMidi: 60,
        expectedPitch: 'C4',
        kind: 'missed-note' as const,
        beatStart: i * 4,
      })),
      ...Array.from({ length: 12 }, (_, i) => ({
        measureNumber: 70 + (i % 2),
        expectedMidi: 64,
        expectedPitch: 'E4',
        kind: 'missed-note' as const,
        beatStart: 280 + i,
      })),
    ];

    const report = evaluatePerformance({
      scoreId: 'long-weakzone-test',
      scoreTitle: 'Long Piece',
      targetBpm: 90,
      expectedNotes,
      playedRecords,
      mistakes,
    });

    expect(report.mistakes).toHaveLength(60);
    expect(report.weakZones?.[0]).toBeDefined();
    expect(report.weakZones![0].startMeasure).toBeGreaterThanOrEqual(69);
    expect(report.weakZones![0].endMeasure).toBeLessThanOrEqual(72);

    // 70,000+ 音符规模不触发 Call stack size exceeded
    const hugeNotes: ScoreNote[] = Array.from({ length: 70_005 }, (_, i) => ({
      id: `h-${i}`,
      midi: 60,
      pitchName: 'C4',
      measureIndex: Math.floor(i / 4),
      measureNumber: Math.floor(i / 4) + 1,
      beatStart: i,
      durationBeats: 1,
      startTimeSec: i * 0.5,
      durationSec: 0.4,
      hand: 'right',
      voice: 1,
      staff: 1,
      stepIndex: i,
    }));
    const hugeReport = evaluatePerformance({
      scoreId: 'huge-stack-test',
      scoreTitle: 'Huge Piece',
      targetBpm: 100,
      expectedNotes: hugeNotes,
      playedRecords: [],
    });
    expect(hugeReport.expectedCount).toBe(70_005);
  });

  it('4. wav-exporter 修复弦乐 440Hz 与取消 AbortError，midi-exporter tick 0 预扫描广播且禁发 Ch9', async () => {
    const oscFrequencies: number[] = [];
    const makeParam = (initial = 0, trackFreq = false) => ({
      value: initial,
      setValueAtTime: vi.fn((val: number) => {
        if (trackFreq) oscFrequencies.push(val);
      }),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    });
    const makeNode = (trackOscFreq = false) => ({
      gain: makeParam(1),
      frequency: makeParam(440, trackOscFreq),
      detune: makeParam(0),
      Q: makeParam(1),
      pan: makeParam(0),
      threshold: makeParam(-10),
      knee: makeParam(16),
      ratio: makeParam(3.2),
      attack: makeParam(0.004),
      release: makeParam(0.18),
      type: 'lowpass',
      buffer: null,
      playbackRate: makeParam(1),
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    });

    class MockOfflineAudioContext {
      length: number;
      sampleRate: number;
      destination = {};
      constructor(_ch: number, len: number, sr: number) {
        this.length = len;
        this.sampleRate = sr;
      }
      createGain() {
        return makeNode(false);
      }
      createBiquadFilter() {
        return makeNode(false);
      }
      createOscillator() {
        return makeNode(true);
      }
      createDynamicsCompressor() {
        return makeNode(false);
      }
      createStereoPanner() {
        return makeNode(false);
      }
      createConvolver() {
        return makeNode(false);
      }
      createBuffer(_ch: number, len: number, sr: number) {
        return {
          length: len,
          sampleRate: sr,
          numberOfChannels: 2,
          duration: len / sr,
          getChannelData: () => new Float32Array(len),
          copyToChannel: () => {},
        };
      }
      async startRendering() {
        return this.createBuffer(2, this.length, this.sampleRate);
      }
    }

    vi.stubGlobal('OfflineAudioContext', MockOfflineAudioContext);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    const session: RecordingSession = {
      id: 'rec-wav-strings',
      reportId: 'rpt-wav-strings',
      kind: 'freeplay',
      scoreId: 'studio-freestyle',
      scoreTitle: 'Strings Frequency Test',
      createdAt: Date.now(),
      durationMs: 1000,
      targetBpm: 90,
      detectedBpm: 90,
      overallScore: 0,
      stars: 0,
      source: 'keyboard',
      instrumentMeta: {
        kind: 'freestyle',
        primaryInstrument: 'strings',
        reverbPreset: 'dry',
        reverbWet: 0,
      },
      events: [
        { type: 'noteOn', midi: 60, velocity: 90, offsetMs: 0, instrument: 'strings' },
        { type: 'noteOff', midi: 60, velocity: 0, offsetMs: 45, instrument: 'strings' }, // 45ms 短音检验 attack 钳制
      ],
    };

    await renderRecordingToAudioBuffer(session);
    // osc1 与 osc2 的 frequency.setValueAtTime 必须均为 C4 (261.625565Hz)，严禁 440Hz 残余
    expect(oscFrequencies).toHaveLength(2);
    expect(oscFrequencies[0]).toBeCloseTo(261.6256, 2);
    expect(oscFrequencies[1]).toBeCloseTo(261.6256, 2);

    // AbortSignal 中止需规范抛出 AbortError
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await expect(
      renderRecordingToAudioBuffer(session, { signal: abortCtrl.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });

    // MIDI 导出：tick 0 即发出 Program Change(ch0/ch2) 且 tick 0 CC64 广播至 ch0/ch2，绝不发往 ch9
    const midiSession: RecordingSession = {
      ...session,
      instrumentMeta: {
        kind: 'freestyle',
        primaryInstrument: 'grand_piano',
      },
      events: [
        { type: 'cc', controller: 64, value: 127, offsetMs: 0 },
        { type: 'noteOn', midi: 60, velocity: 85, offsetMs: 0, instrument: 'grand_piano' },
        { type: 'noteOn', midi: 64, velocity: 70, offsetMs: 500, instrument: 'strings', voiceRole: 'layer' },
        { type: 'noteOn', midi: 36, velocity: 90, offsetMs: 600, instrument: 'percussion' },
        { type: 'noteOff', midi: 60, velocity: 0, offsetMs: 900, instrument: 'grand_piano' },
        { type: 'noteOff', midi: 64, velocity: 0, offsetMs: 900, instrument: 'strings', voiceRole: 'layer' },
      ],
    };
    const midiBytes = exportRecordingToMidiBytes(midiSession);
    // 检查存在 ch0 Program Change (C0 00)、ch2 Program Change (C2 30)、ch0 CC64 (B0 40 7F)、ch2 CC64 (B2 40 7F)，不存在 ch9 CC64 (B9 40)
    const hasPair = (b0: number, b1: number) => {
      for (let i = 0; i < midiBytes.length - 1; i++) {
        if (midiBytes[i] === b0 && midiBytes[i + 1] === b1) return true;
      }
      return false;
    };
    expect(hasPair(0xc0, 0x00)).toBe(true);
    expect(hasPair(0xc2, 48)).toBe(true);
    expect(hasPair(0xb0, 64)).toBe(true);
    expect(hasPair(0xb2, 64)).toBe(true);
    expect(hasPair(0xb9, 64)).toBe(false);
  });

  it('5. 日历 visualMap 包含 outOfRange 高亮 >25min，MIDI 空小节 firstStepIndex=-1，XML 拒空谱，删自导入清僵尸收藏与清空不复活', async () => {
    const dashboardSrc = readFileSync(resolve(ROOT, 'src/views/DashboardView.vue'), 'utf8');
    expect(dashboardSrc).toContain('outOfRange:');

    const midiParsed = parseMidiArrayBuffer(buildMidiWithEmptyMeasure(), { id: 'empty-bar-midi' });
    expect(midiParsed.measures.length).toBeGreaterThanOrEqual(3);
    expect(midiParsed.measures[1].firstStepIndex).toBe(-1);
    expect(midiParsed.measures[1].lastStepIndex).toBe(-1);

    const coverMidi = generateProceduralCoverMeta({
      id: 'm1',
      title: 'Test',
      measures: 12,
      format: 'midi',
    });
    expect(coverMidi.opusBadge).toBe('MIDI · 12M');

    const emptyXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><rest/><duration>4</duration></note></measure></part>
</score-partwise>`;
    expect(() => parseMusicXml(emptyXml)).toThrow();

    // 验证 deleteCustomScore 清理僵尸收藏 + 清空收藏 [] 后 refreshAll 不从 localStorage 复活
    const libraryStore = useLibraryStore();
    await libraryStore.init();
    const customXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><work><work-title>Custom Delete Test</work-title></work>
<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part>
</score-partwise>`;
    const file = new File([customXml], 'custom-test.musicxml', { type: 'application/xml' });
    const imported = await libraryStore.importCustomScoreFile(file);
    libraryStore.toggleFavoriteScore(imported.id);
    expect(libraryStore.isFavoriteScore(imported.id)).toBe(true);

    await libraryStore.deleteCustomScore(imported.id);
    expect(libraryStore.isFavoriteScore(imported.id)).toBe(false);
    expect(await practiceRepository.getFavoriteScoreIds()).not.toContain(imported.id);

    // 清空全部收藏并模拟旧 localStorage 残留：refreshAll 不得复活旧收藏
    for (const fid of [...libraryStore.favoriteScoreIds]) {
      libraryStore.toggleFavoriteScore(fid);
    }
    await practiceRepository.saveFavoriteScoreIds([]);
    localStorage.setItem(`${APP_CONFIG.storageKeyPrefix}favorite_scores_v1`, JSON.stringify(['builtin-elise']));
    await libraryStore.refreshAll();
    expect(libraryStore.favoriteScoreIds).toEqual([]);
  });

  it('6. PianoKeyboard 切换 37 键八度前释放悬空 pointer 按键，算法混响 setReverb 支持原子更新', () => {
    const deviceStore = useDeviceStore();
    const offSpy = vi.spyOn(deviceStore, 'triggerVirtualKey');

    const wrapper = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        studioMode: true,
        rangeMode: '37',
        expectedNextNotes: [],
        lastFeedback: null,
      },
    });

    const firstWhite = wrapper.find('button[title="C3"]');
    expect(firstWhite.exists()).toBe(true);
    void firstWhite.trigger('pointerdown', { pointerId: 1 });
    expect(offSpy).toHaveBeenCalledWith(48, true);

    deviceStore.setOctaveShift(1, { persist: false });
    expect(offSpy).toHaveBeenCalledWith(48, false);
    wrapper.unmount();

    const engineSrc = readFileSync(resolve(ROOT, 'src/engine/audio/instrument-engine.ts'), 'utf8');
    expect(engineSrc).toContain('setReverb(preset: ReverbPresetId, wet: number)');
  });
});

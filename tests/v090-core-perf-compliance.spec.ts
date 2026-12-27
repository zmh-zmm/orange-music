// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import JSZip from 'jszip';
import { APP_CONFIG } from '../src/config/app';
import {
  DEFAULT_ROUTING_CONFIG,
  InstrumentAudioEngine,
  MAX_RESIDENT_SAMPLERS,
} from '../src/engine/audio/instrument-engine';
import { PianoInputBus } from '../src/engine/midi/input-bus';
import { evaluatePerformance, scoreToStars } from '../src/engine/evaluator/scorer';
import {
  extractMusicXmlFromMxlBuffer,
  parseMusicXml,
  readMusicXmlFromFile,
} from '../src/engine/score/musicxml-parser';
import { ScoreFollower } from '../src/engine/score/score-follower';
import { computeScoreRenderWindow } from '../src/engine/score/score-window';
import { enUSMessages, zhCNMessages } from '../src/i18n';
import { engineRuntime, mapDeviceError } from '../src/stores/device';
import { useLibraryStore } from '../src/stores/library';
import { useSessionStore } from '../src/stores/session';

const ROOT = resolve(__dirname, '..');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(ts|vue|js|mjs|css|html)$/i.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function makeMockAudioContext() {
  const createAudioParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  const dest = { __isDest: true } as unknown as AudioDestinationNode;

  return {
    currentTime: 1,
    sampleRate: 44100,
    state: 'running' as AudioContextState,
    destination: dest,
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    decodeAudioData: vi.fn(async () => ({ duration: 1.5 }) as AudioBuffer),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => ({
      numberOfChannels: channels,
      length,
      sampleRate,
      copyToChannel: vi.fn(),
      getChannelData: vi.fn(() => new Float32Array(length)),
    })),
    createBufferSource: vi.fn(() => ({
      buffer: null as AudioBuffer | null,
      playbackRate: createAudioParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null as (() => void) | null,
    })),
    createOscillator: vi.fn(() => ({
      type: 'sine' as OscillatorType,
      frequency: createAudioParam(440),
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass' as BiquadFilterType,
      frequency: createAudioParam(2000),
      Q: { value: 0.7 },
      gain: createAudioParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createGain: vi.fn(() => ({
      gain: createAudioParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createConvolver: vi.fn(() => ({
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 1 },
      attack: { value: 0 },
      release: { value: 0 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createWaveShaper: vi.fn(() => ({
      curve: null,
      oversample: 'none',
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
  } as unknown as AudioContext;
}

describe('v0.9.0 Batch 1: Core Engine, Performance, Offline & Compliance', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('F-01: 测评两级安全重对齐 (+1..+2 即刻，+3..+12 两音回滚) 及肖邦圆舞曲 RH 55-78 小节零卡死', async () => {
    const mxlPath = resolve(ROOT, 'public/scores/builtin-chopin-waltz-op64-2.mxl');
    const buf = readFileSync(mxlPath);
    const xml = await extractMusicXmlFromMxlBuffer(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
    );
    const parsed = parseMusicXml(xml, { id: 'chopin-waltz-op64-2' });

    const linearSteps = Array.from({ length: 16 }, (_, i) => {
      const m = 48 + i * 2;
      return {
        stepIndex: i,
        globalStepIndex: i,
        measureIndex: Math.floor(i / 4),
        measureNumber: Math.floor(i / 4) + 1,
        beatStart: i,
        notes: [
          {
            id: `lin-${i}`,
            midi: m,
            pitchName: `M${m}`,
            hand: 'right' as const,
            measureIndex: Math.floor(i / 4),
            measureNumber: Math.floor(i / 4) + 1,
            beatStart: i,
            durationBeats: 1,
            startTimeSec: i * 0.5,
            durationSec: 0.5,
            stepIndex: i,
          },
        ],
      };
    });

    // 1. +1 与 +2 立即吸附，单错音不提前跳位
    const f1 = new ScoreFollower({
      steps: linearSteps,
      mode: 'assessment',
      handFilter: 'both',
    });
    // 先故意弹一个不在前瞻窗内的错音 -> 停留在步 0
    f1.handleNoteEvent({
      type: 'noteOn',
      midi: 95,
      velocity: 80,
      timestampMs: 80,
      source: 'usb',
    });
    expect(f1.getSnapshot().currentStepIndex).toBe(0);

    // 正常弹第 0 步 -> 推进到步 1
    f1.handleNoteEvent({
      type: 'noteOn',
      midi: linearSteps[0].notes[0].midi,
      velocity: 82,
      timestampMs: 180,
      source: 'usb',
    });
    expect(f1.getSnapshot().currentStepIndex).toBe(1);

    // 漏过步 1 弹步 2（+1 立即吸附并标灰漏弹，无多余错音误判）
    f1.handleNoteEvent({
      type: 'noteOn',
      midi: linearSteps[2].notes[0].midi,
      velocity: 84,
      timestampMs: 420,
      source: 'usb',
    });
    expect(f1.getSnapshot().currentStepIndex).toBe(3);
    expect(f1.getMatchedPerformanceData().noteJudgments.get(linearSteps[1].notes[0].id)).toBe(
      'missed'
    );

    // 再漏过步 3、步 4，直接弹步 5（+2 立即吸附）
    f1.handleNoteEvent({
      type: 'noteOn',
      midi: linearSteps[5].notes[0].midi,
      velocity: 86,
      timestampMs: 700,
      source: 'usb',
    });
    expect(f1.getSnapshot().currentStepIndex).toBe(6);

    // 2. +3..+12 需两音确认才提交并回滚试探 wrong / mistakes
    const f2 = new ScoreFollower({
      steps: linearSteps,
      mode: 'assessment',
      handFilter: 'both',
    });
    // 第一音命中 step 4 (+4)：处于试探期，暂不跳转，试探错音暂记 1
    f2.handleNoteEvent({
      type: 'noteOn',
      midi: linearSteps[4].notes[0].midi,
      velocity: 80,
      timestampMs: 1000,
      source: 'ble',
    });
    expect(f2.getSnapshot().currentStepIndex).toBe(0);
    expect(
      f2.getMatchedPerformanceData().playedRecords.filter((r) => r.judgment === 'wrong')
    ).toHaveLength(1);

    // 第二音命中 step 5 (+5，不同 noteId 且单调递增)：触发二级重对齐！
    // 不仅推进到 step 6，而且撤销了刚才试探产生的错音记录与错音数
    f2.handleNoteEvent({
      type: 'noteOn',
      midi: linearSteps[5].notes[0].midi,
      velocity: 80,
      timestampMs: 1450,
      source: 'ble',
    });
    const snap2 = f2.getSnapshot();
    const perf2 = f2.getMatchedPerformanceData();
    expect(snap2.currentStepIndex).toBe(6);
    expect(perf2.playedRecords.filter((r) => r.judgment === 'wrong')).toHaveLength(0);
    expect(perf2.mistakes.filter((m) => m.kind === 'wrong-note')).toHaveLength(0);

    // 3. 肖邦圆舞曲 RH-only 模式在 55-78 小节零卡死推进
    const rhFollower = new ScoreFollower({
      steps: parsed.steps,
      mode: 'assessment',
      handFilter: 'right',
    });
    const bar55Note = rhFollower
      .getAllExpectedNotes()
      .find((n) => n.measureNumber >= 55 && n.measureNumber <= 78);
    expect(bar55Note).toBeDefined();
    rhFollower.seekToMeasure(55);
    const sliceSteps = rhFollower
      .getFilteredSteps()
      .filter((s) => s.measureNumber >= 55 && s.measureNumber <= 78);
    expect(sliceSteps.length).toBeGreaterThan(10);

    let ts = 2000;
    for (const st of sliceSteps) {
      for (const n of st.notes) {
        rhFollower.handleNoteEvent({
          type: 'noteOn',
          midi: n.midi,
          velocity: 85,
          timestampMs: ts,
          source: 'usb',
        });
        ts += 180;
      }
    }
    const rhPerf = rhFollower.getMatchedPerformanceData();
    const minMatched = sliceSteps.reduce((acc, s) => acc + s.notes.length, 0);
    expect(rhPerf.playedRecords.filter((r) => r.judgment === 'correct')).toHaveLength(minMatched);
    expect(rhPerf.playedRecords.filter((r) => r.judgment === 'wrong')).toHaveLength(0);
  });

  it('F-07: 测评激活期间禁用 CC64 双击踏板与低音快捷键，最低音区 MIDI 21 正常判音不重来', async () => {
    vi.useFakeTimers();
    try {
      const bus = new PianoInputBus();
      const notes: number[] = [];
      const shortcuts: string[] = [];
      bus.onNote((n) => notes.push(n.midi));
      bus.onShortcut((s) => shortcuts.push(s.action));
      bus.setLowKeyShortcutsSuspended(true);

      // 连续双击踩放 CC64 踏板（正常在 <420ms 内会触发 restart 快捷键）
      bus.emitControlChange({ controller: 64, value: 127, timestampMs: 100, source: 'ble' });
      bus.emitControlChange({ controller: 64, value: 0, timestampMs: 140, source: 'ble' });
      bus.emitControlChange({ controller: 64, value: 127, timestampMs: 220, source: 'ble' });
      bus.emitControlChange({ controller: 64, value: 0, timestampMs: 260, source: 'ble' });
      expect(shortcuts).toHaveLength(0);

      // 确认 SessionStore 在测评启动时同步锁住踏板/低音快捷键
      const sessionStore = useSessionStore();
      sessionStore.setPracticeViewMounted(true);
      await sessionStore.loadScore('stage-1-five-finger', 'stage-1-five-finger');
      sessionStore.setMode('assessment');
      sessionStore.startSession({ withMockAutoPlay: false });
      await vi.advanceTimersByTimeAsync(4500);
      expect(sessionStore.isSessionActive).toBe(true);

      const initialStep = sessionStore.currentStepIndex;
      // 模拟经 engineRuntime.inputBus 发送两次快速 CC64 踩放与最低音区 MIDI 21 琴键
      engineRuntime.inputBus.emitControlChange({
        controller: 64,
        value: 127,
        timestampMs: 5000,
        source: 'usb',
      });
      engineRuntime.inputBus.emitControlChange({
        controller: 64,
        value: 0,
        timestampMs: 5040,
        source: 'usb',
      });
      engineRuntime.inputBus.emitControlChange({
        controller: 64,
        value: 127,
        timestampMs: 5150,
        source: 'usb',
      });
      engineRuntime.inputBus.emitNoteEvent({
        type: 'noteOn',
        midi: 21,
        velocity: 80,
        timestampMs: 5250,
        source: 'usb',
      });
      expect(sessionStore.currentStepIndex).toBe(initialStep);
      expect(sessionStore.isSessionActive).toBe(true);
      sessionStore.setPracticeViewMounted(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('F-08/F-09/F-10/F-29: 真实曲谱只弹 3 音总分 <= 20、短板限星，且中英双语包含力度/踏板暂不评价说明', async () => {
    const eliseBuf = readFileSync(resolve(ROOT, 'public/scores/builtin-elise.mxl'));
    const eliseXml = await extractMusicXmlFromMxlBuffer(
      eliseBuf.buffer.slice(eliseBuf.byteOffset, eliseBuf.byteOffset + eliseBuf.byteLength)
    );
    const elise = parseMusicXml(eliseXml, { id: 'elise-test' });
    expect(elise.notes.length).toBeGreaterThan(60);

    const threeNotes = elise.notes.slice(0, 3).map((n, idx) => ({
      midi: n.midi,
      velocity: 85,
      timestampMs: 1000 + idx * 450,
      matchedNote: n,
      judgment: 'correct' as const,
    }));
    const tinyEliseReport = evaluatePerformance({
      scoreId: elise.id,
      scoreTitle: elise.title,
      targetBpm: elise.targetBpm,
      expectedNotes: elise.notes,
      playedRecords: threeNotes,
    });
    expect(tinyEliseReport.overallScore).toBeLessThanOrEqual(20);
    expect(tinyEliseReport.stars).toBe(0);
    expect(
      scoreToStars(93, {
        pitchAccuracy: 96,
        relativeRhythm: 95,
        tempoAdherence: 58,
        steadiness: 95,
        completeness: 96,
      })
    ).toBeLessThan(5);

    // F-10 测评弹窗透明声明文案与模板 DOM 钩子
    expect(zhCNMessages.assessmentModal.dynamicsPedalNote).toMatch(/力度/);
    expect(zhCNMessages.assessmentModal.dynamicsPedalNote).toMatch(/踏板/);
    expect(enUSMessages.assessmentModal.dynamicsPedalNote).toMatch(/Dynamics/i);
    expect(enUSMessages.assessmentModal.dynamicsPedalNote).toMatch(/pedaling/i);
    const modalSrc = readFileSync(resolve(ROOT, 'src/components/AssessmentModal.vue'), 'utf8');
    expect(modalSrc).toContain('data-testid="assessment-dynamics-note"');
    expect(modalSrc).toContain('dynamicsPedalNote');
  });

  it('F-11/F-12/F-13/F-14/F-31: 默认分窗/AB子分页、简谱全局索引、OSMD移调同步、防崩溃解析与MXL Worker降级', async () => {
    // F-11: 默认模式 >40 小节即启用分窗；A-B >32 小节做子分页
    const defaultLong = computeScoreRenderWindow({
      totalMeasures: 201,
      currentMeasure: 1,
      isExpandedSingleLine: false,
    });
    expect(defaultLong.windowed).toBe(true);
    expect(defaultLong.fromMeasure).toBe(1);
    expect(defaultLong.toMeasure).toBe(24);

    const subPagedAb = computeScoreRenderWindow({
      totalMeasures: 201,
      currentMeasure: 45,
      loopEnabled: true,
      loopStartMeasure: 10,
      loopEndMeasure: 60,
    });
    expect(subPagedAb.windowed).toBe(true);
    expect(subPagedAb.fromMeasure).toBeGreaterThanOrEqual(10);
    expect(subPagedAb.toMeasure).toBeLessThanOrEqual(60);
    expect(subPagedAb.toMeasure - subPagedAb.fromMeasure + 1).toBeLessThanOrEqual(24);

    // F-12: ScoreFollower 在 A-B 循环子区间下同步输出 globalStepIndex 与 currentGlobalStepIndex
    const abSteps = Array.from({ length: 12 }, (_, i) => {
      const mNum = 30 + Math.floor(i / 2); // 第 30..35 小节
      return {
        stepIndex: i,
        globalStepIndex: i,
        measureIndex: mNum - 1,
        measureNumber: mNum,
        beatStart: mNum * 4,
        notes: [
          {
            id: `ab-${i}`,
            midi: 60 + (i % 5),
            pitchName: 'C4',
            hand: 'right' as const,
            measureIndex: mNum - 1,
            measureNumber: mNum,
            beatStart: mNum * 4,
            durationBeats: 1,
            startTimeSec: i,
            durationSec: 0.5,
            stepIndex: i,
          },
        ],
      };
    });
    const abFollower = new ScoreFollower({
      steps: abSteps,
      mode: 'practice',
      startMeasure: 32,
      endMeasure: 34,
      loopEnabled: true,
    });
    // loopSteps 的第 0 步对应的 globalStepIndex 必须 >= 4（来自第 32 小节）
    expect(abFollower.getSnapshot().currentGlobalStepIndex).toBeGreaterThanOrEqual(4);

    // F-13: ScoreViewer 内部继承 TransposeCalculator 并使用 v-show 保留 OSMD 实例
    const scoreViewerSrc = readFileSync(resolve(ROOT, 'src/components/ScoreViewer.vue'), 'utf8');
    expect(scoreViewerSrc).toContain('AlignedTransposeCalculator');
    expect(scoreViewerSrc).toContain('transposeKeyFifths');
    const practiceViewSrc = readFileSync(resolve(ROOT, 'src/views/PracticeView.vue'), 'utf8');
    expect(practiceViewSrc).toMatch(/v-show="[^"]*uiStore\.scoreNotationMode === 'staff'"/);
    expect(practiceViewSrc).toContain('<KeepAlive');
    expect(practiceViewSrc).toContain('currentGlobalStepIndex');

    // F-14: 非法 divisions 抛错、越界 MIDI 折叠/过滤、<transpose> 移调累加、跨声部小节补齐
    const badDivisionsXml = `<?xml version="1.0"?>
      <score-partwise version="3.1"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
      <part id="P1"><measure number="1"><attributes><divisions>0</divisions></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part></score-partwise>`;
    expect(() => parseMusicXml(badDivisionsXml)).toThrow(/divisions/i);

    const transposedPartsXml = `<?xml version="1.0"?>
      <score-partwise version="3.1">
        <part-list>
          <score-part id="P1"><part-name>Transposed</part-name></score-part>
          <score-part id="P2"><part-name>ExtraMeasure</part-name></score-part>
        </part-list>
        <part id="P1">
          <measure number="1">
            <attributes>
              <divisions>4</divisions>
              <transpose><chromatic>-2</chromatic><octave-change>-1</octave-change></transpose>
            </attributes>
            <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>
            <note><pitch><step>C</step><octave>-2</octave></pitch><duration>4</duration></note>
            <note><pitch><step>C</step><octave>12</octave></pitch><duration>4</duration></note>
            <note><pitch><step>C</step><octave>9</octave></pitch><duration>4</duration></note>
          </measure>
        </part>
        <part id="P2">
          <measure number="1">
            <attributes><divisions>4</divisions></attributes>
            <note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration></note>
          </measure>
          <measure number="2">
            <note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration></note>
          </measure>
        </part>
      </score-partwise>`;
    const parsedDef = parseMusicXml(transposedPartsXml);
    expect(parsedDef.totalMeasures).toBe(2);
    // C4 (60) + (-2) + (-12) = 46; C-2 / C12 越界被丢弃; C9 (120-14=106, 在 21..108 内)
    expect(parsedDef.notes.some((n) => n.midi === 46)).toBe(true);
    expect(parsedDef.notes.every((n) => n.midi >= 21 && n.midi <= 108)).toBe(true);

    // F-31: MXL Worker buffer transfer 失败时自动 re-read file.arrayBuffer() 降级解压
    const tinyZip = new JSZip();
    tinyZip.file(
      'score.xml',
      `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>4</divisions></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part></score-partwise>`
    );
    const mxlArr = await tinyZip.generateAsync({ type: 'arraybuffer' });
    const mxlFile = new File([mxlArr], 'worker-fallback.mxl', {
      type: 'application/vnd.recordare.musicxml',
    });

    class MockBrokenMxlWorker {
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: ((ev: Event) => void) | null = null;
      postMessage(msg: { buffer?: ArrayBuffer }) {
        setTimeout(() => {
          if (msg.buffer) {
            void structuredClone(msg.buffer, { transfer: [msg.buffer] });
          }
          this.onerror?.(new Event('error'));
        }, 5);
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', MockBrokenMxlWorker as unknown as typeof Worker);
    const extracted = await readMusicXmlFromFile(mxlFile);
    expect(extracted).toContain('<score-partwise>');
  });

  it('F-03: 乐器池 LRU 淘汰保护上限 (MAX_RESIDENT_SAMPLERS=2) 且打击乐纯合成不发网络请求', async () => {
    expect(MAX_RESIDENT_SAMPLERS).toBe(2);

    const ctx = makeMockAudioContext();
    vi.stubGlobal('window', {
      AudioContext: vi.fn(function MockCtx() {
        return ctx;
      }),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    const fetchedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        fetchedUrls.push(String(url));
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'audio/mpeg' }),
          arrayBuffer: async () => new ArrayBuffer(64),
        };
      })
    );

    const engine = new InstrumentAudioEngine();
    // 先把主音色设为 percussion 再解锁音频，确认 percussion 0 鼓组样本网络请求直接 ready 并触发 Web Audio 鼓组合成（允许混响总线按需预取真实 IR）
    engine.setRouting({ ...DEFAULT_ROUTING_CONFIG, primaryInstrument: 'percussion' });
    engine.unlockSync();
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchedUrls.filter((u) => !u.startsWith('/samples/ir/'))).toHaveLength(0);
    expect(engine.getStatusSnapshot().status).toBe('ready');
    for (let slot = 36; slot < 48; slot++) {
      engine.noteOn(slot, 100);
    }

    // 连续切换加载 3 套有音高真采样乐器，驻留采样器数不超过 2
    engine.setRouting({ ...DEFAULT_ROUTING_CONFIG, primaryInstrument: 'electric_piano' });
    await new Promise((r) => setTimeout(r, 30));
    engine.setRouting({ ...DEFAULT_ROUTING_CONFIG, primaryInstrument: 'strings' });
    await new Promise((r) => setTimeout(r, 30));
    engine.setRouting({ ...DEFAULT_ROUTING_CONFIG, primaryInstrument: 'organ' });
    await new Promise((r) => setTimeout(r, 40));

    expect(engine.getResidentSamplerIds().length).toBeLessThanOrEqual(MAX_RESIDENT_SAMPLERS);
    expect(engine.getResidentSamplerIds()).toContain('organ');
    engine.dispose();
  });

  it('F-17/F-18/F-25/F-26/F-27/F-28: 路由懒加载、字重裁剪、合规文本、版本同步、真实数据隔离与硬件报错本地化', async () => {
    // 1. 路由懒加载（仅首页同步，子路由动态 import）与字重裁剪
    const routesSrc = readFileSync(resolve(ROOT, 'src/router/index.ts'), 'utf8');
    expect(routesSrc).toContain("import LibraryView from '../views/LibraryView.vue'");
    expect(routesSrc).toContain("() => import('../views/PracticeView.vue')");
    expect(routesSrc).toContain("() => import('../views/DashboardView.vue')");

    const mainSrc = readFileSync(resolve(ROOT, 'src/main.ts'), 'utf8');
    expect(mainSrc).toContain("@fontsource/noto-serif-sc/700.css");
    expect(mainSrc).not.toContain("@fontsource/noto-serif-sc/600.css");
    expect(mainSrc).toContain("@fontsource/noto-sans-sc/400.css");
    expect(mainSrc).toContain("@fontsource/noto-sans-sc/600.css");
    expect(mainSrc).not.toContain("@fontsource/noto-sans-sc/500.css");
    expect(mainSrc).not.toContain("@fontsource/noto-sans-sc/700.css");

    const viteSrc = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteSrc).toContain('strip-legacy-woff');
    expect(viteSrc).toContain('orange-music-latin-fonts-v1');
    expect(viteSrc).toContain('orange-music-cjk-fonts-v1');

    // 2. 合规文件与版本同步 (1.2.1 / v1.2.1)
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
      private?: boolean;
      license?: string;
    };
    expect(pkg.private).toBeUndefined();
    expect(pkg.version).toBe('1.2.1');
    expect(pkg.license).toBe('AGPL-3.0-or-later');
    expect(APP_CONFIG.version).toBe('v1.2.1');

    expect(existsSync(resolve(ROOT, 'public/LICENSE.txt'))).toBe(true);
    expect(existsSync(resolve(ROOT, 'public/THIRD_PARTY_NOTICES.txt'))).toBe(true);
    expect(existsSync(resolve(ROOT, 'public/CREDITS.md'))).toBe(true);

    const rootLicense = readFileSync(resolve(ROOT, 'LICENSE'));
    const publicLicenseBuf = readFileSync(resolve(ROOT, 'public/LICENSE.txt'));
    expect(publicLicenseBuf.equals(rootLicense)).toBe(true);
    expect(publicLicenseBuf.toString('utf8')).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');

    const notices = readFileSync(resolve(ROOT, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8');
    expect(notices).toContain('Salamander Grand Piano V3');
    expect(notices).toContain('FluidR3_GM');
    expect(notices).toContain('OpenSheetMusicDisplay');
    expect(notices).toContain('dacapo');
    expect(notices).toContain('Rexiano');

    expect(readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8')).toBe(
      readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8')
    );

    // 3. F-27 realReports 演示数据隔离
    const libraryStore = useLibraryStore();
    await libraryStore.clearAllData();
    await libraryStore.seedDemoData();
    expect(libraryStore.reports.length).toBeGreaterThan(0);
    expect(libraryStore.realReports).toHaveLength(0);
    expect(libraryStore.hasDemoOnlyData).toBe(true);
    expect(libraryStore.latestReport).toBeNull();
    expect(libraryStore.totalPracticeMinutes).toBe(0);
    expect(libraryStore.consecutiveDays).toBe(0);
    expect(libraryStore.activityByDay).toHaveLength(0);
    expect(libraryStore.averageDimensions).toEqual({
      pitchAccuracy: 0,
      relativeRhythm: 0,
      tempoAdherence: 0,
      steadiness: 0,
      completeness: 0,
    });
    await libraryStore.clearAllData();

    // 4. F-28 mapDeviceError 本地化映射且绝不泄漏原始异常英文串
    const cases: Array<[string, string]> = [
      ['NotFoundError', 'errCancelled'],
      ['AbortError', 'errCancelled'],
      ['NotAllowedError', 'errPermissionDenied'],
      ['SecurityError', 'errHttpsRequired'],
      ['NotSupportedError', 'errNotSupported'],
    ];
    for (const [errName] of cases) {
      const err = new Error('SECRET_INTERNAL_STACK_LEAK_XYZ');
      err.name = errName;
      const zhMsg = mapDeviceError(err, 'ble', 'zh-CN');
      const enMsg = mapDeviceError(err, 'usb', 'en-US');
      expect(zhMsg).not.toContain('SECRET_INTERNAL_STACK_LEAK_XYZ');
      expect(enMsg).not.toContain('SECRET_INTERNAL_STACK_LEAK_XYZ');
      expect(zhMsg.length).toBeGreaterThan(4);
      expect(enMsg.length).toBeGreaterThan(4);
    }
    const genericBleZh = mapDeviceError(new Error('raw leak'), 'ble', 'zh-CN');
    const genericUsbEn = mapDeviceError(new Error('raw leak'), 'usb', 'en-US');
    expect(genericBleZh).toBe(zhCNMessages.devices.errBleGeneric);
    expect(genericUsbEn).toBe(enUSMessages.devices.errUsbGeneric);

    // 确认无任何商业品牌词残留在 src/** 与 vite.config.ts
    const brandPattern =
      /\b(?:yamaha|steinway|kawai|roland|rhodes|tr-?808|nord|korg|pearl\s*river|voxengo)\b/i;
    for (const file of walkFiles(resolve(ROOT, 'src'))) {
      expect(readFileSync(file, 'utf8')).not.toMatch(brandPattern);
    }
    expect(readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8')).not.toMatch(brandPattern);
  });
});

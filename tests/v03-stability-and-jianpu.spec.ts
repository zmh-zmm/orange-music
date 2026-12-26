import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { ADULT_CURRICULUM, GRADED_CURRICULUM } from '../src/data/curriculum';
import {
  computeNextSameMidiOnMsMap,
  MockBlePianoDriver,
} from '../src/engine/midi/mock-ble-driver';
import {
  buildJianpuScore,
  durationBeatsToJianpuRhythm,
  midiToJianpuNote,
} from '../src/engine/score/jianpu-converter';
import {
  extractMusicXmlFromMxlBuffer,
  parseMusicXml,
} from '../src/engine/score/musicxml-parser';
import { sliceMusicXmlToMeasureRange } from '../src/engine/score/musicxml-window-slicer';
import { ScoreFollower } from '../src/engine/score/score-follower';
import type { ControlChangeEvent, NoteEvent, ScoreStep } from '../src/engine/types';
import { enUSMessages } from '../src/i18n/en-US';
import { zhCNMessages } from '../src/i18n/zh-CN';
import { DEFAULT_USER_SETTINGS } from '../src/storage/repository';
import { engineRuntime } from '../src/stores/device';
import { useInstrumentStore } from '../src/stores/instrument';
import { useSessionStore } from '../src/stores/session';
import { useUiStore } from '../src/stores/ui';

const SCORES_DIR = path.resolve(__dirname, '../public/scores');
const mxlTextCache = new Map<string, Promise<string>>();

function loadDiskMxl(fileName: string): Promise<string> {
  const existing = mxlTextCache.get(fileName);
  if (existing) return existing;
  const p = (async () => {
    const absPath = path.join(SCORES_DIR, fileName);
    const buf = fs.readFileSync(absPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return extractMusicXmlFromMxlBuffer(ab);
  })();
  mxlTextCache.set(fileName, p);
  return p;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('v0.3 专项三：长谱防死锁、性能优化、全年龄去标签与双手简谱单测', () => {
  it('1. 《月光第三乐章》201 小节演示防死锁回归：前 200+ 步 0 错音、0 死锁且推进至 15+ 小节', async () => {
    const xml = await loadDiskMxl('builtin-moonlight-3.mxl');
    const score = parseMusicXml(xml, { id: 'builtin-moonlight-3' });
    expect(score.totalMeasures).toBe(201);

    vi.useFakeTimers();
    const follower = new ScoreFollower({
      steps: score.steps,
      mode: 'practice',
      practiceAdvanceMode: 'wait',
      handFilter: 'both',
    });

    let correctCount = 0;
    let wrongCount = 0;
    const driver = new MockBlePianoDriver((ev) => {
      if (ev.type !== 'noteOn') return;
      const snap = follower.handleNoteEvent(ev);
      if (snap.lastFeedback?.judgment === 'correct') {
        correctCount += 1;
      } else if (snap.lastFeedback?.judgment === 'wrong') {
        wrongCount += 1;
      }
    });

    driver.startPlayback(score, {
      profile: 'accurate',
      initialDelayMs: 60,
      enableAutoPedal: false,
    });

    // 推进足够时长跑完前 240+ 步（覆盖第 1 到第 15+ 小节）
    await vi.advanceTimersByTimeAsync(28_000);

    const snap = follower.getSnapshot();
    driver.stop();

    expect(wrongCount).toBe(0);
    expect(correctCount).toBeGreaterThanOrEqual(220);
    expect(snap.currentStepIndex).toBeGreaterThanOrEqual(200);
    expect(snap.currentMeasureNumber).toBeGreaterThanOrEqual(15);
    expect(snap.judgmentVersion).toBeGreaterThanOrEqual(220);
  }, 15_000);

  it('2. 练习 wait 模式前瞻防死锁：跳过 1 步后连对后 2 步自动标灰漏音并恢复前进，单发误触不乱跳', () => {
    const mkNote = (id: string, midi: number, measure: number, beat: number, stepIndex: number) => ({
      id,
      midi,
      pitchName: `N${midi}`,
      hand: 'right' as const,
      staff: 1 as const,
      measureIndex: measure - 1,
      measureNumber: measure,
      beatStart: beat,
      durationBeats: 1,
      startTimeSec: beat * 0.5,
      durationSec: 0.5,
      stepIndex,
    });

    const steps: ScoreStep[] = [
      { stepIndex: 0, beatStart: 0, measureIndex: 0, measureNumber: 1, notes: [mkNote('n0', 60, 1, 0, 0)] },
      { stepIndex: 1, beatStart: 1, measureIndex: 0, measureNumber: 1, notes: [mkNote('n1', 62, 1, 1, 1)] },
      { stepIndex: 2, beatStart: 2, measureIndex: 0, measureNumber: 1, notes: [mkNote('n2', 64, 1, 2, 2)] },
      { stepIndex: 3, beatStart: 3, measureIndex: 0, measureNumber: 1, notes: [mkNote('n3', 65, 1, 3, 3)] },
    ];

    const follower = new ScoreFollower({
      steps,
      mode: 'practice',
      practiceAdvanceMode: 'wait',
    });

    // 先验证单个随机错音不乱跳步
    const singleWrong = follower.handleNoteEvent({
      type: 'noteOn',
      midi: 62,
      velocity: 80,
      timestampMs: 100,
      source: 'keyboard',
    });
    expect(singleWrong.currentStepIndex).toBe(0);

    // 紧接连对后一步 (n2 = 64)，触发连续两击前瞻纠偏：n0 标 missed 灰，n1/n2 标 correct 绿，步进推到 3
    const recovered = follower.handleNoteEvent({
      type: 'noteOn',
      midi: 64,
      velocity: 80,
      timestampMs: 250,
      source: 'keyboard',
    });
    expect(recovered.noteJudgments['n0']).toBe('missed');
    expect(recovered.noteJudgments['n1']).toBe('correct');
    expect(recovered.noteJudgments['n2']).toBe('correct');
    expect(recovered.currentStepIndex).toBe(3);
  });

  it('3. MusicXML 视窗切片器正确性：月光第三乐章 [23, 46] 体积 < 20%、24 小节、保留 C#m 四升号与 4/4 双谱表', async () => {
    const rawXml = await loadDiskMxl('builtin-moonlight-3.mxl');
    const slicedXml = sliceMusicXmlToMeasureRange(rawXml, 23, 46);

    expect(slicedXml.length).toBeLessThan(rawXml.length * 0.2);

    const parsedSlice = parseMusicXml(slicedXml, { id: 'slice-23-46' });
    expect(parsedSlice.totalMeasures).toBe(24);
    expect(parsedSlice.keySignatureFifths).toBe(4);
    expect(parsedSlice.timeSignature).toEqual({ beats: 4, beatType: 4 });
    expect(parsedSlice.notes.some((n) => n.hand === 'right')).toBe(true);
    expect(parsedSlice.notes.some((n) => n.hand === 'left')).toBe(true);

    // 验证 XML 中明确保留双谱表 <staves>2</staves> 与 2 个 <clef>
    const doc = new DOMParser().parseFromString(slicedXml, 'application/xml');
    const firstAttrs = doc.querySelector('part > measure > attributes');
    expect(firstAttrs?.querySelector('staves')?.textContent).toBe('2');
    expect(firstAttrs?.querySelectorAll('clef').length).toBeGreaterThanOrEqual(2);
  }, 20_000);

  it('4. 单心跳演示调度器：O(N) 同音前瞻准确、事件单调、活跃定时器 <= 10、stop() 清零并释放踏板', async () => {
    const xml = await loadDiskMxl('builtin-moonlight-3.mxl');
    const score = parseMusicXml(xml, { id: 'builtin-moonlight-3' });

    vi.useFakeTimers();
    // 验证 O(N) 同音前瞻函数与预期一致
    const lookup = computeNextSameMidiOnMsMap([
      { stepOnMs: 100, preparedNotes: [{ midiToPlay: 61 }] },
      { stepOnMs: 220, preparedNotes: [{ midiToPlay: 68 }] },
      { stepOnMs: 340, preparedNotes: [{ midiToPlay: 61 }] },
    ]);
    expect(lookup[0].get(61)).toBe(340);
    expect(lookup[1].get(68)).toBeUndefined();
    expect(lookup[2].get(61)).toBeUndefined();

    const emittedNotes: NoteEvent[] = [];
    const emittedCCs: ControlChangeEvent[] = [];
    const driver = new MockBlePianoDriver(
      (ev) => emittedNotes.push(ev),
      (cc) => emittedCCs.push(cc)
    );

    driver.startPlayback(score, {
      profile: 'accurate',
      enableAutoPedal: true,
      initialDelayMs: 100,
    });

    // 编译出的完整事件流必须严格按时间单调递增，且同一毫秒内 noteOff(0) <= cc64(1) <= noteOn(2)
    const events = driver.getScheduledEventsSnapshot();
    expect(events.length).toBeGreaterThan(8000);
    for (let i = 1; i < events.length; i++) {
      expect(events[i].delayMs).toBeGreaterThanOrEqual(events[i - 1].delayMs);
      if (events[i].delayMs === events[i - 1].delayMs) {
        expect(events[i].priority).toBeGreaterThanOrEqual(events[i - 1].priority);
      }
    }

    // 活跃定时器上限校验（<= 10，不再一次注册 8000+ 个 setTimeout）
    expect(driver.getActiveTimerCount()).toBeLessThanOrEqual(10);

    // 推进至首个踩下延音踏板事件之后，验证运行期活跃定时器 <= 10 且踏板确已踩下，随后 stop() 清零并释放踏板
    const firstPedalDown = events.find((e) => e.eventType === 'cc64' && (e.ccValue ?? 0) >= 64);
    expect(firstPedalDown).toBeDefined();
    await vi.advanceTimersByTimeAsync(Math.ceil((firstPedalDown?.delayMs ?? 1500) + 60));
    expect(driver.getActiveTimerCount()).toBeLessThanOrEqual(10);
    expect(emittedNotes.length).toBeGreaterThan(10);
    expect(emittedCCs.some((c) => c.controller === 64 && c.value >= 64)).toBe(true);

    // stop() 后零残留定时器且踏板干净归零
    driver.stop();
    expect(driver.getActiveTimerCount()).toBe(0);
    expect(emittedCCs[emittedCCs.length - 1]).toMatchObject({
      controller: 64,
      value: 0,
    });
  }, 20_000);

  it('5. 双手简谱转换器：固定调/首调音高、高低音点、时值与真实名曲转换完整校验', async () => {
    // 固定调 1=C
    expect(midiToJianpuNote(60, { keyMode: 'fixed' })).toEqual({
      degree: 1,
      accidental: '',
      octaveDots: 0,
    });
    expect(midiToJianpuNote(61, { keyMode: 'fixed' })).toEqual({
      degree: 1,
      accidental: '#',
      octaveDots: 0,
    });
    expect(midiToJianpuNote(72, { keyMode: 'fixed' })).toEqual({
      degree: 1,
      accidental: '',
      octaveDots: 1,
    });
    expect(midiToJianpuNote(48, { keyMode: 'fixed' })).toEqual({
      degree: 1,
      accidental: '',
      octaveDots: -1,
    });
    expect(midiToJianpuNote(54, { keyMode: 'fixed' })).toEqual({
      degree: 4,
      accidental: '#',
      octaveDots: -1,
    });

    // 首调 G 大调（fifths = 1）：G4 -> 1(0点), F#4 -> 7(-1点)
    expect(midiToJianpuNote(67, { keyFifths: 1, keyMode: 'movable' })).toEqual({
      degree: 1,
      accidental: '',
      octaveDots: 0,
    });
    expect(midiToJianpuNote(66, { keyFifths: 1, keyMode: 'movable' })).toEqual({
      degree: 7,
      accidental: '',
      octaveDots: -1,
    });

    // 降 D 大调（fifths = -5）：半音优先用降号 b
    expect(midiToJianpuNote(62, { keyFifths: -5, keyMode: 'movable' })).toEqual({
      degree: 2,
      accidental: 'b',
      octaveDots: 0,
    });

    // 时值映射
    expect(durationBeatsToJianpuRhythm(2.0)).toEqual({
      dashes: 1,
      dotted: false,
      underlines: 0,
    });
    expect(durationBeatsToJianpuRhythm(1.5)).toEqual({
      dashes: 0,
      dotted: true,
      underlines: 0,
    });
    expect(durationBeatsToJianpuRhythm(0.5)).toEqual({
      dashes: 0,
      dotted: false,
      underlines: 1,
    });
    expect(durationBeatsToJianpuRhythm(0.25)).toEqual({
      dashes: 0,
      dotted: false,
      underlines: 2,
    });

    // 真实曲谱整曲转换（爱丽丝 106 小节 + 月光第三乐章 201 小节）
    const eliseXml = await loadDiskMxl('builtin-elise.mxl');
    const eliseParsed = parseMusicXml(eliseXml, { id: 'builtin-elise' });
    const eliseJianpu = buildJianpuScore(eliseParsed, 'fixed');
    expect(eliseJianpu.keyLabel).toBe('1=C');
    expect(eliseJianpu.measures).toHaveLength(eliseParsed.totalMeasures);
    expect(eliseJianpu.measures.some((m) => m.columns.some((c) => c.rightNotes.length > 0))).toBe(
      true
    );
    expect(eliseJianpu.measures.some((m) => m.columns.some((c) => c.leftNotes.length > 0))).toBe(
      true
    );

    const moonXml = await loadDiskMxl('builtin-moonlight-3.mxl');
    const moonParsed = parseMusicXml(moonXml, { id: 'builtin-moonlight-3' });
    const moonJianpuMovable = buildJianpuScore(moonParsed, 'movable');
    expect(moonJianpuMovable.keyLabel).toBe('1=E');
    expect(moonJianpuMovable.measures).toHaveLength(201);
  }, 15_000);

  it('6. 全年龄去标签审计：zh-CN / en-US / DEFAULT_USER_SETTINGS / GRADED_CURRICULUM 无任何“成人 / Adult”限定词', () => {
    const zhJson = JSON.stringify(zhCNMessages);
    const enJson = JSON.stringify(enUSMessages);

    expect(zhJson).not.toMatch(/成人/);
    expect(enJson).not.toMatch(/adult/i);
    expect(DEFAULT_USER_SETTINGS.userName).not.toMatch(/成人|adult/i);
    expect(DEFAULT_USER_SETTINGS.userName).toBe('钢琴练习者');

    expect(GRADED_CURRICULUM).toBe(ADULT_CURRICULUM);
    for (const stage of GRADED_CURRICULUM) {
      expect(stage.title).not.toMatch(/成人|adult/i);
      expect(stage.subtitle).not.toMatch(/成人|adult/i);
      expect(stage.stageGroup).not.toMatch(/成人|adult/i);
      expect(stage.focusSkill).not.toMatch(/成人|adult/i);
    }
  });

  it('7. 测评模式静音硬锁 & 鼓组保护 & 简谱模式切换互不干扰', () => {
    const fakeMasterGain = {
      gain: {
        value: 1,
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn((val: number) => {
          fakeMasterGain.gain.value = val;
        }),
        linearRampToValueAtTime: vi.fn((val: number) => {
          fakeMasterGain.gain.value = val;
        }),
      },
      connect: vi.fn(),
    };
    const fakeDestination = {};
    const fakeCtx = {
      state: 'running',
      currentTime: 1,
      resume: vi.fn(async () => {}),
      createGain: vi.fn(() => ({ ...fakeMasterGain })),
      createDynamicsCompressor: vi.fn(() => ({
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        attack: { value: 0 },
        release: { value: 0 },
        connect: vi.fn(),
      })),
      createWaveShaper: vi.fn(() => ({ curve: null, oversample: 'none', connect: vi.fn() })),
      createBiquadFilter: vi.fn(() => ({
        type: 'lowshelf',
        frequency: { value: 0 },
        Q: { value: 0 },
        gain: { value: 0, setTargetAtTime: vi.fn() },
        connect: vi.fn(),
      })),
      createConvolver: vi.fn(() => ({ buffer: null, connect: vi.fn() })),
      createBuffer: vi.fn((channels: number, len: number) => ({
        numberOfChannels: channels,
        length: len,
        getChannelData: () => new Float32Array(len),
      })),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      })),
      destination: fakeDestination,
    };

    const instInternal = engineRuntime.instrument as unknown as {
      ctx: unknown;
      masterGain: typeof fakeMasterGain;
    };
    instInternal.ctx = fakeCtx;
    instInternal.masterGain = fakeMasterGain;

    setActivePinia(createPinia());
    const instrumentStore = useInstrumentStore();
    const sessionStore = useSessionStore();
    const uiStore = useUiStore();

    // 乐器台切到打击乐鼓组并进入练琴鼓组保护：实际发声回退三角大钢琴，但保留鼓组主路由配置不篡改
    instrumentStore.selectPrimaryInstrument('percussion', false);
    expect(instrumentStore.routing.primaryInstrument).toBe('percussion');
    engineRuntime.instrument.setForceGrandPianoOnly(true);
    expect(engineRuntime.instrument.isForceGrandPianoOnly()).toBe(true);
    expect(engineRuntime.instrument.getEffectivePrimaryInstrument()).toBe('grand_piano');

    // 切换双手简谱 & 首调，再切入测评模式：静音硬锁必须彻底锁定为 0
    uiStore.setScoreNotationMode('jianpu');
    uiStore.setJianpuKeyMode('movable');
    expect(uiStore.scoreNotationMode).toBe('jianpu');
    expect(uiStore.jianpuKeyMode).toBe('movable');

    sessionStore.setMode('assessment');
    expect(sessionStore.isAudioOutputActive).toBe(false);
    expect(engineRuntime.instrument.isMuted()).toBe(true);
    expect(fakeMasterGain.gain.value).toBe(0);

    // 退出后恢复练琴，解除鼓组强制锁
    sessionStore.setMode('practice');
    engineRuntime.instrument.setForceGrandPianoOnly(false);
    expect(engineRuntime.instrument.isForceGrandPianoOnly()).toBe(false);
    expect(engineRuntime.instrument.getEffectivePrimaryInstrument()).toBe('percussion');
    uiStore.setScoreNotationMode('staff');
    uiStore.setJianpuKeyMode('fixed');
  });
});

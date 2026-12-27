import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LOCAL_SAMPLE_PACKS,
  type InstrumentId,
} from '../src/config/audio';
import { generateImpulseResponseData } from '../src/engine/audio/reverb';
import { BUILTIN_SCORES } from '../src/data/builtin-scores';
import { InstrumentAudioEngine } from '../src/engine/audio/instrument-engine';
import {
  MAX_ACTIVE_VOICES,
  computePianoReleaseSpec,
  computePlayerStereoPan,
  pickVoiceIndexToSteal,
  resolveVelocityLayerMix,
  type ActiveVoiceMeta,
} from '../src/engine/audio/piano-acoustics';
import {
  buildSyncopatedPedalActions,
  computeLegatoDurationMs,
  shapeExpressiveVelocity,
} from '../src/engine/midi/expressive-shaper';
import { MockBlePianoDriver } from '../src/engine/midi/mock-ble-driver';
import { parseMusicXml } from '../src/engine/score/musicxml-parser';
import type { ControlChangeEvent, ScoreNote } from '../src/engine/types';

function makeMockAudioContext() {
  const startedNoteBuffers: Array<{ duration?: number; length?: number }> = [];
  const gainNodes: Array<{ gain: { value: number }; connectedToDest: boolean }> = [];

  const createAudioParam = (initial = 0) => {
    const p = {
      value: initial,
      setValueAtTime: vi.fn((val: number) => {
        p.value = val;
      }),
      setTargetAtTime: vi.fn((val: number) => {
        p.value = val;
      }),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    };
    return p;
  };

  const dest = { __isDest: true } as unknown as AudioDestinationNode;

  const ctx = {
    currentTime: 1,
    sampleRate: 44100,
    state: 'running' as AudioContextState,
    destination: dest,
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    decodeAudioData: vi.fn(async () => ({ duration: 2.0 }) as AudioBuffer),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => ({
      numberOfChannels: channels,
      length,
      sampleRate,
      copyToChannel: vi.fn(),
    })),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null as (AudioBuffer & { length?: number }) | null,
        playbackRate: createAudioParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(() => {
          startedNoteBuffers.push({
            duration: src.buffer?.duration,
            length: src.buffer?.length,
          });
        }),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      return src;
    }),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass',
      frequency: createAudioParam(1000),
      Q: createAudioParam(1),
      gain: createAudioParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createStereoPanner: vi.fn(() => ({
      pan: createAudioParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createConvolver: vi.fn(() => ({
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: createAudioParam(-11),
      knee: createAudioParam(24),
      ratio: createAudioParam(2.2),
      attack: createAudioParam(0.012),
      release: createAudioParam(0.22),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createWaveShaper: vi.fn(() => ({
      curve: null as Float32Array | null,
      oversample: 'none',
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createGain: vi.fn(() => {
      const node = {
        gain: createAudioParam(1),
        connectedToDest: false,
        connect: vi.fn((target: unknown) => {
          if (target === dest) {
            node.connectedToDest = true;
          }
        }),
        disconnect: vi.fn(),
      };
      gainNodes.push(node);
      return node;
    }),
  } as unknown as AudioContext;

  return { ctx, startedNoteBuffers, gainNodes };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('v0.3 音乐厅级真钢音质与物理建模单测', () => {
  it('1. 3 力度层等功率交叉淡变：软中强全分段能量守恒，且支持仅 medium 就绪时安全降级', () => {
    const allLayers = ['soft', 'medium', 'loud'] as const;

    const p20 = resolveVelocityLayerMix(20, allLayers);
    expect(p20).toEqual([{ layer: 'soft', weight: 1 }]);

    const p52 = resolveVelocityLayerMix(52, allLayers);
    expect(p52).toHaveLength(2);
    expect(p52.map((m) => m.layer).sort()).toEqual(['medium', 'soft']);
    const power52 = p52.reduce((acc, m) => acc + m.weight * m.weight, 0);
    const sum52 = p52.reduce((acc, m) => acc + m.weight, 0);
    expect(power52).toBeCloseTo(1.0, 5);
    expect(sum52).toBeGreaterThan(1.0);
    expect(sum52).toBeLessThanOrEqual(Math.SQRT2 + 1e-5);

    const p78 = resolveVelocityLayerMix(78, allLayers);
    expect(p78).toEqual([{ layer: 'medium', weight: 1 }]);

    const p102 = resolveVelocityLayerMix(102, allLayers);
    expect(p102).toHaveLength(2);
    expect(p102.map((m) => m.layer).sort()).toEqual(['loud', 'medium']);
    const power102 = p102.reduce((acc, m) => acc + m.weight * m.weight, 0);
    expect(power102).toBeCloseTo(1.0, 5);

    const p122 = resolveVelocityLayerMix(122, allLayers);
    expect(p122).toEqual([{ layer: 'loud', weight: 1 }]);

    // 仅 medium 就绪（Phase 2 下载中）平滑安全降级
    for (const v of [20, 52, 78, 102, 122]) {
      expect(resolveVelocityLayerMix(v, ['medium'])).toEqual([{ layer: 'medium', weight: 1 }]);
    }
  });

  it('2. 分音域物理释放与高音无制音器区：低音 > 中音，MIDI >= 89 启用无制音自然余韵', () => {
    const bassLow = computePianoReleaseSpec(24, true);
    const bassUpper = computePianoReleaseSpec(45, true);
    const midC4 = computePianoReleaseSpec(60, true);
    const upperMid = computePianoReleaseSpec(84, true);
    const beforeUndamped = computePianoReleaseSpec(88, true);
    const trebleF6 = computePianoReleaseSpec(89, true);
    const trebleC8 = computePianoReleaseSpec(108, true);
    const nonGrandHigh = computePianoReleaseSpec(96, false);

    expect(bassLow.undamped).toBe(false);
    expect(bassLow.releaseSec).toBeGreaterThan(bassUpper.releaseSec);
    expect(bassUpper.releaseSec).toBeGreaterThan(midC4.releaseSec);
    expect(midC4.releaseSec).toBeGreaterThan(upperMid.releaseSec);
    expect(beforeUndamped.undamped).toBe(false);

    expect(trebleF6.undamped).toBe(true);
    expect(trebleC8.undamped).toBe(true);
    expect(nonGrandHigh.undamped).toBe(false);
  });

  it('3. 演奏者视角立体声场：低音负值偏左、C4 精准居中、高音正值偏右且不超过 ±0.26', () => {
    const panA0 = computePlayerStereoPan(21);
    const panC2 = computePlayerStereoPan(36);
    const panC4 = computePlayerStereoPan(60);
    const panC6 = computePlayerStereoPan(84);
    const panC8 = computePlayerStereoPan(108);

    expect(panA0).toBeLessThan(0);
    expect(panC2).toBeLessThan(0);
    expect(panA0).toBeLessThan(panC2);
    expect(panC4).toBe(0);
    expect(panC6).toBeGreaterThan(0);
    expect(panC8).toBeGreaterThan(panC6);
    for (const p of [panA0, panC2, panC4, panC6, panC8]) {
      expect(Math.abs(p)).toBeLessThanOrEqual(0.26);
    }
  });

  it('4. 智能复音抢占 (Voice Stealing)：超 56 声部优先淘汰最老已松键延音中音，保护按住的低音根音与最高旋律', () => {
    const voices: ActiveVoiceMeta[] = [];
    // Index 0: 按住的低音根音 A1 (MIDI 33)，最早按下但不应被优先抢占
    voices.push({ midi: 33, startedAt: 1.0, velocity: 90, held: true, sustained: false, released: false });
    // Index 1: 最老的已松键延音中音声部 C4 (MIDI 60) -> 应该成为首选淘汰目标！
    voices.push({ midi: 60, startedAt: 1.5, velocity: 72, held: false, sustained: true, released: false });
    // 填充 55 个较新的延音中音声部（总计 > 56）
    for (let i = 0; i < 55; i++) {
      voices.push({
        midi: 52 + (i % 18),
        startedAt: 2.0 + i * 0.05,
        velocity: 78,
        held: i > 45,
        sustained: i <= 45,
        released: false,
      });
    }
    // Index 57: 按住的最高主旋律音 E6 (MIDI 88)
    voices.push({ midi: 88, startedAt: 1.2, velocity: 102, held: true, sustained: false, released: false });

    expect(voices.length).toBeGreaterThan(MAX_ACTIVE_VOICES);
    const victim = pickVoiceIndexToSteal(voices);
    expect(victim).toBe(1);
    expect(victim).not.toBe(0);
    expect(victim).not.toBe(voices.length - 1);
  });

  it('5. 音乐化示范整形：右手旋律力度显著高于左手伴奏、同音复击留出换气间隙、自动踏板停播时干净归零', () => {
    const parsed = parseMusicXml(BUILTIN_SCORES[0].musicXml, { id: 'shaper-twinkle' });
    const rhVels: number[] = [];
    const lhVels: number[] = [];

    for (const note of parsed.notes) {
      const sameStepRh = parsed.notes
        .filter((n) => n.stepIndex === note.stepIndex && n.hand === 'right')
        .map((n) => n.midi);
      const maxRh = sameStepRh.length > 0 ? Math.max(...sameStepRh) : null;
      const shaped = shapeExpressiveVelocity({
        note: note as ScoreNote,
        stepRightHandMaxMidi: maxRh,
        rightHandNoteCount: sameStepRh.length,
        beatInMeasure: note.beatStart % parsed.timeSignature.beats,
        beatsPerBar: parsed.timeSignature.beats,
        profile: 'accurate',
      });
      if (note.hand === 'right') rhVels.push(shaped);
      else lhVels.push(shaped);
    }

    const avgRh = rhVels.reduce((a, b) => a + b, 0) / Math.max(1, rhVels.length);
    const avgLh = lhVels.reduce((a, b) => a + b, 0) / Math.max(1, lhVels.length);
    expect(avgRh).toBeGreaterThan(avgLh + 14);

    // 同音连击留白：相邻相同 MIDI 音距 500ms，实得 duration 应 <= 500 - 32 = 468ms
    const legatoGapDur = computeLegatoDurationMs(0.5, 1.0, 1000, 1500, 'accurate');
    expect(legatoGapDur).toBeLessThanOrEqual(468);
    expect(legatoGapDur).toBeGreaterThanOrEqual(440);

    // 智能滞后换踏板队列首尾闭合（结束一定归零）
    const pedalQueue = buildSyncopatedPedalActions([180, 2180, 4180], 6200);
    expect(pedalQueue[0].value).toBe(127);
    expect(pedalQueue.some((p) => p.delayMs === 2180 && p.value === 0)).toBe(true);
    expect(pedalQueue.some((p) => p.delayMs === 2215 && p.value === 127)).toBe(true);
    expect(pedalQueue[pedalQueue.length - 1].value).toBe(0);

    // MockBlePianoDriver 停止时必补发 CC64=0
    vi.useFakeTimers();
    const ccEvents: ControlChangeEvent[] = [];
    const driver = new MockBlePianoDriver(
      () => {},
      (cc) => ccEvents.push(cc)
    );
    driver.connect();
    driver.startPlayback(parsed, {
      profile: 'accurate',
      initialDelayMs: 50,
      enableAutoPedal: true,
    });
    vi.advanceTimersByTime(500);
    expect(ccEvents.some((c) => c.controller === 64 && c.value === 127)).toBe(true);
    driver.stop();
    expect(ccEvents[ccEvents.length - 1]).toMatchObject({ controller: 64, value: 0 });
  });

  it('6. 测评模式静音硬锁回归：切换音色性格、踩放踏板、完成多力度加载与调用发声均零漏声', async () => {
    const { ctx, startedNoteBuffers, gainNodes } = makeMockAudioContext();
    const mockWin = {
      AudioContext: vi.fn(function MockAudioContext() {
        return ctx;
      }),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
    vi.stubGlobal('window', mockWin);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(128),
      }))
    );

    const engine = new InstrumentAudioEngine();
    // 1. 先加载 3 力度层 + 踏板采样，随后立刻锁死静音进入测评态
    engine.unlockSync();
    await engine.unlock();
    for (let i = 0; i < 15 && !engine.getStatusSnapshot().hdLayersReady; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }

    engine.setMuted(true);
    const countBeforeMutedOps = startedNoteBuffers.length;

    // 2. 在静音硬锁下执行音色性格切换、踩放踏板、二次解锁与各类发声调用
    engine.unlockSync();
    engine.setToneProfile('warm');
    engine.setToneProfile('bright');
    engine.setSustain(true);
    engine.setSustain(false);
    engine.noteOn(60, 110);
    engine.noteOn(92, 95);
    engine.playDemoNote(64, 0.5, 100);
    engine.previewInstrumentChord('grand_piano');

    // 验证仅有末端直连 destination 的 masterGain 始终严格锁死为 0，且没有任何采样/发声节点启动
    const masterNode = gainNodes.find((g) => g.connectedToDest);
    expect(masterNode).toBeDefined();
    expect(masterNode?.gain.value).toBe(0);
    expect(engine.isMuted()).toBe(true);
    expect(startedNoteBuffers.length).toBe(countBeforeMutedOps);
    engine.dispose();
  });

  it('7. 静态采样与真实厅堂 IR / 释键采样完整性校验：manifest v3、5 套键盘加密真采样、4 个真实 IR 与 6 个释键采样存在于磁盘且总体积 <= 22 MB', () => {
    const samplesRoot = path.resolve(__dirname, '../public/samples');
    const manifestPath = path.join(samplesRoot, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    // 确认外采鼓组目录仍保持删除（打击乐纯 Web Audio 合成）
    expect(fs.existsSync(path.join(samplesRoot, 'percussion'))).toBe(false);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
      version: number;
      instruments: Record<
        string,
        {
          velocityLayers?: Record<string, { subDir: string; notes: Record<string, string> }>;
          releaseSamples?: Record<string, string>;
          pedals?: { down: string; up?: string };
          notes?: Record<string, string>;
        }
      >;
      ir?: Record<string, string>;
    };

    expect(manifest.version).toBe(3);
    expect(manifest.ir).toBeDefined();
    expect(manifest.instruments.percussion).toBeUndefined();
    expect(LOCAL_SAMPLE_PACKS.percussion.slots ?? []).toHaveLength(0);

    const assertMp3Valid = (relPath: string, minBytes = 1024) => {
      const abs = path.join(samplesRoot, relPath);
      expect(fs.existsSync(abs), `Missing sample file: ${abs}`).toBe(true);
      const stat = fs.statSync(abs);
      expect(stat.size, `Too small sample file: ${abs}`).toBeGreaterThan(minBytes);
      return stat.size;
    };

    let sampleBytes = 0;

    // 校验 4 个真实开源音乐厅实录 IR 文件存在且 > 2048 B
    for (const preset of ['studio', 'hall', 'concert', 'golden'] as const) {
      const rel = manifest.ir?.[preset];
      expect(rel, `Missing IR preset in manifest: ${preset}`).toBe(`ir/${preset}.mp3`);
      sampleBytes += assertMp3Valid(rel!, 2048);
    }

    // 校验 5 套键盘乐器真采样包与磁盘文件一一对应
    const pitchedIds: InstrumentId[] = [
      'grand_piano',
      'electric_piano',
      'strings',
      'organ',
      'celesta',
    ];
    for (const id of pitchedIds) {
      const pack = LOCAL_SAMPLE_PACKS[id];
      const manifestInst = manifest.instruments[id];
      expect(manifestInst, `Missing instrument in manifest: ${id}`).toBeDefined();

      if (pack.velocityLayers) {
        expect(pack.velocityLayers.length).toBe(3);
        for (const layer of pack.velocityLayers) {
          const manifestLayer = manifestInst.velocityLayers?.[layer.id];
          expect(manifestLayer, `Missing velocity layer ${layer.id} in manifest`).toBeDefined();
          expect(manifestLayer?.subDir).toBe(layer.subDir);
          const files = Object.values(layer.notes);
          expect(files.length).toBeGreaterThanOrEqual(25);
          expect(files.length).toBeLessThanOrEqual(29);
          for (const [midiKey, f] of Object.entries(layer.notes)) {
            expect(manifestLayer?.notes[midiKey]).toBe(f);
            sampleBytes += assertMp3Valid(path.join(id, layer.subDir, f));
          }
        }
      }
      if (pack.releaseSamples) {
        const relEntries = Object.entries(pack.releaseSamples);
        expect(relEntries.length).toBeGreaterThanOrEqual(6);
        for (const [midiKey, f] of relEntries) {
          expect(manifestInst.releaseSamples?.[midiKey]).toBe(f);
          sampleBytes += assertMp3Valid(path.join(id, f), 1024);
        }
      }
      if (pack.pedals) {
        expect(manifestInst.pedals?.down).toBe(pack.pedals.down);
        sampleBytes += assertMp3Valid(path.join(id, pack.pedals.down));
        if (pack.pedals.up) {
          expect(manifestInst.pedals?.up).toBe(pack.pedals.up);
          sampleBytes += assertMp3Valid(path.join(id, pack.pedals.up));
        }
      }
      if (pack.notes && !pack.velocityLayers) {
        expect(Object.keys(pack.notes).length).toBeGreaterThanOrEqual(17);
        for (const [midiKey, f] of Object.entries(pack.notes)) {
          expect(manifestInst.notes?.[midiKey]).toBe(f);
          sampleBytes += assertMp3Valid(path.join(id, f));
        }
      }
    }

    // 校验纯算法立体声冲激响应兜底正常工作
    const irConcert = generateImpulseResponseData(44100, 'concert');
    expect(irConcert).not.toBeNull();
    expect(irConcert!.left.length).toBeGreaterThan(20_000);
    expect(irConcert!.left.some((v) => Math.abs(v) > 0.001)).toBe(true);

    // 控制全量真采样 + IR + 释键采样体积 <= 22 MB
    const totalMb = sampleBytes / (1024 * 1024);
    expect(totalMb).toBeLessThanOrEqual(22);
    expect(totalMb).toBeGreaterThan(8);
  });
});

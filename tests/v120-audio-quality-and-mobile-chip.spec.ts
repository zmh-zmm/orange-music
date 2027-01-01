// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LOCAL_SAMPLE_PACKS,
  PIANO_TONE_PROFILE_EQ,
  REVERB_PRESETS,
} from '../src/config/audio';
import { APP_CONFIG } from '../src/config/app';
import {
  InstrumentAudioEngine,
  createSoftClipperCurve,
  isLowMemoryOrMobileDevice,
} from '../src/engine/audio/instrument-engine';
import { computeVelocityGainAndCutoff } from '../src/engine/audio/local-sampler';

const ROOT = path.resolve(__dirname, '..');

/**
 * 解析本地 MP3 文件中首个有效 MPEG1 Layer III 帧头的比特率（kbps）
 * 自动跳过 ID3v2 与 Xing/Info VBR 标签帧
 */
function readMp3BitrateKbps(filePath: string): number {
  const buf = fs.readFileSync(filePath);
  const BITRATE_TABLE_MPEG1_L3 = [
    0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
  ];

  let offset = 0;
  if (
    buf.length >= 10 &&
    buf[0] === 0x49 &&
    buf[1] === 0x44 &&
    buf[2] === 0x33
  ) {
    const tagSize =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    offset = 10 + tagSize;
  }

  const foundBitrates: number[] = [];
  for (let i = offset; i < buf.length - 4 && foundBitrates.length < 4; i++) {
    if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) {
      const mpegVersion = (buf[i + 1] >> 3) & 0x03; // 3 = MPEG1
      const layer = (buf[i + 1] >> 1) & 0x03; // 1 = Layer III
      const brIdx = (buf[i + 2] >> 4) & 0x0f;
      const srIdx = (buf[i + 2] >> 2) & 0x03;
      if (mpegVersion === 3 && layer === 1 && brIdx > 0 && brIdx < 15 && srIdx < 3) {
        const kbps = BITRATE_TABLE_MPEG1_L3[brIdx];
        if (kbps > 0) {
          foundBitrates.push(kbps);
          // Skip likely Xing frame if first frame
          const sampleRates = [44100, 48000, 32000];
          const sr = sampleRates[srIdx];
          const padding = (buf[i + 2] >> 1) & 0x01;
          const frameLen = Math.floor((144 * kbps * 1000) / sr) + padding;
          if (frameLen > 4) {
            i += frameLen - 1;
          }
        }
      }
    }
  }

  if (foundBitrates.length === 0) {
    throw new Error(`No valid MPEG1 Layer III frame found in ${filePath}`);
  }
  return foundBitrates[foundBitrates.length - 1];
}

function makeRichMockAudioContext() {
  const startedSources: Array<{ bufferDuration?: number; playbackRate: number }> = [];
  const gainNodes: Array<{ gain: { value: number }; connectedToDest: boolean }> = [];
  let currentTime = 1.0;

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
    get currentTime() {
      return currentTime;
    },
    set currentTime(v: number) {
      currentTime = v;
    },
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
        buffer: null as AudioBuffer | null,
        playbackRate: createAudioParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(() => {
          startedSources.push({
            bufferDuration: src.buffer?.duration,
            playbackRate: src.playbackRate.value,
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
      threshold: createAudioParam(-4),
      knee: createAudioParam(18),
      ratio: createAudioParam(1.8),
      attack: createAudioParam(0.015),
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
    createChannelSplitter: vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createAnalyser: vi.fn(() => ({
      fftSize: 256,
      getFloatTimeDomainData: vi.fn((arr: Float32Array) => {
        arr.fill(0.25);
      }),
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
  };

  return { ctx: ctx as unknown as AudioContext, advanceTime: (sec: number) => (currentTime += sec), startedSources, gainNodes };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('v1.2.0 Audio Quality Remaster, DSP Refactor & Mobile Filter Chip Fix', () => {
  it('1. 真实磁盘 MP3 码率硬校验：三角钢琴 >= 160 kbps（192 kbps）且 4 款副音色采样点 >= 17', () => {
    const layers = ['soft', 'medium', 'loud'] as const;
    const notes = ['A0', 'C2', 'C3', 'C4', 'C5'] as const;
    for (const layer of layers) {
      for (const note of notes) {
        const filePath = path.join(ROOT, 'public/samples/grand_piano', layer, `${note}.mp3`);
        expect(fs.existsSync(filePath), `Missing ${filePath}`).toBe(true);
        const kbps = readMp3BitrateKbps(filePath);
        expect(kbps, `${layer}/${note}.mp3 bitrate`).toBeGreaterThanOrEqual(160);
      }
    }

    for (const instId of ['electric_piano', 'strings', 'organ', 'celesta'] as const) {
      const count = Object.keys(LOCAL_SAMPLE_PACKS[instId].notes ?? {}).length;
      expect(count, `${instId} sample points`).toBeGreaterThanOrEqual(17);
    }

    // 真实 IR 文件码率检查
    for (const preset of ['studio', 'hall', 'concert', 'golden'] as const) {
      const irPath = path.join(ROOT, 'public/samples/ir', `${preset}.mp3`);
      expect(fs.existsSync(irPath)).toBe(true);
      expect(readMp3BitrateKbps(irPath)).toBeGreaterThanOrEqual(160);
    }
  });

  it('2. 低音母带净化校验：EQ 曲线、混响高通 >= 260 Hz 与软削波阈值 >= 0.92', () => {
    expect(PIANO_TONE_PROFILE_EQ.balanced.lowShelfDb).toBe(0);
    expect(PIANO_TONE_PROFILE_EQ.balanced.mudCutDb).toBeLessThan(0);
    expect(PIANO_TONE_PROFILE_EQ.balanced.midPeakDb).toBeGreaterThanOrEqual(0);
    expect(PIANO_TONE_PROFILE_EQ.warm.mudCutDb).toBeLessThan(0);
    expect(PIANO_TONE_PROFILE_EQ.bright.mudCutDb).toBeLessThan(0);

    const studioPreset = REVERB_PRESETS.find((r) => r.id === 'studio');
    expect(studioPreset?.defaultWet).toBe(0.18);

    const reverbSrc = fs.readFileSync(path.join(ROOT, 'src/engine/audio/reverb.ts'), 'utf8');
    const hpfMatch = reverbSrc.match(/wetHighpass\.frequency\.setValueAtTime\((\d+)/);
    expect(hpfMatch).not.toBeNull();
    expect(Number(hpfMatch?.[1])).toBeGreaterThanOrEqual(260);

    const curve = createSoftClipperCurve(1024);
    // Find sample closest to x = 0.92 -> strictly linear (no premature compression)
    let closestIdx = 0;
    let closestDist = Infinity;
    for (let i = 0; i < curve.length; i++) {
      const x = (i * 2) / (curve.length - 1) - 1;
      const d = Math.abs(x - 0.92);
      if (d < closestDist) {
        closestDist = d;
        closestIdx = i;
      }
    }
    const xAt = (closestIdx * 2) / (curve.length - 1) - 1;
    expect(curve[closestIdx]).toBeCloseTo(xAt, 5);
  });

  it('3. 起音瞬态与高频通透：多力度中强触键 cutoff >= 16000 Hz，低音不闷于中音，淡入 <= 0.001s', () => {
    const midStrong = computeVelocityGainAndCutoff(88, 1.0, true, 60);
    const bassStrong = computeVelocityGainAndCutoff(88, 1.0, true, 36);
    const softTouch = computeVelocityGainAndCutoff(30, 1.0, true, 60);
    expect(midStrong.cutoffHz).toBeGreaterThanOrEqual(16000);
    expect(bassStrong.cutoffHz).toBeGreaterThanOrEqual(midStrong.cutoffHz);
    expect(softTouch.cutoffHz).toBeGreaterThanOrEqual(4800);
    expect(softTouch.cutoffHz).toBeLessThanOrEqual(12000);

    const samplerSrc = fs.readFileSync(
      path.join(ROOT, 'src/engine/audio/local-sampler.ts'),
      'utf8'
    );
    const rampMatch = samplerSrc.match(/linearRampToValueAtTime\(targetPartGain,\s*now\s*\+\s*(0\.\d+)\)/);
    expect(rampMatch).not.toBeNull();
    expect(Number(rampMatch?.[1])).toBeLessThanOrEqual(0.001);
  });

  it('4. 释键声触发与测评硬静音零漏声（含峰值表恒为 0）', async () => {
    const { ctx, advanceTime, startedSources, gainNodes } = makeRichMockAudioContext();
    vi.stubGlobal('window', {
      AudioContext: vi.fn(function MockAudioContext() {
        return ctx;
      }),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'audio/mpeg' }),
        arrayBuffer: async () => new ArrayBuffer(128),
      }))
    );

    const engine = new InstrumentAudioEngine();
    engine.unlockSync();
    await engine.unlock();
    for (let i = 0; i < 40 && !engine.getStatusSnapshot().hdLayersReady; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }

    // Normal note hold >= 0.06s then release -> triggers extra release sample source node
    const beforeNote = startedSources.length;
    engine.noteOn(60, 80);
    const afterOn = startedSources.length;
    expect(afterOn).toBeGreaterThan(beforeNote);
    advanceTime(0.25);
    engine.noteOff(60);
    expect(startedSources.length).toBeGreaterThan(afterOn);

    // Non-muted peak meter returns real measured values
    const livePeak = engine.getMasterPeakLevels();
    expect(livePeak.left).toBeGreaterThan(0);

    // Enable assessmentHardMute -> zero new nodes on noteOn/release/pedal/EQ/IR, peak meter strictly {0,0}
    engine.setAssessmentHardMute(true);
    engine.setMuted(false); // must be ignored under hard lock!
    expect(engine.isMuted()).toBe(true);
    const masterNode = gainNodes.find((g) => g.connectedToDest);
    expect(masterNode?.gain.value).toBe(0);
    expect(engine.getMasterPeakLevels()).toEqual({ left: 0, right: 0 });

    const beforeMuted = startedSources.length;
    engine.noteOn(64, 100);
    advanceTime(0.3);
    engine.noteOff(64);
    engine.setSustain(true);
    engine.setSustain(false);
    engine.setCustomEqOffset({ lowDb: 4, midDb: -2, highDb: 3 });
    engine.setReverb('golden', 0.6);
    expect(startedSources.length).toBe(beforeMuted);
    expect(engine.getMasterPeakLevels()).toEqual({ left: 0, right: 0 });
    engine.dispose();
  });

  it('5. 解除手机单层力度枷锁：390px + 4GB RAM 返回 false；仅 <= 2GB 返回 true', () => {
    const origInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(navigator, 'deviceMemory', { value: 4, configurable: true });
    expect(isLowMemoryOrMobileDevice()).toBe(false);

    Object.defineProperty(navigator, 'deviceMemory', { value: 2, configurable: true });
    expect(isLowMemoryOrMobileDevice()).toBe(true);

    Object.defineProperty(navigator, 'deviceMemory', { value: undefined, configurable: true });
    expect(isLowMemoryOrMobileDevice()).toBe(false);

    Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
  });

  it('6. 第二棒混音台预留 API 契约：边界钳制与状态读取', () => {
    const engine = new InstrumentAudioEngine();
    expect(engine.getCustomEqOffset()).toEqual({ lowDb: 0, midDb: 0, highDb: 0 });
    engine.setCustomEqOffset({ lowDb: 12, midDb: -9, highDb: 3.5 });
    expect(engine.getCustomEqOffset()).toEqual({ lowDb: 6, midDb: -6, highDb: 3.5 });

    expect(engine.getChannelGains()).toEqual({ primary: 1, secondary: 1, track1: 1, track2: 1 });
    engine.setChannelGains({ primary: 2.5, secondary: -0.3, track2: 0.8 });
    expect(engine.getChannelGains()).toEqual({
      primary: 1.5,
      secondary: 0,
      track1: 1,
      track2: 0.8,
    });

    expect(engine.getMechanicalNoiseLevels()).toEqual({ releaseGain: 0.55, pedalGain: 0.5 });
    engine.setMechanicalNoiseLevels({ releaseGain: 3.0, pedalGain: -1 });
    expect(engine.getMechanicalNoiseLevels()).toEqual({ releaseGain: 1.5, pedalGain: 0 });
    engine.dispose();
  });

  it('7. 手机筛选胶囊防 GPU 撕裂回归与 v1.2.0 版本/缓存同步校验', () => {
    const libSrc = fs.readFileSync(path.join(ROOT, 'src/views/LibraryView.vue'), 'utf8');
    const rowIdx = libSrc.indexOf('data-testid="mobile-filter-chips-row"');
    expect(rowIdx).toBeGreaterThan(-1);
    const chipBlock = libSrc.slice(rowIdx, rowIdx + 900);
    expect(chipBlock).toContain('isolate');
    expect(chipBlock).toContain('overflow-hidden');
    expect(chipBlock).not.toContain('transition-all');
    expect(chipBlock).not.toContain('press-feedback');
    expect(chipBlock).not.toContain('boxShadow');

    const viteSrc = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteSrc).toContain("orange-music-local-samples-v3");
    expect(viteSrc).toContain('maxEntries: 360');

    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.4');
    expect(APP_CONFIG.version).toBe('v1.3.4');

    const notices = fs.readFileSync(path.join(ROOT, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8');
    expect(notices).toContain('v1.3.4');
    expect(notices).toContain('HybridReverb2');
    expect(notices).toContain('CC-BY-SA 4.0');
  });
});

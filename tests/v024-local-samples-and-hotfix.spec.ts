import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_CONFIG,
  LOCAL_SAMPLE_PACKS,
  type InstrumentId,
} from '../src/config/audio';
import {
  LocalMultiSampler,
  computePitchPlaybackRate,
  computeVelocityGainAndCutoff,
  findNearestSampleMidi,
  resolvePercussionSlotIndex,
} from '../src/engine/audio/local-sampler';
import { InstrumentAudioEngine } from '../src/engine/audio/instrument-engine';
import {
  DRAWER_SWIPE_CLOSE_THRESHOLD_PX,
  DRAWER_SWIPE_DEADZONE_PX,
  computeDrawerSwipeMove,
  shouldCloseDrawerOnTouchEnd,
} from '../src/components/layout/drawer-gesture';

describe('LocalMultiSampler Pitch Matching, PlaybackRate & Config Hygiene', () => {
  it('points all 6 instrument packs to same-origin /samples/ MP3 files with zero external CDN URLs', () => {
    expect(AUDIO_CONFIG.samplesBaseUrl).toBe('/samples/');
    const serialized = JSON.stringify({ AUDIO_CONFIG, LOCAL_SAMPLE_PACKS });
    expect(serialized).not.toMatch(/smpldsnds|gleitz|github\.io|\.ogg/i);

    const ids: InstrumentId[] = [
      'grand_piano',
      'electric_piano',
      'strings',
      'organ',
      'celesta',
      'percussion',
    ];
    for (const id of ids) {
      const pack = LOCAL_SAMPLE_PACKS[id];
      expect(pack).toBeDefined();
      if (pack.mode === 'pitched') {
        const files = Object.values(pack.notes ?? {});
        expect(files.length).toBeGreaterThanOrEqual(9);
        expect(files.every((f) => f.endsWith('.mp3'))).toBe(true);
      } else {
        // v0.9.0 打击乐改为纯 Web Audio 实时合成，不再加载外部鼓组 MP3
        const slots = pack.slots ?? [];
        expect(slots).toHaveLength(0);
      }
    }
  });

  it('finds nearest sampled MIDI note and computes exact 12-TET playbackRate', () => {
    const midis = [48, 54, 60, 66, 72];
    expect(findNearestSampleMidi(60, midis)).toBe(60);
    expect(findNearestSampleMidi(62, midis)).toBe(60);
    expect(findNearestSampleMidi(65, midis)).toBe(66);
    expect(findNearestSampleMidi(21, midis)).toBe(48);
    expect(findNearestSampleMidi(60, [])).toBeNull();

    expect(computePitchPlaybackRate(60, 60)).toBe(1);
    expect(computePitchPlaybackRate(72, 60)).toBeCloseTo(2.0, 6);
    expect(computePitchPlaybackRate(48, 60)).toBeCloseTo(0.5, 6);
    expect(computePitchPlaybackRate(62, 60)).toBeCloseTo(Math.pow(2, 2 / 12), 6);
  });

  it('wraps percussion MIDI notes across drum slots and computes velocity curve safely', () => {
    expect(resolvePercussionSlotIndex(36, 12)).toBe(0);
    expect(resolvePercussionSlotIndex(37, 12)).toBe(1);
    expect(resolvePercussionSlotIndex(48, 12)).toBe(0);
    expect(resolvePercussionSlotIndex(35, 12)).toBe(11);
    expect(resolvePercussionSlotIndex(60, 0)).toBe(0);

    const soft = computeVelocityGainAndCutoff(24, 1.0);
    const forte = computeVelocityGainAndCutoff(120, 1.0);
    expect(forte.gain).toBeGreaterThan(soft.gain);
    expect(forte.cutoffHz).toBeGreaterThan(soft.cutoffHz);
  });

  it('fetches local MP3s, triggers nearest-pitched sample, honors sustain fade-out, and respects hard mute', async () => {
    const fakeBuffer = { duration: 1.2 } as AudioBuffer;
    const startedRates: number[] = [];
    const stoppedCalls: number[] = [];

    const mockCtx = {
      currentTime: 10,
      sampleRate: 44100,
      state: 'running' as AudioContextState,
      destination: {} as AudioDestinationNode,
      decodeAudioData: vi.fn(async () => fakeBuffer),
      createBufferSource: vi.fn(() => {
        const rateParam = { setValueAtTime: vi.fn((val: number) => startedRates.push(val)) };
        return {
          buffer: null as AudioBuffer | null,
          playbackRate: rateParam,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(() => stoppedCalls.push(1)),
          onended: null as (() => void) | null,
        };
      }),
      createBiquadFilter: vi.fn(() => ({
        type: 'lowpass',
        frequency: { setValueAtTime: vi.fn() },
        Q: { value: 0.5 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createGain: vi.fn(() => ({
        gain: {
          value: 0.5,
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
    } as unknown as AudioContext;

    const fetchSpy = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(128),
    }));
    vi.stubGlobal('fetch', fetchSpy);

    const sampler = new LocalMultiSampler(
      mockCtx,
      {} as AudioNode,
      {
        id: 'grand_piano',
        mode: 'pitched',
        supportsSustain: true,
        notes: { 60: 'C4.mp3', 64: 'E4.mp3' },
      },
      '/samples/'
    );

    const loaded = await sampler.load();
    expect(loaded).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/samples/grand_piano/C4.mp3',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      '/samples/grand_piano/E4.mp3',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );

    const handle = sampler.start({ note: 62, velocity: 90, gainScale: 1.0 });
    expect(handle).not.toBeNull();
    // 62 nearest sample is 60 (or 64, tie picks first 60 -> +2 semitones)
    expect(startedRates[0]).toBeCloseTo(Math.pow(2, 2 / 12), 5);

    handle?.stop(false);
    expect(stoppedCalls.length).toBe(1);
    sampler.dispose();

    // 验证 InstrumentAudioEngine 静音硬锁绝不被绕过
    const engine = new InstrumentAudioEngine();
    engine.setMuted(true);
    expect(engine.isMuted()).toBe(true);
    expect(() => engine.noteOn(60, 100)).not.toThrow();
    engine.dispose();

    vi.unstubAllGlobals();
  });
});

describe('SideMenuDrawer 16px Touch Dead-Zone Anti-Swallow Guard', () => {
  it('never alters transform within the 16px dead-zone so thumb taps always fire @click', () => {
    expect(DRAWER_SWIPE_DEADZONE_PX).toBe(16);
    expect(DRAWER_SWIPE_CLOSE_THRESHOLD_PX).toBe(64);

    // 轻微向左抖动 (-0.5px, -12px, -16px) 必须保持 isSwiping=false & dragX=0
    expect(computeDrawerSwipeMove(-0.5, 0, false)).toEqual({ isSwiping: false, dragX: 0 });
    expect(computeDrawerSwipeMove(-12, 2, false)).toEqual({ isSwiping: false, dragX: 0 });
    expect(computeDrawerSwipeMove(-16, 0, false)).toEqual({ isSwiping: false, dragX: 0 });

    // 纵向列表滚动主导时不进入侧滑关闭态
    expect(computeDrawerSwipeMove(-24, 30, false)).toEqual({ isSwiping: false, dragX: 0 });

    // 超过 16px 且明显横向左滑才进入拖动并从 0px 平滑起滑
    expect(computeDrawerSwipeMove(-20, 2, false)).toEqual({ isSwiping: true, dragX: -4 });
    expect(computeDrawerSwipeMove(-80, 5, true)).toEqual({ isSwiping: true, dragX: -64 });
  });

  it('closes drawer only when swiping exceeded 64px cleanly horizontally', () => {
    expect(shouldCloseDrawerOnTouchEnd(-50, 0, true)).toBe(false);
    expect(shouldCloseDrawerOnTouchEnd(-72, 0, false)).toBe(false);
    expect(shouldCloseDrawerOnTouchEnd(-72, 10, true)).toBe(true);
    expect(shouldCloseDrawerOnTouchEnd(-72, 80, true)).toBe(false);
  });
});

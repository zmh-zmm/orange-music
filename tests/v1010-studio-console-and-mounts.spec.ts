// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { APP_CONFIG } from '../src/config/app';
import {
  DEFAULT_MEMORY_PRESETS,
  LOCAL_SAMPLE_PACKS,
  type InstrumentPresetConfig,
} from '../src/config/audio';
import {
  StereoConvolutionReverb,
  generateImpulseResponseData,
} from '../src/engine/audio/reverb';
import type { RecordingSession } from '../src/engine/types';
import { useMessages } from '../src/i18n';
import { practiceRepository } from '../src/storage/repository';
import { engineRuntime } from '../src/stores/device';
import { useInstrumentStore } from '../src/stores/instrument';
import { useLibraryStore } from '../src/stores/library';
import InstrumentView from '../src/views/InstrumentView.vue';
import RecordingsView from '../src/views/RecordingsView.vue';

const ROOT = resolve(__dirname, '..');

function createMockAudioContext(sampleRate = 48000) {
  const convolvers: Array<{
    id: number;
    buffer: AudioBuffer | null;
    bufferSetCount: number;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const gains: Array<{
    gain: {
      value: number;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      setTargetAtTime: ReturnType<typeof vi.fn>;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const makeParam = (initial = 1) => ({
    value: initial,
    setValueAtTime: vi.fn(function (this: { value: number }, v: number) {
      this.value = v;
    }),
    linearRampToValueAtTime: vi.fn(function (this: { value: number }, v: number) {
      this.value = v;
    }),
    setTargetAtTime: vi.fn(function (this: { value: number }, v: number) {
      this.value = v;
    }),
    cancelScheduledValues: vi.fn(),
  });

  const ctx = {
    currentTime: 0,
    sampleRate,
    createGain: vi.fn(() => {
      const node = {
        gain: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    }),
    createConvolver: vi.fn(() => {
      let buf: AudioBuffer | null = null;
      const node = {
        id: convolvers.length,
        bufferSetCount: 0,
        get buffer() {
          return buf;
        },
        set buffer(next: AudioBuffer | null) {
          buf = next;
          node.bufferSetCount += 1;
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      convolvers.push(node);
      return node;
    }),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass',
      frequency: makeParam(1000),
      Q: makeParam(1),
      gain: makeParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBuffer: vi.fn((channels: number, length: number, rate: number) => ({
      numberOfChannels: channels,
      length,
      sampleRate: rate,
      copyToChannel: vi.fn(),
    })),
  };

  return { ctx: ctx as unknown as AudioContext, convolvers, gains };
}

function createTestRouter(initialPath = '/instrument') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/practice', component: { template: '<div />' } },
      { path: '/instrument', component: InstrumentView },
      { path: '/recordings', component: RecordingsView },
    ],
  });
  void router.push(initialPath);
  return router;
}

describe('v1.0.10 Studio Console Polish, Reverb A/B & Real Component Mounts', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    engineRuntime.instrument.setAssessmentHardMute(false);
    engineRuntime.instrument.setMuted(false);
    engineRuntime.instrument.stopAll(true);
  });

  it('1. StereoConvolutionReverb: 无种子碰撞、48kHz 采样率归一化、双 Convolver A/B 静音切档与无拉链调 Wet', () => {
    // 1.1 'studio' 与 'golden' 同为 6 字符，FNV-1a 哈希保证早反射/噪声波形完全不同
    const irStudio = generateImpulseResponseData(44100, 'studio');
    const irGolden = generateImpulseResponseData(44100, 'golden');
    expect(irStudio).not.toBeNull();
    expect(irGolden).not.toBeNull();
    let diffCount = 0;
    const minLen = Math.min(irStudio!.left.length, irGolden!.left.length, 4000);
    for (let i = 0; i < minLen; i++) {
      if (Math.abs(irStudio!.left[i] - irGolden!.left[i]) > 1e-6) {
        diffCount += 1;
      }
    }
    expect(diffCount).toBeGreaterThan(500);

    // 1.2 48000Hz 采样率归一化且峰值控制在 <= 0.85
    const ir48k = generateImpulseResponseData(48000, 'concert');
    expect(ir48k).not.toBeNull();
    expect(ir48k!.sampleRate).toBe(48000);
    expect(ir48k!.left.length).toBe(Math.round(48000 * 2.2));
    let peak = 0;
    for (let i = 0; i < ir48k!.left.length; i++) {
      peak = Math.max(peak, Math.abs(ir48k!.left[i]), Math.abs(ir48k!.right[i]));
    }
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThanOrEqual(0.851);

    // 1.3 双 Convolver A/B 交叉淡变：切换 preset 只写入非激活槽位，绝不同步覆写激活槽位
    const { ctx, convolvers, gains } = createMockAudioContext(48000);
    const reverb = new StereoConvolutionReverb(ctx, 'studio', 0.22);
    expect(convolvers).toHaveLength(2);
    expect(reverb.getActiveSlot()).toBe('A');
    expect(convolvers[0].bufferSetCount).toBe(1);
    expect(convolvers[1].bufferSetCount).toBe(0);

    // 切至 concert -> 写入槽位 B，槽位 A 保持原 buffer 平滑淡出
    reverb.setPreset('concert');
    expect(reverb.getActiveSlot()).toBe('B');
    expect(convolvers[0].bufferSetCount).toBe(1);
    expect(convolvers[1].bufferSetCount).toBe(1);

    // 切至 golden -> 写入槽位 A
    reverb.setPreset('golden');
    expect(reverb.getActiveSlot()).toBe('A');
    expect(convolvers[0].bufferSetCount).toBe(2);
    expect(convolvers[1].bufferSetCount).toBe(1);

    // 实时拖动 Wet 使用 setTargetAtTime 防止拉链噪声
    reverb.setWet(0.45);
    const activeWetGain = gains[3]; // input(0), output(1), dry(2), wetA(3), wetB(4)
    expect(activeWetGain.gain.setTargetAtTime).toHaveBeenCalled();

    // 切至 dry 不覆写任何 convolver buffer
    reverb.setPreset('dry');
    expect(convolvers[0].bufferSetCount).toBe(2);
    expect(convolvers[1].bufferSetCount).toBe(1);

    reverb.dispose();
  });

  it('2. useInstrumentStore 集成：冷启动恢复 IndexedDB M1、toneProfile 持久化、Layer 防碰撞、干声拖 Wet 激活与录制快照冻结', async () => {
    // 2.1 无 localStorage 时 init() 从 IndexedDB 真正恢复自定义 M1
    const customPresets: InstrumentPresetConfig[] = DEFAULT_MEMORY_PRESETS.map((p) =>
      p.id === 'M1'
        ? {
            ...p,
            primaryInstrument: 'organ',
            reverbPreset: 'hall',
            reverbWet: 0.36,
            toneProfile: 'warm',
          }
        : { ...p }
    );
    await practiceRepository.saveInstrumentPresets(customPresets);
    localStorage.clear();

    const store = useInstrumentStore();
    store.resetToDefaults();
    await store.init();
    expect(store.routing.primaryInstrument).toBe('organ');
    expect(store.reverbPreset).toBe('hall');
    expect(store.toneProfile).toBe('warm');
    expect(store.activePresetId).toBe('M1');

    // 2.2 saveCurrentToPreset 保存 toneProfile 并立即写入 localStorage 保持高亮；setToneProfile 取消高亮
    store.setToneProfile('bright');
    expect(store.activePresetId).toBeNull();
    await store.saveCurrentToPreset('M2');
    expect(store.activePresetId).toBe('M2');
    const m2 = store.presets.find((p) => p.id === 'M2');
    expect(m2?.toneProfile).toBe('bright');
    const savedPatchRaw = localStorage.getItem(`${APP_CONFIG.storageKeyPrefix}studio_active_patch`);
    expect(savedPatchRaw).toBeTruthy();
    expect(JSON.parse(savedPatchRaw!).activePresetId).toBe('M2');

    // 2.3 Layer 同音色碰撞自动顺延
    store.selectPrimaryInstrument('grand_piano', false);
    store.setLayerEnabled(true);
    store.setLayerInstrument('strings');
    store.selectPrimaryInstrument('strings', false);
    expect(store.routing.primaryInstrument).toBe('strings');
    expect(store.routing.layerInstrument).toBe('electric_piano');

    // 2.4 选中干声 dry 后向右拖动 Wet > 0 自动激活最近空间混响
    store.setReverbPreset('concert');
    expect(store.lastSpatialReverbPreset).toBe('concert');
    store.setReverbPreset('dry');
    expect(store.reverbPreset).toBe('dry');
    expect(store.reverbWet).toBe(0);
    store.setReverbWet(0.32);
    expect(store.reverbPreset).toBe('concert');
    expect(store.reverbWet).toBe(0.32);

    // 2.5 冻结录制声学快照：保存前切干声/鼓组不污染归档 instrumentMeta
    store.selectPrimaryInstrument('grand_piano', false);
    store.setLayerEnabled(false);
    store.setReverbPreset('golden');
    store.setToneProfile('warm');
    await store.startTrackRecord(1);
    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOn',
      midi: 60,
      velocity: 88,
      timestampMs: performance.now(),
      source: 'keyboard',
    });
    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOff',
      midi: 60,
      velocity: 0,
      timestampMs: performance.now() + 100,
      source: 'keyboard',
    });
    store.stopTrackRecord();

    // 保存前故意切换当前台面为打击乐+干声+明亮
    store.selectPrimaryInstrument('percussion', false);
    store.setReverbPreset('dry');
    store.setToneProfile('bright');

    const lib = useLibraryStore();
    const saveSpy = vi.spyOn(lib, 'saveRecordingOnly').mockResolvedValue();
    const ok = await store.saveRecordingToArchive('Frozen Snapshot Test');
    expect(ok).toBe(true);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    const savedSession = saveSpy.mock.calls[0][0];
    expect(savedSession.instrumentMeta?.primaryInstrument).toBe('grand_piano');
    expect(savedSession.instrumentMeta?.reverbPreset).toBe('golden');
    expect(savedSession.instrumentMeta?.toneProfile).toBe('warm');

    // 2.6 resetToDefaults 清理本地补丁，reloadFromStorage 恢复存储预设
    store.resetToDefaults();
    expect(localStorage.getItem(`${APP_CONFIG.storageKeyPrefix}studio_active_patch`)).toBeNull();
    expect(store.routing.primaryInstrument).toBe('grand_piano');
    await store.reloadFromStorage();
    expect(store.routing.primaryInstrument).toBe('organ');
  });

  it('3. InstrumentView.vue 真实挂载：全轨静音禁用提示、右键/短按防误覆盖预设、A11y aria-label 齐全', async () => {
    const router = createTestRouter('/instrument');
    await router.isReady();
    const pinia = createPinia();
    setActivePinia(pinia);

    const store = useInstrumentStore();
    store.resetToDefaults();

    const wrapper = mount(InstrumentView, {
      global: {
        plugins: [pinia, router],
      },
    });
    await wrapper.vm.$nextTick();

    const msg = useMessages();

    // 3.1 验证两个 ToggleSwitch 与 toneProfile SegmentedControl 具备非默认 aria-label
    const switches = wrapper.findAll('button[role="switch"]');
    expect(switches.length).toBe(2);
    expect(switches[0].attributes('aria-label')).toBe(msg.instrument.layerTitle);
    expect(switches[1].attributes('aria-label')).toBe(msg.instrument.splitTitle);
    expect(switches[0].attributes('aria-label')).not.toBe('切换开关');

    const studioSwitcher = wrapper.find('[data-testid="studio-tab-switcher"] [role="radiogroup"]');
    expect(studioSwitcher.exists()).toBe(true);

    const toneRadiogroup = wrapper.find(
      `[role="radiogroup"][aria-label="${msg.instrument.toneProfileTitle}"]`
    );
    expect(toneRadiogroup.exists()).toBe(true);
    expect(toneRadiogroup.attributes('aria-label')).toBe(msg.instrument.toneProfileTitle);

    // 3.2 验证钢琴键带 aria-label
    const keyButtons = wrapper.findAll('button[aria-label="C4"]');
    expect(keyButtons.length).toBeGreaterThanOrEqual(1);

    // 3.3 预设按钮右键（button: 2）与短按抬起（pointerup）绝不误触发 saveCurrentToPreset
    vi.useFakeTimers();
    const savePresetSpy = vi.spyOn(store, 'saveCurrentToPreset');
    const m1Btn = wrapper.find('[data-testid="preset-btn-M1"]');
    expect(m1Btn.exists()).toBe(true);

    // 右键按住 700ms 不触发保存
    await m1Btn.trigger('pointerdown', { button: 2, clientX: 10, clientY: 10 });
    vi.advanceTimersByTime(700);
    expect(savePresetSpy).not.toHaveBeenCalled();

    // 左键短按 200ms 后抬起不触发保存
    await m1Btn.trigger('pointerdown', { button: 0, clientX: 10, clientY: 10 });
    vi.advanceTimersByTime(200);
    await m1Btn.trigger('pointerup');
    vi.advanceTimersByTime(600);
    expect(savePresetSpy).not.toHaveBeenCalled();

    // 左键按住后滑动超过 8px 取消长按不触发保存
    await m1Btn.trigger('pointerdown', { button: 0, clientX: 10, clientY: 10 });
    await m1Btn.trigger('pointermove', { clientX: 30, clientY: 10 });
    vi.advanceTimersByTime(700);
    expect(savePresetSpy).not.toHaveBeenCalled();
    vi.useRealTimers();

    // 3.4 录制 T1 并静音后：显示全轨静音提示并禁用「合轨试听 / 存入档案」
    await store.startTrackRecord(1);
    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOn',
      midi: 64,
      velocity: 84,
      timestampMs: performance.now(),
      source: 'keyboard',
    });
    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOff',
      midi: 64,
      velocity: 0,
      timestampMs: performance.now() + 80,
      source: 'keyboard',
    });
    store.stopTrackRecord();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-testid="all-tracks-muted-hint"]').exists()).toBe(false);
    expect(
      (wrapper.find('[data-testid="combined-playback-btn"]').element as HTMLButtonElement).disabled
    ).toBe(false);
    expect(
      (wrapper.find('[data-testid="save-archive-btn"]').element as HTMLButtonElement).disabled
    ).toBe(false);

    store.toggleTrackMute(1);
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-testid="all-tracks-muted-hint"]').exists()).toBe(true);
    expect(
      (wrapper.find('[data-testid="combined-playback-btn"]').element as HTMLButtonElement).disabled
    ).toBe(true);
    expect(
      (wrapper.find('[data-testid="save-archive-btn"]').element as HTMLButtonElement).disabled
    ).toBe(true);

    wrapper.unmount();
  });

  it('4. RecordingsView.vue 真实挂载：自由即兴档案展示音色/混响元数据，回放前调用 preloadInstruments', async () => {
    const router = createTestRouter('/recordings');
    await router.isReady();
    const pinia = createPinia();
    setActivePinia(pinia);

    const libraryStore = useLibraryStore();
    const freeplayRec: RecordingSession = {
      id: 'rec-freeplay-v1010',
      reportId: 'rep-freeplay-v1010',
      kind: 'freeplay',
      scoreId: 'studio-freestyle',
      scoreTitle: 'Golden EP Jam',
      createdAt: Date.now(),
      durationMs: 2400,
      targetBpm: 90,
      detectedBpm: 90,
      overallScore: 0,
      stars: 0,
      source: 'keyboard',
      events: [
        { type: 'noteOn', midi: 60, velocity: 82, offsetMs: 0, trackId: 1, instrument: 'electric_piano' },
        { type: 'noteOff', midi: 60, velocity: 0, offsetMs: 400, trackId: 1, instrument: 'electric_piano' },
      ],
      instrumentMeta: {
        kind: 'freestyle',
        primaryInstrument: 'electric_piano',
        reverbPreset: 'golden',
        reverbWet: 0.56,
        toneProfile: 'warm',
        trackCount: 1,
      },
    };
    libraryStore.recordings = [freeplayRec];

    const preloadSpy = vi
      .spyOn(engineRuntime.instrument, 'preloadInstruments')
      .mockResolvedValue();

    const wrapper = mount(RecordingsView, {
      global: {
        plugins: [pinia, router],
      },
    });
    await wrapper.vm.$nextTick();

    const msg = useMessages();
    const text = wrapper.text();
    expect(text).toContain('Golden EP Jam');
    expect(text).toContain(msg.instrument.timbreNames.electric_piano);
    expect(text).toContain(msg.instrument.reverbPresets.golden);

    const playBtn = wrapper
      .findAll('button')
      .find((b) => b.text().includes(msg.recordings.startPlaybackBtn));
    expect(playBtn).toBeTruthy();
    await playBtn!.trigger('click');
    expect(preloadSpy).toHaveBeenCalledWith(['electric_piano']);

    wrapper.unmount();
  });

  it('5. 移除 pedals/up.mp3 死下载且全仓版本号同步为 1.0.10 / v1.0.10', () => {
    expect(LOCAL_SAMPLE_PACKS.grand_piano.pedals?.down).toBe('pedals/down.mp3');
    expect(LOCAL_SAMPLE_PACKS.grand_piano.pedals?.up).toBeUndefined();

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.5');
    expect(APP_CONFIG.version).toBe('v1.3.5');

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    expect(rootCredits).toBe(publicCredits);
    expect(rootCredits).toContain('v1.3.5');
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.3.5');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.3.5');
  });
});

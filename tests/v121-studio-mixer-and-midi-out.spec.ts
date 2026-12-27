// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InstrumentView from '../src/views/InstrumentView.vue';
import DeviceConnectModal from '../src/components/DeviceConnectModal.vue';
import PianoKeyboard from '../src/components/PianoKeyboard.vue';
import { MidiOutputDriver } from '../src/engine/midi/midi-output';
import { normalizeInstrumentPresets } from '../src/storage/repository';
import { buildMergedArchiveSession } from '../src/engine/audio/dual-track-recorder';
import { engineRuntime, useDeviceStore } from '../src/stores/device';
import { useInstrumentStore } from '../src/stores/instrument';
import { DEFAULT_MEMORY_PRESETS } from '../src/config/audio';
import { APP_CONFIG } from '../src/config/app';

const ROOT = resolve(__dirname, '..');

function makeMockMidiAccess(outputPorts: Array<{ id: string; name: string; manufacturer?: string }>) {
  const sentByPort = new Map<string, number[][]>();
  const outputs = new Map<string, MIDIOutput>();
  const inputs = new Map<string, MIDIInput>();

  for (const p of outputPorts) {
    const sent: number[][] = [];
    sentByPort.set(p.id, sent);
    outputs.set(p.id, {
      id: p.id,
      name: p.name,
      manufacturer: p.manufacturer ?? 'OpenMIDI',
      type: 'output',
      state: 'connected',
      connection: 'open',
      version: '1.0',
      open: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      send: vi.fn((data: number[]) => {
        sent.push(Array.from(data));
      }),
      clear: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
      onstatechange: null,
    } as unknown as MIDIOutput);
  }

  const access = {
    inputs,
    outputs,
    sysexEnabled: false,
    onstatechange: null as ((ev: Event) => void) | null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  } as unknown as MIDIAccess;

  return { access, outputs, inputs, sentByPort };
}

describe('v1.2.1 Studio Mixer Panel & Web MIDI Output Pass-Through', () => {
  const origRequestMidiAccess = Object.getOwnPropertyDescriptor(navigator, 'requestMIDIAccess');

  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    engineRuntime.instrument.setAssessmentHardMute(false);
    engineRuntime.instrument.setMuted(false);
    engineRuntime.midiOutput.disconnect();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    engineRuntime.instrument.setAssessmentHardMute(false);
    engineRuntime.instrument.setMuted(false);
    engineRuntime.midiOutput.disconnect();
    if (origRequestMidiAccess) {
      Object.defineProperty(navigator, 'requestMIDIAccess', origRequestMidiAccess);
    } else {
      Reflect.deleteProperty(navigator, 'requestMIDIAccess');
    }
  });

  it('1. 琴房双视图切换（乐器台 | 混音台）保持 PianoKeyboard 常驻不断连，支持 ?tab=mixer 且卸载干净取消 rAF', async () => {
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');
    let nextRafId = 100;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => ++nextRafId);

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/instrument', component: InstrumentView },
        { path: '/practice', component: { template: '<div />' } },
      ],
    });
    await router.push('/instrument');
    await router.isReady();

    const wrapper = mount(InstrumentView, {
      global: {
        plugins: [router],
      },
    });
    await flushPromises();

    const kbBefore = wrapper.findComponent(PianoKeyboard);
    expect(kbBefore.exists()).toBe(true);
    const kbElementBefore = kbBefore.element;
    expect(wrapper.find('[data-testid="mixer-channel-strips"]').exists()).toBe(false);

    // 切换到混音台
    const radios = wrapper.findAll('[data-testid="studio-tab-switcher"] [role="radio"]');
    expect(radios.length).toBe(2);
    await radios[1].trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-testid="mixer-channel-strips"]').exists()).toBe(true);
    expect(wrapper.findComponent(PianoKeyboard).element).toBe(kbElementBefore);

    // 切回乐器台应立即 cancelAnimationFrame
    const cancelCountBeforeBack = cancelSpy.mock.calls.length;
    await radios[0].trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="mixer-channel-strips"]').exists()).toBe(false);
    expect(cancelSpy.mock.calls.length).toBeGreaterThan(cancelCountBeforeBack);
    expect(wrapper.findComponent(PianoKeyboard).element).toBe(kbElementBefore);

    wrapper.unmount();

    // 验证 ?tab=mixer 初始直达混音台
    const routerMixer = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/instrument', component: InstrumentView },
        { path: '/practice', component: { template: '<div />' } },
      ],
    });
    await routerMixer.push('/instrument?tab=mixer');
    await routerMixer.isReady();
    const wrapperMixer = mount(InstrumentView, {
      global: {
        plugins: [routerMixer],
      },
    });
    await flushPromises();
    expect(wrapperMixer.find('[data-testid="mixer-channel-strips"]').exists()).toBe(true);

    const cancelsBeforeUnmount = cancelSpy.mock.calls.length;
    wrapperMixer.unmount();
    expect(cancelSpy.mock.calls.length).toBeGreaterThan(cancelsBeforeUnmount);
  });

  it('2. 混音推子、EQ、机械声全链路联动，M1–M4 持久化与备份越界值安全钳制', async () => {
    const store = useInstrumentStore();
    store.resetToDefaults();
    await store.init();

    store.setCustomEqOffset({ lowDb: 2.5, midDb: -1.5, highDb: 3 });
    store.setChannelGain('primary', 1.2);
    store.setChannelGain('secondary', 0.65);
    store.setChannelGain('track1', 0.8);
    store.setChannelGain('track2', 1.15);
    store.setMechanicalNoiseLevel('releaseGain', 0.9);
    store.setMechanicalNoiseLevel('pedalGain', 0.35);

    expect(store.activePresetId).toBeNull();
    expect(engineRuntime.instrument.getCustomEqOffset()).toEqual({
      lowDb: 2.5,
      midDb: -1.5,
      highDb: 3,
    });
    expect(engineRuntime.instrument.getChannelGains()).toEqual({
      primary: 1.2,
      secondary: 0.65,
      track1: 0.8,
      track2: 1.15,
    });
    expect(engineRuntime.instrument.getMechanicalNoiseLevels()).toEqual({
      releaseGain: 0.9,
      pedalGain: 0.35,
    });

    // 存入 M2 预设并重置后重新应用 M2
    await store.saveCurrentToPreset('M2');
    store.resetMixerParams();
    expect(engineRuntime.instrument.getCustomEqOffset()).toEqual({
      lowDb: 0,
      midDb: 0,
      highDb: 0,
    });

    store.applyPreset('M2', false);
    expect(store.customEqOffset).toEqual({ lowDb: 2.5, midDb: -1.5, highDb: 3 });
    expect(store.channelGains.primary).toBeCloseTo(1.2);
    expect(store.mechanicalNoise.releaseGain).toBeCloseTo(0.9);

    // 验证合并归档会话携带 customEqOffset 与 channelGains
    const session = buildMergedArchiveSession({
      tracks: [
        {
          id: 1,
          events: [{ type: 'noteOn', midi: 60, velocity: 80, offsetMs: 0 }],
          durationMs: 1000,
          noteCount: 1,
          muted: false,
          instrument: 'grand_piano',
        },
        {
          id: 2,
          events: [],
          durationMs: 0,
          noteCount: 0,
          muted: false,
          instrument: 'grand_piano',
        },
      ],
      title: 'Mixer Snapshot Test',
      snapshot: {
        ...store.routing,
        reverbPreset: store.reverbPreset,
        reverbWet: store.reverbWet,
        toneProfile: store.toneProfile,
        customEqOffset: store.customEqOffset,
        channelGains: store.channelGains,
      },
    });
    expect(session.instrumentMeta?.customEqOffset).toEqual({ lowDb: 2.5, midDb: -1.5, highDb: 3 });
    expect(session.instrumentMeta?.channelGains?.primary).toBeCloseTo(1.2);

    // 验证 normalizeInstrumentPresets 对非法/越界值安全钳制
    const normalized = normalizeInstrumentPresets([
      {
        ...DEFAULT_MEMORY_PRESETS[0],
        customEqOffset: { lowDb: 99, midDb: -42, highDb: Number.NaN },
        channelGains: { primary: 5, secondary: -2, track1: Number.POSITIVE_INFINITY, track2: 0.7 },
        mechanicalNoise: { releaseGain: 3.2, pedalGain: -0.5 },
      },
    ]);
    expect(normalized[0].customEqOffset).toEqual({ lowDb: 6, midDb: -6, highDb: 0 });
    expect(normalized[0].channelGains).toEqual({
      primary: 1.5,
      secondary: 0,
      track1: 1,
      track2: 0.7,
    });
    expect(normalized[0].mechanicalNoise).toEqual({ releaseGain: 1.5, pedalGain: 0 });
  });

  it('3. MidiOutputDriver 枚举端口、标准字节发送及切端口/断开防挂音 All Notes Off', async () => {
    const mock = makeMockMidiAccess([
      { id: 'out-1', name: 'loopMIDI Port A' },
      { id: 'out-2', name: 'IAC Bus 1' },
    ]);
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: vi.fn(async () => mock.access),
    });

    const disconnectedIds: string[] = [];
    const driver = new MidiOutputDriver({
      onSelectedPortDisconnected: (id) => disconnectedIds.push(id),
    });

    const ports = await driver.refreshOutputs();
    expect(ports.map((p) => p.id)).toEqual(['out-1', 'out-2']);

    expect(driver.selectOutput('out-1')).toBe(true);
    driver.sendNoteOn(60, 96, 0);
    driver.sendNoteOn(64, 88, 1);
    driver.sendControlChange(64, 127, 0);
    driver.sendNoteOff(60, 0);

    const out1Sent = mock.sentByPort.get('out-1')!;
    expect(out1Sent).toContainEqual([0x90, 60, 96]);
    expect(out1Sent).toContainEqual([0x91, 64, 88]);
    expect(out1Sent).toContainEqual([0xb0, 64, 127]);
    expect(out1Sent).toContainEqual([0x80, 60, 0]);

    // 切换端口必须先向旧端口发送活跃音符 noteOff(64, ch=1) + CC 64=0 + CC 123=0
    expect(driver.selectOutput('out-2')).toBe(true);
    expect(out1Sent).toContainEqual([0x81, 64, 0]);
    expect(out1Sent).toContainEqual([0xb0, 64, 0]);
    expect(out1Sent).toContainEqual([0xb0, 123, 0]);
    expect(out1Sent).toContainEqual([0xb1, 64, 0]);
    expect(out1Sent).toContainEqual([0xb1, 123, 0]);

    // 在新端口发声后断开，同样必发 allNotesOff
    driver.sendNoteOn(72, 100, 0);
    const out2Sent = mock.sentByPort.get('out-2')!;
    driver.disconnect();
    expect(out2Sent).toContainEqual([0x80, 72, 0]);
    expect(out2Sent).toContainEqual([0xb0, 64, 0]);
    expect(out2Sent).toContainEqual([0xb0, 123, 0]);

    // 热插拔断开通知
    await driver.refreshOutputs();
    driver.selectOutput('out-1');
    mock.outputs.delete('out-1');
    mock.access.onstatechange?.(new Event('statechange'));
    expect(disconnectedIds).toEqual(['out-1']);
    expect(driver.getSelectedOutputId()).toBeNull();
  });

  it('4. 测评无声硬锁对 MIDI Out 同步静默，且外接时本地静音防重音、断开后恢复本地发声', async () => {
    const mock = makeMockMidiAccess([{ id: 'vst-port', name: 'Virtual Grand Port' }]);
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: vi.fn(async () => mock.access),
    });

    const deviceStore = useDeviceStore();
    deviceStore.initDrivers();
    await deviceStore.scanMidiOutputs();
    expect(deviceStore.selectMidiOutput('vst-port')).toBe(true);
    deviceStore.setMuteLocalWhenMidiOut(true);

    const localNoteOnSpy = vi.spyOn(engineRuntime.synth, 'noteOn').mockImplementation(() => {});
    const midiSent = mock.sentByPort.get('vst-port')!;

    // 1) 外接开启 + 本地静音：仅发外接 MIDI，不触发本地采样
    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOn',
      midi: 67,
      velocity: 90,
      timestampMs: 100,
      source: 'keyboard',
    });
    expect(localNoteOnSpy).not.toHaveBeenCalled();
    expect(midiSent).toContainEqual([0x90, 67, 90]);

    // 2) 切入无声测评（setAudioAllowed(false)）：立刻 allNotesOff，后续按键零 MIDI Out、零本地发声
    const countBeforeMute = midiSent.length;
    deviceStore.setAudioAllowed(false);
    const flushSlice = midiSent.slice(countBeforeMute);
    expect(flushSlice).toContainEqual([0x80, 67, 0]);
    expect(flushSlice).toContainEqual([0xb0, 64, 0]);
    expect(flushSlice).toContainEqual([0xb0, 123, 0]);

    const countAfterMute = midiSent.length;
    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOn',
      midi: 69,
      velocity: 95,
      timestampMs: 200,
      source: 'keyboard',
    });
    engineRuntime.inputBus.emitControlChange({
      controller: 64,
      value: 127,
      timestampMs: 210,
      source: 'keyboard',
    });
    expect(midiSent.length).toBe(countAfterMute);
    expect(localNoteOnSpy).not.toHaveBeenCalled();

    // 3) 恢复发声但处于引擎硬静音时依然严禁外发
    deviceStore.setAudioAllowed(true);
    engineRuntime.instrument.setAssessmentHardMute(true);
    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOn',
      midi: 71,
      velocity: 88,
      timestampMs: 300,
      source: 'keyboard',
    });
    expect(midiSent.slice(countAfterMute)).not.toContainEqual([0x90, 71, 88]);
    expect(localNoteOnSpy).not.toHaveBeenCalled();

    // 4) 解除硬静音并断开 MIDI Out 后自动恢复本地发声
    engineRuntime.instrument.setAssessmentHardMute(false);
    deviceStore.setAudioAllowed(true);
    deviceStore.disconnectMidiOutput();

    engineRuntime.inputBus.emitNoteEvent({
      type: 'noteOn',
      midi: 60,
      velocity: 85,
      timestampMs: 400,
      source: 'keyboard',
    });
    expect(localNoteOnSpy).toHaveBeenCalledWith(60, 85);
  });

  it('5. DeviceConnectModal 外接输出卡片渲染、不支持提示与端口选择/开关交互', async () => {
    // A) 不支持 Web MIDI
    Reflect.deleteProperty(navigator, 'requestMIDIAccess');
    let deviceStore = useDeviceStore();
    deviceStore.showConnectModal = true;
    const unsupportedWrapper = mount(DeviceConnectModal, {
      global: {
        stubs: {
          teleport: true,
        },
      },
    });
    await flushPromises();
    expect(unsupportedWrapper.find('[data-testid="midi-output-card"]').exists()).toBe(true);
    expect(
      (unsupportedWrapper.find('[data-testid="midi-output-scan-btn"]').element as HTMLButtonElement)
        .disabled
    ).toBe(true);
    unsupportedWrapper.unmount();

    // B) 支持 Web MIDI，扫描并选择端口、切换防重音开关
    setActivePinia(createPinia());
    const mock = makeMockMidiAccess([{ id: 'p-1', name: 'Studio Output 1' }]);
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: vi.fn(async () => mock.access),
    });

    deviceStore = useDeviceStore();
    deviceStore.showConnectModal = true;
    const wrapper = mount(DeviceConnectModal, {
      global: {
        stubs: {
          teleport: true,
        },
      },
    });
    await flushPromises();

    await wrapper.find('[data-testid="midi-output-scan-btn"]').trigger('click');
    await flushPromises();

    const select = wrapper.find('[data-testid="midi-output-select"]');
    expect(select.exists()).toBe(true);
    expect(select.attributes('aria-label')).toBeTruthy();

    await select.setValue('p-1');
    await flushPromises();
    expect(deviceStore.selectedMidiOutputId).toBe('p-1');
    expect(wrapper.find('[data-testid="midi-output-disconnect-btn"]').exists()).toBe(true);

    const muteToggle = wrapper.find('[data-testid="midi-output-mute-local-toggle"]');
    expect(muteToggle.exists()).toBe(true);
    expect(muteToggle.attributes('aria-label')).toBeTruthy();
    await muteToggle.trigger('click');
    expect(deviceStore.muteLocalWhenMidiOut).toBe(false);

    wrapper.unmount();

    // 版本号核对
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.2.1');
    expect(APP_CONFIG.version).toBe('v1.2.1');
  });
});

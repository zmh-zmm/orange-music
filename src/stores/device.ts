import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { PianoInputBus } from '../engine/midi/input-bus';
import {
  BleMidiDriver,
  isWebBluetoothSupported,
} from '../engine/midi/ble-midi';
import { UsbMidiDriver, isWebMidiSupported } from '../engine/midi/usb-midi';
import {
  MidiOutputDriver,
  isWebMidiOutputSupported,
  type MidiOutputPortInfo,
} from '../engine/midi/midi-output';
import { KeyboardPianoDriver } from '../engine/midi/keyboard-driver';
import { MockBlePianoDriver } from '../engine/midi/mock-ble-driver';
import { InstrumentAudioEngine } from '../engine/audio/instrument-engine';
import { PrecisionMetronome } from '../engine/audio/metronome';
import {
  currentLocale,
  enUSMessages,
  useMessages,
  zhCNMessages,
  type LocaleCode,
} from '../i18n';
import type {
  MockPerformanceProfile,
  ParsedScore,
  HandPart,
} from '../engine/types';
import { useUiStore } from './ui';
import { useLibraryStore } from './library';

/**
 * 纯 TS 硬件、真实采样音频与节拍器引擎单例（脱离 Vue 深层响应式代理）
 */
const sharedInstrumentEngine = new InstrumentAudioEngine();

export const engineRuntime = {
  inputBus: new PianoInputBus(),
  instrument: sharedInstrumentEngine,
  synth: sharedInstrumentEngine,
  metronome: new PrecisionMetronome(),
  midiOutput: new MidiOutputDriver(),
  bleDriver: null as BleMidiDriver | null,
  usbDriver: null as UsbMidiDriver | null,
  keyboardDriver: null as KeyboardPianoDriver | null,
  mockBleDriver: null as MockBlePianoDriver | null,
};

const PLAYABLE_KEYBOARD_ROUTES = new Set(['/practice', '/instrument', '/ear-training']);

let activeBusNoteUnsub: (() => void) | null = null;
let activeBusCcUnsub: (() => void) | null = null;
let activeHardMuteUnsub: (() => void) | null = null;

export function mapDeviceError(
  err: unknown,
  kind: 'ble' | 'usb',
  localeOverride?: LocaleCode
): string {
  console.warn(`[device:${kind}]`, err);
  const dict =
    localeOverride === 'en-US'
      ? enUSMessages.devices
      : localeOverride === 'zh-CN'
        ? zhCNMessages.devices
        : useMessages().devices;
  const name = err instanceof Error ? err.name : '';

  if (name === 'AbortError' || name === 'NotFoundError') {
    return dict.errCancelled;
  }
  if (name === 'NotAllowedError') {
    return dict.errPermissionDenied;
  }
  if (name === 'SecurityError') {
    return dict.errHttpsRequired;
  }
  if (name === 'NotSupportedError') {
    return dict.errNotSupported;
  }
  return kind === 'ble' ? dict.errBleGeneric : dict.errUsbGeneric;
}

export const useDeviceStore = defineStore('device', () => {
  const uiStore = useUiStore();
  const bleConnected = ref(false);
  const bleDeviceName = ref<string | null>(null);
  const bleError = ref<string | null>(null);
  const bleConnecting = ref(false);

  const usbConnected = ref(false);
  const usbDeviceNames = ref<string[]>([]);
  const usbError = ref<string | null>(null);

  const midiOutputPorts = ref<MidiOutputPortInfo[]>([]);
  const selectedMidiOutputId = ref<string | null>(null);
  const midiOutputError = ref<string | null>(null);
  const midiOutputScanning = ref(false);
  const muteLocalWhenMidiOut = ref(true);

  const mockBleConnected = ref(false);
  const mockPlaying = ref(false);
  const mockProfile = ref<MockPerformanceProfile>('accurate');

  const keyboardEnabled = ref(true);
  const keyboardOctaveShift = ref(0);
  const leftOctaveShift = ref(0);
  const sustainDown = ref(false);

  const showConnectModal = ref(false);
  const audioAllowed = ref(true);

  let initialized = false;
  let mockAutoConnectedByDemo = false;
  let currentRoutePath = '/';
  let suppressDriverOctavePersist = false;

  const isWebBleSupported = computed(() => isWebBluetoothSupported());
  const isWebMidiApiSupported = computed(() => isWebMidiSupported());
  const isWebMidiOutSupported = computed(() => isWebMidiOutputSupported());
  const isMidiOutputActive = computed(() => Boolean(selectedMidiOutputId.value));
  const selectedMidiOutputName = computed(() => {
    if (!selectedMidiOutputId.value) return null;
    return (
      midiOutputPorts.value.find((p) => p.id === selectedMidiOutputId.value)?.name ??
      engineRuntime.midiOutput.getSelectedOutputName()
    );
  });
  const hasMidiLoopbackWarning = computed(() => {
    const outName = selectedMidiOutputName.value?.trim().toLowerCase();
    if (!outName || !usbConnected.value) return false;
    return usbDeviceNames.value.some((n) => n.trim().toLowerCase() === outName);
  });

  const activeSourceLabel = computed(() => {
    const isEn = currentLocale.value === 'en-US';
    if (bleConnected.value) {
      return `BLE: ${bleDeviceName.value || (isEn ? 'Bluetooth Piano' : '蓝牙钢琴')}`;
    }
    if (usbConnected.value) {
      return `USB: ${usbDeviceNames.value[0] || (isEn ? 'MIDI Piano' : 'MIDI 钢琴')}`;
    }
    if (mockBleConnected.value) {
      return isEn ? 'Simulated BLE Piano' : '模拟 BLE 演示琴';
    }
    if (uiStore.isCoarseTouchDevice) {
      return isEn ? enUSMessages.devices.sourceTouch : zhCNMessages.devices.sourceTouch;
    }
    if (keyboardEnabled.value) {
      return isEn ? 'Computer Keyboard' : '电脑键盘映射';
    }
    return isEn ? 'No Device' : '未连接设备';
  });

  const activeSource = computed<'ble' | 'usb' | 'mock-ble' | 'keyboard'>(() => {
    if (bleConnected.value) return 'ble';
    if (usbConnected.value) return 'usb';
    if (mockBleConnected.value) return 'mock-ble';
    return 'keyboard';
  });

  const hasAnyPianoConnected = computed(
    () => bleConnected.value || usbConnected.value || mockBleConnected.value
  );

  function initDrivers(initialOctaveShift = 0): void {
    if (initialized) return;
    initialized = true;

    keyboardOctaveShift.value = initialOctaveShift;

    engineRuntime.bleDriver = new BleMidiDriver({
      onNoteEvent: (ev) => engineRuntime.inputBus.emitNoteEvent(ev),
      onControlChange: (cc) => engineRuntime.inputBus.emitControlChange(cc),
      onDisconnect: () => {
        bleConnected.value = false;
        bleDeviceName.value = null;
      },
    });

    engineRuntime.usbDriver = new UsbMidiDriver({
      onNoteEvent: (ev) => engineRuntime.inputBus.emitNoteEvent(ev),
      onControlChange: (cc) => engineRuntime.inputBus.emitControlChange(cc),
      onDevicesChanged: (names) => {
        usbDeviceNames.value = names;
        usbConnected.value = names.length > 0;
      },
    });

    engineRuntime.keyboardDriver = new KeyboardPianoDriver(
      {
        onNoteEvent: (ev) => engineRuntime.inputBus.emitNoteEvent(ev),
        onControlChange: (cc) => engineRuntime.inputBus.emitControlChange(cc),
        onOctaveShiftChange: (shift) => {
          keyboardOctaveShift.value = shift;
          if (suppressDriverOctavePersist) return;
          try {
            void useLibraryStore().updateSettings({ keyboardOctaveShift: shift });
          } catch {
            // ignore outside pinia context
          }
        },
        onLeftOctaveShiftChange: (shift) => {
          leftOctaveShift.value = shift;
        },
      },
      initialOctaveShift,
      leftOctaveShift.value
    );

    engineRuntime.mockBleDriver = new MockBlePianoDriver(
      (ev) => {
        engineRuntime.inputBus.emitNoteEvent(ev);
      },
      (cc) => {
        engineRuntime.inputBus.emitControlChange(cc);
      }
    );

    engineRuntime.midiOutput.setCallbacks({
      onPortsChanged: (ports) => {
        midiOutputPorts.value = ports;
      },
      onSelectedPortDisconnected: () => {
        selectedMidiOutputId.value = null;
      },
    });

    activeHardMuteUnsub?.();
    activeHardMuteUnsub = engineRuntime.instrument.onHardMuteChange((locked) => {
      if (locked) {
        engineRuntime.midiOutput.allNotesOff();
      }
    });

    // 总线直连音频合成器与外接 Web MIDI Output（受 audioAllowed 与测评硬静音双锁控制）
    // 模块级单例退订保护：防止新建 Pinia 实例重复挂载导致双份音符/静音旁路
    activeBusNoteUnsub?.();
    activeBusNoteUnsub = engineRuntime.inputBus.onNote((ev) => {
      const canEmitAudio = audioAllowed.value && !engineRuntime.instrument.isAssessmentHardMuted();
      const midiOutActive = Boolean(selectedMidiOutputId.value);
      const shouldPlayLocal = canEmitAudio && !(midiOutActive && muteLocalWhenMidiOut.value);
      const shouldSendMidiOut = canEmitAudio && midiOutActive;

      if (ev.type === 'noteOn') {
        if (shouldPlayLocal) {
          engineRuntime.synth.noteOn(ev.midi, ev.velocity);
        }
        if (shouldSendMidiOut) {
          engineRuntime.midiOutput.sendNoteOn(ev.midi, ev.velocity, ev.channel ?? 0);
        }
      } else {
        engineRuntime.synth.noteOff(ev.midi);
        if (shouldSendMidiOut) {
          engineRuntime.midiOutput.sendNoteOff(ev.midi, ev.channel ?? 0);
        }
      }
    });

    activeBusCcUnsub?.();
    activeBusCcUnsub = engineRuntime.inputBus.onControlChange((cc) => {
      if (cc.controller === 64) {
        const down = cc.value >= 64;
        sustainDown.value = down;
        engineRuntime.synth.setSustain(down);
      }
      const canEmitAudio = audioAllowed.value && !engineRuntime.instrument.isAssessmentHardMuted();
      if (canEmitAudio && selectedMidiOutputId.value) {
        engineRuntime.midiOutput.sendControlChange(cc.controller, cc.value, cc.channel ?? 0);
      }
    });

    if (keyboardEnabled.value && PLAYABLE_KEYBOARD_ROUTES.has(currentRoutePath)) {
      engineRuntime.keyboardDriver.start();
    }
  }

  /**
   * 仅在演奏类路由（/practice /instrument /ear-training）激活电脑键盘琴键映射，
   * 避免在首页、档案或设置页打字/按空格时误触发弹琴与节拍器。
   */
  function syncKeyboardRouteActive(path: string): void {
    currentRoutePath = path;
    if (!initialized) return;
    if (keyboardEnabled.value && PLAYABLE_KEYBOARD_ROUTES.has(path)) {
      engineRuntime.keyboardDriver?.start();
    } else {
      engineRuntime.keyboardDriver?.stop();
    }
  }

  function setAudioAllowed(allowed: boolean): void {
    audioAllowed.value = allowed;
    engineRuntime.synth.setMuted(!allowed);
    if (!allowed) {
      engineRuntime.midiOutput.allNotesOff();
    }
  }

  function setMasterVolume(vol: number): void {
    engineRuntime.synth.setVolume(vol);
  }

  async function connectBle(): Promise<void> {
    initDrivers();
    engineRuntime.instrument.unlockSync();
    bleError.value = null;
    bleConnecting.value = true;
    try {
      await engineRuntime.synth.unlock();
      const res = await engineRuntime.bleDriver!.connect();
      bleConnected.value = true;
      bleDeviceName.value = res.deviceName;
    } catch (err) {
      bleError.value = mapDeviceError(err, 'ble');
    } finally {
      bleConnecting.value = false;
    }
  }

  async function disconnectBle(): Promise<void> {
    if (engineRuntime.bleDriver) {
      await engineRuntime.bleDriver.disconnect();
    }
    bleConnected.value = false;
    bleDeviceName.value = null;
  }

  async function connectUsb(): Promise<void> {
    initDrivers();
    engineRuntime.instrument.unlockSync();
    usbError.value = null;
    try {
      await engineRuntime.synth.unlock();
      const names = await engineRuntime.usbDriver!.connect();
      usbDeviceNames.value = names;
      usbConnected.value = names.length > 0;
      if (names.length === 0) {
        usbError.value = useMessages().devices.errUsbNoDevice;
      }
    } catch (err) {
      usbError.value = mapDeviceError(err, 'usb');
    }
  }

  function disconnectUsb(): void {
    engineRuntime.usbDriver?.disconnect();
    usbConnected.value = false;
    usbDeviceNames.value = [];
  }

  async function scanMidiOutputs(): Promise<MidiOutputPortInfo[]> {
    initDrivers();
    midiOutputError.value = null;
    midiOutputScanning.value = true;
    try {
      const ports = await engineRuntime.midiOutput.refreshOutputs();
      midiOutputPorts.value = ports;
      if (selectedMidiOutputId.value && !ports.some((p) => p.id === selectedMidiOutputId.value)) {
        selectedMidiOutputId.value = null;
      }
      return ports;
    } catch (err) {
      midiOutputError.value = mapDeviceError(err, 'usb');
      return [];
    } finally {
      midiOutputScanning.value = false;
    }
  }

  function selectMidiOutput(portId: string | null): boolean {
    initDrivers();
    midiOutputError.value = null;
    const ok = engineRuntime.midiOutput.selectOutput(portId);
    selectedMidiOutputId.value = ok ? engineRuntime.midiOutput.getSelectedOutputId() : null;
    return ok;
  }

  function disconnectMidiOutput(): void {
    engineRuntime.midiOutput.allNotesOff();
    engineRuntime.midiOutput.selectOutput(null);
    selectedMidiOutputId.value = null;
    midiOutputError.value = null;
  }

  function setMuteLocalWhenMidiOut(mute: boolean): void {
    muteLocalWhenMidiOut.value = mute;
    if (mute && selectedMidiOutputId.value) {
      engineRuntime.synth.stopAll(false);
    }
  }

  function toggleMockBle(enable?: boolean, asTemporaryDemo = false): void {
    initDrivers();
    const target = enable ?? !mockBleConnected.value;
    if (target) {
      engineRuntime.mockBleDriver!.connect();
      mockBleConnected.value = true;
      mockAutoConnectedByDemo = asTemporaryDemo;
    } else {
      engineRuntime.mockBleDriver!.disconnect();
      mockBleConnected.value = false;
      mockPlaying.value = false;
      mockAutoConnectedByDemo = false;
    }
  }

  function setMockProfile(profile: MockPerformanceProfile): void {
    mockProfile.value = profile;
  }

  function startMockPlayback(
    score: ParsedScore,
    opts?: {
      profileOverride?: MockPerformanceProfile;
      handFilter?: HandPart;
      startMeasure?: number;
      endMeasure?: number;
      speedMultiplier?: number;
      initialDelayMs?: number;
      enableAutoPedal?: boolean;
      onComplete?: () => void;
    }
  ): void {
    initDrivers();
    if (audioAllowed.value) {
      engineRuntime.instrument.unlockSync();
    }
    if (!mockBleConnected.value) {
      toggleMockBle(true, true);
    }
    mockPlaying.value = true;
    engineRuntime.mockBleDriver!.startPlayback(score, {
      profile: opts?.profileOverride ?? mockProfile.value,
      handFilter: opts?.handFilter ?? 'both',
      startMeasure: opts?.startMeasure,
      endMeasure: opts?.endMeasure,
      speedMultiplier: opts?.speedMultiplier ?? 1,
      initialDelayMs: opts?.initialDelayMs ?? 100,
      enableAutoPedal: opts?.enableAutoPedal ?? false,
      onComplete: () => {
        mockPlaying.value = false;
        if (mockAutoConnectedByDemo) {
          engineRuntime.mockBleDriver?.disconnect();
          mockBleConnected.value = false;
          mockAutoConnectedByDemo = false;
        }
        opts?.onComplete?.();
      },
    });
  }

  function stopMockPlayback(): void {
    engineRuntime.mockBleDriver?.stop();
    mockPlaying.value = false;
    if (mockAutoConnectedByDemo) {
      engineRuntime.mockBleDriver?.disconnect();
      mockBleConnected.value = false;
      mockAutoConnectedByDemo = false;
    }
  }

  function setKeyboardEnabled(enabled: boolean): void {
    initDrivers();
    keyboardEnabled.value = enabled;
    if (enabled && PLAYABLE_KEYBOARD_ROUTES.has(currentRoutePath)) {
      engineRuntime.keyboardDriver?.start();
    } else {
      engineRuntime.keyboardDriver?.stop();
    }
  }

  function setOctaveShift(shift: number, options?: { persist?: boolean }): void {
    initDrivers();
    const prevSuppress = suppressDriverOctavePersist;
    suppressDriverOctavePersist = true;
    try {
      engineRuntime.keyboardDriver?.setOctaveShift(shift);
    } finally {
      suppressDriverOctavePersist = prevSuppress;
    }
    const clamped = engineRuntime.keyboardDriver?.getOctaveShift() ?? 0;
    keyboardOctaveShift.value = clamped;
    if (options?.persist !== false) {
      try {
        void useLibraryStore().updateSettings({ keyboardOctaveShift: clamped });
      } catch {
        // ignore outside pinia context
      }
    }
  }

  function setLeftOctaveShift(shift: number): void {
    initDrivers();
    engineRuntime.keyboardDriver?.setLeftOctaveShift(shift);
    leftOctaveShift.value = engineRuntime.keyboardDriver?.getLeftOctaveShift() ?? 0;
  }

  function triggerVirtualKey(midi: number, isDown: boolean): void {
    engineRuntime.instrument.unlockSync();
    initDrivers();
    if (isDown && audioAllowed.value) {
      void engineRuntime.synth.unlock();
    }
    engineRuntime.inputBus.emitNoteEvent({
      type: isDown ? 'noteOn' : 'noteOff',
      midi,
      velocity: isDown ? 86 : 0,
      timestampMs: performance.now(),
      source: 'keyboard',
    });
  }

  function applyShortcutSettings(cfg: {
    enablePedalDoubleTap: boolean;
    pedalDoubleTapAction: 'restart' | 'next-page';
    enableLowKeyShortcuts: boolean;
  }): void {
    engineRuntime.inputBus.setShortcutConfig(cfg);
  }

  return {
    bleConnected,
    bleDeviceName,
    bleError,
    bleConnecting,
    usbConnected,
    usbDeviceNames,
    usbError,
    midiOutputPorts,
    selectedMidiOutputId,
    midiOutputError,
    midiOutputScanning,
    muteLocalWhenMidiOut,
    isMidiOutputActive,
    selectedMidiOutputName,
    hasMidiLoopbackWarning,
    mockBleConnected,
    mockPlaying,
    mockProfile,
    keyboardEnabled,
    keyboardOctaveShift,
    leftOctaveShift,
    sustainDown,
    showConnectModal,
    audioAllowed,
    isWebBleSupported,
    isWebMidiApiSupported,
    isWebMidiOutSupported,
    activeSource,
    activeSourceLabel,
    hasAnyPianoConnected,
    initDrivers,
    syncKeyboardRouteActive,
    setAudioAllowed,
    setMasterVolume,
    connectBle,
    disconnectBle,
    connectUsb,
    disconnectUsb,
    scanMidiOutputs,
    selectMidiOutput,
    disconnectMidiOutput,
    setMuteLocalWhenMidiOut,
    toggleMockBle,
    setMockProfile,
    startMockPlayback,
    stopMockPlayback,
    setKeyboardEnabled,
    setOctaveShift,
    setLeftOctaveShift,
    triggerVirtualKey,
    applyShortcutSettings,
  };
});

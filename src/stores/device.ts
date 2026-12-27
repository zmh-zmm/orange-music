import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { PianoInputBus } from '../engine/midi/input-bus';
import {
  BleMidiDriver,
  isWebBluetoothSupported,
} from '../engine/midi/ble-midi';
import { UsbMidiDriver, isWebMidiSupported } from '../engine/midi/usb-midi';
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
  bleDriver: null as BleMidiDriver | null,
  usbDriver: null as UsbMidiDriver | null,
  keyboardDriver: null as KeyboardPianoDriver | null,
  mockBleDriver: null as MockBlePianoDriver | null,
};

const PLAYABLE_KEYBOARD_ROUTES = new Set(['/practice', '/instrument', '/ear-training']);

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

  const mockBleConnected = ref(false);
  const mockPlaying = ref(false);
  const mockProfile = ref<MockPerformanceProfile>('accurate');

  const keyboardEnabled = ref(true);
  const keyboardOctaveShift = ref(0);
  const sustainDown = ref(false);

  const showConnectModal = ref(false);
  const audioAllowed = ref(true);

  let initialized = false;
  let mockAutoConnectedByDemo = false;
  let currentRoutePath = '/';
  let suppressDriverOctavePersist = false;

  const isWebBleSupported = computed(() => isWebBluetoothSupported());
  const isWebMidiApiSupported = computed(() => isWebMidiSupported());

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
      },
      initialOctaveShift
    );

    engineRuntime.mockBleDriver = new MockBlePianoDriver(
      (ev) => {
        engineRuntime.inputBus.emitNoteEvent(ev);
      },
      (cc) => {
        engineRuntime.inputBus.emitControlChange(cc);
      }
    );

    // 总线直连音频合成器（受 audioAllowed 硬锁控制，测评模式绝对静音）
    engineRuntime.inputBus.onNote((ev) => {
      if (ev.type === 'noteOn') {
        if (audioAllowed.value) {
          engineRuntime.synth.noteOn(ev.midi, ev.velocity);
        }
      } else {
        engineRuntime.synth.noteOff(ev.midi);
      }
    });

    engineRuntime.inputBus.onControlChange((cc) => {
      if (cc.controller === 64) {
        const down = cc.value >= 64;
        sustainDown.value = down;
        engineRuntime.synth.setSustain(down);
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
    mockBleConnected,
    mockPlaying,
    mockProfile,
    keyboardEnabled,
    keyboardOctaveShift,
    sustainDown,
    showConnectModal,
    audioAllowed,
    isWebBleSupported,
    isWebMidiApiSupported,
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
    toggleMockBle,
    setMockProfile,
    startMockPlayback,
    stopMockPlayback,
    setKeyboardEnabled,
    setOctaveShift,
    triggerVirtualKey,
    applyShortcutSettings,
  };
});

import type { ControlChangeEvent, NoteEvent } from '../types';

/** 标准 BLE-MIDI Service & Characteristic UUID (MMA Specification) */
export const BLE_MIDI_SERVICE_UUID = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
export const BLE_MIDI_CHARACTERISTIC_UUID = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export interface ParsedBleMidiMessage {
  kind: 'noteOn' | 'noteOff' | 'cc' | 'other';
  status: number;
  channel: number;
  data1: number;
  data2: number;
  /** BLE-MIDI 13-bit 原始时间戳 (0 - 8191 ms) */
  bleTimestampMs: number;
  /** 映射后的单调时间戳 (ms) */
  timestampMs: number;
}

export interface BleMidiParseResult {
  messages: ParsedBleMidiMessage[];
  noteEvents: NoteEvent[];
  controlEvents: ControlChangeEvent[];
}

function getExpectedDataLength(status: number): number {
  const highNibble = status & 0xf0;
  switch (highNibble) {
    case 0x80: // Note Off
    case 0x90: // Note On
    case 0xa0: // Polyphonic Key Pressure
    case 0xb0: // Control Change
    case 0xe0: // Pitch Bend
      return 2;
    case 0xc0: // Program Change
    case 0xd0: // Channel Pressure
      return 1;
    case 0xf0:
      if (status === 0xf1 || status === 0xf3) return 1;
      if (status === 0xf2) return 2;
      return 0; // System Real-Time (0xF8-0xFF) or SysEx handled separately
    default:
      return 0;
  }
}

/**
 * 纯无状态 BLE-MIDI 单包拆包解析器
 * 支持标准 Header + Timestamp 字节、包内 Timestamp 回绕、Running Status、Velocity=0 转 NoteOff 与 SysEx 跳过
 */
export function parseBleMidiPacket(
  packet: Uint8Array,
  baseHostTimeMs: number = typeof performance !== 'undefined' ? performance.now() : Date.now(),
  initialRunningStatus = 0
): BleMidiParseResult {
  const messages: ParsedBleMidiMessage[] = [];
  const noteEvents: NoteEvent[] = [];
  const controlEvents: ControlChangeEvent[] = [];

  if (packet.length < 3) {
    return { messages, noteEvents, controlEvents };
  }

  const header = packet[0];
  // Header 格式应为 10xxxxxx (bit 7 = 1, bit 6 = 0)
  if ((header & 0xc0) !== 0x80) {
    return { messages, noteEvents, controlEvents };
  }

  let tsHigh = header & 0x3f;
  let lastTsLow = -1;
  let firstBleTs = -1;
  let runningStatus = initialRunningStatus;
  let inSysEx = false;

  let i = 1;
  // 状态机：刚读完 Timestamp 后可以跟 Status 或 Running Status 的 Data
  let expectTimestampOrRunningData = true;
  let justReadTimestamp = false;
  let currentTsMs = 0;

  while (i < packet.length) {
    const byte = packet[i];

    if (inSysEx) {
      if ((byte & 0x80) !== 0) {
        // SysEx 中遇到高 bit=1 可能是 timestamp + 0xF7 结束，或 timestamp + 实时消息
        const nextByte = i + 1 < packet.length ? packet[i + 1] : undefined;
        if (nextByte === 0xf7) {
          const tsLow = byte & 0x7f;
          if (lastTsLow >= 0 && tsLow < lastTsLow) {
            tsHigh = (tsHigh + 1) & 0x3f;
          }
          lastTsLow = tsLow;
          inSysEx = false;
          i += 2;
          expectTimestampOrRunningData = true;
          justReadTimestamp = false;
          continue;
        }
        if (nextByte !== undefined && nextByte >= 0xf8) {
          // 实时消息嵌套在 SysEx 中
          i += 2;
          continue;
        }
        // 裸 0xF7 兜底
        if (byte === 0xf7) {
          inSysEx = false;
        }
      }
      i++;
      continue;
    }

    if (expectTimestampOrRunningData && !justReadTimestamp) {
      if ((byte & 0x80) !== 0) {
        // Timestamp byte (1xxxxxxx)
        const tsLow = byte & 0x7f;
        if (lastTsLow >= 0 && tsLow < lastTsLow) {
          tsHigh = (tsHigh + 1) & 0x3f;
        }
        lastTsLow = tsLow;
        currentTsMs = (tsHigh << 7) | tsLow;
        if (firstBleTs < 0) {
          firstBleTs = currentTsMs;
        }
        justReadTimestamp = true;
        i++;
        continue;
      }
      // 如果 MSB=0 且没有新时间戳，说明同一时间戳内连续使用了 Running Status
    }

    // 到这里：要么刚刚读了 Timestamp，要么正在同一时间戳内续接 Running Status
    let status = runningStatus;
    if ((byte & 0x80) !== 0) {
      // 显式 Status byte
      status = byte;
      i++;
      if (status === 0xf0) {
        inSysEx = true;
        runningStatus = 0;
        justReadTimestamp = false;
        continue;
      }
      if (status >= 0xf8) {
        // System Real-Time 不改变 Running Status，也没有数据字节
        justReadTimestamp = false;
        expectTimestampOrRunningData = true;
        continue;
      }
      if (status < 0xf0) {
        runningStatus = status;
      } else {
        runningStatus = 0;
      }
    } else {
      // Running Status：当前 byte 就是第一个 data byte
      if (status === 0) {
        // 无效 running status，跳过孤立数据字节
        i++;
        justReadTimestamp = false;
        continue;
      }
    }

    const expectedLen = getExpectedDataLength(status);
    if (expectedLen === 0) {
      justReadTimestamp = false;
      expectTimestampOrRunningData = true;
      continue;
    }

    if (i + expectedLen > packet.length) {
      // 截断的不完整消息，安全退出
      break;
    }

    const data1 = packet[i] & 0x7f;
    const data2 = expectedLen === 2 ? packet[i + 1] & 0x7f : 0;
    i += expectedLen;

    const relativeMs = firstBleTs >= 0 ? Math.max(0, currentTsMs - firstBleTs) : 0;
    const timestampMs = baseHostTimeMs + relativeMs;
    const highNibble = status & 0xf0;
    const channel = status & 0x0f;

    let kind: ParsedBleMidiMessage['kind'] = 'other';
    if (highNibble === 0x90) {
      kind = data2 > 0 ? 'noteOn' : 'noteOff';
      noteEvents.push({
        type: kind,
        midi: data1,
        velocity: data2,
        timestampMs,
        source: 'ble',
        channel,
      });
    } else if (highNibble === 0x80) {
      kind = 'noteOff';
      noteEvents.push({
        type: 'noteOff',
        midi: data1,
        velocity: data2,
        timestampMs,
        source: 'ble',
        channel,
      });
    } else if (highNibble === 0xb0) {
      kind = 'cc';
      controlEvents.push({
        controller: data1,
        value: data2,
        timestampMs,
        source: 'ble',
        channel,
      });
    }

    messages.push({
      kind,
      status,
      channel,
      data1,
      data2,
      bleTimestampMs: currentTsMs,
      timestampMs,
    });

    justReadTimestamp = false;
    expectTimestampOrRunningData = true;
  }

  return { messages, noteEvents, controlEvents };
}

/** 浏览器 Web Bluetooth 最低限度类型定义（避免依赖额外 @types 包） */
interface WebBluetoothCharacteristicLike {
  startNotifications(): Promise<WebBluetoothCharacteristicLike>;
  stopNotifications(): Promise<WebBluetoothCharacteristicLike>;
  addEventListener(type: 'characteristicvaluechanged', listener: (ev: Event) => void): void;
  removeEventListener(type: 'characteristicvaluechanged', listener: (ev: Event) => void): void;
  value?: DataView;
}

interface WebBluetoothServiceLike {
  getCharacteristic(uuid: string): Promise<WebBluetoothCharacteristicLike>;
}

interface WebBluetoothServerLike {
  connected: boolean;
  connect(): Promise<WebBluetoothServerLike>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<WebBluetoothServiceLike>;
}

interface WebBluetoothDeviceLike {
  id: string;
  name?: string;
  gatt?: WebBluetoothServerLike;
  addEventListener(type: 'gattserverdisconnected', listener: () => void): void;
  removeEventListener(type: 'gattserverdisconnected', listener: () => void): void;
}

interface NavigatorWithBluetooth {
  bluetooth?: {
    requestDevice(options: {
      filters: Array<{ services: string[] }>;
    }): Promise<WebBluetoothDeviceLike>;
  };
}

export interface BleDriverCallbacks {
  onNoteEvent: (ev: NoteEvent) => void;
  onControlChange: (ev: ControlChangeEvent) => void;
  onDisconnect: () => void;
}

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as unknown as NavigatorWithBluetooth).bluetooth);
}

/**
 * 真实 Web Bluetooth BLE-MIDI 驱动
 */
export class BleMidiDriver {
  private device: WebBluetoothDeviceLike | null = null;
  private characteristic: WebBluetoothCharacteristicLike | null = null;
  private callbacks: BleDriverCallbacks;
  private valueHandler: ((ev: Event) => void) | null = null;
  private disconnectHandler: (() => void) | null = null;
  private activeMidis = new Set<number>();
  private sustainDown = false;

  constructor(callbacks: BleDriverCallbacks) {
    this.callbacks = callbacks;
  }

  async connect(): Promise<{ deviceName: string; deviceId: string }> {
    const nav = navigator as unknown as NavigatorWithBluetooth;
    if (!nav.bluetooth) {
      const err = new Error('Web Bluetooth API unavailable in current browser.');
      err.name = 'NotSupportedError';
      throw err;
    }

    const device = await nav.bluetooth.requestDevice({
      filters: [{ services: [BLE_MIDI_SERVICE_UUID] }],
    });

    if (!device.gatt) {
      const err = new Error('Selected BLE MIDI device has no GATT server.');
      err.name = 'NotSupportedError';
      throw err;
    }

    try {
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(BLE_MIDI_SERVICE_UUID);
      const characteristic = await service.getCharacteristic(BLE_MIDI_CHARACTERISTIC_UUID);

      this.device = device;
      this.characteristic = characteristic;

      this.valueHandler = (ev: Event) => {
        const target = ev.target as WebBluetoothCharacteristicLike | null;
        const dataView = target?.value;
        if (!dataView) return;
        const bytes = new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
        const parsed = parseBleMidiPacket(bytes, performance.now());
        for (const note of parsed.noteEvents) {
          if (note.type === 'noteOn' && note.velocity > 0) {
            this.activeMidis.add(note.midi);
          } else {
            this.activeMidis.delete(note.midi);
          }
          this.callbacks.onNoteEvent(note);
        }
        for (const cc of parsed.controlEvents) {
          if (cc.controller === 64) {
            this.sustainDown = cc.value >= 64;
          }
          this.callbacks.onControlChange(cc);
        }
      };

      this.disconnectHandler = () => {
        this.flushActiveInputs();
        this.cleanupListeners();
        this.device = null;
        this.characteristic = null;
        this.callbacks.onDisconnect();
      };

      characteristic.addEventListener('characteristicvaluechanged', this.valueHandler);
      device.addEventListener('gattserverdisconnected', this.disconnectHandler);
      await characteristic.startNotifications();

      return {
        deviceName: device.name || 'BLE-MIDI Piano',
        deviceId: device.id,
      };
    } catch (err) {
      this.flushActiveInputs();
      this.cleanupListeners();
      if (device.gatt?.connected) {
        try {
          device.gatt.disconnect();
        } catch {
          // ignore disconnect cleanup error
        }
      }
      this.device = null;
      this.characteristic = null;
      throw err;
    }
  }

  async disconnect(): Promise<void> {
    this.flushActiveInputs();
    try {
      if (this.characteristic) {
        await this.characteristic.stopNotifications();
      }
    } catch {
      // 忽略断连清理异常
    }
    this.cleanupListeners();
    if (this.device?.gatt?.connected) {
      this.device.gatt.disconnect();
    }
    this.device = null;
    this.characteristic = null;
  }

  private flushActiveInputs(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const midi of this.activeMidis) {
      this.callbacks.onNoteEvent({
        type: 'noteOff',
        midi,
        velocity: 0,
        timestampMs: now,
        source: 'ble',
      });
    }
    this.activeMidis.clear();
    if (this.sustainDown) {
      this.sustainDown = false;
      this.callbacks.onControlChange({
        controller: 64,
        value: 0,
        timestampMs: now,
        source: 'ble',
      });
    }
  }

  private cleanupListeners(): void {
    if (this.characteristic && this.valueHandler) {
      this.characteristic.removeEventListener('characteristicvaluechanged', this.valueHandler);
    }
    if (this.device && this.disconnectHandler) {
      this.device.removeEventListener('gattserverdisconnected', this.disconnectHandler);
    }
    this.valueHandler = null;
    this.disconnectHandler = null;
  }
}

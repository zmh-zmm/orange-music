import type { ControlChangeEvent, NoteEvent } from '../types';

export interface UsbMidiDriverCallbacks {
  onNoteEvent: (ev: NoteEvent) => void;
  onControlChange: (ev: ControlChangeEvent) => void;
  onDevicesChanged: (deviceNames: string[]) => void;
}

export function isWebMidiSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
}

/**
 * 真实 Web MIDI API (USB MIDI) 驱动
 * 支持热插拔检测、Standard MIDI 解析与 CC64 延音踏板
 */
export class UsbMidiDriver {
  private midiAccess: MIDIAccess | null = null;
  private callbacks: UsbMidiDriverCallbacks;
  private boundInputs = new Map<string, MIDIInput>();

  constructor(callbacks: UsbMidiDriverCallbacks) {
    this.callbacks = callbacks;
  }

  async connect(): Promise<string[]> {
    if (!isWebMidiSupported()) {
      const err = new Error('Web MIDI API unavailable in current browser.');
      err.name = 'NotSupportedError';
      throw err;
    }

    const access = await navigator.requestMIDIAccess({ sysex: false });
    this.midiAccess = access;
    access.onstatechange = () => {
      this.syncInputs();
    };
    return this.syncInputs();
  }

  disconnect(): void {
    for (const input of this.boundInputs.values()) {
      input.onmidimessage = null;
    }
    this.boundInputs.clear();
    if (this.midiAccess) {
      this.midiAccess.onstatechange = null;
      this.midiAccess = null;
    }
    this.callbacks.onDevicesChanged([]);
  }

  private syncInputs(): string[] {
    if (!this.midiAccess) return [];

    const activeIds = new Set<string>();
    const names: string[] = [];

    this.midiAccess.inputs.forEach((input) => {
      if (input.state === 'connected') {
        activeIds.add(input.id);
        names.push(input.name || `MIDI Device (${input.id.slice(0, 6)})`);
        if (!this.boundInputs.has(input.id)) {
          input.onmidimessage = (event: MIDIMessageEvent) => this.handleMidiMessage(event);
          this.boundInputs.set(input.id, input);
        }
      }
    });

    for (const [id, input] of this.boundInputs.entries()) {
      if (!activeIds.has(id)) {
        input.onmidimessage = null;
        this.boundInputs.delete(id);
      }
    }

    this.callbacks.onDevicesChanged(names);
    return names;
  }

  private handleMidiMessage(event: MIDIMessageEvent): void {
    const data = event.data;
    if (!data || data.length < 2) return;

    const status = data[0];
    const command = status & 0xf0;
    const channel = status & 0x0f;
    const data1 = data[1] & 0x7f;
    const data2 = data.length > 2 ? data[2] & 0x7f : 0;
    const timestampMs = performance.now();

    if (command === 0x90) {
      this.callbacks.onNoteEvent({
        type: data2 > 0 ? 'noteOn' : 'noteOff',
        midi: data1,
        velocity: data2,
        timestampMs,
        source: 'usb',
        channel,
      });
    } else if (command === 0x80) {
      this.callbacks.onNoteEvent({
        type: 'noteOff',
        midi: data1,
        velocity: data2,
        timestampMs,
        source: 'usb',
        channel,
      });
    } else if (command === 0xb0) {
      this.callbacks.onControlChange({
        controller: data1,
        value: data2,
        timestampMs,
        source: 'usb',
        channel,
      });
    }
  }
}

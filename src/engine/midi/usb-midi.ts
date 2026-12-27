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
  private activeMidisByInput = new Map<string, Set<number>>();
  private sustainByInput = new Map<string, boolean>();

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
    for (const id of this.boundInputs.keys()) {
      this.flushInput(id);
    }
    for (const input of this.boundInputs.values()) {
      input.onmidimessage = null;
    }
    this.boundInputs.clear();
    this.activeMidisByInput.clear();
    this.sustainByInput.clear();
    if (this.midiAccess) {
      this.midiAccess.onstatechange = null;
      this.midiAccess = null;
    }
    this.callbacks.onDevicesChanged([]);
  }

  private flushInput(inputId: string): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const midis = this.activeMidisByInput.get(inputId);
    if (midis) {
      for (const midi of midis) {
        this.callbacks.onNoteEvent({
          type: 'noteOff',
          midi,
          velocity: 0,
          timestampMs: now,
          source: 'usb',
        });
      }
      midis.clear();
    }
    this.activeMidisByInput.delete(inputId);
    if (this.sustainByInput.get(inputId)) {
      this.sustainByInput.set(inputId, false);
      this.callbacks.onControlChange({
        controller: 64,
        value: 0,
        timestampMs: now,
        source: 'usb',
      });
    }
    this.sustainByInput.delete(inputId);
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
          input.onmidimessage = (event: MIDIMessageEvent) =>
            this.handleMidiMessage(input.id, event);
          this.boundInputs.set(input.id, input);
        }
      }
    });

    for (const [id, input] of this.boundInputs.entries()) {
      if (!activeIds.has(id)) {
        input.onmidimessage = null;
        this.boundInputs.delete(id);
        this.flushInput(id);
      }
    }

    this.callbacks.onDevicesChanged(names);
    return names;
  }

  private handleMidiMessage(inputId: string, event: MIDIMessageEvent): void {
    const data = event.data;
    if (!data || data.length < 2) return;

    const status = data[0];
    const command = status & 0xf0;
    const channel = status & 0x0f;
    const data1 = data[1] & 0x7f;
    const data2 = data.length > 2 ? data[2] & 0x7f : 0;
    const timestampMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    if (command === 0x90) {
      const type = data2 > 0 ? 'noteOn' : 'noteOff';
      const set = this.activeMidisByInput.get(inputId) ?? new Set<number>();
      if (type === 'noteOn') {
        set.add(data1);
      } else {
        set.delete(data1);
      }
      this.activeMidisByInput.set(inputId, set);
      this.callbacks.onNoteEvent({
        type,
        midi: data1,
        velocity: data2,
        timestampMs,
        source: 'usb',
        channel,
      });
    } else if (command === 0x80) {
      this.activeMidisByInput.get(inputId)?.delete(data1);
      this.callbacks.onNoteEvent({
        type: 'noteOff',
        midi: data1,
        velocity: data2,
        timestampMs,
        source: 'usb',
        channel,
      });
    } else if (command === 0xb0) {
      if (data1 === 64) {
        this.sustainByInput.set(inputId, data2 >= 64);
      }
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

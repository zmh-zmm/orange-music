/**
 * 纯 TS Web MIDI Output 外接音源直通驱动（零 Vue 依赖）
 * - 支持端口扫描、热插拔监听、标准 NoteOn/NoteOff/CC 发送；
 * - 严格追踪所有活跃音符，在切换端口、断开或静音时必发 noteOff + CC 64=0 + CC 123=0 防挂音长鸣。
 */

export interface MidiOutputPortInfo {
  id: string;
  name: string;
  manufacturer: string;
}

export interface MidiOutputDriverCallbacks {
  onPortsChanged?: (ports: MidiOutputPortInfo[]) => void;
  onSelectedPortDisconnected?: (portId: string) => void;
}

export function isWebMidiOutputSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
}

export class MidiOutputDriver {
  private midiAccess: MIDIAccess | null = null;
  private outputs = new Map<string, MIDIOutput>();
  private selectedPortId: string | null = null;
  private activeNotes = new Set<string>(); // `${channel}:${midi}`
  private activeChannels = new Set<number>();
  private callbacks: MidiOutputDriverCallbacks;

  constructor(callbacks: MidiOutputDriverCallbacks = {}) {
    this.callbacks = callbacks;
  }

  setCallbacks(callbacks: MidiOutputDriverCallbacks): void {
    this.callbacks = callbacks;
  }

  private readonly handleStateChange = (): void => {
    this.syncOutputs(true);
  };

  async refreshOutputs(): Promise<MidiOutputPortInfo[]> {
    if (!isWebMidiOutputSupported()) {
      const err = new Error('Web MIDI API unavailable in current browser.');
      err.name = 'NotSupportedError';
      throw err;
    }

    if (!this.midiAccess) {
      const access = await navigator.requestMIDIAccess({ sysex: false });
      this.midiAccess = access;
      access.onstatechange = this.handleStateChange;
    }

    return this.syncOutputs(false);
  }

  private syncOutputs(notifyCallback: boolean): MidiOutputPortInfo[] {
    if (!this.midiAccess) return [];

    const nextMap = new Map<string, MIDIOutput>();
    const list: MidiOutputPortInfo[] = [];

    this.midiAccess.outputs.forEach((output) => {
      if (output.state === 'connected') {
        nextMap.set(output.id, output);
        list.push({
          id: output.id,
          name: output.name || `MIDI Output (${output.id.slice(0, 6)})`,
          manufacturer: output.manufacturer || '',
        });
      }
    });

    this.outputs = nextMap;

    const prevSelected = this.selectedPortId;
    if (prevSelected && !nextMap.has(prevSelected)) {
      this.activeNotes.clear();
      this.activeChannels.clear();
      this.selectedPortId = null;
      this.callbacks.onSelectedPortDisconnected?.(prevSelected);
    }

    if (notifyCallback) {
      this.callbacks.onPortsChanged?.(list);
    }

    return list;
  }

  getSelectedOutputId(): string | null {
    return this.selectedPortId;
  }

  getSelectedOutputName(): string | null {
    if (!this.selectedPortId) return null;
    const out = this.outputs.get(this.selectedPortId);
    return out ? out.name || `MIDI Output (${out.id.slice(0, 6)})` : null;
  }

  selectOutput(portId: string | null): boolean {
    if (this.selectedPortId && this.selectedPortId !== portId) {
      this.allNotesOff();
    }

    if (!portId) {
      this.selectedPortId = null;
      return true;
    }

    const target = this.outputs.get(portId);
    if (!target) {
      this.selectedPortId = null;
      return false;
    }

    this.selectedPortId = portId;
    return true;
  }

  private getCurrentOutput(): MIDIOutput | null {
    if (!this.selectedPortId) return null;
    const out = this.outputs.get(this.selectedPortId);
    if (!out || out.state !== 'connected') return null;
    return out;
  }

  private safeSend(output: MIDIOutput, bytes: number[]): void {
    try {
      output.send(bytes);
    } catch {
      // ignore transient port write error
    }
  }

  sendNoteOn(midi: number, velocity: number, channel = 0): void {
    const out = this.getCurrentOutput();
    if (!out) return;
    const ch = channel & 0x0f;
    const note = midi & 0x7f;
    const vel = Math.max(0, Math.min(127, Math.round(velocity))) & 0x7f;

    if (vel === 0) {
      this.sendNoteOff(note, ch);
      return;
    }

    this.activeNotes.add(`${ch}:${note}`);
    this.activeChannels.add(ch);
    this.safeSend(out, [0x90 | ch, note, vel]);
  }

  sendNoteOff(midi: number, channel = 0): void {
    const out = this.getCurrentOutput();
    const ch = channel & 0x0f;
    const note = midi & 0x7f;
    this.activeNotes.delete(`${ch}:${note}`);
    if (!out) return;
    this.safeSend(out, [0x80 | ch, note, 0]);
  }

  sendControlChange(controller: number, value: number, channel = 0): void {
    const out = this.getCurrentOutput();
    if (!out) return;
    const ch = channel & 0x0f;
    const cc = controller & 0x7f;
    const val = Math.max(0, Math.min(127, Math.round(value))) & 0x7f;
    this.activeChannels.add(ch);
    this.safeSend(out, [0xb0 | ch, cc, val]);
  }

  allNotesOff(): void {
    const out = this.getCurrentOutput();
    if (out) {
      for (const key of this.activeNotes) {
        const [chStr, noteStr] = key.split(':');
        const ch = Number(chStr) & 0x0f;
        const note = Number(noteStr) & 0x7f;
        this.safeSend(out, [0x80 | ch, note, 0]);
      }

      const channels = new Set<number>(this.activeChannels);
      channels.add(0);
      for (const ch of channels) {
        // CC 64 = 0 (Sustain off) & CC 123 = 0 (All Notes Off)
        this.safeSend(out, [0xb0 | (ch & 0x0f), 64, 0]);
        this.safeSend(out, [0xb0 | (ch & 0x0f), 123, 0]);
      }
    }

    this.activeNotes.clear();
    this.activeChannels.clear();
  }

  disconnect(): void {
    this.allNotesOff();
    this.selectedPortId = null;
    this.outputs.clear();
    if (this.midiAccess) {
      this.midiAccess.onstatechange = null;
      this.midiAccess = null;
    }
  }
}

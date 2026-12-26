import type {
  ControlChangeEvent,
  NoteEvent,
  ShortcutAction,
  ShortcutEvent,
} from '../types';

export type NoteEventListener = (event: NoteEvent) => void;
export type ControlChangeListener = (event: ControlChangeEvent) => void;
export type ShortcutListener = (event: ShortcutEvent) => void;

export interface ShortcutConfig {
  enablePedalDoubleTap: boolean;
  pedalDoubleTapAction: 'restart' | 'next-page';
  enableLowKeyShortcuts: boolean;
}

const LOW_KEY_SHORTCUT_MAP: Record<number, ShortcutAction> = {
  21: 'restart',     // A0
  22: 'pause',       // A#0
  23: 'toggle-mode', // B0
};

/**
 * 统一钢琴输入总线（纯 TS，零框架依赖）
 * 汇集 BLE-MIDI、USB MIDI、电脑键盘、模拟蓝牙琴四种输入源，
 * 对外发射标准 NoteEvent、CC 踏板事件以及免触控快捷键事件。
 */
export class PianoInputBus {
  private noteListeners = new Set<NoteEventListener>();
  private ccListeners = new Set<ControlChangeListener>();
  private shortcutListeners = new Set<ShortcutListener>();

  private activeNotes = new Set<number>();
  private sustainPedalDown = false;
  private lastPedalPressMs = 0;
  private pedalArmedForDoubleTap = false;
  private lowKeyShortcutsSuspended = false;

  private shortcutConfig: ShortcutConfig = {
    enablePedalDoubleTap: true,
    pedalDoubleTapAction: 'restart',
    enableLowKeyShortcuts: true,
  };

  setLowKeyShortcutsSuspended(suspended: boolean): void {
    this.lowKeyShortcutsSuspended = suspended;
    if (suspended) {
      this.pedalArmedForDoubleTap = false;
      this.lastPedalPressMs = 0;
    }
  }

  isLowKeyShortcutsSuspended(): boolean {
    return this.lowKeyShortcutsSuspended;
  }

  setShortcutConfig(config: Partial<ShortcutConfig>): void {
    this.shortcutConfig = {
      ...this.shortcutConfig,
      ...config,
    };
  }

  getShortcutConfig(): ShortcutConfig {
    return { ...this.shortcutConfig };
  }

  onNote(listener: NoteEventListener): () => void {
    this.noteListeners.add(listener);
    return () => this.noteListeners.delete(listener);
  }

  onControlChange(listener: ControlChangeListener): () => void {
    this.ccListeners.add(listener);
    return () => this.ccListeners.delete(listener);
  }

  onShortcut(listener: ShortcutListener): () => void {
    this.shortcutListeners.add(listener);
    return () => this.shortcutListeners.delete(listener);
  }

  emitNoteEvent(event: NoteEvent): void {
    // 琴上最低音区快捷键（测评激活时暂停拦截，使 A0/A#0/B0 作为正常钢琴音符下发）
    if (
      !this.lowKeyShortcutsSuspended &&
      this.shortcutConfig.enableLowKeyShortcuts &&
      event.source !== 'mock-ble' &&
      event.midi in LOW_KEY_SHORTCUT_MAP
    ) {
      if (event.type === 'noteOn') {
        const action = LOW_KEY_SHORTCUT_MAP[event.midi];
        this.emitShortcut({
          action,
          trigger: 'low-key',
          midi: event.midi,
          timestampMs: event.timestampMs,
        });
      }
      return;
    }

    if (event.type === 'noteOn' && event.velocity > 0) {
      this.activeNotes.add(event.midi);
    } else {
      this.activeNotes.delete(event.midi);
    }

    for (const listener of this.noteListeners) {
      listener(event);
    }
  }

  emitControlChange(event: ControlChangeEvent): void {
    if (event.controller === 64) {
      const pressed = event.value >= 64;
      const wasDown = this.sustainPedalDown;
      this.sustainPedalDown = pressed;

      // 延音踏板双击检测：按下 -> 抬起 -> 480ms 内再次按下（仅硬件/键盘且非测评激活态触发，避免演示换踏板或测评误触发重来）
      if (
        !this.lowKeyShortcutsSuspended &&
        this.shortcutConfig.enablePedalDoubleTap &&
        event.source !== 'mock-ble'
      ) {
        if (!wasDown && pressed) {
          const delta = event.timestampMs - this.lastPedalPressMs;
          if (this.pedalArmedForDoubleTap && delta > 60 && delta <= 480) {
            this.pedalArmedForDoubleTap = false;
            this.lastPedalPressMs = 0;
            this.emitShortcut({
              action: this.shortcutConfig.pedalDoubleTapAction,
              trigger: 'pedal-double-tap',
              timestampMs: event.timestampMs,
            });
          } else {
            this.lastPedalPressMs = event.timestampMs;
            this.pedalArmedForDoubleTap = false;
          }
        } else if (wasDown && !pressed) {
          if (event.timestampMs - this.lastPedalPressMs <= 420) {
            this.pedalArmedForDoubleTap = true;
          }
        }
      }
    }

    for (const listener of this.ccListeners) {
      listener(event);
    }
  }

  emitShortcut(event: ShortcutEvent): void {
    for (const listener of this.shortcutListeners) {
      listener(event);
    }
  }

  getActiveNotes(): number[] {
    return Array.from(this.activeNotes);
  }

  isSustainDown(): boolean {
    return this.sustainPedalDown;
  }

  clearActiveState(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const midi of Array.from(this.activeNotes)) {
      this.emitNoteEvent({
        type: 'noteOff',
        midi,
        velocity: 0,
        timestampMs: now,
        source: 'keyboard',
      });
    }
    this.activeNotes.clear();
    this.sustainPedalDown = false;
    this.pedalArmedForDoubleTap = false;
  }
}

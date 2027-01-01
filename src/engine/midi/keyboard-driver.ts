import type { ControlChangeEvent, NoteEvent } from '../types';

export interface KeyboardDriverCallbacks {
  onNoteEvent: (ev: NoteEvent) => void;
  onControlChange: (ev: ControlChangeEvent) => void;
  onOctaveShiftChange?: (shift: number) => void;
  onLeftOctaveShiftChange?: (shift: number) => void;
}

/**
 * 电脑物理键盘映射表（两排白键+黑键布局，默认基准 C4 = 60）
 * - 右手主音区白键：A(0:C) S(2:D) D(4:E) F(5:F) G(7:G) H(9:A) J(11:B) K(12:C+1) L(14:D+1) ;(16:E+1) '(17:F+1)
 * - 右手主音区黑键：W(1:C#) E(3:D#) T(6:F#) Y(8:G#) U(10:A#) O(13:C#+1) P(15:D#+1)
 * - 左手低音数字行：1–7 对应 C3..B3，8/9/0 对应低音黑键 C#3/F#3/G#3
 * - 整体移八度：Z / X (-2 .. +2)；左手低音独立移八度：[ / ] (-2 .. +1)；空格键 CC64 延音踏板
 */
const KEY_SEMITONE_MAP: Record<string, number> = {
  // 主音区白键（默认 C4 = 60 起）
  KeyA: 0,  // C4
  KeyS: 2,  // D4
  KeyD: 4,  // E4
  KeyF: 5,  // F4
  KeyG: 7,  // G4
  KeyH: 9,  // A4
  KeyJ: 11, // B4
  KeyK: 12, // C5
  KeyL: 14, // D5
  Semicolon: 16, // E5
  Quote: 17, // F5

  // 主音区黑键
  KeyW: 1,  // C#4
  KeyE: 3,  // D#4
  KeyT: 6,  // F#4
  KeyY: 8,  // G#4
  KeyU: 10, // A#4
  KeyO: 13, // C#5
  KeyP: 15, // D#5

  // 左手低音区数字行（默认 C3..B3，支持 [ / ] 独立偏移）
  Digit1: -12, // C3
  Digit2: -10, // D3
  Digit3: -8,  // E3
  Digit4: -7,  // F3
  Digit5: -5,  // G3
  Digit6: -3,  // A3
  Digit7: -1,  // B3
  Digit8: -11, // C#3
  Digit9: -6,  // F#3
  Digit0: -4,  // G#3
};

const LEFT_DIGIT_CODES = new Set<string>([
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
  'Digit9',
  'Digit0',
]);

const CODE_TO_LABEL: Record<string, string> = {
  KeyA: 'A',
  KeyS: 'S',
  KeyD: 'D',
  KeyF: 'F',
  KeyG: 'G',
  KeyH: 'H',
  KeyJ: 'J',
  KeyK: 'K',
  KeyL: 'L',
  Semicolon: ';',
  Quote: "'",
  KeyW: 'W',
  KeyE: 'E',
  KeyT: 'T',
  KeyY: 'Y',
  KeyU: 'U',
  KeyO: 'O',
  KeyP: 'P',
  Digit1: '1',
  Digit2: '2',
  Digit3: '3',
  Digit4: '4',
  Digit5: '5',
  Digit6: '6',
  Digit7: '7',
  Digit8: '8',
  Digit9: '9',
  Digit0: '0',
};

export function getKeyboardKeyHint(
  midi: number,
  octaveShift = 0,
  leftOctaveShift = 0
): string | null {
  const rhBaseMidi = 60 + octaveShift * 12;
  const rhOffset = midi - rhBaseMidi;
  for (const [code, semi] of Object.entries(KEY_SEMITONE_MAP)) {
    if (!LEFT_DIGIT_CODES.has(code) && semi === rhOffset && CODE_TO_LABEL[code]) {
      return CODE_TO_LABEL[code];
    }
  }

  const lhBaseMidi = 60 + (octaveShift + leftOctaveShift) * 12;
  const lhOffset = midi - lhBaseMidi;
  for (const [code, semi] of Object.entries(KEY_SEMITONE_MAP)) {
    if (LEFT_DIGIT_CODES.has(code) && semi === lhOffset && CODE_TO_LABEL[code]) {
      return CODE_TO_LABEL[code];
    }
  }
  return null;
}

/**
 * 电脑物理键盘演奏驱动
 * 两排键盘覆盖音域 + 数字行左手低音（支持 [ / ] 独立移八度） + Z/X 整体移八度 + 空格延音踏板
 */
export class KeyboardPianoDriver {
  private callbacks: KeyboardDriverCallbacks;
  private enabled = false;
  private octaveShift = 0;
  private leftOctaveShift = 0;
  private activeKeyToMidi = new Map<string, number>();
  private sustainDown = false;
  private keyDownListener: (e: KeyboardEvent) => void;
  private keyUpListener: (e: KeyboardEvent) => void;
  private blurListener: () => void;

  constructor(
    callbacks: KeyboardDriverCallbacks,
    initialOctaveShift = 0,
    initialLeftOctaveShift = 0
  ) {
    this.callbacks = callbacks;
    this.octaveShift = Math.max(-2, Math.min(2, initialOctaveShift));
    this.leftOctaveShift = Math.max(-2, Math.min(1, initialLeftOctaveShift));
    this.keyDownListener = (e) => this.handleKeyDown(e);
    this.keyUpListener = (e) => this.handleKeyUp(e);
    this.blurListener = () => this.releaseAll();
  }

  getOctaveShift(): number {
    return this.octaveShift;
  }

  setOctaveShift(shift: number): void {
    const clamped = Math.max(-2, Math.min(2, shift));
    if (clamped !== this.octaveShift) {
      this.releaseAll();
      this.octaveShift = clamped;
      this.callbacks.onOctaveShiftChange?.(clamped);
    }
  }

  getLeftOctaveShift(): number {
    return this.leftOctaveShift;
  }

  setLeftOctaveShift(shift: number): void {
    const clamped = Math.max(-2, Math.min(1, shift));
    if (clamped !== this.leftOctaveShift) {
      this.releaseAll();
      this.leftOctaveShift = clamped;
      this.callbacks.onLeftOctaveShiftChange?.(clamped);
    }
  }

  start(): void {
    if (this.enabled || typeof window === 'undefined') return;
    this.enabled = true;
    window.addEventListener('keydown', this.keyDownListener);
    window.addEventListener('keyup', this.keyUpListener);
    window.addEventListener('blur', this.blurListener);
  }

  stop(): void {
    if (!this.enabled || typeof window === 'undefined') return;
    this.enabled = false;
    this.releaseAll();
    window.removeEventListener('keydown', this.keyDownListener);
    window.removeEventListener('keyup', this.keyUpListener);
    window.removeEventListener('blur', this.blurListener);
  }

  releaseAll(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const midi of this.activeKeyToMidi.values()) {
      this.callbacks.onNoteEvent({
        type: 'noteOff',
        midi,
        velocity: 0,
        timestampMs: now,
        source: 'keyboard',
      });
    }
    this.activeKeyToMidi.clear();
    if (this.sustainDown) {
      this.sustainDown = false;
      this.callbacks.onControlChange({
        controller: 64,
        value: 0,
        timestampMs: now,
        source: 'keyboard',
      });
    }
  }

  private shouldIgnoreTarget(target: EventTarget | null, code?: string): boolean {
    if (
      typeof document !== 'undefined' &&
      document.querySelector(
        '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'
      )
    ) {
      return true;
    }
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
      return true;
    }
    // 当焦点位于交互控件（按钮 / 链接 / 选项卡 / 开关）上按 Space 时，不拦截 Space 延音，保留键盘无障碍操作
    if (
      code === 'Space' &&
      Boolean(target.closest('button, a, [role="button"], [role="tab"], [role="switch"]'))
    ) {
      return true;
    }
    return false;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.enabled || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.shouldIgnoreTarget(e.target, e.code)) return;

    if (e.code === 'KeyZ') {
      e.preventDefault();
      this.setOctaveShift(this.octaveShift - 1);
      return;
    }
    if (e.code === 'KeyX') {
      e.preventDefault();
      this.setOctaveShift(this.octaveShift + 1);
      return;
    }
    if (e.code === 'BracketLeft') {
      e.preventDefault();
      this.setLeftOctaveShift(this.leftOctaveShift - 1);
      return;
    }
    if (e.code === 'BracketRight') {
      e.preventDefault();
      this.setLeftOctaveShift(this.leftOctaveShift + 1);
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!this.sustainDown) {
        this.sustainDown = true;
        this.callbacks.onControlChange({
          controller: 64,
          value: 127,
          timestampMs: performance.now(),
          source: 'keyboard',
        });
      }
      return;
    }

    const semitone = KEY_SEMITONE_MAP[e.code];
    if (semitone === undefined) return;
    e.preventDefault();

    const effOctave = LEFT_DIGIT_CODES.has(e.code)
      ? this.octaveShift + this.leftOctaveShift
      : this.octaveShift;
    const midi = 60 + effOctave * 12 + semitone;
    if (midi < 21 || midi > 108) return;
    if (this.activeKeyToMidi.has(e.code)) return;

    this.activeKeyToMidi.set(e.code, midi);
    this.callbacks.onNoteEvent({
      type: 'noteOn',
      midi,
      velocity: 88,
      timestampMs: performance.now(),
      source: 'keyboard',
    });
  }

  private handleKeyUp(e: KeyboardEvent): void {
    if (e.code === 'Space') {
      if (this.sustainDown) {
        this.sustainDown = false;
        this.callbacks.onControlChange({
          controller: 64,
          value: 0,
          timestampMs: performance.now(),
          source: 'keyboard',
        });
      }
      return;
    }

    const midi = this.activeKeyToMidi.get(e.code);
    if (midi === undefined) return;
    this.activeKeyToMidi.delete(e.code);
    this.callbacks.onNoteEvent({
      type: 'noteOff',
      midi,
      velocity: 0,
      timestampMs: performance.now(),
      source: 'keyboard',
    });
  }
}

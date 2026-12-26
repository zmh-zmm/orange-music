/**
 * 高精度前瞻调度节拍器（基于 AudioContext.currentTime 前瞻队列，严禁粗糙 setInterval 驱动拍点）
 * 支持：
 * 1. 练习模式：声光节拍器（音频滴答 + 视觉拍点同步）
 * 2. 测评模式：纯视觉节拍器（强制静音，支持 4 拍视觉预备倒数 + 演奏期拍点闪烁）
 */

import { sharedMobileAudioUnlocker } from './mobile-audio-unlock';

export interface MetronomeTickEvent {
  /** 当前小节内第几拍 (1 .. beatsPerBar) */
  beatInBar: number;
  /** 全局递增拍序号 (0-based) */
  totalBeatIndex: number;
  isAccent: boolean;
  /** 是否处于开弹前视觉预备倒数阶段 */
  isCountIn: boolean;
  /** 倒数剩余数字（如 4, 3, 2, 1），非倒数阶段为 0 */
  countInNumber: number;
  /** 精确调度时间（AudioContext currentTime 或 monotonic sec） */
  scheduledTimeSec: number;
}

export interface MetronomeOptions {
  bpm: number;
  beatsPerBar: number;
  audioEnabled: boolean;
  countInBeats?: number;
  onTick: (event: MetronomeTickEvent) => void;
  onCountInComplete?: () => void;
}

export class PrecisionMetronome {
  private audioCtx: AudioContext | null = null;
  private lookaheadTimer: number | null = null;
  private visualTimers: number[] = [];

  private running = false;
  private bpm = 90;
  private beatsPerBar = 4;
  private audioEnabled = true;
  private countInRemaining = 0;
  private countInTotal = 0;
  private totalBeatIndex = 0;
  private nextBeatAudioTime = 0;

  private onTick: ((event: MetronomeTickEvent) => void) | null = null;
  private onCountInComplete: (() => void) | null = null;

  /** 前瞻调度窗口 120ms，调度器唤醒步长 25ms */
  private readonly scheduleAheadSec = 0.12;
  private readonly schedulerIntervalMs = 25;

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state !== 'running') {
      sharedMobileAudioUnlocker.wakeAudioContextSync(this.audioCtx);
    }
    return this.audioCtx;
  }

  unlockSync(): AudioContext | null {
    let ctx: AudioContext | null = null;
    sharedMobileAudioUnlocker.unlockSync(() => {
      ctx = this.ensureAudioContext();
      return ctx;
    });
    return ctx;
  }

  private nowSec(): number {
    return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
  }

  start(options: MetronomeOptions): void {
    this.stop();
    this.ensureAudioContext();

    this.bpm = Math.max(25, Math.min(240, options.bpm));
    this.beatsPerBar = Math.max(1, Math.min(12, options.beatsPerBar));
    this.audioEnabled = options.audioEnabled;
    this.countInTotal = options.countInBeats ?? 0;
    this.countInRemaining = this.countInTotal;
    this.totalBeatIndex = 0;
    this.onTick = options.onTick;
    this.onCountInComplete = options.onCountInComplete ?? null;

    this.running = true;
    this.nextBeatAudioTime = this.nowSec() + 0.04;
    this.schedulerLoop();
  }

  setBpm(bpm: number): void {
    this.bpm = Math.max(25, Math.min(240, bpm));
  }

  setAudioEnabled(enabled: boolean): void {
    this.audioEnabled = enabled;
  }

  isRunning(): boolean {
    return this.running;
  }

  stop(): void {
    this.running = false;
    if (this.lookaheadTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.lookaheadTimer);
      this.lookaheadTimer = null;
    }
    if (typeof window !== 'undefined') {
      for (const tid of this.visualTimers) {
        window.clearTimeout(tid);
      }
    }
    this.visualTimers = [];
  }

  dispose(): void {
    this.stop();
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
  }

  private schedulerLoop(): void {
    if (!this.running) return;

    const current = this.nowSec();
    while (this.nextBeatAudioTime < current + this.scheduleAheadSec) {
      this.scheduleBeat(this.nextBeatAudioTime);
      const secondsPerBeat = 60.0 / this.bpm;
      this.nextBeatAudioTime += secondsPerBeat;
    }

    if (typeof window !== 'undefined') {
      this.lookaheadTimer = window.setTimeout(
        () => this.schedulerLoop(),
        this.schedulerIntervalMs
      );
    }
  }

  private scheduleBeat(beatTimeSec: number): void {
    const isCountIn = this.countInRemaining > 0;
    const countInNumber = isCountIn ? this.countInRemaining : 0;

    let beatInBar: number;
    let isAccent: boolean;
    let triggerCountInEnd = false;

    if (isCountIn) {
      const countIdx = this.countInTotal - this.countInRemaining;
      beatInBar = (countIdx % this.beatsPerBar) + 1;
      isAccent = beatInBar === 1;
      this.countInRemaining--;
      if (this.countInRemaining === 0) {
        triggerCountInEnd = true;
      }
    } else {
      beatInBar = (this.totalBeatIndex % this.beatsPerBar) + 1;
      isAccent = beatInBar === 1;
      this.totalBeatIndex++;
    }

    const delayMs = Math.max(0, (beatTimeSec - this.nowSec()) * 1000);

    // 仅当 audioEnabled === true 且 AudioContext 处于 running 时调度精确 Web Audio 节拍声；
    // 视觉倒数与拍点由单调时钟驱动，彻底避免浏览器 AudioContext suspended 时倒数卡死。
    if (this.audioEnabled && this.audioCtx && this.audioCtx.state === 'running') {
      const audioBeatTime = this.audioCtx.currentTime + Math.max(0.005, delayMs / 1000);
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isAccent ? 1046.5 : 783.99, audioBeatTime);

      gain.gain.setValueAtTime(0.0001, audioBeatTime);
      gain.gain.linearRampToValueAtTime(isAccent ? 0.28 : 0.17, audioBeatTime + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioBeatTime + 0.055);

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);

      osc.start(audioBeatTime);
      osc.stop(audioBeatTime + 0.065);
    }
    const tickEvent: MetronomeTickEvent = {
      beatInBar,
      totalBeatIndex: this.totalBeatIndex,
      isAccent,
      isCountIn,
      countInNumber,
      scheduledTimeSec: beatTimeSec,
    };

    if (typeof window !== 'undefined') {
      const visualId = window.setTimeout(() => {
        if (!this.running) return;
        this.onTick?.(tickEvent);
      }, delayMs);
      this.visualTimers.push(visualId);

      // 当预备最后一拍走完一拍时长后（即正拍起拍点），回调通知正式开始测评
      if (triggerCountInEnd && this.onCountInComplete) {
        const startPlayDelayMs = delayMs + (60 / this.bpm) * 1000;
        const completeId = window.setTimeout(() => {
          if (!this.running) return;
          this.onCountInComplete?.();
        }, startPlayDelayMs);
        this.visualTimers.push(completeId);
      }
    }
  }
}

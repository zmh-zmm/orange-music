import type { ParsedScore } from '../types';
import { MockBlePianoDriver } from '../midi/mock-ble-driver';
import type { InstrumentAudioEngine } from './instrument-engine';

export interface AuditionCallbacks {
  onPlayingChange?: (playing: boolean) => void;
}

/**
 * 沉浸式曲目详情抽屉专用「真钢前奏试听」控制器（纯 TS，脱离 Vue 响应式）
 * - 使用 MockBlePianoDriver + InstrumentAudioEngine（强制三角大钢琴 3 力度层 + 大厅混响）试听 8-10 秒主题片段；
 * - 关窗、切曲或切入测评模式时立即 stopAll + CC64=0，且绝不绕过外部静音锁。
 */
export class ScoreAuditionController {
  private instrument: InstrumentAudioEngine;
  private isHardMutedLocked: () => boolean;
  private driver: MockBlePianoDriver;
  private playing = false;
  private previewStopTimer: number | null = null;
  private onPlayingChange?: (playing: boolean) => void;

  constructor(options: {
    instrument: InstrumentAudioEngine;
    isHardMutedLocked: () => boolean;
  }) {
    this.instrument = options.instrument;
    this.isHardMutedLocked = options.isHardMutedLocked;
    this.driver = new MockBlePianoDriver(
      (ev) => {
        if (!this.playing || this.isHardMutedLocked()) return;
        if (ev.type === 'noteOn' && ev.velocity > 0) {
          this.instrument.noteOn(ev.midi, ev.velocity, 'grand_piano');
        } else {
          this.instrument.noteOff(ev.midi, 'grand_piano');
        }
      },
      (cc) => {
        if (cc.controller === 64) {
          this.instrument.setSustain(cc.value >= 64);
        }
      }
    );
  }

  isPlaying(): boolean {
    return this.playing;
  }

  startPreview(
    score: ParsedScore,
    options?:
      | AuditionCallbacks
      | (AuditionCallbacks & { startMeasure?: number; endMeasure?: number })
  ): boolean {
    this.stopPreview();
    if (this.isHardMutedLocked()) {
      return false;
    }

    this.onPlayingChange = options?.onPlayingChange;
    this.instrument.unlockSync();
    this.instrument.setForceGrandPianoOnly(true);
    this.instrument.setMuted(false);
    this.instrument.preloadActive();

    const startM = Math.max(
      1,
      Math.min(score.totalMeasures, options && 'startMeasure' in options ? options.startMeasure ?? 1 : 1)
    );
    const startBeat =
      score.measures.find((m) => m.measureNumber === startM)?.startBeat ?? 0;
    const windowBeats = (score.targetBpm / 60) * 9.5;

    // 从指定乐段起点起算 8–10 秒主题窗口，并尊重该乐段上限（若传入 endMeasure）
    const maxMeasureInTenSec = score.measures
      .filter(
        (m) =>
          m.measureNumber >= startM && m.startBeat - startBeat < windowBeats
      )
      .reduce((acc, m) => Math.max(acc, m.measureNumber), startM);

    const explicitEnd =
      options && 'endMeasure' in options && typeof options.endMeasure === 'number'
        ? Math.max(startM, Math.min(score.totalMeasures, options.endMeasure))
        : score.totalMeasures;

    const endMeasure = Math.max(
      startM,
      Math.min(explicitEnd, Math.max(Math.min(explicitEnd, startM + 1), maxMeasureInTenSec))
    );

    this.playing = true;
    this.onPlayingChange?.(true);

    if (typeof window !== 'undefined') {
      this.previewStopTimer = window.setTimeout(() => {
        this.stopPreview();
      }, 10_000);
    }

    this.driver.startPlayback(score, {
      profile: 'accurate',
      startMeasure: startM,
      endMeasure,
      initialDelayMs: 60,
      enableAutoPedal: true,
      onComplete: () => {
        this.stopPreview();
      },
    });
    return true;
  }

  stopPreview(): void {
    if (this.previewStopTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.previewStopTimer);
      this.previewStopTimer = null;
    }
    this.driver.stop();
    this.instrument.setSustain(false);
    this.instrument.stopAll(true);
    this.instrument.setForceGrandPianoOnly(false);

    if (this.isHardMutedLocked()) {
      this.instrument.setMuted(true);
    }

    const wasPlaying = this.playing;
    this.playing = false;
    if (wasPlaying) {
      this.onPlayingChange?.(false);
    }
    this.onPlayingChange = undefined;
  }
}

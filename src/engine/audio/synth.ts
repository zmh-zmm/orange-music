import type { InstrumentId } from '../../config/audio';
import { safeFetchArrayBuffer } from '../net/safe-fetch';
import { sharedMobileAudioUnlocker } from './mobile-audio-unlock';

/**
 * Web Audio 多音色物理合成发声引擎（纯 TS，零外部依赖）
 * 特点：
 * 1. 既可独立作为 v0.1 零依赖合成引擎使用，也可挂载到外部混响总线充当 6 种乐器的离线零延迟兜底音源。
 * 2. 支持硬静音锁（muted = true 时绝对不创建或触发任何发声节点，严格满足测评模式「强制完全无声」要求）。
 * 3. 支持 CC64 延音踏板物理衰减行为，并支持按 voiceKey 隔离 Layer / Split 同时发声。
 */

interface ActiveVoice {
  stop: (immediate?: boolean) => void;
  sustained: boolean;
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class PianoSynthEngine {
  private ctx: AudioContext | null = null;
  private ownsContext = true;
  private outputTarget: AudioNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private sampleBuffers = new Map<number, AudioBuffer>();
  private activeVoices = new Map<string, ActiveVoice>();
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private masterVolume = 0.72;
  private sustainPedalDown = false;

  /**
   * 允许上层 InstrumentEngine 注入共享 AudioContext 与混响总线入口节点，
   * 使离线合成音色也能完整享受音乐厅混响与统一主静音锁。
   */
  attachExternalBus(ctx: AudioContext, destination: AudioNode): void {
    this.ctx = ctx;
    this.ownsContext = false;
    this.outputTarget = destination;
    this.compressor = null;
    this.masterGain = null;
  }

  private getOutputNode(): AudioNode | null {
    if (this.outputTarget) return this.outputTarget;
    return this.compressor;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx && this.outputTarget) {
      if (this.ctx.state !== 'running') {
        sharedMobileAudioUnlocker.wakeAudioContextSync(this.ctx);
      }
      return this.ctx;
    }

    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.ownsContext = true;
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.2;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state !== 'running') {
      sharedMobileAudioUnlocker.wakeAudioContextSync(this.ctx);
    }
    return this.ctx;
  }

  unlockSync(): AudioContext | null {
    let ctx: AudioContext | null = null;
    sharedMobileAudioUnlocker.unlockSync(() => {
      ctx = this.ensureContext();
      return ctx;
    });
    return ctx;
  }

  async unlock(): Promise<void> {
    const ctx = this.unlockSync();
    if (ctx && ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        // ignore deferred resume failure
      }
    }
  }

  async tryLoadSample(midi: number, url: string): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    try {
      const arr = await safeFetchArrayBuffer(url, { timeoutMs: 8000 });
      const decoded = await ctx.decodeAudioData(arr);
      this.sampleBuffers.set(midi, decoded);
      return true;
    } catch {
      return false;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.01
      );
    }
    if (muted) {
      this.stopAll(true);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setVolume(volume: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  setSustain(down: boolean): void {
    const wasDown = this.sustainPedalDown;
    this.sustainPedalDown = down;
    if (wasDown && !down) {
      for (const [key, voice] of this.activeVoices.entries()) {
        if (voice.sustained) {
          voice.stop(false);
          this.activeVoices.delete(key);
        }
      }
    }
  }

  noteOn(
    midi: number,
    velocity = 88,
    timbre: InstrumentId = 'grand_piano',
    gainScale = 1.0,
    voiceKey = String(midi)
  ): void {
    if (this.muted || velocity <= 0) return;
    const ctx = this.ensureContext();
    const outNode = this.getOutputNode();
    if (!ctx || !outNode) return;

    const existing = this.activeVoices.get(voiceKey);
    if (existing) {
      existing.stop(true);
      this.activeVoices.delete(voiceKey);
    }

    if (timbre === 'grand_piano') {
      const sample = this.sampleBuffers.get(midi);
      if (sample) {
        this.playSampleVoice(ctx, outNode, voiceKey, velocity, sample, gainScale);
        return;
      }
    }

    if (timbre === 'percussion') {
      this.playPercussionSynthVoice(ctx, outNode, voiceKey, midi, velocity, gainScale);
      return;
    }

    if (timbre === 'electric_piano') {
      this.playElectricPianoVoice(ctx, outNode, voiceKey, midi, velocity, gainScale);
      return;
    }

    if (timbre === 'strings') {
      this.playStringsVoice(ctx, outNode, voiceKey, midi, velocity, gainScale);
      return;
    }

    if (timbre === 'organ') {
      this.playOrganVoice(ctx, outNode, voiceKey, midi, velocity, gainScale);
      return;
    }

    if (timbre === 'celesta') {
      this.playCelestaVoice(ctx, outNode, voiceKey, midi, velocity, gainScale);
      return;
    }

    this.playSynthesizedPianoVoice(ctx, outNode, voiceKey, midi, velocity, gainScale);
  }

  noteOff(midi: number, voiceKey?: string): void {
    if (voiceKey) {
      this.releaseVoiceKey(voiceKey);
      return;
    }
    const prefix = `${midi}:`;
    for (const key of Array.from(this.activeVoices.keys())) {
      if (key === String(midi) || key.startsWith(prefix)) {
        this.releaseVoiceKey(key);
      }
    }
  }

  private releaseVoiceKey(voiceKey: string): void {
    const voice = this.activeVoices.get(voiceKey);
    if (!voice) return;
    if (this.sustainPedalDown) {
      voice.sustained = true;
      return;
    }
    voice.stop(false);
    this.activeVoices.delete(voiceKey);
  }

  playDemoNote(
    midi: number,
    durationSec = 0.45,
    velocity = 80,
    timbre: InstrumentId = 'grand_piano'
  ): void {
    if (this.muted) return;
    const key = `demo:${midi}`;
    this.noteOn(midi, velocity, timbre, 1.0, key);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        this.releaseVoiceKey(key);
      }, Math.max(80, durationSec * 1000));
    }
  }

  stopAll(immediate = false): void {
    for (const voice of this.activeVoices.values()) {
      voice.stop(immediate);
    }
    this.activeVoices.clear();
    this.sustainPedalDown = false;
  }

  dispose(): void {
    this.stopAll(true);
    if (this.ctx && this.ownsContext) {
      void this.ctx.close();
    }
    this.ctx = null;
    this.outputTarget = null;
    this.masterGain = null;
    this.compressor = null;
  }

  private playSampleVoice(
    ctx: AudioContext,
    outNode: AudioNode,
    voiceKey: string,
    velocity: number,
    buffer: AudioBuffer,
    gainScale: number
  ): void {
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    const amp = Math.max(0.08, Math.min(1, velocity / 127)) * 0.65 * gainScale;
    gain.gain.setValueAtTime(amp, now);
    src.connect(gain);
    gain.connect(outNode);
    src.start(now);

    const stop = (immediate = false) => {
      const t = ctx.currentTime;
      const release = immediate ? 0.03 : 0.28;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.exponentialRampToValueAtTime(0.0005, t + release);
      try {
        src.stop(t + release + 0.02);
      } catch {
        // ignore already stopped
      }
    };

    this.activeVoices.set(voiceKey, { stop, sustained: false });
  }

  private playSynthesizedPianoVoice(
    ctx: AudioContext,
    outNode: AudioNode,
    voiceKey: string,
    midi: number,
    velocity: number,
    gainScale: number
  ): void {
    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const velNorm = Math.max(0.1, Math.min(1, velocity / 127));
    const pitchFactor = Math.max(0.35, Math.min(2.2, 60 / Math.max(21, midi)));
    const decayTime = 1.6 * pitchFactor;

    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoff = Math.min(4600, freq * (2.2 + velNorm * 3.6));
    filter.frequency.setValueAtTime(cutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, freq * 1.35), now + decayTime);
    filter.Q.value = 0.65;

    const peakAmp = (0.14 + velNorm * 0.22) * (midi < 48 ? 1.15 : 1.0) * gainScale;
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(Math.max(0.0002, peakAmp), now + 0.008);
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peakAmp * 0.35), now + 0.14);
    voiceGain.gain.exponentialRampToValueAtTime(0.0008, now + decayTime + 1.2);

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.28;

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3.002, now);
    const osc3Gain = ctx.createGain();
    osc3Gain.gain.value = 0.08 * velNorm;

    const hammerOsc = ctx.createOscillator();
    hammerOsc.type = 'sine';
    hammerOsc.frequency.setValueAtTime(Math.min(2400, freq * 3.5), now);
    const hammerGain = ctx.createGain();
    hammerGain.gain.setValueAtTime(0.028 * velNorm * gainScale, now);
    hammerGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    osc3.connect(osc3Gain);
    osc3Gain.connect(filter);
    hammerOsc.connect(hammerGain);
    hammerGain.connect(filter);

    filter.connect(voiceGain);
    voiceGain.connect(outNode);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    hammerOsc.start(now);

    const autoStopAt = now + decayTime + 1.3;
    osc1.stop(autoStopAt);
    osc2.stop(autoStopAt);
    osc3.stop(autoStopAt);
    hammerOsc.stop(now + 0.035);

    this.registerVoiceStopper(voiceKey, ctx, voiceGain, [osc1, osc2, osc3], 0.22);
  }

  private playElectricPianoVoice(
    ctx: AudioContext,
    outNode: AudioNode,
    voiceKey: string,
    midi: number,
    velocity: number,
    gainScale: number
  ): void {
    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const velNorm = Math.max(0.1, Math.min(1, velocity / 127));
    const amp = (0.15 + velNorm * 0.22) * gainScale;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(amp, now + 0.005);
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.001, amp * 0.48), now + 0.18);
    voiceGain.gain.exponentialRampToValueAtTime(0.0008, now + 2.3);

    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, now);

    // Classic electric piano tine bell FM shimmer
    const modOsc = ctx.createOscillator();
    modOsc.type = 'sine';
    modOsc.frequency.setValueAtTime(freq * 7, now);
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(freq * 0.55 * velNorm, now);
    modGain.gain.exponentialRampToValueAtTime(0.5, now + 0.14);

    const warmHarm = ctx.createOscillator();
    warmHarm.type = 'triangle';
    warmHarm.frequency.setValueAtTime(freq * 2, now);
    const warmGain = ctx.createGain();
    warmGain.gain.value = 0.16;

    modOsc.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(voiceGain);
    warmHarm.connect(warmGain);
    warmGain.connect(voiceGain);
    voiceGain.connect(outNode);

    carrier.start(now);
    modOsc.start(now);
    warmHarm.start(now);
    carrier.stop(now + 2.4);
    modOsc.stop(now + 0.3);
    warmHarm.stop(now + 2.4);

    this.registerVoiceStopper(voiceKey, ctx, voiceGain, [carrier, warmHarm], 0.25);
  }

  private playStringsVoice(
    ctx: AudioContext,
    outNode: AudioNode,
    voiceKey: string,
    midi: number,
    velocity: number,
    gainScale: number
  ): void {
    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const velNorm = Math.max(0.1, Math.min(1, velocity / 127));
    const amp = (0.1 + velNorm * 0.14) * gainScale;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(amp, now + 0.16);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(2800, freq * 3.4 + 600), now);
    filter.Q.value = 0.55;

    // 柔化弦乐叠音：改用双三角波微失谐，去掉刺耳锯齿毛刺
    const oscA = ctx.createOscillator();
    oscA.type = 'triangle';
    oscA.frequency.setValueAtTime(freq, now);
    oscA.detune.value = -6;

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(freq, now);
    oscB.detune.value = 6;

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(voiceGain);
    voiceGain.connect(outNode);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + 8);
    oscB.stop(now + 8);

    this.registerVoiceStopper(voiceKey, ctx, voiceGain, [oscA, oscB], 0.42);
  }

  private playOrganVoice(
    ctx: AudioContext,
    outNode: AudioNode,
    voiceKey: string,
    midi: number,
    velocity: number,
    gainScale: number
  ): void {
    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const velNorm = Math.max(0.15, Math.min(1, velocity / 127));
    const amp = (0.1 + velNorm * 0.14) * gainScale;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(amp, now + 0.015);

    const drawbarMults = [0.5, 1, 2, 3, 4];
    const drawbarWeights = [0.45, 0.85, 0.5, 0.25, 0.2];
    const oscs: OscillatorNode[] = [];

    drawbarMults.forEach((mult, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * mult, now);
      const g = ctx.createGain();
      g.gain.value = drawbarWeights[idx];
      osc.connect(g);
      g.connect(voiceGain);
      osc.start(now);
      osc.stop(now + 8);
      oscs.push(osc);
    });

    voiceGain.connect(outNode);
    this.registerVoiceStopper(voiceKey, ctx, voiceGain, oscs, 0.08);
  }

  private playCelestaVoice(
    ctx: AudioContext,
    outNode: AudioNode,
    voiceKey: string,
    midi: number,
    velocity: number,
    gainScale: number
  ): void {
    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const velNorm = Math.max(0.1, Math.min(1, velocity / 127));
    const amp = (0.16 + velNorm * 0.22) * gainScale;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(amp, now + 0.004);
    voiceGain.gain.exponentialRampToValueAtTime(0.0008, now + 1.45);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 4, now);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.24, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    osc1.connect(voiceGain);
    osc2.connect(g2);
    g2.connect(voiceGain);
    voiceGain.connect(outNode);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.5);
    osc2.stop(now + 0.4);

    this.registerVoiceStopper(voiceKey, ctx, voiceGain, [osc1, osc2], 0.18);
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    if (typeof ctx.createBuffer !== 'function') return null;
    const length = Math.max(1, Math.round(ctx.sampleRate * 0.5));
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 0x51a97f3b;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private playPercussionSynthVoice(
    ctx: AudioContext,
    outNode: AudioNode,
    voiceKey: string,
    midi: number,
    velocity: number,
    gainScale: number
  ): void {
    const now = ctx.currentTime;
    const velNorm = Math.max(0.15, Math.min(1, velocity / 127));
    const slot = ((midi % 12) + 12) % 12;

    const voiceGain = ctx.createGain();
    voiceGain.connect(outNode);
    const stoppables: AudioScheduledSourceNode[] = [];
    const noiseBuf = this.ensureNoiseBuffer(ctx);

    const spawnNoiseBurst = (
      filterType: BiquadFilterType,
      cutoffHz: number,
      qVal: number,
      peakGain: number,
      decaySec: number
    ) => {
      if (!noiseBuf || typeof ctx.createBufferSource !== 'function') return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(cutoffHz, now);
      filter.Q.value = qVal;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(peakGain, now);
      nGain.gain.exponentialRampToValueAtTime(0.0005, now + decaySec);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(voiceGain);
      src.start(now);
      src.stop(now + decaySec + 0.03);
      stoppables.push(src);
    };

    if (slot === 0 || slot === 6 || slot === 9) {
      // Kick variants (Classic Acoustic / Warm Analog Pulse / Deep Electro Punch)
      const startFreq = slot === 6 ? 128 : slot === 9 ? 165 : 148;
      const endFreq = slot === 6 ? 48 : slot === 9 ? 42 : 46;
      const dur = slot === 6 ? 0.24 : 0.3;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.11);
      voiceGain.gain.setValueAtTime(0.5 * velNorm * gainScale, now);
      voiceGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      osc.connect(voiceGain);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      stoppables.push(osc);
      spawnNoiseBurst('lowpass', 1800, 0.7, 0.12 * velNorm * gainScale, 0.025);
      this.registerVoiceStopper(voiceKey, ctx, voiceGain, stoppables, 0.05);
      return;
    }

    if (slot === 1 || slot === 7 || slot === 10) {
      // Snare / Rim Clap / Electro Snare
      const bodyStart = slot === 7 ? 225 : slot === 10 ? 205 : 185;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bodyStart, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.085);
      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.32 * velNorm * gainScale, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);
      osc.connect(bodyGain);
      bodyGain.connect(voiceGain);
      osc.start(now);
      osc.stop(now + 0.18);
      stoppables.push(osc);

      voiceGain.gain.setValueAtTime(1, now);
      spawnNoiseBurst(
        'bandpass',
        slot === 7 ? 2600 : 2100,
        0.9,
        0.42 * velNorm * gainScale,
        slot === 10 ? 0.22 : 0.17
      );
      this.registerVoiceStopper(voiceKey, ctx, voiceGain, stoppables, 0.04);
      return;
    }

    if (slot === 2 || slot === 8 || slot === 11) {
      // Closed Hi-Hat / Open Hi-Hat / Ride Shimmer
      const decay = slot === 11 ? 0.34 : slot === 8 ? 0.26 : 0.075;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(slot === 11 ? 820 : 640, now);
      const metalFilter = ctx.createBiquadFilter();
      metalFilter.type = 'highpass';
      metalFilter.frequency.setValueAtTime(2800, now);
      const metalGain = ctx.createGain();
      metalGain.gain.setValueAtTime(0.08 * velNorm * gainScale, now);
      metalGain.gain.exponentialRampToValueAtTime(0.0005, now + decay * 0.7);
      osc.connect(metalFilter);
      metalFilter.connect(metalGain);
      metalGain.connect(voiceGain);
      osc.start(now);
      osc.stop(now + decay + 0.02);
      stoppables.push(osc);

      voiceGain.gain.setValueAtTime(1, now);
      spawnNoiseBurst('highpass', slot === 11 ? 4200 : 5600, 0.8, 0.26 * velNorm * gainScale, decay);
      this.registerVoiceStopper(voiceKey, ctx, voiceGain, stoppables, 0.03);
      return;
    }

    // Slots 3, 4, 5 -> Hi / Mid / Low Toms
    const tomFreqMap: Record<number, [number, number]> = {
      3: [235, 132],
      4: [176, 98],
      5: [132, 72],
    };
    const [hiF, loF] = tomFreqMap[slot] ?? [165, 92];
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(hiF, now);
    osc.frequency.exponentialRampToValueAtTime(loF, now + 0.14);
    voiceGain.gain.setValueAtTime(0.36 * velNorm * gainScale, now);
    voiceGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);
    osc.connect(voiceGain);
    osc.start(now);
    osc.stop(now + 0.26);
    stoppables.push(osc);
    spawnNoiseBurst('bandpass', hiF * 3.2, 1.1, 0.09 * velNorm * gainScale, 0.045);
    this.registerVoiceStopper(voiceKey, ctx, voiceGain, stoppables, 0.04);
  }

  private registerVoiceStopper(
    voiceKey: string,
    ctx: AudioContext,
    voiceGain: GainNode,
    oscs: AudioScheduledSourceNode[],
    releaseSec: number
  ): void {
    let stopped = false;
    const stop = (immediate = false) => {
      if (stopped) return;
      stopped = true;
      const t = ctx.currentTime;
      const release = immediate ? 0.025 : releaseSec;
      try {
        voiceGain.gain.cancelScheduledValues(t);
        voiceGain.gain.setValueAtTime(Math.max(0.0008, voiceGain.gain.value), t);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + release);
        const endT = t + release + 0.02;
        for (const osc of oscs) {
          osc.stop(endT);
        }
      } catch {
        // ignore nodes already stopped
      }
    };

    this.activeVoices.set(voiceKey, { stop, sustained: false });
  }
}

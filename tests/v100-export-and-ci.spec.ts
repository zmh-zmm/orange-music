// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RecordingExportSheet from '../src/components/RecordingExportSheet.vue';
import { APP_CONFIG } from '../src/config/app';
import {
  encodeVlq,
  exportRecordingToMidiBytes,
  sanitizeExportFilename,
} from '../src/engine/export/midi-exporter';
import { detectVideoExportSupport } from '../src/engine/export/video-exporter';
import { encodePcmToWav } from '../src/engine/export/wav-encoder';
import { resolveRecordingNotesWithPedal } from '../src/engine/export/wav-exporter';
import { parseMidiArrayBuffer } from '../src/engine/score/midi-parser';
import type { RecordingSession } from '../src/engine/types';
import { setLocale } from '../src/i18n';

const ROOT = resolve(__dirname, '..');

function makeDualTrackRecording(): RecordingSession {
  return {
    id: 'rec-v100-dual',
    reportId: 'freeplay-v100',
    kind: 'freeplay',
    scoreId: 'studio-freestyle',
    scoreTitle: '月光即兴 / Moonlight:Test*',
    createdAt: Date.now(),
    durationMs: 3200,
    targetBpm: 96,
    detectedBpm: 96,
    overallScore: 0,
    stars: 0,
    source: 'keyboard',
    instrumentMeta: {
      kind: 'freestyle',
      primaryInstrument: 'grand_piano',
      reverbPreset: 'hall',
      reverbWet: 0.34,
      trackCount: 2,
    },
    events: [
      // Track 1: LH accompaniment with CC64 sustain pedal
      { type: 'cc', controller: 64, value: 127, offsetMs: 0, trackId: 1, instrument: 'grand_piano' },
      { type: 'noteOn', midi: 48, velocity: 76, offsetMs: 0, trackId: 1, instrument: 'grand_piano' },
      { type: 'noteOff', midi: 48, velocity: 0, offsetMs: 400, trackId: 1, instrument: 'grand_piano' },
      { type: 'noteOn', midi: 55, velocity: 72, offsetMs: 600, trackId: 1, instrument: 'grand_piano' },
      { type: 'noteOff', midi: 55, velocity: 0, offsetMs: 1100, trackId: 1, instrument: 'grand_piano' },
      { type: 'cc', controller: 64, value: 0, offsetMs: 1600, trackId: 1, instrument: 'grand_piano' },
      // Track 2: RH melody with a dangling noteOn (no matching noteOff)
      { type: 'noteOn', midi: 60, velocity: 88, offsetMs: 0, trackId: 2, instrument: 'electric_piano' },
      { type: 'noteOff', midi: 60, velocity: 0, offsetMs: 500, trackId: 2, instrument: 'electric_piano' },
      { type: 'noteOn', midi: 64, velocity: 92, offsetMs: 600, trackId: 2, instrument: 'electric_piano' },
      { type: 'noteOff', midi: 64, velocity: 0, offsetMs: 1200, trackId: 2, instrument: 'electric_piano' },
      { type: 'noteOn', midi: 67, velocity: 96, offsetMs: 1400, trackId: 2, instrument: 'electric_piano' },
      // Deliberate dangling noteOn at 2000ms (must auto-close at durationMs)
      { type: 'noteOn', midi: 72, velocity: 90, offsetMs: 2000, trackId: 2, instrument: 'electric_piano' },
    ],
  };
}

describe('v1.0.0 Pure-Frontend Multi-Format Export & GitHub Actions CI', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    setLocale('zh-CN');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. MIDI 零损闭环: 编码双轨 + CC64 延音 + 悬空 noteOn，MThd/MTrk 合法且 parseMidiArrayBuffer 精准还原音高', () => {
    expect(encodeVlq(0)).toEqual([0x00]);
    expect(encodeVlq(127)).toEqual([0x7f]);
    expect(encodeVlq(128)).toEqual([0x81, 0x00]);
    expect(encodeVlq(480)).toEqual([0x83, 0x60]);

    const rec = makeDualTrackRecording();
    const bytes = exportRecordingToMidiBytes(rec);

    // MThd header validation
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...bytes.subarray(start, start + len));
    expect(ascii(0, 4)).toBe('MThd');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(4, false)).toBe(6);
    expect(view.getUint16(8, false)).toBe(1); // SMF Format 1 (dual-track)
    expect(view.getUint16(10, false)).toBe(3); // Tempo track + Track 1 + Track 2
    expect(view.getUint16(12, false)).toBe(480); // PPQ = 480
    expect(ascii(14, 4)).toBe('MTrk');

    // Verify end-of-track marker at tail of file
    expect(Array.from(bytes.subarray(bytes.length - 4))).toEqual([0x00, 0xff, 0x2f, 0x00]);

    // Round-trip directly into project's own parseMidiArrayBuffer
    const copy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copy).set(bytes);
    const parsed = parseMidiArrayBuffer(copy, { id: 'roundtrip-test' });

    const expectedMidis = [48, 55, 60, 64, 67, 72];
    expect(parsed.notes.length).toBe(expectedMidis.length);
    const parsedMidis = parsed.notes.map((n) => n.midi).sort((a, b) => a - b);
    expect(parsedMidis).toEqual(expectedMidis);
    expect(parsed.pedalEvents && parsed.pedalEvents.length).toBeGreaterThanOrEqual(2);
  });

  it('2. WAV 编码器与 CC64 延音状态机: RIFF/WAVE 头合法、字节精确、超幅值防爆音溢出且延音踏板正确延长释音', () => {
    const sampleRate = 44100;
    const frames = 256;
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      // Deliberate extreme overshoot (+5.0 / -5.0) to verify soft limiter clamping
      left[i] = i % 2 === 0 ? 5.0 : -5.0;
      right[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 2.5;
    }

    const wav = encodePcmToWav(left, right, sampleRate);
    expect(wav.byteLength).toBe(44 + frames * 4);

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...wav.subarray(start, start + len));
    expect(ascii(0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + frames * 4);
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // Stereo
    expect(view.getUint32(24, true)).toBe(sampleRate);
    expect(view.getUint32(28, true)).toBe(sampleRate * 4);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(frames * 4);

    // Every PCM sample stays strictly inside valid 16-bit bounds without sign wrap
    for (let i = 0; i < frames; i++) {
      const lSample = view.getInt16(44 + i * 4, true);
      const rSample = view.getInt16(44 + i * 4 + 2, true);
      expect(lSample).toBeGreaterThanOrEqual(-32768);
      expect(lSample).toBeLessThanOrEqual(32767);
      expect(rSample).toBeGreaterThanOrEqual(-32768);
      expect(rSample).toBeLessThanOrEqual(32767);
      if (i % 2 === 0) expect(lSample).toBeGreaterThan(25000);
      else expect(lSample).toBeLessThan(-25000);
    }

    // CC64 sustain pedal extends note 48 (key released at 0.4s) until pedal lifts at 1.6s
    const { notes } = resolveRecordingNotesWithPedal(makeDualTrackRecording());
    const bassC = notes.find((n) => n.midi === 48);
    expect(bassC).toBeDefined();
    expect(bassC!.releaseSec).toBeCloseTo(1.6, 2);
  });

  it('3. 文件名清洗与视频能力探测: 清理非法路径字符，无 MediaRecorder 环境安全降级不抛错', () => {
    expect(sanitizeExportFilename('月光奏鸣曲 / Op.27:No.2*?', 'mid')).toBe('月光奏鸣曲 Op 27 No 2.mid');
    expect(sanitizeExportFilename('***///   ', '.WAV')).toBe('orange-music-recording.wav');
    expect(sanitizeExportFilename('Für Elise <Live>', 'webm')).toBe('Für Elise Live.webm');

    const prevRecorder = (globalThis as unknown as { MediaRecorder?: unknown }).MediaRecorder;
    try {
      (globalThis as unknown as { MediaRecorder?: unknown }).MediaRecorder = undefined;
      const support = detectVideoExportSupport();
      expect(support.supported).toBe(false);
      expect(support.mimeType).toBeNull();
    } finally {
      (globalThis as unknown as { MediaRecorder?: unknown }).MediaRecorder = prevRecorder;
    }
  });

  it('4. RecordingExportSheet 交互: 展示 3 项导出入口、点击 MIDI 触发导出事件、无视频能力时优雅降级', async () => {
    const prevRecorder = (globalThis as unknown as { MediaRecorder?: unknown }).MediaRecorder;
    (globalThis as unknown as { MediaRecorder?: unknown }).MediaRecorder = undefined;

    const createObjSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:mock-midi-url');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    try {
      const wrapper = mount(RecordingExportSheet, {
        props: {
          modelValue: true,
          recording: makeDualTrackRecording(),
          localizedTitle: '月光即兴',
        },
        global: {
          stubs: {
            Teleport: true,
          },
        },
      });
      await flushPromises();

      expect(wrapper.find('[data-testid="export-option-midi"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="export-option-wav"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="export-option-video"]').exists()).toBe(true);

      // Unsupported video gracefully disables button & displays clear explanation
      const videoBtn = wrapper.get('[data-testid="export-video-btn"]');
      expect(videoBtn.attributes('disabled')).toBeDefined();
      expect(wrapper.find('[data-testid="export-video-unsupported"]').exists()).toBe(true);

      // Click MIDI export button -> triggers Blob URL creation & emits exported payload
      await wrapper.get('[data-testid="export-midi-btn"]').trigger('click');
      await flushPromises();

      expect(createObjSpy).toHaveBeenCalledTimes(1);
      const emitted = wrapper.emitted('exported');
      expect(emitted).toHaveLength(1);
      expect(emitted![0][0]).toMatchObject({
        format: 'midi',
        filename: '月光即兴.mid',
      });

      wrapper.unmount();
    } finally {
      (globalThis as unknown as { MediaRecorder?: unknown }).MediaRecorder = prevRecorder;
      revokeSpy.mockRestore();
    }
  });

  it('5. GitHub Actions CI、零新增依赖与 v1.0.0 全仓版本同步校验', () => {
    const ciPath = resolve(ROOT, '.github/workflows/ci.yml');
    expect(existsSync(ciPath)).toBe(true);
    const ciYml = readFileSync(ciPath, 'utf8');
    expect(ciYml).toContain('npm ci');
    expect(ciYml).toContain('npm run test');
    expect(ciYml).toContain('npm run build');
    expect(ciYml).toContain('.woff');
    expect(ciYml).toContain('dist/LICENSE.txt');
    expect(ciYml).toContain('dist/CREDITS.md');
    expect(ciYml).toContain('dist/THIRD_PARTY_NOTICES.txt');

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
      dependencies: Record<string, string>;
    };
    expect(pkg.version).toBe('1.0.10');
    expect(APP_CONFIG.version).toBe('v1.0.10');

    // Zero heavy / third-party export dependencies added
    const depNames = Object.keys(pkg.dependencies);
    for (const forbidden of ['ffmpeg', '@ffmpeg/ffmpeg', 'lamejs', 'midi-writer-js']) {
      expect(depNames).not.toContain(forbidden);
    }

    expect(readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8')).toContain('v1.0.10');
    expect(readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8')).toContain('v1.0.10');
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.0.10');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.0.10');
  });
});

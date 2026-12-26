// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import JSZip from 'jszip';
import { InstrumentAudioEngine } from '../src/engine/audio/instrument-engine';
import { PianoInputBus } from '../src/engine/midi/input-bus';
import { KeyboardPianoDriver } from '../src/engine/midi/keyboard-driver';
import { SafeFetchError, safeFetchArrayBuffer } from '../src/engine/net/safe-fetch';
import { parseMidiFileAsync } from '../src/engine/score/midi-import';
import {
  extractMusicXmlFromMxlBuffer,
  MAX_IMPORT_FILE_BYTES,
} from '../src/engine/score/musicxml-parser';
import { ScoreFollower } from '../src/engine/score/score-follower';
import { MemoryPracticeRepository } from '../src/storage/repository';
import { engineRuntime, useDeviceStore } from '../src/stores/device';
import { useLibraryStore } from '../src/stores/library';
import { useSessionStore } from '../src/stores/session';

const ROOT = resolve(__dirname, '..');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(ts|vue|js|mjs|css|html)$/i.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function buildTinyValidMidiBytes(): Uint8Array {
  return new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0,
    0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, 12,
    0x00, 0x90, 60, 84,
    0x83, 0x60, 0x80, 60, 0,
    0x00, 0xff, 0x2f, 0x00,
  ]);
}

describe('v0.8.0 Audit Hardening Regression Suite', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('1. OM-01 & 疑点 #1: 模拟测评强制标记 isDemo 不解锁课程，且同 timestampMs 和弦经 feedbackSeq 零重复漏计', async () => {
    vi.useFakeTimers();
    try {
      const libraryStore = useLibraryStore();
      const sessionStore = useSessionStore();
      sessionStore.setPracticeViewMounted(true);

      const loaded = await sessionStore.loadScore('stage-1-five-finger', 'stage-1-five-finger');
      expect(loaded).toBe(true);
      sessionStore.setMode('assessment');
      sessionStore.startSession({ withMockAutoPlay: false });

      // 走完 4 拍视觉预备倒数
      await vi.advanceTimersByTimeAsync(4500);
      expect(sessionStore.isCountingIn).toBe(false);

      const steps = sessionStore.follower!.getFilteredSteps();
      const firstNote = steps[0].notes[0];
      const sharedTs = 1000;

      // 使用 mock-ble 发送同一时间戳下的连续击键（含第 0 步与第 1 步同 timestampMs 场景）
      sessionStore.handleIncomingNote({
        type: 'noteOn',
        midi: firstNote.midi,
        velocity: 88,
        timestampMs: sharedTs,
        source: 'mock-ble',
      });
      if (steps[1]?.notes[0]) {
        sessionStore.handleIncomingNote({
          type: 'noteOn',
          midi: steps[1].notes[0].midi,
          velocity: 88,
          timestampMs: sharedTs,
          source: 'mock-ble',
        });
      }

      expect(sessionStore.correctPressCount).toBe(steps[1]?.notes[0] ? 2 : 1);

      const savedOk = await sessionStore.finishAssessment(true);
      expect(savedOk).toBe(true);
      expect(sessionStore.latestAssessmentReport?.isDemo).toBe(true);

      // 确认模拟演示报告绝不会解锁或写入 curriculumProgress
      expect(libraryStore.curriculumProgress['stage-1-five-finger']).toBeUndefined();

      // 直接校验 ScoreFollower feedbackSeq 单调递增
      const follower = new ScoreFollower({
        steps,
        mode: 'practice',
        practiceAdvanceMode: 'wait',
      });
      const s1 = follower.handleNoteEvent({
        type: 'noteOn',
        midi: steps[0].notes[0].midi,
        velocity: 80,
        timestampMs: 500,
        source: 'keyboard',
      });
      const s2 = follower.handleNoteEvent({
        type: 'noteOn',
        midi: steps[0].notes[0].midi + 1,
        velocity: 80,
        timestampMs: 500,
        source: 'keyboard',
      });
      expect(s1.feedbackSeq).toBe(1);
      expect(s2.feedbackSeq).toBe(2);

      sessionStore.setPracticeViewMounted(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('2. OM-02: 全仓 src/** 与 vite.config.ts 彻底移除商业钢琴/乐器品牌名 (CREDITS/Notices 除外)', () => {
    const brandPattern =
      /\b(?:yamaha|steinway|kawai|roland|rhodes|tr-?808|nord|korg|pearl\s*river|voxengo)\b/i;
    const srcFiles = walkFiles(resolve(ROOT, 'src'));
    for (const file of srcFiles) {
      const text = readFileSync(file, 'utf8');
      expect(text, `Commercial brand leaked in ${file}`).not.toMatch(brandPattern);
    }
    const viteCfg = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteCfg).not.toMatch(brandPattern);
  });

  it('3. OM-03 ~ OM-05: 按钮空格不吞事件、路由键盘作用域、测评低音区透传与引擎底层静音门闸', () => {
    // OM-03: 聚焦 <button> 时按 Space 不拦截也不发 CC64
    const receivedCc: number[] = [];
    const driver = new KeyboardPianoDriver({
      onNoteEvent: () => {},
      onControlChange: (cc) => receivedCc.push(cc.controller),
    });
    driver.start();

    const btn = document.createElement('button');
    document.body.appendChild(btn);
    const ev = new KeyboardEvent('keydown', {
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(ev, 'target', { value: btn });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(receivedCc).toHaveLength(0);
    btn.remove();
    driver.stop();

    // 路由离开演奏页自动停用键盘驱动
    const deviceStore = useDeviceStore();
    deviceStore.initDrivers(0);
    const stopSpy = vi.spyOn(engineRuntime.keyboardDriver!, 'stop');
    const startSpy = vi.spyOn(engineRuntime.keyboardDriver!, 'start');
    deviceStore.syncKeyboardRouteActive('/');
    expect(stopSpy).toHaveBeenCalled();
    deviceStore.syncKeyboardRouteActive('/practice');
    expect(startSpy).toHaveBeenCalled();
    deviceStore.syncKeyboardRouteActive('/settings');

    // OM-04: 测评暂停低音区快捷键，MIDI 21 正常作为音符下发
    const bus = new PianoInputBus();
    const notes: number[] = [];
    const shortcuts: string[] = [];
    bus.onNote((n) => notes.push(n.midi));
    bus.onShortcut((s) => shortcuts.push(s.action));
    bus.setLowKeyShortcutsSuspended(true);
    bus.emitNoteEvent({
      type: 'noteOn',
      midi: 21,
      velocity: 80,
      timestampMs: 10,
      source: 'ble',
    });
    expect(notes).toEqual([21]);
    expect(shortcuts).toHaveLength(0);

    // OM-05: 引擎底层硬锁激活后 setMuted(false) 无法解除静音
    const engine = new InstrumentAudioEngine();
    engine.setAssessmentHardMute(true);
    expect(engine.isMuted()).toBe(true);
    engine.setMuted(false);
    expect(engine.isMuted()).toBe(true);
    engine.setAssessmentHardMute(false);
    engine.setMuted(false);
    expect(engine.isMuted()).toBe(false);
    engine.dispose();
  });

  it('4. OM-06 & OM-12 & OM-27: safeFetch 拦截 HTML/超时、Vercel & Workbox 防污染及 Worker detached 降级', async () => {
    // HTML content-type 拦截
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
        arrayBuffer: async () => new TextEncoder().encode('<!doctype html>').buffer,
      }))
    );
    await expect(safeFetchArrayBuffer('/samples/grand_piano/medium/C4.mp3')).rejects.toMatchObject({
      code: 'invalid-content',
    });

    // 超时中止校验
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
          })
      )
    );
    await expect(
      safeFetchArrayBuffer('/scores/builtin-elise.mxl', { timeoutMs: 25 })
    ).rejects.toBeInstanceOf(SafeFetchError);

    // OM-27: 模拟 Worker postMessage 转移 buffer 导致 detached 后仍 triggers onerror，主线程应无痛降级解析
    class MockDetachingWorker {
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: ((ev: Event) => void) | null = null;
      postMessage(msg: { buffer?: ArrayBuffer }) {
        // 模拟 Worker 异步报错并已转移 buffer
        setTimeout(() => {
          if (msg.buffer) {
            // Even when buffer isn't usable from main thread, fallback reads file.arrayBuffer()
            void structuredClone(msg.buffer, { transfer: [msg.buffer] });
          }
          this.onerror?.(new Event('error'));
        }, 5);
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', MockDetachingWorker as unknown as typeof Worker);

    const midiBytes = buildTinyValidMidiBytes();
    const midiFile = new File(
      [midiBytes.buffer.slice(midiBytes.byteOffset, midiBytes.byteOffset + midiBytes.byteLength)],
      'fallback-test.mid',
      { type: 'audio/midi' }
    );
    const parsed = await parseMidiFileAsync(midiFile);
    expect(parsed.title).toBe('fallback-test');
    expect(parsed.notes.length).toBe(1);

    // OM-12: 检查 vercel.json 与 vite.config.ts 防 HTML 缓存规则
    const vercelCfg = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8')) as {
      rewrites: Array<{ source: string }>;
    };
    expect(vercelCfg.rewrites[0].source).toContain('samples/');
    expect(vercelCfg.rewrites[0].source).toContain('scores/');
    expect(vercelCfg.rewrites[0].source).toContain('covers/');
    expect(vercelCfg.rewrites[0].source).toContain('hero/');

    const viteCfg = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('cacheWillUpdate');
    expect(viteCfg).toContain("includes('text/html')");
  });

  it('5. OM-08 & OM-11 & OM-13 & OM-14: 备份严格校验/不降级合并/收藏同步与超限导入守卫', async () => {
    const repo = new MemoryPracticeRepository();
    await repo.updateCurriculumProgress('stage-1-five-finger', 5, 96);

    // 畸形备份整包拒绝
    await expect(
      repo.importBundle({
        appId: 'other-app',
        version: '1.0',
        exportedAt: 1,
        settings: {} as never,
        reports: [],
        recordings: [],
        customScores: [],
        curriculumProgress: {},
      })
    ).rejects.toThrow();

    // 旧备份低星记录 merge 绝不降级已有 5★ / 96 分记录
    await repo.importBundle(
      {
        appId: 'orange-music',
        version: 'v0.8.0',
        exportedAt: 2,
        settings: {
          userName: '测试用户',
          dailyGoalMinutes: 25,
          enablePedalDoubleTap: true,
          pedalDoubleTapAction: 'restart',
          enableLowKeyShortcuts: true,
          keyboardOctaveShift: 0,
          masterVolume: 0.8,
        },
        reports: [],
        recordings: [],
        customScores: [],
        curriculumProgress: {
          'stage-1-five-finger': {
            itemId: 'stage-1-five-finger',
            bestStars: 2,
            bestScore: 68,
            attempts: 1,
            lastPracticedAt: 10,
          },
        },
      },
      'merge'
    );
    const prog = await repo.getCurriculumProgress();
    expect(prog['stage-1-five-finger'].bestStars).toBe(5);
    expect(prog['stage-1-five-finger'].bestScore).toBe(96);

    // OM-13: 拒绝超大文件 & 超多条目的异常 MXL zip
    const bigFile = new File([new Uint8Array(10)], 'huge.xml');
    Object.defineProperty(bigFile, 'size', { value: MAX_IMPORT_FILE_BYTES + 1 });
    await expect(parseMidiFileAsync(bigFile)).rejects.toThrow();

    const bloatedZip = new JSZip();
    for (let i = 0; i < 105; i++) {
      bloatedZip.file(`f-${i}.txt`, 'x');
    }
    const zipBuf = await bloatedZip.generateAsync({ type: 'arraybuffer' });
    await expect(extractMusicXmlFromMxlBuffer(zipBuf)).rejects.toThrow();

    // OM-14: 备份导出与还原同步收藏曲目
    const libraryStore = useLibraryStore();
    libraryStore.toggleFavoriteScore('builtin-elise');
    const exported = await libraryStore.exportBackup();
    expect(exported.favoriteScoreIds).toContain('builtin-elise');

    await libraryStore.clearAllData();
    expect(libraryStore.favoriteScoreIds).toEqual([]);
  });

  it('6. OM-16 & OM-25: 全仓消除 ref<Set<number>> 且 package.json 已卸载 smplr', () => {
    const srcFiles = walkFiles(resolve(ROOT, 'src'));
    for (const file of srcFiles) {
      const text = readFileSync(file, 'utf8');
      expect(text, `ref<Set found in ${file}`).not.toContain('ref<Set<number>>');
    }

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.smplr).toBeUndefined();
  });
});

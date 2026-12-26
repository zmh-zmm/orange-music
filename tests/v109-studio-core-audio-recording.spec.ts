// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_CONFIG } from '../src/config/app';
import {
  DualTrackRecorder,
  type InstrumentPatchSnapshot,
} from '../src/engine/audio/dual-track-recorder';
import {
  InstrumentAudioEngine,
  resolveKeyVoices,
} from '../src/engine/audio/instrument-engine';
import {
  PERCUSSION_12_SLOTS,
  PERCUSSION_PREVIEW_NOTES,
  mapToGmDrumNote,
  resolvePercussionSlot,
} from '../src/engine/audio/percussion-kit';
import { exportRecordingToMidiBytes } from '../src/engine/export/midi-exporter';
import { resolveRecordingNotesWithPedal } from '../src/engine/export/wav-exporter';
import { engineRuntime, useDeviceStore } from '../src/stores/device';
import { useInstrumentStore } from '../src/stores/instrument';
import { useSessionStore } from '../src/stores/session';
import { useUiStore } from '../src/stores/ui';
import PianoKeyboard from '../src/components/PianoKeyboard.vue';

const ROOT = resolve(__dirname, '..');

describe('v1.0.9 Studio Core Audio, Layer Fidelity & Dual-Track Hardening', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    engineRuntime.instrument.setAssessmentHardMute(false);
    engineRuntime.instrument.setMuted(false);
    engineRuntime.instrument.setForceGrandPianoOnly(false);
    engineRuntime.inputBus.setLowKeyShortcutsSuspended(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. Layer 全链路保真：M2 (钢琴+弦乐, layerMix=0.45) 录音保留双声部且 noteCount 不翻倍，MIDI 分通道 & WAV 解析保真', () => {
    const recorder = new DualTrackRecorder();
    const routing = {
      primaryInstrument: 'grand_piano' as const,
      layerEnabled: true,
      layerInstrument: 'strings' as const,
      layerMix: 0.45,
      splitEnabled: false,
      splitPointMidi: 60,
      leftInstrument: 'electric_piano' as const,
    };

    recorder.startRecording(1, 1000, 'grand_piano');
    const voices = resolveKeyVoices(60, routing);
    expect(voices).toHaveLength(2);
    expect(voices[0]).toMatchObject({ role: 'primary', instrument: 'grand_piano', gainRatio: 1 });
    expect(voices[1]).toMatchObject({ role: 'layer', instrument: 'strings', gainRatio: 0.45 });

    recorder.recordNoteVoices(
      { type: 'noteOn', midi: 60, velocity: 100, timestampMs: 1100, source: 'keyboard' },
      voices
    );
    recorder.recordNoteVoices(
      { type: 'noteOff', midi: 60, velocity: 0, timestampMs: 1600, source: 'keyboard' },
      voices
    );
    const track1 = recorder.stopRecording(1700);
    expect(track1).not.toBeNull();
    // 真实击键 1 次，noteCount 不翻倍
    expect(track1!.noteCount).toBe(1);
    const noteOns = track1!.events.filter((e) => e.type === 'noteOn');
    expect(noteOns).toHaveLength(2);
    expect(noteOns.some((e) => e.instrument === 'grand_piano' && e.voiceRole === 'primary')).toBe(true);
    expect(
      noteOns.some(
        (e) => e.instrument === 'strings' && e.voiceRole === 'layer' && e.gainScale === 0.45
      )
    ).toBe(true);

    const snapshot: InstrumentPatchSnapshot = {
      ...routing,
      reverbPreset: 'golden',
      reverbWet: 0.36,
      toneProfile: 'warm',
    };
    const archive = recorder.exportMergedArchive('M2 Layer Test', snapshot, 'keyboard', 1700);
    expect(archive.instrumentMeta?.toneProfile).toBe('warm');

    // WAV 音符解析保留主音色与副音色及各自 gainScale
    const { notes } = resolveRecordingNotesWithPedal(archive);
    expect(notes).toHaveLength(2);
    expect(notes.find((n) => n.instrument === 'grand_piano')?.gainScale).toBe(1);
    expect(notes.find((n) => n.instrument === 'strings')?.gainScale).toBe(0.45);

    // MIDI 导出为不同固定通道：grand_piano -> ch 0 (0x90), strings -> ch 2 (0x92, program 48 = 0xC2 0x30)
    const midiBytes = exportRecordingToMidiBytes(archive);
    const bytes = Array.from(midiBytes);
    // 查找 strings Program Change (0xC2, 48) 与 strings NoteOn (0x92, 60, 45)
    let hasStringsProgram = false;
    let hasStringsNoteOn = false;
    let hasGrandNoteOn = false;
    for (let i = 0; i < bytes.length - 2; i++) {
      if (bytes[i] === 0xc2 && bytes[i + 1] === 48) hasStringsProgram = true;
      if (bytes[i] === 0x92 && bytes[i + 1] === 60 && bytes[i + 2] === 45) hasStringsNoteOn = true;
      if (bytes[i] === 0x90 && bytes[i + 1] === 60 && bytes[i + 2] === 100) hasGrandNoteOn = true;
    }
    expect(hasGrandNoteOn).toBe(true);
    expect(hasStringsProgram).toBe(true);
    expect(hasStringsNoteOn).toBe(true);

    // WAV 导出源码包含动态尾音与 3 段 EQ，且弦乐兜底无 sawtooth
    const wavSrc = readFileSync(resolve(ROOT, 'src/engine/export/wav-exporter.ts'), 'utf8');
    expect(wavSrc).toContain('PIANO_TONE_PROFILE_EQ');
    expect(wavSrc).toContain('Math.max(2.4, (presetSpec?.durationSec ?? 1.2) + 0.9)');
    expect(wavSrc).not.toContain("osc1.type = 'sawtooth'");
  });

  it('2. 打击乐 12 槽单一真相源：槽位全覆盖、试听覆盖底鼓+军鼓+闭镲、MIDI 导出映射为合法 GM Drum Note', () => {
    expect(PERCUSSION_12_SLOTS).toHaveLength(12);
    for (let i = 0; i < 12; i++) {
      const spec = resolvePercussionSlot(36 + i);
      expect(spec.slot).toBe(i);
      expect(spec.gmNote).toBeGreaterThanOrEqual(35);
      expect(spec.gmNote).toBeLessThanOrEqual(49);
    }

    // 试听三连击必须覆盖底鼓(kick)、军鼓(snare)、闭镲(closed_hihat)
    const previewKinds = PERCUSSION_PREVIEW_NOTES.map((m) => resolvePercussionSlot(m).kind);
    expect(previewKinds).toEqual(['kick', 'snare', 'closed_hihat']);

    // 任意 MIDI 映射到 Channel 9 GM 键位
    expect(mapToGmDrumNote(60)).toBe(36); // C4 -> slot 0 -> GM Kick 36
    expect(mapToGmDrumNote(61)).toBe(38); // C#4 -> slot 1 -> GM Snare 38
    expect(mapToGmDrumNote(62)).toBe(42); // D4 -> slot 2 -> GM Closed Hi-Hat 42

    // MIDI 导出打击乐在 Channel 9 (0x99) 使用 GM Drum Note
    const bytes = Array.from(
      exportRecordingToMidiBytes({
        id: 'perc-1',
        reportId: 'perc-r',
        kind: 'freeplay',
        scoreId: 'studio-freestyle',
        scoreTitle: 'Drum Test',
        createdAt: Date.now(),
        durationMs: 1200,
        targetBpm: 90,
        detectedBpm: 90,
        overallScore: 0,
        stars: 0,
        source: 'keyboard',
        events: [
          { type: 'noteOn', midi: 60, velocity: 100, offsetMs: 0, instrument: 'percussion' },
          { type: 'noteOff', midi: 60, velocity: 0, offsetMs: 120, instrument: 'percussion' },
          { type: 'noteOn', midi: 61, velocity: 96, offsetMs: 200, instrument: 'percussion' },
          { type: 'noteOff', midi: 61, velocity: 0, offsetMs: 320, instrument: 'percussion' },
        ],
        instrumentMeta: { kind: 'freestyle', primaryInstrument: 'percussion' },
      })
    );
    let hasCh9Kick36 = false;
    let hasCh9Snare38 = false;
    for (let i = 0; i < bytes.length - 2; i++) {
      if (bytes[i] === 0x99 && bytes[i + 1] === 36) hasCh9Kick36 = true;
      if (bytes[i] === 0x99 && bytes[i + 1] === 38) hasCh9Snare38 = true;
    }
    expect(hasCh9Kick36).toBe(true);
    expect(hasCh9Snare38).toBe(true);
  });

  it('3. 跨页 page-turn 竞态保护：/practice 无声测评晚于 /instrument 挂载卸载时不反手静音琴房，且全通道鼓组拦截生效', () => {
    const sessionStore = useSessionStore();
    const deviceStore = useDeviceStore();
    const instrumentStore = useInstrumentStore();

    // 1) 在 /practice 开启无声测评
    sessionStore.setPracticeViewMounted(true);
    sessionStore.setMode('assessment');
    expect(deviceStore.audioAllowed).toBe(false);
    expect(engineRuntime.instrument.isAssessmentHardMuted()).toBe(true);

    // 2) 抽屉 page-turn 并发：/instrument 先挂载，/practice 后卸载
    instrumentStore.enterInstrumentConsole();
    expect(deviceStore.audioAllowed).toBe(true);

    sessionStore.setPracticeViewMounted(false);
    sessionStore.stopSession(false);

    // 卸载后琴房音频必须保持发声，绝不被反手静音！
    expect(deviceStore.audioAllowed).toBe(true);
    expect(engineRuntime.instrument.isAssessmentHardMuted()).toBe(false);
    expect(engineRuntime.instrument.isMuted()).toBe(false);

    // 3) 反向路径：琴房离场不覆盖目标页刚设好的鼓组保护锁
    engineRuntime.instrument.setForceGrandPianoOnly(true);
    instrumentStore.leaveInstrumentConsole();
    expect(engineRuntime.instrument.isForceGrandPianoOnly()).toBe(true);

    // 4) 练琴台全通道鼓组保护与练耳鼓组/Split 保护源码契约
    const practiceSrc = readFileSync(resolve(ROOT, 'src/views/PracticeView.vue'), 'utf8');
    expect(practiceSrc).toContain("r.layerEnabled && r.layerInstrument === 'percussion'");
    expect(practiceSrc).toContain("r.splitEnabled && r.leftInstrument === 'percussion'");
    const earSrc = readFileSync(resolve(ROOT, 'src/views/EarTrainingView.vue'), 'utf8');
    expect(earSrc).toContain('engineRuntime.inputBus.setLowKeyShortcutsSuspended(true)');
    expect(earSrc).toContain('engineRuntime.instrument.setForceGrandPianoOnly(needsGrandGuard)');
  });

  it('4. A0-B0 琴房透传、虚拟键盘 pointerId 防划过断音、37 键八度平移与副音色滑条对齐公式', async () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const deviceStore = useDeviceStore();
    const instrumentStore = useInstrumentStore();
    const uiStore = useUiStore();
    uiStore.setViewportSize(390, 844);

    // 1) 进入琴房挂起 A0-B0 快捷键，最低三键 100% 透传发声
    instrumentStore.enterInstrumentConsole();
    expect(engineRuntime.inputBus.isLowKeyShortcutsSuspended()).toBe(true);

    // 2) 虚拟键盘 pointerId 追踪：未按下的鼠标划过触发 pointerleave 不发 noteOff
    const triggerSpy = vi.spyOn(deviceStore, 'triggerVirtualKey');
    const wrapper = mount(PianoKeyboard, {
      props: {
        mode: 'practice',
        expectedNextNotes: [],
        lastFeedback: null,
        rangeMode: '37',
        studioMode: true,
      },
      global: { plugins: [pinia] },
    });
    await flushPromises();

    // 默认 C3(48)..C6(84)
    expect(wrapper.find('button[title="C3"]').exists()).toBe(true);
    expect(wrapper.find('button[title="C6"]').exists()).toBe(true);

    const c4Btn = wrapper.find('button[title="C4"]');
    await c4Btn.trigger('pointerleave', { pointerId: 1 });
    expect(triggerSpy).not.toHaveBeenCalled();

    // 按下 pointerId=2 -> noteOn；别的 pointerId=9 离开 -> 不发 noteOff；同 pointerId=2 抬起 -> 发 noteOff
    await c4Btn.trigger('pointerdown', { pointerId: 2 });
    expect(triggerSpy).toHaveBeenCalledWith(60, true);
    await c4Btn.trigger('pointerleave', { pointerId: 9 });
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    await c4Btn.trigger('pointerup', { pointerId: 2 });
    expect(triggerSpy).toHaveBeenCalledWith(60, false);

    // 3) studioMode + 37 键跟随 keyboardOctaveShift 平移窗口（-1 八度 -> C2..C5）
    deviceStore.keyboardOctaveShift = -1;
    await flushPromises();
    expect(wrapper.find('button[title="C2"]').exists()).toBe(true);
    expect(wrapper.find('button[title="C5"]').exists()).toBe(true);
    expect(wrapper.find('button[title="C6"]').exists()).toBe(false);

    wrapper.unmount();

    // 4) 副音色混音比例滑条对齐公式 (min=0.1, max=1)
    const instViewSrc = readFileSync(resolve(ROOT, 'src/views/InstrumentView.vue'), 'utf8');
    expect(instViewSrc).toContain('((instrumentStore.routing.layerMix - 0.1) / 0.9) * 100');
  });

  it('5. 双轨单心跳调度、分轨 CC64 延音隔离、停录自动补 CC64=0 与回放中途静音/清空即时止音', () => {
    vi.useFakeTimers();

    // 1) 引擎分通道 CC64 踏板隔离：track-1 抬踏板绝不影响 live 通道踏板状态
    const engine = new InstrumentAudioEngine();
    engine.setSustain(true, 'live');
    engine.setSustain(true, 'track-1');
    expect(engine.isSustainDown('live')).toBe(true);
    expect(engine.isSustainDown('track-1')).toBe(true);

    engine.setSustain(false, 'track-1');
    expect(engine.isSustainDown('track-1')).toBe(false);
    expect(engine.isSustainDown('live')).toBe(true);
    engine.dispose();

    // 2) DualTrackRecorder 停录自动闭合踩下的延音踏板
    const recorder = new DualTrackRecorder();
    recorder.startRecording(1, 0, 'grand_piano');
    recorder.recordControlChange({
      controller: 64,
      value: 127,
      timestampMs: 50,
      source: 'keyboard',
    });
    recorder.recordNoteEvent(
      { type: 'noteOn', midi: 60, velocity: 90, timestampMs: 100, source: 'keyboard' },
      'grand_piano'
    );
    recorder.recordNoteEvent(
      { type: 'noteOff', midi: 60, velocity: 0, timestampMs: 250, source: 'keyboard' },
      'grand_piano'
    );
    recorder.recordNoteEvent(
      { type: 'noteOn', midi: 64, velocity: 90, timestampMs: 500, source: 'keyboard' },
      'grand_piano'
    );
    const t1 = recorder.stopRecording(600);
    expect(t1).not.toBeNull();
    // 末尾自动补了悬空 noteOff (midi 64) 和 CC64=0
    expect(t1!.events.some((e) => e.type === 'noteOff' && e.midi === 64)).toBe(true);
    const lastCc = [...t1!.events].reverse().find((e) => e.type === 'cc' && e.controller === 64);
    expect(lastCc?.value).toBe(0);

    // 3) 单心跳回放中途静音 T1：立刻触发 onChannelStop(1) 且后续事件（500ms midi 64）不再分发
    const dispatchedMidis: number[] = [];
    const stoppedTracks: number[] = [];
    const completed = vi.fn();

    recorder.startCombinedPlayback(
      (ev) => {
        if (ev.type === 'noteOn' && ev.midi !== undefined) {
          dispatchedMidis.push(ev.midi);
        }
      },
      completed,
      (tid) => {
        stoppedTracks.push(tid);
      }
    );

    vi.advanceTimersByTime(150);
    expect(dispatchedMidis).toContain(60);

    // 中途静音 T1
    recorder.setTrackMuted(1, true);
    expect(stoppedTracks).toEqual([1]);

    vi.advanceTimersByTime(600);
    expect(dispatchedMidis).not.toContain(64);
    recorder.dispose();
  });

  it('6. 全仓版本号同步为 1.0.9 / v1.0.9 且 CREDITS 字节一致', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.0.10');
    expect(APP_CONFIG.version).toBe('v1.0.10');

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    expect(rootCredits).toBe(publicCredits);
    expect(rootCredits).toContain('v1.0.10');
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.0.10');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.0.10');
  });
});

import { describe, expect, it, afterEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_ROUTING_CONFIG,
  resolveKeyVoices,
  resolvePercussionNoteIndex,
} from '../src/engine/audio/instrument-engine';
import { generateImpulseResponseData } from '../src/engine/audio/reverb';
import {
  DualTrackRecorder,
  buildMergedArchiveSession,
  deriveRecordedSource,
  isFreeplayRecording,
  type InstrumentPatchSnapshot,
} from '../src/engine/audio/dual-track-recorder';
import {
  calculateConsecutiveDays,
  formatDateKey,
  localDayTimestamp,
} from '../src/engine/evaluator/scorer';
import { DEFAULT_MEMORY_PRESETS } from '../src/config/audio';
import { ADULT_CURRICULUM } from '../src/data/curriculum';
import { normalizeInstrumentPresets } from '../src/storage/repository';
import {
  collectLocaleKeys,
  currentLocale,
  enUSMessages,
  formatActiveStudioSummary,
  setLocale,
  useMessages,
  zhCNMessages,
} from '../src/i18n';
import { engineRuntime, useDeviceStore } from '../src/stores/device';
import { useInstrumentStore } from '../src/stores/instrument';
import { useLibraryStore } from '../src/stores/library';
import { useSessionStore } from '../src/stores/session';
import { useUiStore } from '../src/stores/ui';

afterEach(() => {
  setLocale('zh-CN');
});

describe('Instrument Engine Voice Routing (Layer & Split)', () => {
  it('routes normal single voice on primary instrument by default', () => {
    const voices = resolveKeyVoices(60, DEFAULT_ROUTING_CONFIG);
    expect(voices).toEqual([
      {
        role: 'primary',
        instrument: 'grand_piano',
        gainRatio: 1.0,
      },
    ]);
  });

  it('adds layered voice when layerEnabled=true and instruments differ', () => {
    const voices = resolveKeyVoices(64, {
      ...DEFAULT_ROUTING_CONFIG,
      layerEnabled: true,
      layerInstrument: 'strings',
      layerMix: 0.45,
    });
    expect(voices).toHaveLength(2);
    expect(voices[0]).toEqual({ role: 'primary', instrument: 'grand_piano', gainRatio: 1.0 });
    expect(voices[1]).toEqual({ role: 'layer', instrument: 'strings', gainRatio: 0.45 });
  });

  it('avoids duplicate voice when primary and layer instruments match', () => {
    const voices = resolveKeyVoices(64, {
      ...DEFAULT_ROUTING_CONFIG,
      primaryInstrument: 'electric_piano',
      layerEnabled: true,
      layerInstrument: 'electric_piano',
      layerMix: 0.6,
    });
    expect(voices).toHaveLength(1);
    expect(voices[0].instrument).toBe('electric_piano');
  });

  it('splits keyboard strictly below splitPointMidi and layers above/at split point', () => {
    const routing = {
      ...DEFAULT_ROUTING_CONFIG,
      primaryInstrument: 'grand_piano' as const,
      layerEnabled: true,
      layerInstrument: 'celesta' as const,
      layerMix: 0.35,
      splitEnabled: true,
      splitPointMidi: 60,
      leftInstrument: 'electric_piano' as const,
    };

    const leftHand = resolveKeyVoices(59, routing);
    expect(leftHand).toEqual([
      { role: 'split-left', instrument: 'electric_piano', gainRatio: 1.0 },
    ]);

    const boundaryRightHand = resolveKeyVoices(60, routing);
    expect(boundaryRightHand).toHaveLength(2);
    expect(boundaryRightHand[0].instrument).toBe('grand_piano');
    expect(boundaryRightHand[1].instrument).toBe('celesta');
  });

  it('wraps full-keyboard MIDI notes across available drum sample slots', () => {
    const samples = ['kick', 'snare', 'hihat', 'clap'];
    expect(resolvePercussionNoteIndex(36, samples)).toBe('kick');
    expect(resolvePercussionNoteIndex(37, samples)).toBe('snare');
    expect(resolvePercussionNoteIndex(40, samples)).toBe('kick');
    expect(resolvePercussionNoteIndex(35, samples)).toBe('clap');
    expect(resolvePercussionNoteIndex(60, [])).toBe(36);
  });
});

describe('Stereo Convolution Reverb IR Generator', () => {
  it('returns null for dry preset', () => {
    expect(generateImpulseResponseData(44100, 'dry')).toBeNull();
  });

  it('generates deterministic finite stereo float buffers for acoustic spaces', () => {
    const concert = generateImpulseResponseData(48000, 'concert');
    const golden = generateImpulseResponseData(48000, 'golden');

    expect(concert).not.toBeNull();
    expect(golden).not.toBeNull();
    if (!concert || !golden) return;

    expect(concert.left.length).toBe(concert.right.length);
    expect(golden.left.length).toBeGreaterThan(concert.left.length);

    let hasNonZero = false;
    for (let i = 0; i < Math.min(2000, concert.left.length); i++) {
      expect(Number.isFinite(concert.left[i])).toBe(true);
      expect(Number.isFinite(concert.right[i])).toBe(true);
      if (Math.abs(concert.left[i]) > 1e-6) hasNonZero = true;
    }
    expect(hasNonZero).toBe(true);
  });
});

describe('Instrument Presets Normalization', () => {
  it('returns M1-M4 defaults when storage input is null or malformed', () => {
    const normalized = normalizeInstrumentPresets(null);
    expect(normalized.map((p) => p.id)).toEqual(['M1', 'M2', 'M3', 'M4']);
    expect(normalized).toEqual(DEFAULT_MEMORY_PRESETS);
  });

  it('merges partial overrides onto matching preset slots while preserving others', () => {
    const normalized = normalizeInstrumentPresets([
      {
        id: 'M2',
        primaryInstrument: 'organ',
        reverbPreset: 'golden',
        reverbWet: 0.55,
      },
      {
        id: 'UNKNOWN_ID',
        primaryInstrument: 'celesta',
      },
    ]);

    expect(normalized).toHaveLength(4);
    expect(normalized[0]).toEqual(DEFAULT_MEMORY_PRESETS[0]);
    expect(normalized[1].id).toBe('M2');
    expect(normalized[1].primaryInstrument).toBe('organ');
    expect(normalized[1].reverbPreset).toBe('golden');
    expect(normalized[1].reverbWet).toBe(0.55);
    expect(normalized[1].nameZh).toBe(DEFAULT_MEMORY_PRESETS[1].nameZh);
  });
});

describe('DualTrackRecorder & Archive Merge', () => {
  const snapshot: InstrumentPatchSnapshot = {
    primaryInstrument: 'grand_piano',
    layerEnabled: true,
    layerInstrument: 'strings',
    layerMix: 0.4,
    splitEnabled: false,
    splitPointMidi: 60,
    leftInstrument: 'electric_piano',
    reverbPreset: 'concert',
    reverbWet: 0.34,
  };

  it('records two tracks with relative timestamps, closes dangling notes, and sorts merged archive', () => {
    const recorder = new DualTrackRecorder();

    recorder.startRecording(1, 1000, 'electric_piano');
    recorder.recordNoteEvent(
      { type: 'noteOn', midi: 48, velocity: 90, timestampMs: 1120, source: 'keyboard' },
      'electric_piano'
    );
    // Deliberately leave MIDI 48 open so stopRecording closes it automatically
    const t1 = recorder.stopRecording(2200);
    expect(t1?.noteCount).toBe(1);
    expect(t1?.events).toHaveLength(2);
    expect(t1?.events[1].type).toBe('noteOff');
    expect(t1?.events[1].offsetMs).toBe(1200);

    recorder.startRecording(2, 5000, 'grand_piano');
    recorder.recordNoteEvent(
      { type: 'noteOn', midi: 72, velocity: 100, timestampMs: 5050, source: 'keyboard' },
      'grand_piano'
    );
    recorder.recordNoteEvent(
      { type: 'noteOff', midi: 72, velocity: 0, timestampMs: 5450, source: 'keyboard' },
      'grand_piano'
    );
    recorder.stopRecording(5600);

    expect(recorder.hasAnyAudio()).toBe(true);

    const session = recorder.exportMergedArchive('Double Track Demo', snapshot, 'keyboard', 99999);
    expect(session.scoreTitle).toBe('Double Track Demo');
    expect(session.kind).toBe('freeplay');
    expect(session.overallScore).toBe(0);
    expect(session.stars).toBe(0);
    expect(session.source).toBe('keyboard');
    expect(isFreeplayRecording(session)).toBe(true);
    expect(session.instrumentMeta?.kind).toBe('freestyle');
    expect(session.instrumentMeta?.trackCount).toBe(2);
    expect(session.events.map((e) => e.offsetMs)).toEqual([50, 120, 450, 1200]);
    expect(session.events[0].trackId).toBe(2);
    expect(session.events[1].trackId).toBe(1);
  });

  it('excludes muted tracks from merged archive and hasAnyAudio state', () => {
    const recorder = new DualTrackRecorder();
    recorder.startRecording(1, 0, 'electric_piano');
    recorder.recordNoteEvent(
      { type: 'noteOn', midi: 60, velocity: 80, timestampMs: 100, source: 'keyboard' },
      'electric_piano'
    );
    recorder.stopRecording(500);

    recorder.startRecording(2, 1000, 'strings');
    recorder.recordNoteEvent(
      { type: 'noteOn', midi: 67, velocity: 85, timestampMs: 1200, source: 'keyboard' },
      'strings'
    );
    recorder.stopRecording(1600);

    recorder.setTrackMuted(1, true);
    expect(recorder.hasAnyAudio()).toBe(true);

    const merged = buildMergedArchiveSession({
      tracks: [recorder.getTrack(1), recorder.getTrack(2)],
      title: 'Solo T2',
      snapshot,
    });
    expect(merged.instrumentMeta?.trackCount).toBe(1);
    expect(merged.events.every((e) => e.trackId === 2)).toBe(true);

    recorder.clearTrack(2);
    expect(recorder.hasAnyAudio()).toBe(false);
  });
});

describe('Bilingual i18n Dictionaries & Reactivity', () => {
  it('keeps 100% key parity between zh-CN and en-US message dictionaries', () => {
    const zhKeys = collectLocaleKeys(zhCNMessages);
    const enKeys = collectLocaleKeys(enUSMessages);
    expect(zhKeys.length).toBeGreaterThan(100);
    expect(zhKeys).toEqual(enKeys);
  });

  it('mutates the shared reactive dictionary synchronously on setLocale', () => {
    const msg = useMessages();
    expect(currentLocale.value).toBe('zh-CN');
    expect(msg.nav.tabInstrument).toBe(zhCNMessages.nav.tabInstrument);

    setLocale('en-US');
    expect(currentLocale.value).toBe('en-US');
    expect(msg.nav.tabInstrument).toBe(enUSMessages.nav.tabInstrument);
    expect(msg.instrument.pageTitle).toBe(enUSMessages.instrument.pageTitle);
    expect(msg.drawer.studioCardTitle).toBe(enUSMessages.drawer.studioCardTitle);
    expect(msg.settings.appearanceTitle).toBe(enUSMessages.settings.appearanceTitle);
  });
});

describe('Instrument <-> Practice Linkage & Silent Assessment Guardrail', () => {
  it('syncs active studio timbre and reverb to practice audio while preserving strict silent assessment lock', async () => {
    setActivePinia(createPinia());
    const deviceStore = useDeviceStore();
    const instrumentStore = useInstrumentStore();
    const sessionStore = useSessionStore();
    const uiStore = useUiStore();

    await instrumentStore.init();

    // Selecting Celesta + Golden Hall keeps global practice sound synced (no forced grand-piano downgrade)
    instrumentStore.selectPrimaryInstrument('celesta', false);
    instrumentStore.setReverbPreset('golden');

    expect(engineRuntime.instrument.isForceGrandPianoOnly()).toBe(false);
    expect(engineRuntime.instrument.getRouting().primaryInstrument).toBe('celesta');
    expect(engineRuntime.instrument.getReverbPreset()).toBe('golden');

    // Entering Blind Assessment strictly mutes master engine even when studio presets change
    sessionStore.setMode('assessment');
    expect(engineRuntime.instrument.isMuted()).toBe(true);
    expect(deviceStore.audioAllowed).toBe(false);

    // Switching preset during Assessment arms the preset without ever unmuting the engine
    instrumentStore.applyPreset('M2', true);
    expect(engineRuntime.instrument.isMuted()).toBe(true);
    expect(deviceStore.audioAllowed).toBe(false);
    expect(engineRuntime.instrument.getRouting().primaryInstrument).toBe(
      DEFAULT_MEMORY_PRESETS[1].primaryInstrument
    );

    // Leaving Assessment back to Practice restores audio with the armed studio preset active
    sessionStore.setMode('practice');
    expect(engineRuntime.instrument.isMuted()).toBe(false);
    expect(engineRuntime.instrument.getRouting().primaryInstrument).toBe(
      DEFAULT_MEMORY_PRESETS[1].primaryInstrument
    );
    expect(engineRuntime.instrument.getReverbPreset()).toBe(
      DEFAULT_MEMORY_PRESETS[1].reverbPreset
    );

    // Drawer open/close toggle state
    expect(uiStore.sideDrawerOpen).toBe(false);
    uiStore.setSideDrawerOpen(true);
    expect(uiStore.sideDrawerOpen).toBe(true);
    uiStore.toggleSideDrawer();
    expect(uiStore.sideDrawerOpen).toBe(false);
  });
});

describe('v0.2.2 Cleanup & Dirty-Data Safeguards', () => {
  it('blocks 0-note early assessment submit without saving report or recording', async () => {
    setActivePinia(createPinia());
    const libraryStore = useLibraryStore();
    const sessionStore = useSessionStore();

    sessionStore.loadScore('builtin-twinkle');
    sessionStore.setMode('assessment');
    sessionStore.startSession({ withMockAutoPlay: false });

    const beforeReports = libraryStore.reports.length;
    const beforeRecordings = libraryStore.recordings.length;
    const saved = await sessionStore.finishAssessment(true);

    expect(saved).toBe(false);
    expect(sessionStore.emptyAssessmentRejectedSeq).toBe(1);
    expect(sessionStore.showAssessmentModal).toBe(false);
    expect(sessionStore.isSessionActive).toBe(false);
    expect(libraryStore.reports).toHaveLength(beforeReports);
    expect(libraryStore.recordings).toHaveLength(beforeRecordings);
  });

  it('keeps freeplay kind without fake 100-score, honors actual input source, and excludes from assessed best score', () => {
    const recorder = new DualTrackRecorder();
    recorder.startRecording(1, 100, 'celesta');
    recorder.recordNoteEvent(
      { type: 'noteOn', midi: 60, velocity: 90, timestampMs: 180, source: 'keyboard' },
      'celesta'
    );
    recorder.stopRecording(420);

    // Even if caller fallback says 'mock-ble', actual keyboard key presses take priority
    const archived = recorder.exportMergedArchive(
      'Real Keyboard Freeplay',
      {
        primaryInstrument: 'celesta',
        layerEnabled: true,
        layerInstrument: 'strings',
        layerMix: 0.4,
        splitEnabled: false,
        splitPointMidi: 60,
        leftInstrument: 'electric_piano',
        reverbPreset: 'golden',
        reverbWet: 0.56,
      },
      deriveRecordedSource([recorder.getTrack(1), recorder.getTrack(2)], 'mock-ble')
    );

    expect(archived.kind).toBe('freeplay');
    expect(archived.overallScore).toBe(0);
    expect(archived.stars).toBe(0);
    expect(archived.source).toBe('keyboard');
    expect(isFreeplayRecording(archived)).toBe(true);

    const legacyFreestyle = {
      ...archived,
      id: 'legacy-1',
      kind: undefined,
      overallScore: 100,
      stars: 5,
    };
    const realAssessment = {
      ...archived,
      id: 'real-assess-1',
      kind: 'assessment' as const,
      instrumentMeta: undefined,
      overallScore: 86,
      stars: 4,
    };

    const assessedOnly = [archived, legacyFreestyle, realAssessment].filter(
      (r) => !isFreeplayRecording(r)
    );
    expect(assessedOnly).toHaveLength(1);
    expect(Math.max(...assessedOnly.map((r) => r.overallScore))).toBe(86);
  });

  it('guarantees positive seeded demo consecutiveDays even right after midnight', () => {
    const justAfterMidnight = new Date(2026, 11, 18, 0, 5, 0, 0).getTime();
    const seededDaysAgo = [12, 9, 6, 4, 3, 2, 1, 0];
    const dateKeys = seededDaysAgo.map((d, i) =>
      formatDateKey(localDayTimestamp(d, justAfterMidnight, (i % 3) * 15))
    );

    expect(dateKeys[dateKeys.length - 1]).toBe(formatDateKey(justAfterMidnight));
    const streak = calculateConsecutiveDays(dateKeys, justAfterMidnight);
    expect(streak).toBeGreaterThan(0);
    expect(streak).toBe(5);
  });

  it('formats active studio summary with Layer timbre and unlocks all 9 graded curriculum stages', () => {
    const summaryWithLayer = formatActiveStudioSummary(
      {
        primaryInstrument: 'grand_piano',
        layerEnabled: true,
        layerInstrument: 'strings',
        layerMix: 0.45,
        splitEnabled: false,
        splitPointMidi: 60,
        leftInstrument: 'electric_piano',
      },
      'golden',
      0.56,
      zhCNMessages
    );
    expect(summaryWithLayer).toBe('三角大钢琴 + 交响暖弦乐 · 金色大厅 56%');

    expect(ADULT_CURRICULUM).toHaveLength(9);
    expect(ADULT_CURRICULUM.every((stage) => stage.unlockRequirement === undefined)).toBe(true);
  });
});

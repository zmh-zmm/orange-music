import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import { APP_CONFIG } from '../config/app';
import {
  DEFAULT_MEMORY_PRESETS,
  REVERB_PRESETS,
  type AudioEngineLoadStatus,
  type InstrumentId,
  type InstrumentPresetConfig,
  type MemoryPresetId,
  type PianoToneProfile,
  type ReverbPresetId,
} from '../config/audio';
import {
  DualTrackRecorder,
  type DualTrackData,
  type DualTrackId,
} from '../engine/audio/dual-track-recorder';
import {
  DEFAULT_ROUTING_CONFIG,
  resolveKeyVoices,
} from '../engine/audio/instrument-engine';
import type {
  InstrumentRoutingConfig,
  MidiSourceType,
  RecordingEvent,
} from '../engine/types';
import { practiceRepository } from '../storage/repository';
import { engineRuntime, useDeviceStore } from './device';
import { useLibraryStore } from './library';

/**
 * 乐器台与双轨自由录音控制器（独立 Pinia Store）
 * 严格将底层采样对象与录音定时器保留在 Vue 响应式树之外。
 */
const recorder = new DualTrackRecorder();
const ACTIVE_PATCH_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}studio_active_patch`;

interface StoredStudioPatch {
  activePresetId: MemoryPresetId | null;
  routing: InstrumentRoutingConfig;
  reverbPreset: ReverbPresetId;
  reverbWet: number;
  toneProfile?: PianoToneProfile;
}

function normalizeToneProfile(val: unknown): PianoToneProfile {
  return val === 'warm' || val === 'bright' ? val : 'balanced';
}

function readStoredPatch(): StoredStudioPatch | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACTIVE_PATCH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredStudioPatch>;
    if (!parsed || !parsed.routing || !parsed.reverbPreset) return null;
    return {
      activePresetId: parsed.activePresetId ?? null,
      routing: { ...DEFAULT_ROUTING_CONFIG, ...parsed.routing },
      reverbPreset: parsed.reverbPreset,
      reverbWet: typeof parsed.reverbWet === 'number' ? parsed.reverbWet : 0.22,
      toneProfile: normalizeToneProfile(parsed.toneProfile),
    };
  } catch {
    return null;
  }
}

export const useInstrumentStore = defineStore('instrument', () => {
  const deviceStore = useDeviceStore();
  const libraryStore = useLibraryStore();

  const initialized = ref(false);
  const routing = ref<InstrumentRoutingConfig>({ ...DEFAULT_ROUTING_CONFIG });
  const reverbPreset = ref<ReverbPresetId>('studio');
  const reverbWet = ref<number>(0.22);
  const toneProfile = ref<PianoToneProfile>('balanced');

  const presets = ref<InstrumentPresetConfig[]>(
    DEFAULT_MEMORY_PRESETS.map((p) => ({ ...p }))
  );
  const activePresetId = ref<MemoryPresetId | null>('M1');

  const sampleStatus = ref<AudioEngineLoadStatus>('idle');
  const sampleProgress = ref<number>(0);
  const hdLayersReady = ref<boolean>(false);
  const hdProgress = ref<number>(0);
  const loadedInstruments = ref<InstrumentId[]>([]);

  // 双轨自由录音镜像状态
  const track1 = shallowRef<DualTrackData>(recorder.getTrack(1));
  const track2 = shallowRef<DualTrackData>(recorder.getTrack(2));
  const recordingTrackId = ref<DualTrackId | null>(null);
  const isPlayingBack = ref<boolean>(false);
  const playbackProgressMs = ref<number>(0);
  const playbackDurationMs = ref<number>(0);
  const activePlaybackMidis = shallowRef<Set<number>>(new Set());

  let statusUnsub: (() => void) | null = null;
  let busNoteUnsub: (() => void) | null = null;
  let busCcUnsub: (() => void) | null = null;
  let tickerId: number | null = null;
  let playStartEpoch = 0;

  function syncTracksFromRecorder(): void {
    track1.value = recorder.getTrack(1);
    track2.value = recorder.getTrack(2);
  }

  function persistActivePatch(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const payload: StoredStudioPatch = {
        activePresetId: activePresetId.value,
        routing: { ...routing.value },
        reverbPreset: reverbPreset.value,
        reverbWet: reverbWet.value,
        toneProfile: toneProfile.value,
      };
      localStorage.setItem(ACTIVE_PATCH_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota / privacy errors
    }
  }

  function applyRoutingAndReverbToEngine(): void {
    engineRuntime.instrument.setForceGrandPianoOnly(false);
    engineRuntime.instrument.setRouting(routing.value);
    engineRuntime.instrument.setReverbPreset(reverbPreset.value);
    engineRuntime.instrument.setReverbWet(reverbWet.value);
    engineRuntime.instrument.setToneProfile(toneProfile.value);
    persistActivePatch();
  }

  function resolveSourceMidi(): MidiSourceType {
    if (deviceStore.bleConnected) return 'ble';
    if (deviceStore.usbConnected) return 'usb';
    return 'keyboard';
  }

  function stopTicker(): void {
    if (tickerId !== null && typeof window !== 'undefined') {
      window.clearInterval(tickerId);
      tickerId = null;
    }
  }

  function dispatchRecordedEvent(
    midiEvent: RecordingEvent,
    fallbackInstrument: InstrumentId
  ): void {
    const channelId = midiEvent.trackId ? `track-${midiEvent.trackId}` : 'track-1';
    const inst = midiEvent.instrument ?? fallbackInstrument;
    const gainScale = midiEvent.gainScale ?? 1.0;

    if (midiEvent.type === 'noteOn' && midiEvent.midi !== undefined) {
      engineRuntime.instrument.noteOn(
        midiEvent.midi,
        midiEvent.velocity ?? 84,
        inst,
        gainScale,
        channelId
      );
      if (midiEvent.voiceRole !== 'layer') {
        const next = new Set(activePlaybackMidis.value);
        next.add(midiEvent.midi);
        activePlaybackMidis.value = next;
      }
    } else if (midiEvent.type === 'noteOff' && midiEvent.midi !== undefined) {
      engineRuntime.instrument.noteOff(midiEvent.midi, inst, channelId);
      if (midiEvent.voiceRole !== 'layer') {
        const next = new Set(activePlaybackMidis.value);
        next.delete(midiEvent.midi);
        activePlaybackMidis.value = next;
      }
    } else if (midiEvent.type === 'cc' && midiEvent.controller === 64) {
      engineRuntime.instrument.setSustain((midiEvent.value ?? 0) >= 64, channelId);
    }
  }

  function ensureListeners(): void {
    if (!statusUnsub) {
      statusUnsub = engineRuntime.instrument.onStatusChange((snap) => {
        sampleStatus.value = snap.status;
        sampleProgress.value = snap.progress;
        hdLayersReady.value = snap.hdLayersReady;
        hdProgress.value = snap.hdProgress;
        loadedInstruments.value = snap.loadedInstruments;
      });
    }

    if (!busNoteUnsub) {
      busNoteUnsub = engineRuntime.inputBus.onNote((ev) => {
        if (recordingTrackId.value === null) return;
        const resolved = resolveKeyVoices(ev.midi, routing.value);
        recorder.recordNoteVoices(ev, resolved);
        syncTracksFromRecorder();
      });
    }

    if (!busCcUnsub) {
      busCcUnsub = engineRuntime.inputBus.onControlChange((cc) => {
        if (recordingTrackId.value === null) return;
        recorder.recordControlChange(cc);
      });
    }
  }

  let storedLoaded = false;

  async function init(): Promise<void> {
    ensureListeners();
    if (!storedLoaded) {
      storedLoaded = true;
      const storedPatch = readStoredPatch();
      if (storedPatch) {
        routing.value = storedPatch.routing;
        reverbPreset.value = storedPatch.reverbPreset;
        reverbWet.value = storedPatch.reverbWet;
        toneProfile.value = normalizeToneProfile(storedPatch.toneProfile);
        activePresetId.value = storedPatch.activePresetId;
      }
      applyRoutingAndReverbToEngine();
    }

    if (initialized.value) return;
    initialized.value = true;
    const hadStoredPatch = Boolean(readStoredPatch());
    try {
      const saved = await practiceRepository.getInstrumentPresets();
      presets.value = saved;
      if (!hadStoredPatch) {
        const m1 = saved.find((p) => p.id === 'M1');
        if (m1) {
          loadPresetConfig(m1, false);
          activePresetId.value = 'M1';
        }
      }
    } catch {
      // ignore IndexedDB unavailable during isolated tests
    }
    applyRoutingAndReverbToEngine();
  }

  function enterInstrumentConsole(): void {
    ensureListeners();
    engineRuntime.inputBus.setLowKeyShortcutsSuspended(true);
    engineRuntime.instrument.setForceGrandPianoOnly(false);
    deviceStore.setAudioAllowed(true);
    applyRoutingAndReverbToEngine();
    engineRuntime.instrument.preloadActive();
  }

  function leaveInstrumentConsole(): void {
    if (recordingTrackId.value !== null) {
      stopTrackRecord();
    }
    if (isPlayingBack.value) {
      stopCombinedPlayback();
    }
    activePlaybackMidis.value = new Set();
    engineRuntime.instrument.clearPinnedPlaybackInstruments();
    engineRuntime.instrument.stopAll(true);
  }

  function loadPresetConfig(cfg: InstrumentPresetConfig, preview = false): void {
    routing.value = {
      primaryInstrument: cfg.primaryInstrument,
      layerEnabled: cfg.layerEnabled,
      layerInstrument: cfg.layerInstrument,
      layerMix: cfg.layerMix,
      splitEnabled: cfg.splitEnabled,
      splitPointMidi: cfg.splitPointMidi,
      leftInstrument: cfg.leftInstrument,
    };
    reverbPreset.value = cfg.reverbPreset;
    reverbWet.value = cfg.reverbWet;
    applyRoutingAndReverbToEngine();
    if (preview && !engineRuntime.instrument.isMuted()) {
      engineRuntime.instrument.unlockSync();
      engineRuntime.instrument.previewInstrumentChord(cfg.primaryInstrument);
    }
  }

  function applyPreset(id: MemoryPresetId, preview = true): InstrumentPresetConfig | null {
    const found = presets.value.find((p) => p.id === id);
    if (!found) return null;
    activePresetId.value = id;
    loadPresetConfig(found, preview);
    return found;
  }

  async function saveCurrentToPreset(id: MemoryPresetId): Promise<void> {
    const currentIdx = presets.value.findIndex((p) => p.id === id);
    if (currentIdx < 0) return;
    const prev = presets.value[currentIdx];
    const updated: InstrumentPresetConfig = {
      ...prev,
      primaryInstrument: routing.value.primaryInstrument,
      layerEnabled: routing.value.layerEnabled,
      layerInstrument: routing.value.layerInstrument,
      layerMix: routing.value.layerMix,
      splitEnabled: routing.value.splitEnabled,
      splitPointMidi: routing.value.splitPointMidi,
      leftInstrument: routing.value.leftInstrument,
      reverbPreset: reverbPreset.value,
      reverbWet: reverbWet.value,
    };
    const nextList = [...presets.value];
    nextList[currentIdx] = updated;
    presets.value = nextList;
    activePresetId.value = id;
    try {
      await practiceRepository.saveInstrumentPresets(nextList);
    } catch {
      // ignore storage quota errors so active in-memory preset still works
    }
  }

  function selectPrimaryInstrument(id: InstrumentId, playPreview = true): void {
    engineRuntime.instrument.unlockSync();
    activePresetId.value = null;
    routing.value = { ...routing.value, primaryInstrument: id };
    applyRoutingAndReverbToEngine();
    if (playPreview && !engineRuntime.instrument.isMuted()) {
      engineRuntime.instrument.previewInstrumentChord(id);
    }
  }

  function setLayerEnabled(enabled: boolean): void {
    activePresetId.value = null;
    let layerInst = routing.value.layerInstrument;
    if (enabled && layerInst === routing.value.primaryInstrument) {
      layerInst = routing.value.primaryInstrument === 'strings' ? 'electric_piano' : 'strings';
    }
    routing.value = {
      ...routing.value,
      layerEnabled: enabled,
      layerInstrument: layerInst,
    };
    applyRoutingAndReverbToEngine();
  }

  function setLayerInstrument(id: InstrumentId): void {
    activePresetId.value = null;
    routing.value = { ...routing.value, layerInstrument: id };
    applyRoutingAndReverbToEngine();
  }

  function setLayerMix(mix: number): void {
    activePresetId.value = null;
    routing.value = { ...routing.value, layerMix: Math.max(0, Math.min(1, mix)) };
    applyRoutingAndReverbToEngine();
  }

  function setSplitEnabled(enabled: boolean): void {
    activePresetId.value = null;
    routing.value = { ...routing.value, splitEnabled: enabled };
    applyRoutingAndReverbToEngine();
  }

  function setSplitPointMidi(midi: number): void {
    activePresetId.value = null;
    routing.value = {
      ...routing.value,
      splitPointMidi: Math.max(48, Math.min(72, midi)),
    };
    applyRoutingAndReverbToEngine();
  }

  function setLeftInstrument(id: InstrumentId): void {
    activePresetId.value = null;
    routing.value = { ...routing.value, leftInstrument: id };
    applyRoutingAndReverbToEngine();
  }

  function setReverbPreset(id: ReverbPresetId): void {
    activePresetId.value = null;
    reverbPreset.value = id;
    const spec = REVERB_PRESETS.find((r) => r.id === id);
    if (spec) {
      reverbWet.value = spec.defaultWet;
    }
    applyRoutingAndReverbToEngine();
  }

  function setReverbWet(wet: number): void {
    activePresetId.value = null;
    reverbWet.value = Math.max(0, Math.min(0.8, wet));
    engineRuntime.instrument.setReverbWet(reverbWet.value);
    persistActivePatch();
  }

  function setToneProfile(profile: PianoToneProfile): void {
    toneProfile.value = normalizeToneProfile(profile);
    engineRuntime.instrument.setToneProfile(toneProfile.value);
    persistActivePatch();
  }

  async function startTrackRecord(id: DualTrackId): Promise<void> {
    engineRuntime.instrument.unlockSync();
    ensureListeners();
    deviceStore.setAudioAllowed(true);
    isPlayingBack.value = false;
    stopTicker();
    activePlaybackMidis.value = new Set();

    // T2 叠录前预加载 T1 涉及的全部真采样乐器，防止 LRU 降级为合成器
    if (id === 2 && !track1.value.muted && track1.value.events.length > 0) {
      const refs = new Set<InstrumentId>([track1.value.instrument]);
      for (const ev of track1.value.events) {
        if (ev.instrument) refs.add(ev.instrument);
      }
      await engineRuntime.instrument.preloadInstruments(Array.from(refs));
    }

    recordingTrackId.value = id;
    recorder.startRecording(
      id,
      performance.now(),
      routing.value.primaryInstrument,
      (ev, fallbackInst) => {
        dispatchRecordedEvent(ev, fallbackInst);
      },
      () => {
        activePlaybackMidis.value = new Set();
      },
      (trackId) => {
        engineRuntime.instrument.stopChannel(`track-${trackId}`, true);
      }
    );
    syncTracksFromRecorder();
  }

  function stopTrackRecord(): void {
    if (recordingTrackId.value === null) return;
    recorder.stopRecording(performance.now(), () => {
      engineRuntime.instrument.stopChannel('track-1', true);
      engineRuntime.instrument.stopChannel('track-2', true);
      engineRuntime.instrument.clearPinnedPlaybackInstruments();
    });
    recordingTrackId.value = null;
    activePlaybackMidis.value = new Set();
    syncTracksFromRecorder();
  }

  function toggleTrackMute(id: DualTrackId): void {
    const cur = id === 1 ? track1.value : track2.value;
    recorder.setTrackMuted(id, !cur.muted);
    syncTracksFromRecorder();
  }

  function clearTrack(id: DualTrackId): void {
    if (recordingTrackId.value === id) {
      recordingTrackId.value = null;
    }
    recorder.clearTrack(id);
    syncTracksFromRecorder();
  }

  async function startCombinedPlayback(): Promise<void> {
    if (isPlayingBack.value) {
      stopCombinedPlayback();
      return;
    }
    if (recordingTrackId.value !== null) {
      stopTrackRecord();
    }
    if (!recorder.hasAnyAudio()) return;

    engineRuntime.instrument.unlockSync();
    deviceStore.setAudioAllowed(true);
    activePlaybackMidis.value = new Set();
    playbackProgressMs.value = 0;

    await engineRuntime.instrument.preloadInstruments(recorder.getReferencedInstruments());

    playStartEpoch = performance.now();
    const totalMs = recorder.startCombinedPlayback(
      (ev, fallbackInst) => {
        dispatchRecordedEvent(ev, fallbackInst);
      },
      () => {
        stopCombinedPlayback();
      },
      (trackId) => {
        engineRuntime.instrument.stopChannel(`track-${trackId}`, true);
      }
    );

    if (totalMs > 0) {
      isPlayingBack.value = true;
      playbackDurationMs.value = totalMs;
      stopTicker();
      tickerId = window.setInterval(() => {
        const elapsed = performance.now() - playStartEpoch;
        playbackProgressMs.value = Math.min(totalMs, elapsed);
      }, 60);
    }
  }

  function stopCombinedPlayback(): void {
    stopTicker();
    recorder.stopPlayback(() => {
      engineRuntime.instrument.stopChannel('track-1', true);
      engineRuntime.instrument.stopChannel('track-2', true);
      engineRuntime.instrument.clearPinnedPlaybackInstruments();
    });
    isPlayingBack.value = false;
    playbackProgressMs.value = 0;
    activePlaybackMidis.value = new Set();
  }

  async function saveRecordingToArchive(title: string): Promise<boolean> {
    if (recordingTrackId.value !== null) {
      stopTrackRecord();
    }
    if (!recorder.hasAnyAudio()) return false;

    const session = recorder.exportMergedArchive(
      title,
      {
        ...routing.value,
        reverbPreset: reverbPreset.value,
        reverbWet: reverbWet.value,
        toneProfile: toneProfile.value,
      },
      resolveSourceMidi()
    );
    await libraryStore.saveRecordingOnly(session);
    return true;
  }

  return {
    routing,
    reverbPreset,
    reverbWet,
    toneProfile,
    presets,
    activePresetId,
    sampleStatus,
    sampleProgress,
    hdLayersReady,
    hdProgress,
    loadedInstruments,
    track1,
    track2,
    recordingTrackId,
    isPlayingBack,
    playbackProgressMs,
    playbackDurationMs,
    activePlaybackMidis,
    init,
    enterInstrumentConsole,
    leaveInstrumentConsole,
    applyPreset,
    saveCurrentToPreset,
    selectPrimaryInstrument,
    setLayerEnabled,
    setLayerInstrument,
    setLayerMix,
    setSplitEnabled,
    setSplitPointMidi,
    setLeftInstrument,
    setReverbPreset,
    setReverbWet,
    setToneProfile,
    startTrackRecord,
    stopTrackRecord,
    toggleTrackMute,
    clearTrack,
    startCombinedPlayback,
    stopCombinedPlayback,
    saveRecordingToArchive,
  };
});

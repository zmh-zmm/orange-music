<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { useRouter } from 'vue-router';
import {
  ChevronLeft,
  Download,
  Play,
  Square,
  Star,
  Trash2,
  Disc3,
  Clock,
  Bluetooth,
  Usb,
  Keyboard,
  Radio,
  RotateCcw,
} from 'lucide-vue-next';
import RecordingExportSheet from '../components/RecordingExportSheet.vue';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import { useLibraryStore } from '../stores/library';
import { engineRuntime, useDeviceStore } from '../stores/device';
import { useInstrumentStore } from '../stores/instrument';
import { useUiStore } from '../stores/ui';
import { isFreeplayRecording } from '../engine/audio/dual-track-recorder';
import { useLocale, useMessages } from '../i18n';
import type { MidiSourceType, RecordingSession } from '../engine/types';

const router = useRouter();
const libraryStore = useLibraryStore();
const deviceStore = useDeviceStore();
const instrumentStore = useInstrumentStore();
const uiStore = useUiStore();
const msg = useMessages();
const { locale } = useLocale();

const filterTab = ref<'all' | 'high' | 'freestyle' | 'sample'>('all');
const playingId = ref<string | null>(null);
const exportingRecording = ref<RecordingSession | null>(null);
const showExportSheet = ref(false);
const playbackProgressMs = ref(0);
const activePlaybackMidis = shallowRef<Set<number>>(new Set());
let playbackStepTimer: number | null = null;
let playbackEndTimer: number | null = null;
let progressTicker: number | null = null;
let playStartEpoch = 0;

// 迷你 37 键回放琴键可视化（C3=48 .. C6=84）
const BLACK_SET = new Set([1, 3, 6, 8, 10]);
const previewWhiteKeys: Array<{ midi: number }> = [];
const previewBlackKeys: Array<{ midi: number; leftPct: number }> = [];
let whiteCount = 0;

for (let midi = 48; midi <= 84; midi++) {
  if (BLACK_SET.has(midi % 12)) {
    previewBlackKeys.push({ midi, leftPct: whiteCount });
  } else {
    previewWhiteKeys.push({ midi });
    whiteCount++;
  }
}
const TOTAL_PREVIEW_WHITES = previewWhiteKeys.length; // 22

const filterOptions = computed(() => [
  { value: 'all', label: msg.recordings.filterAll, badge: libraryStore.recordings.length },
  {
    value: 'high',
    label: msg.recordings.filterHigh,
    badge: libraryStore.recordings.filter(
      (r) => !isFreeplayRecording(r) && !r.isDemo && r.stars >= 4
    ).length,
  },
  {
    value: 'freestyle',
    label: msg.recordings.filterFreestyle,
    badge: libraryStore.recordings.filter((r) => isFreeplayRecording(r)).length,
  },
  {
    value: 'sample',
    label: msg.recordings.filterSample,
    badge: libraryStore.recordings.filter((r) => r.isDemo).length,
  },
]);

const filteredRecordings = computed(() => {
  if (filterTab.value === 'high') {
    return libraryStore.recordings.filter(
      (r) => !isFreeplayRecording(r) && !r.isDemo && r.stars >= 4
    );
  }
  if (filterTab.value === 'freestyle') {
    return libraryStore.recordings.filter((r) => isFreeplayRecording(r));
  }
  if (filterTab.value === 'sample') {
    return libraryStore.recordings.filter((r) => r.isDemo);
  }
  return libraryStore.recordings;
});

const bestScore = computed<number | null>(() => {
  const assessed = libraryStore.recordings.filter(
    (r) => !isFreeplayRecording(r) && !r.isDemo
  );
  if (assessed.length === 0) return null;
  return Math.max(...assessed.map((r) => r.overallScore));
});

function sourceLabel(src: MidiSourceType): string {
  if (src === 'ble') return msg.devices.sourceBle;
  if (src === 'usb') return msg.devices.sourceUsb;
  if (src === 'mock-ble') return msg.devices.sourceMock;
  return msg.devices.sourceKeyboard;
}

function sourceIcon(src: MidiSourceType) {
  if (src === 'ble') return Bluetooth;
  if (src === 'usb') return Usb;
  if (src === 'mock-ble') return Radio;
  return Keyboard;
}

function formatDate(epoch: number): string {
  const d = new Date(epoch);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

function formatDuration(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function stopPlayback(): void {
  if (playbackStepTimer !== null) {
    window.clearTimeout(playbackStepTimer);
    playbackStepTimer = null;
  }
  if (playbackEndTimer !== null) {
    window.clearTimeout(playbackEndTimer);
    playbackEndTimer = null;
  }
  if (progressTicker !== null) {
    window.clearInterval(progressTicker);
    progressTicker = null;
  }
  playingId.value = null;
  playbackProgressMs.value = 0;
  activePlaybackMidis.value = new Set();
  engineRuntime.instrument.clearPinnedPlaybackInstruments();
  engineRuntime.instrument.stopAll(true);
  engineRuntime.instrument.setReverbPreset(instrumentStore.reverbPreset);
  engineRuntime.instrument.setReverbWet(instrumentStore.reverbWet);
  engineRuntime.instrument.setToneProfile(instrumentStore.toneProfile);
  engineRuntime.instrument.setForceGrandPianoOnly(false);
  deviceStore.setAudioAllowed(true);
}

async function startPlayback(session: RecordingSession): Promise<void> {
  if (playingId.value === session.id) {
    stopPlayback();
    return;
  }
  stopPlayback();

  playingId.value = session.id;
  playbackProgressMs.value = 0;

  const meta = session.instrumentMeta;
  const isFreestyle = isFreeplayRecording(session);
  engineRuntime.instrument.setForceGrandPianoOnly(!isFreestyle);
  engineRuntime.instrument.setReverbPreset(meta?.reverbPreset ?? instrumentStore.reverbPreset);
  engineRuntime.instrument.setReverbWet(meta?.reverbWet ?? instrumentStore.reverbWet);
  if (meta?.toneProfile) {
    engineRuntime.instrument.setToneProfile(meta.toneProfile);
  }

  engineRuntime.instrument.setMuted(false);
  void engineRuntime.instrument.unlock();

  // 回放前扫描并预加载本条档案涉及的全部真采样乐器，确保不因 LRU 降级为合成器；非自由即兴固定锁回音乐厅大钢琴
  const referenced = new Set<typeof instrumentStore.routing.primaryInstrument>();
  if (isFreestyle) {
    if (meta?.primaryInstrument) referenced.add(meta.primaryInstrument);
    for (const ev of session.events) {
      if (ev.instrument) referenced.add(ev.instrument);
    }
  } else {
    referenced.add('grand_piano');
  }
  await engineRuntime.instrument.preloadInstruments(Array.from(referenced));
  if (playingId.value !== session.id) return;

  playStartEpoch = performance.now();

  // 单链前瞻调度器（OM-17）：同一时刻至多维护 1 个事件定时器 + 1 个进度条，杜绝长录音定时器风暴
  const sortedEvents = [...session.events].sort((a, b) => a.offsetMs - b.offsetMs);
  let cursor = 0;

  const dispatchBatch = () => {
    playbackStepTimer = null;
    if (playingId.value !== session.id) return;

    const elapsedMs = performance.now() - playStartEpoch;
    let dirtyKeys = false;
    const nextKeys = new Set(activePlaybackMidis.value);

    while (cursor < sortedEvents.length && sortedEvents[cursor].offsetMs <= elapsedMs + 14) {
      const ev = sortedEvents[cursor++];
      const channelId = ev.trackId ? `archive-${ev.trackId}` : 'archive-1';
      const evInstrument = isFreestyle
        ? (ev.instrument ?? meta?.primaryInstrument ?? instrumentStore.routing.primaryInstrument)
        : 'grand_piano';
      const evGainScale = ev.gainScale ?? 1.0;

      if (ev.type === 'noteOn' && ev.midi !== undefined) {
        engineRuntime.instrument.noteOn(
          ev.midi,
          ev.velocity ?? 84,
          evInstrument,
          evGainScale,
          channelId
        );
        if (ev.voiceRole !== 'layer') {
          nextKeys.add(ev.midi);
          dirtyKeys = true;
        }
      } else if (ev.type === 'noteOff' && ev.midi !== undefined) {
        engineRuntime.instrument.noteOff(ev.midi, evInstrument, channelId);
        if (ev.voiceRole !== 'layer') {
          nextKeys.delete(ev.midi);
          dirtyKeys = true;
        }
      } else if (ev.type === 'cc' && ev.controller === 64) {
        engineRuntime.instrument.setSustain((ev.value ?? 0) >= 64, channelId);
      }
    }

    if (dirtyKeys) {
      activePlaybackMidis.value = nextKeys;
    }

    if (cursor < sortedEvents.length) {
      const nextDelay = Math.max(4, Math.round(sortedEvents[cursor].offsetMs - (performance.now() - playStartEpoch)));
      playbackStepTimer = window.setTimeout(dispatchBatch, nextDelay);
    }
  };

  if (sortedEvents.length > 0) {
    const firstDelay = Math.max(0, sortedEvents[0].offsetMs);
    playbackStepTimer = window.setTimeout(dispatchBatch, firstDelay);
  }

  progressTicker = window.setInterval(() => {
    const elapsed = performance.now() - playStartEpoch;
    playbackProgressMs.value = Math.min(session.durationMs, elapsed);
  }, 60);

  playbackEndTimer = window.setTimeout(() => {
    stopPlayback();
  }, session.durationMs + 250);
}

function goBack(): void {
  stopPlayback();
  if (window.history.length > 1) {
    router.back();
  } else {
    void router.push('/');
  }
}

function practiceAgain(scoreId: string): void {
  stopPlayback();
  if (scoreId === 'studio-freestyle') {
    void router.push('/instrument');
    return;
  }
  libraryStore.selectedScoreId = scoreId;
  void router.push({ path: '/practice', query: { scoreId } });
}

async function handleDelete(id: string): Promise<void> {
  if (playingId.value === id) {
    stopPlayback();
  }
  if (exportingRecording.value?.id === id) {
    showExportSheet.value = false;
    exportingRecording.value = null;
  }
  await libraryStore.deleteRecording(id);
  uiStore.showToast(msg.recordings.deletedToast, 'info');
}

function openExportSheet(session: RecordingSession): void {
  stopPlayback();
  exportingRecording.value = session;
  showExportSheet.value = true;
}

const exportingLocalizedTitle = computed(() => {
  const rec = exportingRecording.value;
  if (!rec) return '';
  return libraryStore.resolveLocalizedScoreTitle(rec.scoreId, rec.scoreTitle, locale.value);
});

onBeforeUnmount(() => {
  stopPlayback();
});
</script>

<template>
  <div class="w-full md:w-[94%] lg:w-[84%] xl:w-[78%] 2xl:w-[74%] max-w-[1640px] mx-auto px-3.5 md:px-5 lg:px-6 xl:px-8 py-3.5 md:py-4 lg:py-5 space-y-4">
    <!-- 无框轻盈顶部返回摘要头（留白与排版分层） -->
    <div class="px-1 flex items-center justify-between gap-2">
      <div class="flex items-center gap-2 lg:gap-3 min-w-0">
        <button
          type="button"
          class="w-10 h-10 rounded-full flex items-center justify-center shrink-0 press-feedback"
          :style="{ backgroundColor: 'var(--bg-card)', boxShadow: 'var(--shadow-card)', color: 'var(--text-main)' }"
          :aria-label="msg.common.back"
          @click="goBack"
        >
          <ChevronLeft class="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
        </button>
        <div class="min-w-0">
          <h1 class="text-[18px] lg:font-display lg:text-[26px] font-bold tracking-tight text-[var(--text-main)] truncate">
            {{ msg.recordings.pageTitle }}
          </h1>
          <p class="text-xs lg:text-[14px] text-[var(--text-muted)] mt-0.5 tabular-nums truncate">
            {{ msg.recordings.summaryPrefix }} {{ libraryStore.recordings.length }} {{ msg.recordings.summaryMid }}
            {{ bestScore !== null ? `${bestScore} ${msg.recordings.summaryBest}` : msg.recordings.summaryEmptyBest }}
          </p>
        </div>
      </div>

      <button
        type="button"
        class="h-8 px-3.5 lg:h-10 lg:px-5 rounded-full text-xs lg:text-[14px] font-semibold shrink-0 press-feedback"
        :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
        @click="router.push({ path: '/practice', query: { mode: 'assessment' } })"
      >
        {{ msg.recordings.goRecordBtn }}
      </button>
    </div>

    <!-- 筛选胶囊 -->
    <SegmentedControl
      size="sm"
      :aria-label="msg.recordings.filterAria"
      :model-value="filterTab"
      :options="filterOptions"
      @update:model-value="filterTab = $event as 'all' | 'high' | 'freestyle' | 'sample'"
    />

    <!-- 空状态 -->
    <div
      v-if="filteredRecordings.length === 0"
      class="piano-card p-8 text-center space-y-2.5"
    >
      <div
        class="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
        :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }"
      >
        <Disc3 class="w-5 h-5" />
      </div>
      <div class="text-sm lg:text-[16px] font-semibold text-[var(--text-main)]">{{ msg.recordings.emptyTitle }}</div>
      <p class="text-xs lg:text-[14px] text-[var(--text-body)]">
        {{ msg.recordings.emptyDesc }}
      </p>
    </div>

    <!-- C 端演奏档案卡片列表（平板与桌面 2 列 / 超宽 3 列排布） -->
    <div v-else class="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3 md:gap-4 xl:gap-5">
      <article
        v-for="rec in filteredRecordings"
        :key="rec.id"
        class="piano-card p-4 lg:p-5 space-y-3 transition-shadow"
        :style="
          playingId === rec.id
            ? { boxShadow: '0 0 0 1.5px var(--brand-primary), var(--shadow-card)' }
            : undefined
        "
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 flex-1">
            <h3 class="text-[15px] lg:text-[17px] font-semibold text-[var(--text-main)] truncate">
              {{ libraryStore.resolveLocalizedScoreTitle(rec.scoreId, rec.scoreTitle, locale) }}
            </h3>
            <div class="flex flex-wrap items-center gap-2 mt-1 text-xs lg:text-[13.5px] text-[var(--text-muted)] tabular-nums">
              <span class="inline-flex items-center gap-1">
                <component
                  :is="sourceIcon(rec.source)"
                  class="w-3.5 h-3.5"
                  :style="{ color: 'var(--brand-ink)' }"
                />
                {{ sourceLabel(rec.source) }}
              </span>
              <span>·</span>
              <span>{{ formatDate(rec.createdAt) }}</span>
              <span>·</span>
              <span class="inline-flex items-center gap-0.5">
                <Clock class="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                {{ formatDuration(rec.durationMs) }}
              </span>
            </div>
          </div>

          <span
            v-if="isFreeplayRecording(rec)"
            class="text-[11px] lg:text-[13px] font-semibold px-2.5 lg:px-3 py-1 rounded-full shrink-0"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
          >
            {{ msg.recordings.freestyleBadge }}
          </span>

          <div v-else class="text-right shrink-0">
            <div class="text-[19px] lg:text-[22px] font-bold tabular-nums leading-none text-[var(--text-main)]">
              {{ rec.overallScore }}<span class="text-[11px] lg:text-[13px] font-normal text-[var(--text-muted)]">{{ msg.common.scoreUnit }}</span>
            </div>
            <div class="flex items-center justify-end gap-0.5 mt-1">
              <Star
                v-for="s in 5"
                :key="s"
                class="w-3 h-3 lg:w-3.5 lg:h-3.5"
                :class="s <= rec.stars ? '' : 'text-stone-300 dark:text-zinc-700'"
                :style="
                  s <= rec.stars
                    ? { color: 'var(--brand-focus)', fill: 'var(--brand-focus)' }
                    : undefined
                "
              />
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2 text-[11px] lg:text-[13px] font-medium tabular-nums">
          <span
            class="px-2.5 py-0.5 lg:px-3 lg:py-1 rounded-full"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }"
          >
            {{
              isFreeplayRecording(rec) && rec.instrumentMeta
                ? `${msg.instrument.timbreNames[rec.instrumentMeta.primaryInstrument]} · ${msg.instrument.reverbPresets[rec.instrumentMeta.reverbPreset ?? 'studio']}`
                : `${msg.recordings.measuredBpmPrefix} ${rec.detectedBpm} ${msg.common.bpm} (${msg.recordings.targetBpmPrefix} ${rec.targetBpm})`
            }}
          </span>
          <span
            class="px-2.5 py-0.5 lg:px-3 lg:py-1 rounded-full"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }"
          >
            {{ rec.events.length }} {{ msg.recordings.eventsCountSuffix }}
          </span>
        </div>

        <!-- 正在回放时展开进度细条 + 实时琴键条 -->
        <div v-if="playingId === rec.id" class="space-y-2 pt-1">
          <div class="flex items-center justify-between text-[11px] lg:text-[13px] tabular-nums text-[var(--text-muted)]">
            <span class="font-semibold" :style="{ color: 'var(--brand-ink)' }">{{ msg.recordings.replayingLabel }}</span>
            <span>{{ formatDuration(playbackProgressMs) }} / {{ formatDuration(rec.durationMs) }}</span>
          </div>
          <div
            class="w-full h-1.5 rounded-full overflow-hidden"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <div
              class="h-full rounded-full transition-all duration-75"
              :style="{
                width: `${Math.min(100, (playbackProgressMs / Math.max(1, rec.durationMs)) * 100)}%`,
                backgroundColor: 'var(--brand-primary)',
              }"
            />
          </div>

          <div class="relative flex w-full h-9 rounded-lg overflow-hidden border border-black/25 bg-[#1B1917]">
            <div
              v-for="wk in previewWhiteKeys"
              :key="wk.midi"
              class="flex-1 h-full border-r border-stone-300/60 last:border-r-0 transition-colors duration-75"
              :class="activePlaybackMidis.has(wk.midi) ? 'bg-[#C2410C]' : 'bg-[#FAF7F2]'"
            />
            <div
              v-for="bk in previewBlackKeys"
              :key="bk.midi"
              class="absolute top-0 h-[58%] z-10 rounded-b-[2px] border border-black/80 transition-colors duration-75"
              :class="activePlaybackMidis.has(bk.midi) ? 'bg-[#FB923C]' : 'bg-[#1C1917]'"
              :style="{
                left: `${((bk.leftPct - 0.32) / TOTAL_PREVIEW_WHITES) * 100}%`,
                width: `${(0.64 / TOTAL_PREVIEW_WHITES) * 100}%`,
              }"
            />
          </div>
        </div>

        <div
          class="flex items-center gap-2 pt-2.5 border-t"
          :style="{ borderColor: 'var(--border-card)' }"
        >
          <button
            type="button"
            class="flex-1 h-10 rounded-xl text-xs lg:text-[14px] font-semibold flex items-center justify-center gap-1.5 press-feedback focus-ring"
            :style="
              playingId === rec.id
                ? { backgroundColor: '#DC2626', color: '#FFFFFF' }
                : { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
            "
            @click="startPlayback(rec)"
          >
            <Square v-if="playingId === rec.id" class="w-3 h-3 lg:w-3.5 lg:h-3.5 fill-current" />
            <Play v-else class="w-3 h-3 lg:w-3.5 lg:h-3.5 fill-current" />
            <span>{{ playingId === rec.id ? msg.recordings.stopPlaybackBtn : msg.recordings.startPlaybackBtn }}</span>
          </button>

          <button
            type="button"
            class="h-10 px-3 lg:px-3.5 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center gap-1 lg:gap-1.5 shrink-0 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            @click="practiceAgain(rec.scoreId)"
          >
            <RotateCcw class="w-3 h-3 lg:w-3.5 lg:h-3.5" />
            <span>{{ rec.instrumentMeta?.kind === 'freestyle' ? msg.nav.tabInstrument : msg.recordings.practiceAgainBtn }}</span>
          </button>

          <button
            type="button"
            data-testid="recording-export-btn"
            class="w-10 h-10 md:w-auto md:px-3.5 rounded-xl text-xs md:text-[0.875rem] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            :aria-label="msg.recordings.exportAria"
            :title="msg.recordings.exportBtn"
            @click="openExportSheet(rec)"
          >
            <Download class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
            <span class="hidden md:inline">{{ msg.recordings.exportBtn }}</span>
          </button>

          <button
            type="button"
            class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-[var(--text-muted)] hover:text-rose-600 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
            :aria-label="msg.recordings.deleteAria"
            @click="handleDelete(rec.id)"
          >
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </article>
    </div>

    <RecordingExportSheet
      v-model="showExportSheet"
      :recording="exportingRecording"
      :localized-title="exportingLocalizedTitle"
    />
  </div>
</template>

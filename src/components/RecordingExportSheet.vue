<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  Clock,
  Disc3,
  Download,
  Film,
  FileAudio2,
  FileMusic,
  Info,
  Loader2,
  XCircle,
} from 'lucide-vue-next';
import BottomSheet from './ui/BottomSheet.vue';
import { isFreeplayRecording } from '../engine/audio/dual-track-recorder';
import { downloadBlobSafely } from '../engine/export/download';
import {
  exportRecordingToMidiBytes,
  sanitizeExportFilename,
} from '../engine/export/midi-exporter';
import {
  detectVideoExportSupport,
  exportRecordingToVideoBlob,
} from '../engine/export/video-exporter';
import {
  exportRecordingToWavBlob,
  MAX_EXPORT_DURATION_MS,
} from '../engine/export/wav-exporter';
import type { RecordingSession } from '../engine/types';
import { useMessages } from '../i18n';
import { useUiStore } from '../stores/ui';

interface Props {
  modelValue: boolean;
  recording: RecordingSession | null;
  localizedTitle: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (
    e: 'exported',
    payload: { format: 'midi' | 'wav' | 'video'; filename: string; bytes: number }
  ): void;
}>();

const msg = useMessages();
const uiStore = useUiStore();

const activeTask = ref<'none' | 'wav' | 'video'>('none');
const exportPhase = ref<'audio' | 'recording'>('audio');
const exportProgress = ref<number>(0);
const videoSupport = computed(() => detectVideoExportSupport());

let abortController: AbortController | null = null;

const isBusy = computed(() => activeTask.value !== 'none');

const isOverMaxDuration = computed(
  () => (props.recording?.durationMs ?? 0) > MAX_EXPORT_DURATION_MS
);

const formattedDuration = computed(() => {
  const ms = props.recording?.durationMs ?? 0;
  const sec = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
});

const instrumentMetaSummary = computed(() => {
  const rec = props.recording;
  if (!rec) return '';
  const primary = rec.instrumentMeta?.primaryInstrument ?? 'grand_piano';
  const reverb = rec.instrumentMeta?.reverbPreset ?? 'studio';
  return `${msg.instrument.timbreNames[primary]} · ${msg.instrument.reverbPresets[reverb]}`;
});

const videoStatusText = computed(() => {
  if (exportPhase.value === 'audio') {
    return `${msg.recordings.exportVideoPhaseAudio} ${exportProgress.value}%`;
  }
  return `${msg.recordings.exportVideoPhaseRecording} ${exportProgress.value}%`;
});

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('cancel'))
  );
}

function resetTaskState(): void {
  activeTask.value = 'none';
  exportPhase.value = 'audio';
  exportProgress.value = 0;
  abortController = null;
}

function cancelActiveExport(notifyToast = true): void {
  if (!abortController) return;
  abortController.abort();
  resetTaskState();
  if (notifyToast) {
    uiStore.showToast(msg.recordings.exportCancelledToast, 'info', 1800);
  }
}

function handleSheetModelChange(open: boolean): void {
  if (!open && isBusy.value) {
    cancelActiveExport(true);
  }
  emit('update:modelValue', open);
}

function handleExportMidi(): void {
  const rec = props.recording;
  if (!rec || isBusy.value) return;

  try {
    const bytes = exportRecordingToMidiBytes(rec);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'audio/midi' });
    const filename = sanitizeExportFilename(props.localizedTitle || rec.scoreTitle, 'mid');
    downloadBlobSafely(blob, filename);
    emit('exported', { format: 'midi', filename, bytes: blob.size });
    uiStore.showToast(msg.recordings.exportMidiSuccess, 'success', 2000);
  } catch (err) {
    console.warn('[RecordingExportSheet] MIDI export failed:', err);
    uiStore.showToast(msg.recordings.exportFailToast, 'error');
  }
}

async function handleExportWav(): Promise<void> {
  const rec = props.recording;
  if (!rec || isBusy.value) return;

  const controller = new AbortController();
  abortController = controller;
  activeTask.value = 'wav';
  exportPhase.value = 'audio';
  exportProgress.value = 0;

  try {
    const blob = await exportRecordingToWavBlob(rec, {
      sampleRate: 44100,
      signal: controller.signal,
      onProgress: (pct) => {
        if (abortController !== controller) return;
        exportProgress.value = pct;
      },
    });
    if (controller.signal.aborted || abortController !== controller) return;
    const filename = sanitizeExportFilename(props.localizedTitle || rec.scoreTitle, 'wav');
    downloadBlobSafely(blob, filename);
    emit('exported', { format: 'wav', filename, bytes: blob.size });
    uiStore.showToast(msg.recordings.exportWavSuccess, 'success', 2200);
  } catch (err) {
    if (abortController === controller && !isAbortError(err)) {
      console.warn('[RecordingExportSheet] WAV export failed:', err);
      uiStore.showToast(msg.recordings.exportFailToast, 'error');
    }
  } finally {
    if (abortController === controller) {
      resetTaskState();
    }
  }
}

async function handleExportVideo(): Promise<void> {
  const rec = props.recording;
  if (!rec || isBusy.value || !videoSupport.value.supported) return;

  // 在点击按钮的用户手势同步栈内提前创建并尝试解锁无参 AudioContext，避免异步渲染后手势过期挂死及 48kHz 硬件报错
  let playbackContext: AudioContext | undefined;
  if (typeof window !== 'undefined') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      try {
        playbackContext = new AudioCtx();
        if (playbackContext.state === 'suspended') {
          void playbackContext.resume().catch(() => {});
        }
      } catch {
        playbackContext = undefined;
      }
    }
  }

  const controller = new AbortController();
  abortController = controller;
  activeTask.value = 'video';
  exportPhase.value = 'audio';
  exportProgress.value = 0;

  try {
    const subtitle = isFreeplayRecording(rec)
      ? instrumentMetaSummary.value
      : `${rec.detectedBpm || rec.targetBpm} BPM · ${rec.overallScore} ${msg.common.scoreUnit}`;
    const { blob, ext } = await exportRecordingToVideoBlob(rec, {
      title: props.localizedTitle || rec.scoreTitle,
      subtitle,
      signal: controller.signal,
      playbackContext,
      onProgress: (phase, pct) => {
        if (abortController !== controller) return;
        exportPhase.value = phase;
        exportProgress.value = pct;
      },
    });
    if (controller.signal.aborted || abortController !== controller) return;
    const filename = sanitizeExportFilename(props.localizedTitle || rec.scoreTitle, ext);
    downloadBlobSafely(blob, filename);
    emit('exported', { format: 'video', filename, bytes: blob.size });
    uiStore.showToast(msg.recordings.exportVideoSuccess, 'success', 2200);
  } catch (err) {
    if (abortController === controller && !isAbortError(err)) {
      console.warn('[RecordingExportSheet] Video export failed:', err);
      uiStore.showToast(msg.recordings.exportFailToast, 'error');
    }
  } finally {
    if (playbackContext && playbackContext.state !== 'closed') {
      void playbackContext.close().catch(() => {});
    }
    if (abortController === controller) {
      resetTaskState();
    }
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (!open && isBusy.value) {
      cancelActiveExport(false);
    }
  }
);

onBeforeUnmount(() => {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }
});
</script>

<template>
  <BottomSheet
    :model-value="modelValue"
    :title="msg.recordings.exportSheetTitle"
    :subtitle="msg.recordings.exportSheetSubtitle"
    @update:model-value="handleSheetModelChange"
  >
    <div v-if="recording" data-testid="recording-export-sheet" class="space-y-3.5">
      <!-- 顶部作品摘要条 -->
      <div
        class="rounded-2xl px-3.5 py-3 space-y-1.5"
        :style="{ backgroundColor: 'var(--bg-subtle)' }"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="text-[14px] lg:text-[15.5px] font-bold text-[var(--text-main)] truncate">
            {{ localizedTitle || recording.scoreTitle }}
          </div>
          <span
            class="inline-flex items-center gap-1 text-[11px] lg:text-[12.5px] font-semibold tabular-nums shrink-0 px-2 py-0.5 rounded-full"
            :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-body)' }"
          >
            <Clock class="w-3 h-3" />
            {{ formattedDuration }}
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs lg:text-[13px] text-[var(--text-body)] tabular-nums">
          <span class="inline-flex items-center gap-1">
            <Disc3 class="w-3.5 h-3.5" :style="{ color: 'var(--brand-ink)' }" />
            {{ instrumentMetaSummary }}
          </span>
          <span class="text-[var(--text-muted)]">·</span>
          <span class="text-[var(--text-muted)]">
            {{ recording.events.length }} {{ msg.recordings.eventsCountSuffix }}
          </span>
        </div>
      </div>

      <div
        v-if="isOverMaxDuration"
        class="rounded-xl px-3 py-2 text-xs text-[var(--brand-ink)] flex items-start gap-2"
        :style="{ backgroundColor: 'var(--brand-soft)' }"
      >
        <Info class="w-4 h-4 shrink-0 mt-0.5" />
        <span>{{ msg.recordings.exportDurationClampNote }}</span>
      </div>

      <!-- 1. 标准 MIDI (.mid) -->
      <div
        data-testid="export-option-midi"
        class="rounded-2xl p-3.5 lg:p-4 border flex items-center justify-between gap-3"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
        }"
      >
        <div class="flex items-start gap-3 min-w-0 flex-1">
          <span
            class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
          >
            <FileMusic class="w-5 h-5" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="text-[13.5px] lg:text-[15px] font-semibold text-[var(--text-main)]">
              {{ msg.recordings.exportMidiTitle }}
            </div>
            <p class="text-xs lg:text-[13.5px] text-[var(--text-body)] leading-relaxed mt-0.5">
              {{ msg.recordings.exportMidiDesc }}
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="export-midi-btn"
          :disabled="isBusy"
          class="min-h-[40px] px-3.5 lg:px-4 rounded-xl text-xs lg:text-[13.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-45 press-feedback focus-ring"
          :style="{ backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }"
          @click="handleExportMidi"
        >
          <Download class="w-3.5 h-3.5" />
          <span>{{ msg.recordings.exportMidiBtn }}</span>
        </button>
      </div>

      <!-- 2. 无损立体声 WAV (.wav) -->
      <div
        data-testid="export-option-wav"
        class="rounded-2xl p-3.5 lg:p-4 border space-y-2.5"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
        }"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-start gap-3 min-w-0 flex-1">
            <span
              class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--brand-ink)' }"
            >
              <FileAudio2 class="w-5 h-5" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="text-[13.5px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                {{ msg.recordings.exportWavTitle }}
              </div>
              <p class="text-xs lg:text-[13.5px] text-[var(--text-body)] leading-relaxed mt-0.5">
                {{ msg.recordings.exportWavDesc }}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="export-wav-btn"
            :disabled="isBusy"
            class="min-h-[40px] px-3.5 lg:px-4 rounded-xl text-xs lg:text-[13.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-45 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            @click="handleExportWav"
          >
            <Loader2 v-if="activeTask === 'wav'" class="w-3.5 h-3.5 animate-spin" />
            <Download v-else class="w-3.5 h-3.5" />
            <span>
              {{
                activeTask === 'wav'
                  ? `${msg.recordings.exportWavRendering} ${exportProgress}%`
                  : msg.recordings.exportWavBtn
              }}
            </span>
          </button>
        </div>

        <div v-if="activeTask === 'wav'" class="space-y-2 pt-1">
          <div class="w-full h-1.5 rounded-full overflow-hidden" :style="{ backgroundColor: 'var(--bg-subtle)' }">
            <div
              class="h-full rounded-full transition-all duration-150"
              :style="{ width: `${exportProgress}%`, backgroundColor: 'var(--brand-primary)' }"
            />
          </div>
          <div class="flex items-center justify-end">
            <button
              type="button"
              data-testid="export-cancel-btn"
              class="min-h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 press-feedback focus-ring"
              :style="{ backgroundColor: 'var(--color-wrong-bg)', color: 'var(--color-wrong)' }"
              @click="cancelActiveExport(true)"
            >
              <XCircle class="w-3.5 h-3.5" />
              <span>{{ msg.recordings.exportCancelBtn }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 3. 720p 瀑布流演出视频 (.webm / .mp4) -->
      <div
        data-testid="export-option-video"
        class="rounded-2xl p-3.5 lg:p-4 border space-y-2.5"
        :style="{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
        }"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-start gap-3 min-w-0 flex-1">
            <span
              class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--brand-ink)' }"
            >
              <Film class="w-5 h-5" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-[13.5px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                  {{ msg.recordings.exportVideoTitle }}
                </span>
                <span
                  v-if="videoSupport.supported"
                  class="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold uppercase"
                  :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }"
                >
                  .{{ videoSupport.ext }}
                </span>
              </div>
              <p class="text-xs lg:text-[13.5px] text-[var(--text-body)] leading-relaxed mt-0.5">
                {{ msg.recordings.exportVideoDesc }}
              </p>
              <p
                v-if="videoSupport.supported"
                class="text-[11px] lg:text-[12px] text-[var(--text-muted)] leading-snug mt-1"
              >
                {{ msg.recordings.exportVideoForegroundHint }}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="export-video-btn"
            :disabled="isBusy || !videoSupport.supported"
            class="min-h-[40px] px-3.5 lg:px-4 rounded-xl text-xs lg:text-[13.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-45 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            @click="handleExportVideo"
          >
            <Loader2 v-if="activeTask === 'video'" class="w-3.5 h-3.5 animate-spin" />
            <Download v-else class="w-3.5 h-3.5" />
            <span>{{ msg.recordings.exportVideoBtn }}</span>
          </button>
        </div>

        <!-- 不支持视频录制时的透明能力降级提示 -->
        <div
          v-if="!videoSupport.supported"
          data-testid="export-video-unsupported"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13px] leading-relaxed flex items-start gap-2"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-body)' }"
        >
          <Info class="w-4 h-4 shrink-0 mt-0.5" :style="{ color: 'var(--brand-ink)' }" />
          <span>{{ msg.recordings.exportVideoUnsupported }}</span>
        </div>

        <!-- 视频录制实时进度条 + 显眼取消按钮 -->
        <div v-if="activeTask === 'video'" data-testid="export-video-progress" class="space-y-2 pt-1">
          <div class="flex items-center justify-between text-xs font-semibold tabular-nums">
            <span :style="{ color: 'var(--brand-ink)' }">{{ videoStatusText }}</span>
            <span class="text-[var(--text-muted)]">{{ exportProgress }}%</span>
          </div>
          <div class="w-full h-2 rounded-full overflow-hidden" :style="{ backgroundColor: 'var(--bg-subtle)' }">
            <div
              class="h-full rounded-full transition-all duration-150"
              :style="{ width: `${exportProgress}%`, backgroundColor: 'var(--brand-primary)' }"
            />
          </div>
          <div class="flex items-center justify-end">
            <button
              type="button"
              data-testid="export-cancel-btn"
              class="min-h-[40px] px-3.5 rounded-xl text-xs lg:text-[13px] font-semibold inline-flex items-center gap-1.5 press-feedback focus-ring"
              :style="{ backgroundColor: 'var(--color-wrong-bg)', color: 'var(--color-wrong)' }"
              @click="cancelActiveExport(true)"
            >
              <XCircle class="w-4 h-4" />
              <span>{{ msg.recordings.exportCancelBtn }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </BottomSheet>
</template>

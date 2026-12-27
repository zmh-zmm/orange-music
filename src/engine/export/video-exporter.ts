import { isFreeplayRecording } from '../audio/dual-track-recorder';
import type { RecordingSession } from '../types';
import {
  renderRecordingToAudioBuffer,
  resolveRecordingNotesWithPedal,
} from './wav-exporter';

export interface VideoExportSupportInfo {
  supported: boolean;
  mimeType: string | null;
  ext: 'webm' | 'mp4';
}

export interface VideoExportOptions {
  title: string;
  subtitle?: string;
  signal?: AbortSignal;
  playbackContext?: AudioContext;
  onProgress?: (phase: 'audio' | 'recording', pct: number) => void;
}

interface VisualNote {
  midi: number;
  startSec: number;
  endSec: number;
  velocity: number;
  isRightHand: boolean;
}

const MIME_CANDIDATES: Array<{ mimeType: string; ext: 'webm' | 'mp4' }> = [
  { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
  { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
  { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
  { mimeType: 'video/webm', ext: 'webm' },
  { mimeType: 'video/mp4', ext: 'mp4' },
];

/**
 * 真实探测当前浏览器是否具备 Canvas.captureStream + MediaRecorder 视频录制能力
 */
export function detectVideoExportSupport(): VideoExportSupportInfo {
  if (
    typeof window === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function' ||
    typeof HTMLCanvasElement === 'undefined' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  ) {
    return { supported: false, mimeType: null, ext: 'webm' };
  }

  for (const cand of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(cand.mimeType)) {
        return {
          supported: true,
          mimeType: cand.mimeType,
          ext: cand.ext,
        };
      }
    } catch {
      // continue checking next mime type
    }
  }

  return { supported: false, mimeType: null, ext: 'webm' };
}

// 88-key geometry (A0 = 21 .. C8 = 108, 52 white keys)
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);
const WHITE_KEY_SLOTS: Array<{ midi: number; whiteIdx: number }> = [];
const BLACK_KEY_SLOTS: Array<{ midi: number; leftWhiteIdx: number }> = [];
const MIDI_GEOM = new Map<number, { isBlack: boolean; xNorm: number; wNorm: number }>();

{
  let whiteCount = 0;
  for (let midi = 21; midi <= 108; midi++) {
    if (BLACK_PITCH_CLASSES.has(midi % 12)) {
      BLACK_KEY_SLOTS.push({ midi, leftWhiteIdx: whiteCount });
    } else {
      WHITE_KEY_SLOTS.push({ midi, whiteIdx: whiteCount });
      whiteCount += 1;
    }
  }
  const totalWhites = WHITE_KEY_SLOTS.length; // 52
  for (const w of WHITE_KEY_SLOTS) {
    MIDI_GEOM.set(w.midi, {
      isBlack: false,
      xNorm: w.whiteIdx / totalWhites,
      wNorm: 1 / totalWhites,
    });
  }
  for (const b of BLACK_KEY_SLOTS) {
    const bw = 0.64 / totalWhites;
    MIDI_GEOM.set(b.midi, {
      isBlack: true,
      xNorm: (b.leftWhiteIdx - 0.32) / totalWhites,
      wNorm: bw,
    });
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function buildVisualNotes(session: RecordingSession): VisualNote[] {
  const { notes } = resolveRecordingNotesWithPedal(session);
  const trackIds = new Set((session.events || []).map((e) => e.trackId ?? 1));
  const hasMultiTrack = trackIds.size > 1;
  const splitPoint =
    session.instrumentMeta?.splitEnabled && typeof session.instrumentMeta.splitPointMidi === 'number'
      ? session.instrumentMeta.splitPointMidi
      : 60;

  return notes
    .filter((n) => n.voiceRole !== 'layer')
    .map((n) => {
      const isRightHand = hasMultiTrack ? n.trackId !== 1 : n.midi >= splitPoint;
      return {
        midi: n.midi,
        startSec: n.startSec,
        endSec: Math.max(n.startSec + 0.08, n.releaseSec),
        velocity: n.velocity,
        isRightHand,
      };
    })
    .sort((a, b) => a.startSec - b.startSec);
}

function renderWaterfallFrame(
  ctx: CanvasRenderingContext2D,
  params: {
    width: number;
    height: number;
    currentSec: number;
    totalSec: number;
    notes: readonly VisualNote[];
    title: string;
    metaLine: string;
  }
): void {
  const { width, height, currentSec, totalSec, notes, title, metaLine } = params;
  const headerH = 68;
  const keyboardH = 128;
  const stageTop = headerH;
  const hitLineY = height - keyboardH;
  const stageH = hitLineY - stageTop;
  const lookAheadSec = 3.2;
  const padX = 20;
  const keyAreaW = width - padX * 2;

  // 1. Deep dark concert stage backdrop
  ctx.fillStyle = '#13161F';
  ctx.fillRect(0, 0, width, height);

  // 2. Top minimal header bar
  ctx.fillStyle = '#171B26';
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(0, headerH - 1, width, 1);

  // Orange hollow-ring BrandMark
  const cx = 42;
  const cy = headerH / 2;
  ctx.strokeStyle = '#FB923C';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#FB923C';
  ctx.beginPath();
  ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F4F4F5';
  ctx.font = '700 18px "Plus Jakarta Sans", "Noto Sans SC", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('Orange Music', 66, cy - 1);

  ctx.fillStyle = 'rgba(244, 244, 245, 0.45)';
  ctx.fillText('·', 194, cy - 1);

  ctx.fillStyle = '#E4E4E7';
  ctx.font = '600 17px "Plus Jakarta Sans", "Noto Sans SC", system-ui, sans-serif';
  const safeTitle = title.length > 34 ? `${title.slice(0, 33)}…` : title;
  ctx.fillText(safeTitle, 212, cy - 1);

  // Right metadata & progress readout
  ctx.textAlign = 'right';
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  const fmt = (s: number) => {
    const safe = Math.max(0, Math.floor(s));
    return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
  };
  ctx.fillText(`${metaLine}   ${fmt(currentSec)} / ${fmt(totalSec)}`, width - 26, cy - 1);

  // Subtle top progress bar
  const progressRatio = Math.max(0, Math.min(1, currentSec / Math.max(0.1, totalSec)));
  ctx.fillStyle = 'rgba(251, 146, 60, 0.22)';
  ctx.fillRect(0, headerH - 3, width, 3);
  ctx.fillStyle = '#FB923C';
  ctx.fillRect(0, headerH - 3, width * progressRatio, 3);

  // 3. Subtle octave / beat gridlines on waterfall stage
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, stageTop, width, stageH);
  ctx.clip();

  // Vertical octave guide lines (every C)
  for (const w of WHITE_KEY_SLOTS) {
    if (w.midi % 12 === 0) {
      const gx = padX + (w.whiteIdx / WHITE_KEY_SLOTS.length) * keyAreaW;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
      ctx.fillRect(gx, stageTop, 1, stageH);
    }
  }

  // Horizontal time reference lines every 0.5s
  const firstGridSec = Math.ceil(currentSec * 2) / 2;
  for (let t = firstGridSec; t <= currentSec + lookAheadSec; t += 0.5) {
    const rel = (t - currentSec) / lookAheadSec;
    const gy = hitLineY - rel * stageH;
    ctx.fillStyle = t % 1 === 0 ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.035)';
    ctx.fillRect(padX, gy, keyAreaW, 1);
  }

  // 4. Falling note bars & collect currently active keys
  const activeKeyColors = new Map<number, string>();

  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.startSec > currentSec + lookAheadSec + 0.1) break;
    if (n.endSec < currentSec - 0.12) continue;

    const geom = MIDI_GEOM.get(n.midi);
    if (!geom) continue;

    const yBottom = hitLineY - ((n.startSec - currentSec) / lookAheadSec) * stageH;
    const yTop = hitLineY - ((n.endSec - currentSec) / lookAheadSec) * stageH;
    const clampedTop = Math.max(stageTop - 12, yTop);
    const clampedBottom = Math.min(hitLineY, yBottom);
    const barH = Math.max(6, clampedBottom - clampedTop);

    const inset = geom.isBlack ? 1 : 2;
    const x = padX + geom.xNorm * keyAreaW + inset;
    const w = Math.max(5, geom.wNorm * keyAreaW - inset * 2);

    const isActive = currentSec >= n.startSec && currentSec <= n.endSec;
    const baseColor = n.isRightHand ? '#F59E0B' : '#38BDF8';
    const highlightColor = n.isRightHand ? '#FDE68A' : '#BAE6FD';

    if (isActive) {
      activeKeyColors.set(n.midi, baseColor);
    }

    if (clampedBottom > stageTop && clampedTop < hitLineY) {
      const grad = ctx.createLinearGradient(x, clampedTop, x, clampedBottom);
      grad.addColorStop(0, isActive ? highlightColor : baseColor);
      grad.addColorStop(1, n.isRightHand ? '#C2410C' : '#0284C7');

      ctx.fillStyle = grad;
      drawRoundedRect(ctx, x, clampedTop, w, barH, 5);
      ctx.fill();

      ctx.strokeStyle = isActive ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = isActive ? 1.4 : 0.8;
      ctx.stroke();

      // Hit-line impact bloom
      if (isActive) {
        const glowGrad = ctx.createRadialGradient(
          x + w / 2,
          hitLineY,
          2,
          x + w / 2,
          hitLineY,
          26
        );
        glowGrad.addColorStop(
          0,
          n.isRightHand ? 'rgba(245, 158, 11, 0.72)' : 'rgba(56, 189, 248, 0.72)'
        );
        glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glowGrad;
        ctx.fillRect(x - 20, hitLineY - 26, w + 40, 26);
      }
    }
  }
  ctx.restore();

  // 5. Symmetric glowing hit-line
  const hitGlow = ctx.createLinearGradient(0, hitLineY - 10, 0, hitLineY + 6);
  hitGlow.addColorStop(0, 'rgba(251, 146, 60, 0)');
  hitGlow.addColorStop(0.55, 'rgba(251, 146, 60, 0.34)');
  hitGlow.addColorStop(1, 'rgba(251, 146, 60, 0)');
  ctx.fillStyle = hitGlow;
  ctx.fillRect(padX, hitLineY - 10, keyAreaW, 16);
  ctx.fillStyle = 'rgba(251, 146, 60, 0.72)';
  ctx.fillRect(padX, hitLineY - 1, keyAreaW, 2);

  // 6. 88-key realistic bottom keyboard
  ctx.fillStyle = '#0D1017';
  ctx.fillRect(0, hitLineY, width, keyboardH);

  const keyTop = hitLineY + 4;
  const whiteH = keyboardH - 12;
  const blackH = Math.round(whiteH * 0.62);

  // Draw white keys first
  for (const w of WHITE_KEY_SLOTS) {
    const geom = MIDI_GEOM.get(w.midi)!;
    const x = padX + geom.xNorm * keyAreaW;
    const kw = geom.wNorm * keyAreaW;
    const activeColor = activeKeyColors.get(w.midi);

    if (activeColor) {
      const grad = ctx.createLinearGradient(x, keyTop, x, keyTop + whiteH);
      grad.addColorStop(0, activeColor);
      grad.addColorStop(1, activeColor === '#F59E0B' ? '#FDE68A' : '#BAE6FD');
      ctx.fillStyle = grad;
    } else {
      const grad = ctx.createLinearGradient(x, keyTop, x, keyTop + whiteH);
      grad.addColorStop(0, '#ECE9E2');
      grad.addColorStop(0.15, '#FAF8F5');
      grad.addColorStop(1, '#E7E2D8');
      ctx.fillStyle = grad;
    }

    drawRoundedRect(ctx, x + 0.5, keyTop, kw - 1, whiteH, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Subtle C-octave labels
    if (w.midi % 12 === 0) {
      const octave = Math.floor(w.midi / 12) - 1;
      ctx.fillStyle = activeColor ? '#1C1917' : '#78716C';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`C${octave}`, x + kw / 2, keyTop + whiteH - 6);
    }
  }

  // Draw black keys on top
  for (const b of BLACK_KEY_SLOTS) {
    const geom = MIDI_GEOM.get(b.midi)!;
    const x = padX + geom.xNorm * keyAreaW;
    const kw = geom.wNorm * keyAreaW;
    const activeColor = activeKeyColors.get(b.midi);

    if (activeColor) {
      ctx.fillStyle = activeColor;
    } else {
      const grad = ctx.createLinearGradient(x, keyTop, x, keyTop + blackH);
      grad.addColorStop(0, '#27272A');
      grad.addColorStop(0.7, '#18181B');
      grad.addColorStop(1, '#09090B');
      ctx.fillStyle = grad;
    }
    drawRoundedRect(ctx, x, keyTop, kw, blackH, 2.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
}

async function resumeAudioContextSafely(
  ctx: AudioContext,
  timeoutMs = 1500,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }
  if (ctx.state !== 'suspended') return;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => {
      finish(() => reject(new DOMException('Export cancelled', 'AbortError')));
    };
    const timer = window.setTimeout(() => {
      finish(() => resolve());
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });
    ctx
      .resume()
      .then(() => finish(() => resolve()))
      .catch(() => finish(() => resolve()));
  });
}

/**
 * 1280×720 纯前端瀑布流音画同步视频导出（支持随时通过 AbortSignal 安全中止）
 */
export async function exportRecordingToVideoBlob(
  session: RecordingSession,
  options: VideoExportOptions
): Promise<{ blob: Blob; ext: 'webm' | 'mp4' }> {
  const { title, subtitle, signal, playbackContext, onProgress } = options;
  let tempAudioCtx: AudioContext | null = playbackContext ?? null;
  let bufferSource: AudioBufferSourceNode | null = null;
  let canvasStream: MediaStream | null = null;
  let combinedStream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let rafId: number | null = null;
  let fallbackTimer: number | null = null;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (bufferSource) {
      try {
        bufferSource.stop();
      } catch {
        // already stopped
      }
      try {
        bufferSource.disconnect();
      } catch {
        // ignore
      }
    }
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    if (combinedStream) {
      for (const track of combinedStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    if (canvasStream) {
      for (const track of canvasStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    if (tempAudioCtx && tempAudioCtx.state !== 'closed') {
      void tempAudioCtx.close().catch(() => {});
    }
  };

  try {
    const support = detectVideoExportSupport();
    if (!support.supported || !support.mimeType) {
      throw new Error('Video export is not supported in this browser');
    }

    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    // 1. Offline-render hi-fi stereo AudioBuffer first (reusing WAV exporter pipeline)
    onProgress?.('audio', 0);
    const audioBuffer = await renderRecordingToAudioBuffer(session, {
      sampleRate: 44100,
      signal,
      onProgress: (pct) => onProgress?.('audio', pct),
    });
    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    const visualNotes = buildVisualNotes(session);
    const totalSec = Math.max(1.2, audioBuffer.duration);
    const metaLine =
      subtitle ||
      (isFreeplayRecording(session)
        ? 'Studio Freeplay'
        : `${session.detectedBpm || session.targetBpm || 90} BPM · ${session.stars}★`);

    const width = 1280;
    const height = 720;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) {
      throw new Error('Unable to acquire 2D canvas context');
    }

    // Draw initial frame before starting MediaRecorder
    renderWaterfallFrame(ctx2d, {
      width,
      height,
      currentSec: 0,
      totalSec,
      notes: visualNotes,
      title,
      metaLine,
    });

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('AudioContext is not supported in this browser');
    }

    if (!tempAudioCtx || tempAudioCtx.state === 'closed') {
      tempAudioCtx = new AudioCtx();
    }
    await resumeAudioContextSafely(tempAudioCtx, 1500, signal);

    const streamDest = tempAudioCtx.createMediaStreamDestination();
    bufferSource = tempAudioCtx.createBufferSource();
    bufferSource.buffer = audioBuffer;
    // Route strictly to MediaStreamAudioDestinationNode (silent export, never disturbs speakers)
    bufferSource.connect(streamDest);

    canvasStream = canvas.captureStream(30);
    combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...streamDest.stream.getAudioTracks(),
    ]);

    try {
      recorder = new MediaRecorder(combinedStream, {
        mimeType: support.mimeType,
        videoBitsPerSecond: 3_500_000,
        audioBitsPerSecond: 192_000,
      });
    } catch {
      recorder = new MediaRecorder(combinedStream, { mimeType: support.mimeType });
    }

    const activeCtx = tempAudioCtx;
    const activeRecorder = recorder;
    const activeSource = bufferSource;
    const chunks: Blob[] = [];

    return await new Promise<{ blob: Blob; ext: 'webm' | 'mp4' }>((resolve, reject) => {
      let settled = false;

      const finishError = (err: unknown) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', handleAbort);
        cleanup();
        reject(err);
      };

      const handleAbort = () => {
        finishError(new DOMException('Export cancelled', 'AbortError'));
      };

      if (signal) {
        if (signal.aborted) {
          handleAbort();
          return;
        }
        signal.addEventListener('abort', handleAbort, { once: true });
      }

      activeRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      activeRecorder.onerror = () => {
        finishError(new Error('MediaRecorder encountered an encoding error'));
      };

      activeRecorder.onstop = () => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', handleAbort);
        cleanup();
        const blob = new Blob(chunks, { type: support.mimeType || 'video/webm' });
        onProgress?.('recording', 100);
        resolve({ blob, ext: support.ext });
      };

      onProgress?.('recording', 0);
      activeRecorder.start(250);
      const startAudioTime = activeCtx.currentTime;
      const startWallMs = performance.now();
      activeSource.start(startAudioTime);

      const stopRecordingGracefully = () => {
        if (settled) return;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (activeRecorder.state !== 'inactive') {
          try {
            activeRecorder.stop();
          } catch (err) {
            finishError(err);
          }
        }
      };

      const drawTick = () => {
        if (settled) return;
        const wallElapsed = (performance.now() - startWallMs) / 1000;
        const audioElapsed = Math.max(0, activeCtx.currentTime - startAudioTime);
        const currentSec = audioElapsed > 0.01 ? audioElapsed : wallElapsed;

        renderWaterfallFrame(ctx2d, {
          width,
          height,
          currentSec: Math.min(totalSec, currentSec),
          totalSec,
          notes: visualNotes,
          title,
          metaLine,
        });

        const pct = Math.min(99, Math.round((currentSec / totalSec) * 100));
        onProgress?.('recording', pct);

        if (currentSec >= totalSec) {
          stopRecordingGracefully();
          return;
        }
        rafId = requestAnimationFrame(drawTick);
      };

      rafId = requestAnimationFrame(drawTick);

      // Safety timer in case background tab throttles requestAnimationFrame
      fallbackTimer = window.setTimeout(() => {
        stopRecordingGracefully();
      }, Math.ceil(totalSec * 1000) + 1500);
    });
  } finally {
    cleanup();
  }
}

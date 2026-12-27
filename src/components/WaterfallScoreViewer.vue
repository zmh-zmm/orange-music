<script setup lang="ts">
import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import {
  computeOctaveGuideLines,
  computePianoKeySlots,
  getPianoRangeBounds,
  mapRatioToViewportX,
  mapSpanToViewportWidth,
  type PianoRangeMode,
} from '../engine/score/piano-geometry';
import type { NoteJudgment, ParsedScore, ScoreNote } from '../engine/types';
import type { ScoreNotationMode } from '../stores/ui';
import { useMessages } from '../i18n';
import StaffRunnerLoader from './ui/StaffRunnerLoader.vue';

interface Props {
  score: ParsedScore | null;
  currentBeat: number;
  currentMeasureNumber: number;
  noteJudgments: Record<string, NoteJudgment>;
  judgmentVersion?: number;
  judgmentResetSeq?: number;
  notationMode?: ScoreNotationMode;
  rangeMode?: PianoRangeMode;
  viewportStartRatio?: number;
  viewportEndRatio?: number;
  hideVirtualKeyboard?: boolean;
  showBlackKeyLabels?: boolean;
  transposeSemitones?: number;
  idleHintText?: string;
  correctCount?: number;
  wrongCount?: number;
  loopEnabled?: boolean;
  loopStartMeasure?: number;
  loopEndMeasure?: number;
  zoom?: number;
  isExpanded?: boolean;
  isRotated?: boolean;
  loading?: boolean;
  canSeek?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  judgmentVersion: 0,
  judgmentResetSeq: 0,
  notationMode: 'waterfall',
  rangeMode: '37',
  viewportStartRatio: 0,
  viewportEndRatio: 1,
  hideVirtualKeyboard: false,
  showBlackKeyLabels: false,
  transposeSemitones: 0,
  idleHintText: '',
  correctCount: 0,
  wrongCount: 0,
  loopEnabled: false,
  loopStartMeasure: 1,
  loopEndMeasure: 4,
  zoom: 1.0,
  isExpanded: false,
  isRotated: false,
  loading: false,
  canSeek: false,
});

const emit = defineEmits<{
  (e: 'seek-measure', measureNumber: number): void;
  (e: 'update:notationMode', mode: ScoreNotationMode): void;
}>();

const msg = useMessages();

const canvasWrapRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);

interface WaterfallNoteItem {
  id: string;
  midi: number;
  pitchName: string;
  beatStart: number;
  beatEnd: number;
  measureNumber: number;
  hand: 'left' | 'right';
}

// 非响应式绘制数据集，避免 Vue Proxy 影响 60fps 帧循环
const preparedNotes = shallowRef<WaterfallNoteItem[]>([]);
let maxNoteDurationBeats = 4;

let resizeObserver: ResizeObserver | null = null;
let rafId: number | null = null;
let visualBeat = 0;
let lastTargetBeat = 0;
let lastFrameTimeMs = 0;
let canvasCssWidth = 0;
let canvasCssHeight = 0;
let hitGlowAlpha = 0;
let lastGlowJudgmentVersion = 0;
let lastWrongCount = 0;
let lastGlowingColor: 'correct' | 'wrong' | 'pending' = 'correct';

const geometryCache = computed(() => ({
  slots: computePianoKeySlots(props.rangeMode),
  octaveLines: computeOctaveGuideLines(props.rangeMode),
  bounds: getPianoRangeBounds(props.rangeMode),
}));

/**
 * 若当前 37 键视图附近视野存在越界低/高音，在谱眉温和提示箭标
 */
const outOfRangeFlags = computed(() => {
  if (props.rangeMode === '88' || preparedNotes.value.length === 0) {
    return { low: false, high: false };
  }
  const { minMidi, maxMidi } = geometryCache.value.bounds;
  const winMinBeat = Math.max(0, props.currentBeat - 0.5);
  const winMaxBeat = props.currentBeat + 7;
  let low = false;
  let high = false;
  const list = preparedNotes.value;
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    if (n.beatStart > winMaxBeat) break;
    if (n.beatEnd < winMinBeat) continue;
    if (n.midi < minMidi) low = true;
    if (n.midi > maxMidi) high = true;
    if (low && high) break;
  }
  return { low, high };
});

function rebuildPreparedNotes(score: ParsedScore | null): void {
  if (!score) {
    preparedNotes.value = [];
    maxNoteDurationBeats = 4;
    return;
  }
  let maxDur = 1;
  const items: WaterfallNoteItem[] = score.notes.map((n: ScoreNote) => {
    const dur = Math.max(0.12, n.durationBeats);
    if (dur > maxDur) maxDur = dur;
    return {
      id: n.id,
      midi: n.midi,
      pitchName: n.pitchName,
      beatStart: n.beatStart,
      beatEnd: n.beatStart + dur,
      measureNumber: n.measureNumber,
      hand: n.hand,
    };
  });
  items.sort((a, b) => a.beatStart - b.beatStart);
  preparedNotes.value = items;
  maxNoteDurationBeats = Math.min(32, maxDur + 0.5);
}

function lowerBoundNoteIndex(items: readonly WaterfallNoteItem[], targetBeat: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid].beatStart < targetBeat) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawWaterfallFrame(nowMs: number): boolean {
  const canvas = canvasRef.value;
  if (!canvas || canvasCssWidth <= 0 || canvasCssHeight <= 0) {
    return false;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.round(canvasCssWidth * dpr);
  const targetH = Math.round(canvasCssHeight * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const dtSec = lastFrameTimeMs > 0 ? Math.min(0.08, (nowMs - lastFrameTimeMs) / 1000) : 0.016;
  lastFrameTimeMs = nowMs;

  const reduced = prefersReducedMotion();
  const targetBeat = props.currentBeat;

  if (Math.abs(targetBeat - lastTargetBeat) > 1.75 || reduced) {
    visualBeat = targetBeat;
  } else {
    const diff = targetBeat - visualBeat;
    if (Math.abs(diff) < 0.002) {
      visualBeat = targetBeat;
    } else {
      visualBeat += diff * Math.min(1, dtSec * 16);
    }
  }
  lastTargetBeat = targetBeat;

  if (hitGlowAlpha > 0) {
    hitGlowAlpha = reduced ? 0 : Math.max(0, hitGlowAlpha - dtSec * 3.4);
  }

  const W = canvasCssWidth;
  const H = canvasCssHeight;
  const showMiniStrip = props.hideVirtualKeyboard;
  const miniStripH = showMiniStrip ? Math.max(20, Math.min(28, Math.round(H * 0.1))) : 6;
  const hitY = Math.max(24, H - miniStripH);

  const zoomClamped = Math.max(0.8, Math.min(1.4, props.zoom));
  const lookaheadBeats = Math.max(4.5, Math.min(9.5, (7.2 * (H / 320)) / Math.sqrt(zoomClamped)));
  const pxPerBeat = hitY / lookaheadBeats;

  ctx.save();
  ctx.scale(dpr, dpr);

  // 1. 统一深邃暗色演出底板（无论亮/暗主题均保持高对比演出观感）
  ctx.fillStyle = '#13161F';
  ctx.fillRect(0, 0, W, H);

  const { slots, octaveLines, bounds } = geometryCache.value;
  const viewStart = props.hideVirtualKeyboard ? 0 : Math.max(0, Math.min(0.95, props.viewportStartRatio));
  const viewEnd = props.hideVirtualKeyboard
    ? 1
    : Math.max(viewStart + 0.05, Math.min(1, props.viewportEndRatio));

  // 2. 黑键微妙暗泳道 & C 音八度垂直分隔线（1:1 跟随下方琴键可视窗口）
  for (const slot of slots.values()) {
    if (slot.isBlack) {
      const sx = mapRatioToViewportX(slot.leftRatio, viewStart, viewEnd, W);
      const sw = mapSpanToViewportWidth(slot.widthRatio, viewStart, viewEnd, W);
      if (sx + sw < 0 || sx > W) continue;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.fillRect(sx, 0, sw, hitY);
    }
  }

  ctx.lineWidth = 1;
  ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'top';
  for (const oct of octaveLines) {
    const rawX = mapRatioToViewportX(oct.leftRatio, viewStart, viewEnd, W);
    if (rawX < -24 || rawX > W + 12) continue;
    const x = Math.round(rawX) + 0.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, hitY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(226, 232, 240, 0.58)';
    ctx.fillText(oct.label, x + 4, 6);
  }

  // 3. 小节水平分隔线与 M1/M2... 标号
  const score = props.score;
  if (score && score.measures.length > 0) {
    const minBeat = visualBeat - 0.5;
    const maxBeat = visualBeat + lookaheadBeats + 0.5;
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'bottom';

    for (let mIdx = 0; mIdx < score.measures.length; mIdx++) {
      const m = score.measures[mIdx];
      if (m.startBeat > maxBeat) break;
      if (m.endBeat < minBeat) continue;

      const y = hitY - (m.startBeat - visualBeat) * pxPerBeat;
      if (y >= 0 && y <= hitY) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(W, Math.round(y) + 0.5);
        ctx.stroke();

        ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
        if (y < hitY - 12) {
          ctx.fillText(`M${m.measureNumber}`, 6, y - 3);
        }
      }

      // 拍线（清晰辅助节奏网格）
      for (let b = 1; b < m.beats; b++) {
        const beatPos = m.startBeat + b * (4 / m.beatType);
        if (beatPos < minBeat || beatPos > maxBeat) continue;
        const by = hitY - (beatPos - visualBeat) * pxPerBeat;
        if (by >= 0 && by <= hitY) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
          ctx.beginPath();
          ctx.moveTo(0, Math.round(by) + 0.5);
          ctx.lineTo(W, Math.round(by) + 0.5);
          ctx.stroke();
        }
      }
    }
  }

  // 4. 视口二分裁剪并绘制下落音符条
  const items = preparedNotes.value;
  if (items.length > 0) {
    const winStartBeat = visualBeat - 0.75;
    const winEndBeat = visualBeat + lookaheadBeats + 0.5;
    const searchFromBeat = Math.max(0, winStartBeat - maxNoteDurationBeats);
    const startIdx = lowerBoundNoteIndex(items, searchFromBeat);

    const judgments = props.noteJudgments;
    const loopActive = props.loopEnabled;
    const loopStart = props.loopStartMeasure;
    const loopEnd = props.loopEndMeasure;

    for (let i = startIdx; i < items.length; i++) {
      const n = items[i];
      if (n.beatStart > winEndBeat) break;
      if (n.beatEnd < winStartBeat) continue;

      const bottomY = hitY - (n.beatStart - visualBeat) * pxPerBeat;
      const rawTopY = hitY - (n.beatEnd - visualBeat) * pxPerBeat;
      const barH = Math.max(9, bottomY - rawTopY - 2);
      const barY = bottomY - barH;

      if (barY > hitY + 4 || bottomY < -4) continue;

      const outOfLoop = loopActive && (n.measureNumber < loopStart || n.measureNumber > loopEnd);
      const state = judgments[n.id] ?? 'pending';

      // 超界音符（< minMidi 或 > maxMidi）不再堆叠在 C3/C6 实体键槽，而是在左/右画布边缘绘制纤细提示边带
      if (n.midi < bounds.minMidi || n.midi > bounds.maxMidi) {
        const isLow = n.midi < bounds.minMidi;
        const label = isLow ? `◂ ${n.pitchName}` : `${n.pitchName} ▸`;
        const stripW = barH >= 13 ? 34 : 10;
        const stripX = isLow ? 3 : Math.max(3, W - stripW - 3);
        const edgeFill =
          state === 'correct'
            ? 'rgba(74, 222, 128, 0.85)'
            : state === 'wrong'
              ? 'rgba(248, 113, 113, 0.85)'
              : state === 'missed'
                ? 'rgba(87, 83, 78, 0.65)'
                : n.hand === 'right'
                  ? 'rgba(245, 158, 11, 0.82)'
                  : 'rgba(56, 189, 248, 0.82)';

        ctx.save();
        ctx.globalAlpha = outOfLoop ? 0.25 : 0.88;
        drawRoundRect(ctx, stripX, barY, stripW, barH, Math.min(4, barH * 0.35));
        ctx.fillStyle = edgeFill;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.stroke();

        if (barH >= 13) {
          ctx.font = '700 9px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(label, stripX + stripW / 2, barY + barH / 2, stripW - 4);
        }
        ctx.restore();
        continue;
      }

      const slot = slots.get(n.midi);
      if (!slot) continue;

      const padX = slot.isBlack ? 0.5 : 1.0;
      const rawX = mapRatioToViewportX(slot.leftRatio, viewStart, viewEnd, W);
      const rawW = mapSpanToViewportWidth(slot.widthRatio, viewStart, viewEnd, W);
      const barX = rawX + padX;
      const barW = Math.max(4, rawW - padX * 2);
      if (barX + barW < 0 || barX > W) continue;

      ctx.save();
      if (outOfLoop) {
        ctx.globalAlpha = 0.25;
      }

      let topColor: string;
      let bottomColor: string;
      let strokeColor: string;

      if (state === 'correct') {
        topColor = '#4ADE80';
        bottomColor = '#16A34A';
        strokeColor = 'rgba(220, 252, 231, 0.6)';
      } else if (state === 'wrong') {
        topColor = '#F87171';
        bottomColor = '#DC2626';
        strokeColor = 'rgba(254, 226, 226, 0.6)';
      } else if (state === 'missed') {
        topColor = '#57534E';
        bottomColor = '#44403C';
        strokeColor = 'rgba(255, 255, 255, 0.18)';
      } else if (n.hand === 'right') {
        if (slot.isBlack) {
          topColor = '#FB923C';
          bottomColor = '#C2410C';
        } else {
          topColor = '#F59E0B';
          bottomColor = '#EA580C';
        }
        strokeColor = 'rgba(254, 243, 199, 0.48)';
      } else {
        if (slot.isBlack) {
          topColor = '#7DD3FC';
          bottomColor = '#0369A1';
        } else {
          topColor = '#38BDF8';
          bottomColor = '#0284C7';
        }
        strokeColor = 'rgba(224, 242, 254, 0.45)';
      }

      const grad = ctx.createLinearGradient(0, barY, 0, barY + barH);
      grad.addColorStop(0, topColor);
      grad.addColorStop(1, bottomColor);

      const radius = Math.min(5, barW * 0.32, barH * 0.4);
      drawRoundRect(ctx, barX, barY, barW, barH, radius);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.lineWidth = 1;
      ctx.strokeStyle = strokeColor;
      ctx.stroke();

      // 宽音符条底端轻印极细音名，辅助识音
      if (barW >= 20 && barH >= 15) {
        ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.fillText(n.pitchName, barX + barW / 2, barY + barH - 2, barW - 3);
      }

      // 若音符底端抵达判定线，轻落微光
      if (!reduced && state === 'pending' && Math.abs(bottomY - hitY) <= 5) {
        const glowCol =
          n.hand === 'right' ? 'rgba(234, 88, 12, 0.36)' : 'rgba(59, 107, 145, 0.34)';
        ctx.fillStyle = glowCol;
        ctx.fillRect(barX - 1, hitY - 4, barW + 2, 6);
      }

      ctx.restore();
    }
  }

  // 5. 落键判定线（Hit Line）与双侧柔光光晕
  const baseLineGlow = ctx.createLinearGradient(0, hitY - 10, 0, hitY + 6);
  baseLineGlow.addColorStop(0, 'rgba(245, 158, 11, 0)');
  baseLineGlow.addColorStop(0.62, 'rgba(245, 158, 11, 0.22)');
  baseLineGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = baseLineGlow;
  ctx.fillRect(0, hitY - 10, W, 16);

  if (hitGlowAlpha > 0.01 && !reduced) {
    const glowGrad = ctx.createLinearGradient(0, hitY - 14, 0, hitY + 6);
    const glowRgba =
      lastGlowingColor === 'wrong'
        ? `rgba(248, 113, 113, ${0.42 * hitGlowAlpha})`
        : lastGlowingColor === 'correct'
          ? `rgba(74, 222, 128, ${0.42 * hitGlowAlpha})`
          : `rgba(245, 158, 11, ${0.38 * hitGlowAlpha})`;
    glowGrad.addColorStop(0, 'rgba(0,0,0,0)');
    glowGrad.addColorStop(0.7, glowRgba);
    glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, hitY - 14, W, 20);
  }

  ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, hitY);
  ctx.lineTo(W, hitY);
  ctx.stroke();

  // 6. 底部极细虚拟键位参考条（隐藏虚拟键盘时显示，一眼看清落键槽位）
  if (showMiniStrip) {
    const stripY = hitY + 1;
    const stripH = H - stripY;
    ctx.fillStyle = '#181C27';
    ctx.fillRect(0, stripY, W, stripH);

    // 先画白键分隔
    for (const slot of slots.values()) {
      if (!slot.isBlack) {
        const x = slot.leftRatio * W;
        const w = slot.widthRatio * W;
        ctx.fillStyle = '#272D3D';
        ctx.fillRect(x + 0.5, stripY, Math.max(1, w - 1), stripH);
      }
    }
    // 再画黑键
    for (const slot of slots.values()) {
      if (slot.isBlack) {
        const x = slot.leftRatio * W;
        const w = slot.widthRatio * W;
        ctx.fillStyle = '#0B0D13';
        ctx.fillRect(x, stripY, Math.max(2, w), stripH * 0.68);
        if (props.showBlackKeyLabels && w >= 10) {
          ctx.font = '600 7px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.fillText(slot.label.replace(/\d+$/, ''), x + w / 2, stripY + stripH * 0.64);
        }
      }
    }
  } else {
    // 保留一条极薄琴键对齐刻度条
    ctx.fillStyle = '#0D1017';
    ctx.fillRect(0, hitY + 1, W, H - hitY - 1);
  }

  ctx.restore();

  const needsMoreFrames =
    !reduced && (Math.abs(targetBeat - visualBeat) >= 0.002 || hitGlowAlpha > 0.01);
  return needsMoreFrames;
}

function scheduleRender(): void {
  if (rafId !== null || typeof requestAnimationFrame === 'undefined') return;
  rafId = requestAnimationFrame((ts) => {
    rafId = null;
    const more = drawWaterfallFrame(ts);
    if (more) {
      scheduleRender();
    }
  });
}

function syncCanvasMeasureSize(): void {
  const wrap = canvasWrapRef.value;
  if (!wrap) return;
  canvasCssWidth = Math.max(0, Math.round(wrap.clientWidth));
  canvasCssHeight = Math.max(0, Math.round(wrap.clientHeight));
  scheduleRender();
}

watch(
  () => props.score,
  (s) => {
    rebuildPreparedNotes(s);
    visualBeat = props.currentBeat;
    lastTargetBeat = props.currentBeat;
    scheduleRender();
  },
  { immediate: true }
);

watch(
  () => props.currentBeat,
  () => {
    scheduleRender();
  }
);

watch(
  () => props.judgmentVersion,
  (ver) => {
    if (ver > lastGlowJudgmentVersion) {
      hitGlowAlpha = 1;
      lastGlowingColor = props.wrongCount > lastWrongCount ? 'wrong' : 'correct';
      lastWrongCount = props.wrongCount;
      lastGlowJudgmentVersion = ver;
    } else if (ver < lastGlowJudgmentVersion) {
      lastGlowJudgmentVersion = ver;
      lastWrongCount = props.wrongCount;
      hitGlowAlpha = 0;
    }
    scheduleRender();
  }
);

watch(
  () => props.judgmentResetSeq,
  () => {
    lastGlowJudgmentVersion = props.judgmentVersion ?? 0;
    lastWrongCount = props.wrongCount;
    hitGlowAlpha = 0;
    scheduleRender();
  }
);

watch(
  [
    () => props.rangeMode,
    () => props.viewportStartRatio,
    () => props.viewportEndRatio,
    () => props.hideVirtualKeyboard,
    () => props.showBlackKeyLabels,
    () => props.loopEnabled,
    () => props.loopStartMeasure,
    () => props.loopEndMeasure,
    () => props.zoom,
    () => props.isExpanded,
  ],
  () => {
    scheduleRender();
  }
);

onMounted(() => {
  syncCanvasMeasureSize();
  if (typeof ResizeObserver !== 'undefined' && canvasWrapRef.value) {
    resizeObserver = new ResizeObserver(() => {
      syncCanvasMeasureSize();
    });
    resizeObserver.observe(canvasWrapRef.value);
  }
});

onActivated(() => {
  syncCanvasMeasureSize();
});

onDeactivated(() => {
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
});

onBeforeUnmount(() => {
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  resizeObserver?.disconnect();
  resizeObserver = null;
});

function scrollPage(direction: 'next' | 'prev'): void {
  if (!props.score || !props.canSeek) return;
  const target =
    direction === 'next'
      ? Math.min(props.score.totalMeasures, props.currentMeasureNumber + 4)
      : Math.max(1, props.currentMeasureNumber - 4);
  emit('seek-measure', target);
}

defineExpose({ scrollPage });
</script>

<template>
  <div
    data-testid="waterfall-score-viewer"
    class="relative flex-1 min-h-0 flex flex-col overflow-hidden transition-colors"
    :class="isExpanded ? 'rounded-[16px]' : 'rounded-[20px]'"
    :style="{
      backgroundColor: '#13161F',
      boxShadow: 'var(--shadow-card)',
      border: '1px solid rgba(255, 255, 255, 0.1)',
      color: '#E7E5E4',
    }"
  >
    <!-- 顶部极简暗色舞台谱眉栏（平板/桌面随根字号紧凑释放画布视野） -->
    <div
      class="flex items-center justify-between gap-1.5 border-b text-[12px] md:text-[0.8125rem] select-none shrink-0 flex-nowrap min-h-[42px] md:min-h-[2.35rem] px-2.5 py-1 md:py-0.5 lg:px-3.5"
      :style="{
        backgroundColor: '#171B26',
        borderColor: 'rgba(255, 255, 255, 0.09)',
      }"
    >
      <div class="flex items-center flex-nowrap gap-1 lg:gap-1.5 min-w-0 overflow-hidden">
        <span
          v-if="score"
          class="hidden lg:inline-flex px-2.5 py-1 rounded-md font-medium tabular-nums shrink-0 bg-white/10 text-stone-200"
        >
          {{ score.timeSignature.beats }}/{{ score.timeSignature.beatType }}
        </span>
        <span
          v-if="score"
          class="px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md font-semibold tabular-nums shrink-0 whitespace-nowrap bg-white/10 text-stone-100"
        >
          {{ msg.practice.scoreMeasurePrefix }}{{ currentMeasureNumber }}{{ msg.practice.scoreMeasureSep }}{{ score.totalMeasures }}{{ msg.practice.scoreMeasureSuffix }}
        </span>
        <span
          v-if="loopEnabled"
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-orange-500/20 text-orange-200 font-semibold tabular-nums shrink-0"
        >
          M{{ loopStartMeasure }}-{{ loopEndMeasure }}
        </span>
        <span
          v-if="transposeSemitones !== 0"
          data-testid="score-transpose-badge"
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-orange-500/20 text-orange-200 font-bold tabular-nums shrink-0"
        >
          {{ msg.practice.transposeBadgePrefix }} {{ transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones }}
        </span>
        <span
          v-if="idleHintText"
          data-testid="score-idle-hint-pill"
          class="px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-[#C2410C] text-white font-bold tabular-nums shrink-0 shadow-xs"
        >
          {{ idleHintText }}
        </span>
        <span
          v-if="outOfRangeFlags.low"
          class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[12px] lg:text-[13px] font-semibold bg-orange-500/20 text-orange-200 shrink-0"
        >
          <ChevronLeft class="w-3 h-3" />
          {{ msg.practice.waterfallOutOfRangeLow }}
        </span>
        <span
          v-if="outOfRangeFlags.high"
          class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[12px] lg:text-[13px] font-semibold bg-orange-500/20 text-orange-200 shrink-0"
        >
          {{ msg.practice.waterfallOutOfRangeHigh }}
          <ChevronRight class="w-3 h-3" />
        </span>
      </div>

      <div class="flex items-center gap-1 lg:gap-1.5 shrink-0 tabular-nums font-semibold">
        <!-- 五线谱 / 双手简谱 / 瀑布流 三态无缝切换胶囊 -->
        <div
          class="inline-flex flex-nowrap items-center rounded-md p-0.5 mr-0.5 shrink-0 bg-white/10"
          role="group"
          :aria-label="msg.practice.notationLabel"
        >
          <button
            type="button"
            data-testid="notation-pill-staff"
            class="min-h-[34px] px-2.5 py-1 lg:min-h-[32px] lg:px-2.5 lg:py-1 rounded text-[12px] lg:text-[13px] font-semibold whitespace-nowrap inline-flex items-center justify-center transition-colors"
            :style="
              notationMode === 'staff'
                ? { backgroundColor: '#1C1917', color: '#FAF6EE' }
                : { color: '#D6D3D1' }
            "
            @click="emit('update:notationMode', 'staff')"
          >
            {{ msg.practice.notationStaffShort }}
          </button>
          <button
            type="button"
            data-testid="notation-pill-jianpu"
            class="min-h-[34px] px-2.5 py-1 lg:min-h-[32px] lg:px-2.5 lg:py-1 rounded text-[12px] lg:text-[13px] font-semibold whitespace-nowrap inline-flex items-center justify-center transition-colors"
            :style="
              notationMode === 'jianpu'
                ? { backgroundColor: '#C2410C', color: '#FFFFFF' }
                : { color: '#D6D3D1' }
            "
            @click="emit('update:notationMode', 'jianpu')"
          >
            {{ msg.practice.notationJianpuShort }}
          </button>
          <button
            type="button"
            data-testid="notation-pill-waterfall"
            class="min-h-[34px] px-2.5 py-1 lg:min-h-[32px] lg:px-2.5 lg:py-1 rounded text-[12px] lg:text-[13px] font-semibold whitespace-nowrap inline-flex items-center justify-center transition-colors"
            :style="
              notationMode === 'waterfall'
                ? { backgroundColor: '#C2410C', color: '#FFFFFF' }
                : { color: '#D6D3D1' }
            "
            @click="emit('update:notationMode', 'waterfall')"
          >
            {{ msg.practice.notationWaterfallShort }}
          </button>
        </div>

        <span
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md transition-colors whitespace-nowrap"
          :class="
            correctCount > 0
              ? 'inline-flex bg-emerald-500/20 text-emerald-300'
              : 'hidden lg:inline-flex bg-white/10 text-stone-300'
          "
        >
          {{ msg.practice.scoreHits }} {{ correctCount }}
        </span>
        <span
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md transition-colors whitespace-nowrap"
          :class="
            wrongCount > 0
              ? 'inline-flex bg-rose-500/20 text-rose-300'
              : 'hidden lg:inline-flex bg-white/10 text-stone-300'
          "
        >
          {{ msg.practice.scoreErrors }} {{ wrongCount }}
        </span>
      </div>
    </div>

    <!-- 60fps Canvas 瀑布流承载区（虚拟键盘可见时与琴键内槽保持 1:1 水平对齐） -->
    <div
      class="relative flex-1 min-h-0 w-full overflow-hidden flex flex-col"
      :class="
        hideVirtualKeyboard
          ? ''
          : isExpanded
            ? 'px-[9px] sm:px-[11px]'
            : 'px-[13px]'
      "
    >
      <div
        ref="canvasWrapRef"
        class="relative flex-1 min-h-0 w-full overflow-hidden"
      >
        <div
          v-if="loading"
          class="absolute inset-0 z-10 flex items-center justify-center bg-[#13161F]/88"
          style="
            --runner-ink: #f4f4f5;
            --runner-head-fill: #13161f;
            --runner-staff: rgba(244, 244, 245, 0.24);
            --runner-accent: #fb923c;
            --runner-track: rgba(255, 255, 255, 0.14);
          "
        >
          <StaffRunnerLoader size="sm" :label="msg.practice.scoreLoadingLabel" />
        </div>
        <canvas
          ref="canvasRef"
          data-testid="waterfall-canvas"
          class="block w-full h-full"
        />
      </div>
    </div>

    <!-- 长曲底部小节快速跳转滑条（>=16 小节显示，统一暗色演出底栏） -->
    <div
      v-if="canSeek && score && score.totalMeasures >= 16"
      class="shrink-0 px-3 py-1 md:py-1 border-t flex items-center gap-2 text-[12px] md:text-[0.8125rem] select-none"
      :style="{
        backgroundColor: '#171B26',
        borderColor: 'rgba(255, 255, 255, 0.09)',
      }"
    >
      <span class="font-semibold tabular-nums shrink-0 text-stone-300">
        M{{ currentMeasureNumber }}/{{ score.totalMeasures }}
      </span>
      <input
        type="range"
        min="1"
        :max="score.totalMeasures"
        step="1"
        :value="currentMeasureNumber"
        :aria-label="msg.practice.measureSeekAria"
        class="flex-1 studio-slider"
        :style="{
          background: `linear-gradient(90deg, #C2410C ${Math.round(((currentMeasureNumber - 1) / Math.max(1, score.totalMeasures - 1)) * 100)}%, rgba(255, 255, 255, 0.16) ${Math.round(((currentMeasureNumber - 1) / Math.max(1, score.totalMeasures - 1)) * 100)}%)`,
        }"
        @input="emit('seek-measure', Number(($event.target as HTMLInputElement).value))"
      />
    </div>
  </div>
</template>

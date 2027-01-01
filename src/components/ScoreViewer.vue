<script setup lang="ts">
import {
  computed,
  ref,
  watch,
  onMounted,
  onBeforeUnmount,
  nextTick,
} from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import {
  OpenSheetMusicDisplay,
  TransposeCalculator,
  type GraphicalNote,
  type KeyInstruction,
  type MusicSystem,
} from 'opensheetmusicdisplay';
import {
  computeScoreRenderWindow,
  computeStaffZoom,
  computeTwoSystemFitZoom,
} from '../engine/score/score-window';
import { sliceMusicXmlToMeasureRange } from '../engine/score/musicxml-window-slicer';
import { transposeKeyFifths } from '../engine/score/transpose';
import type { JianpuKeyMode } from '../engine/score/jianpu-converter';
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
  getJudgmentChangesSince?: (sinceVersion: number) => Array<{ noteId: string; judgment: NoteJudgment }>;
  notationMode?: ScoreNotationMode;
  jianpuKeyMode?: JianpuKeyMode;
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
  notationMode: 'staff',
  jianpuKeyMode: 'fixed',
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

const scrollContainerRef = ref<HTMLElement | null>(null);
const osmdHostRef = ref<HTMLElement | null>(null);
const rendering = ref(false);
const renderError = ref<string | null>(null);
const hasMoreBelow = ref(false);
const hasMoreRight = ref(false);
const centerRegularVertically = ref(false);
const msg = useMessages();

const renderWindow = computed(() =>
  computeScoreRenderWindow({
    totalMeasures: props.score?.totalMeasures ?? 1,
    currentMeasure: props.currentMeasureNumber,
    isExpandedSingleLine: Boolean(props.isExpanded),
    loopEnabled: props.loopEnabled,
    loopStartMeasure: props.loopStartMeasure,
    loopEndMeasure: props.loopEndMeasure,
  })
);

// OSMD 实例与索引表保持非响应式，严守性能约束
let osmd: OpenSheetMusicDisplay | null = null;
let loadedXmlKey = '';
let renderedSingleLine: boolean | null = null;
let renderedWindowKey = '';
let renderedTranspose = 0;
let renderedWindowBeatOffset = 0;
let renderedFromMeasure = 1;
let renderedToMeasure = Number.MAX_SAFE_INTEGER;
let beatCursorEntries: Array<{ beat: number; stepIndex: number }> = [];
let noteIdToGNote = new Map<string, GraphicalNote>();
let gNoteToNoteId = new Map<GraphicalNote, string>();
let noteMetaById = new Map<string, ScoreNote>();
let appliedColorMap = new Map<string, NoteJudgment>();
let lastAppliedJudgmentVersion = 0;
let lastAppliedResetSeq = -1;
let currentCursorStep = 0;
let resizeObserver: ResizeObserver | null = null;
let resizeTimer: number | null = null;
let scrollRafId: number | null = null;
let scrollTrailingTimer: number | null = null;
let lastAutoScrollMs = 0;
let lastContainerWidth = 0;
let lastContainerHeight = 0;
let renderSeq = 0;
let pendingResize = false;

// 手指滑谱拖拽与 1.8 秒自动跟随缓停控制
let userTouching = false;
let mouseDragging = false;
let manualPauseUntil = 0;
let resumeFollowTimer: number | null = null;
let lastDragClientX = 0;
let lastDragClientY = 0;
let lastDragTime = 0;
let dragVelocity = 0;
let momentumRafId: number | null = null;

class AlignedTransposeCalculator extends TransposeCalculator {
  override transposeKey(keyInstruction: KeyInstruction, transpose: number): void {
    super.transposeKey(keyInstruction, transpose);
    if (keyInstruction && typeof keyInstruction.keyTypeOriginal === 'number') {
      const aligned = transposeKeyFifths(keyInstruction.keyTypeOriginal, transpose);
      if (keyInstruction.Key !== aligned) {
        keyInstruction.Key = aligned;
      }
    }
  }
}

const JUDGMENT_COLOR: Record<NoteJudgment, string> = {
  pending: '#1C1917',
  correct: '#15803D',
  wrong: '#DC2626',
  missed: '#94A3B8',
};

type VexFlowLikeGraphicalNote = GraphicalNote & {
  vfnote?: [unknown, number];
  vfnoteIndex?: number;
  getNoteheadSVGs?: () => Element[];
  getStemSVG?: () => Element | undefined;
  getFlagSVG?: () => Element | undefined;
  getModifierSVGs?: () => Element[];
  getSVGGElement?: () => Element | undefined;
};

function paintSvgShapeElement(node: Element, colorHex: string, strokePreferred = false): void {
  const tag = node.tagName?.toLowerCase?.() ?? '';
  const isShape =
    tag === 'path' ||
    tag === 'ellipse' ||
    tag === 'rect' ||
    tag === 'circle' ||
    tag === 'polygon' ||
    tag === 'line' ||
    tag === 'use';

  if (isShape) {
    const curFill = node.getAttribute('fill');
    const curStroke = node.getAttribute('stroke');
    const fillIsNone = curFill === 'none';
    const strokeIsNone = curStroke === 'none';
    const svgStyle = (node as SVGElement).style;

    if (strokePreferred || fillIsNone) {
      node.setAttribute('stroke', colorHex);
      if (svgStyle) svgStyle.stroke = colorHex;
      if (!fillIsNone && curFill) {
        node.setAttribute('fill', colorHex);
        if (svgStyle) svgStyle.fill = colorHex;
      }
    } else {
      node.setAttribute('fill', colorHex);
      if (svgStyle) svgStyle.fill = colorHex;
      if (!strokeIsNone && curStroke) {
        node.setAttribute('stroke', colorHex);
        if (svgStyle) svgStyle.stroke = colorHex;
      }
    }
    return;
  }

  const children = node.children;
  if (!children || children.length === 0) return;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const childTag = child.tagName?.toLowerCase?.() ?? '';
    if (
      childTag === 'g' &&
      child.classList &&
      !child.classList.contains('vf-notehead') &&
      !child.classList.contains('vf-modifiers') &&
      !child.classList.contains('vf-ornament') &&
      !child.classList.contains('vf-flag') &&
      !child.classList.contains('vf-stem')
    ) {
      continue;
    }
    paintSvgShapeElement(child, colorHex, strokePreferred);
  }
}

/**
 * 双保险音符 SVG 实时着色（兼容 OSMD 3.0 单音与多音和弦，安全适配浏览器与 jsdom）
 * - 单音：先调用 OSMD setColor，再直涂 live SVG 符头/符干/符尾/变音修饰
 * - 多音和弦：仅直涂当前音符自身符头，绝不误染同一和弦内其他尚未弹奏的符头；
 *   仅当和弦内全部音符状态一致时再同步着色共用符干与符尾，否则保持共用符干中立色。
 */
function paintGraphicalNoteSvg(
  gNote: GraphicalNote,
  colorHex: string,
  targetState: NoteJudgment
): void {
  const vfNote = gNote as VexFlowLikeGraphicalNote;
  let noteheadSVGs: Element[] = [];
  try {
    if (typeof vfNote.getNoteheadSVGs === 'function') {
      noteheadSVGs = Array.from(vfNote.getNoteheadSVGs() ?? []).filter(Boolean);
    }
  } catch {
    noteheadSVGs = [];
  }
  if (noteheadSVGs.length === 0) {
    try {
      const gEl = typeof vfNote.getSVGGElement === 'function' ? vfNote.getSVGGElement() : null;
      if (gEl && typeof gEl.querySelectorAll === 'function') {
        noteheadSVGs = Array.from(gEl.querySelectorAll('.vf-notehead'));
      }
    } catch {
      noteheadSVGs = [];
    }
  }

  const voiceNotes = gNote.parentVoiceEntry?.notes ?? [];
  const isMultiNoteChord = noteheadSVGs.length > 1 || voiceNotes.length > 1;

  if (!isMultiNoteChord) {
    try {
      gNote.setColor(colorHex, {
        applyToNoteheads: true,
        applyToStem: true,
        applyToBeams: false,
        applyToFlag: true,
        applyToModifiers: true,
      });
    } catch {
      // 忽略个别尚未绘制的音符元素
    }

    for (const headEl of noteheadSVGs) {
      paintSvgShapeElement(headEl, colorHex, false);
    }
    try {
      const stemEl = typeof vfNote.getStemSVG === 'function' ? vfNote.getStemSVG() : null;
      if (stemEl) paintSvgShapeElement(stemEl, colorHex, true);
    } catch {
      // ignore
    }
    try {
      const flagEl = typeof vfNote.getFlagSVG === 'function' ? vfNote.getFlagSVG() : null;
      if (flagEl) paintSvgShapeElement(flagEl, colorHex, false);
    } catch {
      // ignore
    }
    try {
      const modEls =
        typeof vfNote.getModifierSVGs === 'function' ? vfNote.getModifierSVGs() ?? [] : [];
      for (const modEl of modEls) {
        if (modEl) paintSvgShapeElement(modEl, colorHex, false);
      }
    } catch {
      // ignore
    }
    return;
  }

  // 多音和弦：精准定位当前音符在和弦中的索引，只涂自身符头
  const chordIdx =
    typeof vfNote.vfnoteIndex === 'number'
      ? vfNote.vfnoteIndex
      : Array.isArray(vfNote.vfnote) && typeof vfNote.vfnote[1] === 'number'
        ? vfNote.vfnote[1]
        : -1;

  let ownHead: Element | null = null;
  if (chordIdx >= 0 && chordIdx < noteheadSVGs.length) {
    ownHead = noteheadSVGs[chordIdx];
  } else {
    const vfStaveNote = Array.isArray(vfNote.vfnote)
      ? (vfNote.vfnote[0] as { note_heads?: Array<{ attrs?: { el?: Element } }> } | undefined)
      : undefined;
    const headAttrEl =
      chordIdx >= 0 ? vfStaveNote?.note_heads?.[chordIdx]?.attrs?.el ?? null : null;
    ownHead = headAttrEl ?? (noteheadSVGs.length === 1 ? noteheadSVGs[0] : null);
  }

  if (ownHead) {
    paintSvgShapeElement(ownHead, colorHex, false);
  }

  // 检查和弦其余音符状态是否一致，一致时同步共用符干/符尾，混合态时保持符干中性墨黑
  let allSiblingsMatch = voiceNotes.length > 0;
  for (const sib of voiceNotes) {
    if (sib === gNote) continue;
    const sibId = gNoteToNoteId.get(sib);
    const sibState = sibId ? appliedColorMap.get(sibId) ?? 'pending' : 'pending';
    if (sibState !== targetState) {
      allSiblingsMatch = false;
      break;
    }
  }
  const stemColor = allSiblingsMatch ? colorHex : JUDGMENT_COLOR.pending;
  try {
    const stemEl = typeof vfNote.getStemSVG === 'function' ? vfNote.getStemSVG() : null;
    if (stemEl) paintSvgShapeElement(stemEl, stemColor, true);
  } catch {
    // ignore
  }
  try {
    const flagEl = typeof vfNote.getFlagSVG === 'function' ? vfNote.getFlagSVG() : null;
    if (flagEl) paintSvgShapeElement(flagEl, stemColor, false);
  } catch {
    // ignore
  }
}

function computeEffectiveZoom(
  containerWidth: number,
  containerHeight: number,
  singleLine: boolean
): number {
  const win = renderWindow.value;
  const visibleMeasures = props.score
    ? win.windowed
      ? Math.max(1, win.toMeasure - win.fromMeasure + 1)
      : props.score.totalMeasures
    : undefined;
  return computeStaffZoom(
    containerWidth,
    containerHeight,
    singleLine,
    props.zoom,
    visibleMeasures
  );
}

function readRenderedSvgHeight(svgEl: SVGSVGElement, host: HTMLElement): number {
  const rectH = svgEl.getBoundingClientRect().height;
  if (rectH > 0) return rectH;
  const rawHeightAttr = Number(svgEl.getAttribute('height'));
  if (Number.isFinite(rawHeightAttr) && rawHeightAttr > 0) {
    return rawHeightAttr;
  }
  return host.scrollHeight;
}

function measureTwoSystemsHeightPx(
  osmdInstance: OpenSheetMusicDisplay,
  svgEl: SVGSVGElement,
  svgHeight: number,
  systems: MusicSystem[]
): number {
  const fallback = (svgHeight / Math.max(2, systems.length)) * 2;
  if (systems.length < 2) return svgHeight;

  const ps0 = systems[0]?.PositionAndShape;
  const ps1 = systems[1]?.PositionAndShape;
  if (!ps0?.AbsolutePosition || !ps1?.AbsolutePosition) {
    return fallback;
  }

  const top0 = ps0.AbsolutePosition.y + (ps0.BorderTop ?? 0);
  const bottom1 = ps1.AbsolutePosition.y + (ps1.BorderBottom ?? 0);
  if (!Number.isFinite(top0) || !Number.isFinite(bottom1) || bottom1 <= top0) {
    return fallback;
  }

  const rawWidthAttr = Number(svgEl.getAttribute('width'));
  const rectW = svgEl.getBoundingClientRect().width;
  const cssScale =
    rectW > 0 && Number.isFinite(rawWidthAttr) && rawWidthAttr > 0
      ? rectW / rawWidthAttr
      : 1;
  const unitInPx = 10 * osmdInstance.Zoom * cssScale;

  // 包含第 1 段上方微小页边距，确保从 scrollTop = 0 起就能完整容纳前两段大谱表
  const spanUnits = top0 >= 0 ? bottom1 : bottom1 - top0;
  const measuredPx = spanUnits * unitInPx;
  if (!Number.isFinite(measuredPx) || measuredPx <= 40 || measuredPx > svgHeight * 1.15) {
    return fallback;
  }
  return measuredPx;
}

function fitMinimumTwoSystemsVisible(initialZoom: number): void {
  if (!osmd || props.isExpanded) return;
  const host = osmdHostRef.value;
  const container = scrollContainerRef.value;
  if (!host || !container) return;

  const svgEl = host.querySelector('svg');
  if (!svgEl) return;

  const svgHeight = readRenderedSvgHeight(svgEl, host);
  const containerH = container.clientHeight;
  if (containerH < 140 || svgHeight <= 0) {
    centerRegularVertically.value = false;
    return;
  }

  const allSystems = (osmd.GraphicSheet?.MusicPages ?? []).flatMap(
    (page) => page.MusicSystems ?? []
  );
  const systemCount = allSystems.length;
  const isMobile = container.clientWidth < 768;

  if (systemCount >= 2) {
    const twoSystemsHeightPx = measureTwoSystemsHeightPx(osmd, svgEl, svgHeight, allSystems);
    const adjustedZoom = computeTwoSystemFitZoom({
      currentZoom: initialZoom,
      twoSystemsHeightPx,
      containerHeightPx: containerH,
      isMobile,
    });
    if (adjustedZoom < initialZoom - 0.02) {
      osmd.Zoom = adjustedZoom;
      osmd.render();
    }
  } else {
    // 极短单段曲（如 8 小节小星星）：保留防裁切回缩
    const adjustedZoom = computeTwoSystemFitZoom({
      currentZoom: initialZoom,
      twoSystemsHeightPx: svgHeight,
      containerHeightPx: containerH,
      isMobile,
    });
    if (adjustedZoom < initialZoom - 0.02) {
      osmd.Zoom = adjustedZoom;
      osmd.render();
    }
  }

  const finalSvg = host.querySelector('svg');
  const finalH = finalSvg ? readRenderedSvgHeight(finalSvg, host) : svgHeight;
  centerRegularVertically.value = finalH > 0 && finalH < containerH - 8;
}

function fitSingleLineVerticalScale(initialZoom: number): void {
  if (!osmd || !props.isExpanded) return;
  const host = osmdHostRef.value;
  const container = scrollContainerRef.value;
  if (!host || !container) return;

  const svgEl = host.querySelector('svg');
  if (!svgEl) return;
  const rawHeightAttr = Number(svgEl.getAttribute('height'));
  const svgHeight =
    Number.isFinite(rawHeightAttr) && rawHeightAttr > 0
      ? rawHeightAttr
      : svgEl.clientHeight || host.scrollHeight;
  const availH = Math.max(56, container.clientHeight - 8);

  // 仅当超限 8% 以上才触发二次微调重绘，避免无意义的双次全量 render
  if (svgHeight > availH * 1.08 && initialZoom > 0.36) {
    const adjustedZoom = Number(
      Math.max(0.36, Math.min(initialZoom, initialZoom * (availH / svgHeight) * 0.94)).toFixed(2)
    );
    if (adjustedZoom < initialZoom - 0.02) {
      osmd.Zoom = adjustedZoom;
      osmd.render();
    }
  }
}

function buildNoteAndCursorIndex(): void {
  if (!osmd || !osmd.cursor || !props.score) return;

  beatCursorEntries = [];
  noteIdToGNote = new Map<string, GraphicalNote>();
  gNoteToNoteId = new Map<GraphicalNote, string>();
  noteMetaById = new Map<string, ScoreNote>();
  appliedColorMap.clear();

  const scoreNotesByBeat = new Map<number, ScoreNote[]>();
  const scoreNotesByMeasure = new Map<number, ScoreNote[]>();
  for (const n of props.score.notes) {
    if (n.measureNumber < renderedFromMeasure || n.measureNumber > renderedToMeasure) {
      continue;
    }
    noteMetaById.set(n.id, n);
    const bucketKey = Math.round(n.beatStart * 100);
    const arr = scoreNotesByBeat.get(bucketKey) ?? [];
    arr.push(n);
    scoreNotesByBeat.set(bucketKey, arr);

    const mArr = scoreNotesByMeasure.get(n.measureNumber) ?? [];
    mArr.push(n);
    scoreNotesByMeasure.set(n.measureNumber, mArr);
  }

  osmd.cursor.reset();
  let stepIdx = 0;
  const usedNoteIds = new Set<string>();

  while (osmd.cursor.Iterator && !osmd.cursor.Iterator.EndReached) {
    const beat =
      renderedWindowBeatOffset + osmd.cursor.Iterator.currentTimeStamp.RealValue * 4;
    beatCursorEntries.push({ beat, stepIndex: stepIdx });

    const gNotes = osmd.cursor.GNotesUnderCursor();
    const bucketKey = Math.round(beat * 100);
    const candidateNotes: ScoreNote[] = [
      ...(scoreNotesByBeat.get(bucketKey) ?? []),
      ...(scoreNotesByBeat.get(bucketKey - 1) ?? []),
      ...(scoreNotesByBeat.get(bucketKey + 1) ?? []),
      ...(scoreNotesByBeat.get(bucketKey - 2) ?? []),
      ...(scoreNotesByBeat.get(bucketKey + 2) ?? []),
    ];

    for (const gNote of gNotes) {
      const src = gNote.sourceNote;
      if (!src || src.isRest() || !src.Pitch) continue;
      const baseHalfTone = src.TransposedPitch
        ? src.TransposedPitch.getHalfTone()
        : src.Pitch.getHalfTone() + (props.transposeSemitones ?? 0);
      const midi = Math.max(21, Math.min(108, baseHalfTone + 12));
      const gStaffId = src.ParentStaff?.Id ?? 1;
      const expectedHand = gStaffId === 2 ? 'left' : 'right';

      let match = candidateNotes.find(
        (sn) => !usedNoteIds.has(sn.id) && sn.midi === midi && sn.hand === expectedHand
      );
      if (!match) {
        match = candidateNotes.find(
          (sn) => !usedNoteIds.has(sn.id) && sn.midi === midi
        );
      }
      // 弱起/连音拍点容错兜底：按所在小节与最接近拍位补匹配，确保所有可弹音符都能着色
      if (!match) {
        const localMeasureIdx = src.SourceMeasure?.measureListIndex;
        if (typeof localMeasureIdx === 'number' && localMeasureIdx >= 0) {
          const actualMeasureNumber = renderedFromMeasure + localMeasureIdx;
          const measureCandidates = (scoreNotesByMeasure.get(actualMeasureNumber) ?? []).filter(
            (sn) => !usedNoteIds.has(sn.id) && sn.midi === midi
          );
          if (measureCandidates.length > 0) {
            const handFiltered = measureCandidates.filter((sn) => sn.hand === expectedHand);
            const pool = handFiltered.length > 0 ? handFiltered : measureCandidates;
            pool.sort((a, b) => Math.abs(a.beatStart - beat) - Math.abs(b.beatStart - beat));
            if (Math.abs(pool[0].beatStart - beat) <= 1.5) {
              match = pool[0];
            }
          }
        }
      }

      if (match) {
        usedNoteIds.add(match.id);
        noteIdToGNote.set(match.id, gNote);
        gNoteToNoteId.set(gNote, match.id);
      }
    }

    osmd.cursor.next();
    stepIdx++;
  }

  osmd.cursor.reset();
  osmd.cursor.show();
  currentCursorStep = 0;
  applyAllNoteColors(true);
  lastAppliedJudgmentVersion = props.judgmentVersion ?? 0;
  lastAppliedResetSeq = props.judgmentResetSeq ?? 0;
  const shouldScrollToBeat = props.currentBeat > renderedWindowBeatOffset + 0.5;
  syncCursorToBeat(props.currentBeat, false);
  if (shouldScrollToBeat) {
    lastAutoScrollMs = 0;
    void nextTick(() => performScrollCursorIntoComfortableBand());
  } else if (scrollContainerRef.value) {
    scrollContainerRef.value.scrollTop = 0;
    scrollContainerRef.value.scrollLeft = 0;
  }
}

function applySingleNoteColor(noteId: string, judgment: NoteJudgment, force = false): void {
  const gNote = noteIdToGNote.get(noteId);
  if (!gNote) return;

  let targetState: NoteJudgment = judgment;
  let colorHex = JUDGMENT_COLOR[targetState];
  if (props.loopEnabled) {
    const scoreNote = noteMetaById.get(noteId);
    if (
      scoreNote &&
      (scoreNote.measureNumber < props.loopStartMeasure ||
        scoreNote.measureNumber > props.loopEndMeasure)
    ) {
      colorHex = '#CBD5E1';
      targetState = 'missed';
    }
  }

  const prev = appliedColorMap.get(noteId);
  if (force || prev !== targetState) {
    appliedColorMap.set(noteId, targetState);
    paintGraphicalNoteSvg(gNote, colorHex, targetState);
  }
}

function applyAllNoteColors(forceAll = false): void {
  if (!osmd || !props.score) return;
  const judgments = props.noteJudgments;

  for (const scoreNote of noteMetaById.values()) {
    applySingleNoteColor(scoreNote.id, judgments[scoreNote.id] ?? 'pending', forceAll);
  }
}

function applyIncrementalNoteColors(
  changes: Array<{ noteId: string; judgment: NoteJudgment }>
): void {
  if (!osmd || !props.score || changes.length === 0) return;
  for (let i = 0; i < changes.length; i++) {
    applySingleNoteColor(changes[i].noteId, changes[i].judgment, false);
  }
}

function syncHiddenOrActiveColorsAndCursor(): void {
  if (!osmd || !props.score || props.notationMode !== 'staff') return;
  const curVer = props.judgmentVersion ?? 0;
  const curReset = props.judgmentResetSeq ?? 0;
  if (curReset !== lastAppliedResetSeq || curVer < lastAppliedJudgmentVersion) {
    applyAllNoteColors(true);
    lastAppliedJudgmentVersion = curVer;
    lastAppliedResetSeq = curReset;
  } else if (curVer > lastAppliedJudgmentVersion) {
    if (props.getJudgmentChangesSince) {
      const changes = props.getJudgmentChangesSince(lastAppliedJudgmentVersion);
      applyIncrementalNoteColors(changes);
    } else {
      applyAllNoteColors(false);
    }
    lastAppliedJudgmentVersion = curVer;
  }
  syncCursorToBeat(props.currentBeat, true);
  updateScrollHint();
}

function syncCursorToBeat(targetBeat: number, allowAutoScroll = true): void {
  if (!osmd || !osmd.cursor || beatCursorEntries.length === 0) return;
  if (props.notationMode !== 'staff') return;

  let targetStep = 0;
  for (let i = 0; i < beatCursorEntries.length; i++) {
    if (beatCursorEntries[i].beat >= targetBeat - 0.03) {
      targetStep = beatCursorEntries[i].stepIndex;
      break;
    }
    targetStep = beatCursorEntries[i].stepIndex;
  }

  if (targetStep < currentCursorStep) {
    osmd.cursor.reset();
    for (let i = 0; i < targetStep; i++) {
      osmd.cursor.next();
    }
  } else if (targetStep > currentCursorStep) {
    for (let i = currentCursorStep; i < targetStep; i++) {
      osmd.cursor.next();
    }
  }
  currentCursorStep = targetStep;
  osmd.cursor.show();

  if (allowAutoScroll) {
    scrollCursorIntoComfortableBand();
  }
}

function isAutoScrollPaused(): boolean {
  return userTouching || mouseDragging || performance.now() < manualPauseUntil;
}

function scheduleManualScrollResumeCheck(): void {
  if (resumeFollowTimer !== null) {
    window.clearTimeout(resumeFollowTimer);
  }
  resumeFollowTimer = window.setTimeout(() => {
    resumeFollowTimer = null;
    if (!userTouching && !mouseDragging && performance.now() >= manualPauseUntil) {
      scrollCursorIntoComfortableBand();
    }
  }, 1820);
}

function pauseAutoFollowTemporarily(): void {
  manualPauseUntil = performance.now() + 1800;
  scheduleManualScrollResumeCheck();
}

function scrollCursorIntoComfortableBand(): void {
  if (isAutoScrollPaused()) return;
  if (scrollRafId !== null) return;

  const now = performance.now();
  const elapsed = now - lastAutoScrollMs;
  if (elapsed < 110) {
    if (scrollTrailingTimer === null) {
      scrollTrailingTimer = window.setTimeout(() => {
        scrollTrailingTimer = null;
        scrollCursorIntoComfortableBand();
      }, Math.max(16, 110 - elapsed));
    }
    return;
  }

  scrollRafId = requestAnimationFrame(() => {
    scrollRafId = null;
    lastAutoScrollMs = performance.now();
    performScrollCursorIntoComfortableBand();
  });
}

function performScrollCursorIntoComfortableBand(): void {
  if (isAutoScrollPaused()) return;
  const container = scrollContainerRef.value;
  const cursorEl = osmd?.cursor?.cursorElement;
  if (!container || !cursorEl) return;

  const containerRect = container.getBoundingClientRect();
  const cursorRect = cursorEl.getBoundingClientRect();

  if (props.isExpanded) {
    const viewW = container.clientWidth;
    if (viewW <= 0) return;
    // 在 90° 旋转横屏容器内，本地 X 轴对应物理屏幕 Y 轴（top - top）
    const relLeft = props.isRotated
      ? cursorRect.top - containerRect.top
      : cursorRect.left - containerRect.left;
    const lookaheadLeft = viewW * 0.22;
    const lookaheadRight = viewW * 0.52;
    if (relLeft < lookaheadLeft || relLeft > lookaheadRight) {
      const maxScroll = Math.max(0, container.scrollWidth - viewW);
      const desiredLeft = Math.max(0, Math.min(maxScroll, container.scrollLeft + relLeft - viewW * 0.34));
      container.scrollTo({
        left: desiredLeft,
        behavior: 'smooth',
      });
    }
    return;
  }

  if (containerRect.height <= 0) return;
  const relTop = cursorRect.top - containerRect.top;
  // OSMD 光标顶边落在高音谱表第一线，需预留高音加线/符杠/小节号顶部安全余量（约 28–42px），
  // 让当前活跃段完整稳停在容器顶边（段顶 ≈ 10–16px），下半屏完整露出下一段；
  // 换段进入下半屏（> 44%）或向上回跳被裁切（< 16px）时，平稳将新活跃段推至顶部安全区
  const cursorHeadroom = Math.min(42, Math.max(28, Math.round(cursorRect.height * 0.24)));
  const lowerBound = containerRect.height * 0.44;
  const upperBound = Math.max(12, Math.round(cursorHeadroom * 0.45));

  if (relTop > lowerBound || relTop < upperBound) {
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const desiredTop = Math.max(0, Math.min(maxScroll, container.scrollTop + relTop - cursorHeadroom));
    if (Math.abs(desiredTop - container.scrollTop) > 2) {
      container.scrollTo({
        top: desiredTop,
        behavior: 'smooth',
      });
    }
  }
}

function scrollPage(direction: 'next' | 'prev'): void {
  const container = scrollContainerRef.value;
  if (!container) return;
  if (props.isExpanded) {
    const delta = container.clientWidth * 0.68 * (direction === 'next' ? 1 : -1);
    container.scrollBy({ left: delta, behavior: 'smooth' });
    return;
  }
  const delta = container.clientHeight * 0.72 * (direction === 'next' ? 1 : -1);
  container.scrollBy({ top: delta, behavior: 'smooth' });
}

defineExpose({ scrollPage });

function updateScrollHint(): void {
  const el = scrollContainerRef.value;
  if (!el) return;
  if (props.isExpanded) {
    hasMoreBelow.value = false;
    hasMoreRight.value = el.scrollWidth - el.scrollLeft - el.clientWidth > 14;
  } else {
    hasMoreRight.value = false;
    hasMoreBelow.value = el.scrollHeight - el.scrollTop - el.clientHeight > 14;
  }
}

function stopMomentum(): void {
  if (momentumRafId !== null) {
    cancelAnimationFrame(momentumRafId);
    momentumRafId = null;
  }
}

function startMomentum(): void {
  stopMomentum();
  const container = scrollContainerRef.value;
  if (!container || Math.abs(dragVelocity) < 0.06) return;

  let prevTs = performance.now();
  const step = (now: number) => {
    const el = scrollContainerRef.value;
    if (!el || userTouching || mouseDragging) {
      momentumRafId = null;
      return;
    }
    const dt = Math.min(32, Math.max(4, now - prevTs));
    prevTs = now;

    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const nextLeft = el.scrollLeft + dragVelocity * dt;
    el.scrollLeft = Math.max(0, Math.min(maxScroll, nextLeft));
    dragVelocity *= Math.pow(0.92, dt / 16);

    if (
      Math.abs(dragVelocity) < 0.03 ||
      (nextLeft <= 0 && dragVelocity < 0) ||
      (nextLeft >= maxScroll && dragVelocity > 0)
    ) {
      momentumRafId = null;
      updateScrollHint();
      return;
    }
    momentumRafId = requestAnimationFrame(step);
  };
  momentumRafId = requestAnimationFrame(step);
}

function handleTouchStart(e: TouchEvent): void {
  if (!props.isExpanded || !props.isRotated || e.touches.length !== 1) return;
  stopMomentum();
  userTouching = true;
  pauseAutoFollowTemporarily();
  const t = e.touches[0];
  lastDragClientX = t.clientX;
  lastDragClientY = t.clientY;
  lastDragTime = performance.now();
  dragVelocity = 0;
}

function handleTouchMove(e: TouchEvent): void {
  if (!props.isExpanded || !props.isRotated || !userTouching || e.touches.length !== 1) return;
  const container = scrollContainerRef.value;
  if (!container) return;

  const t = e.touches[0];
  const now = performance.now();
  const dt = Math.max(8, now - lastDragTime);

  // 旋转 90° 后，物理手指左右滑动方向落在 screen Y 轴
  const deltaAlongStaff = t.clientY - lastDragClientY;

  if (e.cancelable) {
    e.preventDefault();
  }

  const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
  container.scrollLeft = Math.max(0, Math.min(maxScroll, container.scrollLeft - deltaAlongStaff));

  const instVel = -deltaAlongStaff / dt;
  dragVelocity = dragVelocity * 0.35 + instVel * 0.65;
  lastDragClientX = t.clientX;
  lastDragClientY = t.clientY;
  lastDragTime = now;
  pauseAutoFollowTemporarily();
  updateScrollHint();
}

function handleTouchEnd(): void {
  if (!props.isExpanded || !props.isRotated) return;
  userTouching = false;
  pauseAutoFollowTemporarily();
  startMomentum();
}

function handlePointerDown(e: PointerEvent): void {
  if (!props.isExpanded || e.pointerType !== 'mouse') return;
  stopMomentum();
  mouseDragging = true;
  lastDragClientX = e.clientX;
  lastDragClientY = e.clientY;
  lastDragTime = performance.now();
  dragVelocity = 0;
  pauseAutoFollowTemporarily();
}

function handlePointerMove(e: PointerEvent): void {
  if (!props.isExpanded || !mouseDragging || e.pointerType !== 'mouse') return;
  const container = scrollContainerRef.value;
  if (!container) return;
  const now = performance.now();
  const dt = Math.max(8, now - lastDragTime);
  // 与触摸滑动保持完全一致：旋转 90° 后沿着五线谱视觉左右的拖动量对应 clientY
  const delta = props.isRotated
    ? e.clientY - lastDragClientY
    : e.clientX - lastDragClientX;
  const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
  container.scrollLeft = Math.max(0, Math.min(maxScroll, container.scrollLeft - delta));
  dragVelocity = -delta / dt;
  lastDragClientX = e.clientX;
  lastDragClientY = e.clientY;
  lastDragTime = now;
  pauseAutoFollowTemporarily();
  updateScrollHint();
}

function handlePointerUp(): void {
  if (!mouseDragging) return;
  mouseDragging = false;
  pauseAutoFollowTemporarily();
  startMomentum();
}

function handleWheel(e: WheelEvent): void {
  if (!props.isExpanded) return;
  const container = scrollContainerRef.value;
  if (!container) return;
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(delta) > 0) {
    e.preventDefault();
    container.scrollLeft += delta;
    pauseAutoFollowTemporarily();
    updateScrollHint();
  }
}

function loadAndRenderScoreIfVisible(): void {
  if (props.notationMode !== 'staff') return;
  void nextTick(() => loadAndRenderScore());
}

async function loadAndRenderScore(): Promise<void> {
  if (props.notationMode !== 'staff') return;
  const host = osmdHostRef.value;
  const container = scrollContainerRef.value;
  const score = props.score;
  if (!host || !container || !score) return;

  const width = container.clientWidth || host.clientWidth;
  const height = container.clientHeight || host.clientHeight;
  if (width <= 0) return;

  const singleLine = Boolean(props.isExpanded);
  const win = renderWindow.value;
  const winKey = win.windowed ? `${win.fromMeasure}-${win.toMeasure}` : 'full';
  const targetTranspose = props.transposeSemitones ?? 0;
  lastContainerWidth = width;
  lastContainerHeight = height;
  const effectiveZoom = computeEffectiveZoom(width, height, singleLine);

  const xmlKey = `${score.id}::${score.musicXml.length}::${winKey}`;
  if (
    loadedXmlKey === xmlKey &&
    renderedSingleLine === singleLine &&
    renderedWindowKey === winKey &&
    renderedTranspose === targetTranspose &&
    osmd
  ) {
    if (Math.abs(osmd.Zoom - effectiveZoom) >= 0.01) {
      osmd.Zoom = effectiveZoom;
      osmd.render();
      if (singleLine) {
        fitSingleLineVerticalScale(effectiveZoom);
      } else {
        fitMinimumTwoSystemsVisible(effectiveZoom);
      }
      buildNoteAndCursorIndex();
      updateScrollHint();
    }
    return;
  }

  const seq = ++renderSeq;
  rendering.value = true;
  renderError.value = null;

  try {
    // 分窗模式下直接送入切片后的 24 小节轻量化 XML（从第 1 小节起完整渲染），提速 15x+
    const fromMeasureOpt = 1;
    const upToMeasureOpt = Number.MAX_SAFE_INTEGER;
    const sameXmlAndMode = loadedXmlKey === xmlKey && renderedSingleLine === singleLine;

    renderedFromMeasure = win.windowed ? win.fromMeasure : 1;
    renderedToMeasure = win.windowed ? win.toMeasure : score.totalMeasures;
    renderedWindowBeatOffset = win.windowed
      ? score.measures?.[win.fromMeasure - 1]?.startBeat ?? 0
      : 0;

    const xmlToLoad = win.windowed
      ? sliceMusicXmlToMeasureRange(score.musicXml, win.fromMeasure, win.toMeasure)
      : score.musicXml;

    if (!osmd) {
      osmd = new OpenSheetMusicDisplay(host, {
        autoResize: false,
        backend: 'svg',
        drawTitle: false,
        drawSubtitle: false,
        drawComposer: false,
        drawCredits: false,
        drawPartNames: false,
        followCursor: false,
        coloringEnabled: false,
        renderSingleHorizontalStaffline: singleLine,
        drawFromMeasureNumber: fromMeasureOpt,
        drawUpToMeasureNumber: upToMeasureOpt,
        cursorsOptions: [
          {
            type: 0,
            color: '#C2410C',
            alpha: 0.24,
            follow: false,
          },
        ],
        onRender: () => {
          nextTick(() => {
            buildNoteAndCursorIndex();
            updateScrollHint();
          });
        },
      });
      osmd.TransposeCalculator = new AlignedTransposeCalculator();
      osmd.EngravingRules.PageTopMargin = 0.6;
      osmd.EngravingRules.PageTopMarginNarrow = 0.6;
      osmd.EngravingRules.PageBottomMargin = 0.9;
      osmd.EngravingRules.TitleTopDistance = 0;
      osmd.EngravingRules.TitleBottomDistance = 0;
      osmd.EngravingRules.MinimumDistanceBetweenSystems = 3.2;
    } else {
      // OSMD 文档明确要求 renderSingleHorizontalStaffline 变更后必须重新 load() 才生效
      osmd.setOptions({
        renderSingleHorizontalStaffline: singleLine,
        drawFromMeasureNumber: fromMeasureOpt,
        drawUpToMeasureNumber: upToMeasureOpt,
      });
    }

    osmd.EngravingRules.PageTopMargin = singleLine ? 0.5 : 0.6;
    osmd.EngravingRules.PageBottomMargin = singleLine ? 0.8 : 0.9;
    osmd.EngravingRules.MinimumDistanceBetweenSystems = 3.2;
    osmd.Zoom = effectiveZoom;
    if (!sameXmlAndMode) {
      await osmd.load(xmlToLoad);
      if (seq !== renderSeq) return;
      if (osmd.Sheet) {
        osmd.Sheet.Transpose = targetTranspose;
        if (targetTranspose !== 0) {
          osmd.updateGraphic();
        }
      }
    } else {
      if (osmd.Sheet) {
        osmd.Sheet.Transpose = targetTranspose;
      }
      if (typeof (osmd as unknown as { updateGraphic?: () => void }).updateGraphic === 'function') {
        (osmd as unknown as { updateGraphic: () => void }).updateGraphic();
      } else {
        await osmd.load(xmlToLoad);
        if (seq !== renderSeq) return;
        if (osmd.Sheet) {
          osmd.Sheet.Transpose = targetTranspose;
          if (targetTranspose !== 0) {
            osmd.updateGraphic();
          }
        }
      }
    }
    if (seq !== renderSeq) return;
    osmd.render();
    // 确保即便 ScoreViewer 被延后同步，render() 后也能二次复核 KeyInstruction 调号对齐
    if (osmd.Sheet?.SourceMeasures?.[0]) {
      const alignedTargetFifths = props.score?.keySignatureFifths;
      const firstKi = osmd.Sheet.SourceMeasures[0].getKeyInstruction?.(0);
      if (
        firstKi &&
        typeof alignedTargetFifths === 'number' &&
        targetTranspose !== 0 &&
        firstKi.Key !== alignedTargetFifths
      ) {
        firstKi.Key = alignedTargetFifths;
        osmd.updateGraphic();
        osmd.render();
      }
    }
    if (singleLine) {
      fitSingleLineVerticalScale(effectiveZoom);
    } else {
      fitMinimumTwoSystemsVisible(effectiveZoom);
    }
    buildNoteAndCursorIndex();
    loadedXmlKey = xmlKey;
    renderedSingleLine = singleLine;
    renderedWindowKey = winKey;
    renderedTranspose = targetTranspose;
    if (singleLine && container) {
      container.scrollTop = 0;
      container.scrollLeft = 0;
    }
    updateScrollHint();
  } catch (err) {
    if (seq !== renderSeq) return;
    console.warn('[ScoreViewer] Sheet render failed:', err);
    renderError.value = msg.practice.scoreRenderFail;
  } finally {
    if (seq === renderSeq) {
      rendering.value = false;
      if (pendingResize) {
        pendingResize = false;
        void nextTick(() => handleResizeRerender());
      }
    }
  }
}

function handleResizeRerender(): void {
  if (props.notationMode !== 'staff') return;
  if (rendering.value) {
    pendingResize = true;
    return;
  }
  const container = scrollContainerRef.value;
  if (!container || !osmd || !loadedXmlKey) return;
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (width <= 0) return;
  if (
    Math.abs(width - lastContainerWidth) < 8 &&
    Math.abs(height - lastContainerHeight) < 8
  ) {
    return;
  }
  lastContainerWidth = width;
  lastContainerHeight = height;
  const singleLine = Boolean(props.isExpanded);
  const effectiveZoom = computeEffectiveZoom(width, height, singleLine);
  osmd.Zoom = effectiveZoom;
  osmd.render();
  if (singleLine) {
    fitSingleLineVerticalScale(effectiveZoom);
  } else {
    fitMinimumTwoSystemsVisible(effectiveZoom);
  }
  buildNoteAndCursorIndex();
  updateScrollHint();
}

watch(
  () => props.notationMode,
  async (mode) => {
    if (mode !== 'staff') return;
    await nextTick();
    const host = osmdHostRef.value;
    const container = scrollContainerRef.value;
    const score = props.score;
    if (!host || !container || !score) return;

    const singleLine = Boolean(props.isExpanded);
    const win = renderWindow.value;
    const winKey = win.windowed ? `${win.fromMeasure}-${win.toMeasure}` : 'full';
    const targetTranspose = props.transposeSemitones ?? 0;
    const xmlKey = `${score.id}::${score.musicXml.length}::${winKey}`;

    if (
      osmd &&
      loadedXmlKey === xmlKey &&
      renderedSingleLine === singleLine &&
      renderedWindowKey === winKey &&
      renderedTranspose === targetTranspose
    ) {
      // 切回五线谱零重建：仅同步判色与光标位置，不重新实例化 OSMD 或 re-load
      handleResizeRerender();
      syncHiddenOrActiveColorsAndCursor();
      return;
    }

    await loadAndRenderScore();
  }
);

watch(
  () => [props.score?.id, props.transposeSemitones] as const,
  () => {
    manualPauseUntil = 0;
    loadAndRenderScoreIfVisible();
  }
);

watch(
  () => [props.zoom, props.isExpanded, props.isRotated],
  () => {
    manualPauseUntil = 0;
    loadAndRenderScoreIfVisible();
  }
);

watch(
  () => [renderWindow.value.fromMeasure, renderWindow.value.toMeasure, renderWindow.value.windowed],
  ([from, to, w], [pFrom, pTo, pW]) => {
    if (from !== pFrom || to !== pTo || w !== pW) {
      manualPauseUntil = 0;
      loadAndRenderScoreIfVisible();
    }
  }
);

watch(
  () => props.currentBeat,
  (beat) => {
    syncCursorToBeat(beat, true);
  }
);

watch(
  () => [props.judgmentVersion, props.judgmentResetSeq],
  ([ver, resetSeq]) => {
    if (props.notationMode !== 'staff') return;
    const curVer = ver ?? 0;
    const curReset = resetSeq ?? 0;
    if (curReset !== lastAppliedResetSeq || curVer < lastAppliedJudgmentVersion) {
      applyAllNoteColors(true);
      lastAppliedJudgmentVersion = curVer;
      lastAppliedResetSeq = curReset;
      return;
    }
    if (curVer > lastAppliedJudgmentVersion) {
      if (props.getJudgmentChangesSince) {
        const changes = props.getJudgmentChangesSince(lastAppliedJudgmentVersion);
        applyIncrementalNoteColors(changes);
      } else {
        applyAllNoteColors(false);
      }
      lastAppliedJudgmentVersion = curVer;
    }
  }
);

watch(
  () => [props.loopEnabled, props.loopStartMeasure, props.loopEndMeasure],
  () => {
    if (props.notationMode !== 'staff') return;
    applyAllNoteColors(true);
  }
);

onMounted(() => {
  void nextTick(() => loadAndRenderScore());
  if (typeof ResizeObserver !== 'undefined' && scrollContainerRef.value) {
    resizeObserver = new ResizeObserver(() => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        handleResizeRerender();
      }, 90);
    });
    resizeObserver.observe(scrollContainerRef.value);
  }
});

onBeforeUnmount(() => {
  stopMomentum();
  if (scrollRafId !== null) cancelAnimationFrame(scrollRafId);
  if (scrollTrailingTimer !== null) window.clearTimeout(scrollTrailingTimer);
  if (resumeFollowTimer !== null) window.clearTimeout(resumeFollowTimer);
  resizeObserver?.disconnect();
  if (resizeTimer !== null) window.clearTimeout(resizeTimer);
  if (osmd) {
    try {
      osmd.clear();
    } catch {
      // ignore cleanup error
    }
    osmd = null;
  }
});
</script>

<template>
  <div
    class="relative flex-1 min-h-0 flex flex-col overflow-hidden border"
    :class="isExpanded ? 'rounded-xl' : 'rounded-xl'"
    :style="{
      backgroundColor: 'var(--surface-score-paper)',
      borderColor: 'var(--rule-editorial)',
      color: '#1C1917',
    }"
  >
    <!-- 谱面顶部极简纸感谱眉栏（平板/桌面随根字号紧凑至 ~2.35rem 释放曲谱纵向视野） -->
    <div
      class="flex items-center justify-between gap-1.5 border-b text-[12px] md:text-[0.8125rem] select-none shrink-0 flex-nowrap min-h-[42px] md:min-h-[2.35rem] px-2.5 py-1 md:py-0.5 lg:px-3.5"
      :style="{
        backgroundColor: 'var(--paper-header)',
        borderColor: 'var(--rule-editorial)',
      }"
    >
      <div class="flex items-center flex-nowrap gap-1 lg:gap-1.5 min-w-0 overflow-hidden">
        <span
          v-if="score"
          class="hidden lg:inline-flex px-2.5 py-1 rounded-md bg-stone-900/8 text-stone-800 font-medium tabular-nums shrink-0"
        >
          {{ score.timeSignature.beats }}/{{ score.timeSignature.beatType }}
        </span>
        <span
          v-if="score"
          class="px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-stone-900/8 text-stone-900 font-semibold tabular-nums shrink-0 whitespace-nowrap"
        >
          {{ msg.practice.scoreMeasurePrefix }}{{ currentMeasureNumber }}{{ msg.practice.scoreMeasureSep }}{{ score.totalMeasures }}{{ msg.practice.scoreMeasureSuffix }}
        </span>
        <span
          v-if="loopEnabled"
          class="px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-[#FFEDD5] text-[#9A3412] font-semibold tabular-nums shrink-0"
        >
          M{{ loopStartMeasure }}-{{ loopEndMeasure }}
        </span>
        <span
          v-if="transposeSemitones !== 0"
          data-testid="score-transpose-badge"
          class="px-2 py-0.5 lg:px-2.5 lg:py-1 rounded-md bg-[#FFEDD5] text-[#9A3412] font-bold tabular-nums shrink-0"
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
        <div
          v-if="renderWindow.windowed"
          class="inline-flex items-center gap-0.5 rounded-md bg-stone-900/7 px-1 py-0.5 lg:px-1.5 lg:py-1 shrink-0"
        >
          <button
            v-if="canSeek && renderWindow.hasPrevWindow"
            type="button"
            class="min-w-[36px] min-h-[36px] lg:min-w-[32px] lg:min-h-[32px] inline-flex items-center justify-center rounded-md text-stone-700 hover:text-stone-950 font-semibold"
            :aria-label="msg.practice.prevWindowBtn"
            @click="emit('seek-measure', renderWindow.prevWindowTargetMeasure)"
          >
            <ChevronLeft class="w-4 h-4" />
          </button>
          <span class="text-[12px] lg:text-[13px] font-semibold text-stone-700 tabular-nums px-0.5">
            {{ msg.practice.windowRangePrefix }}{{ renderWindow.fromMeasure }}-{{ renderWindow.toMeasure }}
          </span>
          <button
            v-if="canSeek && renderWindow.hasNextWindow"
            type="button"
            class="min-w-[36px] min-h-[36px] lg:min-w-[32px] lg:min-h-[32px] inline-flex items-center justify-center rounded-md text-stone-700 hover:text-stone-950 font-semibold"
            :aria-label="msg.practice.nextWindowBtn"
            @click="emit('seek-measure', renderWindow.nextWindowTargetMeasure)"
          >
            <ChevronRight class="w-4 h-4" />
          </button>
        </div>
      </div>

      <div class="flex items-center gap-1 lg:gap-1.5 shrink-0 tabular-nums font-semibold">
        <!-- 五线谱 / 双手简谱 / 瀑布流 一键无缝切换胶囊 -->
        <div
          class="inline-flex flex-nowrap items-center rounded-md bg-stone-900/8 p-0.5 mr-0.5 shrink-0"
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
                : { color: '#57534E' }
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
                : { color: '#57534E' }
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
                : { color: '#57534E' }
            "
            @click="emit('update:notationMode', 'waterfall')"
          >
            {{ msg.practice.notationWaterfallShort }}
          </button>
        </div>

        <span
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md transition-colors whitespace-nowrap"
          :class="[
            correctCount > 0
              ? 'inline-flex bg-[#DCFCE7] text-[#166534]'
              : 'hidden lg:inline-flex bg-stone-900/7 text-stone-700',
          ]"
        >
          {{ msg.practice.scoreHits }} {{ correctCount }}
        </span>
        <span
          class="px-1.5 py-0.5 lg:px-2.5 lg:py-1 rounded-md transition-colors whitespace-nowrap"
          :class="[
            wrongCount > 0
              ? 'inline-flex bg-[#FEE2E2] text-[#991B1B]'
              : 'hidden lg:inline-flex bg-stone-900/7 text-stone-700',
          ]"
        >
          {{ msg.practice.scoreErrors }} {{ wrongCount }}
        </span>
      </div>
    </div>

    <!-- 五线谱 SVG 滚动承载区（大谱架切为单行连续横向滑谱；常规模式短曲自动垂直居中） -->
    <div
      ref="scrollContainerRef"
      class="score-paper-surface osmd-scroll-host hairline-scroll scroll-contain relative flex-1 min-h-0"
      :class="
        isExpanded
          ? 'overflow-x-auto overflow-y-hidden px-3 py-1 flex items-center cursor-grab active:cursor-grabbing'
          : 'overflow-y-auto overflow-x-hidden px-1.5 sm:px-4 py-2 flex flex-col'
      "
      :style="isExpanded && isRotated ? { touchAction: 'none' } : undefined"
      @scroll="updateScrollHint"
      @touchstart="handleTouchStart"
      @touchmove="handleTouchMove"
      @touchend="handleTouchEnd"
      @touchcancel="handleTouchEnd"
      @pointerdown="handlePointerDown"
      @pointermove="handlePointerMove"
      @pointerup="handlePointerUp"
      @pointercancel="handlePointerUp"
      @wheel="handleWheel"
    >
      <div
        v-if="loading || rendering"
        data-testid="score-viewer-loading-overlay"
        class="absolute inset-0 z-10 flex items-center justify-center backdrop-blur-[2px]"
        style="background-color: color-mix(in srgb, var(--paper-bg) 90%, transparent)"
      >
        <StaffRunnerLoader
          size="sm"
          :label="loading ? msg.practice.scoreLoadingLabel : msg.practice.scoreRendering"
        />
      </div>
      <div
        v-if="renderError"
        class="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs"
      >
        {{ renderError }}
      </div>
      <div
        ref="osmdHostRef"
        class="osmd-svg-host"
        :class="
          isExpanded
            ? 'osmd-single-line shrink-0 min-w-full'
            : centerRegularVertically
              ? 'w-full min-h-[160px] my-auto'
              : 'w-full min-h-[160px]'
        "
      />
    </div>

    <!-- 竖屏态：底部暖白纸面渐隐遮罩 -->
    <div
      v-if="hasMoreBelow && !isExpanded"
      class="pointer-events-none absolute inset-x-0 bottom-0 h-8"
      style="background: linear-gradient(to top, var(--paper-bg) 18%, transparent 100%)"
    />

    <!-- 横屏大谱架态：右侧纸面渐隐遮罩，提示右侧仍有连续乐句可左划浏览 -->
    <div
      v-if="hasMoreRight && isExpanded"
      class="pointer-events-none absolute inset-y-0 right-0 top-10 w-10"
      style="background: linear-gradient(to left, var(--paper-bg) 18%, transparent 100%)"
    />
    <!-- 长曲迷你小节定位进度条（>= 16 小节且练习模式下可点击/拖动秒跳小节） -->
    <div
      v-if="score && score.totalMeasures >= 16 && canSeek"
      class="flex items-center gap-2 border-t px-3 lg:px-3.5 shrink-0 select-none"
      :class="isExpanded ? 'h-7 md:h-[1.85rem]' : 'h-8 md:h-[2rem]'"
      :style="{
        backgroundColor: 'var(--paper-header)',
        borderColor: 'var(--rule-editorial)',
      }"
    >
      <span class="text-[12px] lg:text-[13px] font-semibold text-stone-700 tabular-nums shrink-0">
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
          background: `linear-gradient(90deg, #C2410C ${Math.round(((currentMeasureNumber - 1) / Math.max(1, score.totalMeasures - 1)) * 100)}%, rgba(28,25,23,0.14) ${Math.round(((currentMeasureNumber - 1) / Math.max(1, score.totalMeasures - 1)) * 100)}%)`,
        }"
        @input="
          emit('seek-measure', Number(($event.target as HTMLInputElement).value))
        "
      />
    </div>
  </div>
</template>

<style scoped>
.osmd-svg-host:not(.osmd-single-line) :deep(svg) {
  max-width: 100% !important;
  height: auto !important;
}

.osmd-single-line :deep(svg) {
  max-width: none !important;
  display: block;
}
</style>

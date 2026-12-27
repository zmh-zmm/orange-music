import type JSZip from 'jszip';
import { MAX_IMPORT_FILE_BYTES } from '../../config/import-limits';
import type {
  ParsedScore,
  ScoreMeasureMeta,
  ScoreNote,
  ScorePedalEvent,
  ScoreStep,
} from '../types';
import type { MxlWorkerResponse } from './mxl-extract.worker';

export { MAX_IMPORT_FILE_BYTES };

const STEP_TO_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const SEMITONE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const DYNAMICS_VELOCITY_MAP: Record<string, number> = {
  ppp: 30,
  pp: 42,
  p: 54,
  mp: 66,
  mf: 78,
  f: 92,
  ff: 106,
  fff: 116,
  fp: 92,
  sf: 104,
  sfz: 106,
  fz: 104,
  rfz: 104,
};

export function midiToPitchName(midi: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const octave = Math.floor(clamped / 12) - 1;
  const name = SEMITONE_NAMES[clamped % 12];
  return `${name}${octave}`;
}

export function pitchStepToMidi(step: string, alter: number, octave: number): number {
  const semitone = STEP_TO_SEMITONE[step.toUpperCase()] ?? 0;
  return (octave + 1) * 12 + semitone + alter;
}

export const MAX_MXL_ENTRIES = 100;
export const MAX_MXL_XML_BYTES = 20 * 1024 * 1024;

let mxlWorkerSeq = 0;

function extractMxlWithWorkerFallback(file: File, initialBuffer: ArrayBuffer): Promise<string> {
  if (typeof Worker === 'undefined') {
    return extractMusicXmlFromMxlBuffer(initialBuffer);
  }

  return new Promise<string>((resolve, reject) => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./mxl-extract.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      void extractMusicXmlFromMxlBuffer(initialBuffer).then(resolve, reject);
      return;
    }

    const reqId = ++mxlWorkerSeq;
    let settled = false;

    const cleanup = () => {
      if (timer !== null) {
        globalThis.clearTimeout(timer);
      }
      worker?.terminate();
      worker = null;
    };

    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('压缩乐谱 (.mxl) 解压超时，请检查文件体积或格式。'));
    }, 15_000);

    worker.onmessage = (event: MessageEvent<MxlWorkerResponse>) => {
      const data = event.data;
      if (!data || data.id !== reqId || settled) return;
      settled = true;
      cleanup();
      if (data.ok) {
        resolve(data.xml);
      } else {
        reject(new Error(data.error));
      }
    };

    worker.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      // 转移 ArrayBuffer 后 Worker 报错时重读 file.arrayBuffer() 回退主线程安全解压
      void file
        .arrayBuffer()
        .then((freshBuf) => extractMusicXmlFromMxlBuffer(freshBuf))
        .then(resolve, reject);
    };

    try {
      worker.postMessage({ id: reqId, buffer: initialBuffer }, [initialBuffer]);
    } catch {
      if (!settled) {
        settled = true;
        cleanup();
        void file
          .arrayBuffer()
          .then((freshBuf) => extractMusicXmlFromMxlBuffer(freshBuf))
          .then(resolve, reject);
      }
    }
  });
}

/**
 * 从本地 File 对象（.musicxml / .xml / .mxl）读取并解压提取 MusicXML 字符串
 */
export async function readMusicXmlFromFile(file: File): Promise<string> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('乐谱文件体积超出 10 MB 上限，请选用更精简的乐谱。');
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mxl')) {
    const buffer = await file.arrayBuffer();
    return await extractMxlWithWorkerFallback(file, buffer);
  }
  return await file.text();
}

function parseContainerRootPath(containerXml: string): string | null {
  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(containerXml, 'application/xml');
    const rootfile = doc.querySelector('rootfile');
    const fullPath = rootfile?.getAttribute('full-path');
    if (fullPath) return fullPath;
  }
  const match = containerXml.match(/<rootfile\b[^>]*\bfull-path\s*=\s*["']([^"']+)["']/i);
  return match?.[1] ?? null;
}

/**
 * 解压 .mxl 二进制包并提取核心 MusicXML 文档（含防 ZIP 炸弹体积与条目上限校验，兼容主线程与 Web Worker）
 */
export async function extractMusicXmlFromMxlBuffer(buffer: ArrayBuffer): Promise<string> {
  if (buffer.byteLength > MAX_IMPORT_FILE_BYTES) {
    throw new Error('压缩乐谱文件 (.mxl) 超出 10 MB 上限。');
  }
  const { default: JSZipRuntime } = await import('jszip');
  const zip = await JSZipRuntime.loadAsync(buffer);
  const allEntries = Object.entries(zip.files);
  if (allEntries.length > MAX_MXL_ENTRIES) {
    throw new Error('压缩乐谱 (.mxl) 条目数量异常，已中止解压。');
  }

  const readCheckedXmlText = async (entry: JSZip.JSZipObject): Promise<string> => {
    const xml = await entry.async('text');
    if (xml.length > MAX_MXL_XML_BYTES) {
      throw new Error('解压后的 MusicXML 文档超出 20 MB 安全上限。');
    }
    return xml;
  };

  const containerFile = zip.file('META-INF/container.xml');
  if (containerFile) {
    const containerXml = await readCheckedXmlText(containerFile);
    const fullPath = parseContainerRootPath(containerXml);
    if (fullPath) {
      const target = zip.file(fullPath);
      if (target) {
        return await readCheckedXmlText(target);
      }
    }
  }

  for (const [name, entry] of allEntries) {
    if (
      !entry.dir &&
      !name.startsWith('META-INF/') &&
      (name.endsWith('.musicxml') || name.endsWith('.xml'))
    ) {
      return await readCheckedXmlText(entry);
    }
  }

  throw new Error('压缩包 (.mxl) 中未找到有效的 MusicXML 乐谱文件。');
}

function getDirectChildText(el: Element, tagName: string): string | null {
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i];
    if (child.tagName === tagName) {
      return child.textContent?.trim() ?? null;
    }
  }
  return null;
}

function hasDirectChild(el: Element, tagName: string): boolean {
  for (let i = 0; i < el.children.length; i++) {
    if (el.children[i].tagName === tagName) return true;
  }
  return false;
}

function extractDynamicsVelocity(directionEl: Element): number | undefined {
  const dynEl = directionEl.querySelector('direction-type > dynamics');
  if (!dynEl) return undefined;
  for (let i = 0; i < dynEl.children.length; i++) {
    const tag = dynEl.children[i].tagName.toLowerCase();
    if (tag in DYNAMICS_VELOCITY_MAP) {
      return DYNAMICS_VELOCITY_MAP[tag];
    }
  }
  return undefined;
}

function extractPedalType(directionEl: Element): 'start' | 'change' | 'stop' | undefined {
  const pedalEl = directionEl.querySelector('direction-type > pedal');
  if (!pedalEl) return undefined;
  const raw = (pedalEl.getAttribute('type') || '').toLowerCase();
  if (raw === 'start' || raw === 'resume') return 'start';
  if (raw === 'change') return 'change';
  if (raw === 'stop' || raw === 'discontinue') return 'stop';
  return undefined;
}

function clampBpm(raw: number): number {
  return Math.max(24, Math.min(240, raw));
}

export interface ParseMusicXmlOptions {
  id?: string;
  titleOverride?: string;
  composerOverride?: string;
  targetBpmOverride?: number;
}

/**
 * 解析标准 MusicXML 字符串为统一钢琴时间轴结构 ParsedScore
 * 支持：
 * - 连音 `<time-modification>` 与弱起小节精准拍点计算（零漂移）
 * - 分段变速 Tempo Map（`<sound tempo>`）精确时间秒数换算
 * - 原谱强弱 `<dynamics>` 与踏板 `<pedal>` 记号提取
 * - 1-based 小节索引表 `measures: ScoreMeasureMeta[]`（严格与 OSMD 线性渲染对齐）
 */
export function parseMusicXml(
  musicXml: string,
  options: ParseMusicXmlOptions = {}
): ParsedScore {
  const parser = new DOMParser();
  const doc = parser.parseFromString(musicXml, 'application/xml');

  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('MusicXML 解析失败：XML 格式不合法。');
  }

  const scoreRoot = doc.querySelector('score-partwise');
  if (!scoreRoot) {
    throw new Error('暂仅支持 score-partwise 格式的 MusicXML 乐谱。');
  }

  const workTitle =
    doc.querySelector('work > work-title')?.textContent?.trim() ||
    doc.querySelector('movement-title')?.textContent?.trim() ||
    '未命名曲目';

  const creator =
    doc.querySelector('identification > creator[type="composer"]')?.textContent?.trim() ||
    doc.querySelector('identification > creator')?.textContent?.trim() ||
    'Public Domain / Studio';

  const soundWithTempo = doc.querySelector('sound[tempo]');
  const parsedTempo = soundWithTempo
    ? Number.parseFloat(soundWithTempo.getAttribute('tempo') || '')
    : Number.NaN;
  const targetBpm =
    options.targetBpmOverride ??
    (Number.isFinite(parsedTempo) && parsedTempo > 15 ? Math.round(clampBpm(parsedTempo)) : 92);

  let initialBeats = 4;
  let initialBeatType = 4;
  let keySignatureFifths = 0;
  let maxMeasureCount = 0;

  const rawNotes: Array<Omit<ScoreNote, 'stepIndex' | 'startTimeSec' | 'durationSec'>> = [];
  const rawTempoChanges: Array<{ beat: number; bpm: number }> = [];
  const rawDynamicEvents: Array<{ beat: number; velocity: number }> = [];
  const rawPedalEvents: Array<Omit<ScorePedalEvent, 'startTimeSec'>> = [];
  const measureBaseList: Array<{
    measureIndex: number;
    measureNumber: number;
    startBeat: number;
    endBeat: number;
    beats: number;
    beatType: number;
  }> = [];

  const parts = Array.from(scoreRoot.children).filter((el) => el.tagName === 'part');
  let sawAnyExplicitDivisions = false;

  parts.forEach((partEl, partIndex) => {
    const measures = Array.from(partEl.children).filter((el) => el.tagName === 'measure');
    if (measures.length > maxMeasureCount) {
      maxMeasureCount = measures.length;
    }

    let divisions = 1;
    let measureBeatOffset = 0;
    let runningBeats = 4;
    let runningBeatType = 4;
    let partTransposeSemitones = 0;
    const staffTransposeMap = new Map<number, number>();

    measures.forEach((measureEl, measureIdx) => {
      // 与 OSMD drawFromMeasureNumber / MinMeasureToDrawIndex 严格对齐：使用 1-based 顺序小节号
      const measureNumber = measureIdx + 1;
      const isImplicitPickup = measureEl.getAttribute('implicit') === 'yes';

      const attrs = Array.from(measureEl.children).filter((c) => c.tagName === 'attributes');
      for (const attr of attrs) {
        const divText = getDirectChildText(attr, 'divisions');
        if (divText !== null) {
          const d = Number.parseFloat(divText);
          if (!Number.isFinite(d) || d <= 0) {
            throw new Error('MusicXML 解析失败：<divisions> 时值基准必须为大于 0 的有限正数。');
          }
          sawAnyExplicitDivisions = true;
          divisions = d;
        }
        const timeEl = attr.querySelector('time');
        if (timeEl) {
          const b = Number.parseInt(getDirectChildText(timeEl, 'beats') || String(runningBeats), 10);
          const bt = Number.parseInt(
            getDirectChildText(timeEl, 'beat-type') || String(runningBeatType),
            10
          );
          if (b > 0) runningBeats = b;
          if (bt > 0) runningBeatType = bt;
          if (partIndex === 0 && measureIdx === 0) {
            initialBeats = runningBeats;
            initialBeatType = runningBeatType;
          }
        }
        const keyEl = attr.querySelector('key');
        if (keyEl && partIndex === 0 && measureIdx === 0) {
          const f = Number.parseInt(getDirectChildText(keyEl, 'fifths') || '0', 10);
          if (Number.isFinite(f)) keySignatureFifths = f;
        }
        const transposeEls = Array.from(attr.children).filter(
          (c) => c.tagName === 'transpose'
        );
        for (const transEl of transposeEls) {
          const chromatic = Number.parseFloat(getDirectChildText(transEl, 'chromatic') || '0');
          const octaveChange = Number.parseFloat(
            getDirectChildText(transEl, 'octave-change') || '0'
          );
          const totalShift = Math.round(
            (Number.isFinite(chromatic) ? chromatic : 0) +
              (Number.isFinite(octaveChange) ? octaveChange : 0) * 12
          );
          const staffAttr = transEl.getAttribute('number');
          const targetStaff = staffAttr ? Number.parseInt(staffAttr, 10) : Number.NaN;
          if (Number.isFinite(targetStaff) && targetStaff > 0) {
            staffTransposeMap.set(targetStaff, totalShift);
          } else {
            partTransposeSemitones = totalShift;
            staffTransposeMap.clear();
          }
        }
      }

      let cursorTicks = 0;
      let lastNonChordStartTicks = 0;
      let maxCursorTicks = 0;

      for (let i = 0; i < measureEl.children.length; i++) {
        const child = measureEl.children[i];
        if (child.tagName === 'backup') {
          const dur = Number.parseFloat(getDirectChildText(child, 'duration') || '0') || 0;
          cursorTicks = Math.max(0, cursorTicks - dur);
          continue;
        }
        if (child.tagName === 'forward') {
          const dur = Number.parseFloat(getDirectChildText(child, 'duration') || '0') || 0;
          cursorTicks += dur;
          if (cursorTicks > maxCursorTicks) maxCursorTicks = cursorTicks;
          continue;
        }
        if (child.tagName === 'direction') {
          const offsetText = getDirectChildText(child, 'offset');
          const offsetTicks = offsetText ? Number.parseFloat(offsetText) || 0 : 0;
          const dirBeat = Math.max(0, measureBeatOffset + (cursorTicks + offsetTicks) / divisions);

          if (!options.targetBpmOverride) {
            const soundEl = child.querySelector('sound[tempo]');
            const tRaw = soundEl ? Number.parseFloat(soundEl.getAttribute('tempo') || '') : Number.NaN;
            if (Number.isFinite(tRaw) && tRaw > 15) {
              rawTempoChanges.push({ beat: dirBeat, bpm: clampBpm(tRaw) });
            }
          }

          const dynVel = extractDynamicsVelocity(child);
          if (dynVel !== undefined) {
            rawDynamicEvents.push({ beat: dirBeat, velocity: dynVel });
          }

          const pedType = extractPedalType(child);
          if (pedType) {
            rawPedalEvents.push({
              type: pedType,
              beatStart: dirBeat,
              measureNumber,
            });
          }
          continue;
        }

        if (child.tagName !== 'note') {
          continue;
        }

        const isGrace = hasDirectChild(child, 'grace');
        const isChord = hasDirectChild(child, 'chord');
        const isRest = hasDirectChild(child, 'rest');
        const durationTicks = isGrace
          ? 0
          : Number.parseFloat(getDirectChildText(child, 'duration') || '0') || 0;

        const startTicks = isChord ? lastNonChordStartTicks : cursorTicks;
        if (!isChord) {
          lastNonChordStartTicks = startTicks;
          cursorTicks += durationTicks;
          if (cursorTicks > maxCursorTicks) maxCursorTicks = cursorTicks;
        }

        if (isRest || isGrace) {
          continue;
        }

        const pitchEl = Array.from(child.children).find((c) => c.tagName === 'pitch');
        if (!pitchEl) continue;

        const step = getDirectChildText(pitchEl, 'step') || 'C';
        const rawAlter = Number.parseFloat(getDirectChildText(pitchEl, 'alter') || '0');
        const alter = Number.isFinite(rawAlter) ? rawAlter : 0;
        const rawOctave = Number.parseInt(getDirectChildText(pitchEl, 'octave') || '4', 10);
        if (!Number.isFinite(rawOctave)) {
          continue;
        }

        const staffText = getDirectChildText(child, 'staff');
        const staff = staffText ? Number.parseInt(staffText, 10) || 1 : partIndex > 0 ? 2 : 1;
        const transposeShift = staffTransposeMap.get(staff) ?? partTransposeSemitones;
        const rawMidi = pitchStepToMidi(step, alter, rawOctave) + transposeShift;
        if (!Number.isFinite(rawMidi) || rawMidi < 0 || rawMidi > 127) {
          continue;
        }

        let midi = Math.round(rawMidi);
        while (midi < 21) midi += 12;
        while (midi > 108) midi -= 12;
        midi = Math.max(21, Math.min(108, midi));

        const tieStop =
          Array.from(child.children).some(
            (c) => c.tagName === 'tie' && c.getAttribute('type') === 'stop'
          ) ||
          Array.from(child.querySelectorAll('notations > tied')).some(
            (t) => t.getAttribute('type') === 'stop'
          );

        if (tieStop) {
          continue;
        }

        const voice = Number.parseInt(getDirectChildText(child, 'voice') || '1', 10) || 1;
        const hand: 'left' | 'right' =
          parts.length > 1
            ? partIndex === 0
              ? 'right'
              : 'left'
            : staff === 2
              ? 'left'
              : staff === 1
                ? 'right'
                : midi < 60
                  ? 'left'
                  : 'right';

        const beatStart = measureBeatOffset + startTicks / divisions;
        const durationBeats = Math.max(0.04, durationTicks / divisions);

        rawNotes.push({
          id: `n-${partIndex}-${measureIdx}-${rawNotes.length}`,
          midi,
          pitchName: midiToPitchName(midi),
          measureIndex: measureIdx,
          measureNumber,
          beatStart,
          durationBeats,
          hand,
          voice,
          staff,
        });
      }

      const nominalMeasureBeats = runningBeats * (4 / runningBeatType);
      const actualMeasureBeats =
        maxCursorTicks > 0 ? maxCursorTicks / divisions : nominalMeasureBeats;
      const isPickup =
        measureIdx === 0 && (isImplicitPickup || actualMeasureBeats < nominalMeasureBeats - 0.01);
      const measureBeatLength = isPickup
        ? actualMeasureBeats
        : Math.max(actualMeasureBeats, nominalMeasureBeats);

      if (!measureBaseList[measureIdx]) {
        measureBaseList[measureIdx] = {
          measureIndex: measureIdx,
          measureNumber,
          startBeat: measureBeatOffset,
          endBeat: measureBeatOffset + measureBeatLength,
          beats: runningBeats,
          beatType: runningBeatType,
        };
      }

      measureBeatOffset += measureBeatLength;
    });
  });

  if (!sawAnyExplicitDivisions && rawNotes.length > 0) {
    console.warn('[parseMusicXml] Missing explicit <divisions>, falling back to default divisions=1');
  }

  for (let mIdx = 0; mIdx < maxMeasureCount; mIdx++) {
    if (!measureBaseList[mIdx]) {
      const prev = measureBaseList[mIdx - 1];
      const beats = prev?.beats ?? initialBeats;
      const beatType = prev?.beatType ?? initialBeatType;
      const startBeat = prev?.endBeat ?? 0;
      const nominalLen = beats * (4 / beatType);
      measureBaseList[mIdx] = {
        measureIndex: mIdx,
        measureNumber: mIdx + 1,
        startBeat,
        endBeat: startBeat + nominalLen,
        beats,
        beatType,
      };
    }
  }

  // 构建分段 Tempo Map（按 beat 累加真实物理秒数）
  rawTempoChanges.sort((a, b) => a.beat - b.beat);
  const tempoSegments: Array<{ startBeat: number; startSec: number; bpm: number }> = [
    { startBeat: 0, startSec: 0, bpm: targetBpm },
  ];

  for (const tc of rawTempoChanges) {
    const prev = tempoSegments[tempoSegments.length - 1];
    if (Math.abs(tc.beat - prev.startBeat) <= 0.01) {
      prev.bpm = tc.bpm;
      continue;
    }
    const deltaBeats = tc.beat - prev.startBeat;
    const elapsedSec = (deltaBeats * 60) / prev.bpm;
    tempoSegments.push({
      startBeat: tc.beat,
      startSec: prev.startSec + elapsedSec,
      bpm: tc.bpm,
    });
  }

  const beatToSec = (beat: number): number => {
    const safeBeat = Math.max(0, beat);
    let segIdx = 0;
    for (let i = 1; i < tempoSegments.length; i++) {
      if (tempoSegments[i].startBeat <= safeBeat + 1e-6) {
        segIdx = i;
      } else {
        break;
      }
    }
    const seg = tempoSegments[segIdx];
    return seg.startSec + ((safeBeat - seg.startBeat) * 60) / seg.bpm;
  };

  const getBpmAtBeat = (beat: number): number => {
    let active = targetBpm;
    for (const seg of tempoSegments) {
      if (seg.startBeat <= beat + 0.02) {
        active = seg.bpm;
      } else {
        break;
      }
    }
    return Math.round(active);
  };

  // 为每个音符匹配对应位置的强弱记号力度
  rawDynamicEvents.sort((a, b) => a.beat - b.beat);
  rawNotes.sort((a, b) => {
    if (Math.abs(a.beatStart - b.beatStart) > 0.005) {
      return a.beatStart - b.beatStart;
    }
    return a.midi - b.midi;
  });

  let dynCursor = 0;
  let activeDynVel: number | undefined;

  const steps: ScoreStep[] = [];
  const notes: ScoreNote[] = [];
  const EPSILON_BEAT = 0.012;

  for (const raw of rawNotes) {
    while (
      dynCursor < rawDynamicEvents.length &&
      rawDynamicEvents[dynCursor].beat <= raw.beatStart + 0.015
    ) {
      activeDynVel = rawDynamicEvents[dynCursor].velocity;
      dynCursor++;
    }

    const startTimeSec = beatToSec(raw.beatStart);
    const endTimeSec = beatToSec(raw.beatStart + raw.durationBeats);
    const durationSec = Math.max(0.04, endTimeSec - startTimeSec);

    let lastStep = steps[steps.length - 1];
    if (!lastStep || Math.abs(raw.beatStart - lastStep.beatStart) > EPSILON_BEAT) {
      lastStep = {
        stepIndex: steps.length,
        beatStart: raw.beatStart,
        startTimeSec,
        measureIndex: raw.measureIndex,
        measureNumber: raw.measureNumber,
        notes: [],
      };
      steps.push(lastStep);
    }

    const scoreNote: ScoreNote = {
      ...raw,
      startTimeSec,
      durationSec,
      ...(activeDynVel !== undefined ? { dynamicVelocity: activeDynVel } : {}),
      stepIndex: lastStep.stepIndex,
    };
    lastStep.notes.push(scoreNote);
    notes.push(scoreNote);
  }

  if (maxMeasureCount <= 0 || steps.length === 0) {
    throw new Error('MusicXML 文件中未检测到有效音符，已拒绝导入空谱。');
  }

  // 构建 1..totalMeasures 小节索引表
  const stepBoundsByMeasure = new Map<number, { first: number; last: number }>();
  for (const step of steps) {
    const cur = stepBoundsByMeasure.get(step.measureNumber);
    if (!cur) {
      stepBoundsByMeasure.set(step.measureNumber, {
        first: step.stepIndex,
        last: step.stepIndex,
      });
    } else {
      cur.last = step.stepIndex;
    }
  }

  const measuresMeta: ScoreMeasureMeta[] = measureBaseList.map((mb) => {
    const bounds = stepBoundsByMeasure.get(mb.measureNumber);
    return {
      measureIndex: mb.measureIndex,
      measureNumber: mb.measureNumber,
      startBeat: mb.startBeat,
      endBeat: mb.endBeat,
      beats: mb.beats,
      beatType: mb.beatType,
      bpm: getBpmAtBeat(mb.startBeat),
      firstStepIndex: bounds?.first ?? -1,
      lastStepIndex: bounds?.last ?? -1,
    };
  });

  // 归一化原谱踏板事件
  rawPedalEvents.sort((a, b) => a.beatStart - b.beatStart);
  const pedalEvents: ScorePedalEvent[] = [];
  for (const pe of rawPedalEvents) {
    const last = pedalEvents[pedalEvents.length - 1];
    if (last && Math.abs(last.beatStart - pe.beatStart) < 0.01 && last.type === pe.type) {
      continue;
    }
    pedalEvents.push({
      ...pe,
      startTimeSec: beatToSec(pe.beatStart),
    });
  }

  const lastNote = notes[notes.length - 1];
  const lastMeasureEnd = measuresMeta[measuresMeta.length - 1]?.endBeat ?? 0;
  const totalBeats = Math.max(
    lastMeasureEnd,
    lastNote ? lastNote.beatStart + lastNote.durationBeats : 0
  );
  const durationSec = beatToSec(totalBeats);

  return {
    id: options.id || `score-${Date.now()}`,
    title: options.titleOverride || workTitle,
    composer: options.composerOverride || creator,
    targetBpm,
    timeSignature: { beats: initialBeats, beatType: initialBeatType },
    keySignatureFifths,
    totalMeasures: maxMeasureCount,
    totalBeats,
    durationSec,
    measures: measuresMeta,
    ...(pedalEvents.length > 0 ? { pedalEvents } : {}),
    notes,
    steps,
    musicXml,
  };
}

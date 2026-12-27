/**
 * 纯 TS 罗马数字难度映射与自导入声纹唱片封面生成器（零 DOM / Vue 依赖）
 */

export type RomanDifficulty = 'I' | 'II' | 'III' | 'IV' | 'V';

export interface ProceduralCoverCurve {
  pathData: string;
  amp: number;
  freq: number;
  phase: number;
  opacity: number;
}

export interface ProceduralCoverMeta {
  bgFrom: string;
  bgTo: string;
  accentHex: string;
  opusBadge: string;
  curves: ProceduralCoverCurve[];
}

const ROMAN_LEVELS: readonly RomanDifficulty[] = ['I', 'II', 'III', 'IV', 'V'];

const MINERAL_PALETTES: ReadonlyArray<{
  bgFrom: string;
  bgTo: string;
  accentHex: string;
}> = [
  { bgFrom: '#1D2B3A', bgTo: '#0F1722', accentHex: '#4F778E' }, // Deep Lapis Slate
  { bgFrom: '#2E231D', bgTo: '#17110E', accentHex: '#B4693E' }, // Roasted Sienna
  { bgFrom: '#1F2F28', bgTo: '#0F1A15', accentHex: '#52826B' }, // Malachite Pine
  { bgFrom: '#2C2233', bgTo: '#15101B', accentHex: '#8E6B9E' }, // Plum Obsidian
  { bgFrom: '#2A2820', bgTo: '#14130E', accentHex: '#A68854' }, // Warm Bronze Umber
  { bgFrom: '#192D32', bgTo: '#0C171B', accentHex: '#4B838E' }, // Baltic Teal
];

function fnv1aHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * 将数字难度（1..5）映射为克制优雅的罗马数字徽章 `'I'..'V'`
 */
export function levelToRoman(level?: number): RomanDifficulty {
  const num = Number.isFinite(level) ? Math.round(level as number) : 3;
  const clamped = Math.max(1, Math.min(5, num));
  return ROMAN_LEVELS[clamped - 1];
}

/**
 * 为本地自导入乐谱（或程序生成关卡）确定性合成矿物质色盘与抽象声纹曲线封面元数据
 */
export function generateProceduralCoverMeta(input: {
  id: string;
  title: string;
  keyFifths?: number;
  bpm?: number;
  measures?: number;
  format?: 'musicxml' | 'midi';
}): ProceduralCoverMeta {
  const seed = fnv1aHash(`${input.id}::${input.title}`);
  const palette = MINERAL_PALETTES[seed % MINERAL_PALETTES.length];

  const curves: ProceduralCoverCurve[] = [];
  const curveCount = 4;
  for (let c = 0; c < curveCount; c++) {
    const subSeed = fnv1aHash(`${seed}-${c}`);
    const baseY = 58 + c * 26;
    const amp = 10 + (subSeed % 16);
    const freq = 1 + ((subSeed >> 4) % 3);
    const phase = ((subSeed >> 8) % 628) / 100;
    const opacity = Number((0.18 + c * 0.08).toFixed(2));

    const pts: string[] = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const x = Math.round((i / steps) * 200);
      const rad = (i / steps) * Math.PI * 2 * freq + phase;
      const y = Number((baseY + Math.sin(rad) * amp).toFixed(1));
      pts.push(i === 0 ? `M ${x} ${y}` : `L ${x} ${y}`);
    }

    curves.push({
      pathData: pts.join(' '),
      amp,
      freq,
      phase,
      opacity,
    });
  }

  const formatPrefix = input.format === 'midi' ? 'MIDI' : 'XML';
  const bars = input.measures && input.measures > 0 ? `${input.measures}M` : '';
  const bpm = input.bpm && input.bpm > 0 ? `${Math.round(input.bpm)}B` : '';
  const opusBadge = bars
    ? `${formatPrefix} · ${bars}`
    : bpm
      ? `${formatPrefix} · ${bpm}`
      : `${formatPrefix} · LIB`;

  return {
    bgFrom: palette.bgFrom,
    bgTo: palette.bgTo,
    accentHex: palette.accentHex,
    opusBadge,
    curves,
  };
}

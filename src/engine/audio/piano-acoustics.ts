/**
 * 声学钢琴物理建模与复音管理纯计算模块（零 DOM / Vue 依赖，100% 可单元测试）
 */

export type VelocityLayerId = 'soft' | 'medium' | 'loud';

export interface VelocityLayerWeight {
  layer: VelocityLayerId;
  weight: number;
}

export interface PianoReleaseSpec {
  releaseSec: number;
  undamped: boolean;
}

export interface ActiveVoiceMeta {
  midi: number;
  startedAt: number;
  velocity: number;
  /** 琴键是否仍处于按下未松开状态 */
  held: boolean;
  /** 是否因松键后踩着延音踏板而保留延音 */
  sustained: boolean;
  /** 是否已进入松键衰减释放阶段 */
  released: boolean;
}

/** 兼顾移动端 Safari 与桌面浏览器稳定不卡顿的最大并发声部软上限 */
export const MAX_ACTIVE_VOICES = 56;

/** 三角钢琴高音无制音器起始音高：F6 (MIDI 89) 及以上 */
export const UNDAMPED_TREBLE_MIN_MIDI = 89;

const LAYER_ORDER: Record<VelocityLayerId, number> = {
  soft: 0,
  medium: 1,
  loud: 2,
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function findNearestAvailableLayer(
  target: VelocityLayerId,
  availableLayers: readonly VelocityLayerId[]
): VelocityLayerId {
  if (availableLayers.includes(target)) return target;
  let best = availableLayers[0];
  let bestDist = Math.abs(LAYER_ORDER[best] - LAYER_ORDER[target]);
  for (let i = 1; i < availableLayers.length; i++) {
    const candidate = availableLayers[i];
    const dist = Math.abs(LAYER_ORDER[candidate] - LAYER_ORDER[target]);
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * 3 力度层等功率（Equal-Power cos/sin）交叉淡变混合计算
 * - vel <= 42: 100% soft
 * - 42 < vel < 64: soft <-> medium 等功率平滑过渡 (w1^2 + w2^2 = 1)
 * - 64 <= vel <= 92: 100% medium
 * - 92 < vel < 112: medium <-> loud 等功率平滑过渡 (w1^2 + w2^2 = 1)
 * - vel >= 112: 100% loud
 * 若部分增强层尚未加载完毕，自动安全降级至最近已就绪层并维持总能量恒定。
 */
export function resolveVelocityLayerMix(
  velocity: number,
  availableLayers: readonly VelocityLayerId[]
): VelocityLayerWeight[] {
  if (availableLayers.length === 0) return [];

  const vel = clamp(velocity, 1, 127);
  let ideal: VelocityLayerWeight[];

  if (vel <= 42) {
    ideal = [{ layer: 'soft', weight: 1 }];
  } else if (vel < 64) {
    const t = (vel - 42) / (64 - 42);
    const angle = t * Math.PI * 0.5;
    ideal = [
      { layer: 'soft', weight: Math.cos(angle) },
      { layer: 'medium', weight: Math.sin(angle) },
    ];
  } else if (vel <= 92) {
    ideal = [{ layer: 'medium', weight: 1 }];
  } else if (vel < 112) {
    const t = (vel - 92) / (112 - 92);
    const angle = t * Math.PI * 0.5;
    ideal = [
      { layer: 'medium', weight: Math.cos(angle) },
      { layer: 'loud', weight: Math.sin(angle) },
    ];
  } else {
    ideal = [{ layer: 'loud', weight: 1 }];
  }

  const merged = new Map<VelocityLayerId, number>();
  for (const item of ideal) {
    const resolved = findNearestAvailableLayer(item.layer, availableLayers);
    const prevSq = merged.get(resolved) ?? 0;
    merged.set(resolved, prevSq + item.weight * item.weight);
  }

  const entries = Array.from(merged.entries()).map(([layer, energy]) => ({
    layer,
    weight: Math.sqrt(energy),
  }));

  if (entries.length === 1) {
    return [{ layer: entries[0].layer, weight: 1 }];
  }

  const norm = Math.sqrt(entries.reduce((acc, item) => acc + item.weight * item.weight, 0));
  if (norm <= 0) {
    return [{ layer: entries[0].layer, weight: 1 }];
  }

  return entries
    .map((item) => ({
      layer: item.layer,
      weight: item.weight / norm,
    }))
    .filter((item) => item.weight > 0.005);
}

/**
 * 分音域声学钢琴制音阻尼曲线：
 * - 非大钢琴音色保持适中统一释音（0.32s）
 * - 低音区 (MIDI < 48)：粗弦惯性与宽大毛毡，0.46s -> 0.36s 线性递减
 * - 中音区 (48 <= MIDI < 89)：清晰干脆，0.34s -> 0.16s 线性递减
 * - 高音无制音器区 (MIDI >= 89, F6–C8)：undamped = true，松键保留自然飘散余韵
 */
export function computePianoReleaseSpec(
  midi: number,
  isGrandPiano: boolean
): PianoReleaseSpec {
  if (!isGrandPiano) {
    return { releaseSec: 0.32, undamped: false };
  }

  if (midi >= UNDAMPED_TREBLE_MIN_MIDI) {
    return { releaseSec: 0, undamped: true };
  }

  if (midi < 48) {
    const t = clamp((midi - 21) / (47 - 21), 0, 1);
    return {
      releaseSec: Number((0.46 - 0.1 * t).toFixed(4)),
      undamped: false,
    };
  }

  const t = clamp((midi - 48) / (88 - 48), 0, 1);
  return {
    releaseSec: Number((0.34 - 0.18 * t).toFixed(4)),
    undamped: false,
  };
}

/**
 * 演奏者视角立体声场（Player Perspective Stereo Field）：
 * A0 (21) -> -0.24 (微偏左), C4 (60) -> 0 (居中), C8 (108) -> +0.24 (微偏右)
 */
export function computePlayerStereoPan(midi: number): number {
  const clamped = clamp(midi, 21, 108);
  if (clamped === 60) return 0;
  if (clamped < 60) {
    return Number((((clamped - 60) / (60 - 21)) * 0.24).toFixed(4));
  }
  return Number((((clamped - 60) / (108 - 60)) * 0.24).toFixed(4));
}

/**
 * 智能复音抢占淘汰策略（Voice Stealing）：
 * 优先淘汰已进入释音期或已松键处于延音状态的中音声部，
 * 最大限度保护正在按住（或活跃）的最低低音根音与最高主旋律声部。
 */
export function pickVoiceIndexToSteal(voices: readonly ActiveVoiceMeta[]): number | null {
  if (voices.length === 0) return null;

  const heldVoices = voices.filter((v) => v.held && !v.released);
  const activePool =
    heldVoices.length > 0 ? heldVoices : voices.filter((v) => !v.released);

  let lowestEdgeMidi: number | null = null;
  let highestEdgeMidi: number | null = null;
  for (const v of activePool) {
    if (lowestEdgeMidi === null || v.midi < lowestEdgeMidi) lowestEdgeMidi = v.midi;
    if (highestEdgeMidi === null || v.midi > highestEdgeMidi) highestEdgeMidi = v.midi;
  }

  let bestIndex = 0;
  let bestBucket = Infinity;
  let bestScore = Infinity;

  for (let i = 0; i < voices.length; i++) {
    const v = voices[i];
    const isProtectedEdge =
      lowestEdgeMidi !== null &&
      highestEdgeMidi !== null &&
      (v.midi === lowestEdgeMidi || v.midi === highestEdgeMidi);

    let bucket: number;
    if (v.released) {
      bucket = 0;
    } else if (!v.held && !isProtectedEdge) {
      // 最优先抢占已松键（含延音踏板中）的中音声部
      bucket = v.sustained ? 1 : 1;
    } else if (!v.held && isProtectedEdge) {
      bucket = 2;
    } else if (v.held && !isProtectedEdge) {
      bucket = 3;
    } else {
      bucket = 4;
    }

    const ageAndDynScore = v.startedAt + v.velocity * 0.05;
    if (bucket < bestBucket || (bucket === bestBucket && ageAndDynScore < bestScore)) {
      bestBucket = bucket;
      bestScore = ageAndDynScore;
      bestIndex = i;
    }
  }

  return bestIndex;
}

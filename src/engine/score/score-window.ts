/**
 * 长难曲分窗安全渲染计算（纯 TS，零 DOM/Vue 依赖）
 * - 短曲（<= 40 小节）：整曲完整渲染
 * - 长曲（> 40 小节）在默认模式与横屏单行大谱架模式下统一启用分窗：
 *   1. 若开启 A-B 循环且跨度 <= 32 小节，优先精准锁定循环区间（前后各留 1 小节缓冲，整体不越界）
 *   2. 若开启 A-B 循环且跨度 > 32 小节，严格锁定在 [loopStart, loopEnd] 内以 loopStart 为原点子分页
 *   3. 否则切分为每窗 <= 24 小节（步长 22、重叠 2 小节）的安全视窗，确保常规与移动端均不爆 SVG DOM 上限
 */

export interface ScoreWindowInput {
  totalMeasures: number;
  currentMeasure: number;
  isExpandedSingleLine?: boolean;
  loopEnabled?: boolean;
  loopStartMeasure?: number;
  loopEndMeasure?: number;
  windowSize?: number;
  longScoreThreshold?: number;
  overlapMeasures?: number;
}

export interface ScoreRenderWindow {
  windowed: boolean;
  fromMeasure: number;
  toMeasure: number;
  windowIndex: number;
  totalWindows: number;
  hasPrevWindow: boolean;
  hasNextWindow: boolean;
  prevWindowTargetMeasure: number;
  nextWindowTargetMeasure: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function computeScoreRenderWindow(input: ScoreWindowInput): ScoreRenderWindow {
  const total = Math.max(1, Math.round(input.totalMeasures));
  const cur = clamp(Math.round(input.currentMeasure || 1), 1, total);
  const threshold = Math.max(16, input.longScoreThreshold ?? 40);
  const windowSize = clamp(input.windowSize ?? 24, 8, 32);
  const overlap = clamp(input.overlapMeasures ?? 2, 0, Math.floor(windowSize / 3));
  const stride = Math.max(4, windowSize - overlap);

  if (total <= threshold) {
    return {
      windowed: false,
      fromMeasure: 1,
      toMeasure: total,
      windowIndex: 0,
      totalWindows: 1,
      hasPrevWindow: false,
      hasNextWindow: false,
      prevWindowTargetMeasure: 1,
      nextWindowTargetMeasure: total,
    };
  }

  // 开启 A-B 循环时：<= 32 小节单窗锁定循环区间；> 32 小节在 [loopStart, loopEnd] 内做局部子分页
  if (
    input.loopEnabled &&
    input.loopStartMeasure !== undefined &&
    input.loopEndMeasure !== undefined
  ) {
    const loopStart = clamp(Math.round(input.loopStartMeasure), 1, total);
    const loopEnd = clamp(Math.round(input.loopEndMeasure), loopStart, total);
    const loopSpan = loopEnd - loopStart + 1;
    if (loopSpan <= 32) {
      const pad = loopSpan <= windowSize - 2 ? 1 : 0;
      const fromMeasure = Math.max(1, loopStart - pad);
      const toMeasure = Math.min(total, loopEnd + pad);
      return {
        windowed: true,
        fromMeasure,
        toMeasure,
        windowIndex: 0,
        totalWindows: 1,
        hasPrevWindow: false,
        hasNextWindow: false,
        prevWindowTargetMeasure: fromMeasure,
        nextWindowTargetMeasure: fromMeasure,
      };
    }

    const loopCurOffset = clamp(cur, loopStart, loopEnd) - loopStart;
    const totalWindows = Math.max(
      1,
      Math.ceil(Math.max(1, loopSpan - overlap) / stride)
    );
    const windowIndex = clamp(Math.floor(loopCurOffset / stride), 0, totalWindows - 1);
    const fromMeasure = loopStart + windowIndex * stride;
    const toMeasure = Math.min(loopEnd, fromMeasure + windowSize - 1);
    const hasPrevWindow = windowIndex > 0 && fromMeasure > loopStart;
    const hasNextWindow = windowIndex < totalWindows - 1 && toMeasure < loopEnd;

    const prevWindowTargetMeasure = hasPrevWindow
      ? Math.max(loopStart, loopStart + (windowIndex - 1) * stride)
      : loopStart;
    const nextWindowTargetMeasure = hasNextWindow
      ? Math.min(loopEnd, loopStart + (windowIndex + 1) * stride + 1)
      : loopEnd;

    return {
      windowed: true,
      fromMeasure,
      toMeasure,
      windowIndex,
      totalWindows,
      hasPrevWindow,
      hasNextWindow,
      prevWindowTargetMeasure,
      nextWindowTargetMeasure,
    };
  }

  const totalWindows = Math.max(1, Math.ceil(Math.max(1, total - overlap) / stride));
  // 当光标到达当前窗口最后一小节时（如第 24 小节），自动跨入下一窗（如 23..46）保持前瞻余量
  const rawIdx = Math.floor((cur - 1) / stride);
  const windowIndex = clamp(rawIdx, 0, totalWindows - 1);

  let fromMeasure = windowIndex * stride + 1;
  let toMeasure = Math.min(total, fromMeasure + windowSize - 1);

  if (toMeasure - fromMeasure + 1 > windowSize) {
    toMeasure = fromMeasure + windowSize - 1;
  }

  const hasPrevWindow = windowIndex > 0 && fromMeasure > 1;
  const hasNextWindow = windowIndex < totalWindows - 1 && toMeasure < total;

  const prevWindowTargetMeasure = hasPrevWindow
    ? Math.max(1, (windowIndex - 1) * stride + 1)
    : 1;
  const nextWindowTargetMeasure = hasNextWindow
    ? Math.min(total, (windowIndex + 1) * stride + 2)
    : total;

  return {
    windowed: true,
    fromMeasure,
    toMeasure,
    windowIndex,
    totalWindows,
    hasPrevWindow,
    hasNextWindow,
    prevWindowTargetMeasure,
    nextWindowTargetMeasure,
  };
}

/**
 * 桌面与移动端五线谱自适应缩放计算（纯 TS，零 DOM 依赖）
 * - 单行横屏大谱架按可视高度优先保证双谱表完整入镜
 * - 桌面常规模式按容器宽度、容器高度与当前可见小节数协同放大：
 *   - 宽屏且容器高度充足（>= 460px）释放更高阅读尺度，消除大屏上下大片空白
 *   - 少小节短曲（<= 12 小节）额外舒适放大，再由 computeTwoSystemFitZoom 兜底保障双系统同屏
 */
export function computeStaffZoom(
  containerWidth: number,
  containerHeight: number,
  singleLine: boolean,
  userZoom = 1.0,
  visibleMeasuresCount?: number
): number {
  const userFactor = clamp(userZoom, 0.75, 1.4);
  if (singleLine) {
    if (containerHeight > 0 && containerHeight < 140) {
      return Number((0.5 * userFactor).toFixed(2));
    }
    if (containerHeight > 0 && containerHeight < 190) {
      return Number((0.62 * userFactor).toFixed(2));
    }
    if (containerHeight > 0 && containerHeight < 250) {
      return Number((0.74 * userFactor).toFixed(2));
    }
    return Number((0.88 * userFactor).toFixed(2));
  }

  let baseZoom: number;
  if (containerWidth <= 0) {
    baseZoom = 0.7;
  } else if (containerWidth < 540) {
    baseZoom = clamp(containerWidth / 545, 0.62, 0.76);
  } else if (containerWidth < 820) {
    baseZoom = 0.88;
  } else if (containerWidth < 1150) {
    const t = (containerWidth - 820) / 330;
    baseZoom = 0.94 + t * 0.08;
  } else if (containerWidth < 1500) {
    const t = (containerWidth - 1150) / 350;
    baseZoom = 1.12 + t * 0.14;
  } else if (containerWidth < 2000) {
    const t = (containerWidth - 1500) / 500;
    baseZoom = 1.26 + t * 0.14;
  } else {
    const t = clamp((containerWidth - 2000) / 600, 0, 1);
    baseZoom = 1.4 + t * 0.08;
  }

  // 光学谱架宽屏纵向补偿：containerWidth >= 1200 && containerHeight >= 460 时释放垂直尺度
  if (containerWidth >= 1200 && containerHeight >= 460) {
    const heightRatio = clamp((containerHeight - 460) / 360, 0, 1);
    baseZoom += 0.08 + heightRatio * 0.12;
  }

  // 少小节曲目（如 <= 12 小节）且可用高度充足时进一步舒展谱面（仍受 computeTwoSystemFitZoom 制约）
  if (
    typeof visibleMeasuresCount === 'number' &&
    visibleMeasuresCount > 0 &&
    visibleMeasuresCount <= 12 &&
    containerWidth >= 900 &&
    containerHeight >= 420
  ) {
    baseZoom += visibleMeasuresCount <= 8 ? 0.14 : 0.08;
  }

  return Number(clamp(baseZoom * userFactor, 0.55, 1.85).toFixed(2));
}

export interface TwoSystemFitZoomInput {
  currentZoom: number;
  twoSystemsHeightPx: number;
  containerHeightPx: number;
  isMobile: boolean;
}

/**
 * 常规多行看谱「强制双段（≥2 行大谱表）同屏」自适应缩放计算（纯 TS，零 DOM 依赖）
 * - 当两段实测高度已可完整放入容器（<= containerHeightPx - 16）时，原样保留当前缩放不缩水
 * - 当两段超出容器可用高度时，按 (containerHeightPx - 16) / twoSystemsHeightPx * 0.96 温和回缩
 * - 下限保护：桌面端 >= 0.60，移动端 >= 0.50，保证音符清晰不糊
 */
export function computeTwoSystemFitZoom(params: TwoSystemFitZoomInput): number {
  const { currentZoom, twoSystemsHeightPx, containerHeightPx, isMobile } = params;
  const safeCurrent = Number.isFinite(currentZoom) && currentZoom > 0 ? currentZoom : 0.7;
  const availablePx = containerHeightPx - 16;

  if (
    !Number.isFinite(twoSystemsHeightPx) ||
    twoSystemsHeightPx <= 0 ||
    !Number.isFinite(availablePx) ||
    availablePx <= 0 ||
    twoSystemsHeightPx <= availablePx
  ) {
    return Number(safeCurrent.toFixed(2));
  }

  const minZoom = isMobile ? 0.5 : 0.6;
  const scaled = safeCurrent * (availablePx / twoSystemsHeightPx) * 0.96;
  const clamped = Math.max(minZoom, Math.min(safeCurrent, scaled));
  return Number(clamped.toFixed(2));
}

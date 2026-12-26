export const RAIL_DRAG_DEADZONE_PX = 10;

export interface RailDragUpdate {
  movedDistance: number;
  isDragActive: boolean;
  nextScrollLeft: number;
}

/**
 * 计算水平横拉轨道的鼠标拖拽状态（内置 10px 死区，点击卡片绝不吞 click）
 */
export function evaluateRailPointerDrag(
  startX: number,
  currentX: number,
  startScrollLeft: number
): RailDragUpdate {
  const deltaX = currentX - startX;
  const movedDistance = Math.abs(deltaX);
  return {
    movedDistance,
    isDragActive: movedDistance >= RAIL_DRAG_DEADZONE_PX,
    nextScrollLeft: Math.max(0, startScrollLeft - deltaX),
  };
}

export function shouldSuppressRailClick(maxMovedDistance: number): boolean {
  return maxMovedDistance >= RAIL_DRAG_DEADZONE_PX;
}

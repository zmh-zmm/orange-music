export const DRAWER_SWIPE_DEADZONE_PX = 16;
export const DRAWER_SWIPE_CLOSE_THRESHOLD_PX = 64;

export interface DrawerSwipeState {
  isSwiping: boolean;
  dragX: number;
}

/**
 * 计算左侧抽屉触摸移动态（带 16px 触发死区）：
 * - 在向左拖动未超过 16px 且未满足明显横向主导比例前，保持 dragX=0 且不触发任何 transform，
 *   彻底避免 iPhone Safari 大拇指轻点微抖时吞掉 @click。
 */
export function computeDrawerSwipeMove(
  dx: number,
  dy: number,
  alreadySwiping: boolean
): DrawerSwipeState {
  if (!alreadySwiping) {
    if (dx < -DRAWER_SWIPE_DEADZONE_PX && Math.abs(dx) > Math.abs(dy) * 1.35) {
      return {
        isSwiping: true,
        dragX: Math.max(-220, Math.min(0, dx + DRAWER_SWIPE_DEADZONE_PX)),
      };
    }
    return { isSwiping: false, dragX: 0 };
  }

  return {
    isSwiping: true,
    dragX: Math.max(-220, Math.min(0, dx + DRAWER_SWIPE_DEADZONE_PX)),
  };
}

/**
 * 仅在明确进入拖拽状态且左滑总距离超过 64px 时才允许触发滑动关闭
 */
export function shouldCloseDrawerOnTouchEnd(
  dx: number,
  dy: number,
  isSwiping: boolean
): boolean {
  return (
    isSwiping &&
    dx < -DRAWER_SWIPE_CLOSE_THRESHOLD_PX &&
    Math.abs(dx) > Math.abs(dy) * 1.15
  );
}

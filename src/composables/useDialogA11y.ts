import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (typeof window !== 'undefined') {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }
    return true;
  });
}

/**
 * 统一弹窗无障碍焦点管理与键盘护栏：
 * - 打开时记住触发元素并将焦点移入弹窗
 * - Escape 自动关闭
 * - Tab / Shift+Tab 焦点严格循环锁定在弹窗内（Focus Trap）
 * - 关闭/卸载时安全还原焦点至触发元素
 */
export function useDialogA11y(
  isOpen: () => boolean,
  dialogRef: Ref<HTMLElement | null>,
  onClose: () => void
): void {
  let previouslyFocusedEl: HTMLElement | null = null;
  let listenerBound = false;

  function handleKeyDown(e: KeyboardEvent): void {
    if (!isOpen()) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    if (e.key !== 'Tab') return;
    const container = dialogRef.value;
    if (!container) return;

    const focusables = getFocusableElements(container);
    if (focusables.length === 0) {
      e.preventDefault();
      container.focus({ preventScroll: true });
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    const inside = Boolean(active && container.contains(active));

    if (e.shiftKey) {
      if (!inside || active === first || active === container) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      }
    } else if (!inside || active === last) {
      e.preventDefault();
      first.focus({ preventScroll: true });
    }
  }

  function bindListener(): void {
    if (listenerBound || typeof window === 'undefined') return;
    window.addEventListener('keydown', handleKeyDown, true);
    listenerBound = true;
  }

  function unbindListener(): void {
    if (!listenerBound || typeof window === 'undefined') return;
    window.removeEventListener('keydown', handleKeyDown, true);
    listenerBound = false;
  }

  function restoreFocus(): void {
    if (previouslyFocusedEl && previouslyFocusedEl.isConnected) {
      previouslyFocusedEl.focus({ preventScroll: true });
    }
    previouslyFocusedEl = null;
  }

  watch(
    isOpen,
    async (open) => {
      if (typeof document === 'undefined') return;
      if (open) {
        previouslyFocusedEl =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        bindListener();
        await nextTick();
        const container = dialogRef.value;
        if (container) {
          container.focus({ preventScroll: true });
        }
      } else {
        unbindListener();
        restoreFocus();
      }
    },
    { immediate: true }
  );

  onBeforeUnmount(() => {
    unbindListener();
    restoreFocus();
  });
}

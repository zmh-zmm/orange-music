import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue';

export interface DialogA11yOptions {
  initialFocusRef?: Ref<HTMLElement | null>;
}

const dialogStack: symbol[] = [];

function pushDialogStack(token: symbol): void {
  const existingIdx = dialogStack.indexOf(token);
  if (existingIdx !== -1) {
    dialogStack.splice(existingIdx, 1);
  }
  dialogStack.push(token);
}

function removeDialogStack(token: symbol): void {
  const existingIdx = dialogStack.indexOf(token);
  if (existingIdx !== -1) {
    dialogStack.splice(existingIdx, 1);
  }
}

function isTopOfDialogStack(token: symbol): boolean {
  return dialogStack.length > 0 && dialogStack[dialogStack.length - 1] === token;
}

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
 * 统一弹窗无障碍焦点管理与键盘护栏（支持多层弹窗 LIFO 栈控）：
 * - 打开时压入全局栈顶、记住触发元素并优先聚焦 initialFocusRef（否则容器自身）
 * - 仅栈顶弹窗响应 Escape 自动关闭与 Tab / Shift+Tab Focus Trap，防止多弹窗抢焦点或一次全关
 * - 关闭/卸载时安全退栈并还原焦点至触发元素
 */
export function useDialogA11y(
  isOpen: () => boolean,
  dialogRef: Ref<HTMLElement | null>,
  onClose: () => void,
  options?: DialogA11yOptions
): void {
  const dialogToken = Symbol('dialog-a11y');
  let previouslyFocusedEl: HTMLElement | null = null;
  let listenerBound = false;

  function handleKeyDown(e: KeyboardEvent): void {
    if (!isOpen() || !isTopOfDialogStack(dialogToken)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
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
        pushDialogStack(dialogToken);
        bindListener();
        await nextTick();
        if (!isOpen() || !isTopOfDialogStack(dialogToken)) return;
        const target = options?.initialFocusRef?.value ?? dialogRef.value;
        if (target) {
          target.focus({ preventScroll: true });
        }
      } else {
        removeDialogStack(dialogToken);
        unbindListener();
        restoreFocus();
      }
    },
    { immediate: true }
  );

  onBeforeUnmount(() => {
    removeDialogStack(dialogToken);
    unbindListener();
    restoreFocus();
  });
}

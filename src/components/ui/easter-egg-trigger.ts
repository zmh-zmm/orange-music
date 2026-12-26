export interface MultiTapTriggerOptions {
  /** Number of taps required within the window to trigger. Defaults to 3. */
  requiredTaps?: number;
  /** Time window in milliseconds. Defaults to 1100. */
  windowMs?: number;
}

export interface MultiTapTrigger {
  /** Record a tap at `nowMs` (defaults to `Date.now()`). Returns `true` when threshold is reached and resets. */
  recordTap: (nowMs?: number) => boolean;
  /** Manually clear accumulated tap timestamps. */
  reset: () => void;
}

/**
 * Pure framework-agnostic multi-tap detector (e.g. triple-tap Logo within 1.1s).
 */
export function createMultiTapTrigger(
  options: MultiTapTriggerOptions = {}
): MultiTapTrigger {
  const requiredTaps = Math.max(1, Math.floor(options.requiredTaps ?? 3));
  const windowMs = Math.max(50, Math.floor(options.windowMs ?? 1100));
  let timestamps: number[] = [];

  function recordTap(nowMs: number = Date.now()): boolean {
    const cutoff = nowMs - windowMs;
    timestamps = timestamps.filter((ts) => ts >= cutoff && ts <= nowMs);
    timestamps.push(nowMs);

    if (timestamps.length >= requiredTaps) {
      timestamps = [];
      return true;
    }
    return false;
  }

  function reset(): void {
    timestamps = [];
  }

  return {
    recordTap,
    reset,
  };
}

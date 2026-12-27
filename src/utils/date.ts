/**
 * 纯零依赖日期与连续练琴计算工具
 */
export function formatDateKey(epochMs: number): string {
  const d = new Date(epochMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * 将「距今天数」稳定锚定到对应本地自然日的时间戳（避免跨零点或夏令时偏移导致连练天数归零）
 */
export function localDayTimestamp(daysAgo: number, nowMs = Date.now(), offsetMin = 0): number {
  const d = new Date(nowMs);
  if (daysAgo === 0) {
    const todayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 1, 0, 0).getTime();
    return Math.max(todayStart, nowMs - Math.max(0, offsetMin) * 60_000);
  }
  const anchored = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - daysAgo,
    12,
    Math.max(0, 30 - offsetMin),
    0,
    0
  );
  return anchored.getTime();
}

/**
 * 基于本地日历日期集合计算连续练琴天数（今天或昨天有记录即保持连胜）
 */
export function calculateConsecutiveDays(
  dateKeys: Iterable<string>,
  referenceNowMs = Date.now()
): number {
  const activeDates = new Set(dateKeys);
  if (activeDates.size === 0) return 0;

  const base = new Date(referenceNowMs);
  const todayKey = formatDateKey(base.getTime());
  let cursorOffset = activeDates.has(todayKey) ? 0 : 1;
  let streak = 0;

  while (cursorOffset < 365) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - cursorOffset, 12, 0, 0, 0);
    const key = formatDateKey(d.getTime());
    if (activeDates.has(key)) {
      streak++;
      cursorOffset++;
    } else {
      break;
    }
  }
  return streak;
}

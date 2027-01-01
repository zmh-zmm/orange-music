import { APP_CONFIG } from '../config/app';

export type HomeDisplayMode = 'featured' | 'repertoire' | 'courses';
export type EditorialTabId = HomeDisplayMode;

export interface EditorialTabSpec {
  id: EditorialTabId;
  watermark: '01' | '02' | '03';
  labelZh: string;
  labelEn: string;
}

export const WELCOMED_HOME_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}welcomed_home_v1`;

export function hasWelcomedHomeStorage(): boolean {
  try {
    return (
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(WELCOMED_HOME_STORAGE_KEY) === '1'
    );
  } catch {
    return false;
  }
}

export function markWelcomedHomeStorage(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WELCOMED_HOME_STORAGE_KEY, '1');
    }
  } catch {
    // ignore storage quota errors
  }
}

/**
 * 解析首页初始展示形态（纯 TS 可测）：
 * - 显式 `?tab=featured` -> 精选品牌扉页
 * - `?tab=courses` / `?tab=curriculum` / `?courseId=...` -> 课程视图
 * - `?tab=repertoire` / `?import=1` -> 曲馆乐曲视图
 * - 无相关 query 时：首次访问展示扉页，回访直接打开曲馆谱桌
 */
export function resolveHomeInitialMode(
  query: Record<string, unknown>,
  hasVisitedBefore: boolean
): HomeDisplayMode {
  const rawTab = typeof query.tab === 'string' ? query.tab : '';
  if (rawTab === 'featured') return 'featured';
  if (
    rawTab === 'courses' ||
    rawTab === 'curriculum' ||
    (typeof query.courseId === 'string' && query.courseId.trim().length > 0)
  ) {
    return 'courses';
  }
  if (rawTab === 'repertoire' || query.import === '1' || query.import === 'true') {
    return 'repertoire';
  }
  return hasVisitedBefore ? 'repertoire' : 'featured';
}

export const EDITORIAL_HOME_TABS: readonly EditorialTabSpec[] = [
  { id: 'featured', watermark: '01', labelZh: '精选', labelEn: 'Featured' },
  { id: 'repertoire', watermark: '02', labelZh: '曲馆', labelEn: 'Scores' },
  { id: 'courses', watermark: '03', labelZh: '课程', labelEn: 'Courses' },
] as const;

export function resolveEditorialTabWatermark(
  tabId: EditorialTabId
): '01' | '02' | '03' {
  return (
    EDITORIAL_HOME_TABS.find((tab) => tab.id === tabId)?.watermark ?? '01'
  );
}

/**
 * 计算左侧垂直阅读进度轨百分比（固定返回两位补零字符串 '00'..'100'）
 */
export function computeReadingProgressPercent(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number
): string {
  const maxScroll = scrollHeight - clientHeight;
  if (!Number.isFinite(scrollTop) || !Number.isFinite(maxScroll) || maxScroll <= 0) {
    return '00';
  }
  const ratio = Math.min(1, Math.max(0, scrollTop / maxScroll));
  const pct = Math.round(ratio * 100);
  return String(pct).padStart(2, '0');
}

export interface EditorialDirectoryLink {
  num: '01' | '02' | '03' | '04' | '05';
  path: '/practice' | '/instrument' | '/archive' | '/settings' | '/ear-training';
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
}

export const EDITORIAL_DIRECTORY_LINKS: readonly EditorialDirectoryLink[] = [
  {
    num: '01',
    path: '/practice',
    titleZh: '练琴大谱架 · 五线谱 / 简谱 / 瀑布流',
    titleEn: 'Sheet Music Stand · Staff / Jianpu / Waterfall',
    subtitleZh: '全宽 88 键陶瓷键盘 · 201 小节名曲跟谱与 60fps 瀑布流',
    subtitleEn: 'Full 88-key keyboard, anti-deadlock follower & 60fps Canvas waterfall',
  },
  {
    num: '02',
    path: '/instrument',
    titleZh: '声学琴房 · 三角钢琴与空间混响',
    titleEn: 'Acoustic Studio · Concert Grand & Hall Reverb',
    subtitleZh: '3 力度层真实采样 · 4 组声学混响空间 · 双轨叠录即兴台',
    subtitleEn: '3-velocity samples, 4 algorithmic hall spaces & dual-track overdub recorder',
  },
  {
    num: '03',
    path: '/archive',
    titleZh: '个人练琴档案 · 5 维雷达与演奏回放',
    titleEn: 'Performance Archive · 5D Radar & Replays',
    subtitleZh: '13 周投入热力图 · 无声盲测报告 · 双轨创作随时回放',
    subtitleEn: '13-week heatmap, silent blind-test breakdown & freeplay recordings',
  },
  {
    num: '04',
    path: '/settings',
    titleZh: '开源合规 · AGPL-3.0 & 公版素材致谢',
    titleEn: 'Open Source · AGPL-3.0 & Public-Domain Credits',
    subtitleZh: '偏好设置 · 本地离线 JSON 备份 · 采样与名画版权声明',
    subtitleEn: 'Preferences, offline JSON backup, audio & museum CC0 attributions',
  },
  {
    num: '05',
    path: '/ear-training',
    titleZh: '听音练耳 · 旋律模弹与相对音感训练',
    titleEn: 'Ear Training · Melodic Playback & Pitch',
    subtitleZh: '三力度真钢播放旋律片段 · 屏幕键盘与电钢琴实时模弹校验',
    subtitleEn: 'Listen to Concert Grand phrases and replay by ear on virtual or MIDI keys',
  },
] as const;

export const EDITORIAL_FAN_SCORE_IDS = [
  'builtin-moonlight-1',
  'builtin-clair-de-lune',
  'builtin-elise',
] as const;

export const EDITORIAL_CLASSIC_COURSE_IDS = [
  'course-beyer-101',
  'course-czerny-velocity',
  'course-burgmuller-lyric',
  'course-baroque-sonata',
] as const;

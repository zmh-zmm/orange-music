import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COURSES_CATALOG } from '../src/data/courses';
import {
  EDITORIAL_CLASSIC_COURSE_IDS,
  EDITORIAL_DIRECTORY_LINKS,
  EDITORIAL_FAN_SCORE_IDS,
  EDITORIAL_HOME_TABS,
  computeReadingProgressPercent,
  resolveEditorialTabWatermark,
} from '../src/data/editorial-home';
import { BUILTIN_SCORE_CATALOG } from '../src/data/score-catalog';
import { buildAppRoutes } from '../src/router/routes';

const PROJECT_ROOT = resolve(__dirname, '..');

describe('v0.5.2 手机版封面边界去尾卡修复 & Oil 风格居中杂志中轴桌面端单测', () => {
  it('1. CuratedRail.vue 已彻底移除负外边距与虚线框尾卡，保留标题行查看全部交互', () => {
    const railSource = readFileSync(
      resolve(PROJECT_ROOT, 'src/components/ui/CuratedRail.vue'),
      'utf8'
    );

    expect(railSource).not.toContain('-mx-3.5');
    expect(railSource).not.toContain('border-dashed');
    expect(railSource).not.toContain('tailTitle');
    expect(railSource).not.toContain('tailSubtitle');

    expect(railSource).toContain('mx-0 px-0 scroll-pl-0');
    expect(railSource).toContain('overflow-hidden');
    expect(railSource).toContain("emit('view-all')");
  });

  it('2. AppShell.vue 已移除 228px 左侧栏并启用方格纸画布与 52px 极简子路由返回顶栏', () => {
    const shellSource = readFileSync(
      resolve(PROJECT_ROOT, 'src/components/layout/AppShell.vue'),
      'utf8'
    );

    expect(shellSource).not.toContain('w-[228px]');
    expect(shellSource).not.toContain('<aside');
    expect(shellSource).toContain('editorial-grid-canvas');
    expect(shellSource).toMatch(/h-\[(?:52px|64px|3\.5rem)\]/);
  });

  it('3. computeReadingProgressPercent 在顶/中/底/越界与不可滚动状态下返回精确两位字符串', () => {
    expect(computeReadingProgressPercent(0, 2200, 900)).toBe('00');
    expect(computeReadingProgressPercent(650, 2200, 900)).toBe('50');
    expect(computeReadingProgressPercent(1300, 2200, 900)).toBe('100');
    // 越界钳位
    expect(computeReadingProgressPercent(-40, 2200, 900)).toBe('00');
    expect(computeReadingProgressPercent(2500, 2200, 900)).toBe('100');
    // 无溢出场景固定 00
    expect(computeReadingProgressPercent(0, 800, 900)).toBe('00');
    expect(computeReadingProgressPercent(0, 900, 900)).toBe('00');
  });

  it('4. 桌面杂志首页 5-Tab 映射水印 01–05 与精选展示关联 ID / 路由全部合法', () => {
    expect(EDITORIAL_HOME_TABS.map((t) => t.labelZh)).toEqual([
      '精选',
      '曲馆',
      '课程',
      '琴房',
      '档案',
    ]);
    expect(
      EDITORIAL_HOME_TABS.map((t) => resolveEditorialTabWatermark(t.id))
    ).toEqual(['01', '02', '03', '04', '05']);

    const dummy = { template: '<div />' };
    const validPaths = new Set(
      buildAppRoutes({
        library: dummy,
        practice: dummy,
        instrument: dummy,
        archive: dummy,
        recordings: dummy,
        settings: dummy,
      }).map((r) => r.path)
    );

    for (const dir of EDITORIAL_DIRECTORY_LINKS) {
      expect(validPaths.has(dir.path)).toBe(true);
    }

    const scoreIds = new Set(BUILTIN_SCORE_CATALOG.map((s) => s.id));
    for (const id of EDITORIAL_FAN_SCORE_IDS) {
      expect(scoreIds.has(id)).toBe(true);
    }

    const courseIds = new Set(COURSES_CATALOG.map((c) => c.id));
    for (const cid of EDITORIAL_CLASSIC_COURSE_IDS) {
      expect(courseIds.has(cid)).toBe(true);
    }
  });
});

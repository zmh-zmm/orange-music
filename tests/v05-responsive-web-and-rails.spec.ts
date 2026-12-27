import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it } from 'vitest';
import {
  buildConcertRailItems,
  buildEssentialRailItems,
  buildMethodRailItems,
  matchesScoreFilter,
} from '../src/data/curated-rails';
import { BUILTIN_SCORE_CATALOG } from '../src/data/score-catalog';
import { findCourseLessonById } from '../src/data/courses';
import {
  RAIL_DRAG_DEADZONE_PX,
  evaluateRailPointerDrag,
  shouldSuppressRailClick,
} from '../src/engine/score/rail-drag';
import {
  PRIMARY_NAV_ROUTES,
  buildAppRoutes,
  resolveActiveNavIndex,
} from '../src/router/routes';
import { useUiStore } from '../src/stores/ui';

describe('v0.5 多端响应式工作室布局与曲馆 5 首横拉轨道单测', () => {
  it('1. 多端断点派生状态：desktop/tablet/mobile 判定准确且桌面全屏绝不旋转 90°', () => {
    setActivePinia(createPinia());
    const uiStore = useUiStore();

    // 手机竖屏 390x844
    uiStore.setViewportSize(390, 844);
    expect(uiStore.isMobilePortrait).toBe(true);
    expect(uiStore.isTabletLayout).toBe(false);
    expect(uiStore.isDesktopLayout).toBe(false);
    uiStore.setMusicStandExpanded(true);
    expect(uiStore.isStandSimulatedLandscape).toBe(true);

    // 竖屏平板 768x1024
    uiStore.setViewportSize(768, 1024);
    expect(uiStore.isMobilePortrait).toBe(false);
    expect(uiStore.isTabletLayout).toBe(true);
    expect(uiStore.isDesktopLayout).toBe(false);
    expect(uiStore.isStandSimulatedLandscape).toBe(false);

    // 桌面 1024x768 & 1440x900（即使开启专注全屏也绝不触发 90° 旋转）
    uiStore.setViewportSize(1024, 768);
    expect(uiStore.isDesktopLayout).toBe(true);
    expect(uiStore.isTabletLayout).toBe(false);
    expect(uiStore.isStandSimulatedLandscape).toBe(false);

    uiStore.setViewportSize(1440, 900);
    expect(uiStore.isDesktopLayout).toBe(true);
    expect(uiStore.isStandSimulatedLandscape).toBe(false);
  });

  it('2. 曲馆 3 条 5 首横拉轨道数据完整性与课节溯源验证', () => {
    const essential = buildEssentialRailItems();
    const concert = buildConcertRailItems();
    const method = buildMethodRailItems();

    expect(essential.length).toBe(5);
    expect(concert.length).toBe(5);
    expect(method.length).toBe(5);

    for (const item of concert) {
      expect(item.difficultyLevel).toBeGreaterThanOrEqual(4);
    }

    for (const entry of method) {
      const lookup = findCourseLessonById(entry.lesson.id);
      expect(lookup).not.toBeNull();
      expect(lookup!.course.id).toBe(entry.course.id);
      expect(lookup!.lesson.id).toBe(entry.lesson.id);
      expect([1, 2, 3, 4, 5]).toContain(entry.lesson.difficultyLevel);
    }
  });

  it('3. 尾卡「查看全部」跳转映射与 IV–V 高难筛选准确率', () => {
    const favs = new Set<string>(['builtin-twinkle']);
    const unified = BUILTIN_SCORE_CATALOG.map((item) => ({
      id: item.id,
      sourceKind: 'builtin' as const,
      difficultyLevel: item.difficultyLevel,
    }));

    const advMatches = unified.filter((item) =>
      matchesScoreFilter(item, 'roman-adv', favs)
    );
    expect(advMatches.length).toBeGreaterThanOrEqual(6);
    expect(advMatches.every((item) => (item.difficultyLevel ?? 0) >= 4)).toBe(true);

    const allMatches = unified.filter((item) =>
      matchesScoreFilter(item, 'all', favs)
    );
    expect(allMatches).toHaveLength(BUILTIN_SCORE_CATALOG.length);

    const favMatches = unified.filter((item) =>
      matchesScoreFilter(item, 'favorites', favs)
    );
    expect(favMatches.map((i) => i.id)).toEqual(['builtin-twinkle']);
  });

  it('4. 鼠标横拉 10px 防误触死区逻辑与滚距边界钳位', () => {
    expect(RAIL_DRAG_DEADZONE_PX).toBe(10);

    // 微小抖动 < 10px：不应判定为拖拽，也不吞点击
    const tiny = evaluateRailPointerDrag(200, 193, 120);
    expect(tiny.movedDistance).toBe(7);
    expect(tiny.isDragActive).toBe(false);
    expect(shouldSuppressRailClick(tiny.movedDistance)).toBe(false);

    // 明确左拖 >= 10px：激活拖拽并平滑右滚 + 抑制误击
    const dragged = evaluateRailPointerDrag(300, 220, 40);
    expect(dragged.movedDistance).toBe(80);
    expect(dragged.isDragActive).toBe(true);
    expect(dragged.nextScrollLeft).toBe(120);
    expect(shouldSuppressRailClick(dragged.movedDistance)).toBe(true);

    // 过右边界拖拉不得小于 0
    const clamped = evaluateRailPointerDrag(100, 240, 50);
    expect(clamped.nextScrollLeft).toBe(0);
  });

  it('5. 手机底栏与桌面侧栏共用 4-Tab 路由数据源与高亮映射一致', async () => {
    expect(PRIMARY_NAV_ROUTES).toHaveLength(4);
    expect(PRIMARY_NAV_ROUTES.map((r) => r.path)).toEqual([
      '/',
      '/practice',
      '/instrument',
      '/archive',
    ]);

    expect(resolveActiveNavIndex('/')).toBe(0);
    expect(resolveActiveNavIndex('/practice')).toBe(1);
    expect(resolveActiveNavIndex('/instrument')).toBe(2);
    expect(resolveActiveNavIndex('/archive')).toBe(3);
    expect(resolveActiveNavIndex('/recordings')).toBe(3);
    expect(resolveActiveNavIndex('/settings')).toBe(-1);

    const dummy = { template: '<div />' };
    const routes = buildAppRoutes({
      library: dummy,
      practice: dummy,
      instrument: dummy,
      archive: dummy,
      recordings: dummy,
      settings: dummy,
    });
    const router = createRouter({
      history: createMemoryHistory(),
      routes,
    });

    await router.push('/library?tab=curriculum');
    expect(router.currentRoute.value.path).toBe('/');
    expect(router.currentRoute.value.query.tab).toBe('curriculum');
  });
});

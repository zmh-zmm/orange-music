import type { RouteRecordRaw, RouteRecordSingleView } from 'vue-router';

export type AppRouteComponent = RouteRecordSingleView['component'];

export interface AppRouteComponents {
  library: AppRouteComponent;
  practice: AppRouteComponent;
  instrument: AppRouteComponent;
  archive: AppRouteComponent;
  recordings: AppRouteComponent;
  settings: AppRouteComponent;
  earTraining?: AppRouteComponent;
}

export interface PrimaryNavRouteSpec {
  id: 'library' | 'practice' | 'instrument' | 'archive';
  path: '/' | '/practice' | '/instrument' | '/archive';
}

/**
 * 手机 4-Tab 底栏与桌面左侧工作室侧栏共用同一份 4 入口路由源
 */
export const PRIMARY_NAV_ROUTES: readonly PrimaryNavRouteSpec[] = [
  { id: 'library', path: '/' },
  { id: 'practice', path: '/practice' },
  { id: 'instrument', path: '/instrument' },
  { id: 'archive', path: '/archive' },
] as const;

export function resolveActiveNavIndex(path: string): number {
  if (path.startsWith('/ear-training') || path.startsWith('/settings')) {
    return -1;
  }
  if (path.startsWith('/archive') || path.startsWith('/recordings')) {
    return 3;
  }
  if (path.startsWith('/practice')) return 1;
  if (path.startsWith('/instrument')) return 2;
  return 0;
}

/**
 * 构建 4-Tab 统一路由表（曲馆 / · 练琴 /practice · 琴房 /instrument · 档案 /archive，
 * 并保留 /library?query 历史兼容重定向）。纯 TS 导出，零 SFC 依赖。
 */
export function buildAppRoutes(components: AppRouteComponents): RouteRecordRaw[] {
  return [
    { path: '/', name: 'library', component: components.library },
    { path: '/library', redirect: (to) => ({ path: '/', query: to.query }) },
    { path: '/studio', redirect: '/instrument' },
    { path: '/practice', name: 'practice', component: components.practice },
    { path: '/instrument', name: 'instrument', component: components.instrument },
    { path: '/archive', name: 'archive', component: components.archive },
    { path: '/recordings', name: 'recordings', component: components.recordings },
    { path: '/settings', name: 'settings', component: components.settings },
    {
      path: '/ear-training',
      name: 'ear-training',
      component: components.earTraining ?? components.practice,
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ];
}

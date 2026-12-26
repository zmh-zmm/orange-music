import { createRouter, createWebHashHistory } from 'vue-router';
import LibraryView from '../views/LibraryView.vue';
import { buildAppRoutes } from './routes';

// 首页曲馆同步首屏秒开；其余业务路由全部按需懒加载，避免首页首屏下载 osmd 与 echarts 重包
export const router = createRouter({
  history: createWebHashHistory(),
  routes: buildAppRoutes({
    library: LibraryView,
    practice: () => import('../views/PracticeView.vue'),
    instrument: () => import('../views/InstrumentView.vue'),
    archive: () => import('../views/DashboardView.vue'),
    recordings: () => import('../views/RecordingsView.vue'),
    settings: () => import('../views/SettingsView.vue'),
    earTraining: () => import('../views/EarTrainingView.vue'),
  }),
});

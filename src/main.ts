import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { registerSW } from 'virtual:pwa-register';

// 展示衬线（英文可变字体 + 思源宋体 700 展示字重，砍掉冗余 600 与 legacy .woff）
import '@fontsource-variable/newsreader';
import '@fontsource/noto-serif-sc/700.css';

// 正文与交互无衬线（英文可变字体 + 思源黑体 400/600 两档真字重）
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/noto-sans-sc/400.css';
import '@fontsource/noto-sans-sc/600.css';

import App from './App.vue';
import { router } from './router';
import { useUiStore } from './stores/ui';
import { useMessages } from './i18n';
import './style.css';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
app.use(router);
app.mount('#app');

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onOfflineReady() {
      try {
        const ui = useUiStore();
        ui.setOfflineReady(true);
      } catch {
        // ignore if store unavailable
      }
    },
    onNeedRefresh() {
      try {
        const ui = useUiStore();
        const messages = useMessages();
        ui.showToast(messages.common.pwaUpdatingToast, 'info', 1800);
      } catch {
        // ignore if store unavailable
      }
      void updateSW(true);
    },
  });
}

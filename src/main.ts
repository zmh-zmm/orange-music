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
import { useInstrumentStore } from './stores/instrument';
import { useUiStore } from './stores/ui';
import { useMessages } from './i18n';
import './style.css';

const CHUNK_RELOAD_KEY = 'orange_music_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 60_000;

function isDynamicImportError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return (
    message.includes('Failed to fetch dynamically imported module') ||
    message.includes('Importing a module script failed') ||
    message.includes('Loading chunk') ||
    message.includes('Loading CSS chunk')
  );
}

function trySafeChunkReload(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? '0');
    if (Number.isFinite(last) && last > 0 && now - last < CHUNK_RELOAD_COOLDOWN_MS) {
      return;
    }
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    // ignore private browsing sessionStorage restrictions
  }
  window.location.reload();
}

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
app.use(router);

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault?.();
    trySafeChunkReload();
  });
}

router.onError((err) => {
  if (isDynamicImportError(err)) {
    trySafeChunkReload();
  }
});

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
        ui.setPwaUpdateAvailable(true);
        ui.registerPwaUpdateAction(() => updateSW(true));

        const activePath = router.currentRoute.value.path;
        let isStudioBusy = false;
        try {
          const instrument = useInstrumentStore();
          isStudioBusy =
            instrument.recordingTrackId !== null || instrument.isPlayingBack;
        } catch {
          // ignore if store unavailable
        }
        if (activePath !== '/practice' && !isStudioBusy) {
          const messages = useMessages();
          ui.showToast(messages.common.pwaUpdateReadyToast, 'info', 3600);
        }
      } catch {
        // ignore if store unavailable
      }
    },
  });
}

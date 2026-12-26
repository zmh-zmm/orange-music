import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { APP_CONFIG } from '../config/app';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}theme_preference`;

function readStoredPreference(): ThemePreference {
  try {
    if (typeof localStorage === 'undefined') return 'light';
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') {
      return raw;
    }
    return 'light';
  } catch {
    return 'light';
  }
}

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export const useThemeStore = defineStore('theme', () => {
  const preference = ref<ThemePreference>(readStoredPreference());
  const systemIsDark = ref<boolean>(getSystemDark());

  const resolvedTheme = computed<ResolvedTheme>(() => {
    if (preference.value === 'system') {
      return systemIsDark.value ? 'dark' : 'light';
    }
    return preference.value;
  });

  const isDark = computed(() => resolvedTheme.value === 'dark');

  function applyDomTheme(theme: ResolvedTheme): void {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    html.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      html.classList.add('dark');
    } else {
      html.classList.remove('dark');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#0E1015' : '#F6F2EA');
    }
  }

  function setPreference(next: ThemePreference): void {
    preference.value = next;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // ignore storage quota or privacy restrictions
    }
    applyDomTheme(resolvedTheme.value);
  }

  function toggleTheme(): ResolvedTheme {
    const next: ThemePreference = isDark.value ? 'light' : 'dark';
    setPreference(next);
    return next;
  }

  let mediaBound = false;
  function initTheme(): void {
    applyDomTheme(resolvedTheme.value);
    if (!mediaBound && typeof window !== 'undefined' && window.matchMedia) {
      mediaBound = true;
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', (e) => {
        systemIsDark.value = e.matches;
        applyDomTheme(resolvedTheme.value);
      });
    }
  }

  return {
    preference,
    resolvedTheme,
    isDark,
    setPreference,
    toggleTheme,
    initTheme,
  };
});

import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const CRITICAL_PRELOAD_FONT_PREFIXES = [
  'assets/newsreader-latin-wght-normal-',
  'assets/plus-jakarta-sans-latin-wght-normal-',
  'assets/noto-serif-sc-109-700-normal-',
  'assets/noto-serif-sc-110-700-normal-',
  'assets/noto-serif-sc-111-700-normal-',
  'assets/noto-serif-sc-113-700-normal-',
  'assets/noto-serif-sc-114-700-normal-',
  'assets/noto-serif-sc-115-700-normal-',
  'assets/noto-serif-sc-116-700-normal-',
  'assets/noto-serif-sc-117-700-normal-',
  'assets/noto-serif-sc-118-700-normal-',
  'assets/noto-serif-sc-119-700-normal-',
] as const;

interface WorkboxCacheResponseLike {
  headers: { get(name: string): string | null };
}

const NO_HTML_CACHE_PLUGIN = {
  cacheWillUpdate: async <T extends WorkboxCacheResponseLike>({
    response,
  }: {
    response: T;
  }): Promise<T | null> => {
    const ct = response.headers.get('content-type')?.toLowerCase() ?? '';
    return ct.includes('text/html') ? null : response;
  },
};

/**
 * 生产构建时剥离 @fontsource CSS 中遗留的 .woff fallback，
 * 仅保留现代浏览器全支持的 .woff2，消除 ~20.5MB 死重资产并大幅压缩 index.css。
 */
function stripLegacyWoffPlugin(): Plugin {
  return {
    name: 'orange-strip-legacy-woff',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('@fontsource') || !id.endsWith('.css')) {
        return null;
      }
      const cleaned = code.replace(
        /,\s*url\([^)]*?\.woff(?:\?[^)]*)?\)\s*format\(['"]woff['"]\)/gi,
        ''
      );
      if (cleaned === code) return null;
      return { code: cleaned, map: null };
    },
  };
}

/**
 * 生产构建时自动为 dist/index.html 注入首屏与子页主标题关键 .woff2 切片 preload，
 * 消除首次切换子路由时的字体闪烁（swap lag）。
 */
function criticalFontPreloadPlugin(): Plugin {
  return {
    name: 'orange-critical-font-preload',
    apply: 'build',
    transformIndexHtml(html, ctx) {
      const bundle = ctx.bundle;
      if (!bundle) return html;
      const assetFiles = Object.keys(bundle)
        .filter(
          (file) =>
            file.endsWith('.woff2') &&
            CRITICAL_PRELOAD_FONT_PREFIXES.some((prefix) =>
              file.startsWith(prefix)
            )
        )
        .sort();

      return {
        html,
        tags: assetFiles.map((file) => ({
          tag: 'link',
          attrs: {
            rel: 'preload',
            as: 'font',
            type: 'font/woff2',
            crossorigin: 'anonymous',
            href: `/${file}`,
          },
          injectTo: 'head',
        })),
      };
    },
  };
}

export default defineConfig({
  server: {
    host: true,
  },
  plugins: [
    vue(),
    tailwindcss(),
    stripLegacyWoffPlugin(),
    criticalFontPreloadPlugin(),
    VitePWA({
      registerType: 'prompt',
      includeManifestIcons: false,
      manifest: {
        name: 'Orange Music — Smart Piano Studio',
        short_name: 'Orange Music',
        lang: 'zh-CN',
        description:
          '3-velocity concert grand sampling, space reverb, silent blind assessment & dual-track PWA piano studio.',
        theme_color: '#F6F2EA',
        background_color: '#F6F2EA',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: [
          '**/*.{js,css,html,ico,png,svg,mxl,webp}',
          'fonts/*.woff2',
          ...CRITICAL_PRELOAD_FONT_PREFIXES.map((prefix) => `${prefix}*.woff2`),
        ],
        globIgnores: ['**/assets/osmd-*.js', '**/assets/echarts-*.js'],
        navigateFallbackDenylist: [
          /^\/(samples|scores|covers|hero|fonts|assets)\//,
          /\.(?:txt|md|webmanifest|xml|mxl|mp3|webp|woff2?)$/i,
        ],
        ignoreURLParametersMatching: [/^v$/, /^utm_/, /^fbclid$/],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/assets/') && url.pathname.endsWith('.js'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'orange-music-app-chunks-v1',
              expiration: {
                maxEntries: 64,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              plugins: [NO_HTML_CACHE_PLUGIN],
            },
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.endsWith('.woff2') &&
              (url.pathname.includes('newsreader') ||
                url.pathname.includes('plus-jakarta-sans')),
            handler: 'CacheFirst',
            options: {
              cacheName: 'orange-music-latin-fonts-v1',
              expiration: {
                maxEntries: 64,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              plugins: [NO_HTML_CACHE_PLUGIN],
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.endsWith('.woff2'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'orange-music-cjk-fonts-v1',
              expiration: {
                maxEntries: 600,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              plugins: [NO_HTML_CACHE_PLUGIN],
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/samples/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'orange-music-local-samples-v3',
              expiration: {
                maxEntries: 360,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              plugins: [NO_HTML_CACHE_PLUGIN],
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/scores/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'orange-music-local-scores-v1',
              expiration: {
                maxEntries: 128,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              plugins: [NO_HTML_CACHE_PLUGIN],
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/covers/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'orange-music-local-covers-v1',
              expiration: {
                maxEntries: 128,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              plugins: [NO_HTML_CACHE_PLUGIN],
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/hero/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'orange-music-local-hero-v2',
              expiration: {
                maxEntries: 16,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
              plugins: [NO_HTML_CACHE_PLUGIN],
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': '/src',
    },
  },
  build: {
    assetsInlineLimit: (filePath: string) =>
      filePath.toLowerCase().endsWith('.woff2') ? false : undefined,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('opensheetmusicdisplay') || id.includes('vexflow')) {
            return 'osmd';
          }
        },
      },
    },
  },
});

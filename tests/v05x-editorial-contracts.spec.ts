import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EDITORIAL_HOME_TABS,
  computeReadingProgressPercent,
  resolveEditorialTabWatermark,
} from '../src/data/editorial-home';

const PROJECT_ROOT = resolve(__dirname, '..');

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(PROJECT_ROOT, relPath), 'utf8');
}

describe('v05x Editorial Studio & Typography Architecture Contracts', () => {
  it('1. 方向 B 四套 SIL OFL 1.1 本地开源字体依赖、主入口裁剪与排版角色变量完备，绝不退回微软雅黑', () => {
    const pkg = JSON.parse(readProjectFile('package.json')) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.['@fontsource-variable/newsreader']).toBeTruthy();
    expect(pkg.dependencies?.['@fontsource-variable/plus-jakarta-sans']).toBeTruthy();
    expect(pkg.dependencies?.['@fontsource/noto-serif-sc']).toBeTruthy();
    expect(pkg.dependencies?.['@fontsource/noto-sans-sc']).toBeTruthy();

    const mainTs = readProjectFile('src/main.ts');
    expect(mainTs).toContain("import '@fontsource-variable/newsreader'");
    expect(mainTs).toContain("import '@fontsource/noto-serif-sc/700.css'");
    expect(mainTs).not.toContain("import '@fontsource/noto-serif-sc/600.css'");
    expect(mainTs).toContain("import '@fontsource-variable/plus-jakarta-sans'");
    expect(mainTs).toContain("import '@fontsource/noto-sans-sc/400.css'");
    expect(mainTs).toContain("import '@fontsource/noto-sans-sc/600.css'");
    expect(mainTs).not.toContain("import '@fontsource/noto-sans-sc/500.css'");
    expect(mainTs).not.toContain("import '@fontsource/noto-sans-sc/700.css'");

    const css = readProjectFile('src/style.css');
    expect(css).not.toContain('Microsoft YaHei');
    expect(css).toContain('--font-display:');
    expect(css).toContain("'Newsreader Variable'");
    expect(css).toContain("'Noto Serif SC'");
    expect(css).toContain('--font-sans:');
    expect(css).toContain("'Plus Jakarta Sans Variable'");
    expect(css).toContain("'Noto Sans SC'");
    expect(css).toContain('font-synthesis-weight: none');
    for (const role of [
      '.type-hero',
      '.type-editorial-tab',
      '.type-page-title',
      '.type-card-title',
      '.type-body',
      '.type-meta',
    ]) {
      expect(css).toContain(role);
    }

    const credits = readProjectFile('CREDITS.md');
    expect(credits).toContain('SIL Open Font License 1.1');
    expect(credits).toContain('Newsreader');
    expect(credits).toContain('Plus Jakarta Sans');
    expect(credits).toContain('Noto Serif SC');
    expect(credits).toContain('Noto Sans SC');
  });

  it('2. 明暗双主题首页素描 Hero .webp 资产存在且体积在合理范围 (10KB–500KB)，并接入 Workbox', () => {
    for (const relPath of [
      'public/hero/grand-piano-hero-light.webp',
      'public/hero/grand-piano-hero-dark.webp',
    ]) {
      const fullPath = resolve(PROJECT_ROOT, relPath);
      expect(existsSync(fullPath)).toBe(true);
      const sizeBytes = statSync(fullPath).size;
      expect(sizeBytes).toBeGreaterThan(10 * 1024);
      expect(sizeBytes).toBeLessThan(500 * 1024);
    }

    const viteCfg = readProjectFile('vite.config.ts');
    expect(viteCfg).toContain('stripLegacyWoffPlugin');
    expect(viteCfg).toContain('criticalFontPreloadPlugin');
    expect(viteCfg).toContain("cacheName: 'orange-music-latin-fonts-v1'");
    expect(viteCfg).toContain("cacheName: 'orange-music-cjk-fonts-v1'");
    expect(viteCfg).toContain("cacheName: 'orange-music-local-hero-v2'");
    expect(readProjectFile('CREDITS.md')).toContain('/hero/grand-piano-hero-light.webp');
  });

  it('3. 首页 3 大展示形态数据、水印映射与阅读进度纯函数契约完整', () => {
    expect(EDITORIAL_HOME_TABS).toHaveLength(3);
    expect(EDITORIAL_HOME_TABS.map((t) => t.id)).toEqual([
      'featured',
      'repertoire',
      'courses',
    ]);
    for (const tab of EDITORIAL_HOME_TABS) {
      expect(tab.labelZh.length).toBeGreaterThan(0);
      expect(tab.labelEn.length).toBeGreaterThan(0);
      expect(resolveEditorialTabWatermark(tab.id)).toBe(tab.watermark);
    }

    expect(computeReadingProgressPercent(0, 1000, 1000)).toBe('00');
    expect(computeReadingProgressPercent(0, 2000, 1000)).toBe('00');
    expect(computeReadingProgressPercent(500, 2000, 1000)).toBe('50');
    expect(computeReadingProgressPercent(1200, 2000, 1000)).toBe('100');
  });

  it('4. 桌面 Hero 保留 F-35 居中抱团排版、素描主视觉与封面 eager 加载，手机顶栏不加主题小太阳', () => {
    const editorial = readProjectFile('src/components/desktop/DesktopEditorialHome.vue');
    expect(editorial).not.toContain('M36 144 V82');
    expect(editorial).not.toContain('往下滑');
    expect(editorial).not.toContain('Scroll down');
    expect(editorial).toContain('/hero/grand-piano-hero-light.webp');
    expect(editorial).toContain('/hero/grand-piano-hero-dark.webp');
    expect(editorial).toContain('max-w-[1080px] xl:max-w-[1160px] mx-auto flex items-center justify-center');
    expect(editorial).not.toContain('Blind&nbsp;Assessment');
    expect(editorial).toContain('data-testid="editorial-hero-practice-btn"');
    expect(editorial).toContain('data-testid="editorial-hero-repertoire-btn"');
    expect(editorial).toContain('role="tablist"');
    expect(editorial).toContain('data-testid="editorial-workspace-bar"');
    expect(editorial).toContain('resolveHomeInitialMode');

    const cover = readProjectFile('src/components/ui/ScoreCoverArt.vue');
    expect(cover).toContain('loading="eager"');
    expect(cover).not.toContain('loading="lazy"');
  });
});

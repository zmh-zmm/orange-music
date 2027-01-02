// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it } from 'vitest';
import DesktopEditorialHome from '../src/components/desktop/DesktopEditorialHome.vue';
import { setLocale } from '../src/i18n';
import { APP_CONFIG } from '../src/config/app';

const ROOT = resolve(__dirname, '..');

describe('v1.3.0 Original Grid Canvas & SIL OFL Hero Handwriting Font', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    setLocale('zh-CN');
  });

  it('1. 本地开源手写字体 WOFF2 存在、魔数合法（wOF2）、无 .woff 遗留且总计 <= 45 KB', () => {
    const fontsDir = resolve(ROOT, 'public/fonts');
    expect(existsSync(fontsDir)).toBe(true);

    const files = readdirSync(fontsDir);
    expect(files.some((f) => /\.woff$/i.test(f))).toBe(false);

    const enPath = resolve(fontsDir, 'hero-handwriting-en.woff2');
    const zhPath = resolve(fontsDir, 'hero-handwriting-zh.woff2');
    expect(existsSync(enPath)).toBe(true);
    expect(existsSync(zhPath)).toBe(true);

    const enBuf = readFileSync(enPath);
    const zhBuf = readFileSync(zhPath);
    expect(enBuf.subarray(0, 4).toString('ascii')).toBe('wOF2');
    expect(zhBuf.subarray(0, 4).toString('ascii')).toBe('wOF2');

    const totalBytes = statSync(enPath).size + statSync(zhPath).size;
    expect(totalBytes).toBeLessThanOrEqual(45 * 1024);
  });

  it('2. src/style.css 完整恢复 HEAD 原版浅米白与 26px 细方格，移除 .manuscript-home-canvas 并保留手写 Hero 字体令牌', () => {
    const css = readFileSync(resolve(ROOT, 'src/style.css'), 'utf8');

    // 已彻底移除做旧五线谱底纹
    expect(css).not.toContain('.manuscript-home-canvas');

    // 完整恢复 HEAD 原版色彩与 26px 细方格
    expect(css).toContain('--bg-shell: #f6f2ea;');
    expect(css).toContain('--bg-card: #ffffff;');
    expect(css).toContain('--brand-primary: #c2410c;');
    expect(css).toContain('--brand-focus: #c2410c;');
    expect(css).toContain('.editorial-grid-canvas');
    expect(css).toContain('#faf7f1');
    expect(css).toContain('26px 26px');

    // 保留手写钢笔 Hero 艺术字与手绘下划线
    expect(css).toContain('@font-face');
    expect(css).toContain("'OrangeHeroHandEn'");
    expect(css).toContain("'OrangeHeroHandZh'");
    expect(css).toContain('--font-hero-art');
    expect(css).toContain('.font-hero-art');
    expect(css).toContain('.hero-sketch-underline-path');
  });

  it('3. DesktopEditorialHome 与手机首页恢复透出原版画布（无 .manuscript-home-canvas）', () => {
    const desktopHome = readFileSync(
      resolve(ROOT, 'src/components/desktop/DesktopEditorialHome.vue'),
      'utf8'
    );
    const libraryView = readFileSync(resolve(ROOT, 'src/views/LibraryView.vue'), 'utf8');
    const practiceView = readFileSync(resolve(ROOT, 'src/views/PracticeView.vue'), 'utf8');
    const instrumentView = readFileSync(resolve(ROOT, 'src/views/InstrumentView.vue'), 'utf8');
    const dashboardView = readFileSync(resolve(ROOT, 'src/views/DashboardView.vue'), 'utf8');

    expect(desktopHome).not.toContain('manuscript-home-canvas');
    expect(libraryView).not.toContain('manuscript-home-canvas');
    expect(practiceView).not.toContain('manuscript-home-canvas');
    expect(instrumentView).not.toContain('manuscript-home-canvas');
    expect(dashboardView).not.toContain('manuscript-home-canvas');
  });

  it('4. DesktopEditorialHome 真实挂载：Hero 使用 font-hero-art 与手绘下划线，保留圆点并维持工作区 Tab 为 font-display', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: DesktopEditorialHome },
        { path: '/practice', component: { template: '<div />' } },
        { path: '/instrument', component: { template: '<div />' } },
        { path: '/settings', component: { template: '<div />' } },
        { path: '/ear-training', component: { template: '<div />' } },
        { path: '/recordings', component: { template: '<div />' } },
      ],
    });
    await router.push('/');
    await router.isReady();

    const wrapper = mount(DesktopEditorialHome, {
      props: {
        isDraggingFiles: false,
        highlightImport: false,
        importedSeq: 0,
      },
      global: {
        plugins: [router],
      },
    });
    await flushPromises();

    expect(wrapper.find('.manuscript-home-canvas').exists()).toBe(false);

    const heroHeading = wrapper.find('[data-testid="editorial-hero-heading"]');
    expect(heroHeading.exists()).toBe(true);
    expect(heroHeading.classes()).toContain('font-hero-art');
    expect(heroHeading.text()).toContain('Orange');
    expect(heroHeading.text()).toContain('弹响');
    expect(heroHeading.text()).toContain('真钢琴.');

    const sketchUnderline = wrapper.find('[data-testid="hero-sketch-underline"]');
    expect(sketchUnderline.exists()).toBe(true);
    expect(sketchUnderline.findAll('path').length).toBe(1);

    // 切换英文依然正常渲染
    setLocale('en-US');
    await flushPromises();
    expect(heroHeading.text()).toContain('plays');
    expect(heroHeading.text()).toContain('music.');

    // 切到曲馆工作区时，「乐曲 | 课程」子切换仍保留清晰耐读的 font-display
    await router.push('/?tab=repertoire');
    await flushPromises();
    const tabs = wrapper.findAll('[role="tab"]');
    expect(tabs.length).toBe(2);
    expect(tabs[0].classes()).toContain('font-display');

    wrapper.unmount();
  });

  it('5. 静态缓存放行 /fonts/ 防 HTML 污染，theme-color 恢复 #F6F2EA 且合规署名同步 v1.3.1', () => {
    const vercelJson = readFileSync(resolve(ROOT, 'vercel.json'), 'utf8');
    const headersFile = readFileSync(resolve(ROOT, 'public/_headers'), 'utf8');
    const viteConfig = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

    expect(vercelJson).toContain('fonts/');
    expect(vercelJson).toContain('/fonts/(.*)');
    expect(headersFile).toContain('/fonts/*');
    expect(viteConfig).toContain('fonts/*.woff2');
    expect(viteConfig).toContain('#F6F2EA');
    expect(indexHtml).toContain('#F6F2EA');
    expect(indexHtml).toContain('/fonts/hero-handwriting-en.woff2');
    expect(indexHtml).toContain('/fonts/hero-handwriting-zh.woff2');

    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.5');
    expect(APP_CONFIG.version).toBe('v1.3.5');

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    const notices = readFileSync(resolve(ROOT, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8');

    expect(rootCredits).toBe(publicCredits);
    expect(rootCredits).toContain('v1.3.5');
    expect(rootCredits).toContain('Caveat');
    expect(rootCredits).toContain('Zhi Mang Xing');
    expect(rootCredits).toContain('SIL OFL 1.1');

    expect(notices).toContain('v1.3.5');
    expect(notices).toContain('Caveat');
    expect(notices).toContain('Zhi Mang Xing');
    expect(notices).toContain('SIL OFL 1.1');
  });
});

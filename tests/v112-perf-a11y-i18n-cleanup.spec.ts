// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineComponent, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP_CONFIG } from '../src/config/app';
import { MAX_IMPORT_FILE_BYTES as LIMIT_BYTES } from '../src/config/import-limits';
import { GRADED_CURRICULUM } from '../src/data/curriculum';
import {
  formatDateKey as scorerReexportDateKey,
  localDayTimestamp as scorerReexportLocalDay,
} from '../src/engine/evaluator/scorer';
import { MAX_IMPORT_FILE_BYTES as parserReexportLimit } from '../src/engine/score/musicxml-parser';
import { setLocale } from '../src/i18n';
import { buildAppRoutes, resolveActiveNavIndex } from '../src/router/routes';
import { resolveDisplayUserName } from '../src/storage/repository';
import { useLibraryStore } from '../src/stores/library';
import { useDialogA11y } from '../src/composables/useDialogA11y';
import { formatDateKey, localDayTimestamp } from '../src/utils/date';
import DesktopEditorialHome from '../src/components/desktop/DesktopEditorialHome.vue';
import SideMenuDrawer from '../src/components/layout/SideMenuDrawer.vue';
import ToggleSwitch from '../src/components/ui/ToggleSwitch.vue';

const ROOT = resolve(__dirname, '..');

function walkFiles(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

describe('v1.2.0 Perf Slimming, A11y Stack, Routing & Cleanup', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    setLocale('zh-CN');
  });

  afterEach(() => {
    setLocale('zh-CN');
    document.body.innerHTML = '';
  });

  it('1. 模块1：LibraryView 与 DesktopEditorialHome 切断 scorer/musicxml 静态导入，async 加载与 Vite workbox 排除生效', () => {
    const libraryViewSrc = readFileSync(resolve(ROOT, 'src/views/LibraryView.vue'), 'utf8');
    const editorialHomeSrc = readFileSync(
      resolve(ROOT, 'src/components/desktop/DesktopEditorialHome.vue'),
      'utf8'
    );
    const drawerSrc = readFileSync(
      resolve(ROOT, 'src/components/layout/SideMenuDrawer.vue'),
      'utf8'
    );
    const dashboardSrc = readFileSync(resolve(ROOT, 'src/views/DashboardView.vue'), 'utf8');
    const repoSrc = readFileSync(resolve(ROOT, 'src/storage/repository.ts'), 'utf8');

    expect(libraryViewSrc).not.toMatch(/engine\/evaluator\/scorer/);
    expect(libraryViewSrc).not.toMatch(/engine\/score\/musicxml-parser/);
    expect(editorialHomeSrc).not.toMatch(/engine\/evaluator\/scorer/);
    expect(editorialHomeSrc).not.toMatch(/engine\/score\/musicxml-parser/);
    expect(drawerSrc).not.toMatch(/engine\/evaluator\/scorer/);
    expect(dashboardSrc).not.toMatch(/engine\/evaluator\/scorer/);
    expect(repoSrc).not.toMatch(/engine\/evaluator\/scorer/);

    expect(libraryViewSrc).not.toMatch(/opensheetmusicdisplay/);
    expect(libraryViewSrc).not.toMatch(/echarts/);
    expect(libraryViewSrc).toContain("import DesktopEditorialHome from '../components/desktop/DesktopEditorialHome.vue'");

    // 向后兼容重导出保持一致
    expect(scorerReexportDateKey).toBe(formatDateKey);
    expect(scorerReexportLocalDay).toBe(localDayTimestamp);
    expect(parserReexportLimit).toBe(LIMIT_BYTES);

    const viteCfg = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('globIgnores');
    expect(viteCfg).toContain('osmd-*.js');
    expect(viteCfg).toContain('echarts-*.js');
    expect(viteCfg).toContain('orange-music-app-chunks-v1');
  });

  it('2. 模块2：全仓所有 ToggleSwitch 具备 aria-label，双语兜底正确，且 useDialogA11y LIFO 栈仅关闭栈顶弹窗', async () => {
    const vueFiles = walkFiles(resolve(ROOT, 'src'), ['.vue']);
    const missingAriaLabels: string[] = [];
    for (const file of vueFiles) {
      const content = readFileSync(file, 'utf8');
      const tags = content.match(/<ToggleSwitch\b[\s\S]*?>/g) ?? [];
      for (const tag of tags) {
        if (!/:?aria-label\s*=/.test(tag)) {
          missingAriaLabels.push(`${file}: ${tag}`);
        }
      }
    }
    expect(missingAriaLabels).toEqual([]);

    // ToggleSwitch 英文兜底标签不应包含硬编码中文
    setLocale('en-US');
    const enToggle = mount(ToggleSwitch, {
      props: { modelValue: false },
    });
    expect(enToggle.get('button').attributes('aria-label')).toBe('Toggle switch');
    enToggle.unmount();

    // useDialogA11y LIFO 栈：开启 A 后再叠开 B，按一次 Escape 仅关闭 B
    const openA = ref(true);
    const openB = ref(false);
    let closedA = 0;
    let closedB = 0;

    const NestedDialogs = defineComponent({
      setup() {
        const refA = ref<HTMLElement | null>(null);
        const refB = ref<HTMLElement | null>(null);
        useDialogA11y(
          () => openA.value,
          refA,
          () => {
            closedA += 1;
            openA.value = false;
          }
        );
        useDialogA11y(
          () => openB.value,
          refB,
          () => {
            closedB += 1;
            openB.value = false;
          }
        );
        return { openA, openB, refA, refB };
      },
      template: `
        <div>
          <div v-if="openA" ref="refA" tabindex="-1"><button type="button">Inside A</button></div>
          <div v-if="openB" ref="refB" tabindex="-1"><button type="button">Inside B</button></div>
        </div>
      `,
    });

    const stackWrapper = mount(NestedDialogs, { attachTo: document.body });
    await flushPromises();

    openB.value = true;
    await flushPromises();

    // 第一次 Escape：只关栈顶 B
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(closedB).toBe(1);
    expect(openB.value).toBe(false);
    expect(closedA).toBe(0);
    expect(openA.value).toBe(true);

    // 第二次 Escape：此时栈顶为 A，关闭 A
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(closedA).toBe(1);
    expect(openA.value).toBe(false);
    stackWrapper.unmount();
  });

  it('3. 模块3：404 兜底路由生效、/settings 导航索引为 -1，且 DesktopEditorialHome ArrowRight 切 Tab 同步 URL query', async () => {
    expect(resolveActiveNavIndex('/settings')).toBe(-1);
    expect(resolveActiveNavIndex('/ear-training')).toBe(-1);

    const dummy = { template: '<div />' };
    const routes = buildAppRoutes({
      library: dummy,
      practice: dummy,
      instrument: dummy,
      archive: dummy,
      recordings: dummy,
      settings: dummy,
      earTraining: dummy,
    });
    expect(routes.some((r) => r.path === '/:pathMatch(.*)*' && r.redirect === '/')).toBe(true);

    const router = createRouter({
      history: createMemoryHistory(),
      routes,
    });
    await router.push('/non-existent-route-xyz');
    await router.isReady();
    expect(router.currentRoute.value.path).toBe('/');

    await router.push('/?tab=repertoire');
    await flushPromises();

    const libraryStore = useLibraryStore();
    await libraryStore.init();
    const homeWrapper = mount(DesktopEditorialHome, {
      global: {
        plugins: [router],
        stubs: { Teleport: true, EditorialMotionDemo: true },
      },
    });
    await flushPromises();

    const repertoireTab = homeWrapper.get('#editorial-tab-repertoire');
    expect(repertoireTab.attributes('aria-selected')).toBe('true');

    await repertoireTab.trigger('keydown', { key: 'ArrowRight' });
    await flushPromises();

    expect(router.currentRoute.value.query.tab).toBe('courses');
    expect(homeWrapper.get('#editorial-tab-courses').attributes('aria-selected')).toBe('true');
    expect(homeWrapper.find('#editorial-tabpanel-courses[role="tabpanel"]').exists()).toBe(true);
    homeWrapper.unmount();
  });

  it('4. 模块4：英文漏译清零、默认昵称展示 Piano Learner、源码零 Oil 参考词与死资产 up.mp3 彻底清理', async () => {
    for (const stage of GRADED_CURRICULUM) {
      expect(stage.focusSkillEn.trim().length).toBeGreaterThan(0);
      expect(stage.subtitleEn.trim().length).toBeGreaterThan(0);
    }

    expect(resolveDisplayUserName('钢琴练习者', 'en-US')).toBe('Piano Learner');
    expect(resolveDisplayUserName('钢琴练习者', 'zh-CN')).toBe('钢琴练习者');
    expect(resolveDisplayUserName('Alice', 'en-US')).toBe('Alice');

    setLocale('en-US');
    const drawerSrc = readFileSync(
      resolve(ROOT, 'src/components/layout/SideMenuDrawer.vue'),
      'utf8'
    );
    expect(drawerSrc).toContain('item.difficultyLabelEn || item.difficultyLabel');
    expect(SideMenuDrawer).toBeTruthy();

    const homeSrc = readFileSync(
      resolve(ROOT, 'src/components/desktop/DesktopEditorialHome.vue'),
      'utf8'
    );
    const detailSheetSrc = readFileSync(
      resolve(ROOT, 'src/components/ScoreDetailSheet.vue'),
      'utf8'
    );
    expect(detailSheetSrc).toContain('msg.library.barsUnit');
    expect(homeSrc).not.toMatch(/locale === 'en-US' \? 'm' : '小节'/);

    const srcFiles = walkFiles(resolve(ROOT, 'src'), ['.ts', '.vue', '.css']);
    const oilMatches: string[] = [];
    for (const file of srcFiles) {
      const content = readFileSync(file, 'utf8');
      if (/Oil®|Oil Skills/i.test(content)) {
        oilMatches.push(file);
      }
    }
    expect(oilMatches).toEqual([]);

    expect(existsSync(resolve(ROOT, 'public/samples/grand_piano/pedals/up.mp3'))).toBe(false);
    const manifestJson = readFileSync(resolve(ROOT, 'public/samples/manifest.json'), 'utf8');
    expect(manifestJson).not.toContain('pedals/up.mp3');
  });

  it('5. 模块5：全仓版本号同步为 1.3.1 / v1.3.1 且合规文档逐字节一致', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('1.3.5');
    expect(APP_CONFIG.version).toBe('v1.3.5');

    const rootLicense = readFileSync(resolve(ROOT, 'LICENSE'));
    const publicLicense = readFileSync(resolve(ROOT, 'public/LICENSE.txt'));
    expect(publicLicense.equals(rootLicense)).toBe(true);

    const rootCredits = readFileSync(resolve(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(resolve(ROOT, 'public/CREDITS.md'), 'utf8');
    expect(publicCredits).toBe(rootCredits);
    expect(rootCredits).toContain('v1.3.5');

    expect(readFileSync(resolve(ROOT, 'public/THIRD_PARTY_NOTICES.txt'), 'utf8')).toContain(
      'v1.3.5'
    );
    expect(readFileSync(resolve(ROOT, 'README.md'), 'utf8')).toContain('v1.3.5');
    expect(readFileSync(resolve(ROOT, 'docs/dev-history/README.md'), 'utf8')).toContain('v1.3.5');
  });
});

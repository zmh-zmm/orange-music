# Orange Music v1.1.2 全面加固第三棒（收官终版）任务书：首屏性能瘦身、全站 A11y 闭环、路由/双语与仓内洁净度收口

> **定位与背景**：前两棒（`v1.1.0` + `v1.1.1`）已 100% 清零五板块盲评全部 15 项 P0 缺陷与核心 P1 缺陷（全仓 `35` 文件 / `209` 用例全绿）。本任务书为第三棒轻量收官包（`v1.1.2`），专注把首屏加载体积、全站无障碍（A11y）、路由健壮性、英文模式细节与开源代码洁净度一次性打磨到位，冲刺全项目 **90+ 工程标杆**。

---

## 0. 必须严守的不可破坏红线

1. **零退化红线**：
   - 保持 `v1.1.0` 的 PWA `registerType: 'prompt'`、`orientation: 'any'`、托管安全响应头、`LICENSE` 逐字节一致（CI 含 `cmp` 校验）、平板软键盘防坍塌与 `v1.1.1` 全套练琴/导出/导入防线；
   - 保持手机 `<768px` 极简顶栏（无小太阳）与底栏、四档原生阶梯比例、30 首曲库 + 6 门教材、五线谱/简谱/瀑布流三视图、无声五维盲测与双轨录音导出零退化。
2. **向后兼容**：拆出 `formatDateKey` 与 `MAX_IMPORT_FILE_BYTES` 后，必须在原 `scorer.ts` / `musicxml-parser.ts` 保留 `export { ... }` 重导出，确保所有外部与既有单测引用零破坏。
3. **版本同步**：将 `package.json`（`1.1.2`）、`src/config/app.ts`（`v1.1.2`）、`CREDITS.md`、`public/CREDITS.md`、`public/THIRD_PARTY_NOTICES.txt`、`README.md`、`docs/dev-history/README.md` 同步升至 `v1.1.2`。

---

## 1. 模块 1：首屏加载与 PWA 预缓存大瘦身（卸掉 245 KB `scorer.js` + 减重 ~2 MB）

- **涉及文件**：新增 `src/utils/date.ts`、`src/config/import-limits.ts`；修改 `src/engine/evaluator/scorer.ts`、`src/engine/score/musicxml-parser.ts`、`src/views/LibraryView.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/views/DashboardView.vue`、`src/storage/repository.ts`、`vite.config.ts`
- **改造要求**：
  1. **剥离首页误载的 245 KB `scorer-*.js`**：
     - 新建纯零依赖模块 `src/utils/date.ts`（迁出 `formatDateKey`）与 `src/config/import-limits.ts`（迁出 `MAX_IMPORT_FILE_BYTES`）；
     - 在 `scorer.ts` 与 `musicxml-parser.ts` 中重导出上述符号保证向后兼容；
     - `LibraryView.vue`、`DesktopEditorialHome.vue`、`DashboardView.vue`、`repository.ts` 改为直接从新轻量模块导入，彻底切断首页对 `scorer.ts` / `JSZip` 的静态依赖（`dist/index.html` 不再预加载 `scorer-*.js`）。
  2. **按需懒加载 `DesktopEditorialHome` 降低移动端首屏 JS**：
     - `LibraryView.vue` 将 `DesktopEditorialHome` 改为 `defineAsyncComponent(() => import('../components/desktop/DesktopEditorialHome.vue'))`，使手机端首访 `/` 无需下载 2,113 行桌面首页代码，同时显著压低主入口 `dist/assets/index-*.js` 体积（远离 500 KB 警戒线）。
  3. **PWA 预缓存精准减重（兼顾离线能力与首访提速）**：
     - `vite.config.ts` 的 `workbox` 增加 `globIgnores: ['**/assets/osmd-*.js', '**/assets/echarts-*.js']`（不再在首次打开首页就强拉 1.44 MB OSMD 与 500 KB ECharts，首访 precache 直降 ~2 MB）；
     - 在 `runtimeCaching` 新增 `/assets/*.js` 的 `CacheFirst` 规则（带 `NO_HTML_CACHE_PLUGIN`），首次进入练琴台/档案页后自动永久离线缓存（保留既有 `.mxl`/`.webp` 离线可用性且兼容 `v090` 测试）。

---

## 2. 模块 2：全站无障碍（A11y）100% 闭环与弹窗 LIFO 栈控

- **涉及文件**：`src/components/ui/ToggleSwitch.vue`、`src/composables/useDialogA11y.ts`、`src/components/DeviceConnectModal.vue`、`src/views/PracticeView.vue`、`src/views/SettingsView.vue`、`src/views/RecordingsView.vue`、`src/views/EarTrainingView.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/components/layout/SideMenuDrawer.vue`、`src/components/layout/AppShell.vue`、`src/components/ui/ThemeModeSwitch.vue`、`src/components/ui/BottomSheet.vue`、`src/App.vue`
- **改造要求**：
  1. **补齐全部 8 处缺失 `:aria-label` 的 `<ToggleSwitch>`**：
     - `DeviceConnectModal.vue`（2 处）、`PracticeView.vue`（4 处：`mockBleConnected`、`practiceAudioEnabled`、`metronomeEnabled`、`loopEnabled`）、`SettingsView.vue`（2 处：`enablePedalDoubleTap`、`enableLowKeyShortcuts`）全部传入精确双语 `:aria-label`；
     - `ToggleSwitch.vue` 兜底默认文案改为从 `useMessages()` 读取双语标签（绝不在英文下朗读硬编码中文 `'切换开关'`）。
  2. **`useDialogA11y.ts` 升级为模块级 LIFO 弹窗栈 + 可选 `initialFocusRef`**：
     - 维护 `dialogStack: symbol[]`，仅栈顶弹窗响应 `Escape` 与 `Tab` Focus Trap（多弹窗叠加按 `Escape` 只关闭最顶层，互不抢焦点）；
     - 支持可选第 4 参数 `{ initialFocusRef?: Ref<HTMLElement | null> }`；
     - `SettingsView.vue` 移除与 `useDialogA11y` 重复的 `window.addEventListener('keydown', handleDialogKeydown)`，并把 `clearCancelBtnRef` 交给 `initialFocusRef` 消除焦点竞态。
  3. **补齐 WAI-ARIA Tabs / Radiogroup / 导航 / 手风琴 / 彩蛋浮层与焦点对比度**：
     - `DesktopEditorialHome.vue` 5-Tab `role="tablist"` 补齐 `ArrowLeft / ArrowRight / Home / End` 键盘切换、roving `tabindex`、`aria-controls` 与 `role="tabpanel"`；迷你钢琴键补齐 `Enter / Space` 键盘发声与 `onBeforeUnmount` / `window.blur` 自动释放残留 `noteOff`；
     - `SideMenuDrawer.vue` 语言 `role="radiogroup"` 补齐 `ArrowLeft / ArrowRight` 与 roving `tabindex`；当 `uiStore.isWebStudioLayout` 切为 `true` 时自动关闭已打开抽屉；
     - `AppShell.vue` 桌面与手机 `<nav>` 补齐本地化 `aria-label` 与激活项 `:aria-current="... ? 'page' : undefined"`；
     - `App.vue` 全屏彩蛋浮层补 `role="dialog" aria-modal="true"` 并接入 `useDialogA11y`；彩蛋提示文案去掉 `opacity-75`（确保浅色底对比度 `>= 6.5:1`）；
     - `SettingsView.vue` 手风琴按钮补 `:aria-expanded`；`SettingsView` / `RecordingsView` / `EarTrainingView` 5 处 `SegmentedControl` 补 `:aria-label`；`EarTrainingView` 调性按钮补 `:aria-pressed`、「下一题」补 `focus-ring`；
     - `ThemeModeSwitch.vue` 补 `ArrowUp / ArrowDown / Home / End` 并将 `focus-visible:ring-[var(--brand-primary)]` 统一换为 `.focus-ring`；清理 `BottomSheet.vue` 被行内样式覆盖的死背景类。

---

## 3. 模块 3：404 兜底路由、桌面 5-Tab 同步 URL 与导航单一来源

- **涉及文件**：`src/router/routes.ts`、`src/components/layout/AppShell.vue`、`src/components/desktop/DesktopEditorialHome.vue`
- **改造要求**：
  1. **单一导航索引源 + 404 兜底（`src/router/routes.ts`）**：
     - `resolveActiveNavIndex(path)` 中 `/ear-training` 与 `/settings` 统一返回 `-1`（`AppShell.vue` 直接使用 `resolveActiveNavIndex(route.path)` 不再重复硬覆写）；
     - `buildAppRoutes` 末尾补充 `{ path: '/:pathMatch(.*)*', redirect: '/' }`，防止非法 hash 路径渲染纯白空壳；
  2. **桌面 5-Tab 双向同步 `route.query.tab`**：
     - `DesktopEditorialHome.vue` 切换 Tab 时调用 `router.replace({ query: { ...route.query, tab: nextTab } })`（默认 `'featured'` 可保持整洁或显式写入），确保从「课程/曲馆/琴房/档案」Tab 点进子页后再按浏览器「返回」能精准回到原 Tab，不再重置回「精选」。

---

## 4. 模块 4：英文模式剩余漏译清零 + 开源仓库代码洁净度收口

- **涉及文件**：`src/data/curriculum.ts`、`src/views/PracticeView.vue`、`src/components/layout/SideMenuDrawer.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/storage/repository.ts`、`src/i18n/en-US.ts`、`src/views/LibraryView.vue`、`src/style.css`、`public/samples/manifest.json`（及删除废弃的 `public/samples/grand_piano/pedals/up.mp3`）
- **改造要求**：
  1. **清零英文模式漏译**：
     - `src/data/curriculum.ts` 为全部阶梯关卡补齐 `focusSkillEn` 与 `subtitleEn`，`PracticeView.vue` 选曲列表按当前 `locale` 展示（告别英文模式下出现「五指位 · 四分音符」）；
     - `SideMenuDrawer.vue`（约 147 行）「Jump Back In」曲目徽章按 `locale` 读取 `difficultyLabelEn`（告别英文模式下显示「入门 / 本地导入」）；
     - `DesktopEditorialHome.vue` 英文曲目卡片把 `69m · 44 BPM` 修正为 `69 bars · 44 BPM`（避免误读为 69 分钟）；`en-US.ts` 导入失败文案更新为涵盖 MusicXML / MXL / MIDI；
     - 默认用户昵称在英文模式下（当值为默认 `'钢琴练习者'` 且 `locale === 'en-US'` 时）优雅展示为 `'Piano Learner'`（不破坏已有自定义昵称）。
  2. **开源代码注释与冗余资产清理**：
     - 清理 `src/views/LibraryView.vue`、`src/style.css`、`src/components/desktop/DesktopEditorialHome.vue` 源码注释中残留的外部设计参考品牌词 `Oil®` / `Oil Skills`（改用中性描述如「编辑杂志风居中单栏布局」）；
     - 删除全仓零调用的废弃文件 `public/samples/grand_piano/pedals/up.mp3` 并从 `public/samples/manifest.json` 移除对应条目。

---

## 5. 模块 5：验收单测与发布闭环

- **涉及文件**：新增 `tests/v112-perf-a11y-i18n-cleanup.spec.ts`（并按需更新若受 `resolveActiveNavIndex('/settings') === -1` 影响的旧单测断言）
- **改造要求**：
  1. 新增 **`tests/v112-perf-a11y-i18n-cleanup.spec.ts`** 覆盖：
     - `LibraryView.vue` 与 `DesktopEditorialHome.vue` 不直接从 `engine/evaluator/scorer` 或 `engine/score/musicxml-parser` 导入运行期代码，且 `LibraryView.vue` 使用 `defineAsyncComponent` 懒加载 `DesktopEditorialHome`；
     - `vite.config.ts` 的 `workbox.globIgnores` 排除 `osmd-*.js` 与 `echarts-*.js`；
     - 全仓 `src/**/*.vue` 中不存在缺少 `aria-label` 的 `<ToggleSwitch` 标签；`useDialogA11y` 多层叠弹窗按一次 `Escape` 仅关闭最顶层弹窗；
     - `buildAppRoutes` 含 `/:pathMatch(.*)*` 404 兜底，`resolveActiveNavIndex('/settings') === -1`；
     - `DesktopEditorialHome` 5-Tab 键盘 `ArrowRight` 切 Tab 并同步更新 `route.query.tab`；
     - `curriculum.ts` 每条阶梯均含非空 `focusSkillEn`，`SideMenuDrawer.vue` 按 `locale` 取英文难度标；`src/**` 源码零 `Oil®` / `Oil Skills` 注释残留，`public/samples/grand_piano/pedals/up.mp3` 已清理；
     - 版本号全仓同步为 `1.1.2` / `v1.1.2`。
  2. 运行全量 `npm run test`（100% 全绿，零超时）；
  3. 运行 `npm run build`，实测并汇报：
     - `dist/index.html` 彻底不含 `scorer-*.js` modulepreload；
     - `dist/assets/index-*.js` 瘦身前后的体积对比、`dist/sw.js` precache 总条数/总大小对比；
     - `dist/assets/*.woff = 0`、`LICENSE` 与 `public/LICENSE.txt` / `dist/LICENSE.txt` 逐字节一致、`THIRD_PARTY_NOTICES.txt` 同步 `v1.1.2`、根目录整洁。
  4. 全部通过后提交并 `git push` 至 GitHub `main` 分支，确认 CI 绿勾与 Cloudflare Pages 自动更新 `https://orange-music.pages.dev`，汇报实证结果。

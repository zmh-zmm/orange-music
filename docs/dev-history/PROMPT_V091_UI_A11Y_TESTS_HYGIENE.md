# Orange Music v0.9.1 开发任务书：UI / 可访问性精修 + 真实单测升级 + 开源仓库整洁化（两棒计划 · 第二棒）

> **定位与背景**：本任务书承接已落地的 `v0.9.0` 第一棒（核心引擎校准 + 性能离线跃升 + 开源合规清零），作为上线公网前的**第二棒收官任务**，集中解决剩余全部 **UI/交互/可访问性 P1（F-20 ~ F-23）**、**单测含金量升级（F-24）**、**高性价比 P2 细节打磨（F-34、F-36 ~ F-41、F-43、F-44）**，以及**开源仓库根目录整洁化**。
>
> **完成后目标**：项目达到「随时可 0 元上线公网 + 经得起大厂面试官与开源社区检视」的准 `v1.0` 发布状态。

---

## 0. 必须严守的不可破坏红线

1. **严禁回退用户既有设计决策（明确不做项）**：
   - **不做 F-35**：保持桌面端 Hero「左 Logo 文字块 + 右素描火柴人钢琴」居中聚拢排版（`max-w-[1080px] xl:max-w-[1160px] mx-auto`），**严禁**为了与下方卡片左对齐而拉回中间空洞！
   - **不做 F-42**：保持手机端顶栏干净（无右上角小太阳）、抽屉页脚仅保留语言切换，外观明暗切换只保留在 `/settings` 设置页。
2. **不破坏 `v0.9.0` 第一棒成果**：
   - 保持 `dist/assets/*.woff` 为 `0`、`osmd`/`charts` 不进首页首屏、21 首 `.mxl` + `hero`/`covers` + 关键字体离线预缓存、品牌词表 0 命中、演示数据隔离、`LICENSE.txt` / `CREDITS.md` / `THIRD_PARTY_NOTICES.txt` 随 `dist/` 发布。
3. **版本同步**：将 `src/config/app.ts`、`package.json`、`CREDITS.md`、`public/CREDITS.md`、`README.md` 统一升至 `0.9.1` / `v0.9.1`。

---

## 1. 模块 A：UI 交互与可访问性 P1 精修（F-20、F-21、F-22、F-23、F-41）

### A1. 手机端触控热区抬升与最小字号底线（修复 F-20、F-41）
- **涉及文件**：`src/components/ScoreViewer.vue`、`src/components/JianpuScoreViewer.vue`、`src/components/WaterfallScoreViewer.vue`、`src/views/PracticeView.vue`、`src/components/PracticeGuideTip.vue`、`src/components/layout/AppShell.vue`
- **改造要求**：
  1. **三视图谱面切换胶囊**（`notation-pill-staff` / `notation-pill-jianpu` / `notation-pill-waterfall`）：
     - 移动端字号从 `text-[10.5px]` 统一提升至 `text-[12px]`（`lg:text-[13px]` 保持）；
     - 移动端按钮高度由 ~19.8px 抬升至 **`min-h-[34px] px-2.5`**（同时注意外层胶囊排布紧凑，保证 390px 竖屏不折行、不产生横向溢出）。
  2. **练琴台高频操作按钮**（移动端）：
     - 「隐藏/展开键盘」条、谱窗翻页按钮、练习参数入口、提示条「去设置」与「关闭」按钮、左上角抽屉汉堡按钮等，在移动端统一抬升至 **`min-h-[36px]`~`min-h-[40px]`**（图标按钮至少 `w-9 h-9` / `w-10 h-10`），确保真机拇指单手好点不误触。
  3. **最小字号底线**：清查练琴台及各交互按钮上的 `< 11px` 极小字（纯装饰水印/黑键音名标签除外），交互按钮文本移动端底线统一 `>= 12px`。

### A2. 桌面端键盘焦点环全站补齐（修复 F-21）
- **涉及文件**：`src/style.css`、`src/components/layout/AppShell.vue`、`src/components/desktop/DesktopEditorialHome.vue`（以及其他含裸 `focus:outline-none` 的交互按钮）
- **改造要求**：
  1. 在 `src/style.css` 增加全局键盘焦点可见性兜底样式：
     ```css
     :where(button, a, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])):focus-visible {
       outline: 2px solid #c2410c;
       outline-offset: 2px;
     }
     [data-theme="dark"] :where(button, a, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])):focus-visible {
       outline-color: #fb923c;
     }
     ```
  2. 将 `AppShell.vue`、`DesktopEditorialHome.vue` 中所有裸写的 `focus:outline-none` 替换为 `focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C2410C] dark:focus-visible:ring-[#FB923C] focus-visible:ring-offset-2`（或移除遮蔽 `:focus-visible` 的 `focus:outline-none`，仅使用 `focus:outline-none` 搭配显式 `focus-visible:ring-2`）。
  3. **验收基准**：1440×900 亮/暗双主题下打开 `/#/` 连续按 `Tab` 键 8 次，**8/8** 聚焦元素均有清晰可见的高对比度焦点环（鼠标点击不出现难看黑框）。

### A3. 未选中主导航 Tab 与橙色按钮对比度达标（修复 F-22、F-38）
- **涉及文件**：`src/components/desktop/DesktopEditorialHome.vue`、`src/style.css`、`src/components/ScoreViewer.vue`、`src/components/JianpuScoreViewer.vue`、`src/components/WaterfallScoreViewer.vue`、`src/views/EarTrainingView.vue`
- **改造要求**：
  1. **未选中 5-Tab 对比度（F-22）**：将 `DesktopEditorialHome.vue` 中未选中主导航 Tab 的 `opacity-40` 调整为 **`opacity-65`**（`hover:opacity-90`），亮色模式下对比度从 2.47:1 提升至 ≥ 4.5:1，视觉层级仍明显低于选中态的 `opacity-100`。
  2. **橙色强调色白字对比度（F-38）**：
     - 将承托白色文字的亮橙主按钮与激活胶囊底色沉稳微调至 **`#C2410C`**（白字对比度 `5.18:1`，稳过 WCAG AA 4.5:1 标准）：
       - `src/style.css` `.btn-brand-glow` 渐变改为 `linear-gradient(135deg, #C2410C 0%, #9A3412 100%)`；
       - `DesktopEditorialHome.vue` 01 卡音色胶囊激活态、瀑布流激活胶囊、耳训统计数字（亮色模式改用 `#C2410C` / 暗色模式 `#FB923C`）及 Hero `®` 标（改 `#C2410C`）同步校对。

### A4. 设置页「清空全部数据」二次确认弹窗（修复 F-23）
- **涉及文件**：`src/views/SettingsView.vue`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. 点击「清空全部数据」按钮不再直接执行 `libraryStore.clearAllData()`，改为打开确认弹窗（复用项目 `BottomSheet.vue` 或无障碍 `role="alertdialog"` 模态框）：
     - 标题：「确认清空全部本地数据？」/ `Clear all local data?`；
     - 明确列出删除范围：所有测评报告、演奏录音档案、自导入乐谱、收藏夹及个人偏好（无法撤销，建议先导出备份）；
     - 提供「取消」（默认聚焦）与红色高危按钮「确认永久清空」两个按钮，且支持 `ESC` 关闭。
  2. 仅在点击「确认永久清空」后执行 `clearAllData()`、关闭弹窗并弹出 toast。

---

## 2. 模块 B：高性价比 P2 细节收口（F-34、F-36、F-37、F-39、F-40、F-43、F-44）

### B1. 手机竖屏练琴台释放谱面高度（修复 F-34）
- **涉及文件**：`src/views/PracticeView.vue`、`src/components/PracticeGuideTip.vue`
- **改造要求**：
  - 移动端竖屏（`< 1024px`）进入 `/practice` 时，键盘快捷键提示条 `PracticeGuideTip` **默认收起**（桌面端可保留或按用户关闭记忆），并在练琴台控制栏保留一个清晰的 `?` 图标按钮按需展开/收起，立刻为手机竖屏多释放 50–70px 谱面阅读高度。

### B2. 1024–1149px 首页 01 卡胶囊防折行 + 多语言文案与曲名对齐（修复 F-36、F-37）
- **涉及文件**：`src/components/desktop/DesktopEditorialHome.vue`、`src/i18n/en-US.ts`、`src/i18n/zh-CN.ts`、`src/views/DashboardView.vue`、`src/views/RecordingsView.vue`
- **改造要求**：
  1. **防逐字折行（F-36）**：`DesktopEditorialHome.vue` 01 卡「温润 / 均衡 / 明亮」分段胶囊及 02 卡「五线谱 / 双手简谱」切换按钮全部加 `whitespace-nowrap shrink-0`，确保 `1024px` 宽度下单行渲染不折行。
  2. **EN 文案与曲名本地化（F-37）**：
     - `src/i18n/en-US.ts`：`guideKeyboardLabel: 'Keyboard: '`（冒号后补空格）；
     - `DesktopEditorialHome.vue` 英文副标题改为 `Concert Grand · 3-Velocity Sampling · Blind\u00A0Assessment`（不换行空格防止 `Assessment` 孤字换行）；
     - `DashboardView.vue`、`RecordingsView.vue`、`DesktopEditorialHome.vue`（档案 Tab 列表）渲染报告与录音的曲名时，优先通过 `libraryStore.findScoreEntry(item.scoreId)` 解析当前语言标题（`locale === 'en-US' ? (entry?.titleEn || item.scoreTitle) : (entry?.title || item.scoreTitle)`），消除 EN 界面混出中文曲名的割裂感。

### B3. 耳训 0 次作答 & 录音页最高分口径消除矛盾（修复 F-39、F-40）
- **涉及文件**：`src/views/EarTrainingView.vue`、`src/views/RecordingsView.vue`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **耳训 0 次作答（F-39）**：`EarTrainingView.vue` 中 `accuracyPercent` 当 `totalAttempts.value === 0` 时返回 `null`，模板渲染为 `accuracyPercent === null ? '--' : `${accuracyPercent}%``。
  2. **录音页最高分说明（F-40）**：`RecordingsView.vue` 顶部统计摘要中的「最高」明确写清口径（中文：`真实测评最高` / 英文：`Best (Real)`），消除当列表里仅有演示录音（94/96 分）而顶部显示 `--` 时的视觉误解。

### B4. `SegmentedControl` 标准无障碍语义与键盘方向键（修复 F-43）
- **涉及文件**：`src/components/ui/SegmentedControl.vue`
- **改造要求**：
  - 将外层容器 `role="tablist"` 改为 `role="radiogroup"`（配合可选 `ariaLabel` prop），每个按钮改为 `role="radio"` + `:aria-checked="modelValue === opt.value"` + `:tabindex="modelValue === opt.value ? 0 : -1"`；
  - 绑定 `@keydown` 支持 `ArrowRight` / `ArrowDown`（下一项循环）、`ArrowLeft` / `ArrowUp`（上一项循环）、`Home`（第一项）、`End`（最后一项），切换时同步移动按钮焦点。

### B5. 工程与元信息杂项一键清扫（修复 F-44）
- **涉及文件**：`src/config/asset-url.ts`、`index.html`、`vite.config.ts`、`src/main.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`、`vitest.config.ts`
- **改造要求**：
  1. **清理死代码**：删除 `src/config/asset-url.ts` 中全仓未调用的 `assertSafeLocalAssetUrl`（或将其接入 `safe-fetch.ts`，两者择一保持零死代码）。
  2. **`index.html` 元信息补全**：
     - 添加 `<meta name="mobile-web-app-capable" content="yes" />`（紧邻 `apple-mobile-web-app-capable`，消除 Chromium 控制台弃用告警）；
     - 添加 `<meta name="description" content="Orange Music — 离线优先的免费开源智能钢琴练琴工作室：三力度真实三角钢琴本地采样、五线谱/双手简谱/60fps 瀑布流三视图、无声盲测与五维演奏分析。" />`；
     - 添加基础 Open Graph 元标签（`og:title`、`og:description`、`og:type="website"`）。
  3. **PWA manifest 语言与更新提示**：
     - `vite.config.ts` manifest 补充 `lang: 'zh-CN'`；
     - `src/main.ts` 的 `registerSW` 增加 `onOfflineReady` / `onNeedRefresh` 回调（轻量提示或安全刷新，保持 `autoUpdate` 体验顺滑）。
  4. **清理不实“解锁下一级”文案**：
     - `src/i18n/zh-CN.ts`（`dashboard.tipExcellent`）：将「五维表现均衡优秀，可以解锁下一级进阶曲目！」改为「五维表现均衡优秀，可以挑战更高难度的曲目了！」（`en-US.ts` 同步核对，因为所有曲目均自由开放、无锁门机制）。
  5. **优化 Vitest 执行速度**：
     - 检查 `vitest.config.ts` 配置（如启用合理的 `pool` / 减少重复环境开销），确保全量单测运行稳定且更快。

---

## 3. 模块 C：单测体系升级（修复 F-24）

- **安装开源开发依赖（仅 `devDependencies`，零生产体积开销）**：
  - `npm install -D fake-indexeddb @vue/test-utils`
  - （注意：Windows 环境下仅此命令若遇网络限制按规执行；完成后确认 `package.json` 的 `dependencies` 零新增。）
- **改造要求**：
  1. **精简合并脆弱的纯源码字符串样式断言**：
     - 审查 `tests/v053-desktop-scale-polish.spec.ts`、`v054-desktop-legibility.spec.ts`、`v055-typography-system.spec.ts`、`v056-wide-hero-studio.spec.ts`、`v057-hero-sketch-and-tabs.spec.ts`：
       - 移除互相冲突或过度脆弱的逐类名正则断言（例如同时要求某文件含/不含特定 px 类导致每次 UI 微调就爆红的负资产断言）；
       - 将其中真正有价值的架构契约（如字体自托管不退回微软雅黑、Hero 双主题 `.webp` 资产存在、封面 `loading="eager"`、5 大 Tab 数据完整性）收敛保留为一个精炼的 `tests/v05x-editorial-contracts.spec.ts`，删除被替代的碎片旧文件。
  2. **新增真 `IndexedDbPracticeRepository` 全闭环单测**：`tests/v091-indexeddb-repository.spec.ts`
     - 使用 `fake-indexeddb/auto` 直接实例化并测试真实 `IndexedDbPracticeRepository`（覆盖 ~430 行此前 0 覆盖的持久化核心代码）：
       - 真实建库、读写 `AssessmentReport` / `PerformanceRecording` / `UserSettings` / `CustomScore` / `favoriteScoreIds`；
       - 验证 `saveReport` 对 `isDemo: true` 绝不写入 `curriculumProgress`，对真实报告正确刷新最高星级与最高分；
       - 验证 `exportBundle` + `importBundle`（`merge` 保留 `Math.max` 进度、`replace` 原子覆盖、非法/脏字段被严格白名单清洗）；
       - 验证 `clearDemoData` 精准清除演示数据且正确重算受影响课程进度；
       - 验证 `clearAllData` 彻底清空所有表（含收藏夹）。
  3. **新增核心 UI 组件行为单测**：`tests/v091-ui-components.spec.ts`
     - 使用 `@vue/test-utils` 真实挂载核心组件并验证交互行为：
       - `SettingsView.vue`：点击「清空全部数据」→ 弹出确认框且 `clearAllData` 未被调用 → 点「取消」关闭 → 再次打开点「确认永久清空」→ 触发 `clearAllData()`；
       - `EarTrainingView.vue`：初始 0 次作答显示 `--`，绝不显示 `100%`；
       - `SegmentedControl.vue`：渲染 `role="radiogroup"` 与 `role="radio"`，触发 `ArrowRight` / `ArrowLeft` 正确切换 `update:modelValue`；
       - `JianpuScoreViewer.vue`：传入 `currentStepIndex`（已映射全局步进）时，准确给对应 `data-active-step="true"` 拍位列加高亮。

---

## 4. 模块 D：开源仓库根目录整洁化（面试官 & 开源门面收尾）

- **改造要求**：
  1. **归档历史过程文档（只移动，不删除）**：
     - 新建目录 `docs/dev-history/`；
     - 将根目录下全部已完成的历史任务书（`PROMPT.md`、`PROMPT_MOBILE_UI.md`、`PROMPT_V02*.md` ~ `PROMPT_V09*.md`，含本轮任务书完成后的 `PROMPT_V091_*.md` 如不方便自移可保留或一并归档说明）及旧评审文件 `ORANGE_MUSIC_REVIEW.md` 移入 `docs/dev-history/`；
     - 创建简短的 `docs/dev-history/README.md` 说明这是从 `v0.1` 到 `v0.9.1` 的迭代设计任务书归档，方便面试官或协作者追溯工程演进。
  2. **检查并完善 `.gitignore`**：
     - 确认根目录下存在 `.gitignore`，规范忽略 `node_modules/`、`dist/`、`*.tsbuildinfo`、`.oil-ui/`、`.DS_Store`、`*.local` 等临时/构建产物。
  3. **刷新 `README.md` 与版本信息**：
     - 更新 `src/config/app.ts`（`v0.9.1`）、`package.json`（`0.9.1`）、`CREDITS.md` & `public/CREDITS.md`（`v0.9.1`）；
     - 核对 `README.md` 中的版本号、功能亮点、测试命令、离线架构说明、本地启动与开源许可（AGPL-3.0）段落，确保与 `v0.9.1` 实际代码 100% 吻合，且无过时描述。

---

## 5. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **构建与单测全绿**：
   - `npm run build` 零错误通过，且 `dist/assets/*.woff` 仍为 `0`、`dist/` 仍含 `LICENSE.txt` / `CREDITS.md` / `THIRD_PARTY_NOTICES.txt`；
   - `npm run test` 全绿（记录总测试文件数、总用例数及运行总耗时），确认包含 `v091-indexeddb-repository.spec.ts` 与 `v091-ui-components.spec.ts`。
2. **仓库根目录体检**：
   - 列出 `orange music/` 根目录文件清单，确认已无散落的 `PROMPT_*.md` 与 `ORANGE_MUSIC_REVIEW.md`，根目录清爽规范。
3. **浏览器实测（`npm run preview`）**：
   - **桌面 1440×900 & 1024×800（亮/暗 × 中/EN）**：
     - 首页按 Tab 8 次：验证 8/8 焦点环可见；
     - 验证未选中 5-Tab 对比度 ≥ 4.5:1、橙色白字按钮对比度 ≥ 4.5:1；
     - 验证 1024px 下首页 01 卡「温润/均衡/明亮」单行不折行；
     - 验证控制台 0 错误、0 弃用告警（`apple-mobile-web-app-capable` 警告已消除）；
     - 验证 `/settings` 点击「清空全部数据」弹出二次确认；`/ear-training` 初始准确率显示 `--`；`/recordings` 摘要注明真实测评口径。
   - **手机 390×844（竖屏 `/practice`）**：
     - 验证提示条默认收起、点 `?` 可展开；
     - 验证五线谱/简谱/瀑布流切换按钮高度 ≥ 34px、字号 ≥ 12px、零横向溢出；
     - 验证移动端顶栏与抽屉页脚保持原设计未回退（无小太阳、抽屉页脚仅语言）。

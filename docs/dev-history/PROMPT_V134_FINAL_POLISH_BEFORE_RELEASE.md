# Orange Music v1.3.4 收尾精修任务书（发布前最后一公里打磨）

> **定位**：基于 `v1.3.3` 盲审复评（桌面 8/10、平板 8/10、手机横屏 6/10、43 套件 / 254 用例全绿）实拍截图核实的 **4 处极小尾巴收口**，预计 10 分钟内完成，确保零瑕疵推向公网 `https://orange-music.pages.dev`。
> **目标版本**：`1.3.4`（同步 `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt`、`README.md`、`docs/dev-history/README.md`）。

---

## 一、具体精修清单（仅 4 项，精准克制、零破坏既有成果）

### 精修 1：档案页空态与“演示示例”横幅状态自洽（`DashboardView.vue`）
- **现状证据**：新用户 0 真实测评时，右下角默认折叠演示记录并显示“暂无真实测评记录 / 查看示例记录”，但顶部右上角却同时亮着 `当前仅含演示示例 · 不计入个人成绩与时长` 与 `清除演示示例`，造成状态自相矛盾。
- **改法**：
  - 在 `src/views/DashboardView.vue` 顶部面板中：当 `libraryStore.realReports.length === 0` 且演示记录处于默认折叠态（`!showDemoReports`）时，**不显示** `dashboard-demo-only-hint` 与 `dashboard-clear-demo-btn`；
  - 仅当用户主动点击右下角 `查看示例记录`（`showDemoReports === true`）展开示例预览，或存在真实记录且同时残留旧演示数据时，才显示对应提示与 `清除演示示例` 按钮。
  - 若点击 `清除演示示例`，同时把 `showDemoReports` 置回 `false`。
  - 核查既有测试中对 `dashboard-demo-only-hint` / `dashboard-clear-demo-btn` 的断言（如有旧测试默认直接查这两个按钮，请按新交互先触发 `dashboard-demo-toggle` 或同步更新断言）。

### 精修 2：跨页切换至「曲馆/课程」滚动归零 + 清理曲馆左边缘残留 `00` 进度线（`DesktopEditorialHome.vue`）
- **现状证据**：
  1. 在首页扉页（`/#/`）向下滚动后点击顶栏 `曲馆`（`/#/?tab=repertoire`），滚动位置停留在原偏移量，把 `乐曲 | 课程` 切换栏、搜索框与“继续上次练习”横幅卷出视口上方；
  2. 曲馆与课程页最左侧空白边距处残留孤立的细竖线与 `00` 数字。
- **改法**：
  - 在 `src/components/desktop/DesktopEditorialHome.vue` 中：
    1. 每当 `activeMode` 发生切换（包括 `featured` → `repertoire` / `courses`、`repertoire` ↔ `courses`，以及通过 `route.query.tab` 触发的切换）时，立即调用 `uiStore.requestMainScrollReset()` 并重置 `readingPercent = '00'`（若 `scrollHost` 存在同步将其 `scrollTop = 0`），确保切入曲馆/课程第一眼即见顶条与续练横幅；
    2. 将左侧垂直阅读进度线与 `{{ readingPercent }}` 改为**仅在 `activeMode === 'featured'` 时显示（或直接移除）**，彻底清理曲馆与课程页左侧页边距的 `00` 杂讯。

### 精修 3：混音台微文案防截断 + 手机竖屏 5 轨舒适横滑（`StudioMixerPanel.vue` + `i18n`）
- **现状证据**：
  1. 桌面与平板混音台 `副音色` 推子下方副标题被截断成 `未启用叠加/分键 (...`；
  2. 手机竖屏（`390×844`）下 5 路竖向推子强行并排塞进 390px，导致 `副音色`、`MASTER` 文字截断且 T1/T2 按钮拥挤。
- **改法**：
  - 在 `src/i18n/zh-CN.ts` 将 `instrument.mixer.secondaryInactiveHint` 精简为 `'未启用 · 可预调'`；在 `src/i18n/en-US.ts` 精简为 `'Off · Pre-mix'`，桌面/平板单行完整零省略；
  - 在 `src/components/StudioMixerPanel.vue` 的 `data-testid="mixer-vertical-faders"` 区域：外层加 `overflow-x-auto hairline-scroll`，内层网格在窄屏（`<640px`）设置舒适最小宽度（例如 `min-w-[460px] sm:min-w-0`），确保 390px 手机竖屏下每一轨都有 ≥76px 舒适列宽、文字与静音/重置按钮不挤压，同时在平板与桌面（`>=640px`）保持原样 6 列免滚动铺满。

### 精修 4：手机曲馆右侧渐隐收窄 + `乐曲 / 课程` 无闪烁切换（`LibraryView.vue`）
- **现状证据**：
  1. 手机竖屏（`390×844`）曲馆筛选条右侧渐隐遮罩过宽，几乎完全遮白第 6 个胶囊 `IV 进阶`；
  2. 手机横屏（`844×390`）在曲馆切换 `乐曲` → `课程` → `乐曲` 时，因 `v-if` 销毁重建导致油画封面短暂闪现暗色占位态。
- **改法**：
  - 在 `src/views/LibraryView.vue` 中：
    1. 将 `[data-testid="mobile-filter-chips-fade"]` 宽度收窄至 `w-5`（20px）并使用柔和渐隐（如从透明过渡到 `var(--bg-shell)`），末尾内边距调整为 `pr-4`，让右侧未尽芯片露出至少半个字明确暗示可横滑；继续严守 `v1.2.0` 防 Android GPU 撕裂规范（零 `transition-all` / 零动态 `boxShadow`）；
    2. 将手机端 `乐曲` 与 `课程` 两个主内容块从 `v-if / v-else` 改为 `v-show`（保留已解码油画封面 DOM），消除反复切回 `乐曲` 时封面闪烁黑块。

---

## 二、测试与最终上线门禁

1. **新增/补充单测**：创建 `tests/v134-final-polish-before-release.spec.ts`，验证上述 4 项精修：
   - `DashboardView.vue` 空真实报告 + 默认折叠示例时不显示 `dashboard-demo-only-hint` / `dashboard-clear-demo-btn`，点击 `dashboard-demo-toggle` 后才显示；
   - `DesktopEditorialHome.vue` 切至 `repertoire` / `courses` 时触发 `uiStore.scrollResetSeq` 递增且不渲染 `00` 侧边进度轨；
   - `StudioMixerPanel.vue` 的 `secondaryInactiveHint` 文案简洁无冗余，且竖向推子区含窄屏横滑保护（`overflow-x-auto` + `min-w-`）；
   - `LibraryView.vue` 手机端 `乐曲`/`课程` 切换保留已挂载封面（`v-show`）且 `mobile-filter-chips-fade` 使用收窄宽度 `w-5`。
2. **全量验收门禁**：
   - `npm run test` 全量 Vitest 100% GREEN；
   - `npm run build` 零错误通过；
   - `dist/assets/*.woff = 0`、`dist/fonts/*.woff = 0`、`dist/fonts/*.woff2 = 2`；
   - `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` 三者 SHA-256 完全一致；
   - `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt` 版本号统一升至 `1.3.4`，更新 `docs/dev-history/README.md` 与 `README.md`。

---

## 三、给开发会话的启动指令

> ### 启动开发会话指令
> 请先阅读 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\AGENTS.md`，然后严格按照任务书 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\docs\dev-history\PROMPT_V134_FINAL_POLISH_BEFORE_RELEASE.md` 完成 Orange Music `v1.3.4`（发布前最后一公里精修）的全部开发、测试与构建验收。注意：严禁破坏 `v1.3.0`–`v1.3.3` 的任何既有成果（手写 Hero 字体、`#FAF7F1` 方格纸、光学谱架、自适应键盘、统一 54px 顶栏、竖向调音台、手机横屏 56px 侧轨与平板网页版缩小策略）；完成后请给出修改文件清单、全量测试结果、构建与合规门禁检查结果（无需自动 push，等我确认后一起推上线）。

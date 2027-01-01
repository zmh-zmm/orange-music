# Orange Music v1.3.1 任务书（第 2 / 4 棒）：全站统一出版级导航、首次精选扉页、课程并入曲馆与无白屏切换

> **所属总计划**：Orange Music v1.3「一张谱桌」（整站统一视觉方向：**01 出版级手稿谱桌 / Editorial Manuscript Desk**；分四棒交付：本棒为第 2 棒）。
> **目标版本**：`1.3.1`（同步 `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt`、`README.md`、`docs/dev-history/README.md`）。
> **前置成果（已验收）**：`v1.3.0`（第 1 棒）已完成光学谱架放大、自适应音域键盘、全键位与黑键字母、左手 `[`/`]` 独立移八度、Toast 右下角避让及测评报告无截断。

---

## 一、本棒核心目标与锁定决策

1. **全站只留唯一一套顶栏（终结“跳进另一个网站”的割裂感）**：
   - 桌面与平板（`uiStore.isWebStudioLayout && !isStandExpanded`）在**所有页面（包括 `/` 首页、`/practice`、`/instrument`、`/archive`、`/settings`、`/recordings`、`/ear-training`）**永远复用 `AppShell.vue` 中的**同一条 54px 出版级细线顶栏**。
   - **视觉语法（01 出版级手稿谱桌）**：`1px` 细炭墨底边（`var(--rule-editorial)`）+ 半透明通透方格纸磨砂底 + 左侧 `BrandMark + Orange Music` + 中间唯一 4 入口 `曲馆 · 练琴 · 琴房 · 档案`（炭黑字 + 焦橙 2px 底线激活）+ 右侧统一顺序 `[设备连接胶囊] [中 | EN] [明暗切换] [设置]`。
   - 彻底移除 `DesktopEditorialHome.vue` 自绘的第二套顶栏、Hero 下方的 5 大字标签栏与重复的 `练琴台 ->` 顶栏按钮。

2. **「精选」品牌扉页策略（已拍板：保留为首次访问首页，回访直达曲馆谱桌）**：
   - 在 `localStorage` 中维护轻量首次访问标记（如 `${APP_CONFIG.storageKeyPrefix}welcomed_home_v1`）：
     - **首次访问 `/`**（且 URL 无 `tab` / `import` / `courseId` 参数）：展示「精选」品牌扉页（保留手写 Hero 字体 `Orange 弹响 真钢琴.`、焦橙手绘下划线、手绘钢琴素描小人、以及主按钮 `练琴台 ->` / `声学琴房`），但顶栏与全站完全一致；用户点击任一核心入口（曲馆/练琴/琴房/档案或 Hero CTA）后写入已访问标记。
     - **再次访问 `/`**（已访问过，且 URL 未显式传 `?tab=featured`）：自动进入「曲馆（`repertoire`，顶部含“继续上次练习”条）」，实现真正的“回访即打开谱桌”。
     - **随时回看品牌扉页**：点击顶栏左上角 `Orange Music` Logo（`handleBrandLogoClick`）时跳转到 `/?tab=featured`（同时 100% 保留 1.1 秒内三连击召唤五线谱奔跑火柴人彩蛋！）；在二级深页（`/settings`、`/recordings`、`/ear-training`）左上角仍展示 `←` 返回图标。

3. **课程并入曲馆 + 彻底删除重复简版琴房/档案**：
   - 全端（桌面 / 平板 / 手机）信息架构 100% 一致：主导航永远只有 4 项 **`曲馆 · 练琴 · 琴房 · 档案`**。
   - `曲馆` 内部提供清晰的 **`乐曲 | 课程`** 二选一子切换（支持 `/?tab=repertoire` 与 `/?tab=courses` / `/?tab=curriculum` URL 同步，点击即切、直链秒开）。
   - 彻底删除 `DesktopEditorialHome.vue` 内嵌的重复简版 `studio`（琴房预览）与 `archive`（档案预览）面板：
     - 访问 `/?tab=studio` 或 `/studio` 时，自动平滑重定向到真实 `/instrument`；
     - 访问 `/?tab=archive` 时，自动平滑重定向到真实 `/archive`。
   - **平板端策略（已锁定）**：平板（768–1023px）继续维持网页版缩小（`isWebStudioLayout`）策略，不退回手机端布局。

4. **消除路由切换整帧空白与 `?tab=` 直链白屏**：
   - 解决此前浏览器评审中抓到的两处真实体感卡顿：
     1. 桌面访问 `#/?tab=repertoire` / `#/?tab=courses` 时不再因为 `DesktopEditorialHome` 异步加载延迟出现内容区空白帧；
     2. 路由切换不再使用会强行等待旧视图完全退场成空白的 `mode="out-in"` 长等待，确保切换过程流畅无整页闪白。

---

## 二、具体改动清单（逐项落实）

### 任务 1：`AppShell.vue` 统一全站 54px 出版级细线顶栏
- **涉及文件**：
  - `src/components/layout/AppShell.vue`
  - `src/router/routes.ts`
  - `src/style.css`
- **改造要求**：
  1. 在 `AppShell.vue` 中，将桌面/平板统一顶栏的显示条件从 `v-if="!isStandExpanded && route.path !== '/' && uiStore.isWebStudioLayout"` 改为 **`v-if="!isStandExpanded && uiStore.isWebStudioLayout"`**（首页 `/` 也由 `AppShell.vue` 渲染同一条顶栏！）。
  2. 按 **01 出版级手稿谱桌** 视觉语言精修该顶栏：
     - 高度 `h-[3.375rem]`（54px），底边使用 `1px solid var(--rule-editorial)`，去除突兀卡片阴影；
     - 右侧语言切换统一为简洁的 **`中 | EN`** 焦橙底线切换（不再在首页用 `中 | EN`、子页变 `A 中`）；
     - 顶栏中段 4 入口（`曲馆 · 练琴 · 琴房 · 档案`）使用清晰高亮状态：
       - 当位于 `/` 且展示曲馆/课程（`tab !== 'featured'`）时，“曲馆”处于激活态（焦橙 2px 下划线）；
       - 当位于 `/` 且展示首次/品牌扉页（`tab === 'featured'`）时，4 入口保持中立无误高亮（或仅左侧 Logo 承载品牌首页心智）；点击“曲馆”即刻切到 `/?tab=repertoire`；
       - 当位于 `/practice`、`/instrument`、`/archive`（含 `/recordings`）时，对应项高亮；`/settings`、`/ear-training` 保持无主导航误高亮（`resolveActiveNavIndex` 返回 `-1`）。
     - 左侧 Logo 点击：保持 1.1s 三连击火柴人彩蛋逻辑；单击跳转到 `/?tab=featured`（若已在 `/?tab=featured` 则平滑滚回顶部）。
  3. 在 `src/router/routes.ts` 中：
     - 新增兼容重定向 `{ path: '/studio', redirect: '/instrument' }`（修复直接访问 `#/studio` 跳回首页的问题）；
     - 保留 `/library` 重定向至 `/` 并透传 query；
     - 确保 `PRIMARY_NAV_ROUTES` 唯一路由源不变（`library` / `practice` / `instrument` / `archive`）。

### 任务 2：`DesktopEditorialHome.vue` 与 `LibraryView.vue` 收敛架构（首次精选扉页 + 课程并入曲馆 + 去重复面板）
- **涉及文件**：
  - `src/components/desktop/DesktopEditorialHome.vue`
  - `src/views/LibraryView.vue`
  - `src/data/editorial-home.ts`
  - `src/stores/ui.ts`（如需托管首次访问判定工具函数，或放在纯 TS 模块中便于单测）
- **改造要求**：
  1. **首次访问判定（纯 TS 可测函数）**：
     - 抽离纯函数 `resolveHomeInitialMode(query, hasVisitedBefore)`：
       - `query.tab === 'featured'` → `'featured'`
       - `query.tab === 'courses' || query.tab === 'curriculum' || Boolean(query.courseId)` → `'courses'`
       - `query.tab === 'repertoire' || query.import === '1'` → `'repertoire'`
       - `query.tab === 'studio'` → 交由路由/组件重定向至 `/instrument`
       - `query.tab === 'archive'` → 交由路由/组件重定向至 `/archive`
       - 无相关 query 时：`hasVisitedBefore === false` → `'featured'`；`hasVisitedBefore === true` → `'repertoire'`。
     - 当用户在精选扉页点击“曲馆 / 练琴台 / 声学琴房 / 任意曲目或课程”时，将 `${APP_CONFIG.storageKeyPrefix}welcomed_home_v1` 设为 `'1'`，下次打开直接进曲馆谱桌。
  2. **清理 `DesktopEditorialHome.vue` 冗余顶栏与重复面板**：
     - 移除 `DesktopEditorialHome.vue` 内部的 `<header>` 自绘顶栏（因为 `AppShell.vue` 已统一渲染）；
     - 移除 Hero 下方的 5 大字标签栏（`精选 / 曲馆 / 课程 / 琴房 / 档案`）以及左右游离的装饰水印数字（`00`、`01`、`03`、`04`、`05`）；
     - 移除内嵌的 `studio`（简版琴房）与 `archive`（简版档案）内容块及只服务于它们的 `STUDIO_WHITE_KEYS_17` 等死代码，大幅瘦身组件体积；
     - 在非 `featured` 态（即进入“曲馆”工作区）顶部提供一个清爽的出版级细线头部条：左侧 **`乐曲 | 课程`** 统一切换（与手机端同构），右侧为搜索框与 `+ 导入乐谱`（`.mid` / `.mxl`）按钮；并在“乐曲”视图顶部保留精炼的“继续上次练习”细线续练条。
     - 在 `featured` 精选扉页完整保留：已定型的 `font-hero-art` 手写艺术大标题、`hero-sketch-underline` 焦橙手绘下划线、手绘钢琴素描小人、以及核心 CTA（`练琴台 ->`、`进入曲馆`、`声学琴房`）。
  3. **顺手修复课程页 1/3 空洞与可疑初始星级**：
     - 桌面课程分组网格改为 `grid-cols-1 md:grid-cols-2`（彻底消除每组 2 张卡放进 3 列容器导致右侧 1/3 长期留白的空洞！），删掉分组标题右侧无意义的 `02` 数字水印，放宽课程简介避免末尾 `...` 硬截断；
     - 检查课程初始态数据（`src/data/courses.ts` / `src/stores/library.ts`）：确认全新未练琴用户在 `localStorage` 为空时，所有课程初始进度均为 `0/N 节 · 0★`，绝不显示未练先有的假进度（如果之前是演示数据/残留进度，请确保严格隔离）。
  4. **彻底消灭直链 `#/?tab=repertoire` 空白帧**：
     - 在 `LibraryView.vue` 中将 `DesktopEditorialHome` 改为**同步静态 import**（或确认它本身零重包依赖——`v1.1.2` 已验证其不引入 `osmd` / `echarts`，静态引入零首屏体积负担！），彻底消除从子页点回“曲馆”或直链访问 `#/?tab=repertoire` 时的异步加载空帧！
  5. **更新 `src/data/editorial-home.ts`**：
     - 收敛 `EditorialTabId` / `EDITORIAL_HOME_TABS` 为新架构对应的精选/曲馆/课程（或导出清晰的新常量，移除过时的 `studio`/`archive` 内嵌 tab 概念，保留页脚快捷目录 `EDITORIAL_DIRECTORY_LINKS` 供精选扉页使用）。

### 任务 3：平滑路由切换，消除跨页 300–800ms 空白帧
- **涉及文件**：
  - `src/App.vue`
  - `src/style.css`
- **现状问题**：`App.vue` 中 `<Transition :mode="uiStore.routeTransitionMode === 'page-turn' ? undefined : 'out-in'">` 在常规 Tab 切换时使用 `out-in`，必须等待旧页面完整淡出到全空白后再加载/渲染新页面；一旦新路由正在懒加载，就会停留在整页空纸态。
- **改造要求**：
  1. 优化 `App.vue` 的路由 `<Transition>` 与 `src/style.css` 中的 `.page-fade-*` 动效：
     - 常规 Tab 切换取消慢速 `out-in` 空白等待（例如采用极短 120ms 轻柔入场或移除导致空白滞留的退场等待，让新路由就绪即瞬时切入、零长时间空画布）；
     - 保留手机端从曲馆进入练琴时的翻页转场（`page-turn`）与 `prefers-reduced-motion` 无障碍降级；
     - 在 `App.vue` 空闲预热中，仅保留轻量页面预热（严禁在首页预热含 `osmd` / `echarts` 的重包，死守首屏性能红线）。

---

## 三、测试、回归与验收硬门禁

1. **新增专项单元测试**：创建 `tests/v131-unified-navigation-and-routing.spec.ts`，必须覆盖：
   - **唯一顶栏验证**：`AppShell.vue` 在 `/`（无论 `featured` 还是 `repertoire`）、`/practice`、`/instrument`、`/archive` 桌面与平板视口下均渲染同一个 `web-studio-subroute-header`（或统一后的 `web-studio-header`），且 `DesktopEditorialHome.vue` 不再自绘第二套顶栏；
   - **首次访问 vs 回访逻辑**：`resolveHomeInitialMode` 在 `hasVisitedBefore=false` 且无 query 时返回 `'featured'`，在 `hasVisitedBefore=true` 且无 query 时返回 `'repertoire'`；`?tab=featured` 强制显示扉页，`?tab=courses` / `?tab=curriculum` 进入课程；
   - **重定向闭环**：`/studio` 重定向至 `/instrument`；`/?tab=studio` 重定向至 `/instrument`；`/?tab=archive` 重定向至 `/archive`；
   - **同步直达零白屏**：直接挂载 `LibraryView` 于 `/?tab=repertoire` 时，首帧即同步渲染曲馆内容（无异步空窗）；
   - **课程 2 列无空洞 & 零假进度**：全新空 `localStorage` 下课程初始完成节数与星级为 `0`，桌面课程分组容器使用 2 列满宽无右侧空列。
2. **既有测试契约同步**：
   - 检查并同步更新受“统一 4-Tab 导航 + 去除内嵌 5-Tab 简版琴房/档案”影响的旧测试断言（重点核查 `tests/v052-oil-web-and-mobile-fix.spec.ts`、`tests/v05x-editorial-contracts.spec.ts`、`tests/v092-practice-responsive-detail.spec.ts`、`tests/v093-motion-empty-tokens.spec.ts`、`tests/v106-final-bug-sweep.spec.ts`、`tests/v112-perf-a11y-i18n-cleanup.spec.ts`、`tests/v122-vintage-manuscript-and-hero-font.spec.ts`）。
   - **严禁弱化**任何安全、离线、无声测评红线、手写字体、`osmd`/`echarts` 首屏隔离或合规测试！
3. **全量验证与合规门禁**：
   - `npm run test` 全量 Vitest 测试 100% GREEN（如遇并发下个别旧测试默认 5s 超时，请先确认代码无死锁；必要时检查 `v108` case 4 是否因并发需加合理的测试超时，但不得掩盖真实性能退化）。
   - `npm run build` 零错误通过，且首页入口包不引入 `osmd` / `echarts`。
   - `dist/assets/*.woff = 0`、`dist/fonts/*.woff = 0`、`dist/fonts/*.woff2 = 2`；
   - `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` 三者 SHA-256 完全一致；
   - `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt` 版本号统一升至 `1.3.1`，并同步更新 `docs/dev-history/README.md`。

---

## 四、给开发会话的启动指令

> ### 启动开发会话指令
> 请先阅读 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\AGENTS.md`，然后严格按照任务书 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\docs\dev-history\PROMPT_V131_UNIFIED_NAVIGATION_AND_ROUTE_TRANSITION.md` 完成 Orange Music `v1.3.1`（v1.3 第 2 棒）的全部开发、测试与构建验收。注意：请完整保留 `v1.3.0` 的手写 Hero 字体、`#FAF7F1` 方格纸与练琴光学谱架成果，平板端继续维持网页版缩小策略；完成后请给出修改文件清单、全量测试结果、构建与合规门禁检查结果（无需自动 push，等我确认后再推）。

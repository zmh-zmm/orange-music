# Orange Music v1.0.3 开发任务书：彩蛋加载动效「五线谱奔跑火柴人」（全屏方格开屏 + 练琴台复用 + Logo 三连击召唤）

> **定位与背景**：为 `Orange Music` 打造一枚与首页「手绘素描火柴人弹钢琴」首尾呼应的品牌级趣味彩蛋加载动效——**干干净净的手绘火柴人系着飘动暖橙小围巾，在流动的五线谱上大步奔跑**，下方配极简细进度条。采用 **100% 纯手绘感 SVG + 60fps CSS 合成动画**（零额外图片/视频/第三方依赖，离线瞬时呈现），同时落地三大场景：
> 1. **首屏启动全屏方格开屏 Splash**（参考极简细方格居中构图，冷启动/刷新优雅露脸，真实初始化就绪后丝滑淡出不拖慢）；
> 2. **练琴台加载/渲染乐谱复用迷你版**（`ScoreViewer.vue` & `JianpuScoreViewer.vue` 切长难曲时火柴人在谱纸中央欢快跑动）；
> 3. **隐藏彩蛋触发**：在桌面/手机任意顶栏 **1.1 秒内连续点击 `Orange Music` Logo 3 次**，随时召唤火柴人全屏跑一圈（点击奔跑中的火柴人还会原地小跳顶出一个飘散的暖橙 `♪`）。

---

## 0. 必须严守的不可破坏红线

1. **造型严格符合用户审美要求**：
   - **干干净净的手绘火柴人 + 飘动赤陶暖橙小围巾**（不戴眼镜、不戴耳机、不加多余装饰），线条采用圆润手绘笔触（`stroke-linecap="round"` / `stroke-linejoin="round"`），带柔和浅暖橙投影氛围，与首页素描钢琴家形成统一视觉语言。
2. **绝不拖慢性能与首屏体验**：
   - 纯内联 SVG + 纯 CSS `transform` / `opacity` GPU 合成动画，零新增 npm 依赖、零外部静态资源请求；
   - 首屏 Splash 仅在初始化期间显示（最短优雅露脸约 `680ms`，一旦真实初始化完成且满 `680ms` 立即平滑淡出卸载，不留常驻 DOM 或定时器）；
   - 严格支持 `prefers-reduced-motion`（开启减动效时停止肢体/滚动动画改为静态微笑立姿，首屏 Splash `120ms` 快速收起）。
3. **不回退 `v0.9.0 ~ v1.0.2` 全部成果**：
   - 保持 30 首曲库 + 6 门教材、节拍器默认关闭、曲谱绿红实时染色、双段前瞻看谱、录音导出、`dist/assets/*.woff = 0`、品牌词表 0 命中与根目录清爽。
4. **版本同步**：将 `package.json`（`1.0.3`）、`src/config/app.ts`（`v1.0.3`）、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md` 同步升至 `v1.0.3`。

---

## 1. 模块 A：核心可复用组件 `<StaffRunnerLoader />` + 隐藏连击工具

### A1. 新建纯逻辑连击检测工具：`src/components/ui/easter-egg-trigger.ts`
- **纯 TS、零框架依赖**，导出 `createMultiTapTrigger(options?: { requiredTaps?: number; windowMs?: number })`：
  - 返回 `{ recordTap(nowMs?: number): boolean; reset(): void }`；
  - 默认 `requiredTaps = 3`、`windowMs = 1100`；在 `1.1s` 时间窗口内连续点击满 3 次即返回 `true` 并自动重置计数，超时自动重新计数。

### A2. 新建核心动画组件：`src/components/ui/StaffRunnerLoader.vue`
- **Props**：
  - `size?: 'lg' | 'sm'`（`'lg'` 用于全屏开屏/彩蛋，宽约 `240px`；`'sm'` 用于练琴台谱纸内联加载，宽约 `168px`）
  - `progress?: number | null`（传入 `0..100` 时极简细进度条按真实进度丝滑推进；传入 `null` / 省略时呈优雅往返流光态）
  - `label?: string`（可选底部极轻辅助文案，全屏 Splash 保持极简留白可不传，练琴台内联可传「正在加载乐谱…」/「正在排版乐谱…」）
  - `interactive?: boolean`（全屏彩蛋模式开启，点击火柴人触发一次轻快小跳并向上飘出一枚暖橙小音符 `♪`）
- **视觉工艺要求（精雕细琢，拒绝机械硬线条）**：
  1. **五线谱跑道**：
     - 5 条精致水平线（浅色墨灰 `rgba(28, 25, 23, 0.24)` / 暗色暖白 `rgba(244, 244, 245, 0.24)`），左右两端通过 `<linearGradient>` 柔和淡出融入画布；
     - 跑道左侧刻画一枚极简优雅的高音谱号细轮廓；
     - 谱线上方一组向左无缝匀速循环流动的**小节线与手绘八分/十六分音符（`♪` / `♫`）**，通过两个等宽 `<g>` 拼接实现零跳帧无限滚动；音符掠过中央火柴人脚下时轻轻弹跳并点亮品牌暖橙色。
  2. **手绘火柴人 + 飘动暖橙小围巾**：
     - 头部为干净圆润的手绘线条圆（下方偏右下叠一层极淡暖橙柔光晕圈，呼应极简插画质感）；
     - 躯干自然微微前倾约 `10°`，整体随步频做柔和弹性起伏（`0.48s` 一周期）；
     - 前后双臂（含肘折）与前后双腿（含膝折）按真实跑步半周期反相摆动，脚尖精准轻踏在五线谱中线上；
     - 颈间系一条鲜明标志性的**赤陶暖橙色小围巾（`#C2410C` / `#EA580C`，暗色 `#FB923C`）**，两条飘带随奔跑向后波浪飘动；
     - 当 `interactive === true` 且用户点击火柴人时，触发一次 `360ms` 轻快跳跃动画并在头顶上方飘起淡出一个暖橙 `♪` 音符。
  3. **参考图同款极简细进度条**：
     - 居中置于五线谱正下方，宽 `96px`（`sm` 模式下 `72px`）、高 `3px`、`rounded-full`；
     - 底轨 `rgba(28, 25, 23, 0.10)`（暗色 `rgba(255, 255, 255, 0.12)`），前景采用品牌暖橙 `var(--brand-primary)`（暗色 `#FB923C`）平滑过渡。
  4. **无障碍与减动效**：
     - 根节点带 `role="status"` 与 `aria-live="polite"`；
     - `@media (prefers-reduced-motion: reduce)` 下暂停奔跑、围巾摆动与谱线滚动，展示静态立姿火柴人与稳定进度条。

---

## 2. 模块 B：首屏全屏方格开屏 Splash + 首帧防暗色白闪

### B1. `index.html` 首帧同步读取主题（杜绝暗色模式开屏白闪）
- **涉及文件**：`index.html`
- **改造要求**：
  - 在 `<head>` 末尾加一段极简同步 `<script>`（< 10 行，无外部依赖，`try/catch` 包裹）：读取 `localStorage.getItem('orange_music_theme_preference')`（若为 `'dark'` 或 `'system'` 且系统偏好深色），立刻在首帧绘制前设置 `document.documentElement.dataset.theme = 'dark'` 及 `.dark` 类，确保深色用户在 Vue 挂载前的 0ms 即呈黑檀方格背景，零白屏闪烁。

### B2. `src/App.vue` 集成全屏方格开屏 & 彩蛋覆盖层
- **涉及文件**：`src/stores/ui.ts`、`src/App.vue`
- **改造要求**：
  1. 在 `src/stores/ui.ts` 新增状态与方法：
     - `bootSplashVisible = ref(true)`（仅在应用冷启动初始化期间展示一次）
     - `runnerEasterEggVisible = ref(false)`（隐藏三连击彩蛋开关）
     - `triggerRunnerEasterEgg(durationMs = 2400)` / `dismissRunnerEasterEgg()`（安全管理定时器，重复触发会重置计时，不泄漏）
  2. 在 `src/App.vue` 挂载统一的全屏浮层（`data-testid="staff-runner-splash"`，固定全屏 `fixed inset-0 z-[100] editorial-grid-canvas flex items-center justify-center`）：
     - **冷启动模式（`bootSplashVisible`）**：
       - 启动即从 `18%` 平滑推进至 `72%`，在 `Promise.allSettled([libraryStore.init(), instrumentStore.init()])` 完成后推至 `100%`；
       - 最短露脸时间 `680ms`（`prefers-reduced-motion` 下 `120ms`），满时后停留 `120ms` 展示 `100%` 收尾，随后通过 `<Transition name="splash-fade">`（`300ms` 柔和淡出）彻底卸载；
       - 设置 `2500ms` 硬超时兜底，即使极端环境存储挂起也绝不卡死首屏。
     - **隐藏彩蛋模式（`runnerEasterEggVisible`）**：
       - 同样铺全屏 `.editorial-grid-canvas` 展示居中 `<StaffRunnerLoader size="lg" :interactive="true" />` 与自动推进的 `0→100%` 细进度条，底部极小淡字提示「点击火柴人跳一下 · 轻触空白或按 ESC 返回」（双语 i18n）；
       - 约 `2.4s` 跑完自动丝滑淡出，用户也可随时点击空白背景或按 `Escape` 键立即关闭。

---

## 3. 模块 C：练琴台乐谱加载复用迷你版 + Logo 三连击隐藏触发

### C1. 练琴台复用 `<StaffRunnerLoader size="sm" />`
- **涉及文件**：`src/components/ScoreViewer.vue`、`src/components/JianpuScoreViewer.vue`
- **改造要求**：
  - 将 `ScoreViewer.vue`（`v-if="loading || rendering"` 遮罩）与 `JianpuScoreViewer.vue`（`v-if="loading"` 遮罩）原本的纯文字占位替换为居中迷你版 `<StaffRunnerLoader size="sm" :label="..." />`（背景沿用 `var(--paper-bg)` 半透明柔和蒙版，适配亮/暗护眼古纸色，不闪白）。

### C2. 全端 Logo 三连击隐藏触发彩蛋
- **涉及文件**：`src/components/desktop/DesktopEditorialHome.vue`、`src/components/layout/AppShell.vue`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  - 在桌面首页左上角 `Orange Music` Logo、桌面子页顶栏返回 Logo、以及手机顶栏右侧 `Orange Music` Logo 按钮点击事件中接入 `createMultiTapTrigger({ requiredTaps: 3, windowMs: 1100 })`：
    - 正常单击/双击依然执行原本的切回精选/返回首页，**零干扰正常导航**；
    - 1.1 秒内连续轻点满 3 次时，立刻调用 `uiStore.triggerRunnerEasterEgg()` 召唤「五线谱奔跑火柴人」彩蛋跑一圈！
  - 在 `zh-CN.ts` 与 `en-US.ts` 补齐极简双语提示文案（如彩蛋交互提示与无障碍 `aria-label`）。

---

## 4. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **构建与全量单测**：
   - `npm run build` 零错误通过，`package.json` `dependencies` 零新增，`dist/assets/*.woff = 0`，根目录保持整洁；
   - `npm run test` 全绿；新增 `tests/v103-staff-runner-loader.spec.ts` 覆盖：
     - `createMultiTapTrigger()` 单元测试（窗口内 3 连击返回 `true` 并重置、超时清零、2 次点击不误触发）；
     - `StaffRunnerLoader.vue` 组件测试（正常渲染五线谱 + 火柴人 + 暖橙围巾 + 进度条、点击火柴人触发小跳彩蛋状态、含 `role="status"`）；
     - `uiStore` 彩蛋触发与 ESC/定时自动关闭无泄漏测试；
     - `ScoreViewer.vue` 与 `App.vue` 集成检查与版本号 `1.0.3` 同步校验。
2. **真实浏览器实测（`npm run preview`）**：
   - **冷启动刷新（桌面 1440×900 & 手机 390×844，亮/暗双主题）**：
     - 确认首屏细方格开屏居中呈现奔跑火柴人+暖橙围巾+五线谱+细进度条，暗色主题无白屏闪现，约 `0.7–0.9s` 内丝滑淡出进入主界面；
   - **练琴台切长曲（如《月光第三乐章》或《钟》）**：
     - 确认渲染瞬间展示迷你版五线谱火柴人加载态，渲染完毕平滑消失；
   - **隐藏彩蛋实测**：
     - 在桌面首页 Logo 与手机顶栏 Logo 连续快点 3 次 → 确认成功召唤全屏奔跑火柴人彩蛋，点击火柴人可见轻快小跳与飘起 `♪`，按 `ESC` 或等待跑完自动平滑退出，控制台 0 报错。

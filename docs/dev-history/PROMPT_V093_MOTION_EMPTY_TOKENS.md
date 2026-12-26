# Orange Music v0.9.3 开发任务书：动效仪式感与暖色弹层 + 优雅空态 + 设计令牌与移动端热区收口（设计精修 · 第二棒收官）

> **定位与背景**：本任务书承接已验证通过的 `v0.9.2` 第一棒（22/22 测试套件 143 用例全绿，练琴台谱面优先、自然横屏/平板破壳、方案 A 首页提效与 7 项高频视觉 Bug 均已修牢），作为前端设计精修的**第二棒收官任务**，集中落地剩余两刀：
> 1. **第三刀（动效手感 + 暖色弹层统一 + 测评仪式感 + 优雅空态）**：修复桌面弹窗屏底飞入、补齐测评结果弹窗动效与底部渐隐、统一三套遮罩为暖色磨砂、去除 `.roll-band` 永久 6° 3D 倾斜与 `page-turn` 掉帧滤镜、空态不再画空雷达框或生硬 `--`；
> 2. **第四刀（设计令牌收拢 + 手机剩余低热区与正文层级收口）**：将 51 处重复焦点环抽为 `.focus-ring`、收敛散落品牌橙硬编码、补齐耳训/琴房/档案/首页残余低触控热区与手机 10px 字号，拉开主标/正文/弱化三层排印层级。

---

## 0. 必须严守的不可破坏红线

1. **严禁回退 `v0.9.0 / v0.9.1 / v0.9.2` 全部成果与用户拍板设计**：
   - 保留手绘素描火柴人 Hero 主视觉、保留方案 A 桌面首页顶栏「练琴台」入口与非「精选」Tab 收起 Hero 行为；
   - 保留手机极简顶栏（无小太阳、外观明暗只在设置页、抽屉页脚仅语言）；
   - 保留测评 5 星制与有数据时的五维雷达图（**只优化无数据空态**，绝不删除有数据时的 5 星或雷达图）；
   - 保留 `PianoKeyboard.vue` 三段渐变白键/乌木黑键材质与 `WaterfallScoreViewer.vue` 深色暗底 `#13161F`；
   - 保持 `dist/assets/*.woff` 为 `0`、根目录整洁、品牌词表 0 命中。
2. **版本同步**：将 `src/config/app.ts`、`package.json`、`CREDITS.md`、`public/CREDITS.md`、`README.md` 统一升至 `0.9.3` / `v0.9.3`。

---

## 1. 模块 A：第三刀 — 动效、暖色弹层与测评仪式感（P1-5、P1-6、P1-11、P1-12、P1-14、§6.4）

### A1. 统一暖色磨砂遮罩 `.overlay-scrim`（修复 P1-14）
- **涉及文件**：`src/style.css`、`src/components/ui/BottomSheet.vue`、`src/components/AssessmentModal.vue`、`src/components/layout/SideMenuDrawer.vue`、`src/components/DeviceConnectModal.vue`
- **改造要求**：
  1. 在 `src/style.css` 定义统一暖色磨砂遮罩类：
     ```css
     .overlay-scrim {
       background-color: rgba(28, 25, 23, 0.42);
       backdrop-filter: blur(6px);
       -webkit-backdrop-filter: blur(6px);
     }
     [data-theme="dark"] .overlay-scrim {
       background-color: rgba(0, 0, 0, 0.6);
     }
     ```
  2. 将 `BottomSheet.vue`、`AssessmentModal.vue`、`SideMenuDrawer.vue`（以及 `DeviceConnectModal.vue` 如自带遮罩）上各自为政的 `bg-black/55 backdrop-blur-sm` / `backdrop-blur-xs` / `bg-black/45 backdrop-blur-[2px]` 全部替换为 `.overlay-scrim`，保持暖象牙视觉系统通透一致。

### A2. 桌面 `BottomSheet` 改为居中轻缩放入场（修复 P1-5）
- **涉及文件**：`src/components/ui/BottomSheet.vue`
- **改造要求**：
  - 按视口断点拆分 `.sheet-fade` 过渡动画：
    - **移动端（`@media (max-width: 1023px)`）**：保持从屏底顺滑滑入 `transform: translateY(100%)`（`var(--spring-glide)` 入 / `var(--ease-exit)` 出）；
    - **桌面端（`@media (min-width: 1024px)`）**：不再从屏底飞上来，改为居中缩放淡入：
      - `enter-from`: `transform: scale(0.96) translateY(8px); opacity: 0;`
      - `enter-active`: `transition: transform 200ms var(--ease-spring), opacity 160ms ease;`
      - `leave-to`: `transform: scale(0.98); opacity: 0;`
      - `leave-active`: `transition: transform 150ms var(--ease-exit), opacity 140ms ease;`
  - 尊重 `prefers-reduced-motion`。

### A3. 测评结果弹窗补齐仪式感入场动效与手机渐隐（修复 P1-11、P1-12）
- **涉及文件**：`src/components/AssessmentModal.vue`
- **改造要求**：
  1. **补齐 `<Transition name="assess-modal">` 入场/退场动效**：
     - 桌面（`>= 1024px`）：居中 `scale(0.96) translateY(8px) + opacity`（220ms `--ease-spring`）；
     - 移动端（`< 1024px`）：底部轻柔上浮 `translateY(24px) + opacity`（320ms `--spring-glide`）；
     - 同时给容器补齐 `role="dialog" aria-modal="true"` 与 `ESC` 关闭支持；平板宽度放宽至 `md:max-w-[560px]`。
  2. **总分数字平滑递增（count-up）**：
     - 当弹窗从隐藏变为可见且存在 `report` 时，用一个轻量的 `requestAnimationFrame`（时长 ~450ms，缓出曲线 `1 - (1 - t)^3`）让总分数字从 `0` 平滑跳动至 `report.overallScore`（在 `prefers-reduced-motion` 或无 `requestAnimationFrame` / 测试环境下直接显示终值，并在组件卸载或关闭时取消 rAF 防泄漏）。
  3. **手机端排版与列表防硬切**：
     - 雷达图下方说明段（`assessment-dynamics-note`）由居中 `text-center text-[11px]` 改为左对齐 `text-left text-[12px] lg:text-[13px] leading-relaxed`；
     - 「重点音符定位」滚动列表容器增加柔和底部渐隐（`mask-image` / 底部渐隐渐变提示条），不再在页脚边界生硬截断。

### A4. 消除 `.roll-band` 永久 6° 3D 倾斜 + 优化 `page-turn` 帧率（修复 P1-6、§6.4）
- **涉及文件**：`src/style.css`、`src/components/desktop/DesktopEditorialHome.vue`
- **改造要求**：
  1. **`.roll-band` 去 3D 倾斜**：
     - 将 `src/style.css` 中 `.roll-band` 的未揭示态由 `transform: perspective(1100px) rotateX(-6deg) translateY(10px); opacity: 0.92;` 改为干净的纯 2D 入场：
       ```css
       .roll-band {
         transform: translate3d(0, 18px, 0);
         opacity: 0;
         transition:
           transform 420ms cubic-bezier(0.22, 1, 0.36, 1),
           opacity 360ms cubic-bezier(0.22, 1, 0.36, 1),
           box-shadow 220ms cubic-bezier(0.22, 1, 0.36, 1);
       }
       .roll-band.is-visible {
         transform: translate3d(0, 0, 0);
         opacity: 1;
       }
       ```
     - 在 `DesktopEditorialHome.vue` 初始化 IntersectionObserver 后增加一个 `1200ms` 定时兜底（并清理定时器），强制给尚未触发的 `.roll-band` 补上 `is-visible`，彻底防止低视口/锚点直达/异常场景下内容永久隐藏或发灰模糊。
  2. **`page-turn` 去除掉帧 `filter: brightness`**：
     - 在 `src/style.css` 的 `.page-turn-leave-to` 中删掉 `filter: brightness(0.9)`，改用纯合成属性 `transform: translate3d(-18%, 0, 0); opacity: 0.72;`，并给 `.page-turn-leave-active` 加 `overflow: hidden !important;` 与轻盈投影 `-8px 0 24px rgba(28, 25, 23, 0.14)`，切页滚动不跳且低端机满帧。

---

## 2. 模块 B：优雅空态与消灭生硬 `--` 占位符（P2-10、P2-11、§9.5）

- **涉及文件**：`src/views/DashboardView.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/views/RecordingsView.vue`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **五维雷达图空态焕新（不画空五边形框）**：
     - 在 `DashboardView.vue` 与 `DesktopEditorialHome.vue`（档案 Tab）中，当 `latest === null`（尚无真实测评记录）时，**不渲染空的 ECharts 五边形框+中心橙点**，改为渲染一张柔和协调的空态引导容器（同等高度，淡虚线轮廓 + 轻量乐谱/雷达图标 + 清晰中文/英文文案「完成一次闭卷测评，生成你的五维演奏雷达画像」+ 直接进入测评的轻量按钮）；
     - 一旦有 ≥1 条真实测评报告，正常渲染完整 ECharts 五维雷达图。
  2. **练琴热力日历空态引导**：
     - 当 `activityByDay.length === 0` 时，在热力日历卡片内补充一行温暖简洁的引导提示（「今天练满目标时长，点亮你的第一格练琴印记」/ 英文对应文案），不再是一片无解释的空格。
  3. **消灭冷冰冰的 `--` 占位符**：
     - `DashboardView.vue` 顶部最新成绩格、`DesktopEditorialHome.vue` 档案 Tab 统计芯片、`RecordingsView.vue` 顶部「真实测评最高」格：当无真实成绩时，改用清晰的轻量语义词（如中文 `暂无` / 英文 `None` 或 `—` 搭配清晰状态说明，且首页连续 0 天时展示「开始首次练琴」积极文案），消除“像接口报错没拉到数据”的 `--` 观感。

---

## 3. 模块 C：第四刀 — 设计令牌收拢 + 移动端剩余热区与层级收口（P1-2、P1-3、P0-6、P0-7、P2-5）

### C1. 抽离全局 `.focus-ring` 取代 51 处复制粘贴（修复 P1-3）
- **涉及文件**：`src/style.css` 及全仓所有出现 `focus-visible:ring-[#C2410C]` 的 `.vue` 文件（主要是 `DesktopEditorialHome.vue`、`AppShell.vue`、`LibraryView.vue`、`SideMenuDrawer.vue`、`DashboardView.vue`、`SettingsView.vue`）
- **改造要求**：
  1. 在 `src/style.css` 新增品牌语义令牌与单处焦点环 utility：
     - 浅色：`--brand-focus: #c2410c; --brand-line: #ea580c;`
     - 暗色：`--brand-focus: #fb923c; --brand-line: #fb923c;`
     - 定义 `.focus-ring`：
       ```css
       .focus-ring:focus {
         outline: none;
       }
       .focus-ring:focus-visible {
         outline: 2px solid var(--brand-focus);
         outline-offset: 2px;
       }
       ```
  2. 将上述文件中全部 51 处冗长重复的 `focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C2410C] dark:focus-visible:ring-[#FB923C] focus-visible:ring-offset-2` 统一替换为简洁的 `focus-ring`（改一次焦点色全站同步生效，且 `outline` 比双层 `box-shadow` 渲染成本更低）。

### C2. 核心组件散落品牌橙色收敛至语义令牌（修复 P1-2）
- **涉及文件**：`src/components/desktop/DesktopEditorialHome.vue`、`src/components/layout/AppShell.vue`、`src/components/ui/BrandMark.vue`、`src/views/EarTrainingView.vue`、`src/views/LibraryView.vue`、`src/views/InstrumentView.vue`、`src/views/DashboardView.vue`
- **改造要求**：
  - 将上述核心组件中直接写死的品牌橙色（如 `#EA580C`、`#C2410C`、`#FB923C`、`#9A3412`、`#FFEDD5` 等按钮/边框/下划线/文字高亮）收敛至 `var(--brand-primary)`、`var(--brand-ink)`、`var(--brand-soft)`、`var(--brand-line)`、`var(--brand-focus)`，消除肉眼“差不多但色调略漂”的橙色碎片感；
  - `PianoKeyboard.vue` 白键键缝从略硬的 `border-stone-300/75` 柔化为 `border-black/10`（保留原有三段渐变材质不动）。

### C3. 手机端剩余低触控热区 & 10px 字号与正文层级收口（修复 P0-6、P0-7、P2-5）
- **涉及文件**：`src/views/DashboardView.vue`、`src/views/LibraryView.vue`、`src/views/EarTrainingView.vue`、`src/views/InstrumentView.vue`、`src/views/SettingsView.vue`、`src/components/ui/ScoreCoverArt.vue`
- **改造要求**：
  1. **残余低热区补齐至 ≥ 40–44px**：
     - `DashboardView.vue` 移动端「打磨」「全部档案」与 `LibraryView.vue`「查看全部」文字链接：补充 `min-h-[40px] px-2 -mx-2 inline-flex items-center`（视觉保持紧凑不撑高卡片，实际手指点击区域 ≥ 40px）；
     - `EarTrainingView.vue` 调性根音选择按钮（C / D / E / F / G / A / B）：移动端抬升至 `min-w-[42px] min-h-[42px]`（告别 34×32 误触）；
     - `InstrumentView.vue` 与 `SettingsView.vue` 的八度 `- / +` 按钮：移动端抬升至 `w-10 h-10`（40×40px，告别 28×28 / 32×32）；
     - `RecordingsView.vue` 顶部返回/删除按钮移动端确保 `w-10 h-10`。
  2. **清理手机 10px 蚂蚁字 + 扶正 `--text-body`**：
     - `ScoreCoverArt.vue` 非 `xs` 尺寸的左上角编目胶囊字号从 `text-[10px]` 抬升至 `text-[11px]`；
     - 在 `LibraryView.vue`、`DashboardView.vue`、`InstrumentView.vue`、`SettingsView.vue` 中，将承载实质阅读信息的卡片描述、副标题、设置说明从过度弱化的 `--text-muted` 回调为 `--text-body`（`--text-muted` 只留给真正次要的时间戳、辅助计数与占位提示），拉开“主标 / 正文 / 次要”三层清晰视觉阶梯。

---

## 4. 归档索引与版本同步

- 更新 `docs/dev-history/README.md`，把 `PROMPT_V092_PRACTICE_RESPONSIVE_DETAIL.md` 与 `PROMPT_V093_MOTION_EMPTY_TOKENS.md` 纳入版本演进记录；
- 同步更新 `src/config/app.ts`、`package.json`、`CREDITS.md`、`public/CREDITS.md`、`README.md` 版本号至 `v0.9.3`。

---

## 5. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **构建与单测全绿**：
   - `npm run build` 零错误通过，核对 `dist/assets/*.woff` 为 `0`、根目录零新增杂项文件；
   - `npm run test` 全绿；新增 `tests/v093-motion-empty-tokens.spec.ts` 覆盖：
     - `AssessmentModal.vue` 含 `<Transition>`、ESC 关闭与 `role="dialog"`；
     - `DashboardView.vue` 无真实测评报告时不渲染空雷达图、展示空态引导且不含 `--`；
     - `style.css` 定义 `.overlay-scrim`、`.focus-ring`、`--brand-focus`，且 `.roll-band` 无 `rotateX`、`.page-turn` 无 `brightness(`；
     - 全仓 `focus-visible:ring-[#C2410C]` 重复粘贴已清零（≤ 2 处或 0 处）。
2. **真实浏览器实测（`npm run preview`）**：
   - **桌面 1440×900（亮/暗）**：
     - 打开曲目详情弹窗 / 设置清空确认弹窗：确认桌面居中轻缩放淡入（不再从屏底飞入），遮罩为统一暖色磨砂；
     - 跑一次模拟测评打开 `AssessmentModal`：确认入场动效顺滑、总分平滑递增、5 星与雷达图正常展示；
     - 首页滚屏：确认 `.roll-band` 无 6° 倾斜模糊且全部稳定显示；
     - 连续按 `Tab` 键 8 次：确认 `.focus-ring` 焦点环清晰可见；
     - 清空数据后看 `/archive`：确认雷达图区显示优雅空态引导（无空五边形）、无冷冰冰 `--`。
   - **手机 390×844（亮/暗）**：
     - 验证耳训音名键 ≥ 42px、琴房/设置八度钮 ≥ 40px、档案页「打磨/全部档案」热区 ≥ 40px；
     - 验证测评弹窗底部列表柔和渐隐无硬切、抽屉切换 `page-turn` 流畅无闪烁。

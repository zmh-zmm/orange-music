# Orange Music v1.0.5 开发任务书：盲评收官精修（竖屏瀑布流对齐 + 深色除穿帮 + 桌面 Toast/琴房/顶栏/无障碍全面收口）

> **定位与背景**：本任务书承接完全无前置上下文的独立设计盲评（`v1.0.4` 实测 **76.5 / 100**），精准聚焦它新暴露出的 **3 项 P0 硬伤** 与 **全部高价值 P1 / P2 细节缺陷**（已剔除违背用户既有拍板的条目），将整站前后端体验与视觉工艺推至 **88–92+ 分准商业旗舰水准**，作为上公网前的最后一次精修收官。

---

## 0. 必须严守的不可破坏红线（用户既有拍板绝不回退）

1. **绝不回退以下用户明确拍板的设计**：
   - **保留手机端无快捷明暗开关**：手机顶栏与左侧抽屉**不加小太阳/月亮切换**，外观明暗统一保留在 `/settings` 设置页，抽屉页脚保持仅语言切换；
   - **保留手绘素描火柴人 Hero、双关节奔跑火柴人加载彩蛋、`<BrandMark />` 统一同心圆标**；
   - **保留练琴台既有手感**：声光节拍器默认关闭、谱纸右上角保留 `命中 0 / 错音 0` 数字计数徽章（键盘上方仅留左右手图例）、曲谱实时绿红染色、双段前瞻看谱；
   - **保留 30 首公版曲库 + 6 门教材 + 录音三格式导出 + CI 门禁 + `dist/assets/*.woff = 0` + 根目录清爽**。
2. **版本同步**：同步更新 `package.json`（`1.0.5`）、`src/config/app.ts`（`v1.0.5`）、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md` 至 `v1.0.5`。

---

## 1. 模块 A：三大 P0 硬伤彻底清零

### A1. 手机竖屏瀑布流 ↔ 下方虚拟琴键 1:1 实时精确对齐（修复 P0-1）
- **涉及文件**：`src/components/PianoKeyboard.vue`、`src/components/WaterfallScoreViewer.vue`、`src/views/PracticeView.vue`
- **现状根因**：在 390px 手机竖屏非大谱架态下，瀑布流把 37 键（22 白键）压缩进 ~350px 画布，而下方 `PianoKeyboard` 采用 `whiteKeyPx = 22px`（总宽 484px）横向滚动只展示约 16 白键，导致 C4 下落音条正对 G3/A3 琴键，完全错位。
- **改造要求**：
  1. 在 `PianoKeyboard.vue` 新增事件 `viewport-change: [{ startRatio: number; endRatio: number }]`：
     - 监听 `scrollTrackRef` 的 `@scroll` 与 `ResizeObserver`（以及 `rangeMode` / `isExpanded` 变化），计算当前可视琴键占整条键床的比例区间：
       `startRatio = clamp(scrollLeft / Math.max(1, scrollWidth), 0, 1)`，
       `endRatio = clamp((scrollLeft + clientWidth) / Math.max(1, scrollWidth), startRatio + 0.05, 1)`；
     - 挂载后与每次自动居中追踪滚动后立即同步派发，避免首帧错位。
  2. 在 `PracticeView.vue` 维护响应式 `keyboardViewport = ref({ startRatio: 0, endRatio: 1 })`（当 `activeKeyboardRange === '88'` 或 `uiStore.hideVirtualKeyboard === true` 时重置为 `{ startRatio: 0, endRatio: 1 }`），并作为 props（`viewportStartRatio`、`viewportEndRatio`）传给 `WaterfallScoreViewer.vue`。
  3. 在 `WaterfallScoreViewer.vue` 渲染层：
     - `const viewSpan = Math.max(0.05, viewportEndRatio - viewportStartRatio);`
     - 将每个音符槽位的 `leftRatio` / `widthRatio` 与每条 C 音八度垂直线的 `leftRatio` 线性映射至当前可视窗口：
       `x = ((slot.leftRatio - viewportStartRatio) / viewSpan) * W`，
       `w = (slot.widthRatio / viewSpan) * W`，跳过完全落在 `[0, W]` 外的音条；
     - 抽离纯函数 `mapRatioToViewportX(ratio, startRatio, endRatio, width)` 以便单测验证。
  4. **验收效果**：手机竖屏 390×844 下，C4 下落音条的水平中心与下方虚拟钢琴 C4 白键中心偏差 `<= 2px`；左右滑动底部键盘时，上方瀑布流同步 1:1 实时平移锁死对齐。

### A2. 桌面深色模式全站「除穿帮」专项收口（修复 P0-2、P1-10、P2-3、P2-5）
- **涉及文件**：`src/components/desktop/DesktopEditorialHome.vue`、`src/views/EarTrainingView.vue`、`src/views/PracticeView.vue`、`src/components/DeviceConnectModal.vue`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **深色 Hero 消除纯黑椭圆补丁**：`DesktopEditorialHome.vue` 第 824 行 Hero `<img>` 将 `:class="themeStore.isDark ? '' : 'mix-blend-multiply'"` 升级为 `:class="themeStore.isDark ? 'mix-blend-lighten' : 'mix-blend-multiply'"`（并微调径向淡出边缘），使深色画布 26px 网格线自然穿透背景，消除黑椭圆挖洞感。
  2. **首页 Tab 04 琴房混响激活态可见**：`DesktopEditorialHome.vue` 第 1694 行混响选中项从硬编码 `{ backgroundColor: '#1C1917', color: '#FAF7F1' }` 改为 `{ backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }`，亮暗双主题清晰醒目。
  3. **首页两处迷你试音白键深色柔化 & 材质精致化**：`DesktopEditorialHome.vue` 第 948 行（精选卡 01）与第 1737 行（琴房 Tab 04）的迷你钢琴白键，未按下态背景改用 `themeStore.isDark ? '#DFD8CA' : '#FFFFFF'`（同步 `PianoKeyboard.vue` 护眼柔化象牙键），并把键缝从过宽的 `gap-1.5` 紧凑为 `gap-[3px]`、给黑键补充顶部细高光与立面渐变。
  4. **听音练耳深色对比度达标 + 轻返回按钮**：`EarTrainingView.vue`（约 468–484 行）移除硬编码 `text-[#16A34A]` 与 `text-[#DC2626]`，改用 `var(--color-correct)` 与 `var(--color-wrong)`（深色模式下 `#fca5a5` 在 `#161922` 上对比度 > 8:1）；同时在页眉左侧补一枚 `w-10 h-10` 圆形返回按钮（风格与 `RecordingsView.vue` 统一）。
  5. **练琴参数弹窗深色按钮提亮 + 分组减滚**：`PracticeView.vue` 练琴参数 `BottomSheet` 内，在顶部增加极简 3 组快捷定位/筛选分段（如「控速与选段 / 谱面显示 / 音色与外设」或「全部」+3 分组），大幅减少滚动；深色模式下处于 `var(--bg-subtle)` 区块内的可点击按钮统一采用 `var(--bg-elevated)` 底色 + `1px solid var(--border-card)`，明确区分可点按钮与只读状态徽章。
  6. **设备连接弹窗去硬编码底色 & 隐藏底层 GATT UUID**：`DeviceConnectModal.vue` 将 `dark:bg-[#22252E]` / `dark:bg-[#191B22]` 替换为语义变量 `var(--bg-subtle)` / `var(--bg-card)`；修改 `zh-CN.ts` 与 `en-US.ts` 的 `devices.bleDesc`，去掉暴露给终端用户的底层 GATT UUID `03b80e5a-...`，改为白话说明（「支持标准蓝牙无线 MIDI 电钢（BLE-MIDI），点击配对即连即弹」）。

### A3. 桌面端 Toast 迁至顶栏下方右上角安全区（修复 P0-3）
- **涉及文件**：`src/components/ui/AppToast.vue`
- **改造要求**：
  - 桌面端（`uiStore.isDesktopLayout === true`，`>= 1024px`）：不再定位在 `bottom: 32px` 遮挡中央 C4–E4 琴键与列表正文，改为固定在**顶栏下方右上角安全区（`top: 76px; right: 24px`，右对齐、`justify-end`）**，入场改为轻柔向下微滑 `translateY(-8px) scale(0.96)`；
  - 手机横屏大谱架态（`isStandExpanded || isCompactLandscape`）：定位在顶部 `top: 52px` 居中，避开底部 37 键触屏键盘；
  - 手机竖屏常规态：保持 `bottom: calc(92px + env(safe-area-inset-bottom, 0px))` 居中。

---

## 2. 模块 B：顶栏、设备图标、练琴台与声学琴房空间精修（P1-1、P1-2、P1-4、P1-5、P1-6、P1-9）

### B1. 顶栏设备动态图标 + 桌/移细节统一（修复 P1-1、P1-2）
- **涉及文件**：`src/components/desktop/DesktopEditorialHome.vue`、`src/components/layout/AppShell.vue`、`src/views/LibraryView.vue`
- **改造要求**：
  1. **动态输入源图标（P1-2）**：`DesktopEditorialHome.vue` 与 `AppShell.vue` 的顶部设备胶囊，不再写死 `<Bluetooth />`，按 `deviceStore.activeSource` 动态渲染对应图标：`ble -> Bluetooth`、`usb -> Usb`、`mock-ble -> Radio`、`keyboard -> Keyboard`（彻底消灭 `ᛒ Computer Keyboard` 矛盾）。
  2. **桌面顶栏秩序统一 & 消除首屏双「练琴台 →」重复（P1-1）**：
     - 桌面首页顶栏的「练琴台」快捷胶囊，在当前处于 `featured` Tab 且位于 Hero 可视区内时隐藏（因为 Hero 已经有一个醒目的大橙「练琴台 →」主按钮），**当切换到非 `featured` Tab（曲馆/课程/琴房/档案）或页面向下滚过 Hero 时平滑显现**，既有快捷入口又零重复；
     - 统一桌面首页与子路由顶栏右侧控件的排列顺序（`[设备] [中 | EN] [明暗] [设置]`）；
     - 桌面子路由顶栏左上角 `Orange Music`：在一级主导航路由（`/practice`、`/instrument`、`/archive`）隐去冗余的返回箭头 `←`（点击依然回首页），仅在二级深页（`/settings`、`/recordings`、`/ear-training`）保留 `←` 返回图标。
  3. **移动端品牌气质桥接（P1-1）**：为 `LibraryView.vue` 各主板块标题（如「曲馆」「课程」「精选推荐」等）启用 `font-display` 衬线展示字体，与桌面端形成一致的声学工作室书卷气质。

### B2. 移动端练琴台减负 + 横屏 37 键屏蔽幽灵快捷键（修复 P1-4、P1-6）
- **涉及文件**：`src/views/PracticeView.vue`、`src/components/PianoKeyboard.vue`
- **改造要求**：
  1. **归位 `EyeOff` 图标并释放竖屏谱面高度（P1-4）**：
     - 手机竖屏下，将 `PracticeView.vue` 第 1009 行孤立放在音色条右侧的 `EyeOff` 按钮移回 `PianoKeyboard.vue` 键盘顶部右上角微把手（与桌面端空间归属统一，用户一眼明白它是收起键盘）；
     - 将手机竖屏音色状态条收敛紧凑（或并入曲目栏/参数抽屉入口微徽章），为手机竖屏五线谱多释放 ~36–44px 可视空间。
  2. **屏蔽 37 键屏幕上的虚假 `A0–B0` 快捷键提示（P1-6）**：
     - `PianoKeyboard.vue` 第 458 行将 `v-if="isExpanded && enableLowKeyShortcuts && !studioMode"` 收紧为 **`v-if="isExpanded && enableLowKeyShortcuts && !studioMode && (rangeMode === '88' || deviceStore.hasAnyPianoConnected)"`**，杜绝 844×390 横屏 37 键出现不存在的 `A0 / A#0 / B0` 提示。

### B3. 声学琴房 `/instrument` 1440×900 一屏直达键盘 & 消除右栏 160px 空洞（修复 P1-5、P2-1）
- **涉及文件**：`src/views/InstrumentView.vue`
- **改造要求**：
  1. 适度收敛桌面左栏三张卡片（M1–M4 预设、6 大音色、混响/性格）的垂直 padding 与间距（保持舒适不拥挤），让底部 88 键实时试音键盘完整落入 `1440×900` 桌面首屏内，实现「调完音色直接开弹、无需滚动」；
  2. 右栏双轨录音卡（第 606 行）移除强行撑开底部的 `lg:justify-between`，改为自然紧凑排布（`gap-3.5`），彻底消除 160px 空白断层；
  3. 同步抬升移动端 `存入当前` 按钮（从 `h-7` 28px 抬至 `h-9` 36px）与 5 档混响胶囊（`min-h-[36px]`）。

### B4. 首屏开屏 Splash 兼顾彩蛋与“二次刷新秒开”（优化 P1-9）
- **涉及文件**：`src/App.vue`
- **改造要求**：
  - 使用 `sessionStorage` 标记 `orange_music_boot_splash_shown`：
    - 同一浏览器会话**首次打开**时，优雅播放完整「五线谱奔跑火柴人」开屏（最短露脸时间由 `680ms` 微调为更轻快的 **`480ms`**，真实初始化完成后平滑淡出）；
    - 同一会话内用户**手动刷新**时，若真实初始化 `< 150ms` 完成则直接秒进主界面不再人为等待；
    - 练琴台切大曲渲染时的迷你奔跑火柴人与 **Logo 三连击隐藏召唤彩蛋** 100% 保持随时可用！

---

## 3. 模块 C：统一弹窗无障碍 `useDialogA11y` + P2 细节全面收尾（P1-8、P2-1 ~ P2-5）

### C1. 新建 `src/composables/useDialogA11y.ts` 并全站弹窗接入（修复 P1-8）
- **涉及文件**：`src/composables/useDialogA11y.ts`（新建）、`src/components/ui/BottomSheet.vue`、`src/components/ScoreDetailSheet.vue`、`src/components/CourseDetailSheet.vue`、`src/components/AssessmentModal.vue`、`src/views/SettingsView.vue`
- **改造要求**：
  1. `useDialogA11y(isOpen, dialogRef, onClose)` 统一提供：
     - 打开时记住触发元素并将焦点移入弹窗容器（或首个可聚焦元素）；
     - 监听 `Escape` 键自动关闭；
     - 监听 `Tab` / `Shift+Tab` 将焦点严格循环锁定在弹窗内部可聚焦元素中（Focus Trap，杜绝穿透到背景遮罩之后）；
     - 关闭时安全还原焦点至触发元素。
  2. 为 `ScoreDetailSheet.vue` 与 `CourseDetailSheet.vue` 补齐 `role="dialog" aria-modal="true"` 并全部接入 `useDialogA11y`；`BottomSheet.vue` 与 `AssessmentModal.vue` 统一升级接入该 Composable。

### C2. P2 细节工艺与文案清洗逐项收口（修复 P2-1、P2-2、P2-4、P2-5）
- **涉及文件**：`src/components/ui/BottomSheet.vue`、`src/components/CourseDetailSheet.vue`、`src/components/ScoreDetailSheet.vue`、`src/views/DashboardView.vue`、`src/views/LibraryView.vue`、`src/views/SettingsView.vue`、`src/components/ui/ToggleSwitch.vue`、`src/components/layout/SideMenuDrawer.vue`、`src/components/JianpuScoreViewer.vue`
- **改造要求**：
  1. **`BottomSheet.vue`**：顶部拖拽抓手横条加上 `lg:hidden`（桌面居中弹窗彻底去掉违和的手机抓手条）。
  2. **`CourseDetailSheet.vue`**：课节右侧 `ChevronRight` 的 `rotate-90` 改为 `max-lg:rotate-90`（桌面端选中态仅以品牌橙色高亮，不再向下假指向）。
  3. **`DashboardView.vue` 空态去冲突（P2-4）**：当 `latest === null`（无真实测评报告）时，隐藏底部与空态雷达图打架且误跳 `practice` 的灯泡「打磨 →」条，只保留空态卡内唯一清晰的「发起无声盲测」入口。
  4. **`ScoreDetailSheet.vue` 细节清洗**：显示作曲家时同步过滤掉 `（Public Domain）` / `(Public Domain)`；解除左栏生硬大留白使封面与画作署名居中舒适不截断；「尚未完成无声盲测」改为柔和文字提示行，与上方 3 个技法胶囊区分层级。
  5. **`LibraryView.vue` & `ToggleSwitch.vue` 移动端细节**：
     - 手机曲库 8 个筛选胶囊改为**单行横向可滚**（`flex flex-nowrap overflow-x-auto no-scrollbar`）且高度提至 `min-h-[36px]`，告别 6+2 孤行折行；
     - 手机「今日聚焦」与横轨清洗 `（Public Domain）` 并用 `line-clamp-2` 防止标题/括号尴尬截断；
     - `ToggleSwitch.vue` 用伪元素 `before:content-[''] before:absolute before:-inset-y-2 before:-inset-x-1` 扩展隐形触控热区至 ~42px 高（不破坏视觉精致尺寸）。
  6. **`SettingsView.vue` & `SideMenuDrawer.vue` & `JianpuScoreViewer.vue`**：
     - `SettingsView.vue` 合规区按钮文案精炼（如 `开源协议 (AGPL-3.0)` / `第三方致谢清单` / `致谢与素材署名`），1440px 下绝不截断出 `…`；
     - `SideMenuDrawer.vue` 将「演奏档案」图标改为 `AudioLines`（避免与曲馆 `Disc3` 撞图标），且未连蓝牙时不亮误导性琥珀告警圆点；
     - `JianpuScoreViewer.vue` 在首小节上方/谱眉清晰显示速度标记 `♩={{ score.targetBpm }}`，并在全曲最后一小节右侧绘制古典乐谱标准**终止双纵线（`||`）**！

---

## 4. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **构建与全量单测**：
   - `npm run build` 零错误通过，`dist/assets/*.woff = 0`，根目录保持清爽；
   - `npm run test` 全绿；新增 `tests/v105-final-design-polish.spec.ts` 覆盖：
     - `mapRatioToViewportX()` 纯函数验证：37 键局部视窗（如 `startRatio=0.25, endRatio=0.75`）映射 `C4` 音条与键盘位置精确一致；
     - `useDialogA11y` 组件测试：`ScoreDetailSheet.vue` / `CourseDetailSheet.vue` 按 `Escape` 正确关闭、按 `Tab` 焦点不逃逸；
     - `AppToast.vue` 桌面端定位在 `top` 而非 `bottom: 32px`；
     - `DesktopEditorialHome.vue` 深色 Hero 含 `mix-blend-lighten`、首页与顶栏按 `activeSource` 动态切换图标、无 GATT UUID `03b80e5a` 暴露；
     - `PianoKeyboard.vue` 在 `rangeMode='37'` 且无外接真琴时不渲染 `A0–B0` 快捷键提示；
     - `DashboardView.vue` 无真实报告时不渲染冲突的「打磨 →」按钮；
     - `JianpuScoreViewer.vue` 末小节含终止双纵线标记。
2. **真实浏览器多视口实测（`npm run preview`）**：
   - **手机竖屏 `390×844` `/practice`（瀑布流）**：实测确认 C4 音条中心与下方 C4 白键像素级对齐，横向滑动键盘时瀑布流同步跟随；
   - **桌面深色 `1440×900` `/`（精选 + 琴房 Tab）、`/practice`（参数弹窗）、`/ear-training`**：确认深色 Hero 无黑椭圆穿帮、混响激活态清晰、迷你白键护眼柔和、参数弹窗深色按钮分明、耳训报错高对比；
   - **桌面 `1440×900` Toast & `/instrument` & 弹窗**：触发主题/预设切换确认 Toast 落在右上角顶栏下方不挡 C4 琴键；`/instrument` 首屏完整可见 88 键键盘且右栏无 160px 空洞；打开 `ScoreDetailSheet` / `CourseDetailSheet` 按 `Esc` 秒关且 `BottomSheet` 桌面无抓手条；
   - **手机横屏 `844×390` `/practice`**：确认 37 键上方不再出现虚假 `A0–B0` 提示；
   - **确认手机端仍严格保留无顶栏/抽屉小太阳规则**。

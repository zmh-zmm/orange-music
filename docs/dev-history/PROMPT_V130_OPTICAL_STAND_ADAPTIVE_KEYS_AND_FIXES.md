# Orange Music v1.3.0 任务书（第 1 / 4 棒）：练琴台「光学谱架 + 自适应音域键盘 + 全键位引导」与核心体验修复

> **所属总计划**：Orange Music v1.3「一张谱桌」（已锁定整站统一视觉方向：**01 出版级手稿谱桌 / Editorial Manuscript Desk**；分四棒交付：本棒为第 1 棒）。
> **目标版本**：`1.3.0`（同步 `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt`、`README.md`、`docs/dev-history/README.md`）。
> **工作区起点说明**：当前本地工作树保留了已确认喜欢的 Hero 手写字体（`public/fonts/hero-handwriting-{en,zh}.woff2`、`OrangeHeroHandEn`/`OrangeHeroHandZh`、`.font-hero-art`、`hero-sketch-underline`）以及干净的 `#faf7f1` + `26px` 格纹背景；请完整保留这些资产，不要重新引入任何羊皮卷/暗米色旧背景。

---

## 一、本棒目标与设计原则

1. **视觉方向（01 出版级手稿谱桌先行落地到练琴工作区）**：
   - 在 `src/style.css` 定义出版级手稿谱桌的基础语义变量（亮色：`--rule-editorial: rgba(26, 23, 20, 0.14)`、`--rule-editorial-strong: rgba(26, 23, 20, 0.28)`、`--surface-score-paper: rgba(255, 253, 248, 0.84)`；深色：对应柔和暗墨刻线与护眼低眩光暗纸面）。
   - 练琴台（`PracticeView.vue`、`ScoreViewer.vue`、`JianpuScoreViewer.vue`、`PianoKeyboard.vue`）**去掉多层“白色大圆角卡片套娃 + 厚重投影”**，改用 `1px` 细炭墨刻线（`border-[var(--rule-editorial)]`）、通透谱纸底与清晰的焦橙 `#C2410C` / 松烟蓝 `#2563EB` / 命中绿 `#15803D` 状态色，让视线 100% 聚焦在乐谱与琴键上。
   - **平板端策略（已锁定）**：平板（768–1023px）继续沿用现有的“网页版缩小（`isWebStudioLayout`）”策略，不破坏既有的平板缩放与布局结构。

2. **保留用户既有强约束（不可破坏）**：
   - 谱纸右上角保留 `五线谱 | 简谱 | 瀑布流` 三选一，以及 `命中 0 / 错音 0` 数字计数徽章。
   - 声光节拍器默认保持关闭。
   - 无声测评模式严守零发声 + 零下一键提前提示（`assessmentHardMute` / `mode === 'assessment'` 绝不高亮待弹音）。
   - 离线可用、纯开源零付费墙、不暴露内部技术标识词给用户、不做“敬请期待”假按钮。

---

## 二、具体改动清单（逐项落实）

### 任务 1：练琴「光学谱架」自适应放大（消除大屏 65% 上下空白）
- **涉及文件**：
  - `src/engine/score/score-window.ts`
  - `src/components/ScoreViewer.vue`
  - `src/components/JianpuScoreViewer.vue`
- **现状问题**：在 `1440×900`、`1920×1080` 及竖屏平板上，《小星星》（8 小节）等曲目的五线谱与简谱仅占中央谱架约 20%–35% 的高度，上下大面积空白。
- **改造要求**：
  1. 在 `src/engine/score/score-window.ts` 中升级 `computeStaffZoom`（并保持纯 TS、零 DOM 依赖便于单元测试）：
     - 常规多行桌面模式下，同时结合 `containerWidth`、`containerHeight` 与 `visibleMeasuresCount`（可选参数，兼容旧签名默认值）：
       - 宽屏（`containerWidth >= 1200` 且 `containerHeight >= 460`）适当提高基础缩放上限，使大谱表在大屏下清晰舒展，不再缩在角落；
       - 少小节曲目（如 `<= 12` 小节）或大容器高度时，允许 `ScoreViewer.vue` 将谱面放大至阅读最舒适比例并**在可视谱架内柔和垂直居中**（`centerRegularVertically`），避免大片死白；
       - 严格守住**“多行谱至少同时完整呈现 2 个系统（当前段 + 下一段前瞻）”**红线：若当前缩放导致可视高度放不下 2 个系统，则由 `computeTwoSystemFitZoom` 优雅回落，绝不把第二段挤出视口。
  2. 在 `src/components/JianpuScoreViewer.vue` 中升级 `scaleStyle`：
     - 桌面宽屏（`>= 1280px` / `>= 1680px`）根据容器高度与小节数量自适应放大简谱字号与小节间距（同时保证常规视图下至少可见 2 行简谱），少小节曲目垂直居中于谱架舒适区。
  3. 视觉去卡片化：谱架外框改为细刻线 + 轻量通透谱纸底（`var(--surface-score-paper)`），去掉厚重 `shadow-card` 与大圆角套娃。

### 任务 2：自适应曲目音域键盘（告别牙签键 + 保留一键切 88 键）
- **涉及文件**：
  - `src/engine/score/piano-geometry.ts`（或新增纯 TS 工具函数计算曲目/手位音域窗口）
  - `src/components/PianoKeyboard.vue`
  - `src/views/PracticeView.vue`
- **现状问题**：桌面默认把 88 键硬塞到底部，单白键极窄、字母挤叠；现有 `37` 键写死 `C3–C6 (48..84)`，无法随曲目音域自适应。
- **改造要求**：
  1. 在纯 TS 层新增 `computeAdaptiveKeyRange(scoreNotes, expectedNextNotes, minKeys = 37, maxKeys = 49)`：
     - 仅在 **五线谱 / 简谱** 模式下启用自适应聚焦音域；**瀑布流模式**仍强制锁定 `88` 键全景以与下落音符轨 1:1 严格对齐。
     - 根据当前曲目实际最低音与最高音（向下取整到 `C`，向上取整到 `C` 或 `B`），自动选取最舒适的连续音域窗口（范围控制在 **37–49 键**，例如《小星星》聚焦 `C2–C5` 或 `C3–C6` 并覆盖全曲最低/最高音）；若曲目跨度超过 49 键，则围绕 `expectedNextNotes` 所在八度平滑滑动窗口，确保当前待弹双手音符永远完整居中在视野内。
  2. 在 `PracticeView.vue`：
     - 桌面端五线谱/简谱模式下默认采用 **`自适应音域`**（`adaptive`，替代过去写死 `88` 键），同时在键盘顶栏图例区提供一个清晰的一键切换胶囊：`自适应音域 | 88 键全景`（`data-testid="keyboard-range-toggle"`），用户切回 88 键后在本次会话中尊重用户选择。
     - 键盘容器在自适应模式下让白键**均分铺满 100% 键盘轨道宽度**（桌面端单白键宽约 38–56px，告别 21px 牙签键，字体清晰舒展）。
  3. 在 `PianoKeyboard.vue`：
     - 支持传入自适应起止 MIDI 范围（`adaptiveBounds?: { minMidi: number; maxMidi: number }`），切换范围时自动安全释放按住的虚拟琴键（防止悬空音）。

### 任务 3：电脑键盘全键位字母标注 + 左手独立移八度 + 键位可视化对照图
- **涉及文件**：
  - `src/engine/midi/keyboard-driver.ts`
  - `src/stores/device.ts`
  - `src/components/PianoKeyboard.vue`
  - `src/components/DeviceConnectModal.vue`
  - `src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`、`src/i18n/types.ts`
- **现状问题**：
  - `PianoKeyboard.vue` 默认 `showBlackKeyLabels = false`，导致《致爱丽丝》D#5 等黑键完全不显示电脑按键字母；
  - 《小星星》第 4 小节左手需弹 `G2`，`Z/X` 移八度会把左右手一起下移导致右手全错位，且超映射范围的待弹键上没有引导提示；
  - 顶部“电脑键盘映射”弹窗仅有一行纯文字摘要，遇到黑键仍需盲猜。
- **改造要求**：
  1. **全键位字母显示**：当处于电脑键盘试弹状态（未连真实 MIDI 琴或开启键盘驱动）时，`PianoKeyboard.vue` 在所有映射到当前电脑键位的 **白键与黑键** 上清晰显示按键字母（白键 `1–7` / `A–'`，黑键 `W E T Y U O P` 及低音黑键 `8 9 0`）。默认开启 `showBlackKeyLabels = true`（仅在无声测评模式隐藏待弹高亮，但已映射键帽参考字母仍清晰克制可见或按现有盲测规则处理——注意测评模式绝不泄漏下一音提示！）。
  2. **左手低音独立移八度**：
     - 在 `KeyboardPianoDriver`（`src/engine/midi/keyboard-driver.ts`）与 `useDeviceStore`（`src/stores/device.ts`）中，完整保留 `Z / X` 整体移八度兼容，同时新增 **`leftOctaveShift`**（范围 `-2..+1`，快捷键 **`[` 降左手八度 / `]` 升左手八度**，并在键盘顶栏图例区提供可点击的左手八度微调按钮），使数字行 `1–7 / 8–0` 对应低音区独立偏移（例如按一次 `[` 即可让 `5` 变成 `G2`，同时右手 `A–'` 仍稳稳留在 `C4–F5` 丝毫不受影响！）。
     - 同步更新 `getKeyboardKeyHint(midi, octaveShift, leftOctaveShift)`，准确反映白键与黑键的实时按键字母。
  3. **超映射范围待弹音直接引导**：
     - 在练习模式下，若某个 `expectedNextNotes` 音符（如 `G2`）目前没有被任何电脑按键覆盖，则在该高亮琴键的键帽底部显示紧凑引导标签：左手低音提示 `按 [`（或 `按 Z`），高音超界提示 `按 X`，让用户一眼就知道怎么弹。
  4. **可视化迷你键位对照图（`DeviceConnectModal.vue`）**：
     - 在“电脑键盘映射”面板内，用简洁纯 CSS/SVG 画出两排迷你钢琴键位对照图（左侧低音数字行 `1–7` + 黑键 `8 9 0` + `[ / ]` 独立移八度；右侧主旋律 `A S D F G H J K L ; '` + 黑键 `W E T Y U O P` + `Z / X` 整体移八度 + `Space` 延音），替代过去只有一行字的说明。

### 任务 4：工具条实际速度回显 + Toast 避让防遮挡 + 4 处已核实小 Bug 清理
- **涉及文件**：
  - `src/views/PracticeView.vue`
  - `src/components/ui/AppToast.vue`
  - `src/components/AssessmentModal.vue`
  - `src/components/JianpuScoreViewer.vue`
  - `src/components/ScoreViewer.vue`
  - `src/components/PianoKeyboard.vue`
  - `src/stores/session.ts`
- **具体修复**：
  1. **推荐速度（如 90%）工具条回显**：在 `PracticeView.vue` 的 `desktop-speed-presets` 区域，若当前实际速度比例（如从曲馆带入的 `90%`、或参数面板调出的 `50%` / `75%`）不在 `[70%, 85%, 100%]` 预设中，动态插入并高亮当前实际速度胶囊（`data-testid="desktop-speed-active-custom"`，例如显示 `90%`），彻底消除“速度隐身、三个按钮全灰”的问题。
  2. **Toast 不再遮挡核心操作栏**：修改 `src/components/ui/AppToast.vue`，将 `desktop-top-right` 的位置调整为 **右下角安全区（`bottom: 1.25rem; right: 1.5rem`）或顶部居中不与工具栏重叠处**（推荐 **右下角安全区 `desktop-bottom-right`**，完全避开顶栏语言按钮、练琴台右上角 `开始练习 / 模拟演示 / 专注全屏` 按钮以及谱面核心阅读区）。
  3. **练习完成态清理所有残留高亮**：
     - 当 `sessionStore.practiceCompleted` 变为 `true` 时，确保 `expectedNextNotes` 返回空数组（或渲染层在 `practiceCompleted` 时不再渲染待弹橙框），彻底消除 `JianpuScoreViewer.vue` 最后一小节残留橙色高亮框与 `PianoKeyboard.vue` 残留绿键/提示高亮。
     - 检查弹完普通音符后 `PianoKeyboard.vue` 的 `recentFeedbackMap` 定时清理，确保抬指 400ms 后绿/红反馈稳定清除，不留下永久卡死的绿键。
  4. **测评报告文案零截断**：修复 `src/components/AssessmentModal.vue` 中薄弱小节特训卡片（约 L371）的说明文字，移除 `truncate` 改为 `leading-snug` 自然换行（必要时略微精简文案或放宽说明区宽度），确保 1440×900 与移动视口下 `自动锁定 A-B 循环 · 75% 慢速回炉` 等完整可读。

---

## 三、测试与验收硬门禁

1. **新增专项单元测试**：创建 `tests/v130-optical-stand-and-adaptive-keys.spec.ts`，必须覆盖：
   - `computeStaffZoom` 在 `1440×900` / `1920×1080` 及少小节曲目下缩放显著提升且仍保证 2 系统可见；
   - `computeAdaptiveKeyRange` 对短音域（如《小星星》）聚焦 37–49 键、对跨度大曲目围绕当前手位平滑滑动、瀑布流模式保持 88 键；
   - `KeyboardPianoDriver` 的左手独立八度偏移（`[` / `]`，`leftOctaveShift`）不影响右手 `A–'` 映射，且 `getKeyboardKeyHint` 完整返回白键与黑键字母（`W/E/T/Y/U/O/P`、`8/9/0`）；
   - `AppToast.vue` 桌面定位不再位于 `top: 4.25rem` 遮挡练琴控制台；
   - `AssessmentModal.vue` 薄弱段说明文案无 `truncate` 硬截断；
   - `PracticeView.vue` 对非预设推荐速度（如 `90%`）渲染高亮回显胶囊；练习完成态不残留待弹高亮。
2. **全量回归**：
   - `npm run test` 全量 Vitest 测试 100% 通过（包括既有 39 个测试套件 + 本棒新套件；如有旧测试硬断言 `desktop-top-right` 或默认 88 键，需核查确认是否属于本棒有意升级并同步更新断言，绝不弱化安全与合规测试）。
   - `npm run build` 零错误通过。
   - **合规与产物门禁**：
     - `dist/assets/*.woff` 数量为 `0`，`dist/fonts/*.woff` 数量为 `0`（仅允许 `.woff2`）；
     - `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` 三者 SHA-256 完全一致；
     - `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt` 版本号统一升至 `1.3.0`。
3. **版本文档**：同步更新 `docs/dev-history/README.md` 记录 `v1.3.0`（第 1 棒）。

---

## 四、给开发会话的启动指令

> ### 启动开发会话指令
> 请先阅读 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\AGENTS.md`，然后严格按照任务书 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\docs\dev-history\PROMPT_V130_OPTICAL_STAND_ADAPTIVE_KEYS_AND_FIXES.md` 完成 Orange Music `v1.3.0`（v1.3 第 1 棒）的全部开发、测试与构建验收。注意：当前本地工作树已保留大家认可的手写 Hero 字体与 `#FAF7F1` 方格纸，请完整保留它们，不要破坏；平板端继续保持网页版缩小策略；完成后请给出修改文件清单、测试结果、构建与合规门禁检查结果（无需自动 push，等我确认后再推）。

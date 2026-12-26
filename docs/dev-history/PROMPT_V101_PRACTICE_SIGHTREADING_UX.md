# Orange Music v1.0.1 开发任务书：练琴核心手感精修（节拍器默认关 + 曲谱直染绿红 + 强制双段前瞻看谱）

> **定位与背景**：本任务书面向真实弹琴视奏体验，解决用户实操中反馈的 3 项关键练琴交互痛点（第 4 项「5 难度各 +3 首公版名曲库翻倍扩充」将作为下一棒 `v1.0.2` 单独交付）：
> 1. **声光节拍器默认关闭**（避免一开练就哒哒吵耳，需要时手动开启）；
> 2. **删掉键盘区冗余的 `● 命中 / ● 错音` 图例提示**（**保留**谱纸右上角 `命中 0 / 错音 0` 数字计数徽章），并双管齐下修牢**五线谱 / 简谱 / 瀑布流音符实时变绿（命中）与变红（错音）**；
> 3. **看谱强制双段（≥2 行大谱表）同屏 + 前瞻滚动**（保证弹第一段时就能清楚预读第二段开头，绝不再只露出单段）。

---

## 0. 必须严守的不可破坏红线

1. **严禁删除谱纸右上角的 `命中 0 / 错音 0` 数字计数徽章**：用户明确要求保留谱眉右上角的数字计数徽章，仅删除 `PianoKeyboard.vue` 上方图例栏中的 `● 命中`、`● 错音` 色点标签（保留 `● 右手`、`● 左手`）。
2. **不回退 `v0.9.0 ~ v1.0.0` 全部既有成果**：
   - 保留录音多格式导出（MIDI / WAV / 视频）与 `.github/workflows/ci.yml`；
   - 保留测评绝对静音硬锁（`assessmentHardMute`）、测评纯视觉 4 拍倒数、自然横屏自动大谱架、手绘素描 Hero、手机极简顶栏、`dist/assets/*.woff = 0`、品牌词表 0 命中。
3. **版本同步**：将 `package.json`（`1.0.1`）、`src/config/app.ts`（`v1.0.1`）、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md` 同步更新至 `v1.0.1`。

---

## 1. 模块 A：声光节拍器默认关闭

- **涉及文件**：`src/stores/session.ts`
- **改造要求**：
  1. 将 `metronomeEnabled` 初始值从 `ref<boolean>(true)` 改为 **`ref<boolean>(false)`**；
  2. 确认进入练琴台（`PracticeView.vue`）点击「开始练习」时，默认不发出节拍器敲击声；
  3. 当用户在练琴工具栏或「练琴参数」面板手动打开「声光节拍器」开关时，立即正常启用声光节拍器并保持本次会话状态；
  4. 测评模式（`assessment`）仍严格保持纯视觉无声 4 拍倒数（`audioEnabled: false`），不受默认关闭影响。

---

## 2. 模块 B：删键盘区「命中/错音」图例 + 彻底修牢曲谱音符实时变绿 / 变红

### B1. 精简 `PianoKeyboard.vue` 图例行（保留谱眉计数徽章）
- **涉及文件**：`src/components/PianoKeyboard.vue`
- **改造要求**：
  1. 删除键盘区上方图例栏中的 `● 命中` 与 `● 错音` 两个色点提示（原约 397–404 行）；
  2. 练习模式仅保留清爽的 `● 右手` 与 `● 左手`；测评模式保留盲测提示文字；
  3. **不动** `ScoreViewer.vue`、`JianpuScoreViewer.vue`、`WaterfallScoreViewer.vue` 谱眉右上角的 `命中 0 / 错音 0` 数字计数徽章。

### B2. 修复 `ScoreFollower` 跳步时用灰覆盖红的 Bug
- **涉及文件**：`src/engine/score/score-follower.ts`
- **现状根因**：在 `commitLookaheadRecovery()`（约第 346 行）和 `markRemainingAsMissed()`（约第 646 行）中，写的是 `if (prevJudgment !== 'correct') this.setNoteJudgment(note.id, 'missed')`，导致用户弹错后已经被标为 `'wrong'`（红色）的音符，一旦向前跳步或推进就被灰色 `'missed'` 覆盖擦除！
- **改造要求**：
  1. 将上述两处保护条件修改为 **`if (prevJudgment !== 'correct' && prevJudgment !== 'wrong')`**，确保已经弹错标红的音符在后续推进后**永久保持红色错音状态**（测评或定速推进时一目了然）；
  2. 在练习等待模式（`wait`）下保持自然手感：弹错当前待弹音符时立刻将其标为 `'wrong'`（曲谱瞬间变红），用户随后纠正弹对时覆盖为 `'correct'`（曲谱立刻变绿）；
  3. 仅在测评远距重对齐撤回「试探性错音」分支保留将 `tentativeJudgmentNoteId` 恢复为 `'pending'` 的回滚逻辑（不破坏 `v0.9.0` F-01 重对齐测试）。

### B3. 强化五线谱 SVG 实时着绿 / 着红（双保险直涂 DOM）
- **涉及文件**：`src/components/ScoreViewer.vue`、`src/components/JianpuScoreViewer.vue`、`src/components/WaterfallScoreViewer.vue`
- **现状根因**：`ScoreViewer.vue` 当前仅调用 `gNote.setColor(colorHex, ...)`，在 OSMD 3.0 某些已渲染 SVG 节点（特别是和弦音、连音、变音记号、符干）上不会同步更新实时 DOM 填充色，导致用户视觉上感觉曲谱没稳定变绿/变红。
- **改造要求**：
  1. 封装独立的 SVG 音符着色辅助函数 `paintGraphicalNoteSvg(gNote, colorHex)`（纯 DOM 安全防御，兼容 jsdom 与真实浏览器）：
     - 先调用 `gNote.setColor(colorHex, { applyToNoteheads: true, applyToStem: true, applyToBeams: false, applyToFlag: true, applyToModifiers: true })`；
     - 再通过 OSMD `VexFlowGraphicalNote` 的 live SVG 获取接口（`getNoteheadSVGs?.()`、`getStemSVG?.()`、`getFlagSVG?.()`、`getModifierSVGs?.()`，若个别不存在则优雅回退检查 `getSVGGElement?.()` 内当前音符对应的 `.vf-notehead`）：对每个匹配到的 SVG 元素及其子 `<path>` / `<ellipse>` / `<rect>` 直接写入 `fill` 与 `stroke`（注意：**只涂当前音符自身符头与修饰，绝不误染同一和弦里其他尚未弹奏的音符符头**！若多音共用同一根符干，仅当该音符不是多音混合或采用独立符头优先策略时处理符干）；
  2. 调优五线谱着色对比度：
     - `pending`: `#1C1917`（深墨黑）
     - `correct`: `#15803D`（高辨识度翠绿，浅色/暗室护眼古纸谱面上均清晰醒目）
     - `wrong`: `#DC2626`（鲜明正红，一眼定位弹错的音符）
     - `missed`: `#94A3B8`（柔和中性灰，与黑墨和红绿清晰区分）
  3. 同步核查 `JianpuScoreViewer.vue` 与 `WaterfallScoreViewer.vue`：确保命中立刻变绿、错音立刻变红，且 `reset()` / 跳小节后全部准确还原为默认墨色。

---

## 3. 模块 C：看谱强制「至少完整露出两段（两行大谱表）」+ 弹上段预读下段

- **涉及文件**：`src/engine/score/score-window.ts`、`src/components/ScoreViewer.vue`、`src/components/JianpuScoreViewer.vue`
- **现状根因**：
  1. `ScoreViewer.vue` 常规模式 `MinimumDistanceBetweenSystems = 5.0` 偏宽，叠加桌面放大后的 `zoom (1.18–1.38)`，单段大谱表高度达 250–290px，普通笔记本/桌面视口高度仅 360–460px，导致屏幕上只能完整显示 1 段（图三），弹到段尾完全看不到第二段开头；
  2. `performScrollCursorIntoComfortableBand()` 此前把活跃光标推向视口 `28%` 偏中位置，且未以“当前段置顶 + 下一段完整露出”为策略，加剧了看不到第二段的问题；
  3. `fitRegularVerticalAntiClip()` 此前跳过了分窗长曲（`if (renderWindow.value.windowed) return;`），导致超过 40 小节的曲目完全不做双段高度适配！
- **改造要求**：
  1. **收紧多余段间留白（零损失清晰度）**：
     - 在 `ScoreViewer.vue` 常规多行模式下，将 `osmd.EngravingRules.MinimumDistanceBetweenSystems` 从 `5.0` 调优至 **`3.2`**，`PageTopMargin` 调至 **`0.6`**，`PageBottomMargin` 调至 **`0.9`**，让两段大谱表紧凑优雅排布。
  2. **实现纯函数 + 实测双段硬保障缩放（`computeTwoSystemFitZoom` + `fitMinimumTwoSystemsVisible`）**：
     - 在 `src/engine/score/score-window.ts` 新增纯函数 `computeTwoSystemFitZoom(params: { currentZoom: number; twoSystemsHeightPx: number; containerHeightPx: number; isMobile: boolean }): number`，便于单元测试验证：
       - 当 `twoSystemsHeightPx > containerHeightPx - 16` 时，按 `(containerHeightPx - 16) / twoSystemsHeightPx * 0.96` 温和缩小缩放比；
       - 下限保护：桌面端不低于 `0.60`，移动端不低于 `0.50`（确保五线谱音符依然清晰不糊）。
     - 在 `ScoreViewer.vue` 中用 `fitMinimumTwoSystemsVisible(initialZoom)` 取代或升级原有 `fitRegularVerticalAntiClip()`，且**同时覆盖短曲（≤40 小节）与分窗长曲（>40 小节）**（仅大谱架单行模式 `isExpanded` 保持原单行横向适配）：
       - 渲染后检查 OSMD 实际生成的段数 `systemCount`（从 `osmd.GraphicSheet?.MusicPages` 汇总 `MusicSystems`，并测量相邻段实际像素跨度，兜底用 `svgHeight / systemCount * 2`）；
       - 若 `systemCount >= 2` 且前两段高度超出容器可用高度，调用 `computeTwoSystemFitZoom()` 执行**最多 1 次重绘**，**硬保障当前视口内同时完整容纳至少两段完整大谱表**；
       - 若 `systemCount === 1`（极短单段曲，如 8 小节小星星），保留原有防裁切与垂直居中（仅当 `svgHeight < containerHeight` 时居中，一旦多段超出容器高度自动顶部起排，绝不被 `my-auto` 挤偏）。
  3. **升级“弹上段、预读下段”前瞻滚动策略**：
     - 在 `ScoreViewer.vue` 的 `performScrollCursorIntoComfortableBand()` 常规多行模式中：
       - 计算光标所在当前大谱表段的相对位置与估计段高 `estSystemHeight`；
       - 锚定策略：让**当前正在演奏的段稳稳停在容器顶部安全区（`top ≈ 10px–16px`）**；
       - 当光标位于顶部这一段内时保持视口静止不动，下半屏完整呈现**下一段（第二段）的全部小节开头与和声走势**；
       - 一旦光标换段（进入下方第二段，即 `relTop > containerRect.height * 0.44` 或向上回跳 `relTop < 4`），立刻丝滑滚动将新活跃段推到顶边 `~12px` 处，紧跟着的**第三段**立刻完整进入下半屏等待预读！
  4. **双手简谱双行同屏与顶部前瞻对齐（`JianpuScoreViewer.vue`）**：
     - 常规多行模式下，收紧行间距（`gap-y-3 lg:gap-y-4`）并按容器高度检查确保能同时容纳 ≥2 行简谱；
     - 活跃步进自动滚动时，将当前简谱行锚定在容器顶部安全带（`top ≈ 14px`），确保下方下一行简谱清晰可见可预读。

---

## 4. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **构建与全量单测**：
   - `npm run build` 零错误通过，`dist/assets/*.woff = 0`，根目录保持整洁；
   - `npm run test` 全绿；新增 `tests/v101-practice-sightreading-ux.spec.ts` 覆盖：
     - `sessionStore.metronomeEnabled` 默认值为 `false`，调用 `setMetronomeEnabled(true)` 后正常开启；
     - `ScoreFollower` 弹错标 `'wrong'` 后，经 `commitLookaheadRecovery` 跳步或 `markRemainingAsMissed` 推进时，该音符**保持 `'wrong'` 不被 `'missed'` 覆盖**；练习等待模式纠错弹对后正确覆盖为 `'correct'`；
     - `computeTwoSystemFitZoom()` 在双段高度超容器高度时精准算出收敛缩放比，在容得下时不缩水，且遵守安全下限；
     - `PianoKeyboard.vue` 组件渲染检查：练习模式含 `右手 / 左手` 图例、**不含** `● 命中 / ● 错音` 冗余图例；同时验证 `ScoreViewer.vue` 谱眉右上角仍保留 `命中 / 错音` 数字计数徽章。
2. **真实浏览器实测（`npm run preview`）**：
   - **桌面 1440×900 & 1920×1080（`/practice` 打开巴赫《C大调前奏曲 BWV 846》与《致爱丽丝》）**：
     - 确认进入练琴默认**节拍器处于关闭状态**（不发敲击声），点开可发声；
     - 确认键盘上方仅剩 `● 右手 / ● 左手`，谱纸右上角仍保留 `命中 0 / 错音 0` 徽章；
     - 用电脑键盘弹对音符 → 实测五线谱 SVG 符头真实变为 `#15803D`（绿）；故意弹错音符 → 实测五线谱 SVG 符头真实变为 `#DC2626`（红），跳步后仍保留红色；
     - 实测五线谱与简谱可视区内**同时完整露出至少两段（两行大谱表）**，弹完第一段切进第二段时，第二段自动平稳滚至上半屏、第三段完整露出在下半屏。
   - **手机 390×844（`/practice` 竖屏）**：
     - 验证同样无键盘冗余命中/错音图例、音符变绿变红准确、可视区尽量展现两段且无溢出。

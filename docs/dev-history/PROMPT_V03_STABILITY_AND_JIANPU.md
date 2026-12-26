# Orange Music v0.3 专项三任务书：长谱防死锁与性能优化 + 全年龄去标签 + 五线谱/双手简谱切换

> **会话背景与严格边界**：本任务书由规划会话产出，请在独立的开发会话中直接执行。  
> **执行前务必先完整阅读项目根目录的 `AGENTS.md`**，严守所有红线（测评模式严格无声零漏声、无提前键位提示、非响应式保护、无珠江/商业残留、100% 本地同源资源）。  
> **本专项聚焦 4 件实测暴露出的核心刚需**：① 根治大谱架「琴键动但乐谱卡死」与 201 小节长谱卡顿；② 全面去除「成人」年龄限制文案改为全年龄通用「阶梯闯关」；③ 保留全部 6 种音色并在练琴页增加防鼓组出戏保护；④ 新增专业级「五线谱 ↔ 双手简谱」实时切换。**不做整站视觉重设计，暂不做瀑布流。**

---

## 一、实测问题根因定位（已只读核实源码）

在实机打开 201 小节的《月光奏鸣曲 第三乐章（`builtin-moonlight-3.mxl`，解压后原始 XML 达 2.22 MB）》并开启大谱架「模拟演示」时，暴露出两个严重体验问题：

1. **琴键狂闪红灯往下弹，但乐谱光标死锁在第 1 小节第 2 拍（出现 `命中 6 | 错音 469`）**：
   - `ScoreFollower.handleNoteEvent()`（[score-follower.ts](./src/engine/score/score-follower.ts#L292)）仅在 `mode === 'assessment'` 开启了前瞻跳步容错，练习 `'wait'` 模式没有任何容错恢复机制；
   - 一旦「模拟演示」使用了带错音档位（`flawed`）或在 164 BPM 高速十六分音符（91ms/音）下因主线程卡顿导致任意单个音符漏接/乱序，`ScoreFollower` 就会**永久死锁在当前步进**，把演示后续弹出的几百个音全标成红错音，琴键在动但乐谱一动不动。
2. **超长乐谱（如 201 小节）明显卡顿的 4 个代码元凶**：
   - **元凶 A**：[ScoreViewer.vue](./src/components/ScoreViewer.vue#L520-L635) 在分窗模式（`M1-24`）下依然把完整的 **2.22 MB** XML 喂给 `osmd.load()` 解析全部 201 小节，且 `fitSingleLineVerticalScale()` 往往马上再触发一次全量 `osmd.render()`；
   - **元凶 B**：每次按键，`ScoreFollower.getSnapshot()` 都会克隆全曲 3,500+ 音符的 `noteJudgments` 字典，触发 `ScoreViewer.vue` 的 `applyAllNoteColors()` 遍历全曲 3,500+ 音符，并伴随 `watch([correctCount, wrongCount])` 同步调用 `getBoundingClientRect()` 强制触发布局回流（164 BPM 下每秒 11 次！）；
   - **元凶 C**：[mock-ble-driver.ts](./src/engine/midi/mock-ble-driver.ts#L205-L266) 启动演示时先执行同步 `O(N²)` 同音前瞻循环（数百万次迭代），再一口气注册 **8,000–10,000 个并发 `window.setTimeout`** 定时器，直接拖垮事件循环并引发定时乱序！

---

## 二、详细开发规格（按 4 大模块执行）

### 模块 1：彻底根治「光标卡死」与「超长乐谱卡顿」（P0 性能与稳定性重构）

#### 1.1 修复演示同步与练习防死锁
1. **练习模式演示强制精准防乱序（[session.ts](./src/stores/session.ts) & [mock-ble-driver.ts](./src/engine/midi/mock-ble-driver.ts)）**：
   - 在 `sessionStore.startSession({ withMockAutoPlay: true })` 且处于 `practice` 模式时，向 `deviceStore.startMockPlayback` 显式传入 `profileOverride: 'accurate'`（仅测评模式允许使用用户选的 `accurate / slow / flawed` 测试档来验评分，练习模式的「模拟演示」本质是标准范奏，绝不能被旧残留的 `flawed` 档卡死！）；
   - 在 `MockBlePianoDriver` 中，确保 `accurate` 模式下相邻步进的时间严格单调递增（若 `step[i+1].stepOnMs <= step[i].stepOnMs + 8`，按顺序顺延保证绝不跨步颠倒），同一步进内的和弦音统一在同一次 tick 回调里按 `step` 完整发射，杜绝 `setTimeout` 抢跑拆散同一和弦！
2. **练习 `'wait'` 模式防永久死锁纠偏（[score-follower.ts](./src/engine/score/score-follower.ts)）**：
   - 保持练习模式默认「弹对推进、错音不乱跳」的核心教学体验不变；
   - 新增安全保护：
     - 对 `event.source === 'mock-ble'`（演示流）或连续两击命中后续 `currentStepIdx + 1..2` 步进时，自动将卡住的漏音步进标灰 `missed` 并推进对齐光标（避免任何偶发丢键导致整首曲子永久卡死在原地刷几百个红错音）。
   - 同时保留测评模式原有 lookahead 与 5 维评分行为 100% 不变。

#### 1.2 `MockBlePianoDriver` 升级为单心跳前瞻调度器（消灭 8,000 个定时器与 `O(N²)`）
- 重构 [mock-ble-driver.ts](./src/engine/midi/mock-ble-driver.ts)：
  1. **同音前瞻从 `O(N²)` 改为 `O(N)`**：从最后一个步进倒序遍历，用 `Map<number, number>`（`midi -> nextOnMs`）单趟 O(N) 算出每个音的 `nextSameMidiOnMs`，201 小节计算耗时 < 2ms！
  2. **事件流按时间排序 + 单心跳前瞻调度**：
     - 将所有 `noteOn`、`noteOff`、`cc64` 事件合入有序事件数组（按 `delayMs` 升序，同时间戳内 `noteOff` 在前、`cc` 居中、`noteOn` 在后）；
     - 用**单一 25ms 周期调度器（`window.setInterval` 或 `requestAnimationFrame` + 120ms 前瞻窗口）**按 `performance.now() - playbackOriginMs` 推进游标，只为即将落入未来 `120ms` 窗口的事件分发或就地触发——同时活跃定时器从 **8,000+ 个骤降到 ≤ 1–10 个**，`stop()` 瞬间彻底清零，201 小节高速曲启动零掉帧！

#### 1.3 MusicXML 视窗切片器（2.22 MB → ~120 KB，OSMD 提速 15 倍）
- 新建纯 TS 工具模块 `src/engine/score/musicxml-window-slicer.ts`（零 Vue/OSMD 依赖，100% 可单测）：
  - 导出函数 `sliceMusicXmlToMeasureRange(musicXml: string, fromMeasure: number, toMeasure: number): string`：
    - 基于 `DOMParser` / `XMLSerializer`（或稳健的节点克隆），保留 `<score-partwise>` 根、`<work>`、`<identification>`、`<part-list>` 与 `<defaults>`，对每个 `<part>` **仅保留 1-based 序号落在 `[fromMeasure, toMeasure]` 范围内的 `<measure>`**；
    - **关键声学与谱面正确性**：扫描第 `1 .. fromMeasure - 1` 小节中最后生效的 `<divisions>`、`<key>`、`<time>`、`<staves>`、`<clef>`（支持多谱表 `clef number="1"` 与 `clef number="2"`），将其完整注入切片后第 1 个 `<measure>`（即原第 `fromMeasure` 小节）的 `<attributes>` 中，避免第 2 窗（如 `M23-46`）丢失调号（如升c小调四升号）、拍号或高低音谱号！
- 接入 [ScoreViewer.vue](./src/components/ScoreViewer.vue)：
  - 当 `renderWindow.value.windowed === true`（大谱架分窗态）时，送入 `osmd.load(...)` 的是切片后的小 XML（仅 ~24 小节，体积缩小 15–20 倍），同时 `drawFromMeasureNumber: 1, drawUpToMeasureNumber: Number.MAX_SAFE_INTEGER`（因为已经精准切好了！），并给 OSMD 游标时间加上全局拍偏移 `windowBeatOffset = score.measures[fromMeasure - 1]?.startBeat ?? 0`；
  - **严格对齐验证**：在 `buildNoteAndCursorIndex()` 中，每个 OSMD 游标时间戳的全局拍位为 `globalBeat = windowBeatOffset + osmd.cursor.Iterator.currentTimeStamp.RealValue * 4`，保证第 1 窗（`M1-24`）、第 2 窗（`M23-46`）……第 9 窗的音符匹配、红绿上色、光标位置全部严丝合缝！
  - 优化 `fitSingleLineVerticalScale()`：计算初始缩放更贴合容器高度，仅当渲染出的 SVG 高度超过可用高度 **8% 以上** 时才二次微调重绘，杜绝平时无意义的双次 `osmd.render()`！

#### 1.4 增量音符上色（`O(N)` → `O(1)`）与单帧合批滚动
- 升级 [score-follower.ts](./src/engine/score/score-follower.ts) 与 [session.ts](./src/stores/session.ts)：
  - 每次 `handleNoteEvent` / `advanceToBeat` 记录本次增量变色的音符列表 `dirtyJudgments: Array<{ noteId: string; judgment: NoteJudgment }>` 以及单调递增版本号 `judgmentVersion: number`；
  - `ScoreFollower` 不再在每弹一个音时都全量 `Object.fromEntries(3500 keys)` 拷贝整张表，可维护受控的 `noteJudgments` 引用（或仅在 `reset` / 初始化 / 读取全量时构建），把增量变更通过轻量 `latestDirtyJudgments` + `judgmentVersion` 传给谱面组件；
- 升级 [ScoreViewer.vue](./src/components/ScoreViewer.vue)：
  - 常规弹奏期间只对 `latestDirtyJudgments` 里的 **1–3 个音符**调用 `gNote.setColor(...)`（`O(1)` 耗时 < 0.2ms！），仅在切曲/翻窗/切 A-B 循环时执行一次全量刷新；
  - 删除 `watch([correctCount, wrongCount])` 中每次按键强制同步调用 `getBoundingClientRect()` 的逻辑；将 `scrollCursorIntoComfortableBand()` 放入 **`requestAnimationFrame` + 最小间隔 110ms 节流** 中，彻底消除 164 BPM 高速跑动时的强制布局重排抖动。

---

### 模块 2：全年龄定位去标签（彻底清除「成人」限制性称谓）

Orange Music 面向**儿童、青少年、成人及全年龄段钢琴学习者**，统一清理所有面向终端用户的「成人 / Adult」标签：
- [src/i18n/zh-CN.ts](./src/i18n/zh-CN.ts)：
  - `tabCurriculum`: `'成人阶梯闯关'` → `'阶梯闯关'`
  - `pickScoreSubtitle`: `'选择内置古典曲目、成人阶梯关卡或自导入乐谱'` → `'选择内置古典曲目、阶梯闯关或自导入乐谱'`
  - `nicknameDefault`: `'成人学琴练习者'` → `'钢琴练习者'`
- [src/i18n/en-US.ts](./src/i18n/en-US.ts)：
  - `tabCurriculum`: `'Adult Stages'` → `'Graded Stages'`
  - `pickScoreSubtitle`: `'Built-in classics, adult curriculum, or imported XML scores'` → `'Built-in classics, graded curriculum, or imported XML scores'`
  - `nicknameDefault`: `'Adult Pianist'` → `'Piano Learner'`
- [src/data/curriculum.ts](./src/data/curriculum.ts)：
  - `Lv.7 成人流行柱式和弦律动（I-vi-IV-V）` → `Lv.7 流行柱式和弦律动（I-vi-IV-V）`
  - `掌握成人弹唱与现代钢琴最常用的柱式和弦重心控制` → `掌握流行弹唱与现代钢琴最常用的柱式和弦重心控制`
  - 导出 `GRADED_CURRICULUM` 并保留 `export const ADULT_CURRICULUM = GRADED_CURRICULUM;` 兼容既有引用与单测。
- [src/storage/repository.ts](./src/storage/repository.ts)：
  - `DEFAULT_USER_SETTINGS.userName`: `'成人学琴练习者'` → `'钢琴练习者'`（严禁覆写用户已自定义保存的真实昵称）。
- [src/stores/library.ts](./src/stores/library.ts)：
  - `'Orange Music 成人阶梯课程'` → `'Orange Music 阶梯课程'`。
- 全局搜索 `src/` 内其它残留的用户可见 `"成人"` / `"Adult"` 文案并同步清理。

---

### 模块 3：保留全部 6 种音色 + 练琴页防鼓组出戏保护

- **完整保留「乐器台」全部 6 种乐器音色**（三角大钢琴、经典电钢琴、交响暖弦乐、爵士管风琴、温暖钢片琴、打击乐鼓组）及其双音色叠加、分离、双轨录音功能，不做删减。
- **练琴页音色智能守护（[PracticeView.vue](./src/views/PracticeView.vue)）**：
  - 当用户在乐器台当前选中的主音色是无固定音高的 `percussion`（打击乐鼓组）时，进入练琴页自动调用 `engineRuntime.instrument.setForceGrandPianoOnly(true)`，确保练琴和曲谱示范始终以真三角大钢琴发声（绝不会把贝多芬/肖邦弹成架子鼓！）；
  - 当用户切回乐器台或主音色为其他 5 种旋律音色时，自动恢复 `setForceGrandPianoOnly(false)`，不篡改用户在乐器台保存的预设；
  - 若触发了该自动守护，在练琴页顶部/音色标签处显示极简提示（如 `乐器台当前为鼓组 · 练琴已自动切为三角大钢琴`），不弹窗打扰。

---

### 模块 4：专业级「五线谱 ↔ 双手简谱」一键无缝切换

#### 4.1 纯 TS 双手简谱转换引擎 `src/engine/score/jianpu-converter.ts`
零 DOM/Vue 依赖，完整基于现有 `ParsedScore` 生成专业双手简谱数据（15 首内置名曲 + 9 关阶梯闯关 + 所有用户导入 `.musicxml`/`.mxl` 自动全覆盖！）：
- 支持两种调式切换 `JianpuKeyMode = 'fixed' | 'movable'`：
  - **`fixed`（固定调 `1=C`，默认）**：中央 C4 永远是 `1`，最直观对应钢琴白键/黑键，零基础上手最快；
  - **`movable`（首调，如 `1=G` / `1=Db` / `1=C#`）**：根据曲谱 `keySignatureFifths` 自动将当前调主音映射为 `1`，符合国内音乐课与声乐/简谱读谱习惯；
- **精准音高符号（`midiToJianpuNote`）**：
  - 返回 `{ degree: 1|2|3|4|5|6|7; accidental: '' | '#' | 'b'; octaveDots: number }`；
  - 升降号按调号智能选用（降号调 `fifths < 0` 优先用 `b`，升号调与 C 调优先用 `#`）；
  - `octaveDots`：`0` 表示中音区（固定调 C4–B4），`+1/+2` 表示高音点（数字上方圆点），`-1/-2` 表示低音点（数字下方圆点）。
- **精准时值符号（`durationBeatsToJianpuRhythm`）**：
  - `>= 3.75`（全音符）：`dashes: 3`（如 `5 - - -`）
  - `>= 2.75`（附点二分）：`dashes: 2`（如 `5 - -`）
  - `>= 1.75`（二分音符）：`dashes: 1`（如 `5 -`）
  - `>= 1.35`（附点四分）：`dotted: true, underlines: 0`（如 `5·`）
  - `>= 0.85`（四分音符）：`underlines: 0`
  - `>= 0.65`（附点八分）：`dotted: true, underlines: 1`
  - `>= 0.40`（八分音符）：`underlines: 1`（下方 1 条减时线）
  - `>= 0.20`（十六分音符）：`underlines: 2`（下方 2 条减时线）
  - `< 0.20`（三十二分音符）：`underlines: 3`（下方 3 条减时线）
- **双手小节数据结构（`buildJianpuScore(score: ParsedScore, keyMode: JianpuKeyMode)`）**：
  - 返回 `JianpuScoreData`：含 `keyLabel`（如 `1=C` / `1=G`）、`measures: JianpuMeasure[]`；
  - 每个 `JianpuMeasure` 包含 `measureNumber`、`columns: JianpuBeatColumn[]`，每一拍/步进列对齐展示：
    - `beatStart`、`stepIndex`
    - `rightNotes: JianpuRenderNote[]`（上行右手，和弦按高音在上、低音在下垂直叠排，带原 `noteId`）
    - `leftNotes: JianpuRenderNote[]`（下行左手，和弦同样垂直叠排，带原 `noteId`）
    - 若某一只手在该小节内整拍休止，清晰显示简洁的 `0` 或柔和空拍占位，左右手纵向严格对齐、小节线分明！

#### 4.2 高性能双手简谱组件 `src/components/JianpuScoreViewer.vue`
- **统一的纸感美学与交互体验**：
  - 完整复用与 `ScoreViewer.vue` 相同的温暖象牙谱纸风格（`--paper-bg`、`--paper-header`、`--paper-border`）、顶部谱眉栏（拍号、调号如 `1=C`、当前小节、命中/错音计数）、底部长曲迷你小节定位滑杆（`M12/201`）；
  - 支持竖屏多行折排与横屏大谱架单行连续横向滑谱（同样完整支持手指左右拖谱、惯性滑动、1.8 秒自动跟随恢复，以及 iPhone 竖屏锁 90° 旋转后的 `clientY` 轴向对齐！）；
  - 上行右手带柔和暖橙标识 `R`、下行左手带柔和深蓝标识 `L`；数字采用清晰等宽粗体 `tabular-nums`，高音点在数字正上方、减时线与低音点在数字正下方，层次清晰绝不重叠；
  - 当前步进列高亮温暖赤陶橙光标带，每个音符独立实时响应 `pending`（墨黑）/ `correct`（翠绿 `#15803D`）/ `wrong`（绯红 `#DC2626`）/ `missed`（雾灰 `#94A3B8`）判色，A-B 循环外的小节柔和变淡；
  - **超长曲 60fps 视窗渲染**：当曲目超过 32 小节时，在双手简谱组件中同样按当前小节做轻窗口/分页渲染（如显示当前窗口 ±20 小节，并提供与五线谱一致的 `视窗 M1-24` / 上下窗切换），哪怕 201 小节《月光第三乐章》切简谱也是瞬间秒开、60fps 零卡顿！

#### 4.3 极简无缝切换入口与持久化
- 状态管理（[ui.ts](./src/stores/ui.ts) 或 [library.ts](./src/stores/library.ts)）：
  - 新增 `scoreNotationMode: 'staff' | 'jianpu'`（默认 `'staff'`）与 `jianpuKeyMode: 'fixed' | 'movable'`（默认 `'fixed'`），持久化到 `localStorage`；
- 交互入口（[PracticeView.vue](./src/views/PracticeView.vue) + 谱眉栏）：
  - 在谱眉栏内嵌入极简 2 档胶囊开关：**`五线谱 | 简谱`**（手机竖屏、桌面端和横屏大谱架随时一键秒切，**不中断当前曲目与当前小节位置**！）；
  - 在「练琴参数」BottomSheet 中同步提供「乐谱样式：五线谱 / 双手简谱」，并在选中简谱时展示「简谱调式：固定调 (1=C) / 首调 (按曲调)」开关；
  - 测评模式下同样完全支持五线谱与双手简谱两种视图（且测评静音、无提前提示、5 维评分、薄弱小节特训等红线在简谱下 100% 等效生效）。
- 同步更新中英双语 i18n（`zh-CN.ts`、`en-US.ts`、`types.ts`）。

---

## 三、自动化测试与验收标准（全部必须通过）

### 1. 新增单元测试 `tests/v03-stability-and-jianpu.spec.ts`
至少覆盖以下 7 项核心断言：
1. **《月光第三乐章》201 小节演示防死锁回归**：加载真实的 `public/scores/builtin-moonlight-3.mxl`，用 `MockBlePianoDriver`（`accurate` 档）驱动 `ScoreFollower`（练习 `'wait'` 模式）连续跑完前 200+ 步（覆盖第 1 小节到第 15+ 小节），断言 **0 错音、0 死锁、光标持续前进到目标小节**！
2. **练习模式前瞻防卡死保护**：构造练习 `'wait'` 模式下人为跳过 1 步后连续弹对后 2 步的事件流，验证光标自动标灰漏音并恢复前进，不会永久死锁。
3. **MusicXML 视窗切片器正确性（`sliceMusicXmlToMeasureRange`）**：对真实 `builtin-moonlight-3.mxl`（201 小节，2.22 MB）切片 `[23, 46]`：
   - 切片后 XML 长度 < 原长度的 20%；
   - 切片后能被 `parseMusicXml` 正常解析出 24 个小节；
   - 保留原曲 `fifths = 4`（升c小调四升号）、`4/4` 拍与双谱表高低音谱号。
4. **单心跳演示调度器完整性**：验证 `MockBlePianoDriver` 的 `O(N)` 同音前瞻结果准确、事件按时间单调排列、`stop()` 后零残留定时器且踏板干净释放（`CC64 = 0`）。
5. **双手简谱转换器（`jianpu-converter.ts`）**：
   - 固定调下验证 `C4 -> 1 (0点)`、`C#4 -> #1 (0点)`、`C5 -> 1 (+1点)`、`C3 -> 1 (-1点)`、`F#3 -> #4 (-1点)`；
   - 首调下验证 G 大调（`fifths = 1`）`G4 -> 1`、`F#4 -> 7 (-1点)`；降D大调（`fifths = -5`）优先使用降号 `b`；
   - 验证二分音符（1 增时线）、附点四分、八分（1 减时线）、十六分（2 减时线）映射正确；
   - 验证用 `buildJianpuScore` 转换真实 `builtin-elise.mxl` 与 `builtin-moonlight-3.mxl` 均能产出正确小节数与非空左右手音符。
6. **全年龄去标签审计**：断言 `zh-CN.ts`、`en-US.ts`、`DEFAULT_USER_SETTINGS.userName` 与 `GRADED_CURRICULUM` 的用户可见标题/副标题中均不再包含 `"成人"` 或 `"Adult"`。
7. **测评模式静音硬锁 & 鼓组保护回归**：验证简谱视图切换、鼓组自动保护回钢琴与测评模式静音锁互不干扰。

### 2. 命令与浏览器实机验收
- [ ] `npm run test`（Vitest 全量单测全部绿色通过，含既有全部测试 + 新增 `v03-stability-and-jianpu.spec.ts`）。
- [ ] `npm run build`（TypeScript 类型检查与 Vite 生产构建 0 报错）。
- [ ] 真实浏览器端到端实测验证：
  - 打开 201 小节的 **《月光奏鸣曲 第三乐章》** → 展开大谱架 → 点「模拟演示」，确认**光标顺滑跟进、命中数持续增长、错音为 0、无明显卡顿掉帧，且跨入第 2 窗（M23-46）后调号和光标继续精准推进**；
  - 一键切换谱眉栏 **`五线谱 ↔ 简谱`**：确认双手简谱清晰排版（上行右手 `R`、下行左手 `L`、高低音点与减时线齐整、调号显示正确），且点「模拟演示」时简谱光标丝滑跟随、音符实时绿/红判色；切换「固定调 / 首调」即时刷新；
  - 核对曲库页与设置页默认文案已全部改为全年龄「阶梯闯关 / 钢琴练习者」，无任何“成人”限定词；
  - 在乐器台选中「打击乐鼓组」再切回练琴页，确认自动守护使用三角大钢琴发声且有温和提示，切回乐器台仍保留鼓组选项；
  - 切到测评模式分别在五线谱和简谱下确认严格静音零漏声、无提前键位提示。

---

## 四、交付汇报格式
完成后请简明汇报：
1. 光标卡死与 201 小节长谱性能修复前后的关键对比数据（XML 切片体积对比、调度器定时机制变化、月光第三乐章演示实测命中/错音结果）；
2. 双手简谱引擎与组件的落地说明；
3. 全年龄文案清理清单与鼓组保护行为确认；
4. `npm run test`、`npm run build` 及浏览器实机验收结果。

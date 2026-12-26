# 任务书：Orange Music v0.7.0 60fps Canvas 瀑布流、`.mid` Web Worker 导入与听音练耳彩蛋

> **一句话目标**：在不破坏现有首页、宽幅比例、方向 B 字体系统、移动端 4-Tab 原生壳与 90° 横屏大谱架的前提下，高质量补齐原定计划中技术含金量最高的两大核心能力外加一个轻巧彩蛋：
> 1. **60fps Canvas 瀑布流跟弹视图**（「五线谱 | 双手简谱 | 瀑布流」三选一无缝切换，与 37/88 键琴键像素级对齐，全模式互通）；
> 2. **`.mid` / `.midi` 文件导入（Web Worker 后台异步解析）**（支持 Type 0/1 标准 MIDI、自动分左右手、自动量化生成 MusicXML 打通三视图、离线入库）；
> 3. **彩蛋：听音练耳（`/ear-training` · 旋律模弹训练）**（复用 Yamaha C5 真钢采样 + 全硬件输入，收录于手机左侧抽屉实用工具 & 桌面首页底部工作室目录）。

---

## 一、严守红线与工程边界

1. **核心引擎纯 TS 解耦**：
   - 琴键坐标几何（`src/engine/score/piano-geometry.ts`）、标准 MIDI 二进制解析与 MusicXML 量化生成（`src/engine/score/midi-parser.ts` + `midi-parser.worker.ts`）、听音练耳题目生成与判定状态机（`src/engine/ear/ear-training.ts`）必须保留在 `src/engine/` 下，**零 Vue 依赖**，可独立单元测试。
2. **Vue & Canvas 性能红线**：
   - 瀑布流 `<canvas>` 的 `requestAnimationFrame` 循环、平滑插值 `visualBeat` 与绘制坐标表严禁放入 Vue 深层响应式对象；每帧按视口时间窗二分裁剪，只绘制可见音符条，确保 201 小节《月光第三乐章》稳跑 **60fps**；
   - `.mid` 解析优先在 Vite 原生 Web Worker 中执行（`new Worker(new URL('./midi-parser.worker.ts', import.meta.url), { type: 'module' })`），并保留单测/不支持 Worker 环境下的主线程无缝降级函数。
3. **测评模式盲测红线与零臃肿原则**：
   - 瀑布流在「测评模式」下严守**绝对静音锁（`masterGain = 0`）**与**下方屏幕琴键绝不提前高亮**规则；
   - 瀑布流视觉走**声学克制美学**（暖白象牙 / 黑檀暗底 + 右手赤陶暖橙 / 左手雾蓝 + 轻克制落键微光），**严禁堆砌网游风花哨粒子特效**；
   - 核心导航严格保持 4 入口（`曲馆 · 练琴 · 琴房 · 档案`）不变，不新增冗余 Tab；所有新增文案补齐中/英双语（`zh-CN.ts` + `en-US.ts`）。
4. **向后兼容**：`StoredCustomScore` 新增可选 `sourceFormat?: 'musicxml' | 'midi'` 字段即可，**不破坏用户已有 IndexedDB 数据**；所有既有单元测试（含 `v053`–`v060`）100% 保持通过。

---

## 二、模块 1：60fps Canvas 瀑布流跟弹视图（三选一无缝切换）

### 2.1 共享琴键精确坐标模型 `src/engine/score/piano-geometry.ts`
新建纯 TS 几何计算模块，确保瀑布流下落音符条与下方 `PianoKeyboard.vue` 白键/黑键实现 **1:1 像素对齐**：
- 导出 `computePianoKeySlots(rangeMode: '37' | '88')`：
  - `37` 键范围 `MIDI 48..84`（`22` 个白键），`88` 键范围 `MIDI 21..108`（`52` 个白键）；
  - 返回 `Map<number, { leftRatio: number; widthRatio: number; isBlack: boolean }>`，采用与 `PianoKeyboard.vue` 完全一致的白键均分与黑键偏移比例（`left = (whiteIndexBefore - 0.34) / totalWhites`，`width = 0.66 / totalWhites`）；
  - 同时导出 C 音八度分组参考线位置数组，供瀑布流绘制轻淡八度背景泳道。

### 2.2 扩展谱面三态模式（`src/stores/ui.ts`）
- 将 `ScoreNotationMode` 扩展为 `'staff' | 'jianpu' | 'waterfall'`（并持久化至 `localStorage`，兼容老缓存值）；
- 在 `PracticeView.vue` 参数抽屉、`ScoreDetailSheet.vue`、`CourseDetailSheet.vue` 以及三视图顶部谱眉栏中，统一展示清爽的 **「五线谱 | 简谱 | 瀑布流」三选一切换**（`Staff | Jianpu | Waterfall`）。

### 2.3 新建 `src/components/WaterfallScoreViewer.vue`
1. **顶部谱眉栏 + 底部小节进度条（与 `ScoreViewer` / `JianpuScoreViewer` 视觉同源）**：
   - 顶部谱眉展示：拍号、当前小节 `第 X / Y 小节`、A-B 循环标记、移调徽章（`移调 +2`）、2 秒空闲待弹胶囊（`待弹：C4 · E4`，仅练习模式）、**「五线谱 | 简谱 | 瀑布流」三态切换胶囊**、命中/错音计数；
   - 长曲（`>= 16` 小节）底部提供同款小节定位滑条（支持拖拽秒跳小节）。
2. **60fps 高清 `<canvas>` 渲染引擎**：
   - 通过 `ResizeObserver` + `window.devicePixelRatio`（上限 2）动态同步画布物理像素，避免 Retina/高分屏模糊；
   - **背景泳道与小节网格**：
     - 浅色主题：`#FAF6EE` 温润谱纸底 + 淡暖灰八度泳道分隔 + 小节水平细线与左侧 `M1 / M2...` 小节号；
     - 深色主题：`#11131A` 黑檀暗室底 + 极淡米白泳道线与小节号（与暗色工作室浑然一体）；
   - **平滑时间轴与视口裁剪**：
     - 显示视窗约 `lookaheadBeats = 6`~`8` 拍（随画布高度与 `zoom` 缩放动态微调），通过二分查找只遍历落在 `[visualBeat - 0.75, visualBeat + lookaheadBeats + 0.5]` 内的音符；
     - 非响应式 `visualBeat` 平滑逼近当前 `currentBeat`（等待模式与测评模式优雅平滑跟随不抖动；定速推进/模拟演示丝滑匀速下落；跳小节或重来时立即对齐不拖影）；
     - 底部保留一条清晰的落键判定线（Hit Line），当音符条底端抵达判定线时产生极克制的暖橙/翡翠绿柔光反馈（遵循 `prefers-reduced-motion`）。
   - **声学配色与状态判色**：
     - 未弹（`pending`）：右手赤陶暖橙渐变（`#EA580C → #C2410C`）、左手静谧雾蓝渐变（`#3B6B91 → #2B4E6B`），黑键音符略深半度并带精致 1px 高光描边区分立体感；
     - 弹对（`correct`）：翡翠绿（`#16A34A`）；弹错（`wrong`）：绯红（`#DC2626`）；漏弹（`missed`）：低饱和灰；
     - A-B 循环区间外音符降透明度至 `0.25`；
     - 若开启黑键标注或宽音符条足够宽（`width >= 20px`），可在圆角条底端轻印极细音名（如 `C4`）辅助识音。
   - **完美适配单双端**：
     - 绑定 `:range-mode="activeKeyboardRange"`（手机 37 键 / 桌面 88 键自动对齐下方琴键）；若存在超出 37 键范围的极低/极高音，在左右边缘柔和提示箭头微标；
     - 完整支持练习页的「隐藏虚拟键盘」（隐藏后画布自动撑满全高，并在底端保留极细虚拟键位参考条，依然一眼看清落点！）以及手机 90° 横屏大谱架。

### 2.4 接入 `PracticeView.vue`
- 在 `PracticeView.vue` 谱面承载区根据 `uiStore.scoreNotationMode` 条件渲染 `ScoreViewer` / `JianpuScoreViewer` / `WaterfallScoreViewer`；
- 透传 `score`、`currentBeat`、`currentMeasureNumber`、`noteJudgments`、`judgmentVersion`、`transposeSemitones`、`idleHintText`、`rangeMode`、`hideVirtualKeyboard`、`loopEnabled/Start/End`、`zoom`、`isExpanded` 等全部状态，确保切到瀑布流后**移调、2 秒提示、A-B 循环、分手、降速、模拟演示、无声盲测**全部无缝生效！

---

## 三、模块 2：`.mid` / `.midi` 文件导入（Web Worker 异步解析）

### 3.1 纯 TS 标准 MIDI 二进制解析器 `src/engine/score/midi-parser.ts`
零外部付费/重型依赖，手写健壮的 Standard MIDI File（SMF Type 0 & Type 1）纯 TS 解析器：
1. **解析能力**：
   - 解析 `MThd` 头部（格式 0/1、轨道数、`ticksPerQuarterNote`）与全部 `MTrk` 轨道；
   - 完整处理变长数（VLQ）、Running Status、Note On（`velocity > 0`）/ Note Off（含 `Note On velocity = 0`）、Meta 事件（Set Tempo `0x51`、Time Signature `0x58`、Key Signature `0x59`、Track Name `0x03`）与延音踏板 `CC64`；
   - 自动忽略打击乐第 10 通道（channel 9，除非全曲只有该通道），防止伴奏鼓点污染钢琴旋律；
   - 对极短毛刺音符（`< 20ms`）与超界音高做健壮清洗，所有音高钳制在 `[21, 108]`；
2. **智能左右手拆分**：
   - 若有效音符来自 **2 条及以上音轨**，按各轨平均音高排序自动分配高音轨为 `'right'`、低音轨为 `'left'`（若轨道名含 `left/lh/bass` 或 `right/rh/treble` 优先识别）；
   - 若为单轨 MIDI，按中央 C（`midi >= 60` 右手，`< 60` 左手）智能切分。
3. **产出完整 `ParsedScore` + 规范量化 MusicXML**：
   - 精确计算每小节元数据 `measures`、加权主速度 `targetBpm`、按拍排序的 `notes` 与同时发声步进 `steps`（同步支持和弦聚簇容差约 `0.04` 拍，避免演奏型人手 MIDI 把同一和弦拆成零碎单音步进导致跟谱难按！）；
   - 实现 `buildQuantizedMusicXmlFromParsed(meta, notes)`：将 MIDI 音符量化至十六分音符网格（`divisions = 4`），输出合法标准双谱表 MusicXML 字符串（含 `<key><fifths>`、`<time>`、`<staves>2</staves>`、高/低音谱号与每小节完备时值），让导入的 `.mid` 曲目不仅能在**瀑布流与简谱**流畅演奏，切到**五线谱（OSMD）**同样可正常渲染和跟谱！

### 3.2 Web Worker 后台异步封装 `src/engine/score/midi-parser.worker.ts` & `midi-import.ts`
- `midi-parser.worker.ts`：监听 `{ id, buffer, fileName }`，调用 `parseMidiArrayBuffer(buffer, { titleOverride })` 后将结果回传主线程；
- `src/engine/score/midi-import.ts`：导出 `parseMidiFileAsync(file: File): Promise<ParsedScore>`，优先通过 Vite 原生模块 Worker 后台解析（使用 Transferable `ArrayBuffer` 零拷贝传输、超时与错误清理），在无 Worker 环境（如 Vitest）自动回退同步解析。

### 3.3 接入曲馆与本地存储（`repository.ts` / `library.ts` / `LibraryView.vue` / `DesktopEditorialHome.vue`）
1. `StoredCustomScore` 新增可选字段 `sourceFormat?: 'musicxml' | 'midi'`；
2. `libraryStore` 新增统一导入方法 `importCustomScoreFile(file: File)`（保留 `importCustomMusicXmlFile` 兼容别名）：
   - 按扩展名自动分发：`.mid` / `.midi` 走 Web Worker 解析；`.musicxml` / `.xml` / `.mxl` 走原有解析；
   - 导入 `.mid` 后缓存 `ParsedScore` 并将量化后的 `musicXml` 与 `sourceFormat: 'midi'` 存入 IndexedDB（断网刷新后依然可打开）；
   - 在 `UnifiedScoreItem` 的 `tags` 与 `description` 中清晰标出 `MIDI`（或 `MusicXML`），自动生成专属程序化几何封面（`ScoreCoverArt`）。
3. 更新 `LibraryView.vue` 与 `DesktopEditorialHome.vue` 的文件选择 `<input accept=".musicxml,.xml,.mxl,.mid,.midi">` 及拖拽/导入提示文案（支持中英双语提示「支持 MusicXML / MXL / MIDI (.mid)」），导入解析中展示轻量 Toast / 加载状态。

---

## 四、模块 3：彩蛋 —— 听音练耳（`/ear-training` · 旋律模弹训练）

### 4.1 纯 TS 练耳引擎 `src/engine/ear/ear-training.ts`
新建纯 TS 状态与出题算法模块（零 Vue 依赖）：
1. 配置项：`keyRoot`（`0..11`，对应 `C..B`）、`scaleMode`（`'major' | 'minor'`）、`noteCount`（`3 | 4 | 5 | 6`）、`octaveSpan`（默认 `C4..C5`，可扩展 `C3..C6`）；
2. `generateEarChallenge(config)`：
   - 在当前大小调音阶内生成一段自然悦耳的旋律序列（避免全同音重复、控制相邻音程在合理听辨跨度内，首音倾向主音/属音/三音便于建立调性感）；
   - 返回目标 MIDI 序列、音名与首调简谱音级（`1..7`）供答对后展示。
3. `evaluateEarAttempt(targetMidis, currentIndex, playedMidi)`：返回 `'correct' | 'wrong' | 'completed'` 状态推进结果。

### 4.2 新建页面 `src/views/EarTrainingView.vue`
延续全站暖白象牙 / 黑檀暗室 + 方向 B 字体系统 + 宽幅桌面比例（`lg:w-[84%] xl:w-[78%] 2xl:w-[72%] lg:max-w-[1520px]`），双端原生舒适：
1. **顶部页眉与战绩条**：标题「听音练耳」（桌面 `lg:font-display`）、副标题「听一段真钢旋律，在琴键上依次复弹」、右侧紧凑统计胶囊（连对 `Streak` / 正确率 `%` / 已完成题数）；
2. **极简参数配置条**：调性选择（`C`–`B`）、大调 / 小调分段切换、每题音数（`3 / 4 / 5 / 6` 音），改动后自动出新题；
3. **中央旋律槽位舞台**：
   - 显示 `noteCount` 个大号优雅圆角音符槽位：未答显示 `?`（当前待弹槽位带暖橙描边激活态）；答对立刻变翡翠绿并展示音名（如 `E4`）与简谱音级（如 `3`）；按错柔和轻震+红色提示；整段全部弹对后庆祝微反馈并自动/一键进入下一题；
   - 中央操作按钮组：主按钮 **「播放旋律 / 再听一遍」**（调用 `engineRuntime.instrument` Yamaha C5 真钢按自然节拍依次演奏，发声时对应槽位轻亮节奏提示）、次按钮 **「提示当前音」**、**「下一题」**；
4. **底部全硬件交互键盘**：
   - 复用 `<PianoKeyboard :studio-mode="true" :show-black-key-labels="uiStore.showBlackKeyLabels" ...>`（手机 37 键 / 桌面 37 或 88 键自适应），同时订阅 `engineRuntime.inputBus.onNote`，支持**触屏点弹 + 电脑键盘映射 + 真实蓝牙/USB 电钢琴**直接作答！
   - 进入页面时确保音频解锁并解除测评静音锁，离开时停止残余播放定时器。

### 4.3 路由与极简双端入口（严守核心 4 入口不膨胀）
1. **`src/router/routes.ts` & `src/router/index.ts`**：
   - 注册 `/ear-training`（name: `'ear-training'`）；
   - `AppShell.vue` 桌面子路由顶栏对 `/ear-training` 不误高亮核心 4 项（参考 `/settings` 处理：`desktopActiveNavIndex` 返回 `-1`）；
2. **手机端入口（`src/components/layout/SideMenuDrawer.vue`）**：
   - 在「实用工具」区块新增「听音练耳」（`Ear` 图标，点击走翻页转场跳转 `/ear-training`），工具区调整为整洁均衡的 `grid-cols-2`（双轨录音 / 听音练耳 / 离线备份 / 硬件状态，4 格对称饱满！）；
3. **桌面端入口（`src/data/editorial-home.ts` & `DesktopEditorialHome.vue`）**：
   - 在 `EDITORIAL_DIRECTORY_LINKS` 中新增条目 `05 · 听音练耳 · 旋律模弹与相对音感训练`（指向 `/ear-training`；保留 `04` 开源合规展开抽屉逻辑不受影响）；
   - 可在首页底部快捷目录直接一键进入 `/ear-training`。

---

## 五、自动化单元测试与真实浏览器验收

### 5.1 新增单元测试 `tests/v070-waterfall-midi-ear.spec.ts`
编写并运行单测覆盖全部核心逻辑：
1. **琴键几何对齐测试（`piano-geometry.ts`）**：校验 37 键与 88 键的白键总数（22 / 52）、所有 MIDI 坐标落在 `[0, 1]`、黑键精确落在左右白键交界处；
2. **MIDI 二进制解析与量化 MusicXML 测试（`midi-parser.ts`）**：
   - 代码构造合法的 Type 1 多轨标准 MIDI 字节流（含 Set Tempo 120 BPM、Time Signature 4/4、Key Signature D 大调、右手旋律 + 左手伴奏 + 延音踏板 `CC64`）；
   - 验证 `parseMidiArrayBuffer` 准确提取 BPM、拍号、调号、左右手分配、和弦步进与踏板事件，且生成的 `musicXml` 能被现有 `parseMusicXml()` 无报错二次解析并被 `convertScoreToJianpu()` 与 `ScoreFollower` 正常消费；
3. **听音练耳引擎测试（`ear-training.ts`）**：验证大小调音阶合法性、序列长度精确匹配、不出现全同音、逐步判定与完成逻辑；
4. **UI 接入与红线测试**：
   - `ui.ts` 支持 `'waterfall'` 模式；
   - `PracticeView.vue` / `ScoreViewer.vue` / `JianpuScoreViewer.vue` / `WaterfallScoreViewer.vue` 实现三选一谱面切换，测评模式绝不泄漏琴键提示；
   - `LibraryView.vue` 支持 `.mid,.midi` 导入；
   - `SideMenuDrawer.vue` 与 `editorial-home.ts` 与 `routes.ts` 均接入 `/ear-training` 彩蛋入口；
5. 运行 `npm run test` 与 `npm run build` **100% 全绿通过**（确认 Web Worker 生产构建无报错）。

### 5.2 真实浏览器双端实测（桌面 `1440×900` 亮/暗 + 手机 `390×844`）
1. **瀑布流实测**：进入 `/practice`，打开《月光第一乐章》或《致爱丽丝》，切至「瀑布流」：
   - 核验下落音符条与下方 88 键（桌面）/ 37 键（手机）琴键精确对齐，无模糊重影；
   - 点击「模拟演示」验证 60fps 流畅下落与命中变绿；开启移调 `+2`、A-B 循环、隐藏虚拟键盘均正常；切至「测评模式」验证无声且下方琴键不提前提示；
2. **`.mid` 导入实测**：在曲馆导入一个测试 `.mid` 文件，验证后台解析不卡顿、曲馆生成带 `MIDI` 标识的封套卡片，点击进入后可在「瀑布流 / 双手简谱 / 五线谱」三视图间自由切换并流畅试听/跟弹；
3. **听音练耳彩蛋实测**：从桌面首页底部目录与手机左侧抽屉进入 `/ear-training`，点击「播放旋律」听 Yamaha C5 发声，按键复弹验证对错反馈、连对统计、切换大小调与音数均流畅无报错，且移动端 4-Tab 原有页面零回归。

# 任务书：Orange Music v0.6.0 练琴台 4 项实用微功能（移调 / 2 秒未弹提示 / 黑键标注 / 虚拟键盘显隐）

> **一句话目标**：在不改动首页、其他子页面、现有宽幅比例、方向 B 字体系统与移动端原有布局结构的前提下，为练琴台补齐原定计划中最实用、最轻量的 **4 项专业练琴微功能**：① 练习模式乐谱移调（`±12` 半音全链路同步）；② 练习模式 2 秒未弹柔和脉冲提示；③ 黑键音名标注开关；④ 虚拟键盘一键隐藏/展开（外接真钢琴扩大看谱视野）。

---

## 一、严守红线与明确不做清单

1. **明确不做**：**严禁加入“实时偏快/偏慢”动态微标**（用户已明确拒绝）。
2. **测评模式盲测与公平红线绝不可破**：
   - 切入测评模式（`assessment`）时：**移调强制锁回 `0`（原调）**、**2 秒未弹提示强制关闭**、**绝对静音锁（`masterGain = 0`）与隐藏琴键提示规则 100% 保持不动**；
   - 仅「黑键音名标注」和「隐藏虚拟键盘」属于纯键盘显示偏好，允许在测评模式下生效。
3. **架构解耦红线**：移调算法放进纯 TypeScript 引擎层 `src/engine/score/transpose.ts`（零 Vue 依赖），不篡改原始缓存中的 `ParsedScore`。
4. **双端 & 历史测试零回归**：严格保留 `< 1024px` 手机竖屏与 90° 横屏大谱架体验，保持 `tests/` 下所有既有单测 100% 全绿通过；所有新增界面文案必须同时补齐 `zh-CN.ts` 与 `en-US.ts` 双语词条。

---

## 二、功能 1：练习模式乐谱移调（Transpose `-12 ~ +12` 半音，五端全链路同步）

### 2.1 纯 TS 移调引擎 `src/engine/score/transpose.ts`
新建无 Vue 依赖的纯引擎模块，导出：
1. `clampTransposeSemitones(semitones: number): number`：取整并钳制在 `[-12, 12]`。
2. `transposeKeyFifths(keyFifths: number, semitones: number): number`：
   - 计算原调主音半音级 `((keyFifths * 7) % 12 + 12) % 12`，叠加 `semitones` 后映射到最简五度圈调号 `[-6, +6]`（例如 C 大调 `0` 移调 `+2` → D 大调 `+2`，移调 `-2` → Bb 大调 `-2`），确保简谱首调调号与升降记号科学准确。
3. `transposeParsedScore(score: ParsedScore, semitones: number): ParsedScore`：
   - 当 `semitones === 0` 时直接返回原引用（零额外分配）；
   - 当 `semitones !== 0` 时返回一个新 `ParsedScore`（不修改原对象）：
     - `keyFifths` 经 `transposeKeyFifths` 更新；
     - `notes` 与 `steps` 中每个音符的 `midi` 平移并钳制在 `[21, 108]`，`pitchName` 经 `midiToPitchName(newMidi)` 同步更新，**保留原 `note.id`** 保证判色映射与 OSMD 索引不断裂；
     - `musicXml`、`measures`、`tempoEvents`、`dynamics`、`pedalEvents` 等元数据保持完整引用。

### 2.2 Session 状态管理（`src/stores/session.ts`）
1. 将内部原始曲谱存为 `rawParsedScore = shallowRef<ParsedScore | null>(null)`，新增 `transposeSemitones = ref<number>(0)`；
2. 新增计算属性：
   - `effectiveTransposeSemitones = computed(() => (mode.value === 'assessment' ? 0 : transposeSemitones.value))`；
   - `parsedScore = computed<ParsedScore | null>(() => (rawParsedScore.value ? transposeParsedScore(rawParsedScore.value, effectiveTransposeSemitones.value) : null))`；
3. 新增动作 `setTransposeSemitones(semitones: number)`：
   - 仅在 `mode.value === 'practice'` 下生效，钳制至 `[-12, 12]`，若值变化则停止当前播放会话、保留当前选段状态并调用 `rebuildFollower()`（自动刷新待弹提示音、跟谱状态机与谱面）；
   - `loadScore()` 切换新曲目时将 `transposeSemitones` 重置为 `0`；
   - 切到测评模式 `setMode('assessment')` 时 `effectiveTransposeSemitones` 自动锁回 `0` 并重建 `ScoreFollower`（切回练习模式时自动恢复之前设好的移调值，体验顺滑）。
4. 由于 `ScoreFollower`、`JianpuScoreViewer`、`PianoKeyboard`、`playPracticeDemoNote`、`startMockPlayback` 均消费 `sessionStore.parsedScore`，一处切换即实现**简谱 + 琴键提示 + 跟谱判定 + 示范音 + 模拟演示**自动全链路同步！

### 2.3 五线谱 OSMD 原生移调同步（`src/components/ScoreViewer.vue`）
1. 新增 prop `transposeSemitones?: number`（默认 `0`）；
2. 从 `opensheetmusicdisplay` 引入 `TransposeCalculator`：在初始化 OSMD 实例后立即挂载 `osmd.TransposeCalculator = new TransposeCalculator()`；
3. 在 `loadAndRenderScore()` 中：
   - 将 `xmlKey` 纳入 `props.transposeSemitones`（或检测 `renderedTranspose !== props.transposeSemitones`）；
   - 每次 `osmd.load(xmlToLoad)` 之后、`osmd.render()` 之前，设置 `osmd.Sheet.Transpose = props.transposeSemitones` 并调用 `osmd.updateGraphic()`，再执行 `osmd.render()`（使五线谱调号、临时升降号与音符位置真实移调！）；
   - 在 `buildNoteAndCursorIndex()` 中匹配 `gNote` 与 `props.score.notes` 时，优先读取 OSMD 移调后的音高（如 `src.TransposedPitch?.getHalfTone()`，若不存在则用 `src.Pitch.getHalfTone() + props.transposeSemitones`），再 `+ 12` 并钳制 `[21, 108]`，保证移调后五线谱音符变绿/变红判色 **100% 精准对应**！
4. 在 `ScoreViewer.vue` 与 `JianpuScoreViewer.vue` 顶部谱眉栏中：当 `transposeSemitones !== 0` 时渲染一枚清晰的暖橙微标（中文 `移调 +2` / `移调 -3`，英文 `Trans +2` / `Trans -3`）。

### 2.4 练琴参数抽屉入口（`src/views/PracticeView.vue`）
- 在 `PracticeView.vue` 参数抽屉的 `sessionStore.mode === 'practice'` 区域内，增加「乐谱移调」卡片：
  - 左侧标题「乐谱移调（半音）」+ 副说明（例：`练习模式可用，测评自动恢复原调`）；
  - 右侧控件：`-1` 按钮、当前值显示（`原调` 或 `+2` / `-3`，点击非 0 时可一键复位原调，或旁附小巧 `原调` 复位键）、`+1` 按钮，保持现有桌面 `lg:` 舒适尺度与移动端紧凑尺度。

---

## 三、功能 2：2 秒未弹自动脉冲引导提示（仅练习模式）

### 3.1 持久化偏好（`src/stores/ui.ts`）
在 `useUiStore` 中新增并持久化至 `localStorage`（沿用或扩展现有 `orange_music_notation_prefs_v1` / 新增 `orange_music_practice_prefs_v1`）：
- `idleHintEnabled = ref<boolean>(true)` + `setIdleHintEnabled(v: boolean)`；
- `showBlackKeyLabels = ref<boolean>(false)` + `setShowBlackKeyLabels(v: boolean)`；
- `hideVirtualKeyboard = ref<boolean>(false)` + `setHideVirtualKeyboard(v: boolean)`。

### 3.2 2 秒空闲计时逻辑（`src/views/PracticeView.vue`）
- 定义响应式标志 `idlePromptActive = ref(false)` 与非响应式定时器 `idleTimer: number | null = null`；
- 触发条件（必须**全部满足**）：
  1. `sessionStore.mode === 'practice'`（测评模式绝对不触发！）；
  2. `uiStore.idleHintEnabled === true`；
  3. `sessionStore.isSessionActive && !sessionStore.isPaused && !sessionStore.practiceCompleted`；
  4. `!deviceStore.mockPlaying`（模拟演示自动弹奏期间不误触发）；
  5. `sessionStore.expectedNextNotes.length > 0`。
- 计时机制：
  - 满足触发条件且收到任意 `noteOn` 输入或步骤变化时，立刻置 `idlePromptActive.value = false` 并重新启动 **2000ms** 定时器；
  - 2000ms 内无新 `noteOn` 输入，置 `idlePromptActive.value = true`；
  - 一旦模式切至 `assessment`、暂停、结束、开启模拟演示、关闭开关或组件卸载，立刻清理定时器并置 `idlePromptActive.value = false`。

### 3.3 柔和双端视觉反馈（不打断、不刺眼）
1. **屏幕琴键呼吸脉冲（`PianoKeyboard.vue`）**：
   - 新增 prop `idlePromptActive?: boolean`（默认 `false`）；
   - 当 `mode === 'practice' && !studioMode && idlePromptActive` 时，为当前 `expectedHandMap` 命中的待弹白键与黑键叠加柔和呼吸高亮动画类（`key-idle-pulse`，暖橙/冷蓝柔和外光晕与轻微亮度呼吸，`1.4s ease-in-out infinite`，在 `@media (prefers-reduced-motion: reduce)` 下自动降级为静态高亮描边）；
2. **谱眉轻提示胶囊（`ScoreViewer.vue` & `JianpuScoreViewer.vue`）**：
   - 新增 prop `idleHintText?: string`（例如由 `PracticeView` 拼装去重后的待弹音名：`待弹：C4 · E4` / `Next: C4 · E4`，测评模式恒传空字符串）；
   - 当 `idleHintText` 非空时，在谱眉栏中以柔和暖橙胶囊淡入展示，按下任意键瞬间消失；
3. **参数抽屉开关**：在 `PracticeView.vue` 参数抽屉「键盘与显示」区块内提供「2 秒未弹提示」`ToggleSwitch` 开关（仅练习模式显示或注明测评模式不生效）。

---

## 四、功能 3：黑键音名标注开关（`showBlackKeyLabels`）

1. **`src/components/PianoKeyboard.vue`**：
   - 新增 prop `showBlackKeyLabels?: boolean`（默认 `false`）；
   - 为每个黑键生成简洁音名（`C#` / `D#` / `F#` / `G#` / `A#`，不带八度数字避免过宽）；
   - 当 `showBlackKeyLabels` 为 `true` 时，在黑键底部居中渲染清晰不溢出的白色半透明微标：
     - 37 键模式：`text-[9px] font-semibold tracking-tighter text-white/90 pb-1 leading-none`；
     - 88 键窄黑键模式：`text-[7px] xl:text-[8px] font-semibold tracking-tighter text-white/85 pb-1 leading-none overflow-hidden`（确保在 `1440px` 与 `1920px` 88 键下绝不撑破或重叠）；
     - 仅在有足够空间或 `showBlackKeyLabels` 开启时显示，`pointer-events-none select-none`。
2. **双向接线**：
   - `PracticeView.vue` 与 `InstrumentView.vue` 中的 `<PianoKeyboard>` 均绑定 `:show-black-key-labels="uiStore.showBlackKeyLabels"`；
   - 在 `PracticeView.vue` 参数抽屉「键盘与显示」中提供「黑键音名标注」`ToggleSwitch` 开关（持久化生效）。

---

## 五、功能 4：虚拟键盘一键隐藏 / 展开（外接真钢琴大视野模式）

1. **`src/components/PianoKeyboard.vue`**：
   - 新增可选 prop `collapsible?: boolean`（默认 `false`）与 emit `(e: 'hide'): void`；
   - 当 `collapsible` 为 `true` 时，在键盘顶栏图例右侧（`flex items-center gap-1.5`）渲染一枚干净紧凑的图标文字按钮（`EyeOff` + `隐藏键盘` / `Hide`），点击触发 `emit('hide')`（`InstrumentView.vue` 不传 `collapsible`，因此琴房试音键盘不显示隐藏按钮）。
2. **`src/views/PracticeView.vue`**：
   - `<PianoKeyboard>` 仅在 `v-if="!uiStore.hideVirtualKeyboard"` 时渲染，并传入 `:collapsible="true" @hide="uiStore.setHideVirtualKeyboard(true)"`；
   - 当 `uiStore.hideVirtualKeyboard === true` 时：
     - 上方 `ScoreViewer` / `JianpuScoreViewer`（本身为 `flex-1 min-h-0`）自动向下延展占满释放出的全部高度，多展示 1–2 行五线谱/简谱；
     - 底部渲染一条极薄、低存在感的恢复胶囊条（`h-8 lg:h-9 px-3.5 rounded-xl piano-card flex items-center justify-between`，左侧轻提示「已隐藏虚拟键盘（适合外接真钢琴）」，右侧暖橙按钮「展开键盘」），点击立即恢复显示；
     - 在 90° 手机横屏大谱架与桌面全屏大谱架下同样优雅生效，不产生多余滚动条；
   - 在参数抽屉「键盘与显示」中同步提供「隐藏虚拟键盘」`ToggleSwitch` 开关，并与 `uiStore.hideVirtualKeyboard` 双向联动。

---

## 六、国际化词条、单元测试与真实浏览器验收

### 6.1 双语词条补全
在 `src/i18n/types.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts` 中补全所有新增文案（移调标题/副说明/原调复位/谱眉移调标、2 秒未弹开关与待弹前缀、黑键音名标注开关、隐藏/展开虚拟键盘文案与提示），确保中/EN 切换零缺词、零硬编码中文。

### 6.2 新增单元测试 `tests/v060-practice-helpers.spec.ts`
编写并运行单测验证：
1. **移调引擎算法测试**：
   - `clampTransposeSemitones` 边界钳制（`-15 → -12`、`+18 → +12`）；
   - `transposeKeyFifths` 调号映射正确（C 大调 `+2 → +2(D)`、`+5 → -1(F)`、`-2 → -2(Bb)`）；
   - `transposeParsedScore` 保持原对象不可变、`semitones = 0` 零拷贝、非 0 时 `notes` 与 `steps` 同步平移、`midi` 钳制在 `[21, 108]`、`note.id` 保持不变；
   - 与 `convertScoreToJianpu` 联动：移调 `+2` 后固定调音符正确升高大二度、首调调号正确变为 `1 = D`；
   - 与 `ScoreFollower` 联动：移调 `+2` 后按移调后的新键判 `correct`，按原调旧键判 `wrong`。
2. **业务红线守护测试**：
   - `sessionStore` 在 `mode === 'assessment'` 下 `effectiveTransposeSemitones` 恒为 `0`（即使此前在练习模式调过 `+3`）；
   - `PracticeView.vue` / `PianoKeyboard.vue` / `ScoreViewer.vue` / `JianpuScoreViewer.vue` / `ui.ts` 包含移调（`TransposeCalculator`）、2 秒空闲计时（`2000`）、黑键标注（`showBlackKeyLabels`）与隐藏键盘（`hideVirtualKeyboard`）完整接入，且不存在实时快/慢微标。
3. 运行 `npm run test` 与 `npm run build` **100% 全绿通过**。

### 6.3 真实浏览器全链路验收（桌面 `1440×900` + 手机 `390×844`）
1. **移调实测**：进入 `/practice`（练习模式）打开参数抽屉调至 `+2`，核验五线谱音高与调号真实上移、谱眉显示 `移调 +2`、切简谱正常同步、屏幕高亮键与模拟演示同步升高 2 半音、按键盘对应新键判绿；再切到「测评模式」，确认自动恢复原调且无移调标；
2. **2 秒未弹提示实测**：练习模式点击「开始练习」不按键等待 2 秒，确认待弹琴键出现柔和呼吸脉冲且谱眉显示 `待弹：...`；按任意键后瞬间消失；切到测评模式等待 >2 秒确认**绝不触发**；
3. **黑键标注实测**：打开「黑键音名标注」开关，核验 37 键与 88 键黑键上 `C# / D# / F# / G# / A#` 清晰对齐、零溢出截断；
4. **虚拟键盘显隐实测**：点击「隐藏键盘」，核验五线谱/简谱纵向自动撑满多出视野，底部极薄恢复条正常可点回；在桌面与手机竖屏均无布局错位。

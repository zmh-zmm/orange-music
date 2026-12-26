# Orange Music v1.0.9 琴房加固第一棒任务书：核心音频/演奏/录音导出全链路止血 + 副音色滑条修复

> **定位与背景**：本任务书为针对无上下文独立审评（59/100）后**琴房（`/instrument`）深度加固的第一棒**，一次性清零全部 **6 项 P0 阻断/数据丢失/状态错乱缺陷** + 最影响真实弹琴与导出的核心 **P1 缺陷**，并顺手立刻修复用户实拍中发现的「副音色混音比例」进度条填充穿帮。（第二棒 `v1.0.10` 将专攻混响双 Convolver 无爆音切档、M1–M4 预设闭环、窄平板 768px 适配、A11y 与组件挂载单测补齐。）

---

## 0. 必须严守的不可破坏红线

1. **零外网依赖与向后兼容**：所有旧 IndexedDB 演奏档案（不含新可选字段 `voiceRole` / `gainScale` / `toneProfile`）必须 100% 无缝兼容回放与导出。
2. **保留既有端能力与合规红线**：
   - 不破坏手机 `<768px` / 平板 `768–1023px` / 桌面 `>=1024px` 四档比例与 `isCoarseTouchDevice` 触屏感知；
   - 不破坏练琴台无声盲测硬件级硬静音锁（`setAssessmentHardMute`）、56 复音智能抢占与防削波母带链；
   - 保持 `dist/assets/*.woff = 0`、三份合规文档与真实 GitHub 仓库链接不变。
3. **版本同步**：将 `package.json`（`1.0.9`）、`src/config/app.ts`（`v1.0.9`）、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md` 同步升至 `v1.0.9`。

---

## 1. 模块 1：跨页 `page-turn` 音频静音/鼓组竞态修复 + 全通道鼓组保护（治 P0-2、P1-7）

- **涉及文件**：`src/stores/session.ts`、`src/stores/instrument.ts`、`src/views/PracticeView.vue`、`src/views/EarTrainingView.vue`、`src/engine/audio/instrument-engine.ts`
- **改造要求**：
  1. **根治抽屉 `page-turn` 并发转场反手静音琴房（P0-2）**：
     - `src/stores/session.ts` 的 `syncAudioLock()`：当 `practiceViewMounted.value === false`（练琴台已卸载或正在离场）时，仅确保释放练琴测评硬静音（`setAssessmentHardMute(false)`）与关闭练琴节拍器音频，**严禁在卸载时执行 `deviceStore.setAudioAllowed(isAudioOutputActive.value)` 把刚挂载好的琴房/练耳锁死成静音**！仅在 `practiceViewMounted.value === true` 时由练琴台接管 `deviceStore.setAudioAllowed(...)` 与 `setLowKeyShortcutsSuspended(...)`。
  2. **根治抽屉从琴房跳练琴台击穿鼓组保护（P0-2 反向路径）**：
     - `src/stores/instrument.ts` 的 `leaveInstrumentConsole()`：停止录音/回放与 `stopAll(true)` 即可，**移除其末尾重新下发或覆盖 `setForceGrandPianoOnly(false)` 的竞态副作用**，绝不覆盖目标路由刚设好的保护锁。
  3. **练琴台全通道鼓组拦截 + 听音练耳强制鼓组保护（P1-7）**：
     - `PracticeView.vue` 的 `isPercussionGuarded`：将检查范围从单一 `routing.primaryInstrument === 'percussion'` 扩展为覆盖 **主音色、已开启的 Layer 副音色、已开启的 Split 左手音色** 任一为 `'percussion'` 时触发安全保护（强制大钢琴或屏蔽鼓通道），绝不让肖邦/巴赫伴奏混进架子鼓；
     - `EarTrainingView.vue`：进入练耳时检测当前音色路由，只要存在鼓组（或处于 Split 模式干扰单音/音程听辨），对练耳题目发声与试听统一强制使用安全有音高钢琴声（`setForceGrandPianoOnly(true)`），离开练耳时交由目标路由自行接管。

---

## 2. 模块 2：琴房三大基础演奏阻断修复 + 副音色进度条穿帮修复（治 P0-3、P0-6、P1-3、P1-10 + 截图滑条 Bug）

- **涉及文件**：`src/stores/instrument.ts`、`src/views/EarTrainingView.vue`、`src/components/PianoKeyboard.vue`、`src/views/InstrumentView.vue`
- **改造要求**：
  1. **恢复琴房与练耳 88 键最低三键 `A0 / A#0 / B0` 发声与录音（P0-3）**：
     - `InstrumentStore.enterInstrumentConsole()` 调用 `engineRuntime.inputBus.setLowKeyShortcutsSuspended(true)`（`EarTrainingView` 进入时同样挂起），确保琴房与练耳下 MIDI `21 / 22 / 23` 100% 透传发声、高亮与录音；进入 `/practice` 非测评态时由 `sessionStore.syncAudioLock()` 恢复低音快捷键。
  2. **虚拟键盘引入 `pointerId` 精确追踪，杜绝鼠标划过误发 `noteOff`（P0-6）**：
     - `PianoKeyboard.vue` 维护 `activePointers = new Map<number, number>()`（`pointerId -> midi`）：
       - `handlePointerDown(midi, e)`：记录 `activePointers.set(e.pointerId, midi)` 后发射 `triggerVirtualKey(midi, true)`；
       - `handlePointerUp(midi, e)`（绑定 `@pointerup`、`@pointerleave`、`@pointercancel`）：**仅当 `activePointers.get(e.pointerId) === midi` 时**才删除记录并发射 `triggerVirtualKey(midi, false)`；未按下的鼠标指针划过琴键**零事件、绝不切断物理键盘或外接电钢长音、绝不向录音轨灌入垃圾 `noteOff`**；
       - 组件 `onBeforeUnmount` 时清理残留 `activePointers` 并补发 `noteOff` 防悬音。
  3. **手机 / 触屏平板 `- [C4] +` 八度按钮真正平移 37 键窗口（P1-3）**：
     - `PianoKeyboard.vue`：在 `studioMode && rangeMode === '37'` 时，37 键音域窗口跟随 `deviceStore.keyboardOctaveShift` 动态平移（基准 `48 + shift * 12` 至 `84 + shift * 12`，安全钳制在 `[21, 108]` 并保持 37 键宽），让手机/平板用户点击 `-` / `+` 能真实弹出低音大字组与高音小字三组！
  4. **电脑端点击录制/音色/预设后防空格踏板误触发按钮（P1-10）**：
     - `InstrumentView.vue` 中鼠标点击（`(e as MouseEvent).detail > 0`，保留键盘 Tab+Space 无障碍操作）录制 T1/T2、合轨试听、音色选择、预设选择按钮后，主动对 `(e.currentTarget as HTMLElement | null)?.blur()`，彻底消除“鼠标点录制 T1 → 按空格踩延音踏板 → 瞬间把录音停掉”的致命坑。
  5. **顺手立刻修复「副音色混音比例」进度条填充错位（用户截图实拍 Bug）**：
     - `src/views/InstrumentView.vue`（约 554 行）：`min="0.1" max="1"` 的 `layerMix` 滑条渐变百分比从 `Math.round(instrumentStore.routing.layerMix * 100)` 修正为 **`Math.round(((instrumentStore.routing.layerMix - 0.1) / 0.9) * 100)`**，让橙色进度条严丝合缝止于圆点正中央。

---

## 3. 模块 3：统一打击乐 12 槽单一真相源 `percussion-kit.ts`（治 P0-4）

- **涉及文件**：新增 `src/engine/audio/percussion-kit.ts`，同步接入 `src/engine/audio/synth.ts`、`src/engine/audio/instrument-engine.ts`、`src/engine/export/wav-exporter.ts`、`src/engine/export/midi-exporter.ts`
- **改造要求**：
  1. 新建纯 TS 模块 **`src/engine/audio/percussion-kit.ts`**，作为全仓唯一鼓组映射与合成真相源：
     - 定义统一的 **12 槽循环映射表（`midi % 12`）**，每个槽位明确绑定：`slot`、`kind`（Kick / Snare / ClosedHiHat / OpenHiHat / LowTom / MidTom / HighTom / Clap / Rimshot / Crash 等）、**标准 GM Channel 9 Drum Note**（如 `36 / 38 / 42 / 46 / 41 / 45 / 48 / 39 / 37 / 49`）；
     - 导出共享函数 **`resolvePercussionSlot(midi: number)`**、**`mapToGmDrumNote(midi: number): number`**，以及兼容 `AudioContext` 与 `OfflineAudioContext` 的 **`schedulePercussionHit(ctx: BaseAudioContext, dest: AudioNode, midi: number, velocity: number, startTime: number)`**。
  2. **四处全部切入同一真相源**：
     - `synth.ts` 实时鼓组发声调用 `schedulePercussionHit`；
     - `wav-exporter.ts` 离线 WAV/视频鼓组渲染调用同一 `schedulePercussionHit`（100% 与实时听感一致）；
     - `instrument-engine.ts` 的 `previewInstrumentChord('percussion')` 使用覆盖真实 **底鼓 → 军鼓 → 闭镲** 槽位的试听序列（不再出现 踢→踩→踢 缺军鼓）；
     - `midi-exporter.ts` 导出打击乐（Channel 9）时通过 `mapToGmDrumNote(midi)` 转为标准 GM 鼓组键位，DAW 打开底鼓就是底鼓、军鼓就是军鼓、踩镲就是踩镲。

---

## 4. 模块 4：Layer 副音色全链路保真 + 导出保真修复（治 P0-1、P1-9）

- **涉及文件**：`src/engine/types.ts`、`src/engine/audio/dual-track-recorder.ts`、`src/stores/instrument.ts`、`src/views/RecordingsView.vue`、`src/engine/export/midi-exporter.ts`、`src/engine/export/wav-exporter.ts`、`src/engine/export/video-exporter.ts`
- **改造要求**：
  1. **录音事件保留完整多声部信息（完全向后兼容旧数据）**：
     - `src/engine/types.ts` 的 `RecordingEvent` 新增可选字段：`voiceRole?: 'primary' | 'layer' | 'split-left'`、`gainScale?: number`；
     - `InstrumentArchiveMeta` 新增可选字段：`toneProfile?: PianoToneProfile`；
     - `src/stores/instrument.ts` 录音监听与 `DualTrackRecorder.recordNoteEvent`：不再只取 `resolved[0]`！将 `resolveKeyVoices(ev.midi, routing.value)` 返回的**全部声部**（如 `[primary, layer]` 或 `[split-left]`）全部记入轨道事件（带各自 `instrument`、`voiceRole`、`gainScale`），同时 `track.noteCount` **按单次真实击键计数**（仅统计 `voiceRole !== 'layer'` 的 `noteOn`，避免开启 Layer 时音符数翻倍虚高）；停录补发悬空 `noteOff` 时同步闭合全部未释放声部。
  2. **合轨试听与演奏档案回放 100% 还原 Layer 副音色与音量比**：
     - `InstrumentAudioEngine.noteOn / noteOff` 支持可选 `channelKey`（用于轨道/声部隔离，见模块 5）与 `gainScale`；
     - `instrument.ts` 的 `dispatchRecordedEvent` 与 `RecordingsView.vue` 的回放分发：透传每条事件的 `ev.instrument`、`ev.gainScale ?? 1` 与隔离键，完整还原 M2「钢琴+弦乐」等 Layer 叠加听感与 Split 左右手分音色。
  3. **三格式导出全面对齐琴房真实听感（P0-1、P1-9）**：
     - **`.mid` 导出（`midi-exporter.ts`）**：按 `InstrumentId` 分配固定独立 MIDI Channel（如 `grand_piano: 0`, `electric_piano: 1`, `strings: 2`, `organ: 3`, `celesta: 4`, `percussion: 9`），彻底解决单轨 Split 在 Channel 0 来回切 Program Change 打架的问题；对 `voiceRole === 'layer'` 的事件按 `gainScale` 合理缩放 velocity，完整保留双音色叠加；
     - **`.wav` 导出（`wav-exporter.ts`）**：
       - 按每条事件的 `ev.instrument` 与 `ev.gainScale` 渲染全声部（含 Layer 副音色）；
       - 在离线母带链中复现 `toneProfile` 3 段 EQ（复用 `config/audio.ts` 同一套 EQ 参数）；
       - 动态计算尾音时长 `tailSec = Math.max(2.4, preset.durationSec + 0.9)`，绝不生硬截断 3.2s 金色大厅混响尾音；
       - 离线兜底弦乐波形与实时引擎统一改用温润双三角波（替换刺耳 `sawtooth`）；
     - **视频导出（`video-exporter.ts`）**：读取 `session.instrumentMeta?.splitEnabled ? session.instrumentMeta.splitPointMidi : 60` 作为单轨左右手分色界线，并将 `trackId` 透传到渲染音符避免双轨同毫秒撞音丢分色，且过滤 `voiceRole === 'layer'` 防止瀑布流同一键叠画两块音条。

---

## 5. 模块 5：重构 `DualTrackRecorder` 单心跳调度 + 分轨踏板隔离 + 回放真采样预加载（治 P0-5、P1-2）

- **涉及文件**：`src/engine/audio/instrument-engine.ts`、`src/engine/audio/synth.ts`、`src/engine/audio/dual-track-recorder.ts`、`src/stores/instrument.ts`、`src/views/RecordingsView.vue`
- **改造要求**：
  1. **音频引擎支持分通道/分轨隔离的延音踏板（CC64）与精准 `noteOff`（治 P0-5 + P2 前缀误杀）**：
     - `InstrumentAudioEngine` 将单一 `sustainDown` 升级为按 `channelId`（默认 `'live'`，录音回放按 `'track-1'` / `'track-2'` / `'archive'`）隔离的踏板映射 `sustainByChannel` 与 `sustainedGroupsByChannel`：
       - T1 回放抬踏板（`CC64=0`）**只释放 `'track-1'` 挂起的延音**，绝不切断用户手弹 T2（`'live'`）正在踩踏板保持的旋律；
       - 同时修复 `fallbackSynth.noteOff` 前缀匹配误杀他轨音符的问题（精确按 `groupKey` 释放）；
     - 提供 `stopChannel(channelId: string)` 方法，可瞬间静默指定轨道正在发声及延音挂起的全部音符，而不中断另一轨或用户实时弹奏。
  2. **`DualTrackRecorder` 停录闭合踏板 + 单心跳前瞻调度 + 实时静音/清空即刻止音（P0-5）**：
     - `stopRecording()`：若录制结束时该轨仍处于踏板踩下状态（`recordingSustainDown === true`），自动在末尾追加一条 `CC64=0` 闭合事件，杜绝下次叠录全程糊音；
     - 废除一次性狂塞上千个 `setTimeout` 的旧 `scheduleEventsPlayback`，改用**单心跳前瞻调度器**（每 ~20–25ms 驱动一次，维护轨道事件指针）；
     - 每次分发事件前实时检查目标轨道的 `muted` 状态；
     - 当用户在合轨试听或 T2 叠录期间点击某轨的 **静音（`toggleTrackMute`）或清空（`clearTrack`）** 时，立刻跳过该轨后续事件并调用 `engine.stopChannel('track-' + id)` 瞬间消音，绝无幽灵音残余！
  3. **T2 叠录 / 合轨试听 / 演奏档案回放前统一预加载真采样（治 P1-2 LRU 降级）**：
     - `InstrumentAudioEngine` 新增公开方法 **`preloadInstruments(ids: InstrumentId[]): Promise<void>`**，并将当前正在回放/叠录的轨道乐器集合加入 LRU 保护集（`pinnedPlaybackInstruments`），防止回放中途被淘汰；
     - `useInstrumentStore` 的 `startTrackRecord(2)`（需播 T1 伴奏时）、`startCombinedPlayback()`，以及 `RecordingsView.vue` 的 `startPlayback()` 启动前，扫描待播事件涉及的全部 `InstrumentId` 并 `await engineRuntime.instrument.preloadInstruments(...)`（同时做短暂超时兜底不卡死），确保回放永远使用本地真采样而非廉价合成器。

---

## 6. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **全量单测与构建**：
   - 新增 **`tests/v109-studio-core-audio-recording.spec.ts`**，真实覆盖并验证：
     - **Layer 全链路保真**：开启 M2（`grand_piano` + `strings`，`layerMix=0.45`）录下音符，验证 `DualTrackRecorder` 记录了 `primary` + `layer` 双声部且 `noteCount` 不翻倍，合轨/档案回放与 `.mid`（分通道）/ `.wav`（含动态尾音 + EQ）均保留副音色；
     - **打击乐统一真相源**：`resolvePercussionSlot` / `mapToGmDrumNote` 对 12 槽全覆盖，`previewInstrumentChord('percussion')` 覆盖底鼓+军鼓+踩镲，MIDI 导出打击乐为合法 GM Drum Note（`36/38/42/...`）；
     - **跨页 `page-turn` 竞态与全通道鼓组保护**：模拟 `/practice` 无声测评 unmount 发生在 `/instrument` mount 之后，验证 `deviceStore.audioAllowed` 仍为 `true` 不被反手静音；验证 Layer/Split 含鼓组时练琴台触发防护、练耳过滤鼓组；
     - **`A0–B0` 透传、虚拟键盘 `pointerId` 与 37 键移八度**：进琴房后 `lowKeyShortcutsSuspended === true`；未按下鼠标触发 `@pointerleave` 不发 `noteOff`；`studioMode + 37键` 下修改 `keyboardOctaveShift` 正确平移琴键 MIDI 范围；
     - **双轨单心跳调度、分轨 CC64 隔离与停录闭合踏板**：踩踏板停录自动补 `CC64=0`；`'track-1'` 抬踏板不释放 `'live'` 挂起延音；回放中静音/清空 T1 立即停止 T1 后续分发并调用通道止音；
     - **副音色滑条公式**：`InstrumentView.vue` 对 `layerMix` 使用 `((layerMix - 0.1) / 0.9) * 100`；
     - 版本同步 `1.0.9` / `v1.0.9`。
   - 运行 `npm run test` 全绿，`npm run build` 零错误、`dist/assets/*.woff = 0`、三份合规文档完整。
2. **真机/浏览器重点复核（`npm run preview`）**：
   - 琴房选 M2（钢琴+弦乐）：检查「副音色混音比例」滑块拖动 `10%` / `45%` / `100%` 时橙条严丝合缝对准圆心；录 T1+T2 后点合轨试听与存档案导出 `.mid/.wav`，确认弦乐副音色清晰完整；
   - 桌面 88 键按 `A0 / A#0 / B0` 正常发声；物理键盘长按和弦时鼠标划过虚拟键盘不断音；点击录制 T1 后按空格延音踏板不误停录；
   - 手机/平板 37 键点 `- [C4] +` 琴键音域真实平移。
3. **推送发布**：全部通过后 `git commit` 并 `git push` 至 `main` 分支，等待 CI 绿勾与 Cloudflare Pages 自动更新 `https://orange-music.pages.dev`。

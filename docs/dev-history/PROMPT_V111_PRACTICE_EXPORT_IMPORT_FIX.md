# Orange Music v1.1.1 全面加固第二棒任务书：练琴状态机、离线导出、档案练耳与本地导入全链路精修

> **定位与背景**：承接已验绿上线的第一棒（`v1.1.0`），本任务书集中攻坚五板块盲评中剩余的全部核心功能与稳定性硬伤（练琴定速推进积分、测评倒数期死锁、简谱 33–40 小节分窗、瀑布流视口同步、外设断连清挂音、WAV 440Hz 弦乐杂音与双倍内存、视频导出手势与清理、日历 `>25min` 变灰、练耳 37 键错位与挂音、长 MIDI 爆栈/空小节瞬移、导入写库吞错与删光自导入卡空态），并补齐离线导出与状态机真实运行态单测，将全项目均分推向 **88+ 分**水准。

---

## 0. 必须严守的不可破坏红线

1. **零外网依赖与向后兼容**：保持 100% 离线 PWA 能力与老 IndexedDB 数据无缝读取；严禁破坏 `v1.1.0` 的 `registerType: 'prompt'`、逐字节 AGPL-3.0 `LICENSE` 一致性（CI 含 `cmp` 校验）、平板软键盘防坍塌与音频 `dispose()` / `oneshot` / 备份清洗防线。
2. **保护既有体验拍板**：手机 `<768px` 极简顶栏（无小太阳）与底栏、四档原生阶梯比例、声光节拍器默认关闭、谱眉保留 `命中 / 错音` 计数徽章、30 首曲库 + 6 门微课程、无声盲测末端硬件硬静音均不得退化。
3. **版本同步**：同步升级至 `1.1.1` / `v1.1.1`（`package.json`、`src/config/app.ts`、`CREDITS.md`、`public/CREDITS.md`、`public/THIRD_PARTY_NOTICES.txt`、`README.md`、`docs/dev-history/README.md`）。

---

## 1. 模块 1：练琴状态机、三谱面、外设断连与五维评分器加固（板块 2 冲刺 88+）

- **涉及文件**：`src/stores/session.ts`、`src/views/PracticeView.vue`、`src/components/JianpuScoreViewer.vue`、`src/components/WaterfallScoreViewer.vue`、`src/components/ScoreViewer.vue`、`src/engine/midi/ble-midi.ts`、`src/engine/midi/usb-midi.ts`、`src/engine/midi/keyboard-driver.ts`、`src/engine/evaluator/scorer.ts`、`src/components/AssessmentModal.vue`
- **改造要求**：
  1. **封堵无声测评倒数期/中途暂停死锁与评分污染（P0-7）**：
     - 测评盲测业务语义上**禁止暂停**（避免倒数浮层永不消失与暂停时长污染 BPM / 平稳度）：`sessionStore.togglePause()` 与 `busShortcutUnsub` 的 `pause` 分支在 `mode.value === 'assessment'` 时直接拦截忽略；`PracticeView.vue` 在测评激活态不展示暂停按钮（仅保留「交卷出分」与「放弃/重测」）。
  2. **重构练习「定速推进 (`tempo`)」为单调增量拍位积分器（P0-8）**：
     - 废除基于全局 `baseBeat + (now - tempoStartMs) * practiceBpm / 60` 的旧公式，改为维护 `tempoCurrentBeat` 与 `lastTempoTickMs`：
       - 启动或跳小节时，将 `tempoCurrentBeat` 初始化为 `follower.value?.getCurrentStep()?.beatStart ?? 0`；
       - 每拍心跳增量推进 `tempoCurrentBeat += dtSec * (practiceBpm.value / 60)`（中途调速只影响后续增量，绝不跳飞或卡停）；
       - 暂停时冻结、恢复时重置 `lastTempoTickMs = performance.now()`（绝不批量漏判）；
       - 仅当 `snap.currentStepIndex` 或 `snap.judgmentVersion` 变化时才调用 `applyFollowerSnapshot(snap)`（消除每秒 25 次无效浅层响应式刷新）；
       - `handleIncomingNote` 直弹自动激活练习且 `practiceAdvanceMode === 'tempo'` 时同步调用 `startPracticeTempoLoop()`。
  3. **运行中切参数先停旧调度器**：
     - `setHandFilter`、`setPracticeAdvanceMode`、`setLoopRange` 在 `rebuildFollower()` 前统一调用 `stopSession(false)`，杜绝旧 `mockBleDriver` 或旧 `practiceTempoTimer` 残留满屏爆红。
  4. **三谱面三处实战修复（P0-9 & 瀑布流/手势）**：
     - **`JianpuScoreViewer.vue` 33–40 小节分窗解死锁**：删除硬编码 `nextWindowTargetMeasure: 23` 的特殊分支，统一复用 `computeScoreRenderWindow({ ..., longScoreThreshold: 32 })`，确保点击「下一窗」真实翻入后半段；
     - **`WaterfallScoreViewer.vue` 37 键视口实时重绘与超界防堆叠**：将 `() => props.viewportStartRatio` 与 `() => props.viewportEndRatio` 加入 `watch` 列表触发 `scheduleRender()`；对于 `< minMidi` 或 `> maxMidi` 的超界音符，改为在画布左/右边缘绘制纤细提示边带（带方向箭头与音名），不再堆叠在 C3/C6 实体键槽误导指法；
     - **非旋转横屏防双倍滚动 + 简谱拖拽防误跳小节**：`ScoreViewer.vue` 与 `JianpuScoreViewer.vue` 仅在 `props.isExpanded && props.isRotated` 时手工接管 `touchmove`；简谱鼠标横向拖拽位移 `> 6px` 后置 `suppressNextClick` 屏蔽松手时的 `click` 误跳小节。
  5. **外设断连防挂音 + 弹窗屏蔽物理键盘 + 评分器长曲精度与性能升级**：
     - `BleMidiDriver` 与 `UsbMidiDriver` 内部跟踪本源 `activeMidis` 与 `sustainDown`，断连时自动补发挂起音符的 `noteOff` 与 `CC64=0`；`BleMidiDriver.connect()` 用 `try/catch` 确保中途异常时完整清理监听与 GATT 连接；
     - `KeyboardPianoDriver.shouldIgnoreTarget` 检测到页面存在打开态 `[role="dialog"][aria-modal="true"]` 时拦截物理键盘输入，杜绝在选曲/参数/设置弹窗里后台误弹；
     - `scorer.ts`：在 `mistakes.slice(0, 60)` 截断前基于全量错音聚合 `weakZones` 并写入 `AssessmentReport.weakZones`（`AssessmentModal.vue` 优先读取 `report.weakZones`）；用 `Map` 替代 `expectedNotes.find` 降为 `O(N)`；全部大数组 `Math.max(...)` 改线性循环防栈溢出。

---

## 2. 模块 2：离线 `.wav / .mid / 视频` 导出健壮性与零双倍内存修复（板块 4 冲刺 85+）

- **涉及文件**：`src/engine/export/video-exporter.ts`、`src/engine/export/wav-exporter.ts`、`src/engine/export/midi-exporter.ts`、`src/engine/export/download.ts`、`src/components/RecordingExportSheet.vue`、`src/views/SettingsView.vue`
- **改造要求**：
  1. **修复视频导出手势过期挂死、48kHz 硬件崩溃与早退资源泄漏（P0-10）**：
     - 在 `RecordingExportSheet.vue` 点击「导出视频」的**用户手势同步栈内**预先创建并尝试解锁无参 `new AudioContext()`（或兼容兜底），作为可选 `playbackContext` 传入 `exportRecordingToVideoBlob`（`AudioBufferSourceNode` 自动重采样，彻底规避强传 `{ sampleRate: 44100 }` 在 48kHz 锁定设备上抛 `NotSupportedError`）；
     - `video-exporter.ts` 对 `tempAudioCtx.resume()` 增加超时与 `AbortSignal` 监听；用外层 `try / finally` 确保任意取消或 `MediaRecorder` 抛错路径均关闭 `tempAudioCtx` 并 `track.stop()` 释放全部 `canvasStream / combinedStream` 轨道。
  2. **修复 `RecordingExportSheet` 取消后重开代际竞态**：
     - 每次导出捕获局部 `const controller = new AbortController()`，进度回调与 `finally` 仅在 `abortController === controller` 时才更新状态或执行 `resetTaskState()`，杜绝旧任务结束后摧毁新任务进度条与取消能力。
  3. **修复 WAV 离线导出三处硬伤（440Hz 弦乐异音 / 106MB 冗余拷贝 / 取消误报红错）**：
     - `wav-exporter.ts` 的 `scheduleOfflineFallbackVoice` 中，`note.instrument === 'strings'` 分支补齐 **`osc2.frequency.setValueAtTime(freq, start)`**（彻底消除 440Hz 常驻异音），并将 `attack` 钳制为 `Math.min(attack, Math.max(0.004, (note.releaseSec - start) * 0.45))` 防短音时间点逆序；
     - `exportRecordingToWavBlob` 直接使用 `wavBytes.buffer`（若 `byteOffset !== 0 || byteLength !== wavBytes.buffer.byteLength` 再切片）构造 `Blob`，**消除 106MB 全量二次拷贝**大幅压低移动端 OOM 风险；
     - 采样下载阶段若 `signal?.aborted` 统一抛出标准 `AbortError`，不再被 `RecordingExportSheet` 误判为导出失败弹红框；
     - `downloadBlobSafely`（`download.ts`）将 `URL.revokeObjectURL` 延迟从 `1000ms` 延长至 `30_000ms`（并在 `SettingsView.vue` JSON 导出中复用 `downloadBlobSafely`）。
  4. **MIDI 导出预扫描多声部通道（防首拍踏板漏播副声部与误发 Ch9）**：
     - `midi-exporter.ts` 在 `buildMusicTrack` 遍历事件前，预扫描该轨全部非打击乐乐器通道集合，于 tick 0 统一发送 `Program Change`，并将所有 `CC64` 仅广播至该非打击乐通道集合（绝不向 Channel 9 打击乐通道发 CC64）。

---

## 3. 模块 3：日历热力图、听音练耳、录音回放与设置同步修复（板块 4 收口）

- **涉及文件**：`src/views/DashboardView.vue`、`src/views/EarTrainingView.vue`、`src/views/RecordingsView.vue`、`src/views/SettingsView.vue`、`src/stores/device.ts`、`src/i18n/types.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **修复练琴日历超过 25 分钟变灰熄灭**：
     - `DashboardView.vue` 日历 `visualMap` 显式补齐 `outOfRange: { color: dark ? '#FB923C' : '#C2410C' }`（或改用清晰的 4 档 `piecewise` 分段与图例色块严格对齐），让练满 30/45 分钟的日期保持最深暖橙高亮。
  2. **修复听音练耳 4 处体验漏洞**：
     - `EarTrainingView.vue` 将 `<PianoKeyboard :studio-mode="false" />` 避免 37 键受全局八度偏移推走题目音域（`C4–D5` 始终稳居键槽中央）；
     - `ensureAudioReady()` 直接调用 `engineRuntime.instrument.setForceGrandPianoOnly(true)` 保证纯粹音乐厅三角钢琴音高听辨；
     - 示范音与提示音统一走独立通道 `'ear-demo'`，在 `clearPlaybackTimers()` 中同步调用 `engineRuntime.instrument.stopChannel('ear-demo', true)` 杜绝重播/切题挂音；
     - `handlePlayedMidi` 在 `statusBanner.value === 'playing'` 播放示范期间直接拦截忽略（防误触扣分）；`onBeforeUnmount()` 恢复 `setLowKeyShortcutsSuspended(false)` 与 `setForceGrandPianoOnly(false)`。
  3. **修复测评档案回放被琴房鼓组/分轨污染 + 防除零**：
     - `RecordingsView.vue` 回放非自由即兴录音（`!isFreeplayRecording(rec)`）时显式锁定 `'grand_piano'` 并 `preloadInstruments(['grand_piano'])`；回放进度条分母使用 `Math.max(1, rec.durationMs)` 防 `NaN%`。
  4. **设置页同步与消除 IndexedDB 双写/写风暴**：
     - `SettingsView.vue`：将设置下发至硬件驱动抽为单向 `syncSettingsToDevice()`（不回写 store），在 `saveProfileField`、`handleImportJson`、`confirmClearAll` 后统一调用；`deviceStore.setOctaveShift(shift, { persist?: boolean })` 支持按需不重复写库，彻底消除修改任意设置触发 2 次 IndexedDB 写入的问题；
     - 主音量滑条 `@input` 仅实时调 `deviceStore.setMasterVolume(...)`，改为 `@change` 落库消除拖动写风暴；导入超大备份文件改用专属备份过大提示文案（不再提示「乐谱文件」）。

---

## 4. 模块 4：本地导入边界、写库诚实性、收藏同步与删光自导入复位（板块 1 冲刺 85+）

- **涉及文件**：`src/engine/score/midi-parser.ts`、`src/engine/score/musicxml-parser.ts`、`src/engine/score/cover-generator.ts`、`src/storage/repository.ts`、`src/stores/library.ts`、`src/views/LibraryView.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/components/ScoreDetailSheet.vue`
- **改造要求**：
  1. **加固 MIDI / MusicXML 解析边界（P0-13、P1-8）**：
     - `midi-parser.ts`：三处 `Math.max(...arr)` 全部改为线性 `for` 循环防调用栈溢出；空小节 `firstStepIndex` / `lastStepIndex` 统一设为 `-1`（对齐 `musicxml-parser.ts` 契约）；`findMeasureForBeat` 改为二分查找；对超过安全上限（如 `> 50,000` 音符或 `> 1,000` 小节）的超巨 MIDI 抛出清晰可读错误而非静默堆积畸形和弦；
     - `musicxml-parser.ts`：解析尾部校验 `maxMeasureCount > 0 && steps.length > 0`，否则抛出清晰格式错误，拒绝 0 音符空谱入库。
  2. **修复导入写库吞错、刷新数据漂移与 MIDI 封面错标（P0-14、P0-15）**：
     - `library.ts` 的 `importCustomScoreFile`：先持久化写库成功后再更新内存与缓存；写库失败明确向上抛错，严禁弹出「导入成功」Toast 覆盖警告；
     - 导入 `.mid` 后以与持久化同源的解析结果缓存（确保首次会话与刷新后节奏/步骤 100% 一致不漂移）；
     - `cover-generator.ts` 支持 `format?: 'musicxml' | 'midi'`，自导入 MIDI 封套左上角正确显示 **`MIDI · xxM`**（不再错标 `XML`）；英文导入成功提示移除中文书名号 `《》`。
  3. **删光自导入不卡死空态 + 清理僵尸收藏 + 收藏清空不复活**：
     - `library.ts` 的 `deleteCustomScore` 同步剔除 `favoriteScoreIds` 中的已删 ID 并持久化；`LibraryView.vue` 与 `DesktopEditorialHome.vue` 监听自导入列表归零时若当前处于 `'custom'` 筛选态自动复位 `'all'`；
     - `practiceRepository.getFavoriteScoreIds()` 与 `library.ts` 区分 `null`（未初始化，可做一次迁移）与 `[]`（已显式清空），彻底消除 `refreshAll()` 把已清空收藏从 `localStorage` 复活的漏洞；
     - `ScoreDetailSheet.vue` 试听加载失败时弹出错误 Toast 不再静默吞掉；手机端 `LibraryView.vue` 的 `todayFocusScore` 在最近练过课程曲目时优先匹配对应曲目或兜底 Lv.1 `builtin-twinkle`（不再跳级推荐 Lv.4 月光）。

---

## 5. 模块 5：琴房两处高价值手感收尾 + 完整运行态单测补盲

- **涉及文件**：`src/components/PianoKeyboard.vue`、`src/engine/audio/instrument-engine.ts`、`src/stores/instrument.ts`、新增 `tests/v111-practice-export-import-hardening.spec.ts`
- **改造要求**：
  1. **37 键按住换八度防永久悬音**：`PianoKeyboard.vue` 监听 `range37Bounds` 与 `rangeMode` 变化，变更前遍历 `activePointers` 补发 `noteOff` 并清空集合；
  2. **原子化 `setReverb(preset, wet)` 保护 45ms A/B 交叉淡变**：`InstrumentAudioEngine` 新增 `setReverb(preset, wet)`，先更新 `wetAmount` 再单次触发双 Convolver 交叉淡变，避免 `instrument.ts` 连续调用 `setReverbPreset` + `setReverbWet` 在同一帧取消淡变斜坡。
  3. **新增运行态核心回归测试 `tests/v111-practice-export-import-hardening.spec.ts`**：
     - 验证测评模式 `togglePause()` 不冻结倒数、定速推进增量积分在暂停/调速/跳小节下准确无跳飞；
     - 验证 `JianpuScoreViewer` 36 小节曲目点击下一窗后真实跳转至后半段；
     - 验证 `scorer.ts` 全曲 `weakZones` 不受 60 条截断影响且大数组不爆栈；
     - 验证 `wav-exporter` 离线兜底弦乐 `osc2.frequency` 等于 `freq`（不再是 440Hz）、取消抛出 `AbortError`、`midi-exporter` tick 0 广播 CC64 不含 Ch9；
     - 验证 `DashboardView` 日历 `visualMap` 包含 `outOfRange` 或分段覆盖 `>=30min`；
     - 验证 `midi-parser` 空小节 `firstStepIndex === -1`、超大数组不爆栈；`parseMusicXml` 拒绝 0 音符空谱；`deleteCustomScore` 同步清理僵尸收藏；收藏清空为 `[]` 后 `refreshAll` 不复活旧缓存；
     - 验证版本全仓同步为 `1.1.1` / `v1.1.1`。

---

## 6. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. 运行全量 `npm run test`（全部测试文件 100% 通过，含新增 `v111` 套件，排查并确保零超时用例）；
2. 运行 `npm run build` 零错误通过，确认 `dist/assets/*.woff = 0`、`LICENSE` 与 `public/LICENSE.txt` / `dist/LICENSE.txt` 逐字节一致、`THIRD_PARTY_NOTICES.txt` 同步 `v1.1.1`、根目录整洁；
3. 全部通过后 `git commit` 并 `git push` 至 GitHub `main` 分支，等待 CI 绿勾与 Cloudflare Pages 自动更新 `https://orange-music.pages.dev`，汇报实证结果。

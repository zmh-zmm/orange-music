# Orange Music v0.9.0 开发任务书：核心引擎校准 + 性能离线跃升 + 开源合规清零（两棒计划 · 第一棒）

> **定位与背景**：本任务书承接 `v0.8.0` 之后的全量四视角复核审评，作为「上线公网前两棒精修」的**第一棒**，一次性解决全部 **6 条 P0 阻塞缺陷**、**测评与乐谱引擎 P1（F-07 ~ F-15、F-31）**、**首屏体积与真实离线 P1（F-16 ~ F-19）**、**合规与演示隔离 P1（F-25 ~ F-28）**。
>
> **第二棒（后续单独下发 `v0.9.1`）** 将聚焦 UI/可访问性精修（F-20 ~ F-23、F-34、F-36 ~ F-41、F-43、F-44）与单测升级/仓内清理（F-24）。**本棒严禁越界修改桌面/移动端整体视觉布局**。

---

## 0. 必须严守的不可破坏红线

1. **移动端（`< 1024px`）与桌面端既有视觉排版零回退**：
   - 不改动手机端 4-Tab 架构、抽屉结构（**保持无手机顶栏小太阳、抽屉页脚仅语言**，不回退用户已否决设计）。
   - 不改动桌面端 Hero 居中抱团排版与 5-Tab 居中滑动高亮/贴右水印（保留居中视觉重心）。
2. **核心音频与测评红线零回退**：
   - 测评模式绝对无声硬锁（`setAssessmentHardMute(true)`）、零待弹提示、全曲双手原速、0 音符拒交、`isDemo` 报告绝不解锁课程且不污染个人统计。
   - **禁止第三方商业乐器品牌名**出现在用户可见文案、`src/**` 及 `vite.config.ts` 中（`Yamaha / Steinway / Kawai / Roland / Rhodes / TR-808 / Nord / Korg / PearlRiver` 等均禁止；真实采样出处与开源协议仅写在 `CREDITS.md`）。
3. **版本同步**：将 `src/config/app.ts`、`package.json`、`CREDITS.md` 版本统一升至 `0.9.0` / `v0.9.0`。

---

## 1. 模块 A：测评跟随、五维评分与乐谱引擎修复（F-01、F-07 ~ F-15、F-31）

### A1. 测评跟随器两级自适应重对齐（修复 F-01）
- **文件**：`src/engine/score/score-follower.ts`
- **现状问题**：测评模式 `lookaheadLimit = currentStepIdx + 2`，且无定时推进；一旦连续漏弹 ≥3 步或只弹单手跳过另一手独立步进，光标永久卡死，后续几百个正确音符全部判 `wrong`（实测 194 小节圆舞曲只弹右手得 0 分、连漏 3 步得 11 分）。
- **改造要求**：
  1. 在 `mode === 'assessment'` 分支实现**两级自适应重对齐**：
     - **近距前瞻（`+1..+2` 步）**：保持现有单音命中即向前对齐，低延迟；
     - **远距滑窗重对齐（`+3..+12` 步）**：引入连续 2 音确认窗口（类似练习态 `pendingAheadQueue`，但专用于测评重对齐）。当演奏者连续 2 个输入音符按非递减 `stepIdx` 命中前方 `+3..+12` 步内的预期音（且不能是刚弹过的同一音符 ID），确认已跳至新位置：
       - 回撤第 1 音暂存为 `wrong` 的那笔 `playedEvents` 与对应 `wrong-note` 错音记录（如果之前暂记为 wrong，或采用先挂起再结算）；
       - 调用 `commitLookaheadRecovery()` 将中间跳过步进统一标灰为 `missed` 并推进 `currentStepIdx`；
       - 任何单发偶发错音若未能在下一击继续命中前方递增步进，则清空远距挂起队列，正常计为 `wrong`，绝不误跳。
  2. 确保 `reset()` / `seekToMeasure()` 清空所有远距重对齐暂存状态。
  3. **验收基准**：肖邦圆舞曲（194 小节）连续漏 3 步后能自动重新对齐（后续正确音符不再被吞成错音）；只弹右手总分合理落在约 `55–78` 区间，不再崩成 `0` 分。

### A2. 测评态踏板双击抑制（修复 F-07）
- **文件**：`src/engine/midi/input-bus.ts`、`src/stores/session.ts`
- **改造要求**：
  1. 在 `PianoInputBus.emitControlChange` 的 CC64 延音踏板双击检测分支增加 `!this.lowKeyShortcutsSuspended` 判断（保持已有公开方法 `setLowKeyShortcutsSuspended` 兼容不破坏现有单测，或新增别名方法并同步控制低音区快捷键 + 踏板双击）。
  2. 在 `src/stores/session.ts` 的 `busShortcutUnsub` 回调中，当 `mode.value === 'assessment' && isSessionActive.value` 时，直接拦截 `sc.action === 'restart'` 与 `'toggle-mode'`，确保测评中途踩踏板绝不会静默清零重启。

### A3. 五维评分防虚高与速度区分度校准（修复 F-08、F-09、F-10、F-29）
- **文件**：`src/engine/evaluator/scorer.ts`、`src/components/AssessmentModal.vue`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`、`README.md`
- **改造要求**：
  1. **防极少音符虚高（F-08）**：当 `matchedCount` 过低时，对 `relativeRhythm`、`tempoAdherence`、`steadiness` 施加有效样本覆盖率折减系数：
     - `minEffectiveNotes = Math.min(expectedCount, Math.max(8, Math.ceil(expectedCount * 0.2)))`
     - `sampleConfidence = expectedCount > 0 ? Math.min(1, matchedCount / Math.max(1, minEffectiveNotes)) : 0`
     - 仅当 `sampleConfidence < 1` 时，上述三维度乘以 `sampleConfidence`（平滑折减）；**结果**：全曲只弹 3 个音总分落到 `≤ 20` 分（0★），不再拿 51–56 分。
  2. **速度达标度与星级短板制约（F-09、F-29）**：
     - 超过 ±5% 速度容差后，斜率从 `165` 提升至 `220`（偏离 25% 时 `tempoAdherence ≈ 56`，偏离 50% 时 `≈ 1`）；
     - 五维权重微调为：`pitchAccuracy 0.30`、`relativeRhythm 0.20`、`tempoAdherence 0.20`、`steadiness 0.14`、`completeness 0.16`（保证速度偏离 ±25% 时总分 `≤ 86`，偏离 ±50% 时 `≤ 72`）；
     - `scoreToStars(overallScore, dimensions?)`（可选第二参数保持向后兼容）：若传入 `dimensions`，5★ 要求 `overallScore >= 92 && pitchAccuracy >= 90 && tempoAdherence >= 80 && completeness >= 85`；4★ 要求 `overallScore >= 82 && completeness >= 70`。
  3. **力度与踏板边界声明（F-10）**：不对无力度/无踏板的电脑键盘或入门电钢强行扣分；改为在 `AssessmentModal.vue` 雷达区底部与 `README.md` 补充一行清晰中英文说明：「五维评分聚焦音准、节奏、速度、平稳与完整；力度与踏板作演奏回放保真保留，不参与扣分」。
  4. 同步检查并更新 `tests/scorer.spec.ts` 中可能受校准影响的阈值断言，新增「3 音低分」「±25% 速度 ≤86 分」「短板不给 5★」用例。

### A4. 长曲默认模式安全分窗 + 三视图切换不销毁 OSMD（修复 F-02、F-12）
- **文件**：`src/engine/score/score-window.ts`、`src/components/ScoreViewer.vue`、`src/views/PracticeView.vue`
- **改造要求**：
  1. **默认模式同样启用长曲分窗（F-02）**：
     - 升级 `computeScoreRenderWindow(input)`：不再要求必须 `isExpandedSingleLine === true` 才分窗；只要 `total > threshold`（默认 `40` 小节，例如 201 小节月光第三乐章），默认模式与大谱架模式**统一启用分窗**（默认窗口大小 `24` 小节，重叠 `2` 小节），使 DOM 节点数从 31,865 骤降至 ~3,800。
     - 保持 `ScoreViewer.vue` 谱头现有的「上一窗 / 下一窗」分页胶囊与演奏光标自动跨窗翻页逻辑在默认模式下同样可用。
  2. **A-B 循环跨度 > 32 小节时严格锁定循环子分页（F-12）**：
     - 当 `loopEnabled` 且 `loopSpan > 32` 时，不再退回全曲 `1..total` 分页，而是以 `loopStart` 为原点、在 `[loopStart, loopEnd]` 内按 `windowSize` / `stride` 做局部子分页，保证任何时刻视窗都严格覆盖当前循环段。
  3. **三视图切换保留已渲染五线谱（F-02）**：
     - 在 `PracticeView.vue` 中，对 `ScoreViewer` / `JianpuScoreViewer` / `WaterfallScoreViewer` 改用 `<KeepAlive>` 包裹（或对 `ScoreViewer` 使用 `v-show="uiStore.scoreNotationMode === 'staff'"` 并在切出时暂停其滚动/光标 DOM 写入，切回时仅做一次轻量同步），避免切去瀑布流/简谱再切回五线谱时重新实例化 `OpenSheetMusicDisplay` 与重跑 `osmd.load()`。
     - 切回五线谱长任务必须 `<= 100ms`、settle `<= 300ms`。

### A5. 简谱单手/选段高亮对齐 + 移调调号更新 + MusicXML 防御解析（修复 F-11、F-13、F-14、F-15、F-31）
- **文件**：`src/engine/score/score-follower.ts`、`src/stores/session.ts`、`src/views/PracticeView.vue`、`src/components/JianpuScoreViewer.vue`、`src/components/WaterfallScoreViewer.vue`、`src/components/ScoreViewer.vue`、`src/engine/score/musicxml-parser.ts`、`src/engine/score/mxl-extract.worker.ts`（新建）
- **改造要求**：
  1. **简谱单手 / A-B 选段高亮对齐（F-13）**：
     - `FollowerStepView` 新增 `globalStepIndex: number`（保存原 `ScoreStep.stepIndex`）；
     - `FollowerSnapshot` 新增 `currentGlobalStepIndex: number`（指向当前步进的 `globalStepIndex`）；
     - `sessionStore` 暴露 `currentGlobalStepIndex`，`PracticeView.vue` 传给 `JianpuScoreViewer` 与 `WaterfallScoreViewer` 用于 `col.stepIndex === currentGlobalStepIndex` 精确比对，根治单手与 A-B 选段时简谱高亮全盘错位。
  2. **移调后五线谱调号同步（F-11）**：
     - 检查 `ScoreViewer.vue` 移调流程：当 `targetTranspose !== 0` 时，确认 OSMD `KeyInstruction` 是否已随 `TransposeCalculator` 更新；若 OSMD 3.0 仍保留原调号仅加临时升降号，则在传给 OSMD 的 XML 副本上或通过 OSMD `TransposeCalculator` / `transposeMusicXml` 工具将五线谱 `<fifths>` 与移调音高同步对齐（确保 `getKeyInstruction(0).Key` 与 `transposeKeyFifths(origFifths, semitones)` 一致，且与简谱首调一致）。
  3. **MusicXML 越界与畸形防御（F-14、F-31）**：
     - `parseMusicXml` 中：
       - 若 `<divisions>` 显式存在且解析结果 `<= 0` 或非有限数，抛出清晰错误（防止 `division=0` 生成畸形谱）；若全谱完全缺失 `<divisions>`，保持安全默认并记录提示而不静默放大；
       - 音符解析后检查 `midi`：若 `< 0 || > 127`（如 `octave=99` 或 `-9`）直接剔除跳过不入谱；若在 `0..20` 或 `109..127` 则安全折返/钳制进钢琴 88 键 `[21, 108]`；
       - 解析 `<attributes><transpose><chromatic>`（含可选 `<octave-change>`）并累加到实际发音 MIDI 音高；
       - 多 `<part>` 小节数不等时，`measures` 汇总以全谱最大小节数 `maxMeasureCount` 为准补齐尾部小节元信息。
  4. **大 `.mxl` 解压卸载至 Web Worker（F-15）**：
     - 新建轻量 `src/engine/score/mxl-extract.worker.ts`，将 `.mxl` 的 `JSZip` 异步解压与条目/体积安全检查移入 Worker（沿用 `midi-import.ts` 的安全降级模式：`onerror` 或无 Worker 环境时重读 `file.arrayBuffer()` 回退主线程），导入大乐谱时先触发 UI loading 态让主线程完成一帧绘制再解析，不阻塞点击反馈。

---

## 2. 模块 B：采样内存 LRU + 首屏瘦身 + 真实断网离线（F-03、F-16 ~ F-19）

### B1. 音频采样 LRU 淘汰与移动端内存档位（修复 F-03）
- **文件**：`src/engine/audio/local-sampler.ts`、`src/engine/audio/instrument-engine.ts`、`src/App.vue`
- **改造要求**：
  1. 在 `LocalMultiSampler` 确认并强化 `dispose()`：停止所有声部、清空 `pitchedBuffers` / `layeredBuffers` / `pedalBuffers` / `oneshotBuffers` 引用。
  2. 在 `InstrumentAudioEngine` 中为 `loadedSamplers` 引入 **LRU 缓存策略**（记录每个已加载 `InstrumentId` 的最近访问序号 `lastUsedSeq`）：
     - 最大常驻数 `MAX_RESIDENT_SAMPLERS = 2`（桌面与移动端均适用）；
     - 淘汰时保护当前正在路由中使用的 `primaryInstrument`、以及开启状态下正在使用的 `layerInstrument` / `leftInstrument`；对其余最久未使用的音色调用 `sampler.dispose()` 并从 `loadedSamplers` / `statusMap` 移除。
  3. **移动端低内存优先策略**：检测窄屏或低内存设备（`(typeof navigator !== 'undefined' && (navigator as any).deviceMemory <= 4) || (typeof window !== 'undefined' && window.innerWidth < 1024)`）时，主钢琴 `grand_piano` 仅加载 `medium` 主力度层与踏板采样（不再后台拉取 `soft` 与 `loud` 两层，内存直降约 2/3 至 ~65 MB）；桌面端保持完整三力度层高保真。
  4. 在 `src/App.vue` 挂载 `pagehide` 事件监听（及 `onBeforeUnmount`），页面卸载时调用 `engineRuntime.instrument.dispose()`。

### B2. 砍掉 20.5MB `.woff` 死重 + 精简中文字重（修复 F-16）
- **文件**：`src/main.ts`、`src/style.css`、`vite.config.ts`
- **改造要求**：
  1. **收敛中文字重**：
     - `src/main.ts` 仅保留：
       - `@fontsource-variable/newsreader`
       - `@fontsource-variable/plus-jakarta-sans`
       - `@fontsource/noto-serif-sc/700.css`（砍掉 600，标题统一用 700）
       - `@fontsource/noto-sans-sc/400.css`
       - `@fontsource/noto-sans-sc/600.css`（砍掉 500 和 700，正文 400、强调与按钮 600）
     - 检查 `src/style.css` 与字重类，确保中文 `font-semibold`/`font-bold` 均平滑落到已加载真字重且不触发 Windows 假粗体。
  2. **构建期剥离 `.woff` 遗留 fallback**：
     - 在 `vite.config.ts` 新增一个轻量 Vite 插件（`stripLegacyWoffPlugin()`）：在 `transform` 阶段对来自 `@fontsource` 的 `.css` 移除 `, url(...) format('woff')`（仅保留现代浏览器全支持的 `format('woff2')`），彻底消除构建产物中 **588 个 `.woff` 文件（20.5 MB）**，同时把 `index.css` 体积压缩近一半。
  3. 同步更新 `CREDITS.md` 中列出的字体字重清单。

### B3. 路由懒加载 + 首页剥离 OSMD / ECharts（修复 F-17）
- **文件**：`src/router/index.ts`、`src/views/PracticeView.vue`、`src/views/DashboardView.vue`、`src/components/AssessmentModal.vue`、`src/components/desktop/DesktopEditorialHome.vue`
- **改造要求**：
  1. `src/router/index.ts`：首页 `LibraryView` 保持同步静态导入（确保首屏 0 闪白）；`PracticeView`、`InstrumentView`、`DashboardView`、`RecordingsView`、`SettingsView`、`EarTrainingView` 全部改为动态 `() => import(...)` 路由懒加载。
  2. 为保持抽屉/导航切页流畅，在 `App.vue` 首屏挂载完成后的 `requestIdleCallback`（降级 `setTimeout(..., 2500)`）中静默预热最常用的轻量路由 chunk（**注意**：不要在首屏同步或立即可见阶段预热 `osmd`/`charts`！仅在空闲或用户 hover/点击入口时按需拉取）。
  3. `PracticeView.vue` 中的 `AssessmentModal` 改用 `defineAsyncComponent(() => import('../components/AssessmentModal.vue'))` 异步加载，避免练琴页初始未测评时就加载 `echarts`。
  4. 检查 `DesktopEditorialHome.vue`：确认首页默认首屏（精选 Tab）不静态导入 `echarts` 或 `opensheetmusicdisplay`（若桌面首页的档案 Tab 用到雷达图/热力图，将其内嵌图表子组件同样改为 `defineAsyncComponent` 懒加载，切到档案 Tab 才加载 `charts`）。
  5. **硬验收**：生产预览打开 `/#/` 首屏时，Network 请求中 **不得出现 `osmd-*.js` 与 `charts-*.js`**；首屏总 transfer 体积 `<= 2.2 MB`，`index.css` gzip `<= 120 kB`。

### B4. 兑现“真正断网可用”离线承诺（修复 F-18、F-19）
- **文件**：`vite.config.ts`、`vercel.json`
- **改造要求**：
  1. 在 `vite.config.ts` 的 `VitePWA.workbox.globPatterns` 中纳入离线必需的小体积本地核心资产：
     - 将 `scores/*.mxl`（21 首曲谱共 ~323 KB）、`hero/*.webp`（2 张共 ~143 KB）、`covers/*.webp`（15 张共 ~328 KB）纳入预缓存（如 `globPatterns: ['**/*.{js,css,html,ico,png,svg,mxl,webp}']`），并用 `additionalManifestEntries` 或扩大 `globPatterns` 匹配 `CRITICAL_PRELOAD_FONT_PREFIXES` 对应的首屏关键 `.woff2` 切片纳入预缓存（不把几百个全量 CJK 切片全塞进 precache，只预缓存首屏 12 个关键切片 + 全部 `.mxl` + `hero/covers`）。
  2. 解决字体缓存淘汰（F-19）：将 `runtimeCaching` 中 `.woff2` 拆分为或扩大至：
     - 拉丁变量字体（`newsreader` / `plus-jakarta-sans`）独立缓存桶 `orange-music-latin-fonts-v1`（`maxEntries: 64`），永不被 CJK 切片挤出；
     - CJK 切片缓存桶 `orange-music-cjk-fonts-v1` 的 `maxEntries` 提高至 `600`。
  3. 统一 `vercel.json` 静态媒体缓存头（`/samples/`、`/scores/`、`/covers/`、`/hero/`）为 `max-age=7776000`（90 天），与 Workbox `90 天` 策略保持一致。
  4. **硬验收**：全新浏览器上下文访问一次生产预览 → 等 SW 激活 → 开启离线（offline）→ 刷新页面：首页主视觉图、曲库封面、关键字体全部可见，点开任意 1 首内置曲（含月光第三乐章）均可正常渲染五线谱/简谱/瀑布流。

---

## 3. 模块 C：开源合规清零 + 品牌名彻底清扫 + 演示隔离收口（F-04、F-05、F-06、F-25 ~ F-28）

### C1. 彻底清除 Voxengo IR 与无许可打击乐 MP3（修复 F-04、F-26）
- **文件**：
  - **删除** `public/samples/ir/` 目录下全部 4 个 `.mp3` 与 `VOXENGO_LICENSE.txt`；
  - **删除** `public/samples/percussion/` 目录下全部 12 个来源许可不明的 `.mp3`；
  - 修改 `src/config/audio.ts`、`src/engine/audio/reverb.ts`、`src/engine/audio/instrument-engine.ts`、`src/engine/audio/synth.ts`。
- **改造要求**：
  1. **空间混响全部使用内置纯 TS 双频段物理算法 IR（F-04）**：
     - `src/engine/audio/reverb.ts` 移除对 `/samples/ir/*.mp3` 的默认加载请求，4 档空间（`studio / hall / concert / golden`）100% 由 `generateImpulseResponseData()` 零延迟纯算法生成（微调 4 档预延迟、衰减与扩散参数保持温润木质厅堂质感）；保留 `loadCustomIR(url)` 扩展接口供将来用户自导使用。
     - `LOCAL_IR_FILES` 置空或移除并同步清理相关测试引用（更新 `tests/v03-hifi-audio.spec.ts`）。
  2. **打击乐改用纯 Web Audio 高品质电子/原声鼓组合音（F-26）**：
     - 升级 `PianoSynthEngine.playPercussionSynthVoice()`：预生成一份共享的 0.5s 白噪声 `AudioBuffer`，实现层次分明的 12 槽位打击乐合成（Kick 沉底正弦扫频、Snare 鼓腔三角波+带通响弦噪声、Closed/Open Hi-Hat 高通金属噪声、Clap 多拍延迟噪声、High/Mid/Low Tom 音高包络扫频），零外部音频依赖、零版权风险、零加载延迟。
     - `InstrumentAudioEngine` 对 `percussion` 音色直接走合成鼓引擎，立刻标记 `ready`（不再 fetch `/samples/percussion/*.mp3`），`LOCAL_SAMPLE_PACKS` 移除 `percussion` 网络文件列表。
     - 同步更新 `tests/v024-local-samples-and-hotfix.spec.ts` / `tests/v03-hifi-audio.spec.ts` 中对 `percussion` 磁盘文件与 `LOCAL_IR_FILES` 的旧断言，改为断言纯算法混响与合成鼓组正常发声。

### C2. 品牌红线彻底清扫（修复 F-25）
- **文件**：`src/config/audio.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`、`tests/v080-audit-hardening.spec.ts`
- **改造要求**：
  1. 替换全部漏网品牌名：
     - `src/config/audio.ts:332`：`Warm Rhodes` → `Warm Electric Piano`
     - `src/i18n/zh-CN.ts:435,439`：`Rhodes 温暖电钢` → `经典温暖电钢`；`TR-808 节奏鼓` → `电子节奏鼓组`
     - `src/i18n/en-US.ts:435,439`：`Classic Rhodes` → `Warm Electric Piano`；`TR-808 Kit` → `Classic Drum Kit`
  2. 将 `tests/v080-audit-hardening.spec.ts` 的品牌守卫扫描正则扩展为完整商业品牌词表：`/\b(yamaha|steinway|kawai|roland|rhodes|tr-?808|nord|korg|pearl\s*river)\b/i`，全扫 `src/**` 与 `vite.config.ts` 确保 **0 命中**。

### C3. 开源许可、署名与第三方 Notice 全面合规（修复 F-05、F-06、F-26、F-28）
- **文件**：`package.json`、`src/config/app.ts`、`CREDITS.md`、`public/LICENSE.txt`（新建）、`public/CREDITS.md`（同步副本）、`public/THIRD_PARTY_NOTICES.txt`（新建）、`src/components/desktop/DesktopEditorialHome.vue`、`src/views/SettingsView.vue`
- **改造要求**：
  1. `package.json`：移除 `"private": true`（或补充 `"license": "AGPL-3.0-or-later"`，版本升 `"0.9.0"`，补 `"repository"` 字段占位/配置）。
  2. **重写 `CREDITS.md`（同步版本 `v0.9.0`）**：
     - 顶部添加版权归属声明：`Copyright (c) 2026 Orange Music Contributors`；
     - 音频段删除 Voxengo 与 Tone.js 鼓组，改写为「内置纯算法立体声卷积混响（Original AGPL-3.0）」与「内置 Web Audio 合成打击乐（Original AGPL-3.0）」；保留 Salamander Grand Piano V3 (CC-BY 3.0, Alexander Holm) 与 FluidR3_GM (MIT, Frank Wen)；
     - 曲谱段**逐仓如实署名**：明确区分 `ya-luotao/dacapo`（MIT）、`EndeavorYen/Rexiano`（**GPL-3.0**，兼容 AGPL-3.0，附协议链接）、`musetrainer/library`（上游标注 Public Domain MusicXML 公共领域曲谱，无独立开源 LICENSE 文件）；
     - 字体段更新为实际打包字重（Newsreader Variable、Plus Jakarta Sans Variable、Noto Serif SC 700、Noto Sans SC 400/600，均 SIL OFL 1.1）。
  3. **随 `dist/` 发布合规文档**：
     - 创建 `public/LICENSE.txt`（项目 AGPL-3.0 全文 + 顶部版权行）；
     - 创建 `public/THIRD_PARTY_NOTICES.txt`（汇总 Salamander CC-BY 3.0、FluidR3_GM MIT、Rexiano GPL-3.0、OSMD BSD-3-Clause、Apache ECharts Apache-2.0 NOTICE、SIL OFL 1.1 字体协议要点与 AIC CC0 馆藏说明）；
     - 将最新 `CREDITS.md` 同步到 `public/CREDITS.md`（确保 `dist/` 内含 `LICENSE.txt`、`CREDITS.md`、`THIRD_PARTY_NOTICES.txt`）。
  4. **修正 UI 页脚错误署名并补源码/合规链接**：
     - `DesktopEditorialHome.vue` 页脚 04 行中英文文案：**删除不存在的 `VSCO2 CE (CC0)`、`Voxengo` 与 `Mutopia`**，如实写清本地采样（Salamander Grand Piano V3 CC-BY 3.0 & FluidR3_GM MIT）、纯算法厅堂混响、芝加哥艺术博物馆 CC0 封面、公共领域古典曲谱，并提供直达 `/LICENSE.txt`、`/THIRD_PARTY_NOTICES.txt` 与可配置源码仓库链接（`APP_CONFIG.repoUrl`，设置页「关于与开源合规」同步展示）。

### C4. 演示报告统计彻底隔离 + 设备连接错误文案 i18n 化（修复 F-27、F-28）
- **文件**：`src/stores/library.ts`、`src/stores/device.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **演示报告统计隔离（F-27）**：
     - 在 `src/stores/library.ts` 新增 `realReports = computed(() => reports.value.filter((r) => !r.isDemo))`；
     - 将 `latestReport`、`averageDimensions`、`totalPracticeMinutes`、`consecutiveDays`、`activityByDay` 全部改为基于 `realReports` 计算（确保模拟演示测评绝对不会污染个人雷达图、累计练琴时长、连续练琴天数、热力图和最新真实成绩）。
     - 若用户仅有演示记录（`hasDemoOnlyData === true`）而尚无真实记录，首页/档案卡片正常展示空态引导或明确标识演示预览，不伪造真实战绩。
  2. **设备错误文案友好化与全 i18n（F-28）**：
     - 在 `src/stores/device.ts` 编写 `mapDeviceError(err: unknown, kind: 'ble' | 'usb')`：根据标准异常名（`NotFoundError` 用户取消、`NotAllowedError` 权限被拒、`SecurityError` 需 HTTPS、`NotSupportedError` 浏览器不支持）映射 `useMessages().devices` 中英文友好提示；原始 `err.message` 仅通过 `console.warn` 输出，不再直接渲染进 `DeviceConnectModal.vue`；消除第 213 行硬编码中文字符串。

---

## 4. 验收与自检清单（开发完成必须全部执行并贴出实证）

1. **类型检查与构建**：
   - `npm run build` 零错误通过；
   - 核查 `dist/assets/*.woff` 数量必须为 **`0`**；
   - 核查 `dist/` 包含 `LICENSE.txt`、`CREDITS.md`、`THIRD_PARTY_NOTICES.txt`；
   - 核查 `dist/samples/ir` 与 `dist/samples/percussion` 已彻底移除。
2. **全量单元测试**：
   - `npm run test` 全绿；
   - 新增 `tests/v090-core-perf-compliance.spec.ts` 覆盖：
     - F-01：长曲连续漏 3 步后自动重对齐、只弹右手不崩 0 分；
     - F-07：测评激活时 CC64 踏板双击不发射 `restart`；
     - F-08 / F-09：只弹 3 个音总分 ≤20 分；速度偏离 ±25% 总分 ≤86 分且不给 5★；
     - F-12 / F-13：A-B 跨度 >32 小节视窗锁定循环区间；单手/选段时 `currentGlobalStepIndex` 与全曲步进精确一致；
     - F-14 / F-31：`octave=99` / `octave=-9` 不产出非法 MIDI、`division=0` 报错、`<transpose>` 生效；
     - F-03：采样器超过 `MAX_RESIDENT_SAMPLERS=2` 时正确触发 LRU 淘汰并调用 `dispose()`；
     - F-25：品牌词表全扫 `src/**` + `vite.config.ts` 0 命中；
     - F-27：`isDemo: true` 报告完全排除于 `latestReport / averageDimensions / totalPracticeMinutes / consecutiveDays / activityByDay`；
     - F-28：BLE/USB 原始 `Error('GATT internal foo')` 不会透出到 `bleError / usbError`。
3. **真实浏览器构建产物实测（`npm run preview`）**：
   - 打开 `/#/` 首屏：确认 Network 中**未下载 `osmd-*.js` 与 `charts-*.js`**，记录首屏总 transfer 体积与 `index.css` gzip 体积；
   - 201 小节月光第三乐章：测试「五线谱 → 瀑布流 → 五线谱」切换耗时（确认无 1–2s 冻结）；
   - 离线验证：访问首页等 SW 激活后切 Offline 刷新，确认主视觉图、封面、关键字体与点开内置乐谱均可正常显示。

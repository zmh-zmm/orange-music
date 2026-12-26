# Orange Music v1.0.0 开发任务书：单条录音导出（MIDI / WAV / 可选视频）+ GitHub Actions CI 工作流

> **定位与背景**：本项目 `v0.9.3` 已完成核心引擎、离线 PWA、开源合规与双端设计精修（23/23 测试文件、147 用例全绿）。本任务书补齐原定路线图的最后一项功能缺口——**单条录音多格式纯前端离线导出（`.mid` / `.wav` / 可选 `.webm|.mp4` 瀑布流视频）** 以及 **GitHub Actions CI 自动化质检工作流**，正式将项目推入 **`v1.0.0`** 准发布状态。
>
> **核心原则**：100% 零后端、零新增第三方付费或臃肿依赖（纯 TypeScript + 原生 Web Audio `OfflineAudioContext` + 原生 `Canvas` / `MediaRecorder`），完全离线可用。

---

## 0. 必须严守的不可破坏红线

1. **零新增 `dependencies`**：导出引擎全部用纯 TypeScript 与浏览器标准 API 实现，不引入 `ffmpeg.wasm`、`lamejs`、`midi-writer-js` 等重型/第三方依赖，保持包体轻盈与协议纯净（AGPL-3.0）。
2. **不回退 `v0.9.0 ~ v0.9.3` 全部成果**：
   - 保持 `dist/assets/*.woff` 为 `0`、首页不拉取 `osmd`/`charts`、品牌词表 0 命中、统一 `.overlay-scrim` 与 `.focus-ring`、移动端触控热区与无小太阳规则、根目录清爽（不留临时脚本）。
3. **禁止“敬请期待”假按钮**：视频导出按真实浏览器能力探测（`detectVideoExportSupport()`），支持则完整可导出且可随时取消；不支持的环境（如部分旧版移动浏览器）明确说明原因并引导使用 `.wav` / `.mid`。
4. **正式升版至 `v1.0.0`**：同步更新 `package.json`（`1.0.0`）、`src/config/app.ts`（`v1.0.0`）、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md`。

---

## 1. 模块 A：纯 TS 标准 MIDI 文件导出（`.mid`）

- **新建文件**：`src/engine/export/midi-exporter.ts`（纯 TS，零 Vue/DOM 依赖）
- **改造要求**：
  1. 导出核心函数：
     - `encodeVlq(value: number): number[]`（标准 MIDI 可变长度数值编码）
     - `exportRecordingToMidiBytes(session: RecordingSession): Uint8Array`
     - `sanitizeExportFilename(rawTitle: string, ext: string): string`（清理非法文件名字符、防空文件名、保留中英文可读性）
  2. **标准 SMF 规范实现**：
     - 合理按事件中是否包含多条 `trackId`（如双轨自由叠录 Track 1 & Track 2）输出标准 **SMF Format 1**（Track 0 放 Tempo + Track Name Meta，其余每轨独立 `MTrk`）或 Format 0，PPQ 固定 `480` ticks/quarter；
     - 写入 Tempo Meta（`FF 51 03`，基于 `session.detectedBpm || session.targetBpm || 90` 换算微秒/拍）；
     - 写入 GM Program Change（`grand_piano -> 0`、`electric_piano -> 4`、`strings -> 48`、`organ -> 16`、`celesta -> 8`；`percussion` 映射至标准打击乐通道 Channel `9`）；
     - 将 `session.events` 按 `offsetMs` 排序，精准换算为 delta-ticks；支持 `noteOn`、`noteOff` 与 `cc`（CC64 延音踏板）；
     - **悬空音符保护**：若录音末尾存在未闭合的 `noteOn`，在 `durationMs` 处自动补发 `noteOff` 并重置 CC64 = 0，避免导入 DAW 后出现永久长音；
     - 每轨末尾严格写入 `00 FF 2F 00`（End of Track）与准确的 `MTrk` 字节长度。
  3. **零损闭环要求**：导出的 `.mid` 字节流直接喂给项目自带的 `parseMidiToScore()`（`src/engine/score/midi-parser.ts`）必须能够成功解析并还原正确音符数量与音高。

---

## 2. 模块 B：纯前端离线高保真 WAV 音频导出（`.wav`）

- **新建文件**：
  - `src/engine/export/wav-encoder.ts`（纯 TS，零 DOM 依赖）
  - `src/engine/export/wav-exporter.ts`（基于 `OfflineAudioContext` 离线渲染）
- **改造要求**：
  1. **`wav-encoder.ts`（纯函数编码器）**：
     - `encodePcmToWav(left: Float32Array, right: Float32Array, sampleRate: number): Uint8Array`
     - 标准 44 字节 RIFF/WAVE 头（PCM Format = `1`、2 声道立体声、16-bit、正确 `byteRate` / `blockAlign` / `dataSize`）；
     - 输出前应用温和防削波软限幅（`Math.tanh` / peak normalize ≤ 0.96），避免和弦密集叠加出现数字爆音。
  2. **`wav-exporter.ts`（高保真离线渲染管线）**：
     - `export const MAX_EXPORT_DURATION_MS = 10 * 60 * 1000;`（防超长录音 OOM，超过时截取至 10 分钟或清晰提示）；
     - `renderRecordingToAudioBuffer(session: RecordingSession, options?: { sampleRate?: number; onProgress?: (pct: number) => void }): Promise<AudioBuffer>`（**抽离为可复用的核心渲染函数，供 WAV 导出与视频导出共用！**）；
     - `exportRecordingToWavBlob(session: RecordingSession, options?: { sampleRate?: number; onProgress?: (pct: number) => void }): Promise<Blob>`；
     - **离线音频还原细节**：
       1. 创建 `OfflineAudioContext(2, totalFrames, sampleRate)`（默认 `44100` Hz，总时长 = `session.durationMs / 1000 + 2.4s` 留足混响与制音余韵）；
       2. 统计录音涉及到的 `InstrumentId` 及所需采样点：
          - 对真实采样乐器（`grand_piano` 优先取 `medium` 核心层以兼顾速度与内存，`electric_piano / strings / organ / celesta` 取对应本地包），通过 `safeFetchArrayBuffer()` 加载并解码至离线上下文，用 `findNearestSampleMidi()` + `computePitchPlaybackRate()` + `computeVelocityGainAndCutoff()` + `computePlayerStereoPan()` 调度精准起止音符；
          - 对 `percussion` 或任一采样加载失败（如离线未缓存某冷门音色）时，**无缝降级为内置离线物理谐波/鼓组合音**，确保任何网络条件下 100% 导出成功且有真实饱满声音；
       3. 完整还原 **CC64 延音踏板状态机**：踏板踩下期间不立刻截断 `noteOff`，延后至踏板抬起（或同音重击/曲末）再执行平滑指数衰减释放；
       4. 接入 `generateImpulseResponseData()`（来自 `src/engine/audio/reverb.ts`）构建离线并行 Dry/Wet 立体声卷积混响（读取 `session.instrumentMeta?.reverbPreset ?? 'studio'` 与 `reverbWet ?? 0.22`），末端挂温和 `DynamicsCompressorNode`；
       5. 渲染完成后返回 `AudioBuffer`，由 `encodePcmToWav()` 封装为 `Blob('audio/wav')`。

---

## 3. 模块 C：纯前端瀑布流演奏视频导出（`.webm` / `.mp4`，能力探测 + 可随时取消）

- **新建文件**：`src/engine/export/video-exporter.ts`
- **改造要求**：
  1. **真实能力探测**：
     - `detectVideoExportSupport(): { supported: boolean; mimeType: string | null; ext: 'webm' | 'mp4' }`
     - 按优先级检测 `MediaRecorder.isTypeSupported(...)` 与 `HTMLCanvasElement.prototype.captureStream`：
       - `'video/webm;codecs=vp9,opus'`
       - `'video/webm;codecs=vp8,opus'`
       - `'video/mp4;codecs=avc1.42E01E,mp4a.40.2'`
       - `'video/webm'` / `'video/mp4'`
  2. **1280×720 演出级瀑布流视频渲染与音画合流**：
     - `exportRecordingToVideoBlob(session: RecordingSession, options: { title: string; signal?: AbortSignal; onProgress?: (phase: 'audio' | 'recording', pct: number) => void }): Promise<{ blob: Blob; ext: 'webm' | 'mp4' }>`
     - **流程**：
       1. 先调用模块 B 的 `renderRecordingToAudioBuffer(session)` 离线烘好高保真立体声音频（`phase: 'audio'`，约 1–2 秒）；
       2. 将 `session.events` 预处理成带精准 `startSec / endSec / midi / velocity / trackId` 的可视化音符数组；
       3. 创建 `1280×720` Canvas，每帧绘制：
          - 深邃暗色演出底板 `#13161F` + 顶栏极简橙色圆环标识、`Orange Music`、曲名与实测 BPM / 星级（自由即兴显示音色）；
          - 按 `currentSec` 精准渲染下落音符条（自动根据 `midi >= 60` 或 `trackId` 区分暖琥珀 `#F59E0B` 与天青 `#38BDF8`，带圆角、命中线双侧光晕与时间进度细条）；
          - 底部绘制 88 键（或贴合实弹音域的宽幅）立体钢琴键盘，随正在发声的音符实时点亮对应白键/黑键；
       4. 使用独立临时 `AudioContext` + `MediaStreamAudioDestinationNode` 播放刚才烘好的 `AudioBuffer`（**不连 `ctx.destination` 保持静默高速/不打扰，或仅静音输出给流**），将 `canvas.captureStream(30)` 的视频轨与音频流轨合成 `MediaStream` 喂给 `MediaRecorder`（约 `3.5 Mbps` 清晰码率）；
       5. **完整取消与资源清理**：监听 `AbortSignal`；无论正常完成、用户点取消还是报错，**必须**取消 `requestAnimationFrame`、停止 `BufferSource`、停止所有 `MediaStreamTrack`、关闭临时 `AudioContext` 与 `MediaRecorder`，零内存/音轨泄漏。

---

## 4. 模块 D：`/recordings` 导出交互面板与安全下载工具

- **涉及文件**：
  - `src/engine/export/download.ts`（新建：`downloadBlobSafely(blob, filename)`，延迟 `1000ms` 释放 `URL.createObjectURL`）
  - `src/components/RecordingExportSheet.vue`（新建：基于 `BottomSheet.vue` 的导出抽屉/居中弹窗）
  - `src/views/RecordingsView.vue`
  - `src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. 在 `RecordingsView.vue` 每张演奏卡片的底部操作栏新增「导出」按钮（`Download` 图标；移动端 `w-10 h-10` 图标按钮、桌面端 `h-10 px-3.5` 带文字轻按钮，接入 `.focus-ring` 与 `press-feedback`，确保不拥挤、热区 ≥ 40px）。
  2. 点击打开 `RecordingExportSheet.vue`（复用 `BottomSheet.vue`，自动享有 `.overlay-scrim` 与桌面居中缩放/手机上滑动效）：
     - 头部摘要：曲目名称（按当前语言本地化）、录音时长、音符事件数、音色/混响信息；
     - **选项 1：导出标准 MIDI（`.mid`）**——秒级生成下载，附一行说明「可导入编曲软件或回导至 Orange Music 查看谱面」；
     - **选项 2：导出无损音频（`.wav`）**——离线真实采样渲染，导出中按钮显示进度态（防重复点击），完成后触发下载并弹成功 Toast；
     - **选项 3：导出瀑布流视频（`.webm` / `.mp4`）**——显示 720p 音画同步瀑布流说明；录制期间显示实时进度条（阶段文案：`渲染音频中…` → `录制视频中 XX%`）与显眼的「取消导出」按钮；若 `detectVideoExportSupport().supported === false`，按钮置灰并显示清晰的浏览器兼容说明（提示改用 WAV/MIDI）。
  3. 当有导出任务进行中时，拦截关闭面板误触（或关闭时自动触发 `AbortController.abort()` 安全中止并提示已取消）；所有文案完整双语化（`zh-CN.ts` & `en-US.ts`）。

---

## 5. 模块 E：GitHub Actions CI 工作流与 `v1.0.0` 发布就绪

- **新建文件**：`.github/workflows/ci.yml`
- **改造要求**：
  1. 编写标准、极简、高含金量的 CI 工作流 `.github/workflows/ci.yml`：
     - 触发条件：`push`（`main`、`master`）与 `pull_request`；
     - 启用 `concurrency`（同分支新提交自动取消旧流水线）；
     - `ubuntu-latest`，`actions/checkout@v4` + `actions/setup-node@v4`（`node-version: 22`，`cache: npm`）；
     - 依次执行：
       1. `npm ci`
       2. `npm run test`
       3. `npm run build`
       4. **发布质量门禁（Inline shell check）**：验证 `dist/assets/*.woff` 数量为 `0`，且 `dist/LICENSE.txt`、`dist/CREDITS.md`、`dist/THIRD_PARTY_NOTICES.txt` 全部存在。
  2. **全仓同步至 `v1.0.0`**：
     - 更新 `package.json`（`"version": "1.0.0"`）、`src/config/app.ts`（`version: 'v1.0.0'`）、`CREDITS.md` & `public/CREDITS.md`（`v1.0.0`）、`README.md`（更新至 `v1.0.0`，新增「录音多格式导出 `.mid/.wav/.webm`」与「GitHub Actions CI」特性说明）、`docs/dev-history/README.md`（补录 `v1.0.0` 条目）。

---

## 6. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **构建、门禁与全量单测**：
   - `npm run build` 零错误通过，`dist/assets/*.woff` 仍为 `0`，`dist/` 含全部合规文件，`package.json` `dependencies` 零新增；
   - `npm run test` 全绿；新增 `tests/v100-export-and-ci.spec.ts` 覆盖：
     - **MIDI 闭环测试**：构造含双手音符 + CC64 延音踏板 + 双轨（Track 1/2）与悬空 `noteOn` 的 `RecordingSession` → `exportRecordingToMidiBytes()` 校验 `MThd` / `MTrk` 头合法性 → 直接喂给 `parseMidiToScore()` 成功无损回读音符与音高！
     - **WAV 编码器测试**：`encodePcmToWav()` 输出合法 `RIFF / WAVE / fmt / data` 头、精确字节长度、超幅值输入不溢出 `[-32768, 32767]`；
     - **文件名清洗 & 视频能力探测测试**：`sanitizeExportFilename()` 清除非法路径字符；无 `MediaRecorder` 环境下 `detectVideoExportSupport()` 安全返回 `{ supported: false, mimeType: null }` 不抛错；
     - **组件交互测试（`@vue/test-utils`）**：挂载 `RecordingExportSheet.vue`，验证展示 3 项导出选项、点击 MIDI 触发导出回调、不支持视频环境时清晰降级不报错；
     - **CI & 版本校验**：验证 `.github/workflows/ci.yml` 存在且含 `npm run test` 与 `npm run build`，版本统一为 `1.0.0` / `v1.0.0`。
2. **真实浏览器实测（`npm run preview`）**：
   - 打开 `/recordings`（桌面 1440×900 与手机 390×844，亮/暗双主题）：
     - 确认每张录音卡片操作栏排版清爽无溢出，「导出」按钮触控热区 ≥ 40px；
     - 点击「导出」打开 `RecordingExportSheet`，实测点击导出 `.mid`、`.wav`（验证生成非空 Blob 且控制台零报错）与 `.webm` 视频导出（验证进度推进与「取消导出」安全中止释放资源）；
     - 确认无音频泄漏、无未清理定时器或控制台报错。

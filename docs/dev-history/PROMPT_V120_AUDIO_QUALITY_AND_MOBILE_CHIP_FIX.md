# Orange Music `v1.2.0` 任务书：音乐厅音质底层大升级（A 方案第一棒）+ 手机筛选胶囊撕裂修复

> **定位**：A 方案两棒冲刺的 **第一棒（`v1.2.0`）**——先彻底解决真人实测暴露的「C4 以下低音发闷发糊、96kbps MP3 塑料感、电钢等副音色稀疏拉音、现代手机被砍单层力度、手机端筛选胶囊 GPU 瓦片撕裂」，并把声学引擎 API 整理干净，为第二棒（`v1.2.1` 琴房内 `乐器台 | 混音台` + Web MIDI Out 外接真 VST）打好地基。

---

## 0. 必读红线与环境约束

1. 先完整阅读项目根目录 `AGENTS.md`，严格遵守独立开源（AGPL-3.0）、零商业钢琴品牌、零付费墙、零后端纯前端离线 PWA 约束。
2. **测评模式绝对静音红线不可松动**：任何新增的释键采样（Release Samples）、踏板机械音、真实大厅 IR 混响、自定义 EQ 调节，均必须位于底层硬静音锁（`assessmentHardMute` / `masterGain = 0`）之前，测评模式下绝对 0 漏声。
3. **iOS Safari 解码兼容红线**：
   - 所有音频采样与真实 IR 统一使用 **同源本地 `.mp3`（44.1 kHz 立体声，LAME 编码并保留标准 gapless header，裁剪开头多余静音 `< 2ms`）**；
   - **严禁使用 `.ogg` / `.webm` Opus**（iOS Safari `decodeAudioData` 不支持）；**严禁使用未裁剪 priming delay 的 `.m4a` AAC**（会引入 ~44ms 按键延迟）。
4. **零冗余生产依赖**：本机未全局安装 `ffmpeg` CLI，转码采样时可使用临时 `npx` / `ffmpeg-static` / Python 脚本处理本地资产，**严禁将 `ffmpeg-static` 等转码工具写入 `package.json` 的 `dependencies` 或 `devDependencies`**，转码完毕后清理临时目录。
5. **合法开源署名底线**：所有重制后的采样和新增真实音乐厅 IR 必须来自明确可再分发的开源免费源（CC0 / CC-BY / MIT），并在 `CREDITS.md`、`public/CREDITS.md` 与 `public/THIRD_PARTY_NOTICES.txt` 中精确登记来源、作者与协议；若某个 IR 来源无法核验清晰许可，必须更换可核验开源源。

---

## 1. 模块一：音源资产重制与合规升级（`public/samples/`）

### 1.1 三角大钢琴（`public/samples/grand_piano/`）：彻底告别 96kbps 闷糊
- **现状痛点**：现有 88 个 `.mp3` 全是 `96 kbps` 极限压缩（总计 6.58 MB），导致 `A0–B3`（C4 以下）粗铜弦泛音严重涂抹、发闷发虚，且缺少释键机械声。
- **目标规格**：
  1. 从开源无损源 **Salamander Grand Piano V3（Alexander Holm，CC-BY 3.0）**（例如 GitHub `sfzinstruments/SalamanderGrandPiano` 或官方 Archive.org 48kHz/24-bit FLAC 原始发行包）重新精选并转码：
     - **3 力度层**：从原版 16 层中拉大动态对比，建议选用 **`v3`（`soft`，极轻柔润）、`v9`（`medium`，饱满均衡）、`v15`（`loud`，明亮有金属槌击感）**；
     - **29 个全音域采样点**（保持现有 `A0, C1, Ds1, Fs1 ... A7` 小三度映射，确保路径与测试兼容）；
     - **编码规格**：统一使用 **LAME 192 kbps（或 VBR V1，平均 ≥ 192 kbps）44.1 kHz 立体声 `.mp3`**，精确裁剪文件头部多余静音（保留 `< 2ms` 自然起音，防止弹琴延迟感），并保持 `A0–B3` 低音区 **9–11 秒完整自然衰减尾韵**（无生硬截断、无削波失真）。
  2. **补齐真实释键声 / 制音毡回落声（`public/samples/grand_piano/release/`）**：
     - 从 Salamander Grand Piano V3 原包自带的 release / harmonics 采样中精选 **6–8 个代表音区**（如 `C1.mp3, C2.mp3, C3.mp3, C4.mp3, C5.mp3, C6.mp3`），转码为 160–192 kbps 立体声 MP3（整组释键样本合计 `<= 0.8 MB`）。
  3. 保留并同步升级 `pedals/down.mp3`（192 kbps，干净克制的机械踏板共鸣）。

### 1.2 真实开源音乐厅实录 IR（`public/samples/ir/`）：替代白噪声算法混响
- 从可核验开源许可的脉冲响应库（如 **OpenAIR — Open Acoustic Impulse Response Library (CC-BY / CC0)** 或 **Fokke van Saane / EchoThief 明确开源许可 IR**）精选 **4 个干湿层次清晰、无底噪的真实厅堂实录 IR**，分别对应现有 4 档空间预设：
  - `public/samples/ir/studio.mp3`（木质琴房 / 干燥温暖近场，尾音 ~0.8–1.0s）
  - `public/samples/ir/hall.mp3`（中型演播厅 / 室内乐厅，尾音 ~1.4–1.6s）
  - `public/samples/ir/concert.mp3`（大型音乐厅，尾音 ~2.0–2.3s）
  - `public/samples/ir/golden.mp3`（宏大金色大厅，尾音 ~2.8–3.3s）
- 统一裁剪无效前置死静音、峰值归一化至 `-1 dBFS`、转码为 **192 kbps 44.1 kHz 立体声 `.mp3`**（4 个文件合计 `<= 450 KB`）。
- 现有纯 TS 算法混响（`generateImpulseResponseData`）保留作为真实 IR 异步加载前或极端离线异常时的无缝兜底。

### 1.3 4 款副音色采样点加密（`electric_piano` / `strings` / `organ` / `celesta`）
- **现状痛点**：目前每种只有 9 个采样点（每隔 6 个半音 1 个），拉 3 个半音导致明显“电子塑料味”。
- **目标规格**：从开源 **FluidR3_GM（Frank Wen，MIT）** 扩展至 **17 个采样点（每 3 个半音 1 个：`C2, Ds2/Eb2, Fs2/Gb2, A2, C3, ... C6`）**，转码为 **160 kbps 44.1 kHz 立体声 `.mp3`**（每套控制在 `0.6–1.4 MB`），更新 `src/config/audio.ts` 中对应的 `LOCAL_SAMPLE_PACKS` 映射。

### 1.4 静态清单与总体积预算
- 升级 `public/samples/manifest.json` 至 **`version: 3`**，完整登记 `grand_piano.release` 与顶层 `ir`（`studio / hall / concert / golden`）以及加密后的 4 款副音色音高映射。
- 全量 `public/samples/` 磁盘总体积严格控制在 **`<= 20 MB`**（目标 13–17 MB，单文件均 `< 350 KB`，对 Cloudflare Pages 零压力），且仍走 Workbox `runtimeCaching` 按需缓存，**禁止**把 `/samples/*.mp3` 塞进首屏 `globPatterns` 预缓存。

---

## 2. 模块二：声学母带与 DSP 引擎彻底重构（核心救活 C4 以下低音）

### 2.1 母带 EQ 重校（停止污染 C4 以下低频 + 为第二棒混音台预留接口）
修改 `src/config/audio.ts` 与 `src/engine/audio/instrument-engine.ts`：
1. **重构 `PIANO_TONE_PROFILE_EQ`**：
   - 新增专属低中频浑浊清理段（`mudCutDb`：`230 Hz`, `Q = 1.6`），彻底消除 C4 以下纸箱共振感；
   - 三档音色性格重新标定（不再在 `165 Hz` 盲目抬高低频，不再在 `3.1 kHz` 挖掉击弦清晰度）：
     - `balanced`（默认均衡）：`lowShelfDb: 0.0`, `mudCutDb: -1.2`, `midPeakDb (2800 Hz, Q=1.1): +0.4`, `highShelfDb (7500 Hz): +0.5`
     - `warm`（温润）：`lowShelfDb: +0.6`, `mudCutDb: -0.8`, `midPeakDb: -0.6`, `highShelfDb: -2.0`
     - `bright`（明亮）：`lowShelfDb: -0.4`, `mudCutDb: -1.6`, `midPeakDb: +1.2`, `highShelfDb: +2.2`
   - 在母带最前端增加一个温和的超低频高通滤波器（`subHighpass`: `36 Hz`, `Q = 0.7`），滤除无用次声波能量，让低音更紧实不轰鸣。
   - **取消踩踏板时暴力 `+1.0 dB` 低频增益**：改为极克制的 `+0.25 dB` 低频共鸣微调，不再让左手踩踏板瞬间发糊。
2. **为第二棒（`v1.2.1` 混音台）预留干净引擎 API**（纯 TS，零 Vue 依赖）：
   - `setCustomEqOffset(offset: { lowDb: number; midDb: number; highDb: number })` / `getCustomEqOffset()`（范围安全钳制在 `[-6, +6] dB`，在当前 `toneProfile` 基准上叠加，并实时平滑 `setTargetAtTime` 更新）；
   - `setChannelGains(gains: Partial<{ primary: number; secondary: number; track1: number; track2: number }>)` / `getChannelGains()`（默认均为 `1.0`，安全范围 `[0, 1.5]`，在 `noteOn` 按 `channelId` / `voice.role` 生效，且支持正在发声的实时 `setGainScale`）；
   - `setMechanicalNoiseLevels(opts: Partial<{ releaseGain: number; pedalGain: number }>)` / `getMechanicalNoiseLevels()`（控制释键声与踏板机械声比例，默认 `releaseGain: 0.55`, `pedalGain: 0.5`）；
   - `getMasterPeakLevels(): { left: number; right: number }`（基于母带末端的轻量立体声 `ChannelSplitter + 2x AnalyserNode` 读取实时峰值，静音锁开启时恒返回 `{ left: 0, right: 0 }`，供第二棒混音台直接绘制电平表）。

### 2.2 恢复击弦瞬态、分音域清晰度与真实释键声（`src/engine/audio/local-sampler.ts` & `piano-acoustics.ts`）
1. **起音淡入缩短**：将 `voiceGain` 起音线性淡入从 `3 ms` 改为 **`0.4 ms`（`now + 0.0004`）**，防零点爆音的同时完整保留低音琴槌敲弦瞬间的结实颗粒感。
2. **重校 `computeVelocityGainAndCutoff(velocity, gainScale, hasMultiVelocity, midi?)`**：
   - 当 `hasMultiVelocity === true` 时：中强力度（`velocity >= 60`）截止频率放宽至 **`16000–20000 Hz`**（近乎透明直通），避免把低音铜弦的高次金属泛音切死；仅在极轻触键（`velocity < 50`）温和柔化至 `4800–12000 Hz`；
   - 低音区（`midi < 60`）在同样力度下给予更宽松的高频通透窗口，绝不比中音区更闷。
3. **接入真实释键机械声（Release Samples）**：
   - `LocalMultiSampler` 支持加载 `spec.releaseSamples`（在 Phase 2 后台与踏板一起静默载入，不拖慢首响）；
   - 当 `grand_piano` 琴键正常释放（`!immediate && !releaseSpec.undamped`）且按住时长 `>= 0.06s` 时，自动查找最近音区 release buffer，按 `velocity`、按住时长衰减系数与 `releaseNoiseGain` 极克制地叠加一层真实制音毡落弦声（峰值增益严格限制在 `0.015–0.11` 之间，绝不突兀抢戏，且走同一条母带静音硬锁）。
4. **Phase 1 优先解码核心演奏音区**：
   - `loadLayeredInstrument()` 加载 `medium` 层时，优先按距 `C4 (MIDI 60)` 从近到远排序任务队列，让 `C2–C6` 核心常用音区在 ~0.5 秒内率先就绪，最大程度避免用户刚打开网页秒弹时误听到兜底电子合成器。

### 2.3 真实音乐厅 IR 混响与清理低频泥浆（`src/engine/audio/reverb.ts`）
1. 将混响湿声后置高通 `wetHighpass` 截止频率从 `135 Hz` 提升至 **`280 Hz`**（确保 C4 以下低音干爽清晰，不混入混响泥浆），低通 `wetLowpass` 微调至 **`6200 Hz`** 保留音乐厅空气泛音。
2. `StereoConvolutionReverb` 新增真实 IR 优先加载机制：
   - 切换或初始化非 `'dry'` 预设时，先立刻用缓存好的真实 IR 或算法 IR 无爆音工作，同时异步拉取 `/samples/ir/{preset}.mp3` 并解码缓存；解码成功后通过已有的 **双 Convolver A/B 45ms 无爆音交叉淡变** 无缝切入真实大厅 IR；
   - 离线失败或测试无网络时，静默保持算法 IR 零报错。
3. 将 `M1 独奏钢琴` 默认混响湿声从 `0.22` 调整为 **`0.18`**（`studio` 琴房），直达声更贴耳纯正。

### 2.4 放宽压限与软削波 + 解除现代手机单层力度枷锁
1. **`DynamicsCompressorNode`（`instrument-engine.ts`）**：
   - `threshold`: `-11 -> -4 dB`、`knee`: `24 -> 18 dB`、`ratio`: `2.2 -> 1.8`、`attack`: `0.015s`、`release`: `0.22s`，只在大动态极限峰值保护不破音，平时零染色、不再把左手低音和弦压扁。
2. **`createSoftClipperCurve()`**：起效门槛从 `0.84` 提升至 **`0.94`**，平时完全线性透明。
3. **解除手机/平板单层力度降级**：
   - 修改 `isLowMemoryOrMobileDevice()`：移除 `window.innerWidth < 1024` 粗暴判断，仅当 `typeof navMem === 'number' && navMem <= 2` 时才降级单层力度；现代 4GB–16GB 手机和平板全部正常加载 3 力度层！

### 2.5 离线 WAV / 视频导出全链路同步（`src/engine/export/wav-exporter.ts`）
- 修复离线导出此前只读取单一 `medium` 层的问题：离线渲染 `grand_piano` 时，同样按 `resolveVelocityLayerMix` 加载所需力度层并做等功率混合；
- 复用全新的 4 段母带 EQ（含 `36 Hz` 超低频高通与 `230 Hz` 浑浊清理）、`280 Hz` 混响高通、优先加载 `/samples/ir/{preset}.mp3` 真大厅 IR（失败回退算法 IR）、以及 `-4 dB / 1.8:1` 宽松压限，确保实时演奏与导出音频听感高度一致。

### 2.6 内存健康度核查（回应电脑实测内存反馈）
- 检查 `LocalMultiSampler`、`StereoConvolutionReverb` 与 `InstrumentAudioEngine` 全链路，确保：
  - 节点 `onended` / `stop` / `softFadeOut` 后 100% 断开 `src / filter / panner / voiceGain` 引用，零残留引用堆积；
  - `release` 释键样本节点同样在 `onended` 时干净 `disconnect()`；
  - `bufferCache` 仅按 4 个固定 IR preset 键缓存（绝不随滑条拖动或反复切档无限增长）。

---

## 3. 模块三：修复手机版筛选胶囊 GPU 瓦片撕裂 Bug（`src/views/LibraryView.vue` 等）

### 3.1 根因与修复方案
- **真实用户截图现象**：手机端曲馆横向筛选栏中，`全部` 为选中橙色时，紧邻未选中的 `♡ 收藏` 按钮出现**左侧垂直切线白弧 + 橙色外框 + 中间文字区白色直角方块**——这是移动端 Chromium / WebView 在 `overflow-x-auto` 横滑合成层内，叠加了 `transition-all` + `press-feedback`（`:active { transform: scale(0.965) }`）+ 内联 `:style` 动态 `boxShadow` 插值引发的 GPU Tile 脏矩形重绘撕裂。
- **精确修改要求**：
  1. 在 `src/views/LibraryView.vue` 的 `[data-testid="mobile-filter-chips-row"]` 中：
     - **移除**筛选 `<button>` 上的 `transition-all` 与 `press-feedback`；
     - **改用静态原子类切换状态** + 轻量描边替代重 `boxShadow` 过渡（例如选中态：`bg-[var(--brand-primary)] text-white border-transparent`，未选中态：`bg-[var(--bg-card)] text-[var(--text-body)] border-[var(--border-card)]`）；
     - 为按钮加上 **`overflow-hidden isolate active:opacity-80 transition-opacity duration-100`**，外层横滑容器加上 `py-0.5`，彻底杜绝 GPU 分块残留与缩放升层撕裂。
  2. 全站巡检同类横滑筛选胶囊（重点检查 `src/components/desktop/DesktopEditorialHome.vue`、`src/views/RecordingsView.vue` 等处 `overflow-x-auto` 内的筛选 `<button>`），若存在相同的 `transition-all press-feedback` + 动态 `boxShadow` 组合，一并按同样模式加固。

---

## 4. 模块四：版本号、缓存刷新、合规文档与自动化测试

1. **版本与缓存刷新**：
   - `package.json` 版本号升级至 **`1.2.0`**；
   - `vite.config.ts` 中 `/samples/` 的 Workbox `runtimeCaching` 升级 `cacheName: 'orange-music-local-samples-v3'`、`maxEntries: 360`（确保已部署老用户自动拉取新 192kbps 采样与真 IR，不命中旧的 96kbps 缓存）。
2. **合规文件同步（通过 CI 门禁）**：
   - 更新根目录 `CREDITS.md`、`public/CREDITS.md` 与 `public/THIRD_PARTY_NOTICES.txt`：版本号同步至 `v1.2.0`，补充 192kbps 重制 Salamander V3 + 释键采样、真实开源音乐厅 IR（写明具体来源、作者与协议）及 FluidR3_GM 17 点加密采样说明；
   - 确保 `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` 字节级完全一致。
3. **测试更新与新增（全部 GREEN，零超时）**：
   - 同步更新 `tests/v03-hifi-audio.spec.ts` 中与旧版 96kbps/无 IR 强耦合的断言（`manifest.version === 3`、校验 `public/samples/ir/` 4 个真实 IR 文件存在且 `> 2048 B`、校验 `grand_piano/release/` 释键采样存在、全量采样总体积上限更新为 `<= 22 MB`）；
   - 如 `tests/v090-core-perf-compliance.spec.ts` 或其他测试中有对 `isLowMemoryOrMobileDevice` / `window.innerWidth < 1024` 或旧 EQ 数值的断言，一并按 `v1.2.0` 新契约更新；
   - 新增 **`tests/v120-audio-quality-and-mobile-chip.spec.ts`**，覆盖以下核心断言：
     1. **真实磁盘 MP3 码率硬校验**：解析 `public/samples/grand_piano/{soft,medium,loud}/{A0,C2,C3,C4,C5}.mp3` 的 MPEG 帧头，断言比特率 `>= 160 kbps`（推荐 192 kbps），且 4 款副音色采样点数 `>= 17`；
     2. **低音母带净化校验**：`PIANO_TONE_PROFILE_EQ.balanced.lowShelfDb === 0`、`mudCutDb < 0`、`midPeakDb >= 0`；`reverb.ts` 湿声高通 `>= 260 Hz`；`softClipper` 阈值 `>= 0.92`；
     3. **起音瞬态 & 高频通透**：多力度模式中强触键 `cutoffHz >= 16000`；`local-sampler.ts` 淡入时间 `<= 0.001s`；
     4. **释键声与静音硬锁**：正常松键触发释键采样，`assessmentHardMute = true` 下松键/踩踏板/切 EQ/切 IR 绝对 0 节点启动、0 漏声且 `getMasterPeakLevels()` 恒为 `{ left: 0, right: 0 }`；
     5. **手机端 3 力度层解锁**：`window.innerWidth = 390` + `deviceMemory = 4` 时 `isLowMemoryOrMobileDevice()` 返回 `false`；仅 `deviceMemory = 2` 时返回 `true`；
     6. **第二棒混音台预留 API 契约**：`setCustomEqOffset`、`setChannelGains`、`setMechanicalNoiseLevels` 边界钳制与状态读取正常；
     7. **手机筛选胶囊防撕裂回归**：挂载或校验 `LibraryView.vue` 的 `[data-testid="mobile-filter-chips-row"]` 按钮不含 `transition-all` 与 `press-feedback`，含 `isolate overflow-hidden`，点击切换筛选功能正常。

---

## 5. 验收与交付标准

执行以下全套验证全部通过后方可交付（注意工作区路径含空格，命令行用引号包裹）：
1. `npm run test` — 全量测试 100% GREEN；
2. `npm run build` — 严格 `vue-tsc -b && vite build` 零错误；
3. 发布质量门禁自检（对齐 `.github/workflows/ci.yml`）：
   - `dist/assets/*.woff` 数量为 `0`；
   - `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` 字节一致；
   - `dist/THIRD_PARTY_NOTICES.txt` 包含 `v1.2.0` 且列出全部新增开源 IR 与采样来源；
4. 简要汇报：
   - 重制后的实际采样文件数、码率与总体积（MB）；
   - 新增真实音乐厅 IR 的具体开源来源与许可协议；
   - `npm run test`（套件数/用例数/耗时）与 `npm run build` 实测输出。

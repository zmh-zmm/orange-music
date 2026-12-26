# Orange Music v0.3 专项一任务书：音乐厅级真钢音质与演奏质感升级（Hi-Fi Audio）

> **会话背景与严格边界**：本任务书由规划会话产出，请在独立的开发会话中直接执行。  
> **执行前务必先完整阅读项目根目录的 `AGENTS.md`**，严守所有业务红线、合规红线与性能约束。  
> **本专项聚焦「把钢琴音质与演奏听感做到极致」**——严禁趁机修改 5-Tab/抽屉布局、不做视觉大改版、不扩充曲库（曲库留待专项二）、不破坏现有 5 种副乐器与双轨录音功能。

---

## 一、现状诊断与升级目标

当前 `orange music`（v0.2.4）虽已完成本地 `.mp3` 同源采样，解决了 iOS Safari 掉回廉价合成音的问题，但距离「令人惊艳的真实三角钢琴音质」仍有 **5 个关键声学天花板**：

1. **单力度层采样**：`public/samples/grand_piano/` 目前仅 21 个单一力度 MP3（1.5 MB），轻弹（`pp`）和强奏（`ff`）只靠改音量与单极点低通滤镜硬模拟，缺少真实羊毛毡轻触与强击弦金属泛音的音色变化；部分音区跨度达 6 个半音，变调插值略失真。
2. **缺少声学钢琴物理细节**：[local-sampler.ts](./src/engine/audio/local-sampler.ts) 目前全音域松键固定 `0.34s` 淡出（高音区无制音器也被硬截断）、无演奏者视角立体声场、无延音踏板琴箱共振、同音复击生硬截断，且无最大复音管理（后续弹长难曲踩踏板满手和弦容易爆音或卡死移动端音频）。
3. **混响仍为白噪声算法生成**：[reverb.ts](./src/engine/audio/reverb.ts) 的单极点白噪声 IR 高频略发毛、缺乏真实木质厅堂早反射与高低频分频衰减。
4. **总线压缩偏重、缺少声学母带修饰**：[instrument-engine.ts](./src/engine/audio/instrument-engine.ts) 的单级压缩（`threshold -14, ratio 4`）在和弦强奏时容易抽吸（pumping），混响湿声未切低频易浑浊。
5. **示范演奏（模拟演示）过于机械**：[mock-ble-driver.ts](./src/engine/midi/mock-ble-driver.ts) 给每个音赋近似随机力度、左右手毫无层次、固定 `0.85x` 截短且不踩踏板，导致再好的真钢采样播出来也像死板八音盒。

**本专项完成后的目标听感**：
- 无论电脑耳机、手机外放还是 iPhone Safari，点开即秒出真钢、1–3 秒后台静默升维为 **3 力度层 Yamaha C5 音乐会三角钢琴**；
- 轻弹温柔醇厚、重弹颗粒清亮；低音偏左高音偏右；高音区自然飘散；踩踏板有温暖厅堂共鸣；满手和弦重击清澈不破音；
- 按下「模拟演示」，右手旋律清晰浮在柔和左手伴奏之上，配合自然连奏与智能换踏板，真正像钢琴家在演奏。

---

## 二、详细开发规格（按模块执行）

### 模块 1：3 力度层真钢采样 + 踏板采样 + 真实空间 IR 自托管资源（零运行期外网依赖）

#### 1.1 主三角钢琴 3 力度层资源（CC-BY 3.0）
- **来源（开源合规，免费免授权费）**：Alexander Holm 的 **Salamander Grand Piano V3 (Yamaha C5)**，CC-BY 3.0 协议。
- **推荐获取方式（仅开发期拉取并拷贝 MP3，严禁把采样包留在 `package.json` 的 `dependencies` 中）**：
  - 优先通过 npm 源（支持国内镜像）或 `cdn.jsdelivr.net/npm/` 拉取已压制好的官方 MP3 分层包：
    - **Soft 柔音层**：`@audio-samples/piano-mp3-velocity4`（若个别缺失可取 `velocity3` 或 `velocity5`）
    - **Medium 中音层**：`@audio-samples/piano-mp3-velocity9`（若个别缺失可取 `velocity8` 或 `velocity10`）
    - **Loud 强音层**：`@audio-samples/piano-mp3-velocity14`（若个别缺失可取 `velocity13` 或 `velocity15`）
    - **踏板声学层**：`@audio-samples/piano-mp3-pedals`（精选 1 个轻踩踏板音 + 1 个松踏板音，体积极小）
  - 备选拉取源：`github.com/darosh/samples-piano-mp3` 或 `github.com/sfzinstruments/SalamanderGrandPiano`（用 `ffmpeg` 转 44.1kHz 立体声 128kbps MP3）。
- **音高密度与总包体控制（目标：主钢琴 3 层 + IR 合计约 6.0 ~ 9.0 MB）**：
  - 每层选取 **25 ~ 29 个小三度均匀采样点**覆盖 88 键（如 `A0(21), C1(24), Ds1(27), Fs1(30), A1(33), C2(36), Ds2(39), Fs2(42), A2(45), C3(48), Ds3(51), Fs3(54), A3(57), C4(60), Ds4(63), Fs4(66), A4(69), C5(72), Ds5(75), Fs5(78), A5(81), C6(84), Ds6(87), Fs6(90), A6(93), C7(96)`，共 26 点），保证全键盘任意按键距离最近采样点 **≤ ±2 个半音**，彻底消除音高拉伸畸变。
  - 若原始 MP3 单文件偏大导致 3 层总大小超过 9.5 MB，可借助 `ffmpeg` 统一轻度重编码为 `44.1kHz stereo 96~112kbps MP3`（或对极低/极高音截去尾部纯静音段），在保证立体声清晰度与自然延音的前提下将 `public/samples/grand_piano/` 控制在 **6–8.5 MB**。
- **落盘目录规范**：
  - `public/samples/grand_piano/soft/*.mp3`
  - `public/samples/grand_piano/medium/*.mp3`
  - `public/samples/grand_piano/loud/*.mp3`
  - `public/samples/grand_piano/pedals/down.mp3` & `up.mp3`（若资源可用）
  - 清理旧平铺目录 `public/samples/grand_piano/*.mp3`（避免冗余文件打进构建产物）。
  - 保留其余 5 种副音色（`electric_piano / strings / organ / celesta / percussion`）的轻量单层结构与按需加载策略不变。

#### 1.2 真实空间卷积 IR 资源（免版税 / CC0）
- 从 **Voxengo Free Reverb Impulse Responses**（可镜像于 `oramics/sampled` 的 `IR/Voxengo/`，作者明确允许免费用于任意商业与开源用途）或等价 CC0 真实厅堂测量 IR 中挑选 4 个风格清晰、无杂音的立体声冲激响应：
  - `public/samples/ir/studio.mp3`（近场温暖木质琴房 / 录音室，RT60 ~0.7–1.0s）
  - `public/samples/ir/hall.mp3`（中型木质演播厅，RT60 ~1.3–1.6s）
  - `public/samples/ir/concert.mp3`（经典交响音乐厅，RT60 ~1.9–2.3s）
  - `public/samples/ir/golden.mp3`（宏大歌剧院 / 金色大厅，如 Scala Milan Opera Hall，RT60 ~2.6–3.2s）
- 每个 IR 文件统一做立体声 44.1kHz、去除头部多余静音、尾部平滑淡出与安全归一化，转码为 128kbps 立体声 `.mp3`（单文件约 40–140 KB，4 个总计 < 500 KB，100% 兼容 iOS Safari 硬解码）。
- 同步更新 `public/samples/manifest.json`（升级至 `version: 2`）记录分层采样与 IR 路径。

---

### 模块 2：两阶段渐进加载与声学钢琴物理建模层

新建纯 TypeScript 声学计算模块 `src/engine/audio/piano-acoustics.ts`（无 DOM/Vue 依赖，100% 可单测），并在 [local-sampler.ts](./src/engine/audio/local-sampler.ts) 与 [config/audio.ts](./src/config/audio.ts) 中接入：

#### 2.1 两阶段渐进加载（首响秒出，后台静默升维）
- 扩展 `LocalSamplePackSpec` 支持可选的 `velocityLayers`：
  ```ts
  export type VelocityLayerId = 'soft' | 'medium' | 'loud';
  export interface VelocityLayerSpec {
    id: VelocityLayerId;
    subDir: string; // e.g. 'soft' | 'medium' | 'loud'
    notes: Record<number, string>;
  }
  ```
- **Phase 1（优先首响层）**：加载 `grand_piano` 时，先以并发数 `6` 仅加载并解码 `medium` 层的 26 个 MP3（约 2–2.5 MB）。一旦 `medium` 层解码就绪，`load()` 立即 resolve 返回 `true`，引擎状态即刻切为 `'ready'`（用户首响等待与原 v0.2.4 几乎一样快！）。
- **Phase 2（后台静默增强层）**：Phase 1 完成后自动异步触发后台任务，以低并发数 `3`（不抢占实时发声线程）静默加载并解码 `soft` 层、`loud` 层及踏板采样；每个层解码完即刻原子写入内存 Map，无缝参与后续音符发声，绝不中断正在播放的声音。
- 扩展 `InstrumentEngineStatusSnapshot`：
  - 新增 `hdLayersReady: boolean`（`grand_piano` 3 力度层是否全部就绪）
  - 新增 `hdProgress: number`（0–100，仅展示增强层进度）

#### 2.2 3 力度层等功率交叉淡变（`resolveVelocityLayerMix`）
- 纯函数 `resolveVelocityLayerMix(velocity: number, availableLayers: readonly VelocityLayerId[])`：
  - 当 `soft / medium / loud` 均就绪时，采用平滑**等功率（Equal-Power `cos`/`sin`）交叉淡变**，杜绝力度边界突变：
    - `vel <= 42`：100% `soft`
    - `42 < vel < 64`：`soft` ↔ `medium` 等功率过渡（同时触发两层，相位自然融合）
    - `64 <= vel <= 92`：100% `medium`
    - `92 < vel < 112`：`medium` ↔ `loud` 等功率过渡
    - `vel >= 112`：100% `loud`
  - 若 `soft` 或 `loud` 仍在后台加载，自动平滑降级到已就绪的最近层（通常是 `medium`），保证零断音。
  - 同时保留细腻的力度音量包络与柔和低通滤波（`computeVelocityGainAndCutoff` 按分层重新标定：多力度层就绪时不再过度压暗滤波，充分保留真实采样本身的泛音变化，仅做温和动态修饰）。

#### 2.3 分音域物理释放与高音无制音器区（`computePianoReleaseSpec`）
- 纯函数 `computePianoReleaseSpec(midi: number, isGrandPiano: boolean)` 返回 `{ releaseSec: number; undamped: boolean }`：
  - 非钢琴音色维持原有适中释放（`~0.28s–0.34s`）；
  - 当 `isGrandPiano === true` 时：
    - **低音区（`MIDI < 48`）**：琴弦粗重，毛毡制音阻尼略长，`0.46s → 0.36s` 线性递减；
    - **中音区（`48 <= MIDI < 89`）**：干脆自然，`0.34s → 0.16s` 线性递减；
    - **高音无制音器区（`MIDI >= 89`，F6–C8）**：`undamped: true`！真实三角钢琴高音弦无制音器，松键（`stop(false)`）时**不人为截断音符**，让高音清亮余韵自然衰减完毕（但 `stop(true)` 急停与静音硬锁依然立即切断）。

#### 2.4 演奏者视角立体声场（`computePlayerStereoPan`）
- 纯函数 `computePlayerStereoPan(midi: number): number`：
  - 将 A0 (`21`) 到 C8 (`108`) 温和映射到 `[-0.24, +0.24]`（中央 C4=60 近似 `0`，低音微偏左、高音微偏右）。
  - 在 `LocalMultiSampler` 的每个声部节点链中接入 `StereoPannerNode`（若个别旧 WebKit 缺失 `createStereoPanner` 则安全跳过直连，绝不抛异常）。

#### 2.5 同音复击柔化与智能复音管理（Voice Stealing）
- **同音复击**：
  - 踩踏板（`sustainDown === true`）状态下重击同一琴键时，允许同一音高保留最多 **2 个叠加声部**自然交融，超出 2 个时用 `45ms` 平滑淡出最老的那一声（而非粗暴硬砍）；
  - 未踩踏板时快速同音复击，旧声部以 `42ms` 指数淡出替代生硬切断，消除爆音咔哒声。
- **最大复音保护（纯函数 + 调度管理）**：
  - 在 `LocalMultiSampler` 维护活动声部元数据（`startedAt`、`midi`、`sustained`、`released`、`velocity`），设定并发声部软上限 `MAX_ACTIVE_VOICES = 56`（移动端与桌面端均能流畅撑住密集踏板琶音）。
  - 超限时按优先级抢占（纯函数 `pickVoiceIndexToSteal`）：**优先淘汰「已松键处于延音态」且「非当前最低低音 / 非当前最高旋律」的最老/最轻声部**，并以 `45ms` 平滑释放节点，绝不出现 WebAudio 过载爆音或 iOS Safari 音频线程卡死。

---

### 模块 3：真实大厅卷积混响 + 温暖声学钢琴母带总线 + 3 档音色性格

升级 [reverb.ts](./src/engine/audio/reverb.ts) 与 [instrument-engine.ts](./src/engine/audio/instrument-engine.ts)：

#### 3.1 `StereoConvolutionReverb` 升级（真实 IR + 洁净湿声滤波 + 升级算法兜底）
- 支持按预设（`studio / hall / concert / golden`）自动异步加载同源 `public/samples/ir/<preset>.mp3`；
- **加载前 / 离线极端异常兜底**：全面改进 `generateImpulseResponseData`——用**双频段分频衰减**（高频空气吸声衰减速率为低频的 2.4 倍，叠加柔和早反射扩散），彻底消除旧版白噪声高频沙沙感；
- 真实 IR 解码完成后平滑切换 `convolver.buffer`（切换瞬间短平滑淡变湿声增益，防爆音）；
- **湿声总线洁净滤镜**：在 `convolver` 后串联：
  - `BiquadFilterNode (highpass, 135 Hz, Q=0.7)`：滤除低音轰鸣与浑浊；
  - `BiquadFilterNode (lowpass, 5200 Hz, Q=0.6)`：柔化高音反射尾音，呈现温暖木质厅堂空气感。

#### 3.2 温暖声学钢琴母带链与 3 档音色性格（`ToneProfile`）
- 在 `src/config/audio.ts` 新增：
  ```ts
  export type PianoToneProfile = 'warm' | 'balanced' | 'bright';
  ```
- 在 `InstrumentAudioEngine` 构建声学母带总线（**严格保持 `masterGain` 在最后一级紧贴 `ctx.destination`，测评模式 `muted === true` 时绝对锁死 `0` 零漏声！**）：
  1. `instrumentBus` → **3 段声学均衡器（Tone EQ）**：
     - `lowShelf @ 165 Hz`（琴箱木质暖度）
     - `peaking @ 3100 Hz, Q=1.4`（抑制 MP3 与手机扬声器中高频刺耳鼻音）
     - `highShelf @ 8200 Hz`（高频泛音与空气通透感）
     - 3 档音色性格预设参数（平滑 `setTargetAtTime` 切换，绝无爆音）：
       - `warm`（温润）：Low `+2.6 dB` / Mid `-2.2 dB` / High `-1.8 dB`
       - `balanced`（均衡，默认）：Low `+1.4 dB` / Mid `-1.2 dB` / High `+0.8 dB`
       - `bright`（清亮）：Low `+0.4 dB` / Mid `+0.4 dB` / High `+2.6 dB`
  2. 并行进入 `StereoConvolutionReverb`（干湿独立路由）→ 汇合进入 **温柔低抽吸母带压缩器**（`threshold: -11, knee: 24, ratio: 2.2, attack: 0.012, release: 0.22`）→ **透明防破音软限幅器（Soft Clipper `WaveShaperNode`，安全阈值内近乎线性、仅在满手超强和弦逼近 `0 dBFS` 时柔和压顶不爆音）** → **`masterGain`（静音硬锁）** → `ctx.destination`。
  3. **踩踏板琴箱共鸣联动（Sympathetic Pedal Resonance）**：
     - 当 `setSustain(true)` 且主音色为 `grand_piano` 时：
       - 若踏板采样已就绪，触发极克制的踏板机械共鸣声（`gain ~ 0.08`，绝不抢戏、绝不在静音态触发）；
       - 临时对混响湿声施加 `+0.06` 柔和提升并对低中频琴箱施加 `+1.0 dB` 温暖共振，松开踏板平滑恢复。

---

### 模块 4：音乐化示范演奏引擎（彻底告别“死板 MIDI 八音盒”）

新建纯 TS 表达整形模块 `src/engine/midi/expressive-shaper.ts`，并在 [mock-ble-driver.ts](./src/engine/midi/mock-ble-driver.ts) 与 [device.ts](./src/stores/device.ts) 接入：

1. **左右手声部层次（Hand Voicing）**：
   - 右手旋律基础力度 `~84–98`，若同一拍右手有多音和弦，最高音（主旋律线）额外 `+6` 突出；
   - 左手伴奏自动退后柔和（基础力度 `~58–72`），避免伴奏盖过主旋律。
2. **节拍律动与乐句呼吸（Metric Accent & Phrase Arc）**：
   - 按拍号（如 `4/4` 强-弱-次强-弱、`3/4` 或 `3/8` 强-弱-弱）叠加柔和自然重音（`+5 / -4`）；
   - 按每 4 小节乐句位置叠加平滑弧线起伏（起句轻入 → 乐句中后段微扬 → 句尾柔收），彻底取代无意义的纯随机力度跳变。
3. **自然连奏时值与同音防粘连**：
   - 示范播放（`accurate` / `slow`）的音符时值从僵硬的 `0.85x` 提升至 `0.95x–0.98x` 自然连奏；
   - 若同一音高紧接着下一拍再次出现，自动在前一音尾留出 `32–40ms` 清晰换气间隙，既连贯又不吞音。
4. **智能滞后换踏板（Smart Syncopated Pedaling）**：
   - `MockBlePianoDriver` 构造函数支持**可选**第二个回调 `emitControlChange?: (cc: ControlChangeEvent) => void`（完全向后兼容既有单参构造与测试）；
   - `MockPlaybackOptions` 新增 `enableAutoPedal?: boolean`（仅在**练习模式示范演示**时传入 `true`，**测评模式严格为 `false`**，不污染测评状态）；
   - 开启时，在每个小节重拍处模拟真实钢琴家“滞后换踏板”：重拍落下瞬间先发 `CC64 = 0` 清空上一小节和声残响，约 `35ms` 后发 `CC64 = 127` 踩下新踏板；`stop()` 或播完时强制补发 `CC64 = 0` 干净松开踏板。
5. **严守测试与评分契约**：
   - 保持 `accurate / slow / flawed` 的时间精准度与错漏策略不变，确保 `scorer.spec.ts` 与 `scores-and-follower.spec.ts` 全部原样通过。

---

### 模块 5：极简 UI 接入、PWA 缓存升级与开源署名

1. **极简 UI 接入（不扩页面、不增视觉杂音）**：
   - `src/stores/instrument.ts`：新增 `toneProfile`（`'warm' | 'balanced' | 'bright'`，默认 `'balanced'`，随 `StoredStudioPatch` 持久化到 `localStorage`），新增 `hdLayersReady` / `hdProgress` 状态映射。
   - `src/views/InstrumentView.vue`：
     - 顶部状态徽章真实反映音质阶段：Phase 1 就绪且 Phase 2 仍在静默下载时显示温润提示（如 `真钢就绪 · 增强3层力度 65%`）；3 层全部就绪显示 `Yamaha C5 3层真采样就绪`；
     - 在现有「空间混响 / 音色调节」卡片内增加一行极简 **「钢琴音色性格」3 档 `SegmentedControl`（温润 / 均衡 / 明亮）**，切换实时生效，不增加卡片层级。
   - 同步更新 `src/i18n/zh-CN.ts`、`src/i18n/en-US.ts` 与 `src/i18n/types.ts`。
2. **PWA 离线缓存升级（`vite.config.ts`）**：
   - Workbox `runtimeCaching` 中 `/samples/` 规则缓存名升级为 `orange-music-local-samples-v2`（使旧单层缓存自动更新）；
   - `maxEntries` 从 `160` 提升至 `260`（覆盖 3 层主钢琴 + 5 副音色 + 踏板 + 4 个真实 IR 文件）。
3. **开源署名更新（`CREDITS.md`）**：
   - 补充说明 Salamander Grand Piano V3 多力度分层采样包来源（Alexander Holm, CC-BY 3.0；MP3 分层转换参考 `@audio-samples/piano-mp3-*`）以及真实空间卷积 IR 的开源来源与免版税许可声明。

---

## 三、自动化测试与验收标准（全部必须通过）

### 1. 新增单元测试 `tests/v03-hifi-audio.spec.ts`
至少覆盖以下 7 项核心逻辑：
1. **3 力度层等功率交叉淡变**：验证 `resolveVelocityLayerMix` 在极轻（`20`）、Soft-Medium 过渡区（`52`）、中力度（`78`）、Medium-Loud 过渡区（`102`）、极强（`122`）的权重之和与等功率特性，以及仅 `medium` 就绪时的安全降级。
2. **分音域物理释放与高音无制音器区**：验证低音释放 > 中音释放；验证 `grand_piano` 在 `MIDI >= 89`（F6 及以上）返回 `undamped: true`，而 `MIDI < 89` 返回 `undamped: false`。
3. **演奏者立体声声像**：验证低音为负（偏左）、C4 居中（0）、高音为正（偏右），且绝对值不超过 `0.26`。
4. **智能复音抢占（Voice Stealing）**：构造超过 56 声部的并发列表，验证优先释放最老的已松键延音中音声部，保护正在按住的主旋律高音与低音根音。
5. **音乐化示范整形（`expressive-shaper`）**：验证同一小节中右手主旋律平均力度明显高于左手伴奏；验证同音连击留出清晰间隙；验证自动换踏板在停止时干净归零。
6. **测评模式静音硬锁回归**：验证 `setMuted(true)` 后，无论是否切换 `toneProfile`、踩放踏板、完成多力度层加载或调用 `noteOn / previewInstrumentChord`，均绝对无声且不破坏 `masterGain = 0` 硬锁。
7. **静态采样与 IR 资产完整性校验**：读取 `public/samples/manifest.json` 及 `LOCAL_SAMPLE_PACKS` / IR 配置，断言每一个引用到的 `.mp3` 文件均真实存在于 `public/samples/` 磁盘上且字节数 > 1024（防止拼写错误或遗漏）。

### 2. 命令与浏览器实机验收
- [ ] `npm run test`（Vitest 全量单测全部绿色通过，含既有全部测试 + 新增 `v03-hifi-audio.spec.ts`）。
- [ ] `npm run build`（TypeScript 类型检查与 Vite 生产构建 0 报错，且 `dist/samples/` 完整包含 `grand_piano/{soft,medium,loud}` 与 `ir/`）。
- [ ] 核对资源体积：`public/samples/grand_piano/` + `public/samples/ir/` 总计控制在 **≤ 9.5 MB**，且 `package.json` 无臃肿采样运行期依赖。
- [ ] 在真实浏览器中验证：
  - 打开 Network 面板确认 **零外部音频 CDN 请求**，全部从同源 `/samples/` 加载；
  - 弹奏轻重力度音符、测试高音区余音、切换「温润 / 均衡 / 明亮」与 5 档空间混响均顺滑无爆音、Console 零报错；
  - 在练琴页点「模拟演示」听出清晰右手旋律、柔和左手伴奏与连贯踏板呼吸感；
  - 切到「测评模式（无声）」弹奏或演示确认绝对零声音泄漏。

---

## 四、交付汇报格式
完成后请简明汇报：
1. 实际落地的采样点数、3 力度层 + 踏板 + IR 文件总大小（MB）；
2. 关键新建/修改文件清单；
3. `npm run test` 与 `npm run build` 的实测结果，以及浏览器 Network / Console / 听感核对结果。

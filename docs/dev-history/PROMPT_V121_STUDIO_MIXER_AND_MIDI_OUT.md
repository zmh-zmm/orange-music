# Orange Music `v1.2.1` 任务书：琴房声学混音台（`乐器台 | 混音台`）+ Web MIDI Output 外接真 VST 直通

> **定位**：A 方案两棒冲刺的 **第二棒（`v1.2.1`）**——承接 `v1.2.0` 已经就位的 192kbps 重制采样、真实大厅 IR 与纯 TS 混音引擎 API（`setCustomEqOffset` / `setChannelGains` / `setMechanicalNoiseLevels` / `getMasterPeakLevels`），在不增加一级导航 Tab 的前提下，在琴房内优雅落地 **`乐器台 | 混音台`** 共用键盘调音台，并在设备连接弹窗新增 **Web MIDI Output** 外接真 VST / 真电钢直通出口。

---

## 0. 必读红线与架构约束

1. 先完整阅读 `AGENTS.md`，严守独立开源（AGPL-3.0）、零商业品牌名、零付费墙、零后端与「引擎层（`src/engine/`）零 Vue 依赖」架构边界。
2. **一级导航 4 项保持不变**：`曲馆 · 练琴 · 琴房 · 档案` 结构绝对不动；混音台以 **琴房内双视图切换（`乐器台 | 混音台`）** 形态落地，绝不新增第 5 个手机底部 Tab 或桌面顶栏一级入口。
3. **共用键盘不断音红线**：在 `InstrumentView.vue` 内切换 `乐器台 ↔ 混音台` 时，顶部的 M1–M4 记忆预设栏与底部的 `PianoKeyboard` **保持常驻挂载（不销毁不重载）**，允许用户一边按琴键或一边播放双轨合轨回放、一边实时拉推子听变化。
4. **测评模式绝对无声红线（含外部 MIDI Out）**：进入无声测评模式（`assessmentHardMute === true` / `audioAllowed === false`）时，不仅本地采样与混响 `masterGain = 0`，**外部 Web MIDI Output 也必须强制静默、严禁向外接 VST / 电钢转发任何音符或踏板事件**，且实时电平表 `getMasterPeakLevels()` 恒为 `{ left: 0, right: 0 }`。
5. **声学美学克制原则**：混音台延续 Orange Music 暖象牙纸 / 黑檀钢琴漆视觉语言，只放「推一下立刻听出变化」的直观声学控件，不堆砌压缩阈值/Q值/攻击毫秒等晦涩 DAW 术语；面向用户的文案严禁出现内部代码词。

---

## 1. 模块一：琴房内双视图切换与 `StudioMixerPanel.vue` 声学混音台

### 1.1 `InstrumentView.vue` 顶栏切换与共用骨架
1. 在 `src/views/InstrumentView.vue` 顶部标题行（或标题行下方紧凑工具带）引入 `<SegmentedControl>` 双态切换：
   - 选项：`instruments`（中文：`乐器台` / 英文：`Instruments`）| `mixer`（中文：`混音台` / 英文：`Mixer`）；
   - 支持 URL query `?tab=mixer` 初始直达混音台视图（如 `/instrument?tab=mixer`），切换时可选同步轻状态而不引发路由重载；
   - **M1–M4 记忆预设栏（含「存入当前 / 恢复默认」）** 与 **底部 `PianoKeyboard`（含 37/88 键切换与八度移调）** 放在双视图外层共用，切换视图时零闪烁、零断音、不打断正在进行的 T1/T2 合轨试听或录音。
2. `activeStudioTab === 'instruments'` 时保留原有 7:5 乐器台布局（6 大乐器音色库 + 简化空间混响/音色性格 + Layer/Split + 双轨录音台）；`activeStudioTab === 'mixer'` 时渲染全新独立组件 `src/components/StudioMixerPanel.vue`。

### 1.2 新建 `src/components/StudioMixerPanel.vue`（全端优雅自适应）
采用桌面/平板双栏（`grid-cols-1 md:grid-cols-12`，7:5 或 6:6 紧凑配比）、手机端单栏清爽排布，包含 3 张核心卡片：

1. **卡片 A：分轨推子台与立体声实时电平表（`data-testid="mixer-channel-strips"`）**
   - **顶部立体声输出电平表（L / R Peak Meter）**：
     - 两条纤细圆角能量槽（`L` / `R`），通过 `engineRuntime.instrument.getMasterPeakLevels()` 驱动，平滑峰值回落（decay），色彩克制分级（正常暖绿 → 饱满暖橙 → 逼近过载微红）；
     - **严格省电与零泄漏守则**：仅在组件挂载、页面 `visibilityState === 'visible'` 且未开启 `prefers-reduced-motion` 时启动 `requestAnimationFrame`（节流 ~30fps）；切回 `乐器台` 或组件 `onBeforeUnmount` 时**立即 `cancelAnimationFrame` 清空句柄**，绝不在后台空转；`prefers-reduced-motion` 下静态显示轻量状态提示。
   - **5 路核心推子通道**（每路均配完整 `aria-label`、实时 `tabular-nums` 百分比读数、双击标签或点小复位图标快速归位默认值，`min-h-[36px]` 舒适触控，且滑条渐变进度严格按 `(value - min) / (max - min) * 100%` 精确映射，绝不越过滑块圆点）：
     1. `主音色`（`channelGains.primary`，`0%–150%`，默认 `100%`，副标显示当前主乐器名）
     2. `副音色（叠加 / 左手）`（`channelGains.secondary`，`0%–150%`，默认 `100%`，未开启 Layer/Split 时温和显示「未启用叠加/分键」但仍可预调）
     3. `录音轨 T1（伴奏层）`（`channelGains.track1`，`0%–150%`，默认 `100%`，附带一键静音按钮双向联动 `instrumentStore.toggleTrackMute(1)`）
     4. `录音轨 T2（旋律层）`（`channelGains.track2`，`0%–150%`，默认 `100%`，附带一键静音按钮双向联动 `instrumentStore.toggleTrackMute(2)`）
     5. `总线音量 Master`（双向联动 `libraryStore.settings.masterVolume` 与 `deviceStore.setMasterVolume`，`0%–100%`，拖动结束时持久化至设置）
   - 卡片底部提供轻量操作栏：**「试听当前混音」**（调用 `engineRuntime.instrument.previewActiveRouting()`）+ **「重置混音」**（调用 `instrumentStore.resetMixerParams()`）。

2. **卡片 B：音乐厅真实空间混响（双向联动）**
   - 与乐器台共享同一份 `instrumentStore.reverbPreset` 与 `instrumentStore.reverbWet`：
     - 5 档真实实录厅堂空间按钮（`干声 / 琴房 / 演播厅 / 音乐厅 / 金色大厅`）；
     - 混响深度滑条（`0%–80%`，从干声直接拉高时自动唤醒上次空间预设，保持与 `v1.0.10` 一致）。

3. **卡片 C：钢琴声学雕塑（3 段自定义 EQ + 机械共鸣细节）**
   - 顶部快捷切换 `温润 / 均衡 / 明亮` 基准音色性格（`<SegmentedControl>`）；
   - **3 段精细 EQ 偏移滑条**（`-6.0 dB` 至 `+6.0 dB`，步进 `0.5 dB`，显示带正负号 `dB` 读数，实时调用 `instrumentStore.setCustomEqOffset`）：
     - `低频暖度 (Low)`
     - `中频清晰 (Mid)`
     - `高频空气 (High)`
     - 右上角提供「归零平直」小按钮（一键复位 `{ lowDb: 0, midDb: 0, highDb: 0 }`）；
   - **机械细节微调**（分隔线下方，实时调用 `instrumentStore.setMechanicalNoiseLevels`）：
     - `释键制音毡声`（`releaseGain`，`0%–150%`，默认 `55%`）
     - `延音踏板共鸣`（`pedalGain`，`0%–150%`，默认 `50%`）

---

## 2. 模块二：混音参数全链路持久化与离线导出同步

1. **类型扩展（`src/config/audio.ts` & `src/engine/types.ts`）**：
   - 在 `InstrumentPresetConfig` 中新增可选字段（100% 向后兼容旧数据）：
     - `customEqOffset?: { lowDb: number; midDb: number; highDb: number }`
     - `channelGains?: { primary: number; secondary: number; track1: number; track2: number }`
     - `mechanicalNoise?: { releaseGain: number; pedalGain: number }`
   - 在 `InstrumentArchiveMeta` 中新增可选 `customEqOffset` 与 `channelGains`，让自由录音归档与 WAV 离线导出同样记住用户混音台的 EQ 与 T1/T2 通道平衡。
2. **Store 联动（`src/stores/instrument.ts`）**：
   - 新增响应式状态：`customEqOffset`、`channelGains`、`mechanicalNoise`；
   - 新增方法：`setCustomEqOffset`、`resetCustomEqOffset`、`setChannelGain`、`setMechanicalNoiseLevel`、`resetMixerParams`；
   - 完整接入 `applyRoutingAndReverbToEngine()`、`persistActivePatch()`、`readStoredPatch()`、`applyPreset()`、`saveCurrentToPreset()`、`resetToDefaults()` 与 `resetPresetsToDefault()`；
   - 调整任意混音参数时将 `activePresetId` 置为 `null`（表示自定义编辑态），点击「存入 M1–M4」即可连同混音台参数一并永久保存进 IndexedDB 预设！
3. **备份导入安全白名单（`src/storage/repository.ts`）**：
   - 更新 `normalizeInstrumentPresets()`，对可选的 `customEqOffset`（钳制 `[-6, +6]`）、`channelGains`（钳制 `[0, 1.5]`）、`mechanicalNoise`（钳制 `[0, 1.5]`）做严格类型校验与边界钳制，缺省时安全留空或回退默认值，杜绝损坏 JSON 引发 NaN 或异常。
4. **离线 WAV 导出同步（`src/engine/export/wav-exporter.ts`）**：
   - 渲染 `RecordingSession` 时若 `instrumentMeta` 包含 `customEqOffset` 或 `channelGains`，在离线 4 段母带 EQ 与分轨/主副增益计算中一并应用，保证混音台听到的与导出的 WAV 保持一致。

---

## 3. 模块三：纯网页 Web MIDI Output 直通（外接真 VST / 真电钢本体）

### 3.1 纯 TS 驱动层（新建 `src/engine/midi/midi-output.ts`，零 Vue 依赖）
封装 `MidiOutputDriver`：
1. 能力探测：`isWebMidiOutputSupported()`（校验 `navigator.requestMIDIAccess` 存在）；
2. 端口扫描与热插拔：`async refreshOutputs(): Promise<MidiOutputPortInfo[]>`，请求 `navigator.requestMIDIAccess({ sysex: false })`，遍历 `access.outputs` 返回所有 `state === 'connected'` 的 `{ id, name, manufacturer }`，并监听 `access.onstatechange` 实时通知上层端口上下线（若当前选中端口被拔出，自动清零选择并回调）；
3. 端口选择与防挂音发送：
   - `selectOutput(portId: string | null)`：切换端口或关闭前，先向旧端口发送 `allNotesOff()`；
   - `sendNoteOn(midi: number, velocity: number, channel = 0)`：发送标准 3 字节 `[0x90 | ch, midi & 0x7f, velocity & 0x7f]`，追踪当前已打开的音符集合；
   - `sendNoteOff(midi: number, channel = 0)`：发送 `[0x80 | ch, midi & 0x7f, 0]` 并移出活跃集合；
   - `sendControlChange(controller: number, value: number, channel = 0)`：发送 `[0xb0 | ch, controller & 0x7f, value & 0x7f]`；
   - `allNotesOff()`：逐个补发活跃音符 `noteOff`，并发送 `CC 64 = 0`（松踏板）+ `CC 123 = 0`（All Notes Off），**彻底杜绝外接 VST / 电钢卡键长鸣**；
   - `disconnect()`：先 `allNotesOff()`，清理 `onstatechange` 监听与内部状态。

### 3.2 设备 Store 与静音防重音联动（`src/stores/device.ts`）
1. 在 `engineRuntime` 中挂载单例 `midiOutput: new MidiOutputDriver(...)`（保持非响应式）。
2. 在 `useDeviceStore` 新增状态与方法：
   - `midiOutputPorts: ref<MidiOutputPortInfo[]>([])`
   - `selectedMidiOutputId: ref<string | null>(null)`
   - `midiOutputError: ref<string | null>(null)`
   - `muteLocalWhenMidiOut: ref<boolean>(true)`（默认 `true`：选中外接输出口后自动静音本地采样防重音双响，允许用户手动取消）
   - `isMidiOutputActive: computed(() => Boolean(selectedMidiOutputId.value))`
   - 方法：`scanMidiOutputs()`、`selectMidiOutput(portId: string | null)`、`disconnectMidiOutput()`、`setMuteLocalWhenMidiOut(mute: boolean)`。
3. **关键路由与双锁护栏**：
   - 本地采样是否出声：`const shouldPlayLocal = audioAllowed.value && !(isMidiOutputActive.value && muteLocalWhenMidiOut.value)`；
   - 转发外接 MIDI Output 的严格条件：**仅当 `isMidiOutputActive.value && audioAllowed.value && !engineRuntime.instrument.isAssessmentHardMuted()`** 时，在 `inputBus.onNote` / `onControlChange` 中转发音符与 CC64 给 `engineRuntime.midiOutput`；
   - **测评切入即时止音**：一旦 `setAudioAllowed(false)` 或进入测评硬静音，立刻调用 `engineRuntime.midiOutput.allNotesOff()`，绝不向外漏发哪怕一个音符；
   - **防回环提醒**：如果选中的 `MIDIOutput` 名称与当前已连接的 `USB MIDIInput` 名称完全一致，在弹窗给出温和提示（例如“检测到输入与输出为同一设备，如听到双声请开启本地静音或关闭琴体 Local Control”），但不强行阻断合法使用（如用电脑键盘驱动外接电钢发声）。

### 3.3 设备连接弹窗 UI（`src/components/DeviceConnectModal.vue`）
在现有 4 张设备卡下方新增简洁清晰的 **第 5 张卡片：「外接音源输出（MIDI Out / 真 VST）」**（`data-testid="midi-output-card"`）：
- 标题旁显示当前连接状态绿标（已选端口名）；
- 按钮：**「扫描输出端口」**（已连时显示 **「断开输出」**）；
- 扫描到端口后，渲染清晰的端口选择列表（单选胶囊或下拉 `<select>`，带完整 `aria-label`）+ **「外接时静音网页内置音源（防重音）」** `<ToggleSwitch>`；
- 简短实用提示（中英双语）：说明电脑端可通过免费开源 `loopMIDI`（Windows）或系统自带 `IAC Driver`（macOS）把音符直出本地 Pianoteq / Kontakt 等真钢琴 VST，或直连电钢本体扬声器；
- 在不支持 Web MIDI API 的环境（如 iOS Safari / Firefox 禁用态），优雅显示不可用提示，按钮禁用不报错。

---

## 4. 模块四：双语词典、版本合规与自动化测试

1. **双语全覆盖（`src/i18n/zh-CN.ts` & `src/i18n/en-US.ts`）**：
   - 补全 `instrument.mixer.*`（视图切换文案、5 路通道名、电平表标签、EQ 低/中/高、释键/踏板机械声、试听与重置文案）与 `devices.midiOut.*`（外接音源标题、扫描/断开、防重音开关、VST 桥接提示、错误本地化），中英双语零漏译、零英文串漏。
2. **版本与合规门禁（`v1.2.1`）**：
   - `package.json` 版本号升级至 **`1.2.1`**；
   - 同步更新 `CREDITS.md`、`public/CREDITS.md`、`public/THIRD_PARTY_NOTICES.txt` 至 `v1.2.1`（对齐 `.github/workflows/ci.yml` 门禁），确保 `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` 字节级一致。
3. **新增专项自动化测试 `tests/v121-studio-mixer-and-midi-out.spec.ts`**：
   - **测试 1（琴房双视图切换 & 键盘常驻不断连）**：挂载 `InstrumentView.vue`，验证顶部 `乐器台 | 混音台` 切换后底部 `PianoKeyboard` 实例未卸载、主内容切换为 `[data-testid="mixer-channel-strips"]`，且支持 `?tab=mixer` 初始直达；切回 `乐器台` 或卸载时 `cancelAnimationFrame` 被干净调用、无泄漏。
   - **测试 2（混音推子、EQ、机械声全链路联动与 M1–M4 持久化）**：在 `useInstrumentStore` 中修改 `customEqOffset`、`channelGains`、`mechanicalNoise`，断言 `engineRuntime.instrument` 实时同步；存入 `M2` 预设后重置再 `applyPreset('M2')` 完整恢复；验证 `normalizeInstrumentPresets` 对越界/非法值的安全钳制。
   - **测试 3（`MidiOutputDriver` 核心驱动与防挂音）**：Mock `navigator.requestMIDIAccess`，验证枚举 `outputs`、`sendNoteOn`（`0x90`）、`sendNoteOff`（`0x80`）、`sendControlChange`（`0xB0`）、以及切端口/断开时必发活跃音符 `noteOff` + `CC 64=0` + `CC 123=0`（All Notes Off）。
   - **测试 4（测评无声硬锁对 MIDI Out 同样生效 + 本地防重音）**：开启 MIDI Output + `muteLocalWhenMidiOut = true` 时，弹琴仅发外接 MIDI、不触发本地采样；切入无声测评（`setAudioAllowed(false)` / `setAssessmentHardMute(true)`）时立刻发 `allNotesOff()` 且后续按键**零外部 MIDI 转发、零本地出声**；断开 MIDI Output 后自动恢复本地发声。
   - **测试 5（`DeviceConnectModal.vue` 外接输出卡片渲染与交互）**：挂载验证 `[data-testid="midi-output-card"]` 在支持/不支持 Web MIDI 下的展示、端口选择与防重音开关可正常操作且具备完整 A11y 标签。

---

## 5. 验收与交付标准

执行以下全套验证全部通过后方可交付（注意工作区路径含空格，命令行用引号包裹）：
1. `npm run test` — 全量测试 100% GREEN（零失败、零超时）；
2. `npm run build` — `vue-tsc -b && vite build` 零错误；
3. CI 质量门禁自检：
   - `dist/assets/*.woff` 数量为 `0`；
   - `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` SHA-256 一致；
   - `dist/THIRD_PARTY_NOTICES.txt` 包含 `v1.2.1`；
4. 向用户汇报：新增/修改文件摘要、测试套件与用例总数、构建结果及桌面/手机端混音台与 MIDI Out 体验要点。

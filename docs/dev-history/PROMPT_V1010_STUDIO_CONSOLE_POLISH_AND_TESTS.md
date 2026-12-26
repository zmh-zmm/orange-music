# Orange Music v1.0.10 琴房加固第二棒任务书：混响无爆音切档 + M1–M4 预设闭环 + 控制台精修 + 真实挂载单测补盲

> **定位与背景**：承接已通过验收的第一棒（`v1.0.9`），本任务书完成无上下文独立审评（59/100）剩余的全部 **P1 与关键 P2 精修**，并补齐 `InstrumentView.vue`、`useInstrumentStore`、`StereoConvolutionReverb` 与 `RecordingsView.vue` 的真实组件挂载及集成单测盲区，让琴房（`/instrument`）在声学品质、交互手感、平板窄栏适配与测试覆盖上达到与练琴台同级的满血标准。

---

## 0. 必须严守的不可破坏红线

1. **零外网依赖与向后兼容**：旧 IndexedDB 中的 `instrument_presets`（无 `toneProfile`）与旧 `recording_sessions` 必须无缝兼容自动补默认值。
2. **保留 `v1.0.7`–`v1.0.9` 全部既有红线**：
   - 不破坏四档比例系统、`isCoarseTouchDevice` 触屏感知、Layer 副音色全链路保真、统一 `percussion-kit.ts`、双轨单心跳调度与分轨踏板隔离；
   - 不破坏 `dist/assets/*.woff = 0`、三份合规文档、真实 GitHub 仓库链接与根目录整洁。
3. **版本同步**：将 `package.json`（`1.0.10`）、`src/config/app.ts`（`v1.0.10`）、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md` 同步升至 `v1.0.10`。

---

## 1. 模块 1：双 Convolver 无爆音混响切档 + 干声滑条智能联动 + 采样率自适应 IR（治 P1-5、P2-5）

- **涉及文件**：`src/engine/audio/reverb.ts`、`src/stores/instrument.ts`、`src/views/InstrumentView.vue`
- **改造要求**：
  1. **双 `ConvolverNode` A/B 交叉淡变（彻底消除切换空间混响时的咔嗒爆音与尾音骤断）**：
     - `StereoConvolutionReverb` 内部维护两路并行卷积器 `convolverA / wetGainA` 与 `convolverB / wetGainB`（均接入输出母线），记录当前激活槽位 `activeSlot: 'A' | 'B'`；
     - `setPreset(preset)` 切换非 `'dry'` 空间时：将新 IR buffer 载入**非激活槽位**的 Convolver（此时其 gain 为 0，换 buffer 100% 静音零爆音），随后在 `45ms` 内对旧槽位平滑淡出至 `0`、新槽位平滑淡入至 `targetWet`，再切换 `activeSlot`；切至 `'dry'` 时仅将当前激活槽位平滑淡出至 `0`，保留自然尾音收束；
     - `swapConvolverBufferSmoothly` 同样复用该 A/B 交叉淡变机制，彻底消灭同步赋值 `this.convolver.buffer = buffer` 的爆音漏洞。
  2. **修复算法 IR 采样率偏移、种子碰撞与滑条拉链噪声**：
     - `generateImpulseResponseData(sampleRate, preset)`：一阶低/高频阻尼系数按 `sampleRate` 正确做时间常数归一化（兼容 `44.1k / 48k / 96k` 声卡，避免高采样率下听感变亮失真）；
     - 伪随机种子改用基于完整 `preset` 字符串的确定性 FNV/多项式哈希（彻底解决 `'studio'.length === 'golden'.length === 6` 导致的种子碰撞）；
     - `applyMixRamped(false)` 改用 `setTargetAtTime(target, now, 0.015)` 实现平滑无拉链（zipper-free）实时拖动。
  3. **解决选中「干声（dry）」时拖动 Wet 滑条变假控件（P1-5）**：
     - `useInstrumentStore` 维护 `lastSpatialReverbPreset`（非 `'dry'` 的最近空间预设，默认 `'studio'`）；
     - 当当前处于 `'dry'` 且用户把「混响深度 (Wet)」滑条拖至 `> 0` 时，自动切回 `lastSpatialReverbPreset` 并同步下发引擎（实时听出混响），再把滑条拖回 `0` 时听感与显示完全一致。

---

## 2. 模块 2：M1–M4 记忆预设 5 处漏洞闭环（治 P1-1、P1-4、P2-4）

- **涉及文件**：`src/config/audio.ts`、`src/engine/types.ts`、`src/stores/instrument.ts`、`src/stores/library.ts`、`src/views/InstrumentView.vue`、`src/engine/audio/instrument-engine.ts`、`src/i18n/types.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **修复 `useInstrumentStore.init()` 写盘竞态死代码（P1-1）**：
     - 在 `init()` 顶部读取 `const storedPatch = readStoredPatch()` 后直接保留布尔值 `const hadStoredPatch = Boolean(storedPatch)`，禁止在 `applyRoutingAndReverbToEngine()` 写完默认缓存后再重读 `localStorage`；确保清空 localStorage 或恢复备份后冷启动能真正加载 IndexedDB 中的自定义 M1。
  2. **预设纳入 `toneProfile`、动态副标题与一键恢复出厂默认**：
     - `InstrumentPresetConfig` 新增可选字段 `toneProfile?: PianoToneProfile`；`saveCurrentToPreset` 保存 `toneProfile` 并在更新 `activePresetId` 后立即调用 `persistActivePatch()`（刷新页面保持高亮）；`setToneProfile()` 触发时重置 `activePresetId = null`；`loadPresetConfig()` 同步恢复 `toneProfile ?? 'balanced'`；
     - 当用户把自定义音色存入 M1–M4 后，按钮下方副标题根据该预设当前的实际音色配置动态生成（如 `三角大钢琴+弦乐`、`打击乐鼓组`、`管风琴·分键`），不再死写旧名「独奏钢琴」误导用户；
     - 在记忆预设标题行提供克制的「重置默认」微按钮（带确认或轻提示），一键恢复出厂 M1–M4 预设并写回 IndexedDB。
  3. **长按存入防误覆盖（P1-4）**：
     - `InstrumentView.vue` 预设按钮补齐完整指针防护：仅允许主按键 `e.button === 0`（拦死桌面右键误覆盖）；启动新定时器前先 `clearLongPress()`；绑定 `@pointerup="clearLongPress"` 与 `@pointermove`（指针位移超过 `8px` 立即取消长按，防止平板/手机滑屏误覆盖预设）。
  4. **试听走完整路由且可取消前序试听（P1-4、P2-4）**：
     - `InstrumentAudioEngine` 新增 `previewActiveRouting()`（追踪并先清理上一次试听的 `setTimeout` 句柄与残留试听音符，按完整 `resolveKeyVoices()` 试听——若开启 Split 则同时示范左手低音 + 右手主音色，若开启 Layer 则听出真实双音色叠加，且试听音符在释放时不受外部延音踏板锁死悬音）；
     - `applyPreset()` 调用 `previewActiveRouting()`，点击 M2「钢琴+弦乐」/ M4「金色分轨」立刻听出真实叠层与分键效果。
  5. **设置页清空全部数据 / 导入备份与琴房状态同步（P1-4）**：
     - `useInstrumentStore` 新增 `reloadFromStorage()` 与 `resetToDefaults()`（重置内存路由/预设/录音并清理 `localStorage` 中的 `active_patch`）；
     - `libraryStore.clearAllData()` 调用 `instrumentStore.resetToDefaults()`，`libraryStore.importBackup()` 调用 `await instrumentStore.reloadFromStorage()`，杜绝旧内存覆盖刚导入的备份。

---

## 3. 模块 3：Layer 同音色碰撞 + 长音实时调参 + 踩踏板复击防错杀主音色（治 P1-6）

- **涉及文件**：`src/stores/instrument.ts`、`src/engine/audio/instrument-engine.ts`、`src/engine/audio/local-sampler.ts`
- **改造要求**：
  1. **彻底消除「禁用却带橙框选中 + `弦乐 + 弦乐`」碰撞**：
     - `useInstrumentStore.selectPrimaryInstrument(id)`：当 `routing.layerEnabled && routing.layerInstrument === id` 时，自动把 `layerInstrument` 顺延切换为不冲突音色（`id === 'strings' ? 'electric_piano' : 'strings'`）。
  2. **长音实时调节 Layer 混音比例**：
     - 在 `InstrumentAudioEngine` 音频图中为 `'layer'` 角色建立独立 `layerBusGain`（或在 `LocalNoteHandle` 暴露 `setGainScale(scale)`），拖动「副音色混音比例」滑条时通过 `setTargetAtTime(layerMix, now, 0.015)` **实时平滑调节正在发声的长音副声部音量**，而不只是等下一个音符才生效。
  3. **修复 Layer + 踩踏板同音复击错杀主钢琴**：
     - `InstrumentAudioEngine` 的 `activeSamplerHandles` 中为每次击键分配递增 `strikeId`（同一次击键产生的 `primary + layer` 共享同一个 `strikeId`）；同音复击淘汰叠层上限时，按**不同 `strikeId` 组数**裁剪并整组释放最早一次击键，杜绝只把第一次击键的主钢琴 `shift()` 杀掉却留下副弦乐。

---

## 4. 模块 4：双轨静音防死点 + 录制快照冻结 + 状态诚实化与细节收口（治 P1-8、P2-1/2/3/6）

- **涉及文件**：`src/stores/instrument.ts`、`src/views/InstrumentView.vue`、`src/engine/audio/local-sampler.ts`、`src/engine/audio/instrument-engine.ts`、`src/stores/device.ts`、`src/i18n/index.ts`、`src/components/RecordingExportSheet.vue`
- **改造要求**：
  1. **全轨静音态诚实禁用防死点（P1-8）**：
     - `InstrumentView.vue` 区分 `hasRecordedNotes`（任一轨道有录制音符）与 `hasUnmutedAudio`（至少一条未静音轨道有音符）；
     - 当 `hasRecordedNotes && !hasUnmutedAudio` 时，禁用「合轨试听」与「存入演奏档案」按钮并展示简短提示（如「当前全部音轨已静音，取消静音后可试听或保存」），彻底根治死点击与误导报错。
  2. **冻结录制时声学快照（P1-8）**：
     - `useInstrumentStore` 在 `startTrackRecord()` 时记录 `recordedPatchSnapshot`（含录制时的 `routing / reverbPreset / reverbWet / toneProfile`）；在 `saveRecordingToArchive()` 时优先使用该录制快照写入 `instrumentMeta`，不受用户录完后临时切音色/切干声试听的污染；轨道全部清空时清空快照。
  3. **三处体验诚实化与小痛点顺手收口**：
     - **诚实化「三力度就绪」徽章 & 移除 `pedals/up.mp3` 死下载（P2-2）**：`LocalMultiSampler` 仅当 `layeredBuffers.size >= 3` 时才置 `hdLayersReady = true`（手机/低内存单层加载诚实显示「音乐厅真采样就绪」而非「三力度就绪」）；清理全仓零调用的 `pedals/up.mp3` 下载解码，节省冷启动流量与内存；
     - **补齐 Split 摘要 & 37 键 `C3` 分界友好处理（P2-3）**：`formatActiveStudioSummary` 与键盘上方标题栏在 Split 开启时展示左手分键音色（如 `左: 弦乐 | 右: 三角大钢琴`）；在 37 键且起点为 `C3(48)` 时对 `C3` 分界点给清晰提示或默认避开无左手键的 `C3`，并在音色性格标题旁明确提示其作用于全局声学母线（P2-1）；
     - **`Z / X` 移八度同步持久化 + 视频导出前台提示（P2-6）**：`deviceStore.setOctaveShift()` 同步更新设置持久化（或与 `libraryStore` 对齐），确保 `Z/X` 快捷键与 `- / +` 按钮行为一致；`RecordingExportSheet.vue` 视频导出说明行增加「导出期间请保持页面在前台以保证流畅帧率」双语提示。

---

## 5. 模块 5：768px 竖屏平板窄栏防挤、无障碍补齐与琴房真实挂载单测补盲（治 P2-6/7/8）

- **涉及文件**：`src/views/InstrumentView.vue`、`src/components/PianoKeyboard.vue`、`tests/v090-core-perf-compliance.spec.ts`、新增 `tests/v1010-studio-console-and-mounts.spec.ts`
- **改造要求**：
  1. **修复 `768–1023px` 竖屏平板右栏 `md:col-span-5` 拥挤溢出**：
     - `InstrumentView.vue` 的 Split 分界点选择行改为上下结构（标题在上、5 个分界点按钮 `grid grid-cols-5 gap-1` 在下），在 250px 窄栏下英文 `"Split Point"` 与 5 个音名绝不挤压换行；
     - 双轨槽卡片在窄右栏下保证信息行可清晰展示（合理收紧按钮间距与 padding，不把轨道时长/音色名压到 `<100px`）；
     - 作品命名框 `<input>` 在桌面/平板补充 `md:text-[0.95rem]`（手机端仍保持 `text-[16px]` 防 iOS 放大）。
  2. **无障碍（A11y）收口**：
     - `InstrumentView.vue` 的两个 `ToggleSwitch` 分别传入 `:aria-label="msg.instrument.layerTitle"` 与 `:aria-label="msg.instrument.splitTitle"`；
     - `toneProfile` 的 `SegmentedControl` 传入 `:aria-label="msg.instrument.toneProfileTitle"`；
     - 预设、6 音色、5 混响、Layer/Split 副音色与分界点按钮补齐 `:aria-pressed`；
     - `PianoKeyboard.vue` 白键与黑键补齐 `:aria-label="wk.label"` / `:aria-label="bk.label"`。
  3. **修复旧测试错误签名并补齐琴房真实挂载与核心单元测试**：
     - 修正 `tests/v090-core-perf-compliance.spec.ts`（约 547 行）中调用 `engine.setRouting({ ... }, false)` 的错误二参签名，使其真正测试 `InstrumentRoutingConfig` 完整路由切换与 LRU 淘汰；
     - 新增 **`tests/v1010-studio-console-and-mounts.spec.ts`**，真实覆盖：
       - **混响单元测试（`StereoConvolutionReverb`）**：验证 `generateImpulseResponseData` 对 `'studio'` 与 `'golden'` 生成不同波形（无种子碰撞）、对 `48000` Hz 正确归一化、双 Convolver 切档无同步覆写激活槽位报错；
       - **`useInstrumentStore` 集成测试**：验证 `init()` 在无 localStorage 时确实从 IndexedDB 恢复自定义 M1；验证 `saveCurrentToPreset` 保存 `toneProfile` 且刷新不丢高亮；验证 `selectPrimaryInstrument` 自动解耦 Layer 同音色碰撞；验证 `'dry'` 档拖 Wet > 0 自动激活空间混响；验证 `resetToDefaults` / `reloadFromStorage` 同步清空与备份恢复；验证录制快照冻结不受保存前切换音色污染；
       - **`InstrumentView.vue` 真实挂载测试（`@vue/test-utils`）**：验证全轨静音时禁用「合轨试听 / 存入档案」并展示提示；验证预设按钮右键（`button: 2`）与短按抬起（`pointerup`）绝不误覆盖预设；验证两个 `ToggleSwitch` 与 `toneProfile` 分段具备非默认 `aria-label`；
       - **`RecordingsView.vue` 真实挂载测试（`@vue/test-utils`）**：验证自由即兴档案正确展示音色/混响元数据，且回放启动前调用 `preloadInstruments`；
       - 版本同步为 `1.0.10` / `v1.0.10`。

---

## 6. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **全量单测与构建**：
   - `npm run test` 全部测试套件 100% 绿灯（含新增 `v1010-studio-console-and-mounts.spec.ts` 与修复后的 `v090` 签名）；
   - `npm run build` 零错误通过，`dist/assets/*.woff = 0`，`dist/LICENSE.txt`、`dist/CREDITS.md`、`dist/THIRD_PARTY_NOTICES.txt` 与 `public/_headers` 完整无缺，根目录无临时文件。
2. **真机 / 浏览器实操验收（`npm run preview`）**：
   - 踩住延音踏板弹琴时连续切换 5 档空间混响：零咔嗒爆音、尾音自然过渡；选「干声」后再向右拖 Wet 滑条，自动切回空间混响并立即有声；
   - 先开 Layer（弦乐）再点主音色「弦乐」，副音色自动顺延不再撞车；长按和弦拖动「副音色混音比例」，副音色实时渐强/渐弱；
   - 点击 M2「钢琴+弦乐」和 M4「金色分轨」，试听清晰听出叠层和分键效果；
   - 录完 T1 后静音 T1，试听与存档按钮诚实禁用并给提示；
   - 视口 `768×1024`（竖屏平板）核查右栏 Split 5 按钮与双轨槽零溢出截断。
3. **提交推送上线**：全部通过后 `git commit` 并 `git push` 至 `main` 分支，核对 GitHub Actions CI 绿勾与 Cloudflare Pages 自动部署完成，汇报实证结果。

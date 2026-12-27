# Development History Archive (`v0.1` -> `v1.2.1`)

本目录归档了 **Orange Music** 从最初原型（`v0.1`）演进至 `v1.2.1` 的全部阶段性工程任务书与审评文档，用于追溯架构拆解、功能上线、视觉体系重塑与审计加固过程。

## 版本演进脉络 / Version Timeline

| 阶段 / Version | 核心里程碑 / Milestone | 对应任务书 / Documents |
| --- | --- | --- |
| **v0.1 — v0.2.4** | 核心乐理/音频/评分引擎解耦、移动端 5-Tab 重构、真实本地 MP3 采样、中英双语、iOS Safari 音频与防吞点击热修 | `PROMPT.md`, `PROMPT_MOBILE_UI.md`, `PROMPT_V02*.md` |
| **v0.3** | 3 力度真钢采样、纯算法立体声混响、合成鼓组、长难经典曲库、40 小节滑窗渲染与双手简谱视图 | `PROMPT_V03_AUDIO_HIFI.md`, `PROMPT_V03_SCORES_MASTERWORKS.md`, `PROMPT_V03_STABILITY_AND_JIANPU.md` |
| **v0.4** | 原创「曲馆」黑胶封面首页、两层公版经典微课程、歌曲乐段独立分级 | `PROMPT_V04_CURATED_HOME_AND_CRAFT.md`, `PROMPT_V04_COURSES_AND_POLISH.md` |
| **v0.5 — v0.5.7** | 单仓库双端响应式工作台、Oil 编辑部中轴排版、自托管中英字体系统、宽屏与明暗素描钢琴主图 | `PROMPT_V05_*.md` |
| **v0.6 — v0.7** | ±12 半音移调、未弹脉冲、黑键音名、隐藏键盘、60fps Canvas 瀑布流、`.mid` Web Worker 导入与听音练耳 | `PROMPT_V06_PRACTICE_HELPERS.md`, `PROMPT_V07_WATERFALL_MIDI_EAR.md` |
| **v0.8** | 全方位审评加固（静音硬锁、OSMD 并发护栏、备份校验与防 HTML 缓存污染） | `ORANGE_MUSIC_REVIEW.md`, `PROMPT_V08_AUDIT_HARDENING.md` |
| **v0.9.0** | 测评两级安全重对齐、短板校准、路由懒加载、字重裁剪、Workbox 离线预缓存与 AGPL-3.0 合规声明 | `PROMPT_V09_CORE_PERF_COMPLIANCE.md` |
| **v0.9.1** | WCAG AA 对比度与全局键盘焦点环精修、安全确认弹窗、真实 `fake-indexeddb` / Vue 组件单测与仓库根目录归档 | `PROMPT_V091_UI_A11Y_TESTS_HYGIENE.md` |
| **v0.9.2** | 方案 A 桌面首页提效、练琴台谱面优先与自然横屏/平板破壳、统一 BrandMark 与 7 项高频视觉细节清零 | `PROMPT_V092_PRACTICE_RESPONSIVE_DETAIL.md` |
| **v0.9.3** | 统一暖色磨砂弹层遮罩与桌面居中缩放入场、测评弹窗仪式感与优雅空态、`.roll-band`/`page-turn` 优化、`.focus-ring` 与品牌橙令牌收拢及手机低热区/层级收口 | `PROMPT_V093_MOTION_EMPTY_TOKENS.md` |
| **v1.0.0** | 零新增依赖的单条录音纯前端导出（标准 `.mid` / 离线高保真 `.wav` / 720p 瀑布流视频）、`/recordings` 导出面板与 `.github/workflows/ci.yml` 自动化发布门禁 | `PROMPT_V100_EXPORT_AND_CI.md` |
| **v1.0.1** | 练琴核心手感精修：声光节拍器默认关闭、精简键盘冗余命中/错音图例并保留谱眉计数徽章、双保险直涂五线谱绿红音符且跳步保留错红、强制双段同屏看谱与弹上段预读下段 | `PROMPT_V101_PRACTICE_SIGHTREADING_UX.md` |
| **v1.0.2** | 公版古典曲库翻倍扩充：5 个难度等级各新增 3 首真实双手名曲（主曲库 15→30 首、全本地 36 份 `.mxl`）、配齐 15 张满铺 AIC CC0 名画封面与独立分级乐段书签、Workbox 缓存扩至 128 条并如实更新署名 | `PROMPT_V102_REPERTOIRE_30_EXPANSION.md` |
| **v1.0.3** | 彩蛋加载动效「五线谱奔跑火柴人」：100% 纯手绘 SVG + 60fps CSS 合成动画（飘动暖橙小围巾），落地全屏方格开屏 Splash（含首帧暗色防白闪）、练琴台谱面加载迷你复用、全端 Logo 三连击隐藏召唤与点击小跳飘 `♪` 彩蛋 | `PROMPT_V103_STAFF_RUNNER_LOADER.md` |
| **v1.0.4** | 重构「五线谱奔跑火柴人」双关节嵌套跑步骨骼（髋+膝 / 肩+肘）、对侧 50% 相位同步与身体重心/谱线速度匹配，彻底解决刚体劈叉并完成 4 步态相位逐帧截图验收 | `PROMPT_V104_FIX_RUNNER_KINEMATICS.md` |
| **v1.0.5** | 盲评收官精修：手机竖屏瀑布流与琴键 1:1 视口实时对齐、深色模式全站除穿帮（Hero `mix-blend-lighten` / 混响激活 / 柔化迷你键 / 练耳语义对比 / 去 GATT UUID）、桌面 Toast 迁至顶栏右上角、动态设备图标、琴房 1440 首屏直达键盘、统一弹窗 `useDialogA11y` 焦点陷阱与 P2 细节清扫 | `PROMPT_V105_FINAL_DESIGN_POLISH.md` |
| **v1.0.6** | 公网发布前最终扫尾：简谱对比度与 4 处暗色漏色清零、桌面/手机两处导航错位修复、瀑布流加载层与 `@input` 实时滑条齐平、手机隐藏键盘防压键与横屏/1024px 谱高释放、`SideMenuDrawer` 焦点陷阱与 12 处表单无障碍补齐、高清夜曲封面重导及 `page-turn` 翻页防闪跳 | `PROMPT_V106_FINAL_BUG_SWEEP.md` |
| **v1.0.7** | 跨端比例重构：新增 `isWebStudioLayout` 统一平板（`768–1023px`）与桌面（`>=1024px`）网页工作室形态，落地 4 档原生 `html` 阶梯 `rem` 基准（零 `CSS zoom`）、平板去底栏直通杂志首页与单行练琴台（默认触屏 37 键、桌面 88 键减高至 `88px`）、全站琴房/档案/设置/录音/练耳 `md:` 多栏重构 | `PROMPT_V107_WEB_SCALE_TABLET_DESKTOP.md` |
| **v1.0.8** | 精准补丁：修复练琴台 B1 模式分段「测评模…」截断与中间空档（对称「练习模式 / 无声测评」+ `1024px` 提前释放 70/85/100% 降速），新增 `uiStore.isCoarseTouchDevice` 触屏指针感知，大尺寸横屏平板免弹电脑键盘横幅、默认 37 键宽键（保留手动切 88 键）、净化白键电脑键帽与 `A0` 提示、顶栏设备胶囊显示「触屏弹奏」 | `PROMPT_V108_TOUCH_TABLET_AND_TOOLBAR_POLISH.md` |
| **v1.0.9** | 琴房核心加固（第一棒）：修复抽屉 `page-turn` 音频静音/鼓组竞态与练琴/练耳全通道鼓组保护，恢复琴房/练耳 `A0–B0` 发声、虚拟键盘 `pointerId` 防划过断音、37 键八度平移、防空格踏板误触发及副音色滑条对齐；新建 `percussion-kit.ts` 统一 12 槽鼓组；实现 Layer 多声部录音/回放/三格式导出全链路保真、双轨单心跳调度、分轨踏板隔离与回放真采样预加载 | `PROMPT_V109_STUDIO_CORE_AUDIO_RECORDING_FIX.md` |
| **v1.0.10** | 琴房收官精修（第二棒）：双 `ConvolverNode` A/B 交叉淡变无爆音切混响、采样率归一化 IR 与 FNV 哈希防碰撞、干声拖 Wet 自动激活空间混响；M1–M4 预设竞态修复、纳入 `toneProfile`、动态副标题、重置默认、防右键/滑屏误覆盖与完整路由试听；Layer 同音色防碰撞、长音实时调混音比例、踩踏板同音复击按 `strikeId` 整组裁剪；双轨全静音诚实禁用与录制声学快照冻结、移除 `pedals/up.mp3` 死下载与诚实三力度徽章、768px 竖屏平板窄栏防挤、A11y 补齐及真实组件挂载与集成单测 | `PROMPT_V1010_STUDIO_CONSOLE_POLISH_AND_TESTS.md` |
| **v1.1.0** | 生产安全与 P0 止血加固（第一棒）：PWA `registerType: 'prompt'` + `orientation: 'any'` + 去重复图标预缓存 + Chunk 404 防死循环自动恢复 + 安全响应头与 `/index.html` 防缓存；逐字节还原 AGPL-3.0 原文、`THIRD_PARTY_NOTICES.txt` 同步 `v1.1.0` 与 `vue-echarts (MIT)` 并接入 CI 硬门禁；分离布局视口与 `visualViewport` 防平板软键盘坍塌卸载、平板触控热区 36px 保底与详情弹窗 `md:` 双栏适配；修复 bfcache 采样销毁、`MobileAudioUnlocker` 闭包泄漏、打击乐 `oneshot` 语义与双轨预加载取消令牌；备份导入保留 Layer `voiceRole`/`gainScale`、清洗畸形 `instrumentMeta` 与非法 `dateKey`、演示数据彻底隔离真实 `curriculumProgress` 并提供一键「清除演示示例」 | `PROMPT_V110_PROD_SAFETY_AND_P0_HARDENING.md` |
| **v1.1.1** | 练琴状态机、离线导出、档案练耳与本地导入全面加固（第二棒）：封堵无声测评暂停死锁、重构练琴定速单调增量拍位积分与切换参数先停旧调度器、修复简谱 33–40 小节分窗死锁 / 瀑布流视口实时对齐与超界边带 / 拖拽防误跳、外设断连自动清挂音与弹窗屏蔽键盘、五维评分器 `O(N)` 与全量错音薄弱段聚合；视频导出用户手势同步预解锁无参 `AudioContext` 与全链路清理、WAV 弦乐 440Hz 修正与零拷贝 `Blob`、MIDI 导出预扫描多声部与禁发 Ch9；修复练琴日历 `>25min` 变灰、练耳固定键域/防示范误触/`ear-demo` 清理、档案回放锁定大钢琴及设置单向同步与防写风暴；加固长 MIDI 线性极值/二分/5万音符上限/空小节 `-1`、MusicXML 拒空谱、导入先落库与同源缓存、封面 `MIDI` 徽标、清理僵尸收藏与清空收藏防复活、按住换八度自动放键及原子 `setReverb` 保护淡变斜坡 | `PROMPT_V111_PRACTICE_EXPORT_IMPORT_FIX.md` |
| **v1.1.2** | 第三棒轻量收官精修：拆分零依赖 `date.ts` / `import-limits.ts`、异步加载 `DesktopEditorialHome` 与 `JSZip` / `scorer` 切断首页重包预加载、`workbox` `globIgnores` 排除 OSMD / ECharts 并接入 `/assets/*.js` 运行期缓存；补齐全站 8 处 `ToggleSwitch` / 5 处 `SegmentedControl` / 导航 / 手风琴 / 调性按钮 / 彩蛋浮层 A11y 与对比度，升级 `useDialogA11y` 多弹窗 LIFO 栈控与 `initialFocusRef`，补全杂志 5-Tab 与迷你钢琴键盘操作及失焦防粘连；新增 `/:pathMatch(.*)*` 404 兜底、统一 `resolveActiveNavIndex('/settings') === -1`、桌面 5-Tab URL query 双向同步；清零英文漏译（阶梯 `focusSkillEn` / 抽屉徽章 / `bars` / `Piano Learner`）、清理源码外部参考词与废弃 `pedals/up.mp3` | `PROMPT_V112_PERF_A11Y_I18N_CLEANUP.md` |
| **v1.2.0** | 音乐厅音质底层大升级（A 方案第一棒）+ 手机筛选胶囊修复：从 Salamander V3 无损 FLAC 重制 192 kbps 三力度层（`v3/v9/v15` × 29）+ 6 音区真实制音毡释键采样 + 踏板共鸣；引入 HybridReverb2（CC-BY-SA-4.0）4 档实测音乐厅立体声 IR（离线/加载前算法 IR 兜底）；由 FluidR3_GM.sf2 无损渲染 4 款副音色 17 点 160 kbps 加密采样；重构母带 36Hz 高通 + 4 段 EQ（含 230Hz 低中频浑浊清理）、0.4ms 瞬态起音、宽松压限 / 0.94 软削波、混响 280Hz 高通与离线导出对齐；解除现代手机单层力度降级，预留混音台 API，并修复移动端横滑筛选胶囊 GPU 瓦片撕裂 | `PROMPT_V120_AUDIO_QUALITY_AND_MOBILE_CHIP_FIX.md` |
| **v1.2.1** | 琴房声学混音台（A 方案第二棒）+ Web MIDI Output 外接真音源直通：在琴房内新增 `乐器台 \| 混音台` 双视图切换并保持 M1–M4 预设栏与底部 `PianoKeyboard` 常驻不断音；落地 `StudioMixerPanel.vue`（立体声峰值电平表、5 路推子、真实大厅混响联动、3 段自定义 EQ 与释键/踏板机械声微调）；全链路持久化与 WAV 离线导出同步；新增纯 TS `MidiOutputDriver`（端口扫描、热插拔、防挂音 `CC 64/123`、输入输出回环提醒、本地静音防重音及测评无声硬锁同步静默） | `PROMPT_V121_STUDIO_MIXER_AND_MIDI_OUT.md` |

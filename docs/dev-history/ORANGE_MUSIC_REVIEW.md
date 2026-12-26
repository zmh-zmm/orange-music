# Orange Music 审评报告（并行审评汇总 · 可直接执行）

- **审评日期**：2026-12-25
- **项目根目录**：`C:\Users\张蒋璋\Desktop\反重力钢琴\orange music`（下文所有路径均相对该根目录，格式 `路径:行号`）
- **审评方式**：主会话 + 2 个**只读**子 Agent 并行（前端专家 / 静态服务与本地数据层专家），主会话负责证据抽检、去重、级别校准与契约交叉核对
- **改动约束**：本次审评**未修改任何源码或配置**（审评前后文件数 327、字节数 10,977,978 完全一致，无文件写入时间变化）；本报告是唯一新增文件
- **证据规则**：每条问题均标注实际读取到的 `路径:行号` + 函数/组件/配置键；未在代码中确认的内容**不进入问题清单**，只进第 8.2 节「待确认疑点」

---

## 0. 范围说明（执行前必读）

本仓库是**纯前端本地优先 PWA，没有后端服务器 / REST 接口 / 数据库 / 登录鉴权**。已核实：

- 全仓 `fetch()` 仅 5 处（`src/stores/library.ts:431`、`src/engine/audio/reverb.ts:217` 与 `:279`、`src/engine/audio/local-sampler.ts:216`、`src/engine/audio/synth.ts:112`），全部拉取 `public/` 下的同源静态资源；
- 无 `VITE_` 环境变量、无 `Authorization`/鉴权头、无 `server/api` 目录；持久化为 IndexedDB（`src/storage/repository.ts`）+ localStorage；部署为 Vercel 纯静态托管（`vercel.json`）。

经用户拍板，原「后端审评」重定义为**静态资源服务 + 本地数据层**审评，原「前后端契约交叉核对」重定义为**内部数据契约交叉核对**（第 3 章）。因此本报告不含、也不应虚构任何后端问题（JWT、SQL 注入、连接池、IDOR 等在本仓库不存在）。

**修复前必读的三条约束**：

1. 不要重命名或移动 `public/` 下的任何资源文件 —— 会触发 OM-12 的缓存污染（HTML 被当作资源缓存 90 天）。
2. 改动 IndexedDB 结构（新增 store/索引/字段）前先看决策点 **D-04**。
3. 改动资源 URL 规则或部署形态前先看决策点 **D-08**。

---

## 1. 结论摘要

| 级别 | 数量 | 编号 | 含义 |
| --- | --- | --- | --- |
| **P0** | **2** | OM-01、OM-02 | 安全/合规漏洞、数据污染、核心测评不可信 |
| **P1** | **13** | OM-03 ~ OM-15 | 状态机竞态、跨层契约冲突、关键容错缺失、显著性能瓶颈 |
| **P2** | **12** | OM-16 ~ OM-27 | 体验打磨、类型补全、死代码、文档不一致 |
| 合计 | **27** | — | 另有 8 项需人工拍板（D-01 ~ D-08）、6 项待确认疑点 |

**最高优先级结论**：OM-01 存在一条**无需弹琴即可伪造满分测评报告**的完整路径（模拟演示 → 测评会话 → `isDemo:false` 落库 → 计入首页最高分/课程解锁），直接违反 `AGENTS.md` 防脏数据红线；OM-02 在用户可见 UI 与 PWA 安装清单中使用第三方商业钢琴品牌名，违反 `AGENTS.md` 合规红线。

---

## 2. 技术栈与结构速览（已核实）

- **框架**：Vue 3.5 `<script setup lang="ts">` + Vite 8 + TypeScript 6 + Pinia 4 + Vue Router 5（hash 路由，视图全部同步导入）+ Tailwind CSS 4
- **音频**：纯 Web Audio 自研链路 —— `InstrumentAudioEngine`（母带链末端 `masterGain` 硬锁）+ `LocalMultiSampler`（3 力度层/踏板/复音抢占）+ `PianoSynthEngine`（兜底）+ `PrecisionMetronome` + `MobileAudioUnlocker` + `StereoConvolutionReverb`
- **乐谱**：opensheetmusicdisplay 3（SVG）+ 自研 MusicXML/MIDI 解析 + 简谱转换 + Canvas 瀑布流
- **输入**：自研 `PianoInputBus` 统一 BLE-MIDI / Web MIDI / 电脑键盘 / 模拟 BLE 四源
- **持久化**：idb 8 → IndexedDB `orange-music-studio-db`（version 硬编码 1；store：`reports`/`recordings`/`customScores`/`meta`）+ localStorage（收藏、当前音色、谱面/练习偏好、主题、语言、引导标记）
- **静态资源**：`public/samples`（141 mp3 + `manifest.json`）、`public/scores`（21 mxl）、`public/covers`（15 webp）、`public/hero`（2 webp）—— 代码引用与落盘文件**一一对应，无孤儿无缺失**
- **PWA**：vite-plugin-pwa（`autoUpdate`）；预缓存仅 `js/css/html/ico/png/svg`，mp3/mxl/webp/woff2 全靠运行时 `CacheFirst`
- **测试**：vitest + jsdom（本次审评未执行任何构建/测试命令）

---

## 3. 内部数据契约交叉核对（单列章）

前端专家提交的「隐式假设」与数据层专家提交的「实际约定」逐项比对结果：

| 契约项 | 前端隐式假设 | 数据层 / 静态服务实际约定 | 核对结论 | 关联问题 |
| --- | --- | --- | --- | --- |
| 资源 URL 规则 | 采样/乐谱为**绝对根路径** `/samples/`、`/scores/`，未使用 `import.meta.env.BASE_URL`，`vite.config.ts` 未设 `base`，PWA `start_url/scope` 均为 `/`（`src/config/audio.ts:63-70`） | 141 mp3 / 21 mxl / 15 cover / 2 hero 全部落盘且路径匹配，无孤儿（`src/engine/audio/local-sampler.ts:267-275,306-312,358-370`） | **当前根路径部署下一致**；一旦部署到子路径（如 GitHub Pages）会全量 404 → 降级合成器，并叠加 OM-06 的重试风暴 | OM-06、OM-12、D-08 |
| 采样清单 | `public/samples/manifest.json` 运行时从不读取，`src/config/audio.ts:123-223` 的 `LOCAL_SAMPLE_PACKS` 是唯一真源 | manifest `version:2`，`velocityLayers` 为**对象映射**且缺 `supportsSustain`，与运行时 `LocalSamplePackSpec`（**数组**）结构不兼容；仅 `tests/v03-hifi-audio.spec.ts:345-424` 读取 | **双源可静默漂移**，且结构不可互换 | OM-24 |
| IR 混响 | `/samples/ir/{studio,hall,concert,golden}.mp3`，`dry` 无文件；加载失败静默保留算法 IR；用 `presetRequestToken` 防旧结果覆盖 | 4 个 IR 文件确认落盘 | 路径一致；「失败静默」归入统一容错问题 | OM-06 |
| 乐谱解析字段 | `ParsedScore` 必填 `id/title/composer/targetBpm/totalMeasures/musicXml/notes/steps/measures/timeSignature/pedalEvents?`；失败一律 `null`，不区分 404/解压失败/解析失败；`parsedCache` 除 `importBackup` 外永不失效 | `mxlUrl` 全部来自编译期常量（`src/data/score-catalog.ts`、`src/data/courses.ts`），**无路径穿越/越界风险** | 字段契约一致；失败语义缺失 + 无失败态 | OM-06、OM-15、OM-26 |
| IndexedDB 契约 | 4 个 store + `by-createdAt` 索引 + 导出包 `appId/version`；`getDb()` 会**缓存 rejected promise** | DB 名 `orange-music-studio-db`（`src/config/app.ts:26`）、version=1（`src/storage/repository.ts:190`）、meta 键 `user_settings`/`curriculum_progress`/`demo_initialized`/`instrument_presets`；`by-createdAt` **声明但从未使用** | 结构一致；失败缓存与索引闲置分别归入 | OM-08、OM-09、OM-22 |
| 列表 / 分页 / 体积 | 无分页、无上限；`refreshAll` 一次性 `getAll` 5 个源；`RecordingSession.events` 为完整事件流 | `getReports/getRecordings/getCustomScores` 均为 `getAll` + 内存排序；`customScores` 存完整 `musicXml`；每次写入后重读全库 | **两端一致确认无分页**，长期使用必然劣化 | OM-09 |
| 错误与空值约定 | 引擎层普遍 `catch → null/false`；唯一带语义的 `session.scoreLoadError='load-failed'` 无任何视图消费 | 5 处 fetch 全部无超时、无 `AbortController`、失败静默；`instrument-engine.ts:738-743` 的 12s `Promise.race` 只改状态不中断请求 | **失败语义整体缺失**，UI 无法区分资源不存在/解码失败/网络失败 | OM-06、OM-15 |
| 事件时间戳 | 所有 `NoteEvent.timestampMs` 必须与 `performance.now()` 同源；mock-ble 为**计划**时间且同批次和弦共享同一 timestampMs | 无后端侧；消费方强依赖该约定（`PianoKeyboard.vue:136-143` 900ms 窗口、`input-bus.ts:110-127` 480ms 踏板双击、`session.ts:612-621` 偏移计算） | 约定成立；同 timestampMs 的命中判定可能重复计数 → 见 8.2 待确认 | 8.2 |
| 备份包契约 | 设置页仅使用 `'merge'` 导入（`src/views/SettingsView.vue:160`） | bundle 含 `appId/version/exportedAt/settings/reports/recordings/customScores/curriculumProgress/instrumentPresets`，**不含收藏**；导入仅校验 `Array.isArray(bundle.reports)`，`appId/version` 从不校验 | **导入侧校验缺口 + 备份边界缺口** | OM-11、OM-14 |
| 缓存与部署 | 依赖「资源存在且返回 200」，fetch 侧仅判 `res.ok` | `vercel.json` 仅对 `/sw.js`、`/manifest.webmanifest`、`/assets/*` 配头，`/samples/`、`/scores/`、`/covers/`、`/hero/` 无显式 `Cache-Control`；catch-all rewrite → `/index.html`；Workbox 媒体缓存 `statuses:[0,200]` + 90 天 | **存在跨端冲突**（见 X-1） | OM-12 |
| localStorage 键集合 | 部分 key 硬编码 `'orange_music_*'`，未走 `APP_CONFIG.storageKeyPrefix` | 键集合：收藏 / 当前音色 / 谱面偏好 / 练习偏好 / 主题 / 语言 / 引导标记，**均不在清空与备份范围内** | **双写无统一边界** | OM-14、OM-21 |

### 跨端冲突提炼（重点）

- **X-1｜资源缺失会被永久缓存成 HTML**：`vercel.json:3-8` 的 catch-all rewrite 在资源缺失时返回 `200 + index.html`；Workbox 媒体缓存 `cacheableResponse.statuses:[0,200]`（`vite.config.ts:133-187`）会把它当有效响应缓存 90 天；前端 fetch 仅判 `res.ok`（`src/stores/library.ts:431-436`、`src/engine/audio/local-sampler.ts:216-220`），无 Content-Type/魔数校验。三者叠加 → 任何资源改名或漏发布都会让客户端**长期静音/无谱**，修好文件也不恢复。→ OM-12
- **X-2｜失败语义整体缺失**：数据层与引擎层一律 `null/false` + 无超时/无中断，UI 无失败态 → 用户面对的是「点了没反应」而不是可读错误。→ OM-06、OM-15、OM-08
- **X-3｜双写存储无统一边界**：IndexedDB 与 localStorage 的清空/备份范围不一致，文案却承诺「已清空本设备上的全部练琴数据」。→ OM-14、OM-21
- **X-4｜采样清单双源**：`public/samples/manifest.json` 与 `src/config/audio.ts` 结构不兼容且运行时只认后者，改错一处不会有任何报错。→ OM-24
- **X-5｜根路径硬假设**：前端绝对路径 + PWA `scope:/` + Vercel 无 `base`，子路径部署全量失效。→ D-08

---

## 4. Batch 1 — P0 立即修复（安全/合规、数据污染、核心测评不可信）

### OM-01｜P0｜测评模式可被「模拟演示」代打，生成真实测评报告并计入首页最高分

- **来源**：前端专家 FE-01（主会话已逐行复核）
- **位置**：
  - `src/views/PracticeView.vue:281-293`（`handleMockDemoAction`，完全不判 `sessionStore.mode`）
  - `src/views/PracticeView.vue:658-671`、`:1194-1211`（「模拟演示」按钮是「提交测评」按钮的 `v-else` 分支 → 测评模式且会话未激活时仍可见可点）
  - `src/stores/session.ts:519-521`（`recordingPrimarySource` 可为 `'mock-ble'`）、`:523-527`（测评分支接受 `withMockAutoPlay`）、`:448-459`（倒数结束后调用 `deviceStore.startMockPlayback`）
  - `src/stores/session.ts:594-634`（`handleIncomingNote` 不区分 `event.source`，把 mock 音符写入 `recordingEvents` 并喂给 follower；`:626` 命中即 `correctPressCount++`）
  - `src/stores/session.ts:636-701`（`finishAssessment` 的 0 音符保护只看数量；最终写出 `kind:'assessment'`、`source:'mock-ble'`、`isDemo:false`）
  - `src/stores/device.ts:119-124` + `src/engine/midi/mock-ble-driver.ts:413-438`（mock 音符以 `source:'mock-ble'` 进入 `inputBus`）
- **根因**：session 层没有把「模拟琴自动演奏」与「用户演奏」区分开；测评入口允许 `withMockAutoPlay`，记录与判定环节也不过滤来源。
- **影响**：一条无需弹琴的路径即可伪造接近满分/5★ 的测评报告，并污染首页最高分、连续练琴天数、雷达图、课程解锁与档案页高分筛选。直接违反 `AGENTS.md`「禁止伪造 100 分 5★ 或计入首页测评最高分」。
- **修复方案**：
  1. 测评模式下隐藏或禁用「模拟演示」入口，或 `startSession` 在 `mode==='assessment'` 时强制 `withMockAutoPlay=false`（同时处理 `restartSession` 的 `wasMock` 透传，`src/stores/session.ts:556-560`）；
  2. `handleIncomingNote` 的测评记录与判定分支丢弃 `event.source==='mock-ble'`；
  3. 兜底：`finishAssessment` 若 `recordingPrimarySource==='mock-ble'` 或事件源含 mock-ble，按「0 有效音符」路径拒绝出报告。
- **验收标准**：切到测评模式 → 不点「开始测评」而点「模拟演示」→ 不产生 AssessmentModal、IndexedDB `reports` 无新增、首页最高分不变；练习模式「模拟演示」行为保持不变。

### OM-02｜P0｜UI 与 PWA 安装清单使用第三方商业钢琴品牌名（违反 AGENTS.md 合规红线）

- **来源**：数据层专家 BE-01（主会话已复核命中位置）
- **位置**：
  - `src/data/editorial-home.ts:69`、`:70`、`:95`、`:96`（首页目录文案）
  - `src/i18n/zh-CN.ts:207`、`:404`、`:405`、`:425`、`:569`、`:580`、`:623`；`src/i18n/en-US.ts:207`、`:404`、`:405`、`:425`、`:569`、`:580`、`:611`、`:623`
  - `src/components/desktop/DesktopEditorialHome.vue:735`、`:738`、`:884`、`:962`、`:1179`（功能文案）；`:1920`、`:1921`（页脚署名，**见 D-01**）
  - `vite.config.ts:80`（VitePWA `manifest.description`）
  - `tests/v055-typography-system.spec.ts:86`（断言固化了含品牌名的文案）
- **根因**：`AGENTS.md:9` 明令「严禁引入任何第三方商业钢琴品牌名称」，但品牌型号名已扩散到首页文案、音色名、状态胶囊、试听提示与 PWA 安装描述。
- **影响**：AGPL 开源项目在用户可见界面与安装清单中使用商业品牌名，存在商标/合规风险（`CREDITS.md` 中的 Salamander/VSCO2 属合规署名，UI 宣传语不是署名）。
- **修复方案**：UI / i18n / manifest 文案改为中性描述（如「三力度真钢采样」「音乐厅三角钢琴」），品牌与型号只保留在 `CREDITS.md` 署名段；同步修正 `tests/v055-typography-system.spec.ts:86` 的断言。页脚署名是否保留型号名按 **D-01** 拍板。
- **验收标准**：`src/**`、`vite.config.ts`、`index.html` 中 `Yamaha` 零命中（`node_modules` 与 `CREDITS.md` 除外）；`npm run test` 全绿。

---

## 5. Batch 2 — P1 核心体验与跨层修复

### OM-03｜P1｜全局键盘驱动在所有路由生效并吞键；session 输入订阅永不退订，离开练琴页仍会自动开会话

- **来源**：FE-02（主会话已复核）
- **位置**：`src/engine/midi/keyboard-driver.ts:129-135`（`start()` 挂 window 级 keydown/keyup/blur）、`:169-173`（`shouldIgnoreTarget` 只排除 INPUT/TEXTAREA/SELECT/contentEditable，**不含 BUTTON**）、`:176-205`（Z/X/空格/映射键一律 `e.preventDefault()`）；`src/stores/device.ts:147-149`（`initDrivers` 即启动）、`:279-287`（仅 `setKeyboardEnabled(false)` 会停）；`src/stores/session.ts:86-88` 与 `:389-423`（`busNoteUnsub/busCcUnsub/busShortcutUnsub` 全项目无任何调用点）、`:594-604`（`!isSessionActive && mode==='practice'` 时任意 noteOn 自动激活会话并起节拍器）
- **根因**：键盘驱动是 window 级单例，没有路由/焦点守卫；session 的总线订阅只增不减；自动激活只判 mode 不判路由。
- **影响**：①在曲馆/档案/设置等任意页面按 A–L、1–0、空格都会发声，且空格被 `preventDefault` 吞掉 → 无法用空格激活已聚焦按钮、无法空格滚屏（键盘可达性受损）；②访问过一次 `/practice` 后，在其他页面按任意琴键会静默开启练习会话并启动节拍器。
- **修复方案**：①键盘驱动按路由启用（仅 `/practice`、`/instrument` 且无模态层时 `start()`，离开时 `stop()` + `releaseAll()`）；②`shouldIgnoreTarget` 增加 `BUTTON`/`A`/`[role=button]`，或对可交互元素不 `preventDefault`；③session 提供 `disposeBusSubscriptions()` 并在 `PracticeView` 的 `onBeforeUnmount` 调用；④自动激活增加 `route.path==='/practice'` 判定（或改为必须显式点「开始」）。
- **验收标准**：在 `/` 按 A/S/D/空格 → 无声音、空格可滚动、按钮可用；在 `/practice` 按键正常发声；离开 `/practice` 后按键不再让 `sessionStore.isSessionActive` 变 true、节拍器不启动。

### OM-04｜P1｜测评可被静默中止/重来（最低三键快捷键、切模式、路由离开），且 21/22/23 音符被吞

- **来源**：FE-03（主会话已复核）+ 路由离开路径（主会话补充）
- **位置**：`src/engine/midi/input-bus.ts:71-88`（`LOW_KEY_SHORTCUT_MAP` 命中即 `emitShortcut` 并 `return`，该键 noteOn/noteOff 都不再下发）；`src/stores/session.ts:412-422`（`toggle-mode` → `setMode`）、`:216-231`（`setMode` → `stopSession(false)` 静默丢弃进行中测评）、`:573-592`（`stopSession(false)` 不结算、不提示、不重新 `syncAudioLock`）；`src/views/PracticeView.vue:565-573`（`onBeforeUnmount` 直接 `stopSession(false)` → 测评静默作废）
- **根因**：快捷键在 `emitNoteEvent` 最外层无条件生效，不看 `mode`/`isSessionActive`；所有「停止」路径都走静默丢弃。
- **影响**：测评中按 B0 → 模式切回练习并解除静音、测评无结算无提示；按 A0 → 从头重来；按 A#0 → 暂停；含 21/22/23 音符的曲目永远无法满分；离开 `/practice` 路由 = 测评静默作废且无任何提示。
- **修复方案**：①快捷键仅在 `mode==='practice'`（或 `!isSessionActive`）时下发，测评模式下 21/22/23 的 note 事件必须正常下发、只屏蔽快捷键副作用；②`setMode` 与路由离开在 `isSessionActive && mode==='assessment'` 时先弹确认（结算或放弃），不允许静默丢弃；③`stopSession(false)` 至少触发一次 UI 提示。行为变更涉及用户预期，见 **D-07**。
- **验收标准**：测评进行中按 B0/A0/A#0 → 模式不变、无声、不重启；选择「结算」才生成报告；离开 `/practice` 时出现确认或提示。

### OM-05｜P1｜测评静音硬锁无引擎侧门闸，10+ 处可单方面解除

- **来源**：FE-04（主会话已复核 `setMuted` 实现与全部解除点）
- **位置**：`src/engine/audio/instrument-engine.ts:336-350`（`setMuted` 直接改 `masterGain`，无任何 mode 判定）；解除点：`src/stores/instrument.ts:236`、`:386`、`:441`（`setAudioAllowed(true)`）、`src/views/EarTrainingView.vue:151-152`、`src/views/RecordingsView.vue:140`、`:160`、`src/components/desktop/DesktopEditorialHome.vue:261`、`:278`、`:381`、`:390`、`:395`、`src/engine/audio/score-preview.ts:56-63`（仅靠外部 `isHardMutedLocked()` 回调兜底）；`src/App.vue:56-62`（`page-turn` 过渡 `mode=undefined`，新旧视图同时挂载）；`src/stores/session.ts:573-592`（`stopSession` 不重新 `syncAudioLock`）
- **根因**：「测评强制无声」只靠 `session.syncAudioLock()` 在少数时机调用，引擎侧是谁最后调用谁赢。
- **影响**：`mode` 仍为 `assessment` 时，进入琴房/录音/耳训/首页迷你琴键/曲目试听都会解除静音；`page-turn` 过渡期新旧视图并存时，新视图 `onMounted` 的解锁会在旧视图卸载前生效。
- **修复方案**：①把硬锁下沉到引擎：`setMuted(false)`/`setAudioAllowed(true)` 需向 session 查询（或引擎持有仅 session 可写的 `hardMuteLocked` 标志），assessment 时拒绝并保持 0；②`stopSession`/路由离开后统一 `syncAudioLock`；③`page-turn` 过渡期间避免副作用型 `onMounted`（改 `onActivated` 或路由守卫后置）。
- **验收标准**：`mode==='assessment'`（含会话未激活）时从抽屉进入 `/instrument`、`/ear-training`、`/recordings`、首页迷你琴键与曲目试听，`instrument.isMuted()` 始终为 true；回到 `/practice` 后静音态与离开前一致。

### OM-06｜P1｜采样/乐谱/IR 加载失败无退避、无超时、无中断，且静默吞错

- **来源**：FE-05 + BE-14 + FE-C7（合并；主会话已复核 `ensureInstrumentLoaded`）
- **位置**：`src/engine/audio/instrument-engine.ts:699-772`（`ensureInstrumentLoaded` 只对 `'ready'` 与 inflight 短路，`'fallback'` 会重建 `LocalMultiSampler` 重跑 `load()`；`:765-767` `finally` 删除 inflight）、`:563-565`（采样未 ready 时**每个 noteOn** 都触发）、`:738-743`（12s `Promise.race` 只改状态不中断请求）；`src/App.vue:32-35` + `src/engine/audio/instrument-engine.ts:304-306`（任意触摸/按键触发 `unlockSync`）；`src/engine/audio/local-sampler.ts:213-224`、`src/engine/audio/reverb.ts:208-229` 与 `:275-295`、`src/engine/audio/synth.ts:108-121`（fetch 无 `AbortController`/超时）；`src/stores/library.ts:429-449`（`catch → return null`，UI 无提示）
- **根因**：无失败记忆/退避、无请求中断、错误一律降级为 `null/false`。
- **影响**：离线或资源 404 时，每个音符/每次触摸都会重下整包采样（grand_piano 30+ 文件、并发 6），叠加 `emitStatus` 高频写 store → 全局重渲染；乐谱请求可无限挂起且无任何提示。
- **修复方案**：①为每个 `InstrumentId` 记录失败次数与下次可重试时间（指数退避），冷却期内直接返回 fallback；②`noteOn` 不触发加载，只由 `preloadActive`/`unlockSync` 触发一次；③统一 fetch helper（`AbortController` + 单文件超时）；④失败区分 `not-found`/`decode-failed`/`timeout`，UI 至少给出可读提示。
- **验收标准**：断网后进入练琴页连弹 20 个音 → `/samples/**` 请求 ≤ 1 轮且 `sampleStatus` 稳定在 `fallback`；乐谱请求 10s 内给出明确失败提示。

### OM-07｜P1｜`ScoreViewer.loadAndRenderScore` 无序号/并发保护，多触发源可并发进入同一 OSMD 实例

- **来源**：FE-06（主会话已复核入口与 resize 路径）
- **位置**：`src/components/ScoreViewer.vue:610-758`（入口无 in-flight/序号校验；`:648` 才置 `rendering`；`loadedXmlKey` 在 await 之后才写；`:752-754` 把 `err.message` 直接写进 `renderError`）、`:760-782`（`handleResizeRerender` 不看 `rendering` 直接 `osmd.render()`）、`:784-798`（score/transpose 与 zoom/expanded/rotated 两组 watch 各自 `nextTick` 触发）
- **根因**：切曲、展开大谱架、缩放、窗口变化可在同一 tick 内多次触发；「已渲染」标记在 `await` 之后才写。
- **影响**：OSMD 被并发 `load/render`，可能出现渲染中断、谱面空白、`renderError` 弹英文异常、光标索引与渲染窗口错位导致跟随高亮跳位。
- **修复方案**：引入 `renderSeq`（与 `session.loadScore` 的 `loadSeq` 同构）+ 单一 in-flight Promise，过期结果丢弃；`handleResizeRerender` 在 `rendering` 为真时跳过或排队；`loadedXmlKey` 在 `await` 前写入期望值。
- **验收标准**：快速连切 3 首曲目并同时点「展开大谱架」→ 始终显示最后选择的曲目、无 `renderError`、光标索引与 `currentMeasureNumber` 一致。

### OM-08｜P1｜存储不可用无兜底且失败被永久缓存，启动期会中断初始化（可致白屏）

- **来源**：FE-07 + BE-05 + FE-09（localStorage 部分合并；主会话已复核）
- **位置**：`src/storage/repository.ts:186-210`（`dbPromise` 只赋值一次，`openDB` 失败后永久 rejected；无 `blocked`/`terminated`）；`src/stores/library.ts:288-298`（`init` 只有 `finally` 无 `catch`）、`:506-568`（`saveRecordingOnly`/`saveAssessmentOutcome`/`deleteRecording`/`updateSettings`/`seedDemoData`/`clearAllData`/`clearDemoData`/`exportBackup`/`importBackup` 全部裸 await）；`src/stores/instrument.ts:280-301`；`src/App.vue:37-44`（`await Promise.all` 失败 → `initDrivers`/`setMasterVolume`/`applyShortcutSettings` 全部不执行）；`src/i18n/index.ts:14-18`（**模块级** `localStorage.getItem` 无 try/catch → 存储被禁用时整个应用白屏）；`src/stores/theme.ts:10-17`、`:52-58`
- **根因**：持久化层失败即抛，store 与 App 都没有降级路径；`getDb` 缓存 rejected promise 使后续所有读写永久失败。
- **影响**：隐私模式/存储禁用 → 白屏或启动中断（键盘与 MIDI 驱动未初始化、用户主音量未生效）；测评结束保存失败 → unhandled rejection，弹窗显示成功但数据没存；配额写满时静默失败。
- **修复方案**：①`getDb` 失败时清空 `dbPromise` 允许重试，并提供内存/localStorage 兜底仓库；②`openDB` 注册 `blocked`/`terminated`；③store 写方法统一 try/catch + `uiStore.showToast`；④`App.vue` 用 `Promise.allSettled` 或把驱动/音量初始化移到 `await` 之前；⑤`i18n`/`theme` 的 localStorage 读写补 try/catch；⑥写操作捕获 `QuotaExceededError` 并给出可读错误。
- **验收标准**：禁用站点存储后应用可启动、可练琴、有明确提示、无 unhandled rejection；测评保存失败时出现失败提示且不假装成功。

### OM-09｜P1｜全表 `getAll` + 每次写入后全量重载（等价于无分页/深分页）

- **来源**：BE-02 + FE-C6（合并；主会话已复核）
- **位置**：`src/storage/repository.ts:212-216`（`getReports`）、`:230-234`（`getRecordings`）、`:246-250`（`getCustomScores`）均为 `getAll` + 内存排序；`:194`、`:198` 声明的 `by-createdAt` 索引从未使用；`src/stores/library.ts:300-313`（`refreshAll` 一次读 5 源）与 `:493`、`:512`、`:517`、`:528`、`:533`、`:544`、`:549`、`:554`、`:567`（每次保存/删除后调用）；`src/engine/types.ts:247`（`RecordingSession.events` 为完整事件流）；`src/storage/repository.ts:15-24`（`customScores` 存完整 `musicXml`）
- **根因**：无分页、无上限、无增量更新，写后重读全库。
- **影响**：录音与导入谱积累后，每次保存/删除都要反序列化全量数据（含全部 events 与 musicXml），主线程卡顿、移动端内存峰值叠加。
- **修复方案**：①写入后只做本地增量 patch，不再 `refreshAll`；②读取改 `getAllFromIndex('by-createdAt')` 倒序 + 条数上限；③`customScores` 拆分元数据与 `musicXml`（列表只取元数据，按 id 懒取正文，**涉及结构变更见 D-04**）；④导出/备份保留全量。
- **验收标准**：保存一条报告后不再触发 5 次 `getAll`；≥50 条录音 + ≥10 首导入谱场景下保存操作无明显主线程卡顿。

### OM-10｜P1｜多表写无事务 + 课程进度读改写竞态 + 清库/导入不可回滚

- **来源**：BE-03（主会话已复核 `saveReport`/`updateCurriculumProgress`/`clearAllData`/`importBundle`）
- **位置**：`src/storage/repository.ts:218-228`（`saveReport` 先 `put` 再单独 `updateCurriculumProgress`）、`:297-316`（读 meta → 内存累加 → put）、`:551-561`（`clearAllData` 5 个独立操作）、`:587-645`（`importBundle` 逐条 put，`replace` 先 `clearAllData`）、`:332-533`（`seedDemoHistoryIfEmpty` 约 19 次独立写，`:351` 直接 `db.clear('reports')`）；`src/stores/library.ts:520-529`（`Promise.all` 并发写报告与录音）
- **根因**：所有多表写操作各自独立事务；进度累加是读-改-写且无隔离。
- **影响**：中途失败留下半成品（报告存在但进度未更新；清库后导入失败则数据全丢且无回滚）；并发或双标签页会丢失 `attempts` 累加或覆盖 `bestStars`。
- **修复方案**：多表写合并进单个 `readwrite` 事务，进度累加在事务内读取；导入/清库/播种整体事务化并支持回滚；`replace` 先完整校验 bundle 再清库。
- **验收标准**：注入中途 put 失败后 `reports`/`recordings`/`meta` 三者状态一致；并发两次 `updateCurriculumProgress` 后 `attempts === 2`。

### OM-11｜P1｜备份导入无 schema/appId/版本校验，merge 静默覆盖既有进度

- **来源**：BE-04（主会话已复核 `importBundle` 全文）
- **位置**：`src/storage/repository.ts:591-593`（仅校验 `Array.isArray(bundle.reports)`）、`:600-607`（settings 直接展开，无字段类型校验）、`:609-629`（逐条 put，仅判 `id` 存在）、`:631-640`（`{...current, ...bundle.curriculumProgress}` 整体覆盖）、`:34-44`（bundle 定义了 `appId`/`version` 却从不校验）、`:46-61`（已有 `normalizeInstrumentPresets` 白名单范式未复用）
- **根因**：导入路径缺少与写入路径一致的白名单校验。
- **影响**：手改/旧版/异应用 JSON 可注入任意结构（`dimensions` 缺失 → 平均分 NaN；`musicXml` 非字符串 → 后续解析崩溃；缺 `kind` 的 freeplay 录音可进入高分统计）；merge 导入旧备份会把 `bestStars`/`bestScore`/`attempts` 回退，而 UI 仍提示「合并成功」。
- **修复方案**：逐记录白名单校验 + `appId`/`version` 校验；进度合并改为逐项 `max(bestStars/bestScore)`、`attempts` 取 max 或相加并保留较新 `lastPracticedAt`（**语义需拍板见 D-03**）；导入前限制文件体积与记录条数。
- **验收标准**：畸形 bundle（缺 `dimensions`/`musicXml` 非字符串/未知 `appId`）被整体拒绝且不写入任何数据；导入旧备份后 `bestStars` 不下降。

### OM-12｜P1｜catch-all rewrite + Workbox `CacheFirst` 可能把 `index.html` 当采样/乐谱缓存 90 天

- **来源**：BE-06（主会话已复核 `vercel.json` 与 `vite.config.ts`）
- **位置**：`vercel.json:3-8`（catch-all rewrite → `/index.html`）；`vite.config.ts:115`（预缓存 `globPatterns` 不含 mp3/mxl/webp/woff2）、`:133-187`（`/samples/`、`/scores/`、`/covers/`、`/hero/` 全部 `CacheFirst` + `cacheableResponse.statuses:[0,200]` + 90 天）；`src/stores/library.ts:431-436` 与 `src/engine/audio/local-sampler.ts:216-220`（仅判 `res.ok`，无 Content-Type/魔数校验）；对照 `src/components/desktop/DesktopEditorialHome.vue:773`（hero 用 `?v=2` 可失效）
- **根因**：资源缺失时 rewrite 返回 `200 + index.html`，SW 把它当有效响应缓存；媒体资源无版本失效手段。
- **影响**：任何资源改名/路径写错/漏发布 → HTML 被长期缓存为该 URL 的响应，修好文件后客户端仍持续静音/无谱，只能清缓存或改 `cacheName`；首次离线无采样、无乐谱。
- **修复方案**：①媒体路由加 `cacheKeyWillBeUsed` 或在 fetch 侧校验 Content-Type/魔数（`audio/mpeg`、zip 头）；②为采样/乐谱 URL 增加版本参数，或把资源清单哈希写入 `cacheName`；③离线预热改为可控运行时预取（按乐器/曲目 `cache.addAll`），而非全量预缓存（**取舍见 D-05**）。
- **验收标准**：人为改名一个采样后修复并重新发布，客户端无需清缓存即恢复；缺失资源返回 HTML 时不入缓存。

### OM-13｜P1｜全量解码常驻 + 导入/备份无体积上限（移动端 OOM / zip 炸弹）

- **来源**：BE-07
- **位置**：`src/engine/audio/local-sampler.ts:213-224`（fetch → arrayBuffer → decodeAudioData）、`:226-349`（3 力度层采样 + 踏板常驻 `layeredBuffers`，无 LRU/无释放）；`src/engine/audio/instrument-engine.ts:136` 与 `:672-684`（`loadedSamplers` 仅在整体 `dispose()` 释放）；`src/engine/score/musicxml-parser.ts:53-93`（整包 JSZip 解压 + 全文 `async('text')`，无大小/条目数上限）；`src/stores/library.ts:429-449`（mxl 整包 fetch+解压+解析）；`src/views/SettingsView.vue:139-141`（整包 `JSON.stringify` + Blob）
- **根因**：解码缓冲区全部常驻；导入与备份均无体积与解压后字节上限。
- **影响**：多音色叠加/切换时内存持续叠加（移动端 OOM 风险；机制已确认，具体 MB 未实测）；畸形 `.mxl`（zip 炸弹）可打爆内存；大曲库备份单次构造巨型字符串。
- **修复方案**：采样层加内存预算与按需卸载（切换音色时释放非活动乐器）；导入前限制文件体积、zip 条目数与解压后总字节；备份改分片/流式导出。阈值需实测后确定（**见 D-05**）。
- **验收标准**：给出实测常驻内存基线与上限阈值；超阈值导入文件被拒绝并提示。

### OM-14｜P1｜「清空全部数据」与导出备份的数据边界不一致

- **来源**：BE-08（主会话已复核 `clearAllData`/`exportBundle`）
- **位置**：`src/storage/repository.ts:551-561`（`clearAllData` 不清 `user_settings`/`instrument_presets`，也不触碰 localStorage）、`:563-585`（`exportBundle` 不含收藏）；localStorage 侧：`src/stores/library.ts:65-87`（收藏）、`src/stores/instrument.ts:33` 与 `:107-121`、`src/stores/ui.ts:9-10` 与 `:102-130`、`src/stores/theme.ts:11`、`src/i18n/index.ts:15`、`src/views/PracticeView.vue:305-321`；文案：`src/i18n/zh-CN.ts:562`、`:567`
- **根因**：IndexedDB 与 localStorage 两套存储的清理/备份边界没有统一定义。
- **影响**：清空后收藏、当前音色、谱面/练习偏好、主题、语言、引导标记仍保留，与「已清空本设备上的全部练琴数据」提示不符；换设备或恢复备份时收藏丢失。
- **修复方案**：明确「清空」边界并落到代码（统一清理 localStorage 键集合，或把收藏迁入 IndexedDB 并纳入 bundle）；提示文案与实际行为对齐。边界定义属产品取舍（**见 D-02**）。
- **验收标准**：清空后重载应用，收藏/偏好/预设状态与文案一致；导出 → 清空 → 导入后收藏完整还原。

### OM-15｜P1｜曲目加载失败无失败态（`scoreLoadError` 是死状态），失败时保留旧谱但标题已切换

- **来源**：FE-10（主会话已复核 `scoreLoadError` 无任何视图消费）
- **位置**：`src/stores/session.ts:36`（声明）、`:117-158`（`loadScore` 失败只写 `scoreLoadError='load-failed'` 并 `return false`，**不清空** `rawParsedScore`）、`:723`（导出但全项目无视图消费）；`src/views/PracticeView.vue:395-461`（`applyRouteParams` 调 `loadScore` 后无任何成功/失败反馈）、`:250-259`（仅选曲抽屉路径有 toast）
- **根因**：错误状态没有 UI 消费路径；失败时不回滚已切换的 `activeScoreId`/标题。
- **影响**：带 `?scoreId=不存在` 进入练琴页 → 无提示、谱面仍是上一首、标题已是新曲名；此时测评会把报告挂到错误曲目上（数据归属错误）。
- **修复方案**：`loadScore` 失败时清空 `rawParsedScore` 或回滚 `activeScoreId`；在 `ScoreViewer`/`PracticeView` 渲染失败态与重试入口；`applyRouteParams` 统一走 toast。
- **验收标准**：访问 `/practice?scoreId=not-exist` → 谱面区出现明确失败提示与重试入口，标题与谱面一致，不产生任何报告。

---

## 6. Batch 3 — P2 体验打磨与工程清理

### OM-16｜P2｜高频按键集合使用 `ref<Set<number>>`（AGENTS.md 性能红线字面违规）

- **来源**：FE-08 + 主会话补充
- **位置**：`src/stores/instrument.ts:94`、`:145-166`；`src/views/RecordingsView.vue:37`、`:169-188`；`src/components/desktop/DesktopEditorialHome.vue:112`
- **根因**：`ref()` 对对象值走 `toReactive`，Set 始终被响应式代理；项目内已有正确范式（`src/components/PianoKeyboard.vue:54-59` 的普通 Set + `shallowRef` 版本号）未推广。
- **影响**：属 `AGENTS.md` 第 2 节红线的字面违规；实际开销有限（集合仅十余个元素），故定级 P2。
- **修复方案**：改为 `shallowRef<Set<number>>` + 不可变替换，或与 `PianoKeyboard` 一致用「普通 Set + shallowRef 版本号」。
- **验收标准**：`git grep "ref<Set<number>>"` 命中数为 0；回放高亮功能与相关用例行为不变。

### OM-17｜P2｜`RecordingsView` 回放为每个事件单独 `setTimeout`

- **来源**：FE-11（主会话已复核）
- **位置**：`src/views/RecordingsView.vue:163-191`（逐事件 `window.setTimeout`，全部 id 推入 `playbackTimers`）、`:193-196`（60ms 进度 `setInterval`）
- **根因**：重新引入了项目在 `src/engine/midi/mock-ble-driver.ts:99-102` 明确要消灭的「数千并发定时器」反模式。
- **影响**：长录音（数千事件）一次性创建数千定时器，回放/停止时集中清理造成卡顿。
- **修复方案**：复用 `MockBlePianoDriver` 的单链前瞻调度思路（排序事件 + 单个 head 定时器 + 游标），或抽共享 `EventScheduler`。
- **验收标准**：回放 ≥ 2000 事件的录音时，任意时刻活跃定时器数 ≤ 2；停止回放后无残留发声。

### OM-18｜P2｜把引擎/库的原始异常信息直接展示给用户

- **来源**：FE-12
- **位置**：`src/components/ScoreViewer.vue:752-754` 与 `:1057-1062`；`src/views/SettingsView.vue:162-167`
- **根因**：直接把 `err.message` 写进 UI。
- **影响**：OSMD/idb 的英文异常（含 `IndexedDB`、`OpenSheetMusicDisplay` 等内部名词）会原样出现，违反 `AGENTS.md`「界面文案严禁暴露源码内部名词」。
- **修复方案**：统一映射为 i18n 文案，原始 message 只进 console；补一个全局错误提示映射函数。
- **验收标准**：构造一次乐谱渲染失败与一次导入失败，界面只出现本地化提示，不含 `IndexedDB`/`OSMD`/`PracticeRepository` 等字样。

### OM-19｜P2｜`BottomSheet` 缺 dialog 语义与焦点管理；`PianoKeyboard` 缺 `pointercancel`

- **来源**：FE-13（主会话已复核：`BottomSheet` 无 `role`/`aria-modal`/`tabindex`；`PianoKeyboard` 无 `pointercancel`）
- **位置**：`src/components/ui/BottomSheet.vue:79-98`（遮罩层无 `role="dialog"`/`aria-modal`，无初始焦点与 focus trap；对照 `src/components/ScoreDetailSheet.vue:230-234` 已正确声明）；`src/components/PianoKeyboard.vue:482-484`、`:516-518`（只绑 `pointerdown/up/leave`）
- **根因**：模态层缺语义与焦点管理；按键手势未处理系统打断。
- **影响**：读屏用户无法感知模态层、Tab 焦点会跑到背景；移动端手势被系统打断（来电、通知、下拉刷新）时琴键卡在按下态。
- **修复方案**：`BottomSheet` 补 `role="dialog" aria-modal="true"`、打开时焦点移入面板、关闭时还原；`PianoKeyboard` 增加 `@pointercancel` 释放按键（黑键同理）。
- **验收标准**：打开参数抽屉后 Tab 不会聚焦到背景元素；移动端按键中途触发系统手势后，琴键高亮与 `inputBus.getActiveNotes()` 均为空。

### OM-20｜P2｜零散死代码与一次性实现瑕疵

- **来源**：FE-14（主会话已复核重复初始化）
- **位置**：`src/config/app.ts:28`（`githubUrl` 声明后全项目无引用，且指向占位仓库）；`src/components/WaterfallScoreViewer.vue:22`、`:43`（`mode` prop 由 `src/views/PracticeView.vue:1037` 传入但组件内未使用）；`src/App.vue:22` 与 `:37`（`instrumentStore.init()` 被调用两次）；`src/views/SettingsView.vue:138-149`（`URL.revokeObjectURL(url)` 紧跟 `a.click()` 同步执行，Firefox/Safari 下可能中断下载）；`src/engine/evaluator/scorer.ts:312-335`（`input.mistakes` 为空数组时该分支被跳过，内部硬编码兜底在应用路径中不可达）
- **修复方案**：删除未使用配置/prop/重复初始化；`revokeObjectURL` 延后到 `setTimeout(..., 0)` 或 `a.onload`；清理 scorer 死分支。
- **验收标准**：`vue-tsc` 无 unused 告警；导出备份在 Firefox 与 Safari 均可成功下载。

### OM-21｜P2｜localStorage key 未统一走 `APP_CONFIG.storageKeyPrefix`

- **来源**：FE-09（剩余部分；try/catch 部分已并入 OM-08）
- **位置**：硬编码 key：`src/stores/library.ts:65`（`'orange_music_favorite_scores_v1'`）、`src/stores/ui.ts:9-10`（`'orange_music_notation_prefs_v1'` / `'orange_music_practice_prefs_v1'`）；已走前缀的对照：`src/stores/theme.ts:8`、`src/stores/instrument.ts:33`、`src/i18n/index.ts:12`
- **根因**：新增 key 时未复用统一前缀。
- **影响**：改名/多实例共存时部分数据丢失或串号，违反 `AGENTS.md`「品牌单点配置」。
- **修复方案**：所有 localStorage key 统一用 `${APP_CONFIG.storageKeyPrefix}...`。
- **验收标准**：`git grep` 中不再出现裸 `'orange_music_'` 字面量 key（迁移需兼容旧 key 读取，见 D-02）。

### OM-22｜P2｜IndexedDB 无版本迁移策略

- **来源**：BE-09（主会话已复核 `openDB` 回调）
- **位置**：`src/storage/repository.ts:124-146`（schema 声明）、`:190-207`（`openDB(..., 1, { upgrade(db) {...} })`，`upgrade` 不接收/不判断 `oldVersion`）
- **根因**：版本号硬编码 1，升级回调只做「store 不存在就创建」，无按版本迁移分支，无 `blocked`/`terminated`，无损坏重建入口。
- **影响**：未来新增索引/字段时老库不会升级；多标签页升级阻塞无任何提示。
- **修复方案**：引入显式版本常量与按 `oldVersion` 的迁移函数；注册 `blocked`/`terminated`；提供 schema 损坏时的重建入口（**与 D-04 一起执行**）。
- **验收标准**：模拟旧库升级到新版本后索引与数据完整。

### OM-23｜P2｜演示数据标题与目录不一致，清除演示数据后残留课程进度

- **来源**：BE-10
- **位置**：`src/storage/repository.ts:351-355`（重锚定时 `db.clear('reports')` 但保留 `curriculumProgress`）、`:409-415` 与 `:434-443`（demo `scoreTitle` 与 `src/data/score-catalog.ts:146`、`:304` 同 id 标题不一致）、`:501-503`（demo 写入课程进度）、`:535-549`（`clearDemoData` 不回滚 `curriculumProgress`）
- **根因**：演示数据的标题与进度是硬编码副本，未与目录/进度表统一；清理路径未覆盖 meta 中的进度。
- **影响**：清除演示数据后课程页仍显示演示星级与次数；档案中同一 `scoreId` 出现两种标题；每次跨日重锚定 `attempts` 继续累加。
- **修复方案**：`clearDemoData` 一并回滚演示写入的进度键；演示标题改为从目录读取或与目录统一；重锚定时重置演示进度。
- **验收标准**：清除演示数据后课程星级归零、档案无演示记录；同一 `scoreId` 标题唯一。

### OM-24｜P2｜`public/samples/manifest.json` 与运行时配置双源且结构不兼容

- **来源**：BE-11 + FE-C2（两端一致确认）
- **位置**：`public/samples/manifest.json:1-232`（`velocityLayers` 为对象映射、缺 `supportsSustain`）；`src/config/audio.ts:123-223`（`LOCAL_SAMPLE_PACKS` 为运行时唯一来源，`velocityLayers` 为数组）；`src/engine/audio/local-sampler.ts:18-30`（`LocalSamplePackSpec` 契约）；`tests/v03-hifi-audio.spec.ts:345-424`（只校验 `manifest.version`/`manifest.ir` 与落盘存在，不校验字段等价）
- **根因**：manifest 只被测试当夹具读，运行时配置另有一套，两者结构不同、无法互相替代。
- **影响**：新增/删除采样只改一处不会报错，双源可静默漂移；若有人按 manifest 接入运行时会因结构不匹配失败。
- **修复方案**：二选一 —— 运行时改为读取 manifest（并把 manifest 结构改成与 `LocalSamplePackSpec` 一致），或删除 manifest 让测试直接校验 `LOCAL_SAMPLE_PACKS`；保留则在测试中断言两者字段等价。
- **验收标准**：新增一个采样文件时只改一处即被测试覆盖，或 manifest 与运行时结构一致。

### OM-25｜P2｜`smplr` 死依赖 + README 与实现不一致

- **来源**：BE-12（主会话已复核 `src/**` 无 `smplr` import）
- **位置**：`package.json:23`（`smplr ^1.3.0`，`src/**` 无任何 import）；`README.md:1`（v0.2.0）vs `src/config/app.ts:23`（v0.5.6）；`README.md:6`、`:14`、`:32`（称主音色为 smplr `SplendidGrandPiano` + CacheStorage + CDN 采样）与实际 `src/engine/audio/local-sampler.ts` + `src/config/audio.ts:65`（同源 `/samples/`）不符；`README.md:92-93`（public 仅列图标）、`:103`（存储描述缺 customScores/meta/curriculum）
- **影响**：新成员按 README 误解音源来源与架构；死依赖增加安装体积与供应链面。
- **修复方案**：移除 smplr 或恢复使用；同步 README 的版本、目录结构、存储与音源描述。
- **验收标准**：README 版本与 `app.ts` 一致；`package.json` 无未引用依赖。

### OM-26｜P2｜资源 URL 拼接缺少集中白名单（当前无越界风险，但缺防御）

- **来源**：BE-13
- **位置**：`src/engine/audio/local-sampler.ts:268-274`、`:307-312`、`:360-369`；`src/stores/library.ts:431`（`fetch(item.mxlUrl!)`，`mxlUrl` 来自 `src/data/score-catalog.ts:65` 等与 `src/data/courses.ts:167` 等编译期常量）；`src/stores/library.ts:455-478`（导入文件名仅用于标题，未参与 URL）
- **根因**：所有 URL 均来自编译期常量与 public 相对路径，**未发现路径穿越或越出 public 的实际风险**；但没有集中的白名单构造与编码校验。
- **影响**：未来若把用户可控字段（如导入谱的 `coverUrl`/`mxlUrl`）接入 URL 拼接，会直接变成任意同源/跨源请求。
- **修复方案**：把资源 URL 收敛到单一白名单构造函数（仅允许 `/samples/`、`/scores/`、`/covers/`、`/hero/` 前缀 + 文件名正则）；把现有落盘断言（`tests/v03-scores-masterworks.spec.ts:35`、`tests/v04-curated-home-and-craft.spec.ts:44`）扩展到 courses 与 manifest。
- **验收标准**：新增断言「所有 `mxlUrl`/`coverUrl`/采样 URL 均匹配白名单且文件存在」。

### OM-27｜P2｜MIDI Worker 失败时的主线程降级分支不可达（buffer 已 transfer）

- **来源**：BE-15（主会话已复核）
- **位置**：`src/engine/score/midi-import.ts:81-94`（`worker.onerror` 中 `if (buffer.byteLength > 0)` 才降级）对照 `:96-100`（`worker.postMessage({...}, [buffer])` 转移所有权）
- **根因**：ArrayBuffer 被 transfer 后在主线程即 detached，`byteLength` 变为 0，降级分支恒为假；`:40-48` 的构造失败降级只在 `new Worker` 抛异常时生效。
- **影响**：Worker 脚本加载失败（如 SW 缓存缺失/CSP）时 MIDI 导入彻底失败，无法回退；注释「自动降级主线程解析」与实际行为不符。
- **修复方案**：transfer 前保留副本（`buffer.slice(0)`），或失败时从仍在作用域内的 `File` 重新 `arrayBuffer()`；修正注释。
- **验收标准**：模拟 worker 脚本 404 时 MIDI 导入仍能成功解析。

---

## 7. 需人工拍板的决策点（执行前需人工确认）

| 编号 | 决策点 | 涉及问题 | 为什么需要人工确认 |
| --- | --- | --- | --- |
| **D-01** | 页脚署名（`src/components/desktop/DesktopEditorialHome.vue:1920-1921`）是否保留品牌型号名 | OM-02 | CC-BY 3.0 要求署名来源，而 `AGENTS.md:9` 禁止 UI 出现商业品牌名 —— 两者冲突。选项：①页脚改为「Salamander Grand Piano V3 (CC-BY 3.0)」不含型号，型号只留在 `CREDITS.md`；②页脚整段移除并指向 `CREDITS.md`；③保留现状并接受合规风险。 |
| **D-02** | 「清空全部数据」的边界定义 + localStorage key 迁移策略 | OM-14、OM-21 | 属产品取舍：清空是否包含收藏/音色/偏好/主题/语言/引导标记；统一 key 前缀时是否需要读取旧 key 做一次性迁移（否则老用户数据丢失）。 |
| **D-03** | 备份导入的进度合并语义与是否暴露 `replace` 入口 | OM-11 | `attempts` 取 max 还是相加、`lastPracticedAt` 取新还是旧，会改变既有数据结果；`replace` 属破坏性操作，是否在 UI 开放需产品确认。 |
| **D-04** | IndexedDB 结构变更（`customScores` 拆分 `musicXml`、新增索引/版本迁移） | OM-09、OM-22 | 涉及数据库表结构迁移与老库升级路径，必须先确认迁移策略与回滚方案再动。 |
| **D-05** | 采样常驻内存预算阈值 + 是否放弃「首次离线全量可用」 | OM-12、OM-13 | 阈值需真机实测；放弃全量预缓存会改变离线承诺（当前文案宣称「免外网与 PWA 离线可用」，见 `src/i18n/zh-CN.ts:580`）。 |
| **D-06** | 「模拟演示」在测评模式下的产品定位 | OM-01 | ①测评模式完全禁用；②允许但强制标记 `isDemo:true` 且不计入最高分/课程解锁。二者对教学演示价值与数据可信度的取舍不同。 |
| **D-07** | 测评中途离开/切模式是否强制结算或弹确认 | OM-04 | 会改变现有「静默丢弃」行为，可能影响用户预期与测评完成率。 |
| **D-08** | 是否需要支持子路径部署（如 GitHub Pages） | 第 3 章 X-5、OM-12 | 若需要，必须引入 `base` + `import.meta.env.BASE_URL` + PWA `scope/start_url` + 资源 URL 改造，属跨层破坏性变更。 |

---

## 8. 附录

### 8.1 主会话证据抽检记录（已逐行复核，非子 Agent 单方陈述）

| 复核对象 | 复核文件与行号 | 结论 |
| --- | --- | --- |
| OM-01 | `src/views/PracticeView.vue:281-293`、`:658-671`、`:1194-1211`；`src/stores/session.ts:448-459`、`:505-553`、`:594-634`、`:636-701`；`src/stores/device.ts:119-124`；`src/engine/midi/mock-ble-driver.ts:413-438` | **成立**（mock 音符以 `source:'mock-ble'` 进入 `inputBus` → 被记录并判定 → `isDemo:false` 落库） |
| OM-02 | `src/data/editorial-home.ts:69,70,95,96`；`src/i18n/zh-CN.ts:207,404,405,425,569,580,623`；`src/i18n/en-US.ts:207,404,405,425,569,580,611,623`；`src/components/desktop/DesktopEditorialHome.vue:735,738,884,962,1179,1920,1921`；`vite.config.ts:80`；`tests/v055-typography-system.spec.ts:86` | **成立** |
| OM-03 | `src/engine/midi/keyboard-driver.ts:129-135`、`:169-173`、`:176-205`；`src/stores/device.ts:147-149`、`:279-287`；`src/stores/session.ts:86-88`、`:389-423`、`:594-604` | **成立**（订阅退订函数全项目无调用点；`stop()` 仅由 `setKeyboardEnabled(false)` 触发） |
| OM-04 | `src/engine/midi/input-bus.ts:71-88`；`src/stores/session.ts:216-231`、`:412-422`、`:573-592`；`src/views/PracticeView.vue:565-573` | **成立**，并补充「路由离开即静默丢弃测评」路径 |
| OM-05 | `src/engine/audio/instrument-engine.ts:336-350`；`src/engine/audio/score-preview.ts:56-63`；`src/stores/instrument.ts:233-239`；`src/views/RecordingsView.vue:140,160`；`src/views/EarTrainingView.vue:151-152`；`src/components/desktop/DesktopEditorialHome.vue:261,278,381,390,395`；`src/App.vue:56-62` | **成立**（`setMuted` 无任何 mode 判定） |
| OM-06 | `src/engine/audio/instrument-engine.ts:699-772` | **成立**（`'fallback'` 不短路、`finally` 删除 inflight → 可无限重试） |
| OM-07 | `src/components/ScoreViewer.vue:610-650`、`:745-758`、`:760-782`、`:784-798` | **成立** |
| OM-08 | `src/storage/repository.ts:186-210`；`src/stores/library.ts:288-298`；`src/App.vue:37-44`；`src/i18n/index.ts:14-18` | **成立** |
| OM-09 / OM-10 / OM-11 / OM-14 | `src/storage/repository.ts:212-316`、`:551-645` | **成立** |
| OM-12 | `vercel.json:3-8`；`vite.config.ts:114-187` | **成立** |
| OM-15 | `src/stores/session.ts:36,122,141,723`（`scoreLoadError` 仅在 session.ts 内出现，无视图消费） | **成立** |
| OM-16 | `src/stores/instrument.ts:94`；`src/views/RecordingsView.vue:37`；`src/components/desktop/DesktopEditorialHome.vue:112` | **成立**，并补充 `DesktopEditorialHome.vue:112` |
| OM-17 | `src/views/RecordingsView.vue:163-201` | **成立** |
| OM-19 | `src/components/ui/BottomSheet.vue`（无 `role`/`aria-modal`/`tabindex`）；`src/components/PianoKeyboard.vue`（无 `pointercancel`） | **成立** |
| OM-25 | `src/**` 无 `smplr` import | **成立** |
| OM-27 | `src/engine/score/midi-import.ts:81-100` | **成立** |

未逐行复核（依赖子 Agent 证据，行号已由其实际读取给出）：OM-13、OM-18、OM-20（除重复初始化）、OM-22（除 `openDB` 回调）、OM-23、OM-24（除双源事实）、OM-26。

### 8.2 待确认疑点（**不要直接当作问题执行**，需先验证）

1. **同 timestampMs 的命中判定可能重复计数**：`src/stores/session.ts:626` 用 `snap.lastFeedback.timestampMs === event.timestampMs` 判定命中，而 `src/engine/midi/mock-ble-driver.ts:409` 的同批次和弦共享相同 `timestampMs`；若 follower 对某些音符不更新 `lastFeedback`，会重复累加 `correctPressCount`。需读 `src/engine/score/score-follower.ts` 确认。
2. **Vercel 对 `/samples/*.mp3` 的默认 `Cache-Control` 与 Range/206 行为**无法从仓库确认；因应用全部使用 `fetch` + `arrayBuffer` + `decodeAudioData`（无 `<audio>` 流式），Range 对播放/拖动无影响，仅影响 SW 预取与断点续传。
3. **采样解码后的常驻内存总量未实测**（机制已在 `src/engine/audio/local-sampler.ts:226-349` 确认，阈值见 D-05）。
4. **`src/engine/score/midi-parser.worker.ts:15,23` 使用 `self.addEventListener/postMessage`**，在 `tsconfig.app.json:20` 的 include 下能否通过 `vue-tsc -b` 未验证（本次审评禁止运行构建）。
5. **`tests/v024-local-samples-and-hotfix.spec.ts:141-142` 断言 `fetch('/samples/grand_piano/C4.mp3')`（无 layer 子目录）**，而运行时真实 URL 为 `/samples/grand_piano/medium/C4.mp3`；该断言仅对测试内联 spec 成立，需确认是否为有意为之。
6. **移动端响应式细节未逐行覆盖**：`src/components/ui/*`、`src/components/layout/drawer-gesture.ts`、`src/style.css` 仅做模式 grep，未逐行审。

### 8.3 审评覆盖与未覆盖

- **已覆盖**：`vercel.json`、`vite.config.ts`、`vitest.config.ts`、`package.json`、`tsconfig.app.json`、`index.html`、`scripts/start-app.ps1`、`AGENTS.md`、`README.md`、`public/**`（全量清单与体积核对）、`src/storage/repository.ts`（全文）、`src/engine/types.ts`、`src/config/{app,audio}.ts`、`src/data/**`、`src/engine/score/**`（解析/导入/转换）、`src/engine/audio/**`、`src/engine/midi/**`、`src/stores/**`、`src/views/**`（PracticeView 全文，其余关键段）、`src/components/**`（ScoreViewer 全文、DesktopEditorialHome 关键段、其余按需）、`src/i18n/**`、`src/router/**`、`tests/**`（按需佐证）。
- **未覆盖 / 仅抽样**：`CREDITS.md`、`PROMPT_*.md`（仅 grep）、`package-lock.json`、`src/lib/echarts.ts`、`src/style.css`（仅模式 grep）、`src/components/{JianpuScoreViewer,CourseDetailSheet,PracticeGuideTip,VisualMetronome}.vue` 与 `src/components/ui/*`（仅 grep）、public 二进制内容（仅文件名与体积）。
- **未执行**：任何 `npm install` / `npm run build` / `npm test` / `tsc` / `git` 写操作（遵守只读红线）。

### 8.4 零改动校验

- 审评前基线：`FILES=327`、`TOTALBYTES=10977978`、最新写入 `2026-12-24 22:55:59`（`tsconfig.node.tsbuildinfo`）
- 审评后复核：`FILES=327`、`TOTALBYTES=10977978`，**基线时间之后无任何文件被修改**
- 本次唯一新增文件：`ORANGE_MUSIC_REVIEW.md`（本文件）

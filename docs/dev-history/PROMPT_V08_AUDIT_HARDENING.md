# 任务书：Orange Music v0.8.0 全面审评加固、上线防坑与工程收口（一次修完）

> **一句话目标**：基于经过交叉复核的 `ORANGE_MUSIC_REVIEW.md` 审评报告，在不破坏现有手机端（`< 1024px`）与桌面端（`>= 1024px`）视觉排版、方向 B 字体系统、素描火柴人 Hero 与既有功能体验的前提下，一次性修完全部已证实的 **P0 合规/防污染、P1 稳定性/缓存安全、P2 工程清理、疑点 #1 修复与 `README.md` 全面焕新**，把项目打磨到可直接上公网、经得起面试官深挖的准正式版水准。

---

## 一、已拍板的核心产品边界（严格按此执行）

1. **OM-01 采用方案 A（保留无琴演示体验 + 严防污染个人成绩）**：
   - 测评模式下**保留「模拟演示」入口**（方便无真电钢琴的用户/面试官一键体验完整无声盲测与 5 维雷达报告）；
   - 但只要某次测评由 `withMockAutoPlay` 启动或包含任意 `source === 'mock-ble'` 音符，**强制将生成的 `AssessmentReport` 与 `RecordingSession` 标记 `isDemo: true`**，弹窗清晰标出「模拟演示报告 · 不计入个人最高分与课程解锁」，**严禁写入/解锁 `curriculumProgress`**，并排除出真实最高分与高分筛选。
2. **OM-02 商业品牌名去化**：
   - `src/**`（含 `i18n`、`editorial-home.ts`、`DesktopEditorialHome.vue`）与 `vite.config.ts` 的 `manifest.description` 中，将面向用户的 `Yamaha C5` 商业品牌名全部替换为中性专业表述（如中文 `音乐厅三角钢琴 · 三力度真采样` / 英文 `Concert Grand · 3-Velocity Sampling`）；
   - 页脚合规署名仅写开源采样包原名 `Salamander Grand Piano V3 (CC-BY 3.0)`（不带商业钢琴品牌型号），完整采样溯源保留在 `CREDITS.md`；同步更新 `tests/v055-typography-system.spec.ts:86`。
3. **存储与部署取舍（不做过度重构）**：
   - IndexedDB 保持 `version = 1` 不拆表（不执行高风险表结构拆分），通过**内存增量更新**取代全量 `refreshAll()` + 启用已有 `by-createdAt` 索引 + 事务化写入 + 内存降级兜底解决问题；
   - 部署目标为独立根域名（Cloudflare Pages / Vercel），不改造子路径 `BASE_URL`（保留 `/` 根路径）。
4. **零视觉回归**：严禁破坏现有移动端 4-Tab、90° 横屏大谱架、桌面端宽幅比例、素描火柴人 Hero、Tab 滑块动效、三选一谱面（五线谱/简谱/瀑布流）与听音练耳功能；严禁新增实时快/慢微标。

---

## 二、工作流 A — P0 合规、测评防刷分与和弦计数修复（OM-01、OM-02、疑点 #1）

### A1. OM-01（方案 A：模拟测评严格隔离为演示样本）
- **`src/stores/session.ts`**：
  - 增加内部标志 `sessionUsedMockInput = false`：`startSession` 时若 `options?.withMockAutoPlay` 则置 `true`；`handleIncomingNote` 中若收到 `event.source === 'mock-ble'` 亦置 `true`；
  - `finishAssessment` 产出的 `AssessmentReport` 与 `RecordingSession` 写入 `isDemo: sessionUsedMockInput`；
- **`src/storage/repository.ts`**：
  - `saveReport(report)` 中仅当 `!report.isDemo && report.curriculumItemId` 时才更新 `curriculumProgress`，彻底阻断模拟演示刷星解锁课程；
- **`src/components/AssessmentModal.vue`**：
  - 当 `report.isDemo` 为真时，顶部徽章显示本地化文案「模拟演示报告 · 不计入个人成绩」（替代「已自动存档」），并在 UI 明确区分演示报告与真人测评；
- **`src/views/RecordingsView.vue` / `src/components/desktop/DesktopEditorialHome.vue` / `src/components/ScoreDetailSheet.vue`**：
  - `RecordingsView` 的 `high`（4★+）筛选排除 `r.isDemo`（`!isFreeplayRecording(r) && !r.isDemo && r.stars >= 4`），演示测评归入「练习样本」；
  - `bestScore` / 首页最高分仅统计 `!r.isDemo` 的真人有效测评（无真人测评时显示 `--`）。

### A2. 疑点 #1（同 `timestampMs` 和弦重复计数根治）
- **`src/engine/score/score-follower.ts`**：
  - 在 `FollowerSnapshot` 中新增单调递增 `feedbackSeq: number`（每次 `this.lastFeedback` 真正写入新反馈时 `this.feedbackSeq += 1`）；
- **`src/stores/session.ts`**：
  - 记录 `lastCountedFeedbackSeq`，在 `handleIncomingNote` 中改为判定 `snap.feedbackSeq !== lastCountedFeedbackSeq` 再累加 `correctPressCount` / `wrongPressCount`（替代脆弱的 `timestampMs === event.timestampMs` 比较），彻底消除同批和弦重复计数。

### A3. OM-02（全仓 UI / PWA 清单去商业钢琴品牌名）
- 全局扫描 `src/**`、`vite.config.ts`、`index.html`，将面向终端用户的 `Yamaha C5` / `Yamaha` 改为中性表述（如 `音乐厅三角钢琴` / `三力度真钢` / `Concert Grand`）；
- 仅在 `CREDITS.md` 保留完整开源采样溯源，页脚开源声明使用 `Salamander Grand Piano V3 (CC-BY 3.0)`；
- 同步更新 `tests/v055-typography-system.spec.ts` 中断言该文案的那一行。

---

## 三、工作流 B — 键盘作用域、测评保护、引擎静音硬锁与加载容错（OM-03 ~ OM-06、OM-27）

### B1. OM-03（键盘驱动路由作用域 + 不吞按钮空格 + 退订幽灵订阅）
1. **`src/engine/midi/keyboard-driver.ts`**：
   - 强化 `shouldIgnoreTarget(target)`：除 `INPUT / TEXTAREA / SELECT / isContentEditable` 外，当 `target.closest('button, a, [role="button"], [role="tab"], [role="switch"]')` 命中时，**忽略 `Space`（绝不 `preventDefault` 吞掉按钮空格触发）**，确保键盘无障碍可达；
2. **仅在演奏类路由激活键盘驱动**：
   - 在 `src/App.vue`（或 `deviceStore.syncKeyboardRouteActive(path)`）监听 `route.path` 与弹窗状态：仅当路由属于 `/practice`、`/instrument`、`/ear-training` 且无模态输入阻断时调用 `keyboardDriver.start()`；离开这些路由时立刻调用 `keyboardDriver.stop()`（内部自动 `releaseAll()`）；
3. **`src/stores/session.ts` & `src/views/PracticeView.vue`**：
   - `sessionStore` 新增 `disposeBusSubscriptions()` 正确调用并清空 `busNoteUnsub` / `busCcUnsub` / `busShortcutUnsub`；
   - `PracticeView.vue` 在 `onBeforeUnmount` 中调用 `sessionStore.disposeBusSubscriptions()`；
   - `sessionStore.handleIncomingNote` 仅当在练琴页活跃挂载状态（例如 `practiceViewMounted === true`）才允许自动激活练习会话，彻底消灭离开练琴页后按键幽灵启动节拍器的问题。

### B2. OM-04（测评中屏蔽低音区误打断 & 路由/切模式防静默作废）
1. **`src/engine/midi/input-bus.ts`**：
   - 新增 `setLowKeyShortcutsSuspended(suspended: boolean)`：当测评模式激活中（`mode === 'assessment' && isSessionActive`），`sessionStore` 自动暂停低音区快捷键拦截，使 MIDI `21/22/23` 作为正常钢琴音符下发而不触发 `restart/pause/toggle-mode`；
2. **`src/views/PracticeView.vue` & `src/stores/session.ts`**：
   - 导出 `hasRecordedAssessmentNotes`（当前进行中测评是否已有 `>= 1` 个有效音符）；
   - 当 `mode === 'assessment' && isSessionActive && hasRecordedAssessmentNotes` 时：
     - 点击切换模式或通过 `onBeforeRouteLeave` 离开 `/practice` 前，弹轻量确认（用户可选择「结算并查看报告」或「放弃本次测评」或「继续测评」），绝不静默作废；若尚未弹任何音符，则安静停止并复位。

### B3. OM-05（引擎底层测评静音硬锁门闸）
- **`src/engine/audio/instrument-engine.ts`**：
  - 新增私有标志 `private assessmentHardMute = false` 与显式方法 `setAssessmentHardMute(locked: boolean)`：
    - 当 `locked === true` 时立即强制 `masterGain = 0`、`fallbackSynth.setMuted(true)`、`stopAll(true)`；
    - 当 `assessmentHardMute === true` 时，`setMuted(false)` 拒绝解除静音并保持 `masterGain = 0`；
- **`src/stores/session.ts`**：
  - `syncAudioLock()` 同步调用 `engineRuntime.instrument.setAssessmentHardMute(mode.value === 'assessment' && practiceViewMounted.value)`；
  - `PracticeView.vue` 卸载时先干净结束会话并释放 `practiceViewMounted = false` + `syncAudioLock()`，从引擎根部堵死跨页、`page-turn` 并发挂载或外部调用绕过测评静音的一切路径。

### B4. OM-06（统一安全 Fetch：超时中止 + 退避冷却 + 禁 `noteOn` 重试风暴）
1. **新建 `src/engine/net/safe-fetch.ts`（纯 TS）**：
   - 导出 `safeFetchArrayBuffer(url: string, options?: { timeoutMs?: number; rejectHtml?: boolean })`：
     - 内置 `AbortController` 超时中止（默认 10s）；
     - 校验 `res.ok`，且当 `rejectHtml !== false` 时检查 `res.headers.get('content-type')` 不含 `text/html` 以及前几个字节不是 `<!DOCTYPE` / `<html`（防止 SPA 回退 HTML 被当作音频/压缩包解码！）；
     - 抛出区分语义的错误码（`'timeout' | 'http-error' | 'invalid-content' | 'network'`）。
2. **`src/engine/audio/instrument-engine.ts`**：
   - 为每个 `InstrumentId` 增加失败退避表（`failCount`、`nextRetryAt`，按 `15s → 30s → 60s` 退避），冷却期内 `ensureInstrumentLoaded` 直接返回 fallback；
   - **禁止 `noteOn()` 内部触发 `ensureInstrumentLoaded`**（加载仅由 `preloadActive()`、`selectPrimaryInstrument()`、首次用户手势 `unlock()` 触发）；
   - 将 12s 超时下沉到 `LocalMultiSampler` 的 `AbortController` 真实中止请求，而非只 `Promise.race` 抛弃。
3. **`local-sampler.ts`、`reverb.ts`、`synth.ts`、`library.ts`**：全部改用 `safeFetchArrayBuffer` 并正确传递/清理 `AbortSignal`。

### B5. OM-27（修复 MIDI Worker 降级分支不可达）
- **`src/engine/score/midi-import.ts`**：
  - 在 `worker.onerror` 降级分支中，**不再检查已 detached 的 `buffer.byteLength > 0`**，改为直接调用 `file.arrayBuffer().then((freshBuf) => parseMidiArrayBuffer(freshBuf, { id: scoreId, titleOverride }))` 自动降级主线程解析，确保 Worker 加载失败时 100% 顺利回退！

---

## 四、工作流 C — OSMD 并发保护、曲目加载失败态与导入防炸（OM-07、OM-13、OM-15）

1. **OM-07（`ScoreViewer.vue` 并发序号保护）**：
   - 为 `loadAndRenderScore()` 增加递增 `renderSeq`，每次异步 `osmd.load(...)` 返回后校验 `seq === renderSeq`，过期调用直接丢弃；
   - `handleResizeRerender()` 在 `rendering.value === true` 时标记 `pendingResize = true`，待当前渲染完成后再补一次重排，杜绝并发重入 OSMD。
2. **OM-15（消费 `scoreLoadError` + 失败回滚）**：
   - `sessionStore.loadScore()` 失败时不再让新标题配旧谱：将 `rawParsedScore.value = null`（或明确清空旧谱）并设置本地化语义错误码 `scoreLoadError`；
   - 在 `PracticeView.vue` 谱面区域当 `sessionStore.scoreLoadError` 非空时，渲染清晰的本地化失败状态卡（附「重新加载」与「选择其他曲目」按钮），并在 `applyRouteParams` 失败时弹出可读 Toast。
3. **OM-13（文件导入防炸体积上限）**：
   - 为自导入 `.mxl` / `.musicxml` / `.mid` 与备份 `.json` 增加明确上限守卫：单文件 `<= 10 MB`，`.mxl` ZIP 条目数 `<= 100` 且解压 XML 文本 `<= 20 MB`，超限时直接拒绝并弹出友好本地化提示，杜绝 zip 炸弹 OOM。

---

## 五、工作流 D — 存储容错、单事务、备份校验与边界对齐（OM-08 ~ OM-11、OM-14、OM-21 ~ OM-23）

1. **OM-08（禁止存储不白屏 + `dbPromise` 不缓存失败 + 内存降级）**：
   - `src/i18n/index.ts` 与 `src/stores/theme.ts` 所有 `localStorage` 读写全部包裹 `try/catch`；
   - `src/storage/repository.ts` 的 `getDb()` 失败时自动重置 `this.dbPromise = null` 允许后续重试，并注册 `blocked` / `terminated` 回调；当浏览器彻底禁止 IndexedDB 时自动退化为内存兜底仓库，不让应用白屏崩溃；
   - `src/App.vue` 改为 `Promise.allSettled([libraryStore.init(), instrumentStore.init()])`，并保证外设驱动/主音量/快捷键初始化无论存储是否可用都能执行；
   - `libraryStore` 与 `instrumentStore` 所有持久化写方法补齐 `try/catch`，捕获 `QuotaExceededError` 并通过 `uiStore.showToast` 给出可读中文/英文提示（不暴露 `IndexedDB` 内部词）。
2. **OM-09（内存增量刷新 + 启用 `by-createdAt` 索引）**：
   - `getReports()`、`getRecordings()` 改用 `db.getAllFromIndex(store, 'by-createdAt')` 后倒序返回；
   - `libraryStore` 在保存/删除报告、录音、导入曲谱、修改设置后，**改为内存精准增量更新**（`reports.value = [report, ...]` 等），不再每次触发 `refreshAll()` 重复执行 5 次全表 `getAll`。
3. **OM-10（多表写单事务化）**：
   - `saveReport`（含 `curriculumProgress` 累加）、`clearAllData`、`clearDemoData`、`seedDemoHistoryIfEmpty`、`importBundle` 均改为在**单个 `readwrite` 事务**内完成读写与提交，消除半成品与并发丢次数竞态。
4. **OM-11（备份导入严格校验 + 进度无损合并）**：
   - `importBundle` 校验 `bundle` 结构、`appId`（允许缺失以兼容老包，存在但非当前 appId 时拒绝）、逐条白名单清洗 `reports`（必含合法 `id / scoreId / overallScore / dimensions`）、`recordings`（必含合法 `id / events`）、`customScores`（必含合法 `id / musicXml` 字符串）、`settings`；畸形数据整体拒绝零写入；
   - `merge` 合并 `curriculumProgress` 时对每项取 `Math.max(bestStars)`、`Math.max(bestScore)`、`Math.max(attempts)` 与 `Math.max(lastPracticedAt)`，绝不因导入旧备份把已有高星记录覆盖回退！
5. **OM-14 + OM-21（统一 localStorage 前缀 + 收藏入备份 + 清空边界对齐）**：
   - 将 `library.ts`（收藏）、`ui.ts`（谱面/练习偏好）、`PracticeView.vue`（引导标记）中裸 `'orange_music_*'` 键统一改为 `${APP_CONFIG.storageKeyPrefix}...`，首次读取兼容读取旧键做平滑一次性迁移；
   - `OrangeMusicExportBundle` 新增可选字段 `favoriteScoreIds?: string[]`，导出/导入备份自动包含并合并还原收藏曲目；
   - `clearAllData()` 同步清空收藏与引导标记，并把清空成功文案校准为准确描述（清空练琴记录、录音、自导入乐谱与收藏，保留外观主题与语言）。
6. **OM-22 + OM-23（升级模板 + 演示数据清理一致性）**：
   - `openDB` 抽取显式 `DB_VERSION = 1` 常量与 `upgrade(db, oldVersion)` 规范分支；
   - `clearDemoData()` 同步回滚演示数据写入的课程进度项；演示报告曲名直接引用 `BUILTIN_SCORE_CATALOG` 同 `id` 标题，消除同一曲目两套名字。

---

## 六、工作流 E — 公网缓存防 HTML 污染（OM-12）

1. **`vercel.json`**：
   - 将 SPA catch-all rewrite 改为**排除静态媒体目录与明确静态后缀**（例如仅对不含扩展名或非 `/samples/` `/scores/` `/covers/` `/hero/` `/assets/` 的页面路由重写到 `/index.html`），防止资源缺失时 Vercel 返回 `200 + index.html`；
   - 为 `/samples/(.*)`、`/scores/(.*)`、`/covers/(.*)`、`/hero/(.*)` 配置明确的 `Cache-Control` 响应头。
2. **`vite.config.ts`**：
   - 为 Workbox 所有媒体 `runtimeCaching`（`/samples/`、`/scores/`、`/covers/`、`/hero/`、`.woff2`）添加 `cacheWillUpdate` 响应守卫插件：若 `response.headers.get('content-type')?.includes('text/html')` 则返回 `null` 拒绝入缓存！
   - 配合工作流 B 的 `safeFetchArrayBuffer` 拦截，从**服务端 + SW 缓存层 + 客户端 Fetch 层**三重彻底封堵“HTML 污染缓存 90 天”隐患。

---

## 七、工作流 F — 工程洁癖清理与文档焕新（OM-16 ~ OM-20、OM-24 ~ OM-26）

1. **OM-16（消除 `ref<Set<number>>`）**：将 `src/stores/instrument.ts`、`src/views/RecordingsView.vue`、`src/components/desktop/DesktopEditorialHome.vue` 中所有 `ref<Set<number>>` 替换为 `shallowRef<Set<number>>`。
2. **OM-17（录音回放单链调度器）**：改造 `src/views/RecordingsView.vue` 回放逻辑，使用单链前瞻定时器（任意时刻活跃 timer ≤ 2）取代逐事件创建数千 `setTimeout`，并保证停止回放零残音。
3. **OM-18（异常文案本地化，禁漏内部词）**：`ScoreViewer.vue`、`SettingsView.vue` 等报错统一映射为 i18n 本地化提示，原始异常仅输出至 `console.warn/error`，界面绝不出现 `IndexedDB` / `OpenSheetMusicDisplay` / `PracticeRepository` 等词。
4. **OM-19（模态无障碍 + 琴键 `pointercancel`）**：`BottomSheet.vue` 补齐 `role="dialog" aria-modal="true"` 及打开/关闭焦点管理；`PianoKeyboard.vue` 白键与黑键均绑定 `@pointercancel="handlePointerUp(...)"` 防止移动端手势打断卡键。
5. **OM-20（零散死代码清理）**：
   - 删除 `src/App.vue` 重复的 `instrumentStore.init()`；
   - `SettingsView.vue` 下载备份 JSON 时将 `URL.revokeObjectURL(url)` 延后 `setTimeout(..., 1000)` 兼容 Firefox/Safari；
   - 清理 `WaterfallScoreViewer.vue` 未使用的 `mode` prop、`src/config/app.ts` 占位 `githubUrl`、`scorer.ts` 不可达死分支。
6. **OM-24 + OM-26（资源 URL 集中白名单 + 采样配置一致性校验）**：
   - 新建 `src/config/asset-url.ts` 提供集中资源路径白名单校验函数（仅放行 `/samples/`、`/scores/`、`/covers/`、`/hero/` 安全路径）；
   - 让 `tests/v03-hifi-audio.spec.ts` 同步校验 `LOCAL_SAMPLE_PACKS` 所有真实采样路径均落盘存在且与 `manifest.json` 无漂移。
7. **OM-25（卸载 `smplr` + 全面更新 `README.md`）**：
   - 执行 `npm uninstall smplr` 移除死依赖；
   - 将 `src/config/app.ts` 版本号升级至 `v0.8.0`，全面重写更新 `README.md`（中英双语），准确呈现当前真实成品形态：纯前端零后端架构、三力度本地真采样与真实厅堂 IR、15 首名画长曲 + 6 门两级分级公版教材、五线谱/简谱/60fps 瀑布流三选一、`.mid` Web Worker 导入、听音练耳、无声 5 维盲测与错段 75% 回炉、手机 4-Tab + 90° 横屏大谱架 + 桌面宽幅杂志双端适配、AGPL-3.0 与 Cloudflare Pages / Vercel 0 元部署指南。

---

## 八、自动化回归测试与真实浏览器验收

### 8.1 新增守护单测 `tests/v080-audit-hardening.spec.ts`
编写并运行单测验证全部核心修复：
1. **OM-01 & 疑点 #1**：模拟演示测评报告标记 `isDemo: true` 且不写入 `curriculumProgress`；同 `timestampMs` 批量和弦经 `feedbackSeq` 不发生重复计数；
2. **OM-02**：扫描 `src/**` 与 `vite.config.ts` 不再出现 `Yamaha`（`CREDITS.md` 除外）；
3. **OM-03 ~ OM-05**：`KeyboardPianoDriver` 忽略聚焦 `<button>` 的空格；`InputBus` 暂停低音区快捷键时 MIDI 21/22/23 正常下发；`InstrumentAudioEngine` 开启 `assessmentHardMute` 后 `setMuted(false)` 无法解除静音；
4. **OM-06 & OM-12 & OM-27**：`safeFetchArrayBuffer` 拒绝 `text/html` 响应并支持超时中止；`parseMidiFileAsync` 在模拟 Worker `onerror`（buffer 已 detached）时成功降级主线程解析；`vercel.json` 排除静态媒体目录重写、`vite.config.ts` 包含 `cacheWillUpdate` 拦截 `text/html`；
5. **OM-08 & OM-11 & OM-13 & OM-14**：畸形备份 JSON 被整体拒绝、旧备份 merge 不降低既有 `bestStars`、超大导入文件被拒绝、备份含 `favoriteScoreIds`；
6. **OM-16 & OM-25**：全仓无 `ref<Set<number>>`，`package.json` 无 `smplr`；
7. 执行 `npm run test` 与 `npm run build` **100% 全绿通过**（确认所有历史单测与 TypeScript 严格检查零报错）。

### 8.2 真实浏览器验收（桌面 `1440×900` + 手机 `390×844`）
1. 在首页 `/` 与 `/settings` 按字母键与空格键 → 无声音、空格正常滚动与触发按钮，不启动后台练琴会话；
2. 进入 `/practice` 切到测评模式点击「模拟演示」→ 正常跑完演示并弹出标注「模拟演示报告」的弹窗，返回首页核验个人最高分与课程解锁未被污染；
3. 访问 `/practice?scoreId=not-exist` → 渲染友好的本地化加载失败态与重试按钮，不出现旧谱配新标题；
4. 切进 `/recordings` 播放回放与退出无残留发声；桌面与手机端原有视觉布局、字体、瀑布流与听音练耳 **100% 零回归**。

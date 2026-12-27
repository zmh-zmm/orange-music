# Orange Music v1.1.0 全面加固第一棒任务书：生产安全、合规零偏差、平板防坍塌、音频与备份 P0 止血

> **定位与背景**：本任务书是五板块零上下文全项目盲评（均分 `71.2/100`）后的**第一棒高性价比止血包（`v1.1.0`）**，集中清零跨模块最致命的 **生产级 P0 风险**（PWA 练琴中途强刷、AGPL 合规原文偏差、平板软键盘卸载整页、bfcache 采样永久失效、打击乐截断、双轨异步偷播、备份丢 Layer 比例与 XSS 清洗、演示数据污染真实关卡进度），预计将全站健康度直接推升至 82+ 分水平。

---

## 0. 必须严守的不可破坏红线

1. **零外网依赖与全端向后兼容**：老用户的 IndexedDB 数据与旧 JSON 备份继续无缝兼容；不破坏手机 `<768px` 极简顶栏（无小太阳）与底栏、四档原生阶梯比例、零 `CSS zoom` 与 `isCoarseTouchDevice` 触屏感知。
2. **保留既有能力与门禁**：`dist/assets/*.woff = 0`、真实 GitHub 仓库地址（`https://github.com/zmh-zmm/orange-music`）、30 首曲库 + 6 门微课程、五维盲测硬件级硬静音锁与三格式离线导出全部保持零退化。
3. **版本同步**：将 `package.json`（`1.1.0`）、`src/config/app.ts`（`v1.1.0`）、`CREDITS.md`、`public/CREDITS.md`、`public/THIRD_PARTY_NOTICES.txt`、`README.md`、`docs/dev-history/README.md` 全部同步升至 `v1.1.0`。

---

## 1. 模块 1：PWA 安全更新机制 + 横屏解锁 + 安全响应头 + Chunk 404 兜底（治 P0-1、P1-4/5）

- **涉及文件**：`vite.config.ts`、`src/main.ts`、`src/router/index.ts`、`src/stores/ui.ts`、`src/views/SettingsView.vue`、`public/_headers`、`vercel.json`、`src/i18n/types.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **杜绝练琴/录音中途静默强刷（`vite.config.ts` + `src/main.ts`）**：
     - `vite.config.ts` 将 `VitePWA.registerType` 从 `'autoUpdate'` 改为 **`'prompt'`**；
     - `manifest.orientation` 从 `'portrait-primary'` 改为 **`'any'`**（解除 Android 独立 PWA 对横屏平板与横屏大谱架的系统级锁死）；
     - 清理 `includeAssets` 与 `workbox.globPatterns` 的重叠项（确保 `pwa-512x512.png`、`pwa-192x192.png`、`icon.svg`、`apple-touch-icon.png` 在生成的 `dist/sw.js` 中各只出现一次，不再重复声明）；
     - `src/stores/ui.ts` 新增 `pwaUpdateAvailable = ref(false)` 与 `registerPwaUpdateAction(fn)` / `applyPwaUpdate()`；
     - `src/main.ts` 的 `registerSW` 在 `onNeedRefresh()` 中仅置位 `uiStore.setPwaUpdateAvailable(true)` 并注册 `() => updateSW(true)`，**绝不自动执行 `updateSW(true)` 强制刷新**；在设置页（`SettingsView.vue` 离线备份/状态卡）展示显眼的「发现新版本 · 点击立即更新」按钮，并在非活跃演奏/录音时弹轻量提示 Toast。
  2. **懒加载 Chunk 失效自动恢复（`src/main.ts` & `src/router/index.ts`）**：
     - 在 `src/main.ts` 监听 `window.addEventListener('vite:preloadError', ...)`，并在 `router.onError(...)` 中捕获 `Failed to fetch dynamically imported module` / `Loading chunk` 错误；使用 `sessionStorage` 标记（60 秒内最多触发 1 次防死循环）自动安全重载一次，彻底杜绝发新版后用户切路由白屏卡死。
  3. **补齐托管安全响应头与 `/index.html` 防缓存（`public/_headers` & `vercel.json`）**：
     - 在 `public/_headers` 与 `vercel.json` 补齐全局 `/*` 安全响应头：
       - `X-Content-Type-Options: nosniff`
       - `Referrer-Policy: strict-origin-when-cross-origin`
       - `X-Frame-Options: SAMEORIGIN`
       - `Permissions-Policy: midi=(self), bluetooth=(self), microphone=()`
     - 在 `public/_headers` 补充 `/` 与 `/index.html` 的 `Cache-Control: public, max-age=0, must-revalidate`（防止 Cloudflare Pages 边缘旧 HTML 引用过期 hash chunk）。

---

## 2. 模块 2：开源合规逐字节零偏差 + CI 门禁加固（治 P0-3）

- **涉及文件**：`public/LICENSE.txt`、`public/THIRD_PARTY_NOTICES.txt`、`CREDITS.md`、`public/CREDITS.md`、`.github/workflows/ci.yml`
- **改造要求**：
  1. **恢复 AGPL-3.0 原文逐字节一致**：将根目录 `LICENSE` 逐字节覆盖至 `public/LICENSE.txt`（彻底移除 `public/LICENSE.txt:1-3` 私加的 3 行版权/URL 头，严格遵守 AGPL-3.0 `"changing it is not allowed"` 条款）；
  2. **校准第三方合规清单**：
     - `public/THIRD_PARTY_NOTICES.txt` 顶部版本从过期的 `v1.0.2` 同步更新至 `v1.1.0`，并将 `vue-echarts (^8.4.0)` 从 `Apache-2.0` 移出，独立归类至 **`MIT License`**（与 `node_modules/vue-echarts/package.json` 一致）；
     - `CREDITS.md` 与 `public/CREDITS.md` 同步补列 `vue-echarts`（MIT）并升级版本号至 `v1.1.0`；
  3. **CI 自动化合规防线（`.github/workflows/ci.yml`）**：
     - 在 Release Quality Gate 中新增：
       - `cmp -s LICENSE public/LICENSE.txt` 且 `cmp -s LICENSE dist/LICENSE.txt`（强制逐字节一致）；
       - 校验 `dist/THIRD_PARTY_NOTICES.txt` 包含 `package.json` 的当前版本号（杜绝再次滞后）。

---

## 3. 模块 3：平板软键盘防断点坍塌 + 触控热区保底 + 详情抽屉横屏适配（治 P0-2 及平板共性痛点）

- **涉及文件**：`index.html`、`src/stores/ui.ts`、`src/components/layout/AppShell.vue`、`src/components/ScoreDetailSheet.vue`、`src/components/CourseDetailSheet.vue`、`src/views/InstrumentView.vue`、`src/components/desktop/DesktopEditorialHome.vue`
- **改造要求**：
  1. **彻底根治平板弹起软键盘导致 `DesktopEditorialHome` 整棵卸载与焦点丢失（P0-2）**：
     - `index.html:7`：从 `<meta name="viewport">` 移除 `interactive-widget=resizes-content`（保留 `width=device-width, initial-scale=1.0, viewport-fit=cover`），防止安卓平板弹软键盘时把布局视口和 CSS `@media (min-height: 480px)` 一并压扁；
     - `src/components/layout/AppShell.vue` 的 `syncViewportDimensions()` 与 `src/stores/ui.ts`：
       - 分离**「稳定布局视口（`layoutWidth = window.innerWidth`、`layoutHeight = window.innerHeight`）」**用于驱动 `isMobilePortrait` / `isCompactLandscape` / `isTabletLayout` / `isDesktopLayout` / `isWebStudioLayout` 壳层断点，而 `visualViewport` 仅用于 CSS 90° 旋转大谱架容器尺寸计算（`standViewportWidth / standViewportHeight`）；
       - 并在聚焦输入元素（`document.activeElement` 为 `INPUT`/`TEXTAREA`）且视口高度骤降超过 150px 时不切换 `isCompactLandscape`，确保在 iPad/安卓平板点开首页搜索框或设置页输入框时**绝不卸载页面、绝不丢焦点、根字号不乱跳**！
  2. **修复 `768–1023px` 平板段 `12px` 根字号导致的 21–24px 过小触控热区**：
     - 在 `InstrumentView.vue`（音轨静音/清空、录制、副音色、37/88 切换按钮）与 `DesktopEditorialHome.vue`（自导入曲谱删除键、顶栏圆形按钮、搜索清除键）上，补充 `px` 级最小触控尺寸保底（`min-w-[36px] min-h-[36px]`，删除按钮同步补齐 `focus-ring`），避免被 `html { font-size: 12px }` 缩成 21–24px；
     - `DesktopEditorialHome.vue` 在 `768px` 竖屏平板下把曲馆封面网格调整为 `md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5`、档案 Tab 顶栏补 `flex-wrap`，消除 768px 挤压截断；
  3. **详情弹窗与课程弹窗横屏平板双栏适配**：
     - `ScoreDetailSheet.vue` 与 `CourseDetailSheet.vue` 将居中双栏模态断点从 `lg:` 下移至 **`md:`**（与 `isWebStudioLayout` 对齐），横屏平板（如 `960×560`）直接打开舒展的双栏居中卡而非压扁的手机底抽屉。

---

## 4. 模块 4：音频核心 4 处 P0/高危止血（bfcache 采样失效 / 双轨异步偷播 / 打击乐 oneshot / 解锁闭包泄漏）

- **涉及文件**：`src/engine/audio/instrument-engine.ts`、`src/App.vue`、`src/engine/audio/mobile-audio-unlock.ts`、`src/engine/audio/synth.ts`、`src/stores/instrument.ts`、`src/views/InstrumentView.vue`
- **改造要求**：
  1. **修复 `dispose()` 未清状态表导致 bfcache 返回后真采样永久失效（P0-4）**：
     - `InstrumentAudioEngine.dispose()` 同步清空 `statusMap`、`progressMap`、`hdMap`、`failedBackoffMap`、`pinnedPlaybackInstruments` 并调用 `this.emitStatus()`；
     - `App.vue` 的 `handlePageHide(e: PageTransitionEvent)`：当 `e.persisted` 为 `true`（进入浏览器 bfcache 往返缓存）时，改为调用 `engineRuntime.instrument.stopAll(true)` 并温和挂起音频，**不再销毁整棵已解码采样缓存**；仅在真正离页销毁（`!e.persisted`）时才调用 `dispose()`。
  2. **彻底清除 `MobileAudioUnlocker.activeResolvers` 每次击键的闭包内存泄漏（P1-5）**：
     - `InstrumentAudioEngine` 与 `PianoSynthEngine` 在构造/建图阶段通过 `registerContextResolver(this.boundContextResolver)` 注册**唯一稳定引用**（并在 `dispose()` 中注销）；
     - `MobileAudioUnlocker.unlockSync()` 在收到函数参数时只负责临时调用，**不再无条件 `this.activeResolvers.add(...)` 永久囤积匿名箭头函数**，确保连续弹奏 10,000 个音符后 `activeResolvers.size` 恒为常数（`<= 2`）。
  3. **恢复打击乐 `oneshot` 语义（P0-6）**：
     - `PianoSynthEngine` 的 `ActiveVoice` 新增 `oneshot?: boolean`，`playPercussionSynthVoice` 标记 `oneshot: true`；
     - 在非 `immediate` 的 `noteOff` / `releaseGroupPrefix` / CC64 延音释放时，直接跳过 `oneshot: true` 的鼓件声部让其自然走完 260–340ms 鼓腔/镲片尾音（且踩踏板不滞留）；仅在 `immediate === true`（`stopChannel` / `stopAll(true)`）时强制切断。
  4. **双轨预加载与页面挂载增加取消令牌，彻底封堵离页后台偷播（P0-5）**：
     - `useInstrumentStore` 新增递增 `transportSeq` 与 `inConsole` 状态：`enterInstrumentConsole()` 置 `inConsole = true`，`leaveInstrumentConsole()` 置 `inConsole = false` 并递增 `transportSeq`；
     - `startTrackRecord(id)` 入口同步调用 `stopCombinedPlayback()`（不再仅设 `isPlayingBack = false`），并捕获 `const seq = ++transportSeq`；`startCombinedPlayback()` 同样捕获 `seq`；在 `await preloadInstruments(...)` 返回后若 `seq !== transportSeq || !inConsole` 立刻中止返回；
     - `InstrumentView.vue` 的 `onMounted` 使用 `let unmounted = false`（`onBeforeUnmount` 置 `true`），在 `await instrumentStore.init()` 之后若已卸载则绝不调用 `enterInstrumentConsole()`。

---

## 5. 模块 5：备份导入保真与安全清洗 + 演示数据彻底隔离（治 P0-11/12、P1-7）

- **涉及文件**：`src/storage/repository.ts`、`src/views/DashboardView.vue`、`src/views/SettingsView.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/i18n/types.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **JSON 备份导入保留 Layer 多声部并全量清洗 `instrumentMeta` 与 `dateKey`（P0-11、P1-7）**：
     - `src/storage/repository.ts` 的 `sanitizeImportedRecordingEvents` 补齐白名单保留：
       - `voiceRole`（仅接受 `'primary' | 'layer' | 'split-left'`）；
       - `gainScale`（有限正数并安全钳位至 `[0.01, 2]`）；
     - 新增 `sanitizeImportedInstrumentMeta(raw)` 并在 `sanitizeImportedRecording` 中调用：严格校验 `kind`、乐器枚举（`grand_piano / electric_piano / strings / organ / celesta / percussion`）、混响枚举（`dry / room / studio / hall / golden`）、`toneProfile`（`warm / balanced / bright`）及 `reverbWet / layerMix / splitPointMidi / trackCount` 数值范围，杜绝畸形 JSON 渲染 `undefined` / `NaN`；
     - `sanitizeImportedReport()` 严格校验 `dateKey` 必须匹配 `/^\d{4}-\d{2}-\d{2}$/`，非法字符串一律回退 `formatDateKey(createdAt)`，封堵 ECharts Tooltip HTML 注入风险。
  2. **彻底落实演示数据与真实进度隔离 + 暴露「清除演示示例」按钮（P0-12）**：
     - `src/storage/repository.ts` 的 `seedDemoHistoryIfEmpty()`：**不再把演示报告的星级写入真实 `curriculumProgress`**（演示数据仅写入带 `isDemo: true` 的 `reports` 与 `recordings`，不篡改真实关卡解锁状态）；
     - 在 `DashboardView.vue` 的「仅含演示示例」提示徽章旁，以及 `SettingsView.vue` 的「本地离线备份」面板内，新增清晰的「清除演示示例」操作按钮（`v-if="libraryStore.hasAnyDemoData"`，点击调用 `libraryStore.clearDemoData()` 并弹成功 Toast），让用户无需清空个人真实数据即可一键清掉演示样本；
     - 修复 `DesktopEditorialHome.vue` 档案 Tab 下方的 `recentArchiveReports`：改用 `libraryStore.realReports.slice(0, 4)`，彻底消除上方“暂无测评记录”空态与下方列出无标 Demo 高分自相矛盾的问题。

---

## 6. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **全量单测与构建**：
   - 新增 **`tests/v110-prod-safety-and-p0-hardening.spec.ts`** 覆盖：
     - `vite.config.ts` 使用 `registerType: 'prompt'` 与 `orientation: 'any'`；`public/LICENSE.txt` 与根目录 `LICENSE` 逐字节完全一致；`public/THIRD_PARTY_NOTICES.txt` 包含 `v1.1.0` 且 `vue-echarts` 归于 `MIT`；`public/_headers` 与 `vercel.json` 均含 `X-Content-Type-Options`、`Permissions-Policy` 且 `_headers` 含 `/index.html` 防缓存；
     - `uiStore`：模拟平板宽 `960px` 聚焦输入框软键盘弹出（`visualViewport.height` 骤降至 `360px`）时，`isWebStudioLayout` 仍保持 `true`、`isCompactLandscape` 仍为 `false`；
     - `InstrumentAudioEngine.dispose()` 后 `statusMap` 清零，再次加载不会误判 `'ready'` 走合成器；`MobileAudioUnlocker.unlockSync` 连续调用 20 次 `activeResolvers` 零增长；打击乐 `playPercussionSynthVoice` 标记 `oneshot: true` 不被非 `immediate` `noteOff` 闷死；`useInstrumentStore` 离页时取消未完成的 `startCombinedPlayback` 预加载不偷播；
     - `PracticeRepository` JSON 备份导入完整保留 `voiceRole` & `gainScale`、清洗畸形 `instrumentMeta`、拦截非法 `dateKey`（如 `2026-05-01<img src=x>`）回退合法日期；`seedDemoHistoryIfEmpty()` 不污染 `curriculumProgress`；
     - 版本号全仓同步为 `1.1.0` / `v1.1.0`。
   - 运行 `npm run test` 全量 100% 绿灯；运行 `npm run build` 零错误，确认 `dist/assets/*.woff = 0`、`cmp LICENSE dist/LICENSE.txt` 一致、`dist/sw.js` 无重复 `pwa-512x512.png` 预缓存项、根目录整洁。
2. **推送发布**：全部通过后提交并 `git push` 至 GitHub `main` 分支，核对更新后的 `.github/workflows/ci.yml` 合规门禁绿勾与 Cloudflare Pages 自动部署，汇报实证结果。

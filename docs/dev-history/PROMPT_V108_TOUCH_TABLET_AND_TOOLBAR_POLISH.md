# Orange Music v1.0.8 精准补丁任务书：练琴台「测评模式」防截断 + 大尺寸横屏平板触屏感知（`isCoarseTouchDevice`）

> **定位与背景**：`v1.0.7` 公网真机验收中，大尺寸安卓/iPad 横屏平板（原生全屏浏览器宽 `>= 1024px`）的整体比例与双段五线谱视野已经大幅改善，但实拍中暴露了 2 组精准小问题：
> 1. **B1 练琴台工具栏左挤中空**：`测评模式 (无声)` 塞进固定窄宽分段控件被腰斩为 `测评模…`、选曲名 `小星星变奏入门 (C大…` 过早截断，而旁边却空着 ~280px 白条；
> 2. **大尺寸横屏平板（`width >= 1024px`）被错当成台式电脑**：系统仅看像素宽、未检测触屏指针特性（`pointer: coarse`），导致平板横屏上自动弹出无用的「电脑键盘试弹 1-7/A-;」横幅（白吃 `+42px` 谱高）、默认硬塞 88 键超细牙签键（白键仅 18px 手指按不中）、白键印满电脑键帽字母且 `K` 与 `C5` 挤叠、顶栏写着 `电脑键盘映射`、键槽右上角印着 `A0 重来`。
>
> **改动边界**：轻量精准补丁（不重构架构、不动手机版与既定比例），修完同步升版 `v1.0.8`、跑绿单测与构建、推送 GitHub `main` 自动更新 Cloudflare Pages。

---

## 0. 必须严守的不可破坏红线

1. **严禁破坏 `v1.0.7` 四档阶梯比例与 `isWebStudioLayout` 架构**（手机 `<768px` 原样保留、平板 75% / 笔记本 81% / 大屏 90%、全仓零 `CSS zoom`）。
2. **保留既有功能与合规模板**：桌面带鼠标/键盘的真 PC 仍保持默认 88 键、电脑键盘映射、自动上手引导（首次）与 `A0` 快捷提示；平板触屏端**保留在「参数」抽屉 / 琴房中手动一键切 88 键的能力**（方便外接蓝牙/USB 电钢）。
3. **版本同步**：同步升至 `1.0.8` / `v1.0.8`（`package.json`、`src/config/app.ts`、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md`）。

---

## 1. 模块 1：修复练琴台 B1 工具栏「测评模…」截断与中间大空档

- **涉及文件**：`src/views/PracticeView.vue`、`src/components/ui/SegmentedControl.vue`、`src/i18n/types.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **模式分段按钮对称防截断**：
     - 在 `src/i18n` 中确认/提供 B1 桌面工具栏专用的清晰短标签（或在 `PracticeView.vue` 为 B1 工具栏定义 `toolbarModeOptions`）：
       - 中文：**`练习模式`** | **`无声测评`**（4 字对 4 字，精准保留「无声」核心特性且绝不超长）；
       - 英文：**`Practice`** | **`Silent Test`**。
     - `SegmentedControl.vue`：`size === 'sm'` 按钮高度与字号从写死 `lg:min-h-[40px] lg:text-[14px]` 调整为响应 `rem` 比例 **`min-h-[32px] text-xs md:min-h-[2.15rem] md:text-[0.875rem]`** 并保留 `whitespace-nowrap`（避免在 13px 笔记本根字号下内部字偏大撑爆外框）；
     - `PracticeView.vue` B1 模式分段容器宽度放宽至 **`min-w-[11.5rem] lg:min-w-[13rem] w-auto shrink-0`**，确保「练习模式」「无声测评」及英文「Practice」「Silent Test」在 `768px`、`960px`、`1024px`、`1280px`、`1440px` 全视口 **100% 完整露出、零省略号**。
  2. **放宽选曲按钮 + `1024px` 提前释放快捷降速，消除中间大空档**：
     - B1 选曲按钮最大宽调整为 **`min-w-[9rem] md:max-w-[13rem] lg:max-w-[18rem] xl:max-w-[19rem]`**（完整展示《小星星变奏入门 (C大调)》等曲名，不无故早早截断）；
     - 练习模式下的 **`70% / 85% / 100%` 快捷降速条**从 `hidden xl:flex` 提前至 **`hidden lg:flex`**（在 `1024–1279px` 横屏平板与笔记本上正好优雅填满工具栏中间的 ~280px 空白，且非常实用；音色摘要仍保留 `hidden xl:inline-flex` 防止 `1024px` 挤换行）。

---

## 2. 模块 2：`uiStore` 新增原生触屏指针感知 `isCoarseTouchDevice`

- **涉及文件**：`src/stores/ui.ts`、`src/components/layout/AppShell.vue`
- **改造要求**：
  1. 在 `src/stores/ui.ts` 中新增响应式状态 **`isCoarseTouchDevice`**（初始与视口变更时同步检测）：
     - 判定逻辑：
       ```ts
       function detectCoarseTouchDevice(): boolean {
         if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
           return false;
         }
         // 仅当主指针为粗略触控（无精准鼠标悬停）时判定为触屏设备；
         // 避免带触控屏的 Windows 笔记本（主指针为 fine 鼠标）被误判！
         return window.matchMedia('(pointer: coarse) and (hover: none)').matches;
       }
       ```
     - 提供 `setCoarseTouchDevice(val: boolean)`（便于单测与 `matchMedia` `change` 事件实时同步，例如 iPad 外接妙控键盘/鼠标时可动态响应），并在 `AppShell.vue` `onMounted` 中监听 `matchMedia('(pointer: coarse) and (hover: none)')` 变化同步至 `uiStore`。
  2. 额外导出便捷语义属性 **`preferTouchFriendlyKeyboard`**（`= computed(() => isTabletLayout.value || isCoarseTouchDevice.value || !isDesktopLayout.value)`），让练琴台、琴房、练耳与虚拟键盘共享同一套清晰真相源。

---

## 3. 模块 3：大尺寸横屏平板触屏体验 4 处精准净化（练琴台 / 琴房 / 练耳 / 顶栏）

- **涉及文件**：`src/views/PracticeView.vue`、`src/views/InstrumentView.vue`、`src/views/EarTrainingView.vue`、`src/components/PianoKeyboard.vue`、`src/stores/device.ts`、`src/components/layout/AppShell.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/i18n/types.ts`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **触屏平板不再自动弹出电脑键盘提示横幅（白赚 `+42px` 曲谱视野）**：
     - `PracticeView.vue`（约 556 行与 620 行两处自动设置 `showQuickGuide.value = true`）：增加 **`&& !uiStore.isCoarseTouchDevice`** 条件；
     - 纯触屏平板进入练琴台不再自动弹出 `键盘试弹：1-7左手低音...`（用户主动点工具栏 `?` 图标仍可随时展开查看）。
  2. **触屏大平板默认 37 键手指友好键盘（保留一键切 88 键）**：
     - `PracticeView.vue`：`desktopRangeMode` 初始化为 `uiStore.isCoarseTouchDevice ? '37' : '88'`，且当 `isCoarseTouchDevice` 初始探测为 `true`（未手动切换过）时，默认渲染适手 **37 键**（同理 `expandedRangeMode` 在 `isCompactStandViewport || isCoarseTouchDevice` 下默认 `'37'`）；用户在「参数」抽屉中仍可随时切换 `'37' | '88'`；
     - `InstrumentView.vue` & `EarTrainingView.vue`：默认键盘范围在 `uiStore.isDesktopLayout && !uiStore.isCoarseTouchDevice` 时为 `'88'`，触屏平板默认 `'37'`，且确保在 `isWebStudioLayout` 下均可一键切换 `37键 / 88键`。
  3. **净化白键电脑键帽字母与 `A0` 快捷提示（彻底消除 `K` 与 `C5` 挤叠）**：
     - `PianoKeyboard.vue`：
       - 白键上的电脑键帽字母（`1-7 / A-;`）增加 **`!uiStore.isCoarseTouchDevice`** 条件（触屏设备绝不印电脑键盘字母）；
       - 即使在真电脑 88 键窄白键上，将键帽字母改用 `text-[9px] leading-none mb-0.5 opacity-60` 与 `C` 音名分离间距，杜绝 `K` 与 `C5` 挤叠；
       - 键盘右上角 `A0 重来 · A#0 暂停 · B0 切模式` 提示（约 496 行）：仅在 **`deviceStore.hasAnyPianoConnected || (rangeMode === '88' && !uiStore.isCoarseTouchDevice)`** 时显示（触屏平板未连真电钢时不展示干扰提示）。
  4. **顶栏设备胶囊在触屏设备显示「触屏弹奏」而非「电脑键盘映射」**：
     - `src/i18n/zh-CN.ts` / `en-US.ts` / `types.ts` 新增 `device.sourceTouch`（中文 `'触屏弹奏'`，英文 `'Touch Piano'`）；
     - `src/stores/device.ts` 的 `activeSourceLabel`：当未连接 BLE / USB / 模拟琴，且当前为 `uiStore.isCoarseTouchDevice` 时，返回 **`msg.device.sourceTouch`**（非触屏 PC 继续返回 `'电脑键盘映射'` / `'PC Keyboard'`）；
     - `AppShell.vue` & `DesktopEditorialHome.vue` 的 `activeDeviceIcon`：触屏默认态可切换为更贴合的 `Piano` / `Smartphone` 或 `Hand` 图标（连接 BLE/USB/模拟琴仍分别显示 `Bluetooth` / `Usb` / `Radio`）。

---

## 4. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **全量单测与构建**：
   - 新增 **`tests/v108-touch-tablet-and-toolbar.spec.ts`** 覆盖：
     - `PracticeView.vue` B1 模式切换展示完整对称文案（中文「练习模式」「无声测评」），不再使用 7 字 `测评模式 (无声)` 塞进窄框，且 `70%/85%/100%` 快捷降速在 `lg:` 即启用；
     - `uiStore.setCoarseTouchDevice(true)` + `1180×820` 横屏大平板下：
       - `PracticeView.vue` 默认不自动弹出电脑键盘引导横幅（`showQuickGuide === false`），默认 `activeKeyboardRange === '37'`（仍可手动切 `'88'`）；
       - `PianoKeyboard.vue` 不渲染白键电脑键帽字母、未连真琴时不渲染 `A0 重来` 提示；
       - `deviceStore.activeSourceLabel` 返回 `'触屏弹奏'`（切回 `setCoarseTouchDevice(false)` 后恢复 `'电脑键盘映射'`）；
     - 版本号全仓同步为 `1.0.8` / `v1.0.8`。
   - 运行 `npm run test` 全绿，`npm run build` 零错误且 `dist/assets/*.woff = 0`、三份合规文件完整。
2. **真实浏览器复测（`npm run preview`）**：
   - 模拟 **触屏横屏大平板 `1180×740`（开启触控 / `pointer: coarse`）**：确认进入 `/practice` 时「练习模式 | 无声测评」完整不截断、选曲名与 70/85/100% 匀称单行不折行、无电脑键盘横幅、默认 37 键宽大好按且无 `1-7/A-;` 字母、右上胶囊显示「触屏弹奏」；同步核查 `/instrument` 键盘同样为 37 键；
   - 模拟 **PC 桌面 `1280×720` / `1440×900`（`pointer: fine`）**：确认默认 88 键、电脑键帽与 `C5` 无挤叠、首次提示正常、「练习模式 | 无声测评」完整显示。
3. **推送自动更新公网**：全部通过后 `git commit` 并 `git push` 至 `main` 分支，等待 GitHub Actions CI 绿勾与 Cloudflare Pages 自动更新 `https://orange-music.pages.dev`。

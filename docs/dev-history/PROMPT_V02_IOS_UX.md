# Orange Music · v0.2.3 iPhone 真机音频修复、横屏滑谱大谱架与抽屉翻页动效任务书

你现在是一名资深移动端 Web Audio 工程师兼 Vue 3 交互动效专家。请基于工作区目录 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music` 的现有代码，完成 **4 项基于 iPhone 真机实测的精准体验升级**。

---

## 一、工作边界与硬性约束

1. **工作目录**：`c:\Users\张蒋璋\Desktop\反重力钢琴\orange music`（所有修改严格限制在该目录内，路径含空格请注意命令引号）。
2. **严守核心红线**：
   - 保持底栏 5 Tab（`报告 · 曲库 · 练琴 · 乐器 · 我的`）、极简顶栏（左 `☰` + 右 `Orange Music`）及既有 `src/engine/` 纯 TS 架构；
   - **测评模式 (无声) 依然必须 100% 强制静音**——本次修复 iPhone 播放声音时，绝对不能破坏测评模式的静音硬锁与盲测不提示琴键规则；
   - 保持暖白象牙（默认）/ 炭黑工作室双主题与中英双语完整适配。

---

## 二、4 项精准改造任务

### 1. 彻底修复 iPhone 真机「播放演示音 / 试弹无声」（`src/engine/audio/` & `src/App.vue` & `src/views/PracticeView.vue`）
针对 iOS Safari 的真实音频拦截机制，做全链路加固：
1. **同步手势破冰解锁 + 处理 iOS `interrupted` 状态**（新建 `src/engine/audio/mobile-audio-unlock.ts`）：
   - 在应用根部全局注册 `touchstart` / `pointerdown` / `click` 捕获监听，在用户手指触摸的**同步调用栈内**立即确保 `AudioContext` 实例化并唤醒；
   - **关键修复**：不仅判断 `ctx.state === 'suspended'`，而是只要 `ctx.state !== 'running'`（重点覆盖 iOS Safari 特有的 `'interrupted'` 状态）就立刻调用 `ctx.resume()`，并同步播放一个 `1-sample` 静音 `AudioBufferSourceNode` 完成底层硬件解码管线唤醒；
   - 监听 `document.visibilitychange` 与 `ctx.onstatechange`，从后台切回前台时标记待恢复，下次触摸立即重连唤醒。
2. **突破 iPhone 侧面静音键（Silent Switch）屏蔽 Web Audio 的限制**：
   - iOS 17+ Safari：在解锁时安全调用 `(navigator as any).audioSession.type = 'playback'`（做好能力探测与 `try/catch`）；
   - 兼容各版本 iOS：在首次用户手势的同步回调中，利用内联极短 base64 静音 WAV 的 `<audio playsinline>` 元素执行一次 `play()`，将系统音频会话切入媒体播放通道（Playback），确保即使 iPhone 开了响铃静音键，点「模拟演示 / 听示范 / 试弹」也能清晰出声。
3. **按钮点击瞬间同步解锁（解决异步定时回调被 iOS 拦截问题）**：
   - 在 `PracticeView.vue` 点击「模拟演示」「听示范」「开始练习」以及 `InstrumentView.vue` / `PianoKeyboard.vue` 触控事件处理函数的**第一行（任何 `await` 或 `setTimeout` 之前）**，同步调用 `engineRuntime.instrument.unlockSync()`；
   - 绝不能等到 `MockBlePianoDriver` 的定时器回调触发 `noteOn` 时才去创建或 `resume` `AudioContext`。
4. **局域网 HTTP 环境下真采样未就绪时的无缝兜底出声**：
   - 在 `http://172.20.x.x` 等非 HTTPS 局域网中，`window.caches` / `CacheStorage` 为 `undefined`，确保 `smplr` 初始化安全跳过缓存且不报错阻塞；
   - 若外部真实钢琴采样尚未加载完成或网络受阻，`noteOn` / `playDemoNote` 必须 **100% 即时无缝使用复用同一已解锁 `AudioContext` 的本地 `PianoSynthEngine` 发声**，绝不静默丢音；
   - 确认 `PracticeView` 模拟演示与听示范在 `practiceAudioEnabled === true` 时不会被误锁静音，而在 `mode === 'assessment'` 时 `masterGain` 依旧绝对为 `0`。

---

### 2. 手机端「大谱架」改为横屏体验 + 五线谱改为单行左右滑动（`AppShell.vue`、`PracticeView.vue`、`ScoreViewer.vue`）
1. **手机打开「大谱架」自动进入横屏形态（兼容竖屏锁）**：
   - 电脑端或手机本身已横拿（`innerWidth >= innerHeight`）时：正常铺满 `100vw × 100dvh` 横屏大谱架；
   - **手机处于竖屏（含开启了系统竖屏锁，`innerWidth < 768 && innerHeight > innerWidth`）点「展开大谱架」时**：
     - 先静默尝试 `screen.orientation?.lock?.('landscape')`（不支持则静默忽略）；
     - 同时启用 **CSS 90° 强制横屏旋转容器**（宽 `100dvh`、高 `100vw`，居中 `rotate(90deg)` 铺满全屏，并在对应横屏左右两侧正确预留 `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` 避开 iPhone 灵动岛与底部横条）；
     - 点击「收起至手机视图」或离开 `/practice` 路由时，平滑恢复正常竖屏并尝试 `screen.orientation?.unlock?.()`。
2. **横屏大谱架极致单行极简布局（彻底消灭顶部 4 行按钮挤压）**：
   - **顶部唯一单行控制栏（高度 ~44px，禁止折行）**：左侧 `收起` 按钮 + 紧凑曲目下拉胶囊 + 紧凑模式切换（`练习 / 测评`）+ `开始/暂停` + `模拟演示` + 右侧 `⚙ 参数` 抽屉按钮（音色状态、88/37 键切换、A-B 选段、速度、问号引导等全部收入参数抽屉，不占横屏宝贵高度！）；
   - **中间 58%–62% 高度给「单行横向可滑动五线谱」**；
   - **底部 ~30% 高度给清晰舒展的键盘**：手机横屏大谱架默认使用 **37 键智能追踪键盘**（按键宽大好点，不默认挤成 88 键牙签；参数抽屉里保留可选切 88 键）。
3. **单行连续五线谱 + 手指左右滑动 + 自动平滑横向滚谱（`ScoreViewer.vue`）**：
   - 在大谱架模式（以及需要时可选）为 OSMD 配置 **`renderSingleHorizontalStaffline: true`**，把整首曲谱渲染为一条连续、宽大清晰的单行大谱表，彻底告别上下折行与低音谱表底边裁切；
   - 外层容器开启顺滑横向滚动，支持用户**左右拖动/滑动自由浏览整首曲谱**；
   - **90° 旋转容器下的手势方向校准（关键细节！）**：当处于 CSS `rotate(90deg)` 模拟横屏态时，给谱面滚动容器挂载轻量触摸拖拽逻辑，将物理竖屏坐标正确映射为横屏左右滑动的 `scrollLeft` 增量（带惯性阻尼），确保用户横拿手机时**手指往左划谱子往左滚、往右划往右滚，100% 符合自然直觉**；
   - 演奏/演示推进时，自动平滑横向滚谱将光标稳定在视口左起约 32%–38% 的黄金预读区；用户手动滑谱时暂缓自动拉回（约 1.8 秒后或下一次按键推进时平滑恢复跟随）。

---

### 3. 精简「设置与偏好」页 & 将语言切换移入左侧抽屉底部（`ThemeModeSwitch.vue`、`SettingsView.vue`、`SideMenuDrawer.vue`）
1. **移除「明暗呼应」**：
   - 删除 `ThemeModeSwitch.vue`（外观卡片）右上角的「明暗呼应」文字（及英文对应副标），让卡片头部只保留干净的色盘圆角图标 + **外观** 标题，内部保留「主题」当前状态说明与三图标圆形弹簧胶囊。
2. **设置页移除独立「界面语言」卡片**：
   - 在 `SettingsView.vue` 中删除独立的「界面语言 / Language」整张卡片；
   - 同步更新设置页顶部的副标题文案，去掉其中冗余的「中英双语」字样（如改为「个人档案、外观主题与琴上免触控参数」及对应英文）。
3. **语言切换移入左侧抽屉底部极简页脚栏（`SideMenuDrawer.vue`）**：
   - 在 `SideMenuDrawer.vue` 面板最底部固定一条简洁页脚栏（带顶部分隔细线 + 底部安全区留白）：左侧语言地球图标（`Globe`）+ `语言 / Language`，右侧紧凑的 `中文 | EN` 双态弹簧胶囊；
   - 点击即时切换全站语言并弹轻提示 Toast，在浅色/深色主题下清晰协调，不挤占抽屉顶部快捷金刚区与琴房预设空间。

---

### 4. 左侧抽屉跳转升级为「翻页式」丝滑转场（`AppShell.vue`、`SideMenuDrawer.vue`、`stores/ui.ts`、`router/index.ts`）
- **消除切页白闪**：将主页面（`Dashboard` / `Library` / `Practice` / `Instrument` / `Recordings` / `Settings`）改为同步静态导入或应用挂载后静默预加载，彻底消除首次从抽屉跳转时的异步分包空白闪屏；
- **实现「翻页推进（Page Turn）」专属过渡动效**：
  - 在 `uiStore` 中新增过渡模式状态（如 `routeTransitionMode: 'page-turn' | 'tab-fade'`）：
    - 底部 5-Tab 之间常规切换保持利落轻快的微淡入（`~180ms`）；
    - **从左侧抽屉点击按钮跳转到目标新页面时**，标记 `routeTransitionMode = 'page-turn'`，在抽屉平滑收回的同时，`<main>` 内的 `<RouterView>` 使用 `<Transition name="page-turn">` 执行连贯的书页翻页过渡（`~340ms`，物理缓出曲线 `cubic-bezier(0.22, 1, 0.36, 1)`，使用 `position: absolute; inset: 0;` 双页同屏交叠，绝不用 `mode="out-in"` 产生中间白屏！）：
      - **新页面（Enter）**：带着柔和的左侧页缘阴影（`box-shadow: -14px 0 32px rgba(0,0,0,0.16)`）从右侧整页平滑滑入覆盖（`translate3d(100%, 0, 0) -> translate3d(0, 0, 0)`）；
      - **旧页面（Leave）**：向左侧微微退后、微缩并叠加一层柔和压暗蒙层（`translate3d(0,0,0) scale(1) -> translate3d(-18%, 0, 0) scale(0.96)` + `opacity: 0.72`），像真实翻开一页新纸一样流畅自然；
    - 如果抽屉点击的是当前所在同一路由（或仅触发连接弹窗），平滑关闭抽屉，不重复播翻页动画；
  - 完整尊重 `@media (prefers-reduced-motion: reduce)`，减弱动态效果时退化为温和短淡入。

---

## 三、测试与验收标准（全部亲自验证通过后交付）

1. **自动化验证**：
   - 运行 `npx vitest run`，全部单元测试 100% 通过（新增测试覆盖：iOS 音频解锁器对 `interrupted` / `suspended` / `audioSession` 的兼容处理、测评模式静音硬锁不被解锁器绕过、中英双语键同步）；
   - 运行 `npm run build`，TypeScript 检查与生产构建零报错。
2. **浏览器真实视口验收（`390×844` iPhone 竖屏 + `844×390` 横屏 + `1280×800` 电脑）**：
   - **音频链路验证**：核对首次点击/点「模拟演示」同步解锁 `AudioContext` 达到 `running` 且无错误异常；测评模式仍 100% 强制静音；
   - **大谱架横屏 & 左右滑谱验证**：在 `390×844` 竖屏点击「展开大谱架」，确认自动变为单行极简顶栏 + 横屏大谱架 + 单行横向连续可左右滑动的 OSMD 五线谱（无上下折行、无低音谱表裁切）+ 舒适 37 键键盘，点「收起」顺利还原竖屏；
   - **设置页与抽屉验证**：核对设置页「外观」卡片已无「明暗呼应」、独立语言卡片已删除；打开左侧抽屉底部可见紧凑 `中文 | EN` 切换且全站生效；
   - **抽屉翻页动效验证**：从左侧抽屉点击跳转不同页面，核对无中间白闪，新旧页面以平滑「翻页推进」交叠过渡完成，零控制台报错、零水平溢出。

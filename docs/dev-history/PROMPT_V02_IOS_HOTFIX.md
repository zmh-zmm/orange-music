# Orange Music · v0.2.4 全本地真采样音频（6 大乐器免外网）与 iPhone 触控热修任务书

你现在是一名资深 Web Audio 音频工程师兼移动端 Vue 3 专家。请基于工作区目录 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music` 的现有代码，完成一次**一劳永逸的音频架构升级与 iPhone 真机残余 Bug 热修**。

本次核心目标：
1. **彻底摆脱对海外外网（`smpldsnds.github.io` / `gleitz.github.io`）和 `.ogg` 格式的依赖**，将 6 大乐器的合法开源 `.mp3` 真采样直接内置进项目 `public/samples/` 按需加载，让 iPhone（不挂梯子、局域网 HTTP、断网 PWA）全部乐器 0.2 秒秒出真钢琴与真乐器音色；
2. **根治 iPhone 真机左侧抽屉按钮点不动**的触摸事件吞点击 Bug；
3. **修平横屏大谱架中「参数抽屉底部裁切」与「旋转滑谱手势轴向」**两处实测缺陷。

---

## 一、工作边界与硬性约束

1. **工作目录**：`c:\Users\张蒋璋\Desktop\反重力钢琴\orange music`（严禁修改外层任何目录，注意路径含空格）。
2. **严守核心红线**：
   - **测评模式 (无声) 依然必须 100% 强制静音**，绝不因新采样引擎改动而漏声；
   - 保留现有 `mobile-audio-unlock.ts` 的 iOS 同步手势破冰、`interrupted` 恢复与 `audioSession('playback')` 机制（已真机验证有效）；
   - 保持底栏 5 Tab、极简顶栏、左侧抽屉翻页动效、双主题与中英双语零回归。

---

## 二、核心任务 1：一劳永逸 —— 6 大乐器全本地 `.mp3` 真采样引擎（零外网依赖）

### 1. 准备并内置合法开源 `.mp3` 真采样文件到 `public/samples/`
在开发机一次性拉取并验证合法开源 `.mp3` 单音采样，存放至项目 `public/samples/`（总计严格控制在 **3.5–5 MB** 左右，按乐器目录组织，**全部采用 `.mp3` 格式确保 iOS Safari 100% 原生硬件解码**）：
- **`public/samples/grand_piano/`（主力 · Yamaha C5 Salamander Grand Piano，CC-BY 3.0）**：
  - 从合法开源 `.mp3` 镜像（如 `https://tonejs.github.io/audio/salamander/`）精选 **18–22 个跨全音域关键单音 `.mp3`**（例如每小三度/纯四度覆盖 `A0` 至 `C7`：`A0, C1, Ds1, Fs1, A1, C2, Ds2, Fs2, A2, C3, Ds3, Fs3, A3, C4, Ds4, Fs4, A4, C5, Ds5, Fs5, A5, C6, Ds6, Fs6, A6, C7` 中精选 18–21 音），约 1.5–2.2 MB；
- **`public/samples/electric_piano/`、`strings/`、`organ/`、`celesta/`（FluidR3_GM，MIT 协议）**：
  - 从开源 `FluidR3_GM` MP3 音源（如 `gleitz/midi-js-soundfonts` 的 `FluidR3_GM` 对应乐器）各精选 **8–10 个跨八度单音 `.mp3`**（如 `C2, Fs2, C3, Fs3, C4, Fs4, C5, Fs5, C6`），4 套合计约 1.5–2.0 MB；
- **`public/samples/percussion/`（开源免版权真实鼓组）**：
  - 准备 **8–12 个清晰短鼓点 `.mp3`**（底鼓 Kick / 军鼓 Snare / 闭镲 / 开镲 / 拍手 / 桶鼓 / 吊镲等），整套约 100–200 KB；
- **严格校验与署名**：
  - 下载/写入后必须校验每一个 `.mp3` 文件有效（文件非空、非 HTML 404 错误页、为合法 MP3/ID3 或音频帧）；
  - 在 `public/samples/manifest.json` 清晰声明 6 种乐器的本地 `.mp3` 音高映射表；
  - 同步更新根目录 `CREDITS.md`，准确署名 *Salamander Grand Piano*（Alexander Holm, CC-BY 3.0）与 *FluidR3_GM*（Frank Wen, MIT）等全部真实音频素材来源与许可。

### 2. 实现纯 TS 同源本地多点采样播放器（`src/engine/audio/local-sampler.ts` + 改造 `instrument-engine.ts`）
- **彻底告别运行时访问海外 GitHub Pages 和 `.ogg` 解码失败**：
  - 新建纯 TypeScript 的 `LocalMultiSampler`（零外网请求、零黑盒依赖）：
    - 基于同源相对路径 `/samples/<instrument>/<file>.mp3` 按需 `fetch` 并用同一已解锁的 `AudioContext.decodeAudioData()` 解码（兼容 Safari Promise/Callback 两种写法）；
    - 弹奏任意 MIDI 音符时，自动查找最近邻采样点，通过精确十二平均律 `playbackRate = Math.pow(2, (targetMidi - nearestMidi) / 12)` 实时发声；
    - 精准处理力度曲线（Velocity → 增益与轻度低通亮度模拟，轻按温润、重按明亮）、自然释放包络（`noteOff` 平滑淡出无咔嗒爆音）以及延音踏板 `CC64` 保持与释放；
    - 打击乐模式采用直接单次触发（One-Shot）映射到各真实鼓件 `.mp3`；
  - 接入 `InstrumentAudioEngine`：
    - **默认 100% 从同源本地 `/samples/` 加载真采样**（局域网 `http://172.20.x.x` 毫秒级秒出真三角钢琴声，绝不走 `smpldsnds.github.io` 或 `gleitz.github.io`！）；
    - 配合 `vite.config.ts` 中 Workbox 的本地 `/samples/` 运行时 `CacheFirst` 规则，PWA 离线状态下也能永久秒出真音色；
    - 同步优化极短加载间隙用的兜底合成器 `PianoSynthEngine`（去掉刺耳锯齿泛音、柔化高频与起音包络），确保任何瞬间都没有廉价刺耳合成声；
    - 确认 `masterGain` 硬锁依然在所有采样和混响之后，保证测评模式 100% 绝对无声。

---

## 三、核心任务 2：根治 iPhone 真机「左侧抽屉按钮点不动、无法跳转」（`SideMenuDrawer.vue`）

- **问题根因**：[SideMenuDrawer.vue](file:///c:/Users/张蒋璋/Desktop/反重力钢琴/orange%20music/src/components/layout/SideMenuDrawer.vue#L60-L67) 的 `onTouchMove` 缺少最小拖动死区阈值。在真 iPhone 上用大拇指轻点按钮时，只要手指轻微向左偏 `0.5px`，立刻修改 `swipeDragX` 引起 `<aside>` 的 `transform` 动态变动，iOS Safari WebKit 会因此判定为滑动手势而**吞掉随后的 `@click` 事件**。
- **精准修复要求**：
  1. 引入显式状态 `isSwipingDrawer` 和 **最小触发死区阈值 `16px`**（同时要求横向位移明显大于纵向滚动 `Math.abs(dx) > Math.abs(dy) * 1.35`）；
  2. **在向左拖动距离未超过 `16px` 之前，绝对不修改 `swipeDragX`，绝对不改动 `<aside>` 的 `transform` 样式！** 保证所有正常点击 100% 稳健触发 `@click` 导航；
  3. 仅在已进入 `isSwipingDrawer` 态且松手左滑超过 `64px` 时才触发关闭抽屉，否则清零复原；
  4. 为 `.drawer-slide-leave-active` 增加 `pointer-events: none;`，确保抽屉滑出离场的 300ms 内不再拦截背后页面的点击；
  5. 确认抽屉内全部按钮（设置、连蓝牙琴、导入乐谱、演奏档案、大谱架、去调音、M1–M4、最近常练、双轨录音、离线备份、连接诊断、底部中英语言切换）均可丝滑响应且继续保留「翻页推进（Page Turn）」转场。

---

## 四、核心任务 3：修平横屏大谱架的 3 处实测细节（`AppShell.vue`、`BottomSheet.vue`、`ScoreViewer.vue`、`PracticeView.vue`）

1. **修复旋转横屏大谱架中打开「⚙ 参数抽屉」底部被裁切（`BottomSheet.vue`）**：
   - 手机横屏/90° 旋转大谱架下，容器可视高度仅约 `390px`；
   - 优化 `BottomSheet.vue` 在横屏/旋转态下的尺寸与内部滚动：最大宽度可放宽至 `min(540px, 92%)`、最大高度严格基于 `#phone-overlay-host` 的 `max-h-[88%]`（绝不写基于外层竖屏的 `100dvh`），压缩标题栏和内边距，确保「推进方式 / 手部声部 / 示范音 / 节拍器 / 速度 / A-B 选段 / 37·88 键切换 / 谱面缩放」全部可在内部顺畅滑到并点击；
2. **用 `visualViewport` 精准适配 iOS Safari 悬浮地址栏 + 顶栏防重叠兜底（`AppShell.vue` & `PracticeView.vue`）**：
   - 在 `AppShell.vue` 中同时监听 `window.visualViewport?.addEventListener('resize', ...)`，在旋转 90° 大谱架态下优先采用精准可见视口尺寸，减少 iOS 底部悬浮地址栏伸缩带来的偏移；
   - 为 `PracticeView.vue` 大谱架单行顶栏加防溢出/防重叠容错保护，并确认在「⚙ 参数抽屉」中保留清晰的 `37 键智能追踪 / 88 键全键盘` 切换（手机横屏默认 `37 键`，按键宽大舒适）。
3. **校准旋转态下五线谱滑谱手势轴向（`ScoreViewer.vue`）**：
   - 统一 `handleTouchMove` 与 `handlePointerMove`（鼠标）的旋转坐标轴映射：当 `props.isRotated === true`（顺时针旋转 90°）时，两套拖动逻辑均读取 `clientY` 作为沿五线谱的水平滑动增量，确保手指与鼠标沿五线谱视觉左右方向拖动均丝滑跟手、方向自然。

---

## 五、测试与验收标准（全部亲自验证通过后交付）

1. **采样资产完整性核验**：
   - 核查 `public/samples/` 下 6 大乐器 `.mp3` 文件均存在、文件头合法、总大小合理（~3.5–5 MB），且 `src/engine/audio/` 在运行时**不发起任何海外外网域名请求**；
   - 核查 `CREDITS.md` 已准确更新所有本地音频采样的署名与许可。
2. **自动化验证**：
   - 运行 `npx vitest run`，全部单元测试 100% 通过（新增单元测试覆盖：`LocalMultiSampler` 最近邻音高匹配与十二平均律 `playbackRate` 计算、延音与静音硬锁、`SideMenuDrawer` 16px 触摸死区不吞点击）；
   - 运行 `npm run build`，确保 TypeScript 严格检查与生产构建零报错（确认 `dist/samples/` 完整打包输出）。
3. **浏览器真实视口验收（`390×844` 手机竖屏 + 旋转横屏大谱架 + `1280×800` 电脑）**：
   - 打开 Network 面板验证 6 大乐器采样均从本地 `/samples/...` 秒级加载（200 OK），无任何外网失败请求，切换音色发声正常且测评模式严格静音；
   - 实测在 `390×844` 下打开左侧抽屉、模拟带微抖动的触摸点击，确认抽屉内全部按钮 100% 跳转并平滑触发翻页转场；
   - 实测在 `390×844` 下点击「展开大谱架」成功旋转 90° 横屏、37 键舒展清晰、沿五线谱视觉方向左右拖动可流畅滚谱，且点开「⚙ 参数抽屉」所有设置项完整可滚动点击不被裁切。

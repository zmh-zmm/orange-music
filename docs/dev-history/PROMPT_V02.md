# Orange Music · v0.2 真实音源乐器台 & PWA 落地发布任务书

你现在是一名资深 Web Audio 音频工程师兼 Vue 3 移动端前端架构师。请基于工作区目录 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music` 中**已完成手机 App 化重构的 v0.1 代码**，增量开发 **v0.2 真实体验落地版**。

v0.2 核心目标：**“做出来真正让人愿意每天打开弹”**——把电子合成器音色升级为专业棚录级真实三角钢琴采样与音乐厅混响，新增「我的乐器」独立控制台，并补齐 PWA 桌面安装、中英双语切换与开源公网 HTTPS 部署就绪配置。

---

## 一、硬性保留与工程约束

1. **工作目录**：`c:\Users\张蒋璋\Desktop\反重力钢琴\orange music`（所有改动严格限制在此目录内，注意路径空格与命令引号）。
2. **绝不破坏 v0.1 既有核心能力与测试**：
   - 保持 `src/engine/` 零 Vue 依赖架构；
   - 严守「练习模式 vs 测评模式」红线：**测评模式必须 100% 强制无声**（新接入的真实钢琴采样与混响在测评模式下同样必须被硬锁静音，绝不泄露任何示范音或提示音）；
   - 保持居中 `430px` 手机 App 壳 + 练琴页「展开大谱架」双形态，以及暖白象牙（默认）+ 炭黑工作室双主题体系。
3. **品牌与开源合规红线**：
   - 继续沿用配置化暂定名 `Orange Music`（读取自 `src/config/app.ts`），无任何第三方商业品牌元素；
   - 真实音频采样采用明确合法、允许免费及商用署名的开源资产（如 Yamaha C5 *Salamander Grand Piano* CC-BY 3.0），并在 `CREDITS.md` 中完整规范署名。

---

## 二、核心模块 1：真实三角钢琴采样 + 多音色 + 空间混响引擎

### 1. 升级发声引擎（`src/engine/audio/synth.ts` 或拆分 `instrument-engine.ts`）
- **引入 `smplr`（MIT）作为真实采样引擎**：
  - **主音色（Grand Piano）**：使用 `smplr` 的 `SplendidGrandPiano`（基于真实 Yamaha C5 三角钢琴多力度棚录采样 *Salamander Grand Piano*），并启用 `CacheStorage()` 实现浏览器本地缓存——联网首次加载后，二次打开或离线 PWA 直接本地秒读真琴音色；
  - **扩展真实乐器音色（共 6 种）**：通过 `smplr` 的 `Soundfont`（配合 `CacheStorage`）提供：
    1. 三角大钢琴 (`grand_piano` — `SplendidGrandPiano`)
    2. 经典电钢琴 (`electric_piano` — `electric_piano_1`)
    3. 交响暖弦乐 (`strings` — `string_ensemble_1`)
    4. 教堂/爵士管风琴 (`organ` — `drawbar_organ`)
    5. 温暖木琴/钢片琴 (`celesta` — `celesta` / `marimba`)
    6. 标准打击乐/鼓组 (`percussion` — `DrumMachine` 或 GM 鼓组)
  - **零阻塞韧性兜底策略（关键体验保障）**：
    - 采样后台异步懒加载，向外暴露加载状态（`idle | loading | ready | fallback`），UI 仅以极轻微胶囊提示加载进度，**绝不卡死首屏或阻塞弹奏**；
    - 在采样未加载完、或断网且无本地缓存时，自动无缝降级使用现有零依赖 Web Audio 合成器发声；采样就绪后自动切换为真钢琴采样；
    - 同时暴露可配置的采样 `baseUrl`（配置集中在 `src/config/audio.ts`），方便后续将采样文件自托管至自有 CDN。
  - **全站复用真实钢琴采样**：不仅「我的乐器」使用真实钢琴音色，**练琴台练习模式示范音、无琴屏幕试弹、以及演奏档案回放**均默认升级为这套真实大钢琴采样！

### 2. 音乐厅空间混响引擎（`src/engine/audio/reverb.ts`）
- 在 Web Audio 输出总线上挂载 **Dry / Wet 并行混响路由**（`AudioNode -> dryGain -> master` + `AudioNode -> convolver -> wetGain -> master`）：
  - 提供 **5 种声学空间预设**：
    1. `dry` — 干声直出（0% 混响）
    2. `studio` — 温馨琴房（短反射、温暖近场）
    3. `hall` — 专业演播厅（均衡清晰、自然衰减）
    4. `concert` — 音乐厅（宽阔立体声场、2.2s 温暖尾音）
    5. `golden` — 金色大厅（宏大明亮厅堂反射、3.2s 华丽泛音）
  - 使用纯 TypeScript 高质量立体声物理建模冲激响应（立体声早期反射 + 频率阻尼指数衰减尾部）离线生成真实 `AudioBuffer` 喂给 `ConvolverNode`——**零外部大音频体积、100% 离线瞬间切换且切换无爆音**（使用 `linearRampToValueAtTime` 平滑过渡），同时预留 `loadCustomIR(url)` 扩展接口；
  - 支持用户手动微调混响深度（Wet `0%–80%`）。

### 3. 双音色叠加（Layer）、键盘分离点（Split）与自由双轨录音（`src/engine/audio/dual-track-recorder.ts`）
- **双音色叠加（Layer）**：开启后，单次按下琴键同时触发主音色 + 副音色（如「三角大钢琴 + 交响暖弦乐」），支持调节副音色叠加音量比例（`0%–100%`）。
- **键盘分离点（Split）**：开启后，设定分离键（默认 `C4 / MIDI 60`，可在 `C3–C5` 间调节），低于分离点的琴键触发左手音色，大于等于分离点的琴键触发右手主音色。
- **双轨自由录音（Track 1 / Track 2）**：
  - 支持无曲谱即兴录制纯 MIDI 事件流 + 当时音色/混响元数据；
  - 录完音轨 1 后，开启音轨 2 录制时**自动同步回放音轨 1 伴奏**，实现左手伴奏 + 右手旋律的双轨叠录；
  - 支持两轨独立静音/清空、同步合轨回放，以及一键**保存到「我的演奏档案」（IndexedDB）**，在演奏档案中可直接回放！

---

## 三、核心模块 2：全新「我的乐器」板块与导航结构调整

### 1. 底部 5-Tab 调整为方案 A（`AppShell.vue` & `router`）
- 底部 5 个导航 Tab 更新为：
  1. **报告** (`/`)
  2. **曲库** (`/library`)
  3. **练琴** (`/practice`)
  4. **乐器** (`/instrument`)  ← 新增独立主板块
  5. **我的** (`/settings`)
- **演奏档案保留并强化入口**：保留 `/recordings` 独立路由（顶部加返回箭头条，手机壳内无断层），在**「练琴报告」首页**和**「我的」页面**均放置清晰醒目的「我的演奏档案（共 X 份）」卡片入口，一键直达。

### 2. 「我的乐器」页面设计（`src/views/InstrumentView.vue`）
- 严格遵循 `430px` 手机 App 原生质感与暖白浅色 / 炭黑深色双主题：
  1. **顶部音源状态与记忆预设栏**：
     - 显示当前真钢琴采样状态胶囊（如「Yamaha C5 真采样就绪」/「采样缓存中·合成兜底」）与快速连琴入口；
     - **4 组记忆预设按钮（M1 / M2 / M3 / M4）**：点击瞬间切回保存的配置（音色+Layer+Split+混响），点击右上角「存入预设」或长按任意 M1–M4 将当前面板参数保存到本地持久化存储（并预置 4 组默认好听组合：M1 独奏大钢琴、M2 浪漫钢琴+弦乐、M3 复古电钢琴房、M4 宏大金色大厅）。
  2. **音色选择网格**：2×3 精致圆角音色卡片（带图标与高亮选中边框），切换后自动轻轻试弹一个和弦或允许立刻在下方试弹。
  3. **空间混响与音色玩法卡**：
     - 5 档空间混响胶囊横滑选择 + 混响深度滑块；
     - 紧凑的 `ToggleSwitch` 开关行：**双音色叠加（Layer）**（展开副音色选择与混合比滑块）与 **键盘分离（Split）**（展开左手音色与分离点选择）。
  4. **双轨自由录音控制台**：
     - 清晰展示 Track 1 / Track 2 两轨状态条（时长、音符数、静音/重录按钮）与主操作键（录制 / 停止 / 合轨试听 / 存入演奏档案）。
  5. **底部 37 键实时演奏键盘**：
     - 复用 `PianoKeyboard.vue`，接入同一个 `PianoInputBus`（支持真实蓝牙/USB 钢琴、电脑键盘、屏幕手指触控），开启 Split 时在键盘顶栏和键位上直观标出左右手音色分区边界；支持快速 `− / +` 移八度。

---

## 四、核心模块 3：PWA 真机桌面安装 + 中英双语 + 开源部署就绪

### 1. PWA 完整配置（真手机可全屏添加到桌面并离线打开）
- 安装 `vite-plugin-pwa`（或标准 Web App Manifest + Service Worker），生成高质量的 Orange Music 暖橙渐变风格矢量/PNG 应用图标（`192×192`、`512×512`、`apple-touch-icon.png`）；
- 在 `manifest` 中配置 `display: "standalone"`、应用名、短名、浅色象牙背景与橙色 `theme_color`；
- 在 `index.html` 补齐 `viewport-fit=cover`、`apple-mobile-web-app-capable`、`apple-mobile-web-app-status-bar-style`；
- Service Worker 缓存应用核心静态资源（JS/CSS/HTML/图标），搭配 `smplr` 的 `CacheStorage` 实现真机离线可用；
- 在 `vite.config.ts` 中默认配置 `server: { host: true }`，以后直接 `npm run dev` 即可同时输出局域网访问地址。

### 2. 完整中 / 英双语国际化（`src/i18n/`）
- 重构 `src/i18n/` 为完整的响应式双语系统（`zh-CN` 默认 / `en-US`），语言偏好持久化到 `localStorage`；
- 覆盖全部 6 个页面（报告、曲库、练琴、乐器、档案、我的与设置）、底部 Tab、顶栏、设备连接弹窗、练琴参数抽屉、测评五维雷达维度、Toast 提示、错误提示；
- 在「我的与设置」页面与顶部快捷区提供一键 `中文 / EN` 切换，**切语言后包括 ECharts 图表标签在内的全站文案立即无刷新切换，且英文文案在 `430px` 手机壳内不撑破布局**。

### 3. 开源合规与免费公网 HTTPS 部署文件
- 新增根目录 **`LICENSE`**：标准 **GNU AGPL v3.0** 完整许可证文本；
- 新增根目录 **`CREDITS.md`**：逐项清晰署名 *Salamander Grand Piano*（Alexander Holm, CC-BY 3.0）、`smplr`（MIT）、`OpenSheetMusicDisplay`（BSD-3）、`ECharts`（Apache-2.0）、`Vue`（MIT）、`Lucide`（ISC）等开源代码与音频采样；
- 新增 `vercel.json`（处理 SPA 路由与合理缓存头），并更新 **`README.md`**（中英双语结构，新增 v0.2 真实采样/乐器台/混响/PWA 介绍、Cloudflare Pages / Vercel 零成本公网 HTTPS 一键部署步骤，以及说明「为何安卓手机连蓝牙需要 HTTPS」）。

---

## 五、测试与验收标准（全部亲自验证通过后交付）

1. **新增与回归单元测试（`npx vitest run` 100% 通过）**：
   - 保留并跑通全部 v0.1 单元测试；
   - 新增测试覆盖：双音色/键盘分离点路由计算、记忆预设 M1–M4 读写、双轨自由录音时间轴与归档格式、中英双语词典键一致性校验。
2. **构建验证**：
   - 运行 `npm run build`，确保 TypeScript 严格检查、PWA Manifest/SW 生成与生产构建零报错。
3. **浏览器实测验收（电脑 `1280×800` 居中手机壳 + 手机 `390×844`）**：
   - 验证底部 5 Tab 更新为「报告 / 曲库 / 练琴 / 乐器 / 我的」，且从报告页与我的页可顺畅进入「演奏档案」并返回；
   - 验证「我的乐器」页：音色切换、双音色 Layer、键盘分离 Split、5 档混响调节、M1–M4 预设切换、双轨自由录音→回放→存入演奏档案完整跑通，零控制台报错、零水平溢出；
   - 验证练琴页「测评模式 (无声)」依然严格静音且绝不提前提示琴键；
   - 验证一键切换 **中文 ⇄ English** 与 **浅色 ⇄ 深色**，所有页面和 ECharts 图表文字完整切换、无截断或布局错乱；
   - 确认 `LICENSE`、`CREDITS.md`、`manifest.webmanifest`、图标文件与 `README.md` 齐全有效。

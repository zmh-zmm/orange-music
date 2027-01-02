# Orange Music (`v1.3.5`)

> **纯前端零后端智能钢琴练琴与多音色工作室（PWA）**  
> **Pure-Frontend Zero-Backend Smart Piano Practice & Acoustic Studio (PWA)**

Orange Music 将 **零 Vue 依赖的纯 TypeScript 音乐/音频/测评核心引擎（`src/engine/`）** 与 **Vue 3 + Pinia + Tailwind CSS v4 双端自适应界面** 完全解耦：离线自带 **192 kbps** 3 力度层音乐厅三角钢琴（含 6 音区真实制音毡释键声与踏板共鸣）、**HybridReverb2 实测音乐厅立体声 IR 混响**、FluidR3_GM 17 点加密副音色真采样、Web Audio 合成打击乐、30 首名画馆藏完整古典曲目（Lv.1–Lv.5 每级 5–7 首，含 201 小节长难名曲）、6 门两级分级公版教材、五线谱 / 双手简谱 / 60fps Canvas 瀑布流三视图切换、`.mid` / `.mxl` Web Worker 导入、听音练耳及严格静音的五维盲测评分系统。

---

## 核心特性 / Highlights

### 中文概览
1. **全本地 192 kbps 3 力度真采样 + 实测厅堂 IR 混响 & 合成鼓组（`src/engine/audio/`）**
   - 内置由 Salamander Grand Piano V3 无损 FLAC 重制的 **192 kbps 3 力度层（`v3/v9/v15`）三角大钢琴**（仅 `deviceMemory <= 2 GB` 设备自动降级单层，现代手机/平板全量加载 3 力度层）、6 音区真实制音毡释键采样与踏板机械共鸣，外加由 FluidR3_GM.sf2 无损渲染的 17 点 160 kbps 电钢琴、交响暖弦乐、管风琴、钢片琴本地 MP3 采样与 **Web Audio 实时合成打击乐鼓组**；Sampler 驻留池支持 LRU 自动淘汰（上限 2 套）。
   - **实测厅堂立体声 IR 混响 + 低音净透母带链**：4 档真实实测 IR（`studio / hall / concert / golden`，CC-BY-SA-4.0，离线/加载前由算法 IR 无缝兜底），前置 `36 Hz` 超低频高通、`230 Hz` 低中频浑浊清理段、湿声 `280 Hz` 高通、`0.4 ms` 瞬态起音、宽松压限（`-4 dB / 1.8:1`）与 `0.94` 软削波。
2. **三选一谱面引擎与练习辅助（`src/engine/score/`, `PracticeView.vue`）**
   - **五线谱（OSMD SVG `v-show` 保活秒切）/ 双手简谱 / 60fps Canvas 瀑布流** 一键无缝切换，瀑布流与 37 / 88 键琴键 1:1 像素对齐；OSMD 移调同步更新调号。
   - 默认模式即启用 **40 小节滑窗渲染** 与 A-B >32 小节子分页，支持 ±12 半音全链路移调、2 秒未弹柔和脉冲提示、黑键音名标注、隐藏虚拟键盘与 50%–100% 降速。
3. **`.mid` / `.mxl` Web Worker 后台导入与防御性解析**
   - `.mid`（SMF Type 0/1）与 `.mxl` 压缩乐谱包均在原生 Web Worker 后台解压与量化生成双手乐谱；非法 `divisions` 主动报错拦截，跨声部小节自动补齐。
4. **严格静音五维盲测 + 两级重对齐 & 真实数据隔离**
   - **测评硬护栏**：进入盲测模式后底层母带静音门锁（`assessmentHardMute`）强制置于 `masterGain = 0`、启用纯视觉 4 拍倒数、严禁琴键提前提示、盲测期间屏蔽低音快捷键与踏板重来、0 音符拒交空报告，仅评测音准、相对节奏、速度贴合、平稳与完整性（报告弹窗明确说明暂不评价力度与踏板）。
   - **自适应重对齐与 5 维校准**：漏音重奏支持两级安全重对齐（`+1..2` 即刻吸附、`+3..12` 两音确认并回滚试探错音），少音符样本惩罚、速度短板阻尼与短板制星级校准；`isDemo: true` 演示报告严格与真实个人统计（`realReports`）隔离。
5. **单仓库多端自适应 + WCAG AA 无障碍精修 + 离线 PWA & 开源合规**
   - `< 1024px` 保持原生手机 App 形态；`>= 1024px` 展现居中宽幅杂志工作台；非首页路由与大型重库按需懒加载；内置 36 份 `.mxl` 乐谱（30 首名曲 + 6 门教材）、30 张名画封面、Hero 主图及关键排版字重预缓存，静态字体采用英汉分桶策略；内嵌 `/LICENSE.txt`、`/THIRD_PARTY_NOTICES.txt` 与 `/CREDITS.md`。
   - **练琴台谱面优先与多端破壳**：桌面五线谱按容器宽度自适应缩放（短曲垂直居中、1024px 防第二行裁切）、简谱桌面放大与语义令牌化、瀑布流统一深邃暗色舞台底板；手机自然横屏自动进入无边框大谱架，iPad/平板破除 480px 手机壳全幅呈现；首页非「精选」Tab 自动收起 Hero 让唱片墙直达首屏。
   - **键盘与高对比无障碍**：全站可见 `:focus-visible` / `.focus-ring` 焦点环、`SegmentedControl` 支持 `radiogroup/radio` 语义与方向键切换、高对比品牌橙（`#C2410C`）与 AA 文本校准、`SettingsView` 清空数据二次确认弹窗（`alertdialog`）、双语动态曲名解析及耳训 `0` 作答 `--` 真实口径。
6. **单条录音多格式纯前端离线导出（`.mid` / `.wav` / `.webm|.mp4`）与 GitHub Actions CI（`src/engine/export/`）**
   - **零新增依赖**：在 `/recordings` 演奏档案页支持导出标准多轨 MIDI（`.mid`，可直接回导谱面）、`OfflineAudioContext` 离线高保真 16-bit 立体声无损音频（`.wav`，还原真采样、CC64 延音踏板与算法混响）及 1280×720 瀑布流音画同步演出视频（按浏览器真实能力探测并支持随时安全取消）。
   - **自动化质检 CI**：内置 `.github/workflows/ci.yml`，在 Push / PR 自动跑通 `npm ci`、`npm run test`、`npm run build` 及零 `.woff` / 开源合规文件发布门禁。

### English Overview
1. **Local 3-Velocity Grand Samples & Pure-DSP Reverb / Drum Synth (`src/engine/audio/`)**
   - Bundled 3-velocity Concert Grand (`medium` on mobile/low-memory devices), Electric Piano, Warm Strings, Jazz Organ, and Celesta MP3 samples paired with real-time Web Audio synthesized drums, pure TypeScript algorithmic dual-band stereo reverb (`Dry / Studio / Hall / Concert / Golden`), and LRU sampler eviction (`MAX_RESIDENT_SAMPLERS = 2`).
2. **3-Mode Sheet View (`v-show` Preserved) & Windowed Engine (`src/engine/score/`)**
   - Instant view switching across **OSMD SVG Staff**, **Dual-Staff Jianpu**, and **60fps Canvas Waterfall** without tearing down OSMD instances, synced key-signature transposition (`±12`), default 40-measure windowing, and A-B `>32`-bar sub-pagination.
3. **Web Worker `.mid` / `.mxl` Import & Defensive MusicXML Parsing**
   - Both binary MIDI files and compressed `.mxl` archives unpack off the main thread in Vite module Workers, validating `<divisions>` and normalizing cross-part measure lengths.
4. **Hard-Muted 5D Blind Assessment, 2-Level Realignment & Demo Isolation**
   - Engages `assessmentHardMute` (`masterGain = 0`), visual 4-beat count-in, 2-level forward note realignment (`+1..2` / confirmed `+3..12`), sample-confidence & tempo-shortfall calibration, `isDemo` stat isolation (`realReports`), and an explicit Assessment Report notice clarifying dynamics/pedaling are not yet scored.
5. **Responsive Multi-Device Web App, Accessibility, Offline PWA & Compliance**
   - Lazy-loaded secondary routes (`/#/` avoids heavy OSMD/ECharts initial downloads), trimmed self-hosted WOFF2 font subsets (`Newsreader`, `Plus Jakarta Sans`, `Noto Serif SC 700`, `Noto Sans SC 400/600`), offline Workbox precaching, localized Web Bluetooth/USB error mapping, and published `LICENSE.txt` / `THIRD_PARTY_NOTICES.txt` / `CREDITS.md`.
   - **Accessibility & Data Integrity**: Global `:focus-visible` / `.focus-ring` focus rings, WAI-ARIA `radiogroup`/`radio` keyboard navigation on `SegmentedControl`, AA-calibrated accents (`#C2410C`), `alertdialog` confirmation for destructive Settings clear-all, schema-whitelisted backup import, and true `IndexedDbPracticeRepository` + Vue component unit tests.
6. **Zero-Dependency Multi-Format Recording Export (`.mid` / `.wav` / `.webm|.mp4`) & GitHub Actions CI (`src/engine/export/`)**
   - Export any saved take directly from `/recordings` as Standard MIDI (`.mid`, lossless round-trip back into Orange Music), offline-rendered 16-bit stereo lossless `.wav` (preserving samples, CC64 sustain pedal, and stereo hall reverb), or a 1280×720 synced waterfall video (feature-detected with safe `AbortSignal` cancellation).
   - Ships `.github/workflows/ci.yml` enforcing `npm ci`, `npm run test`, `npm run build`, zero legacy `.woff` assets, and bundled open-source compliance files on every push and pull request.

---

## 本地开发、测试与构建 / Local Development & Verification

```bash
# 1. Install dependencies / 安装依赖
npm install

# 2. Start local dev server (LAN accessible via host: true) / 启动开发服务器
npm run dev

# 3. Run unit & integration test suite / 运行全量单元测试
npm run test

# 4. Strict TypeScript check + production PWA build / 类型检查与生产构建
npm run build

# 5. Preview production bundle locally / 本地预览生产构建
npm run preview
```

---

## 0 元公网部署指南（Cloudflare Pages / Vercel）/ Free HTTPS Deployment

> [!IMPORTANT]
> Web Bluetooth（无线蓝牙 MIDI 钢琴）、Web MIDI API 及 PWA 离线安装均要求运行在 **HTTPS 安全上下文**（或 `localhost`）。推荐以下 0 元静态托管方案：

### Cloudflare Pages（推荐，全球 CDN + 零配置静态回退）
1. 将仓库推送至 GitHub / GitLab 并登录 [Cloudflare Pages](https://pages.cloudflare.com/)。
2. 构建配置填写：
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
3. 绑定独立根域名或使用分配的 `*.pages.dev` HTTPS 域名即可直接连真钢琴蓝牙使用。

### Vercel（已内置静态资源防 HTML 污染规则）
仓库已附带 [`vercel.json`](./vercel.json)，自动排除 `/samples/`、`/scores/`、`/covers/`、`/hero/`、`/assets/` 与 `/LICENSE.txt`、`/THIRD_PARTY_NOTICES.txt`、`/CREDITS.md` 等静态文件的 SPA 回退重写，并配置长效缓存头（`sw.js` 与 `manifest.webmanifest` 强制实时校验）。

---

## 目录结构 / Project Structure

```text
orange music/
├── docs/
│   └── dev-history/                  # v0.1 ~ v0.9.1 演进任务书与审评归档
├── public/
│   ├── covers/                       # 公共领域名画唱片封面（CC0）
│   ├── hero/                         # 明/暗双主题首页素描主图（.webp）
│   ├── samples/                      # 三力度真钢 & 四款键盘乐器本地 MP3 采样
│   ├── scores/                       # 30 首名曲与 6 门古典教材 .mxl 乐谱包
│   ├── CREDITS.md                    # 公开可访问的第三方素材与开源致谢页
│   ├── LICENSE.txt                   # 含项目版权声明的 AGPL-3.0 协议全文
│   └── THIRD_PARTY_NOTICES.txt       # 第三方开源软件、音源、曲谱与字体合规清单
├── src/
│   ├── config/                       # app.ts · audio.ts · asset-url.ts
│   ├── data/                         # 曲目/课程目录与首页杂志策展配置
│   ├── engine/                       # 纯 TypeScript 核心引擎（零 Vue 依赖）
│   │   ├── audio/                    # 采样器 LRU 池、纯算法混响、合成鼓组与静音门闸
│   │   ├── ear/                      # 听音练耳出题与判定状态机
│   │   ├── evaluator/                # 两级校准五维盲测评分与薄弱小节聚合
│   │   ├── midi/                     # BLE-MIDI / USB MIDI / 键盘作用域驱动与输入总线
│   │   ├── net/                      # safe-fetch（超时中止与 HTML 污染拦截）
│   │   └── score/                    # MusicXML / .mxl Worker / MIDI Worker、简谱、瀑布流与跟谱机
│   ├── i18n/                         # 中/英双语响应式词典（含硬件连接错误本地化映射）
│   ├── storage/repository.ts         # IndexedDB 事务仓库 + 不可用时内存兜底
│   ├── stores/                       # Pinia 状态管理（realReports 隔离、设备错误映射与状态同步）
│   ├── components/                   # 谱面三视图、37/88 键键盘、杂志首页与抽屉弹窗
│   └── views/                        # 懒加载子路由与曲馆首页
├── tests/                            # Vitest 单测套件（纯引擎 + fake-indexeddb + Vue 组件）
├── .gitignore                        # 忽略构建缓存与临时审校产物
├── CREDITS.md                        # 音频采样（Salamander Grand Piano V3 CC-BY 3.0）、曲谱与画作署名
├── LICENSE                           # GNU Affero General Public License v3.0 (AGPL-3.0)
└── vercel.json                       # Vercel 静态防 HTML 污染重写与 PWA 缓存策略
```

---

## 开源协议与致谢 / License & Attribution

- **源代码协议 / License**：[GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE) · [`/LICENSE.txt`](./public/LICENSE.txt) · Copyright (c) 2026 Orange Music Contributors
- **音频、曲谱与美术致谢 / Credits**：详见 [CREDITS.md](./CREDITS.md) 与 [`/THIRD_PARTY_NOTICES.txt`](./public/THIRD_PARTY_NOTICES.txt)（包含 *Salamander Grand Piano V3* CC-BY 3.0、*FluidR3_GM* MIT、芝加哥艺术博物馆 CC0 馆藏及公共领域 / MIT / GPL-3.0 曲谱来源）。

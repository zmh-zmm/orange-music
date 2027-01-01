# Orange Music `v1.2.2` 任务书：百年古典乐谱手稿风首页做旧 + 开源手写钢笔 Hero 艺术字

> **定位**：基于已通过 `/grill-me` 完整对齐的视觉方案（**方向 ① 百年古典乐谱手稿风 + 字体 D 手写钢笔风**），升级 Orange Music 首页视觉氛围与 Hero 大字艺术表现力，同时保持全站浅色子页温润色温顺滑过渡、暗色黑檀漆轻度复古呼应、零外部 CDN 依赖、零 `.woff` 遗留与全量 CI/单测 100% GREEN。

---

## 0. 必读红线与兼容性约束

1. 先完整阅读 `AGENTS.md`，严格遵守独立开源（AGPL-3.0）、零商业品牌名、零付费墙、零外部运行时 CDN（100% 本地自托管 WOFF2 字体与离线 SVG 纹理）要求。
2. **既有视觉与测试契约保护（严禁误破坏）**：
   - 保留 `.editorial-grid-canvas` 类名（`AppShell.vue` 与 `App.vue` 已有回归测试校验）与 `--brand-focus: #c2410c;` 焦点环令牌；
   - 保留现有展示衬线体 `@fontsource-variable/newsreader` + `@fontsource/noto-serif-sc/700.css`（首页 5-Tab 导航、二级页标题与卡片标题继续使用清晰耐读的 `--font-display`），**仅为 Hero 大字新增专属艺术字体令牌 `--font-hero-art`**；
   - 30 张古典名画封面保留原画色彩，**不添加**复古滤镜；Hero 末尾保留经典复古赤陶圆点 `.`（**不换**朱砂印章方块）；顶栏维持极简干净（**不加**顶部英文编号眉标）。
3. **练琴清晰度与暗色对比度保护**：
   - 练琴台（`/practice`）五线谱、简谱、60fps 瀑布流及其他子页面（`/instrument`、`/archive`、`/settings`、`/recordings`、`/ear-training`）**严禁**叠加会干扰看谱或降低清晰度的纸纹杂点与重茶渍暗角，仅同步温润老棉纸色温与卡片细棕边框；
   - 所有浅色与暗色正文、按钮及小字严格维持 WCAG AA 对比度（`>= 4.5:1`）。
4. **字体裁剪工具零污染**：如使用 `fonttools` (`pyftsubset`) 或 Node 字体子集脚本生成本地 `.woff2`，**严禁**把临时字体构建工具写入 `package.json` 生产依赖，生成完毕后清理临时中间文件。

---

## 1. 模块一：百年古典乐谱手稿风做旧视觉系统（`src/style.css` / `AppShell.vue` / `LibraryView.vue` / `DesktopEditorialHome.vue`）

### 1.1 全局浅色老棉纸色温与卡片令牌顺滑统一（`src/style.css`）
调整 `:root, [data-theme="light"]` 浅色模式令牌，使全站从“单薄浅米白”升级为“温润古典手稿棉纸”色温，同时与首页满血手稿无缝衔接：
- `--bg-shell`: `#EFE5D2`（温润微黄老棉纸底色，替换旧 `#f6f2ea`）
- `--bg-outer-from / via / to`: `#E4D5BA` / `#ECE0CA` / `#DFCFAF`
- `--bg-card`: `#FAF3E6`（柔和暖棉纸卡片，告别刺眼纯白 `#ffffff`，但仍与底纸保持清晰层次）
- `--bg-subtle`: `#E6DAC3`
- `--bg-elevated`: `#DDD0B6`
- `--bg-header`: `rgba(239, 229, 210, 0.92)`
- `--bg-tabbar`: `rgba(250, 243, 230, 0.95)`
- `--border-card`: `rgba(114, 82, 46, 0.16)`（温润复古细棕描边，让卡片边界更有纸张压纹感）
- `--border-strong`: `rgba(114, 82, 46, 0.28)`
- `--shadow-card`: `0 3px 14px -3px rgba(68, 46, 22, 0.08), 0 1px 2px rgba(68, 46, 22, 0.05), inset 0 0 0 1px rgba(114, 82, 46, 0.08)`
- 文字与品牌色（兼顾古典温润与 WCAG AA 对比度）：
  - `--text-main`: `#231912`（深褐古墨黑，对比度 > 13:1）
  - `--text-body`: `#46362A`（温润深褐）
  - `--text-muted`: `#695442`（保证小字在 `#EFE5D2` 与 `#FAF3E6` 上 `>= 5.0:1`）
  - `--brand-primary`: `#B03A16`（复古赤陶朱砂橙，白字对比度 `>= 5.9:1`）
  - `--brand-ink`: `#8C2C0E`
  - `--brand-soft`: `rgba(176, 58, 22, 0.13)`
  - `--brand-focus`: `#c2410c`（保留焦点环兼容契约）
  - `--brand-line`: `#C2410C`
  - `--brand-grad-from`: `#B53D18` / `--brand-grad-to`: `#8B2A0D`
- 同步更新 `index.html` 中浅色 `<meta name="theme-color" content="#EFE5D2" />` 与 `vite.config.ts` manifest 的 `theme_color` / `background_color`（以及 `theme.ts` 动态切换时的浅色 `theme-color`，并核查相关测试断言如 `tests/v106-final-bug-sweep.spec.ts`）。

### 1.2 子页面画布（`.editorial-grid-canvas`）与暗色模式轻度复古呼应
- **浅色 `.editorial-grid-canvas`（用于桌面/平板子页面 & 开屏 Splash）**：
  - 改为温润老棉纸线性渐变（`linear-gradient(155deg, #F3E9D6 0%, #ECE0C8 55%, #E5D6B8 100%)`），保留极淡克制光晕，**去掉生硬现代细方格与干扰看谱的杂纹**，让练琴台、琴房、档案页清爽通透且色温与首页浑然一体。
- **暗色 `[data-theme="dark"]` 轻度复古颗粒呼应**：
  - 维持黑檀钢琴漆底色体系（`#0E1015` / `#0D0F14`）与现有高对比文字不变，在首页手稿容器下叠加一层极微弱的复古胶片颗粒（`mix-blend-mode: overlay; opacity: 0.06`）和极克制暖琥珀暗角，不降低暗室阅读与夜间护眼体验。

### 1.3 首页专属满血做旧画布（`.manuscript-home-canvas`）
新增 `.manuscript-home-canvas` 样式类，挂载于 **桌面/平板首页（`DesktopEditorialHome.vue` 根容器）** 及 **手机端首页（`LibraryView.vue` 非 `isWebStudioLayout` 分支的首页根容器）**，严格做到「只在首页满血呈现，子页干净清爽」：
1. **底纸渐变 + 极淡古典五线谱水平暗纹（替代首页 26px 细方格）**：
   - 使用纯 CSS `repeating-linear-gradient` 绘制优雅的 **5 线一组古典五线谱水平暗纹**（线距 9–10px、5 线成组、组间留宽行距 ~75px，颜色 `rgba(110, 79, 44, 0.065)`，暗色模式下 `rgba(224, 186, 136, 0.045)`），既一眼有古典乐谱手稿味，又绝不抢前景文字焦点。
2. **离线程序化 SVG 棉纸纤维纹理层（`::before`）**：
   - 使用内联 `data:image/svg+xml` 的 `<feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="4" stitchTiles="stitch" />` 平铺纹理，浅色模式 `mix-blend-mode: multiply; opacity: 0.12`，`pointer-events: none`，零外网请求、零位图下载体积。
3. **边缘微茶渍暗角 Vignette 层（`::after`）**：
   - 柔和的四周暖棕茶渍渐晕（`radial-gradient(125% 110% at 50% 45%, transparent 56%, rgba(138, 96, 48, 0.20) 100%)` 叠加两角轻茶晕），`pointer-events: none`，让页面像一本翻开多年的精装古典琴谱；暗色模式下收敛为极轻暗角。
4. **安全层叠规范**：
   - `.manuscript-home-canvas` 使用 `position: relative; isolation: isolate;`；`::before` / `::after` 绝对定位 `inset: 0; pointer-events: none; z-index: 0;`，首页内容位于 `position: relative; z-index: 1;` 之上，确保不阻断滚动、不影响 `sticky`、不覆盖任何悬浮弹层。
   - **移动端手机首页特别注意**：确保 `.manuscript-home-canvas` 在 `LibraryView.vue` 的手机版根容器上铺满全高（`min-h-full`），且不会破坏 `v1.2.0` 刚修好的横向筛选胶囊（`[data-testid="mobile-filter-chips-row"]`）。
   - **桌面/平板首页 Hero 素描钢琴图**：保持 `mix-blend-multiply`（浅色）/ `mix-blend-lighten`（暗色），让铅笔素描线条与五线谱暗纹、老棉纸纤维自然融合。

---

## 2. 模块二：免费开源「手写钢笔风」Hero 艺术字精准子集化（`public/fonts/` & `DesktopEditorialHome.vue`）

### 2.1 开源字体选型与精准子集裁剪（SIL OFL 1.1，全端零差异，总计 `< 40 KB`）
为确保 Windows / macOS / iOS / Android 所有设备呈现 100% 一致的「随性灵动钢笔手写连笔」艺术字，且不拖慢首屏加载：
1. **英文手写钢笔字体（SIL OFL 1.1）**：
   - 选用免费开源钢笔手写体 **`Caveat`（Weight 700 Bold，Pablo Impallari，SIL OFL 1.1）**（从 Google Fonts / `@fontsource/caveat` 官方开源包获取）；
   - 生成精准子集 WOFF2：`public/fonts/hero-handwriting-en.woff2`（仅含拉丁基础字母、数字及标点，或至少覆盖 `Orange plays music.!?&0-9A-Za-z`，体积约 **8–18 KB**）。
2. **中文手写钢笔字体（SIL OFL 1.1）**：
   - 选用免费开源随性钢笔/行书手写体 **`Long Cang`（龙藏体，SIL OFL 1.1）** 或 **`Zhi Mang Xing`（芝麻星手写体，SIL OFL 1.1）**（优先选用笔画舒展、钢笔连笔流畅、在大号展示时重心稳健的那一款）；
   - 精准子集裁剪为单个极轻 WOFF2：`public/fonts/hero-handwriting-zh.woff2`，覆盖 Hero 中文展示字符集（`弹响真钢琴。，·` 及常见中文标点，体积约 **8–22 KB**）。
3. **合规与零 `.woff` 门禁**：
   - 严禁产生任何 `.woff` 文件（仅输出 `.woff2`）；
   - 两份文件总大小严格控制在 **`<= 45 KB`**；
   - 在 `index.html` 中为这两份轻量 Hero WOFF2 注入 `<link rel="preload" as="font" type="font/woff2" crossorigin="anonymous" href="/fonts/..." />`（或在 `vite.config.ts` 纳入 Workbox `globPatterns` 预缓存），确保首次打开首页零字体闪烁（FOUT）。

### 2.2 `@font-face` 与 Hero 艺术排版升级（`src/style.css` & `DesktopEditorialHome.vue`）
1. 在 `src/style.css` 中声明本地 `@font-face`：
   - `font-family: 'OrangeHeroHandEn'; src: url('/fonts/hero-handwriting-en.woff2') format('woff2'); font-weight: 700; font-display: swap;`
   - `font-family: 'OrangeHeroHandZh'; src: url('/fonts/hero-handwriting-zh.woff2') format('woff2'); font-weight: 400 700; font-display: swap;`
   - 在 `@theme` 中新增 `--font-hero-art: 'OrangeHeroHandEn', 'OrangeHeroHandZh', 'Newsreader Variable', 'Noto Serif SC', cursive, serif;` 与工具类 `.font-hero-art`。
2. 在 `src/components/desktop/DesktopEditorialHome.vue` 的 Hero `<h1>`（`[data-testid="editorial-hero-section"]`）应用手写钢笔艺术排版：
   - 将 `<h1>` 切换为 `font-hero-art`，针对手写字体略紧凑的视觉字号特征，适度微调字号与行高（如 `text-[3.9rem] lg:text-[4.75rem] xl:text-[5.35rem] 2xl:text-[5.85rem] leading-[1.08] tracking-[0.02em]`），中英文切换（`Orange / 弹响 / 真钢琴.` vs `Orange / plays / music.`）视觉重心同样饱满舒展；
   - 末尾继续保留经典复古赤陶圆点 `.`（`text-[var(--brand-primary)]`）；
   - **保留手绘暖橙钢笔弧形下划线**：在 `<h1>` 紧下方新增一条优雅克制的 SVG 手绘钢笔弧线（`data-testid="hero-sketch-underline"`，单条 `path` 弧线，笔触色 `var(--brand-line)`、`opacity-80`、`stroke-linecap="round"`，带极轻微的 SVG `stroke-dashoffset` 书写感入场动画并在 `prefers-reduced-motion: reduce` 下静止展示）；
   - 首页 5-Tab 导航继续保持 `font-display`（`Newsreader` + `Noto Serif SC 700`）不变，确保导航清晰耐读、与 Hero 手写艺术字形成「灵动主标题 + 优雅典籍导航」的层次反差。

---

## 3. 模块三：版本号、PWA 缓存、开源署名与自动化测试（`v1.2.2`）

1. **版本与缓存配置**：
   - `package.json` 升级至 **`1.2.2`**；
   - 检查 `vite.config.ts` 的 Workbox `globPatterns` 与 `navigateFallbackDenylist`：确保 `/fonts/*.woff2` 被安全预缓存且不被 SPA fallback 拦截；检查 `vercel.json` 与 `public/_headers` 的静态缓存路径规则，把 `/fonts/` 一并纳入长效不可变静态缓存白名单（避免 `/fonts/*.woff2` 被 SPA 重写污染成 HTML！）。
2. **合规文件同步（通过 CI 门禁）**：
   - 更新根目录 `CREDITS.md`、`public/CREDITS.md`、`public/THIRD_PARTY_NOTICES.txt` 至 **`v1.2.2`**，在字体致谢节清晰补录新增的两款 SIL OFL 1.1 开源手写字体（名称、作者、SIL OFL 1.1 许可及子集化说明）；
   - 校验 `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` 字节级一致。
3. **既有测试核查与新增专项测试 `tests/v122-vintage-manuscript-and-hero-font.spec.ts`**：
   - 若既有测试中有写死旧 `theme-color` (`#F6F2EA`) 的地方，同步对齐新的 `#EFE5D2`；
   - 新增 `tests/v122-vintage-manuscript-and-hero-font.spec.ts`，完整校验：
     1. **本地开源手写字体文件真实校验**：`public/fonts/hero-handwriting-en.woff2` 与 `public/fonts/hero-handwriting-zh.woff2` 均存在、以合法 WOFF2 魔数 `wOF2`（`0x77 0x4F 0x46 0x32`）开头、合计体积 `<= 45 KB`，且 `public/fonts/` 下无任何 `.woff` 文件；
     2. **手稿做旧 CSS 契约校验**：`src/style.css` 定义 `.manuscript-home-canvas`（含五线谱暗纹、离线 SVG `feTurbulence` 纸纹、`radial-gradient` 茶渍暗角、暗色模式轻度颗粒与 `pointer-events: none`）、`@font-face` 与 `--font-hero-art`，且保留 `.editorial-grid-canvas` 与 `--brand-focus: #c2410c;`；
     3. **生效范围隔离校验**：`DesktopEditorialHome.vue` 与手机端 `LibraryView.vue` 挂载 `.manuscript-home-canvas`；`PracticeView.vue`、`InstrumentView.vue` 等子页不挂载 `.manuscript-home-canvas`（保障看谱零杂纹干扰）；
     4. **Hero 艺术字与手绘下划线回归**：挂载 `DesktopEditorialHome.vue`，验证 Hero `<h1>` 使用 `font-hero-art`、保留经典圆点 `.`（无朱砂印章方块）、渲染 `[data-testid="hero-sketch-underline"]`、中英文切换正常、5-Tab 仍使用 `font-display`；
     5. **路由/缓存安全校验**：`vercel.json`（及 `public/_headers` / `vite.config.ts`）正确放行 `/fonts/` 静态资源防 HTML 污染，且 `CREDITS.md` / `THIRD_PARTY_NOTICES.txt` 已署名新增 SIL OFL 1.1 字体与 `v1.2.2`。

---

## 4. 验收与交付标准

执行以下全套验证全部通过后方可交付（注意工作区路径含空格，命令行用引号包裹）：
1. `npm run test` — 全量测试 100% GREEN（零失败、零超时）；
2. `npm run build` — `vue-tsc -b && vite build` 零错误；
3. CI 发布门禁自检：
   - `dist/assets/*.woff` 与 `dist/fonts/*.woff` 数量均为 `0`；
   - `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` SHA-256 一致；
   - `dist/THIRD_PARTY_NOTICES.txt` 包含 `v1.2.2` 与新增手写字体署名；
4. 简要汇报：
   - 选用的开源中英文手写字体具体名称、许可证与裁剪后 `.woff2` 实测大小（KB）；
   - 修改文件列表、测试套件/用例总数与构建输出。

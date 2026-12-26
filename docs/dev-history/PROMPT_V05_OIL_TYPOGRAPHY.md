# 任务书：Orange Music v0.5.5 网页版字体系统重塑（方向 B · 古典音乐厅编辑风 / `oil-ui` 闭环验收）

> **一句话目标**：严格遵循 **`oil-ui` Skill** 的「存量项目 UI 视觉优化」工作流，从字体源头彻底消灭 Windows 回退「微软雅黑」发糊、伪加粗与字阶凌乱的问题，将整站升级为**方向 B「古典音乐厅编辑风」（思源宋体 + Newsreader 展示标题，思源黑体 + Plus Jakarta Sans 正文与控件）**，建立清晰的 6 级排版角色体系，并通过 `oil-ui` 真实截图体检与独立视觉评审闭环验收。

---

## 一、必须遵守的 Skill 流程与项目红线

### 1.1 `oil-ui` 执行协议（本任务强制按此闭环推进）
执行本任务前，请先读取 `oil-ui` Skill 的 `SKILL.md`、`references/light-path.md` 与 `references/visual-language.md`（并按需读 `references/tools.md`、`references/visual-review.md`）：
1. **现状盘点与基线截图**：改动前先启动本地服务，用 `oil-ui` 的 `scripts/shoot.mjs`（`--size desktop`）在 `1440×900` 下对首页（`/`）与关键子页（`/practice`、`/settings`、`/archive`）留存基线截图（临时过程目录放于系统临时目录或在交付前清理干净，**严禁把 `.oil-ui/` 等过程草稿留在项目源码中**）。
2. **方向已锁定，直接从源头实现**：用户已明确拍板 **方向 B（古典衬线展示标题 + 现代多字重无衬线正文/按钮）**，不再做多方向对比页，直接按本任务书从字体依赖、CSS 变量、PWA 缓存与组件排版落盘。
3. **真实截图体检（逐条清零）**：完工后运行 `oil-ui` 的 `scripts/shoot.mjs` 扫描 `1440×900`（亮/暗双主题）与 `390×844`（手机竖屏回归），逐条清零过小字、过紧行高、低对比、横向溢出与截断警告，并亲自看图核验中英文基线、汉字锐度、多行换行与孤字情况。
4. **独立视觉评审（一轮）**：按 `oil-ui` 的「存量已有界面润色评审」派一轮隔离上下文的独立评审者审图，按影响从大到小修复发现的问题并复看截图。

### 1.2 绝对红线（禁止越界）
1. **移动端（`< 1024px`）布局结构 100% 冻结**：新字体全局生效会让手机端同样变得更清晰锐利，但**严禁改动 `< 1024px` 的布局尺寸、底部 4-Tab、横向曲目轨、抽屉翻页与 CSS 90° 横屏大谱架**。
2. **保持既有页面架构与所有历史单测全绿**：保持 Oil® 风格居中 `1120px` 杂志首页结构、子路由 `64px` 顶栏与双栏均衡布局不动；**不得破坏既有单测**（包括 `tests/v053-desktop-scale-polish.spec.ts` 与 `tests/v054-desktop-legibility.spec.ts` 的全部断言）。
3. **100% 免费开源、国内无墙、离线可用**：严禁依赖 `fonts.googleapis.com` 等国内易超时外链 CDN；所有字体通过 `@fontsource` 本地打包（按 `unicode-range` 自动切片按需加载），全部采用 **SIL OFL-1.1** 开源许可，并在 `CREDITS.md` 规范署名。
4. **不动引擎与业务红线**：严禁改动音频采样/混响、测评绝对静音锁（`masterGain = 0`）、MusicXML 跟谱、曲库数据和全年龄段文案。

---

## 二、核心技术方案：方向 B 字体系统（彻底告别微软雅黑）

### 2.1 安装本地免费开源多字重字体包（SIL OFL 1.1）
在 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music` 目录安装以下 4 个开源包（仅 2 套双语字族配对，严格遵守 `oil-ui`「全页最多 2 个字族」原则）：
```powershell
npm install @fontsource-variable/newsreader @fontsource-variable/plus-jakarta-sans @fontsource/noto-serif-sc @fontsource/noto-sans-sc
```

在 `src/main.ts` 顶部按需精确引入**真实字重**（禁止全量导入无用字重，避免构建冗余）：
```ts
// 展示衬线（英文可变字体 + 思源宋体 600/700 两档锐利字重）
import '@fontsource-variable/newsreader';
import '@fontsource/noto-serif-sc/600.css';
import '@fontsource/noto-serif-sc/700.css';

// 正文与交互无衬线（英文可变字体 + 思源黑体 400/500/600/700 四档真字重）
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/noto-sans-sc/400.css';
import '@fontsource/noto-sans-sc/500.css';
import '@fontsource/noto-sans-sc/600.css';
import '@fontsource/noto-sans-sc/700.css';
```

> **为什么这套在 Windows 上能彻底治好“发糊/显土”？**
> 1. 思源黑体具备真实的 `400 / 500 / 600 / 700` 四档独立字形，彻底取代只有 `400/700` 的微软雅黑，按钮用 `500/600` 干净克制不再粗黑糊边；
> 2. 思源宋体 `600/700` 配 `Newsreader` 衬线，赋予 Hero、5 大 Tab 和曲目名真正的「古典音乐厅节目单 / 黑胶唱片厂牌」质感；
> 3. CSS 字族顺序「西文在前、中文在后」，自动实现西文与数字走 `Newsreader` / `Plus Jakarta Sans`、汉字走 `Noto Serif SC` / `Noto Sans SC`，配合字重匹配与 `font-synthesis-weight: none`，彻底消灭 Windows 伪加粗彩边与 Consolas 混排错位！

### 2.2 必须同步优化 PWA Service Worker 字体缓存（`vite.config.ts`）
`@fontsource/noto-sans-sc` 与 `@fontsource/noto-serif-sc` 会按 `unicode-range` 输出数百个极小的 `.woff2` 切片（浏览器渲染时仅按需拉取当前屏幕用到的 ~15–25 片，约 300KB）。
为避免 Workbox 在首次安装时把数百个未使用的生僻字切片一次性预缓存拖慢首屏：
1. 将 `vite.config.ts` 中的 `workbox.globPatterns` 从：
   `['**/*.{js,css,html,ico,png,svg,woff2}']`
   改为：
   `['**/*.{js,css,html,ico,png,svg}']`
2. 在 `workbox.runtimeCaching` 中新增一条本地字体切片按需缓存规则：
   ```ts
   {
     urlPattern: ({ url }) => url.pathname.endsWith('.woff2'),
     handler: 'CacheFirst',
     options: {
       cacheName: 'orange-music-local-fonts-v1',
       expiration: {
         maxEntries: 240,
         maxAgeSeconds: 60 * 60 * 24 * 365,
       },
       cacheableResponse: {
         statuses: [0, 200],
       },
     },
   }
   ```
这样既保证 100% 离线 PWA 可用、0 外部 CDN 墙，又让首屏加载毫秒级秒开。

### 2.3 在 `src/style.css` 从源头建立字体变量与 6 级排版角色
在 `src/style.css` 中通过 Tailwind v4 `@theme` 与 `@layer base` 统一接管全站字体与渲染品质：

```css
@theme {
  --font-display: 'Newsreader Variable', 'Newsreader', 'Noto Serif SC', 'Songti SC', Georgia, serif;
  --font-serif: 'Newsreader Variable', 'Newsreader', 'Noto Serif SC', 'Songti SC', Georgia, serif;
  --font-sans: 'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Noto Sans SC', 'PingFang SC', 'Hiragino Sans GB', system-ui, -apple-system, sans-serif;
  --font-mono: 'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Noto Sans SC', ui-monospace, SFMono-Regular, monospace;
}
```
*(说明：确认 `@fontsource-variable/*` 实际注册的 `font-family` 名称——安装后检查 `node_modules/@fontsource-variable/newsreader/index.css` 和 `plus-jakarta-sans/index.css`，确保 `@theme` 中的家族名称与 CSS 声明 100% 精确一致！)*

同时在 `html, body` 层级开启抗发糊与禁伪加粗策略：
- `font-family: var(--font-sans);`（**移除 `'Microsoft YaHei'` 优先回退**）；
- `font-synthesis-weight: none;`（严禁 Windows 对未加载字重合成锯齿伪粗体，要求代码中全部使用已加载的真实字重 `400 / 500 / 600 / 700`）；
- `text-rendering: optimizeLegibility; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;`
- `font-feature-settings: "kern" 1, "liga" 1;`

并沉淀少量、稳定、可复用的 **6 级排版角色工具类**（在 `src/style.css` 中定义，全站桌面端逐步对齐引用，避免继续散落任意 `.5px` 魔数）：
1. **`.type-hero`（巨型展示）**：`font-family: var(--font-display); font-weight: 700; line-height: 1.14; letter-spacing: -0.02em;`（遵循 `oil-ui` 中文多行标题不粘连原则，彻底告别 `leading-[0.98] tracking-[-0.04em]` 导致的上下压字）；
2. **`.type-editorial-tab`（杂志大 Tab）**：`font-family: var(--font-display); font-weight: 700; line-height: 1.18; letter-spacing: -0.015em;`；
3. **`.type-page-title`（页面主标题 `h1`）**：`font-family: var(--font-display); font-weight: 700; line-height: 1.25; letter-spacing: -0.015em;`；
4. **`.type-card-title`（编辑感卡片/曲目/课程大标题）**：`font-family: var(--font-display); font-weight: 600; line-height: 1.32;`；
5. **`.type-body`（正文与说明）**：`font-family: var(--font-sans); font-weight: 400; line-height: 1.68;`；
6. **`.type-meta`（辅助元数据/编号/等宽数字）**：`font-family: var(--font-sans); font-weight: 500; font-variant-numeric: tabular-nums;`。

---

## 三、分页面精细排版整理清单（仅精修视觉排版与字体角色，不动架构与移动端）

### 3.1 首页杂志中轴 `src/components/desktop/DesktopEditorialHome.vue`
1. **巨型 Hero 区**：
   - 主标题 `Orange® / 弹响 / 真钢琴.` 切为 **`font-display font-bold leading-[1.12] tracking-[-0.02em]`**（桌面 `text-[72px] xl:text-[84px]`），去掉 `font-black`（防止合成假粗体），微调 `Orange®` 英文行与两行中文的垂直呼吸节奏，确保 `g` 的下沉笔画与下一行汉字留出优雅空隙、绝不粘连；
   - **消除副标题孤字折行**：将原先两行带孤字 `ASSESSMENT` 的全大写长串改为一行清晰、不折行孤字的副标题：
     - 中文：`Yamaha C5 三力度真钢 · 五线谱与双手简谱 · 无声盲测`（`font-sans text-[15px] font-medium tracking-[0.04em]`，不强行全大写挤成两行）；
     - 英文：`Yamaha C5 Grand · Staff & Jianpu · Blind Assessment`；
   - 右下角 `练琴台 →` 按钮使用 `font-sans font-semibold`，确保数字/箭头与中文视觉居中对齐。
2. **5 大杂志切换栏（`精选 / 曲馆 / 课程 / 琴房 / 档案`）**：
   - 使用 **`font-display font-bold`**（去掉 `font-black`），在思源宋体 `700` 下自带高级画册杂志感；未选中项提高可读透明度（`opacity-40 hover:opacity-75`），避免浅灰发虚；
   - 右侧大号空心数字 `01–05` 与底栏 `orange` 保持 `font-sans font-bold` 描边，线宽微调至 `1.2px` 更干净利落。
3. **Tab 01「精选」5 张展示大卡**：
   - 卡片 `h3` 主标题切为 **`font-display font-bold leading-[1.3]`**（去掉 `font-extrabold`）；
   - 顶部序标去掉生硬纯英文装饰（中文界面使用 `01 · 声学引擎`、`02 · 双谱视奏`、`03 · 名画馆藏`、`04 · 无声盲测`、`05 · 公版课程`，英文界面保留英文），使用 `font-sans font-semibold tracking-[0.08em]`；
   - 卡片正文统一 `font-sans font-normal leading-[1.72]`，行动链接统一 `font-sans font-semibold`；
   - 主动控制中文断行与不可拆词组（数字与单位如 `201 小节`、`15 首`、`4 组`、`75%` 用 `whitespace-nowrap` 防止行尾拆开）。
4. **Tab 02「曲馆」/ Tab 03「课程」/ Tab 04「琴房」/ Tab 05「档案」/ 底部目录**：
   - **曲馆**：每张唱片卡的**曲名**升级为 `font-display font-semibold`（与名画封套构成真黑胶唱片标签感），作曲家与小节/BPM 走 `font-sans tabular-nums`（彻底淘汰 Consolas 混排歪基线）；
   - **课程**：阶梯组标题（`I–II · 入门与基础课程` 等）与课程标题升级为 `font-display font-bold`，简介与进度走 `font-sans`；
   - **琴房 & 档案**：功能标题走 `font-display font-bold`，所有按钮、音色名、胶囊与统计数据全部走 `font-sans font-medium / font-semibold tabular-nums`；
   - **底部目录**：标题中文界面改为 `工作室快捷目录`（英文 `STUDIO DIRECTORY`），4 条目录主标题用 `font-display font-semibold`，副标题用 `font-sans`。

### 3.2 公共顶栏与 5 个子页面（`lg:` 桌面端克制呼应方向 B）
保持工具页的清爽高效——**只将页面级 `h1` 主标题与艺术曲目/弹窗主标题赋予 `lg:font-display`，所有按钮、表单、标签、列表与数字严格保持干净的多字重 `font-sans`**，绝不在工具控件上滥用衬线影响扫读效率：
1. **`AppShell.vue` 桌面子路由顶栏**：品牌名 `Orange Music®` 用 `font-display font-bold tracking-tight`，中间 4 入口导航与右侧按钮用 `font-sans font-medium`（激活项 `font-semibold`），字重克制不笨重；
2. **`PracticeView.vue` + `ScoreViewer.vue` + `JianpuScoreViewer.vue`**：
   - 全工具栏按钮与谱眉统一使用 `font-sans font-medium / font-semibold tabular-nums`（不再出现沉重粗黑体挤在一起），确保中英文曲名与 `%` / `BPM` 基线齐平；
3. **`SettingsView.vue` / `InstrumentView.vue` / `DashboardView.vue` / `RecordingsView.vue`**：
   - 各页面 `h1` 主标题在桌面端追加 `lg:font-display lg:font-bold lg:tracking-tight`；
   - `DashboardView.vue` 用户名与核心数据大字走 `tabular-nums`，常规卡片标题与设置项标题统一用真实 `font-semibold (600)`、按钮用 `font-medium (500)` / 主操作用 `font-semibold (600)`，彻底告别微软雅黑 400/700 非黑即白的生硬落差；
   - 同步核对 ECharts（`DashboardView.vue` 与 `AssessmentModal.vue`）中的 `textStyle.fontFamily` / `axisName.fontFamily` 显式指向 `'Plus Jakarta Sans Variable', 'Noto Sans SC', sans-serif`，让图表文字与页面字体浑然一体！
4. **`ScoreDetailSheet.vue` & `CourseDetailSheet.vue` & `AssessmentModal.vue` & `DeviceConnectModal.vue`**：
   - `ScoreDetailSheet` 曲目 `h2`、`CourseDetailSheet` 课程 `h2` 升级为 `lg:font-display lg:font-bold`；
   - 罗马难度徽章 `I–V` 与 `ScoreCoverArt.vue` 自动继承新的 `--font-serif`（`Newsreader`），古典质感瞬间拉满；
   - 弹窗内所有正文、要点清单与操作按钮使用清晰的多字重 `font-sans`（400/500/600），彻底告别模糊发虚。

### 3.3 开源版权署名（`CREDITS.md`）
在根目录 `CREDITS.md` 中新增「字体资产致谢（Fonts）」章节，规范列出：
- **Noto Sans SC**（Google / Adobe，SIL Open Font License 1.1）
- **Noto Serif SC**（Google / Adobe，SIL Open Font License 1.1）
- **Plus Jakarta Sans**（Tokotype，SIL Open Font License 1.1）
- **Newsreader**（Production Type，SIL Open Font License 1.1）

---

## 四、自动化守护与 `oil-ui` 双重验收标准

### 4.1 新增回归守护单测 `tests/v055-typography-system.spec.ts`
创建并运行单测验证：
1. `package.json` 包含 `@fontsource-variable/newsreader`、`@fontsource-variable/plus-jakarta-sans`、`@fontsource/noto-serif-sc`、`@fontsource/noto-sans-sc`；
2. `src/main.ts` 引入上述 4 套字体的精确字重 CSS；
3. `src/style.css` 定义 `--font-display`、`--font-sans`、`font-synthesis-weight: none` 及 6 级排版角色类，且主字体栈不再包含 `Microsoft YaHei`；
4. `vite.config.ts` 的 `globPatterns` 不再预缓存 `woff2`，且 `runtimeCaching` 已配置 `.woff2` 的 `CacheFirst` 离线缓存；
5. `CREDITS.md` 已收录 4 套字体的 SIL OFL 1.1 署名；
6. `DesktopEditorialHome.vue` Hero 主标题与 5 大 Tab 使用 `font-display` 且移除 `leading-[0.98]` 与 `font-black`；
7. 既有 `tests/v053-desktop-scale-polish.spec.ts` 与 `tests/v054-desktop-legibility.spec.ts` **100% 保持通过**。

### 4.2 `oil-ui` 真实浏览器体检 + 独立视觉评审 + 构建验收
1. 运行 `npm run test` 与 `npm run build` 全部通过（核查 `dist/` 打包正常、无 TS 报错）；
2. 在真实浏览器中验证 `document.fonts` 实际加载状态：
   - 确认桌面端 `1440×900`（亮/暗双模式）下 `h1`/Hero/5-Tab 的实际渲染字体为 `Newsreader` + `Noto Serif SC`，正文与按钮的实际渲染字体为 `Plus Jakarta Sans` + `Noto Sans SC`，**绝不再回退至 `Microsoft YaHei`**；
3. 按 `oil-ui` 流程执行 `scripts/shoot.mjs` 体检并逐项清零提示，亲自看图核验：
   - Windows 桌面下字体锐利无糊边、无红蓝伪加粗彩边；
   - Hero 三行间距呼吸均匀、副标题单行无孤字；
   - 400 / 500 / 600 / 700 字重层次清晰可辨；
   - 中英文混排与数字基线齐平；
4. 派一轮 `oil-ui` 独立视觉评审，处理高优先级建议后复看截图并确认手机端 `390×844` 零回归；
5. 清理所有临时截图/过程目录（确保项目目录干净、不残留 `.oil-ui/` 等过程产物），输出简洁交付报告（包含方向说明、改了什么、字体加载实测结果、评审结论与处理情况）。

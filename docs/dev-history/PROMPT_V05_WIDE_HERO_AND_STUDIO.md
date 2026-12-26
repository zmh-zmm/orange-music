# 任务书：Orange Music v0.5.6 网页端宽幅比例重构、Hero 黑檀三角钢琴主视觉（方案 A）与琴房双栏等高配平

> **一句话目标**：严格遵循 **`oil-ui` Skill**（重点参照 `references/media.md` 与 `references/light-path.md`），在**保持移动端（`< 1024px`）布局零改动**、**保持 v0.5.5 方向 B 字体系统完整不动**的前提下，一次性解决网页端最后 3 个核心视觉短板：
> 1. **放宽全站桌面内容占比**（从 ~55% 窄栏升级至 **72%–86%** 视口占比，确保在 1440 / 1920 / 2560px 任何桌面屏上**左右留白合计严格 ≤ 1/3**）；
> 2. **彻底重构首页 Hero**：撤掉廉价简笔画 SVG 钢琴，用**免费宿主原生生图（`image-generator` / Nano Banana，零积分）**生成并离线打包明/暗双主题高清黑檀三角钢琴艺术主视觉，改用紧凑 **左 5 栏 + 右 7 栏** 构图彻底消灭中间 500px 空洞与下方孤单横线，修好 `Orange®` 上标错位；
> 3. **重排琴房页（`/instrument`）双栏配重**：让左右两栏底部自然齐平，彻底消除右侧 `Split` 旁、88 键上方的大片网格空洞，并让底部 88 键宽钢琴随大屏舒展铺开。

---

## 一、核心原则与严守红线

1. **移动端（`< 1024px`）绝对冻结**：所有与移动端共用的视图/组件仅调整 `lg:` / `xl:` / `2xl:` 桌面端类，**严禁破坏 `< 1024px` 手机竖屏壳、4-Tab 底栏、横向曲目轨、抽屉翻页和 CSS 90° 横屏大谱架**。
2. **保留方向 B 字体系统与业务红线**：完整保留 v0.5.5 的 `Newsreader` + 思源宋体 / `Plus Jakarta Sans` + 思源黑体与 6 级排版角色；不动 WebAudio 声学引擎、测评模式绝对静音锁（`masterGain = 0`）、MusicXML 跟谱与全年龄段文案。
3. **素材零外链、免费开源、离线可用**：
   - 使用宿主原生免费生图工具（`image-generator`）生成主视觉，**不消耗任何付费 API / Oil 积分**，不引用外链图片 URL；
   - 生成后使用 `oil-ui` 的 `scripts/prep-image.mjs`（或 Node/sharp 等工具）导出为 2× 清晰度的本地轻量 `.webp` 放至 `public/hero/`（单张控制在 120KB–280KB），并在 `vite.config.ts` 中加入 `/hero/` 的 `CacheFirst` 离线缓存规则与 `CREDITS.md` 说明；
   - 交付前清理所有过程临时草稿目录（不得残留 `.oil-ui/` 等过程产物）。

---

## 二、模块 1：全站桌面宽度放宽（左右留白合计严格 ≤ 1/3）

### 2.1 统一桌面内容宽度比例规范
彻底告别把 1920px / 2K 屏锁在 `1060px–1180px`（仅占屏幕 ~55%）的窄栏上限，改用**视口百分比 + 高上限**的响应式容器，确保任何常见桌面屏左右留白合计都在 **14%–30%（严格 ≤ 1/3）**：

| 页面 / 视图 | 旧宽度上限 | 新桌面端容器类（`< 1024px` 原样不动） | 1440px / 1920px / 2560px 实占宽 |
| :--- | :--- | :--- | :--- |
| 首页 `DesktopEditorialHome.vue` | `max-w-[1120px] xl:max-w-[1160px]` | **`w-full lg:w-[88%] xl:w-[82%] 2xl:w-[76%] max-w-[1800px] mx-auto px-6 xl:px-8`** | 1267px (88%) / 1459px (76%) / 1800px (70%) |
| 琴房 `InstrumentView.vue` | `max-w-[1180px]` | **`w-full lg:w-[88%] xl:w-[82%] 2xl:w-[76%] lg:max-w-[1800px] mx-auto px-3.5 lg:px-6 xl:px-8`** | 同上（底部 88 键全宽铺开！） |
| 档案 `DashboardView.vue` | `max-w-[1180px]` | **`w-full lg:w-[88%] xl:w-[82%] 2xl:w-[76%] lg:max-w-[1800px] mx-auto px-3.5 lg:px-6 xl:px-8`** | 同上 |
| 设置 `SettingsView.vue` | `max-w-[1060px]` | **`w-full lg:w-[84%] xl:w-[78%] 2xl:w-[74%] lg:max-w-[1640px] mx-auto px-3.5 lg:px-6 xl:px-8`** | 1210px (84%) / 1420px (74%) / 1640px (64%+) |
| 录音 `RecordingsView.vue` | `max-w-[1060px]` | **`w-full lg:w-[84%] xl:w-[78%] 2xl:w-[74%] lg:max-w-[1640px] mx-auto px-3.5 lg:px-6 xl:px-8`** | 同上 |

### 2.2 加宽后对应网格列数与间距同步舒展（防大屏拉伸发虚）
1. **首页 Tab 02「曲馆」**：唱片网格由 `grid-cols-2 lg:grid-cols-3 gap-6` 升级为 **`grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-6 xl:gap-7`**（1920px+ 宽屏 4 列名画唱片墙，饱满大气）；
2. **首页 Tab 01「精选」5 张展示大卡**：宽屏下左右两栏给足透气比例（文字区 `max-w-[52ch]` 保持最佳单行阅读字数不拉过长，画框演示区同步舒展；卡 03 三张扇形名画适当放大至 `w-[180px] xl:w-[196px]`）；
3. **首页 Tab 03「课程」**：在 `2xl:` 超宽屏可保持舒适 2 列或 `2xl:grid-cols-3`（每组目前 2 门课，保留 **2 列**最对称，卡内文字保持 `max-w-[54ch]` 与宽舒内边距）；
4. **首页左侧阅读进度轨（`00`–`100`）**：保持 `fixed left-4 xl:left-6 top-1/2 -translate-y-1/2 hidden xl:flex`，在 1280px / 1440px / 1920px 实测确认**绝不压住主内容区左缘**；
5. **录音回放页 `RecordingsView.vue`**：在 `2xl:` 宽屏可升级为 `grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 xl:gap-5`，信息更紧凑饱满。

---

## 三、模块 2：首页 Hero 彻底重构 + 定制高清黑檀三角钢琴主视觉（方案 A）

### 3.1 用宿主免费生图制作明/暗双主题高清三角钢琴主视觉（严格遵循 `oil-ui/references/media.md`）
彻底删除 `DesktopEditorialHome.vue` 中手画的简笔画 `<svg viewBox="0 0 220 220">` 三角钢琴！
调用宿主内置 `image-generator`（免费，不耗 Oil 积分）制作 **2 张同机位同构图的明/暗双主题主视觉**，并处理导出到 `public/hero/`：

1. **浅色主题主图 `public/hero/grand-piano-hero-light.webp`**（宽屏横幅 `16:10` 或 `3:2`，最终导出 ~`1400×900` `.webp`）：
   - **主体与体裁**：电影级工业摄影 / 博物馆画册静物质感——一台**半开琴盖的经典黑檀漆面三角大钢琴（Yamaha C5 气质）**，前右 3/4 轻俯拍视角，清晰展现流线型黑亮琴身、温润象牙白与乌木黑琴键、内部暖金黄铜铸铁板与精致琴弦细节；
   - **构图与安全留白**：主体舒展居中略偏右（占画面约 72%），四周保留柔和干净的过渡边缘，底部仅带极克制的柔光接触投影，向四边自然衰减；
   - **背景色融合**：纯正干净的暖象牙纸底色 **`#FAF7F1`**（与网页 `.editorial-grid-canvas` 底色一致），配合轻暖窗光（微带一丝赤陶暖橙反光落在漆面边缘与黄铜弦上），使图片放进浅色纸感网格页面时边缘自然融化，**绝不显硬贴纸白框**；
   - **严格排除项**：禁止任何文字、品牌 Logo、音符漂浮特效、杂乱音乐厅观众背景或边框。
2. **深色主题主图 `public/hero/grand-piano-hero-dark.webp`**（以浅色图作为参考图微调编辑，保持**完全相同的钢琴轮廓、视角与比例**，切换明暗主题时主体不跳动）：
   - **背景与光影**：切换为深邃黑檀暗房底色 **`#0D0F14`**（与深色模式 `.editorial-grid-canvas` 底色一致），用一束柔和的暖琥珀/赤陶色侧逆光勾勒黑亮琴盖曲线、琴键象牙光泽与内部黄铜琴弦，四周柔和没入 `#0D0F14` 暗底；
   - 同样无任何文字、Logo、杂物。
3. **页面无缝融合工艺（不套生硬白框卡片）**：
   - 在 `DesktopEditorialHome.vue` 中按 `themeStore.isDark` 动态绑定 `grand-piano-hero-dark.webp` / `grand-piano-hero-light.webp`（`loading="eager" decoding="async" fetchpriority="high"`）；
   - 通过柔和的 CSS 边缘羽化遮罩（`mask-image: radial-gradient(ellipse 84% 82% at 52% 50%, #000 66%, transparent 100%)`）+ 浅色模式轻微 `mix-blend-multiply`（在实机截图核验琴键象牙白不变灰的前提下启用；若会让白键发暗则只用 `#FAF7F1` 底色 + 径向边缘羽化遮罩，保住象牙白高光！），让钢琴自然立在方格纸画布之上，配合原本克制的轻视差动效（位移收紧至 `±6px`）。
4. **PWA 离线缓存与开源说明**：
   - 在 `vite.config.ts` 的 `workbox.runtimeCaching` 中补充 `/hero/` 路径的 `CacheFirst` 规则（`cacheName: 'orange-music-local-hero-v1'`）；
   - 在 `CREDITS.md` 记录该主视觉为本项目原创 AI 生成视觉素材（无第三方版权照片）。

### 3.2 重构 Hero 排版骨架：消灭中间大空洞与孤单横线
彻底改写 `DesktopEditorialHome.vue` 的 Hero `<section>`：
1. **紧凑 5 : 7 黄金双栏（消灭 500px 中间断层）**：
   - 去掉 `min-h-[470px]` 的虚高硬撑，改为内容驱动的紧凑呼吸高度（`pt-5 pb-8 xl:pt-7 xl:pb-10`），让用户打开 `1440×900` 或 `1920×1080` 首屏时，**Hero 完整呈现的同时，下方「精选 · 曲馆 · 课程 · 琴房 · 档案」5 大 Tab 与首张卡片顶部自然露头**，首屏信息密度饱满不空旷！
   - 网格改为 **`grid-cols-12 items-center gap-8 xl:gap-10`**：
     - **左栏 `col-span-5`**：
       - **修复 `Orange®` 上标飞偏**：把 `®` 从过远的上浮拉回紧贴 `e` 右上角（例如 `inline-flex items-start` + `text-[20px] xl:text-[22px] font-sans font-semibold leading-none mt-2 ml-1 text-[#EA580C]`），彻底解决截图里 `®` 孤零零飘在右上方的错位感；
       - 保留方向 B 经典 3 行宋体/Newsreader 展示字（`Orange® / 弹响 / 真钢琴.`，`text-[68px] xl:text-[78px] 2xl:text-[86px]`，呼吸感行高 `leading-[1.12]`）；
       - 紧跟一行清晰的声学说明副标题（`Yamaha C5 三力度真钢 · 五线谱与双手简谱 · 无声盲测`）；
       - **将行动按钮直接收归左栏标题正下方（`mt-7 flex flex-wrap items-center gap-3.5`）**：
         - 主按钮：**`练琴台 →`**（`btn-brand-glow h-12 px-7 rounded-full text-[15.5px] font-semibold inline-flex items-center gap-2`，跳转 `/practice`）；
         - 次按钮：**`试弹真钢`**（或 **`声学琴房`**，`h-12 px-6 rounded-full text-[15px] font-semibold border`，跳转 `/instrument` 或滚动至下方精选/琴房试弹区），视觉层次主次分明；
     - **右栏 `col-span-7`**：
       - 放置上述全宽舒展的高清黑檀三角钢琴主视觉（`w-full max-w-[740px] ml-auto`），紧挨左栏仅留 `gap-8~10` 的舒服呼吸距离，彻底告别「左边 350px 字、中间 500px 空气、右边一个小涂鸦」的割裂感！
   - **删除原 Hero 底部的整条横线与孤零零靠右的悬浮按钮行**（因为 `练琴台 →` 已经更有力地落在左栏主行动区，下面直接清爽衔接 5 大 Tab 分割线，消除双横线冗余！）。

---

## 四、模块 3：琴房页（`/instrument`）双栏等高配平，彻底消除右侧大片留白

### 4.1 重构 `src/views/InstrumentView.vue` 的桌面端双栏内容分配
将原「左 4 块堆叠 / 右 2 块偏短」的失衡结构，改为**视觉与高度双重对称的 `lg:grid-cols-12`（6 : 6 或 7 : 5）工作台**，并把容器放宽至全屏 76%–88%：
- **左栏（`lg:col-span-6` 或 `lg:col-span-7`，专注「主声源与厅堂空间」）**：
  1. **M1–M4 记忆预设栏**（置于左栏顶部，与音色库形成从“一键预设 → 细调音色”的自然动线）；
  2. **6 大乐器音色库（3 列 × 2 行）**；
  3. **音乐厅空间混响（5 档厅堂 + 湿声滑块）+ 钢琴音色性格（温润/均衡/明亮）**；
- **右栏（`lg:col-span-6` 或 `lg:col-span-5`，专注「高级路由玩法与双轨自由录音」）**：
  1. **将「双音色叠加 (Layer) & 键盘分离点 (Split)」从混响卡中拆分为独立的 `piano-card` 置于右栏上半区**（内含 Layer 与 Split 两个清晰分组，展开后空间充裕不挤压）；
  2. **双轨自由即兴录音台（`#dual-track-section`）置于右栏下半区**；
- **高度平衡结果**：
  - 左栏（M1–M4 + 6 音色 + 空间混响/音色性格）与右栏（Layer/Split + 双轨录音台）高度几乎完全对齐（约 `580–640px`），**底部自然齐平，彻底消灭图四右侧 350px 高的大片空洞**！
  - 移动端（`< 1024px`）自然单列流式排布：`M1–M4 → 6 大音色 → 空间混响与性格 → Layer/Split → 双轨录音台 → 37 键试音琴`，**与原先移动端体验 100% 顺序一致、零回归**！
- **底部 88 键全宽键盘**：随父容器拓宽到 `76%–88%` 屏宽后，88 个琴键更宽大舒展、点按更顺手，上方与双栏保持紧凑协调的 `space-y-4 lg:space-y-5` 节奏。
- **同步微调首页 Tab 04「琴房预览卡」（`DesktopEditorialHome.vue`）**：随首页宽幅放开后，把内部「6 大音色 + 混响 + 性格 + 17 键试音键盘」的间距与按钮排布保持紧凑饱满，不出现多余大空档。

---

## 五、回归测试更新 + `oil-ui` 真实截图体检与独立视觉评审

### 5.1 同步更新旧窄宽断言 & 新增 v0.5.6 守护单测
1. 更新旧测试中已被本次宽幅与双栏配平主动演进的 3 处过时断言（不削弱其他任何核心保护）：
   - `tests/v053-desktop-scale-polish.spec.ts`：将原先锁定 `max-w-[1120px]` 与 `grid-cols-2 lg:grid-cols-3 gap-6` 更新为校验宽幅容器与多列唱片墙（同时继续严防 `max-w-[820px]`、`text-[10px]`、`text-[11px]` 回归）；
   - `tests/v054-desktop-legibility.spec.ts`：将 `SettingsView` / `RecordingsView` 的 `max-w-[1060px]` 更新为新宽幅容器类，将 `InstrumentView` 的 `lg:col-start-8` 更新为新平衡双栏类。
2. 新增 `tests/v056-wide-hero-studio.spec.ts` 验证：
   - `public/hero/grand-piano-hero-light.webp` 与 `public/hero/grand-piano-hero-dark.webp` 真实存在且单文件体积合理（> 10KB 且 < 500KB）；
   - `DesktopEditorialHome.vue` 不再包含旧简笔画 SVG 路径（如 `M36 144 V82`），已引入本地 `/hero/grand-piano-hero-` 主图，Hero 采用 `col-span-5` + `col-span-7` 紧凑双栏并包含 `lg:w-[88%]` / `2xl:w-[76%]`；
   - `InstrumentView.vue` 已放宽至宽幅容器并将 Layer/Split 拆入右栏平衡高度；
   - `vite.config.ts` 已为 `/hero/` 配置 `CacheFirst` 离线缓存；
   - `npm run test` 与 `npm run build` **100% 全绿通过**。

### 5.2 `oil-ui` 真实多视口截图验收与独立视觉评审
1. 在本地服务运行 `oil-ui` 的 `scripts/shoot.mjs` 与真机浏览器核查以下 4 个视口：
   - **桌面 `1920×1080`（亮色 + 深色）**：实测左右留白合计 **≤ 28%（严格 ≤ 1/3）**；检查首页 Hero 黑檀三角钢琴与背景纸感网格是否自然融合无硬边白框、大标题与钢琴之间不再有突兀空洞、`Orange®` 上标位置端正、首屏直接露头 5 大 Tab；检查 `/instrument` 琴房页左右两栏底部是否自然齐平、无大片空白；
   - **桌面 `1440×900`（亮色）**：检查首页、曲馆、琴房、档案、设置无拥挤重叠，左侧阅读进度轨不压字；
   - **手机 `390×844`**：确认首页横向轨、4-Tab 底栏、琴房与大谱架 **100% 零布局回归**。
2. 按 `oil-ui` 流程派一轮独立视觉评审（聚焦 Hero 图像融合度、大屏留白占比与琴房双栏平衡度），按高优建议修完并复看截图；
3. 交付前删除所有临时截图/过程目录（确保仓库干净不残留 `.oil-ui/`）。

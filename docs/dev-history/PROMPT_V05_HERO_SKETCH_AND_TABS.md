# 任务书：Orange Music v0.5.7 首页素描火柴人弹琴主视觉、Hero 居中聚拢与 Tab 动效打磨

> **一句话目标**：严格遵循 **`oil-ui` 与 `oil-motion-effect`（或 `animate`）** 的克制设计原则，在**保持移动端（`< 1024px`）及全站其他子页面 100% 零改动**、**保持整站宽幅比例（左右留白 ≤ 1/3）与方向 B 字体系统不动**的前提下，精准优化桌面首页（`DesktopEditorialHome.vue`）4 处体验：
> 1. 替换写实商品照钢琴为**手绘铅笔素描动画风 + 阴影 + 火柴人弹钢琴**的明/暗双主题主视觉；
> 2. 将 Hero 左侧 Logo 文字块与右侧素描钢琴**向中间抱团靠拢**，彻底消灭两者间大片空白；
> 3. 将 5 个 Tab（`精选 · 曲馆 · 课程 · 琴房 · 档案`）**居中聚拢**，同时将大号空心数字水印 `01`–`05` **继续锁定在最右侧不动**；
> 4. 为 5 个 Tab 切换加上**细腻克制的滑动荧光笔、方向感知轻切内容与原地水印微翻数动效**。

---

## 一、严守红线与修改边界

1. **严格限定改动范围**：本次视觉与交互调整**仅限桌面首页 `src/components/desktop/DesktopEditorialHome.vue`**、其对应主视觉资源 `public/hero/`、对应样式 `src/style.css`、PWA 缓存版本 `vite.config.ts`、`CREDITS.md` 以及守护单测。
2. **绝不触碰移动端与子页面**：严禁修改 `< 1024px` 移动端组件、子路由顶栏、`/practice`、`/instrument`、`/archive`、`/recordings`、`/settings` 以及各弹窗。
3. **保持宽幅比例与字体体系**：保留首页外层宽幅容器 `lg:w-[88%] xl:w-[82%] 2xl:w-[76%] max-w-[1800px]`（让下方精选卡片、4 列曲馆唱片墙、课程、琴房、档案继续保持左右留白 ≤ 1/3），只将 Hero 内部视觉群组与 5 个 Tab 文字向中轴聚拢。
4. **免费本地资产 + 零外链 + 防旧图缓存**：调用免费宿主内置生图（`image-generator`，零费用/零积分），导出轻量 `.webp` 覆盖 `public/hero/grand-piano-hero-light.webp` 与 `public/hero/grand-piano-hero-dark.webp`，并升级缓存标识确保浏览器绝不命中旧写实钢琴缓存。

---

## 二、任务 1：手绘素描动画风「火柴人弹三角钢琴」主视觉（明/暗双主题）

调用宿主免费内置 `image-generator` 生成两张同构图、同角度的艺术主视觉，替换旧写实黑色产品照：

### 2.1 浅色主题主图 `public/hero/grand-piano-hero-light.webp`（约 `1200×780` `.webp`，10KB–350KB）
- **主体与画风**：高完成度的**手绘铅笔/炭笔素描 + 独立动画分镜绘本风格**（干净灵动的线条、手绘笔触粗细变化、细腻铅笔排线明暗阴影 + 柔和的地面投影，体现纸上素描体积感，绝非粗糙儿童简笔画）；
- **核心画面**：一台半开琴盖的古典三角大钢琴（3/4 视角，略朝向左前方与页面左侧标题产生呼吸互动），琴凳上坐着一个**简洁灵动、有张力与演奏情绪的手绘火柴人**——身体微微前倾、双手抬起自然落在琴键上正在弹琴（可有一两处轻盈的动态线条感）；
- **色彩克制呼应**：画面以温润炭黑与石墨灰铅笔素描为主，仅在极小一处点缀品牌暖橙 **`#EA580C`**（例如火柴人轻扬的一条暖橙围巾尾或被弹响处的一抹微暖光晕），与左侧 `Orange®` 的暖橙句点遥相呼应；
- **底色无缝融合**：纯正暖象牙画纸底色 **`#FAF7F1`**，主体四周留出充足干净边距，柔和投影自然淡出到背景色；
- **严格排除项**：禁止任何文字、品牌 Logo、凌乱漂浮大音符、相框/矩形硬边框或杂乱房间背景。

### 2.2 深色主题主图 `public/hero/grand-piano-hero-dark.webp`（同构图参考图重绘）
- 基于浅色版作为参考图进行暗色同机位编辑，保持**完全相同的钢琴位置、火柴人弹琴姿态与构图比例**（切换明暗模式时画面不跳动）；
- 改为深邃黑檀暗纸底色 **`#0D0F14`**，以暖象牙白 / 银灰炭笔素描线条与柔和暗影描绘钢琴与火柴人，保留同一处克制的暖琥珀/赤陶橙 `#FB923C` 微光点缀，四周自然融进 `#0D0F14`。

### 2.3 页面无框融合与防缓存刷新
- 在 `DesktopEditorialHome.vue` 中为图片添加版本参数防浏览器旧图缓存（例如 `'/hero/grand-piano-hero-light.webp?v=2'` 与 `'/hero/grand-piano-hero-dark.webp?v=2'`），配合柔和径向边缘羽化遮罩（`mask-image: radial-gradient(ellipse 84% 82% at 50% 50%, #000 66%, transparent 100%)`），浅色下可按实机看图效果决定是否叠加轻微 `mix-blend-multiply`（务必确保铅笔高光与线条清晰干净、绝不发脏发灰、绝不出现矩形硬边）；
- 在 `vite.config.ts` 中将 `/hero/` 的缓存名由 `orange-music-local-hero-v1` 升级为 **`orange-music-local-hero-v2`**；
- 更新 `CREDITS.md` 中对 `/hero/grand-piano-hero-light.webp` 与 `/hero/grand-piano-hero-dark.webp` 的素材说明（保留文件名路径）。

---

## 三、任务 2：Hero 左侧 Logo 文字块与素描钢琴向中间靠拢聚齐

彻底消除当前 `Orange® / 弹响 / 真钢琴.` 贴最左、钢琴贴最右导致的中间 ~450px 巨大空洞：

1. 将 `DesktopEditorialHome.vue` 中 Hero `<section>` 内部原本铺满全宽的 `grid-cols-12` 改为**居中抱团双栏容器**：
   - 外层居中收束：`max-w-[1080px] xl:max-w-[1160px] mx-auto flex items-center justify-center gap-8 xl:gap-12`（确保不管在 `1440px`、`1920px` 还是 `2560px` 大屏上，左文字块与右素描钢琴始终作为**视觉整体稳稳占据屏幕中央**，两者间距锁死在舒服的 `32px–48px`！）；
   - **左侧品牌文字块**（原红圈区域）：`shrink-0 w-[390px] xl:w-[440px] space-y-5`，包含：
     - `Orange® / 弹响 / 真钢琴.`（保持方向 B 思源宋体 + Newsreader、`®` 紧贴 `e` 右上角）；
     - 副标题 `Yamaha C5 三力度真钢 · 五线谱与双手简谱 · 无声盲测`；
     - 主次双按钮 `练琴台 →` + `声学琴房`；
   - **右侧素描钢琴火柴人主视觉**：`flex-1 min-w-0 max-w-[580px] xl:max-w-[640px]`，与左文字块紧邻平衡（高度大致与左侧三行标题 + 按钮齐平，垂直 `items-center` 居中对齐），继续保留柔和克制的鼠标轻视差（`±5px`）。
2. 控制 Hero 纵向留白（`pt-4 pb-7 xl:pt-6 xl:pb-9`），保证首屏饱满且下方 5 大 Tab 与首张卡片顶部清晰可见。

---

## 四、任务 3：5 个 Tab 居中聚拢，右侧大号水印 `01`–`05` 原地不动

调整 `DesktopEditorialHome.vue` 的 Tab 切换栏区域（`ref="tabsSectionRef"`）：
1. **5 个 Tab 水平居中**：
   - 将 `role="tablist"` 容器改为**水平居中聚拢**：`relative z-10 flex flex-wrap items-baseline justify-center gap-10 xl:gap-12`（与上方居中聚合的 Hero 形成清晰的中心对称轴）；
   - 确保 Tab 文字在大屏与 1024px–1280px 窄桌面屏上都不会与最右侧水印发生碰撞重叠（窄桌面如 `lg:` 未到 `xl:` 时可略微收小水印字号或设 `opacity`，保证文字始终清晰在水印上层 `z-10`）。
2. **空心数字水印 `01`–`05` 坚决留在最右侧**：
   - `<span data-testid="editorial-tab-watermark" ...>` **保持 `absolute -top-9 right-0`** 固定贴在最右边缘，**严禁随 Tab 移往中间**！

---

## 五、任务 4：克制细腻的 Tab 切换动效（3 处物理质感，不花哨不拖沓）

遵循 `oil-motion-effect` 与 `animate` 原则（只动 `transform` / `opacity` 合成属性、快速可打断、时长短促克制、全面尊重 `prefers-reduced-motion`）：

1. **暖橙荧光笔弹性滑块（Sliding Highlighter Bar）**：
   - 取代原来每个 Tab 按钮内用 `v-if` 硬切闪现的暖橙下划线；
   - 在 `role="tablist"` 容器底部放置一条**唯一的动态指示条**（`pointer-events-none absolute bottom-0.5 left-0 h-[7px] rounded-sm bg-[#EA580C]/28 dark:bg-[#FB923C]/35 border-b-2 border-[#EA580C]`）；
   - 通过按钮数组 ref（`tabBtnRefs`）测量当前激活 Tab 的真实 `offsetLeft` 与 `offsetWidth`，使用 `transform: translate3d(${left}px, 0, 0)` + `width: ${width}px` 驱动滑动，过渡曲线采用物理弹性曲线 `280ms cubic-bezier(0.22, 1, 0.36, 1)`；
   - 同步监听 `activeEditorialTab`、`locale`（中英文切换后宽度变化）、`ResizeObserver` 与 `document.fonts?.ready`，确保任意时刻滑块与当前 Tab 像素级严丝合缝、绝不错位；
   - 每个 Tab 按钮点击增加极轻的按压回弹反馈与平滑文字透明度过渡（`transition-[opacity,transform] duration-200`）。

2. **Tab 内容区方向感知微滑淡入（Directional Crossfade）**：
   - 记录上一次激活的 Tab 索引 `prevTabIndex` 与当前索引 `nextTabIndex`，计算切换方向 `tabDirection`（`'forward' | 'backward'`）：
     - 往右切（例如 `精选 → 曲馆`）：新内容从右侧 `translate3d(14px, 0, 0)` 轻滑淡入，旧内容向左侧 `translate3d(-10px, 0, 0)` 轻滑淡出；
     - 往左切（例如 `琴房 → 课程`）：方向自动反转；
   - 使用 Vue `<Transition :name="tabTransitionName" mode="out-in">` 包裹 5 个 Tab 的主体内容区（切入 `210ms cubic-bezier(0.22, 1, 0.36, 1)`，切出 `130ms ease-in`），快速连点可随时打断不卡顿；
   - 确保切换后滚动显示观察器 `observeRollBands()` 正常触发（例如在 `@after-enter` 回调里也调用一次 `observeRollBands()`，避免切回「精选」时卡片卡在未显现态）。

3. **右侧大号空心水印 `01`–`05` 原地轻翻数**：
   - 给右侧 `editorial-tab-watermark` 加上轻量的 `<Transition name="watermark-flip" mode="out-in">`（使用 `:key="activeWatermark"`），原地做极克制的 `translate3d(0, 8px, 0) → 0` + `opacity` 淡入微滚（`200ms`，始终锚定在 `right-0` 不偏移）。

4. **无障碍减动效降级**：
   - 在 `src/style.css` 的 `@media (prefers-reduced-motion: reduce)` 中，确保上述滑块、Tab 内容切换与水印翻数自动降级为即时或纯淡入，零位移刺激。

---

## 六、回归单测与真实浏览器视觉/动效验收

### 6.1 更新与新增单测
1. 更新 `tests/v056-wide-hero-studio.spec.ts` 中已主动演进的 3 处旧断言（不削弱任何核心守护）：
   - 将 Hero `col-span-5` / `col-span-7` 断言更新为校验新居中聚拢布局；
   - 将 `orange-music-local-hero-v1` 更新为 `orange-music-local-hero-v2`。
2. 新增 `tests/v057-hero-sketch-and-tabs.spec.ts` 验证：
   - `public/hero/grand-piano-hero-light.webp` 与 `public/hero/grand-piano-hero-dark.webp` 存在且体积在 `10KB–500KB`；
   - `DesktopEditorialHome.vue` Hero 区域采用居中抱团布局（包含 `justify-center` 与紧凑 `max-w-` 收束）、Tab 栏包含 `justify-center` 且空心水印 `editorial-tab-watermark` 仍锚定 `right-0`；
   - `DesktopEditorialHome.vue` 与 `src/style.css` 已落地滑动荧光笔指示条（`translate3d`）、方向感知 `<Transition` 内容切换与水印翻数过渡，并支持 `prefers-reduced-motion`；
   - 执行 `npm run test` 与 `npm run build` **100% 全绿通过**。

### 6.2 真实浏览器验收（视觉 + 交互手感）
在本地服务用真实浏览器与 `oil-ui` 截图工具检查以下 4 项，确认无瑕疵后清理所有临时截图目录（不残留 `.oil-ui/`）：
1. **桌面 `1920×1080` 与 `1440×900`（亮色 + 深色）**：
   - 核验新生成的素描火柴人弹钢琴主图画风自然、铅笔排线阴影有层次、火柴人弹琴姿态灵动清晰、与浅色 `#FAF7F1` / 深色 `#0D0F14` 网格背景融合无硬边；
   - 核验 Hero 左侧 Logo 文字块与素描钢琴紧密居中抱团，两者之间**彻底告别大片空洞**；
   - 核验 5 个 Tab 水平居中聚拢，且大号空心水印 `01`–`05` **原地留在最右侧**不向中间跑；
2. **连续点击 5 个 Tab + 切换 中/EN 语言**：
   - 核验暖橙荧光笔下划线顺滑弹性滑过每个 Tab 且宽度像素级对齐；
   - 核验往右/往左切换时内容区的方向感知轻滑淡入顺滑不生硬，反复切回「精选」时 5 张大卡正常显示无空白卡死；
   - 核验右侧 `01`–`05` 水印原地微翻数干净利落；
3. **手机 `390×844`**：确认移动端 100% 零布局回归。

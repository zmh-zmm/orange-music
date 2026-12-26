# Orange Music v0.9.2 开发任务书：练琴台谱面优先 + 横屏/平板破壳 + 方案 A 首页提效 + 高频视觉 Bug 清零（设计精修 · 第一棒）

> **定位与背景**：本任务书承接 `v0.9.1` 后的纯前端设计与交互深度审评（经逐条源码与素材复核，已剔除 4 处误判与 3 处违背产品定位的建议），作为「前端设计质感跃升两棒计划」的**第一棒**，集中落地最高 ROI 的三大板块：
> 1. **第一刀**：练琴台「谱面优先」重配平 + 手机自然横屏自动进大谱架 + iPad/平板破除 480px 手机壳；
> 2. **方案 A**：保留桌面首页 Oil® 杂志风辨识度，顶栏补简洁「练琴台」快捷胶囊，且非「精选」Tab 自动收起 Hero 让首屏直达唱片墙/课程/琴房/档案；
> 3. **第二刀**：一眼可见的 7 项高频视觉细节 Bug 彻底清零（品牌标统一与删 `®`、椭圆封面裁满、搜索双 `×`、假 `--font-mono`、暗色谱纸防眩光、去启动抢镜 Toast、卡片标题 2 行与 EN/1024 溢出修复）。
>
> **第二棒（后续单独下发 `v0.9.3`）** 将聚焦动效/弹层/空态仪式感（第三刀）与设计令牌/手机剩余热区收口（第四刀）。

---

## 0. 必须严守的不可破坏红线（绝对不要误改）

1. **严禁推翻用户既有核心设计**：
   - **保留手绘素描火柴人钢琴主视觉**（`public/hero/grand-piano-hero-*.webp`），不要换回写实照片或 3D 渲染图；
   - **保留桌面首页 Oil® 杂志风结构与居中聚拢 Hero**（不要改成传统 4 入口 App 顶栏，按本任务书「方案 A」精准提效）；
   - **保留手机端极简顶栏与抽屉规则**（无手机顶栏小太阳、外观明暗切换只留设置页、抽屉页脚仅保留语言切换）；
   - **保留测评 5 星与五维雷达图**（不在本棒删改测评弹窗结构，弹窗动效与空态留在 `v0.9.3` 第二棒处理）；
   - **不破坏现有 `PianoKeyboard.vue` 已有的三段渐变白键/乌木黑键材质**（仅可微柔白键键缝）。
2. **不破坏 `v0.9.0 / v0.9.1` 全部工程与合规成果**：
   - 保持 `dist/assets/*.woff` 为 `0`、`osmd`/`charts` 不进首页首屏、离线预缓存完备、品牌词表 0 命中、根目录整洁无散落临时文件。
3. **版本同步**：将 `src/config/app.ts`、`package.json`、`CREDITS.md`、`public/CREDITS.md` 版本号统一升至 `0.9.2` / `v0.9.2`。

---

## 1. 模块 A：方案 A — 桌面首页 Oil® 杂志风保留并精准提效

- **涉及文件**：`src/components/desktop/DesktopEditorialHome.vue`、`src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`
- **改造要求**：
  1. **顶栏右侧补简洁「练琴台」快捷胶囊**：
     - 在桌面首页顶部 72px 极简栏右侧控件组（`中 | EN`、主题、设备、设置）左侧，增加一个精致克制的「练琴台」快捷入口按钮（`h-10 px-4 rounded-full`，使用 `--brand-soft` 底色 + `--brand-ink` 文字 + 细箭头/音符图标，不抢 Hero 大橙主按钮风头，但用户在任意 Tab 无需滚回 Hero 即可一键进入 `/practice`）。
  2. **非「精选」Tab 自动收起 Hero，首屏直达核心内容**：
     - 保持默认首页 Tab 为 `featured`（「精选」），且「精选」Tab 下完整展示居中的手绘素描火柴人 Hero；
     - 当用户切换至 `repertoire`（曲馆）/ `courses`（课程）/ `studio`（琴房）/ `archive`（档案）时，Hero 大区块平滑收起（`v-if="activeEditorialTab === 'featured'"`），仅在 5-Tab 杂志切换栏上方保留清爽间距，使「曲馆」唱片墙、「课程」教材列表等核心功能在第一屏（`y < 240px`）即刻完整映入眼帘，彻底告别“切到曲馆还要先看半屏广告 Hero”。
  3. **EN 首页水印间距微调**：
     - 检查 1024px 与 1440px 英文模式下 `Archive` Tab 右端与贴右空心大水印 `01–05` 的间距，给水印增加安全避让（例如 1024–1279px 适度缩小水印字号或右偏 `right-0 opacity-45 xl:opacity-75`），确保绝不贴近文字。

---

## 2. 模块 B：第一刀 — 练琴台「谱面优先」+ 手机自然横屏 + 平板破壳

### B1. 手机自然横屏（844×390）自动进无边框大谱架（修复 P0-2）
- **涉及文件**：`src/stores/ui.ts`、`src/components/layout/AppShell.vue`、`src/views/PracticeView.vue`
- **现状根因**：手机物理横屏（844×390）宽度 ≥ 768px 命中了 `AppShell.vue` 的 `md:max-w-[480px] md:h-[min(880px,calc(100vh-40px))]`，把横屏手机锁进 480×350 盒子，顶栏+工具条+底栏直接将谱面挤成 0px。
- **改造要求**：
  1. 在 `src/stores/ui.ts` 新增响应式状态：
     - `isCompactLandscape = computed(() => viewportWidth.value > viewportHeight.value && viewportHeight.value < 540)`；
     - 保持现有 `isMobilePortrait` 与 `isStandSimulatedLandscape`（竖屏手动点大谱架触发 90° CSS 旋转）完全不受影响。
  2. 在 `AppShell.vue` 与 `PracticeView.vue` 中引入有效大谱架判定：
     - 当 `route.path === '/practice' && uiStore.isCompactLandscape` 时，**自动进入无边框大谱架布局**（`effectiveStandExpanded = uiStore.musicStandExpanded || (route.path === '/practice' && uiStore.isCompactLandscape)`）：
       - 外壳铺满 `w-screen h-[100dvh] rounded-none`，**不执行 90° 旋转**（物理已是横屏）；
       - 自动隐藏全局顶栏与手机底栏；
       - `PracticeView.vue` 直接渲染紧凑单行 44px 顶部大谱架控制栏 + 宽裕横屏单行五线谱/简谱/瀑布流 + 触控宽大的 37 键虚拟钢琴；
       - 若用户把手机转回竖屏，自动恢复常规竖屏布局（不影响手动展开态）。
  3. 非 `/practice` 页面处于 `isCompactLandscape` 时，外壳同样铺满视口宽高（不锁 480×350px 盒子），确保横向浏览各页无裁切。

### B2. iPad / 平板（768–1023px）破除 480px 胖手机壳（修复 P1-13）
- **涉及文件**：`src/components/layout/AppShell.vue`、`src/components/ui/BottomSheet.vue`
- **改造要求**：
  1. 移除 `AppShell.vue` 外壳上把平板锁死在 480px 浮空圆角手机壳里的类（`md:max-w-[480px] md:h-[min(880px,calc(100vh-40px))] md:rounded-[34px]`），改为：
     - `< 768px` 竖屏：铺满 `w-full h-[100dvh] rounded-none`（大屏手机 430–767px 也自然铺满不留诡异边）；
     - `768–1023px`（平板）：`md:w-screen md:max-w-none md:h-[100dvh] md:rounded-none`，移除浮空手机壳阴影 `--shadow-phone`，让 iPad 成为真正的全幅原生平板谱架；
     - 平板下内容区内部自动保持舒适阅读居中与留白（各页面通过 `md:px-6` / 网格 2–3 列自适应铺展，`/practice` 全幅铺满）。
  2. `BottomSheet.vue` 在平板下放宽最大宽度至 `md:max-w-[560px]`。

### B3. 练琴台五线谱自适应缩放 + 短曲垂直居中 + 1024px 防裁切（修复 P0-1、P0-3、P0-4）
- **涉及文件**：`src/components/ScoreViewer.vue`、`src/views/PracticeView.vue`
- **改造要求**：
  1. **桌面端按容器宽高动态缩放（解决 P0-1 & P0-3）**：
     - 升级 `ScoreViewer.vue` 的 `computeEffectiveZoom(containerWidth, containerHeight, singleLine)`：
       - 解除 `>= 820px` 锁死 `1.02` 的硬上限；按桌面可用宽度分段优雅放宽（如 `820–1150px` 为 `0.94–1.02`、`1150–1500px` 为 `1.08–1.18`、`1500–2000px` 为 `1.20–1.28`、`> 2000px` 为 `1.32–1.38`，并乘以用户 `zoom` 因子，钳制在 `[0.55, 1.85]`）。
       - 新增**常规模式防裁切保护**：当非大谱架模式且短曲/单窗渲染完成后，若谱面 SVG 高度略微超过容器可视高度（例如 1024×800 容器高 376px 而谱面 409px，超出 ≤ 22%）导致第二行尾部被裁切，自动触发一次柔和回缩适配（`osmd.Zoom` 按 `availH / svgHeight * 0.94` 微调并重绘，单次最多重绘 1 次），确保 1024×800 下完整两行绝不被腰斩。
  2. **短曲谱面垂直居中（消灭下方大片死白）**：
     - 在 `ScoreViewer.vue` 的滚动容器内，用 `min-h-full flex flex-col justify-center`（当 SVG 高度小于容器高度时自动垂直居中，超过容器高度时自然顶部起滚，不破坏纵向滚动与光标自动滚屏定位）。
  3. **桌面工具栏主次层级收敛**：
     - `PracticeView.vue` 桌面控制台：`70% / 85% / 100%` 速度胶囊的选中态从实心品牌橙改为 `--brand-soft` 淡底 + `--brand-ink` 深橙字（实心强橙只留给唯一的「开始练习」主行动按钮）；
     - 「模拟演示」按钮视觉权重明显弱化为次级描边/轻胶囊，不与「开始练习」争抢视觉焦点；
     - 音色胶囊适当精简文字，避免在 1440px 下截断出 `…`。
  4. **手机竖屏练琴台谱面高度释放（修复 P0-4）**：
     - 手机竖屏（`< 1024px` 非大谱架）将 `ScoreViewer.vue` / `JianpuScoreViewer.vue` / `WaterfallScoreViewer.vue` 顶部谱眉栏压回**清爽单行（`flex-nowrap`，高 ~42px）**：左侧紧凑显示 `第1/8小节`（竖屏隐藏冗余拍号与 0/0 计数徽章，仅在有命中/错音时紧凑呈现），右侧放单行 `五线谱 | 简谱 | 瀑布流` 切换胶囊（保持 ≥ 34px 高与 12px 字号，零折行）；
     - 手机竖屏下将键盘卡上方 44px 高的静态色点图例行（`右手 / 左手 / 命中 / 错音`）收起至 `?` 帮助说明中（仅保留精简的「隐藏键盘」切换或合并至工具区），立刻多释放 **~75–85px 竖向谱面可视高度**（256px → 340+px）。

### B4. 简谱大屏字号放大 + 瀑布流深邃暗色演出画布（修复 §8.4、§8.5、P2-8、P2-9）
- **涉及文件**：`src/components/JianpuScoreViewer.vue`、`src/components/WaterfallScoreViewer.vue`
- **改造要求**：
  1. **简谱桌面字号与令牌化**：
     - 桌面端（`lg:`）将简谱基础数字字号从 ~14px 放大至 `20px`（`xl:22px`、`2xl:24px`），并按比例放宽拍位列间距与上下行高，短曲同样在谱纸中垂直居中；
     - 将 `R / L` 轨标硬编码色 `#FFEDD5 / #C2410C / #DBEAFE / #1D4ED8` 替换为 `var(--color-rh-bg) / var(--color-rh) / var(--color-lh-bg) / var(--color-lh)` 语义令牌，小节号字号从 `text-[9px]` 抬至 `text-[11px]`。
  2. **瀑布流统一深邃暗色演出画布 + 增强时间网格**：
     - 无论浅色还是深色主题，`WaterfallScoreViewer.vue` 的 Canvas 背景底板统一采用深邃暗色演出底板 `#13161F`（黑键泳道 `rgba(255,255,255,0.035)`），将水平小节线对比度提升至 `rgba(255,255,255,0.14)`、拍线提升至 `rgba(255,255,255,0.055)`、八度线 `rgba(255,255,255,0.09)`、`M1/M2` 标号与 `C2/C3/C4` 标号使用清晰冷暖白灰；
     - 右手音符条采用明快暖琥珀 `#F59E0B`（渐变到 `#EA580C`）、左手采用清晰天青 `#38BDF8`（渐变到 `#0284C7`），命中线增加柔和双侧光晕，彻底摆脱浅色象牙底发灰吃对比的问题。

---

## 3. 模块 C：第二刀 — 7 项高频视觉细节 Bug 清零

### C1. 品牌标记全端统一 + 移除 `®`（修复 P2-1）
- **涉及文件**：`src/components/layout/AppShell.vue`、`src/components/layout/SideMenuDrawer.vue`、`src/components/desktop/DesktopEditorialHome.vue`
- **改造要求**：
  1. **删除手机顶栏与抽屉头部的 “OM” 橙色渐变圆角方块**，全端（桌面首页、桌面子页、手机顶栏、手机抽屉）统一使用桌面的**橙色空心圆环 + 实心内圆点**品牌标（可抽一个极简 `<BrandMark />` 组件或复用同一 SVG/结构）。
  2. 手机顶栏删除冗余的 `APP_CONFIG.subtitle`（「Piano Studio」）副标，只留精致品牌标 + `Orange Music`，让手机顶栏更通透高级。
  3. **全站移除 `®` 上标**（桌面首页顶栏、桌面子页顶栏、Hero 标题 `Orange®` 改为干净的 `Orange` 并保留句末赤陶橙句点 `.`、页脚版权行去除 `®`）。

### C2. 修复 `builtin-minuet.webp` 椭圆白底四角露灰（修复 P1-10）
- **涉及文件**：`public/covers/builtin-minuet.webp`
- **改造要求**：
  - 使用本地脚本（如 Node sharp / canvas / Python Pillow，**不留临时脚本在仓库中**）对 `public/covers/builtin-minuet.webp` 做一次等比中心裁剪（放大裁掉外围约 15% 的椭圆白边，保留完整人物主体构图），重新输出为满铺无白边的 `512×512` WebP 覆盖保存，使全部 15 张黑胶名画封面 100% 满铺无异物灰角。

### C3. 隐藏搜索框原生取消键 + 修正假 `--font-mono`（修复 P1-8、P1-1）
- **涉及文件**：`src/style.css`
- **改造要求**：
  1. 解决搜索框双清除键：在 `src/style.css` 添加：
     ```css
     input[type="search"]::-webkit-search-decoration,
     input[type="search"]::-webkit-search-cancel-button,
     input[type="search"]::-webkit-search-results-button,
     input[type="search"]::-webkit-search-results-decoration {
       -webkit-appearance: none;
       appearance: none;
       display: none;
     }
     ```
  2. 修正假等宽令牌：`src/style.css` 第 8 行 `--font-mono` 删除打头的 `'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Noto Sans SC',`，改为真正的等宽栈：
     ```css
     --font-mono: ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, monospace;
     ```

### C4. 暗色谱纸防夜间眩光（修复 P1-4）
- **涉及文件**：`src/style.css`、`src/components/ScoreViewer.vue`、`src/components/JianpuScoreViewer.vue`
- **改造要求**：
  - `[data-theme="dark"]` 下将谱纸令牌柔化：
    - `--paper-bg: #d8d1c2;`（由 15.7:1 柔和降至 ~9.5:1，关灯练琴绝不刺眼，同时黑墨 `#141210` 对比度仍高达 ~12:1 极其锐利）
    - `--paper-header: #ccc4b3;`
    - `--paper-border: #b8ae9a;`
  - 暗色模式下给谱纸主容器叠加极柔和内边缘暗角 `box-shadow: inset 0 0 48px rgba(0, 0, 0, 0.09)`。

### C5. 取消启动抢镜离线 Toast + 升级 Toast 体验（修复 P2-14）
- **涉及文件**：`src/main.ts`、`src/components/ui/AppToast.vue`、`src/views/SettingsView.vue`、`src/stores/ui.ts`
- **改造要求**：
  1. `src/main.ts` 的 `onOfflineReady()` 不再一进首页就调用 `ui.showToast(...)` 挡住首页卡片；改为把 `uiStore.setOfflineReady(true)` 记入状态，在 `SettingsView.vue`「本地离线备份 / 引擎状态」区以安静常驻徽章显示「离线缓存已就绪 ✓」；保留 `onNeedRefresh()` 的轻量更新提示。
  2. `AppToast.vue`：
     - 去掉 `<span class="truncate">`，改为 `line-clamp-2 max-w-[min(92vw,420px)] text-[13px] leading-snug`；
     - 补充 `role="status" aria-live="polite"`；
     - 非大谱架手机端 `bottom` 由 `74px` 抬高至 `92px`（远离底栏胶囊），桌面端设为 `32px`。

### C6. 曲库标题 2 行完整展示 + 溢出细节清零（修复 P1-7、P1-9、P2-12、C-10）
- **涉及文件**：`src/components/desktop/DesktopEditorialHome.vue`、`src/views/LibraryView.vue`、`src/views/SettingsView.vue`、`src/views/RecordingsView.vue`
- **改造要求**：
  1. **曲库卡片标题不截断（P1-7）**：桌面「曲馆」与手机曲库列表的曲目标题从单行 `truncate` 改为 `line-clamp-2 leading-[1.35]`，确保 1024px 下经典长曲名完整可读；作曲家单独一行优雅截断。
  2. **EN 设置页「Custom 20 m」溢出 10px（P1-9）**：`SettingsView.vue` 每日目标时长区域，将「自定义」输入框拆至独立紧凑行（`自定义目标 [ 20 ] 分钟`）或给预设 4 格 `grid-cols-4` + 下方独立自定义行，彻底根治英文 `Custom 20 m` 溢出芯片右边框的问题。
  3. **1024px 封面徽章溢出 6px（P2-12）**：检查 `ScoreCoverArt.vue` 与卡片内左上角/右下角胶囊，增加 `max-w-[calc(100%-16px)] min-w-0` 与紧凑间距，1024px 双语零溢出。
  4. **手机录音页筛选 Tab 截断（C-10）**：检查 `RecordingsView.vue` 的 `filterOptions` 标签，确保中文「高分 4★+」/ 英文在 390px 下用简短清晰的 `高分` + badge 数字渲染，绝不出现「高分 4…」。

---

## 4. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **构建与单测全绿**：
   - `npm run build` 零错误通过，核对 `dist/assets/*.woff` 仍为 `0`、`dist/` 仍含合规文件、根目录保持整洁；
   - `npm run test` 全绿（如旧测试中有断言 `®` 或旧 `OM` / `Piano Studio` 或旧 `onOfflineReady` toast，同步更新测试断言并新增 `tests/v092-practice-responsive-detail.spec.ts` 覆盖横屏大谱架判定、暗色谱纸、假 mono 修复、搜索取消键隐藏、椭圆封面满铺检查与方案 A 行为）。
2. **多视口真实浏览器实测（`npm run preview`）**：
   - **844×390（手机自然横屏 `/practice`）**：确认无需点击大谱架即自动进入无边框横屏练琴界面，谱面清晰可见、零横向溢出；
   - **768×1024（iPad 竖屏 `/practice` 与 `/`）**：确认已破除 480px 浮空手机壳，全幅布局舒展；
   - **1024×800 & 1440×900 & 1920×1080（桌面 `/practice`）**：确认 1024px 下五线谱第二行完整无裁切、1920px 谱面自适应放大且短曲垂直居中、简谱数字清晰放大、瀑布流呈深邃暗色网格画布；
   - **桌面 `/`（亮/暗 × 中/EN）**：确认首页顶栏有「练琴台」入口、切到「曲馆」时 Hero 收起首屏直出唱片墙、1024px 曲目标题 2 行完整展示且封面零溢出、`builtin-minuet.webp` 无四角灰白边、首次加载无抢镜离线 Toast；
   - **手机 390×844（`/practice`、`/`、`/settings`、`/recordings`）**：确认顶栏已换圆环+圆点统一标且无 `®` 与 `OM` 方块、搜索框仅 1 个清除键、EN `/settings` 无溢出、`/recordings` 筛选 Tab 不截断、手机竖屏练琴台谱面可视高度显著提升。

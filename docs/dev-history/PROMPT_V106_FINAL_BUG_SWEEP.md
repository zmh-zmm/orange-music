# Orange Music v1.0.6 收官扫尾任务书：6 项漏网真小 Bug 精准清零（发公网前最终封版）

> **定位与背景**：本任务书为 `Orange Music` 上线公网前的**最后一次轻量精准扫尾**，只修第二次盲评通过源码静态放大镜揪出的 **6 项确定无疑的小 Bug**（零架构大改、零范围膨胀），修完即可直接封版推送 GitHub 并 0 元部署公网 HTTPS。

---

## 0. 必须严守的不可破坏红线

1. **严禁改动用户的既有设计拍板**：
   - **保持手机极简顶栏与抽屉规则**（不加手机顶栏/抽屉小太阳，外观明暗统一留在 `/settings`）；
   - **保持桌面首页 5-Tab 杂志风架构、手绘素描 Hero、双关节奔跑火柴人彩蛋与 `<BrandMark />` 同心圆标**（不重构整站 IA，仅修子页点「曲馆」跳转参数与手机底栏误高亮）；
   - **保持声光节拍器默认关闭、谱眉保留 `命中 / 错音` 计数徽章、30 首曲库 + 6 门教材、录音三格式导出、CI 门禁、`dist/assets/*.woff = 0` 与根目录整洁**。
2. **版本同步**：将 `package.json`（`1.0.6`）、`src/config/app.ts`（`v1.0.6`）、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md` 同步升至 `v1.0.6`。

---

## 1. 模块 1：简谱对比度达标 + 4 处残留暗色漏色清零

- **涉及文件**：`src/components/JianpuScoreViewer.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/views/InstrumentView.vue`、`src/components/WaterfallScoreViewer.vue`
- **改造要求**：
  1. **简谱休止符与小节号对比度达标**：
     - `JianpuScoreViewer.vue`（约 769、842 行）：休止符 `0` 从 `text-stone-400`（暗色谱纸 `#D8D1C2` 上仅 1.66:1）提升至 **`text-stone-700`**（`#44403C`，对比度 ~6.7:1）；
     - 小节号（约 732 行）从 `text-stone-500` 提升至 **`text-stone-700`**。
  2. **清扫 4 处残留暗色漏色 & 非选中语言对比度**：
     - `DesktopEditorialHome.vue`：
       - 精选卡 02 迷你谱面内框（约 1121、1162 行）：硬编码 `bg-white/85` 改用 `bg-[var(--paper-bg)]`（与护眼谱纸统一）；
       - 精选卡 04 盲测徽章（约 1302 行）：硬编码 `#FEF3C7 / #92400E` 改为明暗自适应类 `bg-[#FEF3C7] text-[#92400E] dark:bg-amber-500/20 dark:text-amber-300`；
       - 顶栏非选中语言按钮（约 720 行）：移除 `opacity-70`（导致跌破 4.5:1），直接使用 `text-[var(--text-muted)] hover:text-[var(--text-main)]`；
     - `InstrumentView.vue`（约 600 行）：Split 左手音色选中态硬编码 `#E0F2FE / #075985` 改为使用语义变量 `var(--color-lh-bg)` / `var(--color-lh)`；
     - `WaterfallScoreViewer.vue`（约 687–786 行）：深色舞台顶栏 `#171B26` 内的循环/移调/命中/错音/越界徽章，从浅色实底胶囊改为深色舞台通透半透语义样式（`bg-orange-500/20 text-orange-200`、`bg-emerald-500/20 text-emerald-300`、`bg-rose-500/20 text-rose-300`）。

---

## 2. 模块 2：两处导航错位精准修复（不改首页结构）

- **涉及文件**：`src/components/layout/AppShell.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/router/routes.ts`
- **改造要求**：
  1. **桌面子页点顶栏「曲馆」直达曲馆 Tab**：
     - `AppShell.vue` 桌面子路由顶栏点击「曲馆」时导航至 `{ path: '/', query: { tab: 'repertoire' } }`（点击左上角 Logo 仍回 `{ path: '/' }` 默认精选）；
     - `DesktopEditorialHome.vue` 读取并监听 `route.query.tab`（合法值为 `'featured' | 'repertoire' | 'courses' | 'studio' | 'archive'`），当存在合法 `tab` query 时自动切换 `activeEditorialTab` 至对应 Tab，彻底解决从 `/practice` 点「曲馆」落回精选推广页的问题。
  2. **修复手机底栏在 `/ear-training`（及 `/settings`）误高亮「曲馆」**：
     - `AppShell.vue` 手机底栏 `activeTabIndex`：当当前路径属于 `/ear-training` 或 `/settings` 等非 4-Tab 主路由时返回 `-1`，并在 `activeTabIndex < 0` 时隐藏底栏滑动发光胶囊与文字激活态（与桌面子页逻辑完全一致）。

---

## 3. 模块 3：瀑布流体验与五线谱/简谱彻底齐平

- **涉及文件**：`src/components/WaterfallScoreViewer.vue`
- **改造要求**：
  1. **瀑布流加载层复用 `StaffRunnerLoader`**：将 `v-if="loading"` 处的纯白字占位替换为 `<StaffRunnerLoader size="sm" :label="msg.practice.scoreLoadingLabel" />`，通过容器覆写暗色变量（`--runner-ink: #f4f4f5; --runner-staff: rgba(244,244,245,0.24); --runner-accent: #fb923c; --runner-track: rgba(255,255,255,0.14);`）无缝融入 `#13161F` 深色演出底板；
  2. **底部小节滑条改实时 `@input` + 统一 `.studio-slider`**：将第 833 行原生 `accent-[#C2410C]` + `@change` 改为与五线谱/简谱完全一致的 `.studio-slider` + `@input="emit('seek-measure', Number(($event.target as HTMLInputElement).value))"`，拖动滑条时瀑布流画面实时丝滑跟随，零松手卡顿。

---

## 4. 模块 4：手机隐藏键盘防压键 + 横屏/1024px 谱高释放

- **涉及文件**：`src/components/PianoKeyboard.vue`、`src/views/PracticeView.vue`
- **改造要求**：
  1. **绝不让隐藏键盘按钮压住 `B5/C6` 琴键**：
     - 取消 `PianoKeyboard.vue` 第 510 行在键盘键槽右上角绝对定位的 `w-7 h-7` 悬浮隐藏按钮（它直接压在右侧高音琴键上且仅 28px）；
     - 将手机竖屏隐藏键盘操作放回键槽**上方不压键的紧凑独立操作行右侧**（或在键盘外框顶栏，按钮 `min-h-[36px]`，与桌面端统一且零遮挡任何白键/黑键）。
  2. **手机自然横屏（844×390）再释放 36px 谱高**：
     - 当 `isExpanded && uiStore.isCompactStandViewport`（手机自然横屏或 90° 强制横屏大谱架）时，隐藏 `PianoKeyboard.vue` 顶部 36px 图例栏（隐藏键盘开关已可在参数抽屉切换），将这 36px 完整让给单行大谱表。
  3. **`1024–1279px` 桌面练琴台顶部工具栏单行不折行**：
     - `PracticeView.vue` 桌面 B1 工具栏在 `lg:`（1024–1279px）下收紧选曲按钮（`lg:max-w-[196px] xl:max-w-[260px]`）与模式分段宽（`lg:w-[196px] xl:w-[244px]`），确保 1024×800 下绝不折成两行。

---

## 5. 模块 5：无障碍闭环与遗漏小触控靶点补齐

- **涉及文件**：`src/components/layout/SideMenuDrawer.vue`、`src/views/LibraryView.vue`、`src/views/InstrumentView.vue`、`src/views/PracticeView.vue`、`src/views/SettingsView.vue`、`src/components/desktop/DesktopEditorialHome.vue`、`src/components/ScoreViewer.vue`、`src/components/JianpuScoreViewer.vue`、`src/components/WaterfallScoreViewer.vue`
- **改造要求**：
  1. **`SideMenuDrawer.vue` 接入 `useDialogA11y`**：传入 `toRef(uiStore, 'sideDrawerOpen')`、`drawerPanelRef` 与 `closeDrawer`，实现全站所有 6 个浮层 100% 焦点陷阱、ESC 关闭与焦点还原闭环；
  2. **补齐全部 12 处裸 `<input>` 的双语 `aria-label`**：涵盖桌面/手机曲库搜索框、三谱面小节滑条、琴房混响/叠加比/录音标题输入、练琴台 A-B 循环起止小节输入、设置页昵称与主音量滑块；
  3. **修复 `LibraryView.vue:734` 焦环遗漏**：筛选结果卡片补上 `focus-ring`；
  4. **补齐零星 24–28px 小按钮热区**：手机清除搜索键（`w-6 h-6` → `w-9 h-9`）、删除自导入曲谱键（`w-7 h-7` → `w-9 h-9`）、琴房 Split 分界点按钮（`h-7` → `h-9`）。

---

## 6. 模块 6：收官抛光（防滚顶闪跳 + 高清夜曲封面 + 双语 aria + 暗色状态栏同色）

- **涉及文件**：`src/components/layout/AppShell.vue`、`src/App.vue`、`public/covers/builtin-chopin-nocturne-eb.webp`、`src/components/ui/StaffRunnerLoader.vue`、`index.html`、`src/stores/theme.ts`
- **改造要求**：
  1. **`page-turn` 翻页不闪跳回顶**：`AppShell.vue` 路由监听中，当 `uiStore.routeTransitionMode === 'page-turn'` 时不立刻把离场旧页同步置 `scrollTop = 0`，改为在翻页动画完成后（或通过 `uiStore` 回调）再复位新页顶部；
  2. **重换 `public/covers/builtin-chopin-nocturne-eb.webp` 高清 CC0 封面**：从芝加哥艺术博物馆 CC0 原图（James McNeill Whistler — *Nocturne: Blue and Gold—Southampton Water*, 1872，或同馆高清夜色画作）重新导出清晰无压缩块的满铺 `512×512` WebP（目标体积 ~18–35 KB，告别原 4.2KB 糊块，不留临时脚本）；
  3. **`StaffRunnerLoader.vue` 双语无障碍标签**：将默认 `:aria-label="label || 'Loading'"` 改为读取 `useMessages()` 双语加载文案（中文「正在加载」、英文 `Loading`）；
  4. **深色 `<meta name="theme-color">` 零色差校准**：`index.html` 首帧脚本与 `src/stores/theme.ts` 深色 `theme-color` 从 `#111216` 校准为 `#0E1015`（与 `--bg-shell` 完全一致）。

---

## 7. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **构建与全量单测**：
   - `npm run build` 零错误通过，`dist/assets/*.woff = 0`，根目录保持整洁；
   - `npm run test` 全绿；新增 `tests/v106-final-bug-sweep.spec.ts` 覆盖：
     - 子页顶栏「曲馆」链接含 `?tab=repertoire`，且 `DesktopEditorialHome` 按 `route.query.tab` 自动切 Tab；
     - 手机底栏在 `/ear-training` 路由下 `activeTabIndex === -1` 不误高亮「曲馆」；
     - `SideMenuDrawer.vue` 接入 `useDialogA11y`；
     - `WaterfallScoreViewer.vue` 使用 `StaffRunnerLoader`、`.studio-slider` 与 `@input`；
     - `JianpuScoreViewer.vue` 不再对休止符使用 `text-stone-400`；
     - `builtin-chopin-nocturne-eb.webp` 文件体积 `> 10 KB` 且为合法 WebP；
     - 版本同步为 `1.0.6` / `v1.0.6`。
2. **真实浏览器快速收口复测（`npm run preview`）**：
   - 桌面 `1440×900` & `1024×800`（亮/暗）：验证子页点「曲馆」直达曲馆 Tab、1024 练琴台顶栏单行不折行、瀑布流拖动进度条实时跟随、简谱暗色休止符清晰可读、首页卡 02/04 与琴房 Split 暗色零亮块穿帮；
   - 手机 `390×844` & `844×390`：验证进 `/ear-training` 底栏不误亮「曲馆」、手机竖屏隐藏键盘按钮不压 `B5/C6` 键、844×390 横屏单行谱高显著提升、手机端仍保持无顶栏/抽屉小太阳。

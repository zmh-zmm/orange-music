# Orange Music v1.3.2 任务书（第 3 / 4 棒）：琴房出版级竖向调音台（首屏常驻钢琴）+ 手机横屏 56px 左侧图标轨与触控优化

> **所属总计划**：Orange Music v1.3「一张谱桌」（整站统一视觉方向：**01 出版级手稿谱桌 / Editorial Manuscript Desk**；分四棒交付：本棒为第 3 棒）。
> **目标版本**：`1.3.2`（同步 `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt`、`README.md`、`docs/dev-history/README.md`）。
> **前置成果（已验收）**：`v1.3.0`（光学谱架 + 自适应键盘 + 全键位/左手独立移八度）与 `v1.3.1`（全站统一 54px 细线顶栏 + 首次精选扉页 + 课程并入曲馆 + 无白屏切换）均 100% 验收通过（41 套件 / 243 用例全绿）。

---

## 一、本棒核心目标与锁定红线

1. **支柱 C · 琴房「真竖向调音台」，钢琴永不掉出首屏**：
   - 将 `StudioMixerPanel.vue` 的 5 条超宽横向滑块，重构为 **01 出版级手稿谱桌** 风格的 **并排 5 轨竖向推子台 + 并排立体声 L/R 竖向电平表**（`主音色 | 副音色 | T1 | T2 | MASTER | L/R`），高度压缩近半。
   - 在桌面与平板（`uiStore.isWebStudioLayout`）下，让 `InstrumentView.vue` 采用「上部可滚动工作区 + 底部 `PianoKeyboard` 固定常驻视口底端（`shrink-0`）」的稳态布局，保证在 `1440×900` 和 `1180×820` 下无论切到「乐器台」还是「混音台」，**钢琴键盘永远清晰露在首屏底部、永不卸载断音**，实现真正的“边推音色边弹试听”。
   - 保持 `v1.2.1` 全部核心功能与测试契约（5 轨 `data-testid="mixer-fader-*"` 完整保留、M1–M4 持久化、离线 WAV 同步、30fps rAF 节流与卸载/隐藏/`prefers-reduced-motion` 自动停表）。

2. **支柱 E · 手机横屏 56px 左侧图标轨 + 手机触控 ≥44px + 筛选条渐隐**：
   - **平板策略红线（已锁定）**：平板（768–1023px 非手机自然横屏）**继续维持 `uiStore.isWebStudioLayout` 网页版缩小方案**，绝不把平板退回手机布局或侧轨。
   - **手机自然横屏（`uiStore.isCompactLandscape`：宽 > 高且高 < 480px，如 `844×390`）**：
     - 取消占用 29% 垂直高度的顶栏（54px）+ 底栏（58px），统一改为贴左的 **`56px` 宽竖向图标导航轨（`data-testid="mobile-landscape-rail"`）**，为曲馆、琴房、档案、设置腾出近 100% 垂直高度（~380px）；
     - 手机横屏下的琴房（`InstrumentView.vue`）收紧头部信息，确保首屏同时看见核心参数/音色与可弹钢琴键盘，且 M1–M4 预设按钮文字不再截断成“独奏…”。
   - **手机端触控热区 ≥44px & 视觉打磨**：
     - 手机端关键交互控件（`SegmentedControl`、曲馆搜索/导入按钮、筛选芯片、手机竖屏练琴台头部主控、横屏左侧轨图标）确保触控热区 `>= 44px`；
     - 精简手机竖屏 `PracticeView.vue` 上方冗余层数，为乐谱和琴键多留出可用高度；
     - 给 `LibraryView.vue` 的横向筛选芯片条（`[data-testid="mobile-filter-chips-row"]`）增加右侧渐隐蒙版与尾部留白（且严守 `v1.2.0` 的防 Android GPU 瓷砖撕裂规则：绝不重新引入 `transition-all` 或动态 `boxShadow`）；
     - 核查并加固 `SegmentedControl.vue` 的滑块同步与可访问性，杜绝横竖屏切换时滑块与选中态失步。

---

## 二、具体改动清单（逐项落实）

### 任务 1：`StudioMixerPanel.vue` 重构为出版级 5 轨竖向推子台 + 竖向立体声电平表
- **涉及文件**：
  - `src/components/StudioMixerPanel.vue`
  - `src/style.css`
- **改造要求**：
  1. **出版级去卡片视觉**：
     - 移除 `piano-card` 厚重阴影与层层 `bg-subtle` 嵌套大圆角盒子，改用 `1px solid var(--rule-editorial)` 细炭墨刻线、通透表面 `var(--surface-score-paper)` 与等宽刻度数值（`font-mono tabular-nums`）。
  2. **左侧主区（7 栏）：6 列并排竖向推子与立体声电平表**：
     - 桌面与平板（`md:` 及以上）呈现 6 列并排结构（`grid-cols-6`）：`主音色`、`副音色`、`音轨 T1`、`音轨 T2`、`MASTER`（焦橙强调）、`L/R 峰值电平`。
     - 手机竖屏（`<768px`）保持紧凑易滑布局（可用紧凑 5 列竖向推子或紧致排布，确保手指拖动不误触页面纵向滚动，推子轨道设 `touch-action: none`）。
     - **竖向推子实现规范（跨浏览器 + 无障碍 + 测试兼容）**：
       - 每轨继续使用真实 `<input type="range">`（保留原有精确 `data-testid="mixer-fader-primary"`、`mixer-fader-secondary`、`mixer-fader-track1`、`mixer-fader-track2`、`mixer-fader-master"` 与 `min`/`max`/`step`/`aria-label`），通过可靠的竖向样式（例如固定高度 `148px` 容器 + 自定义视觉细刻线轨道/填充条/实体推子帽 + 透明叠加竖向 `<input type="range">` 或 `writing-mode: vertical-lr; direction: rtl` 搭配 `touch-action: none`），确保 Chrome / Edge / Safari / Firefox 及 jsdom 测试中拖动、点击、键盘上下键均 100% 精准响应，且视觉上呈现出 01 方向对比稿里的「2px 细刻线 + 焦橙进度 + 炭黑/焦橙推子帽」高级质感！
       - 每轨上方显示百分比数值（双击归零），下方保留紧凑标签、重置按钮（`RotateCcw`）以及 T1/T2 静音切换按钮（`Volume2`/`VolumeX`）。
       - 最右第 6 列展示并排双柱 **竖向立体声峰值电平表（L / R）**（高度与推子槽一致，底部向上增长，绿→琥珀→焦橙渐变，继续沿用现有 30fps rAF 节流与 `prefers-reduced-motion` / `visibilitychange` 停表机制）。
     - 底部保留紧凑一行操作栏：`试听当前混音` + `重置混音`。
  3. **右侧窄栏（5 栏）：真实空间混响 + 3 段 EQ + 机械声微调**：
     - 压缩垂直内边距，使右栏总高度与左栏竖向推子台基本等高（约 `320–360px`），整体在 `1440×900` 视口中稳稳只占上半屏幕！

### 任务 2：`InstrumentView.vue` 桌面/平板固定底部钢琴 + 手机横屏紧凑布局
- **涉及文件**：
  - `src/views/InstrumentView.vue`
- **改造要求**：
  1. **桌面/平板首屏永远看见钢琴**：
     - 当 `uiStore.isWebStudioLayout` 时，`InstrumentView.vue` 外层使用 `flex flex-col h-full min-h-0`（并给 `AppShell.vue` 中的 `<main>` 对 `/instrument` 路由在桌面/平板下启用与 `/practice` 相同的 `flex flex-col overflow-hidden` 稳态壳层）：
       - 顶部：极简出版级单行标题 + `乐器台 | 混音台` 切换 + `M1–M4` 记忆预设栏 + `带着此音色去练琴 →`（去冗余大间距，合并成紧凑 1–2 行）；
       - 中部（`flex-1 min-h-0 overflow-y-auto hairline-scroll`）：承载「乐器台面板」或 `<StudioMixerPanel />`；在 `1440×900` 切到混音台时几乎无需滚动即可看全所有推子与 EQ；
       - 底部（`shrink-0 border-t border-[var(--rule-editorial)] pt-2`）：常驻 `<PianoKeyboard />` + 八度/键数控制行，**永远钉在视口底部可见**，切乐器台/混音台时 `<PianoKeyboard />` 实例绝不重新挂载！
  2. **手机自然横屏（`uiStore.isCompactLandscape`）专属优化**：
     - 隐藏次要副标题长句（`全局音色与声学空间…`），把 `乐器台 | 混音台`、`M1–M4` 预设（显示完整短名如 `M1` / `M2` / `M3` / `M4` 或紧凑排布，绝不截成“独奏…”）与 `去练琴` 压成单行 `44px` 控制条；
     - 下方钢琴键盘自动紧贴可视区底部并采用紧凑高度（`h-[76px]`），确保 390px 矮横屏下首屏同时露出音色选择/推子与可弹钢琴键！

### 任务 3：`AppShell.vue` 手机自然横屏 56px 左侧图标导航轨
- **涉及文件**：
  - `src/components/layout/AppShell.vue`
- **改造要求**：
  1. 当 `!isStandExpanded && uiStore.isCompactLandscape`（手机横屏非大谱架全屏态，如 `844×390` 的曲馆/琴房/档案/设置等页面）时：
     - **隐藏** `mobile-minimal-header`（54px 顶栏）与 `mobile-bottom-tabbar`（58px 底栏），不再吃掉 29% 高度；
     - 在外壳内启用横向布局（`flex-row`），左侧渲染固定 **`w-[56px]`（含 `env(safe-area-inset-left)`）竖向图标导航轨（`data-testid="mobile-landscape-rail"`）**：
       - 顶部：汉堡菜单按钮（`w-11 h-11`，44×44px 热区，打开 `SideMenuDrawer`）；
       - 中部：4 个主导航图标按钮（复用 `navItems`：`曲馆 / 练琴 / 琴房 / 档案`，每个 `w-11 h-11` ≥ 44×44px，焦橙高亮激活态 + 极简 10px 副标或清晰高亮胶囊 + `aria-current` / `aria-label`）；
       - 底部：小巧 `BrandMark`（点击仍支持回首页 / 三连击火柴人彩蛋）。
     - 右侧 `<main>` 占满剩余全宽与 **100% 视口高度**。
  2. 手机竖屏（`<768px` 非横屏）保持原有的极简顶栏 + 底部 4-Tab 导航；平板（768–1023px 非手机横屏）与桌面（`>=1024px`）继续使用 `v1.3.1` 统一的 54px 出版级细线顶栏。

### 任务 4：手机端触控热区 ≥44px、竖屏练琴头部精简、筛选条右侧渐隐与 `SegmentedControl` 加固
- **涉及文件**：
  - `src/components/ui/SegmentedControl.vue`
  - `src/views/LibraryView.vue`
  - `src/views/PracticeView.vue`
- **改造要求**：
  1. **`SegmentedControl.vue` 滑块同步与触控加固**：
     - 显式给滑动高亮块加上 `data-testid="segment-thumb"` 与 `:data-active-index="activeIndex"`，使用基于 `options.length` 的精确百分比定位，并确保在 `options` / `modelValue` 任意同步或异步更新以及视口旋转时与 `aria-checked="true"` 严格一致；
     - 手机端（`<768px`）下 `size="sm"` 的按钮高度提升至至少 `min-h-[38px]`（外层整体达 `46px` 舒适触控热区），`size="md"` 达 `min-h-[44px]`。
  2. **曲馆手机筛选芯片条右侧渐隐（`LibraryView.vue`）**：
     - 在 `[data-testid="mobile-filter-chips-row"]` 外层包裹 `relative` 容器，增加右侧 `w-8 pointer-events-none` 线性渐隐遮罩（`data-testid="mobile-filter-chips-fade"`，从透明到 `var(--bg-shell)`）与芯片行末尾 `pr-6`，解决右侧芯片被视口硬裁切的问题；
     - 每个筛选芯片、搜索按钮、导入 `+` 按钮触控高度统一提升至 `min-h-[44px]`（搜索/导入 `w-11 h-11`）；
     - **严守 `v1.2.0` 防 GPU 撕裂红线**：芯片按钮绝不使用 `transition-all`、`press-feedback` 的 `scale()` 或动态 inline `boxShadow`。
  3. **手机竖屏 `PracticeView.vue` 头部精简（为谱面和琴键腾出 ≥40px 高度）**：
     - 将手机竖屏顶部原本拆成 3 行的「曲目栏 + 练习/测评切换 + 音色微胶囊」进一步收紧融合：
       - 第 1 行（`min-h-[44px]`）：曲目下拉按钮 + 参数/音色入口（在图标旁带极简当前音色圆点或微标，合并独立音色长条）+ 大谱架全屏按钮；
       - 第 2 行：紧凑 `练习模式 | 测评模式` 切换 + 帮助按钮；
       - 省出原本独立一整行的音色微胶囊高度（在无声测评态下仅用简洁内联提示替代），把宝贵垂直高度直接还给乐谱与钢琴键盘；同时所有主按钮维持 `>= 44px` 触控高度。

---

## 三、测试、回归与验收硬门禁

1. **新增专项单元测试**：创建 `tests/v132-vertical-mixer-and-mobile-landscape.spec.ts`，必须覆盖：
   - **竖向调音台**：`StudioMixerPanel.vue` 渲染竖向推子容器（如 `data-testid="mixer-vertical-faders"`），全部 5 路 `mixer-fader-primary|secondary|track1|track2|master` 均可正常触发 input 更新并联动 `instrumentStore` / `deviceStore`，且保留 L/R 立体声电平表与卸载停 rAF；
   - **琴房底部固定钢琴**：桌面 `1440×900` 挂载 `InstrumentView.vue` 时，切换 `乐器台 ↔ 混音台` 保持 `PianoKeyboard` 位于底部固定容器且同一实例不重建；
   - **手机横屏 56px 左侧图标轨**：在 `844×390` 下挂载 `AppShell.vue`，断言 `mobile-landscape-rail` 渲染且 `mobile-minimal-header`、`mobile-bottom-tabbar` 隐藏；在 `390×844` 竖屏下则正常显示顶栏/底栏；在平板 `960×640` 下仍保持 `web-studio-header` 网页版缩小方案（绝不退回侧轨或底栏）；
   - **曲馆筛选条渐隐与防撕裂**：`390×844` 挂载 `LibraryView.vue`，断言存在 `mobile-filter-chips-fade` 且筛选芯片继续不包含 `transition-all` / 动态 `boxShadow`；
   - **`SegmentedControl` 滑块严格同步**：切换 `modelValue` 时 `segment-thumb` 的 `data-active-index` 与 `aria-checked="true"` 按钮索引完全一致。
2. **全量验证与合规门禁**：
   - `npm run test` 全量 Vitest 测试 100% GREEN（42+ 套件全部通过，零弱化既有安全/红线/合规测试）；
   - `npm run build` 零错误通过；
   - `dist/assets/*.woff = 0`、`dist/fonts/*.woff = 0`、`dist/fonts/*.woff2 = 2`；
   - `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` 三者 SHA-256 完全一致；
   - `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt` 版本号统一升至 `1.3.2`，并同步更新 `docs/dev-history/README.md`。

---

## 四、给开发会话的启动指令

> ### 启动开发会话指令
> 请先阅读 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\AGENTS.md`，然后严格按照任务书 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\docs\dev-history\PROMPT_V132_VERTICAL_MIXER_AND_MOBILE_LANDSCAPE.md` 完成 Orange Music `v1.3.2`（v1.3 第 3 棒）的全部开发、测试与构建验收。注意：请完整保留 `v1.3.0` 与 `v1.3.1` 的所有成果（手写 Hero 字体、`#FAF7F1` 方格纸、光学谱架、统一 54px 细线顶栏与首次精选扉页），平板端继续严格维持网页版缩小策略；完成后请给出修改文件清单、全量测试结果、构建与合规门禁检查结果（无需自动 push，等我确认后再推）。

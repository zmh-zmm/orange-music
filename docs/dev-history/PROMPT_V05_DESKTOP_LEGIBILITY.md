# 任务书：Orange Music v0.5.4 网页端全站按钮/字号可读性升级与桌面体验打磨

> **目标一句话**：在**严格保持移动端（`< 1024px`）100% 零改动**、**保持现有首页杂志排版结构不动**的前提下，完成首页 3 处定改（删「往下滑」、改「练琴台 →」、修首排封面偶发暗底），并将**桌面公共顶栏、5 个子页面、谱眉切换条与 4 个高频弹窗**全面从手机端 `9px–12px` 紧凑字号拉齐到清晰舒适的桌面端阅读与点击尺度，同时顺手修复 4 处实测发现的桌面体验小瑕疵。

---

## 一、核心背景与严守红线

### 1.1 问题诊断（已通过 `1440×900` 真机浏览器逐页测量确认）
上一棒 `PROMPT_V05_DESKTOP_SCALE_POLISH.md` 已把首页（`DesktopEditorialHome.vue`）放宽至 `1120px` 并拉大字号，但**子路由公共顶栏、5 个子页面及所有弹窗**仍沿用手机端 `9px–12px` 字号与 `20px–34px` 迷你按钮，导致桌面用户在以下场景普遍觉得按钮字太小、费眼：
- 子路由顶栏（`AppShell.vue`）一离开首页就从 `72px` 塌缩到 `52px`，右侧 `电脑键盘映射` / `中` 缩至 `11px`；
- `/practice` 桌面工具栏全是 `11px–12px`、音色摘要被 `230px` 截断、键盘提示条 `去设置` 仅 `24px高 / 11px字`、谱眉 `五线谱/简谱` 仅 `10.5px / 19.8px高`；
- `/settings`、`/instrument`、`/archive`、`/recordings` 按钮与说明正文普遍为 `11px–12px`；
- `CourseDetailSheet` 课节编号低至 `9px`、标签与弹前要点仅 `10px–11px`；`ScoreDetailSheet` 分段项与按钮为 `11px–13px`。

### 1.2 绝对红线（禁止越界）
1. **移动端 `< 1024px` 绝对冻结**：所有与移动端共用的组件/视图，**只允许追加 `lg:` / `xl:` 桌面响应式类**（或仅编辑 `hidden lg:...` 桌面专属区块），严禁修改 `< 1024px` 默认字号、内边距、底栏、大谱架 CSS 90° 强制横屏或抽屉手势。
2. **保留现有首页排版与既有契约**：保持 `DesktopEditorialHome.vue` 的 `max-w-[1120px] xl:max-w-[1160px]` 居中网格杂志架构与现有 `tests/v053-desktop-scale-polish.spec.ts` 所有断言全部通过（禁止引入 `text-[10px]` / `text-[11px]`，保留 `ScoreCoverArt.vue` 原有 `size === 'lg'` 与移动端角标类）。
3. **不动引擎与业务红线**：严禁改动 WebAudio 采样/混响、测评模式绝对静音锁（`masterGain = 0`）、MusicXML 分窗跟谱逻辑、AGPL-3.0 协议及全年龄段文案（禁止出现“成人”等字样）。

---

## 二、全站桌面端（`>= 1024px`）字号与触控尺度基准

本棒所有桌面端元素统一遵循以下可读性下限：
| 元素层级 | 桌面端目标字号（`lg:`） | 桌面端目标高度 / 尺寸（`lg:`） |
| :--- | :--- | :--- |
| 页面主标题（`h1`） | `24px–26px` | — |
| 卡片 / 分区标题（`h2` / `h3`） | `16px–18px` | — |
| **所有常规交互按钮 / 导航 / 分段控制 / 筛选胶囊** | **`14px–15px`（硬底线 ≥ 14px）** | **`h-10`（40px）~ `h-12`（48px）** |
| **紧凑工具条辅助按钮（谱眉切换 / 速度预设 / 提示条操作）** | **`13px–13.5px`（硬底线 ≥ 13px）** | **`h-7`（28px）~ `h-9`（36px）** |
| 正文、设置说明、弹前要点、卡片副标题 | `13.5px–15px` | `leading-relaxed` |
| 辅助角标 / 徽章 / 状态胶囊 / 页脚 | `12.5px–13.5px`（硬底线 ≥ 12.5px） | `py-1 px-2.5` 以上 |

---

## 三、分模块详细改造清单

### 模块 1：首页精准微调 + 曲馆首排封面暗底修复

#### 1.1 `src/components/desktop/DesktopEditorialHome.vue`
1. **删除「↓ 往下滑」**：
   - 删除 Hero 区域底部分割线左侧的 `↓ 往下滑` / `Scroll down` 按钮；
   - 清理不再使用的 `ArrowDown` 图标导入（保留 `scrollToTabs`，因为 `switchTabAndScrollTop` 仍在使用）。
2. **「直接进入练琴台 →」替换为「练琴台 →」**：
   - 将 Hero 底部右侧按钮文案精简为：`locale === 'en-US' ? 'Practice' : '练琴台'` + 右侧 `ArrowRight` 图标；
   - 该底栏容器改为 `justify-end`，按钮升级为清晰醒目的桌面胶囊样式（例如：`h-11 px-5 rounded-full text-[15px] xl:text-[16px] font-bold border` 配合暖橙箭头与 hover 边框/文字高亮），让入口干脆利落且易于一眼定位。
3. **首页残留偏小控件同步抬升**：
   - 顶栏 `中 | EN`、`电脑键盘映射` 文案由 `text-[14px]` 微升至 `text-[14.5px]`；
   - 精选卡 01 的 `温润 / 均衡 / 明亮` 与精选卡 02 的 `五线谱 / 双手简谱` 切换键从 `h-8 px-3.5 text-[13px]` 提升至 **`h-9 px-4 text-[14px]`**；
   - 精选卡 04 顶部状态胶囊、5 维得分行文字由 `13px / 13.5px` 提升至 **`14px`**；
   - 底部 `STUDIO DIRECTORY`：
     - 区块头 `STUDIO DIRECTORY`：`text-[14px]`；
     - 目录行序号 `01–04`：`text-[15px]`；主标题：`text-[18px]`；副标题：`text-[14.5px]`；右侧箭头：`w-5 h-5`；
     - 页脚版权文字：`text-[14px]`。

#### 1.2 `src/components/ui/ScoreCoverArt.vue`
- **修复曲馆首排封面偶发暗色底块（`#1B1D24`）**：
  - 将 `<img :src="coverUrl" ... loading="lazy" ...>` 改为 **`loading="eager"`**（本项目 15 张名画封面均为本地极轻 `.webp` 且走 PWA `CacheFirst`，在自定义 `<main class="overflow-y-auto">` 滚动容器内动态 `v-if` 切换 Tab 时，Chromium 的 `loading="lazy"` 偶发延迟触发导致首排卡片显示底色块）。
  - 严禁修改角标类（保持 `tests/v053-desktop-scale-polish.spec.ts` 中对 `size === 'lg'`、`text-[12px]`、`text-[13px]`、`text-[10px]`、`text-[11px]` 的断言通过）。

---

### 模块 2：桌面公共子路由顶栏与首页规格对齐

#### 2.1 `src/components/layout/AppShell.vue`（仅改 `hidden lg:flex` 桌面子路由顶栏）
1. **高度与对齐升级**：顶栏从 `h-[52px] px-6` 升级至 **`h-[64px] px-7`**，与首页 `72px` 气场自然衔接，彻底消除跳进子页后视觉“突然缩水”的割裂感。
2. **左侧返回品牌键**：
   - 从 `text-[13px]` 提升至 **`text-[16px] font-bold gap-2.5`**；
   - 返回箭头 `w-[18px] h-[18px]`，橙色同心圆环 `w-6 h-6 border-[2px]`，上标 `sup text-[11px]`。
3. **中间 4 入口文字导航（`曲馆 · 练琴 · 琴房 · 档案`）**：
   - 从 `text-[13px] px-2.5 py-1.5` 提升至 **`text-[15px] font-semibold px-3.5 py-2`**，分隔点 `·` 同步舒展，橙色底线 `h-[2.5px]`；
   - **修复 `/settings` 误高亮“档案”**：新增桌面顶栏专用计算属性 `desktopActiveNavIndex = computed(() => (route.path.startsWith('/settings') ? -1 : activeTabIndex.value))`，仅在桌面顶栏使用该属性判断是否显示橙色下划线（移动端底栏继续使用 `activeTabIndex`，不受影响）。
4. **右侧功能按钮与首页同规格**：
   - `电脑键盘映射` 胶囊：从 `h-8 px-2.5 text-[11px]` 升级至 **`h-10 px-4 text-[14px] font-semibold border`**，图标 `w-4 h-4`，文本 `max-w-[168px]`；
   - `中 / EN` 切换按钮：从 `h-8 px-2.5 text-[11px]` 升级至 **`h-10 px-3.5 text-[14px] font-semibold border`**，图标 `w-4 h-4`；
   - 主题切换钮 & 设置齿轮钮：从 `w-8 h-8` 升级至 **`w-10 h-10 border`**，图标 `w-[18px] h-[18px]`。

---

### 模块 3：基础共享控件与谱面顶部眉栏的桌面响应式升级

以下 5 个组件均只追加 `lg:` 桌面类，手机端样式零变动：

1. **`src/components/ui/SegmentedControl.vue`**
   - 按钮尺寸升级：
     - `size === 'sm'`：`min-h-[34px] text-xs lg:min-h-[40px] lg:text-[14px]`
     - `size === 'md'`：`min-h-[38px] text-[13px] lg:min-h-[44px] lg:text-[15px]`
   - 可选 `badge` 角标：`text-[11px] lg:text-[13px] lg:px-2 lg:py-0.5`。
2. **`src/components/ui/BottomSheet.vue`**
   - 桌面弹窗宽：`lg:max-w-[620px]`（全屏大谱架内保持 `max-w-[min(620px,92%)]`）；
   - 标题 `text-[15px] lg:text-[18px]`、副标题 `text-[11px] lg:text-[13.5px]`、关闭按钮 `w-8 h-8 lg:w-9 lg:h-9`、内边距 `px-4 lg:px-6`。
3. **`src/components/ui/ThemeModeSwitch.vue`**
   - 卡片 `p-4 lg:p-5`；标题 `text-[15px] lg:text-[17px]`；`主题` `text-[13px] lg:text-[15px]`；动态副标题 `text-[11px] lg:text-[13.5px]`；三图标胶囊 `w-[114px] h-9 lg:w-[132px] lg:h-10`。
4. **`src/components/PracticeGuideTip.vue`**
   - 容器 `px-3 py-2 lg:px-4 lg:py-2.5`；
   - 提示文案 `text-[11px] lg:text-[14px]`，键盘图标 `w-3.5 h-3.5 lg:w-4 lg:h-4`；
   - `去设置` 按钮：`h-6 px-2 text-[11px] lg:h-8 lg:px-3.5 lg:text-[13.5px]`；
   - 关闭按钮：`w-6 h-6 lg:w-8 lg:h-8`。
5. **`src/components/ScoreViewer.vue` & `src/components/JianpuScoreViewer.vue`**
   - 顶部谱眉栏容器：`text-[11px] lg:text-[13px]`，非全屏桌面态 `lg:px-4 lg:py-2`，全屏桌面态 `lg:h-9 lg:px-3.5`；
   - 节拍 / 小节 / 循环 / 命中 / 错音徽章：`lg:px-2.5 lg:py-1`；
   - **`五线谱 / 简谱` 一键切换按钮**：从 `px-1.5 py-0.5 text-[10.5px]` 升级至 **`lg:px-3 lg:py-1 lg:text-[13px]`**（告别 10.5px 蚂蚁字！）；
   - `JianpuScoreViewer.vue` 的调式按钮（`1=C` 等）：`lg:px-2.5 lg:py-1 lg:text-[13px]`；
   - 底部长曲小节进度条：桌面端 `lg:h-9 lg:px-4`，文字 `text-[11px] lg:text-[13px]`。

---

### 模块 4：练琴台 `/practice` 桌面工作台与抽屉全面可读化

#### 4.1 `src/views/PracticeView.vue`
1. **桌面单行工具栏（`hidden lg:flex`）**：
   - 容器改为 `flex-wrap lg:px-4 lg:py-2.5 gap-2.5`，确保在 `1024px–1360px` 笔记本屏也不会互相挤压截断；
   - 曲目选择按钮：`h-10 px-3.5 text-[14px] font-semibold max-w-[280px] min-w-[170px]`，图标 `w-4 h-4`；
   - 模式 `SegmentedControl` 容器宽度扩至 `w-[252px]`（匹配升级后的 `lg:text-[14px]`）；
   - 速度预设 `70% / 85% / 100%`：容器 `p-1`，按钮从 `h-7 px-2 text-[11px]` 升级至 **`h-8 px-3 text-[13.5px] font-semibold`**；
   - **音色空间摘要胶囊不再轻易被截断**：从 `h-8 px-2.5 text-[11px] max-w-[230px]` 升级至 **`h-10 px-3.5 text-[13.5px] max-w-[330px] 2xl:max-w-[420px]`**，图标 `w-4 h-4`，并增加 `:title="activeStudioSummary"` 悬停显示完整信息；
   - 右侧主操作组：`开始练习 / 暂停`、`交卷`、`模拟演示`、`专注全屏` 全部统一为 **`h-10 px-4 text-[14px] font-bold`**（图标 `w-4 h-4`）；重来与参数图标按钮升级为 **`w-10 h-10`**（图标 `w-[18px] h-[18px]`）。
2. **桌面全屏大谱架单行顶栏（`v-if="isExpanded"`）**：
   - 保持手机横屏 `< 1024px` 极致紧凑单行不变；追加桌面类：`lg:h-13 lg:px-4`，内部按钮追加 `lg:h-9 lg:px-3.5 lg:text-[14px]`，模式切换容器 `lg:w-[168px]`，曲目下拉 `lg:max-w-[280px]`，参数钮 `lg:w-9 lg:h-9`。
3. **练习完成提示条 & 两大 BottomSheet（切换曲目 / 练琴参数）**：
   - 练习完成条标题 `lg:text-[14.5px]`、数据 `lg:text-[13.5px]`、按钮 `lg:h-9 lg:px-4 lg:text-[14px]`；
   - **切换曲目列表**：等级胶囊 `lg:text-[12.5px] lg:px-2.5 lg:py-0.5`，曲名 `lg:text-[15px]`，副标题 `lg:text-[13.5px]`；
   - **练琴参数抽屉**：在 `lg:` 下将分区卡片标题升至 `lg:text-[15px]`、说明文字升至 `lg:text-[13.5px]`，所有按钮（`去乐器台微调`、`M1–M4`、乐段书签、`50%/70%/85%/100%`、`-5/+5`、`听一下待弹音`、`再次查看键盘指南`、`全曲`）全部升至 **`lg:h-9`~`lg:h-10` 与 `lg:text-[13.5px]`~`lg:text-[14px]`**。

---

### 模块 5：设置、琴房、档案、录音 4 个桌面子页面可读性与双栏均衡升级

#### 5.1 `src/views/SettingsView.vue`
1. **宽屏与字号全面放大（仅 `lg:`）**：
   - 容器宽 `max-w-[1060px]`；标题 `lg:text-[26px]`，副标题 `lg:text-[15px]`；卡片内边距 `p-4 lg:p-5`；
   - 区块标题 `lg:text-[17px]`，设置项名称 `lg:text-[15px]`，说明文字 `lg:text-[13.5px]`；
   - 每日目标预设 `10分 / 20分 / 30分 / 45分`：`lg:h-10 lg:text-[14px]`，自定义输入高度 `lg:h-10`、单位 `分` `lg:text-[13.5px]`；
   - 音量百分比、`默认 C4`、`- / +` 步进钮（`lg:w-9 lg:h-9 lg:text-base`）、手风琴标题（`lg:text-[16px]`）与副标题（`lg:text-[13.5px]`）、备份区 4 按钮（`lg:h-10 lg:text-[14px]`）、硬件状态胶囊（`lg:text-[13px] lg:px-3 lg:py-1`）、页脚版本号（`text-[11px] lg:text-[13.5px]`）。
2. **修复展开手风琴后左空右长的不均衡布局**：
   - 将原合并在一起的「4. 本地离线备份 & 硬件连接支持」拆成两张独立 `piano-card`：
     - **左栏**：`个人档案` + `外观（ThemeModeSwitch）` + `本地离线备份`；
     - **右栏**：`演奏与外设偏好` + `硬件连接与真采样状态`；
   - 保持原有的 `#backup-section` / `#support-section` ID、`ref` 以及 `?expand=backup` / `?expand=support` 自动展开并滚动定位功能完全不变，桌面双栏高度即刻均衡饱满。

#### 5.2 `src/views/InstrumentView.vue`
1. **全页控件桌面放大（仅 `lg:`）**：
   - 标题 `lg:text-[26px]`，副标题 `lg:text-[15px]`，真采样状态胶囊 `lg:text-[13px] lg:px-3.5 lg:py-1.5`；
   - 右上角 `带着此音色去练琴 →` 按钮：`lg:px-5 lg:py-3`，内部文案与箭头 `lg:text-[14px]`；
   - `M1–M4` 记忆槽：标题 `lg:text-[15px]`，`存入当前` 钮 `lg:h-9 lg:px-3.5 lg:text-[13.5px]`，4 个预设键 `lg:py-2.5 lg:text-[14px]`（副名 `lg:text-[12.5px]`）；
   - `6 大乐器音色库`：标题 `lg:text-[15px]`，卡片 `lg:p-3.5`，音色名 `lg:text-[15px]`，副标题 `lg:text-[13px]`；
   - `音乐厅空间混响`：标题 `lg:text-[16px]`，百分比 `lg:text-[14px]`，5 档混响钮 `lg:min-h-[42px] lg:text-[14px]`，湿声滑块标签 `lg:text-[13.5px]`，`钢琴音色性格` 标题 `lg:text-[15px]`；
   - `Layer / Split` 区块：标题 `lg:text-[15px]`，说明文案 `lg:text-[13.5px]`（保持 `flex-1 min-w-0` 充分利用卡片宽度，不再挤成 180px 窄条），子音色与分离点按钮 `lg:h-10 lg:text-[13.5px]`；
   - `双轨自由即兴录音台`：标题 `lg:text-[17px]`，副标题 `lg:text-[13.5px]`，音轨名 `lg:text-[14.5px]`，状态行 `lg:text-[13px]`，静音/清空钮 `lg:w-9 lg:h-9`，`录制 T1 / T2` 按钮 **`lg:h-10 lg:px-4 lg:text-[14px]`**，`合轨试听 / 存入演奏档案` 按钮 **`lg:h-11 lg:text-[14.5px]`**；
   - 底部实时键盘头：`lg:text-[14px]`，八度调节钮 `lg:w-9 lg:h-9 lg:text-[15px]`。
2. **修复桌面右栏下方大片留白**：
   - 将 `M1–M4 记忆预设栏` 移至右栏顶部（或桌面下把右栏设为 `lg:sticky lg:top-6` 且包含 `M1–M4 预设 + 双轨自由录音台`），左栏专注 `6 大音色库 + 空间混响/性格/Layer/Split`，双栏视觉重心即刻平衡（移动端单列顺序同样合理流畅）。

#### 5.3 `src/views/DashboardView.vue`（`/archive`）
1. **去掉桌面重复设置齿轮**：页眉右上角设置图标按钮添加 `lg:hidden`（桌面顶栏右侧已有设置齿轮）。
2. **修正 `继续练习` 按钮拉成 978px 细长条的问题**：
   - Hero 卡底部双按钮容器在桌面设为 `lg:flex-wrap lg:gap-3`：
   - `继续练习: ...` 主按钮改为 **`flex-1 lg:flex-none lg:min-w-[260px] lg:max-w-[460px] lg:h-11 lg:px-6 lg:text-[14.5px]`**；
   - `去盲测` 按钮改为 **`lg:h-11 lg:px-6 lg:text-[14.5px]`**。
3. **全页可读性抬升（仅 `lg:`）**：
   - 页眉标题 `lg:text-[26px]`；Hero 问候语 `lg:text-[14px]`、用户名 `lg:text-[22px]`、3 项指标标签 `lg:text-[13.5px]`、数值 `lg:text-2xl`、单位 `lg:text-[14px]`；
   - 雷达卡与热力图卡标题 `lg:text-[17px]`、副标题 `lg:text-[13.5px]`、图例 `lg:text-[13px]`、建议条与 `打磨 →` 按钮 **`lg:text-[14px]`**；
   - 近期测评卡：`全部档案 →` **`lg:text-[14px]`**，曲名 `lg:text-[15px]`，时间/BPM `lg:text-[13.5px]`，演示角标 `lg:text-[12.5px]`，`再练` 按钮 **`lg:h-9 lg:px-4 lg:text-[14px]`**；
   - ECharts 雷达图 `axisName.fontSize` 与热力图 `monthLabel.fontSize` / `dayLabel.fontSize` 在 `uiStore.isDesktopLayout` 为 true 时使用 `13`（移动端保持 `11` / `11.5`）。

#### 5.4 `src/views/RecordingsView.vue`（`/recordings`）
- 容器宽 `max-w-[1060px]`；
- 顶部返回按钮 `lg:w-10 lg:h-10`，标题 `lg:text-[26px]`，摘要 `lg:text-[14px]`，`去录一份` 按钮 **`lg:h-10 lg:px-5 lg:text-[14px]`**；
- 卡片 `p-4 lg:p-5`，曲名 `lg:text-[17px]`，时间/来源 `lg:text-[13.5px]`，分数 `lg:text-[22px]`，标签胶囊（`自由即兴` / `实测 BPM` / `音符事件`）`lg:text-[13px] lg:px-3 lg:py-1`；
- 底部操作按钮（`播放回放`、`再弹一次 / 琴房`）升级至 **`lg:h-10 lg:px-4 lg:text-[14px]`**，删除按钮 `lg:w-10 lg:h-10`。

---

### 模块 6：4 大高频弹窗桌面端字号拉齐

1. **`src/components/ScoreDetailSheet.vue`**
   - 桌面弹窗宽 `lg:max-w-[840px]`，关闭按钮 `lg:w-9 lg:h-9`；
   - 名画版权/试听状态文字 `lg:text-[13px] lg:h-5`；
   - 曲名 `lg:text-[22px]`，作曲家 `lg:text-[14px]`，等级/小节/时长/BPM 行 `lg:text-[14px]`，技法标签 `lg:text-[13px] lg:px-3 lg:py-1`，最佳成绩胶囊 `lg:text-[13.5px]`；
   - 分段选择区：标题 `lg:text-[14.5px]`、段数 `lg:text-[13px]`，各乐段按钮 `lg:px-3.5 lg:py-3`（罗马徽章 `lg:w-7 lg:h-7 lg:text-[13px]`、分段名 `lg:text-[14px]`、小节范围 `lg:text-[13px]`），选中分段要点框 `lg:text-[13.5px]`；
   - 底部操作台：`默认曲谱样式` `lg:text-[14px]`，切换器容器 `lg:w-[220px]`，**`开始练琴` / `无声盲测`** 主按钮 **`lg:h-12 lg:text-[15px]`**。
2. **`src/components/CourseDetailSheet.vue`**
   - 桌面弹窗宽 `lg:max-w-[880px]`，关闭按钮 `lg:w-9 lg:h-9`；
   - **彻底消灭桌面 `9px / 10px / 11px` 蚂蚁字**：
     - 左侧课程区：罗马徽章与编码 `lg:text-[13px]`、阶梯标签 `lg:text-[13px]`、课程标题 `lg:text-[21px]`、课程简介 `lg:text-[14px]`、进度行 `lg:text-[13px]`；
     - 左侧桌面专属「30 秒弹前要点」卡：标题 `lg:text-[13.5px]`、建议速度胶囊 `lg:text-[12.5px] lg:px-2.5 lg:py-0.5`、序号圆点 `lg:w-5 lg:h-5 lg:text-[12px]`、要点正文 **`lg:text-[13.5px]`**；
     - 右侧课节清单：顶部课节计数 `lg:text-[14px]`；每节课左侧罗马徽章 `lg:w-12 lg:h-12`（罗马数 `lg:text-[15px]`、编号 `01/02/03` 由 `9px` 升至 **`lg:text-[12px]`**）；课节标题 `lg:text-[15px]`、描述 `lg:text-[13.5px]`；技法标签 / 预计时长 / 星级由 `10px` 升至 **`lg:text-[12.5px]`**；
     - 底部操作台：`默认曲谱样式` `lg:text-[14px]`，切换器容器 `lg:w-[220px]`，**`按建议速度练习` / `原速无声盲测`** 按钮 **`lg:h-12 lg:text-[14.5px]`**。
3. **`src/components/DeviceConnectModal.vue`**
   - 卡片 `p-3.5 lg:p-4`；标题 `text-[13px] lg:text-[15px]`，说明 `text-xs lg:text-[13.5px]`，已连接徽章 `text-[11px] lg:text-[13px]`，警告/错误提示 `text-xs lg:text-[13.5px]`；
   - `配对 / 断开 / 检测设备` 按钮从 `h-8 px-3 text-xs` 升级至 **`lg:h-10 lg:px-4 lg:text-[14px]`**。
4. **`src/components/AssessmentModal.vue`**
   - 桌面宽 `lg:max-w-[760px]`；顶栏标题 `lg:text-[18px]`、自动保存标签 `lg:text-[13px]`、曲名副标题 `lg:text-[14px]`；
   - 维度卡标签 `lg:text-[13px]`、分数 `lg:text-[17px]`、命中/错音/漏音 `lg:text-[14px]`；
   - 薄弱小节特训框标题 `lg:text-[14px]`、说明 `lg:text-[13px]`、一键回炉按钮 **`lg:h-10 lg:px-4 lg:text-[14px]`**；
   - 错漏清单 `lg:text-[13.5px]`；底部 3 个行动按钮从 `h-9 text-xs` 升级至 **`lg:h-11 lg:px-4 lg:text-[14px]`**。

---

## 四、自动化验证与真实浏览器验收标准

### 4.1 新增静态守护单测 `tests/v054-desktop-legibility.spec.ts`
创建并运行单测验证以下关键契约：
1. `DesktopEditorialHome.vue` 不再包含 `往下滑`、`Scroll down`、`直接进入练琴台`、`Open Practice Stand`，且包含 `练琴台` 与 `Practice`；
2. `ScoreCoverArt.vue` 已改为 `loading="eager"`；
3. `AppShell.vue` 桌面子路由顶栏包含 `h-[64px]`、`desktopActiveNavIndex` 以及 `text-[14px]` / `text-[15px]`；
4. `PracticeView.vue`、`SettingsView.vue`、`InstrumentView.vue`、`DashboardView.vue`、`RecordingsView.vue`、`ScoreViewer.vue`、`JianpuScoreViewer.vue`、`ScoreDetailSheet.vue`、`CourseDetailSheet.vue`、`PracticeGuideTip.vue`、`SegmentedControl.vue` 均包含对应的 `lg:` 桌面放大样式类。

### 4.2 构建、单测与双端浏览器实测
1. 执行 `npm run test` 与 `npm run build`，确保 TypeScript、既有单测（含 `v053-desktop-scale-polish.spec.ts`）与新增单测 **100% 通过、零报错**；
2. 在本地 dev/preview 服务的真实浏览器中完成双视口检查：
   - **桌面 `1440×900`（亮色 + 深色）**：
     - 首页 `/`：确认「往下滑」已消失，Hero 右下角显示清晰的 `练琴台 →`；切到「曲馆」确认全部 15 张封面（含首排 `K.265`、`OP.125`、`BWV 114`）立即正常渲染无暗块；
     - 依次打开 `/practice`（含五线谱/简谱切换、参数抽屉、选曲抽屉）、`/instrument`、`/archive`、`/recordings`、`/settings` 以及 `ScoreDetailSheet` / `CourseDetailSheet` / `DeviceConnectModal`：抽检主要交互按钮计算字号全部 **`>= 14px`**、谱眉切换 **`>= 13px`**，无文字截断溢出、无 `/settings` 误高亮“档案”、无 `/archive` 重复齿轮、无明显单侧空洞。
   - **手机 `390×844`**：
     - 确认首页横向轨、4-Tab 底栏、练琴页、琴房、档案、设置与横屏大谱架均 **100% 保持原貌，无任何布局偏移或回归**。

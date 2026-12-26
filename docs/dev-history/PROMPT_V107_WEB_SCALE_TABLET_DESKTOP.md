# Orange Music v1.0.7 跨端比例重构任务书：网页版阶梯缩放直通平板（768–1023px）+ 桌面 80% 舒适看谱比例（>= 1024px）

> **定位与背景**：上线公网 `https://orange-music.pages.dev` 真机验收后暴露出两处核心比例问题：
> 1. **桌面电脑 / Windows 笔记本（125%–150% 系统 DPI、浏览器 100% 缩放）**：整站体量偏大一号，且练琴台顶部/底部控件占去 ~400px 高度，用户实测浏览器缩至 **80%** 时观感最舒展、看曲谱最爽；
> 2. **平板端（`768–1023px`，含安卓横屏平板 ~960×580 与 iPad 竖屏 768×1024）**：当前 `isTabletLayout` 仅定义未接入任何页面，导致平板被迫走 390px 手机单列布局并被硬拉成 960px 宽——顶底栏拉扁、练琴台默认态 3 行控件 + 底栏把曲谱压到只剩 `♩ = 88`（仅 ~70px 可见）、琴房音色变长扁条、档案按钮变 750px 巨型红香肠、设置项变 200px 宽条。
>
> **核心架构决策**：不再维护分裂的“第三套平板 UI”。手机端（`< 768px` 及横屏手机）**100% 保持现状**；**平板（`768–1023px`）与桌面（`>= 1024px`）统一启用「网页工作室版」布局（`isWebStudioLayout`）**，通过 **原生 CSS 阶梯 `rem` 基准 + 关键写死 `px` 响应式化** 实现平滑比例缩放（严禁使用 `CSS zoom` 或 `transform: scale`），同时补齐平板触屏琴键、单行防折行与窄平板防溢屏 4 道工程防护。

---

## 0. 必须严守的不可破坏红线

1. **严禁使用 `CSS zoom` 或 `transform: scale()` 偷懒缩放整页**：会破坏 OSMD 五线谱游标坐标、60fps 瀑布流 Canvas 像素对齐与 `PianoKeyboard` 触控命中。全部改用原生 `html` 阶梯 `font-size`（驱动 Tailwind `rem`）+ 关键写死 `px` 转 `rem` / 断点适配。
2. **手机端（`< 768px` 竖屏与手机自然横屏 `height < 480px`）100% 原样保留**：
   - 保持手机极简顶栏（无小太阳、外观切换仅在 `/settings`）、手机底栏 4-Tab、手机 `LibraryView`、`390×844` 与 `844×390` 全部既有视觉与触控热区（`>= 36px`）；
   - 手机 `<input>` 保持 `16px` 防止 iOS Safari 聚焦自动放大。
3. **保留既有设计拍板与合规门禁**：
   - 保留桌面 5-Tab 杂志风首页、居中手绘素描火柴人 Hero、`<BrandMark />` 同心圆标、双关节奔跑火柴人彩蛋、声光节拍器默认关闭、谱眉 `命中 / 错音` 计数徽章、30 首曲库 + 6 门教材、录音三格式导出、真实 GitHub 仓库地址、`public/_headers`、`dist/assets/*.woff = 0` 与根目录整洁。
4. **版本同步**：将 `package.json`（`1.0.7`）、`src/config/app.ts`（`v1.0.7`）、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md` 同步升至 `v1.0.7`。

---

## 1. 模块 1：统一视口判别与原生阶梯比例标尺（零 `zoom` 副作用）

- **涉及文件**：`src/stores/ui.ts`、`src/style.css`
- **改造要求**：
  1. **完善 `src/stores/ui.ts` 视口计算（兼容微信/内置浏览器横屏平板，不破坏既有单测语义）**：
     - 将 `isCompactLandscape` 高度门槛从 `< 540` 精准收敛为 **`< 480`**（所有手机横屏含 iPhone Pro Max 均 `<= 430px`，而 10–11 寸安卓平板在微信/内置浏览器横屏下可视高常为 `500–580px`，避免误把横屏平板判为手机横屏）；
     - 保持 `isTabletLayout`（`width >= 768 && width < 1024 && !isCompactLandscape`）与 `isDesktopLayout`（`width >= 1024 && !isCompactLandscape`）定义清晰不变；
     - 新增统一布局判别计算属性 **`isWebStudioLayout`**：
       ```ts
       /** 平板（768–1023px 非手机自然横屏）与桌面（>=1024px）统一启用「网页工作室版」 */
       const isWebStudioLayout = computed(
         () => isTabletLayout.value || isDesktopLayout.value
       );
       ```
     - 将 `isWebStudioLayout` 从 `useUiStore()` 导出。
  2. **在 `src/style.css` 建立 4 档原生 `html` 阶梯根字号（严格排除手机竖屏与手机自然横屏）**：
     ```css
     /* 手机竖屏 (<768px) 与手机自然横屏 (height < 480px)：保持 16px (100%) 原样不动 */
     html {
       font-size: 16px;
     }

     /* 平板段（768–1023px，且排除手机自然横屏）：约 75% 精致网页比例 */
     @media (min-width: 768px) and (min-height: 480px) {
       html {
         font-size: 12px;
       }
     }

     /* 常规电脑 / Windows 笔记本（1024–1679px）：约 81% 舒适比例（对齐实测 80% 观感与最佳看谱视野） */
     @media (min-width: 1024px) and (min-height: 480px) {
       html {
         font-size: 13px;
       }
     }

     /* 超宽外接大屏（>= 1680px，如 2K/4K 100% 缩放）：温和回调至 ~90.6%，避免显得过小 */
     @media (min-width: 1680px) and (min-height: 480px) {
       html {
         font-size: 14.5px;
       }
     }
     ```
     - 注意：确认 `src/style.css` 中无写死冲突的 `html { font-size }`，并确保 `body` 在 Web Studio 模式下正文可读底线不低于 `12px`。

---

## 2. 模块 2：全局导航壳 `AppShell.vue` 统一接入 `isWebStudioLayout`（告别平板拉宽底栏）

- **涉及文件**：`src/components/layout/AppShell.vue`
- **改造要求**：
  1. **用 `uiStore.isWebStudioLayout` 切换「网页顶栏」vs「手机顶栏 + 底栏」**（不再用裸 `hidden lg:flex` / `lg:hidden`，防止 `844×390` 手机自然横屏误触 `md:`）：
     - **A. 网页工作室子路由顶栏**：条件改为 `v-if="!isStandExpanded && route.path !== '/' && uiStore.isWebStudioLayout"`；
       - 高度收紧为纤薄 **`h-[3.5rem]`**（平板段 `42px`、笔记本段 `45.5px`、大屏 `51px`，比原 `64px` 净省 `18–22px` 给曲谱）；
       - 水平内边距改为 `px-4 lg:px-6`；中间 4 入口字号改用 `text-[0.95rem]`（自动随根字号等比缩放）；
       - **平板防挤爆保护**：右侧硬件外设胶囊中的文字 `<span class="hidden lg:inline max-w-[10rem] truncate">` 在 `768–1023px` 平板段自动隐藏长文案、仅留设备图标与连接绿点（`title` 与 `aria-label` 保留完整设备名），确保 `768px` 竖屏平板下整条顶栏绝对单行、留白充裕；
       - 保留桌面子页点「曲馆」跳转 `{ path: '/', query: { tab: 'repertoire' } }` 与左上角 Logo 三连击彩蛋。
     - **B. 手机极简顶栏与底栏**：条件严格限定为 `v-if="!isStandExpanded && !uiStore.isWebStudioLayout"`（仅 `<768px` 手机与手机横屏渲染；**平板彻底取消拉宽 960px 底栏与空旷汉堡顶栏，全站直接净赚 `+62px` 纵向视野**）。
     - **C. 网格画布背景**：`editorial-grid-canvas` 条件从 `uiStore.isDesktopLayout && !isStandExpanded` 升级为 `uiStore.isWebStudioLayout && !isStandExpanded`。
     - **D. 桌面/平板 Toast 安全区**：`top` 偏移随纤薄顶栏同步微调（如 `top-[4.25rem]`），不压住顶栏按钮。

---

## 3. 模块 3：首页直通平板 + 80% 舒适杂志比例校准（`LibraryView.vue` & `DesktopEditorialHome.vue`）

- **涉及文件**：`src/views/LibraryView.vue`、`src/components/desktop/DesktopEditorialHome.vue`
- **改造要求**：
  1. **`LibraryView.vue` 切换入口升级**：
     - 将 `<DesktopEditorialHome v-if="uiStore.isDesktopLayout" ... />` 升级为 **`v-if="uiStore.isWebStudioLayout"`**；
     - 平板访问 `/` 直接呈现按 **75% 精致比例** 缩放的杂志风 5-Tab 网页首页，与桌面完全一致且横竖屏切换零割裂；手机 `<768px` 仍保留原手机版 `LibraryView`。
  2. **`DesktopEditorialHome.vue` 关键写死 `px` 转为响应式 `rem` + 768px 竖屏防溢屏保护**：
     - **中轴容器宽度**：`w-full md:w-[94%] lg:w-[88%] xl:w-[82%] 2xl:w-[76%] max-w-[1800px] mx-auto px-4 md:px-5 lg:px-6 xl:px-8 pb-16`；
     - **左侧阅读进度细轨**：在 `<1024px` 平板隐藏（`hidden lg:flex`），避免侵占 768px 平板边缘；
     - **非吸顶杂志顶栏**：高度改为 `h-[4rem]`（平板 `48px`、笔记本 `52px`），Logo 文字 `text-[1.125rem]`；平板段（`<1024px`）右侧设备胶囊文案 `hidden lg:inline` 防拥挤；
     - **Hero 首屏（保留原居中抱团双栏与手绘素描火柴人）**：
       - 整体上下留白收紧：`pt-2 pb-5 lg:pt-3 lg:pb-6 xl:pt-5 xl:pb-8`；
       - 双栏容器：在 `768–1023px` 平板下不写死 `w-[390px]`，改为 `w-[44%] min-w-[230px] lg:w-[24.5rem] xl:w-[27.5rem]` + `gap-5 lg:gap-8 xl:gap-12`，外框保留 `max-w-full lg:max-w-[1080px] xl:max-w-[1160px] mx-auto flex items-center justify-center`；
       - 主标题 `<h1>`：将写死的 `text-[68px] xl:text-[78px] 2xl:text-[86px]` 替换为 `rem` 阶梯 **`text-[3.5rem] lg:text-[4.25rem] xl:text-[4.75rem] 2xl:text-[5.25rem]`**（换算实测：平板 768px ≈ `42px`，笔记本 1280px ≈ `61.75px` 恰好等于原 `78px × 80%`，超宽大屏 ≈ `76px`）；
       - 副标题与双 CTA 按钮字号统一改 `rem`（`text-[0.95rem]` / `h-10 lg:h-11`），右侧火柴人钢琴插画宽改为 `flex-1 min-w-0 max-w-[54%] lg:max-w-[34rem] xl:max-w-[38rem]`——确保 768px 竖屏与 960px 横屏平板绝不横向溢出，且 1280px 笔记本 100% 缩放首屏即露出精选卡主体；
     - **5-Tab 杂志切换栏与右侧空心水印 `01–05`**：
       - Tab 按钮字号改为 **`text-[1.65rem] lg:text-[2rem] xl:text-[2.25rem]`**（平板 ≈ `20px`、笔记本 ≈ `29px` 恰好等于原 `36px × 80%`），间距 `gap-4 md:gap-6 lg:gap-7 xl:gap-11`；
       - 空心水印 `01–05`：`text-[2.5rem] lg:text-[3.5rem] xl:text-[6.25rem] 2xl:text-[7.5rem]`，平板下适度降低透明度避免贴近第 5 个 Tab；
     - **5 个 Tab 内容区全量补齐 `md:` 平板多列与 `rem` 舒适字号**：
       - 精选卡 01–04 内文与标题将大号写死 `px`（如 `text-[28px]` / `text-[22px]` / `text-[15.5px]`）同步换算为等价 `rem`（并保持正文不小于 `12px`），双栏展示卡从 `md:` 起生效（`grid-cols-1 md:grid-cols-2`）；
       - 曲馆 Tab 封面网格：`grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5`（平板一排 4 张方正封面，紧致大气）；
       - 课程 Tab 网格：`grid-cols-1 md:grid-cols-2 lg:grid-cols-3`；
       - 琴房 / 档案预览卡内大号固定 `px` 同步按 `rem` 收敛。

---

## 4. 模块 4：练琴台曲谱区核心扩容 + 平板触屏 37 键保护（彻底根治图 3 压谱）

- **涉及文件**：`src/views/PracticeView.vue`、`src/components/PianoKeyboard.vue`、`src/components/ScoreViewer.vue`、`src/components/JianpuScoreViewer.vue`、`src/components/WaterfallScoreViewer.vue`
- **改造要求**：
  1. **`PracticeView.vue` 彻底消除平板上的 3 行手机控制条与 750px 底部橙色通栏**：
     - **B1 网页单行控制台**：条件从 `hidden lg:flex` 改为 **`v-if="uiStore.isWebStudioLayout"`**，高度收紧为纤薄单行（`py-1.5 px-2.5 lg:px-3.5`，按钮统一 `h-8 lg:h-9`，字号用 `rem` 随根字号自然缩放）；
       - 曲目选择按钮：`min-w-[8.5rem] md:max-w-[11.5rem] lg:max-w-[14rem] xl:max-w-[16.5rem]`；
       - 模式分段控件：`md:w-[10.5rem] lg:w-[12.25rem] xl:w-[15rem]`；
       - 快捷降速 3 钮与音色摘要胶囊保持 `hidden xl:flex`（`768–1279px` 下稳稳单行绝不折行，所有参数均可点右侧「参数」抽屉调）；
       - 保留原 `lg:max-w-[196px] xl:max-w-[260px]` / `lg:w-[196px] xl:w-[244px]` 类名或同步更新对应契约单测，确保 `768px`、`960px`、`1024px`、`1280px`、`1440px` 全断点单行零折行！
     - **B2 手机多行控制台 & 底部通栏大橙色行动栏**：条件从 `lg:hidden` 改为 **`v-if="!uiStore.isWebStudioLayout"`**（仅手机生效）；
     - 仅这一项配合模块 2 去掉平板底栏，就能在图 3 同款 `~960×580` 横屏平板上**直接净释放 `+200px` 纵向高度**，默认进入练琴台即可清晰完整看见双段五线谱，不再只露出 `♩ = 88`！
  2. **平板触屏琴键专门保护 + 桌面/平板键盘减高释放曲谱视野**：
     - **`PracticeView.vue` 键数默认策略**：
       - `activeKeyboardRange`：展开大谱架时走 `expandedRangeMode`；非展开时，**桌面（`isDesktopLayout`，`>=1024px`）默认 `88` 键，平板（`isTabletLayout`，`768–1023px`）默认 `37` 键**（保证手指点按宽大舒适，绝不缩成 15px 牙签）；
       - `ParamsSheet` 中的 `37键 | 88键` 切换器条件从 `isExpanded || uiStore.isDesktopLayout` 升级为 **`isExpanded || uiStore.isWebStudioLayout`**，平板外接真电钢时随时 1 键切 88 键（且可随时点「隐藏键盘」给曲谱让出 100% 屏幕）；
       - `PianoKeyboard` 的 `:is-expanded` 传参保持清晰语义：传入 `isExpanded || uiStore.isWebStudioLayout`。
     - **`PianoKeyboard.vue` 键槽高度精准校准（让出宝贵纵向曲谱高度）**：
       - 手机常规竖屏（`!isExpanded && !uiStore.isWebStudioLayout`）：保持 **`h-[102px]`** 不变；
       - 手机大谱架横屏（`isExpanded && uiStore.isCompactStandViewport`）：保持 **`h-[78px]`** 不变；
       - **平板（`uiStore.isTabletLayout`）**：键槽高度收为 **`h-[80px]`**（横向或常规平板都紧凑顺手），顶部图例行紧凑 `py-0.5`；
       - **桌面（`uiStore.isDesktopLayout`）**：常规/练琴键槽高度从原先偏高的 `120px` 收敛为 **`h-[88px]`**（宽大屏 `2xl:h-[96px]`），仅此一项立刻为桌面笔记本曲谱区再释放 **`+32px`** 垂直高度！
     - **外围间距收薄**：`PracticeView.vue` 在 `isWebStudioLayout` 下外层容器收薄为 `px-3 lg:px-5 py-2 lg:py-2.5 gap-2`，进一步把屏幕留给乐谱。
  3. **三谱面页眉与底栏同步变纤薄 + 简谱平板/桌面清晰度校准**：
     - `ScoreViewer.vue`、`JianpuScoreViewer.vue`、`WaterfallScoreViewer.vue`：顶栏与底部进度滑条的 padding/字号改用 `rem` 紧凑标尺（在笔记本与平板下自动变瘦，再释放约 `+16px` 给谱面画布）；
     - `JianpuScoreViewer.vue`：简谱主体字号按视口分层——手机 `<768px` 保持 `15px` 不变，平板 `768–1023px` 使用 `17px`，笔记本 `1024–1679px` 使用 `19px`（对齐 ~85% 舒适比例、单屏可多看 20%+ 小节），超大屏 `>=1680px` 使用 `21px`；
     - **OSMD 五线谱**：保留 `computeStaffZoom` 与 `computeTwoSystemFitZoom` 纯函数契约不变——当容器高度增加 `+80~220px` 后，OSMD 自动渲染出舒展通透的双段（乃至更多）大谱表！

---

## 5. 模块 5：琴房 / 档案 / 设置 / 录音 / 练耳全部切入平板多栏 + 80% 网页标尺

- **涉及文件**：`src/views/InstrumentView.vue`、`src/views/DashboardView.vue`、`src/views/SettingsView.vue`、`src/views/RecordingsView.vue`、`src/views/EarTrainingView.vue`
- **改造要求（彻底消灭图 5/6/7 的长扁条与巨型香肠）**：
  1. **`InstrumentView.vue`（治图 5 长扁条）**：
     - 容器宽度：`w-full md:w-[94%] lg:w-[88%] xl:w-[82%] 2xl:w-[76%] max-w-[1800px] mx-auto px-3.5 md:px-4 lg:px-6 py-3 md:py-3.5`；
     - 双栏声学工作台从 `md:` 起生效：**`grid-cols-1 md:grid-cols-12 gap-3`**（左 `md:col-span-7`：M1–M4 + 6 音色 + 混响/性格；右 `md:col-span-5`：Layer/Split + 双轨录音）；
     - 6 大音色网格：`grid-cols-2 lg:grid-cols-3 gap-2`（768–1023px 左 7 栏内为精致 2×3 绝不截字，>=1024px 为 3×2）；
     - 键盘：`range-mode` 在 `isDesktopLayout` 为 `'88'`、在 `isTabletLayout` 为 `'37'`（可在键盘上方提供平板快捷 `37键 / 88键` 切换），`:is-expanded="uiStore.isWebStudioLayout"`，让整套琴房工作台 + 键盘在平板横屏与 1280/1440 笔记本上紧凑顺手。
  2. **`DashboardView.vue`（治图 6 750px 巨型红香肠）**：
     - 容器宽度：`w-full md:w-[94%] lg:w-[88%] xl:w-[82%] 2xl:w-[76%]`；
     - 页面右上设置齿轮按钮条件改为 `v-if="!uiStore.isWebStudioLayout"`（平板/桌面顶栏已有设置按钮，不重复）；
     - 底部双行动按钮（`继续练习` / `去盲测`）：从 `md:` 起取消 `flex-1` 满宽拉伸，改为 **`flex-1 md:flex-none md:min-w-[14rem] md:max-w-[26rem]`**，彻底消灭 750px 红香肠；
     - 主体双栏从 `md:` 起生效：**`grid-cols-1 md:grid-cols-12 gap-3.5 lg:gap-5`**（左 `md:col-span-5` 五维雷达 + 右 `md:col-span-7` 年度热力图与近期测评），并同步用 `rem` 收敛大号字。
  3. **`SettingsView.vue`（治图 7 200px 巨型目标香肠与 650px 大空白）**：
     - 容器宽度：`w-full md:w-[94%] lg:w-[84%] xl:w-[78%] 2xl:w-[74%]`；
     - 主体卡片网格从 `md:` 起生效：**`grid-cols-1 md:grid-cols-2 gap-3.5 lg:gap-5 md:items-start`**——个人档案（昵称 + `10/20/30/45分`）与外观主题归左栏，每张卡宽约 420px，按钮和输入框立刻回归紧致优雅比例；
     - 昵称与自定义目标 `<input>`：移动端维持 `text-[16px]` 防 iOS 放大，平板/桌面 `md:text-[0.95rem]` 与卡片协调。
  4. **`RecordingsView.vue` & `EarTrainingView.vue`**：
     - `RecordingsView.vue`：录音列表从 `md:` 起切双列（`grid-cols-1 md:grid-cols-2 2xl:grid-cols-3`），导出按钮文案 `hidden md:inline`；
     - `EarTrainingView.vue`：容器对齐 `md:w-[94%] lg:w-[84%] xl:w-[78%]`，平板段默认 `37` 键并提供 `37 / 88` 键切换（`v-if="uiStore.isWebStudioLayout"`）。

---

## 6. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **全量单测与构建**：
   - 更新受本次有意比例调整影响的旧像素契约断言（如有，如 `v092` 简谱固定 `22px`、`v106` 旧 `lg:max-w-[196px]` 类名等，确保仅更新有意变化项、不削弱覆盖率）；
   - 新增 **`tests/v107-web-scale-tablet-desktop.spec.ts`** 覆盖：
     - `uiStore`: `390×844`（手机竖屏 `isWebStudioLayout=false`）、`844×390`（手机横屏 `isCompactLandscape=true, isWebStudioLayout=false`）、`960×560`（横屏平板 `isTabletLayout=true, isWebStudioLayout=true, isCompactLandscape=false`）、`768×1024`（竖屏平板 `isTabletLayout=true, isWebStudioLayout=true`）、`1280×720` / `1440×900`（桌面 `isDesktopLayout=true, isWebStudioLayout=true`）；
     - `src/style.css` 存在 4 档 `@media` 阶梯 `html { font-size }`（`12px` / `13px` / `14.5px`），且全仓 `src/**` **零 `CSS zoom:`** 声明；
     - `AppShell.vue`：平板 `960×560` 渲染网页子路由顶栏且**不渲染**手机底栏；手机 `390×844` 仍渲染手机极简顶栏（无小太阳）与底栏；
     - `LibraryView.vue`：平板 `960×560` 直接渲染 `DesktopEditorialHome`；
     - `PracticeView.vue`：平板 `960×560` 渲染 B1 单行控制台、**不渲染**手机底部橙色通栏，且默认 `activeKeyboardRange === '37'`（桌面 `1440×900` 默认 `'88'`）；
     - `InstrumentView.vue` / `DashboardView.vue` / `SettingsView.vue` 均在 `md:` 启用多栏布局；
     - 全仓版本同步为 `1.0.7` / `v1.0.7`。
   - `npm run test` 全绿；`npm run build` 零错误通过，`dist/assets/*.woff = 0`，`dist/LICENSE.txt`、`dist/CREDITS.md`、`dist/THIRD_PARTY_NOTICES.txt` 与 `public/_headers` 全部齐全。
2. **真实浏览器多视口逐页验收（`npm run preview`）**：
   - **平板横屏 `960×580`（精准复现真机 7 张图环境）**：逐一核查 `/`（首页杂志 5-Tab）、`/practice`（默认态就能完整看到双段五线谱，彻底解决只露 `♩=88`）、`/instrument`（左右双栏 + 键盘）、`/archive`（双栏 + 无长香肠按钮）、`/settings`（双列设置卡）全部零底栏、零横向溢出；
   - **平板竖屏 `768×1024`**：核查顶栏单行不折行、Hero 不溢屏、双栏卡片不截字、练琴台 37 键清晰易点；
   - **笔记本 `1280×720` & 桌面 `1440×900`（100% 浏览器缩放）**：验证首页首屏达到原 80% 舒展比例、练琴台双段曲谱纵向视野显著扩大、瀑布流对齐精准；
   - **手机 `390×844` & `844×390`**：回归确认手机端零退化（仍保持极简无小太阳顶栏、正常底栏与自然横屏大谱架）。
3. **自动发布上线**：验收全绿后，提交并 `git push` 至 GitHub `main` 分支（触发 CI 绿勾 + Cloudflare Pages 自动重部署到 `https://orange-music.pages.dev`）。

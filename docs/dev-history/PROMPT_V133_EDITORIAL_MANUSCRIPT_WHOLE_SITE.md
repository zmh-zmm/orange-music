# Orange Music v1.3.3 任务书（第 4 / 4 棒 · 收官）：整站「01 出版级手稿谱桌」视觉升华（首页破模、零遮挡名画曲馆、小节线课程大纲与档案清晰化）

> **所属总计划**：Orange Music v1.3「一张谱桌」（整站统一视觉方向：**01 出版级手稿谱桌 / Editorial Manuscript Desk**；本棒为第 4 棒收官棒）。
> **目标版本**：`1.3.3`（同步 `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt`、`README.md`、`docs/dev-history/README.md`）。
> **前置成果（全部已验收通过）**：
> - `v1.3.0`（第 1 棒）：练琴光学谱架自适应放大、自适应音域键盘、全键位/黑键字母与左手独立移八度、Toast 避让、测评报告无截断；
> - `v1.3.1`（第 2 棒）：全站唯一 54px 出版级细线顶栏、首次访问精选扉页 / 回访直达曲馆、课程并入曲馆、零白屏切换；
> - `v1.3.2`（第 3 棒）：琴房 6 列并排竖向调音台 + 底部常驻钢琴、手机自然横屏 56px 左侧图标轨、手机触控热区 ≥44px 与筛选条右侧渐隐（42 套件 / 248 用例全绿）。

---

## 一、本棒收官目标（支柱 D）

将全站剩余的“白色圆角大卡片套米色小卡片”统一收口到已锁定的 **01 · 出版级手稿谱桌** 视觉体系（26px 暖米白方格纸 + 1px 炭墨刻线 + 高对比出版级排版 + 焦橙/松烟蓝/命中绿克制点缀），一举解决桌面视觉评审最后 4 块审美短板：
1. **精选扉页 01–05 打破同构白卡片复读 + 修复深色模式 02 谱面刺眼亮块**；
2. **曲馆名画封面去遮挡徽章（博物馆标牌化）+ 消除作曲家名截断 + 悬浮/聚焦“▶ 直接练”一步直达**；
3. **桌面课程区升级为通栏「横向小节线课程大纲」**；
4. **档案页去卡片化 + 清晰隔离新用户“全 0 真实态”与“演示记录”（提供显式查看示例开关）**。

---

## 二、具体改动清单（逐项落实）

### 任务 1：精选扉页 01–05 去卡片化破模 + 深色模式 02 谱面护眼调和
- **涉及文件**：
  - `src/components/desktop/DesktopEditorialHome.vue`
  - `src/style.css`
- **改造要求**：
  1. **保留核心品牌基因**：Hero 区完整保留 `font-hero-art` 手写艺术大标题（`Orange 弹响 真钢琴.`）、`hero-sketch-underline` 焦橙手绘下划线、手绘炭笔钢琴素描小人、以及主 CTA。
  2. **打破 01–05 千篇一律的 `rounded-[24px] shadow-card` 50/50 白盒子**：
     - 去掉 5 个区块的厚重白色大圆角外壳与投影，改用 **通栏 `1px` 炭墨顶线（`border-t border-[var(--rule-editorial)]`）** 与 **差异化出版级构图节奏**：
       - **01 · 声学引擎**：7 / 5 不对称分栏——左侧直接在方格纸上用细炭墨框呈现可点击试弹的 C4–B4 真钢迷你琴键（完整保留 `data-testid="editorial-mini-key-*"` 与温润/均衡/明亮切换），右侧排版标题与说明；
       - **02 · 双谱视奏**：宽幅横向长卷布局（上：标题 + 五线谱/双手简谱切换；下：全宽微缩五线谱 / 双手简谱预览卷轴）；
         - **深色模式关键修复**：给 02 谱面预览盒添加深色主题适配（`data-testid="editorial-notation-preview"`），在深色模式下改用护眼低眩光暗纸面（如 `var(--surface-score-paper)` / 柔和暗炭底 + 象牙白五线谱线与音符，或低亮暖灰纸面配高对比墨色），**绝不再在深色页面里突兀刺出一整块亮米白矩形**！
       - **03 · 名画馆藏**：无底盒画廊陈列带——3 张扇形错落的芝加哥艺术博物馆名画直接悬浮在方格纸上，点击任意封面照常弹出曲目详情控制台；
       - **04 · 无声盲测**：左栏大字宣言 + 右栏极简细线 5 维水平进度条（去掉冗余盒子嵌套）；
       - **05 · 自由即兴与公开曲谱**：清爽双列文字与快捷动作带，自然衔接底部细线「工作室快捷目录」页脚（保留 04 开源合规展开抽屉与 `LICENSE.txt`/`THIRD_PARTY_NOTICES.txt`/`CREDITS.md` 链接）；
       - **移除页脚右下角填缝式的大号空心描边水印 `orange`**，保持干净出版物落款。

### 任务 2：曲馆名画封面零遮挡（博物馆标牌）+ 完整作曲家名 + 快捷“直接练”
- **涉及文件**：
  - `src/components/ui/ScoreCoverArt.vue`
  - `src/components/desktop/DesktopEditorialHome.vue`
- **改造要求**：
  1. **增强 `ScoreCoverArt.vue` 支持零遮挡画廊模式**：
     - 新增可选 Prop：`cleanGallery?: boolean`（默认 `false`，保持手机端与其他引用处向后兼容）。
     - 当 `cleanGallery` 为 `true` 时：
       - **不再在名画画面上方压印左上角黑底 `OPUS` 胶囊与左下角绿/棕/黑难度徽章**，去掉厚重暗角遮罩与黑胶厚重阴影，采用 `1px solid var(--rule-editorial)` 精致画框线与克制微圆角（`rounded-[6px]`），完整呈现名画原貌！
       - 若曲目已收藏，仅在右上角保留克制精致的收藏指示（或交由外部标牌展示）。
  2. **升级桌面曲馆网格（`DesktopEditorialHome.vue`）为美术馆画廊 + 下方标牌**：
     - 去掉外层厚白卡盒子，改为通透细线画廊网格（`grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-8`）；
     - 传 `clean-gallery` 给 `<ScoreCoverArt />`；
     - **悬停/聚焦一步直达练琴**：在画框容器底部添加 `opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity` 的快捷浮层条，内置 **`▶ 直接练`** 按钮（`data-testid="gallery-quick-practice-btn"`，点击直达 `/practice?scoreId=...&mode=practice`，阻止冒泡）；点击画作/标牌主体仍照常打开 `ScoreDetailSheet` 选段试听；
     - **标牌信息零截断排版**（画框下方 `pt-2.5 mt-2.5 border-t border-[var(--rule-editorial)]`）：
       - 第 1 行（`font-mono text-[11px] uppercase tracking-wider`）：焦橙等级与编号 `LV. IV · OP.27-2`（把原本压在画上的信息体面地印在这里）+ 右侧轻量收藏状态；
       - 第 2 行（`font-display text-[15.5px] font-bold leading-snug`）：完整可读曲名（最多 2 行）；
       - 第 3 行（`text-[13px] text-[var(--text-body)]`）：**作曲家全名独立成行（不再与小节/BPM 挤在同一行互相截断成 `W. A. Moz...`！）**；
       - 第 4 行（`font-mono text-[11.5px] text-[var(--text-muted)] tabular-nums`）：`69 小节 · 56 BPM`。

### 任务 3：桌面课程区升级为通栏「横向小节线大纲」
- **涉及文件**：
  - `src/components/desktop/DesktopEditorialHome.vue`
- **改造要求**：
  1. 将桌面/平板课程子视图（`activeMode === 'courses'`）从网格卡片升级为 **01 出版级横向小节线课程大纲（`data-testid="editorial-course-syllabus"`）**：
     - 每个难度梯队顶部是一条 `1px solid var(--ink)` / `var(--rule-editorial-strong)` 细横线 + 梯队标题（严禁保留无意义的 `02` 水印）；
     - 梯队下采用通栏细线分隔列表（`divide-y border-b border-[var(--rule-editorial)]`），每门课程为一行自适应 4 列（`grid-cols-[72px_minmax(0,1fr)_auto_auto]`，中等屏自适应折叠不溢出）：
       - 列 1（`font-mono`）：罗马等级 `LV. I` 与作品编号 `OP.101`；
       - 列 2：课程标题 + **完整无截断简介**（去除 `line-clamp-2` 硬省略）；
       - 列 3：**乐谱小节线式分段进度条**（每节一个 `22px × 4px` 细刻条，已完成节亮焦橙 `var(--brand-primary)`，未完成为 `var(--rule-editorial-strong)`，配等宽 `0 / 3 节`）；
       - 列 4：`进入课程 →` 轻量交互按钮（焦橙悬停反馈），点击打开 `CourseDetailSheet`。
     - 彻底杜绝任何空列留白，视觉精致度与出版感对齐对比稿。

### 任务 4：档案页（`DashboardView.vue`）去卡片化 + 隔离新用户空态与示例记录
- **涉及文件**：
  - `src/views/DashboardView.vue`
  - `src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`、`src/i18n/types.ts`
- **改造要求**：
  1. **出版级去卡片化**：将 `DashboardView.vue` 内的多个 `piano-card` 白框统一升级为 `editorial-desk-panel`（`1px` 细炭墨刻线 + `var(--surface-score-paper)`，零沉重投影），与练琴、琴房、曲馆视觉 100% 一体；
  2. **彻底消除“全 0 指标 + 5 条 96 分演示记录”的撕裂感**：
     - 当 `libraryStore.realReports.length === 0`（用户尚无真实测评记录）且仓库里仅含 `isDemo === true` 的演示报告时：
       - “近期测评记录”区域**默认不直接混排 5 条高分演示记录**，而是展示干净诚实的真实空态（“暂无真实测评记录，完成一次无声盲测即可生成个人成长档案”）+ 主按钮“去测一曲”；
       - 同时在区块标题右侧提供一个显式、可自由切换的轻量按钮 **`查看示例记录` / `隐藏示例`**（`data-testid="dashboard-demo-toggle"`），点击后才展开展示带清晰 `示例` 徽章的演示记录供预览体验！
       - 当用户已有至少 1 条真实测评报告（`libraryStore.realReports.length > 0`）时，默认优先展示真实报告（不再让演示记录喧宾夺主）。
  3. **细节打磨**：
     - 顶部“继续练习”按钮避免曲名被生硬截断为 `继续练习: 小星星变奏入门 (C...`（主按钮使用简洁清晰的 `继续练习 →`，将当前续练曲目全名优雅展示在按钮左侧的副标题行里）；
     - 保证平板与桌面端左右双栏（左 5 栏雷达/诊断、右 7 栏热力日历/测评记录）视觉重心均衡。

---

## 三、测试、回归与最终收官门禁

1. **新增专项单元测试**：创建 `tests/v133-editorial-manuscript-whole-site.spec.ts`，必须覆盖：
   - **名画画廊零遮挡 + 标牌完整 + 快捷练琴**：`ScoreCoverArt` 在 `cleanGallery=true` 时不渲染盖在画上的 `OPUS` / 难度角标；`DesktopEditorialHome` 曲馆网格中作曲家独立成行且提供 `gallery-quick-practice-btn` 一键进入 `/practice`；
   - **横向小节线课程大纲**：`DesktopEditorialHome` 切至 `courses` 时渲染 `editorial-course-syllabus`（通栏小节线进度条），不再含无意义 `02` 水印；
   - **深色模式 02 谱面预览适配**：`editorial-notation-preview` 不再硬编码刺眼白底黑字；精选扉页不再渲染页脚大号空心 `orange` 描边水印；
   - **档案页真实与示例隔离**：空真实报告 + 含 demo 报告时，`DashboardView.vue` 默认展示空态与 `dashboard-demo-toggle`，点击后才展开示例记录，再次点击收起；有真实报告时直接展示真实报告。
2. **全量回归与旧测试核对**：
   - 运行 `npm run test` 确保全部测试套件（43+ 套件）100% GREEN；如有旧测试硬断言页脚空心 `orange` 水印或旧卡片结构，确认属于本棒有意收官升级后同步更新断言，**严禁弱化**任何安全、离线、无声测评、合规、手写字体或首屏性能隔离测试。
3. **最终构建与合规门禁**：
   - `npm run build` 零错误通过，首页入口零 `osmd` / `echarts` 泄漏；
   - `dist/assets/*.woff = 0`、`dist/fonts/*.woff = 0`、`dist/fonts/*.woff2 = 2`；
   - `LICENSE`、`public/LICENSE.txt`、`dist/LICENSE.txt` 三者 SHA-256 完全一致；
   - `package.json`、`src/config/app.ts`、`public/THIRD_PARTY_NOTICES.txt` 版本号统一升至 `1.3.3`；
   - 同步更新 `docs/dev-history/README.md` 与 `README.md` 中的版本说明。

---

## 四、给开发会话的启动指令

> ### 启动开发会话指令
> 请先阅读 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\AGENTS.md`，然后严格按照任务书 `c:\Users\张蒋璋\Desktop\反重力钢琴\orange music\docs\dev-history\PROMPT_V133_EDITORIAL_MANUSCRIPT_WHOLE_SITE.md` 完成 Orange Music `v1.3.3`（v1.3 第 4 棒 · 收官棒）的全部开发、测试与构建验收。注意：请完整保留前 3 棒所有成果（手写 Hero 字体、`#FAF7F1` 方格纸、光学谱架、自适应键盘、统一 54px 顶栏、首次精选扉页、竖向调音台、手机横屏 56px 侧轨与平板网页版缩小策略）；完成后请给出修改文件清单、全量测试结果、构建与合规门禁检查结果（无需自动 push，等我做完最终验收后再一起推上线）。

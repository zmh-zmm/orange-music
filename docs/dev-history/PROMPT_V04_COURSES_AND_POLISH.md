# Orange Music v0.4 第二棒任务书：遗留体验精修 + 两层分级公版微课程体系 + 乐曲分段独立分级

> **会话背景与严格边界**：本任务书由规划会话产出，请在独立的开发会话中直接执行。  
> **执行前务必先完整阅读项目根目录的 `AGENTS.md`**，严守所有红线（测评模式严格无声零漏声、无提前键位提示、4-Tab 手机壳、非响应式保护、100% 本地同源资源、全年龄无“成人”限定标签）。  
> **本棒目标**：先彻底清掉 v0.4 第一棒实机验收暴露的 2 个瑕疵（老缓存残留「成人」默认名 + 曲馆封面右边缘裁切压出），再落地用户拍板的 **「外层分级 → 内层逐节/逐段再分级」公版经典微课程与乐曲分段分级体系**，把 Orange Music 的内容层次与教学可用性推向完整形态。

---

## 一、模块 1：两个实测瑕疵彻底根治（P0）

### 1.1 老 IndexedDB 缓存「成人学琴练习者」自动静默迁移
- **根因**：[src/storage/repository.ts](./src/storage/repository.ts) 中 `DEFAULT_USER_SETTINGS.userName` 虽已改为 `'钢琴练习者'`，但旧浏览器 IndexedDB 里存过的 `settings.userName = '成人学琴练习者'` 在 `getSettings()` 读取时被原样返出，导致档案页再次出现“成人”字样。
- **修复规格**：
  - 在 [src/storage/repository.ts](./src/storage/repository.ts) 中导出纯函数：
    ```ts
    export function migrateLegacyUserName(rawName: string | undefined): {
      userName: string;
      migrated: boolean;
    }
    ```
  - 规则：当 `rawName?.trim()` 严格匹配历史旧默认名 `'成人学琴练习者'` 或 `'Adult Pianist'`（大小写不敏感）时，自动替换为 `'钢琴练习者'`（`migrated: true`）；若用户已自定义过真实姓名（如 `'张蒋璋'` 等任意非旧默认值），**100% 原样保留绝不覆写**！
  - 在 `IndexedDbPracticeRepository.getSettings()` 读取旧记录命中 `migrated === true` 时，顺手异步回写更新 `meta` 表；在 `importBundle()` 导入历史 JSON 备份时同样执行该迁移；
  - 全局复查 `src/` 内所有面向用户的界面文本与演示种子数据，确认彻底零 `"成人"` / `"Adult"` 残留。

### 1.2 曲馆首页「唱片封面与筛选条压出右边界」彻底根治（2 列规整网格）
- **根因**：[src/views/LibraryView.vue](./src/views/LibraryView.vue) 当前「精选必弹」「音乐会高难长曲」使用贴边负边距横滑（`-mx-3.5 px-3.5 overflow-x-auto`），在 430px 壳下第 3 张封面与底下曲名被右边界拦腰截断，顶部筛选条最右侧 `V 大师` 也被挤出边界。
- **修复规格（用户明确拍板方案 A：规整不裁切的 2 列完整封面排布）**：
  - **「精选必弹」与「音乐会高难长曲 · IV–V」全部改为完整对齐的 2 列正方形网格（`grid grid-cols-2 gap-3`）**：
    - 每张卡片 `w-full`，内部 `<ScoreCoverArt class="w-full aspect-square" />`，左右完美齐平容器 `px-3.5` 内边距，**桌面端与手机端彻底杜绝任何半张图片或半截文字被压出边框**；
    - 每个策展分区默认展示 **4 张（2×2）完整唱片卡**，分区标题右侧放一枚极简 **`全部 ›`** 按钮（点击平滑展开该分区剩余曲目或自动切至对应筛选视图，展开后可「收起」）；
    - 下方「全部曲库」继续保持规整 2 列完整封面网格（与上方完全一致的列宽和节奏）。
  - **顶部罗马筛选胶囊行防溢出**：
    - 将筛选胶囊容器从单行右溢出改为 **`flex flex-wrap gap-1.5`**，让 `全部 · 收藏 · I 入门 · II 初级 · III 中级 · IV 进阶 · V 大师`（及 `自导入`）完整、居中利落地呈现在容器边界内，**绝不把 `V 大师` 挤到屏外**。

---

## 二、模块 2：两层分级「公版经典微课程体系」（外层课程大分级 → 内层课节再分级）

彻底重构「曲馆 → 课程」Tab，告别把 9 个零散关卡直接平铺在外的扁平列表：

### 2.1 数据架构与新增公版经典教材（`src/data/courses.ts` + `public/scores/course-*.mxl`）
- **保留历史进度兼容**：原有 [src/data/curriculum.ts](./src/data/curriculum.ts) 的 9 个 `stage-1..stage-9` 关卡 ID 必须 100% 保留并无缝挂入对应微课程中，老用户已获得的 `curriculumProgress` 星级与最高分丝毫不丢！
- **新增 4–6 首真实公版世界经典钢琴教材（严禁伪造短假谱！）**：
  - 全部采用 **100% 公有领域（Public Domain）百年经典钢琴教材**（开源 MusicXML 来自 Mutopia / OpenScore / musetrainer / music21 公版语料，压缩为 `.mxl` 存至 `public/scores/course-*.mxl`，体积小、离线缓存、零版权风险，并全部在 `CREDITS.md` 规范署名）：
    1. **拜厄钢琴基本教程（Beyer Op.101）** 经典入门双手练习曲 2 首（例如 Op.101 No.12 / No.44 / No.65 等真实公版小品，训练平稳手位、四分/八分拍型与双手独立）；
    2. **车尔尼 599（Czerny Op.599）** 经典流畅跑动练习曲 1–2 首（例如 No.19 / No.36 / No.45 等，训练五指敏捷度与音阶跑动）；
    3. **布格缪勒 25 首练习曲（Burgmüller Op.100）** 经典抒情小品 1–2 首（例如《坦诉 La Candeur No.1》/《阿拉伯风格曲 Arabesque No.2》/《清澈的溪水》）；
    4. **巴赫《二部创意曲》（Bach Invention No.1 BWV 772 或 No.8 BWV 779）** 1 首（经典巴洛克复调对位训练）。
  - 若上述个别具体编号在开源库里暂无干净原谱，可替换为同教材或同作曲家（如巴赫《小前奏曲 BWV 939》、车尔尼 Op.849、舒曼《少年曲集 Op.68》、布格缪勒 Op.100 其他曲目）同等长度与教学价值的真实完整公版 `.mxl`，并在交付报告中如实列出最终清单。

- **新建两层课程目录 `src/data/courses.ts`**：
  ```ts
  export type CourseTierId = 'starter' | 'intermediate' | 'mastery';

  export interface CourseLessonItem {
    id: string;                 // 既有 stage-1..9 保留原 ID，新教材用 lesson-*
    titleZh: string;
    titleEn: string;
    subtitleZh: string;
    subtitleEn: string;
    /** 本课节自身的独立罗马难度等级（1..5） */
    difficultyLevel: ScoreDifficultyLevel;
    focusSkillZh: string;
    focusSkillEn: string;
    /** 30 秒弹前要点（2-3 条简短实操指导，替代视频课） */
    prepTipsZh: string[];
    prepTipsEn: string[];
    /** 关联谱源：既有 curriculumId / 馆藏 scoreId / 课程专属 .mxl */
    scoreId: string;
    /** 可选：若是大师专题课指向某首长曲的特定乐段，可附 sectionId */
    sectionId?: string;
    /** 建议起手速度倍率（如 0.75 / 0.85 / 1.0） */
    recommendedSpeedRatio?: number;
    estimatedMinutes: number;
    mxlUrl?: string;            // 课程专属教材 .mxl 路径
  }

  export interface CourseModule {
    id: string;
    tierId: CourseTierId;       // 外层课程大等级分组
    tierLabelZh: string;        // 如 'I–II · 入门与基础' / 'III · 进阶技巧' / 'IV–V · 大师专题'
    tierLabelEn: string;
    difficultyLevel: ScoreDifficultyLevel; // 课程外层总罗马等级
    titleZh: string;
    titleEn: string;
    summaryZh: string;
    summaryEn: string;
    accentHex: string;          // 卡片柔和氛围主色
    coverCode: string;          // 极简编目印记如 'COURSE 01' / 'OP.101' / 'OP.599'
    lessons: CourseLessonItem[];
  }
  ```
- **精选 6 门覆盖 `I–V` 的完整主题课程**（按 3 大外层分级分组）：
  1. **`I–II · 入门与基础课程`**：
     - 课程 1（等级 `I`）：**《键盘基础与五指独立》**（含 `stage-1-five-finger` `I`、`stage-2-five-finger-g` `I`、`stage-3-twinkle` `II`）；
     - 课程 2（等级 `II`）：**《拜厄古典入门精选 · Op.101》**（含 2 首拜厄公版 `.mxl` `I`→`II` + 欢乐颂入门 `I`）。
  2. **`III · 进阶技巧与抒情小品`**：
     - 课程 3（等级 `III`）：**《音阶跑动与流畅触键 · 车尔尼 599》**（含 `stage-4-scale` `II`、`stage-5-arpeggio` `II` + 车尔尼 599 公版 `.mxl` `III`）；
     - 课程 4（等级 `III`）：**《布格缪勒旋律与和声律动 · Op.100》**（含 `stage-7-chord-rhythm` `II`、`stage-8-f-arpeggio` `III` + 布格缪勒 Op.100 公版 `.mxl` `III` + `stage-6-minuet` `II`）。
  3. **`IV–V · 大师专题精研`**：
     - 课程 5（等级 `IV`）：**《巴洛克复调与古典奏鸣曲》**（含巴赫《C大调前奏曲 BWV 846》`III`、巴赫《二部创意曲》`.mxl` `IV`、《莫扎特 K.545》`IV`、`stage-9-elise` / 《致爱丽丝》C 段攻克 `IV`）；
     - 课程 6（等级 `V`）：**《浪漫与印象派长曲攻坚》**（串联馆藏长难曲的分段阶梯路线：《月光第一乐章》主题段 `III` → 《肖邦夜曲 Op.9 No.2》`IV` → 《德彪西月光》琶音展开段 `V` → 《月光第三乐章》急板呈示部 `V`）。
- 同步在 [src/stores/library.ts](./src/stores/library.ts) 中支持 `ensureScoreLoaded` 无缝加载 `course-*.mxl` 课程教材曲目，并将其接入 PWA `/scores/` 离线缓存（自动命中现有 `/scores/` 规则！）。

### 2.2 外层「课程」主页面 + 内层「课程详情 Sheet」（`src/components/CourseDetailSheet.vue`）
- **外层「课程」页面（[src/views/LibraryView.vue](./src/views/LibraryView.vue) 的 `activeTab === 'curriculum'`）**：
  - **不再铺开 9 个小关卡！**改为按 3 大等级段清晰展示 **主题课程大卡片**（`I–II · 入门与基础` / `III · 进阶技巧` / `IV–V · 大师专题`）；
  - 每张课程大卡片严格对齐容器宽度（零裁切、零溢出），包含：
    - 顶部分区渐变声纹氛围卡头（带 `COURSE 01` 编目号与清晰的 **外层罗马总等级徽章 `I`–`V`** + 课节数如 `3 节`）；
    - 粗体课名 + 两行清晰收获简介；
    - 底部纤细课程进度条（统计已获星课节数 / 总课节数，如 `已完成 2 / 3 节 · 10★`）+ 轻量 `进入课程 ›` 引导。
- **内层「课程详情 Sheet」（新建 `src/components/CourseDetailSheet.vue`，挂载至 `#phone-overlay-host`）**：
  - 点开任意一门课程大卡平滑滑出：
    - **课程头部**：外层课程总罗马等级、课名、总完成进度条；
    - **可切换展开的「课节递进清单」**：按由易到难排列该课程每一节课——**每节课左侧明确显示本节独立的罗马数字等级徽章（如 `I` → `II` → `III`）**，显示课名、技法标签、历史最佳星级与分数；
    - **30 秒弹前要点卡**：点选/展开某节课（默认展开当前推荐的下一节），柔和展示 **2–3 条弹前实操要点**（如手位、指法、起手建议速度 `75%`）+ 底部清晰的 **`按建议速度练习`**（暖橙主按钮）与 **`原速无声盲测`**（次按钮）！

---

## 三、模块 3：歌曲内部「每一部分独立分级」（曲馆开练控制台 + 练琴页联动）

精准实现「外面给歌曲标一个总等级，点进去后，歌曲拆出来的每一部分也各自标一个独立等级」：

### 3.1 为所有多乐段名曲补全乐段独立罗马等级（[src/data/score-catalog.ts](./src/data/score-catalog.ts)）
- 扩展 `ScoreSectionBookmark` 增加必填 `difficultyLevel: ScoreDifficultyLevel` 与可选 `recommendedSpeedRatio?: number`；
- 依据真实钢琴演奏难度，为全部内置曲目配齐合理分级乐段（包括给 `builtin-twinkle` 与 `builtin-ode-to-joy` 补上 2 段结构，使所有 15 首名曲均有清晰分段梯度）：
  - 例如《致爱丽丝》（总等级 `III`）：
    - `A 段经典主题 (M1–23)` → **`II`**（建议 `90%`）
    - `B 段 F大调歌唱 (M24–59)` → **`III`**（建议 `85%`）
    - `A2 主题再现 (M60–82)` → **`II`**（建议 `90%`）
    - `C 段 32分音符风暴 (M83–98)` → **`IV`**（建议 `70%`）
    - `尾声收束` → **`III`**（建议 `85%`）
  - 例如《土耳其进行曲》（总等级 `IV`）：`A 段小调主题 III` → `B 段大调进行 III` → `C 段高速十六分音符 V` → `八度辉煌尾声 IV`；
  - 例如《德彪西月光》（总等级 `V`）：`静谧引子 III` → `琶音流动展开 V` → `中段高潮 V` → `渐远尾声 IV`；
  - 例如《月光第三乐章》（总等级 `V`）：`呈示部急板 IV` → `第二主题对比 IV` → `展开部风暴 V` → `终曲华彩尾声 V`；
  - **严格核对每一条 `startMeasure` / `endMeasure` 均落在对应 `.mxl` 真实小节数 `1..totalMeasures` 范围内！**

### 3.2 「开练控制台 Sheet」新增「分段独立等级选择器」（[src/components/ScoreDetailSheet.vue](./src/components/ScoreDetailSheet.vue)）
- 在 `ScoreDetailSheet.vue` 中部信息区与底部双行动按钮之间，增加极简紧凑的 **「选择练习部分」** 阶梯选区（仅当该曲存在 `sections.length > 0` 时显示）：
  - 首项默认选中 **`全曲完整版`**（显示总罗马等级 + 总小节数）；
  - 其余项依次列出该曲的每一个乐段：**每个乐段卡片/胶囊清晰展示独立的罗马数字等级微章（如 `II` / `III` / `IV` / `V`）+ 乐段名 + 小节区间（如 `M1–23`）**；选中某乐段时下方显示一句精简练琴要点与建议起手速度（如 `建议 75% 慢速起手`）；
  - **试听联动**：若用户选中了某个特定乐段再点封面中央「试听真钢」键，优先从该乐段起始试听 8 秒主题（选中全曲则从头试听），体验极度惊艳！
  - **开练联动**：
    - 点 **`开始练琴`**：将 `sectionId`（若有）与 `speedRatio` 通过路由 query 传入 `/practice`；
    - 点 **`无声盲测`**：严格恪守测评红线（全曲双手 + 100% 原速 + 绝对静音无提示），不带入单段循环或降速。

### 3.3 练琴页接应分段参数 & 书签统一展示罗马等级（[src/views/PracticeView.vue](./src/views/PracticeView.vue)）
- `PracticeView.vue` 的 `applyRouteParams()` 新增解析 `route.query.sectionId` 与 `route.query.speedRatio`：
  - 在 `await sessionStore.loadScore(...)` 完成后，若处于 `practice` 模式且匹配到 `sectionId`，自动调用 `sessionStore.selectSectionBookmark(section)` 锁定该乐段 A-B 循环并把光标定位至段首；若带有合理 `speedRatio`（如 `0.7` / `0.75` / `0.85`），自动调用 `sessionStore.setSpeedRatio(ratio)` 设好起手慢速并给轻量 Toast 提示（如 `已定位至 A段经典主题 · 推荐 85% 起手`）；
  - 在练琴页「参数面板」原有的乐段书签列表中，同步为每个乐段展示独立的**罗马数字等级微章**，全站认知 100% 一致！

---

## 四、自动化测试与验收标准（全部必须通过）

### 1. 新增单元测试 `tests/v04-courses-and-polish.spec.ts`
至少覆盖以下 7 项断言：
1. **老缓存去「成人」迁移**：断言 `migrateLegacyUserName('成人学琴练习者')` 与 `migrateLegacyUserName('Adult Pianist')` 均返回 `{ userName: '钢琴练习者', migrated: true }`；断言 `migrateLegacyUserName('张蒋璋')` 返回 `{ userName: '张蒋璋', migrated: false }`。
2. **全站零“成人”文本审计**：扫描 `src/i18n/`、`src/data/courses.ts`、`src/data/curriculum.ts` 与 `DEFAULT_USER_SETTINGS`，断言用户可见文案中不包含 `"成人"` 或 `"Adult"`。
3. **两层课程结构完整性**：验证 `COURSES_CATALOG` 包含全部 3 个外层分级段（`starter` / `intermediate` / `mastery`）、至少 6 门主题课程；所有原有 `stage-1..stage-9` 关卡均被保留可追踪；每门课程的每个课节均具备合法独立 `difficultyLevel`（`1..5`）与非空 `prepTipsZh`。
4. **新增公版教材 `.mxl` 解析完整性**：遍历所有新增 `public/scores/course-*.mxl`，断言文件存在且非空，能被 `extractMusicXmlFromMxlBuffer` + `parseMusicXml` 正常解析出双手合法音符与有效音域（`21..108`）。
5. **15 首名曲乐段独立分级与小节边界核验**：遍历 `BUILTIN_SCORE_CATALOG` 全部曲目与每个 `section`，断言每个 `section.difficultyLevel` 合法（`1..5`），`1 <= startMeasure <= endMeasure <= parsed.totalMeasures`，且长难名曲（如《致爱丽丝》《土耳其进行曲》《德彪西月光》）存在多级梯度分化。
6. **乐段直达练琴与测评红线保护**：验证按乐段启动练习正确锁定 `loopEnabled = true` 与对应小节区间及建议慢速；验证切换或启动测评模式时仍强制恢复全曲双手、100% 原速、绝对静音零漏声与无提前琴键提示。
7. **既有全量测试零回归**：运行全部 v0.1–v0.4 单元测试 100% 通过。

### 2. 命令与浏览器实机验收
- [ ] `npm run test` 全量绿色通过。
- [ ] `npm run build` 0 报错，且 `dist/scores/` 包含所有馆藏曲目与新增 `course-*.mxl`。
- [ ] 真实浏览器（桌面 430px 壳 + 手机窄屏模拟，浅色象牙 & 深色黑檀双主题）实机核对：
  - **档案页**：即使原本 IndexedDB 存过老名字，刷新后已自动变为「钢琴练习者」（自定义真名不受影响）；
  - **曲馆 → 乐曲**：罗马筛选胶囊完整呈现不溢出（`V 大师` 完整可见）；「精选必弹」「音乐会高难长曲」「全部曲库」全部为**规整 2 列完整封面网格，零截断、零压出边框**；点 `全部 ›` 展开顺畅；
  - **曲馆 → 乐曲 → 点开《致爱丽丝》或《德彪西月光》封面**：详情 Sheet 中清晰列出每个乐段的独立罗马等级，选中某个乐段点击试听可听该段真钢声、点击「开始练琴」直达练琴页并自动锁定该段 A-B 循环与起手慢速；
  - **曲馆 → 课程**：外层整洁呈现 3 大等级的 6 门主题课程大卡片（不再把 9 个小关铺满外页），点进任意课程（如《拜厄古典入门精选》《车尔尼 599》《布格缪勒 Op.100》）平滑弹出课程详情 Sheet，清晰看到每节课独立罗马等级与 30 秒弹前要点卡，点击即可开练真实公版教材曲谱；
  - Network 面板 **零外部图片与音频请求**，Console 零报错。

---

## 五、交付汇报格式
完成后请简明汇报：
1. 老缓存去“成人”迁移与 2 列不裁切网格的修复说明；
2. 6 门微课程架构清单 + 新增公版教材 `.mxl` 明细（曲名、小节数、公版来源）；
3. 歌曲内部分段独立罗马分级示例与联动验证；
4. `npm run test`、`npm run build` 及浏览器实机核对结果。

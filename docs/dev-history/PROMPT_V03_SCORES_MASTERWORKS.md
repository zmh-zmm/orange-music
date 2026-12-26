# Orange Music v0.3 专项二任务书：长难经典曲库扩容与长曲练琴核心引擎

> **会话背景与严格边界**：本任务书由规划会话产出，请在独立的开发会话中直接执行。  
> **执行前务必先完整阅读项目根目录的 `AGENTS.md`**，严守所有业务红线（尤其是测评模式绝对静音零漏声、无提前提示、零珠江/商业残留、非响应式保护）与性能约束。  
> **本专项聚焦「把曲库做厚、做难、做真 + 把长难曲练琴/测评体验做到极致」**——严禁趁机做整站视觉大改版、不改 5-Tab/抽屉导航结构、不破坏专项一刚完成的 3 力度层真钢音质与真实 IR 混响系统。

---

## 一、现状诊断与升级目标

当前 `orange music`（已完成 v0.3 专项一 Hi-Fi 真钢音质）在曲库与练琴引擎上存在 **4 个核心短板**：

1. **内置曲目过少、过短、偏简单**：[builtin-scores.ts](./src/data/builtin-scores.ts) 仅有 3 首 8 小节迷你片段（小星星、小步舞曲、致爱丽丝），缺少真正能让人沉下心练上几周的完整经典曲目与中高级长难名曲（40–140 小节）。
2. **同步硬编码 XML 架构撑不住大曲库**：目前所有曲谱 XML 字符串直接打进 JS bundle，若扩充 15 首完整名曲会导致首屏 JS 暴涨、拖慢移动端加载；必须升级为 **`public/scores/*.mxl` 压缩标准乐谱按需懒加载 + PWA 离线缓存**。
3. **长难曲解析能力不足**：[musicxml-parser.ts](./src/engine/score/musicxml-parser.ts) 尚未提取每首长曲中的**连音（`<time-modification>` 如三连音）、中途变速（`<sound tempo>`）、强弱记号（`<dynamics>`）、延音踏板记号（`<pedal>`）与小节索引表**，导致《月光》《致爱丽丝完整版》《夜曲》等名曲示范与跟谱容易丢失细节或偏拍。
4. **长难曲练琴效率与移动端大谱架稳定性待补齐**：面对 80–130 小节的大曲子，必须具备 **乐段书签跳转、迷你小节进度定位、50%/70%/85%/100% 快捷降速档、测评完「薄弱小节一键回炉循环特训」**，以及 **横屏单行大谱架的分窗安全渲染保护**（避免百小节巨型 SVG 在 iPhone Safari 突破纹理上限而白屏卡顿）。

---

## 二、详细开发规格（按模块执行）

### 模块 1：14–15 首完整阶梯公版古典曲库（`.mxl` 压缩按需懒加载架构）

#### 1.1 真实曲谱来源与铁律（严格禁止拼凑假谱！）
- **版权铁律**：100% 选用**公有领域（Public Domain）经典钢琴作品**，从开源/公版 MusicXML 仓库拉取真实高质量大谱表（Grand Staff）乐谱并打包为标准 `.mxl`（ZIP 压缩 MusicXML，每首完整长曲仅 10–35 KB，全部 15 首合计仅约 250–500 KB！）。
- **推荐开源验证来源（开发期下载后转存至 `public/scores/*.mxl`，零运行期外网依赖）**：
  - `github.com/musetrainer/library`（含完整版巴赫小步舞曲、贝多芬《致爱丽丝》《月光奏鸣曲》、肖邦《夜曲》、德彪西《月光》、萨蒂《裸体歌舞》、乔普林《枫叶拉格泰姆》等公版 MusicXML）
  - **OpenScore / Mutopia Project / PDMX（CC0 / Public Domain 子集） / music21 开源语料库**（若获取的是未压缩 `.musicxml`/`.xml`，通过 Node 脚本使用项目已安装的 `jszip` 按标准 `META-INF/container.xml` 结构压缩为 `.mxl`）。
- **反水货硬红线**：
  - **绝不允许手写几小节伪造旋律冒充名曲！** 除 Lv.1 入门曲目外，Lv.2–Lv.5 全部曲目必须是真实完整版（或完整独立乐章）的大谱表原谱：包含真实左右手声部、真实调号/拍号与合法 MIDI 音域（21–108），且能被 `parseMusicXml` 与 OSMD 无报错解析渲染。
  - 若清单中个别曲目在开源库中暂时找不到干净无损的 MusicXML，允许替换为**同难度或更高难度、同等长度与知名度的真实公版经典钢琴名曲**（如肖邦圆舞曲 Op.64 No.1/No.2、拉赫玛尼诺夫升c小调前奏曲 Op.3 No.2、贝多芬悲怆第二乐章、莫扎特 K.545 第一乐章、德彪西第一阿拉伯风格曲、巴赫二部创意曲 No.1/4/8/13、李斯特安慰曲 No.3 等），并在交付报告中如实列出最终曲目清单、小节数与来源。

#### 1.2 首批 14–15 首阶梯曲目矩阵（Lv.1 入门 → Lv.5 大师挑战）
所有内置曲目覆盖 5 档难度，重点加强 **Lv.3 中级完整名曲、Lv.4 进阶长曲、Lv.5 大师高难长曲**（保留 3 个原有 ID `builtin-twinkle` / `builtin-minuet` / `builtin-elise` 以兼容历史 IndexedDB 报告与默认路由）：

| 难度等级 | 建议曲目（完整版 / 完整乐章） | 建议 ID | 典型小节数 | 核心技法标签 |
| :--- | :--- | :--- | :---: | :--- |
| **Lv.1 入门** | 莫扎特《小星星主题变奏入门》（C大调） | `builtin-twinkle` | 8–16 | 双手入门 · 4/4拍 |
| **Lv.1 入门** | 舒曼《快乐的农夫》Op.68 No.10（或巴赫入门小品） | `builtin-happy-farmer` | 20–32 | 左手旋律 · 附点律动 |
| **Lv.2 初级** | 巴赫/佩措尔德《G大调小步舞曲 BWV Anh. 114》（**完整版**） | `builtin-minuet` | 32 | 复调声部 · 3/4拍 |
| **Lv.2 初级** | 萨蒂《裸体歌舞 No.1 (Gymnopédie No.1)》（**完整版**） | `builtin-gymnopedie-1` | 78 | 左手大跳 · 踏板歌唱 |
| **Lv.3 中级** | 巴赫《C大调前奏曲 BWV 846》（**完整版**） | `builtin-bach-prelude-c` | 35 | 分解和弦 · 均匀触键 |
| **Lv.3 中级** | 贝多芬《致爱丽丝 WoO 59》（**完整版含 B/C 难段**） | `builtin-elise` | 100+ | 32分音符跑动 · 跨手交替 |
| **Lv.3 中级** | 肖邦《e小调前奏曲 Op.28 No.4》（或舒曼《梦幻曲》） | `builtin-chopin-prelude-e` | 25–32 | 半音和声 · 歌唱连奏 |
| **Lv.4 进阶长曲** | 贝多芬《月光奏鸣曲 第一乐章 Op.27 No.2》（**完整乐章**） | `builtin-moonlight-1` | 69 | 三连音织体 · 右手双声部 |
| **Lv.4 进阶长曲** | 巴赫《二部创意曲 No.8 / No.13》（**完整版**） | `builtin-bach-invention` | 25–34 | 十六分音符 · 独立复调 |
| **Lv.4 进阶长曲** | 莫扎特《土耳其进行曲 K.331 第三乐章》（**完整版**） | `builtin-alla-turca` | 120+ | 高速跑动 · 装饰音八度 |
| **Lv.4 进阶长曲** | 肖邦《降E大调夜曲 Op.9 No.2》（**完整版**） | `builtin-chopin-nocturne-eb` | 34+ | 大跨度左手 · 华丽装饰音 |
| **Lv.5 大师挑战** | 德彪西《月光 (Clair de Lune)》（**完整版**） | `builtin-clair-de-lune` | 72 | 9/8拍 · 降D大调大琶音 |
| **Lv.5 大师挑战** | 肖邦《雨滴前奏曲 Op.28 No.15》（或《小狗圆舞曲 Op.64 No.1》） | `builtin-chopin-raindrop` | 85–138 | 持续低音 · 戏剧性强弱 |
| **Lv.5 大师挑战** | 肖邦《革命练习曲 Op.10 No.12》（或《幻想即兴曲 Op.66》/ 拉赫《升c小调前奏曲》） | `builtin-master-etude` | 62–138 | 左手风暴跑动 · 满手和弦 |
| **Lv.5 大师挑战** | 斯科特·乔普林《枫叶拉格泰姆 (Maple Leaf Rag)》（或德彪西《第一阿拉伯风格曲》） | `builtin-maple-leaf-rag` | 80–106 | 切分大跳 · 复节奏跑动 |

#### 1.3 轻量元数据目录与异步懒加载机制
- 新建 `src/data/score-catalog.ts`（**严禁把长曲 raw XML 字符串打进此文件**），每首曲目定义标准元信息：
  ```ts
  export type ScoreDifficultyLevel = 1 | 2 | 3 | 4 | 5;
  export type ScoreEra = 'baroque' | 'classical' | 'romantic' | 'impressionist' | 'ragtime';

  export interface ScoreSectionBookmark {
    id: string;
    labelZh: string;
    labelEn: string;
    startMeasure: number;
    endMeasure: number;
    focusHintZh?: string;
    focusHintEn?: string;
  }

  export interface BuiltinScoreCatalogItem {
    id: string;
    title: string;
    titleEn: string;
    composer: string;
    composerEn: string;
    era: ScoreEra;
    difficultyLevel: ScoreDifficultyLevel;
    difficultyLabelZh: string;
    difficultyLabelEn: string;
    measures: number;
    targetBpm: number;
    estimatedSec: number;
    keyLabel: string;
    timeSignatureLabel: string;
    techniquesZh: string[];
    techniquesEn: string[];
    descriptionZh: string;
    descriptionEn: string;
    mxlUrl: string; // e.g. '/scores/builtin-moonlight-1.mxl'
    sections: ScoreSectionBookmark[];
  }
  ```
- 为每首 ≥ 24 小节的曲目配置 **2–5 个真实乐段书签**（如《致爱丽丝》的 A 主题 / B F大调歌唱 / C 32分音符风暴 / 尾声；《月光第一乐章》的引子主题 / 展开转调 / 再现尾声），且 `startMeasure` / `endMeasure` 严格经过 `.mxl` 实际小节数校验。
- 更新 `src/data/curriculum.ts`：
  - Lv.1–Lv.9 成人闯关保持全部可用；Lv.3 / Lv.6 / Lv.9 关联曲目若改为懒加载 `.mxl`，确保闯关进入时无缝异步加载（且 Lv.9 致爱丽丝若为 100+ 小节完整版，可正常加载并保持历史记录兼容）。
- 更新 `src/stores/library.ts` 与 `src/stores/session.ts`：
  - `libraryStore` 新增 **`async ensureScoreLoaded(scoreId: string): Promise<ParsedScore | null>`**：优先命中 `parsedCache`（非响应式 Map），未命中时通过 `fetch(item.mxlUrl)` 获取 `ArrayBuffer` → `extractMusicXmlFromMxlBuffer` → `parseMusicXml` 并缓存；
  - `sessionStore.loadScore(scoreId, curriculumItemId)` 升级为异步方法，新增 `scoreLoading` 响应式状态与竞态令牌 `loadSeq`（连续切曲时丢弃过期的旧异步结果，杜绝串谱）；
  - 保留 `getParsedScore(scoreId)` 返回已缓存/内联乐谱，兼容同步读取场景。
- 更新 `vite.config.ts` Workbox `runtimeCaching`：
  - 新增 `/scores/` 缓存规则（`CacheFirst`, `cacheName: 'orange-music-local-scores-v1'`, `maxEntries: 64`, `maxAgeSeconds: 90天`），保证手机 PWA 打开过的长曲完全支持离线练琴。

---

### 模块 2：长难曲 MusicXML 解析器与音乐化示范联动升级

升级 [src/engine/types.ts](./src/engine/types.ts) 与 [src/engine/score/musicxml-parser.ts](./src/engine/score/musicxml-parser.ts)：

1. **小节索引表（`measures: ScoreMeasureMeta[]`）**：
   - 在 `ParsedScore` 上新增 `measures: ScoreMeasureMeta[]`：
     ```ts
     export interface ScoreMeasureMeta {
       measureIndex: number;
       measureNumber: number;
       startBeat: number;
       endBeat: number;
       beats: number;
       beatType: number;
       bpm: number;
       firstStepIndex: number;
       lastStepIndex: number;
     }
     ```
   - 供进度条跳转、乐段书签、点击谱面定位、单行窗口渲染 O(1) 检索。
2. **连音（Tuplets）与精准拍点对齐**：
   - 正确处理带 `<time-modification>`（如《月光》《月光 Clair de Lune》的三连音）以及跨声部 `<backup>` / `<forward>` 的音符时值与 `beatStart` 计算，同时正确兼容弱起小节（pickup / `implicit="yes"` / `number="0"`）与中途变拍号，确保 100+ 小节曲谱时间轴零漂移。
3. **中途变速（Tempo Map）与多段速度支持**：
   - 解析全曲每个小节内出现的 `<sound tempo="...">`，按段落实时累积精准 `startTimeSec` / `durationSec`（而不是全曲死锁第一个速度），让带 `Adagio → Allegro` 对比的长曲示范演奏更贴合原谱。
4. **原谱强弱记号（`<dynamics>`）与原谱踏板记号（`<pedal>`）提取**：
   - 解析 `<direction-type><dynamics>`（映射标准 MIDI 参考力度：`ppp=30, pp=42, p=54, mp=66, mf=78, f=92, ff=106, fff=116`）并记录到 `ScoreNote.dynamicVelocity?: number`；
   - 解析 `<direction-type><pedal type="start|change|stop">` 记录到 `ParsedScore.pedalEvents?: ScorePedalEvent[]`；
   - **联动专项一的 `expressive-shaper.ts` 与 `mock-ble-driver.ts`**：当曲谱自带真实强弱记号时，示范演奏的右手/左手力度将叠加原谱强弱动态（例如肖邦/德彪西从 `pp` 渐强到 `ff` 的大起伏，完美触发专项一刚落地的 3 力度层真采样！）；当曲谱自带踏板记号时优先按原谱踏板执行，无踏板记号则平滑回退智能小节换踏板。
5. **保持与 OSMD 光标 100% 同步**：
   - 严禁因解析器展开未渲染的反复记号而导致 `ScoreFollower` 拍点与 OSMD 视觉光标错位；保持时间轴与 OSMD 线性渲染拍点严格对齐（并在 `ScoreViewer.vue` 中验证长曲光标定位不漂移）。

---

### 模块 3：长难曲专用练琴与测评闭环升级

围绕「练 100 小节长难曲不崩溃、能精准拆段死磕」，在 [PracticeView.vue](./src/views/PracticeView.vue)、[ScoreViewer.vue](./src/components/ScoreViewer.vue)、[AssessmentModal.vue](./src/components/AssessmentModal.vue)、[scorer.ts](./src/engine/evaluator/scorer.ts) 与 [session.ts](./src/stores/session.ts) 中落地 5 项高价值能力：

#### 3.1 乐段书签跳转 & 迷你小节进度条
- **乐段快速条**：当当前曲目存在 `sections`（且处于练习模式）时，在练琴区参数面板顶部（以及横屏大谱架参数弹层内）提供紧凑的**乐段书签胶囊列表**（例如 `A 主题 1-23`、`B 歌唱 24-59`、`C 风暴 60-82`）：
  - 点按某乐段 → 立即将该乐段设为当前 A-B 循环区间并把光标/视图精准跳转到该乐段首小节（同时支持一键“退出选段回到全曲”）。
- **迷你小节定位条（Measure Scrubber）**：
  - 当曲目 `totalMeasures >= 16` 时，在谱面上方状态条（或紧贴谱面底缘的极细信息条）显示当前小节进度（如 `第 24 / 105 小节`），练习模式下支持点击/拖动定位到任意目标小节立即从该小节开练（`sessionStore.seekToMeasure(measureNumber)`），彻底告别长曲每次只能从第 1 小节重头弹的痛苦！

#### 3.2 快捷降速档位（`50% / 70% / 85% / 100%`）
- 在练琴参数面板（BottomSheet）的速度调节行中，保留精细 BPM 滑杆/加减的同时，新增 **4 档一键倍率胶囊：`50% · 70% · 85% · 100%`**（自动按 `parsedScore.targetBpm` 换算并高亮当前档位，采样引擎保持纯原音高绝不变调；切回测评模式时仍强制恢复 100% 原速）。

#### 3.3 测评完「薄弱小节一键回炉特训」闭环
- 在 [scorer.ts](./src/engine/evaluator/scorer.ts) 中新增纯函数 `extractWeakMeasureZones(mistakes: MistakeDetail[], totalMeasures: number)`：
  - 将错音与漏音按小节聚合，合并相邻错音小节为最多 **3 个薄弱区间**（按错漏数降序，自动向前后各扩展 1 小节作为起弹预备缓冲，裁剪在 `1..totalMeasures` 内），例如 `{ startMeasure: 33, endMeasure: 38, mistakeCount: 6 }`。
- 在 [AssessmentModal.vue](./src/components/AssessmentModal.vue)（以及 `DashboardView.vue` 的最新测评卡片处，如适用）展示最高优先级的薄弱区间，并提供 **「特训薄弱段（M33–M38）」一键主按钮**：
  - 点击后自动关闭弹窗 → 切至练习模式 → 开启 A-B 循环锁定该区间 → 自动设为 **75% 慢速（不低于 40 BPM）** → 光标直接停在该段开头，随时按下即可反复攻克错段！

#### 3.4 长谱移动端横屏大谱架「安全窗口渲染」（防百小节白屏卡顿）
- 新建纯 TS 窗口计算函数（如 `src/engine/score/score-window.ts` 中的 `computeScoreRenderWindow`）：
  - 当处于**横屏单行大谱架（`isExpanded && singleLine`）**且曲目 `totalMeasures > 40` 时，避免 OSMD 一次性生成超过 25,000px 宽的巨型 SVG 导致 iPhone Safari 显存爆掉或白屏：
    - 若开启了 A-B 循环区间且跨度 ≤ 32 小节，窗口优先精准锁定循环区间（前后各留 1–2 小节上下文）；
    - 否则按 **每窗 24 小节**（带 2 小节平滑重叠或清晰分段边界）计算当前渲染窗口 `[fromMeasure, toMeasure]`，利用 OSMD 原生 `setOptions({ drawFromMeasureNumber, drawUpToMeasureNumber })` 仅渲染当前窗口！
    - 当演奏光标推进到当前窗口最后一小节、或用户点击大谱架上的 `上一段 / 下一段` / 乐段书签 / 拖动小节进度条时，自动平滑切换到下一窗口并重置光标到对应拍点。
  - 同时优化 `ScoreViewer.vue` 重绘守卫：切模式、调速度、调音量或改未跨窗的循环设置时，**绝不触发不必要的 OSMD 全量重新渲染**；加载长曲切换期间展示柔和的「正在排版乐谱…」轻量状态，无闪烁白屏。

---

### 模块 4：曲库页（`LibraryView.vue`）阶梯筛选与信息密度优化

保持现有 430px 手机壳与温暖象牙/炭黑双主题风格不变，仅在「经典曲库」Tab 内做高实用性增强：
1. **难度筛选胶囊行**：`全部 · 入门(Lv.1-2) · 中级(Lv.3) · 进阶长曲(Lv.4) · 大师挑战(Lv.5)`（支持中英双语），一眼找到想啃的高难大曲。
2. **更清晰的曲目信息卡**：每首曲目显示 **难度徽章（Lv.1–Lv.5 分色胶囊）+ 作曲家 + 小节数 + 预计时长 + BPM + 核心技法标签（最多 2–3 个）+ 乐段数提示**；卡片底部直接提供「练琴」「测评」清晰入口，无冗余花哨装饰。
3. 同步更新 `src/i18n/zh-CN.ts`、`src/i18n/en-US.ts`、`src/i18n/types.ts` 与 `CREDITS.md`（写明所有公版古典乐谱的开源出处与 Public Domain / CC0 署名）。

---

## 三、自动化测试与验收标准（全部必须通过）

### 1. 新增单元测试 `tests/v03-scores-masterworks.spec.ts`
至少覆盖以下 7 项核心断言：
1. **全量内置曲库 `.mxl` 完整性与真实度审计**：遍历 `BUILTIN_SCORE_CATALOG` 中全部 14–15 首曲目，断言：
   - 磁盘 `public/scores/*.mxl` 真实存在且字节数 > 500；
   - 用 `extractMusicXmlFromMxlBuffer` + `parseMusicXml` 逐首成功解析；
   - 全部曲目均含合法左右手音符与 `21..108` 音域；
   - 所有 Lv.4–Lv.5 长难曲总计至少 6 首，且每首真实小节数 ≥ 30、音符数 ≥ 240（拒绝短片段充数）；
   - 每首曲目的 `sections` 书签区间严格满足 `1 <= startMeasure <= endMeasure <= parsed.totalMeasures`。
2. **长曲解析器新能力**：验证三连音/连音拍点、中途变速时间计算、`<dynamics>` 强弱提取、`<pedal>` 踏板提取、小节索引表 `measures` 覆盖全部小节且单调递增。
3. **动态强弱联动示范演奏**：验证带 `pp` 与 `ff` 动态记号的乐谱经 `expressive-shaper` / `MockBlePianoDriver` 输出的强段力度显著高于弱段力度。
4. **薄弱小节聚合（`extractWeakMeasureZones`）**：构造分散与相邻错音输入，验证正确合并相邻区间、按错漏次数降序排序、前后安全扩 1 小节且不越界。
5. **长谱安全窗口计算（`computeScoreRenderWindow`）**：验证短曲（≤ 40 小节）全量渲染；长曲（如 120 小节）自动切分 ≤ 24 小节窗口；光标跨窗自动推进；A-B 循环优先锁定循环窗口。
6. **跳小节定位与降速倍率**：验证 `ScoreFollower` 从中间小节（如第 40 小节）起弹时 `currentMeasureNumber`、`progressRatio` 与判音完全正确。
7. **测评模式核心红线回归**：验证长难曲切入测评模式时强制恢复全曲双手、100% 原速、严格静音零漏声、无提前键位提示，0 音符空交依然被拒。

### 2. 命令与浏览器实机验收
- [ ] `npm run test`（Vitest 全量单测全部绿色通过，含既有测试 + `v03-hifi-audio.spec.ts` + 新增 `v03-scores-masterworks.spec.ts`）。
- [ ] `npm run build`（TypeScript 类型检查与 Vite 生产构建 0 报错，`dist/scores/` 完整包含全部 `.mxl`，且主 JS 首屏 chunk **未因曲库扩容而明显膨胀**）。
- [ ] 真实浏览器端到端核对：
  - 曲库页切到「经典曲库」，难度筛选顺畅，完整列出 14–15 首曲目；
  - 依次加载至少 2 首 Lv.4–Lv.5 长难曲（如《致爱丽丝完整版》《月光第一乐章》《土耳其进行曲》或《德彪西月光》），确认五线谱正常排版、Console 零报错、无外网请求；
  - 测试乐段书签跳转、拖动小节定位、点选 `70%` 降速档、点击「模拟演示」确认能听出原谱强弱起伏与真钢 3 层音色；
  - 展开横屏大谱架（含手机窄屏模拟）确认 100+ 小节曲子走安全分窗渲染，丝滑不白屏、左右滑谱顺手；
  - 跑一次带错音的模拟测评，确认测评弹窗显示薄弱小节区间，点击「特训薄弱段」一键跳回练习模式并自动锁定该段 A-B 循环 + 75% 慢速。

---

## 四、交付汇报格式
完成后请简明汇报：
1. 最终落地的曲目清单表（曲名、难度等级、实际小节数、音符数、`.mxl` 体积及公版来源）；
2. 核心新增/修改文件摘要；
3. `npm run test`、`npm run build`（附主 JS bundle 体积与 `dist/scores/` 总大小）以及浏览器实机验证结果。

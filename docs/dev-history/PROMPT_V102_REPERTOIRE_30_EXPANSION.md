# Orange Music v1.0.2 开发任务书：公版古典曲库翻倍扩充（5 难度各 +3 首 → 主曲库 30 首 + 15 张 CC0 名画封面）

> **定位与背景**：`v1.0.1` 已完成声光节拍器默认关闭、删键盘冗余命中/错音图例（保留谱眉计数徽章）、曲谱实时绿红修牢与双段前瞻看谱。本任务书落实用户第 3 条核心需求——**大幅扩充内置钢琴曲库：5 个难度等级（Lv.1 ~ Lv.5）每个等级至少各新增 3 首真实完整公版古典名曲（共新增 15 首，主曲库由 15 首翻倍至 30 首）**，每首均配齐真实多声部双手 `.mxl` 乐谱、专属满铺 `512×512` 芝加哥艺术博物馆 CC0 名画封面、独立分级乐段书签、如实开源署名与全量离线缓存。

---

## 0. 必须严守的不可破坏红线

1. **100% 公共领域古典名曲 + 真实高质量双手 `.mxl`**：
   - 严禁塞入现代受版权保护流行歌或粗制滥造的单音玩具假谱；
   - 全部 15 首新曲目必须为**公有领域（Public Domain）真实古典钢琴作品**（作曲家逝世超过 70 年，且乐谱源自已核实的免费开源公版乐谱仓库，优先 `ya-luotao/dacapo`（MIT）、`EndeavorYen/Rexiano`（GPL-3.0，与本项目 AGPL-3.0 兼容）、`musetrainer/library`（公版 MusicXML）或 OpenScore / KernScores / Mutopia 公版语料）；
   - 每首新 `.mxl` 必须包含**完整的双手（`hand === 'right'` 与 `hand === 'left'`）大谱表**、全部音符 MIDI 严格落在 `[21, 108]`、`parseMusicXml()` 零报错、且 **Lv.4 / Lv.5 新曲必须满足 `totalMeasures >= 30` 且 `notes.length >= 240`**（与 `tests/v03-scores-masterworks.spec.ts` 质量红线一致）。
2. **100% CC0 满铺名画封面（绝不出现椭圆白边 / 灰角）**：
   - 每首新曲均从 **Art Institute of Chicago Open Access（CC0 1.0 Public Domain）** 精选 1 幅与曲目时代/情绪契合、且与现有 15 张封面**不重复**的古典油画；
   - 必须通过中心裁剪/缩放处理为**严格满铺、无白边无椭圆灰角的 `512×512` WebP**（单张体积控制在 ~15–35 KB，与 `public/covers/builtin-*.webp` 风格统一，不留临时下载脚本在仓库中）。
3. **如实合规署名 + 零商业品牌名**：
   - `CREDITS.md`、`public/CREDITS.md`、`public/THIRD_PARTY_NOTICES.txt` 逐首如实写明曲谱实际来源仓库与协议（**绝不把 GPL-3.0 或无独立 LICENSE 仓库误写成 MIT**）及 AIC CC0 画作名称与画家；
   - 不得引入任何第三方商业乐器品牌名；保持 `dist/assets/*.woff = 0`、根目录整洁、不回退 `v0.9.0 ~ v1.0.1` 任何功能或视觉成果。
4. **版本同步**：同步更新 `package.json`（`1.0.2`）、`src/config/app.ts`（`v1.0.2`）、`CREDITS.md`、`public/CREDITS.md`、`README.md`、`docs/dev-history/README.md` 至 `v1.0.2`（并将文案中提及「15 首」处同步更新为「30 首」）。

---

## 1. 模块 A：5 难度 × +3 首 = +15 首公版名曲选曲与 `.mxl` 资产落盘

### 目标分布（扩充后总计 30 首主曲库 + 6 门教材微课 = 36 份本地 `.mxl`）

| 难度等级 | 现有曲目 | 本次新增 | 扩充后总数 | 推荐经典公版候选（按实际在开源公版库核实到高质量双手 `.mxl` 为准，可同级经典替换） |
| --- | --- | --- | --- | --- |
| **Lv.1 入门** | 2 首（小星星、欢乐颂） | **+3 首** | **5 首** | ① 勃拉姆斯《摇篮曲 Op.49 No.4》（简易双手版） ② 海顿《惊愕交响曲主题》或《绿袖子》 ③ 舒曼《旋律 Op.68 No.1》（少年曲集）或巴赫/莫扎特入门小曲（需确保 8–24 小节、双手清晰、入门友好） |
| **Lv.2 初级** | 2 首（G大调小步舞曲、裸体歌舞 No.1） | **+3 首** | **5 首** | ① 巴赫笔记本《g 小调小步舞曲 BWV Anh. 115》 ② 舒曼《快乐的农夫 Op.68 No.10》或《野玫瑰》 ③ 克莱门蒂《C 大调小奏鸣曲 Op.36 No.1 第一乐章》或库劳《小奏鸣曲》 |
| **Lv.3 进阶** | 3 首（巴赫 BWV 846、致爱丽丝、肖邦 e 小调前奏曲） | **+3 首** | **6 首** | ① 舒曼《梦幻曲 Op.15 No.7 (Träumerei)》 ② 巴赫《C 大调二部创意曲 BWV 772》 ③ 肖邦《a 小调圆舞曲 B.150 (Op. posth.)》或《A 大调前奏曲 Op.28 No.7》/ 门德尔松《无词歌》 |
| **Lv.4 挑战** | 4 首（月光一、莫扎特 K.545、土耳其进行曲、肖邦降E夜曲） | **+3 首** | **7 首** | ① 肖邦《升 c 小调夜曲 Op. posth. (B.49)》 ② 德彪西《第一阿拉伯风格曲 Arabesque No.1》 ③ 贝多芬《悲怆奏鸣曲 第二乐章 Op.13》或肖邦《“雨滴”前奏曲 Op.28 No.15》/《“小狗”圆舞曲 Op.64 No.1》（**均须 ≥30 小节、≥240 音符**） |
| **Lv.5 大师** | 4 首（月光 Clair de Lune、升c圆舞曲、月光三、枫叶拉格泰姆） | **+3 首** | **7 首** | ① 李斯特《爱之梦 No.3 (Liebestraum S.541)》 ② 肖邦《幻想即兴曲 Op.66》 ③ 肖邦《革命练习曲 Op.10 No.12》或拉赫玛尼诺夫《升 c 小调前奏曲 Op.3 No.2》（**均须 ≥30 小节、≥240 音符**） |

> **选曲避重提醒**：不要与已有 6 门微课程（`course-beyer-op101-15`、`course-beyer-op101-66`、`course-czerny-op599-11`、`course-burgmuller-op100-1`、`course-burgmuller-op100-2`、`course-bach-bwv847`）重复，保持主曲库 30 首与教材 6 首互不重叠！

### `.mxl` 资产规范
- 全部落盘在 `public/scores/builtin-<slug>.mxl`（如 `builtin-schumann-traumerei.mxl`、`builtin-liszt-liebestraum-3.mxl` 等，语义清晰）；
- 每份 `.mxl` 必须经过校验脚本核对：
  1. 正常解压提取 MusicXML 且单文件体积合理（不触发 10MB 上限、压缩率正常）；
  2. `parseMusicXml()` 零报错、无越界非法音符、左右手均非空；
  3. OSMD 渲染校验（能正常解析出五线谱与简谱、调号与拍号准确，避免缺失 `<divisions>` 或空谱）。

---

## 2. 模块 B：15 张专属 CC0 名画黑胶封面（`public/covers/builtin-<slug>.webp`）

- **来源**：Art Institute of Chicago Public Domain API（`https://api.artic.edu/api/v1/artworks/search` + IIIF 公开图源，`is_public_domain: true` / CC0 1.0）；
- **画面质量硬标准**：
  1. 15 幅新画作彼此不重复，且与现有 15 张封面不重复；按时代/画派与音乐情绪搭配（巴洛克静物/风景、古典主义宫廷/田园、浪漫主义夜色/海景/花艺、印象派光影）；
  2. 统一处理为 **`512×512` 满铺正方形 `.webp`**（采用 center-crop 铺满，避开带白边框或椭圆形画框的作品；保存前校验四角像素绝非纯白边框），单张控制在 ~15–35 KB；
  3. 记录每张画作的准确「画家 — 画作名 (年份) · Art Institute of Chicago (CC0)」，同步写入 `score-catalog.ts` 的 `coverCredit` 与 `CREDITS.md` / `public/CREDITS.md`。

---

## 3. 模块 C：目录数据、乐段书签、缓存配置与文案同步

- **涉及文件**：
  - `src/data/score-catalog.ts`
  - `vite.config.ts`
  - `CREDITS.md`、`public/CREDITS.md`、`public/THIRD_PARTY_NOTICES.txt`
  - `README.md`、`docs/dev-history/README.md`
  - `src/config/app.ts`、`package.json`
- **改造要求**：
  1. **`src/data/score-catalog.ts`**：
     - 将 15 首新曲按难度升序（Lv.1 → Lv.5）完整加入 `BUILTIN_SCORE_CATALOG`（总数精确为 **`30`**）；
     - 每首均提供完整双语字段（`title` / `titleEn`、`composer` / `composerEn`、`era`、`difficultyLevel`、`difficultyLabelZh` / `difficultyLabelEn`、`measures` 精确等于解析值、`targetBpm`、`estimatedSec`、`keyLabel`、`timeSignatureLabel`、`techniquesZh` / `techniquesEn`、`descriptionZh` / `descriptionEn`、`mxlUrl`、`coverUrl`、`coverAccent` 提取自封面主色调、`opusCode`、`coverCredit`）；
     - 每首配置 **2–4 个有教学意义的 `sections` 乐段书签**（带独立 `difficultyLevel`、`recommendedSpeedRatio`、`focusHintZh` / `focusHintEn`，且边界 `1 <= startMeasure <= endMeasure <= measures` 严格精确）。
  2. **`vite.config.ts` Workbox 缓存余量升级**：
     - 将 `orange-music-local-scores-v1` 与 `orange-music-local-covers-v1` 的 `maxEntries` 从 `64` 提升至 **`128`**（36 份 `.mxl` + 30 张 `.webp` 全量离线预缓存无压力，并为后续继续扩充留足空间）；
     - 保持 `globPatterns` 涵盖 `mxl` 与 `webp`，确保全部 30 首主曲目 + 6 门教材 + 30 张封面开箱即离线可用。
  3. **保持首页精选横拉条（`curated-rails.ts`）克制为 5 首**：
     - 移动端首页精选横向轨道（`CuratedRail.vue`）继续严格保持每行 5 首推荐 + 末尾跳转全部曲库（不破坏既有 5 首精选体验，可选将部分最有代表性的新名曲如《爱之梦》《梦幻曲》替换或保留原 5 首，只要单测同步即可）。
  4. **同步文档与合规清单**：
     - `CREDITS.md` 与 `public/CREDITS.md` 补全全部 15 首新曲目的实际仓库来源与许可状态，以及 15 张新 AIC CC0 名画署名；
     - `README.md` 同步更新为 `v1.0.2` 与「30 首名画馆藏完整古典曲目（Lv.1–Lv.5 每级 5–7 首）」。

---

## 4. 模块 D：测试断言升级与超时适配

- **涉及文件**：
  - `tests/v03-scores-masterworks.spec.ts`
  - `tests/v04-courses-and-polish.spec.ts`
  - `tests/v04-curated-home-and-craft.spec.ts`
  - `tests/v102-repertoire-expansion.spec.ts`（新建）
- **改造要求**：
  1. 更新既有测试中写死 `15` 首的断言与大循环解析超时：
     - `tests/v04-courses-and-polish.spec.ts:165`：`expect(BUILTIN_SCORE_CATALOG).toHaveLength(15)` → `expect(BUILTIN_SCORE_CATALOG.length).toBeGreaterThanOrEqual(30)`，并给全库解析用例适当提高超时至 `60_000`（防止 30 首 `.mxl` 在 jsdom 中解析触发默认超时）；
     - `tests/v04-curated-home-and-craft.spec.ts:34`：`expect(BUILTIN_SCORE_CATALOG).toHaveLength(15)` → `expect(BUILTIN_SCORE_CATALOG.length).toBeGreaterThanOrEqual(30)`；
     - `tests/v03-scores-masterworks.spec.ts:71`：测试 1 超时从 `20_000` 提至 `60_000`。
  2. 新增 `tests/v102-repertoire-expansion.spec.ts`：
     - 断言 `BUILTIN_SCORE_CATALOG.length === 30`；
     - 断言 5 个难度等级数量精确满足最低门槛：`Lv.1 >= 5`、`Lv.2 >= 5`、`Lv.3 >= 6`、`Lv.4 >= 7`、`Lv.5 >= 7`；
     - 断言全部 30 首的 `id`、`mxlUrl`、`coverUrl` 唯一不重复，且 30 张 `.webp` 封面全部落盘、非空且通过 WebP RIFF 文件头校验；
     - 断言 `CREDITS.md` 与 `public/CREDITS.md` 同步一致且包含全部 30 个封面文件名与 `.mxl` 文件名。

---

## 5. 验收与自检清单（开发完成必须全部执行并汇报实证）

1. **构建、门禁与全量单测**：
   - `npm run test` 全绿（汇报总测试文件数、总用例数、总耗时，确认 30 首 `.mxl` 解析 + 书签 + 音域全绿）；
   - `npm run build` 零错误通过，核对 `dist/assets/*.woff = 0`、`dist/scores/` 含 36 个 `.mxl`、`dist/covers/` 含 30 个 `.webp`、`dist/` 含合规文件、根目录整洁无临时抓取脚本。
2. **真实浏览器实测（`npm run preview`）**：
   - **桌面 1440×900 & 手机 390×844**：
     - 曲馆按 Lv.1 / Lv.2 / Lv.3 / Lv.4 / Lv.5 逐一筛选：确认每个等级曲目数分别为 `5 / 5 / 6 / 7 / 7`，全部 30 张名画封面无加载失败、无椭圆白边灰角、2 行标题清晰可读；
     - 每个难度等级随机抽 1 首新增曲目点进 `/practice` 实测渲染五线谱（双段同屏完整显示）、简谱、瀑布流与模拟演示播放均正常流畅、控制台 0 报错；
     - 离线实测：刷新缓存后切 Offline，随机打开 1 首新增曲目确认乐谱与封面均可离线正常渲染。

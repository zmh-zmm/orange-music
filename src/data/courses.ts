import type { ScoreDifficultyLevel } from './score-catalog';

export type CourseTierId = 'starter' | 'intermediate' | 'mastery';

export interface CourseLessonItem {
  /** 既有 stage-1..stage-9 保留原 ID，新教材使用 lesson-* */
  id: string;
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
  /** 可选：若是大师专题课指向某首长曲的特定乐段，附带 sectionId */
  sectionId?: string;
  /** 建议起手速度倍率（如 0.7 / 0.75 / 0.85 / 1.0） */
  recommendedSpeedRatio?: number;
  estimatedMinutes: number;
  /** 课程专属教材 .mxl 路径 */
  mxlUrl?: string;
  /** 教材所属作曲家署名（用于加载解析展示） */
  composerZh?: string;
  composerEn?: string;
}

export interface CourseModule {
  id: string;
  tierId: CourseTierId;
  tierLabelZh: string;
  tierLabelEn: string;
  /** 课程外层总罗马等级 */
  difficultyLevel: ScoreDifficultyLevel;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  accentHex: string;
  coverCode: string;
  lessons: CourseLessonItem[];
}

export const COURSES_CATALOG: CourseModule[] = [
  {
    id: 'course-keyboard-foundations',
    tierId: 'starter',
    tierLabelZh: 'I–II · 入门与基础课程',
    tierLabelEn: 'I–II · Foundations & Basics',
    difficultyLevel: 1,
    titleZh: '键盘基础与五指独立',
    titleEn: 'Keyboard Foundations & Finger Control',
    summaryZh: '从零建立自然手型与五指落键独立性，掌握 C / G 大调指位并完成第一首双手小曲。',
    summaryEn: 'Build natural hand arch and 5-finger independence across C & G major into your first two-hand melody.',
    accentHex: '#2E7D5B',
    coverCode: 'COURSE 01',
    lessons: [
      {
        id: 'stage-1-five-finger',
        titleZh: 'C大调五指位独立训练',
        titleEn: 'C Major 5-Finger Independence',
        subtitleZh: '克服四五指粘连，稳定四四拍垂直落键节奏',
        subtitleEn: 'Eliminate ring/pinky tension with centered vertical finger drops',
        difficultyLevel: 1,
        focusSkillZh: '五指原位 · 四分音符',
        focusSkillEn: '5-Finger C · Quarter Notes',
        prepTipsZh: [
          '右手 1–5 指轻放 C4–G4，左手 5–1 指放 C3–G3，保持掌关节微拱。',
          '无名指与小指抬指勿过高，靠指尖自然重力而非手腕下压发声。',
          '建议先用 90% 速度配合视觉节拍确认每拍落点对齐。',
        ],
        prepTipsEn: [
          'Place RH 1–5 on C4–G4 and LH 5–1 on C3–G3 with a gently rounded arch.',
          'Drop ring and pinky fingers from knuckle weight without pressing the wrist.',
          'Begin at 90% tempo to lock beat alignment before speeding up.',
        ],
        scoreId: 'stage-1-five-finger',
        recommendedSpeedRatio: 0.9,
        estimatedMinutes: 5,
      },
      {
        id: 'stage-2-five-finger-g',
        titleZh: 'G大调五指镜像协调',
        titleEn: 'G Major Mirror Coordination',
        subtitleZh: '移调至 G 大调，建立黑键与双手同步呼吸意识',
        subtitleEn: 'Transpose hand posture to G major with steady two-hand mirror symmetry',
        difficultyLevel: 1,
        focusSkillZh: 'G大调移位 · 镜像对称',
        focusSkillEn: 'G Major Shift · Symmetry',
        prepTipsZh: [
          '双手整体右移至 G4–D5 与 G3–D4，肩肘放松勿向右侧紧绷。',
          '五指位上行到高音转折时提前预备大拇指收拢动作。',
          '感受左右手同向与反向音阶的清晰拍感同步。',
        ],
        prepTipsEn: [
          'Shift both hands cleanly to G3–D4 and G4–D5 with relaxed shoulders.',
          'Keep upper transitions smooth without twisting wrists outward.',
          'Focus on crisp simultaneous unison release on long note endings.',
        ],
        scoreId: 'stage-2-five-finger-g',
        recommendedSpeedRatio: 0.9,
        estimatedMinutes: 6,
      },
      {
        id: 'stage-3-twinkle',
        titleZh: '小星星变奏入门（C大调）',
        titleEn: 'Twinkle Twinkle Variations',
        subtitleZh: '将五指控制转化为完整旋律歌唱与左手伴奏配合',
        subtitleEn: 'Apply five-finger balance to your first complete classical theme',
        difficultyLevel: 2,
        focusSkillZh: '双手分句 · 主副音量',
        focusSkillEn: 'Two-Hand Phrasing · Balance',
        prepTipsZh: [
          '右手主题旋律略高于左手二分伴奏声部，拉开主次层次。',
          '每 2 小节呼吸抬腕一次，避免机械式一字一顿敲击。',
          '先按 85% 慢速顺完 8 小节分句，再切原速进入无声盲测。',
        ],
        prepTipsEn: [
          'Let RH melody sing slightly brighter than gentle LH half-note chords.',
          'Lift wrists softly between 2-bar phrases instead of chopping notes.',
          'Warm up at 85% speed before taking the full-tempo blind test.',
        ],
        scoreId: 'stage-3-twinkle',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 8,
      },
    ],
  },
  {
    id: 'course-beyer-101',
    tierId: 'starter',
    tierLabelZh: 'I–II · 入门与基础课程',
    tierLabelEn: 'I–II · Foundations & Basics',
    difficultyLevel: 2,
    titleZh: '拜厄古典入门精选 · Op.101',
    titleEn: 'Beyer Classical Foundations · Op.101',
    summaryZh: '精选拜厄 Op.101 公版原谱双手练习与《欢乐颂》主题，系统打通八分拍型与 G 大调黑键。',
    summaryEn: 'Authentic Beyer Op. 101 two-hand studies paired with Ode to Joy for 6/8 flow and G-major F#.',
    accentHex: '#3B6E8C',
    coverCode: 'OP.101',
    lessons: [
      {
        id: 'lesson-beyer-15',
        titleZh: '拜厄 Op.101 No.15 · 双手平稳接力',
        titleEn: 'Beyer Op.101 No.15 · Steady Touch',
        subtitleZh: '24 小节古典纯正五指位双手连奏与休止符呼吸训练',
        subtitleEn: '24-measure classical study for clean legato transfers and rests',
        difficultyLevel: 1,
        focusSkillZh: '拜厄原谱 · 连奏呼吸',
        focusSkillEn: 'Beyer Original · Legato',
        prepTipsZh: [
          '全曲 24 小节 C 大调 4/4 拍，音区集中在 C3–G4 舒适区间。',
          '左右手交替接力时，一只手离开前另一只手才落键，忌同时拖泥带水。',
          '留意小节末休止符彻底离键，听清安静的留白。',
        ],
        prepTipsEn: [
          '24 bars in C major (4/4), centered comfortably across C3–G4.',
          'Release the outgoing hand right as the incoming phrase drops cleanly.',
          'Observe bar-end rests strictly with calm wrist lift.',
        ],
        scoreId: 'course-beyer-op101-15',
        mxlUrl: '/scores/course-beyer-op101-15.mxl',
        composerZh: 'Ferdinand Beyer（Op.101 No.15，Public Domain）',
        composerEn: 'Ferdinand Beyer (Op.101 No.15, Public Domain)',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 8,
      },
      {
        id: 'lesson-beyer-66',
        titleZh: '拜厄 Op.101 No.66 · C大调小快板',
        titleEn: 'Beyer Op.101 No.66 · Allegretto',
        subtitleZh: '20 小节 6/8 拍摇曳圆舞感与双手八分音符配合',
        subtitleEn: '20-measure 6/8 Allegretto building flowing eighth-note pulse',
        difficultyLevel: 2,
        focusSkillZh: '6/8拍律动 · 八分跑动',
        focusSkillEn: '6/8 Meter · Flowing 8ths',
        prepTipsZh: [
          '6/8 拍以「一大拍含三小拍」感受摇曳感（1 重、4 次重），勿弹成 6 个僵硬重音。',
          '右手三度跳进后迅速贴回指位，左手维持轻松分解托底。',
          '建议先用 85% 速度练匀每一小节六拍流动性。',
        ],
        prepTipsEn: [
          'Feel 6/8 in two gentle swings per bar (beats 1 and 4), never 6 heavy taps.',
          'Keep LH chordal support buoyant under agile RH eighth-note lines.',
          'Start at 85% tempo to unify smooth 6-eighth grouping.',
        ],
        scoreId: 'course-beyer-op101-66',
        mxlUrl: '/scores/course-beyer-op101-66.mxl',
        composerZh: 'Ferdinand Beyer（Op.101 No.66，Public Domain）',
        composerEn: 'Ferdinand Beyer (Op.101 No.66, Public Domain)',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 9,
      },
      {
        id: 'lesson-ode-to-joy',
        titleZh: '贝多芬《欢乐颂》G大调入门变奏',
        titleEn: 'Beethoven Ode to Joy (G Major)',
        subtitleZh: '攻克单升记号 F# 黑键定位与第 9 小节切分重音',
        subtitleEn: 'Master the G-major F# sharp key and mid-phrase syncopated bridge',
        difficultyLevel: 1,
        focusSkillZh: 'G大调黑键 F# · 歌唱乐句',
        focusSkillEn: 'G Major F# · Singable Line',
        prepTipsZh: [
          '弹前先触碰 F#4 黑键建立空间位置记忆，勿临场低头急找。',
          '前 8 小节平稳大乐句一气呵成，第 9 小节切分处稳住左手拍子。',
          '可先打开 A-B 选段单练第 9–17 小节过渡段再合全曲。',
        ],
        prepTipsEn: [
          'Map F#4 by touch before starting so sharp notes never cause hesitation.',
          'Shape bars 1–8 in broad 4-bar phrases, keeping LH rock-steady at bar 9.',
          'Use A-B loop over bars 9–17 first if the syncopated turn catches.',
        ],
        scoreId: 'builtin-ode-to-joy',
        recommendedSpeedRatio: 0.9,
        estimatedMinutes: 6,
      },
    ],
  },
  {
    id: 'course-czerny-velocity',
    tierId: 'intermediate',
    tierLabelZh: 'III · 进阶技巧与抒情小品',
    tierLabelEn: 'III · Technique & Lyrical Etudes',
    difficultyLevel: 3,
    titleZh: '音阶跑动与流畅触键 · 车尔尼 599',
    titleEn: 'Scale Agility & Touch · Czerny Op.599',
    summaryZh: '攻克大拇指穿指转位、三和弦宽把位琶音与车尔尼 Op.599 No.11，培养干净利落的古典颗粒感。',
    summaryEn: 'Master thumb-under scale turns, arpeggio shifts, and Czerny Op.599 No.11 for crisp classical clarity.',
    accentHex: '#B45309',
    coverCode: 'OP.599',
    lessons: [
      {
        id: 'stage-4-scale',
        titleZh: 'C大调音阶穿指与跑动',
        titleEn: 'C Major Scale & Thumb-Under Turns',
        subtitleZh: '打通 1–3 指大拇指暗渡穿指与手臂横向平滑移动',
        subtitleEn: 'Smooth thumb-under crossover mechanics and relaxed forearm glide',
        difficultyLevel: 2,
        focusSkillZh: '音阶穿指 · 八分跑动',
        focusSkillEn: 'Thumb Turn · 8th Scales',
        prepTipsZh: [
          '三指落下瞬间大拇指即提前准备向内横移至 F 键上方，绝不抬肘翻手腕。',
          '保持八分音符前后颗粒等长，避免穿指那一音突然重响或停顿。',
          '先用 85% 速度练透上行与下行的手臂横向平移。',
        ],
        prepTipsEn: [
          'Tuck the thumb silently behind finger 3 before the shift—never twist the elbow.',
          'Listen for uniform 8th-note volume so the thumb crossing never accents harshly.',
          'Drill at 85% speed until ascending and descending turns match.',
        ],
        scoreId: 'stage-4-scale',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 7,
      },
      {
        id: 'stage-5-arpeggio',
        titleZh: '三和弦分解琶音流畅度',
        titleEn: 'Triad Broken Arpeggio Flow',
        subtitleZh: 'I–IV–V–I 宽把位扩展手位，建立柔软手腕横向呼吸',
        subtitleEn: 'Expand relaxed hand span smoothly across I–IV–V–I harmonic arpeggios',
        difficultyLevel: 2,
        focusSkillZh: '分解琶音 · 手腕画圆',
        focusSkillEn: 'Broken Triads · Wrist Arc',
        prepTipsZh: [
          '手掌跟随琶音方向顺势微倾移动，勿死撑张开五指产生肌肉酸痛。',
          '注意最高音折返拍点轻巧弹性，不要重砸顶部音。',
          '先 85% 慢速感知每组和弦手型提前整体就位。',
        ],
        prepTipsEn: [
          'Let the wrist glide smoothly toward the next chord tone rather than stretching stiffly.',
          'Keep top pivot notes light and buoyant before descending.',
          'Practice at 85% tempo to shape each chord grip in advance.',
        ],
        scoreId: 'stage-5-arpeggio',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 8,
      },
      {
        id: 'lesson-czerny-599-11',
        titleZh: '车尔尼 Op.599 No.11 · 流畅五指跑动',
        titleEn: 'Czerny Op.599 No.11 · Finger Fluency',
        subtitleZh: '16 小节经典双手交替颗粒均匀训练，克服弱指拖拍',
        subtitleEn: '16-bar classical velocity study sharpening even finger articulation',
        difficultyLevel: 3,
        focusSkillZh: '车尔尼原谱 · 颗粒均匀',
        focusSkillEn: 'Czerny Op.599 · Even Touch',
        prepTipsZh: [
          '全曲 16 小节 C 大调 4/4 拍，右手承担大量连续五指上行与转折跑动。',
          '指尖触键短促有力而手背平缓安静，体会如珍珠滚过琴键的干脆。',
          '强烈建议按 80%（约 72 BPM）定速起步，零错音后再推至原速。',
        ],
        prepTipsEn: [
          '16 bars in C major focusing on clean, even right-hand passagework.',
          'Keep knuckles poised with crisp fingertip release and calm wrists.',
          'Begin at 80% speed (~72 BPM) until all passages sound pearl-even.',
        ],
        scoreId: 'course-czerny-op599-11',
        mxlUrl: '/scores/course-czerny-op599-11.mxl',
        composerZh: 'Carl Czerny（Op.599 No.11，Public Domain）',
        composerEn: 'Carl Czerny (Op.599 No.11, Public Domain)',
        recommendedSpeedRatio: 0.8,
        estimatedMinutes: 10,
      },
    ],
  },
  {
    id: 'course-burgmuller-lyric',
    tierId: 'intermediate',
    tierLabelZh: 'III · 进阶技巧与抒情小品',
    tierLabelEn: 'III · Technique & Lyrical Etudes',
    difficultyLevel: 3,
    titleZh: '布格缪勒旋律与和声律动 · Op.100',
    titleEn: 'Burgmüller Op.100 · Melody & Harmony',
    summaryZh: '融合和弦律动、布格缪勒《坦诉》《阿拉伯风格曲》与《G大调小步舞曲》，从技巧走向音乐表现力。',
    summaryEn: 'Bridge modern chord pulse with Burgmüller Op.100 La Candeur, Arabesque, and Bach Minuet in G.',
    accentHex: '#9A3412',
    coverCode: 'OP.100',
    lessons: [
      {
        id: 'stage-7-chord-rhythm',
        titleZh: '流行柱式和弦律动（I-vi-IV-V）',
        titleEn: 'Pop Chord Groove (I-vi-IV-V)',
        subtitleZh: '建立现代钢琴伴奏最核心的柱式和弦重心与齐奏精度',
        subtitleEn: 'Build crisp rhythmic chord grips and balanced pop accompaniment weight',
        difficultyLevel: 2,
        focusSkillZh: '柱式和弦 · 节拍重心',
        focusSkillEn: 'Block Chords · Groove',
        prepTipsZh: [
          '和弦多音必须靠指尖垫肉整齐同时落地，忌弹成参差不齐的“假琶音”。',
          '更换 I-vi-IV-V 和弦时仅最小幅度调整手指跨度。',
          '以 90% 速度跟上稳定节拍呼吸，弹完立即切入 88 BPM 原速。',
        ],
        prepTipsEn: [
          'Voice all chord tones strictly together without accidental rolling.',
          'Minimize lateral hand hops when shifting between I–vi–IV–V shapes.',
          'Lock into 90% tempo first before stepping up to full 88 BPM.',
        ],
        scoreId: 'stage-7-chord-rhythm',
        recommendedSpeedRatio: 0.9,
        estimatedMinutes: 8,
      },
      {
        id: 'stage-8-f-arpeggio',
        titleZh: 'F大调 3/4 拍抒情分解琶音',
        titleEn: 'F Major 3/4 Lyrical Arpeggio',
        subtitleZh: '适应降 B 调号与三拍子圆舞曲呼吸，打造温润音色',
        subtitleEn: 'Shape singing 3/4 phrasing across F major’s Bb key signature',
        difficultyLevel: 3,
        focusSkillZh: '降号调 Bb · 3/4呼吸',
        focusSkillEn: 'F Major Bb · 3/4 Flow',
        prepTipsZh: [
          '时刻记住调号中的 Bb 黑键位置，左手指位保持柔顺画弧。',
          '第 1 拍低音略作自然延留呼吸，第 2–3 拍分解轻收。',
          '先用 85% 慢速熟悉 F 大调和声色彩转换。',
        ],
        prepTipsEn: [
          'Keep Bb black keys anchored mentally before each ascending pattern.',
          'Give beat 1 bass a warm center, tapering beats 2 and 3 softly.',
          'Start at 85% speed to absorb the warm F-major resonance.',
        ],
        scoreId: 'stage-8-f-arpeggio',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 8,
      },
      {
        id: 'lesson-burgmuller-candeur',
        titleZh: '布格缪勒 Op.100 No.1 《坦诉》',
        titleEn: 'Burgmüller Op.100 No.1 · La Candeur',
        subtitleZh: '38 小节经典抒情练习曲，右手高声部歌唱与左手轻巧伴奏平衡',
        subtitleEn: '38-bar signature lyrical study balancing singing upper phrases over buoyant chords',
        difficultyLevel: 3,
        focusSkillZh: '抒情连奏 · 强弱对比',
        focusSkillEn: 'Lyrical Legato · Dynamics',
        prepTipsZh: [
          '全曲 38 小节明朗坦率，左手每小节轻巧落稳后立刻放松。',
          '右手三四拍上行旋律需唱出饱满弧线，切忌被左手伴奏盖过声音。',
          '按 80% 慢速顺透 A/B 乐段收束呼吸，注意重复结构走向。',
        ],
        prepTipsEn: [
          '38 bars of bright, candid melody: keep LH strokes light and brief.',
          'Shape rising RH arcs cleanly above gentle accompaniment.',
          'Begin at 80% speed to lock all lyrical phrase endings.',
        ],
        scoreId: 'course-burgmuller-op100-1',
        mxlUrl: '/scores/course-burgmuller-op100-1.mxl',
        composerZh: 'F. Burgmüller（Op.100 No.1，Public Domain）',
        composerEn: 'F. Burgmüller (Op.100 No.1, Public Domain)',
        recommendedSpeedRatio: 0.8,
        estimatedMinutes: 12,
      },
      {
        id: 'lesson-burgmuller-arabesque',
        titleZh: '布格缪勒 Op.100 No.2 《阿拉伯风格曲》',
        titleEn: 'Burgmüller Op.100 No.2 · Arabesque',
        subtitleZh: '55 小节灵动小调十六分跑动，左右手敏捷短促对话',
        subtitleEn: '55-bar energetic minor etude alternating rapid 16th flourishes between hands',
        difficultyLevel: 3,
        focusSkillZh: '高速十六分 · 手部对答',
        focusSkillEn: '16th Flourishes · Staccato',
        prepTipsZh: [
          '开篇左手柱式和弦要极短促干脆，为右手奔涌的十六分音符腾出空间。',
          '中段换左手奏出流畅十六分波浪时，注意低音清晰度不糊作一团。',
          '推荐 75% 起手慢练，稳住 2/4 拍灵动颗粒再加速冲刺。',
        ],
        prepTipsEn: [
          'Keep opening LH chords crisp and detached to clear space for RH 16th surges.',
          'When LH takes over the sweeping 16th turns mid-piece, stay articulate.',
          'Start at 75% tempo to lock razor-sharp 2/4 clarity before pushing speed.',
        ],
        scoreId: 'course-burgmuller-op100-2',
        mxlUrl: '/scores/course-burgmuller-op100-2.mxl',
        composerZh: 'F. Burgmüller（Op.100 No.2，Public Domain）',
        composerEn: 'F. Burgmüller (Op.100 No.2, Public Domain)',
        recommendedSpeedRatio: 0.75,
        estimatedMinutes: 12,
      },
      {
        id: 'stage-6-minuet',
        titleZh: 'G大调小步舞曲（经典主题）',
        titleEn: 'Minuet in G Major (Classic Theme)',
        subtitleZh: '巴洛克优雅三拍子双声部对位，检验声部线条独立能力',
        subtitleEn: 'Elegant 3/4 Baroque two-voice counterpoint balancing melody and bass',
        difficultyLevel: 2,
        focusSkillZh: '巴洛克对位 · 3/4舞曲',
        focusSkillEn: 'Baroque Voices · 3/4 Pulse',
        prepTipsZh: [
          '将右手颗粒清晰的跳音与左手连贯的走向明显区分开来。',
          '3/4 拍不拖泥带水，小节线第一拍微沉即轻巧弹起。',
          '熟练后可去「乐曲」馆藏挑战 32 小节完整 A/B 乐段版。',
        ],
        prepTipsEn: [
          'Contrast crisp baroque RH phrasing against smooth stepwise LH lines.',
          'Keep 3/4 meter buoyant with a gentle emphasis on beat 1.',
          'Once fluent, challenge the full 32-bar version in the Repertoire tab.',
        ],
        scoreId: 'stage-6-minuet',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 10,
      },
    ],
  },
  {
    id: 'course-baroque-sonata',
    tierId: 'mastery',
    tierLabelZh: 'IV–V · 大师专题精研',
    tierLabelEn: 'IV–V · Masterwork Seminars',
    difficultyLevel: 4,
    titleZh: '巴洛克复调与古典奏鸣曲',
    titleEn: 'Baroque Polyphony & Classical Sonata',
    summaryZh: '从巴赫 BWV 846 到 BWV 847 c小调前奏曲、莫扎特 K.545 呈示部与《致爱丽丝》C段 32 分风暴攻坚。',
    summaryEn: 'Advance through Bach BWV 846 & 847, Mozart K.545 Exposition, and Für Elise Section C 32nd-note storms.',
    accentHex: '#C2410C',
    coverCode: 'BWV·SON',
    lessons: [
      {
        id: 'lesson-bach-prelude-c',
        titleZh: '巴赫《C大调前奏曲 BWV 846》',
        titleEn: 'Bach Prelude in C Major BWV 846',
        subtitleZh: '平均律第一首 34 小节完整和声流动，极简颗粒平均度训练',
        subtitleEn: 'Complete 34-bar WTC Book I Prelude developing calm broken-chord resonance',
        difficultyLevel: 3,
        focusSkillZh: '分解和弦 · 和声走向',
        focusSkillEn: 'WTC Arpeggios · Voicing',
        prepTipsZh: [
          '左手先入为主稳住前两拍十六分底音，右手其余五音轻轻接过均匀上行。',
          '切忌弹得平直机械，注意 34 小节内逐渐紧张又释然的和声色彩起伏。',
          '先用 85% 速度练净转调减七和弦处的无缝指法换位。',
        ],
        prepTipsEn: [
          'Anchor the first two LH tones gently while RH flows seamlessly upward.',
          'Listen for harmonic color shifts across the 34-bar progression.',
          'Rehearse at 85% tempo to smooth every diminished-chord shift.',
        ],
        scoreId: 'builtin-bach-prelude-c',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 10,
      },
      {
        id: 'lesson-bach-bwv847',
        titleZh: '巴赫《c小调前奏曲 BWV 847》',
        titleEn: 'Bach Prelude in C Minor BWV 847',
        subtitleZh: '平均律第一册第 2 首 38 小节（1125 音），双手恒动 16 分对称织体',
        subtitleEn: '38-measure (1,125-note) WTC perpetual-motion study for razor-sharp two-hand parity',
        difficultyLevel: 4,
        focusSkillZh: '巴赫恒动 · 双手对称',
        focusSkillEn: 'Perpetual 16ths · Parity',
        prepTipsZh: [
          '全曲 38 小节密集双手十六分音型对称运行，三降号（Bb/Eb/Ab）需先熟记。',
          '指尖保持贴键爆发力与均匀度，左手不可弱于右手，追求两手同步如一架钢琴。',
          '强烈推荐 70% 起手慢练，用手指内劲而非前臂硬推。',
        ],
        prepTipsEn: [
          '38 bars of symmetric 16ths across 3 flats (Bb, Eb, Ab)—keep both hands equally crisp.',
          'Play close to the keys with compact finger energy rather than heavy arms.',
          'Start strictly at 70% speed until hands lock like clockwork.',
        ],
        scoreId: 'course-bach-bwv847',
        mxlUrl: '/scores/course-bach-bwv847.mxl',
        composerZh: 'Johann Sebastian Bach（WTC Book I, BWV 847）',
        composerEn: 'Johann Sebastian Bach (WTC Book I, BWV 847)',
        recommendedSpeedRatio: 0.7,
        estimatedMinutes: 15,
      },
      {
        id: 'lesson-mozart-k545',
        titleZh: '莫扎特 K.545 呈示部（M1–28）',
        titleEn: 'Mozart Sonata K.545 Exposition (M1–28)',
        subtitleZh: '精选奏鸣曲呈示部 A-B 循环精炼：颗粒音阶跑动与轻盈阿尔贝蒂低音',
        subtitleEn: 'Focused A-B Exposition drill pairing pearly 16th-note runs with airy Alberti bass',
        difficultyLevel: 4,
        focusSkillZh: '古典奏鸣曲 · 阿尔贝蒂',
        focusSkillEn: 'Classical Sonata · Alberti',
        prepTipsZh: [
          '已自动为你锁定 M1–28 呈示部区间并设为 75% 慢速起手。',
          '左手阿尔贝蒂分解伴奏音量减半、贴键轻弹，让右手 C 大调音阶像露珠一样晶莹。',
          '第 5–10 小节连续音阶上下行转指务必做到无重音痕迹。',
        ],
        prepTipsEn: [
          'Auto-locks M1–28 Exposition loop at 75% starting speed.',
          'Keep LH Alberti accompaniment whisper-light beneath sparkling RH scales.',
          'Smooth out thumb crossovers in bars 5–10 with zero bump.',
        ],
        scoreId: 'builtin-mozart-k545',
        sectionId: 'sec-k545-exp',
        recommendedSpeedRatio: 0.75,
        estimatedMinutes: 14,
      },
      {
        id: 'stage-9-elise',
        titleZh: '致爱丽丝 · 主题精选巩固',
        titleEn: 'Für Elise · Theme Mastery',
        subtitleZh: '巩固 3/8 拍双手交替接力与精致主题分句，准备攻克 C 段难关',
        subtitleEn: 'Polish crisp 3/8 hand-offs and main phrasing before the C-section storm',
        difficultyLevel: 3,
        focusSkillZh: '3/8拍主题 · 双手交替',
        focusSkillEn: '3/8 Theme · Hand Handoff',
        prepTipsZh: [
          '双手六连十六分分解琶音接力时，耳朵紧盯旋律线连贯不断层。',
          'E–D# 半音摇曳轻盈贴键，不要用重音砸响每个小节起音。',
          '达到 4★+ 后继续下面《C 段 32 分风暴》攻克完整版难点。',
        ],
        prepTipsEn: [
          'Listen for one seamless line across the LH-to-RH arpeggio handoff.',
          'Keep the E–D# oscillation silky and light rather than heavy.',
          'Once comfortable, tackle the C-Section 32nd-note storm next.',
        ],
        scoreId: 'stage-9-elise',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 12,
      },
      {
        id: 'lesson-elise-c-storm',
        titleZh: '《致爱丽丝》C段 32分音符风暴攻克（M61–83）',
        titleEn: 'Für Elise · Section C 32nd-Note Storm',
        subtitleZh: '直击完整版最难高潮段落（M61–83）：70% 慢速攻克左手同音脉冲与半音急降',
        subtitleEn: 'Targeted A-B drill for bars 61–83: relax repeated bass A pulses and tame chromatic 32nds',
        difficultyLevel: 4,
        focusSkillZh: '32分风暴 · 乐段精攻',
        focusSkillEn: '32nd Runs · Section Drill',
        prepTipsZh: [
          '点击开练即锁定《致爱丽丝》完整版 M61–83 区间并设好 70% 慢速。',
          '左手连续低音 A 反复靠指尖弹性换指，手腕始终保持微动减压。',
          '半音阶急降下行先拆准每拍重音落点，稳扎稳打后再提速至 100%。',
        ],
        prepTipsEn: [
          'Launches directly into Für Elise M61–83 A-B loop at 70% speed.',
          'Keep LH repeated low-A chords elastic with gentle wrist release.',
          'Anchor chromatic 32nd descents onto beat accents before speeding up.',
        ],
        scoreId: 'builtin-elise',
        sectionId: 'sec-elise-c',
        recommendedSpeedRatio: 0.7,
        estimatedMinutes: 12,
      },
    ],
  },
  {
    id: 'course-romantic-masterworks',
    tierId: 'mastery',
    tierLabelZh: 'IV–V · 大师专题精研',
    tierLabelEn: 'IV–V · Masterwork Seminars',
    difficultyLevel: 5,
    titleZh: '浪漫与印象派长曲攻坚',
    titleEn: 'Romantic & Impressionist Masterworks',
    summaryZh: '按由浅入深分段路线逐个击破《月光第一乐章》《肖邦夜曲》《德彪西月光》与《月光第三乐章》。',
    summaryEn: 'Step-by-step section drills through Moonlight 1st, Chopin Nocturne, Clair de Lune, and Moonlight 3rd.',
    accentHex: '#7C2D12',
    coverCode: 'OP.27',
    lessons: [
      {
        id: 'lesson-moonlight-1-theme',
        titleZh: '贝多芬《月光第一乐章》引子与主题（M1–22）',
        titleEn: 'Moonlight 1st Mvt · Theme (M1–22)',
        subtitleZh: '学习同手双声部层次控制：四五指高音歌唱与内声部三连音轻声铺底',
        subtitleEn: 'Master dual-voice right-hand balance: singing top melody over serene inner triplets',
        difficultyLevel: 3,
        focusSkillZh: '双声部控制 · 三连音',
        focusSkillEn: 'Dual Voicing · Triplets',
        prepTipsZh: [
          '已自动聚焦 M1–22 引子主旋律乐段，85% 速度助你先稳住四升号指位。',
          '右手四五指略微主动站稳唱出高音，大二指只用极轻重量滑过三连音。',
          '打开琴房 M3「音乐厅」或「金色大厅」混响试弹，感受月色共鸣层次。',
        ],
        prepTipsEn: [
          'Focuses M1–22 Exposition at 85% speed to secure C#m 4-sharp grips.',
          'Lean subtly into top 4–5 melody fingers while triplets whisper underneath.',
          'Try Concert or Golden Hall reverb in Studio for spacious singing sustain.',
        ],
        scoreId: 'builtin-moonlight-1',
        sectionId: 'sec-m1-theme',
        recommendedSpeedRatio: 0.85,
        estimatedMinutes: 10,
      },
      {
        id: 'lesson-chopin-nocturne',
        titleZh: '肖邦《降E大调夜曲 Op.9 No.2》歌唱呈示段（M1–12）',
        titleEn: 'Chopin Nocturne Op.9 No.2 (M1–12)',
        subtitleZh: '攻克 12/8 拍左手宽跨步伴奏与右手美声歌唱般华彩长乐句',
        subtitleEn: 'Shape sweeping bel canto RH lines above wide 12/8 left-hand waltz strides',
        difficultyLevel: 4,
        focusSkillZh: '左手大跳 · 美声歌唱',
        focusSkillEn: 'Wide Strides · Cantabile',
        prepTipsZh: [
          '已锁定 M1–12 呈示段与 80% 起手速度，先单练左手从低音到柱式和弦盲跳。',
          '左手和弦不要重敲，想象大提琴拨弦伴奏温柔托起右手女高音旋律。',
          '装饰倚音轻松顺入主拍，切忌破坏 12/8 拍优雅摇摆感。',
        ],
        prepTipsEn: [
          'Locks M1–12 at 80% tempo; isolate wide LH leaps cleanly first.',
          'Keep LH accompaniment cushioned beneath long singing RH arcs.',
          'Let graceful ornaments float naturally inside the 12/8 sway.',
        ],
        scoreId: 'builtin-chopin-nocturne-eb',
        sectionId: 'sec-op9n2-1',
        recommendedSpeedRatio: 0.8,
        estimatedMinutes: 12,
      },
      {
        id: 'lesson-clair-arpeggio',
        titleZh: '德彪西《月光 Clair de Lune》琶音展开段（M27–36）',
        titleEn: 'Clair de Lune · Flowing Arpeggios (M27–36)',
        subtitleZh: '五降号 9/8 拍流动性大琶音攻克，训练印象派半音闪烁波光',
        subtitleEn: 'Conquer shimmering Un poco mosso 9/8 arpeggios in 5-flat Db major',
        difficultyLevel: 5,
        focusSkillZh: '印象派琶音 · 五降号',
        focusSkillEn: '9/8 Arpeggios · Db Major',
        prepTipsZh: [
          '锁定 M27–36 核心高难琶音段（75% 起手），推荐可先切至「双手简谱」梳理音高走向。',
          '双手十六分琶音在低音、中音、高音区间跨手接力时务必保持音量无缝过渡。',
          '切勿过度踩死踏板造成浑浊，按和声变化干脆换踏。',
        ],
        prepTipsEn: [
          'Locks core M27–36 arpeggios at 75% tempo; toggle Dual Jianpu anytime if 5 flats feel dense.',
          'Keep LH-to-RH arpeggio handoffs seamless with equal shimmering weight.',
          'Refresh sustain cleanly on harmonic shifts to prevent muddiness.',
        ],
        scoreId: 'builtin-clair-de-lune',
        sectionId: 'sec-cdl-2',
        recommendedSpeedRatio: 0.75,
        estimatedMinutes: 12,
      },
      {
        id: 'lesson-moonlight-3-exp',
        titleZh: '贝多芬《月光第三乐章》急板呈示部（M1–65）',
        titleEn: 'Moonlight 3rd Mvt · Presto Exposition (M1–65)',
        subtitleZh: '挑战 201 小节巅峰长曲第一步：暴风上行琶音爆发力与 70% 慢练耐力构建',
        subtitleEn: 'Step 1 of the 201-bar finale: volcanic rising arpeggios built cleanly at 70% tempo',
        difficultyLevel: 5,
        focusSkillZh: '暴风急板 · 长曲呈示部',
        focusSkillEn: 'Presto Storm · Exposition',
        prepTipsZh: [
          '锁定 M1–65 呈示部 A-B 循环并设 70% 起手慢速，彻底解决暴风琶音末音擦键。',
          '四拍上行琶音手腕要顺势画弧推进，最后两个爆发和弦果断下沉后瞬间放松。',
          '建议先分单手练熟再合手，耐力稳定后再向 164 BPM 原速发起冲击。',
        ],
        prepTipsEn: [
          'Auto-locks M1–65 Exposition loop at 70% tempo to prevent slips at storm peaks.',
          'Roll wrists forward smoothly up each arpeggio and release instantly after top chords.',
          'Practice hands separately first before building stamina toward full 164 BPM.',
        ],
        scoreId: 'builtin-moonlight-3',
        sectionId: 'sec-m3-exp',
        recommendedSpeedRatio: 0.7,
        estimatedMinutes: 15,
      },
    ],
  },
];

export interface CourseLookupMatch {
  course: CourseModule;
  lesson: CourseLessonItem;
}

export function findCourseLessonById(lessonId: string): CourseLookupMatch | null {
  for (const course of COURSES_CATALOG) {
    const lesson = course.lessons.find((l) => l.id === lessonId);
    if (lesson) {
      return { course, lesson };
    }
  }
  return null;
}

export function findCourseScoreAsset(scoreId: string): CourseLookupMatch | null {
  for (const course of COURSES_CATALOG) {
    const lesson = course.lessons.find((l) => l.scoreId === scoreId && Boolean(l.mxlUrl));
    if (lesson) {
      return { course, lesson };
    }
  }
  return null;
}

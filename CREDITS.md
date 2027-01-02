# Credits & Third-Party Notices / 致谢与第三方声明

> Copyright (c) 2026 Orange Music Contributors  
> Version: `v1.3.5` · Licensed under **GNU Affero General Public License v3.0 (AGPL-3.0)**

Orange Music stands on the shoulders of generous open-source communities and public-domain cultural archives.

## Audio Samples & Built-In DSP Engines / 本地真采样音源与内置声学合成

- **Salamander Grand Piano V3 — 192 kbps 3 Velocity Layers, Release & Pedal Samples** — Recorded and created by **Alexander Holm**, licensed under **Creative Commons Attribution 3.0 Unported (CC-BY 3.0)** ([License](https://creativecommons.org/licenses/by/3.0/)). Remastered locally from lossless FLAC ([sfzinstruments/SalamanderGrandPiano](https://github.com/sfzinstruments/SalamanderGrandPiano)) into 192 kbps 44.1 kHz stereo MP3 (head-trimmed `< 2ms` with LAME gapless headers): 29-point minor-third multi-samples across three high-contrast velocity layers (`soft`: `v3` / `medium`: `v9` / `loud`: `v15`), 6 damper-felt release samples (`release/C1.mp3`–`C6.mp3` from `rel4..rel64`), and damper pedal down-press resonance (`pedals/down.mp3` from `pedalD1.flac`).
- **Real Acoustic Hall Impulse Responses (`HybridReverb2-impulse-response-database`)** — Measured by **Prof. Dr.-Ing. Rainer Martin** and **Dr.-Ing. Christian Borß**, **Institute of Communication Acoustics, Ruhr Universität Bochum, Germany** ([Repository](https://github.com/jpcima/HybridReverb2-impulse-response-database)), licensed under **Creative Commons Attribution-ShareAlike 4.0 International (CC-BY-SA 4.0)** ([License](https://creativecommons.org/licenses/by-sa/4.0/)). Four true-stereo front-pair (`left_fl.flac` + `right_fr.flac`) music impulse responses are trimmed, normalized to `-1 dBFS`, and encoded to 192 kbps 44.1 kHz stereo MP3 under `/samples/ir/`: `studio.mp3` (`studio/music/2m`, 0.95s), `hall.mp3` (`small_concert_hall/music/2m`, 1.55s), `concert.mp3` (`large_concert_hall/music/4m`, 2.20s), and `golden.mp3` (`huge_concert_hall/music/8m`, 2.69s).
- **FluidR3_GM SoundFont (17-Point Remaster)** — Created by **Frank Wen**, licensed under the **MIT License**. Rendered directly from lossless `FluidR3_GM.sf2` via FluidSynth and encoded to 160 kbps 44.1 kHz stereo MP3 with dense minor-third spacing (17 samples per instrument, `C2`–`C6`) for Electric Piano (`electric_piano`, Program 4), Warm Strings (`strings`, Program 48), Church Organ (`organ`, Program 19), and Celesta (`celesta`, Program 8) under `/samples/{electric_piano,strings,organ,celesta}/`.
- **Algorithmic Stereo Hall Reverb Fallback (`src/engine/audio/reverb.ts`)** — 100% original TypeScript dual-band algorithmic impulse-response generator used seamlessly before real measured IRs finish decoding or during offline network failures.
- **Web Audio Synthesized Drum Kit (`src/engine/audio/synth.ts`)** — 100% original real-time Web Audio percussion synthesizer covering 12 drum/cymbal slots (`kick`, `snare`, `hihat`, `toms`, `ride`) using pitch-swept oscillators and filtered white-noise transients. Ships zero external drum MP3 files.

## Open-Source Software Libraries / 开源软件依赖

| Package | License | Role in Orange Music |
| --- | --- | --- |
| [OpenSheetMusicDisplay (OSMD)](https://opensheetmusicdisplay.org/) | BSD-3-Clause | MusicXML engraving, transpose transposition sync & cursor playback |
| [Apache ECharts](https://echarts.apache.org/) | Apache-2.0 | Practice heatmap calendar & 5-axis skill radar chart |
| [vue-echarts](https://github.com/ecomfe/vue-echarts) | MIT | Vue 3 wrapper component for Apache ECharts |
| [Vue 3](https://vuejs.org/) / [Pinia](https://pinia.vuejs.org/) / [Vue Router](https://router.vuejs.org/) | MIT | Reactive UI architecture, state management & lazy route code-splitting |
| [Vite](https://vitejs.dev/) / [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) / [Workbox](https://developer.chrome.com/docs/workbox/) | MIT | Bundling, PWA manifest & Service Worker offline precaching |
| [Tailwind CSS](https://tailwindcss.com/) | MIT | Design tokens & responsive utility styling |
| [Lucide Icons](https://lucide.dev/) | ISC | Studio & mobile navigation iconography |
| [JSZip](https://stuk.github.io/jszip/) | MIT / GPLv3 | Compressed `.mxl` / `.zip` MusicXML score extraction (including Web Worker path) |
| [idb](https://github.com/jakearchibald/idb) | ISC | Type-safe IndexedDB persistence for practice logs & archives |
| [Vitest](https://vitest.dev/) / [@vue/test-utils](https://test-utils.vuejs.org/) | MIT | Unit, component & headless engine testing |
| [fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB) | Apache-2.0 | Pure-JS IndexedDB engine for repository persistence tests |

## Classical Scores / 古典乐谱与开源教材来源及许可明细

Every musical composition bundled under `/scores/*.mxl` (30 main repertoire works + 6 method lessons = 36 local `.mxl` archives) is in the **Public Domain** musically; engraving files come from three upstream repositories with distinct license statuses transparently itemized below:

### 1. MIT-Licensed Engravings (`ya-luotao/dacapo` — MIT License)
- **Robert Schumann**: *Melodie*, Op. 68 No. 1 (`builtin-schumann-melody.mxl`).
- **Christian Petzold / J.S. Bach Notebook**: *Minuet in G Minor*, BWV Anh. 115 (`builtin-petzold-minuet-gm.mxl`).
- **Pyotr Ilyich Tchaikovsky**: *Old French Song*, Op. 39 No. 16 (`builtin-tchaikovsky-old-french-song.mxl`).
- **Frédéric Chopin**: *Prelude in C Minor*, Op. 28 No. 20 (`builtin-chopin-prelude-cm.mxl`).
- **Carl Czerny**: *Practical Method for Beginners*, Op. 599 No. 11 (`course-czerny-op599-11.mxl`).
- **Ferdinand Beyer**: *Allegretto in C Major*, Op. 101 No. 66 (`course-beyer-op101-66.mxl`).

### 2. GPL-3.0-Licensed Engravings (`EndeavorYen/Rexiano` — GPL-3.0)
- Compatible with Orange Music's **GNU AGPL-3.0** license:
- **Johannes Brahms**: *Wiegenlied (Lullaby)*, Op. 49 No. 4 (`builtin-brahms-lullaby.mxl`).
- **Muzio Clementi**: *Sonatina in C Major*, Op. 36 No. 1, 1st Mvt (`builtin-clementi-sonatina-op36-1.mxl`).
- **Ferdinand Beyer**: *Vorschule im Klavierspiel*, Op. 101 No. 15 (`course-beyer-op101-15.mxl`).
- **Johann Friedrich Burgmüller**: *25 Études faciles*, Op. 100 No. 1 *La Candeur* (`course-burgmuller-op100-1.mxl`) & No. 2 *Arabesque* (`course-burgmuller-op100-2.mxl`).

### 3. Public-Domain Repertoire Engravings (`musetrainer/library` & curated editions)
- **Engraving Source**: Derived from public-domain compositions collected in [musetrainer/library](https://github.com/musetrainer/library) and curated original engravings. Note: the upstream `musetrainer/library` repository does not include a separate repository `LICENSE` file; if downstream commercial/package redistribution policies require an explicit software-repo license on engraving files, substitute verified explicitly licensed MusicXML/MXL sources.
- **Original 15 Repertoire Works + Bach BWV 847 Course**:
  - `builtin-twinkle.mxl`, `builtin-ode-to-joy.mxl`, `builtin-minuet.mxl`, `builtin-gymnopedie-1.mxl`, `builtin-bach-prelude-c.mxl`, `builtin-elise.mxl`, `builtin-chopin-prelude-e.mxl`, `builtin-moonlight-1.mxl`, `builtin-mozart-k545.mxl`, `builtin-alla-turca.mxl`, `builtin-chopin-nocturne-eb.mxl`, `builtin-clair-de-lune.mxl`, `builtin-chopin-waltz-op64-2.mxl`, `builtin-moonlight-3.mxl`, `builtin-maple-leaf-rag.mxl`, and `course-bach-bwv847.mxl`.
- **9 Expanded Repertoire Works (`v1.0.2`)**:
  - Traditional English Air: *Greensleeves* (`builtin-greensleeves.mxl`).
  - Frédéric Chopin: *Waltz in A Minor*, B.150 / Op. posth. (`builtin-chopin-waltz-am.mxl`).
  - Johann Sebastian Bach: *Air on the G String*, BWV 1068 (`builtin-bach-air-g.mxl`).
  - Frédéric Chopin: *Nocturne in C# Minor*, B.49 / Op. posth. (`builtin-chopin-nocturne-csm.mxl`).
  - Claude Debussy: *Arabesque No. 1 in E Major*, L.66 (`builtin-debussy-arabesque-1.mxl`).
  - Ludwig van Beethoven: *Sonata No. 8 "Pathétique"*, 2nd Mvt, Op. 13 (`builtin-beethoven-pathetique-2.mxl`).
  - Franz Liszt: *Liebestraum No. 3 in Ab Major*, S.541 (`builtin-liszt-liebestraum-3.mxl`).
  - Franz Liszt / Niccolò Paganini: *La Campanella*, S.141 No. 3 (`builtin-liszt-la-campanella.mxl`).
  - Johann Sebastian Bach: *Toccata and Fugue in D Minor*, BWV 565 (`builtin-bach-toccata-dm.mxl`).

## Artwork & Covers / 唱片艺术封面与主视觉

All 30 bundled classical vinyl cover artworks under `/covers/*.webp` (512×512 full-bleed WebP) are **Public Domain (CC0 1.0)** masterworks sourced from the [Art Institute of Chicago Open Access](https://www.artic.edu/open-access/public-domain-images) collection:

- `builtin-twinkle.webp` — Vincent van Gogh, *The Poet's Garden* (1888), Art Institute of Chicago (CC0)
- `builtin-ode-to-joy.webp` — Claude Lorrain, *View of Delphi with a Procession* (1673), Art Institute of Chicago (CC0)
- `builtin-brahms-lullaby.webp` — Berthe Morisot, *Woman in a Garden* (1882–83), Art Institute of Chicago (CC0)
- `builtin-schumann-melody.webp` — Camille Pissarro, *Woman Bathing Her Feet in a Brook* (1895), Art Institute of Chicago (CC0)
- `builtin-greensleeves.webp` — John Constable, *Stoke-by-Nayland* (1836), Art Institute of Chicago (CC0)
- `builtin-minuet.webp` — François Boucher, *Are They Thinking about the Grape?* (1747), Art Institute of Chicago (CC0)
- `builtin-gymnopedie-1.webp` — Jean-Baptiste-Camille Corot, *Remembrance of Italy* (c. 1866), Art Institute of Chicago (CC0)
- `builtin-petzold-minuet-gm.webp` — Jean Antoine Watteau, *Fête champêtre (Pastoral Gathering)* (1718–21), Art Institute of Chicago (CC0)
- `builtin-clementi-sonatina-op36-1.webp` — Hubert Robert, *The Fountains* (1787–88), Art Institute of Chicago (CC0)
- `builtin-tchaikovsky-old-french-song.webp` — Alfred Sisley, *A Turn in the Road* (1873), Art Institute of Chicago (CC0)
- `builtin-bach-prelude-c.webp` — Pieter Claesz, *Still Life* (c. 1625), Art Institute of Chicago (CC0)
- `builtin-elise.webp` — Pierre-Auguste Renoir, *Two Sisters (On the Terrace)* (1881), Art Institute of Chicago (CC0)
- `builtin-chopin-prelude-e.webp` — Claude Monet, *Branch of the Seine near Giverny (Mist)* (1897), Art Institute of Chicago (CC0)
- `builtin-chopin-waltz-am.webp` — Pierre-Auguste Renoir, *Woman at the Piano* (1875–76), Art Institute of Chicago (CC0)
- `builtin-chopin-prelude-cm.webp` — Jacob van Ruisdael, *Landscape with the Ruins of the Castle of Egmond* (1650–55), Art Institute of Chicago (CC0)
- `builtin-bach-air-g.webp` — Vincent van Gogh, *Grapes, Lemons, Pears, and Apples* (1887), Art Institute of Chicago (CC0)
- `builtin-moonlight-1.webp` — George Inness, *Moonrise* (1891), Art Institute of Chicago (CC0)
- `builtin-mozart-k545.webp` — Follower of Canaletto, *The Terrace* (c. 1745), Art Institute of Chicago (CC0)
- `builtin-alla-turca.webp` — Eugène Delacroix, *Arab Horseman Attacked by a Lion* (1849–50), Art Institute of Chicago (CC0)
- `builtin-chopin-nocturne-eb.webp` — James McNeill Whistler, *Nocturne: Blue and Gold—Southampton Water* (1872), Art Institute of Chicago (CC0)
- `builtin-chopin-nocturne-csm.webp` — Winslow Homer, *The Herring Net* (1885), Art Institute of Chicago (CC0)
- `builtin-debussy-arabesque-1.webp` — Claude Monet, *Stacks of Wheat (End of Summer)* (1890–91), Art Institute of Chicago (CC0)
- `builtin-beethoven-pathetique-2.webp` — Thomas Cole, *Distant View of Niagara Falls* (1830), Art Institute of Chicago (CC0)
- `builtin-clair-de-lune.webp` — Claude Monet, *Water Lilies* (1906), Art Institute of Chicago (CC0)
- `builtin-chopin-waltz-op64-2.webp` — Edgar Degas, *Ballet at the Paris Opéra* (1877), Art Institute of Chicago (CC0)
- `builtin-moonlight-3.webp` — Jules Dupré, *Barks Fleeing Before the Storm* (1870–75), Art Institute of Chicago (CC0)
- `builtin-maple-leaf-rag.webp` — George Inness, *The Home of the Heron* (1893), Art Institute of Chicago (CC0)
- `builtin-liszt-liebestraum-3.webp` — Pierre-Auguste Renoir, *Chrysanthemums* (1881–82), Art Institute of Chicago (CC0)
- `builtin-liszt-la-campanella.webp` — Claude Monet, *Venice, Palazzo Dario* (1908), Art Institute of Chicago (CC0)
- `builtin-bach-toccata-dm.webp` — Domenico Theotokópoulos, called El Greco, *The Assumption of the Virgin* (1577–79), Art Institute of Chicago (CC0)

### Hero Studio Visuals / 首页钢琴主视觉

- `/hero/grand-piano-hero-light.webp` & `/hero/grand-piano-hero-dark.webp` — Original graphite/chalk pencil sketch illustrations depicting a stick-figure pianist playing an unbranded classical grand piano, created for Orange Music (matching light ivory `#FAF7F1` and dark obsidian `#0D0F14` backgrounds).

## Fonts / 字体资产致谢

All self-hosted `@fontsource` webfont packages bundled cleanly in WOFF2 format with Unicode-range subsetting under **SIL Open Font License 1.1 (SIL OFL 1.1)**:

- **Newsreader** — Designed by **Production Type**, packaged via `@fontsource-variable/newsreader` (SIL OFL 1.1).
- **Plus Jakarta Sans** — Designed by **Tokotype**, packaged via `@fontsource-variable/plus-jakarta-sans` (SIL OFL 1.1).
- **Noto Serif SC (思源宋体)** — Created by **Google / Adobe**, packaged via `@fontsource/noto-serif-sc` (weight `700`, SIL OFL 1.1).
- **Noto Sans SC (思源黑体)** — Created by **Google / Adobe**, packaged via `@fontsource/noto-sans-sc` (weights `400`, `600`, SIL OFL 1.1).
- **Caveat (Hero English Handwriting)** — Designed by **Pablo Impallari** (SIL OFL 1.1). Instantiated at weight `700` (Bold) and subsetted to `/fonts/hero-handwriting-en.woff2` (`~39.2 KB`, preserving OpenType calligraphic alternates).
- **Zhi Mang Xing (Hero Chinese Handwriting)** — Designed by **Wei Huang** (SIL OFL 1.1). Subsetted to Hero Chinese display glyphs in `/fonts/hero-handwriting-zh.woff2` (`~3.45 KB`).

## Project License / 本项目开源协议

- **Orange Music** source code is licensed under **GNU Affero General Public License v3.0 (AGPL-3.0)** — see [LICENSE](./LICENSE) / `/LICENSE.txt` and `/THIRD_PARTY_NOTICES.txt`.

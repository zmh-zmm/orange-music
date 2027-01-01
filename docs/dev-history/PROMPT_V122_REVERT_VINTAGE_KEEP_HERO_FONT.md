# Orange Music `v1.2.2` 修正任务书：恢复公网 `v1.2.1` 原版背景配色与 26px 细方格，仅保留手写钢笔 Hero 艺术字

> **目标**：当前本地工作区基于 `origin/main` (`a3776a5`, `v1.2.1`) 进行了未提交的 `v1.2.2` 改动。用户决定**放弃首页做旧与五线谱底纹，100% 恢复公网 `v1.2.1` 的清爽浅米白配色与经典 26px 细方格背景**，同时**完整保留 `v1.2.2` 已实现的开源手写钢笔 Hero 艺术字与手绘弧形下划线**。

---

## 1. 精确恢复项（回到公网 `a3776a5` 原版视觉）

1. **`src/style.css`**：
   - 将 `:root, [data-theme="light"]` 与 `[data-theme="dark"]` 全部色彩令牌完整恢复为 `HEAD`（`a3776a5`）的原版值（如 `--bg-shell: #f6f2ea`、`--bg-card: #ffffff`、`--brand-primary: #c2410c` 等）；
   - 将 `.editorial-grid-canvas`（浅色与暗色）完整恢复为 `HEAD` 的原版 **`#faf7f1` + 26px 细方格** 样式；
   - **彻底移除** `.manuscript-home-canvas` 及其 `::before` / `::after` 和暗色变体；
   - **仅保留** Hero 手写艺术字相关 CSS：`@font-face`（`OrangeHeroHandEn` / `OrangeHeroHandZh`）、`@theme` 中的 `--font-hero-art`、`.font-hero-art` 及 `.hero-sketch-underline-path` 动画与 `prefers-reduced-motion` 兼容规则。
2. **`src/components/desktop/DesktopEditorialHome.vue`**：
   - 移除根容器上新增的 `manuscript-home-canvas` 类名（确保首页重新透出 `AppShell.vue` 上原版的 `.editorial-grid-canvas` 26px 细方格）；
   - **完整保留** Hero `<h1>` 的 `font-hero-art` 手写排版与紧下方的 `[data-testid="hero-sketch-underline"]` 手绘暖橙弧线。
3. **`src/views/LibraryView.vue` & `src/stores/theme.ts`**：
   - 恢复为 `HEAD`（`a3776a5`）原状（移除手机版首页的 `manuscript-home-canvas`，恢复浅色 `theme-color` 为 `#F6F2EA`）。
4. **`index.html` & `vite.config.ts`**：
   - 将 `<meta name="theme-color">` 与 PWA manifest 的 `theme_color` / `background_color` 恢复为 `#F6F2EA`；
   - **完整保留** `index.html` 中 `/fonts/hero-handwriting-en.woff2` 与 `/fonts/hero-handwriting-zh.woff2` 的 `<link rel="preload" />`，以及 `vite.config.ts` / `public/_headers` / `vercel.json` 对 `/fonts/` 的静态缓存与防 SPA 回退放行规则。

---

## 2. 完整保留项（不动）

- `public/fonts/hero-handwriting-en.woff2` 与 `public/fonts/hero-handwriting-zh.woff2`（零 `.woff` 遗留）；
- `package.json`（`1.2.2`）、`CREDITS.md`、`public/CREDITS.md`、`public/THIRD_PARTY_NOTICES.txt` 中新增的 SIL OFL 1.1 手写字体署名（若有提及做旧五线谱底纹的描述则一并清理，仅准确描述 `v1.2.2` 手写钢笔 Hero 艺术字升级）；
- `public/_headers` 与 `vercel.json` 的 `/fonts/` 静态放行配置。

---

## 3. 测试更新与发布门禁验收

1. 恢复 `tests/v106-final-bug-sweep.spec.ts` 中对浅色 `theme-color` `#F6F2EA` 的断言（如有改动）。
2. 更新 `tests/v122-vintage-manuscript-and-hero-font.spec.ts`：
   - 移除对 `.manuscript-home-canvas` 做旧底纹的断言，改为断言 `src/style.css` **不再包含** `.manuscript-home-canvas` 且保留原版 `.editorial-grid-canvas`（`#faf7f1` + `26px 26px` 细方格）与 `--bg-shell: #f6f2ea`；
   - 继续保留对两份本地 `.woff2` 字体魔数（`wOF2`）、体积 `<= 45 KB`、零 `.woff`、`DesktopEditorialHome.vue` 的 `font-hero-art` 与 `[data-testid="hero-sketch-underline"]`、5-Tab 仍用 `font-display`、`/fonts/` 缓存放行及 `v1.2.2` 合规署名的全部测试。
3. 运行全量验证全部通过：
   - `npm run test` — 全量测试 100% GREEN；
   - `npm run build` — `vue-tsc -b && vite build` 零错误；
   - CI 发布门禁校验：`dist/assets/*.woff` 与 `dist/fonts/*.woff` 均为 `0`，3 份 `LICENSE` 字节一致，`dist/THIRD_PARTY_NOTICES.txt` 含 `v1.2.2`。

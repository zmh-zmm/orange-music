import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_CONFIG } from '../src/config/app';
import { COURSES_CATALOG } from '../src/data/courses';
import { BUILTIN_SCORE_CATALOG } from '../src/data/score-catalog';

const ROOT = resolve(__dirname, '..');
const SCORES_DIR = join(ROOT, 'public', 'scores');
const COVERS_DIR = join(ROOT, 'public', 'covers');

describe('v1.0.2 Repertoire 30-Piece Expansion & CC0 Cover Integrity', () => {
  it('1. 主曲库精确扩充至 30 首且 5 个难度等级全部达到门槛（5/5/6/7/7）', () => {
    expect(BUILTIN_SCORE_CATALOG).toHaveLength(30);

    const byLevel = new Map<number, number>();
    for (const item of BUILTIN_SCORE_CATALOG) {
      byLevel.set(item.difficultyLevel, (byLevel.get(item.difficultyLevel) ?? 0) + 1);
    }

    expect(byLevel.get(1) ?? 0).toBeGreaterThanOrEqual(5);
    expect(byLevel.get(2) ?? 0).toBeGreaterThanOrEqual(5);
    expect(byLevel.get(3) ?? 0).toBeGreaterThanOrEqual(6);
    expect(byLevel.get(4) ?? 0).toBeGreaterThanOrEqual(7);
    expect(byLevel.get(5) ?? 0).toBeGreaterThanOrEqual(7);
  });

  it('2. 全部 30 首曲目 id / mxlUrl / coverUrl 唯一不重复、与 6 门教材零重叠，且 30 张 WebP 封面文件头合法', () => {
    const ids = new Set<string>();
    const mxlUrls = new Set<string>();
    const coverUrls = new Set<string>();
    const courseMxlUrls = new Set(
      COURSES_CATALOG.flatMap((c) => c.lessons.map((l) => l.mxlUrl).filter(Boolean))
    );

    for (const item of BUILTIN_SCORE_CATALOG) {
      expect(ids.has(item.id), `Duplicate id: ${item.id}`).toBe(false);
      expect(mxlUrls.has(item.mxlUrl), `Duplicate mxlUrl: ${item.mxlUrl}`).toBe(false);
      expect(coverUrls.has(item.coverUrl), `Duplicate coverUrl: ${item.coverUrl}`).toBe(false);
      expect(courseMxlUrls.has(item.mxlUrl), `Overlaps course asset: ${item.mxlUrl}`).toBe(false);

      ids.add(item.id);
      mxlUrls.add(item.mxlUrl);
      coverUrls.add(item.coverUrl);

      const mxlName = item.mxlUrl.replace(/^\/scores\//, '');
      const mxlPath = join(SCORES_DIR, mxlName);
      expect(existsSync(mxlPath), `Missing .mxl: ${mxlPath}`).toBe(true);
      expect(statSync(mxlPath).size).toBeGreaterThan(500);

      const coverName = item.coverUrl.replace(/^\/covers\//, '');
      const coverPath = join(COVERS_DIR, coverName);
      expect(existsSync(coverPath), `Missing .webp: ${coverPath}`).toBe(true);
      const buf = readFileSync(coverPath);
      expect(buf.byteLength).toBeGreaterThan(2 * 1024);
      // 校验 WebP RIFF 文件头：bytes 0..3 == "RIFF", bytes 8..11 == "WEBP"
      expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(buf.subarray(8, 12).toString('ascii')).toBe('WEBP');
    }
  });

  it('3. CREDITS.md 与 public/CREDITS.md 严格一致且完整署名全部 30 个 .mxl 与 30 张 .webp 封面，Workbox 缓存余量升级', () => {
    const rootCredits = readFileSync(join(ROOT, 'CREDITS.md'), 'utf8');
    const publicCredits = readFileSync(join(ROOT, 'public', 'CREDITS.md'), 'utf8');
    expect(publicCredits).toBe(rootCredits);
    expect(rootCredits).toContain('v1.0.10');
    expect(APP_CONFIG.version).toBe('v1.0.10');

    for (const item of BUILTIN_SCORE_CATALOG) {
      const mxlName = item.mxlUrl.replace(/^\/scores\//, '');
      const coverName = item.coverUrl.replace(/^\/covers\//, '');
      expect(rootCredits, `CREDITS.md missing ${mxlName}`).toContain(mxlName);
      expect(rootCredits, `CREDITS.md missing ${coverName}`).toContain(coverName);
    }

    const viteCfg = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toMatch(/orange-music-local-scores-v1[\s\S]*?maxEntries:\s*128/);
    expect(viteCfg).toMatch(/orange-music-local-covers-v1[\s\S]*?maxEntries:\s*128/);
  });
});

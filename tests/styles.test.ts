// Invariant: styling rules from docs/DESIGN.md and docs/LESSONS.md stay enforced.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Remove top-level `[data-game='...'] { ... }` motif-token blocks before checking inline hexes. */
function stripMotifTokenBlocks(css: string): string {
  return css.replace(/\[data-game=['"][^'"]+['"]\]\s*\{[^}]*\}/g, '');
}

function gameCssFiles(): Array<{ name: string; path: string; css: string }> {
  const gamesDir = join(ROOT, 'src', 'games');
  const out: Array<{ name: string; path: string; css: string }> = [];
  for (const entry of readdirSync(gamesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const cssPath = join(gamesDir, entry.name, 'ui.css');
    try {
      out.push({ name: entry.name, path: cssPath, css: stripComments(readFileSync(cssPath, 'utf8')) });
    } catch {
      // A game without ui.css is fine.
    }
  }
  return out;
}

function allSrcCssFiles(): Array<{ rel: string; css: string }> {
  const out: Array<{ rel: string; css: string }> = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(full, rel);
      else if (entry.name.endsWith('.css')) out.push({ rel, css: stripComments(readFileSync(full, 'utf8')) });
    }
  };
  walk(join(ROOT, 'src'), 'src');
  return out;
}

describe('styling invariants', () => {
  it('keeps index.html theme-color synced with --night in tokens.css', () => {
    const tokens = readFileSync(join(ROOT, 'src', 'client', 'styles', 'tokens.css'), 'utf8');
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    const night = tokens.match(/--night:\s*(#[0-9a-fA-F]{6})/)?.[1]?.toLowerCase();
    const themeColor = html.match(/<meta\s+name="theme-color"\s+content="(#[0-9a-fA-F]{6})"\s*\/?>/i)?.[1]?.toLowerCase();
    expect(night).toBeTruthy();
    expect(themeColor).toBe(night);
  });

  it('keeps every page unselectable on iOS, except the fields you type in', () => {
    const base = stripComments(readFileSync(join(ROOT, 'src', 'client', 'styles', 'base.css'), 'utf8'));
    const body = base.match(/(?:^|\})\s*body\s*\{([^}]*)\}/)?.[1] ?? '';
    // Safari still needs the prefixed forms.
    expect(body).toMatch(/-webkit-user-select:\s*none/);
    expect(body).toMatch(/-webkit-touch-callout:\s*none/);
    expect(base).toMatch(/input,\s*textarea\s*\{[^}]*-webkit-user-select:\s*text/);
  });

  it('forbids !important in game stylesheets', () => {
    const hits = gameCssFiles()
      .filter((g) => /!\s*important\b/i.test(g.css))
      .map((g) => g.name);
    expect(hits).toEqual([]);
  });

  it('forbids inline hex colors outside [data-game] token blocks in game stylesheets', () => {
    const hits: string[] = [];
    for (const g of gameCssFiles()) {
      const rest = stripMotifTokenBlocks(g.css);
      const hexes = rest.match(/#[0-9a-fA-F]{3,8}\b/g);
      if (hexes) hits.push(`${g.name}: ${[...new Set(hexes)].join(', ')}`);
    }
    expect(hits).toEqual([]);
  });

  it('uses --u instead of vh inside game screen rules', () => {
    const hits: string[] = [];
    for (const g of gameCssFiles()) {
      // Match simple rule blocks whose selector includes `-screen`.
      const blocks = g.css.matchAll(/([^{}]*-screen[^{}]*)\{([^}]*)\}/g);
      for (const m of blocks) {
        if (/(?:^|[^\w.-])(?:\d+(?:\.\d+)?|\.\d+)(?:d|s|l)?vh\b/i.test(m[2])) {
          hits.push(`${g.name} (${m[1].trim()})`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it('uses max-height: 520px consistently for landscape phone media queries', () => {
    const hits: string[] = [];
    for (const f of allSrcCssFiles()) {
      const queries = f.css.matchAll(/@media\s*([^{]+)\{/g);
      for (const q of queries) {
        if (!/orientation:\s*landscape/i.test(q[1])) continue;
        const height = q[1].match(/max-height:\s*(\d+px)/i)?.[1];
        if (height && height !== '520px') hits.push(`${f.rel}: ${height}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

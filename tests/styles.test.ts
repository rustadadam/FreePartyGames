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

/** Class names used in selectors (not in declarations, where a dot is a decimal or a file name). */
function classNames(css: string): string[] {
  const selectors = [...css.matchAll(/([^{};]+)\{/g)].map((m) => m[1]);
  return selectors.flatMap((s) => [...s.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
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

  it('keeps games on the playbill look: no heavy line borders or offset brick shadows', () => {
    // docs/DESIGN.md, Lobby, the playbill: games draw g-notice / g-entry (kit.css), not their own boxes.
    const files = [...gameCssFiles(), { name: 'kit', css: stripComments(readFileSync(join(ROOT, 'src', 'client', 'kit', 'kit.css'), 'utf8')) }];
    const hits = files.flatMap((g) =>
      [...g.css.matchAll(/border:\s*[2-9]px solid var\(--line\)|box-shadow:\s*0 \d+px 0 /g)].map((m) => `${g.name}: ${m[0]}`),
    );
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

  // Every game's stylesheet stays loaded once played, so a name two games use restyles both.
  it('gives no two games the same class or keyframes name', () => {
    // Kit and shell classes, and `is-*` state modifiers, are shared on purpose.
    const shared = new Set(
      allSrcCssFiles()
        .filter((f) => !f.rel.startsWith('src/games/'))
        .flatMap((f) => classNames(f.css)),
    );
    const owners = new Map<string, Set<string>>();
    for (const g of gameCssFiles()) {
      const own = classNames(g.css).filter((c) => !shared.has(c) && !c.startsWith('is-'));
      const frames = [...g.css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => `@keyframes ${m[1]}`);
      for (const name of [...own, ...frames]) owners.set(name, (owners.get(name) ?? new Set()).add(g.name));
    }
    const clashes = [...owners].filter(([, games]) => games.size > 1).map(([name, games]) => `${name}: ${[...games].join(', ')}`);
    expect(clashes).toEqual([]);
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

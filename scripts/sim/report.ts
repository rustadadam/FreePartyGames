// Output: per game one contact sheet PNG per device class (phases x viewports), and
// sim-out/index.html linking them and listing every failure.
import { writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Browser } from 'playwright';
import { shoot } from './shoot';
import type { ChaosResult, Failure } from './checks';
import { PHONE_VIEWPORTS, TV_VIEWPORTS, vpName, type Size } from './party';

export interface Shot {
  device: 'tv' | 'phone';
  phase: string;
  viewport: string;
  /** Path relative to the output dir. */
  file: string;
  bad: boolean;
}

export interface GameReport {
  game: string;
  phases: string[];
  shots: Shot[];
  sheets: Partial<Record<'tv' | 'phone', string>>;
  seconds: number;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const SCALE: Record<'tv' | 'phone', number> = { tv: 0.25, phone: 0.5 };

/** Renders one contact sheet in the browser and saves it as a PNG. Returns its path relative to out. */
export async function contactSheet(browser: Browser, out: string, rep: GameReport, device: 'tv' | 'phone'): Promise<string | null> {
  const vps: Size[] = device === 'tv' ? TV_VIEWPORTS : PHONE_VIEWPORTS;
  const shots = rep.shots.filter((s) => s.device === device);
  if (!shots.length) return null;
  const scale = SCALE[device];
  const phases = rep.phases.filter((p) => shots.some((s) => s.phase === p));
  const cell = (phase: string, vp: Size) => {
    const s = shots.find((x) => x.phase === phase && x.viewport === vpName(vp));
    if (!s) return `<td class="none">-</td>`;
    return `<td${s.bad ? ' class="bad"' : ''}><img src="${esc(s.file)}" width="${Math.round(vp.width * scale)}" height="${Math.round(vp.height * scale)}"></td>`;
  };
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:16px;background:#1b1b1f;color:#eee;font:14px system-ui,sans-serif}
    h1{font-size:18px;margin:0 0 12px}
    table{border-collapse:separate;border-spacing:8px}
    th{font-weight:600;text-align:left;vertical-align:bottom;white-space:nowrap}
    th.row{text-align:right;vertical-align:middle;max-width:140px;white-space:normal}
    td{vertical-align:top;padding:2px;border:2px solid #333}
    td.bad{border-color:#ff3b5c}
    td.none{color:#666;text-align:center;vertical-align:middle}
    img{display:block}
  </style><h1>${esc(rep.game)} · ${device === 'tv' ? 'TV' : 'phone'} · phases × viewports (red = a check failed)</h1>
  <table><tr><th></th>${vps.map((v) => `<th>${vpName(v)}</th>`).join('')}</tr>
  ${phases.map((p) => `<tr><th class="row">${esc(p)}</th>${vps.map((v) => cell(p, v)).join('')}</tr>`).join('\n')}
  </table>`;
  const htmlFile = join(out, rep.game, `${device}-sheet.html`);
  writeFileSync(htmlFile, html.replaceAll(`src="${rep.game}/`, 'src="'));
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
  try {
    await page.goto(`file://${htmlFile}`);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    const png = join(out, rep.game, `${device}.png`);
    return (await shoot(page, png, true)) ? relative(out, png) : null;
  } finally {
    await page.close();
  }
}

export function writeIndex(out: string, reports: GameReport[], failures: Failure[], chaos: ChaosResult[], meta: string): string {
  const byGame = (g: string) => failures.filter((f) => f.game === g);
  const fRow = (f: Failure) =>
    `<tr><td>${esc(f.check)}</td><td>${esc(f.game)}</td><td>${esc(f.page)}</td><td>${esc(f.phase ?? '')}</td><td>${esc(f.viewport ?? '')}</td><td>${esc(f.detail)}</td><td>${f.shot ? `<a href="${esc(f.shot)}">shot</a>` : ''}</td></tr>`;
  const html = `<!doctype html><meta charset="utf-8"><title>Party sim</title><style>
    body{margin:0;padding:24px;background:#16161a;color:#eee;font:15px/1.4 system-ui,sans-serif}
    a{color:#7cc4ff} h1{margin:0 0 4px} h2{margin:28px 0 8px}
    table{border-collapse:collapse;width:100%} td,th{border-bottom:1px solid #333;padding:4px 8px;text-align:left;vertical-align:top}
    .ok{color:#5dd39e}.bad{color:#ff5c7a}.meta{color:#999}
  </style>
  <h1>Party sim <span class="${failures.length ? 'bad' : 'ok'}">${failures.length ? `${failures.length} failure(s)` : 'all checks passed'}</span></h1>
  <p class="meta">${esc(meta)}</p>
  ${
    chaos.length
      ? `<h2>Chaos</h2><table><tr><th>mode</th><th>phone</th><th>what</th><th>time to resync</th></tr>${chaos
          .map(
            (c) =>
              `<tr><td>${c.mode}</td><td>${c.page}</td><td>${esc(c.what)}</td><td class="${c.resyncMs !== null && c.resyncMs <= 3000 ? 'ok' : 'bad'}">${c.resyncMs === null ? `never (> ${c.capMs / 1000}s)` : `${(c.resyncMs / 1000).toFixed(1)}s`}</td></tr>`,
          )
          .join('')}</table>`
      : ''
  }
  <h2>Games</h2><table><tr><th>game</th><th>phases</th><th>sheets</th><th>failures</th><th>time</th></tr>
  ${reports
    .map(
      (r) =>
        `<tr><td>${esc(r.game)}</td><td>${r.phases.length}</td><td>${(['tv', 'phone'] as const)
          .filter((d) => r.sheets[d])
          .map((d) => `<a href="${esc(r.sheets[d]!)}">${d}</a>`)
          .join(' · ')}</td><td class="${byGame(r.game).length ? 'bad' : 'ok'}">${byGame(r.game).length}</td><td>${r.seconds.toFixed(0)}s</td></tr>`,
    )
    .join('')}</table>
  <h2>Failures</h2>${
    failures.length
      ? `<table><tr><th>check</th><th>game</th><th>page</th><th>phase</th><th>viewport</th><th>detail</th><th></th></tr>${failures.map(fRow).join('')}</table>`
      : '<p class="ok">None.</p>'
  }`;
  const file = join(out, 'index.html');
  writeFileSync(file, html);
  return file;
}

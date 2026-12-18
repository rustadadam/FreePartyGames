// npm run brand: renders the link-preview image and the app icons into public/ with Playwright.
//   public/og-image.png (1200x630), apple-touch-icon.png (180), icon-192.png, icon-512.png, favicon.png (48)
// The card (scripts/og-card.html) links the site's own tokens, base and shell CSS and the @fontsource
// faces, so it shows the real royal letter. Output is committed: re-run after changing the identity.
// public/favicon.svg is hand-drawn; the PNG icons are rendered from it.
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { PLAYER_COLORS } from '../src/core/engine';
import { encodeQr, qrPath } from '../src/client/kit/qrEncode';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC = resolve(ROOT, 'public');
const MAX_OG_BYTES = 150 * 1024;
const CODE = 'QWRT';

const qr = encodeQr(CODE, 'M');
const qrSvg = `<svg class="k-qr" viewBox="0 0 ${qr.size + 4} ${qr.size + 4}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${qrPath(qr, 2)}" fill="#1a1033"/></svg>`;
const punches = [0, 5, 10, 15, 20].map((i, n) => `<span class="punch" style="background:${PLAYER_COLORS[i]}">${'ABCDE'[n]}</span>`).join('');

const icon = (rx: number) => readFileSync(resolve(PUBLIC, 'favicon.svg'), 'utf8').replace('rx="14"', `rx="${rx}"`);
const iconHtml = (svg: string, px: number) =>
  `<!doctype html><html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${px}" height="${px}" style="display:block" `)}</body></html>`;

const size = (file: string) => statSync(resolve(PUBLIC, file)).size;

const browser = await chromium.launch();
try {
  // The card.
  const card = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await card.goto(pathToFileURL(resolve(ROOT, 'scripts/og-card.html')).href);
  await card.evaluate(
    ([c, q, p]) => {
      document.getElementById('code')!.textContent = c;
      document.getElementById('qr')!.innerHTML = q;
      document.getElementById('punches')!.innerHTML = p;
    },
    [CODE, qrSvg, punches],
  );
  await card.evaluate(() => document.fonts.ready);
  // The letter's paper texture is a smooth gradient, which a plain PNG stores badly (~450 KB): an adaptive palette keeps it near 110 KB.
  const raw = await card.screenshot();
  await sharp(raw).png({ palette: true, quality: 90, colours: 256, effort: 10 }).toFile(resolve(PUBLIC, 'og-image.png'));
  await card.close();
  const og = size('og-image.png');
  if (og > MAX_OG_BYTES) throw new Error(`og-image.png is ${og} bytes, over the ${MAX_OG_BYTES} budget`);

  // The icons.
  const shot = async (svg: string, px: number, file: string, transparent = false) => {
    const page = await browser.newPage({ viewport: { width: px, height: px } });
    await page.setContent(iconHtml(svg, px));
    await page.screenshot({ path: resolve(PUBLIC, file), omitBackground: transparent });
    await page.close();
  };
  await shot(icon(0), 180, 'apple-touch-icon.png');
  await shot(icon(0), 192, 'icon-192.png');
  await shot(icon(0), 512, 'icon-512.png');
  await shot(icon(14), 48, 'favicon.png', true);
  console.log(`og-image.png ${(og / 1024).toFixed(0)} KB; icons written to public/`);
} finally {
  await browser.close();
}

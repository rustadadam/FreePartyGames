// Keepsakes: a picture of something the players made, with the site's name and address
// stamped on it, ready to drop into a group chat. Browser only (canvas, Web Share).
//
//   const spec: KeepsakeSpec = { width: 1200, height: 800, filename: 'my-dish.png', draw: (ctx, w, h) => { ... } };
//   await makeKeepsake(spec);            // renders, then shares (phones) or downloads (everything else)
//
// A game only draws its own picture into the content area; the kit adds the footer stamp, builds the
// PNG and does the sharing. Use `<KeepsakeButton make={...} />` for the button (KeepsakeButton.tsx).
import { STROKE_UNITS, strokeBoxHeight, type Drawing, type Stroke } from '../../shared/strokes';
import { drawStroke } from './strokeRender';

export interface KeepsakeSpec {
  /** Size of the picture in canvas pixels, not counting the footer stamp the kit adds below it. */
  width: number;
  height: number;
  /** Draws the game's picture into (0, 0, w, h). It may be async (images, fonts). */
  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void | Promise<void>;
  /** Fill behind the picture. Default the grape night of the shell. */
  background?: string;
  /** Download name. Default `free-party-games.png`. */
  filename?: string;
  /** Share-sheet title. Default the site name. */
  title?: string;
}

export type KeepsakeResult = 'shared' | 'saved' | 'cancelled';

export const SITE_NAME = 'Free Party Games';
const NIGHT = '#1a1033';
const SEAM = '#463575';
const CHALK = '#fbf6ff';
const RAFFLE = '#ff5e87';
const MARQUEE = '#ffd447';
const FACES = {
  /** The shell's display face (Fraunces 800): titles, names, the big word. */
  display: '800 {px}px "Fraunces", Georgia, serif',
  /** Atkinson Hyperlegible Next 700: readable lines of text. */
  body: '700 {px}px "Atkinson Hyperlegible Next", system-ui, sans-serif',
  /** Martian Mono 500: labels and addresses. */
  mono: '500 {px}px "Martian Mono", ui-monospace, monospace',
} as const;

/** A canvas `font` string in one of the shell's three faces, so a keepsake looks like the site. */
export function keepsakeFont(face: keyof typeof FACES, px: number): string {
  return FACES[face].replace('{px}', String(Math.round(px)));
}

/** The address printed on every keepsake: the current origin's host, so it is right on any deploy. */
export function keepsakeHost(): string {
  return typeof location === 'undefined' ? '' : location.host;
}

/** The shell's fonts load lazily: ask for them before measuring or drawing text on a canvas. Never throws. */
export async function loadKeepsakeFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load(keepsakeFont('display', 40), SITE_NAME),
      document.fonts.load(keepsakeFont('body', 30), 'a'),
      document.fonts.load(keepsakeFont('mono', 20), keepsakeHost() || 'a'),
    ]);
  } catch {
    // The fallback faces draw instead.
  }
}

/** The footer stamp: a ticket stub with a perforated tear line, the site's name and its address. */
function drawFooter(ctx: CanvasRenderingContext2D, y: number, w: number, h: number): void {
  ctx.save();
  ctx.fillStyle = NIGHT;
  ctx.fillRect(0, y, w, h);
  // The tear line, with a punched notch at each end.
  ctx.strokeStyle = SEAM;
  ctx.lineWidth = Math.max(2, h * 0.035);
  ctx.setLineDash([h * 0.14, h * 0.1]);
  ctx.beginPath();
  ctx.moveTo(h * 0.5, y);
  ctx.lineTo(w - h * 0.5, y);
  ctx.stroke();
  ctx.setLineDash([]);
  const notch = h * 0.16;
  for (const nx of [0, w]) {
    ctx.beginPath();
    ctx.arc(nx, y, notch, 0, Math.PI * 2);
    ctx.fillStyle = NIGHT;
    ctx.fill();
  }
  const cy = y + h / 2;
  // A raffle-pink punch, the platform's mark.
  const r = h * 0.2;
  ctx.fillStyle = RAFFLE;
  ctx.beginPath();
  ctx.arc(h * 0.5, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = NIGHT;
  ctx.beginPath();
  ctx.arc(h * 0.5, cy, r * 0.38, 0, Math.PI * 2);
  ctx.fill();
  // Name on the left, address on the right.
  ctx.textBaseline = 'middle';
  ctx.fillStyle = CHALK;
  ctx.font = keepsakeFont('display', h * 0.36);
  ctx.textAlign = 'left';
  ctx.fillText(SITE_NAME, h * 0.5 + r + h * 0.22, cy + h * 0.02);
  const host = keepsakeHost();
  if (host) {
    ctx.fillStyle = MARQUEE;
    let size = Math.round(h * 0.26);
    ctx.font = keepsakeFont('mono', size);
    // A long host (a preview URL) must not run into the name.
    const maxW = w * 0.42;
    while (ctx.measureText(host).width > maxW && size > 10) {
      size -= 1;
      ctx.font = keepsakeFont('mono', size);
    }
    ctx.textAlign = 'right';
    ctx.fillText(host, w - h * 0.5, cy + h * 0.02);
  }
  ctx.restore();
}

/** Renders the picture plus the footer stamp to a PNG. Throws when the browser cannot make one. */
export async function renderKeepsake(spec: KeepsakeSpec): Promise<Blob> {
  await loadKeepsakeFonts();
  const w = Math.round(spec.width);
  const h = Math.round(spec.height);
  const foot = Math.round(Math.min(120, Math.max(64, w * 0.075)));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h + foot;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.fillStyle = spec.background ?? NIGHT;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  await spec.draw(ctx, w, h);
  ctx.restore();
  drawFooter(ctx, h, w, foot);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the picture'))), 'image/png');
  });
}

/** True where the Web Share API can send a picture (phones); elsewhere a keepsake downloads. */
export function canShareFiles(): boolean {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function' || typeof navigator.share !== 'function') return false;
    return navigator.canShare({ files: [new File([new Uint8Array(1)], 'a.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}

/** Shares the PNG through the system share sheet when possible, otherwise downloads it. */
export async function deliverKeepsake(blob: Blob, filename = 'free-party-games.png', title = SITE_NAME): Promise<KeepsakeResult> {
  const file = new File([blob], filename, { type: 'image/png' });
  if (canShareFiles() && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, text: `${title} · ${keepsakeHost()}` });
      return 'shared';
    } catch (e) {
      // Closing the share sheet is a choice, not a failure. Anything else falls through to a download.
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}

/** Render, then share or download. */
export async function makeKeepsake(spec: KeepsakeSpec): Promise<KeepsakeResult> {
  const blob = await renderKeepsake(spec);
  return deliverKeepsake(blob, spec.filename, spec.title);
}

// ---------- drawing helpers for games ----------

/**
 * Draws a vector drawing (or bare strokes) into a box `w` wide at (x, y), clipped to it, using the
 * same smoothing as the on-screen renderer. `aspect` defaults to the drawing's. Returns the box height.
 * `paper` fills the box first (pass nothing for a sticker on a plate).
 */
export function drawStrokesBox(
  ctx: CanvasRenderingContext2D,
  src: Drawing | readonly Stroke[] | null | undefined,
  x: number,
  y: number,
  w: number,
  opts: { aspect?: number; paper?: string } = {},
): number {
  const strokes: readonly Stroke[] = !src ? [] : 'strokes' in src ? src.strokes : src;
  const aspect = opts.aspect ?? (src && 'aspect' in src ? src.aspect : 1);
  const h = (w * strokeBoxHeight(aspect)) / STROKE_UNITS;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (opts.paper) {
    ctx.fillStyle = opts.paper;
    ctx.fillRect(x, y, w, h);
  }
  ctx.translate(x, y);
  for (const s of strokes) drawStroke(ctx, s, w / STROKE_UNITS);
  ctx.restore();
  return h;
}

/** Breaks text into lines that fit `maxWidth` with the context's current font. The last line gets an ellipsis if cut. */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 3): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  let i = 0;
  for (; i < words.length; i++) {
    const cand = line ? `${line} ${words[i]}` : words[i];
    if (!line || ctx.measureText(cand).width <= maxWidth) {
      line = cand;
    } else {
      lines.push(line);
      line = words[i];
      if (lines.length === maxLines) break;
    }
  }
  if (lines.length < maxLines && line) {
    lines.push(line);
    i = words.length;
  }
  if (i < words.length && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

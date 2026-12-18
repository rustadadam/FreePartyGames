// Vector drawing format shared by game logic (server-safe) and the client kit.
// Pure TypeScript, no DOM and no zod (so the client can import it cheaply). The zod
// schemas that game logic validates drawings with live in strokeSchema.ts.
//
// Coordinates are integers in a virtual box STROKE_UNITS wide. The box height is
// STROKE_UNITS / aspect (aspect = width / height, chosen by the game, default 1).
// A stroke stores its points flat: [x0, y0, x1, y1, ...] so the JSON stays compact.

/** Virtual width of every drawing. Points are integers 0..STROKE_UNITS. */
export const STROKE_UNITS = 1000;
/** Max points (x,y pairs) in one stroke. The canvas thins input to stay under it. */
export const MAX_STROKE_POINTS = 1000;
/** Max strokes in one drawing. */
export const MAX_STROKES = 300;
/** Max points across a whole drawing: about 45 KB of JSON, under the 64 KB message cap. */
export const MAX_DRAWING_POINTS = 5000;
/** Brush width bounds, in virtual units (1000 = full width). */
export const MIN_STROKE_WIDTH = 2;
export const MAX_STROKE_WIDTH = 80;

export interface Stroke {
  /** Color as #rrggbb. */
  c: string;
  /** Width in virtual units. */
  w: number;
  /** Flat integer points [x0, y0, x1, y1, ...], at least one point. */
  p: number[];
}

/** A finished drawing, ready for ctx.putAsset(). */
export interface Drawing {
  /** Format version. */
  v: 1;
  /** width / height of the virtual box. */
  aspect: number;
  strokes: Stroke[];
}

/** Wraps strokes as a Drawing (the shape games store with ctx.putAsset). */
export function makeDrawing(strokes: Stroke[], aspect = 1): Drawing {
  return { v: 1, aspect, strokes };
}

export function countPoints(strokes: readonly Stroke[]): number {
  let n = 0;
  for (const s of strokes) n += s.p.length >> 1;
  return n;
}

/** Height of the virtual box for an aspect ratio. */
export function strokeBoxHeight(aspect: number): number {
  return Math.round(STROKE_UNITS / aspect);
}

/** Bounding box of the drawn points, or null for an empty drawing. */
export function strokeBounds(strokes: readonly Stroke[]): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of strokes) {
    const pad = s.w / 2;
    for (let i = 0; i < s.p.length; i += 2) {
      x0 = Math.min(x0, s.p[i] - pad);
      x1 = Math.max(x1, s.p[i] + pad);
      y0 = Math.min(y0, s.p[i + 1] - pad);
      y1 = Math.max(y1, s.p[i + 1] + pad);
    }
  }
  return x0 === Infinity ? null : { x0, y0, x1, y1 };
}

/** Spacings eraseStrokes tries, finest first: coarser only to stay under the drawing caps. */
const ERASE_SPACINGS = [10, 20, 40];

/** Points about `spacing` apart along the curve a stroke is drawn with (client/kit/strokeRender.ts). */
function samplePath(p: readonly number[], spacing: number): [number, number][] {
  const n = p.length >> 1;
  const out: [number, number][] = [[p[0], p[1]]];
  let x = p[0];
  let y = p[1];
  const curve = (cx: number, cy: number, ex: number, ey: number) => {
    const steps = Math.ceil((Math.hypot(cx - x, cy - y) + Math.hypot(ex - cx, ey - cy)) / spacing);
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      const px = Math.round(u * u * x + 2 * u * t * cx + t * t * ex);
      const py = Math.round(u * u * y + 2 * u * t * cy + t * t * ey);
      const [lx, ly] = out[out.length - 1];
      if (Math.hypot(px - lx, py - ly) >= spacing / 2 || (k === steps && (px !== lx || py !== ly))) out.push([px, py]);
    }
    x = ex;
    y = ey;
  };
  for (let i = 1; i < n - 1; i++) curve(p[i * 2], p[i * 2 + 1], (p[i * 2] + p[i * 2 + 2]) / 2, (p[i * 2 + 1] + p[i * 2 + 3]) / 2);
  if (n > 1) curve((x + p[n * 2 - 2]) / 2, (y + p[n * 2 - 1]) / 2, p[n * 2 - 2], p[n * 2 - 1]);
  return out;
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/**
 * Rubs out what an eraser of radius `r` covers on its way from (ax, ay) to (bx, by). A line it
 * touches is cut across its width and what is left stays as separate strokes. Returns `strokes`
 * itself when nothing was touched, or when the pieces could not fit inside the drawing caps.
 */
export function eraseStrokes(strokes: Stroke[], ax: number, ay: number, bx: number, by: number, r: number): Stroke[] {
  for (const spacing of ERASE_SPACINGS) {
    const out: Stroke[] = [];
    let touched = false;
    for (const s of strokes) {
      const b = strokeBounds([s])!;
      const far = b.x0 - r > Math.max(ax, bx) || b.x1 + r < Math.min(ax, bx) || b.y0 - r > Math.max(ay, by) || b.y1 + r < Math.min(ay, by);
      const points = far ? [] : samplePath(s.p, spacing);
      const hit = points.map(([x, y]) => distanceToSegment(x, y, ax, ay, bx, by) <= r + s.w / 2);
      if (!hit.includes(true)) {
        out.push(s);
        continue;
      }
      touched = true;
      let run: number[] = [];
      const close = () => {
        if (run.length >= 4) out.push({ ...s, p: run }); // a lone leftover point would be a speck
        run = [];
      };
      points.forEach(([x, y], i) => {
        if (hit[i]) return close();
        if (run.length >= MAX_STROKE_POINTS * 2) {
          const joint = run.slice(-2);
          close();
          run = joint;
        }
        run.push(x, y);
      });
      close();
    }
    if (!touched) break;
    if (out.length <= MAX_STROKES && countPoints(out) <= MAX_DRAWING_POINTS) return out;
  }
  return strokes;
}

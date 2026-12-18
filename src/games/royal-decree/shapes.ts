// Was that a circle, a triangle or a square? Deliberately forgiving: a finger on a phone in a
// hurry draws none of them well. Only the shape asked for is tested, so the ranges may overlap.
import type { Shape } from './rules';

export type Point = readonly [number, number];

/** The smaller side of a trace must be at least this big (px). */
const MIN_SIDE = 60;
/** A very flat trace is a scribble back and forth, not a shape. */
const MIN_ASPECT = 0.4;
/** How far from closed a trace may be, as a share of its diagonal. */
const MAX_GAP = 0.4;
/** Points closer than this are a trembling finger, not the line going anywhere. */
const TREMBLE = 10;
/** A trace this many times longer than its outline is a scribble. */
const MAX_LAPS = 1.9;
/**
 * The share of its tightest box that a shape fills, at any angle: a triangle half, a circle
 * about 0.79, a square all of it.
 */
const FILL: Record<Shape, readonly [number, number]> = {
  triangle: [0, 0.68],
  circle: [0.66, 0.9],
  square: [0.8, 1.01],
};

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Convex hull (monotone chain): wobbles inside the outline don't count against anyone. */
function hullOf(points: readonly Point[]): Point[] {
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: readonly Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** The smallest rectangle, at any angle, around a hull. */
function tightestBox(hull: readonly Point[]): { w: number; h: number } {
  let best = { w: 0, h: 0 };
  let least = Infinity;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length];
    const length = distance(a, b) || 1;
    const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const along = hull.map((p) => p[0] * ux + p[1] * uy);
    const across = hull.map((p) => p[1] * ux - p[0] * uy);
    const w = Math.max(...along) - Math.min(...along);
    const h = Math.max(...across) - Math.min(...across);
    if (w * h < least) {
      least = w * h;
      best = { w, h };
    }
  });
  return best;
}

export function isShape(points: readonly Point[], shape: Shape): boolean {
  if (points.length < 6) return false;
  const hull = hullOf(points);
  if (hull.length < 3) return false;
  const { w, h } = tightestBox(hull);
  if (Math.min(w, h) < MIN_SIDE || Math.min(w, h) / Math.max(w, h) < MIN_ASPECT) return false;

  // Closed enough: one end comes back near the other end's stretch of the line (overshoot is fine).
  const quarter = Math.ceil(points.length / 4);
  const gap = Math.min(
    ...points.slice(-quarter).map((p) => distance(points[0], p)),
    ...points.slice(0, quarter).map((p) => distance(points[points.length - 1], p)),
  );
  if (gap > MAX_GAP * Math.hypot(w, h)) return false;

  // A careful, shaky tracer sends hundreds of jittery points: don't count the jitter as length.
  let from = points[0];
  let travelled = 0;
  for (const p of points) {
    const step = distance(from, p);
    if (step < TREMBLE) continue;
    travelled += step;
    from = p;
  }
  const outline = hull.reduce((sum, p, i) => sum + distance(p, hull[(i + 1) % hull.length]), 0);
  if (travelled > MAX_LAPS * outline) return false;

  const area = Math.abs(hull.reduce((sum, p, i) => sum + cross([0, 0], p, hull[(i + 1) % hull.length]), 0)) / 2;
  const fill = area / (w * h);
  const [least, most] = FILL[shape];
  return fill >= least && fill <= most;
}

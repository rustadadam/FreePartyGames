// Invariant: the largest drawing the format allows still fits in one client message.
import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE_BYTES } from '../src/shared/protocol';
import { DrawingSchema, StrokesSchema } from '../src/shared/strokeSchema';
import { eraseStrokes, makeDrawing, MAX_DRAWING_POINTS, MAX_STROKE_POINTS, STROKE_UNITS, type Stroke } from '../src/shared/strokes';

function worstCase(points: number): Stroke[] {
  const strokes: Stroke[] = [];
  for (let left = points; left > 0; left -= MAX_STROKE_POINTS) {
    const n = Math.min(MAX_STROKE_POINTS, left);
    const p: number[] = [];
    for (let i = 0; i < n; i++) p.push(STROKE_UNITS - (i % 10), STROKE_UNITS - 1 - (i % 10)); // 3-4 digit coords
    strokes.push({ c: '#abcdef', w: 80, p });
  }
  return strokes;
}

describe('stroke format', () => {
  it('a max-size drawing validates and fits in one action message', () => {
    const drawing = makeDrawing(worstCase(MAX_DRAWING_POINTS));
    expect(DrawingSchema.safeParse(drawing).success).toBe(true);
    const msg = JSON.stringify({ type: 'action', payload: { type: 'submit', drawing } });
    expect(msg.length).toBeLessThan(MAX_MESSAGE_BYTES);
  });

  it('rejects drawings over the point cap and malformed strokes', () => {
    expect(DrawingSchema.safeParse(makeDrawing(worstCase(MAX_DRAWING_POINTS + 1))).success).toBe(false);
    expect(DrawingSchema.safeParse(makeDrawing([{ c: 'red', w: 10, p: [1, 2] }])).success).toBe(false);
    expect(DrawingSchema.safeParse(makeDrawing([{ c: '#ff0000', w: 10, p: [1, 2, 3] }])).success).toBe(false);
  });
});

describe('eraser', () => {
  const line: Stroke = { c: '#ff0000', w: 10, p: [0, 500, 1000, 500] };

  it('cuts out only what it covers, and leaves lines it misses as they were', () => {
    const other: Stroke = { c: '#000000', w: 10, p: [0, 900, 1000, 900] };
    const out = eraseStrokes([line, other], 500, 450, 500, 550, 30);
    expect(out).toHaveLength(3);
    expect(out[2]).toBe(other);
    const [left, right] = out;
    expect(left.p.slice(0, 2)).toEqual([0, 500]);
    expect(right.p.slice(-2)).toEqual([1000, 500]);
    // The gap is the eraser's width: nothing of the line, round cap included, stays under it.
    expect(left.p.at(-2)! + line.w / 2).toBeLessThanOrEqual(470);
    expect(right.p[0] - line.w / 2).toBeGreaterThanOrEqual(530);
    expect(left.p.at(-2)).toBeGreaterThan(440);
  });

  it('returns the same drawing when it touches nothing', () => {
    const strokes = [line];
    expect(eraseStrokes(strokes, 500, 100, 600, 100, 30)).toBe(strokes);
  });

  it('never makes a drawing the server would refuse', () => {
    let strokes = worstCase(MAX_DRAWING_POINTS).map((s) => ({ ...s, w: 6, p: s.p.map((n, i) => (i % 2 ? n - 400 : (i * 7) % 1000)) }));
    for (let x = 0; x <= 1000; x += 50) {
      strokes = eraseStrokes(strokes, x, 0, x, 1000, 20);
      expect(StrokesSchema.safeParse(strokes).success).toBe(true);
    }
  });
});

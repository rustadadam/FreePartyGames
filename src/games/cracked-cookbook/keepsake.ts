// The keepsake picture of one dish: the plate on its gingham cloth with every sticker where the cook
// put it, over a recipe index card with the dish's name and its cook. Client only. The kit adds the footer.
import { drawStrokesBox, keepsakeFont, wrapText, type Drawing, type KeepsakeSpec } from '../../client/kit';
import type { AssetMap } from '../../client/gameModule';
import type { DishView } from './logic';
import { STICKER_BASE_PCT } from './rules';

const STAGE = '#2a1a2e';
const PAPER = '#fff8e6';
const INK = '#2a1a2e';
const TAPE = 'rgba(236, 214, 160, 0.92)';
const GINGHAM = ['#f8d28d', '#f0b655'] as const;

const outlined = new WeakMap<Drawing, Drawing>();
/** A copy of the drawing with a fat white underlay: the die-cut sticker edge. */
export function withOutline(d: Drawing): Drawing {
  let o = outlined.get(d);
  if (!o) {
    o = { ...d, strokes: [...d.strokes.map((s) => ({ ...s, c: '#ffffff', w: s.w + 26 })), ...d.strokes] };
    outlined.set(d, o);
  }
  return o;
}

/** The plate on its cloth, same look as the on-screen plate, square, side `size`, top-left at (x, y). */
function drawPlate(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 22);
  ctx.clip();
  const cell = size / 16;
  for (let r = 0; r < 16; r++) {
    for (let c = 0; c < 16; c++) {
      ctx.fillStyle = (r + c) % 2 ? GINGHAM[1] : GINGHAM[0];
      ctx.fillRect(x + c * cell, y + r * cell, cell + 0.5, cell + 0.5);
    }
  }
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.fillStyle = '#d9cfb8';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.392, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fffdf7';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.368, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** One die-cut sticker: drawn on its own, then placed with a soft shadow. */
function drawSticker(ctx: CanvasRenderingContext2D, drawing: Drawing, cx: number, cy: number, width: number, rotDeg: number): void {
  const art = withOutline(drawing);
  const side = Math.ceil(width);
  const height = Math.ceil(side / art.aspect);
  const layer = document.createElement('canvas');
  layer.width = side;
  layer.height = height;
  const lctx = layer.getContext('2d');
  if (!lctx) return;
  drawStrokesBox(lctx, art, 0, 0, side, { aspect: art.aspect });
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((rotDeg * Math.PI) / 180);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 5;
  ctx.drawImage(layer, -side / 2, -height / 2);
  ctx.restore();
}

export interface DishKeepsakeInput {
  dish: DishView;
  pantry: { asset: string; name: string }[];
  assets: AssetMap;
  /** The cook's name. */
  cook: string;
}

export function dishKeepsake({ dish, pantry, assets, cook }: DishKeepsakeInput): KeepsakeSpec {
  const W = 1200;
  const plate = 1040;
  const plateX = (W - plate) / 2;
  const plateY = 64;
  const cardY = plateY + plate + 44;
  const cardX = 80;
  const cardW = W - cardX * 2;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = keepsakeFont('display', 72);
  const titleLines = wrapText(probe, dish.title || 'Mystery dish', cardW - 80, 2);
  const cardH = 150 + titleLines.length * 80;
  const H = Math.round(cardY + cardH + 56);

  return {
    width: W,
    height: H,
    background: STAGE,
    filename: 'cracked-cookbook-dish.png',
    title: 'A dish from Cracked Cookbook',
    draw(ctx) {
      drawPlate(ctx, plateX, plateY, plate);
      for (const st of dish.stickers) {
        const asset = pantry[st.p]?.asset;
        const drawing = asset ? (assets[asset] as Drawing | undefined) : undefined;
        if (!drawing) continue;
        drawSticker(ctx, drawing, plateX + (st.x / 1000) * plate, plateY + (st.y / 1000) * plate, (STICKER_BASE_PCT * st.s * plate) / 100, st.r);
      }

      // The recipe card, with a strip of tape.
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 8);
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.translate(W / 2 - 20, cardY);
      ctx.rotate(-0.03);
      ctx.fillStyle = TAPE;
      ctx.fillRect(-90, -22, 180, 44);
      ctx.restore();

      ctx.fillStyle = INK;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.globalAlpha = 0.65;
      ctx.font = keepsakeFont('mono', 24);
      ctx.fillText((dish.meal || 'A dish').toUpperCase(), cardX + 40, cardY + 56);
      ctx.globalAlpha = 1;
      ctx.font = keepsakeFont('display', 72);
      titleLines.forEach((ln, i) => ctx.fillText(ln, cardX + 40, cardY + 56 + 78 + i * 80));
      ctx.globalAlpha = 0.65;
      ctx.font = keepsakeFont('mono', 24);
      ctx.fillText(`cooked by ${cook}`, cardX + 40, cardY + cardH - 24);
      ctx.globalAlpha = 1;
    },
  };
}

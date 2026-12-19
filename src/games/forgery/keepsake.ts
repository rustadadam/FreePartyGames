// The keepsake picture of a finished round: the shared drawing in its gilt frame, the category on
// its brass plate, the secret word, and who the forger was. Client only. The kit adds the footer.
import { drawStrokesBox, keepsakeFont, wrapText, type KeepsakeSpec, type Stroke } from '../../client/kit';
import type { Outcome } from './logic';
import { ASPECT } from './rules';

const STAGE = '#221a33';
const GILT = '#e9b949';
const SEAL = '#e5484d';
const CHALK = '#fbf6ff';
const HAZE = '#b3a6d9';

export interface ForgeryKeepsakeInput {
  strokes: Stroke[];
  category: string;
  word: string;
  /** Name of the forger, and how the round went (the same outcomes as the view). */
  forger: string;
  outcome: Outcome;
}

const OUTCOME_LINE: Record<Outcome, string> = {
  escaped: 'was the forger and escaped',
  caught: 'was the forger and was caught',
  stolen: 'was the forger and stole the win',
  void: 'was the forger and left',
};

export function forgeryKeepsake(input: ForgeryKeepsakeInput): KeepsakeSpec {
  const W = 1200;
  const framePad = 20;
  const frameW = 1040;
  const canvasW = frameW - framePad * 2;
  const canvasH = canvasW / ASPECT;
  const frameH = canvasH + framePad * 2;
  const frameX = (W - frameW) / 2;
  const frameY = 132;
  const bottom = frameY + frameH;
  const H = Math.round(bottom + 270);

  return {
    width: W,
    height: H,
    background: STAGE,
    filename: 'forgery.png',
    title: 'A round of Forgery',
    draw(ctx, w) {
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';

      // The category on a brass plate.
      ctx.font = keepsakeFont('mono', 30);
      const cat = input.category.toUpperCase();
      const plateW = Math.min(W - 160, ctx.measureText(cat).width + 90);
      ctx.fillStyle = GILT;
      ctx.beginPath();
      ctx.roundRect(w / 2 - plateW / 2, 44, plateW, 56, 6);
      ctx.fill();
      ctx.fillStyle = '#2a1f0a';
      ctx.fillText(cat, w / 2, 73);

      // The double gilt frame, and the shared drawing in it.
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;
      ctx.fillStyle = STAGE;
      ctx.fillRect(frameX, frameY, frameW, frameH);
      ctx.restore();
      ctx.strokeStyle = GILT;
      ctx.lineWidth = 8;
      ctx.strokeRect(frameX + 4, frameY + 4, frameW - 8, frameH - 8);
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.7;
      ctx.strokeRect(frameX + 14, frameY + 14, frameW - 28, frameH - 28);
      ctx.globalAlpha = 1;
      drawStrokesBox(ctx, input.strokes, frameX + framePad, frameY + framePad, canvasW, { aspect: ASPECT, paper: STAGE });

      // The wax seal on the corner of the frame.
      if (input.outcome !== 'void') {
        const sx = frameX + frameW - 40;
        const sy = bottom - 20;
        const g = ctx.createRadialGradient(sx - 16, sy - 18, 6, sx, sy, 66);
        g.addColorStop(0, '#f07a7e');
        g.addColorStop(0.55, SEAL);
        g.addColorStop(1, '#8f2428');
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(-0.2);
        ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 62, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 50, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = keepsakeFont('display', 25);
        ctx.fillText('FORGED', 0, 2);
        ctx.restore();
      }

      // The word, then who forged it.
      ctx.fillStyle = HAZE;
      ctx.font = keepsakeFont('mono', 26);
      ctx.fillText('THE WORD WAS', w / 2, bottom + 52);
      ctx.fillStyle = CHALK;
      let size = 104;
      ctx.font = keepsakeFont('display', size);
      while (ctx.measureText(input.word).width > W - 160 && size > 40) {
        size -= 4;
        ctx.font = keepsakeFont('display', size);
      }
      ctx.fillText(input.word, w / 2, bottom + 128);
      ctx.fillStyle = GILT;
      ctx.font = keepsakeFont('body', 30);
      const line = wrapText(ctx, `${input.forger} ${OUTCOME_LINE[input.outcome]}`, W - 160, 1)[0] ?? '';
      ctx.fillText(line, w / 2, bottom + 214);
    },
  };
}

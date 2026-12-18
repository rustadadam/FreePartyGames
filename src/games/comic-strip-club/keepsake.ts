// The keepsake picture of one strip: the premise in its speech bubble over the three panels, on the
// game's halftone stage. Client only. The kit adds the "Free Party Games" footer and shares it.
import { drawStrokesBox, keepsakeFont, playerOf, wrapText, type Drawing, type KeepsakeSpec } from '../../client/kit';
import type { AssetMap } from '../../client/gameModule';
import type { Lobby } from '../../shared/types';
import type { Panel } from './logic';
import { PANEL_ASPECT } from './constants';

const INK = '#14101f';
const PAPER = '#fffdf7';
const STAGE = '#1c1a3a';
const YELLOW = '#ffe14d';

const W = 1200;
const PAD = 48;
const GUTTER = 12;
const CAPTION_PX = 44;
const LINE = 54;

/** A strip as one picture. `caption` is its premise (or the remix title). */
export function stripKeepsake(caption: string, panels: Panel[], assets: AssetMap, lobby: Lobby): KeepsakeSpec {
  // Measure the caption first: the picture's height depends on how many lines it takes.
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = keepsakeFont('display', CAPTION_PX);
  const lines = wrapText(probe, caption, W - PAD * 2 - 64, 4);
  const bubbleH = lines.length * LINE + 56;
  const rowW = W - PAD * 2;
  const panelW = (rowW - GUTTER * (panels.length + 1)) / panels.length;
  const panelH = panelW / PANEL_ASPECT;
  const rowH = panelH + GUTTER * 2;
  const names = panels.map((p) => playerOf(lobby, p.by)?.name ?? 'Someone');
  const byLine = `drawn by ${names.join(' · ')}`;
  const bubbleY = PAD;
  const rowY = bubbleY + bubbleH + 40;
  const height = Math.round(rowY + rowH + 28 + 30 + PAD * 0.7);

  return {
    width: W,
    height,
    background: STAGE,
    filename: 'comic-strip.png',
    title: 'A comic strip from Comic Strip Club',
    draw(ctx, w) {
      // Halftone dots, like the stage on screen.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      for (let y = 6; y < height; y += 14) for (let x = 6; x < w; x += 14) ctx.fillRect(x, y, 3, 3);

      // The speech bubble with its tail.
      ctx.fillStyle = PAPER;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(PAD, bubbleY, rowW, bubbleH, 28);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(PAD + 70, bubbleY + bubbleH - 2);
      ctx.lineTo(PAD + 120, bubbleY + bubbleH + 34);
      ctx.lineTo(PAD + 150, bubbleY + bubbleH - 2);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(PAD + 70, bubbleY + bubbleH);
      ctx.lineTo(PAD + 120, bubbleY + bubbleH + 34);
      ctx.lineTo(PAD + 150, bubbleY + bubbleH);
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = keepsakeFont('display', CAPTION_PX);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      lines.forEach((ln, i) => ctx.fillText(ln, PAD + 32, bubbleY + 28 + LINE / 2 + i * LINE));

      // The panels in their ink gutter.
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.roundRect(PAD, rowY, rowW, rowH, 10);
      ctx.fill();
      panels.forEach((p, i) => {
        const x = PAD + GUTTER + i * (panelW + GUTTER);
        const y = rowY + GUTTER;
        const drawing = p.asset ? (assets[p.asset] as Drawing | undefined) : undefined;
        if (drawing) {
          drawStrokesBox(ctx, drawing, x, y, panelW, { aspect: PANEL_ASPECT, paper: PAPER });
        } else {
          ctx.fillStyle = PAPER;
          ctx.fillRect(x, y, panelW, panelH);
          if (p.asset === null) {
            ctx.fillStyle = '#6b6480';
            ctx.font = keepsakeFont('mono', 22);
            ctx.textAlign = 'center';
            ctx.fillText('blank panel', x + panelW / 2, y + panelH / 2);
            ctx.textAlign = 'left';
          }
        }
      });

      ctx.fillStyle = YELLOW;
      ctx.font = keepsakeFont('mono', 22);
      ctx.textBaseline = 'alphabetic';
      let by = byLine;
      while (by.length > 8 && ctx.measureText(by).width > rowW) by = `${by.slice(0, -2)}…`;
      ctx.fillText(by, PAD, rowY + rowH + 38);
    },
  };
}

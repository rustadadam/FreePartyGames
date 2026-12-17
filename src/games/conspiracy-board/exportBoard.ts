// Browser-only PNG exporter for the final Grand Conspiracy Board.
// Renders mini corkboards for the Top 3 conspiracies, the central Mastermind Polaroid,
// labelled red strings, red marker strokes, and the winning Grand Conspiracy.
import type { AssetMap } from '../../client/gameModule';
import type { Drawing } from '../../client/kit';
import { STROKE_UNITS, type Stroke } from '../../client/kit';
import { HOUSE_CARD_MAP, type CardShape } from './content';
import type { CaseBoardView, EvidenceRef } from './logic';
import { BOARD_UNITS, LEAD_SPOT, SUSPECT_NODE, edgeLabelText, placeEdgeTags } from './rules';

export interface ExportBoardInput {
  masterPhoto: EvidenceRef;
  masterLabel: string;
  topCases: CaseBoardView[];
  canonTheory: string;
  canonAuthor: string;
  assets: AssetMap;
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawHouseShapes(ctx: CanvasRenderingContext2D, shapes: CardShape[], x: number, y: number, size: number, bg: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.clip();
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, size, size);

  ctx.translate(x, y);
  const scale = size / 100;
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const s of shapes) {
    ctx.save();
    if (s.t === 'circle') {
      ctx.beginPath();
      ctx.arc(s.cx, s.cy, s.r, 0, Math.PI * 2);
      if (s.fill && s.fill !== 'none') {
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = s.sw ?? 2;
        ctx.stroke();
      }
    } else if (s.t === 'ellipse') {
      ctx.translate(s.cx, s.cy);
      if (s.rot) ctx.rotate((s.rot * Math.PI) / 180);
      ctx.beginPath();
      ctx.ellipse(0, 0, s.rx, s.ry, 0, 0, Math.PI * 2);
      if (s.fill && s.fill !== 'none') {
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = s.sw ?? 2;
        ctx.stroke();
      }
    } else if (s.t === 'rect') {
      if (s.rot) {
        ctx.translate(s.x + s.w / 2, s.y + s.h / 2);
        ctx.rotate((s.rot * Math.PI) / 180);
        ctx.translate(-(s.x + s.w / 2), -(s.y + s.h / 2));
      }
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function' && s.rx) {
        ctx.roundRect(s.x, s.y, s.w, s.h, s.rx);
      } else {
        ctx.rect(s.x, s.y, s.w, s.h);
      }
      if (s.fill && s.fill !== 'none') {
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = s.sw ?? 2;
        ctx.stroke();
      }
    } else if (s.t === 'line') {
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.strokeStyle = s.stroke;
      ctx.lineWidth = s.sw;
      ctx.stroke();
    } else if (s.t === 'polygon') {
      ctx.beginPath();
      for (let i = 0; i < s.pts.length; i += 2) {
        if (i === 0) ctx.moveTo(s.pts[i], s.pts[i + 1]);
        else ctx.lineTo(s.pts[i], s.pts[i + 1]);
      }
      ctx.closePath();
      if (s.fill && s.fill !== 'none') {
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = s.sw ?? 2;
        ctx.stroke();
      }
    } else if (s.t === 'path' && typeof Path2D !== 'undefined') {
      const path = new Path2D(s.d);
      if (s.fill && s.fill !== 'none') {
        ctx.fillStyle = s.fill;
        ctx.fill(path);
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = s.sw ?? 2;
        ctx.stroke(path);
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawStrokesOnBox(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], x: number, y: number, size: number): void {
  if (!strokes.length) return;
  ctx.save();
  ctx.translate(x, y);
  const k = size / STROKE_UNITS;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(250, 246, 237, 0.85)';
  ctx.shadowBlur = 4;
  for (const s of strokes) {
    if (s.p.length < 2) continue;
    ctx.strokeStyle = s.c;
    ctx.lineWidth = s.w * k;
    ctx.beginPath();
    ctx.moveTo(s.p[0] * k, s.p[1] * k);
    for (let i = 2; i < s.p.length; i += 2) {
      ctx.lineTo(s.p[i] * k, s.p[i + 1] * k);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const cand = line ? `${line} ${w}` : w;
    if (ctx.measureText(cand).width <= maxWidth) {
      line = cand;
    } else {
      if (line) lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

async function drawEvidenceBox(
  ctx: CanvasRenderingContext2D,
  evidence: EvidenceRef,
  x: number,
  y: number,
  size: number,
  assets: AssetMap,
): Promise<void> {
  if (evidence.kind === 'upload') {
    const dataUrl = assets[evidence.assetId];
    if (typeof dataUrl === 'string') {
      const img = await loadImg(dataUrl);
      if (img) {
        ctx.drawImage(img, x, y, size, size);
        return;
      }
    }
  } else {
    const card = HOUSE_CARD_MAP[evidence.cardId];
    if (card) {
      drawHouseShapes(ctx, card.shapes, x, y, size, card.bg);
      return;
    }
  }
  ctx.fillStyle = '#e8be78';
  ctx.fillRect(x, y, size, size);
}

async function drawPolaroid(
  ctx: CanvasRenderingContext2D,
  opts: {
    cx: number;
    cy: number;
    photoSize: number;
    tiltDeg: number;
    evidence: EvidenceRef;
    caption: string;
    pinColor?: string;
    assets: AssetMap;
  },
): Promise<{ pinX: number; pinY: number }> {
  const { cx, cy, photoSize, tiltDeg, evidence, caption, pinColor = '#d92638', assets } = opts;
  const pad = Math.round(photoSize * 0.08);
  const chin = Math.round(photoSize * 0.34);
  const w = photoSize + pad * 2;
  const h = photoSize + pad + chin;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((tiltDeg * Math.PI) / 180);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#faf6ed';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.shadowColor = 'transparent';

  ctx.strokeStyle = 'rgba(34, 20, 8, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(-w / 2, -h / 2, w, h);

  const px = -photoSize / 2;
  const py = -h / 2 + pad;
  await drawEvidenceBox(ctx, evidence, px, py, photoSize, assets);

  ctx.fillStyle = '#221408';
  const fontSize = Math.max(11, Math.round(photoSize * 0.11));
  ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const lines = wrapLines(ctx, caption, photoSize, 2);
  lines.forEach((ln, i) => {
    ctx.fillText(ln, 0, py + photoSize + Math.round(pad * 0.65) + i * (fontSize + 2));
  });

  const pinYLocal = -h / 2 + 6;
  ctx.beginPath();
  ctx.arc(0, pinYLocal, 8, 0, Math.PI * 2);
  ctx.fillStyle = pinColor;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#221408';
  ctx.stroke();
  ctx.restore();

  const rad = (tiltDeg * Math.PI) / 180;
  return {
    pinX: cx - pinYLocal * Math.sin(rad),
    pinY: cy + pinYLocal * Math.cos(rad),
  };
}

async function drawCaseCluster(
  ctx: CanvasRenderingContext2D,
  c: CaseBoardView,
  rankNum: number,
  cx: number,
  cy: number,
  assets: AssetMap,
): Promise<{ pinX: number; pinY: number }> {
  const boardSize = 240;
  const bx = cx - boardSize / 2;
  const by = cy - boardSize / 2 - 20;

  const scale = boardSize / BOARD_UNITS;
  const nodePt = (node: number): { x: number; y: number } | null => {
    if (node === SUSPECT_NODE) return { x: bx + LEAD_SPOT.x * scale, y: by + (LEAD_SPOT.y - 30) * scale };
    const p = c.placed.find((x) => x.idx === node);
    return p ? { x: bx + p.x * scale, y: by + (p.y - 20) * scale } : null;
  };

  ctx.save();
  ctx.strokeStyle = '#d92638';
  ctx.lineWidth = 2.5;
  for (const [a, b] of c.edges) {
    const pA = nodePt(a);
    const pB = nodePt(b);
    if (!pA || !pB) continue;
    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.stroke();
  }
  ctx.restore();

  // Paper tags on the strings, drawn before the Polaroids so they sit beneath the photos.
  ctx.save();
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const spots = placeEdgeTags(c.edges, (n) => {
    const pt = nodePt(n);
    return pt ? { x: (pt.x - bx) / scale, y: (pt.y - by) / scale } : null;
  }, 42);
  c.edges.forEach(([, , label], k) => {
    const at = spots[k];
    if (!at) return;
    const text = edgeLabelText(label);
    const mx = bx + at.x * scale;
    const my = by + at.y * scale;
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = '#fdfaf2';
    ctx.strokeStyle = 'rgba(34, 20, 8, 0.45)';
    ctx.lineWidth = 1;
    ctx.fillRect(mx - w / 2, my - 8, w, 16);
    ctx.strokeRect(mx - w / 2, my - 8, w, 16);
    ctx.fillStyle = '#221408';
    ctx.fillText(text, mx, my + 0.5);
  });
  ctx.restore();

  const leadPin = await drawPolaroid(ctx, {
    cx: bx + LEAD_SPOT.x * scale,
    cy: by + LEAD_SPOT.y * scale,
    photoSize: 56,
    tiltDeg: -2,
    evidence: c.lead.photo,
    caption: c.lead.label,
    assets,
  });

  for (const p of c.placed) {
    const card = c.hand[p.idx];
    if (!card) continue;
    await drawPolaroid(ctx, {
      cx: bx + p.x * scale,
      cy: by + p.y * scale,
      photoSize: Math.round(48 * p.s),
      tiltDeg: p.r,
      evidence: card.photo,
      caption: card.label,
      assets,
    });
  }

  if (c.markAsset) {
    const drawing = assets[c.markAsset] as Drawing | undefined;
    if (drawing?.strokes) drawStrokesOnBox(ctx, drawing.strokes, bx, by, boardSize);
  }

  // Pinned parchment note card directly beneath the cluster
  const noteW = 280;
  const noteH = 62;
  const nx = cx - noteW / 2;
  const ny = by + boardSize + 10;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#fdfaf2';
  ctx.fillRect(nx, ny, noteW, noteH);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(34, 20, 8, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(nx, ny, noteW, noteH);

  ctx.fillStyle = '#c81e32';
  ctx.font = '700 13px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(`#${rankNum}`, nx + 10, ny + 10);

  ctx.fillStyle = '#221408';
  ctx.font = '700 13px system-ui, sans-serif';
  const lines = wrapLines(ctx, c.story, noteW - 44, 2);
  lines.forEach((ln, i) => ctx.fillText(ln, nx + 34, ny + 10 + i * 18));
  ctx.restore();

  return leadPin;
}

export async function exportBoardPng(input: ExportBoardInput): Promise<void> {
  const W = 1400;
  const H = 920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#3b2519';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(255, 232, 194, 0.05)';
  for (let y = 12; y < H; y += 22) {
    for (let x = 12; x < W; x += 24) {
      ctx.fillRect(x + ((y * 7) % 11), y, 3, 3);
    }
  }

  ctx.strokeStyle = '#221408';
  ctx.lineWidth = 24;
  ctx.strokeRect(12, 12, W - 24, H - 24);

  ctx.fillStyle = '#e8be78';
  ctx.font = '700 22px monospace';
  ctx.textAlign = 'left';
  ctx.fillText('CONSPIRACY BOARD · GRAND CONSPIRACY ARCHIVE', 48, 56);

  const center = { x: 700, y: 545 };
  const spots = [
    { x: 250, y: 225 },
    { x: 700, y: 215 },
    { x: 1150, y: 225 },
  ];

  const pinAnchors: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < input.topCases.length && i < spots.length; i++) {
    const anchor = await drawCaseCluster(ctx, input.topCases[i], i + 1, spots[i].x, spots[i].y, input.assets);
    pinAnchors.push({ x: anchor.pinX, y: anchor.pinY });
  }

  const centerPinX = center.x;
  const centerPinY = center.y - 120;
  ctx.save();
  ctx.strokeStyle = '#d92638';
  ctx.lineWidth = 4;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 4;
  for (const a of pinAnchors) {
    ctx.beginPath();
    ctx.moveTo(centerPinX, centerPinY);
    const midX = (centerPinX + a.x) / 2;
    const midY = (centerPinY + a.y) / 2 + 24;
    ctx.quadraticCurveTo(midX, midY, a.x, a.y);
    ctx.stroke();
  }
  ctx.restore();

  const masterLabel = input.masterLabel || (input.masterPhoto.kind === 'house' ? HOUSE_CARD_MAP[input.masterPhoto.cardId]?.label : '') || 'The Mastermind';
  await drawPolaroid(ctx, {
    cx: center.x,
    cy: center.y,
    photoSize: 195,
    tiltDeg: -1.5,
    evidence: input.masterPhoto,
    caption: masterLabel,
    assets: input.assets,
  });

  ctx.save();
  ctx.translate(1155, 86);
  ctx.rotate(-0.14);
  ctx.strokeStyle = '#c81e32';
  ctx.lineWidth = 6;
  ctx.strokeRect(-140, -34, 280, 68);
  ctx.fillStyle = '#c81e32';
  ctx.font = '800 32px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CASE CLOSED', 0, 2);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = '#fdfaf2';
  ctx.strokeStyle = '#221408';
  ctx.lineWidth = 4;
  ctx.fillRect(110, 715, W - 220, 170);
  ctx.strokeRect(110, 715, W - 220, 170);

  ctx.fillStyle = '#c81e32';
  ctx.font = '700 18px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`GRAND CONSPIRACY · FILED BY ${input.canonAuthor.toUpperCase()}`, W / 2, 747);

  ctx.fillStyle = '#221408';
  ctx.font = '700 25px Georgia, serif';
  const theoryLines = wrapLines(ctx, `"${input.canonTheory}"`, W - 280, 3);
  theoryLines.forEach((ln, idx) => {
    ctx.fillText(ln, W / 2, 785 + idx * 34);
  });
  ctx.restore();

  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'conspiracy-board.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

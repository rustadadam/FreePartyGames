// Browser-only PNG exporter for the final Mastermind Conspiracy Board.
// Renders Polaroids, House SVG shapes, uploaded photos, red marker strokes, red strings,
// and the winning Canon Theory onto an offscreen canvas and downloads a PNG.
import type { AssetMap } from '../../client/gameModule';
import type { Drawing } from '../../client/kit';
import { STROKE_UNITS, type Stroke } from '../../client/kit';
import { HOUSE_CARD_MAP, type CardShape } from './content';
import type { EvidenceRef, FinalePin } from './logic';

export interface ExportBoardInput {
  masterPhoto: EvidenceRef;
  pins: FinalePin[];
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

async function drawPolaroid(
  ctx: CanvasRenderingContext2D,
  opts: {
    cx: number;
    cy: number;
    photoSize: number;
    tiltDeg: number;
    evidence: EvidenceRef;
    markAsset?: string | null;
    caption: string;
    pinColor?: string;
    assets: AssetMap;
  },
): Promise<{ pinX: number; pinY: number }> {
  const { cx, cy, photoSize, tiltDeg, evidence, markAsset, caption, pinColor = '#d92638', assets } = opts;
  const pad = Math.round(photoSize * 0.08);
  const chin = Math.round(photoSize * 0.34);
  const w = photoSize + pad * 2;
  const h = photoSize + pad + chin;

  let img: HTMLImageElement | null = null;
  if (evidence.kind === 'upload') {
    const dataUrl = assets[evidence.assetId];
    if (typeof dataUrl === 'string') img = await loadImg(dataUrl);
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((tiltDeg * Math.PI) / 180);

  // Drop shadow + Polaroid paper
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#faf6ed';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.shadowColor = 'transparent';

  // Subtle frame outline
  ctx.strokeStyle = 'rgba(34, 20, 8, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(-w / 2, -h / 2, w, h);

  // Photo well
  const px = -photoSize / 2;
  const py = -h / 2 + pad;
  if (evidence.kind === 'upload' && img) {
    ctx.drawImage(img, px, py, photoSize, photoSize);
  } else if (evidence.kind === 'house') {
    const card = HOUSE_CARD_MAP[evidence.cardId];
    if (card) {
      drawHouseShapes(ctx, card.shapes, px, py, photoSize, card.bg);
    }
  } else {
    ctx.fillStyle = '#e8be78';
    ctx.fillRect(px, py, photoSize, photoSize);
  }

  // Optional red marker overlay
  if (markAsset) {
    const drawing = assets[markAsset] as Drawing | undefined;
    if (drawing?.strokes) drawStrokesOnBox(ctx, drawing.strokes, px, py, photoSize);
  }

  // Caption on chin
  ctx.fillStyle = '#221408';
  const fontSize = Math.max(13, Math.round(photoSize * 0.095));
  ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const lines = wrapLines(ctx, caption, photoSize, 2);
  lines.forEach((ln, i) => {
    ctx.fillText(ln, 0, py + photoSize + Math.round(pad * 0.65) + i * (fontSize + 3));
  });

  // Pushpin at top center
  const pinYLocal = -h / 2 + 8;
  ctx.beginPath();
  ctx.arc(0, pinYLocal, 10, 0, Math.PI * 2);
  ctx.fillStyle = pinColor;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#221408';
  ctx.stroke();
  ctx.restore();

  const rad = (tiltDeg * Math.PI) / 180;
  return {
    pinX: cx - pinYLocal * Math.sin(rad),
    pinY: cy + pinYLocal * Math.cos(rad),
  };
}

export async function exportBoardPng(input: ExportBoardInput): Promise<void> {
  const W = 1400;
  const H = 920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Cork background
  ctx.fillStyle = '#3b2519';
  ctx.fillRect(0, 0, W, H);

  // Subtle cork grain dots
  ctx.fillStyle = 'rgba(255, 232, 194, 0.05)';
  for (let y = 12; y < H; y += 22) {
    for (let x = 12; x < W; x += 24) {
      ctx.fillRect(x + ((y * 7) % 11), y, 3, 3);
    }
  }

  // Corkboard wooden frame
  ctx.strokeStyle = '#221408';
  ctx.lineWidth = 24;
  ctx.strokeRect(12, 12, W - 24, H - 24);

  // Header label
  ctx.fillStyle = '#e8be78';
  ctx.font = '700 22px monospace';
  ctx.textAlign = 'left';
  ctx.fillText('CONSPIRACY BOARD · ROYAL EVIDENCE ARCHIVE', 48, 56);

  // Compute pin positions around center (700, 380)
  const center = { x: 700, y: 375 };
  const spots = [
    { x: 255, y: 235, tilt: -5 },
    { x: 1145, y: 235, tilt: 5 },
    { x: 255, y: 550, tilt: 4 },
    { x: 1145, y: 550, tilt: -4 },
  ];

  // Pre-compute pin anchors for red strings (drawn first underneath, or strings drawn to top pins)
  const pinAnchors: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < input.pins.length && i < spots.length; i++) {
    const pin = input.pins[i];
    const spot = spots[i];
    const ev = pin.kind === 'leak' ? pin.photos[0] : pin.photo;
    const cap = pin.kind === 'leak' ? pin.headline : pin.opName;
    const anchor = await drawPolaroid(ctx, {
      cx: spot.x,
      cy: spot.y,
      photoSize: 168,
      tiltDeg: spot.tilt,
      evidence: ev,
      markAsset: pin.kind === 'mark' ? pin.markAsset : null,
      caption: cap,
      assets: input.assets,
    });
    pinAnchors.push({ x: anchor.pinX, y: anchor.pinY });
  }

  // Draw red strings from center top pin to each outer pin
  const centerPinX = center.x;
  const centerPinY = center.y - 140;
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

  // Draw central Mastermind Polaroid on top of string origin
  const masterLabel =
    input.masterPhoto.kind === 'house'
      ? HOUSE_CARD_MAP[input.masterPhoto.cardId]?.label ?? 'THE MASTERMIND'
      : 'THE MASTERMIND';
  await drawPolaroid(ctx, {
    cx: center.x,
    cy: center.y,
    photoSize: 230,
    tiltDeg: -1.5,
    evidence: input.masterPhoto,
    caption: masterLabel,
    assets: input.assets,
  });

  // Tilted CASE CLOSED stamp
  ctx.save();
  ctx.translate(1065, 110);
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

  // Winning Canon Theory banner at bottom
  ctx.save();
  ctx.fillStyle = '#fdfaf2';
  ctx.strokeStyle = '#221408';
  ctx.lineWidth = 4;
  ctx.fillRect(140, 720, W - 280, 150);
  ctx.strokeRect(140, 720, W - 280, 150);

  ctx.fillStyle = '#c81e32';
  ctx.font = '700 18px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`CANON CONSPIRACY · FILED BY ${input.canonAuthor.toUpperCase()}`, W / 2, 752);

  ctx.fillStyle = '#221408';
  ctx.font = '700 28px Georgia, serif';
  const theoryLines = wrapLines(ctx, `"${input.canonTheory}"`, W - 360, 2);
  theoryLines.forEach((ln, idx) => {
    ctx.fillText(ln, W / 2, 795 + idx * 36);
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

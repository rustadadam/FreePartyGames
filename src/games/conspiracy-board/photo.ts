// Browser-only photo upload & compression helper (imported only by ui.tsx).
// Center-crops to a square, scales to 420x420, strips EXIF/GPS via canvas redraw,
// and steps quality down until the data URL fits comfortably under 45 KB.
import { PHOTO_SIZE_PX, TARGET_DATA_URL_CHARS } from './rules';

const QUALITIES = [0.72, 0.55, 0.4, 0.3];

interface LoadedSource {
  width: number;
  height: number;
  draw(ctx: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number): void;
  close(): void;
}

async function decodeImage(file: File): Promise<LoadedSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return {
        width: bmp.width,
        height: bmp.height,
        draw: (ctx, sx, sy, sw, sh, dw, dh) => ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, dw, dh),
        close: () => bmp.close(),
      };
    } catch {
      // Fallback to <img> element below for edge formats/older Safari quirks.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = url;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, sx, sy, sw, sh, dw, dh) => ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh),
      close: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function encodeCanvas(canvas: HTMLCanvasElement, quality: number): string {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp;base64,')) return webp;
  const jpeg = canvas.toDataURL('image/jpeg', quality);
  if (jpeg.startsWith('data:image/jpeg;base64,')) return jpeg;
  throw new Error('Browser could not encode WebP or JPEG');
}

export async function compressEvidencePhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file.');
  }
  const src = await decodeImage(file);
  try {
    if (!src.width || !src.height) throw new Error('Image has zero dimensions.');
    const side = Math.min(src.width, src.height);
    const sx = Math.floor((src.width - side) / 2);
    const sy = Math.floor((src.height - side) / 2);

    for (const size of [PHOTO_SIZE_PX, 320, 240]) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.fillStyle = '#faf6ed';
      ctx.fillRect(0, 0, size, size);
      src.draw(ctx, sx, sy, side, side, size, size);

      for (const q of QUALITIES) {
        const dataUrl = encodeCanvas(canvas, q);
        if (dataUrl.length <= TARGET_DATA_URL_CHARS) return dataUrl;
      }
    }
    throw new Error('Photo is still too large after compression.');
  } finally {
    src.close();
  }
}

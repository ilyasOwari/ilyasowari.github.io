// Import any browser-supported image (PNG, JPG, WebP, SVG, GIF, BMP, AVIF) as a standalone
// standard vertical A4 page containing one proportional, independently movable/editable image block.
import { newId } from '../../model/blockOps.js';
import { putImage } from '../../core/imageStore.js';
import { snapshotPage } from '../../core/history.js';

export const A4_W = 595.28;
export const A4_H = 841.89;
const A4_MARGIN = 24;

export function isImageFile(file) {
  if (!file) return false;
  if (file.type && /^image\//i.test(file.type)) return true;
  return /\.(png|jpe?g|webp|gif|bmp|svg|avif|jfif)$/i.test(file.name || '');
}

export function fitImageIntoPage(width, height, pageW = A4_W, pageH = A4_H, margin = A4_MARGIN) {
  const w0 = Math.max(1, Number(width) || 1);
  const h0 = Math.max(1, Number(height) || 1);
  const maxW = pageW - 2 * margin;
  const maxH = pageH - 2 * margin;
  const sc = Math.min(maxW / w0, maxH / h0);
  const bw = Math.round(w0 * sc * 10) / 10;
  const bh = Math.round(h0 * sc * 10) / 10;
  const x = Math.round(((pageW - bw) * 0.5) * 10) / 10;
  const y = Math.round(((pageH - bh) * 0.5) * 10) / 10;
  return { x, y, bw, bh };
}

export function fitImageIntoA4(width, height, margin = A4_MARGIN) {
  return fitImageIntoPage(width, height, A4_W, A4_H, margin);
}

export async function decodeImageFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('image_decode_failed'));
      img.src = url;
    });
    const nw = im.naturalWidth || im.width || 800;
    const nh = im.naturalHeight || im.height || 600;
    const k = Math.min(1, 2400 / Math.max(1, nw, nh));
    const cw = Math.max(1, Math.round(nw * k));
    const ch = Math.max(1, Math.round(nh * k));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(im, 0, 0, cw, ch);
    const rgba = ctx.getImageData(0, 0, cw, ch).data;
    let hasAlpha = false;
    for (let i = 3; i < rgba.length; i += 4) {
      if (rgba[i] < 250) { hasAlpha = true; break; }
    }
    const dataUrl = hasAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.90);
    return { dataUrl, width: nw, height: nh };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function buildA4ImagePage(dataUrl, width, height, opts = {}) {
  const portW = opts && opts.pageW > 40 ? opts.pageW : A4_W;
  const portH = opts && opts.pageH > 40 ? opts.pageH : A4_H;
  const isLand = width > height * 1.05;
  const pw = isLand ? Math.max(portW, portH) : Math.min(portW, portH);
  const ph = isLand ? Math.min(portW, portH) : Math.max(portW, portH);
  const { x, y, bw, bh } = fitImageIntoPage(width, height, pw, ph);
  const block = {
    id: newId('b'),
    kind: 'inserted',
    x,
    y,
    s: 1,
    bw,
    bh,
    parts: [],
    free: true,
    inserted: { type: 'image', imgId: putImage(dataUrl) },
  };
  const pg = {
    id: newId('pg'),
    srcIndex: null,
    w: pw,
    h: ph,
    blocks: [block],
    deleted: [],
    erase: [],
    whiteBg: false,
    version: 1,
  };
  pg.initial = snapshotPage(pg);
  return pg;
}

export async function importImageFileAsPage(file, opts = {}) {
  const { dataUrl, width, height } = await decodeImageFile(file);
  return buildA4ImagePage(dataUrl, width, height, opts);
}

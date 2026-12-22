// Pixel-truth orphan ink detector: promotes any unsegmented visible graphic
// left on the original page raster into a selectable, movable image block.
import { putImage } from '../../core/imageStore.js';
import { snapshotPage } from '../../core/history.js';
import { newId } from '../../model/blockOps.js';

const CELL = 4;
const INK_DIFF = 40;

function isInkPixel(rgba, idx, nat) {
  if (rgba[idx + 3] < 32) return false;
  const d = Math.abs(rgba[idx] - nat[0]) + Math.abs(rgba[idx + 1] - nat[1]) + Math.abs(rgba[idx + 2] - nat[2]);
  return d > INK_DIFF;
}

export function hasVisibleInkInRect(canvas, pageW, pageH, rect, naturalRgb = [255, 255, 255]) {
  if (!canvas || !rect || rect.w < 4 || rect.h < 4 || !pageW || !pageH) return false;
  const sx = canvas.width / pageW, sy = canvas.height / pageH;
  const px0 = Math.max(0, Math.floor(rect.x * sx));
  const py0 = Math.max(0, Math.floor(rect.y * sy));
  const px1 = Math.min(canvas.width, Math.ceil((rect.x + rect.w) * sx));
  const py1 = Math.min(canvas.height, Math.ceil((rect.y + rect.h) * sy));
  const pw = px1 - px0, ph = py1 - py0;
  if (pw < 2 || ph < 2) return false;
  let data;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    data = ctx && ctx.getImageData(px0, py0, pw, ph).data;
  } catch {
    return false;
  }
  if (!data) return false;
  const step = Math.max(1, Math.floor(Math.min(pw, ph) / 48));
  let inkCount = 0, total = 0;
  for (let y = 0; y < ph; y += step) {
    for (let x = 0; x < pw; x += step) {
      total++;
      if (isInkPixel(data, (y * pw + x) * 4, naturalRgb)) inkCount++;
    }
  }
  return inkCount >= 12 && (inkCount / Math.max(1, total)) >= 0.008;
}

function markRectCovered(covered, cols, rows, x0, y0, x1, y1) {
  const cx0 = Math.max(0, Math.floor(x0 / CELL));
  const cy0 = Math.max(0, Math.floor(y0 / CELL));
  const cx1 = Math.min(cols - 1, Math.floor(x1 / CELL));
  const cy1 = Math.min(rows - 1, Math.floor(y1 / CELL));
  for (let cy = cy0; cy <= cy1; cy++) {
    const rowOff = cy * cols;
    for (let cx = cx0; cx <= cx1; cx++) covered[rowOff + cx] = 1;
  }
}

function outerRingIsPaper(rgba, imgW, imgH, pageW, pageH, box, nat) {
  const sx = imgW / pageW, sy = imgH / pageH;
  const ring = 4;
  const pts = [];
  const xL = Math.max(2, box.x0 - ring), xR = Math.min(pageW - 2, box.x1 + ring);
  const yT = Math.max(2, box.y0 - ring), yB = Math.min(pageH - 2, box.y1 + ring);
  const stepsX = Math.max(4, Math.min(16, Math.round((box.x1 - box.x0) / 10)));
  const stepsY = Math.max(4, Math.min(16, Math.round((box.y1 - box.y0) / 10)));
  for (let i = 0; i <= stepsX; i++) {
    const x = box.x0 + ((box.x1 - box.x0) * i) / stepsX;
    pts.push([x, yT], [x, yB]);
  }
  for (let i = 1; i < stepsY; i++) {
    const y = box.y0 + ((box.y1 - box.y0) * i) / stepsY;
    pts.push([xL, y], [xR, y]);
  }
  let paper = 0;
  for (const [px, py] of pts) {
    const ix = Math.max(0, Math.min(imgW - 1, Math.round(px * sx)));
    const iy = Math.max(0, Math.min(imgH - 1, Math.round(py * sy)));
    if (!isInkPixel(rgba, (iy * imgW + ix) * 4, nat)) paper++;
  }
  return pts.length > 0 && (paper / pts.length) >= 0.55;
}

export function detectOrphanInkRects(rgba, imgW, imgH, pageW, pageH, coveredRects = [], frameRects = [], naturalRgb = [255, 255, 255]) {
  if (!rgba || !imgW || !imgH || !pageW || !pageH) return [];
  const cols = Math.ceil(pageW / CELL), rows = Math.ceil(pageH / CELL);
  const covered = new Uint8Array(cols * rows);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const px = cx * CELL, py = cy * CELL;
      if (px < 10 || px + CELL > pageW - 10 || py < 10 || py + CELL > pageH - 10) covered[cy * cols + cx] = 1;
    }
  }
  for (const r of coveredRects) {
    if (!r || r.w <= 0 || r.h <= 0) continue;
    markRectCovered(covered, cols, rows, r.x - 3, r.y - 3, r.x + r.w + 3, r.y + r.h + 3);
  }
  for (const f of frameRects) {
    if (!f || f.w <= 0 || f.h <= 0) continue;
    const fx1 = f.x + f.w, fy1 = f.y + f.h;
    markRectCovered(covered, cols, rows, f.x - 5, f.y - 5, fx1 + 5, f.y + 5);
    markRectCovered(covered, cols, rows, f.x - 5, fy1 - 5, fx1 + 5, fy1 + 5);
    markRectCovered(covered, cols, rows, f.x - 5, f.y - 5, f.x + 5, fy1 + 5);
    markRectCovered(covered, cols, rows, fx1 - 5, f.y - 5, fx1 + 5, fy1 + 5);
  }
  const sx = imgW / pageW, sy = imgH / pageH;
  const ink = new Uint8Array(cols * rows);
  let totalUncoveredInk = 0;
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const idx = cy * cols + cx;
      if (covered[idx]) continue;
      let hits = 0;
      for (let dy = 0; dy < 3; dy++) {
        const py = Math.min(imgH - 1, Math.floor((cy * CELL + ((dy + 0.5) * CELL) / 3) * sy));
        for (let dx = 0; dx < 3; dx++) {
          const px = Math.min(imgW - 1, Math.floor((cx * CELL + ((dx + 0.5) * CELL) / 3) * sx));
          if (isInkPixel(rgba, (py * imgW + px) * 4, naturalRgb)) hits++;
        }
      }
      if (hits >= 2) { ink[idx] = 1; totalUncoveredInk++; }
    }
  }
  if (totalUncoveredInk > cols * rows * 0.35) return [];

  const seen = new Uint8Array(cols * rows);
  const raw = [];
  for (let sy0 = 0; sy0 < rows; sy0++) {
    for (let sx0 = 0; sx0 < cols; sx0++) {
      const start = sy0 * cols + sx0;
      if (!ink[start] || seen[start]) continue;
      const q = [start];
      seen[start] = 1;
      let minX = sx0, maxX = sx0, minY = sy0, maxY = sy0, count = 0;
      for (let qi = 0; qi < q.length; qi++) {
        const cur = q[qi];
        const cx = cur % cols, cy = (cur - cx) / cols;
        count++;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
        for (let ny = Math.max(0, cy - 2); ny <= Math.min(rows - 1, cy + 2); ny++) {
          for (let nx = Math.max(0, cx - 2); nx <= Math.min(cols - 1, cx + 2); nx++) {
            const ni = ny * cols + nx;
            if (!seen[ni] && ink[ni]) { seen[ni] = 1; q.push(ni); }
          }
        }
      }
      const x0 = minX * CELL, y0 = minY * CELL;
      const x1 = Math.min(pageW, (maxX + 1) * CELL), y1 = Math.min(pageH, (maxY + 1) * CELL);
      const w = x1 - x0, h = y1 - y0;
      if (count < 16 || w < 22 || h < 22 || w * h < 600) continue;
      if ((h < 14 && w > h * 5) || (w < 14 && h > w * 5)) continue;
      if (w > pageW * 0.88 || h > pageH * 0.78 || w * h > pageW * pageH * 0.48) continue;
      if (!outerRingIsPaper(rgba, imgW, imgH, pageW, pageH, { x0, y0, x1, y1 }, naturalRgb)) continue;
      const pad = 2;
      const rx0 = Math.max(0, x0 - pad), ry0 = Math.max(0, y0 - pad);
      const rx1 = Math.min(pageW, x1 + pad), ry1 = Math.min(pageH, y1 + pad);
      raw.push({ x: rx0, y: ry0, w: rx1 - rx0, h: ry1 - ry0 });
    }
  }
  const merged = [];
  for (const r of raw) {
    const hit = merged.find((m) => Math.min(m.x + m.w, r.x + r.w) > Math.max(m.x, r.x) - 2 && Math.min(m.y + m.h, r.y + r.h) > Math.max(m.y, r.y) - 2);
    if (!hit) { merged.push({ ...r }); continue; }
    const x0 = Math.min(hit.x, r.x), y0 = Math.min(hit.y, r.y);
    const x1 = Math.max(hit.x + hit.w, r.x + r.w), y1 = Math.max(hit.y + hit.h, r.y + r.h);
    hit.x = x0; hit.y = y0; hit.w = x1 - x0; hit.h = y1 - y0;
  }
  return merged;
}

export function promoteOrphanInkBlocks(page, origCanvas, naturalRgb = [255, 255, 255]) {
  if (!page) return 0;
  page._orphanScanned = true;
  if (!origCanvas || !origCanvas.width || !origCanvas.height || typeof document === 'undefined') return 0;
  const pageW = page.w || 595, pageH = page.h || 842;
  const coveredRects = [];
  for (const b of page.blocks || []) {
    const s = b.s || 1;
    coveredRects.push({ x: b.x, y: b.y, w: b.bw * s, h: b.bh * s });
  }
  for (const e of page.erase || []) coveredRects.push({ x: e.x, y: e.y, w: e.w, h: e.h });
  let rgba;
  try {
    const ctx = origCanvas.getContext('2d', { willReadFrequently: true });
    rgba = ctx && ctx.getImageData(0, 0, origCanvas.width, origCanvas.height).data;
  } catch {
    return 0;
  }
  if (!rgba) return 0;
  const rects = detectOrphanInkRects(rgba, origCanvas.width, origCanvas.height, pageW, pageH, coveredRects, page._strippedFrames || [], naturalRgb);
  if (!rects.length) return 0;
  const sx = origCanvas.width / pageW, sy = origCanvas.height / pageH;
  page.erase = page.erase || [];
  page.blocks = page.blocks || [];
  const insertAt = page.blocks.findIndex((b) => !b._ghostBg && !b._cleanBg);
  const pos = insertAt < 0 ? page.blocks.length : insertAt;
  const added = [];
  for (const r of rects) {
    const px = Math.max(0, Math.floor(r.x * sx)), py = Math.max(0, Math.floor(r.y * sy));
    const pw = Math.max(1, Math.min(origCanvas.width - px, Math.ceil(r.w * sx)));
    const ph = Math.max(1, Math.min(origCanvas.height - py, Math.ceil(r.h * sy)));
    const crop = document.createElement('canvas');
    crop.width = pw; crop.height = ph;
    crop.getContext('2d').drawImage(origCanvas, px, py, pw, ph, 0, 0, pw, ph);
    const imgId = putImage(crop.toDataURL('image/png'));
    added.push({
      id: newId('b'), kind: 'inserted',
      x: r.x, y: r.y, s: 1, bw: r.w, bh: r.h,
      parts: [], free: true, _scanCutout: true, _orphanVisual: true,
      inserted: { type: 'image', imgId, naturalW: pw, naturalH: ph },
    });
    page.erase.push({ x: r.x, y: r.y, w: r.w, h: r.h, mode: 'auto', _orphanBaseHole: true });
  }
  page.blocks.splice(pos, 0, ...added);
  if ((page.version || 0) === 0) page.initial = snapshotPage(page);
  return added.length;
}

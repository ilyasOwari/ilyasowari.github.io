// Pure pixel-level algorithms for Story Mode:
// 1) Paper color detection & exterior-only flood-fill transparency,
// 2) PNG_1 ground-truth interior fill sampling & open-paper verification,
// 3) Alpha-masked exact island cropping (zero corner bleed; JPEG when opaque),
// 4) pixel speech-bubble detection under text.
// (Splitting the artwork into pieces lives in storySplit.js, by real shapes.)
import { canvasToDataUrlAsync } from './storyScheduler.js';

const chanDiff = (r1, g1, b1, r2, g2, b2) => Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2));

export function detectPaperColor(rgba, w, h) {
  if (!rgba || w < 4 || h < 4) return null;
  const counts = new Map();
  let total = 0;
  const sample = (x, y) => {
    const i = (y * w + x) * 4;
    if (rgba[i + 3] < 200) return;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (r < 210 && g < 210 && b < 210) return;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const cur = counts.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    cur.n++; cur.r += r; cur.g += g; cur.b += b;
    counts.set(key, cur);
    total++;
  };
  const stepX = Math.max(1, Math.floor(w / 48)), stepY = Math.max(1, Math.floor(h / 48));
  for (let x = 0; x < w; x += stepX) { sample(x, 1); sample(x, h - 2); }
  for (let y = 0; y < h; y += stepY) { sample(1, y); sample(w - 2, y); }
  if (total < 12) return null;
  let best = null;
  for (const v of counts.values()) if (!best || v.n > best.n) best = v;
  if (!best || best.n < total * 0.35) return null;
  return [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)];
}

export function makeExteriorPaperTransparent(rgba, w, h, paperRgb, protectedBoxes = []) {
  if (!paperRgb || !rgba || w < 2 || h < 2) return;
  const [pr, pg, pb] = paperRgb;
  const tol = 18;
  const isPaper = (i) => rgba[i + 3] > 20 && chanDiff(rgba[i], rgba[i + 1], rgba[i + 2], pr, pg, pb) <= tol;
  const vis = new Uint8Array(w * h);
  const q = new Int32Array(w * h);
  let head = 0, tail = 0;
  const push = (idx) => {
    if (vis[idx] || !isPaper(idx * 4)) return;
    vis[idx] = 1; q[tail++] = idx;
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + (w - 1)); }
  // Also seed open interior gutter points (6x6 solid paper blocks outside protectedBoxes)
  const step = Math.max(8, Math.floor(Math.min(w, h) / 28));
  for (let y = 4; y < h - 4; y += step) {
    for (let x = 4; x < w - 4; x += step) {
      const idx = y * w + x;
      if (vis[idx] || !isPaper(idx * 4)) continue;
      if (protectedBoxes.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)) continue;
      let solid = true;
      for (let dy = -2; dy <= 2 && solid; dy += 2) {
        for (let dx = -2; dx <= 2; dx += 2) if (!isPaper(((y + dy) * w + (x + dx)) * 4)) { solid = false; break; }
      }
      if (solid) { vis[idx] = 1; q[tail++] = idx; }
    }
  }
  while (head < tail) {
    const idx = q[head++];
    rgba[idx * 4 + 3] = 0;
    const x = idx % w, y = (idx - x) / w;
    if (x > 0) push(idx - 1);
    if (x + 1 < w) push(idx + 1);
    if (y > 0) push(idx - w);
    if (y + 1 < h) push(idx + w);
  }
}

export function sampleInteriorColor(rgba, w, h, pageW, pageH, boxUi, avoidBoxesUi = []) {
  if (!rgba || !boxUi || w < 4 || h < 4) return null;
  const sx = w / Math.max(1, pageW), sy = h / Math.max(1, pageH);
  const x0 = Math.max(1, Math.floor(boxUi.x0 * sx) + 2);
  const y0 = Math.max(1, Math.floor(boxUi.y0 * sy) + 2);
  const x1 = Math.min(w - 2, Math.ceil(boxUi.x1 * sx) - 2);
  const y1 = Math.min(h - 2, Math.ceil(boxUi.y1 * sy) - 2);
  if (x1 <= x0 || y1 <= y0) return null;
  const avoid = (avoidBoxesUi || []).filter(Boolean).map((b) => ({
    x0: b.x0 * sx, y0: b.y0 * sy, x1: b.x1 * sx, y1: b.y1 * sy,
  }));
  const rs = [], gs = [], bs = [];
  const stepX = Math.max(1, Math.floor((x1 - x0) / 10));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 10));
  for (let py = y0; py <= y1; py += stepY) {
    for (let px = x0; px <= x1; px += stepX) {
      if (avoid.length && avoid.some((ab) => px >= ab.x0 && px <= ab.x1 && py >= ab.y0 && py <= ab.y1)) continue;
      const off = (py * w + px) * 4;
      if (rgba[off + 3] < 200) continue;
      rs.push(rgba[off]); gs.push(rgba[off + 1]); bs.push(rgba[off + 2]);
    }
  }
  if (!rs.length) {
    const cx = Math.round((x0 + x1) * 0.5), cy = Math.round((y0 + y1) * 0.5);
    const off = (cy * w + cx) * 4;
    return rgba[off + 3] >= 180 ? [rgba[off], rgba[off + 1], rgba[off + 2]] : null;
  }
  rs.sort((a, b) => a - b); gs.sort((a, b) => a - b); bs.sort((a, b) => a - b);
  const mid = rs.length >> 1;
  return [rs[mid], gs[mid], bs[mid]];
}

export function measureInteriorUniformity(rgba, w, h, pageW, pageH, boxUi, avoidBoxesUi = []) {
  if (!rgba || !boxUi || w < 4 || h < 4) return null;
  const color = sampleInteriorColor(rgba, w, h, pageW, pageH, boxUi, avoidBoxesUi);
  if (!color) return null;
  const sx = w / Math.max(1, pageW), sy = h / Math.max(1, pageH);
  const bwPx = Math.max(1, (boxUi.x1 - boxUi.x0) * sx), bhPx = Math.max(1, (boxUi.y1 - boxUi.y0) * sy);
  const padX = Math.max(2, Math.round(bwPx * 0.1)), padY = Math.max(2, Math.round(bhPx * 0.1));
  const x0 = Math.max(1, Math.floor(boxUi.x0 * sx) + padX);
  const y0 = Math.max(1, Math.floor(boxUi.y0 * sy) + padY);
  const x1 = Math.min(w - 2, Math.ceil(boxUi.x1 * sx) - padX);
  const y1 = Math.min(h - 2, Math.ceil(boxUi.y1 * sy) - padY);
  if (x1 <= x0 || y1 <= y0) return { color, uniformRatio: 1, opaqueRatio: 1 };
  const avoid = (avoidBoxesUi || []).filter(Boolean).map((b) => ({
    x0: b.x0 * sx, y0: b.y0 * sy, x1: b.x1 * sx, y1: b.y1 * sy,
  }));
  const [mr, mg, mb] = color;
  let total = 0, opaque = 0, uniform = 0;
  const stepX = Math.max(1, Math.floor((x1 - x0) / 14));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 14));
  for (let py = y0; py <= y1; py += stepY) {
    for (let px = x0; px <= x1; px += stepX) {
      if (avoid.some((ab) => px >= ab.x0 && px <= ab.x1 && py >= ab.y0 && py <= ab.y1)) continue;
      const off = (py * w + px) * 4;
      total++;
      if (rgba[off + 3] < 200) continue;
      opaque++;
      if (chanDiff(rgba[off], rgba[off + 1], rgba[off + 2], mr, mg, mb) <= 24) uniform++;
    }
  }
  if (!total) return { color, uniformRatio: 1, opaqueRatio: 1 };
  return { color, uniformRatio: uniform / total, opaqueRatio: opaque / total };
}

export function isOpenPaperUnderBox(rgba, w, h, pageW, pageH, boxUi, paperRgb) {
  if (!rgba || !paperRgb || !boxUi || w < 4 || h < 4) return false;
  const sx = w / Math.max(1, pageW), sy = h / Math.max(1, pageH);
  const pad = 4;
  const x0 = Math.max(0, Math.floor(boxUi.x0 * sx) - pad);
  const y0 = Math.max(0, Math.floor(boxUi.y0 * sy) - pad);
  const x1 = Math.min(w - 1, Math.ceil(boxUi.x1 * sx) + pad);
  const y1 = Math.min(h - 1, Math.ceil(boxUi.y1 * sy) + pad);
  const [pr, pg, pb] = paperRgb;
  let total = 0, paperHits = 0;
  for (let px = x0; px <= x1; px += Math.max(1, Math.floor((x1 - x0) / 12))) {
    for (const py of [y0, y1]) {
      const off = (py * w + px) * 4;
      total++;
      if (rgba[off + 3] < 40 || chanDiff(rgba[off], rgba[off + 1], rgba[off + 2], pr, pg, pb) <= 18) paperHits++;
    }
  }
  for (let py = y0; py <= y1; py += Math.max(1, Math.floor((y1 - y0) / 8))) {
    for (const px of [x0, x1]) {
      const off = (py * w + px) * 4;
      total++;
      if (rgba[off + 3] < 40 || chanDiff(rgba[off], rgba[off + 1], rgba[off + 2], pr, pg, pb) <= 18) paperHits++;
    }
  }
  return total > 0 && paperHits >= total * 0.78;
}

// fix120: the page rectangle a cropped island image really covers. The crop
// spans whole device pixels (floor/ceil of island * scale), so placing it at the
// island's integer grid box stretched it by up to a pixel and left a hairline
// seam where two pieces of one shape meet (a bubble split under a photo).
export function islandCropPlace(island, w, h, pageW, pageH) {
  const sx = w / Math.max(1, pageW), sy = h / Math.max(1, pageH);
  const px0 = Math.max(0, Math.floor(island.x * sx)), py0 = Math.max(0, Math.floor(island.y * sy));
  const px1 = Math.min(w, Math.ceil((island.x + island.w) * sx)), py1 = Math.min(h, Math.ceil((island.y + island.h) * sy));
  return { x: px0 / sx, y: py0 / sy, w: Math.max(1, px1 - px0) / sx, h: Math.max(1, py1 - py0) / sy };
}

export function cropIslandPngDataUrl(rgba, w, h, pageW, pageH, seg, island, createCanvas = (cw, ch) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; return c; }, { jpegQuality = 0.90 } = {}) {
  const sx = w / Math.max(1, pageW), sy = h / Math.max(1, pageH);
  const px0 = Math.max(0, Math.floor(island.x * sx)), py0 = Math.max(0, Math.floor(island.y * sy));
  const px1 = Math.min(w, Math.ceil((island.x + island.w) * sx)), py1 = Math.min(h, Math.ceil((island.y + island.h) * sy));
  const cw = Math.max(1, px1 - px0), ch = Math.max(1, py1 - py0);
  const canvas = createCanvas(cw, ch);
  const ctx = canvas.getContext('2d');
  const out = ctx.createImageData ? ctx.createImageData(cw, ch) : { data: new Uint8ClampedArray(cw * ch * 4), width: cw, height: ch };
  const dst = out.data;
  let hasTransparency = false, opaqueCount = 0;
  for (let dy = 0; dy < ch; dy++) {
    const py = py0 + dy;
    const gy = Math.min(seg.gh - 1, Math.floor(py / sy));
    for (let dx = 0; dx < cw; dx++) {
      const px = px0 + dx;
      const gx = Math.min(seg.gw - 1, Math.floor(px / sx));
      const lbl = seg.labels[gy * seg.gw + gx];
      if (lbl > 0 && lbl !== island.id) { hasTransparency = true; continue; }
      const sOff = (py * w + px) * 4, dOff = (dy * cw + dx) * 4;
      const a = rgba[sOff + 3];
      if (a < 250) hasTransparency = true; else opaqueCount++;
      dst[dOff] = rgba[sOff]; dst[dOff + 1] = rgba[sOff + 1]; dst[dOff + 2] = rgba[sOff + 2]; dst[dOff + 3] = a;
    }
  }
  ctx.putImageData(out, 0, 0);
  const opaqueRatio = opaqueCount / Math.max(1, cw * ch);
  const dataUrl = (!hasTransparency && opaqueRatio >= 0.98 && island.w >= 48 && island.h >= 48)
    ? canvas.toDataURL('image/jpeg', jpegQuality)
    : canvas.toDataURL('image/png');
  try { canvas.width = 0; canvas.height = 0; } catch { /* ignore */ }
  return dataUrl;
}

export async function cropIslandPngDataUrlAsync(rgba, w, h, pageW, pageH, seg, island, createCanvas = (cw, ch) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; return c; }, { jpegQuality = 0.90 } = {}) {
  const sx = w / Math.max(1, pageW), sy = h / Math.max(1, pageH);
  const px0 = Math.max(0, Math.floor(island.x * sx)), py0 = Math.max(0, Math.floor(island.y * sy));
  const px1 = Math.min(w, Math.ceil((island.x + island.w) * sx)), py1 = Math.min(h, Math.ceil((island.y + island.h) * sy));
  const cw = Math.max(1, px1 - px0), ch = Math.max(1, py1 - py0);
  const canvas = createCanvas(cw, ch);
  const ctx = canvas.getContext('2d');
  const out = ctx.createImageData ? ctx.createImageData(cw, ch) : { data: new Uint8ClampedArray(cw * ch * 4), width: cw, height: ch };
  const dst = out.data;
  let hasTransparency = false, opaqueCount = 0;
  for (let dy = 0; dy < ch; dy++) {
    const py = py0 + dy;
    const gy = Math.min(seg.gh - 1, Math.floor(py / sy));
    for (let dx = 0; dx < cw; dx++) {
      const px = px0 + dx;
      const gx = Math.min(seg.gw - 1, Math.floor(px / sx));
      const lbl = seg.labels[gy * seg.gw + gx];
      if (lbl > 0 && lbl !== island.id) { hasTransparency = true; continue; }
      const sOff = (py * w + px) * 4, dOff = (dy * cw + dx) * 4;
      const a = rgba[sOff + 3];
      if (a < 250) hasTransparency = true; else opaqueCount++;
      dst[dOff] = rgba[sOff]; dst[dOff + 1] = rgba[sOff + 1]; dst[dOff + 2] = rgba[sOff + 2]; dst[dOff + 3] = a;
    }
  }
  ctx.putImageData(out, 0, 0);
  const opaqueRatio = opaqueCount / Math.max(1, cw * ch);
  const useJpeg = !hasTransparency && opaqueRatio >= 0.98 && island.w >= 48 && island.h >= 48;
  const dataUrl = await canvasToDataUrlAsync(canvas, useJpeg ? 'image/jpeg' : 'image/png', useJpeg ? jpegQuality : undefined);
  try { canvas.width = 0; canvas.height = 0; } catch { /* ignore */ }
  return dataUrl;
}

const rgbHex = (rgb) => '#' + rgb.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/**
 * Pass 2B: Pixel-level constant-color box / speech-bubble detector on PNG_1.
 * Flood-fills uniform interior pixels under an unmatched text group to recover
 * baked raster/complex vector bubbles and solid-color labels with clear contrast edges.
 */
export function detectPixelBubbleUnderText(png1, group, allGroups, pageArea) {
  if (!png1 || !png1.rgba || !group || !group.b) return null;
  const { rgba, w, h, pageW = 595, pageH = 842 } = png1;
  const gb = group.b;
  const grpArea = Math.max(1, (gb.x1 - gb.x0) * (gb.y1 - gb.y0));
  if (grpArea >= pageArea * 0.14) return null;
  const uni = measureInteriorUniformity(rgba, w, h, pageW, pageH, gb, []);
  if (!uni || uni.uniformRatio < 0.82 || uni.opaqueRatio < 0.85) return null;
  const [tr, tg, tb] = uni.color;

  const gw = Math.max(1, Math.ceil(pageW)), gh = Math.max(1, Math.ceil(pageH));
  const sx = w / pageW, sy = h / pageH;
  const matches = (gx, gy) => {
    const px = Math.min(w - 1, Math.max(0, Math.floor((gx + 0.5) * sx)));
    const py = Math.min(h - 1, Math.max(0, Math.floor((gy + 0.5) * sy)));
    const p = (py * w + px) * 4;
    if (rgba[p + 3] < 200) return false;
    return Math.abs(rgba[p] - tr) + Math.abs(rgba[p + 1] - tg) + Math.abs(rgba[p + 2] - tb) <= 26;
  };

  let seedIdx = -1;
  const sx0 = Math.max(0, Math.floor(gb.x0)), sx1 = Math.min(gw - 1, Math.ceil(gb.x1));
  const sy0 = Math.max(0, Math.floor(gb.y0)), sy1 = Math.min(gh - 1, Math.ceil(gb.y1));
  for (let y = sy0; y <= sy1 && seedIdx < 0; y++) {
    for (let x = sx0; x <= sx1; x++) {
      if (matches(x, y)) { seedIdx = y * gw + x; break; }
    }
  }
  if (seedIdx < 0) return null;

  const maxPix = Math.max(8000, Math.ceil(pageArea * 0.14));
  const vis = new Uint8Array(gw * gh);
  const q = new Int32Array(Math.min(gw * gh, maxPix + 64));
  let head = 0, tail = 0, x0 = gw, y0 = gh, x1 = 0, y1 = 0, count = 0;
  vis[seedIdx] = 1; q[tail++] = seedIdx;
  while (head < tail) {
    const idx = q[head++];
    count++;
    if (count > maxPix) return null;
    const x = idx % gw, y = (idx - x) / gw;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    const nbs = [x > 0 ? idx - 1 : -1, x + 1 < gw ? idx + 1 : -1, y > 0 ? idx - gw : -1, y + 1 < gh ? idx + gw : -1];
    for (const nb of nbs) {
      if (nb < 0 || vis[nb]) continue;
      const nx = nb % gw, ny = (nb - nx) / gw;
      if (matches(nx, ny)) { vis[nb] = 1; q[tail++] = nb; }
    }
  }

  const rx0 = x0, ry0 = y0, rx1 = x1 + 1, ry1 = y1 + 1;
  const rw = rx1 - rx0, rh = ry1 - ry0;
  const bboxArea = rw * rh;
  if (rw < 18 || rh < 14 || count < grpArea * 1.18 || count / Math.max(1, bboxArea) < 0.52) return null;
  if (rx0 > gb.x0 + 3 || ry0 > gb.y0 + 3 || rx1 < gb.x1 - 3 || ry1 < gb.y1 - 3) return null;
  const touchesMargin = [rx0 <= 2, ry0 <= 2, rx1 >= gw - 2, ry1 >= gh - 2].filter(Boolean).length;
  if (touchesMargin >= 2) return null;
  if (allGroups.some((o) => o !== group && o.b && (o.b.x0 + o.b.x1) * 0.5 >= rx0 + 1 && (o.b.x0 + o.b.x1) * 0.5 <= rx1 - 1 && (o.b.y0 + o.b.y1) * 0.5 >= ry0 + 1 && (o.b.y0 + o.b.y1) * 0.5 <= ry1 - 1)) {
    return null;
  }

  // Verify contrast boundary 2pt outside the filled region
  let edgeDist = 0, edgeN = 0, darkN = 0, dr = 0, dg = 0, db = 0;
  const sampleEdge = (gx, gy) => {
    if (gx < 0 || gx >= gw || gy < 0 || gy >= gh) return;
    const px = Math.min(w - 1, Math.floor((gx + 0.5) * sx));
    const py = Math.min(h - 1, Math.floor((gy + 0.5) * sy));
    const p = (py * w + px) * 4;
    if (rgba[p + 3] < 128) return;
    const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
    edgeDist += Math.abs(r - tr) + Math.abs(g - tg) + Math.abs(b - tb);
    edgeN++;
    if (0.299 * r + 0.587 * g + 0.114 * b < 110) { darkN++; dr += r; dg += g; db += b; }
  };
  for (let x = rx0; x < rx1; x += Math.max(2, Math.floor(rw / 12))) { sampleEdge(x, ry0 - 2); sampleEdge(x, ry1 + 2); }
  for (let y = ry0; y < ry1; y += Math.max(2, Math.floor(rh / 10))) { sampleEdge(rx0 - 2, y); sampleEdge(rx1 + 2, y); }
  if (!edgeN || edgeDist / edgeN < 35) return null;

  const hasDarkStroke = darkN >= edgeN * 0.45;
  const bc = hasDarkStroke ? rgbHex([dr / darkN, dg / darkN, db / darkN]) : null;
  const bw = hasDarkStroke ? 1.5 : 0;
  const shape = (rw / Math.max(1, rh) >= 2.3 && rh <= 38) ? 'pill' : 'round';
  return {
    box: { shape, fc: rgbHex(uni.color), fo: 1, bc, bo: 1, bw },
    dropItems: [],
    bodyRect: { x: rx0, y: ry0, w: rw, h: rh },
    containerRect: { x: rx0, y: ry0, w: rw, h: rh },
    pixelEraseRect: { x0: rx0, y0: ry0, x1: rx1, y1: ry1 },
  };
}

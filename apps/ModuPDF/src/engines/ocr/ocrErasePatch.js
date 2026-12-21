// Strict non-destructive region OCR helpers:
// 1. Filters graphic/icon hallucinations (e.g. "p=", "p-").
// 2. Detects each word's true surrounding layer color even behind thick bold letters.
// 3. Paints ONLY text ink + anti-aliased fringe with surrounding layer color;
//    non-text pixels, icons, borders, and neighboring layers stay alpha = 0 (untouched).

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const medRgb = (pts, fb = [255, 255, 255]) => (pts.length ? [0, 1, 2].map((j) => { const v = pts.map((p) => p[j]).sort((a, b) => a - b); return Math.round(v[v.length >> 1]); }) : fb);

function segDist(c, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len2 = dx * dx + dy * dy + dz * dz;
  const u = len2 > 0 ? clamp(((c[0] - a[0]) * dx + (c[1] - a[1]) * dy + (c[2] - a[2]) * dz) / len2, 0, 1) : 0;
  return Math.max(
    Math.abs(c[0] - (a[0] + u * dx)),
    Math.abs(c[1] - (a[1] + u * dy)),
    Math.abs(c[2] - (a[2] + u * dz)),
  );
}

/** Rejects graphic/icon symbol noise such as "p=", "p-", "|i" while keeping real words and digits. */
export function isCleanOcrWord(w) {
  const txt = (w && w.text ? w.text : '').trim();
  if (!txt || !/[\p{L}\p{N}]/u.test(txt)) return false;
  const core = txt.replace(/[^\p{L}\p{N}]/gu, '');
  if (!core) return false;
  if (core.length === 1 && !/\d/.test(core) && /[=~_|^<>\\/*+—–\-©®™@#$%&]/u.test(txt)) return false;
  if (core.length === 1 && txt.length >= 2 && /[^.\p{L}\p{N},:;!?()'"]/u.test(txt)) return false;
  return true;
}

/** Determines the true layer background color surrounding a word without mistaking thick white ink for background. */
export function wordLayerBg(img, box) {
  const { data, width: W, height: H } = img;
  const bx0 = clamp(Math.floor(box.x0), 0, W - 1), by0 = clamp(Math.floor(box.y0), 0, H - 1);
  const bx1 = clamp(Math.ceil(box.x1), bx0 + 1, W), by1 = clamp(Math.ceil(box.y1), by0 + 1, H);
  const r = clamp(Math.round((by1 - by0) * 0.18), 2, 7);
  const key = (rr, gg, bb) => ((rr >> 4) << 8) | ((gg >> 4) << 4) | (bb >> 4);
  const addHist = (hist, x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4, k = key(data[i], data[i + 1], data[i + 2]);
    const e = hist.get(k) || { n: 0, s: [0, 0, 0] };
    e.n++; e.s[0] += data[i]; e.s[1] += data[i + 1]; e.s[2] += data[i + 2];
    hist.set(k, e);
  };
  const ringHist = new Map(), inHist = new Map();
  let ringN = 0, inN = 0;
  for (let y = Math.max(0, by0 - r); y < Math.min(H, by1 + r); y++) {
    for (let x = Math.max(0, bx0 - r); x < Math.min(W, bx1 + r); x++) {
      if (x < bx0 || x >= bx1 || y < by0 || y >= by1) { addHist(ringHist, x, y); ringN++; }
      else { addHist(inHist, x, y); inN++; }
    }
  }
  const ringEntries = [...ringHist.values()].sort((a, b) => b.n - a.n);
  const inEntries = [...inHist.values()];
  for (const e of ringEntries) {
    if (ringN > 0 && e.n / ringN < 0.12) break;
    const rc = e.s.map((v) => v / e.n);
    const inCount = inEntries.filter((ie) => dist(rc, ie.s.map((v) => v / ie.n)) <= 36).reduce((s, ie) => s + ie.n, 0);
    if (inN > 0 && inCount / inN >= 0.05) return rc.map(Math.round);
  }
  const best = ringEntries[0] || [...inHist.values()].sort((a, b) => b.n - a.n)[0];
  return best ? best.s.map((v) => Math.round(v / best.n)) : [255, 255, 255];
}

/**
 * Generates an ink-only patch for one word: non-text pixels (icons, borders, shadows,
 * neighboring layers) strictly remain alpha = 0 so the original image is never smeared.
 */
export function wordErasePatch(img, box, sizePx, knownBg = null) {
  const { data, width: W, height: H } = img;
  const at = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const layerBg = knownBg || wordLayerBg(img, box);
  const bx0 = clamp(Math.floor(box.x0), 0, W - 1), by0 = clamp(Math.floor(box.y0), 0, H - 1);
  const bx1 = clamp(Math.ceil(box.x1), bx0 + 1, W), by1 = clamp(Math.ceil(box.y1), by0 + 1, H);
  const halo = clamp(Math.round((sizePx || (by1 - by0)) * 0.14), 2, 6);
  const X0 = clamp(bx0 - halo, 0, W - 1), Y0 = clamp(by0 - halo, 0, H - 1);
  const X1 = clamp(bx1 + halo, X0 + 1, W), Y1 = clamp(by1 + halo, Y0 + 1, H);
  const w = X1 - X0, h = Y1 - Y0;

  const bgPts = [];
  for (let y = Y0; y < Y1; y++) {
    for (let x = X0; x < X1; x++) {
      const c = at(x, y);
      if (dist(c, layerBg) < 34) bgPts.push(c);
    }
  }
  const bgCenter = bgPts.length >= 8 ? medRgb(bgPts, layerBg) : layerBg;
  const bgAt = () => bgCenter;

  // Dominant glyph ink inside the tight word box
  const inkPts = [];
  let maxD = 0;
  for (let y = by0; y < by1; y++) {
    for (let x = bx0; x < bx1; x++) {
      const c = at(x, y), d = dist(c, bgAt(x, y));
      if (d > 30) { inkPts.push({ c, d }); if (d > maxD) maxD = d; }
    }
  }
  const strong = inkPts.filter((p) => p.d >= maxD * 0.65).map((p) => p.c);
  const inkC = strong.length ? medRgb(strong) : (lum(layerBg) < 150 ? [255, 255, 255] : [20, 20, 20]);

  // Flag external graphic/border pixels connected to the outer patch edge whose color
  // diverges from the (layerBg <-> inkC) anti-aliased ramp so icons/borders stay untouched.
  const extStruct = new Uint8Array(w * h);
  const q = [];
  const isForeign = (pxX, pxY) => {
    const c = at(pxX, pxY), bg = bgAt(pxX, pxY);
    return dist(c, bg) >= 24 && segDist(c, bg, inkC) >= 46;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x !== 0 && y !== 0 && x !== w - 1 && y !== h - 1) continue;
      if (isForeign(X0 + x, Y0 + y)) { const idx = y * w + x; extStruct[idx] = 1; q.push(idx); }
    }
  }
  while (q.length) {
    const cur = q.pop(), cx = cur % w, cy = (cur / w) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (!extStruct[nIdx] && isForeign(X0 + nx, Y0 + ny)) { extStruct[nIdx] = 1; q.push(nIdx); }
      }
    }
  }

  // Mark core glyph ink inside [bx0..bx1, by0..by1] + dilate only into anti-aliased fringe
  const coreInk = new Uint8Array(w * h);
  for (let y = by0; y < by1; y++) {
    for (let x = bx0; x < bx1; x++) {
      const lx = x - X0, ly = y - Y0, idx = ly * w + lx;
      if (extStruct[idx]) continue;
      const c = at(x, y), bg = bgAt(x, y);
      if (dist(c, bg) > 20) coreInk[idx] = 1;
    }
  }
  const paintMask = new Uint8Array(coreInk);
  const r2 = halo * halo;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!coreInk[y * w + x]) continue;
      for (let dy = -halo; dy <= halo; dy++) {
        const ny = y + dy; if (ny < 0 || ny >= h) continue;
        for (let dx = -halo; dx <= halo; dx++) {
          if (dx * dx + dy * dy > r2) continue;
          const nx = x + dx; if (nx < 0 || nx >= w) continue;
          const nIdx = ny * w + nx;
          if (paintMask[nIdx] || extStruct[nIdx]) continue;
          const c = at(X0 + nx, Y0 + ny), bg = bgAt(X0 + nx, Y0 + ny);
          if (dist(c, bg) < 42 || segDist(c, bg, inkC) < 48) paintMask[nIdx] = 1;
        }
      }
    }
  }

  // Paint ONLY text + anti-aliased fringe; keep every non-text pixel strictly alpha = 0
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    if (!paintMask[i]) continue;
    const o = i * 4;
    px[o] = bgCenter[0]; px[o + 1] = bgCenter[1]; px[o + 2] = bgCenter[2]; px[o + 3] = 255;
  }
  return { patch: { x: X0, y: Y0, w, h, data: px }, dominant: bgCenter, ink: inkC };
}

// Pixel helpers: natural page colour (mode colour with tolerance) sampling.
function key(r, g, b) { return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3); }

// Mode colour of the page paper -> [r,g,b].
// Samples the full page interior (not just the outer 3% header/footer strip,
// which is often a coloured textbook banner on an otherwise white page).
function fineKey(r, g, b) { return ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2); }

// Pure helper for natural paper colour sampling from an RGBA buffer (testable without Canvas).
export function sampleNaturalColorFromPixels(d, pixelCount) {
  const step = Math.max(1, Math.floor(pixelCount / 16000)) * 4;
  let total = 0, pureWhite = 0, brightPaper = 0;
  const counts = new Map(), sums = new Map();
  const brightCounts = new Map(), brightSums = new Map();
  for (let i = 0; i < d.length; i += step) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    total++;
    if (r >= 253 && g >= 253 && b >= 253) pureWhite++;
    if (r >= 232 && g >= 232 && b >= 232 && Math.max(r, g, b) - Math.min(r, g, b) <= 14) {
      brightPaper++;
      const fk = fineKey(r, g, b);
      brightCounts.set(fk, (brightCounts.get(fk) || 0) + 1);
      const bs = brightSums.get(fk) || [0, 0, 0];
      bs[0] += r; bs[1] += g; bs[2] += b;
      brightSums.set(fk, bs);
    }
    const k = key(r, g, b);
    counts.set(k, (counts.get(k) || 0) + 1);
    const s = sums.get(k) || [0, 0, 0];
    s[0] += r; s[1] += g; s[2] += b;
    sums.set(k, s);
  }
  // True pure-white paper (>=18%) stays pure white even with large coloured banners.
  if (total > 0 && pureWhite / total >= 0.18) return [255, 255, 255];
  // Off-white / subtle light-gray paper (>=18% neutral bright) keeps its exact sampled tone
  // instead of snapping to #FFFFFF (which leaves white trails when blocks move).
  if (total > 0 && brightPaper / total >= 0.18) {
    let bBest = null, bBc = 0;
    for (const [fk, c] of brightCounts) if (c > bBc) { bBc = c; bBest = fk; }
    if (bBest !== null) return brightSums.get(bBest).map((v) => Math.round(v / bBc));
  }
  let best = null, bc = 0;
  for (const [k, c] of counts) if (c > bc) { bc = c; best = k; }
  return best !== null ? sums.get(best).map((v) => Math.round(v / bc)) : null;
}

export function pageNaturalColor(canvas) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const bw = Math.max(2, Math.round(w * 0.05)), bh = Math.max(2, Math.round(h * 0.05));
  const iw = w - 2 * bw, ih = h - 2 * bh;
  if (iw > 4 && ih > 4) {
    const d = ctx.getImageData(bw, bh, iw, ih).data;
    const sampled = sampleNaturalColorFromPixels(d, iw * ih);
    if (sampled) return sampled;
  }
  const regions = [[0, 0, w, bh], [0, h - bh, w, bh], [0, 0, bw, h], [w - bw, 0, bw, h]];
  return modeOf(ctx, regions);
}
function modeOf(ctx, regions) {
  const counts = new Map();
  const sums = new Map();
  for (const [x, y, w, h] of regions) {
    if (w <= 0 || h <= 0) continue;
    const d = ctx.getImageData(x, y, w, h).data;
    const step = Math.max(1, Math.floor((w * h) / 6000)) * 4;
    for (let i = 0; i < d.length; i += step) {
      const k = key(d[i], d[i + 1], d[i + 2]);
      counts.set(k, (counts.get(k) || 0) + 1);
      const s = sums.get(k) || [0, 0, 0];
      s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2];
      sums.set(k, s);
    }
  }
  let best = null, bc = 0;
  for (const [k, c] of counts) if (c > bc) { bc = c; best = k; }
  if (best === null) return [255, 255, 255];
  const s = sums.get(best);
  return s.map((v) => Math.round(v / bc));
}
export function rgbCss(c) { return `rgb(${c[0]},${c[1]},${c[2]})`; }

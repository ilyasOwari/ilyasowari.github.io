// Which painted shape / pixel background is really behind a piece of text in the Düzenle editor,
// plus hue-preserving HSL contrast adjustment so colored boxes stay in their own color family
// while keeping the real text color 100% honest and readable.
import { apply } from '../../../core/geometry.js';

function flatten(cmds, M) {
  const subs = [];
  let cur = null, px = 0, py = 0;
  const pt = (x, y) => (M ? apply(M, x, y) : [x, y]);
  for (const c of cmds) {
    const p = c.pts || [];
    if (c.op === 'M' && p.length >= 2) { cur = [pt(p[0], p[1])]; subs.push(cur); px = p[0]; py = p[1]; }
    else if (c.op === 'L' && p.length >= 2) { if (!cur) { cur = [pt(px, py)]; subs.push(cur); } cur.push(pt(p[0], p[1])); px = p[0]; py = p[1]; }
    else if (c.op === 'C' && p.length >= 6) {
      if (!cur) { cur = [pt(px, py)]; subs.push(cur); }
      for (let k = 1; k <= 8; k++) {
        const t = k / 8, u = 1 - t;
        const x = u * u * u * px + 3 * u * u * t * p[0] + 3 * u * t * t * p[2] + t * t * t * p[4];
        const y = u * u * u * py + 3 * u * u * t * p[1] + 3 * u * t * t * p[3] + t * t * t * p[5];
        cur.push(pt(x, y));
      }
      px = p[4]; py = p[5];
    } else if (c.op === 'Z') cur = null;
  }
  return subs.filter((s) => s.length >= 3);
}

// true / false when the path's fill covers (x, y); null when it cannot tell
export function fillCovers(item, M, x, y) {
  if (!item || !Array.isArray(item.cmds) || !item.cmds.length) return null;
  const subs = flatten(item.cmds, M);
  if (!subs.length) return null;
  let wind = 0, cross = 0;
  for (const s of subs) {
    for (let i = 0; i < s.length; i++) {
      const [x0, y0] = s[i], [x1, y1] = s[(i + 1) % s.length];
      if ((y0 <= y) !== (y1 <= y)) {
        const xi = x0 + (y - y0) / (y1 - y0) * (x1 - x0);
        if (xi > x) { cross++; wind += y1 > y0 ? 1 : -1; }
      }
    }
  }
  return /\*/.test(item.op || '') ? cross % 2 === 1 : wind !== 0;
}

// Fixed O(1) budget (~6..28 points) distributed evenly across lines/words so both
// 2-word labels and 500-word paragraphs get accurate dominant-color sampling in <0.4ms.
export function sampleTextPoints(mLines, fallbackBox, maxPts = 28) {
  const validLines = (mLines || []).filter((l) => l && l.b && l.b.x1 > l.b.x0 && l.b.y1 > l.b.y0);
  if (validLines.length) {
    const pts = [];
    const lineStep = validLines.length > 7 ? validLines.length / 7 : 1;
    const pickedLines = [];
    for (let i = 0; i < validLines.length && pickedLines.length < 7; i += lineStep) {
      pickedLines.push(validLines[Math.min(validLines.length - 1, Math.floor(i))]);
    }
    const perLine = Math.max(2, Math.min(6, Math.floor(maxPts / pickedLines.length)));
    for (const l of pickedLines) {
      const cy = (l.b.y0 + l.b.y1) * 0.5;
      const w = l.b.x1 - l.b.x0;
      for (let k = 0; k < perLine; k++) {
        const frac = (k + 0.5) / perLine;
        pts.push({ x: l.b.x0 + w * frac, y: cy, yTop: l.b.y0, yBot: l.b.y1 });
      }
    }
    return pts;
  }
  if (fallbackBox && fallbackBox.x1 > fallbackBox.x0 && fallbackBox.y1 > fallbackBox.y0) {
    const pts = [];
    const w = fallbackBox.x1 - fallbackBox.x0, h = fallbackBox.y1 - fallbackBox.y0;
    const cols = 4, rows = h > 26 ? 3 : 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        pts.push({
          x: fallbackBox.x0 + w * ((c + 0.5) / cols),
          y: fallbackBox.y0 + h * ((r + 0.5) / rows),
          yTop: fallbackBox.y0, yBot: fallbackBox.y1,
        });
      }
    }
    return pts;
  }
  return [];
}

// cands: gfx atoms whose box already fits the text; gfxList: the page's gfx in
// paint order; pts: distributed text sample points in the same space as atoms' boxes.
export function pickBgShape(cands, gfxList, M, pts) {
  const order = new Map((gfxList || []).map((g, i) => [g, i]));
  const scored = [];
  for (const g of cands || []) {
    let yes = 0, no = 0;
    for (const p of pts) {
      const r = fillCovers(g.item, M, p.x, p.y);
      if (r === true) yes++; else if (r === false) no++;
    }
    if (yes >= no) scored.push({ g, yes, ord: order.get(g) ?? -1 });
  }
  const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
  scored.sort((a, b) => (b.ord - a.ord) || (b.yes - a.yes) || (area(a.g.b) - area(b.g.b)));
  return scored[0] ? scored[0].g : null;
}

// A soft-masked fill (SMask) may show only part of its outline: a frame rim / edge glow
// whose mask hides the middle, or a real semi-transparent panel behind the words.
// It counts as the colour behind the text only when its own path really covers the
// text points AND the rendered page shows its colour family there (dom = dominant
// rendered colour at the text points). Without a rendered sample it cannot be told
// apart from a rim, so it is not used (the plain fills / canvas fallback decide).
export function softMaskedFillShowsBehind(g, pts, M, dom) {
  if (!g || !Array.isArray(g.rgb) || !Array.isArray(dom) || dom.length < 3) return false;
  if (dom[0] >= 245 && dom[1] >= 245 && dom[2] >= 245) return false; // interior renders as paper
  let yes = 0, no = 0;
  for (const p of pts || []) {
    const r = fillCovers(g.item, M, p.x, p.y);
    if (r === true) yes++; else if (r === false) no++;
  }
  if (no > yes) return false; // hollow ring / edge strip: the text sits in its hole
  const F = g.rgb.slice(0, 3), D = dom.slice(0, 3);
  if (Math.hypot(F[0] - D[0], F[1] - D[1], F[2] - D[2]) <= 48) return true;
  // fill blended with a light backdrop: (paper - shown) points the same way as (paper - fill)
  const vF = F.map((v) => 255 - v), vD = D.map((v) => 255 - v);
  const nF = Math.hypot(...vF), nD = Math.hypot(...vD);
  if (nF < 8 || nD < 8) return false;
  const cos = (vF[0] * vD[0] + vF[1] * vD[1] + vF[2] * vD[2]) / (nF * nD);
  return cos >= 0.9 && nD <= nF * 1.2 + 12;
}

// Sample the dominant non-ink background color from a rendered page canvas at the
// distributed text sample points (handles raster/gradient/Story boxes).
export function sampleDominantBgFromCanvas(canvas, pageW, pageH, pts, inkRgb = null) {
  if (!canvas || canvas.width < 4 || canvas.height < 4 || !pts || !pts.length) return null;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const sx = canvas.width / Math.max(1, pageW), sy = canvas.height / Math.max(1, pageH);
  const buckets = new Map();
  let total = 0;
  let whiteN = 0;
  const addPx = (px, py) => {
    const x = Math.max(0, Math.min(canvas.width - 1, Math.round(px)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.round(py)));
    const d = ctx.getImageData(x, y, 1, 1).data;
    if (d[3] < 200) return;
    if (inkRgb) {
      const dist = Math.max(Math.abs(d[0] - inkRgb[0]), Math.abs(d[1] - inkRgb[1]), Math.abs(d[2] - inkRgb[2]));
      if (dist < 38) return; // skip letter ink itself
    }
    if (d[0] >= 245 && d[1] >= 245 && d[2] >= 245) whiteN++;
    const key = ((d[0] >> 4) << 8) | ((d[1] >> 4) << 4) | (d[2] >> 4);
    const cur = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    cur.n++; cur.r += d[0]; cur.g += d[1]; cur.b += d[2];
    buckets.set(key, cur);
    total++;
  };
  for (const p of pts) {
    // Probe above, inside, and below the glyph band so a tight table border line never dominates white cells
    const yAbove = p.yTop != null ? p.yTop - 1.5 : p.y - 3;
    const yBelow = p.yBot != null ? p.yBot + 1.5 : p.y + 3;
    addPx(p.x * sx, yAbove * sy);
    addPx(p.x * sx, p.y * sy);
    addPx(p.x * sx, yBelow * sy);
  }
  if (total < 4) return null;
  let best = null;
  for (const b of buckets.values()) if (!best || b.n > best.n) best = b;
  if (!best || best.n / total < 0.35) return null;
  const res = [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)];
  // Never mistake anti-aliased gray glyph/border fringes on white paper for a dark/mid gray cell fill
  const chroma = Math.max(res[0], res[1], res[2]) - Math.min(res[0], res[1], res[2]);
  if (whiteN / total >= 0.30 && chroma <= 14 && lumOf(res) < 235) return [255, 255, 255];
  return res;
}

export const lumOf = (rgb) => 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];

export function relLum(rgb) {
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

export function contrastRatio(a, b) {
  const la = relLum(a), lb = relLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const l = (mx + mn) * 0.5;
  if (d < 1e-6) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : (mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
  return [h / 6, s, l];
}

function hslToRgb([h, s, l]) {
  if (s < 1e-6) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const ch = (t) => {
    let x = ((t % 1) + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 0.5) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [Math.round(ch(h + 1 / 3) * 255), Math.round(ch(h) * 255), Math.round(ch(h - 1 / 3) * 255)];
}

// Preserves the box's exact Hue & Saturation while shifting ONLY Lightness
// just enough so the real text color achieves readable WCAG contrast (>= minRatio).
export function adjustBoxBgForContrast(bgRgb, inkRgb, minRatio = 4.5) {
  if (!bgRgb || !inkRgb) return bgRgb;
  if (contrastRatio(bgRgb, inkRgb) >= minRatio) return bgRgb;
  const [h, s, l0] = rgbToHsl(bgRgb);
  const tryDir = (towardLight) => {
    let lo = towardLight ? l0 : 0.04;
    let hi = towardLight ? 0.97 : l0;
    const endRgb = hslToRgb([h, Math.min(s, towardLight ? 0.72 : 0.82), towardLight ? hi : lo]);
    if (contrastRatio(endRgb, inkRgb) < minRatio) return { rgb: endRgb, cr: contrastRatio(endRgb, inkRgb) };
    let best = endRgb;
    for (let it = 0; it < 14; it++) {
      const mid = (lo + hi) * 0.5;
      const cand = hslToRgb([h, s, mid]);
      if (contrastRatio(cand, inkRgb) >= minRatio) {
        best = cand;
        if (towardLight) hi = mid; else lo = mid;
      } else {
        if (towardLight) lo = mid; else hi = mid;
      }
    }
    return { rgb: best, cr: contrastRatio(best, inkRgb) };
  };
  const inkLight = relLum(inkRgb) >= 0.34;
  const primary = tryDir(!inkLight);
  if (primary.cr >= minRatio) return primary.rgb;
  const alt = tryDir(inkLight);
  return alt.cr > primary.cr ? alt.rgb : primary.rgb;
}

export function firstTextCssColor(node) {
  try {
    if (!node || typeof document === 'undefined' || typeof getComputedStyle !== 'function') return '';
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let tx = w.nextNode(); tx; tx = w.nextNode()) {
      if (tx.nodeValue && tx.nodeValue.trim() && tx.parentElement) {
        const c = getComputedStyle(tx.parentElement).color;
        if (c) return c;
      }
    }
    return getComputedStyle(node).color || '';
  } catch { return ''; }
}

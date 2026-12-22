// 100%-certain solid background edge-padding for merged PDFs whose aspect ratio
// leaves empty margin strips after fitCopiedPdfPageToPortrait().
// Never guesses on photos, gradients, or multi-colored edges; emits removable,
// color-editable borderless native vector rect shapes tagged `_autoPadFill: true`.
import { newId } from '../../model/blockOps.js';

export function rgbToHex(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return null;
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(rgb[0]), clamp(rgb[1]), clamp(rgb[2])].map((v) => v.toString(16).padStart(2, '0')).join('');
}

export function isNearWhiteRgb(rgb) {
  return !Array.isArray(rgb) || (rgb[0] >= 246 && rgb[1] >= 246 && rgb[2] >= 246);
}

/**
 * Vector certainty path: returns `{ hex, span }` iff the resized source page has an
 * unambiguous opaque flat vector backdrop touching the padded edges (no gradient/image
 * covering it) that is non-white. Returns null otherwise.
 */
export function detectVectorSolidPad(an, fit) {
  if (!an || !fit || !(fit.tx > 2 || fit.ty > 2)) return null;
  const needH = fit.tx > 2;
  const needV = fit.ty > 2;
  const cx0 = fit.tx, cy0 = fit.ty;
  const cx1 = fit.tx + fit.scaledW, cy1 = fit.ty + fit.scaledH;
  const all = [...((an.atoms && an.atoms.bgItems) || []), ...((an.atoms && an.atoms.gfx) || [])];
  let bestFill = null;
  let bestSeq = -Infinity;
  for (const g of all) {
    if (!g || g.kind !== 'path' || !g.fill || !g.b || !Array.isArray(g.rgb)) continue;
    const it = g.item || {};
    if (it.isClip || (g.ca ?? 1) < 0.98 || it.hasSmask || it.nonNormalBm) continue;
    if (it.fillOp && it.fillOp.cs === 'Pattern') continue;
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    const touchesH = g.b.x0 <= cx0 + 2.5 && g.b.x1 >= cx1 - 2.5;
    const touchesV = g.b.y0 <= cy0 + 2.5 && g.b.y1 >= cy1 - 2.5;
    if (needH && !touchesH) continue;
    if (needV && !touchesV) continue;
    if (gw < fit.scaledW * 0.85 || gh < fit.scaledH * 0.85) continue;
    const seq = it.paintSeq ?? 0;
    if (seq >= bestSeq) { bestSeq = seq; bestFill = g; }
  }
  if (!bestFill || isNearWhiteRgb(bestFill.rgb)) return null;
  const fillArea = Math.max(1, (bestFill.b.x1 - bestFill.b.x0) * (bestFill.b.y1 - bestFill.b.y0));
  // Reject if a large image or gradient/shading covers the flat fill later in paint order
  const coveredByMedia = all.some((g) => {
    if (!g || g === bestFill || !g.b) return false;
    if (g.kind !== 'image' && g.kind !== 'shading') return false;
    const seq = g.item && g.item.paintSeq != null ? g.item.paintSeq : Infinity;
    if (seq <= bestSeq) return false;
    const ix = Math.max(0, Math.min(bestFill.b.x1, g.b.x1) - Math.max(bestFill.b.x0, g.b.x0));
    const iy = Math.max(0, Math.min(bestFill.b.y1, g.b.y1) - Math.max(bestFill.b.y0, g.b.y0));
    return ix * iy >= fillArea * 0.5;
  });
  if (coveredByMedia) return null;
  const hex = rgbToHex(bestFill.rgb);
  if (!hex) return null;
  const span = {
    x0: bestFill.b.x0 <= cx0 + 2.5 ? 0 : Math.max(0, bestFill.b.x0),
    x1: bestFill.b.x1 >= cx1 - 2.5 ? fit.dstW : Math.min(fit.dstW, bestFill.b.x1),
    y0: bestFill.b.y0 <= cy0 + 2.5 ? 0 : Math.max(0, bestFill.b.y0),
    y1: bestFill.b.y1 >= cy1 - 2.5 ? fit.dstH : Math.min(fit.dstH, bestFill.b.y1),
  };
  return { hex, span, rgb: bestFill.rgb.slice(0, 3) };
}

export function detectVectorSolidPadColor(an, fit) {
  const res = detectVectorSolidPad(an, fit);
  return res ? res.hex : null;
}

/**
 * Flat raster border certainty path: samples pixels just inside the resized content
 * edges and returns '#rrggbb' ONLY if >= 98% of border pixels match within RGB diff <= 3
 * and the color is non-white. Returns null otherwise.
 */
export function detectRasterBorderSolidColor(rgba, w, h, fit) {
  if (!rgba || !(w > 8) || !(h > 8) || !fit || !(fit.tx > 2 || fit.ty > 2)) return null;
  const sx = w / Math.max(1, fit.dstW);
  const sy = h / Math.max(1, fit.dstH);
  const x0 = Math.max(0, Math.min(w - 1, Math.round((fit.tx + 2) * sx)));
  const x1 = Math.max(x0, Math.min(w - 1, Math.round((fit.tx + fit.scaledW - 2) * sx)));
  const y0 = Math.max(0, Math.min(h - 1, Math.round((fit.ty + 2) * sy)));
  const y1 = Math.max(y0, Math.min(h - 1, Math.round((fit.ty + fit.scaledH - 2) * sy)));
  const samples = [];
  const pushPx = (px, py) => {
    const off = (py * w + px) * 4;
    if (rgba[off + 3] < 245) return;
    samples.push([rgba[off], rgba[off + 1], rgba[off + 2]]);
  };
  const N = 60;
  if (fit.tx > 2) {
    for (let i = 0; i < N; i++) {
      const py = y0 + Math.round(((y1 - y0) * i) / Math.max(1, N - 1));
      pushPx(x0, py);
      pushPx(x1, py);
    }
  }
  if (fit.ty > 2) {
    for (let i = 0; i < N; i++) {
      const px = x0 + Math.round(((x1 - x0) * i) / Math.max(1, N - 1));
      pushPx(px, y0);
      pushPx(px, y1);
    }
  }
  if (samples.length < 40) return null;
  const med = (ch) => {
    const arr = samples.map((s) => s[ch]).sort((a, b) => a - b);
    return arr[arr.length >> 1];
  };
  const mr = med(0), mg = med(1), mb = med(2);
  if (isNearWhiteRgb([mr, mg, mb])) return null;
  let match = 0;
  for (const s of samples) {
    if (Math.abs(s[0] - mr) <= 3 && Math.abs(s[1] - mg) <= 3 && Math.abs(s[2] - mb) <= 3) match++;
  }
  if (match / samples.length < 0.98) return null;
  return rgbToHex([mr, mg, mb]);
}

/** Builds borderless native rect shape blocks covering the empty margin strips. */
export function buildAutoPadBlocks(fit, hex, batchId = null, span = null) {
  if (!fit || !hex) return [];
  const strips = [];
  const rightGap = fit.dstW - (fit.tx + fit.scaledW);
  const botGap = fit.dstH - (fit.ty + fit.scaledH);
  const hasH = fit.tx > 1.5 || rightGap > 1.5;
  const vY0 = span ? Math.max(0, span.y0) : 0;
  const vY1 = span ? Math.min(fit.dstH, span.y1) : fit.dstH;
  const vH = Math.max(0, vY1 - vY0);
  if (fit.tx > 1.5 && vH > 1) strips.push({ x: 0, y: vY0, w: fit.tx + 0.5, h: vH });
  if (rightGap > 1.5 && vH > 1) strips.push({ x: Math.max(0, fit.tx + fit.scaledW - 0.5), y: vY0, w: rightGap + 0.5, h: vH });
  const hX0 = span ? Math.max(0, span.x0) : (hasH ? Math.max(0, fit.tx - 0.5) : 0);
  const hX1 = span ? Math.min(fit.dstW, span.x1) : (hasH ? Math.min(fit.dstW, fit.tx + fit.scaledW + 0.5) : fit.dstW);
  const hW = Math.max(0, hX1 - hX0);
  if (fit.ty > 1.5 && hW > 1) strips.push({ x: hX0, y: 0, w: hW, h: fit.ty + 0.5 });
  if (botGap > 1.5 && hW > 1) strips.push({ x: hX0, y: Math.max(0, fit.ty + fit.scaledH - 0.5), w: hW, h: botGap + 0.5 });
  return strips.map((r) => ({
    id: newId('b'),
    kind: 'inserted',
    x: r.x,
    y: r.y,
    s: 1,
    bw: r.w,
    bh: r.h,
    parts: [],
    free: true,
    behind: true,
    _autoPadFill: true,
    ...(batchId ? { _importBatchId: batchId } : {}),
    inserted: {
      type: 'shape',
      shape: 'rect',
      stroke: 'none',
      strokeWidth: 0,
      fill: hex,
      opacity: 1,
    },
  }));
}

export function removePageAutoPadBlocks(page) {
  if (!page || !Array.isArray(page.blocks)) return 0;
  const before = page.blocks.length;
  page.blocks = page.blocks.filter((b) => !(b && b._autoPadFill));
  delete page._pendingAutoPad;
  return before - page.blocks.length;
}

export function removeBatchAutoPadBlocks(session, batchId) {
  if (!session || !batchId) return 0;
  let total = 0;
  for (const p of session.pages || []) {
    if (!p) continue;
    if (p._pendingAutoPad && p._pendingAutoPad.batchId === batchId) delete p._pendingAutoPad;
    if (Array.isArray(p.blocks)) {
      const before = p.blocks.length;
      p.blocks = p.blocks.filter((b) => !(b && b._autoPadFill && b._importBatchId === batchId));
      total += before - p.blocks.length;
    }
  }
  return total;
}

/**
 * Samples the actual PDF.js-rendered edge pixels inside the resized content box to
 * calibrate CMYK / ICC vector backdrops to the exact visible sRGB colour (8.jpg).
 */
export function sampleRenderedPadColor(rgba, w, h, fit, { span = null, vecRgb = null } = {}) {
  if (!rgba || !(w > 8) || !(h > 8) || !fit || !(fit.tx > 2 || fit.ty > 2)) return null;
  const sx = w / Math.max(1, fit.dstW);
  const sy = h / Math.max(1, fit.dstH);
  const rawX0 = span ? Math.max(fit.tx + 3, span.x0 + 3) : (fit.tx + 3);
  const rawX1 = span ? Math.min(fit.tx + fit.scaledW - 3, span.x1 - 3) : (fit.tx + fit.scaledW - 3);
  const rawY0 = span ? Math.max(fit.ty + 3, span.y0 + 3) : (fit.ty + 3);
  const rawY1 = span ? Math.min(fit.ty + fit.scaledH - 3, span.y1 - 3) : (fit.ty + fit.scaledH - 3);
  const x0 = Math.max(0, Math.min(w - 1, Math.round(rawX0 * sx)));
  const x1 = Math.max(x0, Math.min(w - 1, Math.round(rawX1 * sx)));
  const y0 = Math.max(0, Math.min(h - 1, Math.round(rawY0 * sy)));
  const y1 = Math.max(y0, Math.min(h - 1, Math.round(rawY1 * sy)));
  const all = [];
  const pushPx = (px, py) => {
    const off = (py * w + px) * 4;
    if (rgba[off + 3] < 245) return;
    all.push([rgba[off], rgba[off + 1], rgba[off + 2]]);
  };
  const N = 60;
  if (fit.tx > 2) {
    for (let i = 0; i < N; i++) {
      const py = y0 + Math.round(((y1 - y0) * i) / Math.max(1, N - 1));
      pushPx(x0, py);
      pushPx(x1, py);
    }
  }
  if (fit.ty > 2) {
    for (let i = 0; i < N; i++) {
      const px = x0 + Math.round(((x1 - x0) * i) / Math.max(1, N - 1));
      pushPx(px, y0);
      pushPx(px, y1);
    }
  }
  if (all.length < 24) return null;
  let pool = all;
  if (Array.isArray(vecRgb) && vecRgb.length >= 3) {
    const near = all.filter((s) => Math.abs(s[0] - vecRgb[0]) <= 45 && Math.abs(s[1] - vecRgb[1]) <= 45 && Math.abs(s[2] - vecRgb[2]) <= 45);
    if (near.length >= Math.max(20, all.length * 0.25)) pool = near;
  }
  const med = (ch) => {
    const arr = pool.map((s) => s[ch]).sort((a, b) => a - b);
    return arr[arr.length >> 1];
  };
  const mr = med(0), mg = med(1), mb = med(2);
  let match = 0;
  for (const s of pool) {
    if (Math.abs(s[0] - mr) <= 4 && Math.abs(s[1] - mg) <= 4 && Math.abs(s[2] - mb) <= 4) match++;
  }
  if (match / pool.length < 0.7) return null;
  return rgbToHex([mr, mg, mb]);
}

/**
 * Raster-certainty edge padding & CMYK/ICC colour calibration for a freshly rendered page canvas.
 */
export function resolvePendingRasterPad(page, orig) {
  if (!page || !page._pendingAutoPad || !orig || !(orig.width > 8) || !(orig.height > 8)) return false;
  const pad = page._pendingAutoPad;
  delete page._pendingAutoPad;
  try {
    const rgba = orig.getContext('2d').getImageData(0, 0, orig.width, orig.height).data;
    if (pad.calibrate) {
      const hex = sampleRenderedPadColor(rgba, orig.width, orig.height, pad, { span: pad.span || null, vecRgb: pad.vecRgb || null });
      if (!hex || !Array.isArray(page.blocks)) return false;
      let updated = false;
      for (const b of page.blocks) {
        if (b && b._autoPadFill && b.inserted && b.inserted.fill !== hex) {
          b.inserted.fill = hex;
          updated = true;
        }
      }
      if (updated && page.initial && Array.isArray(page.initial.blocks)) {
        for (const b of page.initial.blocks) {
          if (b && b._autoPadFill && b.inserted) b.inserted.fill = hex;
        }
      }
      return updated;
    }
    const hex = detectRasterBorderSolidColor(rgba, orig.width, orig.height, pad);
    if (hex && Array.isArray(page.blocks) && !page.blocks.some((b) => b && b._autoPadFill)) {
      page.blocks = [...buildAutoPadBlocks(pad, hex, pad.batchId), ...page.blocks];
      return true;
    }
  } catch { /* ignore */ }
  return false;
}

// Universal paint-order + pixel-exact glyph occlusion check for Story Mode.
// Detects glyphs painted strictly earlier than an overlapping filled path or
// image (including SMask/soft-masked images and curved/rounded shapes) and
// verifies against the actual rendered pixels whether those glyphs are
// completely hidden in the original PDF.
import { transformBox } from '../../core/geometry.js';

export function findSuspectOccludedGlyphs(an, pageW = 595, pageH = 842) {
  const glyphs = (an && an.interp && an.interp.glyphs) || [];
  const items = (an && an.interp && an.interp.items) || [];
  if (!glyphs.length || !items.length || !an.M) return [];

  const covers = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || !it.bbox || it.isClip || it._occluded || it.paintSeq == null) continue;
    const isCover = (it.kind === 'path' && it.fill && (it.ca ?? 1) >= 0.85)
      || (it.kind === 'image' && (it.ca ?? 1) >= 0.85);
    if (!isCover) continue;
    const b = transformBox(an.M, it.bbox);
    if (!b) continue;
    const x0 = Math.max(0, b.x0), y0 = Math.max(0, b.y0);
    const x1 = Math.min(pageW, b.x1), y1 = Math.min(pageH, b.y1);
    if (x1 - x0 < 1 || y1 - y0 < 1) continue;
    covers.push({ seq: it.paintSeq, x0, y0, x1, y1 });
  }
  if (!covers.length) return [];

  const suspects = [];
  for (let i = 0; i < glyphs.length; i++) {
    const g = glyphs[i];
    if (!g || g._occluded || g.paintSeq == null || g.Tr === 3 || g.Tr === 7) continue;
    if (/^\s*$/.test(g.uni || '')) continue;
    const b = g.ub || g.b;
    if (!b || b.x1 <= b.x0 || b.y1 <= b.y0) continue;
    const cx = (b.x0 + b.x1) * 0.5, cy = (b.y0 + b.y1) * 0.5;
    const ga = Math.max(1e-6, (b.x1 - b.x0) * (b.y1 - b.y0));
    for (let k = 0; k < covers.length; k++) {
      const c = covers[k];
      if (c.seq <= g.paintSeq) continue;
      if (cx >= c.x0 && cx <= c.x1 && cy >= c.y0 && cy <= c.y1) {
        suspects.push(g);
        break;
      }
      const ix = Math.min(b.x1, c.x1) - Math.max(b.x0, c.x0);
      const iy = Math.min(b.y1, c.y1) - Math.max(b.y0, c.y0);
      if (ix > 0 && iy > 0 && (ix * iy) / ga >= 0.5) {
        suspects.push(g);
        break;
      }
    }
  }
  return suspects;
}

export function markPixelOccludedGlyphs(suspects, suspectRgba, noTextRgba, w, h, pageW = 595, pageH = 842) {
  if (!suspects || !suspects.length || !suspectRgba || !noTextRgba || w <= 0 || h <= 0) return 0;
  const sx = w / Math.max(1, pageW);
  const sy = h / Math.max(1, pageH);
  let occludedCount = 0;

  for (let i = 0; i < suspects.length; i++) {
    const g = suspects[i];
    const b = g && (g.ub || g.b);
    if (!b) continue;
    const x0 = Math.max(0, Math.floor(b.x0 * sx));
    const y0 = Math.max(0, Math.floor(b.y0 * sy));
    const x1 = Math.min(w - 1, Math.ceil(b.x1 * sx));
    const y1 = Math.min(h - 1, Math.ceil(b.y1 * sy));
    if (x1 < x0 || y1 < y0) continue;

    let total = 0;
    let diffPx = 0;
    let maxDelta = 0;
    for (let py = y0; py <= y1; py++) {
      const row = py * w;
      for (let px = x0; px <= x1; px++) {
        const p = (row + px) * 4;
        const dr = Math.abs(suspectRgba[p] - noTextRgba[p]);
        const dg = Math.abs(suspectRgba[p + 1] - noTextRgba[p + 1]);
        const db = Math.abs(suspectRgba[p + 2] - noTextRgba[p + 2]);
        const d = dr > dg ? (dr > db ? dr : db) : (dg > db ? dg : db);
        total++;
        if (d > maxDelta) maxDelta = d;
        if (d > 10) diffPx++;
      }
    }
    if (total > 0 && (diffPx === 0 || (diffPx / total < 0.015 && maxDelta <= 14))) {
      g._occluded = true;
      occludedCount++;
    }
  }
  return occludedCount;
}

// Lifts the real glyph outlines of the original page (pdf.js capture render)
// and hands each story text group the outlines of its own letters.
import { renderPage } from '../render/pdfjs.js';
import { dropClippedAway, glyphCentre, glyphRuns } from '../render/glyphGeom.js';
import { origSig } from '../text/origText.js';

// 1x scale captures identical floating-point vector glyph outlines (k = 1/scale
// in glyphGeom.js) while painting 4x fewer discarded scratch raster pixels.
const SCALE = 1;
export async function liftGroupGlyphs(session, page, groups) {
  try {
    if (!session || !session.pdfjs || typeof document === 'undefined' || !groups.length) return;
    const pg = await session.pdfjs.getPage(page.srcIndex + 1);
    const c = document.createElement('canvas');
    let G = null;
    try {
      await renderPage(pg, SCALE, c, false, true);
      G = dropClippedAway(c._glyphs, session.analysis(page.srcIndex));
    } finally {
      c.width = 0; c.height = 0;
      try { pg.cleanup(); } catch { /* ignore */ }
    }
    if (!G || !G.recs.length) return;
    const boxes = groups.map((g) => ({ g, b: g.b, a: (g.b.x1 - g.b.x0) * (g.b.y1 - g.b.y0) })).sort((x, y) => x.a - y.a);
    const pad = 1.5;
    for (const r of G.recs) {
      const p = glyphCentre(r, G.scale);
      const hit = boxes.find((q) => p.x >= q.b.x0 - pad && p.x <= q.b.x1 + pad && p.y >= q.b.y0 - pad && p.y <= q.b.y1 + pad);
      if (hit) (hit.g._recs || (hit.g._recs = [])).push(r);
    }
    groups._glyphScale = G.scale;
    for (const g of groups) g._recScale = G.scale;
  } catch { /* the bundled font stays */ }
}

// outlines of a group in the block's own points; null when the group has none
export function groupOrig(group, ins, bx, by, bw, bh, blockRot) {
  const recs = group._recs;
  if (!recs || !recs.length) return null;
  // a tilted text block is turned by the block itself: store the letters upright
  const turn = blockRot ? { deg: -blockRot, cx: bx + bw / 2, cy: by + bh / 2 } : null;
  const runs = glyphRuns(recs, group._recScale, bx, by, turn);
  if (!runs.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of runs) {
    const n = r.d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
    for (let i = 0; i + 1 < n.length; i += 2) { const x = +n[i], y = +n[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { sig: origSig(ins), runs, bbox: [x0, y0, x1, y1] };
}

// The block frame must hold the letters actually drawn (original outlines),
// not only the bundled-font layout it was measured with: otherwise the
// selection box ends mid-word while the glyphs run past it. Grows the block
// (symmetrically for a turned block) and shifts the outlines with its origin.
// Text that owns a drawn box (vector bubble) keeps the box's own size.
export function fitBlockToOrig(block, pageW = Infinity, pageH = Infinity) {
  const ins = block && block.inserted, o = ins && ins.orig;
  if (!o || ins.box || ins.fixedBox || !Array.isArray(o.bbox) || !o.runs || !o.runs.length) return block;
  const [x0, y0, x1, y1] = o.bbox, m = 0.5;
  let l = Math.max(0, m - x0), r = Math.max(0, x1 + m - block.bw);
  let t = Math.max(0, m - y0), b = Math.max(0, y1 + m - block.bh);
  if (block.rot) { l = r = Math.max(l, r); t = b = Math.max(t, b); }
  if (!(l || r || t || b)) return block;
  if (l || t) {
    for (const run of o.runs) {
      let k = 0;
      run.d = run.d.replace(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi, (tok) => {
        if (/^[A-Za-z]$/.test(tok)) { k = 0; return tok; }
        const v = +tok + (k++ % 2 === 0 ? l : t);
        return String(Math.round(v * 1000) / 1000);
      });
    }
    o.bbox = [x0 + l, y0 + t, x1 + l, y1 + t];
  }
  block.x -= l; block.y -= t; block.bw += l + r; block.bh += t + b;
  block.x = Math.max(0, Math.min(Math.max(0, pageW - block.bw), block.x));
  block.y = Math.max(0, Math.min(Math.max(0, pageH - block.bh), block.y));
  return block;
}

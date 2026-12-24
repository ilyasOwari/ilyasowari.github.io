// Lifts the real glyph outlines of the original page (pdf.js capture render)
// and hands each story text group the outlines of its own letters.
import { renderPage } from '../render/pdfjs.js';
import { dropClippedAway, glyphCentre, glyphRuns } from '../render/glyphGeom.js';
import { origSig } from '../text/origText.js';

// 1x scale captures identical floating-point vector glyph outlines (k = 1/scale
// in glyphGeom.js) while painting 4x fewer discarded scratch raster pixels.
const SCALE = 1;
function buildWmOriginTest(an, wmSet, scale) {
  const gl = an && an.interp && an.interp.glyphs, M = an && an.M;
  if (!wmSet || !wmSet.size || !gl || !M) return null;
  const cell = new Map(), K = 10;
  let n = 0;
  for (const idx of wmSet) {
    const g = gl[idx]; if (!g || g.x == null) continue;
    const x = M[0] * g.x + M[2] * g.y + M[4], y = M[1] * g.x + M[3] * g.y + M[5];
    const key = Math.round(x * K) + ',' + Math.round(y * K);
    (cell.get(key) || cell.set(key, []).get(key)).push([x, y]);
    n++;
  }
  if (!n) return null;
  return (r) => {
    const x = r.m[4] / scale, y = r.m[5] / scale, cx = Math.round(x * K), cy = Math.round(y * K);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = cell.get((cx + i) + ',' + (cy + j));
      if (a && a.some((q) => Math.abs(q[0] - x) < 0.05 && Math.abs(q[1] - y) < 0.05)) return true;
    }
    return false;
  };
}

export async function liftGroupGlyphs(session, page, groups, safeWmSet = null) {
  try {
    if (!session || !session.pdfjs || typeof document === 'undefined' || !groups.length) return;
    const an = session.analysis(page.srcIndex);
    const pg = await session.pdfjs.getPage(page.srcIndex + 1);
    const c = document.createElement('canvas');
    let G = null;
    try {
      await renderPage(pg, SCALE, c, false, true);
      G = dropClippedAway(c._glyphs, an);
    } finally {
      c.width = 0; c.height = 0;
      try { pg.cleanup(); } catch { /* ignore */ }
    }
    if (!G || !G.recs.length) return;
    const isWmRec = buildWmOriginTest(an, safeWmSet, G.scale);
    const gIdx = (g) => g.idx ?? (g.raw && g.raw.idx);
    const boxes = groups.map((g) => ({
      g, b: g.b, a: (g.b.x1 - g.b.x0) * (g.b.y1 - g.b.y0),
      wm: !!(safeWmSet && safeWmSet.size && Array.isArray(g.glyphs) && g.glyphs.length && g.glyphs.every((q) => safeWmSet.has(gIdx(q)))),
    })).sort((x, y) => x.a - y.a);
    const pad = 1.5, pw = (page && page.w) || 595, ph = (page && page.h) || 842;
    for (const r of G.recs) {
      const p = glyphCentre(r, G.scale);
      if (p.x < -8 || p.x > pw + 8 || p.y < -8 || p.y > ph + 8) continue;
      const wm = !!(isWmRec && isWmRec(r));
      const hit = wm
        ? boxes.find((q) => q.wm && p.x >= q.b.x0 - pad && p.x <= q.b.x1 + pad && p.y >= q.b.y0 - pad && p.y <= q.b.y1 + pad)
        : boxes.find((q) => !q.wm && p.x >= q.b.x0 - pad && p.x <= q.b.x1 + pad && p.y >= q.b.y0 - pad && p.y <= q.b.y1 + pad);
      if (hit) (hit.g._recs || (hit.g._recs = [])).push(r);
    }
    groups._glyphScale = G.scale;
    for (const g of groups) g._recScale = G.scale;
  } catch { /* the bundled font stays */ }
}

const r1 = (v) => Math.round(v * 10) / 10;

// Compact per-line word bounding boxes in block-local points for exact Ctrl+F
// search highlights on unedited Story text (invalidated automatically when edited).
function buildOrigLineBoxes(group, bx, by, bw, bh, blockRot) {
  const raw = Array.isArray(group && group.rawLines) ? group.rawLines : [];
  if (!raw.length) return [];
  const rad = blockRot ? (-blockRot * Math.PI) / 180 : 0;
  const cos = rad ? Math.cos(rad) : 1, sin = rad ? Math.sin(rad) : 0;
  const cx = bx + bw * 0.5, cy = by + bh * 0.5;
  const toLocal = (px, py) => {
    if (!rad) return [px - bx, py - by];
    const dx = px - cx, dy = py - cy;
    return [dx * cos - dy * sin + bw * 0.5, dx * sin + dy * cos + bh * 0.5];
  };
  const out = [];
  for (const l of raw) {
    const gs = Array.isArray(l && l.glyphs) ? l.glyphs.filter((g) => g && !g.clippedAway) : [];
    if (!gs.length) continue;
    let text = '', ci = 0;
    const words = [];
    let cur = null, ly0 = Infinity, ly1 = -Infinity;
    for (const g of gs) {
      const ch = g.space ? ' ' : (g.uni || ' ');
      const chLen = Array.from(ch).length;
      if (g.space || !g.b) {
        if (cur) { words.push([cur.a, cur.b, r1(cur.x0), r1(cur.x1)]); cur = null; }
      } else {
        const [lx0, ty0] = toLocal(g.b.x0, g.b.y0);
        const [lx1, ty1] = toLocal(g.b.x1, g.b.y1);
        const gx0 = Math.min(lx0, lx1), gx1 = Math.max(lx0, lx1);
        const gy0 = Math.min(ty0, ty1), gy1 = Math.max(ty0, ty1);
        if (gy0 < ly0) ly0 = gy0;
        if (gy1 > ly1) ly1 = gy1;
        if (!cur) cur = { a: ci, b: ci + chLen, x0: gx0, x1: gx1 };
        else { cur.b = ci + chLen; if (gx0 < cur.x0) cur.x0 = gx0; if (gx1 > cur.x1) cur.x1 = gx1; }
      }
      text += ch;
      ci += chLen;
    }
    if (cur) words.push([cur.a, cur.b, r1(cur.x0), r1(cur.x1)]);
    if (words.length && Number.isFinite(ly0) && Number.isFinite(ly1)) {
      out.push({ text, y0: r1(ly0), y1: r1(ly1), words });
    }
  }
  return out;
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
  const lines = buildOrigLineBoxes(group, bx, by, bw, bh, blockRot);
  return { sig: origSig(ins), runs, bbox: [x0, y0, x1, y1], ...(lines.length ? { lines } : {}) };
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
    if (Array.isArray(o.lines)) {
      for (const ln of o.lines) {
        ln.y0 = r1(ln.y0 + t);
        ln.y1 = r1(ln.y1 + t);
        for (const w of ln.words || []) { w[2] = r1(w[2] + l); w[3] = r1(w[3] + l); }
      }
    }
  }
  block.x -= l; block.y -= t; block.bw += l + r; block.bh += t + b;
  block.x = Math.max(0, Math.min(Math.max(0, pageW - block.bw), block.x));
  block.y = Math.max(0, Math.min(Math.max(0, pageH - block.bh), block.y));
  if (ins.pageClip) { ins.pageClip.bx = block.x; ins.pageClip.by = block.y; ins.pageClip.bw = block.bw; ins.pageClip.bh = block.bh; }
  return block;
}

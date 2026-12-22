// Live text of original PDF text: the glyph outlines a capture render lifted
// out of the raster (engines/render/glyphCapture.js), drawn as SVG on top of
// the block's picture. Crisp at any zoom, never part of a bitmap.
const NS = 'http://www.w3.org/2000/svg';
import { glyphCentre, glyphRuns, runAttrs, transformPath } from '../../engines/render/glyphGeom.js';
export { glyphCentre, transformPath };
const n4 = (v) => +v.toFixed(4);
const inR = (p, r) => p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h;

// each glyph goes to exactly one part: the smallest part rectangle holding its
// centre; returns { own: Map(part -> recs), rest: recs no part holds }.
// A watermark part owns only the watermark's own glyphs (`isWm(rec)`), and every
// other glyph skips it: the watermark rectangle lies over body text and would
// otherwise swallow the text there (its preview draws watermark glyphs only).
export function assignGlyphs(G, parts, isWm = null, skipPart = null, isOccluded = null) {
  const own = new Map(), rest = [];
  const ps = parts.filter((p) => p.src).map((p) => ({ p, r: p.src, a: p.src.w * p.src.h, wm: !!(isWm && p.watermark) })).sort((a, b) => a.a - b.a);
  for (const r of G.recs) {
    if (isOccluded && isOccluded(r)) continue;
    const c = glyphCentre(r, G.scale);
    const w = !!(isWm && isWm(r));
    const ok = (q) => inR(c, q.r) && !(skipPart && skipPart(q.p, r));
    const hit = w ? (ps.find((q) => q.wm && ok(q)) || ps.find(ok)) : ps.find((q) => !q.wm && ok(q));
    if (!hit) { rest.push(r); continue; }
    let a = own.get(hit.p); if (!a) own.set(hit.p, a = []); a.push(r);
  }
  return { own, rest };
}

function makeIdxOriginTest(gl, M, idxIter, scale) {
  const cell = new Map(), K = 10;
  let count = 0;
  for (const idx of idxIter) {
    const g = gl[idx]; if (!g || g.x == null) continue;
    const x = M[0] * g.x + M[2] * g.y + M[4], y = M[1] * g.x + M[3] * g.y + M[5];
    const key = Math.round(x * K) + ',' + Math.round(y * K);
    let a = cell.get(key); if (!a) cell.set(key, a = []); a.push([x, y]);
    count++;
  }
  if (!count) return null;
  return (r) => {
    const x = r.m[4] / scale, y = r.m[5] / scale, cx = Math.round(x * K), cy = Math.round(y * K);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = cell.get((cx + i) + ',' + (cy + j));
      if (a && a.some((q) => Math.abs(q[0] - x) < 0.05 && Math.abs(q[1] - y) < 0.05)) return true;
    }
    return false;
  };
}

// which captured glyph records are the page's watermark text: the record's origin
// (device matrix e,f) is the glyph origin the analysis already knows exactly
export function makeWmRecTest(an, scale) {
  const wm = an && an.wmGlyphSet, gl = an && an.interp && an.interp.glyphs, M = an && an.M;
  if (!wm || !wm.size || !gl || !M) return null;
  return makeIdxOriginTest(gl, M, wm, scale);
}

export function makeSafeWmRecTest(an, scale, safeSet) {
  const gl = an && an.interp && an.interp.glyphs, M = an && an.M;
  if (!safeSet || !safeSet.size || !gl || !M) return null;
  return makeIdxOriginTest(gl, M, safeSet, scale);
}

// Captured glyph records painted strictly under a later opaque full/large cover
// (marked `g._occluded` in atoms.js) must never float onto the SVG glyph layer.
export function makeOccludedRecTest(an, scale) {
  const gl = an && an.interp && an.interp.glyphs, M = an && an.M;
  if (!gl || !gl.length || !M) return null;
  const occ = [], vis = [];
  for (const g of gl) {
    if (!g || g.x == null || g.Tr === 3 || g.Tr === 7) continue;
    if (g._occluded) occ.push(g.idx);
    else vis.push(g.idx);
  }
  if (!occ.length) return null;
  const isOcc = makeIdxOriginTest(gl, M, occ, scale);
  if (!isOcc) return null;
  const isVis = vis.length ? makeIdxOriginTest(gl, M, vis, scale) : null;
  return (r) => isOcc(r) && !(isVis && isVis(r));
}

// A part with explicit foreign-glyph exclusions (removedG) must never claim
// those glyph records in assignGlyphs when another active non-watermark part
// on the page legitimately owns them; otherwise a tiny graphic part steals
// letters from an enclosing text part and drops them in its own preview.
export function makePartSkipTest(an, parts, scale) {
  const gl = an && an.interp && an.interp.glyphs, M = an && an.M;
  if (!gl || !gl.length || !M || !Array.isArray(parts)) return null;
  if (!parts.some((p) => p && p.src && !p.watermark && ((p.removedG && p.removedG.length) || ((p.obj || p.diagram) && Array.isArray(p.keepG))))) return null;

  const meta = [];
  for (const p of parts) {
    if (!p || !p.src || p.watermark) continue;
    const rmSet = p.removedG && p.removedG.length ? new Set(p.removedG) : null;
    const keepSet = (p.obj || p.diagram) && Array.isArray(p.keepG) ? new Set(p.keepG) : null;
    const erase = Array.isArray(p.erase) && p.erase.length ? p.erase : null;
    meta.push({ p, rmSet, keepSet, erase });
  }

  const owns = (m, g) => {
    const s = m.p.src;
    if (g.ucx < s.x - 2 || g.ucx > s.x + s.w + 2 || g.ucy < s.y - 2 || g.ucy > s.y + s.h + 2) return false;
    if (m.rmSet && m.rmSet.has(g.idx)) return false;
    if (m.keepSet && !m.keepSet.has(g.idx)) return false;
    if (m.erase && m.erase.some((e) => inR({ x: g.ucx, y: g.ucy }, e))) return false;
    return true;
  };

  const skipMap = new WeakMap();
  let any = false;
  for (const m of meta) {
    if (!m.rmSet && !m.keepSet) continue;
    const s = m.p.src;
    const disowned = [], kept = [];
    for (const g of gl) {
      if (!g || g.Tr === 3 || g.Tr === 7 || g.x == null) continue;
      if (g.ucx < s.x - 2 || g.ucx > s.x + s.w + 2 || g.ucy < s.y - 2 || g.ucy > s.y + s.h + 2) continue;
      const isExcluded = (m.rmSet && m.rmSet.has(g.idx)) || (m.keepSet && !m.keepSet.has(g.idx));
      if (isExcluded) {
        if (meta.some((o) => o !== m && owns(o, g))) disowned.push(g.idx);
      } else if (owns(m, g)) {
        kept.push(g.idx);
      }
    }
    if (!disowned.length) continue;
    const isDisowned = makeIdxOriginTest(gl, M, disowned, scale);
    if (!isDisowned) continue;
    const isKept = kept.length ? makeIdxOriginTest(gl, M, kept, scale) : null;
    skipMap.set(m.p, (r) => isDisowned(r) && !(isKept && isKept(r)));
    any = true;
  }
  return any ? (p, r) => { const fn = skipMap.get(p); return !!(fn && fn(r)); } : null;
}
export function dropInRects(recs, scale, rects) {
  return rects.length ? recs.filter((r) => { const c = glyphCentre(r, scale); return !rects.some((q) => inR(c, q)); }) : recs;
}


// svg showing `recs` (device px at `scale`); `box` = pt rectangle of raster
// space the svg covers; css = absolute position/size of the svg element
export function glyphSvg(recs, scale, box, css) {
  if (!recs || !recs.length) return null;
  const svg = document.createElementNS(NS, 'svg');
  svg.classList.add('live-text', 'glyph-text');
  svg.setAttribute('viewBox', `${n4(box.x)} ${n4(box.y)} ${n4(Math.max(0.01, box.w))} ${n4(Math.max(0.01, box.h))}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  Object.assign(svg.style, { position: 'absolute', overflow: 'hidden', pointerEvents: 'none', ...css });
  svg.innerHTML = glyphRuns(recs, scale).map((r) => `<path d="${r.d}" ${runAttrs(r)}/>`).join('');
  svg._glyphs = { recs, scale, box };
  return svg;
}

// paint a glyph svg into a 2D context: (ox, oy) = pt of the svg's top-left,
// w/h = its size in pt, k = px per pt (thumbnails, loupe, block captures)
export function drawGlyphSvg(ctx, svg, ox, oy, w, h, k) {
  const G = svg._glyphs; if (!G) return;
  const { box, scale, recs } = G;
  ctx.save();
  const T0 = ctx.getTransform();
  ctx.beginPath(); ctx.rect(ox * k, oy * k, w * k, h * k); ctx.clip();
  const sx = (w / box.w) * k / scale, sy = (h / box.h) * k / scale;
  for (const r of recs) {
    const base = T0.multiply(new DOMMatrix([sx, 0, 0, sy, (ox - box.x * w / box.w) * k, (oy - box.y * h / box.h) * k]).multiply(new DOMMatrix(r.m)));
    ctx.setTransform(base);
    ctx.globalAlpha = r.alpha;
    const p = new Path2D(r.d);
    if (r.stroke) { ctx.strokeStyle = r.stroke; ctx.lineWidth = r.lw; ctx.stroke(p); } else { ctx.fillStyle = r.fill; ctx.fill(p, r.rule || 'nonzero'); }
  }
  ctx.restore();
}

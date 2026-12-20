// Cut lines align softly to midpoints between text lines (`textOnly: true` by default)
// and snap vertical mid-line cuts to exact glyph boundaries (`snapGlyphCutX`), while
// leaving pictures, frames, and open regions completely free.
import { partDestRect, srcIndexOf } from '../model/blockState.js';

function attachGlyphMeta(box, glyphBoxes) {
  Object.defineProperty(box, 'glyphBoxes', { value: glyphBoxes, enumerable: false, configurable: true });
  return box;
}

export function blockInk(session, page, b, { textOnly = true } = {}) {
  if (!b || !Array.isArray(b.parts) || !b.parts.length) return [];
  const si = srcIndexOf(page, b);
  if (si === null || si === undefined) return [];
  const an = session.analysis(si);
  const out = [];
  const R = { w: b.bw * (b.s || 1), h: b.bh * (b.s || 1) };
  for (const p of b.parts) {
    if (!p.src) continue;
    const d = partDestRect(b, p), S = p.src;
    const ox = p.clip ? p.clip.x : S.x, oy = p.clip ? p.clip.y : S.y;
    const kx = d.w / p.dw, ky = d.h / p.dh;
    const map = (bx) => ({ x0: d.x + (bx.x0 - ox) * kx, y0: d.y + (bx.y0 - oy) * ky, x1: d.x + (bx.x1 - ox) * kx, y1: d.y + (bx.y1 - oy) * ky });
    const inside = (bx) => { const cx = (bx.x0 + bx.x1) / 2, cy = (bx.y0 + bx.y1) / 2; return cx >= ox && cx <= ox + p.dw && cy >= oy && cy <= oy + p.dh; };
    for (const g of textOnly ? [] : an.atoms.gfx) {
      if (!inside(g.b)) continue;
      const m = map(g.b);
      if ((m.x1 - m.x0) > R.w * 0.6 && (m.y1 - m.y0) > R.h * 0.6) continue;
      out.push(m);
    }
    const rmSet = new Set([...(p.removedG || []), ...((p.edit && p.edit.removeGlyphs) || [])]);
    for (const l of an.seg.textAtoms) {
      const liveG = l.glyphs.filter((g) => !rmSet.has(g.idx) && !g.space && (g.uni || '').trim() && inside(g.b));
      if (!liveG.length) continue;
      const lb = { x0: Math.min(...liveG.map((g) => g.b.x0)), y0: l.b.y0, x1: Math.max(...liveG.map((g) => g.b.x1)), y1: l.b.y1 };
      const gBoxes = liveG.map((g) => map(g.b)).sort((u, v) => u.x0 - v.x0 || u.x1 - v.x1);
      out.push(attachGlyphMeta(map({ x0: lb.x0 - 0.5, x1: lb.x1 + 0.5, y0: lb.y0 - 0.5, y1: lb.y1 + 0.5 }), gBoxes));
    }
    if (p.edit && Array.isArray(p.edit.runs)) {
      for (const r of p.edit.runs) {
        const txt = r.text || '';
        if (!txt.trim()) continue;
        const rh = Math.max(4, Math.hypot(r.m ? r.m[2] : 0, r.m ? r.m[3] : (r.size || 12)));
        const rw = Math.max(1, r.w || 1);
        const rb = { x0: r.x - 0.5, x1: r.x + rw + 0.5, y0: r.y - 0.85 * rh, y1: r.y + 0.25 * rh };
        if (rb.x1 < ox || rb.x0 > ox + p.dw || rb.y1 < oy || rb.y0 > oy + p.dh) continue;
        const n = txt.length;
        const gBoxes = [];
        for (let k = 0; k < n; k++) {
          if (txt[k] === ' ') continue;
          gBoxes.push(map({ x0: r.x + (rw * k) / n, y0: rb.y0, x1: r.x + (rw * (k + 1)) / n, y1: rb.y1 }));
        }
        out.push(attachGlyphMeta(map(rb), gBoxes));
      }
    }
  }
  return out;
}

/**
 * Snaps a vertical cut coordinate `x` to the nearest clean glyph boundary when `x`
 * lands inside a text line (`y0..y1`), and leaves `x` free outside text lines.
 */
export function snapGlyphCutX(ink, x, y0, y1, lo = -Infinity, hi = Infinity, opts = {}) {
  const clamp = (v) => (Number.isFinite(lo) || Number.isFinite(hi) ? Math.max(lo, Math.min(hi, v)) : v);
  const { focusY = null } = opts || {};
  const lines = (ink || []).filter((m) => (
    m && Array.isArray(m.glyphBoxes) && m.glyphBoxes.length
    && m.y1 > y0 && m.y0 < y1
    && x > m.x0 + 0.25 && x < m.x1 - 0.25
  ));
  if (!lines.length) return clamp(x);

  let targetLines = lines;
  if (Number.isFinite(focusY)) {
    const direct = lines.filter((m) => focusY >= m.y0 - 2 && focusY <= m.y1 + 2);
    if (direct.length) targetLines = direct;
  }

  let bestX = null;
  let bestDist = Infinity;
  for (const line of targetLines) {
    const gs = line.glyphBoxes;
    for (let i = 0; i < gs.length; i++) {
      const g = gs[i];
      if (x >= g.x0 && x <= g.x1) {
        const leftBound = i > 0 ? (gs[i - 1].x1 + g.x0) * 0.5 : g.x0 - 0.2;
        const rightBound = i + 1 < gs.length ? (g.x1 + gs[i + 1].x0) * 0.5 : g.x1 + 0.2;
        for (const cand of [leftBound, rightBound]) {
          const cc = clamp(cand);
          if (Math.abs(cc - x) < bestDist) { bestDist = Math.abs(cc - x); bestX = cc; }
        }
      } else if (i + 1 < gs.length && x > g.x1 && x < gs[i + 1].x0) {
        const mid = clamp((g.x1 + gs[i + 1].x0) * 0.5);
        if (Math.abs(mid - x) < bestDist) { bestDist = Math.abs(mid - x); bestX = mid; }
      }
    }
  }
  return bestX !== null ? bestX : clamp(x);
}

// axis 'v' has infinite pixel freedom unless `snapGlyphs: true`; axis 'h' snaps to exact midpoint between text lines
export function snapCut(ink, axis, pos, a, b, lo = -Infinity, hi = Infinity, opts = {}) {
  if (axis === 'v') {
    if (opts && opts.snapGlyphs) return snapGlyphCutX(ink, pos, a, b, lo, hi, opts);
    return Number.isFinite(lo) || Number.isFinite(hi) ? Math.max(lo, Math.min(hi, pos)) : pos;
  }
  const segs = (ink || [])
    .filter((m) => m && m.x0 < b && m.x1 > a && m.y1 > m.y0)
    .map((m) => ({ y0: m.y0, y1: m.y1 }))
    .sort((u, v) => u.y0 - v.y0 || u.y1 - v.y1);
  if (!segs.length) return pos;

  const bands = [];
  for (const s of segs) {
    const last = bands[bands.length - 1];
    if (last && s.y0 <= last.y1 + 0.5) last.y1 = Math.max(last.y1, s.y1);
    else bands.push({ y0: s.y0, y1: s.y1 });
  }

  for (let i = 0; i < bands.length; i++) {
    const bd = bands[i];
    if (pos > bd.y0 && pos < bd.y1) {
      const cands = [];
      const up = i > 0 ? (bands[i - 1].y1 + bd.y0) / 2 : bd.y0 - 1;
      const dn = i + 1 < bands.length ? (bd.y1 + bands[i + 1].y0) / 2 : bd.y1 + 1;
      if (up >= lo && up <= hi) cands.push(up);
      if (dn >= lo && dn <= hi) cands.push(dn);
      if (!cands.length) return pos;
      return cands.reduce((best, cur) => (Math.abs(cur - pos) < Math.abs(best - pos) ? cur : best));
    }
    if (i + 1 < bands.length) {
      const nxt = bands[i + 1];
      if (pos >= bd.y1 && pos <= nxt.y0) {
        const gap = nxt.y0 - bd.y1;
        const mid = (bd.y1 + nxt.y0) / 2;
        if (gap <= 36) return mid;
        return pos;
      }
    }
  }
  return pos;
}

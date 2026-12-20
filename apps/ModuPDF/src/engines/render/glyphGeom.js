// Geometry of lifted glyph outlines (engines/render/glyphCapture.js records):
// bounding boxes, centres, outlines moved into page units, paint runs.
const bboxCache = new Map(); // path string -> [x0, y0, x1, y1] in glyph units
export function pathBox(d) {
  let b = bboxCache.get(d);
  if (b) return b;
  const n = d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < n.length; i += 2) { const x = +n[i], y = +n[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  b = x0 <= x1 ? [x0, y0, x1, y1] : [0, 0, 0, 0];
  if (bboxCache.size > 20000) bboxCache.clear();
  bboxCache.set(d, b);
  return b;
}
// glyph centre in pt (raster space)
export function glyphCentre(r, scale) {
  const [x0, y0, x1, y1] = pathBox(r.d), m = r.m, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return { x: (m[0] * cx + m[2] * cy + m[4]) / scale, y: (m[1] * cx + m[3] * cy + m[5]) / scale };
}

// A glyph lying wholly outside its clip area is invisible in the original (a
// placed background form clips its repeated labels to the header/footer band).
// The capture render records the outline without the clip, so the live layer
// would draw it: drop those records. Partly clipped glyphs stay untouched, and
// an origin that also carries a visible glyph (same letter drawn twice) stays.
// Same test as atoms.clippedAway; records are matched by glyph origin.
export function dropClippedAway(G, an) {
  const gl = an && an.interp && an.interp.glyphs, M = an && an.M;
  if (!G || !G.recs || !G.recs.length || !gl || !M) return G;
  const K = 10, gone = new Map(), shown = new Map();
  const put = (m, x, y) => { const k = Math.round(x * K) + ',' + Math.round(y * K); const a = m.get(k); if (a) a.push([x, y]); else m.set(k, [[x, y]]); };
  const has = (m, x, y) => {
    const cx = Math.round(x * K), cy = Math.round(y * K);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = m.get((cx + i) + ',' + (cy + j)); if (a && a.some((q) => Math.abs(q[0] - x) < 0.05 && Math.abs(q[1] - y) < 0.05)) return true; }
    return false;
  };
  for (const g of gl) {
    if (!g || g.Tr === 3 || g.Tr === 7 || g.x == null) continue;
    const x = M[0] * g.x + M[2] * g.y + M[4], y = M[1] * g.x + M[3] * g.y + M[5];
    const c = g.clip, b = g.bbox, e = 0.05;
    const away = !!g._occluded || (c && b && (b.x1 <= c.x0 + e || b.x0 >= c.x1 - e || b.y1 <= c.y0 + e || b.y0 >= c.y1 - e));
    put(away ? gone : shown, x, y);
  }
  if (!gone.size) return G;
  const recs = G.recs.filter((r) => { const x = r.m[4] / G.scale, y = r.m[5] / G.scale; return !has(gone, x, y) || has(shown, x, y); });
  return recs.length === G.recs.length ? G : { ...G, recs };
}

const n4 = (v) => +v.toFixed(4);
const n3 = (v) => Math.round(v * 1000) / 1000;
// an outline path (absolute M/L/C/Q/Z, as pdf.js writes glyphs) moved by matrix m
export function transformPath(d, m) {
  const [a, b, c, dd, e, f] = m;
  const tok = d.match(/[MLCQZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
  let out = '', x = null;
  for (const t of tok) {
    if (/^[A-Za-z]$/.test(t)) { out += t.toUpperCase(); x = null; continue; }
    if (x === null) { x = +t; continue; }
    const y = +t;
    out += `${n3(a * x + c * y + e)} ${n3(b * x + dd * y + f)} `;
    x = null;
  }
  return out;
}

const paintKey = (r) => (r.stroke ? `s${r.stroke}|${r.lw}` : `f${r.fill}|${r.rule || ''}`) + `|${r.alpha}`;
// Consecutive glyphs with the same paint share one outline: recs (device px at
// `scale`) become runs { d, fill | stroke + lw, rule, alpha } in page points,
// shifted by (-ox, -oy). A few elements per layer instead of one per glyph.
// `turn` = { deg, cx, cy } first turns every outline by deg about (cx, cy) (page points)
export function glyphRuns(recs, scale, ox = 0, oy = 0, turn = null) {
  let R = null;
  if (turn && turn.deg) { const t = turn.deg * Math.PI / 180, c = Math.cos(t), sn = Math.sin(t); R = [c, sn, -sn, c, turn.cx - c * turn.cx + sn * turn.cy, turn.cy - sn * turn.cx - c * turn.cy]; }
  const k = 1 / scale, out = [];
  let run = null;
  const flush = () => { if (run) { out.push({ d: run.d, fill: run.r.fill, stroke: run.r.stroke, lw: run.r.stroke ? n4(run.r.lw * run.lk) : 0, rule: run.r.rule, alpha: run.r.alpha }); run = null; } };
  for (const r of recs) {
    if (!r || !r.d || !/[MLCQ]/i.test(r.d)) continue;
    let m = r.m.map((v) => v * k);
    if (R) m = [R[0] * m[0] + R[2] * m[1], R[1] * m[0] + R[3] * m[1], R[0] * m[2] + R[2] * m[3], R[1] * m[2] + R[3] * m[3], R[0] * m[4] + R[2] * m[5] + R[4], R[1] * m[4] + R[3] * m[5] + R[5]];
    m[4] -= ox; m[5] -= oy;
    const td = transformPath(r.d, m).trimStart();
    if (!td || td[0] !== 'M') continue;
    const det = m[0] * m[3] - m[1] * m[2];
    // mirrored outlines wind the other way: never merged with upright ones
    const key = paintKey(r) + (det < 0 ? '|m' : '');
    // strokes keep their glyph-space width: only merge glyphs of the same size
    const lk = Math.sqrt(Math.abs(det));
    if (run && (run.key !== key || (r.stroke && Math.abs(run.lk - lk) > 1e-6))) flush();
    if (!run) run = { key, r, lk, d: '' };
    run.d += td;
  }
  flush();
  return out;
}
export const runAttrs = (r) => (r.stroke ? `fill="none" stroke="${r.stroke}" stroke-width="${r.lw}"` : `fill="${r.fill}"${r.rule === 'evenodd' ? ' fill-rule="evenodd"' : ''}`) + (r.alpha < 1 ? ` opacity="${n4(r.alpha)}"` : '');

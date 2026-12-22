// Adım 4: how sure we are that a matched frame is a plain bubble / box, from
// its shape alone. A frame is redrawn as a vector box only when the score is
// >= SHAPE_CONF_MIN (near-certain); otherwise it stays the original picture
// and its text stays live on top. Four general checks, each 0..1, multiplied:
//  closed - the outline is a closed shape (a fill always is; a bare stroke must
//           end where it starts);
//  fit    - its filled area against its box matches a rectangle / rounded
//           rectangle / ellipse (pi/4 .. 1); tails, stars, odd shapes score lower;
//  flat   - the inside around the text is one flat colour (rendered pixels);
//  inside - the text lies wholly inside the shape's body.
export const SHAPE_CONF_MIN = 0.95;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ap = (M, x, y) => (M ? [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]] : [x, y]);

// subpaths of a path as flattened point lists (curves: 8 steps)
function subpaths(cmds, M) {
  const subs = [];
  let cur = null, cx = 0, cy = 0;
  for (const c of cmds) {
    const p = c.pts || [];
    if (c.op === 'M' && p.length >= 2) { [cx, cy] = ap(M, p[0], p[1]); cur = { pts: [[cx, cy]], z: false }; subs.push(cur); }
    else if (!cur) continue;
    else if (c.op === 'L' && p.length >= 2) { [cx, cy] = ap(M, p[0], p[1]); cur.pts.push([cx, cy]); }
    else if (c.op === 'C' && p.length >= 6) {
      const [x1, y1] = ap(M, p[0], p[1]), [x2, y2] = ap(M, p[2], p[3]), [x3, y3] = ap(M, p[4], p[5]);
      for (let k = 1; k <= 8; k++) {
        const t = k / 8, u = 1 - t;
        cur.pts.push([u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]);
      }
      cx = x3; cy = y3;
    } else if (c.op === 'Z') cur.z = true;
  }
  return subs.filter((s) => s.pts.length >= 3);
}

const polyArea = (pts) => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); return Math.abs(a) / 2; };
const boxOf = (pts) => pts.reduce((b, [x, y]) => ({ x0: Math.min(b.x0, x), y0: Math.min(b.y0, y), x1: Math.max(b.x1, x), y1: Math.max(b.y1, y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

// enc: the matched outline atom; M: page->UI matrix; uni: interior uniformity
// ({uniformRatio}) or null when no pixels were sampled; textB / bodyB: UI boxes
export function shapeConfidence(enc, M, uni, textB, bodyB) {
  const item = enc && enc.item;
  let closed = 0, fit = 0;
  if (item && item.isRect) { closed = 1; fit = 1; }
  else if (item && Array.isArray(item.cmds) && item.cmds.length) {
    const subs = subpaths(item.cmds, M);
    if (subs.length) {
      const outer = subs.map((s) => ({ s, b: boxOf(s.pts) })).sort((a, b) => (b.b.x1 - b.b.x0) * (b.b.y1 - b.b.y0) - (a.b.x1 - a.b.x0) * (a.b.y1 - a.b.y0))[0];
      const end = outer.s.pts[outer.s.pts.length - 1], st = outer.s.pts[0];
      closed = enc.fill || outer.s.z || Math.hypot(end[0] - st[0], end[1] - st[1]) <= 1.5 ? 1 : 0;
      const r = polyArea(outer.s.pts) / Math.max(1, (outer.b.x1 - outer.b.x0) * (outer.b.y1 - outer.b.y0));
      // ellipse pi/4 = 0.785 .. rectangle 1; a small tail still >= 0.72
      fit = clamp01((r - 0.5) / 0.22);
    }
  }
  const flat = uni && uni.uniformRatio != null ? clamp01((uni.uniformRatio - 0.5) / 0.35) : 1;
  let inside = 1;
  if (textB && bodyB) {
    const ix = Math.max(0, Math.min(textB.x1, bodyB.x1) - Math.max(textB.x0, bodyB.x0));
    const iy = Math.max(0, Math.min(textB.y1, bodyB.y1) - Math.max(textB.y0, bodyB.y0));
    inside = clamp01((ix * iy) / Math.max(1, (textB.x1 - textB.x0) * (textB.y1 - textB.y0)) / 0.98);
  }
  const score = Math.round(closed * fit * flat * inside * 1000) / 1000;
  return { score, closed, fit: Math.round(fit * 1000) / 1000, flat: Math.round(flat * 1000) / 1000, inside: Math.round(inside * 1000) / 1000 };
}

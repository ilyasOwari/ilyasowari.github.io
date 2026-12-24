// fix129: multi-bend curved arrow (Kavisli Ok) geometry.
// - Legacy single-bend curved arrows keep their quadratic (p1, cp, p2) exactly.
// - Multi-bend arrows store on-curve waypoints ins.bends = [{ x, y }, ...] (local block coords),
//   interpolated by a uniform Catmull-Rom spline converted to exact cubic Bezier segments.
import {
  quadMidpoint,
  cpFromMidpoint,
  quadToCubic,
  curvedArrowTangentAngle,
  arrowHeadLen,
  evalQuad,
} from './shapeGeom.js';

const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const clonePt = (p) => ({ x: p.x, y: p.y });

export const isMultiBendArrow = (ins) => !!(ins && ins.shape === 'curvedArrow' && Array.isArray(ins.bends) && ins.bends.length >= 2);

export function curvedArrowLocalPoints(ins, bw, bh) {
  const p1 = ins.p1 || { x: 14, y: bh * 0.5 };
  const p2 = ins.p2 || { x: Math.max(14, bw - 14), y: bh * 0.5 };
  const cp = ins.cp || { x: bw * 0.5, y: 8 };
  return { p1, p2, cp };
}

// Cubic segments [{ p0, c1, c2, p3 }] describing the full shaft curve (untrimmed)
export function curvedArrowCubics(ins, bw, bh) {
  const { p1, p2, cp } = curvedArrowLocalPoints(ins, bw, bh);
  if (!isMultiBendArrow(ins)) {
    const { cp1, cp2 } = quadToCubic(p1, cp, p2);
    return [{ p0: clonePt(p1), c1: cp1, c2: cp2, p3: clonePt(p2) }];
  }
  return catmullRomCubics([p1, ...ins.bends, p2]);
}

// Uniform Catmull-Rom through pts -> cubic Beziers (reflected phantom end points)
export function catmullRomCubics(pts) {
  const P = pts.map(clonePt);
  const n = P.length;
  if (n < 2) return [];
  const at = (i) => {
    if (i < 0) return { x: 2 * P[0].x - P[1].x, y: 2 * P[0].y - P[1].y };
    if (i >= n) return { x: 2 * P[n - 1].x - P[n - 2].x, y: 2 * P[n - 1].y - P[n - 2].y };
    return P[i];
  };
  const out = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    out.push({
      p0: clonePt(p1),
      c1: { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
      c2: { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
      p3: clonePt(p2),
    });
  }
  return out;
}

export function evalCubic(s, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return {
    x: a * s.p0.x + b * s.c1.x + c * s.c2.x + d * s.p3.x,
    y: a * s.p0.y + b * s.c1.y + c * s.c2.y + d * s.p3.y,
  };
}

function cubicDeriv(s, t) {
  const u = 1 - t;
  return {
    x: 3 * u * u * (s.c1.x - s.p0.x) + 6 * u * t * (s.c2.x - s.c1.x) + 3 * t * t * (s.p3.x - s.c2.x),
    y: 3 * u * u * (s.c1.y - s.p0.y) + 6 * u * t * (s.c2.y - s.c1.y) + 3 * t * t * (s.p3.y - s.c2.y),
  };
}

// Left part of cubic s split at t (de Casteljau)
export function splitCubicLeft(s, t) {
  const L = (a, b) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const a = L(s.p0, s.c1), b = L(s.c1, s.c2), c = L(s.c2, s.p3);
  const d = L(a, b), e = L(b, c);
  const f = L(d, e);
  return { p0: clonePt(s.p0), c1: a, c2: d, p3: f };
}

// True end tangent angle of the final segment
export function cubicsEndTangentAngle(segs, fallbackFrom) {
  const last = segs[segs.length - 1];
  if (!last) return 0;
  for (const v of [cubicDeriv(last, 1), { x: last.p3.x - last.c2.x, y: last.p3.y - last.c2.y },
    { x: last.p3.x - last.c1.x, y: last.p3.y - last.c1.y }, { x: last.p3.x - last.p0.x, y: last.p3.y - last.p0.y }]) {
    if (Math.hypot(v.x, v.y) > 1e-6) return Math.atan2(v.y, v.x);
  }
  if (fallbackFrom) return Math.atan2(last.p3.y - fallbackFrom.y, last.p3.x - fallbackFrom.x);
  return 0;
}

export function curvedArrowEndAngle(ins, bw, bh) {
  const { p1, p2, cp } = curvedArrowLocalPoints(ins, bw, bh);
  if (!isMultiBendArrow(ins)) return curvedArrowTangentAngle(p1, cp, p2);
  return cubicsEndTangentAngle(curvedArrowCubics(ins, bw, bh), p1);
}

// Shorten the shaft so it ends at the arrowhead base (multi-bend); legacy keeps its own trim
export function trimCubicsEnd(segs, trimDist) {
  if (!segs.length) return segs;
  const tip = segs[segs.length - 1].p3;
  const out = segs.map((s) => ({ p0: clonePt(s.p0), c1: clonePt(s.c1), c2: clonePt(s.c2), p3: clonePt(s.p3) }));
  let guard = 0;
  while (out.length && guard++ < 64) {
    const s = out[out.length - 1];
    if (dist(s.p0, tip) > trimDist && dist(evalCubic(s, 0.5), tip) > trimDist * 0.5) {
      // whole segment may be outside trim: check samples
    }
    // find largest t in this segment with dist(eval(t), tip) >= trimDist
    const N = 24;
    let cut = -1;
    let prevFar = dist(s.p0, tip) >= trimDist;
    if (!prevFar) { out.pop(); continue; }
    for (let i = 1; i <= N; i++) {
      const t = i / N;
      if (dist(evalCubic(s, t), tip) < trimDist) { cut = (i - 1) / N; break; }
    }
    if (cut < 0) return out; // segment never enters the trim zone (loop back) -> keep
    let lo = cut, hi = cut + 1 / N;
    for (let k = 0; k < 14; k++) {
      const m = (lo + hi) / 2;
      if (dist(evalCubic(s, m), tip) >= trimDist) lo = m; else hi = m;
    }
    out[out.length - 1] = splitCubicLeft(s, Math.max(0.001, lo));
    return out;
  }
  return out.length ? out : segs;
}

export function curvedArrowShaftCubics(ins, bw, bh, strokeWidth = 2) {
  const segs = curvedArrowCubics(ins, bw, bh);
  if (!isMultiBendArrow(ins)) return segs; // legacy trim handled by callers (curvedArrowShaft)
  const trimDist = arrowHeadLen(strokeWidth) * 0.72;
  let total = 0;
  for (const s of segs) total += dist(s.p0, s.c1) + dist(s.c1, s.c2) + dist(s.c2, s.p3);
  if (total <= trimDist * 1.4) return segs;
  return trimCubicsEnd(segs, trimDist);
}

export function cubicsToSvgPath(segs, r2 = (v) => Math.round(v * 100) / 100) {
  if (!segs.length) return '';
  let d = 'M ' + r2(segs[0].p0.x) + ' ' + r2(segs[0].p0.y);
  for (const s of segs) d += ' C ' + r2(s.c1.x) + ' ' + r2(s.c1.y) + ' ' + r2(s.c2.x) + ' ' + r2(s.c2.y) + ' ' + r2(s.p3.x) + ' ' + r2(s.p3.y);
  return d;
}

// On-curve bend handle positions (local coords): legacy -> quadratic midpoint
export function curvedArrowBendHandles(ins, bw, bh) {
  const { p1, p2, cp } = curvedArrowLocalPoints(ins, bw, bh);
  if (isMultiBendArrow(ins)) return ins.bends.map(clonePt);
  return [quadMidpoint(p1, cp, p2)];
}

// Sampled polyline of the curve with segment index (between waypoints) per sample
export function sampleCurvedArrow(ins, bw, bh, per = 24) {
  const segs = curvedArrowCubics(ins, bw, bh);
  const pts = [];
  segs.forEach((s, si) => {
    for (let i = si === 0 ? 0 : 1; i <= per; i++) pts.push({ ...evalCubic(s, i / per), seg: si });
  });
  return pts;
}

export function nearestOnCurvedArrow(ins, bw, bh, pt) {
  const pts = sampleCurvedArrow(ins, bw, bh, 32);
  let best = null;
  for (const p of pts) {
    const d = dist(p, pt);
    if (!best || d < best.d) best = { d, p };
  }
  return best;
}

// Waypoints list (on-curve bends) regardless of representation
function bendList(ins, bw, bh) {
  return curvedArrowBendHandles(ins, bw, bh);
}

// Insert a new bend at local point pt (projected to the nearest curve point).
// Returns { bends } (length >= 2) to store in ins.bends.
export function insertBendAt(ins, bw, bh, pt = null) {
  const bends = bendList(ins, bw, bh);
  const { p1, p2 } = curvedArrowLocalPoints(ins, bw, bh);
  const nodes = [p1, ...bends, p2];
  let seg, np;
  if (pt) {
    const hit = nearestOnCurvedArrow(ins, bw, bh, pt);
    seg = hit ? hit.p.seg : 0;
    np = hit ? { x: hit.p.x, y: hit.p.y } : null;
  } else {
    // button: split the longest span between consecutive nodes
    let bestLen = -1; seg = 0;
    for (let i = 0; i < nodes.length - 1; i++) {
      const L = dist(nodes[i], nodes[i + 1]);
      if (L > bestLen + 1e-6) { bestLen = L; seg = i; }
    }
    np = pointOnSegmentMiddle(ins, bw, bh, seg);
  }
  if (!np) np = pointOnSegmentMiddle(ins, bw, bh, seg);
  seg = Math.max(0, Math.min(bends.length, seg));
  const next = bends.map(clonePt);
  next.splice(seg, 0, np);
  return next;
}

function pointOnSegmentMiddle(ins, bw, bh, seg) {
  if (!isMultiBendArrow(ins)) {
    // legacy single quadratic: spans are p1->mid (t=.25) and mid->p2 (t=.75)
    const { p1, p2, cp } = curvedArrowLocalPoints(ins, bw, bh);
    return evalQuad(p1, cp, p2, seg <= 0 ? 0.25 : 0.75);
  }
  const segs = curvedArrowCubics(ins, bw, bh);
  const s = segs[Math.max(0, Math.min(segs.length - 1, seg))];
  return s ? evalCubic(s, 0.5) : null;
}

// Remove bend index i. Returns { bends } (>=2) or { cp } when back to a single bend.
export function removeBendAt(ins, bw, bh, i) {
  if (!isMultiBendArrow(ins)) return null;
  const bends = ins.bends.map(clonePt);
  if (i < 0 || i >= bends.length) return null;
  bends.splice(i, 1);
  const { p1, p2 } = curvedArrowLocalPoints(ins, bw, bh);
  if (bends.length >= 2) return { bends };
  return { bends: null, cp: cpFromMidpoint(p1, bends[0], p2) };
}

// Bounding samples for refitting the block around a multi-bend curve
export function multiBendBoundsPoints(p1, bends, p2) {
  const segs = catmullRomCubics([p1, ...bends, p2]);
  const out = [p1, p2, ...bends];
  for (const s of segs) for (let i = 1; i < 16; i++) out.push(evalCubic(s, i / 16));
  return out;
}

export { evalQuad };

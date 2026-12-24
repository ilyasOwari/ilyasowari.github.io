import { multiBendBoundsPoints } from './shapeCurve.js';
// Vector shape definitions, geometry, Quadratic-to-Cubic Bezier math, and tight bbox fitting.
export const SHAPE_DEFS = [
  { id: 'line', labelKey: 'shapeLine', isLine: true, hasFill: false },
  { id: 'arrow', labelKey: 'shapeArrow', isLine: true, hasFill: false },
  { id: 'curvedArrow', labelKey: 'shapeCurvedArrow', isLine: true, hasFill: false },
  { id: 'doubleArrow', labelKey: 'shapeDoubleArrow', isLine: true, hasFill: false },
  { id: 'rect', labelKey: 'shapeRect', isLine: false, hasFill: true },
  { id: 'roundRect', labelKey: 'shapeRoundRect', isLine: false, hasFill: true },
  { id: 'ellipse', labelKey: 'shapeEllipse', isLine: false, hasFill: true },
  { id: 'triangle', labelKey: 'shapeTriangle', isLine: false, hasFill: true },
];

export const SHAPE_IDS = SHAPE_DEFS.map((d) => d.id);
export const LINE_SHAPES = new Set(['line', 'arrow', 'curvedArrow', 'doubleArrow']);
export const isLineShape = (shape) => LINE_SHAPES.has(shape);
export const isClosedShape = (shape) => !isLineShape(shape);

export const clampStrokeWidth = (v) => Math.max(1, Math.min(10, Math.round((Number(v) || 2) * 2) / 2));
export const clampOpacity = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0.1, Math.min(1, Math.round(n * 100) / 100));
};

export const MOBILE_SHAPE_SCALE = 1.45;

export function createDefaultShape(shapeType = 'rect', { mobile = false } = {}) {
  const shape = SHAPE_IDS.includes(shapeType) ? shapeType : 'rect';
  const base = {
    type: 'shape',
    shape,
    stroke: '#1d4ed8',
    strokeWidth: 2,
    fill: null,
    opacity: 1,
  };
  const out = (() => {
    if (shape === 'line') {
      return { bw: 156, bh: 28, inserted: { ...base, stroke: '#1e293b', p1: { x: 14, y: 14 }, p2: { x: 142, y: 14 } } };
    }
    if (shape === 'arrow' || shape === 'doubleArrow') {
      return { bw: 156, bh: 32, inserted: { ...base, p1: { x: 14, y: 16 }, p2: { x: 142, y: 16 } } };
    }
    if (shape === 'curvedArrow') {
      return {
        bw: 168,
        bh: 76,
        inserted: { ...base, p1: { x: 16, y: 58 }, cp: { x: 84, y: 6 }, p2: { x: 152, y: 58 } },
      };
    }
    if (shape === 'ellipse') return { bw: 112, bh: 112, inserted: base };
    if (shape === 'triangle') return { bw: 124, bh: 106, inserted: base };
    return { bw: 144, bh: 86, inserted: base };
  })();
  if (!mobile) return out;
  const k = MOBILE_SHAPE_SCALE;
  const scPt = (p) => (p ? { x: Math.round(p.x * k), y: Math.round(p.y * k) } : p);
  const ins = { ...out.inserted };
  if (ins.p1) ins.p1 = scPt(ins.p1);
  if (ins.p2) ins.p2 = scPt(ins.p2);
  if (ins.cp) ins.cp = scPt(ins.cp);
  return { bw: Math.round(out.bw * k), bh: Math.round(out.bh * k), inserted: ins };
}

export function quadMidpoint(p1, cp, p2) {
  return {
    x: 0.25 * p1.x + 0.5 * cp.x + 0.25 * p2.x,
    y: 0.25 * p1.y + 0.5 * cp.y + 0.25 * p2.y,
  };
}

export function cpFromMidpoint(p1, mid, p2) {
  return {
    x: 2 * mid.x - 0.5 * (p1.x + p2.x),
    y: 2 * mid.y - 0.5 * (p1.y + p2.y),
  };
}

// Exact degree elevation from Quadratic Bezier (p1, cp, p2) to Cubic Bezier (p1, cp1, cp2, p2)
export function quadToCubic(p1, cp, p2) {
  return {
    cp1: { x: p1.x + (2 / 3) * (cp.x - p1.x), y: p1.y + (2 / 3) * (cp.y - p1.y) },
    cp2: { x: p2.x + (2 / 3) * (cp.x - p2.x), y: p2.y + (2 / 3) * (cp.y - p2.y) },
  };
}

// Tangent angle at the end of a curved arrow: atan2(y2 - cy, x2 - cx)
export function curvedArrowTangentAngle(p1, cp, p2) {
  const dx = p2.x - cp.x, dy = p2.y - cp.y;
  if (Math.hypot(dx, dy) > 1e-3) return Math.atan2(dy, dx);
  return Math.atan2(p2.y - p1.y, p2.x - p1.x);
}

export function arrowHeadLen(strokeWidth = 2) {
  return Math.max(10, Math.min(20, 7 + clampStrokeWidth(strokeWidth) * 2.2));
}

export function arrowHeadPoints(tip, angle, strokeWidth = 2) {
  const len = arrowHeadLen(strokeWidth);
  const spread = Math.PI / 6.5;
  return [
    { x: tip.x, y: tip.y },
    { x: tip.x - len * Math.cos(angle - spread), y: tip.y - len * Math.sin(angle - spread) },
    { x: tip.x - len * Math.cos(angle + spread), y: tip.y - len * Math.sin(angle + spread) },
  ];
}

// Evaluate Quadratic Bezier at parameter t in [0, 1]
export function evalQuad(p1, cp, p2, t) {
  const mt = 1 - t;
  return {
    x: mt * mt * p1.x + 2 * mt * t * cp.x + t * t * p2.x,
    y: mt * mt * p1.y + 2 * mt * t * cp.y + t * t * p2.y,
  };
}

// De Casteljau subdivision of Quadratic Bezier [0, tEnd] so shaft stops cleanly at arrowhead base
export function subdivideQuad(p1, cp, p2, tEnd) {
  const t = Math.max(0.05, Math.min(1, tEnd));
  const q1 = { x: p1.x + t * (cp.x - p1.x), y: p1.y + t * (cp.y - p1.y) };
  const q2 = { x: cp.x + t * (p2.x - cp.x), y: cp.y + t * (p2.y - cp.y) };
  const end = { x: q1.x + t * (q2.x - q1.x), y: q1.y + t * (q2.y - q1.y) };
  return { p1, cp: q1, p2: end };
}

// Compute shortened curved-arrow shaft that meets the filled arrowhead base without overlap
export function curvedArrowShaft(p1, cp, p2, strokeWidth = 2) {
  const trimDist = arrowHeadLen(strokeWidth) * 0.72;
  const approxLen = Math.hypot(cp.x - p1.x, cp.y - p1.y) + Math.hypot(p2.x - cp.x, p2.y - cp.y);
  if (approxLen <= trimDist * 1.4) return { p1, cp, p2 };
  let lo = 0.05, hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    const pt = evalQuad(p1, cp, p2, mid);
    if (Math.hypot(p2.x - pt.x, p2.y - pt.y) > trimDist) lo = mid;
    else hi = mid;
  }
  return subdivideQuad(p1, cp, p2, lo);
}

// Shorten a straight segment from start and/or end by trimDist so arrowheads stay crisp
export function trimSegment(p1, p2, trimStart = 0, trimEnd = 0) {
  const dx = p2.x - p1.x, dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return { p1, p2 };
  const ux = dx / len, uy = dy / len;
  const maxTrim = Math.max(0, len * 0.45);
  const ts = Math.min(trimStart, maxTrim);
  const te = Math.min(trimEnd, maxTrim);
  return {
    p1: { x: p1.x + ux * ts, y: p1.y + uy * ts },
    p2: { x: p2.x - ux * te, y: p2.y - uy * te },
  };
}

export function roundRectRadius(w, h) {
  return Math.max(0, Math.min(14, Math.min(w, h) * 0.22));
}

// Re-fit a line/arrow/curvedArrow block's (x, y, bw, bh) around page-space points (s becomes 1)
export function fitLineShapeBlock(block, p1Page, p2Page, cpPage = null, bendsPage = null) {
  const ins = block.inserted;
  const sw = clampStrokeWidth(ins.strokeWidth);
  const pad = Math.max(14, Math.ceil(arrowHeadLen(sw) + sw));
  const xs = [p1Page.x, p2Page.x];
  const ys = [p1Page.y, p2Page.y];
  const multi = !!(bendsPage && bendsPage.length >= 2 && ins.shape === 'curvedArrow');
  if (multi) {
    for (const q of multiBendBoundsPoints(p1Page, bendsPage, p2Page)) { xs.push(q.x); ys.push(q.y); }
  } else if (cpPage && ins.shape === 'curvedArrow') {
    const mid = quadMidpoint(p1Page, cpPage, p2Page);
    xs.push(mid.x); ys.push(mid.y);
    const denomX = p1Page.x - 2 * cpPage.x + p2Page.x;
    if (Math.abs(denomX) > 1e-4) {
      const tx = (p1Page.x - cpPage.x) / denomX;
      if (tx > 0 && tx < 1) xs.push(evalQuad(p1Page, cpPage, p2Page, tx).x);
    }
    const denomY = p1Page.y - 2 * cpPage.y + p2Page.y;
    if (Math.abs(denomY) > 1e-4) {
      const ty = (p1Page.y - cpPage.y) / denomY;
      if (ty > 0 && ty < 1) ys.push(evalQuad(p1Page, cpPage, p2Page, ty).y);
    }
  }
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const maxX = Math.max(...xs) + pad;
  const maxY = Math.max(...ys) + pad;
  block.x = minX;
  block.y = minY;
  block.bw = Math.max(24, maxX - minX);
  block.bh = Math.max(24, maxY - minY);
  block.s = 1;
  ins.p1 = { x: p1Page.x - minX, y: p1Page.y - minY };
  ins.p2 = { x: p2Page.x - minX, y: p2Page.y - minY };
  if (multi) {
    ins.bends = bendsPage.map((q) => ({ x: q.x - minX, y: q.y - minY }));
  } else if (cpPage && ins.shape === 'curvedArrow') {
    ins.cp = { x: cpPage.x - minX, y: cpPage.y - minY };
  }
}

export function shapePointsInPage(block) {
  const s = block.s || 1;
  const ins = block.inserted || {};
  const toP = (p) => ({ x: block.x + p.x * s, y: block.y + p.y * s });
  const p1 = toP(ins.p1 || { x: 14, y: block.bh * 0.5 });
  const p2 = toP(ins.p2 || { x: Math.max(14, block.bw - 14), y: block.bh * 0.5 });
  const cp = ins.shape === 'curvedArrow'
    ? toP(ins.cp || { x: block.bw * 0.5, y: 8 })
    : null;
  const bends = ins.shape === 'curvedArrow' && Array.isArray(ins.bends) && ins.bends.length >= 2
    ? ins.bends.map(toP)
    : null;
  return bends ? { p1, p2, cp, bends } : { p1, p2, cp };
}

// Compact 24x24 preview SVG string for the 2x4 Shape picker popover
export function shapePreviewIcon(shape) {
  const sw = 1.9;
  const common = 'viewBox="0 0 28 20" width="28" height="20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  switch (shape) {
    case 'line':
      return `<svg ${common} stroke-width="${sw}"><line x1="4" y1="16" x2="24" y2="4"/></svg>`;
    case 'arrow':
      return `<svg ${common} stroke-width="${sw}"><line x1="4" y1="10" x2="22" y2="10"/><polygon points="25,10 18.5,6.2 18.5,13.8" fill="currentColor" stroke="none"/></svg>`;
    case 'curvedArrow':
      return `<svg ${common} stroke-width="${sw}"><path d="M4 15 Q 14 2 22 12"/><polygon points="24.5,14.8 18.2,13.6 22.8,8.8" fill="currentColor" stroke="none"/></svg>`;
    case 'doubleArrow':
      return `<svg ${common} stroke-width="${sw}"><line x1="7" y1="10" x2="21" y2="10"/><polygon points="3,10 9.2,6.4 9.2,13.6" fill="currentColor" stroke="none"/><polygon points="25,10 18.8,6.4 18.8,13.6" fill="currentColor" stroke="none"/></svg>`;
    case 'rect':
      return `<svg ${common} stroke-width="${sw}"><rect x="4" y="3.5" width="20" height="13"/></svg>`;
    case 'roundRect':
      return `<svg ${common} stroke-width="${sw}"><rect x="4" y="3.5" width="20" height="13" rx="3.5"/></svg>`;
    case 'ellipse':
      return `<svg ${common} stroke-width="${sw}"><ellipse cx="14" cy="10" rx="10" ry="6.8"/></svg>`;
    case 'triangle':
      return `<svg ${common} stroke-width="${sw}"><polygon points="14,3 24,16.5 4,16.5"/></svg>`;
    default:
      return `<svg ${common} stroke-width="${sw}"><rect x="4" y="3.5" width="20" height="13"/></svg>`;
  }
}

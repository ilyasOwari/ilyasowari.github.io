// Parametric elastic vector box & callout templates (speech bubbles, starburst, thought cloud, pill).
// Body grows/shrinks with text while tail / spike proportions remain crisp and undistorted.

export const BOX_SHAPES = [
  'sharp',
  'round',
  'pill',
  'bubble-bl',
  'bubble-br',
  'bubble-tl',
  'bubble-tr',
  'burst',
  'thought',
];

const CUSTOM_SET = new Set(['bubble-bl', 'bubble-br', 'bubble-tl', 'bubble-tr', 'burst', 'thought']);
export const isCustomSvgShape = (shape, box = null) => CUSTOM_SET.has(shape) || (shape === 'custom' && Array.isArray(box?.customPaths) && box.customPaths.length > 0);

export function scaleNormalizedCmds(normCmds, g) {
  const { x = 0, y = 0, w = 20, h = 14 } = g || {};
  return (normCmds || []).map((c) => {
    if (c.op === 'Z') return { op: 'Z', pts: [] };
    const pts = [];
    for (let i = 0; i < c.pts.length; i += 2) {
      pts.push(x + c.pts[i] * w, y + c.pts[i + 1] * h);
    }
    return { op: c.op, pts };
  });
}

const K = 0.5523;
const M = (x, y) => ({ op: 'M', pts: [x, y] });
const L = (x, y) => ({ op: 'L', pts: [x, y] });
const C = (x1, y1, x2, y2, x, y) => ({ op: 'C', pts: [x1, y1, x2, y2, x, y] });
const Z = () => ({ op: 'Z', pts: [] });

function circleCmds(cx, cy, r) {
  const k = r * K;
  return [
    M(cx + r, cy),
    C(cx + r, cy + k, cx + k, cy + r, cx, cy + r),
    C(cx - k, cy + r, cx - r, cy + k, cx - r, cy),
    C(cx - r, cy - k, cx - k, cy - r, cx, cy - r),
    C(cx + k, cy - r, cx + r, cy - k, cx + r, cy),
    Z(),
  ];
}

function roundedRectCmds(x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r || 0, w / 2, h / 2));
  if (rr < 0.05) return [M(x, y), L(x + w, y), L(x + w, y + h), L(x, y + h), Z()];
  const k = rr * K;
  return [
    M(x + rr, y),
    L(x + w - rr, y),
    C(x + w - rr + k, y, x + w, y + rr - k, x + w, y + rr),
    L(x + w, y + h - rr),
    C(x + w, y + h - rr + k, x + w - rr + k, y + h, x + w - rr, y + h),
    L(x + rr, y + h),
    C(x + rr - k, y + h, x, y + h - rr + k, x, y + h - rr),
    L(x, y + rr),
    C(x, y + rr - k, x + rr - k, y, x + rr, y),
    Z(),
  ];
}

function bubbleCmds(x, y, w, h, shape) {
  const rad = Math.max(2, Math.min(12, Math.min(w, h) * 0.28));
  const k = rad * K;
  const th = Math.max(6, Math.min(14, Math.min(w, h) * 0.34));
  const tw = Math.max(7, Math.min(16, (w - 2 * rad) * 0.32));
  const topTail = shape.startsWith('bubble-t');
  const rightTail = shape.endsWith('r');
  const usable = Math.max(4, w - 2 * rad - tw);
  const bx0 = rightTail ? x + w - rad - Math.min(usable, Math.max(8, w * 0.16)) - tw : x + rad + Math.min(usable, Math.max(8, w * 0.16));
  const bx1 = bx0 + tw;
  const tipX = rightTail ? bx1 + th * 0.35 : bx0 - th * 0.35;

  const cmds = [M(x + rad, y)];
  if (topTail) {
    cmds.push(L(bx0, y), L(tipX, y - th), L(bx1, y));
  }
  cmds.push(
    L(x + w - rad, y),
    C(x + w - rad + k, y, x + w, y + rad - k, x + w, y + rad),
    L(x + w, y + h - rad),
    C(x + w, y + h - rad + k, x + w - rad + k, y + h, x + w - rad, y + h),
  );
  if (!topTail) {
    cmds.push(L(bx1, y + h), L(tipX, y + h + th), L(bx0, y + h));
  }
  cmds.push(
    L(x + rad, y + h),
    C(x + rad - k, y + h, x, y + h - rad + k, x, y + h - rad),
    L(x, y + rad),
    C(x, y + rad - k, x + rad - k, y, x + rad, y),
    Z(),
  );
  const tailPad = th + 3;
  const sidePad = Math.max(2, Math.ceil(th * 0.4));
  return {
    cmds,
    extras: [],
    viewPad: { l: rightTail ? 2 : sidePad, t: topTail ? tailPad : 2, r: rightTail ? sidePad : 2, b: topTail ? 2 : tailPad },
  };
}

function burstCmds(x, y, w, h) {
  const spikes = 14;
  const cx = x + w * 0.5, cy = y + h * 0.5;
  const rxIn = Math.max(4, w * 0.52), ryIn = Math.max(4, h * 0.54);
  const pad = Math.max(6, Math.min(14, Math.min(w, h) * 0.24));
  const rxOut = rxIn + pad, ryOut = ryIn + pad;
  const cmds = [];
  for (let i = 0; i < spikes * 2; i++) {
    const ang = (i * Math.PI) / spikes - Math.PI / 2;
    const isPeak = i % 2 === 0;
    const rx = isPeak ? rxOut : rxIn;
    const ry = isPeak ? ryOut : ryIn;
    const px = cx + Math.cos(ang) * rx;
    const py = cy + Math.sin(ang) * ry;
    cmds.push(i === 0 ? M(px, py) : L(px, py));
  }
  cmds.push(Z());
  return { cmds, extras: [], viewPad: { l: pad + 3, t: pad + 3, r: pad + 3, b: pad + 3 } };
}

function thoughtCmds(x, y, w, h) {
  const puffs = 12;
  const cx = x + w * 0.5, cy = y + h * 0.5;
  const rx = Math.max(6, w * 0.54), ry = Math.max(5, h * 0.56);
  const lift = Math.max(4, Math.min(10, Math.min(w, h) * 0.2));
  const pts = Array.from({ length: puffs }, (_, i) => {
    const a = (i * 2 * Math.PI) / puffs - Math.PI / 2;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  });
  const cmds = [M(pts[0][0], pts[0][1])];
  for (let i = 0; i < puffs; i++) {
    const p0 = pts[i], p1 = pts[(i + 1) % puffs];
    const mx = (p0[0] + p1[0]) * 0.5, my = (p0[1] + p1[1]) * 0.5;
    const nx = mx - cx, ny = my - cy;
    const len = Math.max(1, Math.hypot(nx, ny));
    const ax = mx + (nx / len) * lift, ay = my + (ny / len) * lift;
    cmds.push(C(p0[0] + (ax - mx) * 0.9, p0[1] + (ay - my) * 0.9, p1[0] + (ax - mx) * 0.9, p1[1] + (ay - my) * 0.9, p1[0], p1[1]));
  }
  cmds.push(Z());
  const r1 = Math.max(2, Math.min(4.5, Math.min(w, h) * 0.09));
  const r2 = Math.max(1.3, r1 * 0.62);
  const tailX = x + Math.min(w * 0.24, 20);
  const extras = [
    circleCmds(tailX, y + h + lift * 0.9 + r1, r1),
    circleCmds(tailX - r1 * 1.4, y + h + lift * 0.9 + r1 * 2.8, r2),
  ];
  return { cmds, extras, viewPad: { l: lift + 4, t: lift + 4, r: lift + 4, b: lift + r1 * 3.6 + 3 } };
}

/** Build geometric draw commands for any box shape (`sharp`, `round`, `pill`, `oval`, `bubble-*`, `burst`, `thought`). */
export function buildBoxShapeCommands(g, shape = 'round') {
  const { x = 0, y = 0, w = 20, h = 14, r = 0 } = g || {};
  if (shape === 'bubble-bl' || shape === 'bubble-br' || shape === 'bubble-tl' || shape === 'bubble-tr') {
    return bubbleCmds(x, y, w, h, shape);
  }
  if (shape === 'burst') return burstCmds(x, y, w, h);
  if (shape === 'thought') return thoughtCmds(x, y, w, h);
  if (shape === 'oval') {
    const rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry, kx = rx * K, ky = ry * K;
    return {
      cmds: [
        M(cx + rx, cy),
        C(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
        C(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
        C(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
        C(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
        Z(),
      ],
      extras: [],
      viewPad: { l: 2, t: 2, r: 2, b: 2 },
    };
  }
  const rad = shape === 'pill' ? Math.min(w, h) / 2 : (shape === 'sharp' ? 0 : (r || Math.min(w, h) * 0.18));
  return { cmds: roundedRectCmds(x, y, w, h, rad), extras: [], viewPad: { l: 2, t: 2, r: 2, b: 2 } };
}

const f2 = (n) => String(Math.round(n * 100) / 100);
export const shapeToSvgPath = (cmds) => (cmds || []).map((c) => {
  if (c.op === 'Z') return 'Z';
  const coords = c.pts.map(f2).join(' ');
  return `${c.op} ${coords}`;
}).join(' ');

export const shapeToPdfOps = (cmds, fmt = f2) => (cmds || []).map((c) => {
  if (c.op === 'Z') return 'h';
  const op = c.op === 'M' ? 'm' : c.op === 'L' ? 'l' : 'c';
  return `${c.pts.map(fmt).join(' ')} ${op}`;
}).join(' ');

/**
 * Computes the normalized writable inner body `[x0, y0, x1, y1]` inside `[0..1, 0..1]`
 * of a `custom` speech bubble, stripping top/bottom/side tail protrusions.
 */
export function computeShapeBodyFrac(box) {
  const full = { x0: 0, y0: 0, x1: 1, y1: 1 };
  if (!box) return full;
  if (box.shape === 'burst') return { x0: 0.14, y0: 0.16, x1: 0.86, y1: 0.84 };
  if (box.shape === 'thought') return { x0: 0.10, y0: 0.12, x1: 0.90, y1: 0.82 };
  if (box.shape === 'oval') return { x0: 0.10, y0: 0.12, x1: 0.90, y1: 0.88 };
  if (box.shape !== 'custom' || !Array.isArray(box.customPaths) || !box.customPaths.length) return full;
  if (box.bodyFrac && Number.isFinite(box.bodyFrac.x0) && Number.isFinite(box.bodyFrac.y0)) return box.bodyFrac;

  const pathSpanArea = (cp) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of cp.cmds || []) {
      const p = c.pts || [];
      for (let i = 0; i + 1 < p.length; i += 2) {
        if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i];
        if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 1] > y1) y1 = p[i + 1];
      }
    }
    return x1 > x0 && y1 > y0 ? (x1 - x0) * (y1 - y0) : 0;
  };
  const bodyPaths = box.customPaths.filter((cp) => pathSpanArea(cp) >= 0.08);
  const srcPaths = bodyPaths.length ? bodyPaths : box.customPaths;
  const accentCount = box.customPaths.length - bodyPaths.length;
  const maxCmds = Math.max(0, ...srcPaths.map((cp) => (cp.cmds || []).length));

  const segs = [];
  for (const cp of srcPaths) {
    let cx = 0, cy = 0, sx = 0, sy = 0;
    for (const c of cp.cmds || []) {
      const p = c.pts || [];
      if (c.op === 'M' && p.length >= 2) {
        cx = sx = p[0]; cy = sy = p[1];
      } else if (c.op === 'L' && p.length >= 2) {
        segs.push([cx, cy, p[0], p[1]]);
        cx = p[0]; cy = p[1];
      } else if (c.op === 'C' && p.length >= 6) {
        let px = cx, py = cy;
        for (let k = 1; k <= 5; k++) {
          const t = k / 5, u = 1 - t;
          const nx = u * u * u * cx + 3 * u * u * t * p[0] + 3 * u * t * t * p[2] + t * t * t * p[4];
          const ny = u * u * u * cy + 3 * u * u * t * p[1] + 3 * u * t * t * p[3] + t * t * t * p[5];
          segs.push([px, py, nx, ny]);
          px = nx; py = ny;
        }
        cx = p[4]; cy = p[5];
      } else if (c.op === 'Z') {
        segs.push([cx, cy, sx, sy]);
        cx = sx; cy = sy;
      }
    }
  }
  if (!segs.length) return full;
  const N = 32;
  const spanW = new Float64Array(N);
  for (let s = 0; s < N; s++) {
    const ya = s / N, yb = (s + 1) / N;
    let lo = Infinity, hi = -Infinity;
    for (const [x0, y0, x1, y1] of segs) {
      if (Math.max(y0, y1) < ya || Math.min(y0, y1) > yb) continue;
      lo = Math.min(lo, x0, x1);
      hi = Math.max(hi, x0, x1);
    }
    spanW[s] = hi > lo ? hi - lo : 0;
  }
  const maxW = Math.max(...spanW);
  let bestS0 = 0, bestS1 = N - 1, curS0 = -1, bestLen = 0;
  for (let s = 0; s <= N; s++) {
    const ok = s < N && spanW[s] >= maxW * 0.62;
    if (ok && curS0 < 0) curS0 = s;
    else if (!ok && curS0 >= 0) {
      if (s - curS0 > bestLen) { bestLen = s - curS0; bestS0 = curS0; bestS1 = s - 1; }
      curS0 = -1;
    }
  }
  let y0 = bestLen >= 8 ? bestS0 / N : 0;
  let y1 = bestLen >= 8 ? (bestS1 + 1) / N : 1;

  const spanH = new Float64Array(N);
  for (let c = 0; c < N; c++) {
    const xa = c / N, xb = (c + 1) / N;
    let lo = Infinity, hi = -Infinity;
    for (const [px0, py0, px1, py1] of segs) {
      if (Math.max(py0, py1) < y0 || Math.min(py0, py1) > y1) continue;
      if (Math.max(px0, px1) < xa || Math.min(px0, px1) > xb) continue;
      lo = Math.min(lo, py0, py1);
      hi = Math.max(hi, py0, py1);
    }
    spanH[c] = hi > lo ? hi - lo : 0;
  }
  const maxH = Math.max(...spanH);
  let bestC0 = 0, bestC1 = N - 1, curC0 = -1, bestCLen = 0;
  for (let c = 0; c <= N; c++) {
    const ok = c < N && spanH[c] >= maxH * 0.58;
    if (ok && curC0 < 0) curC0 = c;
    else if (!ok && curC0 >= 0) {
      if (c - curC0 > bestCLen) { bestCLen = c - curC0; bestC0 = curC0; bestC1 = c - 1; }
      curC0 = -1;
    }
  }
  let x0 = bestCLen >= 8 ? bestC0 / N : 0;
  let x1 = bestCLen >= 8 ? (bestC1 + 1) / N : 1;

  const midS0 = Math.max(0, Math.floor((y0 + (y1 - y0) * 0.15) * N));
  const midS1 = Math.min(N - 1, Math.floor((y1 - (y1 - y0) * 0.15) * N));
  let minMidSpanW = maxW;
  for (let s = midS0; s <= midS1; s++) {
    if (spanW[s] > 0 && spanW[s] < minMidSpanW) minMidSpanW = spanW[s];
  }
  const isIrregularSpiky = maxCmds >= 14 || accentCount >= 1 || (maxW > 0 && minMidSpanW < maxW * 0.86);
  if (isIrregularSpiky) {
    const bw = x1 - x0;
    const bh = y1 - y0;
    x0 += bw * 0.12;
    x1 -= bw * 0.12;
    y0 += bh * 0.08;
    y1 -= bh * 0.08;
  } else if (maxCmds >= 8) {
    const bw = x1 - x0;
    x0 = Math.max(x0, (x0 + x1) * 0.5 - bw * 0.45);
    x1 = Math.min(x1, (x0 + x1) * 0.5 + bw * 0.45);
  }
  if (x1 - x0 < 0.36 || y1 - y0 < 0.34) return full;
  return {
    x0: Math.round(x0 * 1000) / 1000,
    y0: Math.round(y0 * 1000) / 1000,
    x1: Math.round(x1 * 1000) / 1000,
    y1: Math.round(y1 * 1000) / 1000,
  };
}

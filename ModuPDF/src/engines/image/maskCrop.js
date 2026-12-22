// Masked cutout engine for Classic, Freehand Lasso, and Shape-Based Crop
// (with opacity, border stroke, outer glow, and "Kes ve Ayır" split-out),
// plus permanent PNG alpha-baking for "Alanı Sil" on Story/image blocks.
import { putImage, imgSrc } from '../../core/imageStore.js';
import { newId, blockRect, findBlock } from '../../model/blockOps.js';
import { isForeign, partDestRect } from '../../model/blockState.js';
import { coverBands } from '../export/coverOps.js';
import { clearStoryFootprints } from '../../model/deletedFootprints.js';
import { paintInsertedText } from '../../ui/workspace/insertedPaint.js';
import { drawSvgTextLayers } from '../../ui/workspace/insertedSvg.js';
import { extractScanRegion, isFlatScanPage } from './scanRegionOps.js';
import { splitInsertedTextBlock } from '../../core/splitInsertedText.js';
import { toast } from '../../ui/common/toast.js';
import { t } from '../../i18n/i18n.js';

export const CROP_SHAPES = [
  'circle', 'roundRect', 'hexagon', 'star', 'cloud', 'heart', 'badge', 'speech',
];

const f2 = (n) => Math.round(n * 100) / 100;

function rdpSimplify(pts, eps) {
  if (pts.length <= 3) return pts;
  const a = pts[0], b = pts[pts.length - 1];
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  let maxD = -1, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const d = len > 1e-6 ? Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len : Math.hypot(p.x - a.x, p.y - a.y);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps) {
    const left = rdpSimplify(pts.slice(0, idx + 1), eps);
    const right = rdpSimplify(pts.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [a, b];
}

// Photoshop-faithful freehand lasso cleanup: preserves exact curves and sharp
// corners (no Chaikin circle-rounding), removes micro-jitter, auto-closes to start.
export function smoothLassoPoints(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return pts || [];
  const dedup = [];
  for (const p of pts) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 1.5) dedup.push({ x: p.x, y: p.y });
  }
  if (dedup.length < 3) return pts;
  const simp = rdpSimplify(dedup, 0.85);
  return simp.length >= 3 ? simp : dedup;
}

export function polygonArea(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) * 0.5;
}

function strokeMetrics(pts) {
  if (!Array.isArray(pts) || pts.length < 2) return { endDist: 0, pathLen: 0, dx: 0, dy: 0 };
  let pathLen = 0;
  for (let i = 1; i < pts.length; i++) pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  const first = pts[0], last = pts[pts.length - 1];
  const dx = Math.abs(last.x - first.x), dy = Math.abs(last.y - first.y);
  return { endDist: Math.hypot(dx, dy), pathLen, dx, dy };
}

export function isOpenCutStroke(pts, R) {
  if (!Array.isArray(pts) || pts.length < 2 || !R || !(R.w > 4) || !(R.h > 4)) return false;
  const { endDist, pathLen } = strokeMetrics(pts);
  const minSpan = Math.max(16, Math.min(R.w, R.h) * 0.25);
  return endDist >= minSpan && pathLen > 0 && endDist >= pathLen * 0.42;
}

// Universal freeform-split resolver: an open dividing stroke drawn across a block
// (even if slightly short of the edges or slightly curved) splits the block cleanly
// into Left/Right or Top/Bottom halves; a closed loop splits inside vs outside.
export function resolveFreeSplitStroke(rawPts, R) {
  if (!Array.isArray(rawPts) || rawPts.length < 2 || !R || !(R.w > 4) || !(R.h > 4)) return null;
  const dedup = [];
  for (const p of rawPts) {
    const clamped = { x: Math.max(R.x, Math.min(R.x + R.w, p.x)), y: Math.max(R.y, Math.min(R.y + R.h, p.y)) };
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(clamped.x - prev.x, clamped.y - prev.y) >= 1.5) dedup.push(clamped);
  }
  const stroke = dedup.length >= 4 ? rdpSimplify(dedup, 0.85) : dedup;
  if (stroke.length >= 2 && isOpenCutStroke(stroke, R)) {
    const first = stroke[0], last = stroke[stroke.length - 1];
    const verticalCut = Math.abs(last.y - first.y) >= Math.abs(last.x - first.x);
    const totalArea = R.w * R.h;
    const minHalf = Math.max(24, totalArea * 0.04);
    if (verticalCut) {
      const cut = first.y <= last.y ? stroke.slice() : stroke.slice().reverse();
      if (cut[0].y > R.y + 0.5) cut.unshift({ x: cut[0].x, y: R.y });
      if (cut[cut.length - 1].y < R.y + R.h - 0.5) cut.push({ x: cut[cut.length - 1].x, y: R.y + R.h });
      const poly = [...cut, { x: R.x, y: R.y + R.h }, { x: R.x, y: R.y }];
      const a = polygonArea(poly);
      if (a >= minHalf && (totalArea - a) >= minHalf) return { kind: 'openCut', axis: 'v', cut, poly };
    } else {
      const cut = first.x <= last.x ? stroke.slice() : stroke.slice().reverse();
      if (cut[0].x > R.x + 0.5) cut.unshift({ x: R.x, y: cut[0].y });
      if (cut[cut.length - 1].x < R.x + R.w - 0.5) cut.push({ x: R.x + R.w, y: cut[cut.length - 1].y });
      const poly = [...cut, { x: R.x + R.w, y: R.y }, { x: R.x, y: R.y }];
      const a = polygonArea(poly);
      if (a >= minHalf && (totalArea - a) >= minHalf) return { kind: 'openCut', axis: 'h', cut, poly };
    }
  }
  const sm = smoothLassoPoints(rawPts);
  if (sm.length >= 3 && polygonArea(sm) >= 24) return { kind: 'loop', poly: sm };
  return null;
}

export function lassoToSvgPath(pts) {
  if (!Array.isArray(pts) || pts.length < 2) return '';
  return `M ${f2(pts[0].x)} ${f2(pts[0].y)} ` + pts.slice(1).map((p) => `L ${f2(p.x)} ${f2(p.y)}`).join(' ') + ' Z';
}

function shapeCmds(shape, r) {
  const { x = 0, y = 0, w = 20, h = 20 } = r || {};
  const cx = x + w * 0.5, cy = y + h * 0.5, K = 0.5523;
  const M = (px, py) => ['M', px, py], L = (px, py) => ['L', px, py];
  const C = (x1, y1, x2, y2, px, py) => ['C', x1, y1, x2, y2, px, py], Z = () => ['Z'];

  if (shape === 'circle' || shape === 'ellipse') {
    const rx = w * 0.5;
    const ry = h * 0.5;
    const kx = rx * K, ky = ry * K;
    return [
      M(cx + rx, cy),
      C(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
      C(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
      C(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
      C(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
      Z(),
    ];
  }
  if (shape === 'roundRect') {
    const rr = Math.min(w, h) * 0.2, k = rr * K;
    return [
      M(x + rr, y), L(x + w - rr, y), C(x + w - rr + k, y, x + w, y + rr - k, x + w, y + rr),
      L(x + w, y + h - rr), C(x + w, y + h - rr + k, x + w - rr + k, y + h, x + w - rr, y + h),
      L(x + rr, y + h), C(x + rr - k, y + h, x, y + h - rr + k, x, y + h - rr),
      L(x, y + rr), C(x, y + rr - k, x + rr - k, y, x + rr, y), Z(),
    ];
  }
  if (shape === 'hexagon') {
    const rx = w * 0.5, ry = h * 0.5;
    const pts = Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
    });
    return [M(pts[0][0], pts[0][1]), ...pts.slice(1).map(([px, py]) => L(px, py)), Z()];
  }
  if (shape === 'star') {
    const rxOut = w * 0.5, ryOut = h * 0.5, rxIn = rxOut * 0.42, ryIn = ryOut * 0.42;
    const cmds = [];
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rx = i % 2 === 0 ? rxOut : rxIn, ry = i % 2 === 0 ? ryOut : ryIn;
      const px = cx + Math.cos(a) * rx, py = cy + Math.sin(a) * ry;
      cmds.push(i === 0 ? M(px, py) : L(px, py));
    }
    cmds.push(Z());
    return cmds;
  }
  if (shape === 'cloud') {
    const n = 10, rx = w * 0.38, ry = h * 0.36;
    const pts = Array.from({ length: n }, (_, i) => {
      const a = (i * 2 * Math.PI) / n - Math.PI / 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
    });
    const cmds = [M(pts[0][0], pts[0][1])];
    for (let i = 0; i < n; i++) {
      const p0 = pts[i], p1 = pts[(i + 1) % n];
      const mx = (p0[0] + p1[0]) * 0.5, my = (p0[1] + p1[1]) * 0.5;
      const dx = mx - cx, dy = my - cy, len = Math.max(1, Math.hypot(dx, dy));
      const lift = Math.min(w, h) * 0.14;
      const ax = mx + (dx / len) * lift, ay = my + (dy / len) * lift;
      cmds.push(C(p0[0] + (ax - mx) * 0.95, p0[1] + (ay - my) * 0.95, p1[0] + (ax - mx) * 0.95, p1[1] + (ay - my) * 0.95, p1[0], p1[1]));
    }
    cmds.push(Z());
    return cmds;
  }
  if (shape === 'heart') {
    return [
      M(cx, y + h * 0.94),
      C(x + w * 0.12, y + h * 0.68, x, y + h * 0.44, x, y + h * 0.28),
      C(x, y + h * 0.08, x + w * 0.18, y, x + w * 0.32, y),
      C(x + w * 0.43, y, cx, y + h * 0.10, cx, y + h * 0.22),
      C(cx, y + h * 0.10, x + w * 0.57, y, x + w * 0.68, y),
      C(x + w * 0.82, y, x + w, y + h * 0.08, x + w, y + h * 0.28),
      C(x + w, y + h * 0.44, x + w * 0.88, y + h * 0.68, cx, y + h * 0.94),
      Z(),
    ];
  }
  if (shape === 'speech') {
    const bh = h * 0.8;
    const rr = Math.min(w * 0.22, bh * 0.34), k = rr * K;
    const tailL = x + Math.max(rr + 1, w * 0.22);
    const tailR = Math.min(x + w - rr - 1, Math.max(tailL + w * 0.14, x + w * 0.42));
    const tailTipX = x + Math.max(2, w * 0.14);
    return [
      M(x + rr, y),
      L(x + w - rr, y),
      C(x + w - rr + k, y, x + w, y + rr - k, x + w, y + rr),
      L(x + w, y + bh - rr),
      C(x + w, y + bh - rr + k, x + w - rr + k, y + bh, x + w - rr, y + bh),
      L(tailR, y + bh),
      L(tailTipX, y + h),
      L(tailL, y + bh),
      L(x + rr, y + bh),
      C(x + rr - k, y + bh, x, y + bh - rr + k, x, y + bh - rr),
      L(x, y + rr),
      C(x, y + rr - k, x + rr - k, y, x + rr, y),
      Z(),
    ];
  }
  // 'badge' (scalloped seal)
  const lobes = 16, rx = w * 0.45, ry = h * 0.45;
  const cmds = [];
  for (let i = 0; i < lobes * 2; i++) {
    const a = (i * Math.PI) / lobes - Math.PI / 2;
    const mul = i % 2 === 0 ? 1.09 : 0.92;
    const px = cx + Math.cos(a) * rx * mul, py = cy + Math.sin(a) * ry * mul;
    cmds.push(i === 0 ? M(px, py) : L(px, py));
  }
  cmds.push(Z());
  return cmds;
}

export function cropShapeToSvgPath(shape, r) {
  if (shape === 'rect') {
    const { x, y, w, h } = r;
    return `M ${f2(x)} ${f2(y)} L ${f2(x + w)} ${f2(y)} L ${f2(x + w)} ${f2(y + h)} L ${f2(x)} ${f2(y + h)} Z`;
  }
  return shapeCmds(shape, r).map((c) => (c[0] === 'Z' ? 'Z' : `${c[0]} ${c.slice(1).map(f2).join(' ')}`)).join(' ');
}

function traceMaskPath(ctx, maskSpec, ox, oy, px) {
  ctx.beginPath();
  if (maskSpec.kind === 'lasso') {
    const pts = maskSpec.pts || [];
    if (!pts.length) return;
    ctx.moveTo((pts[0].x - ox) * px, (pts[0].y - oy) * px);
    for (let i = 1; i < pts.length; i++) ctx.lineTo((pts[i].x - ox) * px, (pts[i].y - oy) * px);
    ctx.closePath();
    return;
  }
  if (maskSpec.kind === 'rect') {
    const r = maskSpec.r;
    ctx.rect((r.x - ox) * px, (r.y - oy) * px, r.w * px, r.h * px);
    return;
  }
  for (const c of shapeCmds(maskSpec.shape, maskSpec.r)) {
    if (c[0] === 'M') ctx.moveTo((c[1] - ox) * px, (c[2] - oy) * px);
    else if (c[0] === 'L') ctx.lineTo((c[1] - ox) * px, (c[2] - oy) * px);
    else if (c[0] === 'C') ctx.bezierCurveTo((c[1] - ox) * px, (c[2] - oy) * px, (c[3] - ox) * px, (c[4] - oy) * px, (c[5] - ox) * px, (c[6] - oy) * px);
    else if (c[0] === 'Z') ctx.closePath();
  }
}

export function maskBounds(maskSpec) {
  if (maskSpec.kind === 'lasso') {
    const xs = maskSpec.pts.map((p) => p.x), ys = maskSpec.pts.map((p) => p.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
    return { x: x0, y: y0, w: Math.max(2, x1 - x0), h: Math.max(2, y1 - y0) };
  }
  if (maskSpec.kind === 'shape' && maskSpec.shape === 'circle') {
    const r = maskSpec.r, d = Math.min(r.w, r.h);
    return { x: r.x + (r.w - d) * 0.5, y: r.y + (r.h - d) * 0.5, w: Math.max(2, d), h: Math.max(2, d) };
  }
  return { ...maskSpec.r };
}

function loadImg(url) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = url;
  });
}

export async function bakeImageEraseUrl(url, wPt, hPt, erases) {
  if (!url || !Array.isArray(erases) || !erases.length || typeof document === 'undefined') return url;
  const im = await loadImg(url);
  const px = Math.max(1, Math.min(3, (im.naturalWidth || wPt) / Math.max(1, wPt)));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(wPt * px));
  c.height = Math.max(1, Math.round(hPt * px));
  const ctx = c.getContext('2d');
  ctx.drawImage(im, 0, 0, c.width, c.height);
  const lineSafe = [];
  for (const e of erases) {
    if (e.keepLines && !e.fill) { lineSafe.push(e); continue; } // fix136 story footprints
    if (e.fill) {
      for (const q of coverBands(e)) {
        ctx.fillStyle = `rgb(${q.c.join(',')})`;
        ctx.fillRect(q.x * px, q.y * px, q.w * px, q.h * px);
      }
    } else {
      ctx.clearRect(e.x * px, e.y * px, e.w * px, e.h * px);
    }
  }
  if (lineSafe.length) clearStoryFootprints(ctx, lineSafe, px);
  return c.toDataURL('image/png');
}

export async function captureBlockCanvas(app, view, page, b, px = 2.4) {
  const R = blockRect(b);
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(R.w * px));
  c.height = Math.max(2, Math.round(R.h * px));
  const ctx = c.getContext('2d');
  if (b.inserted && b.inserted.type === 'image') {
    const url = await bakeImageEraseUrl(imgSrc(b.inserted), b.bw, b.bh, b.erase || []);
    const im = await loadImg(url);
    ctx.drawImage(im, 0, 0, c.width, c.height);
    return { canvas: c, rect: R, px };
  }
  const rec = view && view.blockEls && view.blockEls.get(b.id);
  if (rec && rec.el) {
    const z = view.z || 1;
    const rootRect = rec.el.getBoundingClientRect();
    const hasDomLayout = rootRect && rootRect.width > 1 && rootRect.height > 1;
    // Draw any SVG box background first (speech bubbles, starbursts, etc.)
    for (const boxEl of rec.el.querySelectorAll('.box-deco svg')) {
      try {
        const br = boxEl.getBoundingClientRect();
        const lx = hasDomLayout ? (br.left - rootRect.left) / z : (parseFloat(boxEl.closest('.box-deco')?.style.left) || 0) / z;
        const ly = hasDomLayout ? (br.top - rootRect.top) / z : (parseFloat(boxEl.closest('.box-deco')?.style.top) || 0) / z;
        const lw = hasDomLayout ? br.width / z : R.w;
        const lh = hasDomLayout ? br.height / z : R.h;
        if (lw > 1 && lh > 1 && typeof XMLSerializer !== 'undefined') {
          const svgStr = new XMLSerializer().serializeToString(boxEl);
          const svgIm = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr));
          ctx.drawImage(svgIm, lx * px, ly * px, lw * px, lh * px);
        }
      } catch { /* ignore */ }
    }
    for (const child of rec.el.querySelectorAll('canvas, img')) {
      const cr = hasDomLayout ? child.getBoundingClientRect() : null;
      const lx = (hasDomLayout && cr && cr.width > 0) ? (cr.left - rootRect.left) / z : (parseFloat(child.style.left) || 0) / z;
      const ly = (hasDomLayout && cr && cr.width > 0) ? (cr.top - rootRect.top) / z : (parseFloat(child.style.top) || 0) / z;
      const lw = (hasDomLayout && cr && cr.width > 0) ? cr.width / z : (child.style.width === '100%' ? R.w : ((parseFloat(child.style.width) || R.w * z) / z));
      const lh = (hasDomLayout && cr && cr.height > 0) ? cr.height / z : (child.style.height === '100%' ? R.h : ((parseFloat(child.style.height) || R.h * z) / z));
      try { ctx.drawImage(child, lx * px, ly * px, lw * px, lh * px); } catch { /* ignore */ }
    }
    drawSvgTextLayers(app, ctx, rec.el, 0, 0, px);
    return { canvas: c, rect: R, px };
  }
  if (b.inserted && b.inserted.type === 'text') {
    const tmp = document.createElement('canvas');
    tmp.width = c.width; tmp.height = c.height;
    await paintInsertedText(app, b, tmp, px * (b.s || 1));
    ctx.drawImage(tmp, 0, 0);
    return { canvas: c, rect: R, px };
  }
  for (const part of b.parts || []) {
    if (part.kind === 'insimg' && part.img) {
      const d = partDestRect(b, part);
      const url = await bakeImageEraseUrl(imgSrc(part.img), part.dw, part.dh, part.erase || []);
      const im = await loadImg(url);
      ctx.drawImage(im, (d.x - R.x) * px, (d.y - R.y) * px, d.w * px, d.h * px);
    } else if (part.kind === 'instext' && part.inserted) {
      const d = partDestRect(b, part);
      const fakeB = { x: d.x, y: d.y, s: (b.s || 1) * (part.sc || 1), bw: part.dw, bh: part.dh, inserted: part.inserted };
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, Math.round(d.w * px));
      tmp.height = Math.max(1, Math.round(d.h * px));
      await paintInsertedText(app, fakeB, tmp, px * (b.s || 1) * (part.sc || 1));
      ctx.drawImage(tmp, (d.x - R.x) * px, (d.y - R.y) * px, d.w * px, d.h * px);
    }
  }
  return { canvas: c, rect: R, px };
}

export function renderMaskedCutout(srcCanvas, srcRect, maskSpec, style = {}, px = 2.4) {
  const { opacity = 1, borderWidth = 0, borderColor = '#ffffff', glowSize = 0, glowColor = '#3b82f6' } = style;
  const mb = maskBounds(maskSpec);
  const padPt = (borderWidth > 0 || glowSize > 0) ? Math.ceil(borderWidth + glowSize * 2.2 + 2) : 0;
  const outRect = { x: mb.x - padPt, y: mb.y - padPt, w: mb.w + 2 * padPt, h: mb.h + 2 * padPt };
  const cw = Math.max(2, Math.round(outRect.w * px)), ch = Math.max(2, Math.round(outRect.h * px));

  const masked = document.createElement('canvas');
  masked.width = cw; masked.height = ch;
  const mCtx = masked.getContext('2d');
  mCtx.save();
  traceMaskPath(mCtx, maskSpec, outRect.x, outRect.y, px);
  mCtx.clip();
  mCtx.globalAlpha = Math.max(0.1, Math.min(1, opacity));
  mCtx.drawImage(srcCanvas, (srcRect.x - outRect.x) * px, (srcRect.y - outRect.y) * px, srcRect.w * px, srcRect.h * px);
  mCtx.restore();

  const out = document.createElement('canvas');
  out.width = cw; out.height = ch;
  const oCtx = out.getContext('2d');
  if (glowSize > 0) {
    const glowC = document.createElement('canvas');
    glowC.width = cw; glowC.height = ch;
    const gCtx = glowC.getContext('2d');
    gCtx.save();
    gCtx.shadowColor = glowColor;
    gCtx.shadowBlur = glowSize * px;
    gCtx.fillStyle = glowColor;
    traceMaskPath(gCtx, maskSpec, outRect.x, outRect.y, px);
    gCtx.fill();
    gCtx.restore();
    gCtx.save();
    gCtx.globalCompositeOperation = 'destination-out';
    traceMaskPath(gCtx, maskSpec, outRect.x, outRect.y, px);
    gCtx.fill();
    gCtx.restore();
    oCtx.drawImage(glowC, 0, 0);
    oCtx.drawImage(glowC, 0, 0);
  }
  oCtx.drawImage(masked, 0, 0);
  if (borderWidth > 0) {
    oCtx.save();
    traceMaskPath(oCtx, maskSpec, outRect.x, outRect.y, px);
    oCtx.strokeStyle = borderColor;
    oCtx.lineWidth = borderWidth * px;
    oCtx.lineJoin = 'round';
    oCtx.lineCap = 'round';
    oCtx.stroke();
    oCtx.restore();
  }
  return { dataUrl: out.toDataURL('image/png'), rect: outRect };
}

export function punchOutSourceCanvas(srcCanvas, srcRect, maskSpec, px = 2.4) {
  const out = document.createElement('canvas');
  out.width = srcCanvas.width; out.height = srcCanvas.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(srcCanvas, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  traceMaskPath(ctx, maskSpec, srcRect.x, srcRect.y, px);
  ctx.fill();
  ctx.restore();
  const cw = out.width, ch = out.height;
  const data = ctx.getImageData(0, 0, cw, ch).data;
  let minX = cw, minY = ch, maxX = -1, maxY = -1;
  for (let y = 0; y < ch; y++) {
    const rowOff = y * cw * 4;
    for (let x = 0; x < cw; x++) {
      if (data[rowOff + x * 4 + 3] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return { dataUrl: out.toDataURL('image/png'), empty: true, rect: { ...srcRect } };
  // Trim empty transparent margins so open-cut splits produce two tight independent blocks
  if (minX > 1 || minY > 1 || maxX < cw - 2 || maxY < ch - 2) {
    const tw = Math.max(2, maxX - minX + 1), th = Math.max(2, maxY - minY + 1);
    const trimmed = document.createElement('canvas');
    trimmed.width = tw; trimmed.height = th;
    trimmed.getContext('2d').drawImage(out, minX, minY, tw, th, 0, 0, tw, th);
    return {
      dataUrl: trimmed.toDataURL('image/png'),
      empty: false,
      rect: { x: srcRect.x + minX / px, y: srcRect.y + minY / px, w: tw / px, h: th / px },
    };
  }
  return { dataUrl: out.toDataURL('image/png'), empty: false, rect: { ...srcRect } };
}

export async function applyMaskCropToBlock(app, view, page, blockId, maskSpec, style = {}, actionMode = 'crop') {
  const b = findBlock(page, blockId);
  if (!b) return null;
  const { opacity = 1, borderWidth = 0, glowSize = 0 } = style;
  const neutral = opacity >= 0.99 && borderWidth <= 0 && glowSize <= 0;
  if (actionMode === 'crop' && maskSpec.kind === 'rect' && neutral && !b.inserted && b.parts.length && b.parts.every((p) => p.src)) {
    const res = app.controller.crop(page, blockId, maskSpec.r);
    if (app.finishToolAction) app.finishToolAction(); else app.setTool('select');
    if (res && res !== 'deleted') app.select(page, [blockId]);
    return blockId;
  }
  if (actionMode === 'split' && b.inserted && b.inserted.type === 'text') {
    const res = await splitInsertedTextBlock(b, maskSpec, { w: page.w || 595, h: page.h || 842 });
    if (!res.ok) {
      try { toast(t(res.reason || 'nothingHere')); } catch { /* tests */ }
      return null;
    }
    app.controller.commit(page, 'split', (p) => {
      const idx = p.blocks.findIndex((x) => x.id === blockId);
      if (idx < 0) return false;
      p.blocks.splice(idx, 1, ...res.remainingBlocks);
      p.blocks.push(res.extractedBlock);
      return true;
    });
    if (app.finishToolAction) app.finishToolAction(); else app.setTool('select');
    app.select(page, [res.extractedBlock.id]);
    return res.extractedBlock.id;
  }
  const { canvas: srcCanvas, rect: srcRect, px } = await captureBlockCanvas(app, view, page, b);
  const cut = renderMaskedCutout(srcCanvas, srcRect, maskSpec, style, px);
  const rem = actionMode === 'split' ? punchOutSourceCanvas(srcCanvas, srcRect, maskSpec, px) : null;
  let newIdOut = blockId;

  app.controller.commit(page, actionMode === 'split' ? 'split' : 'crop', (p) => {
    const idx = p.blocks.findIndex((x) => x.id === blockId);
    if (idx < 0) return false;
    const orig = p.blocks[idx];
    const vacateNative = () => {
      if (!isForeign(orig)) {
        for (const pt of orig.parts || []) {
          if (pt.src && !pt.addedText && !pt.addedTable) p.deleted.push({ ...pt.src, mode: 'natural' });
        }
      }
    };
    const cutImgId = putImage(cut.dataUrl);
    if (actionMode === 'crop') {
      vacateNative();
      p.blocks[idx] = {
        id: orig.id, kind: 'inserted', x: cut.rect.x, y: cut.rect.y, s: 1, bw: cut.rect.w, bh: cut.rect.h,
        parts: [], free: true, rot: orig.rot || 0,
        ...(orig._storyVisual ? { _storyVisual: true } : {}),
        inserted: { type: 'image', imgId: cutImgId },
      };
      return true;
    }
    vacateNative();
    const remRect = (rem && rem.rect) || srcRect;
    if (rem.empty) {
      p.blocks.splice(idx, 1);
    } else {
      p.blocks[idx] = {
        id: orig.id, kind: 'inserted', x: remRect.x, y: remRect.y, s: 1, bw: remRect.w, bh: remRect.h,
        parts: [], free: true, rot: orig.rot || 0,
        ...(orig._storyVisual ? { _storyVisual: true } : {}),
        inserted: { type: 'image', imgId: putImage(rem.dataUrl) },
      };
    }
    newIdOut = newId('b');
    p.blocks.push({
      id: newIdOut, kind: 'inserted',
      x: cut.rect.x,
      y: cut.rect.y,
      s: 1, bw: cut.rect.w, bh: cut.rect.h,
      parts: [], free: true, rot: orig.rot || 0,
      ...(orig._storyVisual ? { _storyVisual: true } : {}),
      inserted: { type: 'image', imgId: cutImgId },
    });
    return true;
  });

  // fix136: split pieces already existed on the page, so no purple 'new item' glow
  if (app.finishToolAction) app.finishToolAction(); else app.setTool('select');
  app.select(page, [newIdOut]);
  return newIdOut;
}

export async function splitNonNativeArea(app, page, rect) {
  if (!page || !Array.isArray(page.blocks) || !rect) return null;
  let hit = null, inter = null;
  if (rect.blockId) {
    const fb = page.blocks.find((x) => x && x.id === rect.blockId && !x._cleanBg && !x._ghostBg);
    if (fb && !(!fb.inserted && Array.isArray(fb.parts) && fb.parts.some((p) => p.src))) {
      hit = fb;
      inter = rect.mode === 'cross' ? blockRect(fb) : rect;
    }
  }
  const probe = rect.mode === 'cross'
    ? (rect.bounds || { x: rect.cutX - 1, y: rect.cutY - 1, w: 2, h: 2 })
    : rect;
  if (!hit) for (let i = page.blocks.length - 1; i >= 0; i--) {
    const b = page.blocks[i];
    if (!b || b._cleanBg || b._ghostBg) continue;
    const hasNativeSrc = !b.inserted && Array.isArray(b.parts) && b.parts.some((p) => p.src);
    if (hasNativeSrc) continue;
    const br = blockRect(b);
    const x0 = Math.max(br.x, probe.x), y0 = Math.max(br.y, probe.y);
    const x1 = Math.min(br.x + br.w, probe.x + probe.w), y1 = Math.min(br.y + br.h, probe.y + probe.h);
    if (x1 - x0 >= 2 && y1 - y0 >= 2) {
      hit = b;
      inter = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      break;
    }
  }
  if (!hit || !inter) {
    if (rect.mode === 'cross') return null;
    const hasGhost = page.blocks.some((b) => b && (b._cleanBg || b._ghostBg));
    if (isFlatScanPage(app && app.session, page) || hasGhost) {
      const pw = page.w || 595, ph = page.h || 842;
      const clamped = {
        x: Math.max(0, Math.min(pw, rect.x)),
        y: Math.max(0, Math.min(ph, rect.y)),
        w: Math.max(0, Math.min(pw, rect.x + rect.w) - Math.max(0, Math.min(pw, rect.x))),
        h: Math.max(0, Math.min(ph, rect.y + rect.h) - Math.max(0, Math.min(ph, rect.y))),
      };
      if (clamped.w >= 4 && clamped.h >= 4) {
        const outId = await extractScanRegion(app, page, clamped, { eraseUnder: true });
        if (outId && app.finishToolAction) app.finishToolAction();
        return outId;
      }
    }
    return null;
  }
  if (hit.inserted && hit.inserted.type === 'text') {
    const spec = rect.mode === 'cross' ? rect : inter;
    const res = await splitInsertedTextBlock(hit, spec, { w: page.w || 595, h: page.h || 842 });
    if (!res.ok) return null;
    app.controller.commit(page, 'split', (p) => {
      const idx = p.blocks.findIndex((x) => x.id === hit.id);
      if (idx < 0) return false;
      p.blocks.splice(idx, 1, ...res.remainingBlocks);
      p.blocks.push(res.extractedBlock);
      return true;
    });
    if (app.finishToolAction) app.finishToolAction(); else app.setTool('select');
    app.select(page, [res.extractedBlock.id]);
    return res.extractedBlock.id;
  }
  if (rect.mode === 'cross') return null;
  const view = app.workspace && app.workspace.view ? app.workspace.view(page.id) : null;
  return applyMaskCropToBlock(app, view, page, hit.id, { kind: 'rect', r: inter }, {}, 'split');
}

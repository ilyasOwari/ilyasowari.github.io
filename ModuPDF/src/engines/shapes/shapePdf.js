// Native PDF vector path export for all 8 ModuPDF shapes (zero PNG rasterization).
import { fmtNum as f } from '../pdf/lexer.js';
import { mul } from '../../core/geometry.js';
import { hexRgb } from '../text/insertedLayout.js';
import { gsName } from '../export/boxOps.js';
import { uiRotMat } from '../export/uiSpace.js';
import {
  clampStrokeWidth,
  clampOpacity,
  quadToCubic,
  curvedArrowTangentAngle,
  arrowHeadLen,
  arrowHeadPoints,
  curvedArrowShaft,
  trimSegment,
  roundRectRadius,
} from './shapeGeom.js';
import { isMultiBendArrow, curvedArrowShaftCubics, curvedArrowEndAngle } from './shapeCurve.js';

const K = 0.5522847498;
const mstr = (m) => m.map(f).join(' ');
const rgbOp = (hex, op) => hexRgb(hex).map((v) => f(v / 255)).join(' ') + ' ' + op;

function polyPath(pts) {
  if (!pts.length) return '';
  let s = `${f(pts[0].x)} ${f(pts[0].y)} m`;
  for (let i = 1; i < pts.length; i++) s += ` ${f(pts[i].x)} ${f(pts[i].y)} l`;
  return s + ' h';
}

function roundRectPath(x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r || 0, w / 2, h / 2));
  if (rad < 0.01) return `${f(x)} ${f(y)} ${f(w)} ${f(h)} re`;
  const k = rad * K;
  return `${f(x + rad)} ${f(y)} m ${f(x + w - rad)} ${f(y)} l `
    + `${f(x + w - rad + k)} ${f(y)} ${f(x + w)} ${f(y + rad - k)} ${f(x + w)} ${f(y + rad)} c `
    + `${f(x + w)} ${f(y + h - rad)} l `
    + `${f(x + w)} ${f(y + h - rad + k)} ${f(x + w - rad + k)} ${f(y + h)} ${f(x + w - rad)} ${f(y + h)} c `
    + `${f(x + rad)} ${f(y + h)} l `
    + `${f(x + rad - k)} ${f(y + h)} ${f(x)} ${f(y + h - rad + k)} ${f(x)} ${f(y + h - rad)} c `
    + `${f(x)} ${f(y + rad)} l `
    + `${f(x)} ${f(y + rad - k)} ${f(x + rad - k)} ${f(y)} ${f(x + rad)} ${f(y)} c h`;
}

function ellipsePath(cx, cy, rx, ry) {
  return `${f(cx + rx)} ${f(cy)} m `
    + `${f(cx + rx)} ${f(cy + ry * K)} ${f(cx + rx * K)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)} c `
    + `${f(cx - rx * K)} ${f(cy + ry)} ${f(cx - rx)} ${f(cy + ry * K)} ${f(cx - rx)} ${f(cy)} c `
    + `${f(cx - rx)} ${f(cy - ry * K)} ${f(cx - rx * K)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)} c `
    + `${f(cx + rx * K)} ${f(cy - ry)} ${f(cx + rx)} ${f(cy - ry * K)} ${f(cx + rx)} ${f(cy)} c h`;
}

// Pure local-coordinate PDF vector operators (in block space 0..bw, 0..bh)
export function shapeLocalPdfOps(ins, bw, bh, gsPrefix = '') {
  const ops = [];
  const shape = ins.shape || 'rect';
  const stroke = ins.stroke && ins.stroke !== 'none' ? ins.stroke : null;
  const sw = clampStrokeWidth(ins.strokeWidth);
  const fill = ins.fill || null;

  if (shape === 'line' || shape === 'arrow' || shape === 'doubleArrow' || shape === 'curvedArrow') {
    const col = stroke || '#1d4ed8';
    const p1 = ins.p1 || { x: 14, y: bh * 0.5 };
    const p2 = ins.p2 || { x: Math.max(14, bw - 14), y: bh * 0.5 };
    const trim = arrowHeadLen(sw) * 0.72;
    if (shape === 'curvedArrow') {
      if (isMultiBendArrow(ins)) {
        const segs = curvedArrowShaftCubics(ins, bw, bh, sw);
        let d = `${f(segs[0].p0.x)} ${f(segs[0].p0.y)} m`;
        for (const sg of segs) d += ` ${f(sg.c1.x)} ${f(sg.c1.y)} ${f(sg.c2.x)} ${f(sg.c2.y)} ${f(sg.p3.x)} ${f(sg.p3.y)} c`;
        ops.push(`q ${gsPrefix}${rgbOp(col, 'RG')} 1 J 1 j ${f(sw)} w ${d} S Q`);
        ops.push(`q ${gsPrefix}${rgbOp(col, 'rg')} ${polyPath(arrowHeadPoints(p2, curvedArrowEndAngle(ins, bw, bh), sw))} f Q`);
        return ops;
      }
      const cp = ins.cp || { x: bw * 0.5, y: 8 };
      const shaft = curvedArrowShaft(p1, cp, p2, sw);
      const { cp1, cp2 } = quadToCubic(shaft.p1, shaft.cp, shaft.p2);
      const ang = curvedArrowTangentAngle(p1, cp, p2);
      const head = arrowHeadPoints(p2, ang, sw);
      ops.push(`q ${gsPrefix}${rgbOp(col, 'RG')} 1 J 1 j ${f(sw)} w ${f(shaft.p1.x)} ${f(shaft.p1.y)} m ${f(cp1.x)} ${f(cp1.y)} ${f(cp2.x)} ${f(cp2.y)} ${f(shaft.p2.x)} ${f(shaft.p2.y)} c S Q`);
      ops.push(`q ${gsPrefix}${rgbOp(col, 'rg')} ${polyPath(head)} f Q`);
      return ops;
    }
    const seg = trimSegment(p1, p2, shape === 'doubleArrow' ? trim : 0, shape === 'arrow' || shape === 'doubleArrow' ? trim : 0);
    ops.push(`q ${gsPrefix}${rgbOp(col, 'RG')} 1 J 1 j ${f(sw)} w ${f(seg.p1.x)} ${f(seg.p1.y)} m ${f(seg.p2.x)} ${f(seg.p2.y)} l S Q`);
    if (shape === 'arrow' || shape === 'doubleArrow') {
      const ang2 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      ops.push(`q ${gsPrefix}${rgbOp(col, 'rg')} ${polyPath(arrowHeadPoints(p2, ang2, sw))} f Q`);
    }
    if (shape === 'doubleArrow') {
      const ang1 = Math.atan2(p1.y - p2.y, p1.x - p2.x);
      ops.push(`q ${gsPrefix}${rgbOp(col, 'rg')} ${polyPath(arrowHeadPoints(p1, ang1, sw))} f Q`);
    }
    return ops;
  }

  // Closed shapes: rect, roundRect, ellipse, triangle
  const pad = stroke ? sw * 0.5 : 0;
  const x = pad, y = pad;
  const w = Math.max(1, bw - 2 * pad);
  const h = Math.max(1, bh - 2 * pad);
  let path = '';
  if (shape === 'rect') {
    path = `${f(x)} ${f(y)} ${f(w)} ${f(h)} re`;
  } else if (shape === 'roundRect') {
    path = roundRectPath(x, y, w, h, roundRectRadius(w, h));
  } else if (shape === 'ellipse') {
    path = ellipsePath(x + w * 0.5, y + h * 0.5, w * 0.5, h * 0.5);
  } else if (shape === 'triangle') {
    path = polyPath([
      { x: x + w * 0.5, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ]);
  }
  if (!path) return ops;

  if (fill && stroke) {
    ops.push(`q ${gsPrefix}${rgbOp(fill, 'rg')} ${rgbOp(stroke, 'RG')} 1 j 1 J ${f(sw)} w ${path} B Q`);
  } else if (fill) {
    ops.push(`q ${gsPrefix}${rgbOp(fill, 'rg')} ${path} f Q`);
  } else if (stroke) {
    ops.push(`q ${gsPrefix}${rgbOp(stroke, 'RG')} 1 j 1 J ${f(sw)} w ${path} S Q`);
  }
  return ops;
}

// Full page-space PDF vector ops for an inserted shape block
export function shapePdfOps(env, an, b, extraGs) {
  const ins = b && b.inserted;
  if (!ins || ins.type !== 'shape') return [];
  const s = b.s || 1;
  const op = clampOpacity(ins.opacity);
  const gs = gsName(env, extraGs, op, op);
  const localOps = shapeLocalPdfOps(ins, b.bw, b.bh, gs);
  if (!localOps.length) return [];
  const rotM = uiRotMat(b);
  const m0 = [s, 0, 0, s, b.x, b.y];
  const m = rotM ? mul(mul(m0, rotM), an.Minv) : mul(m0, an.Minv);
  return [`q ${mstr(m)} cm`, ...localOps, 'Q'];
}

// Crisp SVG rendering of inserted vector shapes on the page canvas + 2D canvas draw for thumbnails.
import { h } from '../common/dom.js';
import {
  isLineShape,
  clampStrokeWidth,
  clampOpacity,
  quadMidpoint,
  curvedArrowTangentAngle,
  arrowHeadLen,
  arrowHeadPoints,
  curvedArrowShaft,
  trimSegment,
  roundRectRadius,
} from '../../engines/shapes/shapeGeom.js';
import {
  isMultiBendArrow,
  curvedArrowShaftCubics,
  curvedArrowEndAngle,
  cubicsToSvgPath,
  curvedArrowBendHandles,
} from '../../engines/shapes/shapeCurve.js';

const NS = 'http://www.w3.org/2000/svg';
const r2 = (v) => Math.round(v * 100) / 100;
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, String(v));
  return n;
};
const ptsStr = (pts) => pts.map((p) => `${r2(p.x)},${r2(p.y)}`).join(' ');

export function buildShapeSvgNode(ins, bw, bh, cssW, cssH) {
  const svg = svgEl('svg', {
    class: 'shape-svg',
    viewBox: `0 0 ${r2(Math.max(1, bw))} ${r2(Math.max(1, bh))}`,
    preserveAspectRatio: 'none',
  });
  Object.assign(svg.style, {
    position: 'absolute',
    left: '0px',
    top: '0px',
    width: cssW + 'px',
    height: cssH + 'px',
    pointerEvents: 'none',
    overflow: 'visible',
  });
  const shape = ins.shape || 'rect';
  const sw = clampStrokeWidth(ins.strokeWidth);
  const op = clampOpacity(ins.opacity);
  const stroke = ins.stroke && ins.stroke !== 'none' ? ins.stroke : null;
  const fill = ins.fill || null;
  const g = svgEl('g', { opacity: op < 1 ? r2(op) : undefined });

  if (isLineShape(shape)) {
    const col = stroke || '#1d4ed8';
    const p1 = ins.p1 || { x: 14, y: bh * 0.5 };
    const p2 = ins.p2 || { x: Math.max(14, bw - 14), y: bh * 0.5 };
    const trim = arrowHeadLen(sw) * 0.72;
    if (shape === 'curvedArrow') {
      const cp = ins.cp || { x: bw * 0.5, y: 8 };
      const shaft = curvedArrowShaft(p1, cp, p2, sw);
      const multi = isMultiBendArrow(ins);
      const ang = multi ? curvedArrowEndAngle(ins, bw, bh) : curvedArrowTangentAngle(p1, cp, p2);
      const head = arrowHeadPoints(p2, ang, sw);
      g.append(svgEl('path', {
        d: multi
          ? cubicsToSvgPath(curvedArrowShaftCubics(ins, bw, bh, sw), r2)
          : `M ${r2(shaft.p1.x)} ${r2(shaft.p1.y)} Q ${r2(shaft.cp.x)} ${r2(shaft.cp.y)} ${r2(shaft.p2.x)} ${r2(shaft.p2.y)}`,
        fill: 'none',
        stroke: col,
        'stroke-width': sw,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }));
      g.append(svgEl('polygon', { points: ptsStr(head), fill: col }));
    } else {
      const seg = trimSegment(p1, p2, shape === 'doubleArrow' ? trim : 0, shape === 'arrow' || shape === 'doubleArrow' ? trim : 0);
      g.append(svgEl('line', {
        x1: r2(seg.p1.x), y1: r2(seg.p1.y), x2: r2(seg.p2.x), y2: r2(seg.p2.y),
        stroke: col,
        'stroke-width': sw,
        'stroke-linecap': 'round',
      }));
      if (shape === 'arrow' || shape === 'doubleArrow') {
        const ang2 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        g.append(svgEl('polygon', { points: ptsStr(arrowHeadPoints(p2, ang2, sw)), fill: col }));
      }
      if (shape === 'doubleArrow') {
        const ang1 = Math.atan2(p1.y - p2.y, p1.x - p2.x);
        g.append(svgEl('polygon', { points: ptsStr(arrowHeadPoints(p1, ang1, sw)), fill: col }));
      }
    }
    svg.append(g);
    return svg;
  }

  const pad = stroke ? sw * 0.5 : 0;
  const x = pad, y = pad;
  const w = Math.max(1, bw - 2 * pad);
  const hgt = Math.max(1, bh - 2 * pad);
  const attrs = {
    fill: fill || 'none',
    stroke: stroke || 'none',
    'stroke-width': stroke ? sw : 0,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
  };
  if (shape === 'rect') {
    g.append(svgEl('rect', { x: r2(x), y: r2(y), width: r2(w), height: r2(hgt), ...attrs }));
  } else if (shape === 'roundRect') {
    const r = roundRectRadius(w, hgt);
    g.append(svgEl('rect', { x: r2(x), y: r2(y), width: r2(w), height: r2(hgt), rx: r2(r), ry: r2(r), ...attrs }));
  } else if (shape === 'ellipse') {
    g.append(svgEl('ellipse', { cx: r2(x + w * 0.5), cy: r2(y + hgt * 0.5), rx: r2(w * 0.5), ry: r2(hgt * 0.5), ...attrs }));
  } else if (shape === 'triangle') {
    g.append(svgEl('polygon', {
      points: ptsStr([{ x: x + w * 0.5, y }, { x: x + w, y: y + hgt }, { x, y: y + hgt }]),
      ...attrs,
    }));
  }
  svg.append(g);
  return svg;
}

export function paintInsertedShape(b, el, z) {
  el.querySelectorAll('svg.shape-svg,.shape-pt-handle,.shape-guide-svg').forEach((n) => n.remove());
  const ins = b.inserted;
  const s = b.s || 1;
  const line = isLineShape(ins.shape);
  el.classList.add('shape-block');
  el.classList.toggle('shape-line', line);
  const cssW = b.bw * s * z, cssH = b.bh * s * z;
  const svg = buildShapeSvgNode(ins, b.bw, b.bh, cssW, cssH);
  el.insertBefore(svg, el.firstChild);

  if (line) {
    const p1 = ins.p1 || { x: 14, y: b.bh * 0.5 };
    const p2 = ins.p2 || { x: Math.max(14, b.bw - 14), y: b.bh * 0.5 };
    const mkPt = (kind, pt, title) => h('div', {
      class: 'shape-pt-handle' + (kind === 'cp' ? ' is-cp' : ''),
      'data-shape-handle': kind,
      title,
      style: { left: (pt.x * s * z) + 'px', top: (pt.y * s * z) + 'px' },
    });
    if (ins.shape === 'curvedArrow' && isMultiBendArrow(ins)) {
      const bends = curvedArrowBendHandles(ins, b.bw, b.bh);
      const guide = svgEl('svg', {
        class: 'shape-guide-svg',
        viewBox: `0 0 ${r2(Math.max(1, b.bw))} ${r2(Math.max(1, b.bh))}`,
        preserveAspectRatio: 'none',
      });
      Object.assign(guide.style, {
        position: 'absolute', left: '0px', top: '0px',
        width: cssW + 'px', height: cssH + 'px', pointerEvents: 'none', overflow: 'visible',
      });
      const chain = [p1, ...bends, p2];
      guide.append(svgEl('path', {
        d: 'M ' + chain.map((q) => `${r2(q.x)} ${r2(q.y)}`).join(' L '),
        fill: 'none', stroke: '#6366f1', 'stroke-width': 0.9 / Math.max(0.3, s * z), 'stroke-dasharray': '3 3', opacity: 0.65,
      }));
      el.append(guide);
      bends.forEach((bp, i) => {
        const hd = mkPt('cp', bp, 'Büküm noktası — silmek için çift tık / sağ tık');
        hd.dataset.bendIndex = String(i);
        hd.classList.add('is-bend');
        el.append(hd);
      });
    } else if (ins.shape === 'curvedArrow') {
      const cp = ins.cp || { x: b.bw * 0.5, y: 8 };
      const mid = quadMidpoint(p1, cp, p2);
      const guide = svgEl('svg', {
        class: 'shape-guide-svg',
        viewBox: `0 0 ${r2(Math.max(1, b.bw))} ${r2(Math.max(1, b.bh))}`,
        preserveAspectRatio: 'none',
      });
      Object.assign(guide.style, {
        position: 'absolute', left: '0px', top: '0px',
        width: cssW + 'px', height: cssH + 'px', pointerEvents: 'none', overflow: 'visible',
      });
      guide.append(svgEl('path', {
        d: `M ${r2(p1.x)} ${r2(p1.y)} L ${r2(mid.x)} ${r2(mid.y)} L ${r2(p2.x)} ${r2(p2.y)}`,
        fill: 'none', stroke: '#6366f1', 'stroke-width': 0.9 / Math.max(0.3, s * z), 'stroke-dasharray': '3 3', opacity: 0.65,
      }));
      el.append(guide);
      el.append(mkPt('cp', mid, 'Yayı bük'));
    }
    el.append(mkPt('p1', p1, 'Başlangıç noktası'));
    el.append(mkPt('p2', p2, 'Bitiş noktası'));
  }
}

// Synchronous 2D canvas draw for sidebar thumbnails
export function drawShapeOnCanvas(ctx, b, k) {
  const ins = b && b.inserted;
  if (!ins || ins.type !== 'shape') return;
  const s = (b.s || 1) * k;
  const shape = ins.shape || 'rect';
  const sw = clampStrokeWidth(ins.strokeWidth);
  const op = clampOpacity(ins.opacity);
  ctx.save();
  ctx.globalAlpha = op;
  ctx.translate(b.x * k, b.y * k);
  if (b.rot) {
    ctx.translate(b.bw * s * 0.5, b.bh * s * 0.5);
    ctx.rotate((b.rot * Math.PI) / 180);
    ctx.translate(-b.bw * s * 0.5, -b.bh * s * 0.5);
  }
  ctx.scale(s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (isLineShape(shape)) {
    const col = ins.stroke || '#1d4ed8';
    const p1 = ins.p1 || { x: 14, y: b.bh * 0.5 };
    const p2 = ins.p2 || { x: Math.max(14, b.bw - 14), y: b.bh * 0.5 };
    const trim = arrowHeadLen(sw) * 0.72;
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = sw;
    const drawHead = (pts) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.lineTo(pts[2].x, pts[2].y);
      ctx.closePath();
      ctx.fill();
    };
    if (shape === 'curvedArrow') {
      const cp = ins.cp || { x: b.bw * 0.5, y: 8 };
      if (isMultiBendArrow(ins)) {
        const segs = curvedArrowShaftCubics(ins, b.bw, b.bh, sw);
        ctx.beginPath();
        ctx.moveTo(segs[0].p0.x, segs[0].p0.y);
        for (const sg of segs) ctx.bezierCurveTo(sg.c1.x, sg.c1.y, sg.c2.x, sg.c2.y, sg.p3.x, sg.p3.y);
        ctx.stroke();
        drawHead(arrowHeadPoints(p2, curvedArrowEndAngle(ins, b.bw, b.bh), sw));
        ctx.restore();
        return;
      }
      const shaft = curvedArrowShaft(p1, cp, p2, sw);
      ctx.beginPath();
      ctx.moveTo(shaft.p1.x, shaft.p1.y);
      ctx.quadraticCurveTo(shaft.cp.x, shaft.cp.y, shaft.p2.x, shaft.p2.y);
      ctx.stroke();
      drawHead(arrowHeadPoints(p2, curvedArrowTangentAngle(p1, cp, p2), sw));
    } else {
      const seg = trimSegment(p1, p2, shape === 'doubleArrow' ? trim : 0, shape === 'arrow' || shape === 'doubleArrow' ? trim : 0);
      ctx.beginPath();
      ctx.moveTo(seg.p1.x, seg.p1.y);
      ctx.lineTo(seg.p2.x, seg.p2.y);
      ctx.stroke();
      if (shape === 'arrow' || shape === 'doubleArrow') drawHead(arrowHeadPoints(p2, Math.atan2(p2.y - p1.y, p2.x - p1.x), sw));
      if (shape === 'doubleArrow') drawHead(arrowHeadPoints(p1, Math.atan2(p1.y - p2.y, p1.x - p2.x), sw));
    }
    ctx.restore();
    return;
  }
  const hasStroke = !!ins.stroke && ins.stroke !== 'none';
  const pad = hasStroke ? sw * 0.5 : 0;
  const x = pad, y = pad, w = Math.max(1, b.bw - 2 * pad), hgt = Math.max(1, b.bh - 2 * pad);
  ctx.beginPath();
  if (shape === 'rect') ctx.rect(x, y, w, hgt);
  else if (shape === 'roundRect') {
    const r = roundRectRadius(w, hgt);
    if (ctx.roundRect) ctx.roundRect(x, y, w, hgt, r); else ctx.rect(x, y, w, hgt);
  } else if (shape === 'ellipse') ctx.ellipse(x + w * 0.5, y + hgt * 0.5, w * 0.5, hgt * 0.5, 0, 0, Math.PI * 2);
  else if (shape === 'triangle') { ctx.moveTo(x + w * 0.5, y); ctx.lineTo(x + w, y + hgt); ctx.lineTo(x, y + hgt); ctx.closePath(); }
  if (ins.fill) { ctx.fillStyle = ins.fill; ctx.fill(); }
  if (hasStroke) { ctx.strokeStyle = ins.stroke; ctx.lineWidth = sw; ctx.stroke(); }
  ctx.restore();
}

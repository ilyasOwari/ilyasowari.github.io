// Live text capture. With disableFontFace pdf.js draws every glyph as
// ctx.fill(new Path2D(fontPathString)). During a capture render those fills
// are not painted but recorded (outline, device matrix, colour), so the raster
// keeps only the non-text ink and the text is drawn as vector SVG on top.
// Glyph fills on pdf.js scratch canvases (transparency groups) are lifted onto
// the canvas they are composited into; anything that cannot be lifted exactly
// (patterns, masks, blend modes, pixel reads) is painted into the raster as
// before, so the picture is never wrong - at worst that text stays baked.
// The canvas clip stack (save/restore/clip, including Form XObject BBoxes) is
// tracked conservatively in device pixels so glyphs lying wholly outside the
// active clip box are never recorded.
import { pathBox } from './glyphGeom.js';

let OP = null; // original Path2D
const PENDING = new WeakMap(); // canvas -> glyph records drawn on it, not yet painted
const CAP = new WeakSet(); // canvases whose glyph fills are recorded
const CLIP = new WeakMap(); // canvas -> { box, stack, path, exact } in device px
let captureDepth = 0; // active live-capture renders; scratch canvases only capture while > 0
let P0 = null; // original CanvasRenderingContext2D methods

const mat = (m) => [m.a, m.b, m.c, m.d, m.e, m.f];
const plain = (ctx) => ctx.globalCompositeOperation === 'source-over' && (!ctx.filter || ctx.filter === 'none');
function push(cv, r) { let a = PENDING.get(cv); if (!a) { a = []; PENDING.set(cv, a); } a.push(r); }

function clipState(cv) {
  let st = CLIP.get(cv);
  if (!st) { st = { box: null, stack: [], path: null, exact: true }; CLIP.set(cv, st); }
  return st;
}
function txBox(b, m) {
  const [x0, y0, x1, y1] = b, [a, b1, c, d, e, f] = m;
  const p0x = a * x0 + c * y0 + e, p0y = b1 * x0 + d * y0 + f;
  const p1x = a * x1 + c * y0 + e, p1y = b1 * x1 + d * y0 + f;
  const p2x = a * x0 + c * y1 + e, p2y = b1 * x0 + d * y1 + f;
  const p3x = a * x1 + c * y1 + e, p3y = b1 * x1 + d * y1 + f;
  return [
    Math.min(p0x, p1x, p2x, p3x), Math.min(p0y, p1y, p2y, p3y),
    Math.max(p0x, p1x, p2x, p3x), Math.max(p0y, p1y, p2y, p3y),
  ];
}
function intersectBox(a, b) {
  return [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
}
function boxesDisjoint(gb, cb, eps = 0.05) {
  if (cb[2] <= cb[0] || cb[3] <= cb[1]) return true;
  return gb[2] <= cb[0] + eps || gb[0] >= cb[2] - eps || gb[3] <= cb[1] + eps || gb[1] >= cb[3] - eps;
}
function addPt(st, m, x, y) {
  const dx = m.a * x + m.c * y + m.e, dy = m.b * x + m.d * y + m.f;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) { st.exact = false; return; }
  if (!st.path) st.path = [dx, dy, dx, dy];
  else {
    if (dx < st.path[0]) st.path[0] = dx;
    if (dy < st.path[1]) st.path[1] = dy;
    if (dx > st.path[2]) st.path[2] = dx;
    if (dy > st.path[3]) st.path[3] = dy;
  }
}

// paint the recorded glyphs of `cv` into it (fallback: text stays in pixels)
function bake(cv) {
  const recs = PENDING.get(cv); if (!recs || !recs.length) return;
  PENDING.delete(cv);
  const ctx = cv.getContext('2d');
  ctx.save();
  for (const r of recs) {
    ctx.setTransform(...r.m);
    ctx.globalAlpha = r.alpha; ctx.globalCompositeOperation = 'source-over';
    const p = new OP(r.d);
    if (r.stroke) { ctx.strokeStyle = r.stroke; ctx.lineWidth = r.lw; P0.stroke.call(ctx, p); } else { ctx.fillStyle = r.fill; P0.fill.call(ctx, p, r.rule || 'nonzero'); }
  }
  ctx.restore();
}

export function installGlyphCapture() {
  if (P0 || typeof CanvasRenderingContext2D === 'undefined') return;
  OP = globalThis.Path2D;
  class RecPath2D extends OP {
    constructor(a) {
      super(a);
      if (typeof a === 'string') this.__d = a;
      else if (a && typeof a === 'object') {
        if (a.__d !== undefined) this.__d = a.__d;
        if (a.__rect) this.__rect = a.__rect.slice();
      }
    }
    rect(x, y, w, h) {
      super.rect(x, y, w, h);
      const x0 = Math.min(x, x + w), x1 = Math.max(x, x + w), y0 = Math.min(y, y + h), y1 = Math.max(y, y + h);
      if (this.__rect === undefined) this.__rect = [x0, y0, x1, y1];
      else if (this.__rect) this.__rect = [Math.min(this.__rect[0], x0), Math.min(this.__rect[1], y0), Math.max(this.__rect[2], x1), Math.max(this.__rect[3], y1)];
    }
  }
  for (const fn of ['moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'arc', 'arcTo', 'ellipse', 'roundRect', 'addPath']) {
    if (typeof OP.prototype[fn] === 'function') {
      RecPath2D.prototype[fn] = function (...args) { this.__rect = null; return OP.prototype[fn].apply(this, args); };
    }
  }
  globalThis.Path2D = RecPath2D;
  const P = CanvasRenderingContext2D.prototype;
  P0 = {
    fill: P.fill, stroke: P.stroke, drawImage: P.drawImage, getImageData: P.getImageData, putImageData: P.putImageData,
    createPattern: P.createPattern, clearRect: P.clearRect, fillRect: P.fillRect,
    save: P.save, restore: P.restore, reset: P.reset, clip: P.clip,
    beginPath: P.beginPath, moveTo: P.moveTo, lineTo: P.lineTo, rect: P.rect,
    bezierCurveTo: P.bezierCurveTo, quadraticCurveTo: P.quadraticCurveTo, arc: P.arc, arcTo: P.arcTo, ellipse: P.ellipse, roundRect: P.roundRect,
  };
  P.save = function () {
    if (CAP.has(this.canvas)) { const st = clipState(this.canvas); st.stack.push(st.box); }
    return P0.save.call(this);
  };
  P.restore = function () {
    if (CAP.has(this.canvas)) { const st = CLIP.get(this.canvas); if (st && st.stack.length) st.box = st.stack.pop(); }
    return P0.restore.call(this);
  };
  if (typeof P0.reset === 'function') {
    P.reset = function () { CLIP.delete(this.canvas); return P0.reset.call(this); };
  }
  P.beginPath = function () {
    if (CAP.has(this.canvas)) { const st = clipState(this.canvas); st.path = null; st.exact = true; }
    return P0.beginPath.call(this);
  };
  P.moveTo = function (x, y) {
    if (CAP.has(this.canvas)) { const st = clipState(this.canvas); if (st.exact) addPt(st, this.getTransform(), x, y); }
    return P0.moveTo.call(this, x, y);
  };
  P.lineTo = function (x, y) {
    if (CAP.has(this.canvas)) { const st = clipState(this.canvas); if (st.exact) addPt(st, this.getTransform(), x, y); }
    return P0.lineTo.call(this, x, y);
  };
  P.rect = function (x, y, w, h) {
    if (CAP.has(this.canvas)) {
      const st = clipState(this.canvas);
      if (st.exact) { const m = this.getTransform(); addPt(st, m, x, y); addPt(st, m, x + w, y); addPt(st, m, x, y + h); addPt(st, m, x + w, y + h); }
    }
    return P0.rect.call(this, x, y, w, h);
  };
  P.bezierCurveTo = function (c1x, c1y, c2x, c2y, x, y) {
    if (CAP.has(this.canvas)) {
      const st = clipState(this.canvas);
      if (st.exact) { const m = this.getTransform(); addPt(st, m, c1x, c1y); addPt(st, m, c2x, c2y); addPt(st, m, x, y); }
    }
    return P0.bezierCurveTo.call(this, c1x, c1y, c2x, c2y, x, y);
  };
  P.quadraticCurveTo = function (cx, cy, x, y) {
    if (CAP.has(this.canvas)) {
      const st = clipState(this.canvas);
      if (st.exact) { const m = this.getTransform(); addPt(st, m, cx, cy); addPt(st, m, x, y); }
    }
    return P0.quadraticCurveTo.call(this, cx, cy, x, y);
  };
  P.arc = function (x, y, r, s, e, ccw) {
    if (CAP.has(this.canvas)) {
      const st = clipState(this.canvas);
      if (st.exact) { const m = this.getTransform(), R = Math.abs(r); addPt(st, m, x - R, y - R); addPt(st, m, x + R, y - R); addPt(st, m, x - R, y + R); addPt(st, m, x + R, y + R); }
    }
    return P0.arc.call(this, x, y, r, s, e, ccw);
  };
  if (typeof P0.ellipse === 'function') {
    P.ellipse = function (x, y, rx, ry, rot, s, e, ccw) {
      if (CAP.has(this.canvas)) {
        const st = clipState(this.canvas);
        if (st.exact) { const m = this.getTransform(), R = Math.max(Math.abs(rx), Math.abs(ry)); addPt(st, m, x - R, y - R); addPt(st, m, x + R, y - R); addPt(st, m, x - R, y + R); addPt(st, m, x + R, y + R); }
      }
      return P0.ellipse.call(this, x, y, rx, ry, rot, s, e, ccw);
    };
  }
  if (typeof P0.arcTo === 'function') {
    P.arcTo = function (...args) { if (CAP.has(this.canvas)) clipState(this.canvas).exact = false; return P0.arcTo.apply(this, args); };
  }
  if (typeof P0.roundRect === 'function') {
    P.roundRect = function (...args) { if (CAP.has(this.canvas)) clipState(this.canvas).exact = false; return P0.roundRect.apply(this, args); };
  }
  P.clip = function (a, b) {
    if (CAP.has(this.canvas)) {
      const st = clipState(this.canvas);
      if (a && typeof a === 'object') {
        const b0 = a.__d !== undefined ? pathBox(a.__d) : a.__rect;
        if (b0) { const pb = txBox(b0, mat(this.getTransform())); st.box = st.box ? intersectBox(st.box, pb) : pb; }
      } else if (st.exact && st.path) {
        st.box = st.box ? intersectBox(st.box, st.path) : st.path.slice();
      }
    }
    return P0.clip.apply(this, arguments);
  };
  P.fill = function (a, b) {
    if (a && a.__d !== undefined && CAP.has(this.canvas)) {
      if (typeof this.fillStyle === 'string' && plain(this)) {
        if (/[MLCQ]/i.test(a.__d)) {
          const m = mat(this.getTransform());
          const st = CLIP.get(this.canvas);
          if (st && st.box && boxesDisjoint(txBox(pathBox(a.__d), m), st.box)) return;
          push(this.canvas, { d: a.__d, m, fill: this.fillStyle, alpha: this.globalAlpha, rule: b });
        }
        return;
      }
    }
    return P0.fill.apply(this, arguments);
  };
  P.stroke = function (a) {
    if (a && a.__d !== undefined && CAP.has(this.canvas) && typeof this.strokeStyle === 'string' && plain(this) && !this.getLineDash().length) {
      if (/[MLCQ]/i.test(a.__d)) {
        const m = mat(this.getTransform());
        const st = CLIP.get(this.canvas);
        if (st && st.box) {
          const gb = txBox(pathBox(a.__d), m);
          const pad = Math.max(1, (this.lineWidth || 1) * Math.hypot(m[0], m[1]) * 0.6);
          if (boxesDisjoint([gb[0] - pad, gb[1] - pad, gb[2] + pad, gb[3] + pad], st.box)) return;
        }
        push(this.canvas, { d: a.__d, m, stroke: this.strokeStyle, lw: this.lineWidth, alpha: this.globalAlpha });
      }
      return;
    }
    return P0.stroke.apply(this, arguments);
  };
  P.drawImage = function (img, ...r) {
    const recs = img && PENDING.get(img);
    if (recs && recs.length) {
      if (CAP.has(this.canvas) && plain(this) && img.width > 0 && img.height > 0) {
        let sx = 0, sy = 0, sw = img.width, sh = img.height, dx, dy, dw = sw, dh = sh;
        if (r.length === 2) [dx, dy] = r; else if (r.length === 4) [dx, dy, dw, dh] = r; else [sx, sy, sw, sh, dx, dy, dw, dh] = r;
        const kx = dw / sw, ky = dh / sh;
        const T = this.getTransform().multiply(new DOMMatrix([kx, 0, 0, ky, dx - sx * kx, dy - sy * ky]));
        const st = CLIP.get(this.canvas), cb = st && st.box;
        PENDING.delete(img);
        for (const q of recs) {
          const qm = mat(T.multiply(new DOMMatrix(q.m)));
          if (cb && boxesDisjoint(txBox(pathBox(q.d), qm), cb)) continue;
          push(this.canvas, { ...q, m: qm, alpha: q.alpha * this.globalAlpha });
        }
      } else bake(img);
    }
    return P0.drawImage.call(this, img, ...r);
  };
  P.createPattern = function (img, rep) { if (img && PENDING.has(img)) bake(img); return P0.createPattern.call(this, img, rep); };
  P.getImageData = function (...a) { bake(this.canvas); return P0.getImageData.apply(this, a); };
  P.putImageData = function (...a) { bake(this.canvas); return P0.putImageData.apply(this, a); };
  const wipes = (ctx, x, y, w, h) => { const t = ctx.getTransform(); return t.a === 1 && t.d === 1 && !t.b && !t.c && x + t.e <= 0 && y + t.f <= 0 && x + t.e + w >= ctx.canvas.width && y + t.f + h >= ctx.canvas.height; };
  P.clearRect = function (x, y, w, h) { if (PENDING.has(this.canvas)) { if (wipes(this, x, y, w, h)) PENDING.delete(this.canvas); else bake(this.canvas); } return P0.clearRect.call(this, x, y, w, h); };
  P.fillRect = function (x, y, w, h) { if (PENDING.has(this.canvas) && wipes(this, x, y, w, h) && plain(this) && this.globalAlpha >= 1 && typeof this.fillStyle === 'string' && !/rgba|transparent/.test(this.fillStyle)) PENDING.delete(this.canvas); return P0.fillRect.call(this, x, y, w, h); };
}

// pdf.js CanvasFactory whose scratch canvases (groups, masks) record glyphs too
export class CaptureCanvasFactory {
  constructor() { /* ownerDocument / enableHWA are not needed */ }
  create(w, h) {
    if (w <= 0 || h <= 0) throw new Error('Invalid canvas size');
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    if (captureDepth > 0) CAP.add(canvas);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }
  reset(c, w, h) {
    if (!c.canvas) throw new Error('Canvas is not specified');
    PENDING.delete(c.canvas); CLIP.delete(c.canvas);
    if (captureDepth > 0) CAP.add(c.canvas); else CAP.delete(c.canvas);
    c.canvas.width = w; c.canvas.height = h;
  }
  destroy(c) {
    if (!c.canvas) throw new Error('Canvas is not specified');
    PENDING.delete(c.canvas); CAP.delete(c.canvas); CLIP.delete(c.canvas);
    c.canvas.width = 0; c.canvas.height = 0; c.canvas = null; c.context = null;
  }
}

export function beginCapture(canvas) { installGlyphCapture(); captureDepth++; if (P0) { CAP.add(canvas); PENDING.delete(canvas); CLIP.delete(canvas); } }
// the glyphs recorded on `canvas`, in its device pixels: [{ d, m, fill|stroke, lw, alpha, rule }]
export function endCapture(canvas) {
  captureDepth = Math.max(0, captureDepth - 1);
  const recs = PENDING.get(canvas) || [];
  PENDING.delete(canvas); CAP.delete(canvas); CLIP.delete(canvas);
  return recs;
}
export function isCaptureActive() { return captureDepth > 0; }

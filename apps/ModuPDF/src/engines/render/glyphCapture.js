// Live text capture. With disableFontFace pdf.js draws every glyph as
// ctx.fill(new Path2D(fontPathString)). During a capture render those fills
// are not painted but recorded (outline, device matrix, colour), so the raster
// keeps only the non-text ink and the text is drawn as vector SVG on top.
// Glyph fills on pdf.js scratch canvases (transparency groups) are lifted onto
// the canvas they are composited into; anything that cannot be lifted exactly
// (patterns, masks, blend modes, pixel reads) is painted into the raster as
// before, so the picture is never wrong - at worst that text stays baked.
let OP = null; // original Path2D
const PENDING = new WeakMap(); // canvas -> glyph records drawn on it, not yet painted
const CAP = new WeakSet(); // canvases whose glyph fills are recorded
let captureDepth = 0; // active live-capture renders; scratch canvases only capture while > 0
let P0 = null; // original CanvasRenderingContext2D methods

const mat = (m) => [m.a, m.b, m.c, m.d, m.e, m.f];
const plain = (ctx) => ctx.globalCompositeOperation === 'source-over' && (!ctx.filter || ctx.filter === 'none');
function push(cv, r) { let a = PENDING.get(cv); if (!a) { a = []; PENDING.set(cv, a); } a.push(r); }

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
  class RecPath2D extends OP { constructor(a) { super(a); if (typeof a === 'string') this.__d = a; } }
  globalThis.Path2D = RecPath2D;
  const P = CanvasRenderingContext2D.prototype;
  P0 = { fill: P.fill, stroke: P.stroke, drawImage: P.drawImage, getImageData: P.getImageData, putImageData: P.putImageData, createPattern: P.createPattern, clearRect: P.clearRect, fillRect: P.fillRect };
  P.fill = function (a, b) {
    if (a && a.__d !== undefined && CAP.has(this.canvas)) {
      if (typeof this.fillStyle === 'string' && plain(this)) {
        if (/[MLCQ]/i.test(a.__d)) push(this.canvas, { d: a.__d, m: mat(this.getTransform()), fill: this.fillStyle, alpha: this.globalAlpha, rule: b });
        return;
      }
    }
    return P0.fill.apply(this, arguments);
  };
  P.stroke = function (a) {
    if (a && a.__d !== undefined && CAP.has(this.canvas) && typeof this.strokeStyle === 'string' && plain(this) && !this.getLineDash().length) {
      if (/[MLCQ]/i.test(a.__d)) push(this.canvas, { d: a.__d, m: mat(this.getTransform()), stroke: this.strokeStyle, lw: this.lineWidth, alpha: this.globalAlpha });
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
        PENDING.delete(img);
        for (const q of recs) push(this.canvas, { ...q, m: mat(T.multiply(new DOMMatrix(q.m))), alpha: q.alpha * this.globalAlpha });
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
    PENDING.delete(c.canvas);
    if (captureDepth > 0) CAP.add(c.canvas); else CAP.delete(c.canvas);
    c.canvas.width = w; c.canvas.height = h;
  }
  destroy(c) {
    if (!c.canvas) throw new Error('Canvas is not specified');
    PENDING.delete(c.canvas); CAP.delete(c.canvas);
    c.canvas.width = 0; c.canvas.height = 0; c.canvas = null; c.context = null;
  }
}

export function beginCapture(canvas) { installGlyphCapture(); captureDepth++; if (P0) { CAP.add(canvas); PENDING.delete(canvas); } }
// the glyphs recorded on `canvas`, in its device pixels: [{ d, m, fill|stroke, lw, alpha, rule }]
export function endCapture(canvas) {
  captureDepth = Math.max(0, captureDepth - 1);
  const recs = PENDING.get(canvas) || [];
  PENDING.delete(canvas); CAP.delete(canvas);
  return recs;
}
export function isCaptureActive() { return captureDepth > 0; }

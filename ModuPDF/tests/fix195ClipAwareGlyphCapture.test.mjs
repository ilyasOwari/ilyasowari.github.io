import assert from 'node:assert/strict';

// Minimal Canvas2D + Path2D mock to exercise glyphCapture.js directly in Node
class MockPath2D {
  constructor(a) { this._src = a; }
  rect() {}
  moveTo() {}
  lineTo() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  arc() {}
  arcTo() {}
  ellipse() {}
  roundRect() {}
  addPath() {}
}

class MockCtx {
  constructor(canvas) {
    this.canvas = canvas;
    this.fillStyle = '#000000';
    this.strokeStyle = '#000000';
    this.lineWidth = 1;
    this.globalAlpha = 1;
    this.globalCompositeOperation = 'source-over';
    this.filter = 'none';
    this._m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    this._stack = [];
  }
  getTransform() { return { ...this._m }; }
  setTransform(a, b, c, d, e, f) { this._m = { a, b, c, d, e, f }; }
  transform(a, b, c, d, e, f) {
    const m = this._m;
    this._m = {
      a: m.a * a + m.c * b, b: m.b * a + m.d * b,
      c: m.a * c + m.c * d, d: m.b * c + m.d * d,
      e: m.a * e + m.c * f + m.e, f: m.b * e + m.d * f + m.f,
    };
  }
  getLineDash() { return []; }
  save() { this._stack.push({ ...this._m }); }
  restore() { if (this._stack.length) this._m = this._stack.pop(); }
  reset() { this._m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; this._stack = []; }
  beginPath() {}
  moveTo() {}
  lineTo() {}
  rect() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  arc() {}
  arcTo() {}
  ellipse() {}
  roundRect() {}
  clip() {}
  fill() {}
  stroke() {}
  drawImage() {}
  getImageData() {}
  putImageData() {}
  createPattern() {}
  clearRect() {}
  fillRect() {}
}

globalThis.Path2D = MockPath2D;
globalThis.CanvasRenderingContext2D = MockCtx;

const { beginCapture, endCapture } = await import('../src/engines/render/glyphCapture.js');
const { dropClippedAway } = await import('../src/engines/render/glyphGeom.js');

// Helper: square glyph path of given width/height in glyph space (e.g. 0..w, -h..0)
const boxPath = (w, h) => `M 0 0 L ${w} 0 L ${w} -${h} L 0 -${h} Z`;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('  PASS:', name);
}

test('Form XObject clip drops earlier clipped glyph colliding at exact same origin as visible glyph', () => {
  const canvas = { width: 595, height: 842 };
  const ctx = new MockCtx(canvas);
  beginCapture(canvas);

  // Form XObject #1: clipped to line 3 band [y: 80..95], draws 'F' shifted down to y=104 (OUTSIDE clip!)
  ctx.save();
  ctx.beginPath();
  ctx.rect(35, 80, 525, 15);
  ctx.clip();
  ctx.beginPath();
  ctx.setTransform(1, 0, 0, 1, 53.43, 104);
  const pathF = boxPath(6, 9);
  ctx.fill(new Path2D(pathF));
  ctx.restore();

  // Form XObject #2: clipped to line 4 band [y: 95..110], draws 'M' at y=104 (INSIDE clip!)
  ctx.save();
  ctx.beginPath();
  ctx.rect(35, 95, 525, 15);
  ctx.clip();
  ctx.beginPath();
  ctx.setTransform(1, 0, 0, 1, 53.43, 104);
  const pathM = boxPath(9, 9);
  ctx.fill(new Path2D(pathM));
  ctx.restore();

  const recs = endCapture(canvas);
  assert.equal(recs.length, 1, 'only the visible glyph inside its clip rect should be captured');
  assert.equal(recs[0].d, pathM, 'captured glyph must be visible M, not clipped F');
});

test('Path2D rect clip (ctx.clip(path2d)) filters out-of-clip glyphs', () => {
  const canvas = { width: 595, height: 842 };
  const ctx = new MockCtx(canvas);
  beginCapture(canvas);

  ctx.save();
  const clipPath = new Path2D();
  clipPath.rect(100, 200, 200, 20);
  ctx.clip(clipPath);

  ctx.setTransform(1, 0, 0, 1, 50, 215); // left of clip -> dropped
  ctx.fill(new Path2D(boxPath(8, 10)));

  ctx.setTransform(1, 0, 0, 1, 150, 215); // inside clip -> kept
  const inside = boxPath(8, 10);
  ctx.fill(new Path2D(inside));
  ctx.restore();

  const recs = endCapture(canvas);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].d, inside);
});

test('Nested save/clip/restore tightens inner clip and restores outer clip properly', () => {
  const canvas = { width: 595, height: 842 };
  const ctx = new MockCtx(canvas);
  beginCapture(canvas);

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, 300, 300); ctx.clip();

  ctx.save();
  ctx.beginPath(); ctx.rect(100, 100, 50, 50); ctx.clip();
  ctx.setTransform(1, 0, 0, 1, 200, 200); // outside inner clip, inside outer clip -> dropped
  ctx.fill(new Path2D(boxPath(8, 8)));
  ctx.restore();

  // Back to outer clip [0..300, 0..300]: (200, 200) must now be captured!
  ctx.setTransform(1, 0, 0, 1, 200, 200);
  const kept = boxPath(7, 7);
  ctx.fill(new Path2D(kept));
  ctx.restore();

  const recs = endCapture(canvas);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].d, kept);
});

test('Partially clipped glyph straddling clip edge is preserved (never falsely dropped)', () => {
  const canvas = { width: 595, height: 842 };
  const ctx = new MockCtx(canvas);
  beginCapture(canvas);

  ctx.save();
  ctx.beginPath(); ctx.rect(100, 100, 50, 20); ctx.clip();
  ctx.setTransform(1, 0, 0, 1, 96, 112); // x in [96..104] overlaps [100..150]
  const partial = boxPath(8, 10);
  ctx.fill(new Path2D(partial));
  ctx.restore();

  const recs = endCapture(canvas);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].d, partial);
});

test('dropClippedAway never lets a clipped letter hijack a visible space slot', () => {
  const an = {
    M: [1, 0, 0, 1, 0, 0],
    interp: {
      glyphs: [
        // Clipped-away 'e' at (62.3, 335)
        { x: 62.3, y: 335, uni: 'e', Tr: 0, bbox: { x0: 62.3, y0: 326, x1: 67.3, y1: 335 }, clip: { x0: 35, y0: 300, x1: 560, y1: 315 } },
        // Visible space ' ' at exact same origin (62.3, 335)
        { x: 62.3, y: 335, uni: ' ', Tr: 0, bbox: { x0: 62.3, y0: 326, x1: 65.0, y1: 335 }, clip: { x0: 35, y0: 320, x1: 560, y1: 340 } },
      ],
    },
  };
  const G = {
    scale: 1,
    recs: [
      { d: boxPath(5, 9), m: [1, 0, 0, 1, 62.3, 335], fill: '#000', alpha: 1 },
    ],
  };
  const out = dropClippedAway(G, an);
  assert.equal(out.recs.length, 0, 'clipped letter at a space origin must be dropped, not kept');
});

test('dropClippedAway matches colliding origins globally by closest glyph centre (not stream order)', () => {
  const an = {
    M: [1, 0, 0, 1, 0, 0],
    interp: {
      glyphs: [
        // Clipped narrow 'I' (width 3) earlier in stream at (53.43, 104)
        { x: 53.43, y: 104, uni: 'I', Tr: 0, bbox: { x0: 53.43, y0: 95, x1: 56.43, y1: 104 }, clip: { x0: 35, y0: 70, x1: 560, y1: 85 } },
        // Visible wide 'M' (width 11) later in stream at exact same origin (53.43, 104)
        { x: 53.43, y: 104, uni: 'M', Tr: 0, bbox: { x0: 53.43, y0: 95, x1: 64.43, y1: 104 }, clip: { x0: 35, y0: 90, x1: 560, y1: 110 } },
      ],
    },
  };
  const pathI = boxPath(3, 9);
  const pathM = boxPath(11, 9);
  const G = {
    scale: 1,
    recs: [
      // Clipped 'I' arrives FIRST in stream order
      { d: pathI, m: [1, 0, 0, 1, 53.43, 104], fill: '#000', alpha: 1 },
      // Visible 'M' arrives SECOND
      { d: pathM, m: [1, 0, 0, 1, 53.43, 104], fill: '#000', alpha: 1 },
    ],
  };
  const out = dropClippedAway(G, an);
  assert.equal(out.recs.length, 1);
  assert.equal(out.recs[0].d, pathM, 'closest-centre matching must keep visible M, not earlier clipped I');
});

console.log(`fix195ClipAwareGlyphCapture: ${passed}/${passed} passed`);

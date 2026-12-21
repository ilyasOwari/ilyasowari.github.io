import test from 'node:test';
import assert from 'node:assert/strict';
import { glyphCentre, assignGlyphs, dropInRects } from '../src/ui/workspace/glyphLayer.js';

// a 10x10 glyph outline drawn at device (x, y) with a 2 px/pt raster
const g = (x, y) => ({ d: 'M0 0L10 0L10 10L0 10Z', m: [1, 0, 0, 1, x, y], fill: '#000', alpha: 1 });

test('glyph centre is the outline centre in pt', () => {
  assert.deepEqual(glyphCentre(g(100, 40), 2), { x: 52.5, y: 22.5 });
});

// live text: every lifted glyph belongs to exactly one part (claimed once)
test('each glyph goes to the smallest part holding it; the rest stays on the page', () => {
  const big = { src: { x: 0, y: 0, w: 200, h: 200 } }, small = { src: { x: 40, y: 10, w: 30, h: 30 } };
  const G = { scale: 2, recs: [g(100, 40), g(20, 20), g(900, 900)] };
  const { own, rest } = assignGlyphs(G, [big, small]);
  assert.equal(own.get(small).length, 1);
  assert.equal(own.get(big).length, 1);
  assert.equal(rest.length, 1);
});

test('glyphs under a deleted / erased area are not shown on the page', () => {
  const recs = [g(100, 40), g(900, 900)];
  assert.equal(dropInRects(recs, 2, [{ x: 40, y: 10, w: 30, h: 30 }]).length, 1);
});

test('a glyph outline is moved into page units by its matrix', async () => {
  const { transformPath } = await import('../src/ui/workspace/glyphLayer.js');
  assert.equal(transformPath('M0 0L1 0Q1 1 0 1Z', [10, 0, 0, -10, 5, 20]).trim(), 'M5 20 L15 20 Q15 10 5 10 Z');
});

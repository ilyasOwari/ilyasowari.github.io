import test from 'node:test';
import assert from 'node:assert/strict';
import { inheritSiblingIndent } from '../src/engines/text/editSession.js';
import { healPieceEdges } from '../src/engines/render/pieceEdges.js';

const model = (indent, minLeft, lefts, pi) => ({
  indent, align: 'left', minLeft, paraLines: lefts.map((left) => ({ left, size: 12 })),
  paraIndent: pi.slice(), paras: lefts.map(() => ({ marker: false })),
});

test('a cluster that starts mid-paragraph inherits the sibling first-line indent', () => {
  const a = model(12.4, 75, [87.4, 87.4], [true, true]);
  const b = model(0, 75, [75, 87.4], [false, false]);
  inheritSiblingIndent([b], [a]);
  assert.equal(b.indent, 12.4);
  assert.deepEqual(b.paraIndent, [false, true]);
  assert.equal(b.paras[1].marker, true);
  assert.equal(b.paras[0].marker, false);
});

test('no sibling indent -> nothing changes', () => {
  const b = model(0, 75, [75, 87.4], [false, false]);
  inheritSiblingIndent([b], []);
  assert.equal(b.indent, 0);
});

test('healPieceEdges copies the next row/column outwards', () => {
  const w = 8, h = 8, data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const edge = i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1; data.set(edge ? [0, 0, 0, 10] : [200, 100, 50, 255], i * 4); }
  const ctx = { getImageData: () => ({ data }), putImageData() {} };
  healPieceEdges(ctx, w, h);
  assert.deepEqual([...data.slice(0, 4)], [200, 100, 50, 255]);
});

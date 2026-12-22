import test from 'node:test';
import assert from 'node:assert/strict';
import { coverCells, inkMask } from '../src/engines/story/storySplit.js';

const cells = (obj, gw = 10, gh = 10) => { const s = new Set(); coverCells(obj, gw, gh, (i) => s.add(i)); return s; };
const img = (extra = {}) => ({ kind: 'image', b: { x0: 2, y0: 2, x1: 6, y1: 6 }, ...extra });

test('fix47: an image without a mask owns its whole box (unchanged)', () => {
  assert.equal(cells(img()).size, 16);
});

test('fix47: a masked image owns only the cells where it shows something', () => {
  const ink = new Uint8Array(100);
  for (let y = 4; y < 6; y++) for (let x = 2; x < 6; x++) ink[y * 10 + x] = 1; // top half transparent
  const c = cells(img({ ink }));
  assert.equal(c.size, 8);
  assert.ok(!c.has(2 * 10 + 3) && c.has(4 * 10 + 3));
});

test('fix47: inkMask marks cells with any alpha (1 px per pt)', () => {
  const w = 4, h = 4, rgba = new Uint8ClampedArray(w * h * 4);
  rgba[(3 * w + 1) * 4 + 3] = 255;
  const m = inkMask(rgba, w, h, 4, 4);
  assert.equal(m[3 * 4 + 1], 1);
  assert.equal(m.reduce((a, v) => a + v, 0), 1);
});

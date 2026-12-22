import test from 'node:test';
import assert from 'node:assert/strict';
import { preprocessForOcr, inLogoUnsure } from '../src/engines/ocr/pageStructure.js';

const img = (W, H, paint) => {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const set = (x, y, v) => { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; };
  paint(set);
  return { data, width: W, height: H };
};

test('scan letters keep their soft grey fringe; plain light hatching is still cleaned', () => {
  // a soft scanned stroke: dark core (120) with a 2 px fringe of 190, then a hatching line (215) far away
  const im = img(60, 40, (set) => {
    for (let y = 5; y < 25; y++) { set(10, y, 120); for (const x of [8, 9, 11, 12]) set(x, y, 190); }
    for (let x = 30; x < 58; x++) set(x, 30, 215);
  });
  const out = preprocessForOcr(im, { px: 3, banners: [], hRules: [], vRules: [] });
  const at = (x, y) => out.data[(y * 60 + x) * 4];
  assert.equal(at(8, 10), 190, 'fringe 2 px from the core survives');
  assert.equal(at(10, 10), 120);
  assert.equal(at(40, 30), 255, 'isolated light hatching is wiped');
});

test('a word in a logo zone is dropped only when Tesseract is unsure', () => {
  const zones = [{ x0: 0, y0: 0, x1: 100, y1: 100 }];
  assert.equal(inLogoUnsure({ text: '14', confidence: 91, bbox: { x0: 10, y0: 10, x1: 30, y1: 20 } }, zones), false);
  assert.equal(inLogoUnsure({ text: 'xq', confidence: 40, bbox: { x0: 10, y0: 10, x1: 30, y1: 20 } }, zones), true);
  assert.equal(inLogoUnsure({ text: 'xq', confidence: 40, bbox: { x0: 200, y0: 10, x1: 230, y1: 20 } }, zones), false);
});

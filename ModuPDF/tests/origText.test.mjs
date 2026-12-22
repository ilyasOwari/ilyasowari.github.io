import test from 'node:test';
import assert from 'node:assert/strict';
import { origSig, origValid, origPdfOps } from '../src/engines/text/origText.js';
import { glyphRuns } from '../src/engines/render/glyphGeom.js';
import { plausibleEnclosure } from '../src/engines/story/storyHelpers.js';

const ins = () => ({ type: 'text', paras: [{ text: 'Hi' }], size: 10, font: 'Carlito-Bold.ttf', color: [0, 0, 0], align: 'left', maxW: 50 });

test('original-font outlines are shown only while the text is unedited', () => {
  const i = ins(); i.orig = { sig: origSig(i), runs: [{ d: 'M0 0L1 0L1 1Z', fill: '#000', alpha: 1 }] };
  assert.equal(origValid(i), true);
  i.paras = [{ text: 'Hello' }];
  assert.equal(origValid(i), false);
  const j = ins(); j.orig = { sig: origSig(j), runs: [{ d: 'M0 0Z', fill: '#000', alpha: 1 }] }; j.size = 12;
  assert.equal(origValid(j), false);
});

test('outlines become PDF path operators (quadratics as cubics)', () => {
  const i = ins(); i.orig = { sig: origSig(i), runs: [{ d: 'M0 0 L3 0 Q3 3 0 3 Z', fill: '#ff0000', alpha: 1 }] };
  const ops = origPdfOps(i, (h) => [255, 0, 0], (v) => String(Math.round(v * 100) / 100));
  assert.equal(ops.length, 1);
  assert.match(ops[0], /^q 1 0 0 rg 0 0 m 3 0 l 3 2 .* 0 3 c h f Q$/);
});

test('a tilted block is turned back: outlines are stored upright about the block centre', () => {
  const rec = { d: 'M0 0L10 0L10 10Z', m: [1, 0, 0, 1, 100, 100], fill: '#000', alpha: 1 };
  const [r] = glyphRuns([rec], 1, 0, 0, { deg: 90, cx: 100, cy: 100 });
  // the point (110,100) turned 90 deg about (100,100) lands on (100,110)
  assert.equal(r.d.trim(), 'M100 100 L100 110 L90 110 Z');
});

test('a frame much bigger than its text with the text off-centre is not a bubble', () => {
  const g = { b: { x0: 410, y0: 360, x1: 560, y1: 385 } };
  assert.equal(plausibleEnclosure({ bodyRect: { x: 405, y: 354, w: 180, h: 250 } }, g), false);
  assert.equal(plausibleEnclosure({ bodyRect: { x: 400, y: 350, w: 190, h: 60 } }, g), true);
});

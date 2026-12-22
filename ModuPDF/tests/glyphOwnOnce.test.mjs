import test from 'node:test';
import assert from 'node:assert/strict';
import { isolateForeignBlockGlyphs } from '../src/engines/segmentation/blockMerges.js';

const gl = (idx, x, y) => ({ idx, ucx: x, ucy: y });
const part = (kind, editable, x, y, w, h) => ({ kind, editable, src: { x, y, w, h } });

// a panel part and the text part inside it (same block) must not both draw the
// text (it looked bold on screen), and a graphic keeps word-art text no text part owns
test('every glyph is drawn by one part only; unowned text stays in its graphic', () => {
  const panel = part('box', true, 60, 360, 440, 360), para = part('text', true, 74, 630, 410, 70);
  const art = part('graphic', false, 60, 50, 170, 40);
  const blocks = [{ parts: [panel, para] }, { parts: [art] }];
  const glyphs = [gl(0, 100, 650), gl(1, 120, 650), gl(2, 90, 70)];
  const lines = [{ b: { x0: 90, y0: 640, x1: 300, y1: 660 }, glyphs: [glyphs[0], glyphs[1]] }];
  isolateForeignBlockGlyphs(blocks, lines, glyphs);
  assert.deepEqual(panel.removedG, [0, 1]);
  assert.equal(para.removedG, undefined);
  assert.equal(art.removedG, undefined);
});

// "Ready to Revise" word art on the header plates: one block with its plates
test('a glyph-only label on a locked drawing joins that drawing', async () => {
  const { labelsIntoDiagrams } = await import('../src/engines/segmentation/blockMerges.js');
  const plate = { kind: 'path', fill: true, b: { x0: 56, y0: 31, x1: 234, y1: 92 } };
  const gfx = [plate];
  const header = { _diagram: true, _diagramLocked: true, x: 54, y: 28, bw: 400, bh: 70, parts: [{ kind: 'graphic', src: { x: 54, y: 28, w: 400, h: 70 }, keep: [0], keepG: [] }] };
  const label = { kind: 'graphic', x: 63, y: 59, bw: 165, bh: 33, parts: [{ kind: 'graphic', editable: false, src: { x: 63, y: 59, w: 165, h: 33 } }] };
  const glyphs = [{ idx: 0, b: { x0: 70, y0: 62, x1: 80, y1: 80 } }, { idx: 1, b: { x0: 300, y0: 300, x1: 310, y1: 310 } }];
  const blocks = [label, header];
  labelsIntoDiagrams(blocks, gfx, glyphs);
  assert.equal(blocks.length, 1);
  assert.deepEqual(header.parts[0].keepG, [0]);
});

// seating-plan desk icon: desk and person came out as twin blocks with the same box
test('a second layer of the same drawing joins it; a small separate picture does not', async () => {
  const { labelsIntoDiagrams } = await import('../src/engines/segmentation/blockMerges.js');
  const desk = { kind: 'path', b: { x0: 910, y0: 1478, x1: 1129, y1: 1580 } };
  const person = { kind: 'path', b: { x0: 960, y0: 1540, x1: 1080, y1: 1641 } };
  const dot = { kind: 'path', b: { x0: 920, y0: 1485, x1: 930, y1: 1495 } };
  const host = () => ({ _diagram: true, _diagramLocked: true, x: 910, y: 1478, bw: 219, bh: 163, parts: [{ kind: 'graphic', src: { x: 910, y: 1478, w: 219, h: 163 }, keep: [0], keepG: [] }] });
  const blk = (x, y, w, h) => ({ kind: 'graphic', x, y, bw: w, bh: h, parts: [{ kind: 'graphic', editable: false, src: { x, y, w, h } }] });
  const h1 = host(), blocks = [blk(910, 1478, 219, 163), h1];
  labelsIntoDiagrams(blocks, [desk, person], []);
  assert.equal(blocks.length, 1);
  assert.deepEqual(h1.parts[0].keep, [0, 1]);
  const h2 = host(), b2 = [blk(915, 1480, 20, 20), h2];
  labelsIntoDiagrams(b2, [desk, null, dot], []);
  assert.equal(b2.length, 2);
});

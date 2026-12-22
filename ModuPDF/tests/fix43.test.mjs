import test from 'node:test';
import assert from 'node:assert/strict';
import { fitFactor, roomBelow, MIN_PT, unfitLines } from '../src/ui/modals/ae/aeFitRoom.js';
import { boxSideInset, alignedOx, shapeCurveInset } from '../src/engines/text/boxInset.js';
import { findTextBoxLinks } from '../src/engines/story/storyLinks.js';
import { expandLinked, isLinkSelection, unlinkBlocks, editTargets } from '../src/model/blockLinks.js';
import { pushFreeBelow } from '../src/model/photoOps.js';
import { detectLineStacks } from '../src/ui/modals/ae/aeLineStack.js';
import { pickRepeatRow } from '../src/ui/modals/ae/aeGrowBg.js';

test('fix43 item1: fit factor shrinks only when the room is exceeded, top fixed', () => {
  assert.equal(fitFactor(200, 10, 20), 1);
  const k = fitFactor(200, 90, 11);
  assert.ok(Math.abs((200 + 90) * k - (200 + 11)) < 1e-9);
  assert.equal(fitFactor(200, 900, 0, 0.6), 0.6, 'never below the readable floor');
  assert.ok(MIN_PT >= 6);
});

test('fix43 item1: room below = page bottom minus the lowest block under the area in its columns', () => {
  const T = {
    R: { x: 10, y: 100, w: 200, h: 100 }, ctx: { ids: ['a'] },
    page: { h: 842, blocks: [
      { id: 'a', x: 10, y: 100, bw: 200, bh: 100 },
      { id: 'b', x: 20, y: 300, bw: 50, bh: 100 }, // below, same column
      { id: 'c', x: 400, y: 700, bw: 50, bh: 100 }, // other column
    ] },
  };
  assert.equal(roomBelow(T), 842 - 8 - 400);
});

test('fix43 item1: undoing an incremental shrink restores the positions', () => {
  const ms = [{ _base: { y: 100 }, y: 100 }, { _base: { y: 120 }, y: 118 }];
  const st = { _fitK: 0.9 };
  unfitLines(ms, st);
  assert.ok(Math.abs(ms[1].y - 120) < 1e-9);
  assert.equal(st._fitK, 1);
});

test('fix43 item1: separately drawn lines with a uniform pitch form a stack; a repeatable row is found', () => {
  const mk = (i) => ({ id: 't' + i, type: 'text', x: 24, y: 100 + i * 18, w: 200, h: 12, _base: { x: 24, y: 100 + i * 18, w: 200, h: 12 } });
  const objs = [0, 1, 2, 3].map(mk);
  const st = detectLineStacks(objs, []);
  assert.equal(st.length, 1); assert.equal(st[0].length, 4);
  const w = 10, h = 20, px = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let x = 0; x < w; x++) { px[x * 4] = 0; px[((h - 1) * w + x) * 4] = 0; } // top/bottom borders
  const row = pickRepeatRow(px, w, h);
  assert.ok(row != null && row > 2 && row < h - 3);
});

test('fix43 item1: free blocks below a grown block are pushed down by the same amount', () => {
  const page = { h: 842, w: 595, blocks: [] };
  const b = { id: 'g', x: 10, y: 100, s: 1, bw: 200, bh: 150, parts: [] };
  const below = { id: 'x', free: true, x: 20, y: 230, s: 1, bw: 50, bh: 20, parts: [] };
  const side = { id: 'y', free: true, x: 400, y: 230, s: 1, bw: 50, bh: 20, parts: [] };
  page.blocks.push(b, below, side);
  const d = pushFreeBelow(page, b, { x: 10, y: 100, w: 200, h: 120 });
  assert.equal(d, 30); assert.equal(below.y, 260); assert.equal(side.y, 230);
});

test('fix43 item2: shape-aware inset - rectangles small, rounded more, pills / bubbles most', () => {
  const sz = 13;
  const rect = boxSideInset({ shape: 'sharp' }, 300, 40, 0, 300, sz);
  const round = boxSideInset({ shape: 'round' }, 300, 40, 0, 300, sz);
  const pill = boxSideInset({ shape: 'pill' }, 300, 40, 0, 300, sz);
  assert.ok(rect.l < round.l && round.l < pill.l);
  assert.equal(shapeCurveInset({ shape: 'bubble-l' }, 300, 80), 24);
  const ins = boxSideInset({ shape: 'round', r: 8 }, 300, 40, 0, 300, sz);
  assert.equal(alignedOx('left', 100, 300, ins), ins.l);
  assert.equal(alignedOx('right', 100, 300, ins), 300 - ins.r - 100);
  assert.ok(Math.abs(alignedOx('center', 100, 300, ins) - (ins.l + (300 - ins.l - ins.r - 100) / 2)) < 1e-9);
});

test('fix43 item4: a text is linked to its bubble only when that is near-certain', () => {
  const page = { w: 595, h: 842 };
  const img = (id, x, y, w, h, z = 0) => ({ id, x, y, bw: w, bh: h, s: 1, inserted: { type: 'image' }, _zOp: z });
  const txt = (id, x, y, w, h) => ({ id, x, y, bw: w, bh: h, s: 1, inserted: { type: 'text', paras: [{ text: id }] } });
  const scene = img('scene', 100, 600, 334, 203);
  const bubble = img('bub', 300, 740, 152, 62, 1);
  const t1 = txt('t1', 350, 760, 62, 29);
  const picture = img('pic', 50, 200, 160, 160);
  const label = txt('label', 90, 330, 55, 27);
  const pairs = findTextBoxLinks([scene, bubble, picture], [t1, label], page);
  assert.deepEqual(pairs.map(([t, b]) => [t.id, b.id]), [['t1', 'bub']]);
  // two close boxes around the text: not the sole candidate -> no link
  const twin = img('twin', 305, 745, 140, 55, 2);
  assert.equal(findTextBoxLinks([scene, bubble, twin], [t1], page).length, 0);
  // a second text inside the same box -> no link
  assert.equal(findTextBoxLinks([bubble], [t1, txt('t2', 320, 742, 40, 12)], page).length, 0);
  // a text that owns its box already is left alone
  const boxed = { ...t1, inserted: { ...t1.inserted, box: { fc: '#fff' } } };
  assert.equal(findTextBoxLinks([bubble], [boxed], page).length, 0);
});

test('fix43 item4: linked blocks select together, Çöz unlinks, Düzenle edits the text only', () => {
  const page = { blocks: [
    { id: 'p', _link: 'L1', inserted: { type: 'image' } },
    { id: 't', _link: 'L1', inserted: { type: 'text' } },
    { id: 'o', inserted: { type: 'text' } },
  ] };
  assert.deepEqual(expandLinked(page, ['t']).sort(), ['p', 't']);
  assert.deepEqual(expandLinked(page, ['o']), ['o']);
  assert.ok(isLinkSelection(page, page.blocks.slice(0, 2)));
  assert.deepEqual(editTargets(page, ['p', 't']), ['t']);
  assert.ok(unlinkBlocks(page, ['p', 't']));
  assert.deepEqual(expandLinked(page, ['t']), ['t']);
});

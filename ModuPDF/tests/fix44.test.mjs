// fix44: pictures that do not touch are separate pieces (also inside one
// locked element), a shape split by a later picture stays one shape, and a
// bubble's outline goes with its fill (the frame), not with the scene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitPieces } from '../src/engines/story/storySplit.js';
import { planPieces, pageObjects } from '../src/engines/story/storyPieces.js';
import { rectObj, discObj, paint } from './tools/splitFixture.mjs';

test('two round pictures of one element whose boxes touch but shapes do not are two pieces', () => {
  const w = 140, h = 140;
  const a = discObj(35, 35, 30, [200, 200, 200], 1), b = discObj(95, 95, 30, [150, 200, 230], 2);
  const onA = rectObj(25, 25, 45, 45, [220, 40, 40], 3); // drawn on circle a
  const objs = [a, b, onA];
  const { islands } = splitPieces(paint(w, h, objs), w, h, w, h, { objs, groups: [[0, 1, 2]] });
  assert.equal(islands.length, 2);
  assert.ok(islands.some((i) => i.x <= 6 && i.x + i.w <= 66), 'circle a with the object on it');
});

test('a shape cut in two by a later picture stays one piece', () => {
  const w = 120, h = 120;
  const disc = discObj(60, 60, 30, [230, 220, 190], 1);
  const band = rectObj(20, 50, 100, 70, [40, 90, 200], 2, 'image');
  const objs = [disc, band];
  const { islands } = splitPieces(paint(w, h, objs), w, h, w, h, { objs, groups: [], merge: false });
  assert.equal(islands.length, 2, 'the disc halves are one piece, the band another');
});

test('a scene element holding several bubbles: each outline joins its own fill, the figure stays apart', () => {
  const mk = (x0, y0, x1, y1, fill) => ({ kind: 'path', fill: fill || null, stroke: null, bbox: { x0, y0, x1, y1 },
    cmds: [{ op: 'M', pts: [x0, y0] }, { op: 'L', pts: [x1, y0] }, { op: 'L', pts: [x1, y1] }, { op: 'L', pts: [x0, y1] }, { op: 'Z', pts: [] }], fillRgb: [255, 255, 255] });
  const figure = mk(100, 100, 200, 300, true);
  const fill1 = mk(20, 40, 120, 90, true), ring1 = mk(19, 39, 121, 92, true);
  const fill2 = mk(180, 40, 280, 90, true), ring2 = mk(179, 39, 281, 92, true);
  const items = [figure, fill1, ring1, fill2, ring2];
  const gfx = items.map((item) => ({ item }));
  const an = { M: [1, 0, 0, 1, 0, 0], interp: { items }, atoms: { gfx },
    seg: { blocks: [{ _diagram: true, _diagramLocked: true, parts: [{ keep: [0, 1, 2, 3, 4] }] }] } };
  const textGroups = [{ b: { x0: 30, y0: 55, x1: 110, y1: 75 }, size: 10 }, { b: { x0: 190, y0: 55, x1: 270, y1: 75 }, size: 10 }];
  const plan = planPieces(an, pageObjects(an, 400, 400), { textGroups, pageW: 400, pageH: 400 });
  const opsOf = (P) => P.groups.map((g) => g.map((k) => P.objs[k].op).sort((x, y) => x - y).join(','));
  const B = opsOf(plan.frames);
  assert.ok(B.includes('1,2') && B.includes('3,4'), 'fill + outline per bubble: ' + B.join(' | '));
  assert.ok(plan.base.objs.some((o) => o.op === 0), 'the figure renders apart from the bubbles');
});

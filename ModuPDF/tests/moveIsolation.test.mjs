// Moving one block must never shift, resize or absorb any other block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePostEditCollisions, footprintSnapshot } from '../src/model/collisions.js';
import { planMove, applyMovePlan } from '../src/model/clamp.js';

const blk = (id, x, y, w, h, extra = {}) => ({ id, x, y, bw: w, bh: h, s: 1, parts: [{ id: id + 'p', dx: 0, dy: 0, dw: w, dh: h, kind: 'text' }], ...extra });
const pos = (page) => page.blocks.map((b) => [b.id, b.x, b.y]);

test('move: tightly stacked source lines that already touch are not pushed by an unrelated move', () => {
  const page = { id: 'p', w: 595, h: 842, blocks: [
    blk('A', 60, 60, 300, 200),
    blk('L1', 60, 400, 200, 17), blk('L2', 60, 416, 200, 17), blk('L3', 60, 432, 200, 17),
  ] };
  const pre = footprintSnapshot(page);
  const others = pos(page).filter(([id]) => id !== 'A');
  assert.ok(applyMovePlan(page, ['A'], planMove(page, ['A'], -18, 22)));
  resolvePostEditCollisions(page, { anchorIds: new Set(['A']), before: pre });
  assert.deepEqual(pos(page).filter(([id]) => id !== 'A'), others);
  const a = page.blocks[0];
  assert.deepEqual([a.x, a.y], [42, 82]);
});

test('move: a block that already overlaps its neighbour moves freely and does not dig deeper', () => {
  const page = { id: 'p', w: 595, h: 842, blocks: [blk('A', 60, 60, 300, 200), blk('B', 60, 258, 300, 40)] };
  const plan = planMove(page, ['A'], -10, -20);
  assert.deepEqual([plan.dx, plan.dy], [-10, -20]); // not flung across the page
  const down = planMove(page, ['A'], 0, 30);
  assert.ok(down.dy <= 0.5, 'may not sink further into B');
});

test('move: L-shaped block footprint = its parts, a neighbour in the notch is not a collision', () => {
  const L = { id: 'L', x: 40, y: 40, bw: 400, bh: 240, s: 1, parts: [
    { id: 'l1', dx: 0, dy: 0, dw: 400, dh: 80 }, { id: 'l2', dx: 0, dy: 80, dw: 140, dh: 160 },
  ] };
  const B = blk('B', 200, 140, 200, 100);
  const page = { id: 'p', w: 595, h: 842, blocks: [L, B] };
  const pre = footprintSnapshot(page);
  assert.ok(applyMovePlan(page, ['L'], planMove(page, ['L'], 0, 5)));
  resolvePostEditCollisions(page, { anchorIds: new Set(['L']), before: pre });
  assert.deepEqual([B.x, B.y], [200, 140]);
  assert.deepEqual([L.x, L.y], [40, 45]);
});

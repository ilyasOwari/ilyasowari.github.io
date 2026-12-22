// Resize never glues/drags neighbours; shrinking from a corner only moves that corner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planResize, applyResizePlan } from '../src/model/clamp.js';
import { computeResizeSnap } from '../src/ui/workspace/snapGuides.js';

const blk = (id, x, y, w, h, extra = {}) => ({ id, kind: 'group', x, y, s: 1, bw: w, bh: h, parts: [{ id: id + 'p', kind: 'image', dx: 0, dy: 0, dw: w, dh: h, sc: 1 }], ...extra });

test('shrink from the se corner works when the fixed top/left edges touch the page edge and a neighbour', () => {
  // A sits in the page corner and already overlaps B's left edge by 2pt (tight segmented parts)
  const page = { w: 595, h: 842, blocks: [blk('A', 0, 0, 200, 150), blk('B', 198, 0, 150, 150)] };
  const plan = planResize(page, 'A', 0.6, 'se');
  assert.ok(plan && !plan.unchanged, 'shrink is not refused');
  assert.equal(Math.round(plan.f * 100), 60);
  assert.deepEqual([plan.x, plan.y], [0, 0], 'top-left (fixed) corner stays put');
  applyResizePlan(page, plan);
  assert.deepEqual([page.blocks[1].x, page.blocks[1].y, page.blocks[1].s], [198, 0, 1], 'neighbour untouched');
});

test('growing a block never drags the close neighbour below it (no magnet)', () => {
  const page = { w: 595, h: 842, blocks: [blk('A', 50, 50, 200, 100), blk('B', 50, 152, 200, 100)] };
  const plan = planResize(page, 'A', 1.3, 'se');
  assert.equal(plan.push, 0);
  assert.deepEqual(plan.pushIds, []);
  applyResizePlan(page, plan);
  assert.equal(page.blocks[1].y, 152, 'neighbour stays where it was');
  // with the Mıknatıs (magnet) on the old push-down flow is still available
  const page2 = { w: 595, h: 842, blocks: [blk('A', 50, 50, 200, 100), blk('B', 50, 152, 200, 100)] };
  assert.ok(planResize(page2, 'A', 1.3, 'se', { push: true }).push > 0);
});

test('a block nested inside a picture can be resized inside it without moving the picture', () => {
  const page = { w: 595, h: 842, blocks: [blk('pic', 50, 50, 300, 300), blk('lbl', 100, 100, 60, 30)] };
  const grow = planResize(page, 'lbl', 1.5, 'se');
  assert.equal(Math.round(grow.f * 100), 150, 'grows freely inside its container');
  const shrink = planResize(page, 'lbl', 0.5, 'se');
  assert.equal(Math.round(shrink.f * 100), 50);
  const out = planResize(page, 'lbl', 6, 'se');
  assert.ok(out.f < 6 && out.x + out.w <= 350.5 && out.y + out.h <= 350.5, 'stops at the container edge');
  applyResizePlan(page, grow);
  assert.deepEqual([page.blocks[0].x, page.blocks[0].y, page.blocks[0].s], [50, 50, 1]);
});

test('resize snap ignores a close/nested neighbour (no "twin" sizing)', () => {
  // B's right edge is 3pt past A's: growing A by 1% would snap A onto B's size
  const page = { w: 595, h: 842, blocks: [blk('A', 50, 50, 200, 100), blk('B', 50, 152, 203, 100)] };
  const snap = computeResizeSnap(page, 'A', 1.005, 'se');
  assert.equal(snap.k, 1.005);
  assert.equal(snap.gx, null);
  // a far block still gives an alignment guide
  const far = { w: 595, h: 842, blocks: [blk('A', 50, 50, 200, 100), blk('C', 50, 400, 203, 100)] };
  assert.ok(computeResizeSnap(far, 'A', 1.005, 'se').gx);
});

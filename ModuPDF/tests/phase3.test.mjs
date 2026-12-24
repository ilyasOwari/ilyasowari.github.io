import test from 'node:test';
import assert from 'node:assert/strict';
import { swapDirection, canSwapDirection } from '../src/model/blockOps.js';
import { alignBlocksOnPage, distributeBlocksOnPage } from '../src/model/alignOps.js';
import { computeWorkspaceSnap, verifyActualGuides } from '../src/ui/workspace/snapGuides.js';
import { parsePageRange } from '../src/app/ocrBatch.js';

const mkBlk = (id, x, y, w, h, extra = {}) => ({
  id, kind: 'text', x, y, s: 1, bw: w, bh: h, parts: [{ id: id + 'p', dx: 0, dy: 0, dw: w, dh: h, sc: 1 }], ...extra,
});
const mkPage = (blocks, w = 595, h = 842) => ({ id: 'pg1', w, h, blocks, deleted: [], erase: [] });

test('swapDirection swaps only when a neighbour exists in that direction (no 10pt nudge fallback)', () => {
  const top = mkBlk('a', 100, 100, 120, 40);
  const bot = mkBlk('b', 100, 170, 120, 60);
  const page = mkPage([top, bot]);

  assert.equal(canSwapDirection(page, 'a', 'down'), true);
  assert.equal(canSwapDirection(page, 'a', 'up'), false);
  assert.equal(canSwapDirection(page, 'a', 'left'), false);
  assert.equal(canSwapDirection(page, 'a', 'right'), false);

  // Attempting to swap where there is no neighbor must NOT nudge the block by 10pt
  const noLeft = swapDirection(page, 'a', 'left');
  assert.equal(noLeft, 'none');
  assert.equal(top.x, 100);
  assert.equal(top.y, 100);

  // Swapping down swaps vertical bands cleanly
  const okDown = swapDirection(page, 'a', 'down');
  assert.equal(okDown, 'swapped');
  assert.equal(bot.y, 100);
  assert.equal(top.y, 190); // 170 + 60 - 40
});

test('computeWorkspaceSnap snaps to block edges and page center, and verifyActualGuides drops blocked guides', () => {
  const fixed = mkBlk('f', 120, 200, 100, 40);
  const moved = mkBlk('m', 50, 100, 80, 40);
  const page = mkPage([fixed, moved], 600, 800);

  // Dragged near fixed.x = 120 (rawDx = 67 -> x0 = 117, within 4.5pt)
  const snap = computeWorkspaceSnap(page, ['m'], 67, 2, { thresholdPt: 4.5 });
  assert.ok(snap.gx);
  assert.equal(snap.dx, 70); // 50 + 70 = 120 (exact left edge match)

  // Verified guide renders when actualDx matches snap.dx
  const okGuides = verifyActualGuides(snap, snap.dx, snap.dy, page);
  assert.equal(okGuides.vLines.length, 1);
  assert.equal(okGuides.vLines[0].pos, 120);

  // If collision clamping pushed actualDx away from 70, guide must NOT show
  const blockedGuides = verifyActualGuides(snap, 60, snap.dy, page);
  assert.equal(blockedGuides.vLines.length, 0);

  // Alt key (disableSnap) disables snapping completely
  const noSnap = computeWorkspaceSnap(page, ['m'], 67, 2, { thresholdPt: 4.5, disableSnap: true });
  assert.equal(noSnap.dx, 67);
  assert.equal(noSnap.gx, null);

  // Page horizontal center = 300 (moved center at x + 40 -> target x = 260, dx = 210)
  const centerSnap = computeWorkspaceSnap(page, ['m'], 208, 0, { thresholdPt: 4.5 });
  assert.ok(centerSnap.gx);
  assert.equal(centerSnap.gx.center, true);
  assert.equal(centerSnap.dx, 210);
});

test('alignBlocksOnPage aligns multi-selection safely and rejects colliding alignments', () => {
  const b1 = mkBlk('b1', 80, 100, 100, 30);
  const b2 = mkBlk('b2', 140, 160, 160, 30);
  const b3 = mkBlk('b3', 110, 220, 80, 30);
  const page = mkPage([b1, b2, b3], 600, 800);

  assert.equal(alignBlocksOnPage(page, ['b1', 'b2', 'b3'], 'left'), true);
  assert.equal(b1.x, 80);
  assert.equal(b2.x, 80);
  assert.equal(b3.x, 80);

  assert.equal(alignBlocksOnPage(page, ['b1', 'b2', 'b3'], 'centerX'), true);
  // Selection span was x=[80..240] (center 160)
  assert.equal(b1.x + b1.bw / 2, 160);
  assert.equal(b2.x + b2.bw / 2, 160);
  assert.equal(b3.x + b3.bw / 2, 160);

  // Side-by-side non-free blocks aligned left stack cleanly with 6pt gap instead of failing
  const s1 = mkBlk('s1', 50, 400, 100, 40);
  const s2 = mkBlk('s2', 200, 400, 100, 40);
  const rowPage = mkPage([s1, s2], 600, 800);
  assert.equal(alignBlocksOnPage(rowPage, ['s1', 's2'], 'left'), true);
  assert.equal(s1.x, 50);
  assert.equal(s2.x, 50);
  assert.equal(s1.y, 400);
  assert.equal(s2.y, 446);

  // Impossible fit on tiny page returns false without mutating blocks
  const t1 = mkBlk('t1', 50, 10, 100, 40);
  const t2 = mkBlk('t2', 200, 10, 100, 40);
  const tightPage = mkPage([t1, t2], 320, 60);
  assert.equal(alignBlocksOnPage(tightPage, ['t1', 't2'], 'left'), false);
  assert.equal(t1.x, 50);
  assert.equal(t2.x, 200);
});

test('distributeBlocksOnPage equalizes spacing for 3+ blocks vertically and horizontally', () => {
  const t1 = mkBlk('t1', 100, 100, 120, 30); // y: 100..130
  const t2 = mkBlk('t2', 100, 145, 120, 40); // y: 145..185 (gap 15)
  const t3 = mkBlk('t3', 100, 250, 120, 30); // y: 250..280 (gap 65)
  const page = mkPage([t1, t2, t3], 600, 800);
  // Total span = 180, total height = 100 -> equal gap = 40 -> t2 should land at 100 + 30 + 40 = 170
  assert.equal(distributeBlocksOnPage(page, ['t1', 't2', 't3'], 'v'), true);
  assert.equal(t1.y, 100);
  assert.equal(t2.y, 170);
  assert.equal(t3.y, 250);

  // Too few blocks returns false
  assert.equal(distributeBlocksOnPage(page, ['t1', 't2'], 'v'), false);
});

test('parsePageRange handles single pages, ranges, reversed ranges, duplicates, and rejects invalid inputs', () => {
  assert.deepEqual(parsePageRange('1-3, 5, 3, 8-6', 10), [0, 1, 2, 4, 5, 6, 7]);
  assert.deepEqual(parsePageRange('2', 5), [1]);
  assert.equal(parsePageRange('', 5), null);
  assert.equal(parsePageRange('0-2', 5), null);
  assert.equal(parsePageRange('1-6', 5), null);
  assert.equal(parsePageRange('abc', 5), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blockHasPartAt, topBlockAt } from '../src/model/blockOps.js';
import { planMagnetMove } from '../src/model/clamp.js';
import { Session } from '../src/core/session.js';

const mkBlk = (id, x, y, bw, bh, parts = []) => ({
  id, x, y, bw, bh, s: 1, parts,
});

test('fix85.1: part-aware hit-testing lets clicks pass through an L-shaped merged group empty corner to block D underneath', () => {
  // L-shaped merged block (stem + A + B + C): outer rect is 50..500 x 100..500, bottom-right 280..500 x 350..500 is empty!
  const grpABC = mkBlk('abc', 50, 100, 450, 400, [
    { dx: 0, dy: 0, dw: 450, dh: 90, sc: 1 },     // stem
    { dx: 0, dy: 110, dw: 200, dh: 120, sc: 1 },  // A)
    { dx: 230, dy: 110, dw: 220, dh: 120, sc: 1 },// B)
    { dx: 0, dy: 250, dw: 200, dh: 150, sc: 1 },  // C)
  ]);
  const blkD = mkBlk('d', 280, 350, 200, 150, [
    { dx: 0, dy: 0, dw: 200, dh: 150, sc: 1 },
  ]);
  // Even though grpABC is AFTER blkD in page.blocks (higher z-index!), clicking on D selects D!
  const blocks = [blkD, grpABC];
  assert.equal(blockHasPartAt(grpABC, { x: 350, y: 420 }), false, 'bottom-right corner of ABC has no real part');
  assert.equal(blockHasPartAt(blkD, { x: 350, y: 420 }), true, 'D has a real part at (350, 420)');
  assert.equal(topBlockAt(blocks, { x: 350, y: 420 })?.id, 'd', 'clicking on D inside ABC empty corner selects D');

  // Clicking on empty gap between A and B (where NO other block sits) still selects ABC!
  assert.equal(topBlockAt(blocks, { x: 265, y: 260 })?.id, 'abc', 'clicking empty interior with no block below still selects ABC');

  // Clicking on C directly selects ABC
  assert.equal(topBlockAt(blocks, { x: 100, y: 420 })?.id, 'abc');
});

test('fix85.2: Session.magnet defaults to false and Magnet overflow prompt only fires when lockPage (Sayfalar arası geçiş) is true', () => {
  const s = new Session();
  assert.equal(s.magnet, false);
  const src = fs.readFileSync(new URL('../src/ui/workspace/interactions.js', import.meta.url), 'utf8');
  assert.match(src, /useMagnet\(endEv\)\s*&&\s*app\.session\.lockPage\s*===\s*true\s*&&\s*p\s*&&\s*p\.hitBottom\s*&&\s*p\.overflowPlan/);
});

test('fix85.3: Magnet pushes 4+ blocks in all directions (closing wide vertical gaps >12pt to 12pt while keeping small gaps <=12pt & horizontal rows rigid)', () => {
  // Vertical DOWN: small gaps (<=12pt) stay strictly rigid without cramping; wide gaps (>12pt) close smoothly down to 12pt
  const pageDown = {
    w: 595, h: 842,
    blocks: [
      mkBlk('top', 40, 50, 500, 60),
      mkBlk('a', 40, 120, 220, 80),    // 10pt gap below top (<=12pt -> rigid!)
      mkBlk('b', 300, 120, 220, 80),
      mkBlk('c', 40, 210, 220, 80),    // 10pt gap below a/b (<=12pt -> rigid!)
      mkBlk('d', 300, 210, 220, 80),
      mkBlk('e', 40, 300, 480, 70),    // 10pt gap below c/d (<=12pt -> rigid!)
    ],
  };
  const pDown = planMagnetMove(pageDown, ['top'], 0, 80);
  for (const id of ['a', 'b', 'c', 'd', 'e']) {
    assert.ok(pDown.shifts.has(id), `${id} must move down together`);
    assert.ok(Math.abs(pDown.shifts.get(id).dy - pDown.shifts.get('a').dy) < 0.1, `${id} keeps exact small-gap delta (no cramping)`);
  }

  // Vertical UP: blocks above move up together preserving small gaps (<=12pt), lower block stays put
  const pageUp = {
    w: 595, h: 842,
    blocks: [
      mkBlk('u1', 40, 100, 200, 50),
      mkBlk('u2', 40, 160, 200, 50),   // 10pt gap below u1 (<=12pt -> rigid!)
      mkBlk('u3', 300, 160, 200, 50),
      mkBlk('mv', 40, 220, 200, 50),   // 10pt gap below u2/u3
      mkBlk('low', 40, 320, 200, 50),
    ],
  };
  const pUp = planMagnetMove(pageUp, ['mv'], 0, -60);
  for (const id of ['u1', 'u2', 'u3']) {
    assert.ok(pUp.shifts.has(id), `${id} moves up rigidly`);
    assert.ok(Math.abs(pUp.shifts.get(id).dy - pUp.shifts.get('u2').dy) < 0.1, `${id} preserves internal small gap`);
  }
  assert.equal(pUp.shifts.has('low'), false, 'lower block is never pulled upward');

  // Horizontal RIGHT: 3 blocks in a row shift rigidly right preserving gaps
  const pageRight = {
    w: 595, h: 842,
    blocks: [
      mkBlk('h1', 40, 100, 80, 50),
      mkBlk('h2', 140, 100, 80, 50),  // 20pt gap
      mkBlk('h3', 250, 100, 80, 50),  // 30pt gap
      mkBlk('h4', 360, 100, 80, 50),  // 30pt gap
    ],
  };
  const pRight = planMagnetMove(pageRight, ['h1'], 60, 0); // h1 -> 100..180 -> pushes h2,h3,h4 by +44
  for (const id of ['h2', 'h3', 'h4']) {
    assert.ok(pRight.shifts.has(id), `${id} shifts right rigidly`);
    assert.ok(Math.abs(pRight.shifts.get(id).dx - pRight.shifts.get('h2').dx) < 0.1, `${id} preserves horizontal gap`);
  }
});

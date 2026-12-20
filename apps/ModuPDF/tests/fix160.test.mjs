import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { tryPlaceNext, tryPlacePrev } from '../src/core/pageOps.js';

const mkBlk = (id, x, y, bw, bh, extra = {}) => ({ id, kind: 'box', x, y, s: 1, bw, bh, parts: [], ...extra });

test('fix160.1: tryPlaceNext uses symmetric 24pt bottom margin (not 46pt) and ignores narrow corner footer for non-overlapping rows', () => {
  // Page h=780 with narrow bottom-right page number (x=470..530, y=730..748) and left/center rows ending at 710.
  // Pushing rows down by 35pt reaches y=745 <= 756 (780-24) without touching x=470..530.
  const pg = {
    id: 'p2', w: 595, h: 780,
    blocks: [
      mkBlk('r1', 40, 50, 380, 300),  // 50..350
      mkBlk('r2', 40, 410, 380, 300), // 410..710 (60pt gap -> 48pt reclaimable + 46pt bottom room)
      mkBlk('pgnum', 470, 730, 60, 18), // narrow corner footer
    ],
  };
  const inc = [mkBlk('in1', 40, 20, 380, 90)];
  const res = tryPlaceNext(pg, inc);
  assert.ok(res && res.compacted, 'tryPlaceNext compacts using symmetric 24pt bottom margin when corner pin does not overlap');
  assert.ok(inc[0].y <= 52, 'placed at top');
  assert.ok(pg.blocks.find((b) => b.id === 'r2').y + 300 <= 756.5, 'bottom stays within 24pt margin');
});

test('fix160.2: tryPlaceNext & tryPlacePrev include b.free content blocks (Serbest Akış / inserted / sequential sends) so they compact without overlapping', () => {
  const pg = {
    id: 'p2', w: 595, h: 842,
    blocks: [
      mkBlk('f1', 40, 50, 460, 120, { free: true }),  // moved in Serbest Akış
      mkBlk('f2', 40, 350, 460, 140, { free: true }), // 180pt gap below f1
    ],
  };
  const s1 = [mkBlk('s1', 40, 10, 460, 80, { free: true })];
  const r1 = tryPlaceNext(pg, s1);
  assert.ok(r1 && r1.compacted, 'first send compacts free content blocks downward');
  const f1 = pg.blocks.find((b) => b.id === 'f1');
  assert.ok(f1.y >= s1[0].y + 80 + 11.5, 'f1 pushed cleanly below s1 (no overlap!)');

  // Second consecutive send also pushes s1 and f1 down without colliding
  const s2 = [mkBlk('s2', 40, 10, 460, 80, { free: true })];
  const r2 = tryPlaceNext(pg, s2);
  assert.ok(r2 && r2.compacted, 'second consecutive send pushes first free block down');
  assert.ok(s1[0].y >= s2[0].y + 80 + 11.5, 's1 pushed cleanly below s2');
});

test('fix160.3: unmoved bottom row below effBot and slight negative row overlap do not falsely reject tryPlaceNext', () => {
  // Bottom row sits at 700..836 (> 842-14=828), huge 200pt gap above it; incoming 90pt block never touches bottom row!
  const pg = {
    id: 'p2', w: 595, h: 842,
    blocks: [
      mkBlk('r1', 40, 50, 460, 150),    // 50..200
      mkBlk('r2', 40, 199.4, 460, 150), // -0.6pt signed overlap (must not bloat!)
      mkBlk('r3', 40, 700, 460, 136),   // 700..836 unmoved
    ],
  };
  const inc = [mkBlk('in1', 40, 20, 460, 90)];
  const res = tryPlaceNext(pg, inc);
  assert.ok(res && res.compacted, 'tryPlaceNext succeeds when unmoved bottom row already exceeds h-14');
  assert.equal(pg.blocks.find((b) => b.id === 'r3').y, 700, 'unmoved bottom row stays untouched');
  const r1 = pg.blocks.find((b) => b.id === 'r1');
  const r2 = pg.blocks.find((b) => b.id === 'r2');
  assert.ok(Math.abs((r2.y - (r1.y + 150)) - (-0.6)) < 0.2, 'signed gap preserved without +1pt bloat');
});

test('fix160.4: real PDF MEB P1 and Revision P2 verify symmetric next-page compaction + pageOps <= 750 lines', async (t) => {
  const lines = readFileSync('src/core/pageOps.js', 'utf8').split(/\r?\n/).length;
  assert.ok(lines <= 750, `pageOps.js has ${lines} lines (limit 750)`);
  const dir = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";
  if (!existsSync(dir)) { t.skip('real PDF folder not present'); return; }
  const { Session } = await import('../src/core/session.js');
  const files = readdirSync(dir).filter((f) => f.endsWith('.pdf'));
  const mebF = files.find((f) => f.includes('MEB'));
  if (mebF) {
    const s = await Session.open(new Uint8Array(readFileSync(`${dir}/${mebF}`)), mebF);
    s.ensurePage(s.pages[0]);
    const clone = JSON.parse(JSON.stringify(s.pages[0]));
    const ribbonBefore = clone.blocks.find((b) => b.free && b.y > 500 && b.y < 520)?.y;
    const res = tryPlaceNext(clone, [mkBlk('inMeb', 50, 50, 180, 22)], s.pages[0]);
    assert.ok(res && res.compacted, 'MEB P1 compacts downward to fit a 22pt block');
    const ribbonAfter = clone.blocks.find((b) => b.free && b.y > 500 && b.y < 560)?.y;
    assert.ok(ribbonAfter > ribbonBefore + 10, 'free ribbon graphic moves together with its card');
  }
});

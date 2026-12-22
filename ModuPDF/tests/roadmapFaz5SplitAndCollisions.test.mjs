import test from 'node:test';
import assert from 'node:assert/strict';
import { splitArea } from '../src/model/areaOps.js';
import { blockRect } from '../src/model/blockOps.js';
import { resolvePostEditCollisions } from '../src/model/collisions.js';
import { blockInk, snapCut, snapGlyphCutX } from '../src/core/cutSnap.js';
import { Controller } from '../src/core/controller.js';
import { History } from '../src/core/history.js';

function noPairwiseOverlap(blocks) {
  for (let i = 0; i < blocks.length; i++) {
    const a = blockRect(blocks[i]);
    for (let j = i + 1; j < blocks.length; j++) {
      const b = blockRect(blocks[j]);
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      assert.ok(ox <= 0.5 || oy <= 0.5, `blocks overlap: ${blocks[i].id} & ${blocks[j].id}`);
    }
  }
}

function liveGlyphIds(an, b) {
  const out = [];
  for (const p of b.parts || []) {
    if (!p.src) continue;
    const rm = new Set([...(p.removedG || []), ...((p.edit && p.edit.removeGlyphs) || [])]);
    for (const g of an.seg.glyphs) {
      const cx = (g.b.x0 + g.b.x1) / 2, cy = (g.b.y0 + g.b.y1) / 2;
      if (!rm.has(g.idx) && cx >= p.src.x && cx <= p.src.x + p.src.w && cy >= p.src.y && cy <= p.src.y + p.src.h) {
        out.push(g.idx);
      }
    }
  }
  return out;
}

function makeNativeTextFixture() {
  // 4-quadrant text block: top row & bottom row, left & right words
  const glyphs = [
    // Line 1 (y: 30..44): "SOL1" (x: 30..70) + "SAG1" (x: 130..170)
    { idx: 0, uni: 'S', b: { x0: 30, y0: 30, x1: 40, y1: 44 } },
    { idx: 1, uni: 'O', b: { x0: 40, y0: 30, x1: 50, y1: 44 } },
    { idx: 2, uni: 'L', b: { x0: 50, y0: 30, x1: 60, y1: 44 } },
    { idx: 3, uni: '1', b: { x0: 60, y0: 30, x1: 70, y1: 44 } },
    { idx: 4, uni: 'S', b: { x0: 130, y0: 30, x1: 140, y1: 44 } },
    { idx: 5, uni: 'A', b: { x0: 140, y0: 30, x1: 150, y1: 44 } },
    { idx: 6, uni: 'G', b: { x0: 150, y0: 30, x1: 160, y1: 44 } },
    { idx: 7, uni: '1', b: { x0: 160, y0: 30, x1: 170, y1: 44 } },
    // Line 2 (y: 70..84): "SOL2" (x: 30..70) + "SAG2" (x: 130..170)
    { idx: 8, uni: 'S', b: { x0: 30, y0: 70, x1: 40, y1: 84 } },
    { idx: 9, uni: 'O', b: { x0: 40, y0: 70, x1: 50, y1: 84 } },
    { idx: 10, uni: 'L', b: { x0: 50, y0: 70, x1: 60, y1: 84 } },
    { idx: 11, uni: '2', b: { x0: 60, y0: 70, x1: 70, y1: 84 } },
    { idx: 12, uni: 'S', b: { x0: 130, y0: 70, x1: 140, y1: 84 } },
    { idx: 13, uni: 'A', b: { x0: 140, y0: 70, x1: 150, y1: 84 } },
    { idx: 14, uni: 'G', b: { x0: 150, y0: 70, x1: 160, y1: 84 } },
    { idx: 15, uni: '2', b: { x0: 160, y0: 70, x1: 170, y1: 84 } },
  ];
  const an = {
    atoms: { gfx: [] },
    seg: {
      glyphs,
      textAtoms: [
        { b: { x0: 30, y0: 30, x1: 170, y1: 44 }, glyphs: glyphs.slice(0, 8) },
        { b: { x0: 30, y0: 70, x1: 170, y1: 84 }, glyphs: glyphs.slice(8, 16) },
      ],
    },
  };
  const blk = {
    id: 'b1', kind: 'text', x: 20, y: 20, bw: 160, bh: 80, s: 1,
    parts: [{ id: 'p1', obj: 'text', src: { x: 20, y: 20, w: 160, h: 80 }, dx: 0, dy: 0, dw: 160, dh: 80, sc: 1 }],
  };
  const page = { id: 'pg1', srcIndex: 0, w: 595, h: 842, blocks: [blk], deleted: [], erase: [] };
  const session = { analysis: () => an };
  return { an, blk, page, session, glyphs };
}

test('Faz 5 (a): single-click ┼ cross split produces 4 disjoint blocks without losing any text', () => {
  const { an, blk, page, session, glyphs } = makeNativeTextFixture();
  const res = splitArea(page, { mode: 'cross', cutX: 100, cutY: 57, blockId: blk.id }, session);

  assert.equal(res.ok, true);
  assert.equal(page.blocks.length, 4);
  noPairwiseOverlap(page.blocks);

  const kept = page.blocks.flatMap((b) => liveGlyphIds(an, b));
  assert.equal(kept.length, glyphs.length, 'no duplicate or lost glyphs');
  assert.deepEqual([...new Set(kept)].sort((a, b) => a - b), glyphs.map((g) => g.idx));
});

test('Faz 5 (b): mid-line split snaps to clean glyph boundary with zero lost/duplicated characters; between lines snaps to exact middle', () => {
  const word = 'Merhaba';
  const glyphs = [...word].map((ch, idx) => ({
    idx,
    uni: ch,
    b: { x0: 30 + idx * 10, y0: 40, x1: 40 + idx * 10, y1: 54 },
  }));
  const an = {
    atoms: { gfx: [] },
    seg: {
      glyphs,
      textAtoms: [
        { b: { x0: 30, y0: 40, x1: 100, y1: 54 }, glyphs },
        { b: { x0: 30, y0: 70, x1: 100, y1: 84 }, glyphs: [{ idx: 99, uni: 'X', b: { x0: 30, y0: 70, x1: 40, y1: 84 } }] },
      ],
    },
  };
  const blk = {
    id: 'bw1', kind: 'text', x: 20, y: 30, bw: 100, bh: 70, s: 1,
    parts: [{ id: 'pw1', obj: 'text', src: { x: 20, y: 30, w: 100, h: 70 }, dx: 0, dy: 0, dw: 100, dh: 70, sc: 1 }],
  };
  const page = { id: 'p_mid', srcIndex: 0, w: 595, h: 842, blocks: [blk], deleted: [], erase: [] };
  const session = { analysis: () => an };
  const ink = blockInk(session, page, blk);

  // Between line 1 (40..54 -> padded to 54.5) and line 2 (70..84 -> padded to 69.5): exact midpoint is 62
  const midY = snapCut(ink, 'h', 60, 20, 120, 30, 100);
  assert.equal(midY, 62);

  // Outside lines stays completely free
  assert.equal(snapGlyphCutX(ink, 112, 30, 100), 112);

  // Cut aimed inside glyph 'h' [60..70] (index 3) at x = 62 -> snaps to boundary x = 60 ('Mer' | 'haba')
  const snappedX = snapGlyphCutX(ink, 62, 30, 100, 21, 119, { focusY: 47 });
  assert.equal(snappedX, 60);

  const res = splitArea(page, { x: 62, y: 29, w: 59, h: 72, clickY: 47 }, session);
  assert.equal(res.ok, true);
  assert.equal(page.blocks.length, 2);

  const line1Blocks = page.blocks
    .map((b) => glyphs.filter((g) => liveGlyphIds(an, b).includes(g.idx)).map((g) => g.uni).join(''))
    .sort();
  assert.deepEqual(line1Blocks.sort(), ['Mer', 'haba'].sort());
});

test('Faz 5 (c): box separation extracts interior block and splits surroundings into 2-4 disjoint pieces', () => {
  // Center box inside [20, 20, 160, 80] -> 1 extracted + 4 surrounding = 5 non-overlapping blocks
  const fCenter = makeNativeTextFixture();
  const res4 = splitArea(fCenter.page, { x: 80, y: 48, w: 40, h: 20, boxSeparate: true }, fCenter.session);
  assert.equal(res4.ok, true);
  assert.equal(res4.surroundingIds.length, 4);
  assert.equal(fCenter.page.blocks.length, 5);
  noPairwiseOverlap(fCenter.page.blocks);

  // Corner box inside [20, 20, 160, 80] -> 1 extracted + 2 surrounding = 3 non-overlapping blocks
  const fCorner = makeNativeTextFixture();
  const res2 = splitArea(fCorner.page, { x: 110, y: 20, w: 70, h: 38, boxSeparate: true }, fCorner.session);
  assert.equal(res2.ok, true);
  assert.equal(res2.surroundingIds.length, 2);
  assert.equal(fCorner.page.blocks.length, 3);
  noPairwiseOverlap(fCorner.page.blocks);
  const keptCorner = fCorner.page.blocks.flatMap((b) => liveGlyphIds(fCorner.an, b));
  assert.deepEqual([...new Set(keptCorner)].sort((a, b) => a - b), fCorner.glyphs.map((g) => g.idx));
});

test('Faz 5 (d): collision shield separates overlapping blocks and one-step undo restores exact positions', () => {
  const b1 = { id: 'b1', kind: 'text', x: 50, y: 100, s: 1, bw: 200, bh: 60, parts: [] };
  const b2 = { id: 'b2', kind: 'table', x: 50, y: 170, s: 1, bw: 200, bh: 60, parts: [] };
  const diag = { id: 'dg', kind: 'image', x: 50, y: 110, s: 1, bw: 200, bh: 120, _diagram: true, parts: [] };
  const pg = { id: 'pg1', srcIndex: null, w: 595, h: 842, blocks: [diag, b1, b2], deleted: [], erase: [], whiteBg: false, version: 0 };
  const session = {
    pages: [pg],
    history: new History(),
    selection: { pageId: 'pg1', ids: new Set(['b1']) },
    ensurePage(p) { return p; },
    pageById(id) { return this.pages.find((x) => x.id === id); },
  };
  const ctrl = new Controller(session, { emit() {} });

  // Edit grows b1 downward into b2 (y=100..210 overlapping b2 at y=170)
  ctrl.commit(pg, 'layout', (p) => {
    const blk1 = p.blocks.find((x) => x.id === 'b1');
    blk1.bh = 110;
    return true;
  });

  const after1 = pg.blocks.find((x) => x.id === 'b1');
  const after2 = pg.blocks.find((x) => x.id === 'b2');
  const afterDiag = pg.blocks.find((x) => x.id === 'dg');
  assert.ok(after2.y >= after1.y + after1.bh, `b2 (${after2.y}) must be pushed below grown b1 (${after1.y + after1.bh})`);
  assert.ok(after2.y + after2.bh <= pg.h, 'never pushed off bottom of page');
  assert.equal(afterDiag.y, 110, '_diagram must stay excluded from collision pushes');

  // Single undo restores both blocks to their exact pre-edit positions and dimensions
  assert.equal(ctrl.undo(), true);
  assert.equal(pg.blocks.find((x) => x.id === 'b1').bh, 60);
  assert.equal(pg.blocks.find((x) => x.id === 'b2').y, 170);

  // Near-bottom edge guard: resolvePostEditCollisions never pushes a block past page.h
  const bot1 = { id: 'x1', kind: 'text', x: 40, y: 740, s: 1, bw: 180, bh: 60, parts: [] };
  const bot2 = { id: 'x2', kind: 'text', x: 40, y: 790, s: 1, bw: 180, bh: 48, parts: [] };
  const botPg = { id: 'pb', w: 595, h: 842, blocks: [bot1, bot2] };
  resolvePostEditCollisions(botPg, { anchorIds: ['x1'] });
  assert.ok(bot2.y + bot2.bh <= botPg.h - 4 + 0.01);
  assert.ok(bot1.y + bot1.bh <= bot2.y + 0.01 || Math.abs(bot2.x - bot1.x) >= 180);
});

import { planResize, applyResizePlan } from '../src/model/clamp.js';
test('Faz 5 (e): free object grown to full page moves no other block', () => {
  const a = { id: 'a', kind: 'text', x: 50, y: 300, s: 1, bw: 200, bh: 60, parts: [] };
  const f = { id: 'f', kind: 'inserted', free: true, x: 100, y: 100, s: 1, bw: 100, bh: 100, parts: [], inserted: { type: 'image', imgId: 'i' } };
  const pg = { id: 'p', w: 595, h: 842, blocks: [a, f] };
  const plan = planResize(pg, 'f', 20, 'se');
  assert.equal(plan.pushIds.length, 0);
  applyResizePlan(pg, plan, true);
  assert.equal(a.y, 300); assert.equal(a.x, 50);
  resolvePostEditCollisions(pg, { anchorIds: new Set(['f']) });
  assert.equal(a.y, 300);
});

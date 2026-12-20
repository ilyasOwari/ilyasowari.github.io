import test from 'node:test';
import assert from 'node:assert/strict';
import { alignBlocksOnPage, canAlignBlocksOnPage } from '../src/model/alignOps.js';
import { computeResizeSnap, verifyResizeGuides } from '../src/ui/workspace/snapGuides.js';
import { blockMenuItems, alignMenuItems } from '../src/ui/workspace/contextMenu.js';
import { blockRect } from '../src/model/blockOps.js';

const mkBlk = (id, x, y, bw, bh, extra = {}) => ({ id, x, y, bw, bh, s: 1, free: false, parts: [], ...extra });
const mkPage = (blocks, w = 595, h = 842) => ({ id: 'pg1', srcIndex: null, w, h, blocks, deleted: [], erase: [] });

test('equalizeGrid unifies card sizes and aligns a staggered 2x3 visual grid (Screenshot 1)', () => {
  const c1 = mkBlk('c1', 35, 95, 140, 100, { inserted: { type: 'image' } });
  const c2 = mkBlk('c2', 200, 104, 165, 118, { inserted: { type: 'image' } });
  const c3 = mkBlk('c3', 385, 98, 150, 106, { inserted: { type: 'image' } });
  const c4 = mkBlk('c4', 42, 238, 155, 112, { inserted: { type: 'image' } });
  const c5 = mkBlk('c5', 212, 245, 138, 96, { inserted: { type: 'image' } });
  const c6 = mkBlk('c6', 390, 232, 162, 114, { inserted: { type: 'image' } });
  const pg = mkPage([c1, c2, c3, c4, c5, c6]);

  assert.equal(alignBlocksOnPage(pg, ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'], 'equalizeGrid'), true);

  const rs = [c1, c2, c3, c4, c5, c6].map(blockRect);
  for (let i = 1; i < rs.length; i++) {
    assert.ok(Math.abs(rs[i].w - rs[0].w) < 0.5, 'all widths equalized');
    assert.ok(Math.abs(rs[i].h - rs[0].h) < 0.5, 'all heights equalized');
  }
  // Row 1 aligned at same Y, Row 2 aligned at same Y, Columns aligned at same X
  assert.ok(Math.abs(c1.y - c2.y) < 0.5 && Math.abs(c2.y - c3.y) < 0.5);
  assert.ok(Math.abs(c4.y - c5.y) < 0.5 && Math.abs(c5.y - c6.y) < 0.5);
  assert.ok(Math.abs(c1.x - c4.x) < 0.5 && Math.abs(c2.x - c5.x) < 0.5 && Math.abs(c3.x - c6.x) < 0.5);
  // Running a second time is a no-op
  assert.equal(alignBlocksOnPage(pg, ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'], 'equalizeGrid'), 'noop');
});

test('canAlignBlocksOnPage enables reflow when blocks fit and disables when page bounds are exceeded', () => {
  // Narrow vertical column: both rowAlign (reflow side-by-side) and colAlign are enabled
  const v1 = mkBlk('v1', 100, 100, 120, 40);
  const v2 = mkBlk('v2', 118, 160, 120, 40);
  const colMenu = alignMenuItems(mkPage([v1, v2]), ['v1', 'v2']);
  assert.equal(colMenu.find((m) => m.cmd === 'align:rowAlign').disabled, false);
  assert.equal(colMenu.find((m) => m.cmd === 'align:colAlign').disabled, false);

  // Wide vertical column: cannot fit side-by-side on 595pt page -> rowAlign disabled
  const w1 = mkBlk('w1', 50, 100, 340, 40);
  const w2 = mkBlk('w2', 50, 160, 340, 40);
  const wideMenu = alignMenuItems(mkPage([w1, w2]), ['w1', 'w2']);
  assert.equal(wideMenu.find((m) => m.cmd === 'align:rowAlign').disabled, true);

  // Short horizontal row: colAlign (reflow vertically) enabled
  const centered = mkBlk('cen', (595 - 120) / 2, 100, 120, 40);
  const h2 = mkBlk('h2', 400, 100, 120, 40);
  const rowMenu = alignMenuItems(mkPage([centered, h2]), ['h2', 'cen']);
  assert.equal(rowMenu.find((m) => m.cmd === 'align:colAlign').disabled, false);

  // Tall horizontal row: cannot stack vertically on 842pt page -> colAlign disabled
  const t1 = mkBlk('t1', 50, 100, 120, 450);
  const t2 = mkBlk('t2', 200, 100, 120, 450);
  const tallMenu = alignMenuItems(mkPage([t1, t2]), ['t1', 't2']);
  assert.equal(tallMenu.find((m) => m.cmd === 'align:colAlign').disabled, true);
});

test('computeResizeSnap & verifyResizeGuides snap image bottom/side edges to neighbor blocks', () => {
  const target = mkBlk('t', 50, 100, 100, 100);
  const neighbor = mkBlk('n', 200, 100, 100, 140); // bottom at y = 240
  const pg = mkPage([target, neighbor]);

  // Raw k = 1.38 puts bottom at y = 238 -> within 4.5pt of neighbor bottom (240)
  const snap = computeResizeSnap(pg, 't', 1.38, 's');
  assert.ok(Math.abs(snap.k - 1.4) < 1e-6, 'snaps scale cleanly to match neighbor bottom 240');

  const noSnap = computeResizeSnap(pg, 't', 1.38, 's', { disableSnap: true });
  assert.equal(noSnap.k, 1.38);

  const guides = verifyResizeGuides(pg, 't', { x: 50, y: 100, w: 140, h: 140 }, 'se');
  assert.ok(guides.hLines.some((l) => Math.abs(l.pos - 240) < 0.5), 'shows pink horizontal bottom guide at 240');
});

test('blockMenuItems renders exact updated block menu and empty-space smart paste state', () => {
  const b1 = mkBlk('b1', 50, 50, 100, 40);
  const b2 = mkBlk('b2', 200, 50, 100, 40);
  const pg = mkPage([b1, b2]);
  const mkApp = (ids) => ({
    session: { pages: [pg], selection: { pageId: pg.id, ids: new Set(ids) } },
    selBlocks: () => ids.map((id) => pg.blocks.find((x) => x.id === id)).filter(Boolean),
    cmdState: () => ({ enabled: true }),
  });

  // Single block: compact top bar [Kes, Kopyala, Yapıştır] + 3 groups
  const singleRaw = blockMenuItems(mkApp(['b1']), pg, true, { canPaste: true }).filter((x) => x !== '-');
  assert.equal(singleRaw[0].type, 'bar');
  assert.deepEqual(singleRaw[0].items.map((x) => x.cmd), ['cut', 'copy', 'pasteHere']);
  const single = singleRaw.slice(1);
  assert.deepEqual(single.map((x) => x.cmd || x.label), ['makeFree', 'toPrevPage', 'toNextPage', 'tiltMode', 'tool:split', 'ctxCrop', 'Katman', 'Arka planı kaldır', 'bgPin']); // fix134
  assert.equal(single.find((x) => x.cmd === 'tiltMode').label, 'Döndür');
  assert.equal(single.find((x) => x.label === 'Katman').disabled, true, 'Katman disabled when block is not free');
  pg.blocks[0].free = true;
  const singleFree = blockMenuItems(mkApp(['b1']), pg, true).filter((x) => x !== '-').slice(1);
  assert.equal(singleFree.find((x) => x.label === 'Katman').disabled, false, 'Katman enabled for free/Story blocks in any PDF');
  pg.blocks[0].free = false;

  // Multi block (fix134): no merge/ungroup (kept on Ribbon only), and no Hizala in right-click menu
  const multi = blockMenuItems(mkApp(['b1', 'b2']), pg, true).filter((x) => x !== '-');
  assert.ok(!multi.some((x) => x.cmd === 'merge'));
  assert.ok(!multi.some((x) => x.cmd === 'ungroup'));
  assert.ok(!multi.some((x) => x.label && x.label.includes('Hizala')));

  // Empty space: "Tüm sayfayı seç" + disabled paste when nothing copied, enabled when canPaste=true
  const emptyOff = blockMenuItems(mkApp([]), pg, false, { canPaste: false });
  assert.equal(emptyOff[0].label, 'Tüm sayfayı seç');
  assert.equal(emptyOff.at(-1).cmd, 'pasteGuided');
  assert.equal(emptyOff.at(-1).disabled, true);

  const emptyOn = blockMenuItems(mkApp([]), pg, false, { canPaste: true });
  assert.equal(emptyOn.at(-1).disabled, false);
});

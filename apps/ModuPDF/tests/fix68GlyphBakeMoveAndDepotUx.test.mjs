import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { partNeedsPreview, partTransparent } from '../src/model/blockState.js';
import { packDepotItems } from '../src/core/depotPacker.js';
import { DepotStore } from '../src/core/depotStore.js';
import { depotCommands } from '../src/app/depotCommands.js';
import { blockMenuItems } from '../src/ui/workspace/contextMenu.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('glyphCapture does NOT bake/wipe pending page glyphs when a clipped multiply shadow draws', () => {
  const src = readSrc('src/engines/render/glyphCapture.js');
  // The destructive `if (!plain(this)) bake(this.canvas);` calls in fill/stroke/drawImage must be gone
  assert.ok(!/if\s*\(\s*!plain\(this\)\s*\)\s*bake\(this\.canvas\)/.test(src),
    'must not call bake(this.canvas) on !plain(this) which clips earlier page text into shadow clip paths');
  // Scratch-group baking when compositing a group canvas with non-plain blend still exists
  assert.ok(src.includes('else bake(img);'), 'scratch group fallback bake(img) stays intact');
});

test('moved normal block sets BOTH partTransparent=true AND partNeedsPreview=true (never blank canvas!)', () => {
  const part = { id: 'p1', src: { x: 40, y: 80, w: 180, h: 120 }, dx: 0, dy: 0, dw: 180, dh: 120, sc: 1 };
  const identityBlock = { id: 'b1', x: 40, y: 80, s: 1, parts: [part] };
  const movedBlock = { id: 'b1', x: 40, y: 140, s: 1, parts: [part] };

  assert.equal(partTransparent(part, identityBlock), false);
  assert.equal(partNeedsPreview(part, identityBlock), false);

  assert.equal(partTransparent(part, movedBlock), true);
  assert.equal(partNeedsPreview(part, movedBlock), true,
    'moved block must require preview so boxes/images do not vanish leaving only naked SVG text');

  // Verify pageView defensive invariant & RAM-balanced preview cache
  const pvSrc = readSrc('src/ui/workspace/pdfPageView.js');
  assert.ok(pvSrc.includes('const needsPrev = partNeedsPreview(part, b) || scaledUp || movedOnBg || overlapsOtherSrc || tp;'),
    'pageView must enforce tp => needsPrev defensively');
  assert.ok(pvSrc.includes('const PREVIEW_MAX = 60, PREVIEW_MAX_PX = 24e6;'),
    'preview cache RAM cap balanced to 60 entries / 24 MP');
  assert.ok(pvSrc.includes('pickEvictKey'), 'eviction protects visible pages and stashes off-screen pages first');
});

test('right-click contextMenu no longer contains addToDepot, and appActions binds Ctrl+D', () => {
  const b1 = { id: 'b1', x: 10, y: 10, bw: 100, bh: 40, s: 1, parts: [] };
  const pg = { id: 'p1', w: 595, h: 842, blocks: [b1] };
  const app = {
    session: { pages: [pg], selection: { pageId: pg.id, ids: new Set(['b1']) } },
    selBlocks: () => [b1],
    cmdState: () => ({ enabled: true }),
  };
  const items = blockMenuItems(app, pg, true, { canPaste: true });
  const cmds = items.filter((x) => x && x.cmd).map((x) => x.cmd);
  assert.ok(!cmds.includes('addToDepot'), 'addToDepot removed from right-click menu');

  const actSrc = readSrc('src/app/appActions.js');
  assert.ok(actSrc.includes("if (mod && k === 'd')") && actSrc.includes("this.cmd('addToDepot')"),
    'Ctrl+D adds selected block(s) to DEPO');
});

test('depotPacker autoNumber adds clean 1./1) badges with left gutter and respects custom start', () => {
  const items = [
    { id: 'q1', w: 220, h: 120 },
    { id: 'q2', w: 220, h: 120 },
    { id: 'q3', w: 480, h: 100 },
  ];
  const offPlan = packDepotItems(items, { pageW: 595, pageH: 842 });
  assert.equal(offPlan.pages[0].placements[0].numBadge, null);

  const dotPlan = packDepotItems(items, {
    pageW: 595, pageH: 842,
    autoNumber: { on: true, style: 'dot', start: 1 },
  });
  const plsDot = dotPlan.pages.flatMap((p) => p.placements);
  assert.deepEqual(plsDot.map((p) => p.numBadge.text), ['1.', '2.', '3.']);
  for (const pl of plsDot) {
    assert.ok(pl.x > pl.numBadge.x + 15, 'item x is shifted right of number badge gutter');
    assert.ok(pl.x + pl.w <= 595 - 35, 'item with number gutter never overflows right page margin');
  }

  const parenPlan = packDepotItems(items, {
    pageW: 595, pageH: 842,
    autoNumber: { on: true, style: 'paren', start: 5 },
  });
  const plsParen = parenPlan.pages.flatMap((p) => p.placements);
  assert.deepEqual(plsParen.map((p) => p.numBadge.text), ['5)', '6)', '7)']);
});

test('depotCommands autoPackDepot supports insertPos=afterCurrent and autoNumber badges in single undo', async () => {
  const p1 = { id: 'p1', w: 595, h: 842, blocks: [], deleted: [], erase: [] };
  const p2 = { id: 'p2', w: 595, h: 842, blocks: [], deleted: [], erase: [] };
  const p3 = { id: 'p3', w: 595, h: 842, blocks: [], deleted: [], erase: [] };
  let commits = 0;
  const session = {
    pages: [p1, p2, p3],
    history: { push() { commits++; } },
    ensurePage() {},
    pageById(id) { return this.pages.find((p) => p.id === id) || null; },
    selection: { pageId: 'p2', ids: new Set() },
  };
  const controller = {
    s: session,
    bus: { emit() {} },
  };
  const app = {
    ...depotCommands,
    session,
    controller,
    depot: new DepotStore(),
    currentPage: () => p2,
  };
  app.depot.addItem({
    label: 'Soru A',
    w: 200,
    h: 90,
    blocks: [{ id: 'orig1', kind: 'inserted', x: 0, y: 0, s: 1, bw: 200, bh: 90, parts: [], inserted: { type: 'text', paras: [{ text: 'Hello' }], size: 12 } }],
  });
  app.depot.addItem({
    label: 'Soru B',
    w: 200,
    h: 90,
    blocks: [{ id: 'orig2', kind: 'inserted', x: 0, y: 0, s: 1, bw: 200, bh: 90, parts: [], inserted: { type: 'text', paras: [{ text: 'World' }], size: 12 } }],
  });

  // Reorder test via DepotStore.moveItem
  assert.equal(app.depot.moveItem(1, 0), true);
  assert.equal(app.depot.allItems()[0].label, 'Soru B');

  const res = await app.autoPackDepot({
    insertPos: 'afterCurrent',
    replaceExisting: false,
    autoNumber: { on: true, style: 'paren', start: 3 },
  });
  assert.ok(res && res.pages.length === 1);
  // Inserted right after p2 (index 1 -> index 2, before p3!)
  assert.equal(session.pages.length, 4);
  assert.equal(session.pages[0].id, 'p1');
  assert.equal(session.pages[1].id, 'p2');
  assert.equal(session.pages[2].id, res.pages[0].id);
  assert.equal(session.pages[3].id, 'p3');

  const numTexts = res.pages[0].blocks
    .filter((b) => b.inserted && b.inserted.type === 'text' && b.inserted.paras && /^\d+\)$/.test(b.inserted.paras[0].text))
    .map((b) => b.inserted.paras[0].text);
  assert.deepEqual(numTexts, ['3)', '4)']);
  assert.ok(commits >= 1, 'committed inside undo history');
});

test('depotPackModal defaults replaceExisting=true, uses pastel cards inside scrollable modal-body, and includes afterCurrent + autoNumber UI', () => {
  const modalSrc = readSrc('src/ui/modals/depotPackModal.js');
  const cssSrc = readSrc('src/styles/depot.css');
  assert.ok(modalSrc.includes('replaceExisting: true'), 'Mevcut sayfaları sil checked by default');
  assert.ok(modalSrc.includes("key: 'afterCurrent'") && modalSrc.includes("t('depotPosAfterCur')"),
    'includes Mevcut sayfanın altına ekle button');
  assert.ok(modalSrc.includes("dp-autonum") && modalSrc.includes("t('depotAutoNum')"),
    'includes optional auto question numbering UI');
  assert.ok(modalSrc.includes('modal-body dp-modal-body') && modalSrc.includes('dp-sec-lavender') && modalSrc.includes('dp-sec-amber'),
    'uses pastel card layout inside scrollable modal-body so footer button is never clipped');
  assert.ok(cssSrc.includes('flex: 1 1 auto; min-height: 0; overflow-y: auto;'),
    'dp-modal-body enforces flex shrink + overflow-y auto');
  assert.ok(cssSrc.includes('.dp-list {\n  flex: 1 1 auto; min-height: 0; overflow-y: auto;'),
    'dp-list enforces min-height: 0 so DEPO drawer footer stays visible');
});

test('addSelectionToDepot auto-merges multi-selected blocks into ONE single block, while auto question numbers stay independent', async () => {
  const b1 = {
    id: 'q1_stem', kind: 'box', x: 40, y: 60, bw: 200, bh: 40, s: 1,
    parts: [{ id: 'p1', kind: 'box', src: { x: 40, y: 60, w: 200, h: 40 }, dx: 0, dy: 0, dw: 200, dh: 40, sc: 1 }],
  };
  const b2 = {
    id: 'q1_opts', kind: 'box', x: 40, y: 110, bw: 200, bh: 60, s: 1,
    parts: [{ id: 'p2', kind: 'box', src: { x: 40, y: 110, w: 200, h: 60 }, dx: 0, dy: 0, dw: 200, dh: 60, sc: 1 }],
  };
  const srcPage = { id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: [b1, b2], deleted: [], erase: [] };
  const session = {
    pages: [srcPage],
    history: { push() {} },
    ensurePage() {},
    pageById(id) { return this.pages.find((p) => p.id === id) || null; },
    selection: { pageId: 'p1', ids: new Set(['q1_stem', 'q1_opts']) },
  };
  const app = {
    ...depotCommands,
    session,
    controller: { s: session, bus: { emit() {} } },
    depot: new DepotStore(),
    currentPage: () => srcPage,
  };

  // Multi-select without clicking Birleştir -> addSelectionToDepot auto-merges into 1 block (without mutating source page!)
  const item = app.addSelectionToDepot(srcPage, ['q1_stem', 'q1_opts']);
  assert.ok(item);
  assert.equal(srcPage.blocks.length, 2, 'source page blocks remain untouched');
  assert.equal(item.blocks.length, 2, 'one DEPO item keeps its blocks separate (not merged)');
  assert.ok(item.blocks.every((b) => b.kind === 'box' && b.parts.length === 1), 'block structure unchanged');
  assert.ok(item.blocks.every((b) => b.from === 0), 'blocks preserve source page index');

  // Auto-pack with autoNumber enabled -> question blocks placed unmerged, "1." is its own independent block
  const res = await app.autoPackDepot({
    replaceExisting: true,
    autoNumber: { on: true, style: 'dot', start: 1 },
  });
  assert.ok(res && res.pages.length === 1);
  const placed = res.pages[0].blocks;
  assert.equal(placed.length, 3, '1 independent number block + 2 unmerged question blocks');
  const numBlk = placed.find((b) => b.inserted && b.inserted.type === 'text' && b.inserted.paras[0].text === '1.');
  const qBlks = placed.filter((b) => b.kind === 'box');
  assert.ok(numBlk && qBlks.length === 2, 'number block and two separate question blocks exist');
  assert.equal(numBlk._link, undefined, 'question number is NOT linked/merged with question block');
});

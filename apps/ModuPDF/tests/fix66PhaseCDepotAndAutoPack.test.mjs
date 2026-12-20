import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DepotStore } from '../src/core/depotStore.js';
import { packDepotItems, DEPOT_TITLE_SIZES } from '../src/core/depotPacker.js';
import { depotCommands } from '../src/app/depotCommands.js';
import { Controller } from '../src/core/controller.js';
import { EventBus } from '../src/core/eventBus.js';
import { ImageStore, useImageStore } from '../src/core/imageStore.js';
import { snapshotPage } from '../src/core/history.js';

test('DepotStore manages items, selection, listeners, and clear cleanly', () => {
  const store = new DepotStore();
  let calls = 0;
  const unsub = store.subscribe(() => { calls++; });

  const a = store.addItem({ label: 'Soru 1', w: 220, h: 180, blocks: [] });
  const b = store.addItem({ label: 'Soru 2', w: 220, h: 160, blocks: [] });
  assert.equal(store.count(), 2);
  assert.equal(store.selectedCount(), 2);
  assert.equal(calls, 2);

  store.toggleSelect(a.id, false);
  assert.equal(store.selectedCount(), 1);
  assert.deepEqual(store.selectedItems().map((x) => x.id), [b.id]);

  store.selectAll(true);
  assert.equal(store.selectedCount(), 2);

  store.removeItem(a.id);
  assert.equal(store.count(), 1);

  store.clear();
  assert.equal(store.count(), 0);
  unsub();
});

test('packDepotItems packs narrow items into 2 columns (left first, then right) with optional divider line', () => {
  // Page A4 (595x842), marginX=36 -> usableW=523, colW=(523-18)/2=252.5
  const items = Array.from({ length: 6 }, (_, i) => ({ id: `q${i}`, w: 230, h: 220 }));
  const plan = packDepotItems(items, {
    pageW: 595, pageH: 842, spacing: 'normal', colMode: 'auto', columnDivider: true,
  });
  assert.equal(plan.pages.length, 1);
  assert.equal(plan.usedTwoCols, true);
  assert.equal(plan.scalePct, 100);
  const pls = plan.pages[0].placements;
  // First 3 items go down col 0, next 3 go down col 1
  assert.deepEqual(pls.slice(0, 3).map((p) => p.col), [0, 0, 0]);
  assert.deepEqual(pls.slice(3, 6).map((p) => p.col), [1, 1, 1]);
  assert.ok(pls[0].y < pls[1].y && pls[1].y < pls[2].y);
  assert.ok(pls[3].y < pls[4].y && pls[4].y < pls[5].y);
  // Divider line centered at pageW/2
  assert.ok(plan.pages[0].dividerLine);
  assert.equal(plan.pages[0].dividerLine.x, 595 * 0.5);
});

test('packDepotItems supports topMode (normal / firstTop / allTop) and centered title sizes', () => {
  const items = Array.from({ length: 4 }, (_, i) => ({ id: `w${i}`, w: 480, h: 320 }));
  const planFirst = packDepotItems(items, {
    pageW: 595, pageH: 842, topMode: 'firstTop', titleText: 'Deneme Sınavı', titleSize: 'xlarge', colMode: 'one',
  });
  assert.ok(planFirst.pages.length >= 2);
  assert.equal(planFirst.pages[0].title.size, DEPOT_TITLE_SIZES.xlarge);
  assert.equal(planFirst.pages[0].title.text, 'Deneme Sınavı');
  assert.equal(planFirst.pages[1].title, null);
  assert.ok(planFirst.pages[0].contentTop > planFirst.pages[1].contentTop);

  const planAll = packDepotItems(items, {
    pageW: 595, pageH: 842, topMode: 'allTop', titleText: 'Üst Başlık', titleSize: 'standard', colMode: 'one',
  });
  assert.ok(planAll.pages.every((pg) => pg.title && pg.title.size === DEPOT_TITLE_SIZES.standard));
  assert.equal(planAll.pages[0].contentTop, planAll.pages[1].contentTop);
});

test('packDepotItems fitToPage (>=85%) ONLY activates in tight mode, picks max uniform scale, and never shrinks needlessly', () => {
  // Usable height on A4 normal top/bottom=36 -> 770pt.
  // Tight gapY = 10pt. 4 blocks of h=198 -> 4*198 + 3*10 = 822pt (overflows 770pt by 52pt -> 2 pages at 100%).
  // At 92%: 4*(198*0.92) + 30 = 728.6 + 30 = 758.6 <= 770 -> fits on 1 page!
  const slightOverflow = Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, w: 460, h: 198 }));

  // 1. In 'normal' spacing, fitToPage is ignored -> stays 100%
  const inNormal = packDepotItems(slightOverflow, { spacing: 'normal', fitToPage: true, colMode: 'one' });
  assert.equal(inNormal.scalePct, 100);
  assert.equal(inNormal.pages.length, 2);

  // 2. In 'tight' spacing with fitToPage=false -> stays 100%, 2 pages
  const tightNoFit = packDepotItems(slightOverflow, { spacing: 'tight', fitToPage: false, colMode: 'one' });
  assert.equal(tightNoFit.scalePct, 100);
  assert.equal(tightNoFit.pages.length, 2);

  // 3. In 'tight' spacing with fitToPage=true -> finds largest scale (>85%) saving 1 page uniformly!
  const tightFit = packDepotItems(slightOverflow, { spacing: 'tight', fitToPage: true, colMode: 'one' });
  assert.equal(tightFit.pages.length, 1);
  assert.equal(tightFit.savedPages, 1);
  assert.ok(tightFit.scalePct >= 90 && tightFit.scalePct <= 95, `expected minimal uniform scale ~93%, got ${tightFit.scalePct}%`);
  const scales = new Set(tightFit.pages[0].placements.map((p) => p.scale));
  assert.equal(scales.size, 1, 'all blocks must share exact uniform scale');

  // 4. Heavy overflow (5 blocks of h=210 -> even at 85% needs 2 pages) -> MUST NOT shrink needlessly!
  const heavyOverflow = Array.from({ length: 5 }, (_, i) => ({ id: `h${i}`, w: 460, h: 210 }));
  const noNeedlessShrink = packDepotItems(heavyOverflow, { spacing: 'tight', fitToPage: true, colMode: 'one' });
  assert.equal(noNeedlessShrink.pages.length, 2);
  assert.equal(noNeedlessShrink.scalePct, 100);
  assert.equal(noNeedlessShrink.savedPages, 0);
});

test('depotCommands adds blocks, auto-packs onto blank pages in one undoable step, and clears only on full open', async () => {
  const store = new ImageStore();
  useImageStore(store);
  const pg0 = {
    id: 'pg0', srcIndex: 0, w: 595, h: 842, deleted: [], erase: [], whiteBg: false, version: 1,
    blocks: [
      { id: 'b1', kind: 'text', x: 40, y: 50, s: 1, bw: 220, bh: 160, parts: [{ id: 'p1', src: { x: 40, y: 50, w: 220, h: 160 }, dx: 0, dy: 0, dw: 220, dh: 160, sc: 1 }] },
      { id: 'b2', kind: 'text', x: 40, y: 240, s: 1, bw: 220, bh: 160, parts: [{ id: 'p2', src: { x: 40, y: 240, w: 220, h: 160 }, dx: 0, dy: 0, dw: 220, dh: 160, sc: 1 }] },
    ],
  };
  pg0.initial = snapshotPage(pg0);
  const session = {
    pages: [pg0],
    pageById: (id) => session.pages.find((p) => p.id === id) || null,
    ensurePage: () => {},
    history: { stack: [], idx: -1, push(e) { this.stack.splice(this.idx + 1); this.stack.push(e); this.idx++; }, canUndo() { return this.idx >= 0; }, undo() { return this.idx >= 0 ? this.stack[this.idx--] : null; } },
    dirty: false,
  };
  const bus = new EventBus();
  const controller = new Controller(session, bus);
  const app = Object.assign({
    session,
    controller,
    currentPage: () => session.pages[0],
    select: () => {},
    workspace: { view: () => null, scrollToPage: () => {} },
  }, depotCommands);

  app.initDepot();
  app.addSelectionToDepot(pg0, ['b1']);
  app.addSelectionToDepot(pg0, ['b2']);
  assert.equal(app.depot.count(), 2);

  // Auto-pack with 2-col + divider -> creates 1 blank page with both blocks (from: 0) + divider
  const res = await app.autoPackDepot({ spacing: 'normal', colMode: 'two', columnDivider: true });
  assert.ok(res);
  assert.equal(session.pages.length, 2);
  const newPg = session.pages[1];
  assert.equal(newPg.srcIndex, null);
  const nativeBlocks = newPg.blocks.filter((b) => !b.inserted);
  assert.equal(nativeBlocks.length, 2);
  assert.ok(nativeBlocks.every((b) => b.from === 0), 'native PDF blocks placed on blank page must carry from: srcIndex');

  // Single Ctrl+Z removes newly packed blank page completely
  controller.undo(newPg);
  assert.equal(session.pages.length, 1);

  // Source wiring checks: full openBytes clears DEPO, append/merge fileImport does NOT
  const mainSrc = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(mainSrc, /this\.resetDepot\(\)/);
  assert.match(mainSrc, /case 'addToDepot':/);
  const importSrc = fs.readFileSync(new URL('../src/app/fileImport.js', import.meta.url), 'utf8');
  assert.doesNotMatch(importSrc, /resetDepot/);
});

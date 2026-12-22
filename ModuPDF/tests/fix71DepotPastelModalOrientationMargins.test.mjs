import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PT_PER_CM, resolveDepotPageGeom, packDepotItems } from '../src/core/depotPacker.js';
import { DepotStore } from '../src/core/depotStore.js';
import { depotCommands } from '../src/app/depotCommands.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('resolveDepotPageGeom handles Dikey/Yatay orientation and Dar (1 cm) / Normal (2 cm) / Elle cm margins', () => {
  const port = resolveDepotPageGeom({ pageW: 595, pageH: 842, orientation: 'portrait', margins: { mode: 'normal' } });
  assert.equal(port.pageW, 595);
  assert.equal(port.pageH, 842);
  assert.ok(Math.abs(port.marginLeft - 2 * PT_PER_CM) < 0.05);
  assert.ok(Math.abs(port.marginTop - 2 * PT_PER_CM) < 0.05);

  const land = resolveDepotPageGeom({ pageW: 595, pageH: 842, orientation: 'landscape', margins: { mode: 'narrow' } });
  assert.equal(land.pageW, 842);
  assert.equal(land.pageH, 595);
  assert.ok(Math.abs(land.marginLeft - 1 * PT_PER_CM) < 0.05);
  assert.ok(Math.abs(land.marginBottom - 1 * PT_PER_CM) < 0.05);

  const cust = resolveDepotPageGeom({
    pageW: 595, pageH: 842, orientation: 'portrait',
    margins: { mode: 'custom', top: 1.5, bottom: 1.0, left: 3.0, right: 1.2 },
  });
  assert.ok(Math.abs(cust.marginTop - 1.5 * PT_PER_CM) < 0.05);
  assert.ok(Math.abs(cust.marginBottom - 1.0 * PT_PER_CM) < 0.05);
  assert.ok(Math.abs(cust.marginLeft - 3.0 * PT_PER_CM) < 0.05);
  assert.ok(Math.abs(cust.marginRight - 1.2 * PT_PER_CM) < 0.05);
});

test('packDepotItems & autoPackDepot honour landscape dimensions and asymmetric custom cm margins', async () => {
  const items = [
    { id: 'a', w: 280, h: 160 },
    { id: 'b', w: 280, h: 160 },
    { id: 'c', w: 280, h: 160 },
    { id: 'd', w: 280, h: 160 },
  ];
  const plan = packDepotItems(items, {
    pageW: 595, pageH: 842,
    orientation: 'landscape',
    margins: { mode: 'custom', top: 1.5, bottom: 1.5, left: 3.0, right: 1.0 },
    colMode: 'two',
    columnDivider: true,
  });
  assert.equal(plan.pageW, 842);
  assert.equal(plan.pageH, 595);
  assert.equal(plan.pages.length, 1, '4 medium items fit in 2 columns on one landscape A4 page');
  const mL = 3.0 * PT_PER_CM;
  const mR = 1.0 * PT_PER_CM;
  const mT = 1.5 * PT_PER_CM;
  const p0 = plan.pages[0].placements[0];
  assert.ok(Math.abs(p0.x - mL) < 0.2, 'left column starts at exact 3.0 cm left margin');
  assert.ok(Math.abs(p0.y - mT) < 0.2, 'first row starts at exact 1.5 cm top margin');
  assert.ok(Math.abs(plan.pages[0].dividerLine.x - (mL + (842 - mL - mR) * 0.5)) < 0.5,
    'divider line centers between asymmetric left and right margins');

  // autoPackDepot creates real landscape blank pages (w=842, h=595)
  const srcPage = { id: 'p1', w: 595, h: 842, blocks: [], deleted: [], erase: [] };
  const session = {
    pages: [srcPage],
    history: { push() {} },
    ensurePage() {},
    pageById(id) { return this.pages.find((p) => p.id === id) || null; },
    selection: { pageId: 'p1', ids: new Set() },
  };
  const app = {
    ...depotCommands,
    session,
    controller: { s: session, bus: { emit() {} } },
    depot: new DepotStore(),
    currentPage: () => srcPage,
  };
  app.depot.addItem({
    label: 'Q1', w: 260, h: 140,
    blocks: [{ id: 'b1', kind: 'inserted', x: 0, y: 0, s: 1, bw: 260, bh: 140, parts: [], inserted: { type: 'text', paras: [{ text: 'Q1' }], size: 12 } }],
  });
  const res = await app.autoPackDepot({
    replaceExisting: true,
    orientation: 'landscape',
    margins: { mode: 'normal' },
  });
  assert.equal(res.pages.length, 1);
  assert.equal(res.pages[0].w, 842);
  assert.equal(res.pages[0].h, 595);
});

test('depotPackModal defaults to portrait + Normal (2.0 cm) margins, includes all 4 pastel cards, omits Başlangıç input, and DEPO drag-drop blocks duplicate thumbnail image drop', () => {
  const src = readSrc('src/ui/modals/depotPackModal.js');
  assert.ok(src.includes("orientation: 'portrait'"));
  assert.ok(src.includes("margins: { mode: 'normal', top: 2.0, bottom: 2.0, left: 2.0, right: 2.0 }"));
  assert.ok(src.includes('dp-sec-lavender') && src.includes('dp-sec-rose') && src.includes('dp-sec-mint') && src.includes('dp-sec-amber'));
  assert.ok(src.includes('dp-margins-custom') && src.includes('dp-replace-pill'));
  assert.ok(!src.includes('dp-an-start') && !src.includes('depotAutoNumStart'), 'Başlangıç input removed from UI');

  const mainSrc = readSrc('src/main.js');
  assert.ok(mainSrc.includes("includes('application/x-pdfflow-depot')"), 'workspace file drop ignores DEPO drags');
  const panelSrc = readSrc('src/ui/workspace/depotPanel.js');
  assert.ok(panelSrc.includes('e.dataTransfer.clearData()') && panelSrc.includes('e.stopImmediatePropagation()'),
    'DEPO drag clears default thumbnail file payload and stops immediate propagation on drop');
});

test('packDepotItems fills open space on earlier pages (First-Fit) instead of leaving half-empty upper pages, and numbers in reading order', () => {
  // Normal 2cm margins on A4 (595x842): usableH = 842 - 113.4 = 728.6pt, gapY = 20pt
  const items = [
    { id: 'q1', w: 220, h: 240 }, // p0 col0 (y=56.7..296.7)
    { id: 'q2', w: 220, h: 240 }, // p0 col0 (y=316.7..556.7 -> 228pt still free!)
    { id: 'q3', w: 220, h: 380 }, // p0 col1 (y=56.7..436.7 -> 348pt still free!)
    { id: 'q4_tall', w: 220, h: 420 }, // too tall for p0 -> spills to p1
    { id: 'q5', w: 220, h: 200 }, // MUST back-fill p0 col0 (200 <= 228)!
    { id: 'q6', w: 220, h: 300 }, // MUST back-fill p0 col1 (300 <= 348)!
  ];
  const plan = packDepotItems(items, {
    pageW: 595, pageH: 842,
    orientation: 'portrait',
    margins: { mode: 'normal' },
    spacing: 'normal',
    colMode: 'auto',
    autoNumber: { on: true, style: 'dot', start: 1 },
  });
  assert.equal(plan.pages.length, 2);
  assert.equal(plan.pages[0].placements.length, 5, 'upper page fills completely (5 blocks) before leaving spill on lower page');
  assert.equal(plan.pages[1].placements.length, 1, 'only the single leftover tall block remains on the last page');
  assert.equal(plan.pages[1].placements[0].item.id, 'q4_tall');
  // Numbers read cleanly in sequential visual order across pages (1..5 on page 1, 6 on page 2)
  assert.deepEqual(plan.pages[0].placements.map((p) => p.numBadge.text), ['1.', '2.', '3.', '4.', '5.']);
  assert.deepEqual(plan.pages[1].placements.map((p) => p.numBadge.text), ['6.']);
});

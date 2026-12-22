// fix136: bg-lock badge, story ghost erase, sidebar single-page highlight, Düzenle merge width,
// Kenarlıksız stroke button, Serbest böl, no purple "new item" glow after split/crop.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';
import { recordDeletedFootprints, storyFootClearsFor, clearStoryFootprints } from '../src/model/deletedFootprints.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('fix136.1: bg lock badge is a real workspace button, not exported, with confirm + undoable unlock', () => {
  const badge = read('../src/ui/workspace/bgLockBadge.js');
  assert.match(badge, /bg-lock-badge/);
  assert.match(badge, /askConfirmBgUnlock/);
  assert.doesNotMatch(badge, /window\.confirm/);
  assert.match(badge, /toggleBlocksBgLock|setBlocksBgLocked/);
  assert.match(read('../src/ui/workspace/pdfPageView.js'), /syncBgLockBadge/);
  const css = read('../src/styles/blocks.css');
  assert.match(css, /\.bg-lock-badge/);
  assert.match(css, /\.bg-lock-badge\.inside/);
  assert.doesNotMatch(css, /\.bg-locked::before/);
  assert.match(css, /\.block\.bg-locked[^{]*\{[^}]*pointer-events:\s*none\s*!important/);
  assert.doesNotMatch(read('../src/engines/export/inserted.js'), /bg-lock-badge/);
  for (const k of ['bgUnlockConfirmBody', 'bgUnlockConfirmTitle', 'bgUnlockConfirmOk', 'bgLockBadgeTip']) {
    assert.ok(tr[k] && en[k], k);
  }
  assert.equal(tr.bgUnlockConfirmBody, 'Bu ögenin arka plan kilidini açıp normal bloğa döndürmek istiyor musunuz?');
  assert.equal(en.bgUnlockConfirmBody, 'Unlock this background item and return it to a normal block?');
});

test('fix136.2: deleted story pieces record footprints; clears apply only to pictures below and spare survivors above', () => {
  const page = { _storyConverted: true, w: 600, h: 800, blocks: [], deleted: [] };
  const bg = { id: 'bg', kind: 'inserted', x: 20, y: 20, s: 1, bw: 560, bh: 760, _storyVisual: true, inserted: { type: 'image' } };
  const piece = { id: 'p1', kind: 'inserted', x: 100, y: 100, s: 1, bw: 50, bh: 40, _storyVisual: true, inserted: { type: 'image' } };
  const keep = { id: 'k1', kind: 'inserted', x: 140, y: 100, s: 1, bw: 60, bh: 40, _storyVisual: true, inserted: { type: 'image' } };
  page.blocks = [bg, piece, keep];
  recordDeletedFootprints(page, [piece]);
  page.blocks = [bg, keep];
  const feet = page.deleted.filter((d) => d.storyFoot);
  assert.equal(feet.length, 1);
  assert.deepEqual(feet[0].belowIds, ['bg']);
  const clears = storyFootClearsFor(page, bg);
  assert.ok(clears.length >= 1);
  // survivor k1 (painted above bg) is not cleared: no clear rect overlaps its interior
  for (const c of clears) {
    const x0 = c.x + bg.x, x1 = x0 + c.w;
    assert.ok(x1 <= keep.x + 0.01 || x0 >= keep.x + keep.bw - 0.01 || c.y + bg.y >= keep.y + keep.bh || c.y + c.h + bg.y <= keep.y, JSON.stringify(c));
  }
  assert.deepEqual(storyFootClearsFor(page, keep), []);
  const modular = { blocks: [piece], deleted: [] };
  recordDeletedFootprints(modular, [piece]);
  assert.equal(modular.deleted.length, 0);
  assert.match(read('../src/model/blockOps.js'), /recordDeletedFootprints\(page, gone\)/);
  assert.match(read('../src/ui/workspace/pdfPageView.js'), /clearStoryFootprints\(ctx, footClears, px\)/);
  assert.match(read('../src/engines/export/inserted.js'), /keepLines: true/);
});

test('fix136.2b: footprint clearing removes short ghost fragments but keeps long thin frame lines', () => {
  const W = 300, H = 200;
  const data = new Uint8ClampedArray(W * H * 4);
  const put = (x, y) => { const p = (y * W + x) * 4; data[p] = 80; data[p + 1] = 60; data[p + 2] = 190; data[p + 3] = 255; };
  for (let x = 5; x < 295; x++) put(x, 10);          // long frame line (290 px ~ long)
  for (let x = 40; x < 60; x++) put(x, 100);         // short ghost fragment
  const ctx = { canvas: { width: W, height: H }, getImageData: () => ({ data }), putImageData: () => {} };
  clearStoryFootprints(ctx, [{ x: 0, y: 0, w: W, h: H }], 1);
  const alpha = (x, y) => data[(y * W + x) * 4 + 3];
  assert.equal(alpha(150, 10), 255, 'frame line kept');
  assert.equal(alpha(50, 100), 0, 'ghost cleared');
});

test('fix136.3: sidebar single selection follows the active page; multi-selection untouched', () => {
  const sb = read('../src/ui/sidebar/sidebar.js');
  assert.match(sb, /this\.selected\.size === 1 && !this\.selected\.has\(id\)/);
});

test('fix136.4: Düzenle merge widens the merged cell to the union width immediately', () => {
  const m = read('../src/ui/modals/ae/aeAdjacentMerge.js');
  assert.match(m, /classList\.remove\('te-compact-box'\)/);
  assert.match(m, /unionW/);
});

test('fix136.5: Kenarlıksız stroke button exists for closed shapes only', () => {
  const bar = read('../src/ui/workspace/shapePropsBar.js');
  assert.match(bar, /'data-testid': 'spb-stroke-none'/);
  assert.match(bar, /this\.strokeNoneBtn\.hidden = !closed;/);
  assert.match(bar, /commitPatch\(\{ stroke: 'none' \}\)/);
  assert.ok(bar.indexOf('spb-stroke-none') < bar.indexOf('...this.strokeDots'), 'Ø sits left of the quick colors');
});

test('fix136.6: Serbest böl in Böl toolbar; split-only bar has only Böl + İptal; scroll restored', () => {
  const tb = read('../src/ui/workspace/splitToolbar.js');
  assert.match(tb, /sc-mode-free/);
  assert.match(tb, /freeSplit: true/);
  const ft = read('../src/ui/workspace/freeShapeCropTool.js');
  assert.match(ft, /_freeSplitOnly/);
  assert.match(ft, /splitApplyBtn/);
  assert.match(ft, /scrollTop/);
  assert.match(read('../src/main.js'), /freeSplit/);
  assert.equal(tr.splitModeFree, 'Serbest böl');
  assert.equal(en.splitModeFree, 'Freeform Split');
  assert.equal(tr.splitApplyBtn, 'Böl');
});

test('fix136.7: split / crop pieces do not get the purple new-item glow; inserts still do', () => {
  const mc = read('../src/engines/image/maskCrop.js');
  assert.doesNotMatch(mc, /freshBlocks\s*=/);
  const ec = read('../src/app/editCommands.js');
  assert.ok((ec.match(/this\.freshBlocks = new Set/g) || []).length >= 3, 'real inserts still mark fresh blocks');
  assert.match(read('../src/ui/workspace/pdfPageView.js'), /just-inserted/);
});

test('fix136: i18n tr/en keys are 1:1', () => {
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});

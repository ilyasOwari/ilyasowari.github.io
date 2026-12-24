import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { canInlineEditBlock } from '../src/ui/workspace/inlineTextEdit.js';
import { computeFloatingBarPos, CURSOR_CLEAR_PX } from '../src/ui/workspace/floatingToolbar.js';
import { IMAGE_PICKER_THRESHOLD, parsePageRangeInput } from '../src/ui/modals/imagePagePickerModal.js';
import trBase from '../src/i18n/tr.js';
import trExtra from '../src/i18n/trExtra.js';
import enBase from '../src/i18n/en.js';
import enExtra from '../src/i18n/enExtra.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('1. canInlineEditBlock accepts editable text blocks and rejects shapes/images/tables/locked bg', () => {
  const page = { id: 'p1', w: 595, h: 842 };
  assert.equal(canInlineEditBlock(page, { id: 'b1', inserted: { type: 'text', text: 'Merhaba' } }), true);
  assert.equal(canInlineEditBlock(page, { id: 'b2', parts: [{ editable: true, kind: 'text' }] }), true);
  assert.equal(canInlineEditBlock(page, { id: 'b3', inserted: { type: 'shape', shape: 'rect' } }), false);
  assert.equal(canInlineEditBlock(page, { id: 'b4', inserted: { type: 'image' } }), false);
  assert.equal(canInlineEditBlock(page, { id: 'b5', table: { rows: 2, cols: 2 } }), false);
  assert.equal(canInlineEditBlock(page, { id: 'b6', _ghostBg: true, inserted: { type: 'text' } }), false);
  assert.equal(canInlineEditBlock(page, { id: 'b7', bgLocked: true, inserted: { type: 'text' } }), false);
  assert.equal(canInlineEditBlock(page, { id: 'b8', _storyVisual: true }), false);
  assert.equal(canInlineEditBlock(page, null), false);
});

test('2. inlineTextEdit & inlineTextBar wire mobile keyboard lock, native color picker, and double-click routing', () => {
  const barSrc = readText('src/ui/workspace/inlineTextBar.js');
  const editSrc = readText('src/ui/workspace/inlineTextEdit.js');
  const helpersSrc = readText('src/ui/workspace/interactionHelpers.js');
  const cssSrc = readText('src/styles/inlineTextEdit.css');

  // Mobile keyboard lock (Android Chrome + iPhone Safari pattern)
  assert.ok(barSrc.includes('getMobileAutoKbPref') && barSrc.includes('setMobileAutoKbPref'));
  assert.ok(barSrc.includes("'inputmode'") && barSrc.includes("'none'") && barSrc.includes("'text'"));
  assert.ok(barSrc.includes('prepareKeyboardOpen') && barSrc.includes('openKeyboardAtCaret'));
  assert.ok(barSrc.includes('visualViewport') && barSrc.includes('ite-kb-auto-toggle') && barSrc.includes('ite-open-kb'));
  // Native overlay color picker (never .showPicker())
  assert.ok(barSrc.includes('customSwatch') && !barSrc.includes('showPicker('));
  // Quick format controls & display font support
  assert.ok(barSrc.includes("mkToggle('b'") && barSrc.includes("mkToggle('i'") && barSrc.includes("mkToggle('u'"));
  assert.ok(barSrc.includes('ite-size-minus') && barSrc.includes('ite-size-plus'));
  // Inline edit commit & fallback
  assert.ok(editSrc.includes('applyTextEdit') && editSrc.includes('app.controller.commit'));
  assert.ok(editSrc.includes('app.editArea(page, [blockId]'));
  assert.ok(helpersSrc.includes('openInlineTextEdit') && helpersSrc.includes('canInlineEditBlock'));
  // Mobile-first CSS rules
  assert.ok(cssSrc.includes('body.mobile-ui .ite-bar-mobile') && cssSrc.includes('calc(100vw - 16px)'));
  assert.ok(cssSrc.includes('body.mobile-ui .modal-backdrop .modal.img-pick-modal'));
});

test('3. PC floating toolbar computeFloatingBarPos maintains safe clearance from mouse click point', () => {
  const overlapsCursor = (pos, w, hgt, ax, ay, clear = CURSOR_CLEAR_PX) => {
    const ox = Math.max(0, Math.min(pos.left + w, ax + clear) - Math.max(pos.left, ax - clear));
    const oy = Math.max(0, Math.min(pos.top + hgt, ay + clear) - Math.max(pos.top, ay - clear));
    return ox * oy > 0;
  };
  const cases = [
    // Normal text block in middle of viewport, click near top edge
    { box: { x0: 200, y0: 300, x1: 480, y1: 360 }, anchorPx: { x: 250, y: 310 } },
    // Normal text block, click near bottom edge
    { box: { x0: 200, y0: 300, x1: 480, y1: 360 }, anchorPx: { x: 340, y: 355 } },
    // Tall block spanning most of viewport, click right in the center
    { box: { x0: 150, y0: 60, x1: 600, y1: 720 }, anchorPx: { x: 350, y: 380 } },
    // Block near top of viewport
    { box: { x0: 180, y0: 20, x1: 460, y1: 70 }, anchorPx: { x: 240, y: 35 } },
  ];
  for (const c of cases) {
    const res = computeFloatingBarPos({
      box: c.box,
      anchorPx: c.anchorPx,
      w: 280,
      hgt: 42,
      minTop: 12,
      maxBot: 740,
      innerWidth: 1280,
      isSingleShape: false,
    });
    assert.equal(overlapsCursor(res, 280, 42, c.anchorPx.x, c.anchorPx.y), false,
      `Toolbar at (${res.left}, ${res.top}) overlapped cursor (${c.anchorPx.x}, ${c.anchorPx.y})`);
  }
});

test('4. index.html title is ModuPDF and inlineTextEdit.css is wired into index.html & buildDist.mjs', () => {
  const html = readText('index.html');
  const dist = readText('tools/buildDist.mjs');
  const manifest = JSON.parse(readText('manifest.json'));
  assert.ok(html.includes('<title>ModuPDF</title>'));
  assert.ok(!html.includes('İlyas S. KATIRCI'));
  assert.equal(manifest.name, 'ModuPDF');
  assert.ok(html.includes('src/styles/inlineTextEdit.css'));
  assert.ok(dist.includes('src/styles/inlineTextEdit.css'));
});

test('5. Mobile Multi-Select has single top bar (Alan Seç | Tek Tek Seç | ✕) and no bottom pill', () => {
  const shell = readText('src/ui/mobile/mobileShell.js');
  assert.ok(shell.includes('m-multi-bar') && shell.includes('m-multi-box') && shell.includes('m-multi-tap') && shell.includes('m-multi-close'));
  assert.ok(!shell.includes('m-multi-pill'));
  // Confirm m-multi-close is appended inside m-multi-bar
  const barIdx = shell.indexOf("data-testid': 'm-multi-bar'");
  const closeIdx = shell.indexOf('this._multiCloseBtn');
  assert.ok(barIdx > 0 && closeIdx > 0 && Math.abs(barIdx - closeIdx) < 600);
});

test('6. 16+ Image Export page picker threshold, parsePageRangeInput, and renderImages pageIndices', () => {
  assert.equal(IMAGE_PICKER_THRESHOLD, 16);
  assert.deepEqual(parsePageRangeInput('1, 3-5, 8', 20), { ok: true, pages: [1, 3, 4, 5, 8] });
  assert.deepEqual(parsePageRangeInput('5-3; 3, 1–2', 20), { ok: true, pages: [1, 2, 3, 4, 5] });
  assert.equal(parsePageRangeInput('', 20).ok, false);
  assert.equal(parsePageRangeInput('0, 2', 20).ok, false);
  assert.equal(parsePageRangeInput('1-25', 20).ok, false);
  assert.equal(parsePageRangeInput('abc', 20).ok, false);

  const actionsSrc = readText('src/app/appActions.js');
  const exportSrc = readText('src/engines/export/imageExport.js');
  assert.ok(actionsSrc.includes('s.pages.length >= IMAGE_PICKER_THRESHOLD'));
  assert.ok(actionsSrc.includes('openImagePagePickerModal'));
  assert.ok(actionsSrc.includes('{ pageIndices: pickedPages }'));
  assert.ok(exportSrc.includes('opts.pageIndices'));
});

test('7. TR and EN i18n keys remain strictly 1:1', () => {
  const trKeys = Object.keys({ ...trBase, ...trExtra }).sort();
  const enKeys = Object.keys({ ...enBase, ...enExtra }).sort();
  assert.deepEqual(trKeys, enKeys);
  assert.ok(trExtra.imgPickGalleryNote.includes('15'));
  assert.ok(enExtra.imgPickGalleryNote.includes('15'));
});

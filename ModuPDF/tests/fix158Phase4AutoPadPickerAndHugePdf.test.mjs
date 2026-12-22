// fix158 (Phase 4):
// - 8.jpg: CMYK/ICC auto-pad edge color calibrates to exact PDF.js-rendered orig canvas pixels
// - DİĞER #4: Shift + Click contiguous page range selection (7 -> Shift+13 selects 7..13)
// - DİĞER #5: Huge PDF modal drops footer buttons & asks sleek PC/mobile confirmation on card click
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildAutoPadBlocks,
  sampleRenderedPadColor,
  resolvePendingRasterPad,
} from '../src/engines/pdf/autoPadFill.js';
import { applyPagePickerClick } from '../src/ui/modals/pdfPagePickerModal.js';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';

test('fix158.1 (8.jpg): resolvePendingRasterPad calibrates CMYK vector auto-pad blocks to exact rendered orig edge colour', () => {
  const fit = { dstW: 200, dstH: 300, tx: 20, ty: 0, scaledW: 160, scaledH: 300 };
  // Simulate naive CMYK-to-RGB guess (#e6e6e6 = 230,230,230) while PDF.js ICC renders #f4f4f4 (244,244,244)
  const w = 200, h = 300;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const off = (y * w + x) * 4;
      const inContent = x >= 20 && x < 180;
      const v = inContent ? 244 : 255;
      rgba[off] = v; rgba[off + 1] = v; rgba[off + 2] = v; rgba[off + 3] = 255;
    }
  }
  const sampled = sampleRenderedPadColor(rgba, w, h, fit, { vecRgb: [230, 230, 230] });
  assert.equal(sampled, '#f4f4f4', 'samples exact rendered ICC gray #f4f4f4 instead of naive CMYK #e6e6e6');

  const padBlocks = buildAutoPadBlocks(fit, '#e6e6e6', 'batch1');
  assert.equal(padBlocks.length, 2);
  const page = {
    blocks: padBlocks,
    initial: { blocks: structuredClone(padBlocks) },
    _pendingAutoPad: { ...fit, batchId: 'batch1', calibrate: true, vecRgb: [230, 230, 230] },
  };
  const fakeOrig = {
    width: w,
    height: h,
    getContext: () => ({ getImageData: () => ({ data: rgba }) }),
  };
  const updated = resolvePendingRasterPad(page, fakeOrig);
  assert.equal(updated, true);
  assert.equal(page._pendingAutoPad, undefined, 'clears pending calibration marker once calibrated');
  assert.ok(page.blocks.every((b) => b.inserted.fill === '#f4f4f4'), 'all page auto-pad strips calibrated to #f4f4f4');
  assert.ok(page.initial.blocks.every((b) => b.inserted.fill === '#f4f4f4'), 'initial snapshot calibrated in sync');
});

test('fix158.2 (DİĞER #4): Shift+Click selects contiguous page ranges forward, backward, and deselects cleanly', () => {
  // Forward range: click page 7 (idx 6), Shift+click page 13 (idx 12) -> selects 7..13 (idx 6..12)
  const sel = new Set();
  let anchor = null;
  anchor = applyPagePickerClick(sel, anchor, 6, false);
  assert.deepEqual([...sel], [6]);
  anchor = applyPagePickerClick(sel, anchor, 12, true);
  assert.deepEqual([...sel].sort((a, b) => a - b), [6, 7, 8, 9, 10, 11, 12]);

  // Reverse range: click page 20 (idx 19), Shift+click page 17 (idx 16) -> adds 17..20
  anchor = applyPagePickerClick(sel, anchor, 19, false);
  anchor = applyPagePickerClick(sel, anchor, 16, true);
  assert.deepEqual([...sel].sort((a, b) => a - b), [6, 7, 8, 9, 10, 11, 12, 16, 17, 18, 19]);

  // Range deselect: click page 8 (idx 7, currently selected -> unselects it), Shift+click page 10 (idx 9) -> unselects 8..10
  anchor = applyPagePickerClick(sel, anchor, 7, false);
  assert.equal(sel.has(7), false);
  anchor = applyPagePickerClick(sel, anchor, 9, true);
  assert.equal(sel.has(7), false);
  assert.equal(sel.has(8), false);
  assert.equal(sel.has(9), false);
  assert.equal(sel.has(6), true);
  assert.equal(sel.has(10), true);
});

test('fix158.3 (DİĞER #5): hugePdfModal drops footer buttons, confirms on card click with sleek modal, and keeps i18n 1:1 & <= 750 lines', () => {
  const hugeSrc = fs.readFileSync('src/ui/modals/hugePdfModal.js', 'utf8');
  assert.ok(hugeSrc.includes('foot: null'), 'hugePdfModal has no footer confirm/cancel buttons');
  assert.ok(!hugeSrc.includes('huge-pdf-cancel') && !hugeSrc.includes('huge-pdf-a3-btn'), 'old footer buttons removed');
  assert.ok(hugeSrc.includes('confirmHugeChoice') && hugeSrc.includes("t('hugePdfConfirmBody')"), 'clicking card opens sleek confirmation modal');
  assert.ok(hugeSrc.includes("tone: choice === 'original' ? 'warn' : 'info'"), 'uses sleek tone confirmation template');

  // Strict 1:1 i18n parity
  const trKeys = Object.keys(TR).sort();
  const enKeys = Object.keys(EN).sort();
  assert.deepEqual(trKeys, enKeys, 'tr.js and en.js keys stay strictly 1:1');
  assert.equal(TR.hugePdfConfirmBody, 'İşlemi onaylıyor musunuz?');
  assert.equal(TR.hugePdfConfirmYes, 'Evet');

  // All Faz 4 touched files strictly <= 750 lines
  const touched = [
    'src/engines/pdf/autoPadFill.js',
    'src/core/session.js',
    'src/ui/modals/pdfPagePickerModal.js',
    'src/ui/modals/hugePdfModal.js',
    'src/i18n/tr.js',
    'src/i18n/en.js',
  ];
  for (const rel of touched) {
    const lines = fs.readFileSync(rel, 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} has ${lines} lines (must be <= 750)`);
  }
});

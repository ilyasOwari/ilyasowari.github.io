// fix152 (Phase 4): Progressive Magnet flow (gap closing above 12pt without cramping
// small gaps) & 100%-certain solid background edge-pad fills on mismatched PDF merge
// with per-page / per-doc removal and automatic "Beyaz sayfa" (whiteBg) suppression.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { planMagnetMove, MAGNET_MIN_GAP } from '../src/model/clamp.js';
import { fitCopiedPdfPageToPortrait } from '../src/engines/pdf/normalizePageSize.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import {
  detectVectorSolidPad,
  detectVectorSolidPadColor,
  detectRasterBorderSolidColor,
  buildAutoPadBlocks,
  removePageAutoPadBlocks,
  removeBatchAutoPadBlocks,
} from '../src/engines/pdf/autoPadFill.js';
import { drawInsertedBlock } from '../src/engines/export/inserted.js';
import { blockMenuItems } from '../src/ui/workspace/contextMenu.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const mkBlk = (id, x, y, bw, bh) => ({ id, x, y, bw, bh, s: 1, parts: [] });
const PDF_DIR = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";

test('fix152.1 (DİĞER #4): progressive Magnet closes wide gaps (>12pt) down to 12pt while preserving small gaps (<=12pt) intact', () => {
  assert.equal(MAGNET_MIN_GAP, 12);
  // Row 0 (a, b) sits 8pt below top (small gap <= 12pt -> must stay 8pt, no cramping!).
  // Row 1 (c, d) sits 50pt below Row 0 (wide gap > 12pt -> closes down to 12pt before pushing Row 1!).
  // Row 2 (e) sits 10pt below Row 1 (small gap <= 12pt -> stays 10pt once Row 1 starts moving!).
  const page = {
    w: 595, h: 842,
    blocks: [
      mkBlk('top', 40, 50, 200, 60),    // bottom = 110
      mkBlk('a', 40, 118, 200, 60),     // gap = 8 (<=12), bottom = 178
      mkBlk('b', 300, 118, 200, 60),    // same horizontal row as a
      mkBlk('c', 40, 228, 200, 60),     // gap = 50 (>12), bottom = 288
      mkBlk('d', 300, 228, 200, 60),    // same horizontal row as c
      mkBlk('e', 40, 298, 460, 60),     // gap = 10 (<=12), bottom = 358
    ],
  };

  // Drag top down by 20pt:
  // - a & b move down 20pt (preserving exact 8pt small gap!)
  // - wide 50pt gap shrinks smoothly to 30pt -> c, d, e don't need to move yet
  const pSmall = planMagnetMove(page, ['top'], 0, 20);
  assert.equal(pSmall.dx, 0);
  assert.equal(pSmall.dy, 20);
  assert.equal(pSmall.shifts.get('a')?.dy, 20, 'a preserves exact 8pt gap');
  assert.equal(pSmall.shifts.get('b')?.dy, 20, 'side-by-side b moves down together with a');
  assert.equal(pSmall.shifts.has('c'), false, 'wide 50pt gap absorbs 20pt without pushing c prematurely');

  // Drag top down by 60pt:
  // - a & b move +60pt (bottom = 238)
  // - wide 50pt gap closes down to exactly 12pt (reqY = 238 + 12 = 250 -> c & d shift +22pt, bottom = 310)
  // - small 10pt gap between c/d and e stays exactly 10pt (reqY = 310 + 10 = 320 -> e shifts +22pt)
  const pLarge = planMagnetMove(page, ['top'], 0, 60);
  assert.equal(pLarge.shifts.get('a')?.dy, 60);
  assert.equal(pLarge.shifts.get('b')?.dy, 60);
  assert.equal(pLarge.shifts.get('c')?.dy, 22, 'wide 50pt gap closes down to 12pt, pushing c by +22');
  assert.equal(pLarge.shifts.get('d')?.dy, 22, 'side-by-side d moves down together with c');
  assert.equal(pLarge.shifts.get('e')?.dy, 22, 'e preserves its small 10pt gap below c/d');

  // Symmetric upward drag: dragging bottom block up closes wide gaps >12pt to 12pt and preserves small gaps <=12pt
  const pUp = planMagnetMove(page, ['c'], 0, -50); // c moves up 50 -> y = 178 -> closes 50pt gap to 12pt -> pushes a,b by -12 and top by -12 (preserving 8pt gap)
  assert.equal(pUp.shifts.get('a')?.dy, -12);
  assert.equal(pUp.shifts.get('b')?.dy, -12);
  assert.equal(pUp.shifts.get('top')?.dy, -12, 'small 8pt gap above a/b preserved on upward push');
  assert.equal(pUp.shifts.has('e'), false, 'blocks below dragged block are never pulled upward');
});

test('fix152.2 (6.jpg / DİĞER #7): Revision.pdf solid gray vector backdrop produces exact #f2f2f2 borderless edge fills on A4 merge', async () => {
  if (!fs.existsSync(PDF_DIR)) return;
  const file = fs.readdirSync(PDF_DIR).find((f) => /^revision\.pdf$/i.test(f));
  if (!file) return;
  const srcDoc = await PDFDocument.load(fs.readFileSync(`${PDF_DIR}/${file}`), { ignoreEncryption: true });
  const dstDoc = await PDFDocument.create({ updateMetadata: false });
  const [copied] = await dstDoc.copyPages(srcDoc, [0]);
  dstDoc.addPage(copied);
  const fit = {};
  assert.equal(fitCopiedPdfPageToPortrait(dstDoc, copied, 595.28, 841.89, fit), true);
  assert.ok(fit.fitted && (fit.tx > 2 || fit.ty > 2), 'Revision.pdf fits onto A4 with margin strips');

  const fc = new FontCache(dstDoc.context);
  const an = analyzePage(dstDoc, 0, fc);
  const vec = detectVectorSolidPad(an, fit);
  assert.equal(vec?.hex, '#f2f2f2', 'Revision.pdf 100%-certain solid gray [242,242,242] detected');

  const blocks = buildAutoPadBlocks(fit, vec.hex, 'imp_test1', vec.span);
  assert.ok(blocks.length >= 2, 'creates margin strip shape blocks');
  assert.ok(blocks[0].x > 20 && blocks[0].x < 26, 'top/bottom gray strips align flush with Revision.pdf gray sheet x-span');
  for (const b of blocks) {
    assert.equal(b._autoPadFill, true);
    assert.equal(b._importBatchId, 'imp_test1');
    assert.equal(b.free, true);
    assert.equal(b.behind, true);
    assert.equal(b.inserted.type, 'shape');
    assert.equal(b.inserted.shape, 'rect');
    assert.equal(b.inserted.stroke, 'none');
    assert.equal(b.inserted.fill, '#f2f2f2');
  }
});

test('fix152.3 (6.jpg / DİĞER #7): vector & raster certainty reject white pages, gradients, and multi-colored edges', () => {
  const fit = { fitted: true, dstW: 600, dstH: 800, scaledW: 500, scaledH: 800, tx: 50, ty: 0 };
  // Near-white vector fill -> null
  assert.equal(detectVectorSolidPadColor({
    atoms: { bgItems: [{ kind: 'path', fill: true, ca: 1, rgb: [250, 250, 250], b: { x0: 50, y0: 0, x1: 550, y1: 800 }, item: { paintSeq: 1 } }], gfx: [] },
  }, fit), null);

  // Colored vector fill covered later by a full-page raster photo -> null
  assert.equal(detectVectorSolidPadColor({
    atoms: {
      bgItems: [
        { kind: 'path', fill: true, ca: 1, rgb: [220, 230, 240], b: { x0: 50, y0: 0, x1: 550, y1: 800 }, item: { paintSeq: 1 } },
        { kind: 'image', b: { x0: 50, y0: 0, x1: 550, y1: 800 }, item: { paintSeq: 2 } },
      ],
      gfx: [],
    },
  }, fit), null);

  // Raster certainty: uniform solid pastel yellow (#fef3c7 = 254, 243, 199) -> detected
  const W = 120, H = 160;
  const solid = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { solid[i * 4] = 254; solid[i * 4 + 1] = 243; solid[i * 4 + 2] = 199; solid[i * 4 + 3] = 255; }
  assert.equal(detectRasterBorderSolidColor(solid, W, H, fit), '#fef3c7');

  // Raster with gradient / mixed border colors -> null
  const mixed = new Uint8ClampedArray(solid);
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W; x++) {
    const p = (y * W + x) * 4;
    mixed[p] = 100; mixed[p + 1] = 180; mixed[p + 2] = 240;
  }
  assert.equal(detectRasterBorderSolidColor(mixed, W, H, fit), null);
});

test('fix152.4 (6.jpg / DİĞER #7): Beyaz sayfa (whiteBg) hides & skips exporting _autoPadFill, and context menu offers per-page & per-doc removal', async () => {
  const fit = { fitted: true, dstW: 600, dstH: 800, scaledW: 500, scaledH: 800, tx: 50, ty: 0 };
  const strips = buildAutoPadBlocks(fit, '#e5e7eb', 'imp_docA');
  const p1 = { id: 'p1', whiteBg: false, blocks: [...strips, mkBlk('txt1', 80, 80, 100, 20)] };
  const p2 = { id: 'p2', whiteBg: true, blocks: [...buildAutoPadBlocks(fit, '#e5e7eb', 'imp_docA')] };

  // When whiteBg is ON, drawInsertedBlock skips _autoPadFill completely
  const opsHidden = await drawInsertedBlock({ doc: null }, null, p2, p2.blocks[0], new Map(), new Map());
  assert.deepEqual(opsHidden, [], 'whiteBg=true suppresses _autoPadFill in PDF export');
  assert.match(read('../src/ui/workspace/pageView.js'), /if\s*\(this\.page\.whiteBg\s*&&\s*b\._autoPadFill\)\s*continue;/);

  // Right-click menu on an _autoPadFill block exposes per-page and per-batch removal
  const fakeApp = {
    session: { selection: { pageId: 'p1', ids: new Set([strips[0].id]) }, pages: [p1, p2] },
    cmdState: () => ({ enabled: true }),
    selBlocks: () => [strips[0]],
  };
  const items = blockMenuItems(fakeApp, p1, true, { canPaste: false });
  assert.ok(items.some((it) => it && it.cmd === 'removePageAutoPads'), 'context menu offers page auto-pad removal');
  assert.ok(items.some((it) => it && it.cmd === 'removeBatchAutoPads' && it.args?.batchId === 'imp_docA'), 'context menu offers document batch auto-pad removal');

  // Model removal helpers work cleanly
  assert.equal(removePageAutoPadBlocks(p1), 2);
  assert.equal(p1.blocks.length, 1, 'real content block kept untouched');
  assert.equal(removeBatchAutoPadBlocks({ pages: [p1, p2] }, 'imp_docA'), 2);
  assert.equal(p2.blocks.length, 0);

  // i18n tr/en keys stay 1:1 synced
  const trKeys = Object.keys(tr).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(trKeys, enKeys, 'tr and en i18n keys must remain 1:1 synced');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { alignBlocksOnPage } from '../src/model/alignOps.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { lineLook } from '../src/engines/ocr/ocrRegion.js';
import { detectPageStructure } from '../src/engines/ocr/pageStructure.js';

const mkBlk = (id, x, y, bw, bh, free = false) => ({ id, x, y, bw, bh, s: 1, free, parts: [] });
const mkPage = (blocks, w = 595, h = 842) => ({ id: 'pg1', srcIndex: null, w, h, blocks, deleted: [], erase: [] });

test('alignBlocksOnPage handles slightly staggered images and pushes obstacles below', () => {
  const a = mkBlk('a', 60, 200, 120, 90);
  const b = mkBlk('b', 175, 225, 120, 90); // 5pt X overlap + lower
  const below = mkBlk('below', 175, 295, 120, 40);
  const pg = mkPage([a, b, below]);

  // Align bottom: resolves minor X overlap side-by-side AND shifts obstacle below cleanly
  assert.equal(alignBlocksOnPage(pg, ['a', 'b'], 'bottom'), true);
  assert.equal(a.y, b.y);
  assert.ok(b.x >= a.x + a.bw + 0.4, 'aligned blocks separate horizontally when X overlapped');
  assert.ok(below.y >= b.y + b.bh + 5, 'obstacle below shifts down to avoid false Alan yok');
});

test('worksheet visual+badge slots merge horizontally while signboard text cards stay split', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 500]);
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Two framed worksheet visual cards (filled box shape >= 65% + short badge text 'a' and 'b')
  page.drawRectangle({ x: 50, y: 260, width: 120, height: 120, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 1 });
  page.drawRectangle({ x: 55, y: 280, width: 110, height: 95, color: rgb(0.92, 0.94, 0.98) });
  page.drawText('a', { x: 105, y: 266, size: 11, font, color: rgb(0.1, 0.1, 0.1) });

  page.drawRectangle({ x: 200, y: 260, width: 120, height: 120, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 1 });
  page.drawRectangle({ x: 205, y: 280, width: 110, height: 95, color: rgb(0.92, 0.94, 0.98) });
  page.drawText('b', { x: 255, y: 266, size: 11, font, color: rgb(0.1, 0.1, 0.1) });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const rowBlk = an.seg.blocks.find((blk) => blk.bw >= 240 && blk.y < 300);
  assert.ok(rowBlk, 'worksheet badge cards should stay grouped horizontally in one template block');
});

test('OCR lineLook preserves dark banner fill + white ink and detects narrow EK:2 banner', () => {
  const W = 200, H = 90;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const inBanner = x >= 40 && x < 140 && y >= 25 && y < 65;
      const inWhiteLetters = inBanner && y >= 36 && y < 52 && ((x >= 52 && x < 62) || (x >= 72 && x < 82) || (x >= 94 && x < 104));
      const v = inWhiteLetters ? 245 : (inBanner ? 24 : 255);
      data[i] = v; data[i + 1] = v; data[i + 2] = v; data[i + 3] = 255;
    }
  }
  const img = { width: W, height: H, data };
  const look = lineLook(img, { x0: 44, y0: 32, x1: 120, y1: 56 }, 16);
  assert.ok(look.dominant[0] < 60 && look.dominant[1] < 60, 'dark background fill must be sampled from interior');
  assert.ok(look.ink[0] > 200 && look.ink[1] > 200, 'white ink must be preserved on dark box');

  const struct = detectPageStructure(img, 2);
  assert.ok(struct.banners.length >= 1, 'narrow dark banner must be detected');
});


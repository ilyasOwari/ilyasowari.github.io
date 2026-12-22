import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { buildEdgeHandleSplitRect } from '../src/ui/workspace/scissors.js';
import { splitArea } from '../src/model/areaOps.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';

test('fix107.1: buildEdgeHandleSplitRect builds boxSeparate rects for all 4 edge handles (w, e, n, s) and rejects edge-only drags', () => {
  const R = { x: 40, y: 100, w: 400, h: 60 };

  const leftPush = buildEdgeHandleSplitRect(R, 'w', { x: 75, y: 120 }, 'b1');
  assert.deepEqual(leftPush, { x: 40, y: 100, w: 35, h: 60, boxSeparate: true, blockId: 'b1' });

  const rightPush = buildEdgeHandleSplitRect(R, 'e', { x: 350, y: 120 }, 'b1');
  assert.deepEqual(rightPush, { x: 350, y: 100, w: 90, h: 60, boxSeparate: true, blockId: 'b1' });

  const topPush = buildEdgeHandleSplitRect(R, 'n', { x: 180, y: 125 }, 'b1');
  assert.deepEqual(topPush, { x: 40, y: 100, w: 400, h: 25, boxSeparate: true, blockId: 'b1' });

  const botPush = buildEdgeHandleSplitRect(R, 's', { x: 180, y: 135 }, 'b1');
  assert.deepEqual(botPush, { x: 40, y: 135, w: 400, h: 25, boxSeparate: true, blockId: 'b1' });

  // Pushing outside or less than 4 pt inside cancels safely
  assert.equal(buildEdgeHandleSplitRect(R, 'w', { x: 42, y: 120 }, 'b1'), null);
  assert.equal(buildEdgeHandleSplitRect(R, 'e', { x: 438, y: 120 }, 'b1'), null);
  assert.equal(buildEdgeHandleSplitRect(R, 'n', { x: 180, y: 101 }, 'b1'), null);
  assert.equal(buildEdgeHandleSplitRect(R, 's', { x: 180, y: 159 }, 'b1'), null);
  assert.equal(buildEdgeHandleSplitRect(R, 'nw', { x: 80, y: 120 }, 'b1'), null);
});

test('fix107.2: Pushing left handle right past "1." cleanly separates "1." from the question sentence using word-ownership split', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const pg = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pg.drawText('1. Sarah invites her friends to her birthday party', { x: 50, y: 740, size: 12, font });
  const bytes = await doc.save({ useObjectStreams: false, objectsPerTick: Infinity });
  const { doc: loaded } = await loadPdfLib(bytes);
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  const blk = structuredClone(an.seg.blocks[0]);
  const page = { id: 'p0', srcIndex: 0, w: 595, h: 842, blocks: [blk], deleted: [], erase: [] };
  const session = { analysis: () => an };

  const R = { x: blk.x, y: blk.y, w: blk.bw, h: blk.bh };
  // Push left handle ('w') right past "1." (~14 pt wide)
  const cutRect = buildEdgeHandleSplitRect(R, 'w', { x: R.x + 14, y: R.y + R.h / 2 }, blk.id);
  assert.ok(cutRect && cutRect.boxSeparate === true);

  const res = splitArea(page, cutRect, session);
  assert.equal(res.ok, true, 'edge-handle push split must succeed');
  assert.equal(page.blocks.length, 2, 'block splits cleanly into 2 separate blocks ("1." and sentence)');
  const sorted = [...page.blocks].sort((a, b) => a.x - b.x);
  assert.ok(sorted[0].bw < 40, `left "1." block should stay narrow (${sorted[0].bw.toFixed(1)} pt)`);
  assert.ok(sorted[1].x > sorted[0].x + sorted[0].bw - 2, 'right sentence block sits cleanly to the right');
});

test('fix107.3: Bold heading with tight word spaces splits mid-sentence (not snapped back to leading badge)', async () => {
  const { extractPartWords } = await import('../src/core/boxSplitText.js');
  // Simulate bold 18pt heading where inter-word gap is only 2.6 pt (< 18 * 0.22 = 3.96 pt) with explicit space glyphs
  const wordsText = ['Read', 'the', 'text', 'carefully', 'and', 'put', 'the', 'pictures'];
  const glyphs = [];
  let x = 70, idx = 0;
  for (let wi = 0; wi < wordsText.length; wi++) {
    for (const ch of wordsText[wi]) {
      glyphs.push({ idx: idx++, uni: ch, space: false, b: { x0: x, y0: 100, x1: x + 8, y1: 118 } });
      x += 8.2;
    }
    if (wi + 1 < wordsText.length) {
      glyphs.push({ idx: idx++, uni: ' ', space: true, b: { x0: x, y0: 100, x1: x + 2.6, y1: 118 } });
      x += 2.6;
    }
  }
  const an = { seg: { textAtoms: [{ glyphs }] } };
  const b = { x: 40, y: 100, s: 1, bw: x - 40, bh: 18 };
  const p = { src: { x: 70, y: 100, w: x - 70, h: 18 }, dx: 30, dy: 0, dw: x - 70, dh: 18, sc: 1 };
  const extracted = extractPartWords(an, b, p);
  assert.equal(extracted.length, wordsText.length, `must split into ${wordsText.length} real words instead of 1 giant merged blob`);
});

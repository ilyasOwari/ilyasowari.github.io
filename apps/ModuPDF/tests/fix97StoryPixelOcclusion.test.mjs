import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findSuspectOccludedGlyphs, markPixelOccludedGlyphs } from '../src/engines/story/storyOcclusion.js';
import { extractStoryTextGroups } from '../src/engines/story/storyConvert.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';

const ORTAOKUL_PDF = 'F:/İndirilenler/6af96ff2c0ddd811936690_ortaokulkasim2026.pdf';

test('findSuspectOccludedGlyphs flags only glyphs painted before a later overlapping cover', () => {
  const gBuried = { idx: 0, uni: 'A', paintSeq: 10, Tr: 0, ub: { x0: 100, y0: 100, x1: 112, y1: 116 } };
  const gSpace = { idx: 1, uni: ' ', paintSeq: 11, Tr: 0, ub: { x0: 112, y0: 100, x1: 116, y1: 116 } };
  const gVisible = { idx: 2, uni: 'B', paintSeq: 50, Tr: 0, ub: { x0: 100, y0: 100, x1: 112, y1: 116 } };
  const an = {
    M: [1, 0, 0, 1, 0, 0],
    interp: {
      glyphs: [gBuried, gSpace, gVisible],
      items: [
        { kind: 'image', paintSeq: 30, ca: 1, hasSmask: true, soft: true, bbox: { x0: 50, y0: 50, x1: 200, y1: 200 } },
      ],
    },
  };
  const suspects = findSuspectOccludedGlyphs(an, 595, 842);
  assert.equal(suspects.length, 1);
  assert.equal(suspects[0], gBuried);
});

test('markPixelOccludedGlyphs marks hidden glyphs _occluded while keeping visible ones', () => {
  const w = 100, h = 100;
  const noText = new Uint8Array(w * h * 4).fill(240);
  const suspectOnly = new Uint8Array(w * h * 4).fill(240);
  // Paint visible ink only inside gVisible (x=60..70, y=20..30)
  for (let y = 22; y <= 28; y++) {
    for (let x = 62; x <= 68; x++) {
      const p = (y * w + x) * 4;
      suspectOnly[p] = 20; suspectOnly[p + 1] = 20; suspectOnly[p + 2] = 20;
    }
  }
  const gHidden = { idx: 0, uni: 'X', ub: { x0: 10, y0: 20, x1: 20, y1: 30 } };
  const gVisible = { idx: 1, uni: 'Y', ub: { x0: 60, y0: 20, x1: 70, y1: 30 } };
  const count = markPixelOccludedGlyphs([gHidden, gVisible], suspectOnly, noText, w, h, w, h);
  assert.equal(count, 1);
  assert.equal(gHidden._occluded, true);
  assert.equal(gVisible._occluded, undefined);
});

test('ortaokulkasim Page 16: buried draft heading is flagged as suspect while real red heading is not', { skip: !fs.existsSync(ORTAOKUL_PDF) }, async () => {
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(ORTAOKUL_PDF)));
  const an = analyzePage(doc, 15, new FontCache(doc.context));
  const suspects = findSuspectOccludedGlyphs(an, 595, 842);
  const buriedHeader = suspects.filter((g) => g.paintSeq < 100 && g.ub.y0 >= 490 && g.ub.y1 <= 525);
  const redHeader = suspects.filter((g) => g.paintSeq >= 530 && g.paintSeq <= 570);
  assert.ok(buriedHeader.length >= 60, `expected buried draft header glyphs to be flagged, got ${buriedHeader.length}`);
  assert.equal(redHeader.length, 0, 'foreground red heading must NOT be flagged as suspect');

  // When those buried glyphs are marked _occluded (as pixel diff does), extractStoryTextGroups keeps ONLY the red heading
  for (const g of buriedHeader) g._occluded = true;
  const groups = extractStoryTextGroups(an);
  const headerTexts = groups
    .filter((gr) => gr.b && gr.b.y0 >= 490 && gr.b.y1 <= 530)
    .map((gr) => (gr.lines || []).join(' '));
  assert.ok(headerTexts.some((t) => /ilginç bir bilgiye geçelim/i.test(t)), 'red heading must survive');
  assert.ok(!headerTexts.some((t) => /Sıkı Durun/i.test(t)), 'buried draft heading must be completely gone');
});

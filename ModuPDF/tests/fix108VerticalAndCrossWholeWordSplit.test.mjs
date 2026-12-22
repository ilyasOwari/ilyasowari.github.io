import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { splitArea } from '../src/model/areaOps.js';
import { extractPartWords } from '../src/core/boxSplitText.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';

async function makeStaggeredParagraphPage() {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const pg = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const lines = [
    'Stop for a second and think about school! Every day is fun.',
    'Imagine starting your day with a creative writing club now.',
    'After that, it is time to enter the world of maths today.',
    'With a timetable full of exciting clubs, fun lessons wait.',
  ];
  lines.forEach((ln, i) => pg.drawText(ln, { x: 50, y: 740 - i * 18, size: 11, font }));
  const bytes = await doc.save({ useObjectStreams: false, objectsPerTick: Infinity });
  const { doc: loaded } = await loadPdfLib(bytes);
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const blk = structuredClone(an.seg.blocks[0]);
  return {
    an,
    blk,
    page: { id: 'p0', srcIndex: 0, w: 595, h: 842, blocks: [blk], deleted: [], erase: [] },
    session: { analysis: () => an },
  };
}

function collectBlockWordGlyphSets(an, blocks) {
  const all = [];
  for (const b of blocks) {
    for (const p of b.parts || []) {
      const ws = extractPartWords(an, b, p);
      for (const w of ws) all.push(w.glyphIds.join(','));
    }
  }
  return all;
}

test('fix108.1: Vertical line cut (boxSeparate) across staggered multi-line paragraph keeps every word 100% whole with zero sliced letters', async () => {
  const { an, blk, page, session } = await makeStaggeredParagraphPage();
  const origWords = collectBlockWordGlyphSets(an, [blk]).sort();
  const midX = blk.x + blk.bw * 0.5;
  const res = splitArea(page, { x: blk.x, y: blk.y, w: midX - blk.x, h: blk.bh, boxSeparate: true, blockId: blk.id }, session);
  assert.equal(res.ok, true);
  assert.equal(page.blocks.length, 2);

  const afterWords = collectBlockWordGlyphSets(an, page.blocks).sort();
  assert.deepEqual(afterWords, origWords, 'every single word must remain intact and appear in exactly one half (zero sliced letters)');
});

test('fix108.2: 4-way cross split (splitCrossArea) keeps every word whole across all 4 quadrants with zero sliced letters', async () => {
  const { an, blk, page, session } = await makeStaggeredParagraphPage();
  const origWords = collectBlockWordGlyphSets(an, [blk]).sort();
  const midX = blk.x + blk.bw * 0.5;
  const midY = blk.y + blk.bh * 0.5;
  const res = splitArea(page, { mode: 'cross', cutX: midX, cutY: midY, blockId: blk.id }, session);
  assert.equal(res.ok, true);
  assert.equal(page.blocks.length, 4);

  const afterWords = collectBlockWordGlyphSets(an, page.blocks).sort();
  assert.deepEqual(afterWords, origWords, 'every word across all 4 quadrants must stay whole without slicing or duplicating any glyph');
});

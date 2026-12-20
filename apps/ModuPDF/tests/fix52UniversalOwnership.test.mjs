import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PDFDocument, StandardFonts, PDFName } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { buildSourceForms } from '../src/engines/export/partBuilder.js';
import { apply } from '../src/core/geometry.js';
import { expandLinked, isLinkSelection, remapClonedLinks } from '../src/model/blockLinks.js';
import { assignGlyphs, makePartSkipTest } from '../src/ui/workspace/glyphLayer.js';
import { findClusters } from '../src/engines/text/textModel.js';
import { newId } from '../src/model/blockOps.js';

function recsFromAnalysis(an) {
  const recs = [];
  for (const g of an.interp.glyphs) {
    if (!g || g.Tr === 3 || g.Tr === 7 || g.x == null) continue;
    const [px, py] = apply(an.M, g.x, g.y);
    const dx = (g.ucx ?? px) - px, dy = (g.ucy ?? py) - py;
    const d = `M${dx - 2} ${dy - 2} L${dx + 2} ${dy - 2} L${dx + 2} ${dy + 2} L${dx - 2} ${dy + 2} Z`;
    recs.push({ d, m: [1, 0, 0, 1, px, py], fill: '#000', alpha: 1, _idx: g.idx });
  }
  return recs;
}

test('fix52.1: remapClonedLinks isolates pasted linked pairs from originals and unlinks lone half-links', () => {
  const origBubble = { id: 'b1', kind: 'inserted', _link: 'L_orig', x: 40, y: 40, bw: 120, bh: 60 };
  const origText = { id: 'b2', kind: 'inserted', _link: 'L_orig', x: 50, y: 50, bw: 90, bh: 30, inserted: { type: 'text' } };

  const copyPair = [
    { ...origBubble, id: 'b3' },
    { ...origText, id: 'b4' },
  ];
  remapClonedLinks(copyPair, newId);
  assert.ok(copyPair[0]._link && copyPair[0]._link !== 'L_orig');
  assert.equal(copyPair[0]._link, copyPair[1]._link);

  const page = { blocks: [origBubble, origText, ...copyPair] };
  assert.deepEqual(expandLinked(page, ['b3']).sort(), ['b3', 'b4']);
  assert.deepEqual(expandLinked(page, ['b1']).sort(), ['b1', 'b2']);
  assert.equal(isLinkSelection(page, copyPair), true);

  const copySingle = [{ ...origBubble, id: 'b5' }];
  remapClonedLinks(copySingle, newId);
  assert.equal(copySingle[0]._link, undefined);
});

test('fix52.2: buildSourceForms excludes glyphs wholly outside their PDF clip box (clippedAway)', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Visible', { x: 100, y: 700, size: 12, font });

  const res = page.node.Resources();
  const fontKeys = [...res.get(PDFName.of('Font')).keys()];
  const fKey = fontKeys[0].decodeText();
  const clipStream = doc.context.stream(`q 0 0 10 10 re W n BT /${fKey} 12 Tf 100 720 Td (Phantom) Tj ET Q\n`);
  page.node.addContentStream(doc.context.register(clipStream));

  const bytes = await doc.save({ useObjectStreams: false });
  const { doc: workDoc } = await loadPdfLib(bytes);
  const an = analyzePage(workDoc, 0, new FontCache(workDoc.context));

  const outDoc = await PDFDocument.create();
  const part = { id: 'p1', kind: 'text', editable: true, src: { x: 80, y: 100, w: 120, h: 60 }, dx: 0, dy: 0, dw: 120, dh: 60 };
  const sf = buildSourceForms(outDoc, an, part);
  const textStream = outDoc.context.lookup(sf.text);
  const rawBytes = textStream.contents ? inflateSync(textStream.contents) : new Uint8Array(0);
  const decoded = new TextDecoder('latin1').decode(rawBytes);
  const glyphStrings = (decoded.match(/<[0-9a-fA-F]+>|\([^)]+\)/g) || []).length;
  assert.equal(glyphStrings, 1, `expected only 1 visible glyph string in textForm (clipped Phantom excluded), got ${glyphStrings}: ${decoded}`);
});

test('fix52.3: real analyzePage overlapping thin line (removedG) does not steal glyphs from text part', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const text = 'Ingilizce Ogretmeni - Sinav Hazirlik';
  page.drawText(text, { x: 100, y: 100, size: 11, font });

  // Draw a thin horizontal rule directly overlapping the text glyph centers
  const lineStream = doc.context.stream('q 0.5 w 95 103 m 320 103 l S Q\n');
  page.node.addContentStream(doc.context.register(lineStream));

  const bytes = await doc.save({ useObjectStreams: false });
  const { doc: workDoc } = await loadPdfLib(bytes);
  const an = analyzePage(workDoc, 0, new FontCache(workDoc.context));
  const parts = an.seg.blocks.flatMap((b) => b.parts || []);
  const recs = recsFromAnalysis(an);
  assert.equal(recs.length, text.length, 'expected all glyphs');

  const graphicPart = parts.find((p) => p.kind === 'graphic');
  const textPart = parts.find((p) => p.kind === 'text' || p.editable);
  assert.ok(graphicPart && graphicPart.removedG && graphicPart.removedG.length > 0, 'graphicPart must have removedG from isolateForeignBlockGlyphs');
  assert.ok(textPart, 'textPart must exist');

  // Without skipPart, smaller graphicPart steals overlapping letters from textPart
  const withoutSkip = assignGlyphs({ recs, scale: 1 }, parts, null, null);
  assert.ok((withoutSkip.own.get(graphicPart) || []).length > 0, 'baseline without skipPart steals glyphs');
  assert.ok((withoutSkip.own.get(textPart) || []).length < recs.length);

  // With skipPart, textPart keeps all 36 glyphs and graphicPart gets 0
  const skipPart = makePartSkipTest(an, parts, 1);
  const { own, rest } = assignGlyphs({ recs, scale: 1 }, parts, null, skipPart);

  assert.equal((own.get(textPart) || []).length, recs.length, 'all glyphs must remain owned by textPart');
  assert.equal((own.get(graphicPart) || []).length, 0, 'graphicPart must not steal its removedG glyphs');
  assert.equal(rest.length, 0, 'no glyph should be left unassigned');
});

test('fix52.4: Duzenle word deletion (edit.removeGlyphs) keeps ownership on edited part and never leaks to pLine or pOuter', async () => {
  const gl = [
    { idx: 0, x: 100, y: 642, ucx: 102, ucy: 200, Tr: 0 },
    { idx: 1, x: 110, y: 642, ucx: 112, ucy: 200, Tr: 0 },
    { idx: 2, x: 120, y: 642, ucx: 122, ucy: 200, Tr: 0 },
  ];
  const an = { M: [1, 0, 0, -1, 0, 842], interp: { glyphs: gl } };
  const pLine = {
    id: 'p_line', kind: 'graphic', editable: false,
    src: { x: 96, y: 196, w: 30, h: 8 },
    removedG: [0, 1, 2],
  };
  const pText = {
    id: 'p_text', kind: 'text', editable: true,
    src: { x: 95, y: 190, w: 40, h: 20 },
    edit: { removeGlyphs: [0, 1] },
  };
  const pOuter = {
    id: 'p_outer', kind: 'graphic', editable: false,
    src: { x: 80, y: 180, w: 150, h: 50 },
    removedG: [0, 1, 2],
  };
  const recs = [
    { d: 'M0 0 L4 0 L4 8 L0 8 Z', m: [1, 0, 0, 1, 100, 200], fill: '#000', alpha: 1 },
    { d: 'M0 0 L4 0 L4 8 L0 8 Z', m: [1, 0, 0, 1, 110, 200], fill: '#000', alpha: 1 },
    { d: 'M0 0 L4 0 L4 8 L0 8 Z', m: [1, 0, 0, 1, 120, 200], fill: '#000', alpha: 1 },
  ];
  const parts = [pOuter, pLine, pText];
  const skipPart = makePartSkipTest(an, parts, 1);
  const { own, rest } = assignGlyphs({ recs, scale: 1 }, parts, null, skipPart);

  assert.equal((own.get(pText) || []).length, 3, 'pText must retain all 3 glyph records (including edit-deleted ones)');
  assert.equal((own.get(pLine) || []).length, 0, 'smaller pLine must not steal edit-deleted glyphs');
  assert.equal((own.get(pOuter) || []).length, 0, 'pOuter must not steal pText glyphs');
  assert.equal(rest.length, 0);

  // Real analyzePage + findClusters word-deletion check on thin-line overlap
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Ingilizce Ogretmeni', { x: 100, y: 100, size: 11, font });
  page.node.addContentStream(doc.context.register(doc.context.stream('q 0.5 w 95 103 m 240 103 l S Q\n')));
  const { doc: workDoc } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const realAn = analyzePage(workDoc, 0, new FontCache(workDoc.context));
  const realParts = realAn.seg.blocks.flatMap((b) => b.parts || []);
  const realText = realParts.find((p) => p.kind === 'text' || p.editable);
  const realGraphic = realParts.find((p) => p.kind === 'graphic');
  const clusters = findClusters(realAn, realText);
  assert.ok(clusters.length > 0 && clusters[0].para && realAn.interp.glyphs.length >= 9);
  const firstWord = (clusters[0].para.charGlyphs || realAn.interp.glyphs).slice(0, 9).filter(Boolean);
  realText.edit = { removeGlyphs: firstWord.map((g) => g.idx) };

  const realRecs = recsFromAnalysis(realAn);
  const realSkip = makePartSkipTest(realAn, realParts, 1);
  const realRes = assignGlyphs({ recs: realRecs, scale: 1 }, realParts, null, realSkip);
  assert.equal((realRes.own.get(realGraphic) || []).length, 0, 'graphicPart must still get 0 glyphs after word deletion');
  assert.equal((realRes.own.get(realText) || []).length, realRecs.length, 'textPart must retain all glyphs after word deletion');
});

test('fix52.5: disowned removedG with no other active owner does not skip on the only remaining part', () => {
  const gl = [
    { idx: 0, x: 100, y: 642, ucx: 102, ucy: 200, Tr: 0 },
    { idx: 1, x: 110, y: 642, ucx: 112, ucy: 200, Tr: 0 },
  ];
  const an = { M: [1, 0, 0, -1, 0, 842], interp: { glyphs: gl } };
  const pOnly = {
    id: 'p_only', kind: 'graphic', editable: false,
    src: { x: 90, y: 190, w: 40, h: 20 },
    removedG: [0, 1],
  };
  const pDeletedOwner = {
    id: 'p_wm', kind: 'text', watermark: true,
    src: { x: 90, y: 190, w: 40, h: 20 },
  };
  const recs = [
    { d: 'M0 0 L4 0 L4 8 L0 8 Z', m: [1, 0, 0, 1, 100, 200], fill: '#000', alpha: 1 },
    { d: 'M0 0 L4 0 L4 8 L0 8 Z', m: [1, 0, 0, 1, 110, 200], fill: '#000', alpha: 1 },
  ];
  const skipPart = makePartSkipTest(an, [pOnly, pDeletedOwner], 1);
  assert.equal(skipPart, null, 'watermark/absent owner must not activate skipPart');
  const { own } = assignGlyphs({ recs, scale: 1 }, [pOnly], null, skipPart);
  assert.equal((own.get(pOnly) || []).length, 2);
});

test('fix52.6: same-origin duplicate glyph guard prevents skipping a kept glyph sharing origin with removedG', () => {
  const gl = [
    { idx: 0, x: 100, y: 642, ucx: 102, ucy: 200, Tr: 0 },
    { idx: 1, x: 100, y: 642, ucx: 102, ucy: 200, Tr: 0 },
  ];
  const an = { M: [1, 0, 0, -1, 0, 842], interp: { glyphs: gl } };
  const pPrimary = {
    id: 'p_primary', kind: 'text', editable: true,
    src: { x: 90, y: 190, w: 40, h: 20 },
    removedG: [0],
  };
  const pOther = {
    id: 'p_other', kind: 'text', editable: true,
    src: { x: 80, y: 180, w: 80, h: 40 },
    removedG: [1],
  };
  const recs = [
    { d: 'M0 0 L4 0 L4 8 L0 8 Z', m: [1, 0, 0, 1, 100, 200], fill: '#000', alpha: 1 },
  ];
  const skipPart = makePartSkipTest(an, [pPrimary, pOther], 1);
  assert.ok(skipPart, 'skipPart should be created');
  assert.equal(skipPart(pPrimary, recs[0]), false, 'pPrimary owns idx 1 at same origin so rec must NOT be skipped');
  assert.equal(skipPart(pOther, recs[0]), false, 'pOther owns idx 0 at same origin so rec must NOT be skipped');
});

const CORPUS_PDFS = [
  'C:/Users/Owari/.gemini/antigravity/brain/03c873a1-22bf-4311-93c9-4c33977947ad/.user_uploaded/media_1795825959436_030012b9.pdf',
  'C:/Users/Owari/.gemini/antigravity/brain/03c873a1-22bf-4311-93c9-4c33977947ad/.user_uploaded/media_1795825959437_b56ff5cb.pdf',
];

test('fix52.7: real PDF corpus sweep keeps removedG ownership consistent without errors', async (t) => {
  const existing = CORPUS_PDFS.filter((p) => existsSync(p));
  if (!existing.length) {
    t.skip('corpus PDFs not present on this machine');
    return;
  }
  await loadStd14().catch(() => null);
  for (const pdfPath of existing) {
    const bytes = new Uint8Array(readFileSync(pdfPath));
    const { doc: workDoc } = await loadPdfLib(bytes);
    const fontCache = new FontCache(workDoc.context);
    const pageCount = Math.min(workDoc.getPageCount(), 3);
    for (let pi = 0; pi < pageCount; pi++) {
      const an = analyzePage(workDoc, pi, fontCache);
      const parts = an.seg.blocks.flatMap((b) => b.parts || []);
      const recs = recsFromAnalysis(an);
      const skipPart = makePartSkipTest(an, parts, 1);
      const { own } = assignGlyphs({ recs, scale: 1 }, parts, null, skipPart);
      assert.ok(own instanceof WeakMap || own instanceof Map);
      if (skipPart) {
        for (const p of parts) {
          if (p.removedG && p.removedG.length) {
            assert.equal((own.get(p) || []).every((r) => !skipPart(p, r)), true);
          }
        }
      }
    }
  }
});

// fix47 (EBA exam): a transparency-group watermark whose own `gs` resets ca to 1 still reports the
// group's alpha, so the pale text is found as a watermark; a watermark part never swallows body text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assignGlyphs, makeWmRecTest } from '../src/ui/workspace/glyphLayer.js';

async function buildDoc() {
  const { PDFDocument, StandardFonts, PDFName, PDFRawStream } = await import('../vendor/pdf-lib.esm.min.js');
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const ctx = doc.context;
  const gs = ctx.obj({ Type: 'ExtGState', ca: 1, CA: 1 });
  const gsLow = ctx.obj({ Type: 'ExtGState', ca: 0.12, CA: 0.12 });
  const body = 'BT /F1 11 Tf 40 760 Td (Hello! I am Mia, and I am from Italy. Today I am here.) Tj ET\nBT /F1 11 Tf 40 740 Td (Second line of the reading text that the watermark crosses.) Tj ET\n';
  const form = ctx.stream('q 0.85 0.18 0.13 rg 0.85 0.18 0.13 RG /G3 gs BT /F1 40 Tf 0.7071 0.7071 -0.7071 0.7071 120 520 Tm (Dikkat! Bu evrak cevap anahtaridir.) Tj ET Q', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 595, 842],
    Group: ctx.obj({ S: 'Transparency', I: true, Type: 'Group' }),
    Resources: ctx.obj({ Font: ctx.obj({ F1: font.ref }), ExtGState: ctx.obj({ G3: gs }) }),
  });
  const formRef = ctx.register(form);
  const res = page.node.Resources();
  res.set(PDFName.of('XObject'), ctx.obj({ X12: formRef }));
  res.set(PDFName.of('ExtGState'), ctx.obj({ G11: gsLow }));
  res.set(PDFName.of('Font'), ctx.obj({ F1: font.ref }));
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(body + 'q /G11 gs /X12 Do Q\n')));
  return doc.save();
}

test('a transparency-group watermark keeps its alpha and is removed from the text lines', async () => {
  const { loadPdfLib } = await import('../src/engines/pdf/pdfLoader.js');
  const { analyzePage } = await import('../src/engines/pdf/analyze.js');
  const { FontCache } = await import('../src/engines/pdf/fonts.js');
  const { doc } = await loadPdfLib(new Uint8Array(await buildDoc()));
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const wmG = an.interp.glyphs.filter((g) => an.wmGlyphSet.has(g.idx));
  assert.ok(wmG.length >= 30, 'watermark glyphs found: ' + wmG.length);
  assert.ok(wmG.every((g) => Math.abs(g.ca - 0.12) < 1e-9), 'effective alpha = group alpha');
  const body = an.interp.glyphs.filter((g) => !an.wmGlyphSet.has(g.idx));
  assert.ok(body.length > 80 && body.every((g) => g.ca === 1));
  assert.ok(an.seg.blocks.some((b) => b.watermark), 'a watermark block exists');
  assert.ok(an.seg.textAtoms.every((l) => !/Dikkat/.test(l.text || '')), 'watermark text is not a text line');
});

test('a watermark part owns only watermark glyphs; body glyphs under it go to their own part', () => {
  const rec = (x, y) => ({ m: [1, 0, 0, 1, x, y], d: 'M0 0' });
  const G = { scale: 1, recs: [rec(50, 50), rec(60, 60), rec(500, 500)] };
  const wm = { src: { x: 0, y: 0, w: 100, h: 100 }, watermark: true };
  const body = { src: { x: 0, y: 0, w: 200, h: 200 } };
  const isWm = (r) => r.m[4] === 60;
  const { own, rest } = assignGlyphs(G, [wm, body], isWm);
  assert.deepEqual(own.get(wm).map((r) => r.m[4]), [60]);
  assert.deepEqual(own.get(body).map((r) => r.m[4]), [50]);
  assert.equal(rest.length, 1);
  assert.equal(assignGlyphs(G, [wm, body]).own.get(wm).length, 2, 'without a watermark test nothing changes');
  assert.equal(makeWmRecTest({ wmGlyphSet: new Set() }, 1), null);
});

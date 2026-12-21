import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, PDFObjectCopier, PDFName, PDFDict, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import fontkit from '../vendor/fontkit.esm.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontEmbedder } from '../src/engines/export/fontEmbedder.js';
import { composePage } from '../src/engines/export/pageComposer.js';
import { vecRuleOps, lineOf } from '../src/engines/export/vecRules.js';
import { boxPath } from '../src/engines/export/boxOps.js';
import { partSlices } from '../src/engines/export/partBuilder.js';

test('side-by-side signboard/card blocks segment into independent horizontal blocks', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Left card: stroked frame (40..250, 100..260 UI -> PDF y 140..300) + text
  page.drawRectangle({ x: 40, y: 140, width: 210, height: 160, borderColor: rgb(0.2, 0.3, 0.5), borderWidth: 1.5 });
  page.drawText('Sol Kart Baslik', { x: 60, y: 265, size: 13, font, color: rgb(0.1, 0.1, 0.1) });
  page.drawText('Icerik satir 1', { x: 60, y: 235, size: 10, font, color: rgb(0.2, 0.2, 0.2) });

  // Right card: stroked frame (310..520, gap = 60pt) + text
  page.drawRectangle({ x: 310, y: 140, width: 210, height: 160, borderColor: rgb(0.2, 0.5, 0.3), borderWidth: 1.5 });
  page.drawText('Sag Kart Baslik', { x: 330, y: 265, size: 13, font, color: rgb(0.1, 0.1, 0.1) });
  page.drawText('Icerik satir 2', { x: 330, y: 235, size: 10, font, color: rgb(0.2, 0.2, 0.2) });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const cardBlocks = an.seg.blocks.filter((b) => b.bw > 150 && b.bh > 100);
  assert.equal(cardBlocks.length, 2, 'side-by-side cards must remain two separate blocks');
  assert.ok(cardBlocks[0].x < 100 && cardBlocks[0].x + cardBlocks[0].bw < 280);
  assert.ok(cardBlocks[1].x > 290);
});

test('rounded stroked frame is recognized and redrawn as Bezier vectors when stretched', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Kutu', { x: 75, y: 160, size: 12, font });
  const saved = await doc.save({ useObjectStreams: false });
  const loaded = await PDFDocument.load(saved, { updateMetadata: false });
  loaded.registerFontkit(fontkit);
  const lp = loaded.getPage(0);
  const framePath = boxPath({ x: 50, y: 120, w: 120, h: 60, r: 8 });
  const extra = loaded.context.flateStream(`q 0.1 0.2 0.6 RG 1.5 w ${framePath} S Q`);
  const curC = lp.node.get(PDFName.of('Contents'));
  const prev = curC && curC.asArray ? curC.asArray() : [curC];
  lp.node.set(PDFName.of('Contents'), loaded.context.obj([...prev, loaded.context.register(extra)]));

  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const gi = an.atoms.gfx.findIndex((g) => g.stroke && g.item && g.item.roundR > 0);
  assert.ok(gi >= 0, 'expected rounded stroked path item');
  const line = lineOf(an.atoms.gfx[gi]);
  assert.equal(line.dir, 'rr');
  assert.ok(Math.abs(line.r - 8) < 0.6, 'expected radius ~8');

  const part = {
    id: 'p1', obj: 'deco', src: { x: 48, y: 118, w: 124, h: 64 }, keep: [gi],
    dw: 174, dh: 84, dx: 0, dy: 0, sc: 1,
    edit: { removeGlyphs: [], runs: [], deltaX: 50, delta: 20 },
  };
  const ops = vecRuleOps(an, part, partSlices(part));
  assert.equal(ops.length, 1);
  assert.ok(ops[0].includes(' c ') && ops[0].includes(' S Q'), 'rounded frame redrawn with Bezier curves instead of stretched raster/9-slice');
});

test('composePage strips invisible Tr=3 OCR glyphs beneath _ocrBlock / ocrId patches', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('KeepVis', { x: 40, y: 250, size: 12, font });
  const saved = await doc.save({ useObjectStreams: false });
  const loaded = await PDFDocument.load(saved, { updateMetadata: false });
  loaded.registerFontkit(fontkit);
  const lp = loaded.getPage(0);
  const fDict = loaded.context.lookup(lp.node.Resources().get(PDFName.of('Font')));
  const fontKey = fDict instanceof PDFDict ? [...fDict.keys()][0].decodeText().replace(/^\//, '') : 'F1';
  // Add two invisible Tr=3 text strings: one at y=200 (UI y ~100) under OCR patch, one at y=50 (UI y ~250) outside
  const invis = loaded.context.flateStream(`BT /${fontKey} 12 Tf 3 Tr 1 0 0 1 60 200 Tm (OldHidden) Tj 1 0 0 1 60 50 Tm (OtherHidden) Tj ET`);
  const curC = lp.node.get(PDFName.of('Contents'));
  const prev = curC && curC.asArray ? curC.asArray() : [curC];
  lp.node.set(PDFName.of('Contents'), loaded.context.obj([...prev, loaded.context.register(invis)]));

  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const ocrBlk = {
    id: 'b_ocr', kind: 'inserted', x: 55, y: 85, s: 1, bw: 90, bh: 24, parts: [],
    _ocrBlock: true,
    inserted: { type: 'text', paras: [{ text: 'NewOcr' }], size: 12, font: 'Carlito-Regular.ttf', color: [0, 0, 0] },
  };
  const copier = PDFObjectCopier.for(loaded.context, loaded.context);
  await composePage({
    doc: loaded,
    copy: (x) => copier.copy(x),
    fonts: new FontEmbedder(loaded),
    fontById: () => null,
    analysisOf: () => an,
  }, an, {
    id: 'p1', srcIndex: 0, w: an.geo.width, h: an.geo.height,
    blocks: [ocrBlk], deleted: [], erase: [{ x: 55, y: 85, w: 90, h: 24, ocrId: 'b_ocr' }],
  });

  const cStream = loaded.context.lookup(lp.node.get(PDFName.of('Contents')));
  const outOps = zlib.inflateSync(cStream.contents).toString('utf8');
  assert.ok(!outOps.includes('4f6c6448696464656e') && !outOps.includes('OldHidden'), 'old Tr=3 word under OCR patch must be purged');
  assert.ok(outOps.includes('OtherHidden') || outOps.includes('4f7468657248696464656e'), 'untouched Tr=3 word elsewhere stays');
});

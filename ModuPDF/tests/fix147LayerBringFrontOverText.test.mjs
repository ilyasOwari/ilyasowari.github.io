// fix147: Text stays on top of images/visuals by default, while explicit
// "Katman -> Öne getir / En öne / Arkaya gönder / En arkaya" actually brings
// images/blocks in front of text (and vice versa) on screen AND in PDF export.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, StandardFonts, PDFName, PDFObjectCopier } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { FontEmbedder } from '../src/engines/export/fontEmbedder.js';
import { composePage } from '../src/engines/export/pageComposer.js';
import {
  defaultBlockZTier,
  effectiveBlockZTier,
  sortBlocksByLayer,
  reorderBlocksLayer,
} from '../src/model/blockOps.js';

const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const mkImg = (id, x = 50, y = 50) => ({
  id, kind: 'inserted', x, y, s: 1, bw: 120, bh: 80, parts: [],
  inserted: { type: 'image', dataUrl: PNG_1X1 },
});
const mkTxt = (id, x = 60, y = 60) => ({
  id, kind: 'inserted', x, y, s: 1, bw: 120, bh: 24, parts: [],
  inserted: { type: 'text', text: 'Hello', paras: [{ text: 'Hello', marker: false }] },
});

test('fix147.1: default zTier puts live text above images, while forward/front brings image in front of text (even when image was already last in array)', () => {
  const txt = mkTxt('txt1');
  const img = mkImg('img1');
  // Array has [txt, img], yet visually text (tier 4) sits on top of img (tier 1) by default
  const page = { blocks: [txt, img] };
  assert.equal(defaultBlockZTier(img), 1);
  assert.equal(defaultBlockZTier(txt), 4);
  assert.deepEqual(sortBlocksByLayer(page.blocks).map((b) => b.id), ['img1', 'txt1']);

  // Right-click image -> Katman -> Öne getir
  assert.equal(reorderBlocksLayer(page, ['img1'], 'forward'), true);
  assert.equal(effectiveBlockZTier(img), 4);
  assert.deepEqual(sortBlocksByLayer(page.blocks).map((b) => b.id), ['txt1', 'img1']);

  // Calling Öne getir again at visual top is a clean no-op
  assert.equal(reorderBlocksLayer(page, ['img1'], 'forward'), false);

  // Arkaya gönder moves image back behind text
  assert.equal(reorderBlocksLayer(page, ['img1'], 'backward'), true);
  assert.deepEqual(sortBlocksByLayer(page.blocks).map((b) => b.id), ['img1', 'txt1']);

  // En öne brings image over text; En arkaya sends it back to tier 1 behind text
  assert.equal(reorderBlocksLayer(page, ['img1'], 'front'), true);
  assert.deepEqual(sortBlocksByLayer(page.blocks).map((b) => b.id), ['txt1', 'img1']);
  assert.equal(reorderBlocksLayer(page, ['img1'], 'back'), true);
  assert.equal(effectiveBlockZTier(img), 1);
  assert.deepEqual(sortBlocksByLayer(page.blocks).map((b) => b.id), ['img1', 'txt1']);
});

test('fix147.2: step-by-step forward/backward crosses multiple tiers cleanly and text can be sent behind an image', () => {
  const imgA = mkImg('imgA', 50, 50);
  const imgB = mkImg('imgB', 60, 60);
  const txtC = mkTxt('txtC', 70, 70);
  const page = { blocks: [imgA, txtC, imgB] };
  // Initial visual order: imgA (1), imgB (1), txtC (4)
  assert.deepEqual(sortBlocksByLayer(page.blocks).map((b) => b.id), ['imgA', 'imgB', 'txtC']);

  // Step 1 forward on imgA crosses imgB only (still behind txtC)
  assert.equal(reorderBlocksLayer(page, ['imgA'], 'forward'), true);
  assert.deepEqual(sortBlocksByLayer(page.blocks).map((b) => b.id), ['imgB', 'imgA', 'txtC']);

  // Step 2 forward on imgA crosses txtC
  assert.equal(reorderBlocksLayer(page, ['imgA'], 'forward'), true);
  assert.deepEqual(sortBlocksByLayer(page.blocks).map((b) => b.id), ['imgB', 'txtC', 'imgA']);

  // Sending txtC En arkaya puts txtC behind imgB as well
  assert.equal(reorderBlocksLayer(page, ['txtC'], 'back'), true);
  assert.deepEqual(sortBlocksByLayer(page.blocks).map((b) => b.id), ['txtC', 'imgB', 'imgA']);
  assert.equal(effectiveBlockZTier(txtC), 1);
});

test('fix147.3: PDF export (composePage) draws text above image by default, and image above text after Katman -> Öne getir', async () => {
  await loadStd14();
  const buildPdfOps = async (bringImageFront) => {
    const srcPdf = await PDFDocument.create();
    const p0 = srcPdf.addPage([400, 300]);
    const font = await srcPdf.embedFont(StandardFonts.Helvetica);
    p0.drawText('Top Layer Text', { x: 60, y: 200, size: 14, font });
    const bytes = await srcPdf.save({ useObjectStreams: false });
    const { doc: srcDoc } = await loadPdfLib(bytes);
    const an = analyzePage(srcDoc, 0, new FontCache(srcDoc.context));
    const txtBlk = JSON.parse(JSON.stringify(an.seg.blocks[0]));
    const imgBlk = mkImg('picFront', txtBlk.x - 5, txtBlk.y - 5);
    const pageModel = {
      id: 'p1', srcIndex: 0, w: an.geo.width, h: an.geo.height,
      blocks: [txtBlk, imgBlk], deleted: [], erase: [],
    };
    if (bringImageFront) {
      assert.equal(reorderBlocksLayer(pageModel, ['picFront'], 'front'), true);
    }
    const outPdf = await PDFDocument.load(bytes, { updateMetadata: false });
    const outAn = analyzePage(outPdf, 0, new FontCache(outPdf.context));
    const copier = PDFObjectCopier.for(outPdf.context, outPdf.context);
    await composePage({
      doc: outPdf,
      copy: (x) => copier.copy(x),
      fonts: new FontEmbedder(outPdf),
      fontById: () => null,
      analysisOf: () => outAn,
    }, outAn, pageModel);
    const cStream = outPdf.context.lookup(outPdf.getPage(0).node.get(PDFName.of('Contents')));
    return zlib.inflateSync(cStream.contents).toString('utf8');
  };

  // Default: image (PIM1) is drawn BEFORE promoted text (PFP1) -> text stays on top
  const defaultOps = await buildPdfOps(false);
  const defImg = defaultOps.indexOf('/PIM1 Do');
  const defTxt = defaultOps.indexOf('/PFP1 Do');
  assert.ok(defImg >= 0 && defTxt > defImg, `default export must draw image before text (img=${defImg}, txt=${defTxt})`);

  // After Katman -> En öne on image: image (PIM1) is drawn AFTER text (base stream) -> image is on top!
  const frontOps = await buildPdfOps(true);
  const frImg = frontOps.indexOf('/PIM1 Do');
  const frTxtBase = frontOps.indexOf('Top Layer Text');
  const frTxtForm = frontOps.indexOf('/PFP1 Do');
  assert.ok(frImg >= 0, 'front image must be drawn');
  assert.ok(frTxtForm < 0 || frImg > frTxtForm, 'front image must draw after any text form');
  if (frTxtBase >= 0) assert.ok(frImg > frTxtBase, 'front image must draw after base text');
});

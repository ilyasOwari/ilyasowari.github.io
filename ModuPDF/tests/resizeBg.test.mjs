import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, PDFObjectCopier, PDFName, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontEmbedder } from '../src/engines/export/fontEmbedder.js';
import { composePage } from '../src/engines/export/pageComposer.js';
import { buildSourceForms, assemblePart } from '../src/engines/export/partBuilder.js';
import { partNeedsPreview, partTransparent } from '../src/model/blockState.js';
import { cellFill, buildTableStyleProps } from '../src/core/tableStyle.js';
import { buildInsertedTableBlock } from '../src/ui/modals/insertTableModal.js';

const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('composePage & buildSourceForms preserve colored backgrounds when resizing an image block', async () => {
  const srcPdf = await PDFDocument.create();
  const page = srcPdf.addPage([400, 300]);
  // Full-page blue background (bgItems) + large green card panel + red graphic item inside block
  page.drawRectangle({ x: 0, y: 0, width: 400, height: 300, color: rgb(0.2, 0.45, 0.85) });
  page.drawRectangle({ x: 30, y: 40, width: 340, height: 220, color: rgb(0.85, 0.95, 0.88) });
  page.drawRectangle({ x: 100, y: 120, width: 80, height: 60, color: rgb(0.85, 0.15, 0.15) });
  const font = await srcPdf.embedFont(StandardFonts.Helvetica);
  page.drawText('Baslik Metni', { x: 45, y: 230, size: 12, font, color: rgb(0.1, 0.1, 0.1) });

  const { doc: srcDoc } = await loadPdfLib(await srcPdf.save({ useObjectStreams: false }));
  const an = analyzePage(srcDoc, 0, new FontCache(srcDoc.context));
  const redBlock = an.seg.blocks.find((b) => b.parts.some((p) => p.src && Math.abs(p.src.w - 80) < 12));
  assert.ok(redBlock, 'expected segmented red box block');
  redBlock.s = 1.5;

  const pageModel = {
    id: 'p1', srcIndex: 0, w: an.geo.width, h: an.geo.height,
    blocks: an.seg.blocks, deleted: [], erase: [], whiteBg: false,
  };

  const outPdf = await PDFDocument.load(await srcDoc.save({ useObjectStreams: false }), { updateMetadata: false });
  const outAn = analyzePage(outPdf, 0, new FontCache(outPdf.context));
  const copier = PDFObjectCopier.for(outPdf.context, outPdf.context);
  await composePage({
    doc: outPdf,
    copy: (x) => copier.copy(x),
    fonts: new FontEmbedder(outPdf),
    fontById: () => null,
    analysisOf: () => outAn,
  }, outAn, pageModel);

  const outPage = outPdf.getPage(0);
  const cStream = outPdf.context.lookup(outPage.node.get(PDFName.of('Contents')));
  const pageOps = zlib.inflateSync(cStream.contents).toString('utf8');
  assert.ok(!/1 1 1 rg\s+[\d.\s-]+re f Q/.test(pageOps), 'enlarged block must NOT paint an opaque white wipe rectangle on the page');
  assert.ok(!/1 g\s+[\d.\s-]+re f Q/.test(pageOps), 'enlarged block must NOT paint a gray/white fill hole');

  const sf = buildSourceForms(outPdf, outAn, redBlock.parts[0], { whiteBg: false });
  const gOps = zlib.inflateSync(outPdf.context.lookup(sf.gfx).contents).toString('utf8');
  assert.equal((gOps.match(/\bf\b/g) || []).length, 1, 'scaled /G XObject must only draw the red box fill, never outer/page backgrounds');
  assert.ok(!gOps.includes('340 '), 'scaled /G XObject must not include outer green card geometry');
  assert.ok(gOps.includes('0.85 0.15 0.15 rg'), 'scaled /G XObject keeps the block own red box');
});

test('widened transparent original table preserves cellFills and emits no opaque white fill', async () => {
  const srcPdf = await PDFDocument.create();
  const page = srcPdf.addPage([400, 300]);
  page.drawRectangle({ x: 40, y: 80, width: 200, height: 120, color: rgb(0.95, 0.9, 0.75) });
  const { doc: srcDoc } = await loadPdfLib(await srcPdf.save({ useObjectStreams: false }));
  const an = analyzePage(srcDoc, 0, new FontCache(srcDoc.context));

  const origPalette = {
    headerBg: [20, 40, 80],
    bodyBg: null,
    altRowBg: null,
    borderColor: [120, 120, 120],
    borderWidth: 0.75,
    innerH: true,
    innerV: true,
    outerBorder: true,
    radius: 0,
    borderStyle: 'solid',
    noVertLines: false,
    headerAccent: null,
    cellFills: [
      [[20, 40, 80], [20, 40, 80]],
      [[225, 232, 240], null],
    ],
  };
  const props = buildTableStyleProps(null, 'orijinal', origPalette);
  assert.equal(props.bodyBg, null);
  assert.equal(cellFill(null, 'orijinal', 1, 1, origPalette), null);
  assert.deepEqual(cellFill(null, 'orijinal', 1, 0, origPalette), [225, 232, 240]);

  const destDoc = await PDFDocument.create();
  const copier = PDFObjectCopier.for(srcDoc.context, destDoc.context);
  const part = {
    id: 'tblW', obj: 'deco', src: { x: 40, y: 100, w: 200, h: 80 },
    keep: [], keepG: [], dw: 240, dh: 80, dx: 0, dy: 0, sc: 1,
    edit: {
      removeGlyphs: [], runs: [], delta: 0, deltaX: 40,
      tableSpec: { xs: [40, 140, 280], ys: [100, 130, 180], gridMoved: true, ...props },
    },
  };
  const sf = buildSourceForms(destDoc, an, part);
  const ref = await assemblePart({
    doc: destDoc, an, copy: (x) => copier.copy(x), fonts: new FontEmbedder(destDoc),
    naturalFill: () => '1 g', whiteBg: false,
  }, part, sf);
  const ops = zlib.inflateSync(destDoc.context.lookup(ref).contents).toString('utf8');
  assert.ok(!/1 1 1 rg/.test(ops), 'transparent original table must not emit opaque white fill when widened');
  assert.equal((ops.match(/\bre f Q\b/g) || []).length, 3, 'only the 3 filled cells emit fill rects; transparent cell stays transparent');
  assert.ok(ops.includes('0.0784 0.1569 0.3137 rg'), 'header cell fill preserved');
  assert.ok(ops.includes('0.8824 0.9098 0.9412 rg'), 'shaded left column cell fill preserved');
});

test('composePage draws free+behind background images before changedParts', async () => {
  const srcPdf = await PDFDocument.create();
  const page = srcPdf.addPage([400, 300]);
  page.drawRectangle({ x: 60, y: 80, width: 120, height: 60, color: rgb(0.2, 0.6, 0.3) });
  const { doc: srcDoc } = await loadPdfLib(await srcPdf.save({ useObjectStreams: false }));
  const an = analyzePage(srcDoc, 0, new FontCache(srcDoc.context));
  const boxBlk = an.seg.blocks[0];
  assert.ok(boxBlk);
  boxBlk.s = 1.25;

  const cleanBlock = {
    id: 'bgClean', kind: 'inserted', x: 0, y: 0, s: 1, bw: 400, bh: 300,
    parts: [], free: true, behind: true, _cleanBg: true,
    inserted: { type: 'image', dataUrl: PNG_1X1 },
  };
  const frontImg = {
    id: 'fgImg', kind: 'inserted', x: 200, y: 100, s: 1, bw: 40, bh: 40,
    parts: [], free: true, behind: false,
    inserted: { type: 'image', dataUrl: PNG_1X1 },
  };

  const outPdf = await PDFDocument.load(await srcDoc.save({ useObjectStreams: false }), { updateMetadata: false });
  const outAn = analyzePage(outPdf, 0, new FontCache(outPdf.context));
  const copier = PDFObjectCopier.for(outPdf.context, outPdf.context);
  await composePage({
    doc: outPdf,
    copy: (x) => copier.copy(x),
    fonts: new FontEmbedder(outPdf),
    fontById: () => null,
    analysisOf: () => outAn,
  }, outAn, {
    id: 'p1', srcIndex: 0, w: outAn.geo.width, h: outAn.geo.height,
    blocks: [boxBlk, cleanBlock, frontImg], deleted: [], erase: [],
  });

  const cStream = outPdf.context.lookup(outPdf.getPage(0).node.get(PDFName.of('Contents')));
  const pageOps = zlib.inflateSync(cStream.contents).toString('utf8');
  const idxBg = pageOps.indexOf('/PIM1 Do');
  const idxChanged = pageOps.indexOf('/PFP1 Do');
  const idxFront = pageOps.indexOf('/PIM2 Do');
  assert.ok(idxBg >= 0 && idxChanged > idxBg && idxFront > idxChanged, 'expected draw order: behind image < changedParts < front image');
});

test('partNeedsPreview and partTransparent stay false at 1x identity and true when scaled/moved unless bgMode set', () => {
  const part = { id: 'p1', src: { x: 10, y: 20, w: 80, h: 40 }, dx: 0, dy: 0, dw: 80, dh: 40, sc: 1 };
  const identityBlock = { x: 10, y: 20, s: 1, parts: [part] };
  assert.equal(partNeedsPreview(part, identityBlock), false);
  assert.equal(partTransparent(part, identityBlock), false);

  const scaledUpBlock = { x: 10, y: 20, s: 1.4, parts: [part] };
  assert.equal(partNeedsPreview(part, scaledUpBlock), true);
  assert.equal(partTransparent(part, scaledUpBlock), true);

  const shrunkBlock = { x: 10, y: 20, s: 0.75, parts: [part] };
  assert.equal(partNeedsPreview(part, shrunkBlock), true);
  assert.equal(partTransparent(part, shrunkBlock), true);

  const movedBlock = { x: 50, y: 20, s: 1, parts: [part] };
  assert.equal(partTransparent(part, movedBlock), true);

  const bgRemovedPart = { ...part, bgMode: 'natural' };
  assert.equal(partTransparent(bgRemovedPart, scaledUpBlock), false);
});

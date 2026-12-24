import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from '../vendor/pdf-lib.esm.min.js';
import {
  A4_W, A4_H, A3_W, A3_H,
  isHugePageSize, detectHugePages, computeA3LightweightSize,
  scaleHugePdfBytesToA3, formatPtsCm,
} from '../src/engines/pdf/hugePdf.js';
import {
  computeExportTargetSize, computeExportImageMaxDim, computeImageDownsampleTarget,
  applyExportPageSize,
} from '../src/engines/export/exportPageSize.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

test('isHugePageSize triggers only strictly above 2x A3 and leaves normal A4/A3/Letter untouched', () => {
  // Normal paper sizes MUST NOT trigger
  assert.equal(isHugePageSize(A4_W, A4_H), false, 'A4 portrait');
  assert.equal(isHugePageSize(A4_H, A4_W), false, 'A4 landscape');
  assert.equal(isHugePageSize(A3_W, A3_H), false, 'A3 portrait');
  assert.equal(isHugePageSize(A3_H, A3_W), false, 'A3 landscape');
  assert.equal(isHugePageSize(612, 792), false, 'US Letter');
  assert.equal(isHugePageSize(792, 1224), false, 'US Tabloid');
  assert.equal(isHugePageSize(1190.55, 1683.78), false, 'A2 (exactly 2x A3 area)');

  // Huge sizes (>2x A3) MUST trigger
  assert.equal(isHugePageSize(6665.47, 7023.62), true, 'DEVLET Hastanesi poster');
  assert.equal(isHugePageSize(2500, 1000), true, 'Max side > 2x A3 height');
  assert.equal(isHugePageSize(1800, 1800), true, 'Area > 2x A3 area');
});

test('computeA3LightweightSize preserves aspect ratio & orientation and caps strictly inside A3', () => {
  // Huge portrait-ish poster (DEVLET Hastanesi: 6665.47 x 7023.62)
  const p = computeA3LightweightSize(6665.47, 7023.62);
  assert.equal(p.isLand, false);
  assert.ok(p.dstW <= A3_W + 0.05 && p.dstH <= A3_H + 0.05, 'fits inside A3 portrait');
  const origRatio = 6665.47 / 7023.62;
  const newRatio = p.dstW / p.dstH;
  assert.ok(Math.abs(origRatio - newRatio) < 0.002, 'preserves exact aspect ratio');

  // Huge landscape banner (5000 x 2500)
  const l = computeA3LightweightSize(5000, 2500);
  assert.equal(l.isLand, true);
  assert.ok(l.dstW <= A3_H + 0.05 && l.dstH <= A3_W + 0.05, 'fits inside A3 landscape');
  assert.ok(Math.abs((5000 / 2500) - (l.dstW / l.dstH)) < 0.002, 'preserves landscape aspect ratio');

  // Normal A4 never upscaled
  const a4 = computeA3LightweightSize(A4_W, A4_H);
  assert.equal(a4.scale, 1);
  assert.ok(Math.abs(a4.dstW - A4_W) < 0.05 && Math.abs(a4.dstH - A4_H) < 0.05);
});

test('detectHugePages and scaleHugePdfBytesToA3 scale oversized pages cleanly while leaving normal pages intact', async () => {
  const doc = await PDFDocument.create();
  const p1 = doc.addPage([6665.47, 7023.62]);
  p1.drawText('Huge Poster', { x: 200, y: 3500, size: 120 });
  const p2 = doc.addPage([A4_W, A4_H]);
  p2.drawText('Normal A4', { x: 50, y: 750, size: 16 });
  const rawBytes = await doc.save();

  const loaded = await PDFDocument.load(rawBytes);
  const info = detectHugePages(loaded);
  assert.equal(info.isHuge, true);
  assert.equal(info.hugePageCount, 1);
  assert.equal(info.totalPages, 2);
  assert.equal(info.largestPageIndex, 0);

  const scaled = await scaleHugePdfBytesToA3(rawBytes);
  assert.equal(scaled.scaledPages, 1);

  const outDoc = await PDFDocument.load(scaled.bytes);
  const outP1 = outDoc.getPage(0).getSize();
  const outP2 = outDoc.getPage(1).getSize();
  assert.ok(outP1.width <= A3_W + 0.5 && outP1.height <= A3_H + 0.5, 'Page 1 scaled to fit A3');
  assert.ok(Math.abs(outP2.width - A4_W) < 0.5 && Math.abs(outP2.height - A4_H) < 0.5, 'Page 2 A4 untouched');
  assert.equal(formatPtsCm(6665.47, 7023.62), '235 × 248 cm');
});

test('computeExportTargetSize handles original / a4 / a3 and preserves portrait & landscape orientation', () => {
  const orig = computeExportTargetSize(1200, 900, 'original');
  assert.equal(orig.changed, false);
  assert.equal(orig.dstW, 1200);
  assert.equal(orig.dstH, 900);

  const a4Port = computeExportTargetSize(841.89, 1190.55, 'a4');
  assert.equal(a4Port.isLand, false);
  assert.ok(Math.abs(a4Port.dstW - A4_W) < 0.1 && Math.abs(a4Port.dstH - A4_H) < 0.1);
  assert.ok(a4Port.scale > 0.7 && a4Port.scale < 0.72);

  const a4Land = computeExportTargetSize(1190.55, 841.89, 'a4');
  assert.equal(a4Land.isLand, true);
  assert.ok(Math.abs(a4Land.dstW - A4_H) < 0.1 && Math.abs(a4Land.dstH - A4_W) < 0.1);

  const a3Land = computeExportTargetSize(6000, 3000, 'a3');
  assert.equal(a3Land.isLand, true);
  assert.ok(Math.abs(a3Land.dstW - A3_H) < 0.1 && Math.abs(a3Land.dstH - A3_W) < 0.1);
});

test('applyExportPageSize leaves Original untouched, scales pages to A4/A3, and downsamples only oversized images', async () => {
  const doc = await PDFDocument.create();
  const pg1 = doc.addPage([2000, 2800]); // portrait poster
  pg1.drawText('Portrait Poster', { x: 100, y: 1400, size: 48 });
  const pg2 = doc.addPage([2800, 2000]); // landscape poster
  pg2.drawText('Landscape Poster', { x: 100, y: 1000, size: 48 });

  // Attach one oversized fake JPEG XObject (3600x2400, 180 KB) and one small JPEG XObject (400x300, 12 KB)
  const bigBytes = new Uint8Array(180 * 1024);
  bigBytes.fill(0x5a);
  const bigDict = doc.context.obj({
    Type: 'XObject', Subtype: 'Image', Width: PDFNumber.of(3600), Height: PDFNumber.of(2400),
    ColorSpace: PDFName.of('DeviceRGB'), BitsPerComponent: PDFNumber.of(8),
    Filter: PDFName.of('DCTDecode'), Length: PDFNumber.of(bigBytes.length),
  });
  doc.context.register(PDFRawStream.of(bigDict, bigBytes));

  const smallBytes = new Uint8Array(12 * 1024);
  smallBytes.fill(0x33);
  const smallDict = doc.context.obj({
    Type: 'XObject', Subtype: 'Image', Width: PDFNumber.of(400), Height: PDFNumber.of(300),
    ColorSpace: PDFName.of('DeviceRGB'), BitsPerComponent: PDFNumber.of(8),
    Filter: PDFName.of('DCTDecode'), Length: PDFNumber.of(smallBytes.length),
  });
  doc.context.register(PDFRawStream.of(smallDict, smallBytes));

  const srcBytes = await doc.save({ useObjectStreams: false });

  // 1) Original -> 100% untouched
  const origRes = await applyExportPageSize(srcBytes, { pageSize: 'original' });
  assert.strictEqual(origRes.bytes, srcBytes);
  assert.equal(origRes.pagesScaled, 0);
  assert.equal(origRes.imagesDownsampled, 0);

  // 2) A4 export -> scales pages & downsamples ONLY the 3600x2400 image
  const seen = [];
  const a4Cap = computeExportImageMaxDim('a4', 190);
  assert.ok(a4Cap.maxSide >= 2000 && a4Cap.maxSide <= 2400);
  const smallCheck = computeImageDownsampleTarget(400, 300, a4Cap.maxSide);
  assert.equal(smallCheck.shouldDownsample, false);
  const bigCheck = computeImageDownsampleTarget(3600, 2400, a4Cap.maxSide);
  assert.equal(bigCheck.shouldDownsample, true);
  assert.ok(bigCheck.nw <= a4Cap.maxSide && bigCheck.nh <= a4Cap.maxSide);

  const a4Res = await applyExportPageSize(srcBytes, {
    pageSize: 'a4',
    dpi: 190,
    reencodeImage: async (info, _obj, { nw, nh }) => {
      seen.push({ fromW: info.w, fromH: info.h, nw, nh });
      const shrunk = new Uint8Array(24 * 1024);
      shrunk.fill(0x21);
      return { bytes: shrunk, w: nw, h: nh };
    },
  });

  assert.equal(a4Res.pagesScaled, 2);
  assert.equal(a4Res.imagesScanned, 2);
  assert.equal(a4Res.imagesDownsampled, 1, 'only the oversized 3600x2400 image should be downsampled');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].fromW, 3600);
  assert.ok(seen[0].nw <= a4Cap.maxSide);
  assert.ok(a4Res.outputBytes < a4Res.originalBytes * 0.4, 'output PDF byte size drops significantly');

  const outDoc = await PDFDocument.load(a4Res.bytes);
  const s0 = outDoc.getPage(0).getSize();
  const s1 = outDoc.getPage(1).getSize();
  assert.ok(Math.abs(s0.width - A4_W) < 0.5 && Math.abs(s0.height - A4_H) < 0.5, 'page 1 is A4 portrait');
  assert.ok(Math.abs(s1.width - A4_H) < 0.5 && Math.abs(s1.height - A4_W) < 0.5, 'page 2 is A4 landscape');
});

test('real DEVLET Hastanesi.pdf triggers huge-PDF detection and scales cleanly to A3 and A4', async () => {
  const devletPath = '/workspace/modupdf-v1/final/DEVLET Hastanesi.pdf';
  if (!fs.existsSync(devletPath)) return;
  const raw = new Uint8Array(fs.readFileSync(devletPath));
  const doc = await PDFDocument.load(raw, { updateMetadata: false, throwOnInvalidObject: false });
  const info = detectHugePages(doc);
  assert.equal(info.isHuge, true);
  assert.ok(info.maxW > 6000 && info.maxH > 6000);

  const a3Open = await scaleHugePdfBytesToA3(raw);
  assert.equal(a3Open.scaledPages, 1);
  const a3Doc = await PDFDocument.load(a3Open.bytes);
  const a3Sz = a3Doc.getPage(0).getSize();
  assert.ok(a3Sz.width <= A3_W + 0.5 && a3Sz.height <= A3_H + 0.5);

  const a4Exp = await applyExportPageSize(a3Open.bytes, { pageSize: 'a4', downsampleImages: false });
  const a4Doc = await PDFDocument.load(a4Exp.bytes);
  const a4Sz = a4Doc.getPage(0).getSize();
  assert.ok(Math.abs(a4Sz.width - A4_W) < 0.5 && Math.abs(a4Sz.height - A4_H) < 0.5);
});

test('i18n tr and en keys are strictly 1:1', () => {
  const trKeys = Object.keys(tr).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(trKeys, enKeys);
  assert.ok(tr.hugePdfOpenA3 && en.hugePdfOpenA3);
  assert.ok(tr.exportSizeTitle && en.exportSizeTitle);
});

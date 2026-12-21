import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, PDFName, PDFNumber, PDFRawStream } from '../vendor/pdf-lib.esm.min.js';
import {
  COMPRESS_PRESETS, clampQuality, maxDimForQuality, formatBytes, compressPdfBytes,
} from '../src/engines/export/pdfCompress.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';

test('fix87.1: quality clamping, proportional maxDim mapping, and byte formatting work cleanly', () => {
  assert.equal(clampQuality(30), 50);
  assert.equal(clampQuality(75), 75);
  assert.equal(clampQuality(100), 92);
  assert.equal(maxDimForQuality(60), 1150);
  assert.equal(maxDimForQuality(75), 1600);
  assert.equal(maxDimForQuality(88), 2100);
  assert.ok(maxDimForQuality(50) < maxDimForQuality(75) && maxDimForQuality(75) < maxDimForQuality(92));
  assert.equal(COMPRESS_PRESETS.length, 3);
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(25 * 1024), '25 KB');
  assert.equal(formatBytes(4.5 * 1024 * 1024), '4.50 MB');
});

test('fix87.2: compressPdfBytes compresses large opaque RGB image, strips XObject XML metadata, skips SMask & tiny images, and preserves 100% vector text', async () => {
  await loadStd14().catch(() => {});
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Crisp Vector Text Preserved 100%', { x: 50, y: 760, size: 14, font });

  const ctx = doc.context;
  // 1) Large opaque raw RGB image (200x200x3 = 120,000 bytes > 12KB) + redundant XML Metadata
  const rawRgb = new Uint8Array(200 * 200 * 3);
  for (let i = 0; i < rawRgb.length; i++) rawRgb[i] = (i * 37) & 0xFF;
  const bloatXml = ctx.register(ctx.flateStream('<x:xmpmeta>' + 'X'.repeat(8000) + '</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' }));
  const bigImgRef = ctx.register(PDFRawStream.of(ctx.obj({
    Type: 'XObject', Subtype: 'Image', Width: 200, Height: 200,
    ColorSpace: PDFName.of('DeviceRGB'), BitsPerComponent: 8, Length: rawRgb.length,
    Metadata: bloatXml,
  }), rawRgb));

  // 2) Transparent image with /SMask (must be skipped!)
  const smaskRef = ctx.register(PDFRawStream.of(ctx.obj({
    Type: 'XObject', Subtype: 'Image', Width: 200, Height: 200,
    ColorSpace: PDFName.of('DeviceGray'), BitsPerComponent: 8, Length: 40000,
  }), new Uint8Array(40000)));
  const alphaImgRef = ctx.register(PDFRawStream.of(ctx.obj({
    Type: 'XObject', Subtype: 'Image', Width: 200, Height: 200,
    ColorSpace: PDFName.of('DeviceRGB'), BitsPerComponent: 8, Length: rawRgb.length,
    SMask: smaskRef,
  }), rawRgb));

  // 3) Tiny icon 32x32 (must be skipped!)
  const tinyRef = ctx.register(PDFRawStream.of(ctx.obj({
    Type: 'XObject', Subtype: 'Image', Width: 32, Height: 32,
    ColorSpace: PDFName.of('DeviceRGB'), BitsPerComponent: 8, Length: 3072,
  }), new Uint8Array(3072)));

  // Attach all three to page resources so they stay live
  const resDict = page.node.Resources();
  resDict.set(PDFName.of('XObject'), ctx.obj({ ImBig: bigImgRef, ImAlpha: alphaImgRef, ImTiny: tinyRef }));

  const inputBytes = await doc.save({ useObjectStreams: false });
  const fakeJpeg = new Uint8Array(4500);
  fakeJpeg[0] = 0xFF; fakeJpeg[1] = 0xD8; fakeJpeg[4498] = 0xFF; fakeJpeg[4499] = 0xD9;

  const scannedKinds = [];
  const progCalls = [];
  const res = await compressPdfBytes(inputBytes, {
    quality: 75,
    onProgress: (p) => progCalls.push(p),
    reencodeImage: async (info) => {
      scannedKinds.push(`${info.kind}:${info.w}x${info.h}:${info.channels}`);
      return { bytes: fakeJpeg, w: info.w, h: info.h };
    },
  });

  // Only the opaque 200x200 RGB image must be scanned — alphaImgRef, its SMask target smaskRef, and tinyRef must all be skipped!
  assert.equal(res.imagesScanned, 1, 'must scan ONLY the 1 opaque large RGB image (skipping SMask image, SMask target, and tiny icon)');
  assert.equal(res.imagesCompressed, 1, 'opaque large image must be compressed');
  assert.ok(res.metadataStripped >= 1, 'redundant XML metadata must be stripped');
  assert.ok(res.compressedBytes < res.originalBytes * 0.7, `expected strong size reduction: ${res.originalBytes} -> ${res.compressedBytes}`);
  assert.ok(progCalls.length >= 2, 'progress callback fires');

  // Verify vector text is 100% preserved after compression
  const outDoc = await PDFDocument.load(res.bytes, { updateMetadata: false });
  const an = analyzePage(outDoc, 0, new FontCache(outDoc.context));
  assert.ok(an.seg.textAtoms.some((l) => /Crisp Vector Text Preserved 100%/.test(l.text)), 'vector text stays 100% intact');
});

test('fix87.3: compressPdfBytes keeps original image when re-encoded JPEG is not smaller', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const ctx = doc.context;
  const orig = new Uint8Array(15000);
  orig[0] = 0xFF; orig[1] = 0xD8;
  const imgRef = ctx.register(PDFRawStream.of(ctx.obj({
    Type: 'XObject', Subtype: 'Image', Width: 150, Height: 150,
    ColorSpace: PDFName.of('DeviceRGB'), BitsPerComponent: 8, Filter: PDFName.of('DCTDecode'), Length: orig.length,
  }), orig));
  page.node.Resources().set(PDFName.of('XObject'), ctx.obj({ Im0: imgRef }));
  const inputBytes = await doc.save({ useObjectStreams: false });

  const bigger = new Uint8Array(18000);
  const res = await compressPdfBytes(inputBytes, {
    quality: 90,
    reencodeImage: async () => ({ bytes: bigger, w: 150, h: 150 }),
  });
  assert.equal(res.imagesCompressed, 0, 'never replace an image with a larger JPEG');
  assert.ok(res.compressedBytes <= res.originalBytes, 'final PDF never larger than original');
});

test('fix87.4: main.js dispatches saveCompressedPdf and modal CSS uses ribbon-matched cmp-modal classes', () => {
  const mainSrc = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(mainSrc, /case 'saveCompressedPdf': await this\.saveCompressedPdf\(\); break;/);
  const css = fs.readFileSync(new URL('../src/styles/modals.css', import.meta.url), 'utf8');
  assert.match(css, /\.modal\.cmp-modal/);
  assert.match(css, /\.cmp-std-card\.on/);
  assert.match(css, /\.cmp-max-card\.on/);
  assert.match(css, /\.cmp-slider/);
});

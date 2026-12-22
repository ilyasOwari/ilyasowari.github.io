import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb, PDFName, PDFString } from '../vendor/pdf-lib.esm.min.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { buildStoryGfx, extractStoryTextGroups, matchEnclosingBubble } from '../src/engines/story/storyConvert.js';
import { isPureBubbleShape } from '../src/engines/story/storyHelpers.js';
import {
  compressPdfMaximum, clampMaxDpi, jpegQualityForDpi, shouldShowMaxCompression,
  MAX_COMPRESS_MIN_DPI, MAX_COMPRESS_MAX_DPI,
} from '../src/engines/export/pdfCompressMax.js';

// Minimal valid 1x1 white JPEG bytes
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/' +
  '2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QA' +
  'FAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwD' +
  'AQACEQMRAD8AKwA//9k=',
  'base64',
);

test('fix90.1: isPureBubbleShape & matchEnclosingBubble reject shapes with hasSmask or nonNormalBm (drop shadows)', () => {
  const pageArea = 595 * 842;
  const group = { lines: ['5'], b: { x0: 531, y0: 783, x1: 542, y1: 804 }, size: 16, rgb: [120, 120, 110], color: [120, 120, 110] };
  const shadow = {
    kind: 'path', op: 10, fill: true, stroke: false, ca: 0.75, rgb: [64, 64, 64],
    b: { x0: 523, y0: 777, x1: 556, y1: 810 }, area: 33 * 33,
    item: { nSub: 1, nCurves: 0, hasSmask: false, nonNormalBm: true },
  };
  const circle = {
    kind: 'path', op: 11, fill: true, stroke: false, ca: 1, rgb: [255, 255, 255],
    b: { x0: 524, y0: 780, x1: 550, y1: 806 }, area: 26 * 26,
    item: { nSub: 1, nCurves: 4, hasSmask: false, nonNormalBm: false },
  };
  assert.equal(isPureBubbleShape(shadow, [shadow, circle], pageArea), false, 'shadow with nonNormalBm must not be a pure bubble');
  assert.equal(matchEnclosingBubble(group, [shadow, circle], [group], pageArea), null, 'circle paired with Multiply shadow must stay artwork');

  // Plain bubble without SMask or non-normal blend mode still matches cleanly
  const plainCircle = { ...circle, item: { nSub: 1, nCurves: 4, hasSmask: false, nonNormalBm: false } };
  const enc = matchEnclosingBubble(group, [plainCircle], [group], pageArea);
  assert.ok(enc, 'plain circle without SMask/shadow must still match as bubble');
});

test('fix90.2: real Page 5 of ortaokulkasim2026.pdf (if present) keeps "5" badge as artwork instead of grey square', async () => {
  const realPdf = 'F:\\İndirilenler\\6af96ff2c0ddd811936690_ortaokulkasim2026.pdf';
  if (!fs.existsSync(realPdf)) return;
  const doc = await PDFDocument.load(fs.readFileSync(realPdf), { ignoreEncryption: true });
  const an = analyzePage(doc, 4, new FontCache(doc.context));
  const W = an.geo.width, H = an.geo.height;
  const { gfx } = buildStoryGfx(an, W, H);
  const groups = extractStoryTextGroups(an, { gfxOverride: gfx });
  const g5 = groups.find((g) => g.lines.join('').trim() === '5');
  assert.ok(g5, 'page 5 number group must exist');
  assert.equal(matchEnclosingBubble(g5, gfx, groups, W * H, an, null), null, 'shadowed page-number badge must stay original artwork');
});

test('fix90.3: clampMaxDpi and jpegQualityForDpi stay strictly within 150-250 DPI', () => {
  assert.equal(clampMaxDpi(80), MAX_COMPRESS_MIN_DPI);
  assert.equal(clampMaxDpi(150), 150);
  assert.equal(clampMaxDpi(200), 200);
  assert.equal(clampMaxDpi(350), MAX_COMPRESS_MAX_DPI);
  assert.ok(jpegQualityForDpi(150) >= 0.75 && jpegQualityForDpi(150) <= 0.80);
  assert.ok(jpegQualityForDpi(250) > jpegQualityForDpi(150) && jpegQualityForDpi(250) <= 0.86);
});

test('fix90.4: compressPdfMaximum flattens artwork into single /PFBG JPEG, preserves original vector text & /Link annotations', async () => {
  const src = await PDFDocument.create();
  const font = await src.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < 2; p++) {
    const pg = src.addPage([595, 842]);
    // Draw heavy artwork + vector shapes + real text
    pg.drawRectangle({ x: 20, y: 20, width: 555, height: 800, color: rgb(0.92, 0.94, 0.98) });
    pg.drawText(p === 0 ? 'Hello Maximum Compression' : 'Second Page Vector Text', { x: 60, y: 740, size: 18, font, color: rgb(0.1, 0.1, 0.1) });
    if (p === 0) {
      const linkAnnot = src.context.obj({
        Type: PDFName.of('Annot'),
        Subtype: PDFName.of('Link'),
        Rect: [60, 730, 260, 760],
        A: { S: PDFName.of('URI'), URI: PDFString.of('https://example.com') },
      });
      pg.node.set(PDFName.of('Annots'), src.context.obj([src.context.register(linkAnnot)]));
    }
  }
  const srcBytes = await src.save();
  const progressEvents = [];
  const res = await compressPdfMaximum(srcBytes, {
    dpi: 175,
    skipLightweight: false,
    allowLarger: true,
    renderBgJpeg: async () => new Uint8Array(TINY_JPEG),
    onProgress: (ev) => progressEvents.push(ev),
  });

  assert.equal(res.pagesFlattened, 2);
  assert.equal(res.pagesFallback, 0);
  assert.equal(res.dpi, 175);
  assert.equal(progressEvents.length, 2);
  assert.equal(progressEvents[1].done, 2);

  // Re-open compressed PDF and verify vector text & /Link annotations survived intact
  const outDoc = await PDFDocument.load(res.bytes);
  assert.equal(outDoc.getPageCount(), 2);
  const fc = new FontCache(outDoc.context);
  const an0 = analyzePage(outDoc, 0, fc);
  const an1 = analyzePage(outDoc, 1, fc);
  const txt0 = an0.interp.glyphs.map((g) => g.uni).join('');
  const txt1 = an1.interp.glyphs.map((g) => g.uni).join('');
  assert.ok(txt0.includes('Hello Maximum Compression'), `page 1 vector text missing: ${txt0}`);
  assert.ok(txt1.includes('Second Page Vector Text'), `page 2 vector text missing: ${txt1}`);
  assert.equal(an0.links.length, 1, 'clickable /Link annotation must be preserved');
  assert.equal(an0.links[0].uri, 'https://example.com');
  // Background is a single image XObject (/PFBG), original big rectangle path was dropped
  const imgs0 = an0.interp.items.filter((it) => it.kind === 'image');
  const paths0 = an0.interp.items.filter((it) => it.kind === 'path' && !it.isClip);
  assert.equal(imgs0.length, 1, 'each page must have 1 flattened background JPEG');
  assert.equal(paths0.length, 0, 'artwork vector rectangles must be flattened into background');
});

test('fix90.5: compressPdfMaximum silently falls back to untouched page copy when a page render fails', async () => {
  const src = await PDFDocument.create();
  const font = await src.embedFont(StandardFonts.Helvetica);
  const pg = src.addPage([400, 400]);
  pg.drawText('Fallback Safe Text', { x: 40, y: 200, size: 14, font });
  const srcBytes = await src.save();

  const res = await compressPdfMaximum(srcBytes, {
    dpi: 150,
    skipLightweight: false,
    allowLarger: true,
    renderBgJpeg: async () => { throw new Error('simulated canvas error'); },
  });
  assert.equal(res.pagesFlattened, 0);
  assert.equal(res.pagesFallback, 1);
  const outDoc = await PDFDocument.load(res.bytes);
  const an = analyzePage(outDoc, 0, new FontCache(outDoc.context));
  assert.ok(an.interp.glyphs.map((g) => g.uni).join('').includes('Fallback Safe Text'));
});

test('fix90.6: preview.js uses useObjectStreams:false, fast mode UI removed, and compress modal has 4-card red/blue layout', () => {
  const previewSrc = fs.readFileSync('./src/engines/render/preview.js', 'utf8');
  assert.ok(previewSrc.includes('useObjectStreams: false'));
  const barSrc = fs.readFileSync('./src/ui/modals/storyConvertBar.js', 'utf8');
  assert.ok(!barSrc.includes('story-bar-fast'), 'ineffective fast mode checkbox must be removed');
  const modalSrc = fs.readFileSync('./src/ui/modals/compressPdfModal.js', 'utf8');
  assert.ok(modalSrc.includes('cmp-preset-max') && modalSrc.includes('cmp-std-group') && modalSrc.includes('MAX_COMPRESS_MIN_DPI'));
});

test('fix91.1: shouldShowMaxCompression hides Max mode on light 3-5 MB normal PDFs and shows it on Story/Paint/heavy PDFs', () => {
  assert.equal(shouldShowMaxCompression({ isStoryDoc: false, isFlatScan: false, hasSafePatch: false, origBytes: 4 * 1024 * 1024, pageCount: 25 }), false);
  assert.equal(shouldShowMaxCompression({ isStoryDoc: false, isFlatScan: false, hasSafePatch: false, origBytes: 15 * 1024 * 1024, pageCount: 200 }), false);
  assert.equal(shouldShowMaxCompression({ isStoryDoc: false, isFlatScan: false, hasSafePatch: false, origBytes: 25 * 1024 * 1024, pageCount: 20 }), true);
  assert.equal(shouldShowMaxCompression({ isStoryDoc: true, isFlatScan: false, hasSafePatch: false, origBytes: 2 * 1024 * 1024, pageCount: 8 }), true);
  assert.equal(shouldShowMaxCompression({ isStoryDoc: false, isFlatScan: true, hasSafePatch: false, origBytes: 3 * 1024 * 1024, pageCount: 4 }), true);
  assert.equal(shouldShowMaxCompression({ isStoryDoc: false, isFlatScan: false, hasSafePatch: true, origBytes: 3 * 1024 * 1024, pageCount: 4 }), true);
});

test('fix91.2: compressPdfMaximum skips lightweight pure-vector pages and never returns a larger PDF than original', async () => {
  const src = await PDFDocument.create();
  const font = await src.embedFont(StandardFonts.Helvetica);
  const pg = src.addPage([595, 842]);
  pg.drawText('Pure lightweight vector exam page', { x: 50, y: 760, size: 12, font });
  const srcBytes = await src.save();

  let renderCalls = 0;
  const res = await compressPdfMaximum(srcBytes, {
    dpi: 150,
    renderBgJpeg: async () => { renderCalls++; return new Uint8Array(TINY_JPEG); },
  });
  assert.equal(renderCalls, 0, 'lightweight pure-vector page must not be rasterized to JPEG');
  assert.equal(res.pagesSkippedLight, 1);
  assert.ok(res.compressedBytes <= res.originalBytes, 'output must never exceed original PDF size');
});

test('fix94.1: filterStream(dropUnbounded:true) strips clipped/unbounded Do and sh ops while keeping text, and buildTextOnlyResources preserves referenced Patterns', async () => {
  const { filterStream } = await import('../src/engines/pdf/filter.js');
  const { buildTextOnlyResources } = await import('../src/engines/export/pdfCompressMax.js');
  const { PDFObjectCopier } = await import('../vendor/pdf-lib.esm.min.js');

  const src = await PDFDocument.create();
  const font = await src.embedFont(StandardFonts.Helvetica);
  const pg = src.addPage([400, 400]);
  pg.drawText('Keep Me Alive', { x: 40, y: 300, size: 14, font });

  const streamStr = 'q /ImClipped Do /ShClipped sh /CS1 cs /P0 scn BT /F1 12 Tf (Keep) Tj ET Q';
  const enc = new TextEncoder();
  const bytes = enc.encode(streamStr);
  const opAt = (op, needle) => {
    const s = streamStr.indexOf(needle);
    return { op, s, e: s + needle.length };
  };
  const ops = [
    opAt('q', 'q'),
    opAt('Do', '/ImClipped Do'),
    opAt('sh', '/ShClipped sh'),
    opAt('cs', '/CS1 cs'),
    opAt('scn', '/P0 scn'),
    opAt('BT', 'BT'),
    opAt('Tf', '/F1 12 Tf'),
    opAt('Tj', '(Keep) Tj'),
    opAt('ET', 'ET'),
    opAt('Q', ' Q'.trim()),
  ];
  ops[9] = { op: 'Q', s: streamStr.length - 1, e: streamStr.length };
  const rec = {
    bytes,
    ops,
    info: [
      null,
      { kind: 'image', bbox: null, opStart: 1 },
      { kind: 'shading', bbox: null, opStart: 2 },
      null,
      null,
      null,
      null,
      { kind: 'text', glyphs: [] },
      null,
      null,
    ],
  };

  const out = filterStream(src, rec, {
    removeGlyph: () => false,
    dropUnbounded: true,
    dropItem: () => true,
  });
  const outTxt = new TextDecoder('latin1').decode(out.bytes);
  assert.ok(!outTxt.includes('Do'), 'clipped/unbounded Do must be stripped');
  assert.ok(!outTxt.includes('sh'), 'clipped/unbounded sh must be stripped');
  assert.ok(outTxt.includes('(Keep) Tj'), 'text operators must be preserved');

  // Verify buildTextOnlyResources copies ONLY referenced patterns (P0), omitting unused P1
  const srcRes = src.context.obj({
    Pattern: { P0: { Type: PDFName.of('Pattern'), PatternType: 1 }, P1: { Type: PDFName.of('Pattern'), PatternType: 1 } },
  });
  const dst = await PDFDocument.create();
  const copier = PDFObjectCopier.for(src.context, dst.context);
  const built = buildTextOnlyResources(src.context, dst.context, copier, srcRes, null, null, new Set(['P0']));
  const patResolved = built.get(PDFName.of('Pattern'));
  assert.ok(patResolved, 'Pattern dict must exist when pattern is referenced');
  assert.ok(patResolved.get(PDFName.of('P0')), 'referenced P0 must be copied');
  assert.equal(patResolved.get(PDFName.of('P1')), undefined, 'unreferenced P1 must not be copied');
});

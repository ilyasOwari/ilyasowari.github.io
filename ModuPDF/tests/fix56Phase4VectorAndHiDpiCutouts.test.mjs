import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { Session } from '../src/core/session.js';
import { Controller } from '../src/core/controller.js';
import { ImageStore, useImageStore } from '../src/core/imageStore.js';
import { composePage } from '../src/engines/export/pageComposer.js';
import { renderPageRegion } from '../src/engines/render/pdfjs.js';
import { partTransparent } from '../src/model/blockState.js';
import {
  SCAN_CUTOUT_TARGET_PX, SCAN_CUTOUT_MAX_SCALE,
  computeCutoutScale, canUseVectorCutout, extractScanRegion, isFlatScanPage,
} from '../src/engines/image/scanRegionOps.js';

test('fix56.1: computeCutoutScale produces ~3.5K high-DPI scale on A4 and caps at SCAN_CUTOUT_MAX_SCALE', () => {
  assert.equal(SCAN_CUTOUT_TARGET_PX, 3500);
  const a4Scale = computeCutoutScale(595, 842);
  assert.ok(a4Scale >= 4.0 && a4Scale <= SCAN_CUTOUT_MAX_SCALE, `A4 scale=${a4Scale}`);
  assert.equal(computeCutoutScale(300, 400), SCAN_CUTOUT_MAX_SCALE);
  assert.equal(typeof renderPageRegion, 'function');
});

test('fix56.2: canUseVectorCutout distinguishes vector PDFs from scanned/ghost/patched regions', () => {
  const rect = { x: 50, y: 100, w: 180, h: 90 };
  const mkSess = (glyphCount, pathCount = 0, failed = false) => ({
    analysis: () => ({
      interp: {
        failed,
        glyphs: Array.from({ length: glyphCount }, (_, i) => ({ Tr: 0, uni: 'a', idx: i })),
      },
      atoms: {
        gfx: Array.from({ length: pathCount }, () => ({ kind: 'path' })),
      },
    }),
  });

  const cleanPage = { id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: [], erase: [], deleted: [], _pageMode: 'safePatch' };
  assert.equal(canUseVectorCutout(mkSess(20, 0), cleanPage, rect), true, 'vector glyphs >= 15');
  assert.equal(canUseVectorCutout(mkSess(0, 20), cleanPage, rect), true, 'vector paths >= 15');
  assert.equal(canUseVectorCutout(mkSess(0, 1), cleanPage, rect), false, 'pure scanned page returns false');
  assert.equal(canUseVectorCutout(mkSess(30, 5, true), cleanPage, rect), false, 'failed interp returns false');

  const ghostPage = { ...cleanPage, blocks: [{ id: 'g0', _ghostBg: true }] };
  assert.equal(canUseVectorCutout(mkSess(25, 0), ghostPage, rect), false, 'ghost backdrop returns false');

  const erasedPage = { ...cleanPage, erase: [{ x: 100, y: 120, w: 40, h: 20 }] };
  assert.equal(canUseVectorCutout(mkSess(25, 0), erasedPage, rect), false, 'overlapping erase returns false');
});

test('fix56.3: extractScanRegion creates native vector cutout on vector PDF, punches on move, and exports cleanly', async () => {
  await loadStd14().catch(() => null);
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawRectangle({ x: 60, y: 660, width: 200, height: 80, borderColor: rgb(0.1, 0.3, 0.7), borderWidth: 1.5, color: rgb(0.95, 0.97, 1) });
  page.drawText('Vector diagram question text here', { x: 75, y: 700, size: 12, font, color: rgb(0.1, 0.1, 0.1) });

  const { doc } = await loadPdfLib(await pdf.save());
  const std14 = await loadStd14();
  const fc = new FontCache(doc.context, std14);
  const an = analyzePage(doc, 0, fc);

  useImageStore(new ImageStore());
  const session = new Session();
  session.doc = doc;
  session.analysis = () => an;
  const pg = {
    id: 'p1', srcIndex: 0, w: 595, h: 842, whiteBg: false,
    _pageMode: 'safePatch', blocks: [], deleted: [], erase: [], version: 0,
  };
  session.pages = [pg];
  const controller = new Controller(session, { emit: () => {} });
  const app = { session, controller, select: () => {}, showFloating: () => {} };

  const cutRect = { x: 55, y: 95, w: 215, h: 95 };
  const id = await extractScanRegion(app, pg, cutRect, { eraseUnder: false });
  assert.ok(id);
  const blk = pg.blocks.find((b) => b.id === id);
  assert.ok(blk && blk._vectorCutout && blk._scanCutout);
  assert.equal(blk.kind, 'box');
  assert.equal(blk._scanOrigin.unpunched, true);
  assert.deepEqual(blk.parts[0].clip, cutRect);
  assert.equal(blk.parts[0].editable, true);

  // Exporting before moving skips unpunched transient selection
  const outDoc1 = await PDFDocument.create();
  await composePage({ doc: outDoc1, copy: outDoc1, fonts: new Map(), fontById: new Map() }, an, pg);
  assert.equal(pg.erase.length, 0);

  // Moving the vector cutout punches _scanOrigin and exports cleanly
  controller.commit(pg, 'move', (p) => {
    const target = p.blocks.find((b) => b.id === id);
    target.x += 120;
    target.y += 80;
    return true;
  });
  assert.equal(pg.erase.length, 1, 'moving vector cutout punches original rect');
  assert.equal(blk._scanOrigin, undefined);

  const outDoc2 = await PDFDocument.create();
  await composePage({ doc: outDoc2, copy: outDoc2, fonts: new Map(), fontById: new Map() }, an, pg);
  assert.ok(outDoc2.context.enumerateIndirectObjects().length > 0);

  assert.equal(controller.undo(), true);
  assert.equal(pg.erase.length, 0);
});

test('fix56.4: scanned PDF cutout uses 3.5K scale (>=4.0 on A4)', async () => {
  useImageStore(new ImageStore());
  const session = new Session();
  const page = {
    id: 'p1', srcIndex: 0, w: 595, h: 842, whiteBg: false,
    blocks: [{ id: 'bg', kind: 'inserted', x: 0, y: 0, s: 1, bw: 595, bh: 842, parts: [], free: true, _cleanBg: true, _ghostBg: true, inserted: { type: 'image', imgId: 'im0' } }],
    deleted: [], erase: [], version: 0,
  };
  session.pages = [page];
  const controller = new Controller(session, { emit: () => {} });
  const app = { session, controller, select: () => {}, showFloating: () => {} };

  let seenScale = 0;
  const outId = await extractScanRegion(app, page, { x: 80, y: 100, w: 160, h: 80 }, {
    renderDataUrl: async (_app, _pg, _rect, px) => {
      seenScale = px;
      return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    },
  });
  assert.ok(outId);
  assert.ok(seenScale >= 4.0, `scanned A4 cutout must request >= 4.0 scale (got ${seenScale})`);
});

test('fix56.5: audit fixes — opaqueCut keeps vector cutouts opaque, isFlatScanPage ignores _scanCutout, outerFrame zIndex stays below', async () => {
  // 1. partTransparent is false when opaqueCut is set
  assert.equal(partTransparent({ clip: { x: 0, y: 0, w: 50, h: 50 }, cut: true, opaqueCut: true }, { id: 'b1' }), false);
  assert.equal(partTransparent({ clip: { x: 0, y: 0, w: 50, h: 50 }, cut: true }, { id: 'b1' }), true);

  // 2. isFlatScanPage ignores _scanCutout blocks on flat vector-curve pages
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  for (let i = 0; i < 16; i += 1) {
    page.drawRectangle({ x: 40 + (i % 4) * 28, y: 200 + Math.floor(i / 4) * 18, width: 22, height: 14, color: rgb(0.2, 0.4, 0.8) });
  }
  const { doc: srcDoc } = await loadPdfLib(await doc.save());
  const std14 = await loadStd14();
  const fc = new FontCache(srcDoc.context, std14);
  const an = analyzePage(srcDoc, 0, fc);
  const session = new Session();
  session.doc = srcDoc;
  session.analysis = () => an;
  const pg = { id: 'p1', srcIndex: 0, w: 400, h: 400, whiteBg: true, blocks: [], deleted: [], erase: [], version: 0 };
  session.pages = [pg];
  assert.equal(isFlatScanPage(session, pg), true);

  const controller = new Controller(session, { emit: () => {} });
  const app = { session, controller, select: () => {}, showFloating: () => {} };
  const outId = await extractScanRegion(app, pg, { x: 35, y: 115, w: 130, h: 90 });
  const blk = pg.blocks.find((b) => b.id === outId);
  assert.equal(blk._vectorCutout, true);
  assert.equal(blk.parts[0].opaqueCut, true);
  assert.equal(isFlatScanPage(session, pg), true, 'creating _scanCutout must not flip isFlatScanPage to false');

  // 3. Moving opaqueCut vector cutout emits opaque fill in exported PDF
  controller.commit(pg, 'move', (p) => {
    const t = p.blocks.find((b) => b.id === outId);
    t.x += 100;
    return true;
  });
  const outDoc = await PDFDocument.create();
  await composePage({ doc: outDoc, copy: outDoc, fonts: new Map(), fontById: new Map() }, an, pg);
  const streamText = Array.from(outDoc.context.enumerateIndirectObjects())
    .map(([, obj]) => {
      if (!obj?.contents) return '';
      try { return inflateSync(obj.contents).toString('latin1'); }
      catch { return new TextDecoder('latin1').decode(obj.contents); }
    })
    .join('\n');
  assert.ok(streamText.includes('re f Q'), 'opaqueCut vector cutout should emit background fill rect');

  // 4. pageView.js refreshSelection keeps _outerFrame zIndex below content blocks
  const pvSrc = readFileSync('src/ui/workspace/pdfPageView.js', 'utf8');
  assert.ok(pvSrc.includes('!(b && b._outerFrame) ? 15 : rec.zTier'), 'refreshSelection must guard _outerFrame zIndex');
});

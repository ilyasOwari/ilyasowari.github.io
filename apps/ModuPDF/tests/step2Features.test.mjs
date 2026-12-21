import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { resolveTargetPageSize, standardizePageToSize, detectPresetKey } from '../src/model/pageSetupOps.js';
import { snapshotPage, restorePage } from '../src/core/history.js';
import { blockRect } from '../src/model/blockOps.js';
import { buildOutput } from '../src/engines/export/exporter.js';
import { searchDocumentText } from '../src/engines/text/docSearch.js';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import { imageStore } from '../src/core/imageStore.js';

test('RIBBON consolidates scan into scanMenu + restoreArea and adds pageSetup & findText', () => {
  const cmds = RIBBON.flatMap((g) => (g.items || []).flatMap((it) => (it.items || [it]).map((x) => x.cmd))).filter(Boolean);
  assert.ok(cmds.includes('scanMenu'), 'has scanMenu');
  assert.ok(cmds.includes('tool:restoreArea'), 'has restoreArea beside scanMenu');
  assert.ok(!cmds.includes('scanPage') && !cmds.includes('tool:scanArea'), 'scanPage & scanArea live inside scanMenu');
  assert.ok(cmds.includes('pageSetup'), 'has pageSetup button');
  assert.ok(cmds.includes('findText'), 'has findText button');
});

test('standardizePageToSize scales oversized pages into A4 without overflow, undoes cleanly, and exports valid PDF', async () => {
  const doc = await PDFDocument.create();
  const pg = doc.addPage([1000, 1400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pg.drawText('Dev sayfa ust baslik', { x: 80, y: 1280, size: 22, font });
  pg.drawText('Alt icerik bolumu', { x: 80, y: 140, size: 16, font });
  const bytes = await doc.save({ useObjectStreams: false });

  const { doc: loaded } = await loadPdfLib(bytes);
  const fc = new FontCache(loaded.context);
  const an = analyzePage(loaded, 0, fc);

  const page = {
    id: 'p0', srcIndex: 0, w: 1000, h: 1400,
    blocks: structuredClone(an.seg.blocks),
    deleted: [], erase: [], whiteBg: false, version: 0,
  };
  const session = {
    srcBytes: bytes, name: 'big', pageNums: null,
    pages: [page], images: imageStore(),
    ensurePage() {}, analysis: () => an,
  };

  assert.equal(detectPresetKey(595, 842), 'A4');
  const a4 = resolveTargetPageSize(page.w, page.h, 'A4', 'portrait');
  assert.deepEqual(a4, { w: 595, h: 842 });

  const snapBefore = snapshotPage(page);
  assert.equal(standardizePageToSize(session, page, a4.w, a4.h), true);
  assert.equal(page.w, 595);
  assert.equal(page.h, 842);
  assert.equal(page.srcIndex, null);
  for (const b of page.blocks) {
    const r = blockRect(b);
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 595.5 && r.y + r.h <= 842.5, 'scaled block fits cleanly inside A4');
  }

  const outBytes = await buildOutput(session);
  const { doc: outDoc } = await loadPdfLib(outBytes);
  const outSz = outDoc.getPage(0).getSize();
  assert.ok(Math.abs(outSz.width - 595) < 1 && Math.abs(outSz.height - 842) < 1, 'exported PDF has A4 dimensions');

  restorePage(page, snapBefore);
  assert.equal(page.w, 1000);
  assert.equal(page.h, 1400);
  assert.equal(page.srcIndex, 0);
});

test('searchDocumentText finds Turkish case-insensitive matches across PDF and inserted/OCR blocks', async () => {
  const { loadStd14 } = await import('../src/engines/pdf/std14.js');
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const pg = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pg.drawText('Baslik Deneme Kelimesi', { x: 60, y: 740, size: 14, font });
  const bytes = await doc.save({ useObjectStreams: false });
  const { doc: loaded } = await loadPdfLib(bytes);
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  const session = {
    pages: [
      { id: 'p0', srcIndex: 0, w: 595, h: 842, blocks: null, deleted: [], erase: [] },
      {
        id: 'p1', srcIndex: null, w: 595, h: 842, deleted: [], erase: [],
        blocks: [{
          id: 'b1', kind: 'inserted', x: 70, y: 120, s: 1, bw: 240, bh: 24, parts: [],
          inserted: { type: 'text', paras: [{ text: 'Öğrenci Bilgisi ve İşlem' }], size: 12 },
        }],
      },
    ],
    analysis: () => an,
  };

  const hits1 = searchDocumentText(session, 'deneme');
  assert.equal(hits1.length, 1);
  assert.equal(hits1[0].pageId, 'p0');
  assert.ok(hits1[0].x >= 55 && hits1[0].w > 15);

  const hits2 = searchDocumentText(session, 'ÖĞRENCİ');
  assert.equal(hits2.length, 1);
  assert.equal(hits2[0].pageId, 'p1');
  assert.ok(hits2[0].x >= 68 && hits2[0].y >= 118);
});

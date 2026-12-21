// fix154: Eliminate 1-second flicker/glitches when opening Düzenle on a 5-6 block
// merged cell ("Tek hücre yap"):
// 1) setupAeVerify skips already-edited/merged cells (model.prevEdit), so it never
//    runs background PDF-gap OCR or flashes "Metin doğrulanıyor..." ~1s after open.
// 2) openAllModels restores persisted `mergedArea` (widened right/bottom/lastBaseline)
//    so the wrap wall matches the full merged cell width from Frame 0 instead of
//    collapsing to block #1's narrow width.
// 3) areaEditor registers font CSS before SectionEditors mount and runs initial
//    fitToLines + zoomPlainText + placeMarks synchronously before first paint.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { Session } from '../src/core/session.js';
import { Controller } from '../src/core/controller.js';
import { mergeTextCellsOnMainPage } from '../src/app/mergeTextCellCommand.js';
import { openAllModels } from '../src/engines/text/editSession.js';
import { setupAeVerify } from '../src/ui/modals/ae/aeVerify.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('fix154.1: merging 6 native PDF blocks persists mergedArea and openAllModels restores full merged width/height on Düzenle reopen', async () => {
  await loadStd14();
  const pdf = await PDFDocument.create();
  const pgPdf = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  // Block 1 is deliberately short/narrow; blocks 2..6 are much wider
  const lines = [
    '1. Short title',
    '2. This is a much longer sentence that spans far wider than line one.',
    '3. Another wide sentence to verify mergedArea preserves full wrap width.',
    '4. Fourth line in the merged single cell.',
    '5. Fifth line in the merged single cell.',
    '6. Sixth and final line in the merged single cell.',
  ];
  lines.forEach((txt, i) => pgPdf.drawText(txt, { x: 50, y: 740 - i * 28, size: 11, font }));
  const bytes = new Uint8Array(await pdf.save());

  const { doc } = await loadPdfLib(bytes);
  const fc = new FontCache(doc.context);
  const an = analyzePage(doc, 0, fc);
  const session = new Session();
  session.workDoc = doc;
  session.fc = fc;
  session.analyses.set(0, an);
  session.avail = new FontAvailability();
  const page = {
    id: 'p1', srcIndex: 0, w: an.geo.width, h: an.geo.height,
    blocks: JSON.parse(JSON.stringify(an.seg.blocks)),
    deleted: [], erase: [],
  };
  session.pages = [page];
  session.ensurePage = () => page;
  const controller = new Controller(session, { emit() {} });
  const app = { session, controller, select() {} };

  assert.ok(page.blocks.length >= 6);
  const narrowW = page.blocks[0].bw;
  const maxOrigW = Math.max(...page.blocks.map((b) => b.bw));
  assert.ok(maxOrigW > narrowW + 120, 'line 2..3 are much wider than line 1');

  const ok = await mergeTextCellsOnMainPage(app, page, page.blocks.map((b) => b.id), { skipConfirm: true, silent: true });
  assert.equal(ok, true);
  assert.equal(page.blocks.length, 1);

  const mergedPart = page.blocks[0].parts[0];
  assert.ok(mergedPart.edit?.clusters?.[0]?.mergedArea, 'mergedArea saved on merged edit cluster');

  // Reopen models as Düzenle does: model.area must span the full merged width and height
  const reopened = openAllModels(an, mergedPart);
  assert.equal(reopened.length, 1);
  const m = reopened[0];
  assert.ok(m.prevEdit, 'reopened model carries prevEdit');
  assert.ok((m.area.right - m.area.left) >= maxOrigW - 2, `reopened area width (${(m.area.right - m.area.left).toFixed(1)}) must not collapse to narrow line 1 (${narrowW.toFixed(1)})`);
  assert.ok((m.area.bottom - m.area.top) >= 130, `reopened area height (${(m.area.bottom - m.area.top).toFixed(1)}) covers all 6 lines`);
});

test('fix154.2: setupAeVerify skips already-edited/merged cells (model.prevEdit) immediately with zero OCR/badge flash', () => {
  const st = {
    app: {},
    an: {},
    page: {},
    ready: Promise.resolve(),
    sections: [
      {
        badge: false,
        model: {
          prevEdit: { paras: [{ text: 'Merged 1' }, { text: 'Merged 2' }] },
          lines: [{ glyphs: [], left: 10, right: 100, baseline: 50, size: 11 }],
          charGlyph: [],
          text: 'Merged 1\nMerged 2',
        },
      },
    ],
  };
  setupAeVerify(st);
  assert.equal(st.verify.done, true, 'verify finishes synchronously without scheduling idle OCR on merged/edited cells');
  assert.equal(st.verify.gaps.size, 0);
});

test('fix154.3: areaEditor registers font CSS before SectionEditors mount and runs pre-paint initial layout + stays <= 750 lines', () => {
  const src = read('../src/ui/modals/areaEditor.js');
  const fontPos = src.indexOf('registerLibraryFaces(man)');
  const makeEdPos = src.indexOf('makeSectionEditor(s)');
  assert.ok(fontPos > 0 && makeEdPos > fontPos, 'font CSS registered before SectionEditors render Frame 0');
  assert.ok(src.includes('if (hasLaidOutPaper) applyInitialTextLayout();'), 'initial fit/zoom/marks run synchronously before first paint');
  assert.ok(src.includes('document.fonts.ready'), 're-syncs wall and marks cleanly after webfont load');

  for (const rel of [
    '../src/ui/modals/areaEditor.js',
    '../src/ui/modals/ae/aeVerify.js',
    '../src/app/mergeTextCellCommand.js',
    '../src/engines/text/editSession.js',
  ]) {
    const n = read(rel).split('\n').length;
    assert.ok(n <= 750, `${rel} stays within 750-line limit (${n})`);
  }
});

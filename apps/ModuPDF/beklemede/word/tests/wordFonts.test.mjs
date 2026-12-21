// Word font mapping and page-wide conversion with preserved line breaks and single-step undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { History, snapshotPage } from '../src/core/history.js';
import { Controller } from '../src/core/controller.js';
import { WORD_FONT_MAP, toWordFont, isPageWordFonts, convertPageToWordFonts } from '../src/engines/text/wordFonts.js';

test('WORD_FONT_MAP ve toWordFont eşlemeleri', () => {
  assert.equal(WORD_FONT_MAP.Carlito, 'Calibri');
  assert.equal(WORD_FONT_MAP.Caladea, 'Cambria');
  assert.equal(WORD_FONT_MAP.Tinos, 'Times New Roman');
  assert.equal(WORD_FONT_MAP.LiberationSans, 'Arial');
  assert.equal(WORD_FONT_MAP['Liberation Sans'], 'Arial');
  assert.equal(WORD_FONT_MAP.Cousine, 'Courier New');

  assert.deepEqual(toWordFont('Carlito'), { file: 'Carlito-Regular.ttf', family: 'Carlito', wordName: 'Calibri', bold: false, italic: false });
  assert.deepEqual(toWordFont('Caladea-BoldItalic.ttf'), { file: 'Caladea-BoldItalic.ttf', family: 'Caladea', wordName: 'Cambria', bold: true, italic: true });
  assert.deepEqual(toWordFont('Tinos-Bold'), { file: 'Tinos-Bold.ttf', family: 'Tinos', wordName: 'Times New Roman', bold: true, italic: false });
  assert.deepEqual(toWordFont('Liberation Sans'), { file: 'LiberationSans-Regular.ttf', family: 'LiberationSans', wordName: 'Arial', bold: false, italic: false });
  assert.deepEqual(toWordFont('Cousine-Italic'), { file: 'Cousine-Regular.ttf', family: 'Cousine', wordName: 'Courier New', bold: false, italic: true });

  // Bilinmeyen / diğer yazı tipleri: serif -> Tinos, mono -> Cousine, aksi halde Carlito
  assert.deepEqual(toWordFont({ baseFont: 'Georgia-Bold', style: { weight: 700, serif: true } }), { file: 'Tinos-Bold.ttf', family: 'Tinos', wordName: 'Times New Roman', bold: true, italic: false });
  assert.deepEqual(toWordFont({ baseFont: 'Consolas', style: { weight: 400, mono: true } }), { file: 'Cousine-Regular.ttf', family: 'Cousine', wordName: 'Courier New', bold: false, italic: false });
  assert.deepEqual(toWordFont({ baseFont: 'ABCDEF+Roboto-Italic', style: { weight: 400, italic: true, serif: false, mono: false } }), { file: 'Carlito-Italic.ttf', family: 'Carlito', wordName: 'Calibri', bold: false, italic: true });
  assert.deepEqual(toWordFont('Montserrat-Regular.ttf'), { file: 'Carlito-Regular.ttf', family: 'Carlito', wordName: 'Calibri', bold: false, italic: false });
});

test('convertPageToWordFonts tüm sayfayı Word eşlerine çevirir, satır kırılımlarını korur ve tek adımda geri alınır', async () => {
  await loadStd14().catch(() => null);
  const docPdf = await PDFDocument.create();
  const pagePdf = docPdf.addPage([595, 842]);
  const timesBold = await docPdf.embedFont(StandardFonts.TimesRomanBold);
  const helv = await docPdf.embedFont(StandardFonts.Helvetica);

  pagePdf.drawText('Baslik Satiri', { x: 50, y: 780, size: 14, font: timesBold, color: rgb(0, 0, 0) });
  const pLines = [
    'Bu birinci paragrafin ilk satiridir ve kelimeler duzgun bicimde',
    'ikinci satira dogru akarken satir sonu kirilimlari korunmalidir.',
  ];
  pagePdf.drawText(pLines[0], { x: 50, y: 745, size: 11, font: helv, color: rgb(0, 0, 0) });
  pagePdf.drawText(pLines[1], { x: 50, y: 731, size: 11, font: helv, color: rgb(0, 0, 0) });

  const { doc } = await loadPdfLib(await docPdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const avail = new FontAvailability(doc.context);

  const page = {
    id: 'pg0', srcIndex: 0, w: 595, h: 842,
    blocks: structuredClone(an.seg.blocks), deleted: [], erase: [], whiteBg: false, version: 0,
  };
  page.initial = snapshotPage(page);

  const session = {
    pages: [page],
    history: new History(),
    selection: { pageId: null, ids: new Set() },
    dirty: false,
    avail,
    ensurePage: (p) => p,
    analysis: () => an,
    pageById: (id) => (id === page.id ? page : null),
  };
  const bus = { emit: () => {} };
  const ctrl = new Controller(session, bus);

  assert.equal(isPageWordFonts(page), false);
  const undoBefore = session.history.undoStack.length;

  const res = await convertPageToWordFonts(session, ctrl, page);
  assert.ok(res.changed >= 2, 'başlık ve gövde bloğu dönüştürülmüş olmalı');
  assert.equal(session.history.undoStack.length, undoBefore + 1, 'tüm sayfa tek geri alma adımında işlenmeli');
  assert.equal(isPageWordFonts(page), true);

  const textBlocks = page.blocks.filter((b) => b.kind === 'text').sort((a, b) => a.y - b.y);
  assert.equal(textBlocks.length, 2);

  const headRuns = textBlocks[0].parts[0].edit.runs;
  assert.ok(headRuns.length > 0 && headRuns.every((r) => r.font === 'fb:Tinos-Bold.ttf'), 'TimesRomanBold -> Tinos-Bold.ttf olmalı');

  const bodyEdit = textBlocks[1].parts[0].edit;
  assert.ok(bodyEdit.runs.every((r) => r.font === 'fb:LiberationSans-Regular.ttf'), 'Helvetica -> LiberationSans-Regular.ttf olmalı');
  assert.equal(bodyEdit.clusters[0].lineCount, 2, '2 satırlık paragraf dönüşümden sonra da 2 satır kalmalı');
  assert.equal(bodyEdit.clusters[0].lineEndAt.length, 1, 'satır kırılımı sayısı aynı kalmalı');

  // Tek adımda geri al (undo)
  assert.equal(ctrl.undo(), true);
  assert.equal(isPageWordFonts(page), false);
  for (const b of page.blocks) for (const p of b.parts) assert.equal(p.edit, undefined);
});

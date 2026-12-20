import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { classifyTableExpandMode, computeTableHorizontalLayout } from '../src/core/tableLayout.js';

test('tableLayout: yönlü genişleme (ortalı -> iki yana eşit; sola yakın -> sağa; sağa yakın -> sola)', () => {
  // 1) Ortalı / ortaya yakın tablo -> iki yana eşit genişler, sola kaymaz
  const modeCenter = classifyTableExpandMode({ initLeft: 90, initW: 410, refL: 45, refR: 545 });
  assert.equal(modeCenter, 'center');
  const layGrow = computeTableHorizontalLayout({
    initLeft: 90, initW: 410, rawTotalW: 490, expandMode: modeCenter,
    minPageX: 40, maxPageX: 555, pageW: 595,
  });
  assert.equal(layGrow.clamped, false);
  assert.equal(layGrow.startX, 50, 'her iki taraftan 40pt eşit genişlemeli (90 -> 50, 500 -> 540)');

  // Sınırı aşınca asimetrik sola taşmak yerine simetrik olarak sınırlanır (clamped: true -> font küçülür)
  const layClamp = computeTableHorizontalLayout({
    initLeft: 90, initW: 410, rawTotalW: 620, expandMode: modeCenter,
    minPageX: 40, maxPageX: 555, pageW: 595,
  });
  assert.equal(layClamp.clamped, true);
  assert.ok(Math.abs((layClamp.startX + layClamp.maxTotalW * 0.5) - 295) < 0.5, 'merkez korunmalı');

  // 2) Metnin soluna yakın tablo -> sağ tarafa doğru genişler
  const modeRight = classifyTableExpandMode({ initLeft: 50, initW: 260, refL: 45, refR: 545 });
  assert.equal(modeRight, 'right');
  const layRight = computeTableHorizontalLayout({
    initLeft: 50, initW: 260, rawTotalW: 400, expandMode: modeRight,
    minPageX: 40, maxPageX: 555, pageW: 595,
  });
  assert.equal(layRight.startX, 50, 'sol kenar sabit kalmalı, sağa genişlemeli');

  // 3) Metnin sağına yakın tablo -> sol tarafa doğru genişler
  const modeLeft = classifyTableExpandMode({ initLeft: 280, initW: 260, refL: 45, refR: 545 });
  assert.equal(modeLeft, 'left');
  const layLeft = computeTableHorizontalLayout({
    initLeft: 280, initW: 260, rawTotalW: 400, expandMode: modeLeft,
    minPageX: 40, maxPageX: 555, pageW: 595,
  });
  assert.equal(layLeft.startX + 400, 540, 'sağ kenar sabit kalmalı, sola genişlemeli');
});

test('applyTextEdit: dar tablo hücresinde 3 satırlı uzun kelime (badH k < 1) dikeyde kırpılmamalı', async () => {
  await loadStd14().catch(() => null);
  const docPdf = await PDFDocument.create();
  const pg = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.Helvetica);
  pg.drawText('cell', { x: 100, y: 700, size: 10, font, color: rgb(0.1, 0.1, 0.1) });

  const { doc } = await loadPdfLib(await docPdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const avail = new FontAvailability(doc.context);

  const addedCellPart = {
    id: 'c_added',
    obj: 'text',
    addedText: true,
    refGlyphIdx: 0,
    fontSize: 10,
    baseW: 52,
    src: { x: 150, y: 120, w: 52, h: 12 },
    dw: 52,
    dh: 12,
    cell: { col: 1, row: 0, gridRow: 0, colW: 52 },
  };
  const [model] = openAllModels(an, addedCellPart);
  const paras = [
    { text: 'ASDSADSADAS', marker: false },
    { text: 'ASDSADSADAS', marker: false },
    { text: 'ASDSADSADAS', marker: false },
  ];
  const res = await applyTextEdit({
    an, part: addedCellPart, model, paras, avail,
    canGrow: () => true, canGrowX: () => false, canGrowLeft: () => false,
  });
  assert.ok(res.edit.k < 1, 'dar sütunda uzun kelime yatayda küçültülmeli (badH)');
  assert.equal(res.edit.lineCount, 3, '3 satır korunmalı');
  assert.ok(res.edit.delta > 12, `k < 1 olsa bile 3 satır için dikey büyüme (delta) üretmeli (delta=${res.edit.delta})`);
  const lastRun = res.edit.runs[res.edit.runs.length - 1];
  assert.ok(addedCellPart.src.y + res.dh >= lastRun.y, '3. satır hücre yüksekliği içinde kalmalı, kırpılmamalı');
});

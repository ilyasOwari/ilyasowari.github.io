import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, PDFObjectCopier, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { FontEmbedder } from '../src/engines/export/fontEmbedder.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { buildSourceForms, assemblePart } from '../src/engines/export/partBuilder.js';
import { History, snapshotPage } from '../src/core/history.js';
import {
  cleanLeadingForCheckBox,
  cleanTrailingForCheckBox,
  stripLeadingListPrefix,
  applySmartOrderText,
  checkBoxGeom,
  cbDocxSymbol,
} from '../src/engines/text/checkBoxOps.js';

test('cleanLeadingForCheckBox & cleanTrailingForCheckBox: yalnız gerçek kutucukları temizler, 1-2-3 ve a-b-c korunur', () => {
  assert.equal(cleanLeadingForCheckBox('a. Selin is going on a picnic.').text, 'a. Selin is going on a picnic.');
  assert.equal(cleanLeadingForCheckBox('1) Birinci madde').text, '1) Birinci madde');
  assert.equal(cleanLeadingForCheckBox('•   Madde metni').text, '•   Madde metni');
  assert.equal(cleanLeadingForCheckBox('☐ a. Çift işaretli satır').text, 'a. Çift işaretli satır');
  assert.equal(cleanLeadingForCheckBox('[ ] Kutucuklu cümle').text, 'Kutucuklu cümle');
  assert.equal(cleanLeadingForCheckBox('( ) Daireli cümle').text, 'Daireli cümle');
  assert.equal(cleanLeadingForCheckBox('☐ ').removed, 0, 'sadece kutucuktan oluşan metni tamamen boşaltmamalı');

  assert.equal(cleanTrailingForCheckBox('Cümle burada bitiyor. ☐').text, 'Cümle burada bitiyor.');
  assert.equal(cleanTrailingForCheckBox('Doğru mu? (T/F)').text, 'Doğru mu?');
  assert.equal(cleanTrailingForCheckBox('Sorunun sonu [ ]').text, 'Sorunun sonu');
  assert.equal(cleanTrailingForCheckBox('Boşluk doldurma _____').text, 'Boşluk doldurma');
  assert.equal(cleanTrailingForCheckBox('Noktalı boşluk ......').text, 'Noktalı boşluk');
  assert.equal(cleanTrailingForCheckBox('Normal cümle noktası!').text, 'Normal cümle noktası!');
  assert.equal(cleanTrailingForCheckBox('Dolu cümle...').text, 'Dolu cümle...', 'normal üç nokta korunmalı');
});

test('applyTextEdit & partBuilder: Başına / Karşısına Kare, Dikdörtgen, Daire vektör çizimi ve çok satır uzama davranışı', async () => {
  await loadStd14().catch(() => null);
  const docPdf = await PDFDocument.create();
  const pagePdf = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.Helvetica);

  const lines = [
    'Selin is going on a picnic today.',
    'Joy does not want to join.',
    'They plan to take umbrellas and raincoats with them if it rains heavily later.',
  ];
  pagePdf.drawText(lines[0], { x: 60, y: 720, size: 11, font, color: rgb(0.1, 0.1, 0.15) });
  pagePdf.drawText(lines[1], { x: 60, y: 700, size: 11, font, color: rgb(0.1, 0.1, 0.15) });
  pagePdf.drawText(lines[2], { x: 60, y: 680, size: 11, font, color: rgb(0.1, 0.1, 0.15) });

  const { doc } = await loadPdfLib(await docPdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const avail = new FontAvailability(doc.context);
  const part = an.seg.blocks[0].parts[0];
  const [model] = openAllModels(an, part);
  assert.equal(model.paras.length, 3);

  // 1) Başına (sol) + Kare
  const leftParas = model.paras.map((p) => ({ ...p, cb: { pos: 'left', shape: 'square', bc: '#d62828', fc: '#ffffff', bw: 1.1 } }));
  const leftEdit = await applyTextEdit({
    an, part, model, paras: leftParas, avail,
    canGrow: () => true, canGrowX: () => true, canGrowLeft: () => false,
  });
  const leftCbMarks = leftEdit.edit.marks.filter((m) => m.isCb);
  assert.equal(leftCbMarks.length, 3, 'Başına 3 paragraf için 3 kare kutu üretmeli');
  const gLeft = checkBoxGeom({ pos: 'left', shape: 'square' }, 11);
  assert.ok(leftEdit.edit.runs[0].x >= model.area.left + gLeft.w + gLeft.gap - 0.5, 'metin sol kutunun sağına kaydırılmalı');
  assert.equal(leftEdit.edit.paras[0].cb.shape, 'square');

  // 2) Karşısına (sağ) + Dikdörtgen, sıkışık alan -> metin kutuyla çakışmadan alt satıra iner ve dikdörtgen uzar
  const rightRectParas = model.paras.map((p) => ({ ...p, cb: { pos: 'right', shape: 'rect', bc: '#2563eb', fc: '#ffffff', bw: 1.1 } }));
  const rightRectEdit = await applyTextEdit({
    an, part, model, paras: rightRectParas, avail,
    canGrow: () => true, canGrowX: () => false, canGrowLeft: () => false,
  });
  const rectMarks = rightRectEdit.edit.marks.filter((m) => m.isCb);
  assert.equal(rectMarks.length, 3);
  const rectXs = rectMarks.map((m) => m.rects[0].x);
  assert.ok(rectXs.every((vx) => Math.abs(vx - rectXs[0]) < 0.05), 'sağ dikdörtgenler tek sütunda hizalanmalı');
  const multiRect = rectMarks[2].rects[0];
  const singleRect = rectMarks[0].rects[0];
  assert.ok(multiRect.w > singleRect.h * 1.4, 'dikdörtgen yatayda geniş olmalı');
  assert.ok(multiRect.h > singleRect.h + 1, 'çok satırlı maddede sağdaki dikdörtgen/kare doğal uzamalı');

  // Metin sonrunları sağdaki kutu x değerinin solunda kalmalı
  const maxRunEnd = Math.max(...rightRectEdit.edit.runs.map((r) => r.x + r.w));
  assert.ok(maxRunEnd <= rectXs[0] + 0.5, `sağ kutu metinle çakışmamalı (runEnd=${maxRunEnd}, boxX=${rectXs[0]})`);

  // 3) Karşısına + Daire: çok satırlı maddede bile daire tam yuvarlak kalmalı (w === h)
  const rightCircleParas = model.paras.map((p) => ({ ...p, cb: { pos: 'right', shape: 'circle', bc: '#16a34a', fc: '#ffffff', bw: 1.1 } }));
  const rightCircleEdit = await applyTextEdit({
    an, part, model, paras: rightCircleParas, avail,
    canGrow: () => true, canGrowX: () => false, canGrowLeft: () => false,
  });
  const circleMarks = rightCircleEdit.edit.marks.filter((m) => m.isCb);
  assert.equal(circleMarks.length, 3);
  assert.equal(circleMarks[2].rects[0].oval, true, 'Daire oval:true olarak çizilmeli');
  assert.equal(circleMarks[2].rects[0].w, circleMarks[2].rects[0].h, 'çok satırlı maddede daire tam yuvarlak kalmalı (w === h)');

  // 4) PDF vektör çıktı doğrulaması (assemblePart)
  const outDoc = await PDFDocument.create();
  const copier = PDFObjectCopier.for(doc.context, outDoc.context);
  const env = {
    doc: outDoc, an, copy: (x) => copier.copy(x), fonts: new FontEmbedder(outDoc),
    fontById: () => null, naturalFill: () => '1 g', whiteBg: true,
  };
  const editedPart = { ...part, edit: rightCircleEdit.edit };
  const sf = buildSourceForms(outDoc, an, editedPart);
  const ref = await assemblePart(env, editedPart, sf);
  const stream = outDoc.context.lookup(ref);
  const ops = zlib.inflateSync(stream.contents).toString('utf8');
  assert.match(ops, /c\s+h\s+f\s+Q/, 'daire işaret kutusu PDF vektör eğrisi (Bezier c) üretmeli');
  assert.match(ops, /0\.086\d*\s+0\.639\d*\s+0\.29\d*\s+RG/, 'seçilen yeşil kenarlık rengi PDF vektörüne yazılmalı');
});

test('Roman rakamı (i, ii, iii) ve Akıllı sıralama (1, 2, 3... / a, b, c...)', () => {
  assert.equal(stripLeadingListPrefix('i. Birinci madde').text, 'Birinci madde');
  assert.equal(stripLeadingListPrefix('ii. Ikinci madde').text, 'Ikinci madde');
  assert.equal(stripLeadingListPrefix('iii) Ucuncu madde').text, 'Ucuncu madde');
  assert.equal(stripLeadingListPrefix('(iv) Dorduncu madde').text, 'Dorduncu madde');
  assert.equal(stripLeadingListPrefix('VIII. Sekizinci madde').text, 'Sekizinci madde');
  assert.equal(cleanLeadingForCheckBox('☐ iii. Kutulu romen').text, 'iii. Kutulu romen');
  assert.equal(stripLeadingListPrefix('Hi. Normal cumle').text, 'Hi. Normal cumle', 'normal kelimeler silinmemeli');
  assert.equal(stripLeadingListPrefix('It is sunny.').removed, 0);

  const lines = ['i. Selin goes out.', 'ii. Joy stays home.', 'iii. They meet later.'];
  assert.deepEqual(
    lines.map((t, i) => applySmartOrderText(t, 'num', i).text),
    ['1. Selin goes out.', '2. Joy stays home.', '3. They meet later.'],
  );
  assert.deepEqual(
    lines.map((t, i) => applySmartOrderText(t, 'alpha', i).text),
    ['a. Selin goes out.', 'b. Joy stays home.', 'c. They meet later.'],
  );
});

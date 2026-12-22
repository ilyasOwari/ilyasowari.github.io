// Consecutive text blocks in a column merge into one editable block with real
// paragraphs, while side-by-side columns and bold headings stay separate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { findClusters, buildTextModel } from '../src/engines/text/textModel.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';

function drawParas(page, { x, startY, lineStep, paraStep, size, font, paras }) {
  let y = startY;
  for (const lines of paras) {
    for (let i = 0; i < lines.length; i++) {
      page.drawText(lines[i], { x, y, size, font, color: rgb(0, 0, 0) });
      y -= i + 1 < lines.length ? lineStep : paraStep;
    }
  }
}

test('tek sütunlu 3 paragraflı sayfa -> 1 metin bloğu ve buildTextModel içinde 3 paragraf', async () => {
  const docPdf = await PDFDocument.create();
  const page = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.Helvetica);
  const paras = [
    [
      'Birinci paragraf ilk satir kelimeleri burada devam ediyor',
      'ikinci satirda cumle akisi suruyor ve ucuncu satira',
      'ulastiginda nokta ile tamamlanarak sonlaniyor.',
    ],
    [
      'Ikinci paragraf yeni bir dusunceyi ele aliyor ve metin',
      'satir sonlarinda kesilmeden asagidaki satirlara dogru',
      'duzenli bicimde akmaya devam etmektedir.',
    ],
    [
      'Ucuncu paragraf kapanis bolumunu olusturur ve tum uc',
      'satiri tek paragraf olarak birlestirip yukari akisi',
      'dogrulamak amaciyla yazilmistir.',
    ],
  ];
  drawParas(page, { x: 50, startY: 760, lineStep: 14, paraStep: 25, size: 11, font, paras });

  const { doc } = await loadPdfLib(await docPdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const textBlocks = an.seg.blocks.filter((b) => b.kind === 'text');
  assert.equal(textBlocks.length, 1, 'tek sütunda 3 paragraf tek metin bloğu olmalı');
  assert.equal(textBlocks[0].parts.length, 1, 'birleşen blok tek editable text part taşımalı');

  const clusters = findClusters(an, textBlocks[0].parts[0]);
  assert.equal(clusters.length, 1, 'findClusters ardışık paragrafları tek model kümesinde tutmalı');
  const model = buildTextModel(an, textBlocks[0].parts[0], clusters[0]);
  assert.equal(model.paras.length, 3, 'buildTextModel içinde 3 ayrı paragraf bulunmalı');
  assert.ok(model.area.paraGap > 8, 'paragraf arası dikey boşluk model.area.paraGap olarak korunmalı');
  for (let i = 0; i < 3; i++) {
    assert.equal(model.paras[i].text, paras[i].join(' '), `paragraf ${i + 1} satırları birleşik`);
  }
});

test('iki sütunlu sayfa (sol 3 paragraf, sağ 3 paragraf) -> tam 2 metin bloğu, sütunlar yatay birleşmez', async () => {
  const docPdf = await PDFDocument.create();
  const page = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.Helvetica);
  const leftParas = [
    ['Sol sutun birinci paragraf ilk satir metni burada baslar', 've ikinci satirda devami yer alir.'],
    ['Sol sutun ikinci paragraf ayri bir fikirle devam eder', 've alt satirda cumle tamamlanir.'],
    ['Sol sutun ucuncu paragraf son kismi olusturur ve burada', 'duzgun sekilde biter.'],
  ];
  const rightParas = [
    ['Sag sutun birinci paragraf kendi kolonunda yer alir ve', 'ikinci satirda noktalanir.'],
    ['Sag sutun ikinci paragraf sol sutundan tamamen bagimsiz', 'olarak asagi akar.'],
    ['Sag sutun ucuncu paragraf kolonun son bolumudur ve iki', 'satirdan olusur.'],
  ];
  drawParas(page, { x: 45, startY: 760, lineStep: 13, paraStep: 23, size: 10, font, paras: leftParas });
  drawParas(page, { x: 320, startY: 760, lineStep: 13, paraStep: 23, size: 10, font, paras: rightParas });

  const { doc } = await loadPdfLib(await docPdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const textBlocks = an.seg.blocks.filter((b) => b.kind === 'text').sort((a, b) => a.x - b.x);
  assert.equal(an.seg.blocks.length, 2, 'sayfada başka bileşik group bloğu kalmamalı');
  assert.equal(textBlocks.length, 2, 'tam 2 metin bloğu (sol sütun ve sağ sütun) çıkmalı');
  assert.ok(textBlocks[0].x + textBlocks[0].bw < textBlocks[1].x, 'iki sütun yatay olarak asla birleşmemeli');

  const expected = [leftParas, rightParas];
  for (let col = 0; col < 2; col++) {
    const clusters = findClusters(an, textBlocks[col].parts[0]);
    assert.equal(clusters.length, 1);
    const model = buildTextModel(an, textBlocks[col].parts[0], clusters[0]);
    assert.equal(model.paras.length, 3, `sütun ${col + 1} içinde 3 paragraf olmalı`);
    for (let p = 0; p < 3; p++) {
      assert.equal(model.paras[p].text, expected[col][p].join(' '));
    }
  }
});

test('aynı puntodaki kalın başlık gövde metniyle birleşmez ve ilk paragraf düzenlemesi alttaki paragrafları bozmaz', async () => {
  const docPdf = await PDFDocument.create();
  const page = docPdf.addPage([595, 842]);
  const reg = await docPdf.embedFont(StandardFonts.Helvetica);
  const bold = await docPdf.embedFont(StandardFonts.HelveticaBold);
  page.drawText('Birinci Bolum Basligi', { x: 50, y: 780, size: 11, font: bold, color: rgb(0, 0, 0) });
  drawParas(page, {
    x: 50, startY: 752, lineStep: 14, paraStep: 25, size: 11, font: reg,
    paras: [
      ['Ilk govde paragrafi uzun bir cumle ile baslar ve ikinci', 'satira gectikten sonra ucuncu satirda tamamlanir.'],
      ['Ikinci govde paragrafi alt kisimda kendi satir kirilimlarini', 'koruyarak duzenli sekilde yer alir.'],
    ],
  });

  const { doc } = await loadPdfLib(await docPdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const textBlocks = an.seg.blocks.filter((b) => b.kind === 'text').sort((a, b) => a.y - b.y);
  assert.equal(textBlocks.length, 2, 'kalın başlık gövde bloğuyla birleşmemeli');

  const bodyPart = textBlocks[1].parts[0];
  const [model] = openAllModels(an, bodyPart);
  assert.equal(model.paras.length, 2);
  const newParas = model.paras.map((p, idx) => (idx === 0 ? { ...p, text: 'Ilk kisa cumle buradan baslar ve ucuncu satirda tamamlanir.' } : { ...p }));
  const avail = new FontAvailability(doc.context);
  const { edit } = await applyTextEdit({ an, part: bodyPart, model, paras: newParas, avail, canGrow: () => true, canGrowX: () => true });
  assert.ok(edit.runs.length > 0, 'ilk paragraf yeniden akıtılmalı');
  assert.ok(edit.removeGlyphs.length > 0);
  // İkinci paragraf dokunulmadığı için satır kırılımları/yapısı korunmuş olmalı
  assert.ok(edit.lineEndAt.length >= 2);
});

test('rozet + çizgi + 3 gövde paragrafı içeren karma blokta gövde paragrafları tek text part içinde birleşir', async () => {
  const docPdf = await PDFDocument.create();
  const page = docPdf.addPage([595, 842]);
  const reg = await docPdf.embedFont(StandardFonts.Helvetica);
  const bold = await docPdf.embedFont(StandardFonts.HelveticaBold);

  // Üstte rozet kutusu + başlık + alt çizgi (hepsi gövdeye yakın dikey aralıkta)
  page.drawRectangle({ x: 50, y: 760, width: 22, height: 16, color: rgb(0.12, 0.24, 0.45) });
  page.drawText('3', { x: 58, y: 764, size: 10.5, font: bold, color: rgb(1, 1, 1) });
  page.drawText('Ogrendiklerim ve zorlandigim noktalar', { x: 80, y: 764, size: 11, font: bold, color: rgb(0.12, 0.24, 0.45) });
  page.drawLine({ start: { x: 50, y: 756 }, end: { x: 540, y: 756 }, thickness: 1, color: rgb(0.12, 0.24, 0.45) });

  drawParas(page, {
    x: 56, startY: 738, lineStep: 13.5, paraStep: 22, size: 10.5, font: reg,
    paras: [
      ['Birinci paragraf ilk satir kelimeleri burada devam ediyor ve', 'ikinci satirda cumle duzgun sekilde tamamlanir.'],
      ['Ikinci paragraf farkli bir konuyu aciklar ve alt satira', 'kirilmadan tek parca akis icinde ilerler.'],
      ['Ucuncu paragraf kapanis dusuncesini verir ve ucuncu', 'paragrafla birlikte tek metin kutusunda acilir.'],
    ],
  });

  const { doc } = await loadPdfLib(await docPdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const bodyContainingParts = [];
  for (const b of an.seg.blocks) {
    for (const p of b.parts) {
      if (p.kind !== 'text' || p.decor || !p.editable) continue;
      const ms = openAllModels(an, p).filter((m) => !m.badge && m.text.includes('Birinci paragraf'));
      const anyOtherBody = openAllModels(an, p).filter((m) => !m.badge && (m.text.includes('Ikinci paragraf') || m.text.includes('Ucuncu paragraf') || m.text.includes('Birinci paragraf')));
      if (anyOtherBody.length) bodyContainingParts.push({ b, p, models: anyOtherBody });
      void ms;
    }
  }
  assert.equal(bodyContainingParts.length, 1, '3 gövde paragrafı tek part içinde toplanmalı');
  assert.equal(bodyContainingParts[0].models.length, 1, 'openAllModels gövde için 1 tek birleşik model döndürmeli');
  assert.equal(bodyContainingParts[0].models[0].paras.length, 3, 'birleşik model içinde 3 gerçek paragraf korunmalı');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { findClusters } from '../src/engines/text/textModel.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { decomposeBlocks, objToPart } from '../src/core/areaObjects.js';
import { partSlices } from '../src/engines/export/partBuilder.js';

const ROWS = [
  'a. Selin is going on a picnic at the weekend.',
  'b. Joy does not want to join the picnic.',
  'c. Selin brother-in-law is driving them to the park.',
  'd. Joy brother is also coming with them.',
  'e. Selin mother is coming to the picnic.',
  'f. Selin will wear comfortable clothes for the picnic.',
  'g. Joy reminds Selin to take a cap and sunglasses to protect her from the sun.',
  'h. They plan to take umbrellas and raincoats with them.',
];

async function buildWorksheetFixture({ withBars = true } = {}) {
  await loadStd14().catch(() => null);
  const docPdf = await PDFDocument.create();
  const page = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.Helvetica);

  // Outer light-blue card (x: 50..480 -> 430pt wide, leaving ~75pt to 1-finger right margin at 555)
  const cardX = 50, cardW = 430, topY = 740, rowStep = withBars ? 28 : 20;
  const cardH = ROWS.length * rowStep + 22;
  const cardBottomY = topY - cardH;
  page.drawRectangle({ x: cardX, y: cardBottomY, width: cardW, height: cardH, color: rgb(0.84, 0.90, 0.96) });

  ROWS.forEach((line, idx) => {
    const baseline = topY - 22 - idx * rowStep;
    page.drawText(line, { x: cardX + 12, y: baseline, size: 9.2, font, color: rgb(0.1, 0.12, 0.16) });
    if (withBars) {
      // White answer bar below each sentence
      page.drawRectangle({ x: cardX + 20, y: baseline - 14, width: 356, height: 10, color: rgb(1, 1, 1) });
    }
    // Red-bordered checkbox on the right beside each row
    page.drawRectangle({
      x: cardX + cardW - 34,
      y: baseline - 3,
      width: 24,
      height: 13,
      color: rgb(1, 1, 1),
      borderColor: rgb(0.85, 0.25, 0.28),
      borderWidth: 0.9,
    });
  });

  const { doc } = await loadPdfLib(await docPdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const avail = new FontAvailability(doc.context);
  return { doc, an, avail };
}

test('rowCard: worksheet card separates 8 rows, answer bars, right checkboxes, and supports 2-stage expansion', async () => {
  const { an, avail } = await buildWorksheetFixture({ withBars: true });
  assert.ok(an.seg.blocks.length >= 1, 'analiz bloğu oluşmalı');

  const combinedPart = {
    id: 'whole_card',
    src: { x: 48, y: 80, w: 436, h: 270 },
  };
  const clusters = findClusters(an, combinedPart);
  assert.equal(clusters.length, 8, '8 satır (a..h) cevap şeritleri ve sağ kutular yüzünden birleşmemeli');

  const pageModel = { srcIndex: 0, w: 595, h: 842, blocks: an.seg.blocks };
  const fakeSession = { ensurePage: () => {}, analysis: () => an };
  const dec = decomposeBlocks(fakeSession, pageModel, an.seg.blocks.map((b) => b.id));

  const bgObjs = dec.objects.filter((o) => o.type === 'bg');
  const bars = dec.objects.filter((o) => o.type === 'deco' && o.rowRole === 'answerBar');
  const boxes = dec.objects.filter((o) => o.type === 'deco' && o.rowRole === 'sideBox');
  const texts = dec.objects.filter((o) => o.type === 'text' && !o.badge).sort((a, b) => a.y - b.y);

  assert.equal(bgObjs.length, 1, 'dıştaki mavi kart tek bg katmanı olarak ayrılmalı');
  assert.equal(bars.length, 8, '8 beyaz cevap şeridi ayrı deco nesnesi olarak ayrılmalı');
  assert.equal(boxes.length, 8, '8 kırmızı onay kutusu ayrı deco nesnesi olarak ayrılmalı');
  assert.ok(boxes.every((b) => b.sideEdge === 'right'), 'tüm onay kutuları sağ kenar olarak etiketlenmeli');
  assert.equal(texts.length, 8, '8 ayrı düzenlenebilir metin satırı oluşmalı');

  // Row g (index 6): Stage 1 rightward expansion within ~1 finger margin (up to 70pt extra)
  const gObj = texts[6];
  const gPart = {
    id: gObj.id,
    src: { ...gObj.src },
    keepG: gObj.keepG.slice(),
    dw: gObj.dw,
    dh: gObj.dh,
    container: gObj.container ? { ...gObj.container } : undefined,
  };
  const [gModel] = openAllModels(an, gPart);
  gModel.sharedPanel = true;
  const origInnerR = boxes[6].x - 5;
  const origMaxRight = gModel.lines.length ? Math.max(...gModel.lines.map((l) => l.right)) : gModel.area.right;
  gModel.area.right = Math.max(gModel.area.left + 20, origMaxRight, gObj.src.x + (origInnerR - gObj.x));

  const stage1Res = await applyTextEdit({
    an,
    part: gPart,
    model: gModel,
    paras: [{ text: ROWS[6] + ' And bring some cold water.', marker: false }],
    avail,
    canGrow: () => true,
    canGrowX: (dx) => dx <= 70,
    canGrowLeft: () => false,
  });
  assert.equal(stage1Res.edit.lineCount, 1, '1. aşama: 1 parmak sağ marj içindeki uzamada tek satır korunmalı');
  assert.ok(stage1Res.edit.deltaX > 10, `sağa genişleme deltaX > 10 olmalı (deltaX=${stage1Res.edit.deltaX})`);
  assert.equal(stage1Res.edit.delta, 0, 'tek satırda kaldığında dikey uzama olmamalı');

  // Stage 2: very long addition wraps onto 2 lines past the 1-finger right limit without shrinking font
  const stage2Res = await applyTextEdit({
    an,
    part: gPart,
    model: gModel,
    paras: [{ text: ROWS[6] + ' Furthermore remember to pack sunscreen, sandwiches and extra water for everyone at the picnic.', marker: false }],
    avail,
    canGrow: () => true,
    canGrowX: (dx) => dx <= 70,
    canGrowLeft: () => false,
  });
  assert.ok(stage2Res.edit.lineCount >= 2, '2. aşama: 1 parmak marjını aşan uzun metin alt satıra inmeli');
  assert.equal(stage2Res.edit.k, 1, '2. aşama alt satıra indiğinde yazı boyutu küçültülmemeli (k=1)');
  assert.ok(stage2Res.edit.delta > 4, `2. aşama dikey uzama üretmeli (delta=${stage2Res.edit.delta})`);
  assert.ok(stage2Res.edit.deltaX > 10, '1 parmak sınırına dayalı genişlik 2. aşamada da korunmalı');

  // 9-slice check for bg, elongated sideBox, and round-trip objToPart -> decomposeBlocks
  const elongatedBox = {
    ...boxes[6],
    h: boxes[6].h + 8,
    nine: { w: boxes[6].src.w, h: boxes[6].src.h + 8 },
  };
  const boxSlices = partSlices({ obj: 'deco', src: elongatedBox.src, nine: elongatedBox.nine });
  assert.equal(boxSlices.length, 9, 'uzayan onay kutusu 9-slice dilimleriyle çizilmeli');
  assert.equal(boxSlices[0].kx, 1);
  assert.equal(boxSlices[0].ky, 1);

  const boxPart = objToPart(elongatedBox, 40, 60);
  const barPart = objToPart({ ...bars[6], w: bars[6].w + 40, nine: { w: bars[6].src.w + 40, h: bars[6].src.h } }, 40, 60);
  assert.equal(boxPart.rowRole, 'sideBox');
  assert.equal(boxPart.sideEdge, 'right');
  assert.equal(barPart.rowRole, 'answerBar');

  const reopened = decomposeBlocks(
    fakeSession,
    { srcIndex: 0, w: 595, h: 842, blocks: [{ id: 're_b', kind: 'group', x: 40, y: 60, bw: 450, bh: 280, s: 1, parts: [boxPart, barPart] }] },
    ['re_b'],
  );
  assert.equal(reopened.objects.length, 2);
  const reBox = reopened.objects.find((o) => o.rowRole === 'sideBox');
  const reBar = reopened.objects.find((o) => o.rowRole === 'answerBar');
  assert.ok(reBox && reBar, 'her iki rol de yeniden açılışta korunmalı');
  assert.equal(reBox.sideEdge, 'right');
  assert.equal(reBox.nine.h, elongatedBox.nine.h);
});

test('rowCard: checklist without answer bars (only side checkboxes) still keeps rows separate', async () => {
  const { an } = await buildWorksheetFixture({ withBars: false });
  const pageModel = { srcIndex: 0, w: 595, h: 842, blocks: an.seg.blocks };
  const fakeSession = { ensurePage: () => {}, analysis: () => an };
  const dec = decomposeBlocks(fakeSession, pageModel, an.seg.blocks.map((b) => b.id));

  const texts = dec.objects.filter((o) => o.type === 'text' && !o.badge);
  const boxes = dec.objects.filter((o) => o.type === 'deco' && o.rowRole === 'sideBox');
  assert.equal(texts.length, 8, 'beyaz cevap şeridi olmasa da sağ onay kutularına göre 8 satır ayrılmalı');
  assert.equal(boxes.length, 8, '8 sağ onay kutusu deco olarak ayrılmalı');
});

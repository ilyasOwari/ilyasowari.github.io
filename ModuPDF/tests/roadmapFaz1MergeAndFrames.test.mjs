import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { extractStoryTextGroups } from '../src/engines/story/storyConvert.js';

test('Faz 1 (Görsel 3): column-sized outer frame (<45% area) strips as _outerFrame and 6 numbered questions + answer boxes stay separate', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Left column frame: 240 x 680 = 163200 (~32.5% of page area, <45%)
  page.drawRectangle({ x: 35, y: 80, width: 240, height: 680, borderColor: rgb(0.2, 0.25, 0.35), borderWidth: 1.2 });

  for (let i = 0; i < 6; i++) {
    const qY = 720 - i * 102;
    page.drawText(`${i + 1}) Hangi dinamometrede yay daha kalindir?`, { x: 48, y: qY, size: 10, font, color: rgb(0, 0, 0) });
    // Answer box / dashed oval between questions
    page.drawRectangle({ x: 52, y: qY - 34, width: 205, height: 22, borderColor: rgb(0.5, 0.4, 0.6), borderWidth: 0.8 });
  }

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  const outerFrames = an.seg.blocks.filter((b) => b._outerFrame);
  assert.equal(outerFrames.length, 1, 'sütun dış çerçevesi _outerFrame olarak ayrılmalı');
  assert.equal(outerFrames[0].behind, true);

  const qBlocks = an.seg.blocks.filter((b) => !b._outerFrame && !b.behind && b.parts.some((p) => p.kind === 'text'));
  assert.equal(qBlocks.length, 6, '6 numaralı soru birbirinden ayrı 6 bağımsız blok olmalı');
});

test('Faz 1 (Görsel 1): half-page question box strips frame and separates grid figure, body, bold stem, and options', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // Question box: 520 x 360 (~37% of page area)
  page.drawRectangle({ x: 35, y: 420, width: 520, height: 360, borderColor: rgb(0.15, 0.2, 0.3), borderWidth: 1 });

  // Simple grid figure inside top of box
  for (let gx = 200; gx <= 340; gx += 20) page.drawLine({ start: { x: gx, y: 630 }, end: { x: gx, y: 750 }, thickness: 0.6, color: rgb(0.5, 0.5, 0.5) });
  for (let gy = 630; gy <= 750; gy += 20) page.drawLine({ start: { x: 200, y: gy }, end: { x: 340, y: gy }, thickness: 0.6, color: rgb(0.5, 0.5, 0.5) });

  // Normal explanation paragraph
  page.drawText('Yukaridaki kareli zeminde KLMN karesi verilmistir. Bir hareketli', { x: 55, y: 585, size: 10.5, font: reg, color: rgb(0, 0, 0) });
  page.drawText('A noktasindan dogrusal bir yol boyunca ilerleyerek B noktasina', { x: 55, y: 569, size: 10.5, font: reg, color: rgb(0, 0, 0) });
  page.drawText('ulastiginda AKB ucgenini olusturmustur.', { x: 55, y: 553, size: 10.5, font: reg, color: rgb(0, 0, 0) });

  // Full-bold question stem
  page.drawText('Buna gore, hareketlinin aldigi toplam yol en az kac birimdir?', { x: 55, y: 528, size: 10.5, font: bold, color: rgb(0, 0, 0) });

  // Options row
  page.drawText('A) 15', { x: 55, y: 492, size: 10.5, font: reg, color: rgb(0, 0, 0) });
  page.drawText('B) 18', { x: 185, y: 492, size: 10.5, font: reg, color: rgb(0, 0, 0) });
  page.drawText('C) 20', { x: 315, y: 492, size: 10.5, font: reg, color: rgb(0, 0, 0) });
  page.drawText('D) 25', { x: 445, y: 492, size: 10.5, font: reg, color: rgb(0, 0, 0) });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  assert.equal(an.seg.blocks.filter((b) => b._outerFrame).length, 1, 'soru dış çerçevesi soyulmalı');
  const textBlocks = an.seg.blocks.filter((b) => !b._outerFrame && !b.behind && b.parts.some((p) => p.kind === 'text')).sort((a, b) => a.y - b.y);
  assert.ok(textBlocks.length >= 3, `açıklama, kalın soru kökü ve şıklar ayrı bloklar olmalı (got ${textBlocks.length})`);
  assert.ok(textBlocks.every((b) => b.parts.every((p) => p.kind === 'text')), 'metin blokları üstteki kareli şekille birleşmemeli');
});

test('Faz 1: single inline bold word inside paragraph stays merged in one block', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  page.drawText('Birinci satir normal metin ile baslar ve devam eder.', { x: 50, y: 740, size: 11, font: reg });
  const s1 = 'Ikinci satirda sadece ', s2 = 'en az', s3 = ' kelimesi kalin yazilmistir.';
  const w1 = reg.widthOfTextAtSize(s1, 11), w2 = bold.widthOfTextAtSize(s2, 11);
  page.drawText(s1, { x: 50, y: 724, size: 11, font: reg });
  page.drawText(s2, { x: 50 + w1, y: 724, size: 11, font: bold });
  page.drawText(s3, { x: 50 + w1 + w2, y: 724, size: 11, font: reg });
  page.drawText('Ucuncu satirda normal cumle akisi tamamlanir.', { x: 50, y: 708, size: 11, font: reg });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const textBlocks = an.seg.blocks.filter((b) => b.kind === 'text');
  assert.equal(textBlocks.length, 1, 'paragraf içi tek kelimelik kalın vurgu bloğu bölmemeli');
});

test('Faz 1: italic vs normal lines stay separate in both Normal mode and Story Mode', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const ital = await doc.embedFont(StandardFonts.HelveticaOblique);

  page.drawText('Bu satir tamamen italik bir aciklama cumlesidir.', { x: 50, y: 740, size: 11, font: ital });
  page.drawText('Altindaki satir ise normal duz yazi ile yazilmistir.', { x: 50, y: 724, size: 11, font: reg });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const textBlocks = an.seg.blocks.filter((b) => b.kind === 'text');
  assert.equal(textBlocks.length, 2, 'Normal modda italik ve düz satır ayrı blok olmalı');

  const storyGroups = extractStoryTextGroups(an);
  assert.equal(storyGroups.length, 2, 'Story modda italik ve düz satır ayrı blok olmalı');
});

test('Faz 1: uninterrupted body text caps at <= 14 lines per block', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const reg = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < 20; i++) {
    page.drawText(`Satir ${i + 1}: kesintisiz govde metni duzenli olarak devam ediyor.`, { x: 50, y: 780 - i * 15, size: 10.5, font: reg });
  }

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const textBlocks = an.seg.blocks.filter((b) => b.kind === 'text');
  assert.ok(textBlocks.length >= 2, `20 satır tek blok olmamalı, <=14 satırlık bloklara bölünmeli (got ${textBlocks.length})`);
});

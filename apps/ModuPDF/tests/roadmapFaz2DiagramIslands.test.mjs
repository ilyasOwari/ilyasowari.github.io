import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PDFDocument, StandardFonts, rgb,
  pushGraphicsState, popGraphicsState, moveTo, lineTo, appendBezierCurve, stroke, setStrokingRgbColor, setLineWidth,
} from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { decomposeBlocks } from '../src/core/areaObjects.js';
import { buildSourceForms } from '../src/engines/export/partBuilder.js';
import { ungroupBlock } from '../src/model/blockOps.js';

test('Faz 2 (Görsel 1): coordinate grid + diagonal AB + N/M/A/K/B/L/1 birim labels lock into one _diagram block, separate from badge & prose', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // Outer question box (stripped as _outerFrame by Faz 1)
  page.drawRectangle({ x: 35, y: 420, width: 520, height: 370, borderColor: rgb(0.2, 0.2, 0.3), borderWidth: 1 });

  // Top-left question badge "1"
  page.drawRectangle({ x: 42, y: 760, width: 18, height: 18, color: rgb(0.9, 0.25, 0.15) });
  page.drawText('1', { x: 48, y: 765, size: 11, font: bold, color: rgb(1, 1, 1) });

  // Coordinate grid (6x6 -> 7 lines each) + diagonal AB
  for (let gx = 200; gx <= 320; gx += 20) page.drawLine({ start: { x: gx, y: 620 }, end: { x: gx, y: 740 }, thickness: 0.6, color: rgb(0.55, 0.6, 0.6) });
  for (let gy = 620; gy <= 740; gy += 20) page.drawLine({ start: { x: 200, y: gy }, end: { x: 320, y: gy }, thickness: 0.6, color: rgb(0.55, 0.6, 0.6) });
  page.drawLine({ start: { x: 200, y: 660 }, end: { x: 240, y: 620 }, thickness: 1.4, color: rgb(0.1, 0.6, 0.85) });

  // Labels around the grid
  page.drawText('N', { x: 192, y: 744, size: 9.5, font: reg });
  page.drawText('M', { x: 324, y: 744, size: 9.5, font: reg });
  page.drawText('1 birim', { x: 294, y: 750, size: 8.5, font: reg });
  page.drawText('A', { x: 189, y: 658, size: 9.5, font: reg });
  page.drawText('K', { x: 196, y: 608, size: 9.5, font: reg });
  page.drawText('B', { x: 237, y: 608, size: 9.5, font: reg });
  page.drawText('L', { x: 320, y: 608, size: 9.5, font: reg });

  // Prose question below
  page.drawText('Yukaridaki kareli zeminde KLMN karesi verilmistir.', { x: 55, y: 565, size: 10.5, font: reg });
  page.drawText('Bir hareketli A noktasindan B noktasina ilerlemektedir.', { x: 55, y: 549, size: 10.5, font: reg });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  const diagrams = an.seg.blocks.filter((b) => b._diagram);
  assert.equal(diagrams.length, 1, 'kareli zemin + köşegen + etiketler tek _diagram bloğu olmalı');
  assert.equal(diagrams[0].parts[0].editable, false);
  assert.ok(diagrams[0].parts[0].keep.length >= 10, 'ızgara çizgileri keep içinde olmalı');
  assert.ok(diagrams[0].parts[0].keepG.length >= 6, 'N, M, A, K, B, L, 1 birim glyphleri keepG içinde korunmalı');

  const proseBlocks = an.seg.blocks.filter((b) => !b._outerFrame && !b._diagram && b.parts.some((p) => p.kind === 'text' && p.editable));
  assert.ok(proseBlocks.some((b) => b.bw > 180), 'soru metni ayrı düzenlenebilir blok olarak kalmalı');
});

test('Faz 2 (Görsel 2): curved vector apparatus + (K) label locks as _diagram while adjacent 3x2 data table stays editable', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const reg = await doc.embedFont(StandardFonts.Helvetica);

  // Left: curved hand/dynamometer vector drawing (3 Bezier curves) + "(K)" label
  page.pushOperators(
    pushGraphicsState(),
    setStrokingRgbColor(0.2, 0.2, 0.2),
    setLineWidth(1.2),
    moveTo(70, 740),
    appendBezierCurve(80, 755, 100, 755, 110, 740),
    appendBezierCurve(115, 725, 115, 700, 100, 690),
    appendBezierCurve(85, 680, 75, 700, 70, 725),
    stroke(),
    popGraphicsState(),
  );
  page.drawText('(K)', { x: 85, y: 676, size: 9, font: reg });

  // Right: clean 3x2 data table
  for (const y of [750, 726, 702]) page.drawLine({ start: { x: 180, y }, end: { x: 420, y }, thickness: 0.8, color: rgb(0.2, 0.2, 0.2) });
  for (const x of [180, 300, 420]) page.drawLine({ start: { x, y: 702 }, end: { x, y: 750 }, thickness: 0.8, color: rgb(0.2, 0.2, 0.2) });
  page.drawText('En fazla', { x: 192, y: 734, size: 9.5, font: reg });
  page.drawText('Bolme sayisi', { x: 312, y: 734, size: 9.5, font: reg });
  page.drawText('80 N', { x: 192, y: 710, size: 9.5, font: reg });
  page.drawText('10', { x: 312, y: 710, size: 9.5, font: reg });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  const diagrams = an.seg.blocks.filter((b) => b._diagram);
  assert.equal(diagrams.length, 1, 'eğrili düzenek + (K) tek _diagram bloğu olmalı');
  assert.ok(diagrams[0].x + diagrams[0].bw < 165, 'sağdaki veri tablosuna taşmamalı');

  const tableBlocks = an.seg.blocks.filter((b) => !b._diagram && b.x >= 170 && b.parts.some((p) => p.editable));
  assert.ok(tableBlocks.length >= 1, '3x2 veri tablosu düzenlenebilir blok olarak korunmalı');
});

test('Faz 2: standalone fraction and superscript equations lock as _diagram and separate surrounding prose', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const reg = await doc.embedFont(StandardFonts.Helvetica);

  // Top prose
  page.drawText('Asagidaki denklemi cozerek x degerini bulunuz.', { x: 60, y: 740, size: 11, font: reg });

  // Fraction: (2x + 1) / (x - 3) = 5
  page.drawText('2x + 1', { x: 120, y: 696, size: 10.5, font: reg });
  page.drawLine({ start: { x: 116, y: 691 }, end: { x: 158, y: 691 }, thickness: 0.9, color: rgb(0, 0, 0) });
  page.drawText('x - 3', { x: 123, y: 678, size: 10.5, font: reg });
  page.drawText('= 5', { x: 164, y: 688, size: 10.5, font: reg });

  // Superscript equation: a^2 + b^2 = c^2
  page.drawText('a', { x: 120, y: 635, size: 11, font: reg });
  page.drawText('2', { x: 127, y: 641, size: 7.5, font: reg });
  page.drawText('+ b', { x: 135, y: 635, size: 11, font: reg });
  page.drawText('2', { x: 153, y: 641, size: 7.5, font: reg });
  page.drawText('= c', { x: 161, y: 635, size: 11, font: reg });
  page.drawText('2', { x: 179, y: 641, size: 7.5, font: reg });

  // Bottom prose
  page.drawText('Buldugunuz sonucu asagidaki kutuya yaziniz.', { x: 60, y: 585, size: 11, font: reg });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  const diagrams = an.seg.blocks.filter((b) => b._diagram).sort((a, b) => a.y - b.y);
  assert.equal(diagrams.length, 2, 'kesirli denklem ve üslü denklem ayrı _diagram blokları olmalı');
  assert.ok(diagrams[0].parts[0].keep.length >= 1 && diagrams[0].parts[0].keepG.length >= 6);
  assert.ok(diagrams[1].parts[0].keepG.length >= 6);

  const proseBlocks = an.seg.blocks.filter((b) => !b._diagram && b.parts.some((p) => p.kind === 'text' && p.editable));
  assert.equal(proseBlocks.length, 2, 'üst ve alt düz cümleler formül üzerinden atlayıp birleşmemeli');
});

test('Faz 2: _diagram block survives decomposeBlocks, buildSourceForms, and unlocks cleanly via ungroupBlock', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const reg = await doc.embedFont(StandardFonts.Helvetica);

  page.drawText('1', { x: 100, y: 205, size: 10, font: reg });
  page.drawLine({ start: { x: 96, y: 200 }, end: { x: 116, y: 200 }, thickness: 0.9, color: rgb(0, 0, 0) });
  page.drawText('2', { x: 100, y: 187, size: 10, font: reg });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const diag = an.seg.blocks.find((b) => b._diagram);
  assert.ok(diag, 'expected fraction diagram block');

  const pgModel = { id: 'pg1', srcIndex: 0, w: 400, h: 300, blocks: [structuredClone(diag)], deleted: [], erase: [] };
  const fakeSession = { ensurePage: () => {}, analysis: () => an };
  const dec = decomposeBlocks(fakeSession, pgModel, [diag.id]);
  assert.equal(dec.objects.length, 1, 'Düzenle içinde şema/formül dağılmamalı, tek deco nesnesi olmalı');
  assert.equal(dec.objects[0].diagram, true);

  const sf = buildSourceForms(loaded, an, diag.parts[0]);
  assert.ok(sf.gfx && sf.text, 'PDF export her iki katmanı (gfx + text) üretmeli');

  const unlocked = ungroupBlock(pgModel, pgModel.blocks[0].id);
  assert.deepEqual(unlocked, [diag.id]);
  assert.equal(pgModel.blocks[0]._diagram, undefined);
  assert.equal(pgModel.blocks[0].parts[0].editable, true);
});

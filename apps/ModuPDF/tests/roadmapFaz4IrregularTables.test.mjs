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
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { extractGridTable } from '../src/engines/text/textModelTables.js';
import { syncIrregularImageTable } from '../src/engines/text/irregularTable.js';
import { decomposeBlocks, applyObjects } from '../src/core/areaObjects.js';
import { applyTextEdit, openAllModels } from '../src/engines/text/editSession.js';
import { buildOutput } from '../src/engines/export/exporter.js';
import { snapshotPage } from '../src/core/history.js';
import { ImageStore } from '../src/core/imageStore.js';
import { setupTableStruct } from '../src/ui/modals/ae/aeTableStruct.js';

// Valid 4x4 opaque blue PNG for raster-card tests
const TINY_PNG_BYTES = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADElEQVR4nGNgYGBgAAAABAABJzQnCgAAAABJRU5ErkJggg==',
), (c) => c.charCodeAt(0));

test('Faz 4 (a): illustrated card (dynamometer + raster image in ruled card) does NOT absorb picture into table; picture stays separate block', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Card 1: outer framed card with curved Bezier dynamometer + (K) touching ruled measurement grid
  page.drawRectangle({ x: 40, y: 540, width: 420, height: 210, borderColor: rgb(0.2, 0.2, 0.25), borderWidth: 1 });
  page.pushOperators(
    pushGraphicsState(),
    setStrokingRgbColor(0.15, 0.2, 0.3),
    setLineWidth(1.3),
    moveTo(75, 690),
    appendBezierCurve(85, 710, 115, 710, 125, 690),
    appendBezierCurve(130, 660, 130, 610, 115, 595),
    appendBezierCurve(95, 580, 80, 600, 75, 650),
    stroke(),
    popGraphicsState(),
  );
  page.drawText('(K)', { x: 92, y: 565, size: 9, font });
  for (const y of [720, 675, 630, 585]) page.drawLine({ start: { x: 165, y }, end: { x: 440, y }, thickness: 0.8, color: rgb(0.25, 0.25, 0.3) });
  for (const x of [165, 300, 440]) page.drawLine({ start: { x, y: 585 }, end: { x, y: 720 }, thickness: 0.8, color: rgb(0.25, 0.25, 0.3) });
  page.drawText('Olcum', { x: 185, y: 694, size: 10, font });
  page.drawText('Deger', { x: 320, y: 694, size: 10, font });
  page.drawText('En fazla', { x: 185, y: 649, size: 10, font });
  page.drawText('80 N', { x: 320, y: 649, size: 10, font });
  page.drawText('Bolme', { x: 185, y: 604, size: 10, font });
  page.drawText('10', { x: 320, y: 604, size: 10, font });

  // Card 2: raster image embedded inside ruled card grid + text cells
  const pngImg = await doc.embedPng(TINY_PNG_BYTES);
  for (const y of [450, 405, 360, 315]) page.drawLine({ start: { x: 50, y }, end: { x: 470, y }, thickness: 0.8, color: rgb(0.2, 0.2, 0.2) });
  for (const x of [50, 190, 330, 470]) page.drawLine({ start: { x, y: 315 }, end: { x, y: 450 }, thickness: 0.8, color: rgb(0.2, 0.2, 0.2) });
  page.drawImage(pngImg, { x: 66, y: 340, width: 96, height: 84 });
  page.drawText('Ad', { x: 210, y: 422, size: 10, font });
  page.drawText('Puan', { x: 350, y: 422, size: 10, font });
  page.drawText('Deney A', { x: 210, y: 377, size: 10, font });
  page.drawText('45', { x: 350, y: 377, size: 10, font });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  // Verify extractGridTable rejects the region containing the raster image
  const card2Tbl = extractGridTable(an, { src: { x: 45, y: 388, w: 430, h: 145 } }, an.seg.textAtoms);
  assert.equal(card2Tbl.cells.length, 0, 'card grid containing raster image must not become one unified table');

  // Verify dynamometer stays a separate non-editable _diagram block while Card 1 text remains editable
  const diagrams = an.seg.blocks.filter((b) => b._diagram);
  assert.ok(diagrams.length >= 1, 'dynamometer vector drawing must stay its own _diagram block');
  assert.ok(diagrams.some((d) => d.x < 160 && d.y < 320), 'dynamometer block stays on the left side');

  const card1TextBlocks = an.seg.blocks.filter((b) => !b._diagram && b.y < 340 && b.parts.some((p) => p.editable));
  assert.ok(card1TextBlocks.length >= 1, 'table text in Card 1 remains editable separate from dynamometer');

  // Verify Card 2 raster picture is a separate selectable image block (not swallowed as table)
  const card2ImgBlock = an.seg.blocks.find((b) => !b._imageTable && b.y >= 380 && b.y <= 540
    && (b.kind === 'image' || b.parts.some((p) => p.kind === 'image' && p.editable === false)));
  assert.ok(card2ImgBlock, 'raster picture in Card 2 stays a separate selectable block');
});

test('Faz 4 (b): irregular table becomes _imageTable with cell coords preserved & row/col add/remove disabled', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // 3 cols x 4 rows irregular grid:
  // Row 0 [700..735]: colSpan=3 spanning header
  // Col 0 Row 1..2 [630..700]: rowSpan=2 merged cell
  // Row 3 [595..630]: >25% empty cells overall + overflowing long text in Row 2 Col 2
  const xs = [60, 180, 340, 500];
  const topY = 735;
  const rowYs = [735, 700, 665, 630, 595];
  for (let i = 0; i < rowYs.length; i++) {
    const y = rowYs[i];
    const xStart = i === 2 ? 180 : 60; // missing left border between row 1 & 2 -> rowSpan=2
    page.drawLine({ start: { x: xStart, y }, end: { x: 500, y }, thickness: 0.9, color: rgb(0.15, 0.2, 0.3) });
  }
  page.drawLine({ start: { x: 60, y: 595 }, end: { x: 60, y: topY }, thickness: 0.9, color: rgb(0.15, 0.2, 0.3) });
  page.drawLine({ start: { x: 180, y: 595 }, end: { x: 180, y: 700 }, thickness: 0.9, color: rgb(0.15, 0.2, 0.3) });
  page.drawLine({ start: { x: 340, y: 595 }, end: { x: 340, y: 700 }, thickness: 0.9, color: rgb(0.15, 0.2, 0.3) });
  page.drawLine({ start: { x: 500, y: 595 }, end: { x: 500, y: topY }, thickness: 0.9, color: rgb(0.15, 0.2, 0.3) });

  page.drawText('DONEM PLANI BASLIK', { x: 210, y: 713, size: 11, font });
  page.drawText('I. Donem', { x: 85, y: 660, size: 10, font });
  page.drawText('Fen', { x: 205, y: 678, size: 10, font });
  page.drawText('Matematik', { x: 360, y: 678, size: 10, font });
  page.drawText('Uzun hucre metni sinirdan tasarsa sigdirilir ve gizlenmez', { x: 344, y: 644, size: 10, font });
  // Leave Row 2 Col 1, Row 3 Col 0, Row 3 Col 1 empty (>25% empty)
  page.drawText('Sonuc', { x: 360, y: 608, size: 10, font });

  const { doc: loaded } = await loadPdfLib(await doc.save({ useObjectStreams: false }));
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  const tblBlock = an.seg.blocks.find((b) => b._imageTable);
  assert.ok(tblBlock, 'irregular grid must become an _imageTable block');
  const bgPart = tblBlock.parts.find((p) => p.imageTableBg);
  assert.ok(bgPart && bgPart.editable === false, 'backdrop lines/fills stay in locked imageTableBg part');
  assert.equal(bgPart.keepG.length, 0, 'imageTableBg strips all glyphs so no duplicate text appears');
  assert.ok(bgPart.removedG.length > 0, 'original glyph indices recorded in removedG');

  const cellParts = tblBlock.parts.filter((p) => p.imageTableCell);
  assert.ok(cellParts.length >= 6, 'all non-empty cells stay editable cell overlays');
  for (const cp of cellParts) {
    assert.equal(cp.editable, true);
    const sb = cp.cell && cp.cell.slotBox;
    assert.ok(sb, 'cell overlay keeps its exact slotBox');
    assert.ok(cp.dw * (cp.sc || 1) <= (sb.x1 - sb.x0) + 1.5, 'overflowing cell text is fitted within slotBox width');
  }

  // Verify row/col structural add/remove are blocked when T.isIrregularTable is true
  let committed = false;
  const mockT = {
    isIrregularTable: true,
    colCount: 3,
    cellRows: [{}, {}, {}],
    colSecs: [],
    colSlots: [{ slotWUi: 120 }, { slotWUi: 160 }, { slotWUi: 160 }],
    rowSlots: [{ slotHUi: 35 }, { slotHUi: 35 }, { slotHUi: 35 }],
    colOffsets: [0, 0, 0],
    rowMinH: [null, null, null],
    sections: [],
    allEds: [],
    nonBadgeEds: [],
    innerTableDecos: [],
    objs: [],
    touchedTextObjs: new Set(),
    commitSnap: () => { committed = true; },
    syncColUi: () => {},
    syncColTable: () => {},
    flushTextSync: () => {},
    syncCellWidths: () => {},
    reindexRowAndColMeta: () => {},
    place: () => {},
    partOf: (o) => o,
    stripModelStyle: () => {},
    cloneParas: (p) => p,
    wireCellKeyboardNav: () => {},
    wireObjEl: () => {},
  };
  setupTableStruct(mockT, { tableSc: 1, baseScaleOf: () => 1, markStructureEdited: () => {} });
  mockT.insertColumnAt(0);
  mockT.insertRowAt(0);
  mockT.deleteColumn(1);
  mockT.deleteRow(1);
  mockT.swapColumns(0, 1);
  mockT.swapRows(0, 1);
  assert.equal(committed, false, 'irregular tables disable row/col add, delete, and swap');
});


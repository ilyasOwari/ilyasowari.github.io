// Parked Word (docx) tests split out of tests/roadmapFaz4IrregularTables.test.mjs; move back to tests/ to re-enable.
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
import { buildDocx } from '../src/engines/export/docxExport.js';
import { unzipDocx } from '../src/engines/import/docxZip.js';
import { snapshotPage } from '../src/core/history.js';
import { ImageStore } from '../src/core/imageStore.js';
import { setupTableStruct } from '../src/ui/modals/ae/aeTableStruct.js';

// Valid 4x4 opaque blue PNG for raster-card tests
const TINY_PNG_BYTES = Uint8Array.from(atob(
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADElEQVR4nGNgYGBgAAAABAABJzQnCgAAAABJRU5ErkJggg==',
), (c) => c.charCodeAt(0));

test('Faz 4 (c & d): table dimensions & adjacent picture survive Uygula, and PDF + DOCX export of _imageTable succeed', async () => {
  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Picture on the left (outside/beside the irregular table)
  const pngImg = await doc.embedPng(TINY_PNG_BYTES);
  page.drawImage(pngImg, { x: 40, y: 630, width: 70, height: 70 });

  // Irregular 3x3 table on the right [140..520]
  const ys = [720, 685, 650, 615];
  for (let i = 0; i < ys.length; i++) {
    page.drawLine({ start: { x: i === 2 ? 260 : 140, y: ys[i] }, end: { x: 520, y: ys[i] }, thickness: 0.9, color: rgb(0.2, 0.2, 0.25) });
  }
  page.drawLine({ start: { x: 140, y: 615 }, end: { x: 140, y: 720 }, thickness: 0.9, color: rgb(0.2, 0.2, 0.25) });
  page.drawLine({ start: { x: 260, y: 615 }, end: { x: 260, y: 685 }, thickness: 0.9, color: rgb(0.2, 0.2, 0.25) });
  page.drawLine({ start: { x: 390, y: 615 }, end: { x: 390, y: 685 }, thickness: 0.9, color: rgb(0.2, 0.2, 0.25) });
  page.drawLine({ start: { x: 520, y: 615 }, end: { x: 520, y: 720 }, thickness: 0.9, color: rgb(0.2, 0.2, 0.25) });

  page.drawText('TABLO BASLIGI', { x: 280, y: 698, size: 11, font });
  page.drawText('Sol Sutun', { x: 165, y: 648, size: 10, font });
  page.drawText('Veri 1', { x: 285, y: 663, size: 10, font });
  page.drawText('Veri 2', { x: 415, y: 663, size: 10, font });
  page.drawText('Alt Veri', { x: 415, y: 628, size: 10, font });

  const bytes = await doc.save({ useObjectStreams: false });
  const { doc: loaded } = await loadPdfLib(bytes);
  const fontCache = new FontCache(loaded.context);
  const avail = new FontAvailability(loaded.context);
  const an = analyzePage(loaded, 0, fontCache);
  avail.noteUsed(an.interp.glyphs);

  const tblBlock = an.seg.blocks.find((b) => b._imageTable);
  const picBlock = an.seg.blocks.find((b) => !b._imageTable && b.x < 130);
  assert.ok(tblBlock, 'irregular table identified as _imageTable');
  assert.ok(picBlock, 'adjacent picture exists as separate block');
  const origW = tblBlock.bw, origH = tblBlock.bh;

  const pgModel = {
    id: 'pg0',
    srcIndex: 0,
    w: 595,
    h: 842,
    blocks: structuredClone(an.seg.blocks),
    deleted: [],
    erase: [],
    whiteBg: false,
    version: 1,
  };
  pgModel.initial = snapshotPage(pgModel);

  const session = {
    name: 'faz4-irregular',
    srcBytes: bytes,
    workDoc: loaded,
    fontCache,
    avail,
    images: new ImageStore(),
    pages: [pgModel],
    ensurePage: (p) => p,
    analysis: () => an,
    fontById: (id) => fontCache.byRef.get(id) || null,
  };

  // Decompose table + picture together (simulating multi-select / card Düzenle -> edit cell -> Uygula)
  const dec = decomposeBlocks(session, pgModel, [tblBlock.id, picBlock.id]);
  const mainGrid = dec.objects.find((o) => o.imageTableBg);
  assert.ok(mainGrid, 'decomposeBlocks preserves imageTableBg object');

  // Simulate Düzenle syncIrregularImageTable + editing one cell text ("Veri 1" -> "Guncel Deger Uzun")
  const cellObjs = dec.objects.filter((o) => o.type === 'text' && o.cell);
  const colSecs = cellObjs.map((o) => {
    const part = tblBlock.parts.find((p) => p.cell && p.cell.row === o.cell.row && p.cell.col === o.cell.col) || o;
    const m = openAllModels(an, part)[0];
    return { o, model: m, ed: { applyWall: () => {} }, maxGrowX: 0, maxGrowY: Infinity };
  });
  for (const o of dec.objects) {
    o._base = { src: { ...o.src }, full: { ...o.full }, dw: o.dw, dh: o.dh, w: o.w, h: o.h, x: o.x, y: o.y };
  }
  const targetSec = colSecs.find((s) => /Veri 1/.test(s.model.text));
  assert.ok(targetSec, 'found Veri 1 cell model');
  const origPart = tblBlock.parts.find((p) => p.cell && p.cell.row === targetSec.o.cell.row && p.cell.col === targetSec.o.cell.col);
  const edited = await applyTextEdit({
    an,
    part: origPart,
    model: targetSec.model,
    paras: [{ text: 'Guncel Deger Uzun Metin' }],
    avail,
    canGrow: () => false,
    canGrowX: () => false,
    canGrowLeft: () => false,
  });
  targetSec.o.edit = edited.edit;
  targetSec.o.dw = origPart.src.w + (edited.edit.deltaX || 0);
  targetSec.o.dh = origPart.src.h + (edited.edit.delta || 0);

  syncIrregularImageTable({
    colSecs,
    mainGrid,
    objs: dec.objects,
    tableSc: 1,
    place: () => {},
    scaleOf: (o) => o.w / (o.dw || 1),
  });
  assert.ok(Math.abs(mainGrid.w - origW) < 1, 'syncIrregularImageTable must not shrink table width');
  assert.ok(Math.abs(mainGrid.h - origH) < 1, 'syncIrregularImageTable must not shrink table height');

  const res = applyObjects(pgModel, dec, dec.objects);
  assert.ok(res.id, 'applyObjects succeeded');
  const appliedTbl = pgModel.blocks.find((b) => b.id === res.id);
  const survivedPic = pgModel.blocks.find((b) => b.id !== res.id && b.x < 130);
  assert.ok(appliedTbl && appliedTbl._imageTable, 'applied block retains _imageTable');
  assert.ok(Math.abs(appliedTbl.bw * (appliedTbl.s || 1) - origW) < 1.5, 'table width survives Uygula without shrinking');
  assert.ok(Math.abs(appliedTbl.bh * (appliedTbl.s || 1) - origH) < 1.5, 'table height survives Uygula without shrinking');
  assert.ok(survivedPic, 'picture survives Uygula as a separate selectable block (no ghost)');

  // Step 5: PDF Export
  const pdfOut = await buildOutput(session);
  assert.ok(pdfOut instanceof Uint8Array && pdfOut.length > 200);
  assert.equal(new TextDecoder('latin1').decode(pdfOut.slice(0, 5)), '%PDF-');
  const { doc: outDoc } = await loadPdfLib(pdfOut);
  const outAn = analyzePage(outDoc, 0, new FontCache(outDoc.context));
  const outText = outAn.interp.glyphs.map((g) => g.uni || '').join('');
  assert.ok(outText.includes('Guncel Deger'), 'PDF export contains edited irregular cell text');
  assert.ok(!outText.includes('Veri 1'), 'PDF export removes old Veri 1 glyph cleanly (no double text)');

  // Step 5: DOCX Export
  const docxBytes = await buildDocx(session);
  assert.ok(docxBytes instanceof Uint8Array && docxBytes.length > 500);
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  const zip = await unzipDocx(docxBytes);
  const docXml = zip.readText('word/document.xml');
  assert.ok([...zip.files.keys()].some((k) => k.startsWith('word/media/image')), 'DOCX includes embedded table/picture media files');
  assert.ok(docXml.includes('<a:blip'), 'DOCX contains embedded table backdrop / picture image');
  assert.ok(docXml.includes('<w:t') && docXml.includes('Guncel Deger'), 'DOCX contains cell text overlays with edited text');
});

// Parked Word (docx) tests split out of tests/checkBox.test.mjs; move back to tests/ to re-enable.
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
import { readZipBytes } from '../src/engines/export/zipStore.js';
import { buildDocx } from '../src/engines/export/docxExport.js';
import { History, snapshotPage } from '../src/core/history.js';
import {
  cleanLeadingForCheckBox,
  cleanTrailingForCheckBox,
  stripLeadingListPrefix,
  applySmartOrderText,
  checkBoxGeom,
  cbDocxSymbol,
} from '../src/engines/text/checkBoxOps.js';

test('exportDocx: p.cb taşıyan paragraflar Word çıktısında eşleşen kutu/daire sembolünü taşır', async () => {
  await loadStd14().catch(() => null);
  const docPdf = await PDFDocument.create();
  const pagePdf = docPdf.addPage([595, 842]);
  const font = await docPdf.embedFont(StandardFonts.Helvetica);
  pagePdf.drawText('Birinci madde metni.', { x: 60, y: 740, size: 11, font, color: rgb(0, 0, 0) });
  pagePdf.drawText('Ikinci madde metni.', { x: 60, y: 720, size: 11, font, color: rgb(0, 0, 0) });
  pagePdf.drawText('Ucuncu madde metni.', { x: 60, y: 700, size: 11, font, color: rgb(0, 0, 0) });

  const srcBytes = await docPdf.save();
  const { doc } = await loadPdfLib(srcBytes);
  const fc = new FontCache(doc.context);
  const avail = new FontAvailability(doc.context);
  const an = analyzePage(doc, 0, fc);
  const part = an.seg.blocks[0].parts[0];
  const [model] = openAllModels(an, part);
  const paras = [
    { ...model.paras[0], cb: { pos: 'left', shape: 'square', bc: '#334155', fc: '#ffffff', bw: 1.1 } },
    { ...model.paras[1], cb: { pos: 'right', shape: 'rect', bc: '#d62828', fc: '#ffffff', bw: 1.1 } },
    { ...model.paras[2], cb: { pos: 'right', shape: 'circle', bc: '#2563eb', fc: '#ffffff', bw: 1.1 } },
  ];
  const { edit } = await applyTextEdit({ an, part, model, paras, avail, canGrow: () => true, canGrowX: () => true, canGrowLeft: () => false });
  part.edit = edit;

  const page = { id: 'pg0', srcIndex: 0, w: an.geo.width, h: an.geo.height, blocks: an.seg.blocks, deleted: [], erase: [], whiteBg: false, version: 0 };
  page.initial = snapshotPage(page);
  const session = {
    name: 'CheckBoxWordTest',
    srcBytes,
    pages: [page],
    history: new History(),
    selection: { pageId: null, ids: new Set() },
    dirty: false,
    avail,
    ensurePage: (p) => p,
    analysis: () => an,
    pageById: () => page,
  };
  const docxBytes = await buildDocx(session);
  const files = readZipBytes(docxBytes);
  const docXml = new TextDecoder().decode(files.get('word/document.xml'));
  assert.ok(docXml.includes(cbDocxSymbol('square')), 'Word çıktısında Kare sembolü (☐) olmalı');
  assert.ok(docXml.includes(cbDocxSymbol('rect')), 'Word çıktısında Dikdörtgen sembolü (▭) olmalı');
  assert.ok(docXml.includes(cbDocxSymbol('circle')), 'Word çıktısında Daire sembolü (○) olmalı');
});


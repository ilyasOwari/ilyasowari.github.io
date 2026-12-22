// Parked Word (docx) tests split out of tests/fixes4.test.mjs; move back to tests/ to re-enable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { alignBlocksOnPage } from '../src/model/alignOps.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { lineLook } from '../src/engines/ocr/ocrRegion.js';
import { detectPageStructure } from '../src/engines/ocr/pageStructure.js';
import { prepareDocumentForWord } from '../src/engines/text/wordPrepare.js';
import { fitPageItemsToBudget, renderFlowItems } from '../src/engines/export/docxXml.js';
import { buildDocx } from '../src/engines/export/docxExport.js';

const mkBlk = (id, x, y, bw, bh, free = false) => ({ id, x, y, bw, bh, s: 1, free, parts: [] });
const mkPage = (blocks, w = 595, h = 842) => ({ id: 'pg1', srcIndex: null, w, h, blocks, deleted: [], erase: [] });

test('prepareDocumentForWord reports progress, vectorizes raw grid tables, and fits Word page budget', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);

  // Dark badge header + raw vector table grid
  page.drawRectangle({ x: 40, y: 760, width: 120, height: 22, color: rgb(0.12, 0.14, 0.16) });
  page.drawText('EK: 2', { x: 80, y: 766, size: 11, font, color: rgb(1, 1, 1) });

  // 2x2 table grid
  for (const y of [700, 670, 640]) page.drawLine({ start: { x: 40, y }, end: { x: 540, y }, thickness: 1, color: rgb(0.3, 0.3, 0.3) });
  for (const x of [40, 290, 540]) page.drawLine({ start: { x, y: 640 }, end: { x, y: 700 }, thickness: 1, color: rgb(0.3, 0.3, 0.3) });
  page.drawText('Sol', { x: 52, y: 680, size: 11, font });
  page.drawText('Sag', { x: 302, y: 680, size: 11, font });
  page.drawText('Veri 1', { x: 52, y: 650, size: 11, font });
  page.drawText('Veri 2', { x: 302, y: 650, size: 11, font });

  const bytes = await doc.save({ useObjectStreams: false });
  const { doc: loaded } = await loadPdfLib(bytes);
  const fc = new FontCache(loaded.context);
  const an = analyzePage(loaded, 0, fc);

  const pg = {
    id: 'pg0', srcIndex: 0, w: 595, h: 842,
    blocks: an.seg.blocks.map((b, i) => ({
      id: `b${i}`, kind: b.kind, x: b.x, y: b.y, bw: b.bw, bh: b.bh, s: 1,
      parts: [{ id: `p${i}`, kind: 'raw', src: { x: b.x, y: b.y, w: b.bw, h: b.bh }, dx: 0, dy: 0, dw: b.bw, dh: b.bh, sc: 1 }],
    })),
    deleted: [], erase: [],
  };
  const listeners = new Map();
  const session = {
    pages: [pg], history: [], dirty: false,
    avail: ['Carlito-Regular.ttf', 'Carlito-Bold.ttf'],
    ensurePage() {}, analysis: () => an,
    pageById: (id) => (id === 'pg0' ? pg : null),
  };
  const controller = { s: session, bus: { emit() {}, on(k, f) { listeners.set(k, f); } } };

  const pcts = [];
  const res = await prepareDocumentForWord(session, controller, {
    onProgress: (p) => pcts.push(Math.round(p)),
  });
  assert.equal(res.cancelled, false);
  assert.ok(pcts.includes(100), 'progress reaches 100%');
  assert.ok(pg.blocks.some((b) => (b.parts || []).some((p) => p.edit && p.edit.tableSpec)), 'raw PDF table vectorized to tableSpec');

  const docxBytes = await buildDocx(session);
  assert.ok(docxBytes instanceof Uint8Array && docxBytes.length > 500, 'docx builds cleanly');

  // Verify fitPageItemsToBudget keeps a dense tall page inside printable height
  const tallItems = Array.from({ length: 45 }, (_, i) => ({
    kind: 'textbox',
    box: { x: 30, y: 30 + i * 22, w: 500, h: 20 },
    paras: [{ align: 'left', lineStepPt: 22, runs: [{ text: `Satir ${i}`, sizePt: 14, fontName: 'Calibri' }] }],
  }));
  const mar = { top: 36, bottom: 36, left: 28, right: 28 };
  fitPageItemsToBudget(tallItems, 595, 842, mar);
  assert.ok(tallItems[0].paras[0].lineStepPt < 22, 'dense page lineStep scales cleanly to stay 1:1 per page');
  const flowXml = renderFlowItems(tallItems, 595, () => 1, mar);
  assert.ok(flowXml.includes('<w:p>'), 'renders valid paragraphs');
});

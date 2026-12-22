// fix146: Main-page right-click "Tek hücre yap" preserves ls on all merged paragraphs
// for Düzenle UI while keeping the merged box height tightly hugging the last line /
// original union height (no extra trailing extraLs gap at the bottom).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { Session } from '../src/core/session.js';
import { Controller } from '../src/core/controller.js';
import { blockRect } from '../src/model/blockOps.js';
import { mergeTextCellsOnMainPage } from '../src/app/mergeTextCellCommand.js';

async function buildSixLinePdf() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const lines = [
    '1. I (am revising / revise) my notes every Monday.',
    '2. Look! Our teacher (is marking / marks) the tests.',
    '3. Mert (does not read / is not reading) aloud on most days.',
    '4. They (work / are working) in groups right now.',
    '5. My sister usually (practises / is practising) English after dinner.',
    '6. Listen! Ece (reads / is reading) the story aloud.',
  ];
  lines.forEach((txt, i) => {
    page.drawText(txt, { x: 60, y: 720 - i * 28, size: 11, font });
  });
  return new Uint8Array(await pdf.save());
}

test('fix146: main-page Tek hücre yap hugs last line tightly without trailing extraLs bottom gap', async () => {
  await loadStd14();
  const bytes = await buildSixLinePdf();
  const { doc } = await loadPdfLib(bytes);
  const fc = new FontCache(doc.context);
  const an = analyzePage(doc, 0, fc);

  const session = new Session();
  session.workDoc = doc;
  session.fc = fc;
  session.analyses.set(0, an);
  session.avail = new FontAvailability();
  const page = {
    id: 'p1', srcIndex: 0, w: an.geo.width, h: an.geo.height,
    blocks: JSON.parse(JSON.stringify(an.seg.blocks)),
    deleted: [], erase: [],
  };
  session.pages = [page];
  session.ensurePage = () => page;

  const controller = new Controller(session, { emit() {} });
  let selectedIds = [];
  const app = {
    session,
    controller,
    select: (_pg, ids) => { selectedIds = ids; },
  };

  assert.ok(page.blocks.length >= 6, `expected 6 separate text blocks, got ${page.blocks.length}`);
  const ids = page.blocks.map((b) => b.id);
  const rects = page.blocks.map(blockRect);
  const unionY0 = Math.min(...rects.map((r) => r.y));
  const unionY1 = Math.max(...rects.map((r) => r.y + r.h));
  const unionH = unionY1 - unionY0;

  const ok = await mergeTextCellsOnMainPage(app, page, ids, { skipConfirm: true, silent: true });
  assert.equal(ok, true, 'mergeTextCellsOnMainPage should succeed');
  assert.equal(page.blocks.length, 1, 'all 6 text blocks should merge into 1');
  assert.equal(selectedIds.length, 1);

  const mb = page.blocks[0];
  const edit = mb.parts?.[0]?.edit;
  assert.ok(edit && Array.isArray(edit.clusters) && edit.clusters.length === 1);
  const paras = edit.clusters[0].paras || [];
  assert.equal(paras.length, 6, 'all 6 lines preserved as separate paragraphs');

  // Every merged paragraph keeps ls stamped so Düzenle shows the exact line spacing
  const stampedLs = paras[0].st?.[0]?.s?.ls || 0;
  assert.ok(stampedLs >= 10, `expected ls >= 10pt stamped on merged paras, got ${stampedLs}`);
  for (let i = 0; i < paras.length; i++) {
    assert.equal(paras[i].st?.[0]?.s?.ls, stampedLs, `para ${i} keeps ls=${stampedLs}`);
  }

  // Merged box height must closely hug the original union height (NOT unionH + stampedLs)
  const extraGap = mb.bh - unionH;
  assert.ok(extraGap <= 3.5, `merged height (${mb.bh.toFixed(2)}) must hug unionH (${unionH.toFixed(2)}) without trailing extraLs (${stampedLs}pt), extraGap=${extraGap.toFixed(2)}`);
  assert.ok(mb.bh >= unionH - 0.5, `merged height (${mb.bh.toFixed(2)}) must not clip unionH (${unionH.toFixed(2)})`);

  // Every rendered run must stay comfortably inside mb.bh
  const runs = edit.runs || [];
  assert.ok(runs.length >= 6);
  const srcY = mb.parts[0].src.y;
  const maxRunBottom = Math.max(...runs.map((r) => r.y + 3.5 - srcY));
  assert.ok(mb.bh >= maxRunBottom - 0.5, `merged height (${mb.bh.toFixed(2)}) covers last run bottom (${maxRunBottom.toFixed(2)})`);
});

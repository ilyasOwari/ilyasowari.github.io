import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { Controller } from '../src/core/controller.js';
import { History } from '../src/core/history.js';
import { blockRect } from '../src/model/blockOps.js';
import { searchDocumentText } from '../src/engines/text/docSearch.js';
import { matchCaseReplacement, replaceSingleHit, replaceAllHits } from '../src/engines/text/docReplace.js';
import { dedupOverlappingWords } from '../src/engines/ocr/aeOcrScan.js';
import { groupWords } from '../src/engines/ocr/ocrRegion.js';
import { ImageStore } from '../src/core/imageStore.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

function fakeSession(pages, analyses = new Map(), workDoc = null) {
  return {
    pages,
    workDoc,
    history: new History(),
    images: new ImageStore(),
    selection: { pageId: null, ids: new Set() },
    dirty: false,
    magnet: false,
    ensurePage: () => {},
    pageById: (id) => pages.find((p) => p.id === id),
    analysis: (i) => analyses.get(i),
  };
}
const fakeBus = { emit() {} };

test('Round 10 UI & i18n: Ribbon +5%, 2-line wide buttons, Seç color, centered SAYFALAR without bar, Metin ekle', () => {
  const rb = fs.readFileSync(new URL('../src/styles/ribbon.css', import.meta.url), 'utf8');
  assert.match(rb, /\.rb-group\[data-group=select\]\s*\{[^}]*--gbar:\s*#7cc4fa/);
  assert.match(rb, /\.ic\s+\.icon\s*\{[^}]*width:\s*23px;\s*height:\s*23px;/);
  assert.match(rb, /\.rb-btn span\s*\{[^}]*font-size:\s*11px;/);
  assert.match(rb, /\.rb-btn\[data-cmd="tool:restoreArea"\].*min-width:\s*62px/);

  const ws = fs.readFileSync(new URL('../src/styles/workspace.css', import.meta.url), 'utf8');
  assert.equal(ws.includes('.sidebar::before'), false, 'top bar above SAYFALAR removed');
  assert.match(ws, /\.sb-head\s*\{[^}]*justify-content:\s*center;/);

  assert.equal(tr.ctxPaste, 'Metin ekle');
  assert.equal(en.ctxPaste, 'Add text');
  assert.deepEqual(Object.keys(tr), Object.keys(en));
});

test('Round 10 Item 3: moveAcrossPages compacts target page blocks toward top/bottom to open space and supports undo', () => {
  const mk = (id, x, y, bw, bh) => ({ id, x, y, bw, bh, s: 1, free: false, parts: [{ id: 'p_' + id, kind: 'text', src: null, dx: 0, dy: 0, dw: bw, dh: bh, sc: 1 }] });
  const incoming = mk('m1', 50, 200, 480, 120);
  const fromPage = { id: 'p1', srcIndex: null, w: 595, h: 842, blocks: [incoming], deleted: [], erase: [] };
  // Target page has 4 rows separated by 60pt gaps everywhere -> incoming (120pt) cannot fit in place,
  // MUST compact rows toward top/bottom to open >= 120pt band cleanly!
  const t1 = mk('t1', 40, 60, 500, 110);
  const t2 = mk('t2', 40, 230, 500, 110);
  const t3 = mk('t3', 40, 410, 500, 110);
  const t4 = mk('t4', 40, 590, 500, 110);
  const toPage = { id: 'p2', srcIndex: null, w: 595, h: 842, blocks: [t1, t2, t3, t4], deleted: [], erase: [] };

  const sess = fakeSession([fromPage, toPage]);
  const ctrl = new Controller(sess, fakeBus);

  const ok = ctrl.moveAcrossPages(fromPage, toPage, ['m1'], 0, 120);
  assert.equal(ok, true, 'target page compacts existing rows to fit incoming block');
  assert.equal(fromPage.blocks.length, 0);
  assert.equal(toPage.blocks.length, 5);
  // Zero overlaps among all 5 blocks
  const rects = toPage.blocks.map(blockRect);
  for (let i = 0; i < rects.length; i++) {
    assert.ok(rects[i].y >= 0 && rects[i].y + rects[i].h <= toPage.h);
    for (let j = i + 1; j < rects.length; j++) {
      const ovX = Math.min(rects[i].x + rects[i].w, rects[j].x + rects[j].w) - Math.max(rects[i].x, rects[j].x);
      const ovY = Math.min(rects[i].y + rects[i].h, rects[j].y + rects[j].h) - Math.max(rects[i].y, rects[j].y);
      assert.ok(ovX <= 0.1 || ovY <= 0.1, 'no overlapping blocks after compacting');
    }
  }
  assert.equal(ctrl.undo(), true);
  assert.equal(fromPage.blocks.length, 1);
  assert.equal(toPage.blocks.length, 4);
});

test('Round 10 Item 7: docSearch stays aligned on widened edited blocks and ignores erased/clipped ghost glyphs', async () => {
  // Block where part.dw = 260 (deltaX = 80 over src.w = 180) and proportional chars ("Selin is on a picnic at the weekend.")
  const part = {
    id: 'p1', kind: 'text', src: { x: 80, y: 100, w: 180, h: 18 }, dx: 0, dy: 0, dw: 260, dh: 18, sc: 1,
    edit: {
      deltaX: 80, delta: 0, removeGlyphs: [], marks: [], dropGfx: [], dropBoxes: [],
      runs: [{ font: 'lib:Carlito', m: [10, 0, 0, -10, 0, 0], x: 80, y: 112, w: 150, text: 'Selin is on a picnic here.' }],
    },
  };
  const b = { id: 'b1', x: 80, y: 100, bw: 260, bh: 18, s: 1, parts: [part] };
  const pg = { id: 'pg1', srcIndex: null, w: 595, h: 842, blocks: [b], deleted: [], erase: [] };
  const hits = searchDocumentText(fakeSession([pg]), 'picnic');
  assert.equal(hits.length, 1);
  // With bug (d.w / part.src.w = 260/180 = 1.44x), 'picnic' would shift past x=175; accurate proportional position is around ~140..162
  assert.ok(hits[0].x >= 130 && hits[0].x <= 165, `accurate hit x=${hits[0].x.toFixed(1)} not inflated by deltaX`);

  // Clipped-away & erased glyphs produce zero ghost hits
  const doc = await PDFDocument.create();
  const pdfPg = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pdfPg.drawText('hidden picnic erased', { x: 100, y: 700, size: 12, font });
  const { doc: loaded } = await loadPdfLib(await doc.save());
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const pgErased = { id: 'pg2', srcIndex: 0, w: 595, h: 842, blocks: null, deleted: [], erase: [{ x: 90, y: 115, w: 200, h: 35 }] };
  assert.equal(searchDocumentText(fakeSession([pgErased], new Map([[0, an]])), 'picnic').length, 0, 'erased area yields zero ghost hits');
});

test('Round 10 Item 9: docReplace preserves initial capitalization per match across PDF and inserted blocks with undo', async () => {
  assert.equal(matchCaseReplacement('Picnic', 'kamp'), 'Kamp');
  assert.equal(matchCaseReplacement('picnic', 'kamp'), 'kamp');
  assert.equal(matchCaseReplacement('İsmet', 'ali'), 'Ali');

  await loadStd14().catch(() => null);
  const doc = await PDFDocument.create();
  const pdfPg = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pdfPg.drawText('Picnic is fun on a picnic day.', { x: 60, y: 720, size: 12, font, color: rgb(0.1, 0.1, 0.1) });
  const { doc: loaded } = await loadPdfLib(await doc.save());
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));

  const pdfBlock = structuredClone(an.seg.blocks[0]);
  const insBlock = {
    id: 'ins1', kind: 'inserted', x: 60, y: 200, bw: 200, bh: 24, s: 1, parts: [],
    inserted: { type: 'text', paras: [{ text: 'Next picnic soon.' }], size: 12, font: 'Carlito-Regular.ttf', color: [17, 24, 39], maxW: Infinity },
  };
  const pg = { id: 'pg1', srcIndex: 0, w: 595, h: 842, blocks: [pdfBlock, insBlock], deleted: [], erase: [] };
  const sess = fakeSession([pg], new Map([[0, an]]), loaded);
  const ctrl = new Controller(sess, fakeBus);

  const hits0 = searchDocumentText(sess, 'picnic');
  assert.equal(hits0.length, 3, 'finds 2 in PDF block + 1 in inserted block case-insensitively');

  // Replace ONLY the first hit ('Picnic' -> 'Kamp')
  const n1 = await replaceSingleHit(ctrl, sess, hits0[0], 'picnic', 'kamp');
  assert.equal(n1, 1);
  assert.match(pdfBlock.parts[0].edit.clusters[0].paras[0].text, /^Kamp is fun on a picnic day\./);

  // Replace ALL remaining hits ('picnic' -> 'festival') -> single undo step for all pages
  const resAll = await replaceAllHits(ctrl, sess, 'picnic', 'festival');
  assert.equal(resAll.count, 2);
  assert.match(pdfBlock.parts[0].edit.clusters[0].paras[0].text, /festival day\./);
  assert.equal(pg.blocks[1].inserted.paras[0].text, 'Next festival soon.');

  assert.equal(ctrl.undo(), true, 'undo reverts Replace All in one step');
  assert.equal(pg.blocks[1].inserted.paras[0].text, 'Next picnic soon.');
});

test('Round 10 Item 6: OCR deduplication drops overlapping ghost copies and groupWords merges same-banner words', () => {
  const deduped = dedupOverlappingWords([
    { text: 'Ready', conf: 88, fused: true, bbox: { x0: 100, y0: 50, x1: 190, y1: 80 } },
    { text: 'Ready', conf: 92, bbox: { x0: 92, y0: 25, x1: 210, y1: 95 } },
    { text: 'İto', conf: 68, bbox: { x0: 215, y0: 48, x1: 265, y1: 86 } },
    { text: 'to', conf: 90, fused: true, bbox: { x0: 218, y0: 54, x1: 256, y1: 78 } },
  ]);
  assert.equal(deduped.length, 2, 'drops both overlapping Ready duplicate and phantom İto');
  assert.deepEqual(deduped.map((w) => w.text), ['Ready', 'to']);

  const bgMap = new Map();
  const w1 = { text: 'to', confidence: 90, bbox: { x0: 210, y0: 50, x1: 245, y1: 78 } };
  const w2 = { text: 'Revise', confidence: 92, bbox: { x0: 252, y0: 46, x1: 350, y1: 79 } };
  bgMap.set(w1, [225, 45, 58]);
  bgMap.set(w2, [238, 36, 48]);
  const grouped = groupWords([w1, w2], (w) => bgMap.get(w));
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].text, 'to Revise');
});

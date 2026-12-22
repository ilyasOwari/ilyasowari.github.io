import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { alignBlocksOnPage } from '../src/model/alignOps.js';
import { blockRect } from '../src/model/blockOps.js';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import { step2Commands } from '../src/app/step2Commands.js';
import { createCheckBoxHandlers } from '../src/ui/modals/ae/aeCheckBox.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

test('Polish Items 1-6: Ribbon order, metallic Dosya accent, horizontal icon alignment, scanMenu split & Harmonized styles', () => {
  const pageBg = RIBBON.find((g) => g.id === 'pageBg').items.map((x) => x.cmd);
  assert.equal(pageBg[0], 'alignCenter', 'Ortala is leftmost in Sayfa & Zemin');
  const ocr = RIBBON.find((g) => g.id === 'ocr').items.map((x) => x.cmd);
  assert.deepEqual(ocr, ['scanMenu', 'tool:restoreArea'], 'Alanı eskiye döndür sits right beside Tara');

  const menus = [];
  globalThis.window = { innerWidth: 1280 };
  try {
    step2Commands.scanMenu.call({
      contextMenu: { show(_x, _y, items) { menus.push(items); } },
    }, { getBoundingClientRect: () => ({ left: 200, bottom: 70 }) });
  } finally {
    delete globalThis.window;
  }
  const menuCmds = menus[0].filter((x) => typeof x === 'object').map((x) => x.cmd);
  assert.equal(menuCmds.includes('tool:restoreArea'), false, 'restoreArea removed from Tara dropdown');

  const rbCss = fs.readFileSync(new URL('../src/styles/ribbon.css', import.meta.url), 'utf8');
  assert.match(rbCss, /\.rb-group\[data-group=file\][^\n]*--gbar:\s*#cbd5e1/);
  assert.match(rbCss, /\.rb-btn\s*\{[^}]*justify-content:\s*flex-start;/);
  assert.match(rbCss, /\.ic\s+\.icon\s*\{[^}]*width:\s*23px;\s*height:\s*23px;/);

  const mdCss = fs.readFileSync(new URL('../src/styles/modals.css', import.meta.url), 'utf8');
  assert.match(mdCss, /\.pfFresh|@keyframes pfFresh[\s\S]*3\.8px[\s\S]*46px 20px/);
  assert.match(mdCss, /\.rt-cb-pop\s*\{[^}]*width:\s*338px\s*!important/);
  assert.match(mdCss, /\.ae-stage-row:has\(\.ae-grid-shell\)\s*\{\s*flex:\s*0 0 80%/);
  assert.match(mdCss, /\.ae-stage-row:has\(\.ae-grid-shell\)\s*~\s*\.ae-text-area\s*\{[^}]*flex:\s*0 0 20%/);

  const tblProps = fs.readFileSync(new URL('../src/ui/modals/ae/aeTableProps.js', import.meta.url), 'utf8');
  assert.equal(tblProps.includes('tblFontSize'), false, 'duplicate Yazı boyutu removed from table left panel');

  assert.deepEqual(Object.keys(tr), Object.keys(en), 'tr.js and en.js keys stay 1:1 synced');
});

test('Screenshot 1 (equalizeGrid): minority card adopts majority card size per row; mixed row normalizes to average height', () => {
  const mkBlk = (id, x, y, bw, bh) => ({ id, x, y, bw, bh, s: 1, free: false, parts: [], inserted: { type: 'image' } });
  const r1a = mkBlk('1', 30, 80, 160, 110);
  const r1b = mkBlk('2', 205, 84, 164, 112);
  const r1c = mkBlk('3', 390, 92, 112, 78); // minority small in row 1
  const r2a = mkBlk('4', 32, 220, 162, 111);
  const r2b = mkBlk('5', 210, 228, 110, 76); // minority small in row 2
  const r2c = mkBlk('6', 385, 218, 158, 109);
  const pg1 = { id: 'p1', srcIndex: null, w: 595, h: 842, blocks: [r1a, r1b, r1c, r2a, r2b, r2c], deleted: [], erase: [] };

  assert.equal(alignBlocksOnPage(pg1, ['1', '2', '3', '4', '5', '6'], 'equalizeGrid'), true);
  assert.ok(Math.abs(r1c.bw - r1a.bw) < 0.5 && Math.abs(r1c.bh - r1a.bh) < 0.5, 'minority card 3 matches 1 & 2');
  assert.ok(Math.abs(r2b.bw - r2a.bw) < 0.5 && Math.abs(r2b.bh - r2a.bh) < 0.5, 'minority card 5 matches 4 & 6');
  assert.ok(r1a.bw > 155, 'majority large style wins over minority small style');

  // Mixed aspect ratios/sizes with no majority cluster -> average height in row
  const m1 = mkBlk('m1', 40, 100, 80, 150);
  const m2 = mkBlk('m2', 140, 120, 130, 90);
  const m3 = mkBlk('m3', 290, 110, 190, 120);
  const avgH = (150 + 90 + 120) / 3;
  const pg2 = { id: 'p2', srcIndex: null, w: 595, h: 842, blocks: [m1, m2, m3], deleted: [], erase: [] };
  assert.equal(alignBlocksOnPage(pg2, ['m1', 'm2', 'm3'], 'equalizeGrid'), true);
  for (const b of [m1, m2, m3]) {
    assert.ok(Math.abs(blockRect(b).h - avgH) < 0.5, 'mixed cards scale to row average height');
  }
  assert.equal(Math.abs(m1.y - m2.y) < 0.5 && Math.abs(m2.y - m3.y) < 0.5, true);
});

test('Screenshot 2 (applyTextEdit): speech bubble keeps maximum expanded width when extra text exceeds maxLines', async () => {
  await loadStd14().catch(() => null);
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  // Draw bordered rounded/rect speech box container around 2 centered lines
  page.drawRectangle({ x: 140, y: 690, width: 140, height: 48, borderColor: rgb(0.2, 0.4, 0.8), borderWidth: 1, color: rgb(1, 1, 1) });
  page.drawText('Which school club do', { x: 152, y: 718, size: 11, font, color: rgb(0.1, 0.1, 0.1) });
  page.drawText('you join in the morning?', { x: 148, y: 702, size: 11, font, color: rgb(0.1, 0.1, 0.1) });

  const { doc } = await loadPdfLib(await pdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const avail = new FontAvailability(doc.context);
  const part = an.seg.blocks[0].parts.find((p) => openAllModels(an, p).length > 0);
  const [model] = openAllModels(an, part);

  const mediumParas = [{ ...model.paras[0], text: 'Which school club do you join in the morning? Which school club dasdasdad asd asd as' }];
  const mediumRes = await applyTextEdit({
    an, part, model, paras: mediumParas, avail,
    canGrow: (d) => d < 80, canGrowX: (dx) => dx < 55, canGrowLeft: (dl) => dl < 30,
  });
  assert.ok(mediumRes.edit.deltaX > 10 || mediumRes.edit.deltaLeft > 10, 'bubble expands on extra text');

  // Even longer text -> crosses maxLines and triggers kk scaling, MUST NOT snap back to deltaX=0/deltaLeft=0!
  const longParas = [{ ...model.paras[0], text: 'Which school club do you join in the morning? Which school club dasdasdad asdsad asd asasd extra long trailing words here too' }];
  const longRes = await applyTextEdit({
    an, part, model, paras: longParas, avail,
    canGrow: (d) => d < 80, canGrowX: (dx) => dx < 55, canGrowLeft: (dl) => dl < 30,
  });
  assert.ok(longRes.edit.deltaX > 30, 'bubble preserves maximum right expansion instead of snapping narrow');
  assert.ok(longRes.edit.deltaLeft > 15, 'bubble preserves maximum left expansion instead of snapping narrow');
});

test('Screenshot 3 (applyTextEdit): enlarging font inside a table cell prevents top i-dot / left-edge clipping and grows cell', async () => {
  await loadStd14().catch(() => null);
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawRectangle({ x: 80, y: 700, width: 140, height: 22, borderColor: rgb(0.7, 0.6, 0.2), borderWidth: 1, color: rgb(1, 0.95, 0.8) });
  page.drawText('2. b. is seeing', { x: 85, y: 707, size: 10, font, color: rgb(0.1, 0.1, 0.1) });

  const { doc } = await loadPdfLib(await pdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const avail = new FontAvailability(doc.context);
  const part = an.seg.blocks[0].parts.find((p) => openAllModels(an, p).length > 0);
  const [rawModel] = openAllModels(an, part);
  const model = { ...rawModel, cell: { col: 0, row: 0, gridRow: 0, n: 1 } };

  const txt = model.paras[0].text;
  const bigParas = [{ ...model.paras[0], st: [{ a: 0, b: txt.length, s: { z: 16 } }] }];
  const res = await applyTextEdit({
    an, part, model, paras: bigParas, avail,
    canGrow: () => true, canGrowX: () => true, canGrowLeft: () => false,
  });
  const yBaseline = res.edit.runs[0].y;
  const topGlyphEdge = yBaseline - 0.90 * 16;
  assert.ok(topGlyphEdge >= model.partSrc.y + 0.5, `enlarged glyphs stay below top clip edge (${topGlyphEdge.toFixed(2)} >= ${model.partSrc.y})`);
  assert.ok(res.edit.runs[0].x >= model.partSrc.x + 0.8, 'left edge of enlarged text has positive clip margin');
  assert.ok(res.edit.delta > 2, 'cell height grows vertically for enlarged font');
});

test('Polish Item 8: createCheckBoxHandlers cleans both leading & trailing text boxes and inline vector boxes on Confirm', async () => {
  let cleanCalls = [];
  const fakeEd = {
    el: { hidden: false },
    paper: { contains: () => false },
    baseSize: 11,
    setCheckBox() {},
    clearCheckBoxOnEdge() { return false; },
    cleanParaEdges(edge) { cleanCalls.push(edge); return true; },
  };
  const o = {
    id: 't1', type: 'text', x: 50, y: 100, w: 200, h: 20, dw: 200, dh: 20,
    src: { x: 50, y: 100, w: 200, h: 20 },
    keep: [0],
    _origPart: { src: { x: 50, y: 100, w: 200, h: 20 } },
  };
  const m = { lines: [{ left: 60, right: 200, baseline: 112, size: 11, glyphs: [{ space: false, b: { x0: 60, y0: 102, x1: 200, y1: 114 } }] }] };
  const handlers = createCheckBoxHandlers({
    R: { x: 40, y: 90, w: 400, h: 400 },
    an: { atoms: { gfx: [{ kind: 'path', stroke: true, b: { x0: 210, y0: 103, x1: 222, y1: 115 } }] } },
    objs: [o],
    page: { w: 595, h: 842 },
    place() {},
    scaleOf: () => 1,
    sections: [{ o, ed: fakeEd, model: m, badge: false }],
    syncSlotBox() {},
    commitSnap() {},
    flushTextSync: async () => {},
    pageLimitRight: () => 550,
    touchedTextObjs: new Set(),
  });
  handlers.onCheckBox({ pos: 'right', shape: 'square', bc: '#334155', clearOther: true, cleanStart: true, cleanEnd: true });
  assert.deepEqual(cleanCalls, ['left', 'right'], 'cleans both leading and trailing text boxes when both checked');
  assert.deepEqual(o.keep, [], 'drops inline trailing PDF vector box from o.keep');
});

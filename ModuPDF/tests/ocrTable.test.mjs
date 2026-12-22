import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, PDFObjectCopier, PDFName, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import fontkit from '../vendor/fontkit.esm.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontEmbedder } from '../src/engines/export/fontEmbedder.js';
import { composePage } from '../src/engines/export/pageComposer.js';
import { vecRuleOps, lineOf } from '../src/engines/export/vecRules.js';
import { boxPath } from '../src/engines/export/boxOps.js';
import { partSlices } from '../src/engines/export/partBuilder.js';
import { detectScannedTables, buildOcrTableBlocks, applyCellWordCorrection } from '../src/engines/ocr/ocrTableBuilder.js';
import { openAllModels } from '../src/engines/text/editSession.js';
import { eraseArea, restoreOriginalArea } from '../src/model/areaOps.js';

function makeImg(W, H, bg = 250) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = bg; data[i * 4 + 3] = 255; }
  return { data, width: W, height: H };
}
function fillImg(img, x0, y0, x1, y1, rgb) {
  const { data, width: W, height: H } = img;
  for (let y = Math.max(0, y0 | 0); y < Math.min(H, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, x0 | 0); x < Math.min(W, Math.ceil(x1)); x++) {
      const i = (y * W + x) * 4;
      data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2];
    }
  }
}

test('vecRules redraws filled and filled+stroked rounded frames as Bezier vectors', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Label', { x: 75, y: 160, size: 12, font });
  const saved = await doc.save({ useObjectStreams: false });
  const loaded = await PDFDocument.load(saved, { updateMetadata: false });
  loaded.registerFontkit(fontkit);
  const lp = loaded.getPage(0);
  const fPath = boxPath({ x: 40, y: 180, w: 120, h: 50, r: 8 });
  const bPath = boxPath({ x: 40, y: 100, w: 120, h: 50, r: 10 });
  const extra = loaded.context.flateStream(`q 0.9 0.95 1 rg ${fPath} f 0.8 0.9 0.8 rg 0.1 0.5 0.2 RG 1.5 w ${bPath} B Q`);
  const curC = lp.node.get(PDFName.of('Contents'));
  const prev = curC && curC.asArray ? curC.asArray() : [curC];
  lp.node.set(PDFName.of('Contents'), loaded.context.obj([...prev, loaded.context.register(extra)]));

  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const rounds = an.atoms.gfx.map((g, gi) => ({ g, gi, line: lineOf(g) })).filter((x) => x.line && x.line.dir === 'rr');
  assert.equal(rounds.length, 2);
  assert.ok(rounds[0].line.fill && !rounds[0].line.stroke);
  assert.ok(rounds[1].line.fill && rounds[1].line.stroke);

  const partF = { id: 'pf', obj: 'deco', src: { x: 38, y: 68, w: 124, h: 54 }, keep: [rounds[0].gi], dw: 160, dh: 70, dx: 0, dy: 0, sc: 1, edit: { removeGlyphs: [], runs: [], deltaX: 36, delta: 16 } };
  const opsF = vecRuleOps(an, partF, partSlices(partF));
  assert.equal(opsF.length, 1);
  assert.ok(opsF[0].includes(' c ') && opsF[0].includes(' f Q'));

  const partB = { id: 'pb', obj: 'deco', src: { x: 38, y: 148, w: 124, h: 54 }, keep: [rounds[1].gi], dw: 160, dh: 70, dx: 0, dy: 0, sc: 1, edit: { removeGlyphs: [], runs: [], deltaX: 36, delta: 16 } };
  const opsB = vecRuleOps(an, partB, partSlices(partB));
  assert.equal(opsB.length, 1);
  assert.ok(opsB[0].includes(' c ') && opsB[0].includes(' B Q'));
});

test('detectScannedTables separates 1-col banner, attaches 3-col dark header, keeps shaded col and stamp zone', () => {
  const px = 2;
  const img = makeImg(900, 900, 250);
  // Table 1 (y: 120..300 px = 60..150 pt) with 1-column dark banner above it (y: 80..118 px)
  // Left col gray shaded (228), right col white, bottom-right stamp zone (logoZones)
  fillImg(img, 80, 80, 560, 118, [30, 30, 34]);
  fillImg(img, 82, 122, 240, 298, [225, 228, 232]);
  fillImg(img, 80, 120, 560, 122, [50, 50, 50]);
  fillImg(img, 80, 200, 560, 202, [50, 50, 50]);
  fillImg(img, 80, 298, 560, 300, [50, 50, 50]);
  fillImg(img, 80, 120, 82, 300, [50, 50, 50]);
  fillImg(img, 240, 120, 242, 300, [50, 50, 50]);
  fillImg(img, 558, 120, 560, 300, [50, 50, 50]);

  // Table 2 (y: 420..620 px) with a 3-col dark top banner (y: 380..420 px)
  fillImg(img, 80, 380, 760, 420, [30, 30, 34]);
  fillImg(img, 80, 420, 760, 422, [50, 50, 50]);
  fillImg(img, 80, 618, 760, 620, [50, 50, 50]);
  fillImg(img, 80, 420, 82, 620, [50, 50, 50]);
  fillImg(img, 260, 420, 262, 620, [50, 50, 50]);
  fillImg(img, 460, 420, 462, 620, [50, 50, 50]);
  fillImg(img, 758, 420, 760, 620, [50, 50, 50]);

  const struct = {
    px, bgLum: 250,
    banners: [{ x0: 80, y0: 80, x1: 560, y1: 118 }, { x0: 80, y0: 380, x1: 760, y1: 420 }],
    hRules: [
      { x0: 80, y0: 120, x1: 560, y1: 122 }, { x0: 80, y0: 200, x1: 560, y1: 202 }, { x0: 80, y0: 298, x1: 560, y1: 300 },
      { x0: 80, y0: 420, x1: 760, y1: 422 }, { x0: 80, y0: 618, x1: 760, y1: 620 },
    ],
    vSplits: [
      { x0: 80, y0: 120, x1: 82, y1: 300 }, { x0: 240, y0: 120, x1: 242, y1: 300 }, { x0: 558, y0: 120, x1: 560, y1: 300 },
      { x0: 80, y0: 420, x1: 82, y1: 620 }, { x0: 260, y0: 380, x1: 262, y1: 620 }, { x0: 460, y0: 380, x1: 462, y1: 620 }, { x0: 758, y0: 420, x1: 760, y1: 620 },
    ],
    logoZones: [{ x0: 320, y0: 215, x1: 480, y1: 290 }],
  };

  const blocks = [
    { blockId: 'b_title1', x: 80, y: 42, w: 150, h: 14, origBox: { x: 80, y: 42, w: 150, h: 14 }, paras: [{ text: 'OGRENCI BILGILERI' }], color: [240, 240, 242], bold: true, align: 'center', size: 11, rawSz: 11, eraseRects: [] },
    { blockId: 'b_c00', x: 48, y: 72, w: 50, h: 12, origBox: { x: 48, y: 72, w: 50, h: 12 }, paras: [{ text: 'Adi' }], color: [25, 25, 25], bold: true, align: 'left', size: 10, rawSz: 10, eraseRects: [] },
    { blockId: 'b_c01', x: 130, y: 72, w: 80, h: 12, origBox: { x: 130, y: 72, w: 80, h: 12 }, paras: [{ text: 'Ahmet Yilmaz' }], color: [25, 25, 25], bold: false, align: 'left', size: 10, rawSz: 10, eraseRects: [] },
    { blockId: 'b_h0', x: 55, y: 194, w: 40, h: 12, origBox: { x: 55, y: 194, w: 40, h: 12 }, paras: [{ text: 'Gun' }], color: [245, 245, 245], bold: true, align: 'center', size: 10, rawSz: 10, eraseRects: [] },
    { blockId: 'b_h1', x: 145, y: 194, w: 45, h: 12, origBox: { x: 145, y: 194, w: 45, h: 12 }, paras: [{ text: 'Saat' }], color: [245, 245, 245], bold: true, align: 'center', size: 10, rawSz: 10, eraseRects: [] },
    { blockId: 'b_h2', x: 255, y: 194, w: 55, h: 12, origBox: { x: 255, y: 194, w: 55, h: 12 }, paras: [{ text: 'Isler' }], color: [245, 245, 245], bold: true, align: 'center', size: 10, rawSz: 10, eraseRects: [] },
    { blockId: 'b_d0', x: 50, y: 230, w: 60, h: 12, origBox: { x: 50, y: 230, w: 60, h: 12 }, paras: [{ text: 'Pazartesi' }], color: [25, 25, 25], bold: false, align: 'left', size: 10, rawSz: 10, eraseRects: [] },
  ];

  const { tables, remainingBlocks } = detectScannedTables(struct, blocks, img, { x: 0, y: 0, w: 450, h: 450 }, px);
  assert.equal(remainingBlocks.length, 1);
  assert.equal(remainingBlocks[0].blockId, 'b_title1', '1-col dark banner stays outside the 2-col table');
  assert.equal(tables.length, 2);

  // Table 1: 2x2 grid, shaded left col, transparent cell (1,1) containing logoZones
  assert.equal(tables[0].xs.length, 3);
  assert.equal(tables[0].ys.length, 3);
  assert.ok(tables[0].cellFills[0][0] !== null && tables[0].cellFills[0][0][0] < 235, 'left label col fill captured');
  assert.equal(tables[0].cellFills[1][1], null, 'stamp/seal cell stays transparent');

  // Table 2: 2 rows x 3 cols including the dark 3-column header banner
  assert.equal(tables[1].xs.length, 4);
  assert.equal(tables[1].ys.length, 3);
  assert.ok(tables[1].cellFills[0].every((c) => c && c[0] < 60), 'dark header banner row captured');
});

test('buildOcrTableBlocks builds editable table block, edits cells, exports PDF and restores area cleanly', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  doc.registerFontkit(fontkit);
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const page = { id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: [], deleted: [], erase: [] };
  const session = { workDoc: doc, analysis: () => an };

  const suspects = [{ blockId: 'b10', paraIdx: 0, wordIdx: 0, text: 'Selam' }];
  const tables = [{
    xs: [50, 200, 420],
    ys: [100, 130, 170],
    cellFills: [[[32, 32, 34], [32, 32, 34]], [[228, 232, 236], null]],
    borderColor: [80, 86, 96],
    ruleEraseRects: [{ x: 50, y: 100, w: 370, h: 3, c: [250, 250, 250] }],
    grid: [
      [
        [{ blockId: 'bh0', x: 60, y: 108, w: 50, h: 12, origBox: { x: 60, y: 108, w: 50, h: 12 }, paras: [{ text: 'Alan' }], color: [244, 244, 246], bold: true, align: 'center', size: 10, rawSz: 10, eraseRects: [] }],
        [{ blockId: 'bh1', x: 220, y: 108, w: 60, h: 12, origBox: { x: 220, y: 108, w: 60, h: 12 }, paras: [{ text: 'Deger' }], color: [244, 244, 246], bold: true, align: 'center', size: 10, rawSz: 10, eraseRects: [] }],
      ],
      [
        [{ blockId: 'b10', x: 60, y: 140, w: 45, h: 12, origBox: { x: 60, y: 140, w: 45, h: 12 }, paras: [{ text: 'Selam' }], color: [25, 25, 25], bold: false, align: 'left', size: 10, rawSz: 10, eraseRects: [{ x: 60, y: 140, w: 45, h: 12, c: [228, 232, 236] }] }],
        [],
      ],
    ],
  }];

  const built = await buildOcrTableBlocks(tables, { session, page, an, suspects });
  assert.equal(built.length, 1);
  const { block, eraseRects } = built[0];
  assert.equal(block.kind, 'group');
  assert.equal(block._ocrBlock, true);
  assert.equal(block.parts.length, 5); // 1 gridPart + 4 cells (incl. 1 empty editable cell)
  assert.ok(block.parts[0].edit.tableSpec && block.parts[0].addedTable);
  assert.equal(suspects[0].blockId, block.id);
  assert.ok(suspects[0].partId);

  const models = openAllModels(an, block.parts[3]);
  assert.equal(models[0].paras[0].text, 'Selam');

  // Verify suspect correction updates runs cleanly
  const fix = await applyCellWordCorrection(an, block, suspects[0].partId, suspects[0].paraIdx, suspects[0].wordIdx, 'Merhaba');
  assert.ok(fix && fix.edit.runs.length > 0);
  block.parts[3].edit = fix.edit;

  // Apply erases & block to page, verify PDF export & restoreOriginalArea
  for (const er of eraseRects) eraseArea(page, { x: er.x, y: er.y, w: er.w, h: er.h }, 'natural', { type: 'solid', c: er.c }, session, { ocrId: block.id });
  page.blocks.push(block);

  const copier = PDFObjectCopier.for(doc.context, doc.context);
  await composePage({ doc, copy: (x) => copier.copy(x), fonts: new FontEmbedder(doc), fontById: () => null, analysisOf: () => an }, an, page);
  const pageOps = zlib.inflateSync(doc.context.lookup(doc.getPage(0).node.get(PDFName.of('Contents'))).contents).toString('utf8');
  assert.ok(pageOps.includes('/PFP1 Do'), 'vector table form composed into PDF');

  restoreOriginalArea(page, { x: 40, y: 90, w: 400, h: 100 });
  assert.equal(page.blocks.length, 0);
  assert.equal(page.erase.length, 0);
});

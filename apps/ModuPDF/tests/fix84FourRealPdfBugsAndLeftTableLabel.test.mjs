import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { separateIllustratedTableBlocks } from '../src/engines/text/irregularTable.js';
import { extractDiagramIslands } from '../src/engines/segmentation/diagramIslands.js';
import { setupTableSlots } from '../src/ui/modals/ae/aeTableSlots.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';

let idSeq = 1;
const nid = (p) => `${p}${idSeq++}`;

test('fix84.1: separateIllustratedTableBlocks skips graphics already owned by existing _diagram blocks and avoids white erase over colored backgrounds', () => {
  const posterBg = { kind: 'path', fill: true, stroke: false, rgb: [248, 224, 210], b: { x0: 55, y0: 60, x1: 515, y1: 307 }, area: 460 * 247, item: { isRect: true, fillRgb: [248, 224, 210] } };
  const curveArt = { kind: 'path', fill: true, stroke: false, rgb: [90, 30, 20], b: { x0: 130, y0: 78, x1: 215, y1: 110 }, area: 85 * 32, item: { nCurves: 6 } };
  const allGfx = [posterBg, curveArt];
  const textAtoms = [
    { text: 'Bullet line one in poster', b: { x0: 110, y0: 180, x1: 330, y1: 194 } },
    { text: 'Bullet line two in poster', b: { x0: 110, y0: 204, x1: 350, y1: 218 } },
    { text: 'Bullet line three in poster', b: { x0: 110, y0: 228, x1: 320, y1: 242 } },
  ];
  const existingDiag = {
    id: 'd1', kind: 'graphic', _diagram: true,
    x: 129, y: 77, bw: 87, bh: 34, s: 1,
    parts: [{ id: 'dp1', kind: 'graphic', src: { x: 129, y: 77, w: 87, h: 34 }, keep: [1], keepG: [] }],
  };
  const posterBlk = {
    id: 'p1', kind: 'box',
    x: 55, y: 60, bw: 460, bh: 247, s: 1,
    parts: [{ id: 'pp1', kind: 'box', src: { x: 55, y: 60, w: 460, h: 247 }, dx: 0, dy: 0, dw: 460, dh: 247 }],
  };
  const blocks = [existingDiag, posterBlk];
  separateIllustratedTableBlocks(blocks, textAtoms, allGfx, { width: 595, height: 842 }, nid);

  assert.equal(blocks.filter((b) => b._diagram).length, 1, 'must not duplicate already-owned diagram block');
  assert.equal(posterBlk.parts[0].erase?.length || 0, 0, 'must not punch white erase holes into peach poster');
});

test('fix84.2: extractDiagramIslands measures label reach from coreUb (no chaining) and never absorbs text inside a separate enclosing box', () => {
  const artGfx = Array.from({ length: 5 }, (_, k) => ({
    kind: 'path', fill: true, stroke: true,
    b: { x0: 85 + k * 6, y0: 500 + k * 4, x1: 145 + k * 5, y1: 560 + k * 4 },
    area: 60 * 60,
    item: { nCurves: 3, nSub: 2 },
  }));
  const myraBox = {
    kind: 'path', fill: false, stroke: true,
    b: { x0: 84, y0: 456, x1: 487, y1: 489 },
    area: 403 * 33,
    item: { isRect: true },
  };
  const lindaBox = {
    kind: 'path', fill: false, stroke: true,
    b: { x0: 83, y0: 416, x1: 486, y1: 449 },
    area: 403 * 33,
    item: { isRect: true },
  };
  const mkT = (text, x0, y0, idxStart) => ({
    text, size: 10, baseline: y0 + 9,
    b: { x0, y0, x1: x0 + text.length * 5.5, y1: y0 + 12 },
    glyphs: [...text].map((ch, i) => ({ idx: idxStart + i, uni: ch, b: { x0: x0 + i * 5.5, y0, x1: x0 + (i + 1) * 5.5, y1: y0 + 12 } })),
  });
  const linda = mkT('Linda', 106, 426, 10);
  const myra = mkT('Myra', 111, 466, 30);
  const myraStmt = mkT('I am preparing a fresh vegetable salad for lunch.', 185, 460, 50);
  const lindaStmt = mkT('I want to make a healthy omelette for breakfast.', 185, 420, 120);
  const bodyGfx = [...artGfx, myraBox, lindaBox];
  const textAtoms = [linda, lindaStmt, myra, myraStmt];

  const res = extractDiagramIslands(textAtoms, bodyGfx, bodyGfx, { width: 595, height: 842 }, nid);
  assert.equal(res.diagramBlocks.length, 1);
  const diag = res.diagramBlocks[0];
  assert.ok(diag.y >= 490, `diagram top must stay near artwork (~500), got ${diag.y}`);
  assert.equal(res.usedTextSet.has(myra), false, 'Myra inside its own box must not be swallowed');
  assert.equal(res.usedTextSet.has(linda), false, 'Linda 70pt above must not be chained');
});

test('fix84.3: areaEditor choice-option pairing skips real table cells (e.g. ✓ cells stay in their columns)', () => {
  const src = fs.readFileSync(new URL('../src/ui/modals/areaEditor.js', import.meta.url), 'utf8');
  assert.match(src, /const isTableCellSec = \(s\) => !!\(s && s\.model && s\.model\.cell\);/);
  assert.match(src, /!isTableCellSec\(s\) && isChoiceOptionToken\(s\.model\?\.text\)/);
});

test('fix84.4: setupTableSlots detects leftOfTableObjs (e.g. A)) and forces expandMode right + tracks cell-anchored innerTableDecos', () => {
  const mkObj = (id, type, x, y, w, h, extra = {}) => ({
    id, type, x, y, w, h, dw: w, dh: h,
    src: { x, y, w, h }, _base: { x, y, w, h, dw: w, dh: h, src: { x, y, w, h } },
    keep: [], keepG: [], deleted: false, ...extra,
  });
  const gridObj = mkObj('g0', 'deco', 70, 492, 163, 99);
  const labelA = mkObj('a0', 'text', 55, 489, 12, 14);
  const underlineDeco = mkObj('u0', 'deco', 170, 507, 40, 1);
  const c00 = mkObj('c00', 'text', 91, 495, 30, 14, { cell: { row: 0, gridRow: 0, col: 0, n: 2 } });
  const c01 = mkObj('c01', 'text', 168, 495, 36, 14, { cell: { row: 0, gridRow: 0, col: 1, n: 2 } });
  const c10 = mkObj('c10', 'text', 96, 514, 21, 14, { cell: { row: 1, gridRow: 1, col: 0, n: 2 } });
  const c11 = mkObj('c11', 'text', 183, 514, 8, 14, { cell: { row: 1, gridRow: 1, col: 1, n: 2 } });
  const r0 = {}, r1 = {};
  const colSecs = [
    { o: c00, rowEl: r0, model: { cell: c00.cell } },
    { o: c01, rowEl: r0, model: { cell: c01.cell } },
    { o: c10, rowEl: r1, model: { cell: c10.cell } },
    { o: c11, rowEl: r1, model: { cell: c11.cell } },
  ];
  const nonTableSecs = [{ o: labelA, model: { text: 'A)' } }];
  const T = {
    an: null,
    ctx: { page: { w: 595, h: 842 } },
    cellRows: [r0, r1],
    colSecs,
    colCount: 2,
    isSpanGrid: false,
    mainGrid: gridObj,
    objs: [gridObj, labelA, underlineDeco, c00, c01, c10, c11],
    scaleOf: () => 1,
    secsInRow: (r) => colSecs.filter((s) => s.rowEl === (r === 0 ? r0 : r1)),
  };
  setupTableSlots(T, {
    isTableStructureGfx: () => false,
    tableGridObjs: [gridObj],
    outerDialogueObjs: [],
    nonTableSecs,
  });

  assert.equal(T.leftOfTableObjs.length, 1);
  assert.equal(T.leftOfTableObjs[0].id, 'a0');
  assert.equal(T.expandMode, 'right', 'table with left-side option label must expand right, never over A)');
  assert.equal(underlineDeco._cellCol, 1, 'underline deco anchored to col 1');
  assert.equal(underlineDeco._cellRow, 0, 'underline deco anchored to row 0');
});

test('fix84.5 (real MEB PDF if present): P22 has 5 unique diagrams & 0 poster white holes; P23 whisk diagram does not swallow Linda/Myra', async (t) => {
  const dir = 'F:/İndirilenler';
  if (!fs.existsSync(dir)) return t.skip('MEB PDF directory not present');
  const f = fs.readdirSync(dir).find((n) => /MEB.*SORULAR\.pdf$/i.test(n));
  if (!f) return t.skip('MEB PDF not present');
  await loadStd14().catch(() => {});
  const { doc } = await loadPdfLib(fs.readFileSync(path.join(dir, f)));
  const fc = new FontCache(doc.context);

  const an22 = analyzePage(doc, 21, fc);
  const diags22 = an22.seg.blocks.filter((b) => b._diagram && b.y < 320);
  const bp22 = an22.seg.blocks.find((b) => b.bw > 400 && b.y > 50 && b.y < 100);
  assert.equal(diags22.length, 5);
  assert.equal(bp22.parts[0].erase?.length || 0, 0);
  const emilyDiag = an22.seg.blocks.find((b) => b._diagram && b.y > 500);
  const emilyKeepTxt = (emilyDiag?.parts?.[0]?.keepG || []).map((i) => an22.seg.glyphs[i]?.uni || '').join('');
  assert.doesNotMatch(emilyKeepTxt, /48\./, 'standalone question number 48. outside Emily portrait must stay editable text');

  const an23 = analyzePage(doc, 22, fc);
  const b4 = an23.seg.blocks.find((b) => b._diagram && b.y > 400 && b.y < 520 && b.x < 120);
  assert.ok(b4 && b4.y >= 490, 'whisk diagram stays around y=493');
  const b4Txt = (b4.parts[0].keepG || []).map((i) => an23.seg.glyphs[i]?.uni || '').join('');
  assert.doesNotMatch(b4Txt, /Linda|Myra/i);
});

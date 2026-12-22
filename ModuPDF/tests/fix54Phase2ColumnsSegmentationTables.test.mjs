import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { detectColumnsFromBoxes, detectPageColumnsFromPage } from '../src/core/pageColumns.js';
import { alignBlocksOnPage } from '../src/model/alignOps.js';
import { buildAtoms } from '../src/engines/segmentation/atoms.js';
import { extractDiagramIslands } from '../src/engines/segmentation/diagramIslands.js';
import { groupRows } from '../src/engines/segmentation/cluster.js';
import { makePartSkipTest, assignGlyphs } from '../src/ui/workspace/glyphLayer.js';
import { splitBoxArea } from '../src/model/splitOps.js';

function findMebPdfPath() {
  const dir = 'F:\\İndirilenler';
  if (!existsSync(dir)) return null;
  const f = readdirSync(dir).find((n) => n.normalize('NFC') === 'MEB İNGİLİZCE SORULAR.pdf');
  return f ? join(dir, f) : null;
}
const MEB_PDF = findMebPdfPath();

const mkBlk = (id, x, y, bw, bh, extra = {}) => ({ id, x, y, bw, bh, s: 1, free: false, parts: [], ...extra });
const mkPage = (blocks, w = 595, h = 842) => ({ id: 'pg1', srcIndex: null, w, h, blocks, deleted: [], erase: [] });

test('fix54.1: detectColumnsFromBoxes detects 1, 2, and 3 columns (dividers and whitespace)', () => {
  // 1-column page
  const single = Array.from({ length: 8 }, (_, i) => ({ x0: 60, y0: 80 + i * 30, x1: 520, y1: 95 + i * 30 }));
  assert.equal(detectColumnsFromBoxes(single, 595, 842).count, 1);

  // 2-column whitespace-only
  const twoCol = [
    ...Array.from({ length: 5 }, (_, i) => ({ x0: 45, y0: 100 + i * 80, x1: 270, y1: 120 + i * 80 })),
    ...Array.from({ length: 5 }, (_, i) => ({ x0: 325, y0: 100 + i * 80, x1: 550, y1: 120 + i * 80 })),
  ];
  const r2 = detectColumnsFromBoxes(twoCol, 595, 842);
  assert.equal(r2.count, 2);
  assert.ok(r2.gutters[0].x0 >= 270 && r2.gutters[0].x1 <= 325);

  // 3-column with dividers
  const threeCol = [
    ...Array.from({ length: 3 }, (_, i) => ({ x0: 30, y0: 100 + i * 110, x1: 185, y1: 125 + i * 110 })),
    ...Array.from({ length: 3 }, (_, i) => ({ x0: 215, y0: 100 + i * 110, x1: 375, y1: 125 + i * 110 })),
    ...Array.from({ length: 3 }, (_, i) => ({ x0: 405, y0: 100 + i * 110, x1: 565, y1: 125 + i * 110 })),
  ];
  const divs = [
    { x0: 199, y0: 90, x1: 200, y1: 700 },
    { x0: 389, y0: 90, x1: 390, y1: 700 },
  ];
  const r3 = detectColumnsFromBoxes(threeCol, 595, 842, divs);
  assert.equal(r3.count, 3);
  assert.equal(r3.columns.length, 3);

  // 3-column whitespace-only
  const r3ws = detectColumnsFromBoxes(threeCol, 595, 842);
  assert.equal(r3ws.count, 3);
});

test('fix54.2: Ortala (centerPage) centers within block column on 2/3-col pages and page-wide for cross-column titles', () => {
  const leftColBlks = Array.from({ length: 5 }, (_, i) => mkBlk(`L${i}`, 40, 120 + i * 90, 210, 40));
  const rightColBlks = Array.from({ length: 5 }, (_, i) => mkBlk(`R${i}`, 330, 120 + i * 90, 210, 40));
  const target = mkBlk('T', 340, 600, 110, 40);
  const title = mkBlk('TITLE', 50, 40, 320, 30);
  const pg = mkPage([...leftColBlks, ...rightColBlks, target, title]);

  const cols = detectPageColumnsFromPage(pg);
  assert.equal(cols.count, 2);

  // Center T inside right column
  assert.equal(alignBlocksOnPage(pg, ['T'], 'centerPage'), true);
  const rc = cols.columns[1];
  const expectedTX = rc.x0 + (rc.x1 - rc.x0 - target.bw) * 0.5;
  assert.ok(Math.abs(target.x - expectedTX) < 1, `expected ${expectedTX}, got ${target.x}`);

  // Cross-column title centers across full page
  assert.equal(alignBlocksOnPage(pg, ['TITLE'], 'centerPage'), true);
  const expectedTitleX = (pg.w - title.bw) * 0.5;
  assert.ok(Math.abs(title.x - expectedTitleX) < 1, `expected ${expectedTitleX}, got ${title.x}`);
});

test('fix54.3: buildAtoms vertical table border (vRule) keeps outside label separate from table cell', () => {
  const geo = { width: 595, height: 842, M: [1, 0, 0, -1, 0, 842] };
  const mkGlyph = (ch, x0, x1, yTop) => ({
    uni: ch,
    size: 10,
    fillRgb: [0, 0, 0],
    ca: 1,
    Tr: 0,
    trm: [10, 0, 0, 10, x0, 842 - (yTop + 10)],
    bbox: { x0, y0: 842 - (yTop + 12), x1, y1: 842 - yTop },
  });
  const interp = {
    glyphs: [
      mkGlyph('A', 56, 62, 100),
      mkGlyph(')', 62, 66, 100),
      // 11pt gap with vertical table border at x=77
      mkGlyph('L', 79, 85, 100),
      mkGlyph('i', 85, 88, 100),
      mkGlyph('a', 88, 93, 100),
      mkGlyph('m', 93, 101, 100),
    ],
    items: [
      { kind: 'path', stroke: true, fill: false, bbox: { x0: 76.5, y0: 842 - 200, x1: 77.5, y1: 842 - 90 }, ca: 1, CA: 1 },
    ],
  };
  const { textAtoms } = buildAtoms(interp, geo);
  assert.equal(textAtoms.length, 2, 'vRule at x=77 must keep "A)" and "Liam" as 2 separate textAtoms');
  assert.equal(textAtoms[0].text.trim(), 'A)');
  assert.equal(textAtoms[1].text.trim(), 'Liam');
});

test('fix54.4: diagramIslands keeps separated islands apart, skips stacked prose boxes, and skips ruled tables', () => {
  const geo = { width: 595, height: 842 };
  const nid = (() => { let n = 0; return (p) => `${p}${++n}`; })();

  // A) Two separate circular diagrams 30pt apart with "C)" label near second one
  const g1 = { kind: 'path', fill: true, stroke: true, item: { nCurves: 6, nSub: 2 }, b: { x0: 60, y0: 100, x1: 160, y1: 200 }, area: 10000 };
  const g2 = { kind: 'path', fill: true, stroke: true, item: { nCurves: 6, nSub: 2 }, b: { x0: 60, y0: 235, x1: 160, y1: 335 }, area: 10000 };
  const lblC = { text: 'C)', size: 10, baseline: 245, b: { x0: 44, y0: 236, x1: 56, y1: 247 }, glyphs: [{ idx: 1, uni: 'C' }, { idx: 2, uni: ')' }] };
  const rA = extractDiagramIslands([lblC], [g1, g2], [g1, g2], geo, nid);
  assert.equal(rA.diagramBlocks.length, 2, 'disjoint diagrams must stay 2 separate blocks');

  // B) Stacked 4-line prose inside curvy speech bubble must NOT become _diagram
  const bubble = { kind: 'path', fill: false, stroke: true, item: { nCurves: 8, nSub: 4 }, b: { x0: 70, y0: 540, x1: 160, y1: 650 }, area: 9900 };
  const proseLines = [
    { text: 'Hi, Betty!', size: 10, baseline: 575, b: { x0: 80, y0: 565, x1: 130, y1: 576 }, glyphs: [] },
    { text: 'I am having a', size: 10, baseline: 587, b: { x0: 80, y0: 577, x1: 145, y1: 588 }, glyphs: [] },
    { text: 'party on Saturday', size: 10, baseline: 599, b: { x0: 80, y0: 589, x1: 150, y1: 600 }, glyphs: [] },
    { text: 'evening.', size: 10, baseline: 611, b: { x0: 80, y0: 601, x1: 125, y1: 612 }, glyphs: [] },
  ];
  const rB = extractDiagramIslands(proseLines, [bubble], [bubble], geo, nid);
  assert.equal(rB.diagramBlocks.length, 0, 'stacked 4-line prose box must stay editable text');

  // C) Straight-ruled table with time values must NOT trigger Pass B1 fraction-bar diagram
  const tblGfx = [
    { kind: 'path', stroke: true, b: { x0: 77, y0: 272, x1: 147, y1: 273 }, area: 70 },
    { kind: 'path', stroke: true, b: { x0: 77, y0: 292, x1: 147, y1: 293 }, area: 70 },
    { kind: 'path', stroke: true, b: { x0: 77, y0: 312, x1: 147, y1: 313 }, area: 70 },
    { kind: 'path', stroke: true, b: { x0: 77, y0: 272, x1: 78, y1: 313 }, area: 41 },
    { kind: 'path', stroke: true, b: { x0: 147, y0: 272, x1: 148, y1: 313 }, area: 41 },
  ];
  const tblTxt = [
    { text: '4:00 p.m.', size: 10, baseline: 286, b: { x0: 90, y0: 277, x1: 135, y1: 288 }, glyphs: [] },
    { text: '6:00 p.m.', size: 10, baseline: 306, b: { x0: 90, y0: 297, x1: 135, y1: 308 }, glyphs: [] },
  ];
  const rC = extractDiagramIslands(tblTxt, tblGfx, tblGfx, geo, nid);
  assert.equal(rC.diagramBlocks.length, 0, 'ruled table with times must not be captured as fraction diagram');

  // D) Real floating math fraction (x+1 / 2) IS still captured
  const fBar = { kind: 'path', stroke: true, b: { x0: 100, y0: 120, x1: 130, y1: 121 }, area: 30 };
  const fNum = { text: 'x+1', size: 10, baseline: 115, b: { x0: 104, y0: 106, x1: 124, y1: 117 }, glyphs: [] };
  const fDen = { text: '2', size: 10, baseline: 132, b: { x0: 112, y0: 123, x1: 118, y1: 134 }, glyphs: [] };
  const rD = extractDiagramIslands([fNum, fDen], [fBar], [fBar], geo, nid);
  assert.equal(rD.diagramBlocks.length, 1, 'real floating math fraction must still be captured');
});

test('fix54.5: makePartSkipTest excludes glyphs outside keepG when owned by overlapping text part', () => {
  const an = {
    M: [1, 0, 0, 1, 0, 0],
    interp: {
      glyphs: [
        { idx: 0, Tr: 0, x: 50, y: 50, ucx: 50, ucy: 50 },
        { idx: 1, Tr: 0, x: 100, y: 50, ucx: 100, ucy: 50 },
      ],
    },
  };
  const diagPart = { src: { x: 40, y: 40, w: 80, h: 40 }, diagram: true, keepG: [0] };
  const textPart = { src: { x: 40, y: 40, w: 80, h: 40 }, kind: 'box', editable: true };
  const skipPart = makePartSkipTest(an, [diagPart, textPart], 1);
  assert.ok(skipPart);
  const { own } = assignGlyphs({
    scale: 1,
    recs: [
      { m: [1, 0, 0, 1, 50, 50], d: 'M-2 -2 L2 -2 L2 2 L-2 2 Z' },
      { m: [1, 0, 0, 1, 100, 50], d: 'M-2 -2 L2 -2 L2 2 L-2 2 Z' },
    ],
  }, [diagPart, textPart], null, skipPart);
  assert.equal((own.get(diagPart) || []).length, 1, 'diagPart keeps only its keepG glyph');
  assert.equal((own.get(textPart) || []).length, 1, 'textPart receives non-keepG glyph');
});

test('fix54.6: groupRows respects column gutters and hGap > 36 cap', () => {
  const geo = { width: 595, height: 842 };
  const c1 = { members: [{ kind: 'path', b: { x0: 60, y0: 100, x1: 180, y1: 150 } }], b: { x0: 60, y0: 100, x1: 180, y1: 150 } };
  const c2 = { members: [{ kind: 'path', b: { x0: 225, y0: 100, x1: 345, y1: 150 } }], b: { x0: 225, y0: 100, x1: 345, y1: 150 } };
  assert.equal(groupRows([c1, c2], geo).length, 2, '45pt horizontal gap must stay 2 rows');
  const c3 = { members: [{ kind: 'path', b: { x0: 190, y0: 100, x1: 210, y1: 150 } }], b: { x0: 190, y0: 100, x1: 210, y1: 150 } };
  assert.equal(groupRows([c1, c3], geo, { gutters: [{ x0: 182, x1: 188, mid: 185 }] }).length, 2, 'column gutter must block row merge');
});

test('fix54.7: splitBoxArea snaps top/bottom box edges between text lines via snapCut', () => {
  const blk = {
    id: 'b1', kind: 'text', x: 50, y: 100, s: 1, bw: 200, bh: 80,
    parts: [{ id: 'p1', src: { x: 50, y: 100, w: 200, h: 80 }, dx: 0, dy: 0, dw: 200, dh: 80, kind: 'text', editable: true }],
  };
  const page = { ...mkPage([blk]), srcIndex: 0 };
  const session = {
    analysis: () => ({
      atoms: { gfx: [] },
      seg: {
        glyphs: [],
        textAtoms: [
          { b: { x0: 60, y0: 110, x1: 200, y1: 122 }, glyphs: [{ idx: 1, uni: 'A', b: { x0: 60, y0: 110, x1: 70, y1: 122 } }] },
          { b: { x0: 60, y0: 136, x1: 200, y1: 148 }, glyphs: [{ idx: 2, uni: 'B', b: { x0: 60, y0: 136, x1: 70, y1: 148 } }] },
          { b: { x0: 60, y0: 162, x1: 200, y1: 174 }, glyphs: [{ idx: 3, uni: 'C', b: { x0: 60, y0: 162, x1: 70, y1: 174 } }] },
        ],
      },
    }),
  };
  // Cut box cuts slightly through line 2 (y=138..166) -> should snap top to ~129 (mid 122..136) and bottom to ~155 or 175
  const res = splitBoxArea(page, { x: 50, y: 140, w: 200, h: 25 }, session);
  assert.equal(res.ok, true);
  const ext = page.blocks.find((b) => b.id === res.extractedId);
  assert.ok(ext);
  // Top edge snapped to gap midpoint (~129) rather than cutting mid-line at 140
  assert.ok(ext.y < 134, `expected snapped top < 134, got ${ext.y}`);
});

test('fix54.8: real PDF (MEB INGILIZCE SORULAR) verifies columns, pie charts, 1-2-3-4-5, tables, and vRule', { skip: !MEB_PDF }, async () => {
  const bytes = new Uint8Array(readFileSync(MEB_PDF));
  const { doc } = await loadPdfLib(bytes);
  const std14 = await loadStd14();
  const fc = new FontCache(doc.context, std14);

  // P4: 2-column detection
  const an4 = analyzePage(doc, 3, fc);
  assert.equal(detectPageColumnsFromPage({ w: an4.geo.width, h: an4.geo.height, blocks: an4.seg.blocks }).count, 2);

  // P5: 4 separate pie charts (none > 200pt tall fusing A+C or B+D)
  const an5 = analyzePage(doc, 4, fc);
  const tallPie = an5.seg.blocks.filter((b) => b._diagram && b.bh > 200);
  assert.equal(tallPie.length, 0, 'P5 pie charts A/C and B/D must not fuse');

  // P7: 1-2-3-4-5 box (y=530..670) is NOT locked diagram
  const an7 = analyzePage(doc, 6, fc);
  const locked7 = an7.seg.blocks.filter((b) => b._diagram && b.y >= 520 && b.y <= 670);
  assert.equal(locked7.length, 0, 'P7 1-2-3-4-5 prose box must stay editable text');

  // P8: purple table (132,136) is NOT captured as _diagram
  const an8 = analyzePage(doc, 7, fc);
  const diag8 = an8.seg.blocks.filter((b) => b._diagram && b.y >= 120 && b.y <= 245);
  assert.equal(diag8.length, 0, 'P8 purple table must not be _diagram');

  // P9 & P20: side-by-side tables/cards stay separate per column (no >320pt fused block in y=180..410 / y=435..700)
  const an9 = analyzePage(doc, 8, fc);
  assert.equal(an9.seg.blocks.filter((b) => b.y >= 180 && b.y <= 410 && b.bw > 280).length, 0, 'P9 A/B and C/D must stay separate');
  const an20 = analyzePage(doc, 19, fc);
  assert.equal(an20.seg.blocks.filter((b) => b.y >= 435 && b.y <= 700 && b.bw > 280).length, 0, 'P20 A/B and C/D must stay separate');

  // P12: 4 Name/Time tables are NOT _diagram
  const an12 = analyzePage(doc, 11, fc);
  const diag12 = an12.seg.blocks.filter((b) => b._diagram && b.y >= 260 && b.y <= 680);
  assert.equal(diag12.length, 0, 'P12 Name/Time tables must not be _diagram');

  // P24: A)/B)/C)/D) outside table are NOT fused with Liam/Sophia/Oliver
  const an24 = analyzePage(doc, 23, fc);
  const fused24 = an24.seg.textAtoms.filter((l) => /^[A-D]\)\s+(?:Liam|Sophia|Oliver)/.test(l.text.trim()));
  assert.equal(fused24.length, 0, 'P24 A)/B)/C)/D) labels must stay separate from table cells');
});

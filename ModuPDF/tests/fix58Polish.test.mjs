import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { History, snapshotPage } from '../src/core/history.js';
import { Controller } from '../src/core/controller.js';
import { ImageStore, useImageStore, putImage, collectSessionImageIds } from '../src/core/imageStore.js';
import { selectBlocksOrCutout, punchOriginRect, updateScanHoleFill } from '../src/engines/image/scanRegionOps.js';
import { planMagnetMove, applyMovePlan } from '../src/model/clamp.js';
import { cascadeDown } from '../src/core/magnetFlow.js';
import { classifyPageTier } from '../src/engines/story/pageModes.js';
import { splitPieces } from '../src/engines/story/storySplit.js';
import { buildTextEntry } from '../src/engines/story/storyTextEntries.js';
import { orderGroupParts, absorbTableCellParts } from '../src/engines/segmentation/blockMerges.js';
import { buildAtoms } from '../src/engines/segmentation/atoms.js';
import { detectLineStacks, relayoutLineStack } from '../src/ui/modals/ae/aeLineStack.js';
import { sortSectionsByRowBand } from '../src/ui/modals/areaEditorObjects.js';
import {
  insertCellFillRow, insertCellFillCol, deleteCellFillRow, deleteCellFillCol,
  swapCellFillCols, buildTableStyleProps, cellFill,
} from '../src/core/tableStyle.js';
import { extractGridTable } from '../src/engines/text/textModelTables.js';

function makeBus() {
  const events = [];
  return { events, emit(ev, data) { events.push({ ev, data }); } };
}

test('fix58.1 (Q4): _pruneImages preserves undoStack/redoStack and multi-entry state Maps + setScanHoleFill undo', () => {
  const store = new ImageStore();
  useImageStore(store);
  const idActive = putImage('data:image/png;base64,ACTIVE');
  const idUndo = putImage('data:image/png;base64,UNDO_ONLY');
  const idMulti = putImage('data:image/png;base64,MULTI_ONLY');
  const idOrphan = putImage('data:image/png;base64,ORPHAN');

  const p0 = {
    id: 'p0', srcIndex: 0, w: 595, h: 842, _pageMode: 'safePatch', _modeEpoch: 1,
    blocks: [{ id: 'b1', x: 20, y: 20, bw: 80, bh: 40, s: 1, free: true, parts: [], inserted: { type: 'image', imgId: idActive } }],
    deleted: [], erase: [], keepOriginal: [], whiteBg: false, version: 1,
  };
  p0.initial = snapshotPage(p0);
  const hist = new History();
  hist.push({
    type: 'page', pageId: 'p0', mode: 'safePatch', modeEpoch: 1,
    before: { blocks: [{ id: 'bOld', inserted: { type: 'image', imgId: idUndo } }], deleted: [], erase: [] },
    after: { blocks: p0.blocks, deleted: [], erase: [] },
  });
  hist.push({
    type: 'multi', pageId: 'p0', mode: 'safePatch', modeEpoch: 1,
    before: { order: [p0], states: new Map([['p0', { blocks: [{ id: 'bM', inserted: { type: 'image', imgId: idMulti } }], deleted: [], erase: [] }]]) },
    after: { order: [p0], states: new Map([['p0', { blocks: p0.blocks, deleted: [], erase: [] }]]) },
  });
  const session = {
    pages: [p0], history: hist, images: store, selection: { pageId: null, ids: new Set() },
    ensurePage() {}, pageById(id) { return this.pages.find((p) => p.id === id); },
  };
  const bus = makeBus();
  const ctrl = new Controller(session, bus);

  const keep = collectSessionImageIds(session);
  assert.ok(keep.has(idActive));
  assert.ok(keep.has(idUndo));
  assert.ok(keep.has(idMulti));
  assert.ok(!keep.has(idOrphan));

  ctrl._pruneImages();
  assert.ok(store.get(idActive));
  assert.ok(store.get(idUndo));
  assert.ok(store.get(idMulti));
  assert.equal(store.get(idOrphan), '');

  // Paint-mode origin punch -> white default -> live color change -> Ctrl+Z reverts color cleanly
  const cutout = {
    id: 'bCut', x: 100, y: 100, bw: 60, bh: 40, s: 1, free: true, _scanCutout: true,
    _scanOrigin: { x: 100, y: 100, w: 60, h: 40, unpunched: true },
    parts: [], inserted: { type: 'image', imgId: idActive },
  };
  p0.blocks.push(cutout);
  assert.ok(ctrl.move(p0, ['bCut'], 80, 40));
  const punchedEv = bus.events.find((e) => e.ev === 'scan:holePunched');
  assert.ok(punchedEv, 'moving unpunched cutout emits scan:holePunched');
  const holeId = punchedEv.data.holeId;
  assert.equal(p0.erase.find((e) => e._scanHoleId === holeId)?.mode, 'transparent');

  assert.ok(ctrl.setScanHoleFill(p0, holeId, { type: 'solid', c: [220, 240, 255] }));
  assert.deepEqual(p0.erase.find((e) => e._scanHoleId === holeId)?.fill?.c, [220, 240, 255]);

  assert.ok(ctrl.undo(p0));
  assert.equal(p0.erase.find((e) => e._scanHoleId === holeId)?.mode, 'transparent');
  assert.equal(p0.erase.find((e) => e._scanHoleId === holeId)?.fill, undefined);
  assert.ok(p0._repaintSeq >= 1);
});

test('fix58.2 (Q5): selectBlocksOrCutout distinguishes edge graze vs intentional block selection, punchOriginRect white + updateScanHoleFill', () => {
  const page = {
    id: 'p1', srcIndex: 0, w: 595, h: 842, _pageMode: 'safePatch',
    blocks: [
      { id: 'bg', x: 0, y: 0, bw: 595, bh: 842, s: 1, _ghostBg: true, parts: [], inserted: { type: 'image', imgId: 'g1' } },
      { id: 'c1', x: 100, y: 100, bw: 100, bh: 80, s: 1, free: true, _scanCutout: true, parts: [] },
    ],
    erase: [], deleted: [],
  };
  const session = { pages: [page] };
  // 2px graze on c1's right edge while selecting a large empty area beside it -> extract!
  const graze = selectBlocksOrCutout(session, page, { x: 198, y: 100, w: 120, h: 80 });
  assert.equal(graze.mode, 'extract');

  // Substantial overlap over c1 -> select c1, never rip background!
  const cover = selectBlocksOrCutout(session, page, { x: 110, y: 105, w: 80, h: 70 });
  assert.equal(cover.mode, 'select');
  assert.deepEqual(cover.ids, ['c1']);

  assert.strictEqual(punchOriginRect(page, { x: 50, y: 50, w: 40, h: 30 }, session), true);
  const holeId = page.erase[0]._scanHoleId;
  assert.equal(page.erase[0].mode, 'transparent');
  assert.ok(updateScanHoleFill(page, holeId, { type: 'solid', c: [120, 180, 200] }));
  assert.deepEqual(page.erase[0].fill.c, [120, 180, 200]);
  assert.deepEqual(page.blocks[0].erase[0].fill.c, [120, 180, 200]);
});

test('fix58.3 (Q1, Q2, Img 10): Magnet never creeps onto non-free blocks, jumps past blocked obstacle into open space, reuses _spillPage', () => {
  // Img 10: repeated downward pushes against pinned/bottom-clamped block must NEVER overlap it
  const page = {
    id: 'p0', srcIndex: 0, w: 595, h: 842,
    blocks: [
      { id: 'a', x: 40, y: 600, bw: 200, bh: 80, s: 1, parts: [] },
      { id: 'b', x: 40, y: 740, bw: 200, bh: 85, s: 1, parts: [] },
    ],
  };
  for (let tryN = 0; tryN < 4; tryN++) {
    const plan = planMagnetMove(page, ['a'], 0, 140);
    applyMovePlan(page, ['a'], plan);
    const a = page.blocks[0], b = page.blocks[1];
    assert.ok(a.y + a.bh <= b.y + 0.1, `try ${tryN + 1}: block a (${a.y + a.bh}) must not overlap b (${b.y})`);
  }

  // Q1: geometry-based jump-over when a pinned tall block blocks push but clear space exists past it
  const pageJump = {
    id: 'pJ', srcIndex: 0, w: 595, h: 842,
    blocks: [
      { id: 'a', x: 40, y: 60, bw: 160, bh: 50, s: 1, parts: [] },
      { id: 'wall', x: 40, y: 140, bw: 520, bh: 220, s: 1, parts: [] }, // wide -> pinned
    ],
  };
  const jumpPlan = planMagnetMove(pageJump, ['a'], 0, 340); // target y=400 (past wall bottom 360)
  assert.ok(jumpPlan.dy >= 300, `expected jump past wall, got dy=${jumpPlan.dy}`);
  assert.equal(jumpPlan.shifts.size, 0);

  // Q2: 2nd overflow reuses existing _spillPage, prepends at top, pushes 1st spilled block down
  const pSrc = {
    id: 'src', srcIndex: 0, w: 595, h: 842,
    blocks: [
      { id: 'b1', x: 40, y: 760, bw: 200, bh: 100, s: 1, parts: [] },
      { id: 'b2', x: 40, y: 700, bw: 200, bh: 50, s: 1, parts: [] },
    ],
    deleted: [], erase: [], whiteBg: false, version: 1,
  };
  const pReal2 = { id: 'real2', srcIndex: 1, w: 595, h: 842, blocks: [], deleted: [], erase: [], whiteBg: false, version: 1 };
  const s = { pages: [pSrc, pReal2], ensurePage() {} };
  assert.equal(cascadeDown(s, pSrc, () => {}, { usePageBottom: true }), true);
  assert.equal(s.pages.length, 3);
  const spill = s.pages[1];
  assert.equal(spill.srcIndex, null);
  assert.equal(spill._spillPage, true);
  assert.deepEqual(spill.blocks.map((b) => b.id), ['b1']);

  // Push b2 past bottom of pSrc -> MUST reuse `spill` (still 3 pages!), b2 at top, b1 shifted down!
  pSrc.blocks[0].y = 750;
  pSrc.blocks[0].bh = 100;
  assert.equal(cascadeDown(s, pSrc, () => {}, { usePageBottom: true }), true);
  assert.equal(s.pages.length, 3, '2nd overflow must reuse existing _spillPage instead of creating a 2nd blank page');
  const b2OnSpill = spill.blocks.find((b) => b.id === 'b2');
  const b1OnSpill = spill.blocks.find((b) => b.id === 'b1');
  assert.ok(b2OnSpill && b1OnSpill);
  assert.ok(b2OnSpill.y < b1OnSpill.y, 'newly spilled b2 goes to top of spill page above previous b1');
  assert.ok(b2OnSpill.y + b2OnSpill.bh <= b1OnSpill.y, 'b1 shifted cleanly below b2 without overlap');
});

test('fix58.4 (Img 4, 5, 13): orderGroupParts puts thin rules behind, splitPieces keeps 1pt column divider, buildTextEntry preserves left list alignment', async () => {
  // Img 4: footer thin pink rule behind logo/number/text
  const ordered = orderGroupParts([
    { id: 'logo', kind: 'graphic', editable: false, src: { x: 20, y: 800, w: 43, h: 23 } },
    { id: 'num', kind: 'box', editable: true, src: { x: 250, y: 800, w: 43, h: 22 } },
    { id: 'rule', kind: 'graphic', editable: false, src: { x: 20, y: 811, w: 516, h: 3 } },
  ]);
  assert.equal(ordered[0].id, 'rule');

  // Img 5: 1-2pt wide vertical column divider preserved by splitPieces
  const pw = 100, ph = 120;
  const rgba = new Uint8Array(pw * ph * 4);
  for (let y = 10; y < 110; y++) {
    const i = (y * pw + 50) * 4;
    rgba[i] = 220; rgba[i + 1] = 117; rgba[i + 2] = 173; rgba[i + 3] = 255;
  }
  const seg = splitPieces(rgba, pw, ph, pw, ph, {
    objs: [{ kind: 'path', b: { x0: 50, y0: 10, x1: 51, y1: 110 }, op: 1, fill: false, stroke: true, lw: 1, rgb: [220, 117, 173] }],
  });
  assert.ok(seg.islands.some((isl) => isl.h >= 80 && isl.w <= 4), 'thin 1pt vertical divider must survive splitPieces');

  // Img 13: left-aligned numbered list inside an enclosure keeps align='left'
  const enc = {
    box: { fc: '#ffffff', bc: '#000000', bw: 1, shape: 'round' },
    bodyRect: { x: 50, y: 50, w: 300, h: 120 },
    containerRect: { x: 50, y: 50, w: 300, h: 120 },
  };
  const group = {
    size: 12, color: '#000000', align: 'left', lineStep: 16, maxW: 280,
    b: { x0: 60, y0: 60, x1: 240, y1: 140 },
    glyphs: [],
    rawLines: [
      { text: '1 - Friendship', b: { x0: 60, y0: 60, x1: 140, y1: 74 }, baseline: 72 },
      { text: '2 - Teen Life', b: { x0: 60, y0: 80, x1: 135, y1: 94 }, baseline: 92 },
      { text: '3 - In the kitchen', b: { x0: 60, y0: 100, x1: 170, y1: 114 }, baseline: 112 },
    ],
    paras: [{ text: '1 - Friendship' }, { text: '2 - Teen Life' }, { text: '3 - In the kitchen' }],
  };
  const entry = await buildTextEntry(group, enc, { w: 595, h: 842 }, false);
  assert.equal((entry.block?.inserted || entry.inserted || entry).align, 'left');
});

test('fix58.5 (Img 2, 6, 8, 9, 11): dialogue rejoin, table cell absorption, line stack split, heading order, and cellFills insert blending', () => {
  // Img 2: buildAtoms rejoins same-baseline "Tina" + ":Hello..." across 23pt tab gap
  const mkGlyph = (uni, x0, x1, by) => ({
    uni, space: uni === ' ', bbox: { x0, y0: by - 10, x1, y1: by },
    trm: [10, 0, 0, 10, x0, by], font: { baseFont: 'Carlito', style: { weight: 400 } },
    fill: { op: 'g', args: [0] }, paintSeq: 1,
  });
  const glyphs = [
    mkGlyph('T', 55, 61, 560), mkGlyph('i', 61, 64, 560), mkGlyph('n', 64, 70, 560), mkGlyph('a', 70, 75, 560),
    mkGlyph(':', 98, 101, 560), mkGlyph('H', 102, 109, 560), mkGlyph('i', 109, 112, 560),
  ];
  const atoms = buildAtoms({ glyphs, items: [] }, { width: 595, height: 842, M: [1, 0, 0, 1, 0, 0] });
  assert.equal(atoms.textAtoms.length, 1);
  assert.equal(atoms.textAtoms[0].text, 'Tina:Hi');

  // Img 8 & 12: absorbTableCellParts merges overlapping interior text parts into ruled-grid host
  const tblGfx = [
    { kind: 'path', stroke: true, b: { x0: 80, y0: 240, x1: 270, y1: 241 } },
    { kind: 'path', stroke: true, b: { x0: 80, y0: 270, x1: 270, y1: 271 } },
    { kind: 'path', stroke: true, b: { x0: 80, y0: 300, x1: 270, y1: 301 } },
    { kind: 'path', stroke: true, b: { x0: 80, y0: 240, x1: 81, y1: 300 } },
    { kind: 'path', stroke: true, b: { x0: 150, y0: 240, x1: 151, y1: 300 } },
    { kind: 'path', stroke: true, b: { x0: 270, y0: 240, x1: 271, y1: 300 } },
  ];
  const blks = [{
    id: 'tbl', kind: 'group', x: 80, y: 240, bw: 190, bh: 60,
    parts: [
      { id: 'host', kind: 'box', editable: true, src: { x: 80, y: 240, w: 190, h: 60 }, dx: 0, dy: 0, dw: 190, dh: 60 },
      { id: 'c1', kind: 'text', editable: true, src: { x: 155, y: 245, w: 60, h: 15 }, dx: 75, dy: 5, dw: 60, dh: 15 },
      { id: 'c2', kind: 'text', editable: true, src: { x: 90, y: 275, w: 40, h: 15 }, dx: 10, dy: 35, dw: 40, dh: 15 },
    ],
  }];
  absorbTableCellParts(blks, tblGfx);
  assert.equal(blks[0].parts.length, 1);
  assert.equal(blks[0].parts[0].id, 'host');

  // Img 6: detectLineStacks isolates [A..D] even when a heading sits 24pt above A)
  const mkLineObj = (id, y) => ({ id, type: 'text', origLines: 1, x: 55, y, w: 150, h: 14, _base: { x: 55, y, w: 150, h: 14 } });
  const heading = mkLineObj('q', 100);
  const optA = mkLineObj('a', 124), optB = mkLineObj('b', 138), optC = mkLineObj('c', 152), optD = mkLineObj('d', 166);
  const stacks = detectLineStacks([heading, optA, optB, optC, optD]);
  assert.equal(stacks.length, 1);
  assert.deepEqual(stacks[0].map((o) => o.id), ['a', 'b', 'c', 'd']);
  const secs = [optA, optB, optC, optD].map((o) => ({
    o,
    model: { paras: [{ text: o.id, st: [] }] },
    ed: { value: () => [{ text: o.id, st: [{ a: 0, b: 1, s: { ls: 4 } }] }] },
  }));
  assert.equal(relayoutLineStack(stacks[0], secs, () => 1, null), true);
  assert.equal(optB.y, 142);
  assert.equal(optD.y, 178);

  // Img 11: centered heading directly above left-aligned bullet stays ABOVE it
  const headingSec = { x: 140, y: 100, _h: 11, model: { text: 'Alice' } };
  const bulletSec = { x: 60, y: 112, _h: 11, model: { text: '• Fond of classical music' } };
  const sorted = sortSectionsByRowBand([bulletSec, headingSec]);
  assert.equal(sorted[0].model.text, 'Alice');
  assert.equal(sorted[1].model.text, '• Fond of classical music');

  // Img 9: cellFills preserves per-column colors on row insert & blends on col insert
  const green = [200, 240, 200], pink = [250, 200, 220];
  const cf = [
    [green.slice(), pink.slice()],
    [green.slice(), pink.slice()],
  ];
  insertCellFillRow(cf, 1);
  assert.equal(cf.length, 3);
  assert.deepEqual(cf[2], [green, pink]);
  insertCellFillCol(cf, 0); // between green and pink -> midpoint [225, 220, 210]
  assert.deepEqual(cf[0][1], [225, 220, 210]);
  insertCellFillCol(cf, 2); // far right -> lighter tint of pink
  assert.deepEqual(cf[0][3], [252, 219, 232]);
  swapCellFillCols(cf, 0, 2);
  assert.deepEqual(cf[0][0], pink);
  deleteCellFillCol(cf, 1);
  deleteCellFillRow(cf, 2);
  assert.equal(cf.length, 2);
  assert.equal(cf[0].length, 3);
  const props = buildTableStyleProps(null, 'orijinal', { cellFills: cf, bodyBg: [255, 255, 255] });
  assert.deepEqual(cellFill(null, 'orijinal', 0, 0, props.origPalette), pink);
});

const dir = 'F:/İndirilenler';
const mebName = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => /MEB.*NG.*L.*ZCE/i.test(f)) : null;
const mebPath = mebName ? path.join(dir, mebName) : null;

test('fix58.6 (real MEB PDF): P2 dialogue & footer order, P3/P4 modular, P6 & P14 clean 1-part tables', { skip: !mebPath }, async () => {
  const doc = await PDFDocument.load(new Uint8Array(fs.readFileSync(mebPath)), { ignoreEncryption: true });
  const fc = new FontCache(doc.context);

  const a2 = analyzePage(doc, 1, fc);
  assert.ok(a2.seg.textAtoms.some((l) => /^Tina:Hello, Rachel/i.test(l.text)));
  const foot2 = a2.seg.blocks.find((b) => b.y > 700 && b.bw > 400);
  assert.ok(foot2 && foot2.parts[0].dw > 400 && foot2.parts[0].dh <= 8, 'footer pink rule must be first (bottom layer)');

  const a3 = analyzePage(doc, 2, fc);
  const a4 = analyzePage(doc, 3, fc);
  assert.equal(classifyPageTier(a3).tier, 'modular');
  assert.equal(classifyPageTier(a4).tier, 'modular');

  const a6 = analyzePage(doc, 5, fc);
  const wpTables = a6.seg.blocks.filter((b) => {
    const ls = a6.seg.textAtoms.filter((t) => (t.b.x0 + t.b.x1) / 2 >= b.x - 1 && (t.b.x0 + t.b.x1) / 2 <= b.x + b.bw + 1 && (t.b.y0 + t.b.y1) / 2 >= b.y - 1 && (t.b.y0 + t.b.y1) / 2 <= b.y + b.bh + 1);
    return /Weekend Plan/i.test(ls.map((l) => l.text).join(' ')) && b.bh > 60;
  });
  assert.equal(wpTables.length, 4);
  for (const tb of wpTables) {
    assert.equal(tb.parts.length, 1);
    const ls = a6.seg.textAtoms.filter((t) => (t.b.x0 + t.b.x1) / 2 >= tb.x - 1 && (t.b.x0 + t.b.x1) / 2 <= tb.x + tb.bw + 1 && (t.b.y0 + t.b.y1) / 2 >= tb.y - 1 && (t.b.y0 + t.b.y1) / 2 <= tb.y + tb.bh + 1);
    const g = extractGridTable(a6, tb.parts[0], ls);
    assert.equal(g.cells.length, 10);
    assert.equal(g.irregular, false);
  }
});

test('fix58.7: interactions.js imports every scanRegionOps helper it invokes (no ReferenceError on left-click)', () => {
  const src = fs.readFileSync('src/ui/workspace/interactions.js', 'utf8');
  for (const sym of ['isFullPageScanBlock', 'isFlatScanPage', 'canExtractGhostRegion', 'selectBlocksOrCutout']) {
    const imp = new RegExp(`import\\s*\\{[^}]*\\b${sym}\\b[^}]*\\}`).test(src);
    assert.ok(imp, `interactions.js must import ${sym}`);
  }
});

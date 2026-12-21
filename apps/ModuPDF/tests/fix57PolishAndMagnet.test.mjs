import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { extractWatermarks } from '../src/engines/segmentation/watermarks.js';
import { extractStoryTextGroups, buildTextEntry } from '../src/engines/story/storyConvert.js';
import { dropClippedAway } from '../src/engines/render/glyphGeom.js';
import { isCaptureActive } from '../src/engines/render/glyphCapture.js';
import { alignBlocksOnPage } from '../src/model/alignOps.js';
import { mergeBlocks, ungroupBlock } from '../src/model/blockOps.js';
import { decomposeBlocks } from '../src/core/areaObjects.js';
import { sortSectionsByRowBand } from '../src/ui/modals/areaEditorObjects.js';
import { lineListMarker } from '../src/engines/text/textModelTables.js';
import { buildTextModel } from '../src/engines/text/textModel.js';
import { planMagnetMove, applyMovePlan } from '../src/model/clamp.js';
import { cascadeDown } from '../src/core/magnetFlow.js';
import { Controller } from '../src/core/controller.js';
import { History, snapshotPage } from '../src/core/history.js';

function findMebPdfPath() {
  const dir = 'F:\\İndirilenler';
  if (!existsSync(dir)) return null;
  const f = readdirSync(dir).find((n) => n.normalize('NFC') === 'MEB İNGİLİZCE SORULAR.pdf');
  return f ? join(dir, f) : null;
}
const MEB_PDF = findMebPdfPath();

const mkBlk = (id, x, y, bw, bh, extra = {}) => ({ id, x, y, bw, bh, s: 1, free: false, parts: [], ...extra });
const mkPage = (blocks, w = 595, h = 842) => ({ id: 'pg1', srcIndex: null, w, h, blocks, deleted: [], erase: [] });

test('fix57.1: universal paint-order occlusion drops glyphs/graphics hidden behind a later opaque cover fill', async () => {
  await loadStd14().catch(() => null);
  const pdf = await PDFDocument.create();
  const pg = pdf.addPage([550, 780]);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  // Old underlying template text & badge drawn first
  pg.drawRectangle({ x: 20, y: 710, width: 120, height: 40, color: rgb(0.2, 0.4, 0.8) });
  pg.drawText('OLD TEMPLATE HEADER', { x: 25, y: 725, size: 14, font, color: rgb(0, 0, 0) });
  // Later opaque full-page cover fill covering the old template completely
  pg.drawRectangle({ x: 0, y: 0, width: 550, height: 780, color: rgb(0.93, 0.7, 0.82) });
  // Visible foreground cover text drawn AFTER the opaque cover fill
  pg.drawText('VISIBLE COVER TITLE', { x: 140, y: 400, size: 22, font, color: rgb(0.1, 0.1, 0.1) });

  const { doc } = await loadPdfLib(await pdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));

  const texts = an.seg.textAtoms.map((l) => l.text);
  assert.ok(texts.some((t) => t.includes('VISIBLE COVER TITLE')), 'foreground cover text must stay visible');
  assert.ok(!texts.some((t) => t.includes('OLD TEMPLATE HEADER')), 'occluded text must be dropped from textAtoms');
  assert.equal(an.atoms.gfx.length, 0, 'occluded underlying graphic rectangle must be dropped from gfx');

  const storyGroups = extractStoryTextGroups(an).map((g) => g.paras.map((p) => p.text).join(' '));
  assert.ok(storyGroups.some((t) => t.includes('VISIBLE COVER TITLE')));
  assert.ok(!storyGroups.some((t) => t.includes('OLD TEMPLATE HEADER')), 'occluded text must not leak into Story Mode');

  // dropClippedAway must also drop occluded glyphs from live SVG layer
  const occludedG = an.interp.glyphs.find((g) => g._occluded);
  const visibleG = an.interp.glyphs.find((g) => !g._occluded && g.uni && g.uni.trim());
  assert.ok(occludedG && visibleG);
  const M = an.M;
  const toRec = (g) => ({
    d: 'M0 0L1 1',
    m: [1, 0, 0, 1, M[0] * g.x + M[2] * g.y + M[4], M[1] * g.x + M[3] * g.y + M[5]],
  });
  const filtered = dropClippedAway({ scale: 1, recs: [toRec(occludedG), toRec(visibleG)] }, an);
  assert.equal(filtered.recs.length, 1, 'occluded glyph record must be dropped from live glyph layer');
});

test('fix57.2: extractWatermarks ignores translucent card drop-shadows covered by a later opaque card/shading', () => {
  const geo = { width: 595, height: 842 };
  const textAtoms = [
    { text: 'Notebook line 1', rgb: [20, 20, 20], size: 11, b: { x0: 80, y0: 400, x1: 210, y1: 412 }, glyphs: [{ idx: 1, space: false, uni: 'N' }, { idx: 2, space: false, uni: 'o' }, { idx: 3, space: false, uni: 't' }] },
  ];
  const shadow = {
    kind: 'path', fill: true, stroke: false, ca: 0.25, rgb: [190, 190, 190],
    b: { x0: 64, y0: 369, x1: 243, y1: 511 }, area: 179 * 142,
    item: { kind: 'path', fill: true, nSub: 17, ca: 0.25, paintSeq: 10 },
  };
  const card = {
    kind: 'shading', fill: true, stroke: false, ca: 1,
    b: { x0: 66, y0: 371, x1: 235, y1: 504 }, area: 169 * 133,
    item: { kind: 'shading', fill: true, ca: 1, paintSeq: 50 },
  };
  const res = extractWatermarks(textAtoms, [shadow, card], geo);
  assert.equal(res.wmBlocks.length, 0, 'card drop-shadow under an opaque card must not become a watermark block');
  assert.equal(res.gfx.length, 2, 'shadow and card stay together in gfx for normal clustering');
});

test('fix57.2b: real MEB PDF p1 has no occluded template text and p4 spiral notebook has no detached shadow block', { skip: !MEB_PDF }, async () => {
  const bytes = new Uint8Array(readFileSync(MEB_PDF));
  const { doc } = await loadPdfLib(bytes);
  const fc = new FontCache(doc.context, await loadStd14());
  const an1 = analyzePage(doc, 0, fc);
  const p1Story = extractStoryTextGroups(an1).flatMap((g) => g.paras.map((p) => p.text));
  assert.equal(p1Story.filter((t) => t === 'İNGİLİZCE').length, 1, 'hidden template İNGİLİZCE must not duplicate');
  assert.equal(p1Story.filter((t) => t === '8').length, 1, 'hidden template 8 must not duplicate');

  const an4 = analyzePage(doc, 3, fc);
  const nbBlocks = an4.seg.blocks.filter((b) => b.x >= 50 && b.x <= 100 && b.y >= 350 && b.y <= 520);
  assert.equal(nbBlocks.length, 1, 'spiral notebook card and its shadow must fuse into one single block');
  assert.equal(nbBlocks[0].kind, 'box');
});

test('fix57.3: colAlign, rowAlign, and equalizeGrid handle stray singletons and single-column size equalization', () => {
  // Görsel 2: B, C in col 1 and stray D in col 2 -> colAlign collapses all 3 into one column
  const b = mkBlk('b', 80, 100, 120, 70);
  const c = mkBlk('c', 85, 210, 120, 70);
  const d = mkBlk('d', 300, 320, 120, 70);
  const pg1 = mkPage([b, c, d]);
  assert.equal(alignBlocksOnPage(pg1, ['b', 'c', 'd'], 'colAlign'), true);
  assert.ok(Math.abs(b.x - c.x) < 0.5 && Math.abs(b.x - d.x) < 0.5, 'all 3 blocks must align to one column');

  // Genuine 2x2 grid keeps 2 distinct columns
  const g1 = mkBlk('g1', 60, 100, 110, 60), g2 = mkBlk('g2', 70, 200, 110, 60);
  const g3 = mkBlk('g3', 310, 100, 110, 60), g4 = mkBlk('g4', 320, 200, 110, 60);
  const pgGrid = mkPage([g1, g2, g3, g4]);
  assert.equal(alignBlocksOnPage(pgGrid, ['g1', 'g2', 'g3', 'g4'], 'colAlign'), true);
  assert.ok(Math.abs(g1.x - g2.x) < 0.5 && Math.abs(g3.x - g4.x) < 0.5 && g3.x > g1.x + 150);

  // Symmetric rowAlign: 2 on row 1 + stray 3rd lower -> all 3 collapse onto one row
  const r1 = mkBlk('r1', 60, 100, 100, 50), r2 = mkBlk('r2', 200, 105, 100, 50), r3 = mkBlk('r3', 340, 220, 100, 50);
  const pgRow = mkPage([r1, r2, r3]);
  assert.equal(alignBlocksOnPage(pgRow, ['r1', 'r2', 'r3'], 'rowAlign'), true);
  assert.ok(Math.abs(r1.y - r2.y) < 0.5 && Math.abs(r1.y - r3.y) < 0.5, 'all 3 blocks must align onto one row');

  // Görsel 3: single-column stack with >18% size differences -> equalizeGrid equalizes sizes AND aligns X
  const s1 = mkBlk('s1', 100, 80, 120, 80);
  const s2 = mkBlk('s2', 110, 200, 180, 120);
  const s3 = mkBlk('s3', 95, 360, 90, 60);
  const pgEq = mkPage([s1, s2, s3]);
  assert.equal(alignBlocksOnPage(pgEq, ['s1', 's2', 's3'], 'equalizeGrid'), true);
  const w1 = s1.bw * s1.s, w2 = s2.bw * s2.s, w3 = s3.bw * s3.s;
  assert.ok(Math.abs(w1 - w2) < 1 && Math.abs(w2 - w3) < 1, `widths must equalize (${w1}, ${w2}, ${w3})`);
});

test('fix57.4: glyphCapture is inactive by default and beforeAfter gates hiding behind .has-orig', () => {
  assert.equal(isCaptureActive(), false);
  const gcSrc = readFileSync(new URL('../src/engines/render/glyphCapture.js', import.meta.url), 'utf8');
  assert.match(gcSrc, /if\s*\(captureDepth\s*>\s*0\)\s*CAP\.add\(canvas\)/);
  const baSrc = readFileSync(new URL('../src/ui/workspace/beforeAfter.js', import.meta.url), 'utf8');
  assert.match(baSrc, /classList\?\.add\('has-orig'\)/);
  const cssSrc = readFileSync(new URL('../src/styles/workspace.css', import.meta.url), 'utf8');
  assert.match(cssSrc, /\.page\.has-orig\s+\.blocks.*\.page\.has-orig\s+\.page-glyphs/);
});

test('fix57.5: ungroupBlock places thin wide divider rules behind overlapping logo/box siblings', () => {
  const grp = {
    id: 'fg', kind: 'group', x: 7, y: 732, s: 1, bw: 540, bh: 23,
    parts: [
      { id: 'p1', kind: 'graphic', editable: false, dx: 0, dy: 0, dw: 43, dh: 23, sc: 1 },
      { id: 'p2', kind: 'box', editable: true, dx: 247, dy: 1, dw: 43, dh: 22, sc: 1 },
      { id: 'p3', kind: 'box', editable: true, dx: 404, dy: 3, dw: 136, dh: 18, sc: 1 },
      { id: 'p4', kind: 'graphic', editable: false, dx: 12, dy: 10, dw: 516, dh: 3, sc: 1 },
    ],
  };
  const pg = mkPage([grp]);
  const outIds = ungroupBlock(pg, 'fg');
  assert.equal(outIds.length, 4);
  const first = pg.blocks.find((b) => b.id === outIds[0]);
  assert.equal(first.bw, 516, 'thin horizontal divider rule must be placed first (at the back)');
  assert.equal(first.behind, true, 'overlapping thin rule must be marked behind');
});

test('fix57.6: mergeBlocks records _srcGroup, sortSectionsByRowBand orders merged 2x2 groups row-band left-to-right', () => {
  const b1 = { id: 'blkC', kind: 'box', x: 40, y: 100, s: 1, bw: 200, bh: 150, parts: [{ id: 'pc', kind: 'box', dx: 0, dy: 0, dw: 200, dh: 150, sc: 1 }] };
  const b2 = { id: 'blkD', kind: 'box', x: 300, y: 100, s: 1, bw: 200, bh: 150, parts: [{ id: 'pd', kind: 'box', dx: 0, dy: 0, dw: 200, dh: 150, sc: 1 }] };
  const pg = mkPage([b1, b2]);
  const mid = mergeBlocks(pg, ['blkC', 'blkD']);
  const merged = pg.blocks.find((b) => b.id === mid);
  assert.deepEqual(merged.parts.map((p) => p._srcGroup), ['blkC', 'blkD']);

  const sess = { ensurePage() {}, analysis() { return null; } };
  const dec = decomposeBlocks(sess, pg, [mid]);
  assert.ok(dec.objects.every((o) => o._fromMerge === true || dec.objects.length === 0));

  const mkSec = (groupId, x, y, w = 180, h = 100) => ({
    groupId, fromMerge: true, x, y, _h: h, o: { w, h }, model: { text: groupId, lines: [], paras: [] },
  });
  const secs = [
    mkSec('C', 40, 260),
    mkSec('B', 320, 100),
    mkSec('D', 320, 260),
    mkSec('A', 40, 100),
  ];
  sortSectionsByRowBand(secs);
  assert.deepEqual(secs.map((s) => s.groupId), ['A', 'B', 'C', 'D'], 'merged 2x2 grid must read left-to-right per row band');

  const aeSrc = readFileSync(new URL('../src/ui/modals/areaEditor.js', import.meta.url), 'utf8');
  assert.match(aeSrc, /allCompactCells/);
  assert.match(aeSrc, /rn\.left\s*>=\s*r0\.right\s*-\s*2/);
});

test('fix57.7: 1-dash list items, vGap in centered boxes, lowercase continuation, Story buildTextEntry, and joinAllParas', async () => {
  const mkG = (txt, x0, y0, sz = 12) => ({
    glyphs: [...txt].map((ch, idx) => ({ uni: ch, space: ch === ' ', idx, b: { x0: x0 + idx * 6, y0, x1: x0 + (idx + 1) * 6, y1: y0 + sz }, g: { size: sz, hsize: sz } })),
    baseline: y0 + sz,
    size: sz,
    b: { x0, y0, x1: x0 + txt.length * 6, y1: y0 + sz },
    left: x0,
    right: x0 + txt.length * 6,
    text: txt,
  });

  assert.equal(lineListMarker(mkG('1 - Friendship', 100, 100))?.type, 'num');
  assert.equal(lineListMarker(mkG('2 – Teen Life', 100, 120))?.type, 'num');
  assert.equal(lineListMarker(mkG('12-15 arası', 100, 140)), null, 'range without space after dash must not be a list item');

  // Centered compact box with 1-, 2-, 3- and gap before trailing sentence -> 4 separate paragraphs
  const lines = [
    mkG('1 - Friendship', 160, 100),
    mkG('2 - Teen Life', 163, 120),
    mkG('3 - In the kitchen', 148, 140),
    mkG('ünitelerini kapsamaktadır.', 124, 174),
  ];
  const mockAn = { atoms: { gfx: [] }, seg: { textAtoms: [], glyphs: [] }, M: [1, 0, 0, -1, 0, 842] };
  const m = buildTextModel(
    mockAn,
    { src: { x: 100, y: 90, w: 220, h: 100 } },
    { para: { lines, b: { x0: 120, y0: 95, x1: 290, y1: 186 } }, container: { b: { x0: 100, y0: 90, x1: 320, y1: 190 } } },
  );
  assert.deepEqual(m.paras.map((p) => p.text), ['1 - Friendship', '2 - Teen Life', '3 - In the kitchen', 'ünitelerini kapsamaktadır.']);

  // Single-sentence 2-line lowercase continuation stays 1 paragraph
  const contLines = [
    mkG('Bu paragraf tek cumledir ve', 60, 100),
    mkG('ikinci satirda kucuk harfle biter.', 70, 115),
  ];
  const mCont = buildTextModel(
    mockAn,
    { src: { x: 50, y: 90, w: 250, h: 50 } },
    { para: { lines: contLines, b: { x0: 60, y0: 98, x1: 280, y1: 128 } } },
  );
  assert.equal(mCont.paras.length, 1, 'lowercase continuation without prior punctuation must stay one paragraph');

  // Story buildTextEntry preserves 1-dash boxed list instead of collapsing via joinStyledLines
  const grp = {
    size: 12, color: '#111111', align: 'center', lineStep: 18, maxW: 300,
    b: { x0: 100, y0: 100, x1: 350, y1: 200 }, glyphs: [],
    paras: [{ text: '1 - Friendship' }, { text: '2 - Teen Life' }, { text: '3 - In the kitchen' }, { text: 'ünitelerini kapsamaktadır.' }],
    rawLines: [
      { text: '1 - Friendship', baseline: 112 },
      { text: '2 - Teen Life', baseline: 130 },
      { text: '3 - In the kitchen', baseline: 148 },
      { text: 'ünitelerini kapsamaktadır.', baseline: 178 },
    ],
  };
  const enc = { box: { shape: 'rounded', fc: '#fff', bc: '#d47', bw: 1 }, containerRect: { x: 80, y: 90, w: 300, h: 120 }, bodyRect: { x: 90, y: 100, w: 280, h: 100 } };
  const entry = await buildTextEntry(grp, enc, { w: 595, h: 842 }, false);
  assert.equal(entry.block.inserted.paras.length, 4);

  const seSrc = readFileSync(new URL('../src/ui/modals/sectionEditor.js', import.meta.url), 'utf8');
  assert.match(seSrc, /joinAllParas\s*\(/);
  const ctxSrc = readFileSync(new URL('../src/ui/modals/ae/aeContextMenu.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ctxSrc, /joinSinglePara/, 'fix99: "Tek paragraf yap" lives in the toolbar only, not the right-click menu');
});

test('fix57.8: 4-way column-aware Mıknatıs push, no upward pull on move/delete, O(1) blank page overflow', () => {
  // 2-column horizontal band: pushing l1 down moves the whole horizontal band (l2 & r1) rigidly together (fix85)
  const l1 = mkBlk('l1', 40, 50, 200, 80);
  const l2 = mkBlk('l2', 40, 150, 200, 80);
  const r1 = mkBlk('r1', 320, 150, 200, 80);
  const pg2c = mkPage([l1, l2, r1]);
  const pDown = planMagnetMove(pg2c, ['l1'], 0, 80);
  assert.ok(pDown.shifts.has('l2') && pDown.shifts.get('l2').dy > 50, 'l2 in band below is pushed down');
  assert.ok(pDown.shifts.has('r1') && Math.abs(pDown.shifts.get('r1').dy - pDown.shifts.get('l2').dy) < 0.1, 'r1 on same horizontal band shifts down rigidly with l2');

  // Dragging UP: never pulls block below upward, pushes block above upward
  const u1 = mkBlk('u1', 40, 80, 200, 60);
  const u2 = mkBlk('u2', 40, 160, 200, 60);
  const u3 = mkBlk('u3', 40, 260, 200, 60);
  const pgUp = mkPage([u1, u2, u3]);
  const pUp = planMagnetMove(pgUp, ['u2'], 0, -50);
  assert.equal(pUp.shifts.has('u3'), false, 'dragging up must NOT pull lower block u3 upward');
  assert.ok(pUp.shifts.has('u1') && pUp.shifts.get('u1').dy < -20, 'colliding upper block u1 is pushed up');

  // Dragging RIGHT: pushes neighbor on same row rightward without touching other row
  const h1 = mkBlk('h1', 40, 100, 100, 60);
  const h2 = mkBlk('h2', 160, 100, 100, 60);
  const h3 = mkBlk('h3', 160, 220, 100, 60);
  const pgH = mkPage([h1, h2, h3]);
  const pRight = planMagnetMove(pgH, ['h1'], 80, 0);
  assert.ok(pRight.shifts.has('h2') && pRight.shifts.get('h2').dx > 50, 'h2 pushed right');
  assert.equal(pRight.shifts.has('h3'), false, 'h3 in another row untouched');
  applyMovePlan(pgH, ['h1'], pRight);
  assert.ok(h2.x >= h1.x + h1.bw + 3.5);

  // Bottom overflow exposes hitBottom + overflowPlan when lockPage=false
  const ov1 = mkBlk('ov1', 50, 50, 400, 100);
  const ov2 = mkBlk('ov2', 50, 680, 400, 100);
  const pgOv = mkPage([ov1, ov2], 600, 800);
  const pStop = planMagnetMove(pgOv, ['ov1'], 0, 620, { lockPage: false });
  assert.equal(pStop.hitBottom, true, 'hitting bottom limit must flag hitBottom');
  assert.ok(pStop.overflowPlan && pStop.overflowPlan.shifts.has('ov2'));

  // Deleting a block with magnet=true leaves blocks below in place (no auto closeGap/cascadeUp)
  const d1 = mkBlk('d1', 50, 50, 400, 100), d2 = mkBlk('d2', 50, 200, 400, 100);
  const pA = { id: 'A', srcIndex: 0, w: 600, h: 800, blocks: [d1, d2], deleted: [], erase: [], whiteBg: false, version: 0 };
  pA.initial = snapshotPage(pA);
  const pB = { id: 'B', srcIndex: 1, w: 600, h: 800, blocks: null, deleted: [], erase: [], whiteBg: false, version: 0 };
  let bEnsured = false;
  const s = {
    pages: [pA, pB], history: new History(), selection: { pageId: 'A', ids: new Set() },
    magnet: true, lockPage: true, dirty: false,
    ensurePage(p) { if (p === pB) bEnsured = true; return p; },
    pageById(id) { return this.pages.find((q) => q.id === id); },
  };
  const C = new Controller(s, { emit() {} });
  C.remove(pA, ['d1']);
  assert.equal(pA.blocks.find((b) => b.id === 'd2').y, 200, 'delete with magnet must not auto-pull d2 up');
  assert.equal(bEnsured, false, 'delete must never trigger cascadeUp into page B');

  // cascadeDown inserts a fresh blank page between A and unprepared B without touching B
  d2.y = 750;
  const spilled = cascadeDown(s, pA, () => {}, { usePageBottom: true });
  assert.equal(spilled, true);
  assert.equal(s.pages.length, 3, 'blank page inserted between A and B');
  assert.equal(s.pages[1].srcIndex, null);
  assert.equal(s.pages[1].blocks.length, 1);
  assert.equal(bEnsured, false, 'cascadeDown must never touch or parse existing page B');
});

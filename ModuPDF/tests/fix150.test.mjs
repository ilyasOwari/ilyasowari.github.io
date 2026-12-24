// fix150 (Paket 2): Universal rules for vecRules paint order, modular single
// ownership (diag <-> box) & overlay z-order, School_Rules card borders + bgLock
// co-locking, multi-photo grid vs diagram guard, and Magnet 8-block chain push + Story support.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { classifyVecRules, vecRuleIdx, vecRuleOpsSplit } from '../src/engines/export/vecRules.js';
import { extractWatermarks, extractOuterFrames, orderBlockLayers } from '../src/engines/segmentation/watermarks.js';
import { extractDiagramIslands } from '../src/engines/segmentation/diagramIslands.js';
import { setBlocksBgLocked, bgLockGroupIds } from '../src/model/bgLock.js';
import { defaultBlockZTier, sortBlocksByLayer } from '../src/model/blockOps.js';
import { planMagnetMove, MAGNET_MIN_GAP } from '../src/model/clamp.js';
import { makeFree, unfree } from '../src/core/freeOps.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const PDF_DIR = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";
const mkBlk = (id, x, y, bw, bh, extra = {}) => ({
  id, x, y, bw, bh, s: 1, parts: [{ dx: 0, dy: 0, dw: bw, dh: bh, sc: 1 }], ...extra,
});

test('fix150.1: classifyVecRules preserves paint order for filled rounded rects under later graphics', () => {
  const mkRR = (x0, y0, x1, y1, rgb) => ({
    kind: 'path', fill: true, stroke: false, rgb,
    b: { x0, y0, x1, y1 },
    item: { kind: 'path', fill: true, stroke: false, roundR: 12, nSub: 1, fillRgb: rgb, ca: 1, CA: 1 },
  });
  const mkInner = (x0, y0, x1, y1) => ({
    kind: 'path', fill: true, stroke: false, rgb: [255, 255, 255],
    b: { x0, y0, x1, y1 },
    item: { kind: 'path', fill: true, stroke: false, roundR: 0, nSub: 1, fillRgb: [255, 255, 255], ca: 1, CA: 1 },
  });
  const mkStroke = (x0, y0, x1, y1) => ({
    kind: 'path', fill: false, stroke: true, rgb: [0, 0, 0],
    b: { x0, y0, x1, y1 },
    item: { kind: 'path', fill: false, stroke: true, isRect: true, lw: 1, nSub: 1, strokeRgb: [0, 0, 0], ca: 1, CA: 1 },
  });

  const an = {
    atoms: {
      gfx: [
        mkInner(95, 330, 230, 580),       // 0: earlier shadow/backdrop
        mkRR(92, 326, 233, 587, [140, 140, 140]), // 1: phone body filled rr
        mkInner(102, 340, 223, 565),      // 2: white screen + chat bubbles painted AFTER phone body
        mkStroke(102, 340, 223, 565),     // 3: stroked frame painted after screen
      ],
    },
  };

  // Case A: filled rr is FIRST (no earlier overlapping graphic) -> goes to `under` (paints BEFORE /G Do)
  const pUnder = { obj: 'deco', src: { x: 92, y: 326, w: 141, h: 261 }, keep: [1, 2, 3], edit: { delta: 15 } };
  const cUnder = classifyVecRules(an, pUnder);
  assert.deepEqual(cUnder.under, [1], 'background filled rr painted before /G Do');
  assert.deepEqual(cUnder.over, [3], 'stroke painted after /G Do');
  assert.deepEqual(vecRuleIdx(an, pUnder), [1, 3]);
  const splitOps = vecRuleOpsSplit(an, pUnder, [{ sx: 92, sy: 326, sw: 141, sh: 261, dx: 0, dy: 0, kx: 1, ky: 1.05 }]);
  assert.equal(splitOps.under.length, 1);
  assert.equal(splitOps.over.length, 1);

  // Case B: filled rr is SANDWICHED between earlier (0) and later (2) overlapping graphics -> omitted from vecRuleIdx
  const pSand = { obj: 'deco', src: { x: 92, y: 326, w: 141, h: 261 }, keep: [0, 1, 2, 3], edit: { delta: 15 } };
  const cSand = classifyVecRules(an, pSand);
  assert.deepEqual(cSand.under, [], 'sandwiched filled rr stays inside /G Do in exact PDF paint order');
  assert.deepEqual(cSand.over, [3]);
});

test('fix150.2: pale card borders stay paired with outer frames (no giant watermark) and bgLock co-locks overlapping backdrops', () => {
  const geo = { width: 595, height: 842 };
  const mkCard = (y0, y1, seq) => [
    { kind: 'path', fill: true, stroke: false, ca: 1, rgb: [255, 255, 255], area: 532 * (y1 - y0), b: { x0: 32, y0, x1: 564, y1 }, item: { kind: 'path', isRect: true, nSub: 1, paintSeq: seq } },
    { kind: 'path', fill: false, stroke: true, ca: 1, CA: 1, strokeRgb: [223, 229, 243], area: 533 * (y1 - y0), b: { x0: 31, y0, x1: 564, y1 }, item: { kind: 'path', isRect: true, nSub: 1, strokeRgb: [223, 229, 243], paintSeq: seq + 1 } },
  ];
  const gfx = [
    ...mkCard(142, 354, 8),
    ...mkCard(361, 543, 10),
    ...mkCard(550, 707, 12),
    // inner graphics inside each card so extractOuterFrames recognizes container frames
    ...[160, 210, 260, 310, 380, 420, 460, 500, 570, 610, 650, 680].map((y, idx) => ({
      kind: 'path', fill: true, stroke: false, ca: 1, rgb: [80, 110, 200], area: 800,
      b: { x0: 50, y0: y, x1: 90, y1: y + 20 }, item: { kind: 'path', isRect: true, nSub: 1, paintSeq: 100 + idx },
    })),
  ];
  const textAtoms = [165, 215, 265, 315, 385, 425, 465, 505, 575, 615, 655, 685].map((y) => ({
    text: 'Rule item text line', baseline: y + 10, size: 11, rgb: [20, 20, 20],
    b: { x0: 100, y0: y, x1: 300, y1: y + 14 },
    glyphs: [{ uni: 'R', idx: y }, { uni: 'u', idx: y + 1 }, { uni: 'l', idx: y + 2 }],
  }));

  const wm = extractWatermarks(textAtoms, gfx, geo, []);
  assert.equal(wm.wmBlocks.length, 0, 'pale card borders must NOT fuse into a giant watermark block');

  const { frameBlocks } = extractOuterFrames(wm.textAtoms, wm.gfx, geo);
  assert.equal(frameBlocks.length, 3, 'all 3 cards extract cleanly as outer frames');
  for (const fb of frameBlocks) {
    assert.equal(fb.parts[0].keep.length, 2, 'each outer frame keeps BOTH its white fill and matching border');
  }

  // bgLock co-locks co-located behind/watermark sibling layers into the same group
  const card = mkBlk('c1', 31, 141, 534, 214, { behind: true, _outerFrame: true });
  const shadow = mkBlk('s1', 30, 141, 535, 215, { behind: true, watermark: true });
  const fg = mkBlk('t1', 60, 160, 120, 20);
  const page = { id: 'p1', w: 595, h: 842, blocks: [shadow, card, fg] };
  assert.equal(setBlocksBgLocked(page, ['c1'], true), 2);
  assert.equal(card.bgLocked, true);
  assert.equal(shadow.bgLocked, true, 'co-located behind/watermark backdrop locked together');
  assert.equal(fg.bgLocked, undefined, 'foreground block remains unlocked');
  assert.deepEqual(bgLockGroupIds(page, card).sort(), ['c1', 's1']);
});

test('fix150.3: foreground _diagram over card fill becomes _extractedOverlay (zTier=3) instead of behind=true', () => {
  const gfx = [
    { kind: 'path', fill: true, stroke: false, b: { x0: 55, y0: 60, x1: 515, y1: 307 }, item: { paintSeq: 10 } },
    { kind: 'path', fill: true, stroke: false, b: { x0: 373, y0: 258, x1: 514, y1: 295 }, item: { paintSeq: 25 } },
  ];
  const textAtoms = [
    { text: 'Bullet point text inside card', b: { x0: 100, y0: 160, x1: 380, y1: 174 }, decor: false },
  ];
  const card = { id: 'card', kind: 'box', x: 55, y: 60, bw: 460, bh: 247, s: 1, parts: [{ kind: 'box', editable: true, dx: 0, dy: 0, dw: 460, dh: 247 }] };
  const ribbon = { id: 'rib', kind: 'graphic', _diagram: true, x: 373, y: 258, bw: 141, bh: 37, s: 1, parts: [{ kind: 'graphic', diagram: true, keep: [1], keepG: [], dx: 0, dy: 0, dw: 141, dh: 37 }] };
  const blocks = [ribbon, card];
  orderBlockLayers(blocks, textAtoms, gfx);

  assert.equal(ribbon._extractedOverlay, true, 'decoration painted after card fill without covering text center becomes _extractedOverlay');
  assert.equal(!!ribbon.behind, false, 'must NOT be buried behind card fill');
  assert.equal(defaultBlockZTier(ribbon), 3);
  assert.deepEqual(sortBlocksByLayer(blocks).map((b) => b.id), ['card', 'rib'], 'overlay paints AFTER card');
});

test('fix150.4: multi-photo grid (>=2 disjoint raster photos without organic vector art) is not swallowed as a single _diagram', () => {
  const geo = { width: 595, height: 842 };
  const imgs = [
    [78, 77, 162, 147],
    [179, 77, 263, 147],
    [133, 163, 217, 233],
  ];
  const bodyGfx = [];
  for (const [x0, y0, x1, y1] of imgs) {
    bodyGfx.push({ kind: 'path', fill: true, stroke: false, rgb: [191, 191, 191], area: (x1 - x0 + 9) * (y1 - y0 + 8), b: { x0: x0 - 3, y0: y0 - 3, x1: x1 + 6, y1: y1 + 5 }, item: { kind: 'path', nSub: 1, nCurves: 0, roundR: 0 } });
    bodyGfx.push({ kind: 'image', area: (x1 - x0) * (y1 - y0), b: { x0, y0, x1, y1 }, item: { kind: 'image' } });
    // tiny checkbox bridging row 1 to row 2 (within 2.5pt!)
    bodyGfx.push({ kind: 'path', fill: true, stroke: true, rgb: [0, 0, 0], area: 121, b: { x0: x0 + 41, y0: y1 + 1, x1: x0 + 52, y1: y1 + 12 }, item: { kind: 'path', nSub: 1, nCurves: 4, roundR: 1 } });
  }
  const textAtoms = [
    { text: 'a', size: 10, b: { x0: 112, y0: 147, x1: 118, y1: 158 }, glyphs: [{ uni: 'a', idx: 1 }] },
    { text: 'b', size: 10, b: { x0: 213, y0: 147, x1: 219, y1: 158 }, glyphs: [{ uni: 'b', idx: 2 }] },
    { text: 'e', size: 10, b: { x0: 167, y0: 233, x1: 173, y1: 244 }, glyphs: [{ uni: 'e', idx: 3 }] },
  ];
  const res = extractDiagramIslands(textAtoms, bodyGfx, bodyGfx, geo, (p) => p + Math.random().toString(36).slice(2, 6));
  assert.equal(res.diagramBlocks.length, 0, 'disjoint multi-photo grid must stay editable instead of becoming one locked _diagram');
});

test('fix150.5: Magnet pushes 8-block chain cleanly (12pt cap, never widens small gaps, handles PAD graze & Story free blocks)', () => {
  assert.equal(MAGNET_MIN_GAP, 12);
  // 8 stacked blocks with mixed gaps: 2pt (tiny), 8pt (small), 30pt (wide), 2pt, 30pt, 8pt, 30pt
  const page = {
    w: 595, h: 842,
    blocks: [
      mkBlk('b1', 40, 40, 200, 40),   // 40..80
      mkBlk('b2', 40, 82, 200, 40),   // gap = 2  -> 82..122
      mkBlk('b3', 40, 130, 200, 40),  // gap = 8  -> 130..170
      mkBlk('b4', 40, 200, 200, 40),  // gap = 30 -> 200..240
      mkBlk('b5', 40, 242, 200, 40),  // gap = 2  -> 242..282
      mkBlk('b6', 40, 312, 200, 40),  // gap = 30 -> 312..352
      mkBlk('b7', 40, 360, 200, 40),  // gap = 8  -> 360..400
      mkBlk('b8', 40, 430, 200, 40),  // gap = 30 -> 430..470
    ],
  };
  // Push b1 down by +120pt (target y=160..200, which would have triggered jumpedOver into a gap before!)
  const p = planMagnetMove(page, ['b1'], 0, 120);
  assert.equal(p.dy, 120);
  assert.equal(p.shifts.get('b2')?.dy, 120, 'b2 keeps exact 2pt small gap (never widened to 4pt!)');
  assert.equal(p.shifts.get('b3')?.dy, 120, 'b3 keeps exact 8pt small gap');
  assert.equal(p.shifts.get('b4')?.dy, 102, 'b4 closes 30pt gap to 12pt (120 - 18 = 102)');
  assert.equal(p.shifts.get('b5')?.dy, 102, 'b5 keeps exact 2pt gap');
  assert.equal(p.shifts.get('b6')?.dy, 84, 'b6 closes 30pt gap to 12pt (102 - 18 = 84)');
  assert.equal(p.shifts.get('b7')?.dy, 84, 'b7 keeps exact 8pt gap');
  assert.equal(p.shifts.get('b8')?.dy, 66, 'b8 closes 30pt gap to 12pt (84 - 18 = 66)');

  // PAD=1.2 edge graze (2pt overlap between b1 bottom=82 and b2 top=80) must push smoothly, never freeze
  const grazePage = {
    w: 595, h: 842,
    blocks: [
      mkBlk('g1', 40, 40, 200, 42), // 40..82
      mkBlk('g2', 40, 80, 200, 40), // 80..120 (2pt graze!)
      mkBlk('g3', 40, 130, 200, 40),
    ],
  };
  const pg = planMagnetMove(grazePage, ['g1'], 0, 40);
  assert.equal(pg.dy, 40, '2pt PAD graze must not freeze Magnet');
  assert.ok(pg.shifts.get('g2')?.dy >= 40, 'grazed lower block pushes down smoothly');
  assert.ok(pg.shifts.get('g3')?.dy >= 40, 'chain below grazed block pushes down too');

  // Story / inserted foreground free blocks participate in Magnet when magnetAll=true; behind/userFree/bgLocked stay ignored
  const sBg = mkBlk('bg', 0, 0, 595, 842, { free: true, behind: true, _ghostBg: true });
  const s1 = mkBlk('s1', 40, 50, 200, 40, { free: true });
  const s2 = mkBlk('s2', 40, 110, 200, 40, { free: true });
  const sUserFree = mkBlk('uf', 40, 170, 200, 40);
  const storyPage = { w: 595, h: 842, _storyConverted: true, blocks: [sBg, s1, s2, sUserFree] };
  makeFree({ freeFlow: false }, storyPage, 'uf', null);
  assert.equal(sUserFree._userFree, true);
  const ps = planMagnetMove(storyPage, ['s1'], 0, 50, { magnetAll: true });
  assert.equal(ps.dy, 50);
  assert.equal(ps.shifts.get('s2')?.dy, 42, 'Story free block s2 pushes down with 12pt gap');
  assert.equal(ps.shifts.has('bg'), false, 'ghost background untouched');
  assert.equal(ps.shifts.has('uf'), false, 'explicitly user-freed block untouched');
  assert.equal(s1.free, true, 'original Story block free flag is never mutated');
  unfree(storyPage, 'uf', { freeFlow: false });
  assert.equal(sUserFree._userFree, undefined);
});

test('fix150.6: real PDF verification (if present) + 750-line file limit + 1:1 i18n keys', async () => {
  const edited = [
    '../src/engines/export/vecRules.js',
    '../src/engines/export/partBuilder.js',
    '../src/engines/segmentation/diagramIslands.js',
    '../src/engines/segmentation/watermarks.js',
    '../src/engines/segmentation/segment.js',
    '../src/engines/render/preview.js',
    '../src/core/areaObjects.js',
    '../src/model/blockOps.js',
    '../src/model/bgLock.js',
    '../src/model/clamp.js',
    '../src/core/freeOps.js',
    '../src/ui/workspace/pdfPageView.js',
    '../src/ui/workspace/interactions.js',
  ];
  for (const rel of edited) {
    const lines = fs.readFileSync(new URL(rel, import.meta.url), 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} must stay <= 750 lines (got ${lines})`);
  }
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort(), 'tr/en keys must remain 1:1');

  if (!fs.existsSync(PDF_DIR)) return;
  const files = fs.readdirSync(PDF_DIR);
  const load = async (re) => {
    const f = files.find((x) => re.test(x));
    if (!f) return null;
    const doc = await PDFDocument.load(fs.readFileSync(`${PDF_DIR}/${f}`), { ignoreEncryption: true });
    return { doc, fc: new FontCache(doc.context) };
  };

  const sch = await load(/school_rules/i);
  if (sch) {
    const anS = analyzePage(sch.doc, 0, sch.fc);
    assert.equal(anS.seg.blocks.filter((b) => b.watermark).length, 0, 'School_Rules P1 has 0 phantom watermark blocks');
    const outers = anS.seg.blocks.filter((b) => b._outerFrame);
    assert.equal(outers.length, 3, 'School_Rules P1 has 3 clean outer card frames');
    assert.ok(outers.every((b) => (b.parts[0].keep || []).length === 2), 'each outer card frame keeps fill + border');
    assert.equal(anS.seg.blocks.filter((b) => !b._outerFrame && b.bw > 500 && b.bh > 150).length, 0, 'card white fills no longer glue exercises into giant boxes');
  }

  const meb = await load(/meb/i);
  if (meb) {
    const an1 = analyzePage(meb.doc, 0, meb.fc);
    assert.equal(an1.seg.blocks.filter((b) => b.kind === 'box' && b.y > 240 && b.y < 300).length, 0, 'MEB P1 has no duplicate banner box');
    const card3 = an1.seg.blocks.find((b) => b.kind === 'box' && b.y > 500 && b.y < 520);
    assert.ok(card3 && card3.parts[0].excludeGfx?.length > 0, 'MEB P1 card 3 excludes left pink tab gfx');
    const tab = an1.seg.blocks.find((b) => b._diagram && b.y > 500 && b.y < 520);
    assert.equal(tab?._extractedOverlay, true, 'MEB P1 left pink tab is _extractedOverlay (above card fill)');

    const an3 = analyzePage(meb.doc, 2, meb.fc);
    const bdayDiags = an3.seg.blocks.filter((b) => b._diagram && b.x >= 295 && b.y >= 295 && b.y <= 535);
    assert.equal(bdayDiags.length, 5);
    assert.ok(bdayDiags.every((b) => b._extractedOverlay && !b.behind), 'all 5 MEB P3 birthday decorations sit above card fill');

    const an22 = analyzePage(meb.doc, 21, meb.fc);
    const poster = an22.seg.blocks.find((b) => b.kind === 'box' && b.bw > 400 && b.y < 100);
    assert.ok(poster && poster.parts[0].excludeGfx?.length >= 40, 'MEB P22 poster excludes diagram gfx (no duplicate COOK WITH LOVE)');
    const p22Diags = an22.seg.blocks.filter((b) => b._diagram && b.y < 320);
    assert.equal(p22Diags.length, 5);
    assert.ok(p22Diags.every((b) => b._extractedOverlay && !b.behind));
  }

  const rev = await load(/student.*revision/i);
  if (rev) {
    const anR4 = analyzePage(rev.doc, 3, rev.fc);
    const grid = anR4.seg.blocks.find((b) => b.y < 100 && b.bh > 120);
    assert.ok(grid && !grid._diagram && grid.kind === 'group' && grid.parts.length === 7, 'Revision P4 photo grid is a 7-part editable group like P1');
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { computeShapeBodyFrac } from '../src/model/boxShapes.js';
import { insertedWritableRect, applySingleInsertedEdit, normalizeInsertedForEdit } from '../src/core/insertedBlocks.js';
import { decomposeBlocks } from '../src/core/areaObjects.js';
import { putImage, useImageStore, ImageStore } from '../src/core/imageStore.js';
import { findClusters, buildTextModel } from '../src/engines/text/textModel.js';
import { openAllModels } from '../src/engines/text/editSession.js';
import { filterCheckBoxTargets } from '../src/ui/modals/ae/aeCheckBox.js';
import { glyphIsBold } from '../src/engines/text/richStyle.js';
import { Session } from '../src/core/session.js';
import { extractStoryTextGroups, matchEnclosingBubble } from '../src/engines/story/storyConvert.js';
import { isPureBubbleShape, contrastGuard } from '../src/engines/story/storyHelpers.js';
import { detectPixelBubbleUnderText } from '../src/engines/story/storyPixels.js';
import { splitPieces } from '../src/engines/story/storySplit.js';
import { rectObj, paint as paintObjs } from './tools/splitFixture.mjs';
import { ungroupBlock } from '../src/model/blockOps.js';
import { icon } from '../assets/icons/icons.js';
import { appActions } from '../src/app/appActions.js';
import { buildShapeMatch } from '../src/engines/story/storyShapes.js';
import { eraseArea } from '../src/model/areaOps.js';
import { CROP_SHAPES, cropShapeToSvgPath, smoothLassoPoints, polygonArea } from '../src/engines/image/maskCrop.js';

test('computeShapeBodyFrac & insertedWritableRect exclude upward tail of speech bubble', async () => {
  // Speech bubble: top tail [0.42..0.52, y=0..0.34], wide body [0.05..0.95, y=0.34..0.95]
  const customPaths = [{
    cmds: [
      { op: 'M', pts: [0.05, 0.34] },
      { op: 'L', pts: [0.44, 0.34] },
      { op: 'L', pts: [0.47, 0.00] },
      { op: 'L', pts: [0.51, 0.34] },
      { op: 'L', pts: [0.95, 0.34] },
      { op: 'L', pts: [0.95, 0.95] },
      { op: 'L', pts: [0.05, 0.95] },
      { op: 'Z', pts: [] },
    ],
    fill: '#ffffff', stroke: '#000000', lw: 1.5, role: 'both',
  }];
  const box = { shape: 'custom', fc: '#ffffff', bc: '#000000', bw: 1.5, customPaths };
  const bf = computeShapeBodyFrac(box);
  assert.ok(bf.y0 >= 0.30, `expected top tail excluded (y0 >= 0.30), got ${bf.y0}`);
  assert.ok(bf.y1 >= 0.90, `expected bottom kept (y1 >= 0.90), got ${bf.y1}`);

  const br = { x: 100, y: 200, w: 160, h: 90 };
  const wr = insertedWritableRect({ type: 'text', box }, br);
  assert.ok(wr.y >= 200 + 27, `writable y (${wr.y}) must sit below upward tail`);
  assert.ok(wr.h < 90 - 25);

  const origBlock = {
    id: 'b1', kind: 'inserted', x: 100, y: 200, s: 1, bw: 160, bh: 90, parts: [], free: true,
    inserted: {
      type: 'text', paras: [{ text: "What's your favourite lesson?" }], size: 11, font: 'Carlito-Regular.ttf',
      align: 'center', box: { ...box, bodyFrac: bf },
      fixedBox: { bw: 160, bh: 90, bodyOffX: bf.x0 * 160, bodyOffY: bf.y0 * 90, bodyW: (bf.x1 - bf.x0) * 160, bodyH: (bf.y1 - bf.y0) * 90 },
    },
  };
  const ok = await applySingleInsertedEdit(origBlock, [{
    id: 'o1', type: 'text', deleted: false,
    edit: { clusters: [{ paras: [{ text: "What's your favourite lesson?", st: [{ a: 0, b: 29, s: { z: 11, al: 'center' } }] }] }] },
  }]);
  assert.equal(ok, true);
  assert.ok(origBlock.inserted.fixedBox.bodyOffY >= 25, 'edited bubble must preserve tail body offset');
});

test('glyphIsBold detects synthetic stroke bold and bold PDF font weights', () => {
  assert.equal(glyphIsBold({ Tr: 2, font: { baseFont: 'Foo-Regular', style: { weight: 400 } } }), true);
  assert.equal(glyphIsBold({ Tr: 0, stroke: true, fill: true, lineWidth: 0.4, font: { baseFont: 'Foo-Regular', style: { weight: 400 } } }), true);
  assert.equal(glyphIsBold({ Tr: 0, font: { baseFont: 'MinniePlay-Normal', style: { weight: 700 } } }), true);
  assert.equal(glyphIsBold({ Tr: 0, font: { baseFont: 'Carlito-Regular', style: { weight: 400 } } }), false);
});

test('Story Mode vector bubble detection handles double-red outlines, starbursts, and bubbles over artwork', () => {
  const pageArea = 595 * 842;
  const group = { b: { x0: 50, y0: 238, x1: 96, y1: 253 }, size: 11, color: [0, 0, 0], rgb: [0, 0, 0] };
  const bgPhoto = { kind: 'image', op: 10, b: { x0: 2, y0: 116, x1: 595, y1: 430 }, area: 593 * 314, fill: false, stroke: false };
  const fillPath = {
    kind: 'path', op: 200, b: { x0: 42, y0: 232, x1: 110, y1: 260 }, area: 68 * 28,
    fill: true, stroke: false, rgb: [255, 255, 255], ca: 1,
    item: { nSub: 1, nCurves: 15, cmds: Array.from({ length: 17 }, (_, i) => ({ op: i === 0 ? 'M' : (i === 16 ? 'Z' : 'C'), pts: i === 0 ? [42, 232] : (i === 16 ? [] : [45, 232, 108, 258, 110, 260]) })) },
  };
  const doubleRedBorder = {
    kind: 'path', op: 201, b: { x0: 42, y0: 231, x1: 112, y1: 261 }, area: 70 * 30,
    fill: true, stroke: false, rgb: [193, 0, 15], ca: 1,
    item: { nSub: 6, nCurves: 109, cmds: Array.from({ length: 121 }, (_, i) => ({ op: i === 0 ? 'M' : (i === 120 ? 'Z' : 'C'), pts: i === 0 ? [42, 231] : (i === 120 ? [] : [45, 231, 110, 259, 112, 261]) })) },
  };
  const gfx = [bgPhoto, fillPath, doubleRedBorder];
  // 95% rule: a 15-curve fill and a 109-curve decorative double outline stay in the
  // PNG island (live text sits on top). Only simple rectangles/pills/ovals/1-tail
  // bubbles (nCurves <= 14, non-spiky) become synthetic vector frames.
  assert.equal(isPureBubbleShape(fillPath, gfx, pageArea), false);
  assert.equal(isPureBubbleShape(doubleRedBorder, gfx, pageArea), false);
  const match = buildShapeMatch(fillPath, group, gfx, [group], null, null);
  assert.equal(match, null, 'complex bordered label over artwork stays in the visual island');
});

test('eraseArea deletes covered instext and records local erase on insimg in Story group', () => {
  const page = {
    id: 'pg1', w: 595, h: 842, deleted: [], erase: [],
    blocks: [
      {
        id: 'g1', kind: 'group', x: 100, y: 100, s: 1, bw: 120, bh: 120, free: true, _storyVisual: true,
        parts: [
          { id: 'p1', kind: 'insimg', src: null, dx: 0, dy: 0, dw: 120, dh: 100, sc: 1, img: { imgId: 'i1', iw: 120, ih: 100 } },
          { id: 'p2', kind: 'instext', src: null, dx: 10, dy: 102, dw: 80, dh: 16, sc: 1, inserted: { type: 'text', paras: [{ text: 'Maths' }] } },
        ],
      },
      {
        id: 'im1', kind: 'inserted', x: 300, y: 100, s: 1, bw: 100, bh: 100, free: true, _storyVisual: true,
        inserted: { type: 'image', imgId: 'i2' }, parts: [],
      },
    ],
  };
  eraseArea(page, { x: 105, y: 120, w: 60, h: 98 }, 'natural', null, null);
  assert.equal(page.blocks[0].parts.length, 1, 'covered instext part must be removed');
  assert.equal(page.blocks[0].parts[0].erase.length, 1, 'insimg part must record local erase');

  eraseArea(page, { x: 310, y: 110, w: 40, h: 40 }, 'natural', null, null);
  assert.equal(page.blocks[1].erase.length, 1, 'inserted image must record local erase');
});

test('CROP_SHAPES & smoothLassoPoints generate valid closed SVG masks', () => {
  assert.equal(CROP_SHAPES.length, 8);
  for (const sh of CROP_SHAPES) {
    const d = cropShapeToSvgPath(sh, { x: 10, y: 20, w: 80, h: 60 });
    assert.ok(d.startsWith('M ') && d.endsWith('Z'), `${sh} must produce closed SVG path`);
  }
  const sm = smoothLassoPoints([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }, { x: 0, y: 40 }]);
  // fix98: Photoshop-style lasso keeps exact corners (no Chaikin rounding) and closes cleanly
  assert.ok(sm.length >= 3 && sm.length <= 6);
  assert.ok(Math.abs(polygonArea(sm) - 2000) < 60, `area should stay ~2000, got ${polygonArea(sm)}`);
});

// Real uploaded PDFs (not in the repo). Original location on the owner's PC, or PDFFLOW_TEST_PDFS=<dir with belge1.pdf, belge2.pdf>.
const BELGE_DIR = 'C:/Users/Owari/.gemini/antigravity/brain/03c873a1-22bf-4311-93c9-4c33977947ad/.user_uploaded/';
const pickPdf = (orig, alias) => [BELGE_DIR + orig, process.env.PDFFLOW_TEST_PDFS && `${process.env.PDFFLOW_TEST_PDFS}/${alias}`, `/workspace/fix40-work/${alias}`]
  .find((p) => p && fs.existsSync(p)) || BELGE_DIR + orig;
const BELGE1_PATH = pickPdf('media_1795825959436_030012b9.pdf', 'belge1.pdf');
const BELGE2_PATH = pickPdf('media_1795825959437_b56ff5cb.pdf', 'belge2.pdf');

test('Uploaded PDFs: bold detection & vector bubble matching recover missing bubbles/labels', { skip: !fs.existsSync(BELGE1_PATH) || !fs.existsSync(BELGE2_PATH) }, async () => {
  const s1 = await Session.open(new Uint8Array(fs.readFileSync(BELGE1_PATH)), 'belge1', async () => '');
  const an1p1 = s1.analysis(0);
  const g1 = extractStoryTextGroups(an1p1);
  const theme2 = g1.find((g) => g.lines.join(' ').includes('Theme 2'));
  assert.equal(theme2.bold, true, 'MinniePlay-Normal with stemV=219 must be detected as bold');

  const s2 = await Session.open(new Uint8Array(fs.readFileSync(BELGE2_PATH)), 'belge2', async () => '');
  const an2p3 = s2.analysis(2);
  const g2 = extractStoryTextGroups(an2p3);
  const iHaveMusic = g2.find((g) => g.lines.join(' ').includes('I have music'));
  // Agreed rule: a bubble becomes a vector box only when its shape is certain. This one is a hand-drawn
  // sketch outline (89/136 curve segments), so it stays in the artwork (white fill + outline) and only its
  // text goes on top as live text. (The old "must be vector" assertion never passed, not even at import.)
  assert.ok(iHaveMusic, '"I have music on Tuesday." must be one live text group');
  assert.deepEqual(iHaveMusic.lines, ['I have music on', 'Tuesday.']);
  assert.equal(iHaveMusic.rot, 0);
  assert.ok(iHaveMusic.size >= 10 && iHaveMusic.size <= 12, `legible size kept (got ${iHaveMusic.size})`);
  const enc = matchEnclosingBubble(iHaveMusic, an2p3.atoms.gfx, g2, an2p3.geo.width * an2p3.geo.height, an2p3, null);
  assert.equal(enc, null, 'sketch-outline bubble is not certain: no vector box, outline stays in the image');
});

test('contrastGuard preserves explicit black text and ignores hollow compound frames', () => {
  const pageArea = 595 * 842;
  const groupBbox = { x0: 100, y0: 100, x1: 200, y1: 120 };
  const gfx = [
    { kind: 'path', fill: true, rgb: [255, 255, 255], ca: 1, op: 10, area: 3000, b: { x0: 80, y0: 80, x1: 220, y1: 140 }, item: { nSub: 1 } },
    { kind: 'path', fill: true, rgb: [10, 10, 10], ca: 1, op: 12, area: 3200, b: { x0: 78, y0: 78, x1: 222, y1: 142 }, item: { nSub: 2 } },
  ];
  assert.deepEqual(contrastGuard([0, 0, 0], true, groupBbox, gfx, pageArea), [0, 0, 0]);
  assert.deepEqual(contrastGuard([0, 0, 0], false, groupBbox, gfx, pageArea), [0, 0, 0]);
  const darkSolidGfx = [
    { kind: 'path', fill: true, rgb: [15, 23, 82], ca: 1, op: 15, area: 3000, b: { x0: 80, y0: 80, x1: 220, y1: 140 }, item: { nSub: 1 } },
  ];
  assert.deepEqual(contrastGuard([0, 0, 0], false, groupBbox, darkSolidGfx, pageArea), [255, 255, 255]);
});

test('matchEnclosingBubble does not grab distant background ops as siblings', () => {
  const group = { b: { x0: 100, y0: 200, x1: 180, y1: 220 }, cx: 140, cy: 210, h: 14, lines: ['Dictionary'], _rawLines: [{ text: 'Dictionary', b: { x0: 100, y0: 200, x1: 180, y1: 220 } }] };
  const bubbleItem = { nSub: 1, cmds: [{ op: 'M', pts: [90, 190] }, { op: 'L', pts: [190, 190] }, { op: 'L', pts: [190, 230] }, { op: 'L', pts: [90, 230] }, { op: 'Z', pts: [] }] };
  const deskItem = { nSub: 1, cmds: [{ op: 'M', pts: [90, 190] }, { op: 'L', pts: [190, 190] }, { op: 'L', pts: [190, 232] }, { op: 'L', pts: [90, 232] }, { op: 'Z', pts: [] }] };
  const gfx = [
    { kind: 'path', fill: true, stroke: false, rgb: [180, 140, 90], op: 100, area: 4200, b: { x0: 90, y0: 190, x1: 190, y1: 232 }, item: deskItem },
    { kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], strokeRgb: [200, 50, 50], lw: 1.5, op: 5000, area: 4000, b: { x0: 90, y0: 190, x1: 190, y1: 230 }, item: bubbleItem },
  ];
  const enc = matchEnclosingBubble(group, gfx, [group], 595 * 842, null, null);
  assert.ok(enc);
  assert.ok(!enc.dropItems.includes(deskItem), 'distant op background must not be grabbed as a sibling');
});

test('splitPieces keeps a Canva element (book + coloured satellites) one piece and a distant arrow its own piece', () => {
  const w = 200, h = 200;
  const book = rectObj(30, 80, 70, 120, [220, 40, 40], 1);
  const sat1 = rectObj(35, 50, 50, 65, [30, 140, 220], 2);
  const sat2 = rectObj(82, 65, 97, 80, [240, 160, 20], 3);
  // sparse thin diagonal arrow, one object
  const arrow = { ...rectObj(110, 25, 147, 62, [10, 10, 10], 4), _paint: { t: 'rect', mask: (x, y) => Math.abs((x - 110) - (y - 25)) <= 1 } };
  arrow.subs = null; arrow.kind = 'image'; // coverage = its box; only its ink is in the mask
  const objs = [book, sat1, sat2, arrow];
  // the element box (Canva group) holds the book and both satellites
  const { islands } = splitPieces(paintObjs(w, h, objs), w, h, w, h, { objs, groups: [[0, 1, 2]] });
  const bookIsland = islands.find((isl) => isl.x <= 30 && isl.x + isl.w >= 97);
  assert.ok(bookIsland, 'book and its colored satellites stay one piece');
  assert.ok(islands.find((isl) => isl.x >= 110), 'the arrow stays its own piece');
  assert.equal(islands.length, 2);
});
test('ungroupBlock preserves _storyVisual on Story Mode unified groups and icons are distinct', () => {
  const page = {
    id: 'p1', w: 595, h: 842,
    blocks: [{
      id: 'g1', kind: 'group', x: 50, y: 50, s: 1, bw: 100, bh: 120, free: true, _storyVisual: true,
      parts: [
        { id: 'p1', kind: 'insimg', dx: 0, dy: 0, dw: 100, dh: 90, sc: 1, img: { imgId: 'img1' } },
        { id: 'p2', kind: 'instext', dx: 10, dy: 96, dw: 80, dh: 24, sc: 1, inserted: { type: 'text', paras: [] } },
      ],
    }],
  };
  const outIds = ungroupBlock(page, 'g1');
  assert.equal(outIds.length, 2);
  assert.equal(page.blocks[0]._storyVisual, true);
  assert.equal(page.blocks[0].inserted.type, 'image');
  assert.equal(page.blocks[1].inserted.type, 'text');

  const svgCenter = icon('centerPage');
  const svgAlign = icon('alignBars');
  const svgUngroup = icon('ungroup');
  assert.notEqual(svgCenter, svgAlign);
  assert.notEqual(svgUngroup, svgAlign);
  assert.ok(svgCenter.includes('<svg') && svgAlign.includes('<svg') && svgUngroup.includes('<svg'));
});

test('finishToolAction resets single-shot tools to select but keeps sticky tools active', () => {
  const calls = [];
  const mockApp = {
    toolSticky: false,
    setTool: (tl) => calls.push(tl),
    finishToolAction: appActions.finishToolAction,
  };
  mockApp.finishToolAction();
  assert.deepEqual(calls, ['select']);

  mockApp.toolSticky = true;
  mockApp.finishToolAction();
  assert.deepEqual(calls, ['select']);
});

test('normalizeInsertedForEdit ignores storyBaseWipe full-page erase so Düzenle never opens blank white', async () => {
  useImageStore(new ImageStore());
  const imgId = putImage('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
  const page = {
    id: 'p1', srcIndex: null, w: 595, h: 842,
    erase: [{ x: 0, y: 0, w: 595, h: 842, mode: 'white', storyBaseWipe: true }],
    blocks: [{ id: 'b1', kind: 'inserted', x: 50, y: 80, s: 1, bw: 120, bh: 90, parts: [], free: true, inserted: { type: 'image', imgId } }],
  };
  const session = { ensurePage: () => {}, analysis: () => null, pages: [page], avail: { canDraw: () => -1 } };
  await normalizeInsertedForEdit(session, page, ['b1']);
  assert.equal(page.blocks[0]._bakedDataUrl, undefined, 'storyBaseWipe must not trigger canvas clearRect bake');
  const ctx = decomposeBlocks(session, page, ['b1']);
  assert.equal(ctx.objects.length, 1);
  assert.equal(ctx.objects[0].type, 'img');
  assert.ok(ctx.objects[0].img.dataUrl.startsWith('data:image/png'), 'image dataUrl must remain intact');
  assert.equal(ctx.objects[0].dw, 120);
});

test('detectPixelBubbleUnderText recovers solid-color box under text and rejects open paper', () => {
  const w = 200, h = 160;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 40; rgba[i * 4 + 1] = 90; rgba[i * 4 + 2] = 150; rgba[i * 4 + 3] = 255;
  }
  for (let y = 40; y < 84; y++) {
    for (let x = 30; x < 150; x++) {
      const p = (y * w + x) * 4;
      rgba[p] = 255; rgba[p + 1] = 255; rgba[p + 2] = 255; rgba[p + 3] = 255;
    }
  }
  const png1 = { rgba, w, h, pageW: w, pageH: h };
  const grp = { b: { x0: 45, y0: 54, x1: 135, y1: 70 }, lines: ['Hello!'] };
  const hit = detectPixelBubbleUnderText(png1, grp, [grp], w * h);
  assert.ok(hit, 'constant-color white box on dark backdrop must be detected');
  assert.equal(hit.box.fc, '#ffffff');
  assert.ok(hit.containerRect.w >= 118 && hit.containerRect.h >= 42);
});

test('Uploaded PDFs: starburst tilted text & merged multi-size bubble & TRUE/FALSE list separation', { skip: !fs.existsSync(BELGE1_PATH) || !fs.existsSync(BELGE2_PATH) }, async () => {
  const s1 = await Session.open(new Uint8Array(fs.readFileSync(BELGE1_PATH)), 'belge1', async () => '');
  const an1p3 = s1.analysis(2);
  const g1p3 = extractStoryTextGroups(an1p3);
  const sitGrp = g1p3.find((g) => g.lines.join(' ').includes('We sit on it'));
  assert.ok(sitGrp && Math.abs(sitGrp.rot) > 20, 'tilted starburst text must keep rotation');
  assert.deepEqual(sitGrp.lines, ['We sit on it.'], 'starburst text stays one live text group');
  // Irregular starburst + ? badges: not a certain shape -> stays in the artwork, tilted live text on top.
  const sitEnc = matchEnclosingBubble(sitGrp, an1p3.atoms.gfx, g1p3, 595 * 842, an1p3, null);
  assert.equal(sitEnc, null, 'spiky starburst with corner ? badges is not vectorised (stays in the image)');

  const s2 = await Session.open(new Uint8Array(fs.readFileSync(BELGE2_PATH)), 'belge2', async () => '');
  const an2p4 = s2.analysis(3);
  const g2p4 = extractStoryTextGroups(an2p4);
  const peGrp = g2p4.find((g) => g.lines.join(' ').includes('Look! Our P.E.'));
  assert.ok(peGrp && peGrp.lines.join(' ').includes('9.45'), '9.45 must merge into its enclosing bubble text');
  const peEnc = matchEnclosingBubble(peGrp, an2p4.atoms.gfx, g2p4, 595 * 842, an2p4, null);
  // Same hand-drawn sketch outline as belge2 p3: stays in the artwork, the merged text is live on top.
  assert.equal(peEnc, null, 'sketch-outline P.E. bubble is not vectorised (stays in the image)');
  assert.equal(peGrp.rot, 0);

  const an2p2 = s2.analysis(1);
  const tfBlock = an2p2.seg.blocks.find((b) => b.y > 600 && b.bw > 400);
  assert.ok(tfBlock, 'TRUE/FALSE block must exist on belge2 page 2');
  // The block holds the heading, the TRUE / FALSE columns and the statement list as separate parts;
  // each numbered statement must be its own paragraph in the editor model (lines never reflow together).
  const paras = tfBlock.parts.flatMap((p) => findClusters(an2p2, p).flatMap((c) => buildTextModel(an2p2, p, c).paras || []));
  const items = paras.filter((q) => /^\d{1,2}\.Alex\b/.test((q.text || '').trim()));
  assert.equal(items.length, 10, `1.Alex..10.Alex must split into separate items (got ${items.length})`);
  // Check-box targets are the editor's sections: one per text model (as openAllModels builds them).
  const fakeSecs = tfBlock.parts.flatMap((p) => openAllModels(an2p2, p)).map((model) => ({ model }));
  assert.ok(fakeSecs.some((s) => /^TRUE\s+TRUE/.test(s.model.text.trim())), 'TRUE column section present');
  const targets = filterCheckBoxTargets(fakeSecs);
  assert.ok(targets.every((s) => !/^(?:(?:true|false)\s*)+$/i.test(s.model.text.trim())), 'TRUE/FALSE must be excluded from checkbox targets');
  assert.equal(targets.length, 1, 'only the statement list is a checkbox target');
  assert.ok(!targets[0].model.text.includes('Read the statements'), 'bold heading must be excluded from checkbox targets');
});

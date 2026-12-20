import test from 'node:test';
import assert from 'node:assert/strict';
import { swapDirection, blockRect, reorderBlocksLayer } from '../src/model/blockOps.js';
import { planResize, planMultiResize, applyMultiResizePlan } from '../src/model/clamp.js';
import { step2Commands } from '../src/app/step2Commands.js';
import { splitPieces } from '../src/engines/story/storySplit.js';
import { buildStoryBlocks } from '../src/engines/story/storyVisuals.js';
import { rectObj, discObj, paint } from './tools/splitFixture.mjs';
import { decomposeBlocks } from '../src/core/areaObjects.js';

test('swapDirection nudges small side QR-code block out of the way so vertical swap succeeds', () => {
  const page = {
    w: 595, h: 842,
    blocks: [
      { id: 'ex11', kind: 'group', x: 50, y: 120, s: 1, bw: 360, bh: 150, parts: [{ id: 'p1', dx: 0, dy: 0, dw: 360, dh: 150, sc: 1 }] },
      { id: 'qr', kind: 'group', x: 450, y: 120, s: 1, bw: 60, bh: 70, parts: [{ id: 'p2', dx: 0, dy: 0, dw: 60, dh: 70, sc: 1 }] },
      { id: 'blog', kind: 'group', x: 50, y: 290, s: 1, bw: 470, bh: 220, parts: [{ id: 'p3', dx: 0, dy: 0, dw: 470, dh: 220, sc: 1 }] },
    ],
  };
  const res = swapDirection(page, 'ex11', 'down');
  assert.equal(res, 'swapped');
  const blog = page.blocks.find((b) => b.id === 'blog');
  const ex11 = page.blocks.find((b) => b.id === 'ex11');
  const qr = page.blocks.find((b) => b.id === 'qr');
  assert.equal(blog.y, 120);
  assert.ok(ex11.y > blog.y + blog.bh - 1);
  // QR code was nudged into free space without overlapping blog or ex11
  const rb = blockRect(blog), rq = blockRect(qr);
  const ov = !(rq.x + rq.w <= rb.x || rb.x + rb.w <= rq.x || rq.y + rq.h <= rb.y || rb.y + rb.h <= rq.y);
  assert.equal(ov, false);
});

test('planMultiResize & applyMultiResizePlan scale multiple selected blocks proportionally', () => {
  const page = {
    w: 595, h: 842,
    blocks: [
      { id: 'b1', kind: 'inserted', x: 100, y: 100, s: 1, bw: 100, bh: 60, parts: [] },
      { id: 'b2', kind: 'inserted', x: 220, y: 100, s: 1, bw: 100, bh: 60, parts: [] },
    ],
  };
  const plan = planMultiResize(page, ['b1', 'b2'], 1.5, 'se');
  assert.ok(plan && !plan.unchanged);
  assert.equal(Math.round(plan.w), 330);
  const res = applyMultiResizePlan(page, plan);
  assert.equal(res, true);
  assert.equal(page.blocks[0].x, 100);
  assert.equal(page.blocks[0].s, 1.5);
  assert.equal(page.blocks[1].x, 280);
  assert.equal(page.blocks[1].s, 1.5);
});

test('openFindBar toggles closed when called a second time while open', () => {
  let closed = false;
  const ctx = {
    session: {},
    findBarOpen: true,
    _findBar: { focus() {}, destroy() {} },
    closeFindBar() { closed = true; this.findBarOpen = false; },
  };
  step2Commands.openFindBar.call(ctx);
  assert.equal(closed, true);
  assert.equal(ctx.findBarOpen, false);
});

test('splitPieces keeps two comic panel pictures that share a border edge apart', () => {
  // two raster panels side by side: a straight shared edge is far below the
  // 50% contact two pictures need to join
  const objs = [rectObj(10, 10, 60, 50, [120, 160, 200], 1, 'image'), rectObj(60, 10, 110, 50, [200, 160, 120], 2, 'image')];
  const seg = splitPieces(paint(120, 60, objs), 120, 60, 120, 60, { objs });
  assert.equal(seg.islands.length, 2, 'left and right panels stay separate pieces');
});
test('decomposeBlocks attaches PDF /Link URI to overlapping visual photo/QR object', () => {
  const page = {
    id: 'p1', w: 595, h: 842, srcIndex: 0,
    blocks: [{
      id: 'bqr', kind: 'group', x: 450, y: 120, s: 1, bw: 60, bh: 60,
      parts: [{ id: 'p1', kind: 'obj', obj: 'photo', src: { x: 450, y: 120, w: 60, h: 60 }, full: { x: 450, y: 120, w: 60, h: 60 }, keep: [0], keepG: [], dx: 0, dy: 0, dw: 60, dh: 60, sc: 1 }],
    }],
  };
  const fakeAn = {
    links: [{ idx: 0, b: { x0: 452, y0: 122, x1: 508, y1: 178 }, uri: 'https://ders.eba.gov.tr/qr' }],
  };
  const fakeSession = {
    ensurePage() {},
    analysis() { return fakeAn; },
  };
  const ctx = decomposeBlocks(fakeSession, page, ['bqr']);
  assert.equal(ctx.objects.length, 1);
  assert.equal(ctx.objects[0].linkUri, 'https://ders.eba.gov.tr/qr');
});

test('splitPieces separates touching differently-colored discs (small contact, colour change)', () => {
  const objs = [discObj(42, 45, 28, [253, 141, 3], 1), discObj(92, 45, 28, [167, 221, 234], 2)];
  const seg = splitPieces(paint(140, 90, objs), 140, 90, 140, 90, { objs });
  assert.equal(seg.islands.length, 2);
});
test('buildStoryBlocks preserves PDF paint order (_zOp) so foreground ? badge sits above starburst', () => {
  const pieces = [{ id: 1, x: 240, y: 438, w: 50, h: 48, maxOp: 1053, imgId: 'img1' }];
  const textEntries = [
    { enc: { maxOp: 1034 }, block: { id: 'burst', x: 159, y: 442, bw: 142, bh: 109, inserted: { type: 'text', paras: [{ text: 'We sit on it.' }] } } },
    { enc: null, block: { id: 'title', x: 20, y: 20, bw: 120, bh: 30, inserted: { type: 'text', paras: [{ text: 'Classroom Life' }] } } },
  ];
  const { orderedStoryBlocks } = buildStoryBlocks(pieces, textEntries, { w: 595, h: 842 });
  assert.deepEqual(orderedStoryBlocks.map((b) => b.inserted?.imgId || b.id), ['burst', 'img1', 'title']);
});
test('reorderBlocksLayer supports 4-step forward/backward/front/back while keeping _ghostBg at index 0', () => {
  const page = {
    blocks: [
      { id: 'bg', _ghostBg: true, behind: true, x: 0, y: 0, s: 1, bw: 595, bh: 842, parts: [] },
      { id: 'b1', x: 50, y: 50, s: 1, bw: 100, bh: 100, parts: [] },
      { id: 'far', x: 400, y: 400, s: 1, bw: 50, bh: 50, parts: [] },
      { id: 'b2', x: 70, y: 70, s: 1, bw: 100, bh: 100, parts: [] },
      { id: 'b3', x: 80, y: 80, s: 1, bw: 100, bh: 100, parts: [] },
    ],
  };
  // 'forward' skips non-overlapping 'far' and steps over overlapping 'b2'
  assert.equal(reorderBlocksLayer(page, ['b1'], 'forward'), true);
  assert.deepEqual(page.blocks.map((b) => b.id), ['bg', 'far', 'b2', 'b1', 'b3']);
  assert.equal(reorderBlocksLayer(page, ['b1'], 'backward'), true);
  assert.deepEqual(page.blocks.map((b) => b.id), ['bg', 'far', 'b1', 'b2', 'b3']);
  assert.equal(reorderBlocksLayer(page, ['b1'], 'front'), true);
  assert.deepEqual(page.blocks.map((b) => b.id), ['bg', 'far', 'b2', 'b3', 'b1']);
  assert.equal(reorderBlocksLayer(page, ['b1'], 'back'), true);
  assert.deepEqual(page.blocks.map((b) => b.id), ['bg', 'b1', 'far', 'b2', 'b3']);
});

test('splitPieces keeps an opaque classroom scene one piece with the coloured shapes drawn on it', () => {
  const objs = [
    rectObj(10, 10, 150, 90, [210, 225, 200], 1, 'image'),
    rectObj(25, 25, 65, 65, [180, 120, 60], 2),
    rectObj(66, 25, 120, 65, [60, 80, 90], 3),
  ];
  const seg = splitPieces(paint(160, 100, objs), 160, 100, 160, 100, { objs });
  assert.equal(seg.islands.length, 1);
});
test('planResize shrinks a full-width free block smoothly from nw corner', () => {
  const page = {
    w: 595, h: 842,
    blocks: [{ id: 'scene', free: true, x: 0, y: 120, s: 1, bw: 595, bh: 280, parts: [] }],
  };
  const plan = planResize(page, 'scene', 0.75, 'nw');
  assert.ok(plan && !plan.unchanged);
  assert.equal(Math.round(plan.f * 100), 75);
});

test('blockMenuItems enables Böl ve Ayır above Kırp on Story Mode inserted text & group blocks', async () => {
  const { blockMenuItems } = await import('../src/ui/workspace/contextMenu.js');
  const bText = { id: 'st1', free: true, x: 50, y: 50, bw: 120, bh: 40, s: 1, parts: [], inserted: { type: 'text', paras: [] } };
  const pg = { id: 'p1', w: 595, h: 842, blocks: [bText], deleted: [], erase: [] };
  const app = {
    session: { pages: [pg], selection: { pageId: 'p1', ids: new Set(['st1']) } },
    selBlocks: () => [bText],
    cmdState: () => ({ enabled: true }),
  };
  const items = blockMenuItems(app, pg, true).filter((x) => x !== '-');
  const splitIdx = items.findIndex((x) => x.cmd === 'tool:split');
  const cropIdx = items.findIndex((x) => x.cmd === 'ctxCrop');
  assert.ok(splitIdx >= 0 && cropIdx === splitIdx + 1, 'Böl ve Ayır sits directly above Kırp');
  assert.equal(items[splitIdx].disabled, false);
  assert.equal(items[cropIdx].disabled, false);
});

test('Controller move never nudges another block (logo/badge/page number are ordinary blocks)', async () => {
  const { Controller } = await import('../src/core/controller.js');
  const { EventBus } = await import('../src/core/eventBus.js');
  const table = { id: 'tbl', free: true, x: 80, y: 120, bw: 430, bh: 280, s: 1, parts: [] };
  const logo = { id: 'logo', free: true, x: 470, y: 20, bw: 70, bh: 32, s: 1, parts: [] };
  const page = { id: 'pg', srcIndex: null, w: 595, h: 842, blocks: [table, logo], deleted: [], erase: [] };
  const session = {
    pages: [page], dirty: false, selection: { pageId: 'pg', ids: new Set(['tbl']) },
    history: { push() {} }, ensurePage() {},
  };
  const ctrl = new Controller(session, new EventBus());
  ctrl.commit(page, 'move', () => { table.y = 15; });
  assert.deepEqual([logo.x, logo.y], [470, 20], 'moving the table leaves the logo exactly where it was');
});

test('buildStoryBlocks places labels above scene pieces while keeping tiny corner stickers on top', () => {
  const sceneIsl = { id: 'scene', x: 0, y: 118, w: 595, h: 312, maxOp: 980, imgId: 'img_scene' };
  const stickerIsl = { id: 'qmark', x: 280, y: 438, w: 28, h: 26, maxOp: 1055, imgId: 'img_q' };
  const seatEntry = {
    enc: { maxOp: 908 },
    group: { b: { x0: 60, y0: 238, x1: 86, y1: 253 } },
    block: { id: 'seat', kind: 'inserted', x: 42, y: 231, bw: 71, bh: 30, s: 1, parts: [], inserted: { type: 'text', paras: [] } },
  };
  const bubbleEntry = {
    enc: { maxOp: 1028 },
    group: { b: { x0: 197, y0: 466, x1: 262, y1: 519 } },
    block: { id: 'bub', kind: 'inserted', x: 150, y: 439, bw: 154, bh: 124, s: 1, parts: [], inserted: { type: 'text', paras: [] } },
  };
  const { orderedStoryBlocks } = buildStoryBlocks([sceneIsl, stickerIsl], [seatEntry, bubbleEntry], { w: 595, h: 842 });
  const ids = orderedStoryBlocks.map((b) => b.inserted?.imgId || b.id);
  assert.ok(ids.indexOf('img_scene') < ids.indexOf('seat'), 'Seat label sits above Classroom scene');
  assert.ok(ids.indexOf('bub') < ids.indexOf('img_q'), 'Tiny corner ? sticker sits above bubble border');
});

test('Phase 1: insertedWritableRect locks fixedBox.oy and applySingleInsertedEdit enforces +1 line shrink cap', async () => {
  const { insertedWritableRect, applySingleInsertedEdit } = await import('../src/core/insertedBlocks.js');
  const ins = {
    type: 'text',
    paras: [{ text: "What's your favourite lesson?" }],
    size: 12,
    font: 'Carlito-Regular.ttf',
    align: 'center',
    lineStep: 15,
    box: { shape: 'bubble-tl', fc: '#ffffff', bc: '#000000', bw: 1.5, fo: 1, bo: 1 },
    fixedBox: { bw: 180, bh: 70, bodyOffX: 0, bodyOffY: 20, bodyW: 180, bodyH: 50, ox: 20, oy: 32 },
  };
  const wr = insertedWritableRect(ins, { x: 100, y: 200, w: 180, h: 70 });
  assert.equal(wr.y, 232, 'keeps exact fixedBox.oy vertical position in Düzenle');

  const blk = { id: 'b1', x: 100, y: 200, bw: 180, bh: 70, s: 1, inserted: structuredClone(ins) };
  const longText = "What's your favourite lesson? ".repeat(12).trim();
  const fakeObj = { type: 'text', deleted: false, edit: { clusters: [{ paras: [{ text: longText }], k: 0.7 }] } };
  await applySingleInsertedEdit(blk, [fakeObj], ins.box);
  assert.ok(blk.inserted.size < 12, 'font shrinks to fit +1 line cap');
  assert.ok(blk.bh <= 70 + 35, 'bubble height stays bounded by +1 line rule');
});

test('Phase 1: buildStoryBlocks promotes ? sticker grazing rotated text bbox when glyphs do not overlap', () => {
  const stickerIsl = { id: 'q1', x: 240, y: 438, w: 50, h: 48, maxOp: 1053, imgId: 'img_q1' };
  const burstEntry = {
    enc: { maxOp: 1028 },
    group: {
      b: { x0: 197, y0: 466, x1: 262, y1: 519 },
      glyphs: [{ b: { x0: 200, y0: 470, x1: 215, y1: 485 } }, { b: { x0: 220, y0: 485, x1: 245, y1: 505 } }],
    },
    block: { id: 'burst', kind: 'inserted', x: 150, y: 439, bw: 154, bh: 124, s: 1, parts: [], inserted: { type: 'text', paras: [] } },
  };
  const { orderedStoryBlocks } = buildStoryBlocks([stickerIsl], [burstEntry], { w: 595, h: 842 });
  const ids = orderedStoryBlocks.map((b) => b.inserted?.imgId || b.id);
  assert.ok(ids.indexOf('burst') < ids.indexOf('img_q1'), 'sticker stays above burst even when grazing rotated g.b corner');
});

test('Phase 1: syncRowCard moves all TRUE/FALSE choices deterministically without bunching when row 6 wraps', async () => {
  const { setupAeRowSync } = await import('../src/ui/modals/ae/aeRowSync.js');
  const s5 = { id: 's5', type: 'text', x: 26, y: 708, w: 200, h: 17, dw: 200, dh: 17, src: { x: 26, y: 708, w: 200, h: 17 }, _base: { x: 26, y: 708, w: 200, h: 17, dw: 200, dh: 17, src: { x: 26, y: 708, w: 200, h: 17 } } };
  const s6 = { id: 's6', type: 'text', x: 26, y: 726, w: 200, h: 34, dw: 200, dh: 34, src: { x: 26, y: 726, w: 200, h: 17 }, _base: { x: 26, y: 726, w: 200, h: 17, dw: 200, dh: 17, src: { x: 26, y: 726, w: 200, h: 17 } } };
  const s7 = { id: 's7', type: 'text', x: 26, y: 744, w: 200, h: 17, dw: 200, dh: 17, src: { x: 26, y: 744, w: 200, h: 17 }, _base: { x: 26, y: 744, w: 200, h: 17, dw: 200, dh: 17, src: { x: 26, y: 744, w: 200, h: 17 } } };
  const mkCh = (id, x, y, host) => ({ id, type: 'text', cell: { col: x > 450 ? 1 : 0 }, x, y, w: 40, h: 18, dw: 40, dh: 18, _isChoiceFor: host, _base: { x, y, w: 40, h: 18, dw: 40, dh: 18 } });
  const c5 = mkCh('c5', 413, 702, s5), c6 = mkCh('c6', 413, 720, s6), c7 = mkCh('c7', 413, 739, s7);
  const objs = [s5, s6, s7, c5, c6, c7];
  const { syncRowCard } = setupAeRowSync({ objs, isUnit: () => false, scaleOf: () => 1, place: () => {}, render: async () => {} });
  const card = {
    panel: null,
    rows: [
      { text: s5, choices: [c5], bars: [], boxes: [] },
      { text: s6, choices: [c6], bars: [], boxes: [] },
      { text: s7, choices: [c7], bars: [], boxes: [] },
    ],
    bars: [], boxes: [], memberSet: new Set(objs), baseCardDxUi: 0, choiceColXs: [413],
  };
  await syncRowCard(card, { renderPreview: false });
  assert.equal(s7.y, 761, 'row 7 shifted down by +17pt');
  assert.ok(c6.y > c5.y + 18 && c7.y > c6.y + 18, 'choices stay evenly spaced and vertically centered with their statements');
  assert.ok(Math.abs((c7.y + c7.h / 2) - (s7.y + s7.h / 2)) < 0.5, 'row 7 choice centered on row 7');
});

test('Phase 2: pasteAtPoint places copied block at mouse point and shifts left when too wide for right edge', async () => {
  const { pasteOps } = await import('../src/app/pasteOps.js');
  let placedPt = null;
  const fakeApp = {
    ...pasteOps,
    session: { insertFlow: true },
    copiedBlocks: {
      blocks: [{ id: 'src1', kind: 'inserted', x: 10, y: 10, bw: 200, bh: 60, s: 1, parts: [], inserted: { type: 'text', paras: [{ text: 'Test' }] } }],
      images: [],
      srcIndex: null,
    },
    placeInsertedBlock(_page, _blk, pt) { placedPt = pt; },
  };
  const page = { id: 'p1', w: 595, h: 842, blocks: [] };
  const ok = await fakeApp.pasteAtPoint(page, { x: 520, y: 120 });
  assert.equal(ok, true);
  assert.equal(placedPt.x, 595 - 200 - 8, 'clamped left so wide pasted block stays inside right page margin');
  assert.equal(placedPt.y, 120, 'keeps exact mouse Y when it fits');
});

test('Phase 3: pickDominantFontAndSize picks majority font/size from selection or whole block', async () => {
  const { pickDominantFontAndSize } = await import('../src/ui/modals/ae/aeStyleMenu.js');
  const ed = {
    baseSize: 11,
    value: () => [{
      text: 'Title Body text is much longer here',
      st: [
        { a: 0, b: 5, s: { f: 'lib:Roboto', z: 16, b: 1, c: '#d62828' } },
        { a: 6, b: 35, s: { f: 'lib:Carlito', z: 11 } },
      ],
    }],
  };
  const whole = pickDominantFontAndSize([{ ed, range: null }], null);
  assert.equal(whole.font, 'lib:Carlito');
  assert.equal(whole.setSize, 11);

  const selTitle = pickDominantFontAndSize([{ ed, range: { i0: 0, s0: 0, i1: 0, e1: 5 } }], null);
  assert.equal(selTitle.font, 'lib:Roboto');
  assert.equal(selTitle.setSize, 16);
});

test('Phase 3: parsePageRange & formatPageRange handle single pages, ranges, reverse ranges, and duplicates', async () => {
  const { parsePageRange, formatPageRange } = await import('../src/ui/modals/pdfPagePickerModal.js');
  const idxs = parsePageRange('2, 5-8, 14, 7-6, 99', 20);
  assert.deepEqual(idxs, [1, 4, 5, 6, 7, 13]);
  assert.equal(formatPageRange(idxs), '2, 5-8, 14');
});

test('Phase 3: Controller.insertPagesAt supports inserting at index 0 (before page 1) and arbitrary drop slots', async () => {
  const { Controller } = await import('../src/core/controller.js');
  const { EventBus } = await import('../src/core/eventBus.js');
  const p1 = { id: 'p1' }, p2 = { id: 'p2' }, pNew = { id: 'pNew' };
  const session = { pages: [p1, p2], dirty: false, history: { push() {} } };
  const ctrl = new Controller(session, new EventBus());
  ctrl.insertPagesAt(0, [pNew]);
  assert.deepEqual(session.pages.map((p) => p.id), ['pNew', 'p1', 'p2']);
});

test('Audit: pickDominantFontAndSize resolves concrete orig font & size from mixed PDF charGlyphs', async () => {
  const { pickDominantFontAndSize } = await import('../src/ui/modals/ae/aeStyleMenu.js');
  const mkG = (id, hsize) => ({ g: { font: { id }, hsize } });
  const ed = {
    baseSize: 10,
    model: {
      charGlyph: [
        mkG('F1', 16), mkG('F1', 16), mkG('F1', 16),
        mkG('F2', 11), mkG('F2', 11), mkG('F2', 11), mkG('F2', 11), mkG('F2', 11), mkG('F2', 11),
      ],
    },
    value: () => [{ text: 'AbcDefghi' }],
  };
  const res = pickDominantFontAndSize([{ ed, range: null }], { orig: [{ id: 'F1' }, { id: 'F2' }], lib: [] });
  assert.equal(res.font, 'F2');
  assert.equal(res.setSize, 11);
});

test('Audit: applySingleInsertedEdit preserves speech bubble fixedBox.oy across repeated edits', async () => {
  const { applySingleInsertedEdit } = await import('../src/core/insertedBlocks.js');
  const block = {
    id: 'b1', x: 50, y: 50, bw: 160, bh: 70, s: 1,
    inserted: {
      type: 'text', size: 11, font: 'Carlito-Regular.ttf', align: 'center',
      paras: [{ text: 'Hello there' }],
      box: { shape: 'round', fc: '#ffffff', bc: '#000000', bw: 1.5 },
      fixedBox: { bw: 160, bh: 70, bodyOffX: 0, bodyOffY: 0, bodyW: 160, bodyH: 70, ox: 30, oy: 12, textH: 14 },
    },
  };
  const objs = [{
    id: 'o1', type: 'text', deleted: false,
    edit: { clusters: [{ k: 1, paras: [{ text: 'Hello friend' }] }] },
  }];
  const ok = await applySingleInsertedEdit(block, objs);
  assert.equal(ok, true);
  assert.ok(Math.abs(block.inserted.fixedBox.oy - 12) < 3, `expected oy near 12, got ${block.inserted.fixedBox.oy}`);
  assert.ok(block.x >= 0 && block.y >= 0);
});

test('Feedback: guessLibraryFontId & pickUniformClearStyle fall back to closest library font when orig is empty', async () => {
  const { guessLibraryFontId } = await import('../src/engines/text/fontMatch.js');
  const { pickUniformClearStyle } = await import('../src/ui/modals/sectionEditorOps.js');
  const fonts = { orig: [], lib: [{ id: 'lib:Carlito', family: 'Carlito' }, { id: 'lib:Tinos', family: 'Tinos' }, { id: 'lib:Cousine', family: 'Cousine' }] };
  const serifEd = { baseSize: 12, model: { refGlyph: { g: { font: { baseFont: 'TimesNewRomanPSMT', style: { serif: true } } } }, charGlyph: [], paras: [{ text: 'Hello' }] } };
  const monoEd = { baseSize: 11, model: { refGlyph: { g: { font: { baseFont: 'CourierNewPSMT', style: { mono: true } } } }, charGlyph: [], paras: [{ text: 'Code' }] } };
  assert.equal(guessLibraryFontId([serifEd], fonts), 'lib:Tinos');
  assert.equal(pickUniformClearStyle([serifEd], fonts).font, 'lib:Tinos');
  assert.equal(pickUniformClearStyle([monoEd], fonts).font, 'lib:Cousine');
});

test('Feedback: fitCopiedPdfPageToPortrait normalizes both portrait and landscape pages to host paper scale', async () => {
  const { PDFDocument } = await import('../vendor/pdf-lib.esm.min.js');
  const { fitCopiedPdfPageToPortrait } = await import('../src/engines/pdf/normalizePageSize.js');
  const doc = await PDFDocument.create();
  const portPg = doc.addPage([595, 842]);
  const landPg = doc.addPage([842, 595]);
  assert.equal(fitCopiedPdfPageToPortrait(doc, portPg, 515, 728), true);
  assert.deepEqual([Math.round(portPg.getMediaBox().width), Math.round(portPg.getMediaBox().height)], [515, 728]);
  assert.equal(fitCopiedPdfPageToPortrait(doc, landPg, 515, 728), true);
  assert.deepEqual([Math.round(landPg.getMediaBox().width), Math.round(landPg.getMediaBox().height)], [728, 515]);
});

test('Feedback: applySectionBoxStyle uses white background when bgMode is white', async () => {
  const { applySectionBoxStyle } = await import('../src/ui/modals/ae/aeOcr.js');
  const paper = { style: {} };
  const el = { classList: { add() {}, remove() {} } };
  const sec = {
    o: { x: 20, y: 20, w: 120, h: 30, bgMode: 'white', boxFillHex: '#ff0000' },
    ed: { paper, el },
    model: { paras: [{ text: 'Text' }] },
  };
  applySectionBoxStyle(sec, null, () => 1, null, []);
  assert.equal(paper.style.backgroundColor || '', '');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { splitPieces, stackPieces } from '../src/engines/story/storySplit.js';
import { pageObjects, planPieces } from '../src/engines/story/storyPieces.js';
import { buildStoryBlocks } from '../src/engines/story/storyVisuals.js';
import { rectObj, discObj, paint } from './tools/splitFixture.mjs';

// a fake analysed page: items in paint order, identity matrix (1 pt = 1 px)
const rectCmds = (b) => [{ op: 'M', pts: [b.x0, b.y0] }, { op: 'L', pts: [b.x1, b.y0] }, { op: 'L', pts: [b.x1, b.y1] }, { op: 'L', pts: [b.x0, b.y1] }, { op: 'Z', pts: [] }];
const item = (kind, b, rgb) => ({ kind, bbox: b, fill: true, stroke: false, fillRgb: rgb, ca: 1, cmds: kind === 'path' ? rectCmds(b) : undefined, _rgb: rgb });
const fakeAn = (items) => ({ M: [1, 0, 0, 1, 0, 0], interp: { items }, atoms: { gfx: [] }, seg: { blocks: [] } });
// paints the given splitter objects like the renderer would (rect / image box)
const render = (W, H, objs) => paint(W, H, objs.map((o) => ({ b: o.b, rgb: o.src.item._rgb })));
const runPasses = (W, H, plan) => {
  const segA = splitPieces(render(W, H, plan.base.objs), W, H, W, H, plan.base);
  const segB = splitPieces(render(W, H, plan.frames.objs), W, H, W, H, plan.frames);
  return { segA, segB };
};

test('fix42: a title splash holding text and an avocado touching the scene come apart from the scene', () => {
  const W = 400, H = 320;
  const scene = item('image', { x0: 20, y0: 70, x1: 380, y1: 230 }, [190, 220, 210]);
  const splash = item('path', { x0: 130, y0: 22, x1: 270, y1: 71 }, [250, 204, 21]);
  const avocado = item('image', { x0: 50, y0: 229, x1: 96, y1: 295 }, [110, 175, 65]);
  const an = fakeAn([scene, splash, avocado]);
  const plan = planPieces(an, pageObjects(an, W, H), { textGroups: [{ b: { x0: 150, y0: 32, x1: 250, y1: 58 }, size: 15 }], pageW: W, pageH: H });
  assert.deepEqual([...plan.frameItems], [splash], 'the splash is the frame of the title');
  const { segA, segB } = runPasses(W, H, plan);
  assert.equal(segA.islands.length, 2, 'scene and avocado stay two pieces (two pictures touching on one edge)');
  assert.equal(segB.islands.length, 1);
  const sc = segA.islands.find((i) => i.w > 300);
  assert.ok(sc && sc.y >= 70 && sc.y + sc.h <= 230, 'the scene piece takes nothing of the splash or the avocado');
});

test('fix42: a speech bubble over a girl takes none of her pixels and she stays whole under it', () => {
  const W = 300, H = 300;
  const circle = item('path', { x0: 20, y0: 20, x1: 160, y1: 160 }, [255, 220, 120]);
  const girl = item('image', { x0: 40, y0: 30, x1: 140, y1: 170 }, [200, 120, 90]);
  const bubble = item('path', { x0: 60, y0: 140, x1: 260, y1: 200 }, [255, 255, 255]);
  bubble.stroke = true; bubble.strokeRgb = [0, 0, 0];
  const an = fakeAn([circle, girl, bubble]);
  const plan = planPieces(an, pageObjects(an, W, H), { textGroups: [{ b: { x0: 80, y0: 155, x1: 240, y1: 185 }, size: 12 }], pageW: W, pageH: H });
  assert.deepEqual([...plan.frameItems], [bubble]);
  const { segA, segB } = runPasses(W, H, plan);
  assert.equal(segA.islands.length, 1, 'girl and her circle are one picture');
  const g = segA.islands[0];
  assert.equal(g.y + g.h, 170, 'the girl keeps her body down to her own bottom edge (drawn without the bubble)');
  assert.equal(segB.islands.length, 1);
  const bb = segB.islands[0];
  assert.deepEqual([bb.x, bb.y, bb.w, bb.h], [60, 140, 200, 60], 'the bubble piece is exactly the bubble');
  const z = stackPieces(segA, segB, segA.islands, segB.islands);
  assert.ok(z[1] > z[0], 'the bubble (painted later) stays above the girl');
});

test('fix42: starburst spikes (tiny separate marks next to it) join the starburst frame', () => {
  const W = 200, H = 200;
  const burst = item('path', { x0: 50, y0: 50, x1: 150, y1: 150 }, [255, 255, 255]);
  const spikes = [
    item('path', { x0: 40, y0: 90, x1: 47, y1: 96 }, [0, 0, 0]),
    item('path', { x0: 153, y0: 60, x1: 160, y1: 70 }, [0, 0, 0]),
    item('path', { x0: 95, y0: 152, x1: 100, y1: 160 }, [0, 0, 0]),
  ];
  const far = item('path', { x0: 5, y0: 5, x1: 12, y1: 12 }, [0, 0, 0]);
  const an = fakeAn([burst, ...spikes, far]);
  const plan = planPieces(an, pageObjects(an, W, H), { textGroups: [{ b: { x0: 70, y0: 90, x1: 130, y1: 110 }, size: 12 }], pageW: W, pageH: H });
  for (const s of spikes) assert.ok(plan.frameItems.has(s), 'spike is part of the starburst');
  assert.ok(!plan.frameItems.has(far), 'a far mark is not');
  const { segB } = runPasses(W, H, plan);
  assert.equal(segB.islands.length, 1, 'one starburst piece with its spikes');
  const s = segB.islands[0];
  assert.ok(s.x <= 40 && s.x + s.w >= 160 && s.y + s.h >= 160);
});

test('fix42: contact under 10% of the shorter outline is ignored; a long same-colour contact joins', () => {
  // two squares touching on 3 pt of edge (outline 160 pt): 2% -> separate
  const a = rectObj(10, 10, 50, 50, [200, 60, 60], 1), b = rectObj(50, 47, 90, 87, [200, 60, 60], 2);
  let seg = splitPieces(paint(100, 100, [a, b]), 100, 100, 100, 100, { objs: [a, b] });
  assert.equal(seg.islands.length, 2);
  // the same squares sharing a whole side: joined
  const c = rectObj(50, 10, 90, 50, [200, 60, 60], 2);
  seg = splitPieces(paint(100, 100, [a, c]), 100, 100, 100, 100, { objs: [a, c] });
  assert.equal(seg.islands.length, 1);
});

test('fix42: a colour change weakens a contact (same geometry: same colour joins, a colour step does not)', () => {
  // contact 24 pt on a 160 pt outline = 15%: >= 10% with one colour, 5% across a colour step
  const a = rectObj(10, 10, 50, 50, [60, 120, 200], 1);
  const same = rectObj(50, 20, 90, 44, [60, 120, 200], 2);
  const other = rectObj(50, 20, 90, 44, [250, 220, 40], 2);
  assert.equal(splitPieces(paint(100, 60, [a, same]), 100, 60, 100, 60, { objs: [a, same] }).islands.length, 1);
  assert.equal(splitPieces(paint(100, 60, [a, other]), 100, 60, 100, 60, { objs: [a, other] }).islands.length, 2);
});

test('fix42: tiny marks join the nearby bigger piece; one object drawn as far-apart marks splits', () => {
  const big = discObj(50, 50, 30, [40, 160, 90], 1);
  const dot = rectObj(84, 48, 89, 53, [10, 10, 10], 2); // 25 pt², 4 pt from the disc
  let seg = splitPieces(paint(120, 120, [big, dot]), 120, 120, 120, 120, { objs: [big, dot] });
  assert.equal(seg.islands.length, 1, 'the dot merges into the disc');
  // one path with two arrows 60 pt apart: two pieces
  const arrows = { ...rectObj(5, 5, 115, 20, [0, 0, 0], 3), subs: [[[5, 5], [35, 5], [35, 20], [5, 20]], [[85, 5], [115, 5], [115, 20], [85, 20]]] };
  arrows._paint = { t: 'rect', mask: (x) => x < 35 || x >= 85 };
  seg = splitPieces(paint(120, 30, [arrows]), 120, 30, 120, 30, { objs: [arrows] });
  assert.equal(seg.islands.length, 2);
});

test('fix42: an element painted over a frame renders with the frames and stays above it', () => {
  const W = 600, H = 400;
  const room = item('image', { x0: 0, y0: 0, x1: 300, y1: 200 }, [180, 220, 200]);
  const board = item('path', { x0: 60, y0: 40, x1: 240, y1: 160 }, [40, 50, 60]);
  const book = item('image', { x0: 30, y0: 120, x1: 90, y1: 170 }, [230, 80, 160]);
  const an = fakeAn([room, board, book]);
  const plan = planPieces(an, pageObjects(an, W, H), { textGroups: [{ b: { x0: 120, y0: 90, x1: 180, y1: 105 }, size: 12 }], pageW: W, pageH: H });
  assert.ok(plan.frameItems.has(board) && plan.frameItems.has(book), 'the book over the board is drawn in the frame pass');
  assert.ok(!plan.frameItems.has(room));
});

test('fix42: buildStoryBlocks never puts text inside a picture block; text is always above', () => {
  const pieces = [{ id: 1, x: 0, y: 0, w: 300, h: 200, maxOp: 3, imgId: 'scene' }, { id: 2, x: 60, y: 40, w: 180, h: 120, maxOp: 9, imgId: 'board' }];
  const entries = [
    { enc: null, block: { id: 'lbl', kind: 'inserted', x: 120, y: 90, bw: 60, bh: 15, inserted: { type: 'text', paras: [{ text: 'Smart board' }] } } },
    { enc: { maxOp: 2 }, block: { id: 'bub', kind: 'inserted', x: 10, y: 10, bw: 60, bh: 30, inserted: { type: 'text', paras: [{ text: 'Hi' }] } } },
  ];
  const r = buildStoryBlocks(pieces, entries, { w: 595, h: 842 });
  for (const v of r.visualBlocks) {
    assert.equal(v.inserted.type, 'image');
    assert.equal((v.parts || []).length, 0);
  }
  const order = r.orderedStoryBlocks.map((b) => b.inserted.imgId || b.id);
  assert.deepEqual(order, ['scene', 'board', 'bub', 'lbl']);
});

test('fix42: table cells tiled edge to edge are not frames, the grid stays one picture', () => {
  const W = 600, H = 400, items = [], groups = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const b = { x0: 50 + c * 80, y0: 50 + r * 30, x1: 130 + c * 80, y1: 80 + r * 30 };
    items.push(item('path', b, [240, 250, 255]));
    groups.push({ b: { x0: b.x0 + 20, y0: b.y0 + 8, x1: b.x0 + 60, y1: b.y0 + 20 }, size: 10 });
  }
  const an = fakeAn(items);
  const plan = planPieces(an, pageObjects(an, W, H), { textGroups: groups, pageW: W, pageH: H });
  assert.equal(plan.frameItems.size, 0);
});

test('fix42: a picture that only grazes the box of an earlier frame stays with the other pictures', () => {
  const W = 600, H = 800;
  const circle = item('path', { x0: 150, y0: 530, x1: 270, y1: 660 }, [240, 250, 255]); // a labelled circle (frame)
  const girl = item('image', { x0: 50, y0: 640, x1: 175, y1: 770 }, [200, 120, 90]); // painted later, grazes its corner
  const an = fakeAn([circle, girl]);
  const plan = planPieces(an, pageObjects(an, W, H), { textGroups: [{ b: { x0: 180, y0: 620, x1: 240, y1: 640 }, size: 12 }], pageW: W, pageH: H });
  assert.ok(plan.frameItems.has(circle));
  assert.ok(!plan.frameItems.has(girl), 'the girl renders in the base pass, whole');
});

test('fix42: a frame drawn as fill + border (same box) is one frame, never two stacked layers', () => {
  const W = 600, H = 800;
  const fill = item('path', { x0: 10, y0: 600, x1: 580, y1: 790 }, [245, 250, 250]);
  const border = item('path', { x0: 9, y0: 599, x1: 581, y1: 791 }, [120, 160, 140]);
  const an = fakeAn([fill, border]);
  const plan = planPieces(an, pageObjects(an, W, H), { textGroups: [{ b: { x0: 30, y0: 610, x1: 300, y1: 625 }, size: 12 }], pageW: W, pageH: H });
  assert.ok(plan.frameItems.has(fill) && plan.frameItems.has(border));
  assert.equal(plan.frames.groups.length, 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseToUnicode } from '../src/engines/pdf/cmap.js';
import { extractWatermarks, extractOuterFrames, orderBlockLayers } from '../src/engines/segmentation/watermarks.js';
import { canMergeLines } from '../src/engines/story/storyHelpers.js';
import { blockHasPartAt, collides } from '../src/model/blockOps.js';
import { planPieces } from '../src/engines/story/storyPieces.js';

test('fix114.1: parseToUnicode flags full 16-bit identity bfrange instead of allocating 65536 entries', () => {
  const cmap = new TextEncoder().encode(
    '/CIDInit /ProcSet findresource begin begincmap 1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap end',
  );
  const res = parseToUnicode(cmap);
  assert.equal(res.identityRange, true);
  assert.equal(res.map.size, 0);
});

test('fix114.2: orderBlockLayers keeps _extractedOverlay blocks above box/group erasers (not behind)', () => {
  const parent = { id: 'p', kind: 'group', x: 10, y: 10, bw: 400, bh: 400, parts: [{ kind: 'box', editable: true, erase: [{ x: 50, y: 50, w: 80, h: 60 }] }] };
  const overlay = { id: 'ov', kind: 'graphic', _diagram: true, _extractedOverlay: true, free: true, x: 50, y: 50, bw: 80, bh: 60, parts: [{ kind: 'graphic', editable: false, keep: [1] }] };
  const blocks = [overlay, parent];
  orderBlockLayers(blocks);
  assert.equal(overlay.behind, undefined);
  assert.ok(blocks.indexOf(overlay) > blocks.indexOf(parent), 'extracted overlay must paint above its parent eraser');
});

test('fix114.3: extractWatermarks does not absorb opaque black fill-only logo paths via stale stroke color', () => {
  const geo = { width: 595, height: 842 };
  const darkText = { b: { x0: 20, y0: 90, x1: 140, y1: 105 }, rgb: [0, 0, 0], size: 12, text: 'Test line', glyphs: [{ uni: 'T' }, { uni: 'e' }, { uni: 's' }, { uni: 't' }] };
  const paleMesh = { kind: 'path', fill: false, stroke: true, rgb: [77, 77, 77], strokeRgb: [205, 215, 167], ca: 0.7, CA: 0.7, b: { x0: 0, y0: 0, x1: 120, y1: 160 }, area: 19200, item: { sid: 3, depth: 1, strokeRgb: [205, 215, 167] } };
  const blackLogo = { kind: 'path', fill: true, stroke: false, rgb: [0, 0, 0], strokeRgb: [205, 215, 167], ca: 1, CA: 1, b: { x0: 25, y0: 25, x1: 55, y1: 45 }, area: 600, item: { sid: 2, depth: 1, strokeRgb: [205, 215, 167] } };
  const res = extractWatermarks([darkText], [paleMesh, blackLogo], geo);
  assert.equal(res.wmItemSet.has(blackLogo.item), false, 'opaque black fill-only logo piece must not be marked watermark');
});

test('fix114.4: extractOuterFrames extracts large translucent washes and tall pastel zones with diagonal borders', () => {
  const geo = { width: 595, height: 842 };
  const wash = { kind: 'path', fill: true, stroke: false, rgb: [255, 248, 242], ca: 0.52, b: { x0: 150, y0: 250, x1: 580, y1: 700 }, area: 430 * 450, item: {} };
  const diagEdge = { kind: 'path', fill: false, stroke: true, rgb: [255, 244, 217], ca: 1, b: { x0: 151, y0: 260, x1: 190, y1: 690 }, area: 39 * 430, item: {} };
  const res = extractOuterFrames([], [wash, diagEdge], geo);
  assert.equal(res.frameBlocks.length, 1);
  assert.equal(res.gfx.length, 0, 'both translucent wash and its diagonal border stroke are extracted together');
});

test('fix114.5: Story canMergeLines splits at paragraph gaps and keeps hanging-indent continuation lines', () => {
  const mkL = (text, x0, y0, x1, y1) => ({ text, b: { x0, y0, x1, y1 }, size: 10.7, rgb: [0, 0, 0], bold: false, italic: false, angle: 0 });
  const l1 = mkL('Alice: Our teacher is writing.', 38, 300, 233, 311);
  const l2 = mkL('My books are on my desk.', 67, 314, 262, 325);
  const l3 = mkL('Daisy: We are playing football.', 38, 339, 254, 349);
  const blkA = { lines: [l1, l2], b: { x0: 38, y0: 300, x1: 262, y1: 325 }, size: 10.7, rgb: [0, 0, 0], angle: 0 };
  const blkB = { lines: [l3], b: { ...l3.b }, size: 10.7, rgb: [0, 0, 0], angle: 0 };
  assert.equal(canMergeLines(blkA, blkB, []), false, '14pt paragraph gap must not merge after 3pt intra-line gap');

  const r1 = mkL('Robin: We are waiting for the show to', 38, 377, 248, 388);
  const r2 = mkL('start.', 72, 392, 96, 403);
  const blkR1 = { lines: [r1], b: { ...r1.b }, size: 10.7, rgb: [0, 0, 0], angle: 0 };
  const blkR2 = { lines: [r2], b: { ...r2.b }, size: 10.7, rgb: [0, 0, 0], angle: 0 };
  assert.equal(canMergeLines(blkR1, blkR2, []), true, 'hanging-indent continuation line stays with speaker paragraph');
});

test('fix114.6: rotated blocks support rotated hit-testing and rotated AABB page collision', () => {
  // 180x50 block rotated -90deg centered at (50, 300): visual box is [25..75, 210..390]
  const blk = { id: 'r1', x: -40, y: 275, bw: 180, bh: 50, s: 1, rot: -90, free: true, parts: [] };
  assert.equal(blockHasPartAt(blk, { x: 50, y: 220 }), true, 'top of vertical rotated text is clickable');
  assert.equal(blockHasPartAt(blk, { x: 50, y: 380 }), true, 'bottom of vertical rotated text is clickable');
  assert.equal(blockHasPartAt(blk, { x: -20, y: 300 }), false, 'empty unrotated wing outside vertical text is not hit');
  const page = { w: 595, h: 842, blocks: [blk] };
  assert.equal(collides(page, blk, { x: -40, y: 275, s: 1 }), false, 'rotated vertical block inside [25..75] does not collide with left page edge');
});

test('fix114.7: planPieces separates foreground raster photos over big backgrounds and unites stroke-only photo frames', () => {
  const bg = { kind: 'path', fill: true, stroke: false, op: 1, b: { x0: 0, y0: 0, x1: 500, y1: 600 }, area: 300000, item: { id: 'bg', fill: true } };
  const img = { kind: 'image', fill: false, stroke: false, op: 5, b: { x0: 100, y0: 100, x1: 180, y1: 180 }, area: 6400, item: { id: 'img' } };
  const plan1 = planPieces(null, [bg, img], { pageW: 595, pageH: 842 });
  assert.equal(plan1.frames.objs.length, 1, 'photo over large background stays in foreground pass');

  const cardImg = { kind: 'image', fill: false, stroke: false, op: 2, b: { x0: 310, y0: 110, x1: 360, y1: 180 }, area: 3500, item: { id: 'ci' } };
  const cardFrame = { kind: 'path', fill: false, stroke: true, op: 3, b: { x0: 300, y0: 100, x1: 370, y1: 195 }, area: 6650, item: { id: 'cf', stroke: true } };
  const plan2 = planPieces(null, [cardImg, cardFrame], { pageW: 595, pageH: 842 });
  assert.equal(plan2.base.groups.length, 1, 'stroke-only frame and enclosed photo unite into one card');
  assert.equal(plan2.base.groups[0].length, 2);
});

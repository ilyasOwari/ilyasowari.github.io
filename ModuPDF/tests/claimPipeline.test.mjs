import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterAtoms, realContact } from '../src/engines/segmentation/cluster.js';
import { extractOuterFrames } from '../src/engines/segmentation/watermarks.js';
import { mergeBadgeTemplates } from '../src/engines/segmentation/badgeTemplate.js';

const geo = { width: 595, height: 842 };
const box = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });

test('two speech bubbles whose tails graze (<10% contact) stay separate', () => {
  const b1 = { kind: 'path', fill: true, rgb: [250, 230, 240], b: box(134, 287, 270, 328) };
  const b2 = { kind: 'path', fill: true, rgb: [230, 240, 250], b: box(266, 317, 417, 359) };
  assert.equal(realContact(b1.b, b2.b), false);
  assert.equal(clusterAtoms([b1, b2], geo).length, 2);
  // a real overlap (a label box half on a picture) is still one thing
  assert.equal(realContact(box(0, 0, 100, 100), box(60, 60, 160, 160)), true);
  // small pieces of a drawing still attach by any overlap
  assert.equal(realContact(box(0, 0, 100, 100), box(98, 50, 110, 60)), true);
});

test("a coloured panel's outline is the panel's border, not a container frame", () => {
  const fill = { kind: 'path', fill: true, rgb: [200, 235, 210], b: box(68, 74, 518, 358), area: 450 * 284 };
  const outline = { kind: 'path', stroke: true, fill: false, b: box(69, 76, 513, 353), area: 444 * 277 };
  const lines = [0, 1, 2, 3, 4, 5].map((i) => ({ text: `${i + 1}. a line`, baseline: 100 + i * 30, b: box(80, 90 + i * 30, 300, 102 + i * 30) }));
  const { frameBlocks, gfx } = extractOuterFrames(lines, [fill, outline], geo);
  assert.equal(frameBlocks.length, 0);
  assert.ok(gfx.includes(outline));
});

test('badge template marks the joined grid (pad-overlap pass keeps it whole)', () => {
  const cells = 'abc'.split('').map((ch, i) => ({ id: ch, kind: 'group', x: 70 + i * 100, y: 70, bw: 95, bh: 90, parts: [{ kind: 'image' }] }));
  const text = 'abc'.split('').map((ch, i) => ({ text: ch, size: 9, b: box(110 + i * 100, 148, 116 + i * 100, 158) }));
  const gfx = text.map((t) => ({ fill: true, b: box(t.b.x0 - 3, t.b.y0 - 2, t.b.x1 + 3, t.b.y1 + 2), area: 12 * 14 }));
  const blocks = [...cells];
  mergeBadgeTemplates(blocks, text, gfx, (a, b) => { a.parts.push(...b.parts); });
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]._isGrid, true);
});

import { extractDiagramIslands } from '../src/engines/segmentation/diagramIslands.js';
test('a speech bubble carrying its sentence is not a picture island', () => {
  const bubble = { kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], b: box(262, 691, 403, 726), area: 141 * 35, item: { nCurves: 8, nSub: 1 } };
  const line = { text: 'He is having a barbecue.', size: 11, baseline: 712, b: box(275, 700, 385, 715) };
  const r = extractDiagramIslands([line], [bubble], [bubble], geo, (p) => p + Math.random());
  assert.equal(r.diagramBlocks.length, 0);
  assert.equal(r.usedGfxSet.has(bubble), false);
  // a curved artwork with only a short label still is one
  const art = { ...bubble, b: box(100, 100, 200, 200), area: 10000 };
  const lab = { text: 'Seat', size: 10, baseline: 150, b: box(130, 142, 160, 154) };
  assert.equal(extractDiagramIslands([lab], [art], [art], geo, (p) => p + Math.random()).diagramBlocks.length, 1);
});

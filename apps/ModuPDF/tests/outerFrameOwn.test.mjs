import test from 'node:test';
import assert from 'node:assert/strict';
import { extractOuterFrames } from '../src/engines/segmentation/watermarks.js';

// A container frame must draw only its own frame path: a plain page crop also
// carried the texts and boxes inside it, so moving the frame left a copy.
test('outer/container frame part keeps only its own frame paths', () => {
  const geo = { width: 595, height: 842 };
  const frame = { kind: 'path', stroke: true, fill: false, b: { x0: 60, y0: 70, x1: 520, y1: 470 }, area: 460 * 400 };
  const inner = [0, 1, 2, 3, 4].map((i) => ({ kind: 'path', fill: true, rgb: [200, 230, 210], b: { x0: 80 + i * 80, y0: 100, x1: 140 + i * 80, y1: 160 }, area: 3600 }));
  const gfx = [inner[0], frame, ...inner.slice(1)];
  const textAtoms = [0, 1, 2, 3, 4, 5].map((i) => ({ text: `${i + 1}. line`, baseline: 200 + i * 30, b: { x0: 90, y0: 190 + i * 30, x1: 300, y1: 202 + i * 30 } }));
  const { gfx: rest, frameBlocks } = extractOuterFrames(textAtoms, gfx, geo, (p) => p + Math.random());
  assert.equal(frameBlocks.length, 1);
  const p = frameBlocks[0].parts[0];
  assert.equal(p.diagram, true);
  assert.deepEqual(p.keep, [1]);
  assert.deepEqual(p.keepG, []);
  assert.ok(!rest.includes(frame));
});

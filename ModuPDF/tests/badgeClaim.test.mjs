// A small filled shape carrying text (exercise badge "12", highlight behind
// "e.g.") belongs to its text, never to a nearby photo island (6th Grade p4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractDiagramIslands } from '../src/engines/segmentation/diagramIslands.js';

const B = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
const line = (text, b, size = 11) => ({ text, b, size, baseline: b.y1 - 2, glyphs: [...text].map((ch, i) => ({ uni: ch, idx: 100 + i + Math.round(b.x0) * 10, b })) });

test('photo island does not absorb the highlight box or the exercise badge (bbox chaining)', () => {
  const photo = { kind: 'image', b: B(98, 661, 145, 722), area: area(B(98, 661, 145, 722)) };
  const oval = { kind: 'path', stroke: true, b: B(98, 660, 146, 723), area: area(B(98, 660, 146, 723)), item: { nCurves: 4, nSub: 1 } };
  const highlight = { kind: 'path', fill: true, rgb: [150, 210, 240], b: B(74, 655, 92, 666), area: area(B(74, 655, 92, 666)), item: { isRect: true } };
  const badge = { kind: 'path', fill: true, rgb: [230, 30, 60], b: B(55, 636, 71, 648), area: area(B(55, 636, 71, 648)), item: { roundR: 2 } };
  const gfx = [photo, oval, highlight, badge];
  const texts = [
    line('12', B(57, 637, 69, 648), 9),
    line('Work in pairs. Talk about your family and a weekend activity.', B(74, 633, 376, 648)),
    line('e.g.', B(75, 651, 91, 668), 10),
  ];
  const { diagramBlocks, usedGfxSet, usedTextSet } = extractDiagramIslands(texts, gfx, gfx, { width: 595, height: 842 }, () => 'id' + Math.random());
  assert.equal(diagramBlocks.length, 1, 'the photo is still its own island');
  const d = diagramBlocks[0];
  assert.ok(d.x >= 96, `photo block starts at the photo, got x=${d.x.toFixed(1)}`);
  assert.ok(!usedGfxSet.has(highlight), 'highlight stays with "e.g."');
  assert.ok(!usedGfxSet.has(badge), 'badge stays with its heading');
  assert.ok(![...usedTextSet].some((l) => l.text === '12' || l.text === 'e.g.'));
});

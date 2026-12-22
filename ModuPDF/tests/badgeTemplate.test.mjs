// The badge-template rule only fires on a real 1-2-3 / a-b-c sequence of boxed badges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeBadgeTemplates } from '../src/engines/segmentation/badgeTemplate.js';

const blk = (id, x, y, w, h) => ({ id, kind: 'group', x, y, s: 1, bw: w, bh: h, parts: [{ id: id + 'p', kind: 'image', dx: 0, dy: 0, dw: w, dh: h, sc: 1 }] });
function cellsPage(labels, boxed = true) {
  const blocks = [], textAtoms = [], gfx = [];
  labels.forEach((t, i) => {
    const x = 60 + (i % 3) * 160, y = 100 + Math.floor(i / 3) * 200;
    blocks.push(blk('c' + i, x, y, 140, 180));
    const b = { x0: x + 60, y0: y + 160, x1: x + 60 + 7 * t.length, y1: y + 172 };
    textAtoms.push({ text: t, b, size: 10 });
    if (boxed) gfx.push({ fill: [1, 1, 1], b: { x0: b.x0 - 3, y0: b.y0 - 3, x1: b.x1 + 3, y1: b.y1 + 3 }, area: 18 * 18 });
  });
  return { blocks, textAtoms, gfx };
}
const join = (a, b) => { a.parts.push(...b.parts); };

test('badge template: 6 pictures with boxed badges 1..6 become ONE block', () => {
  const { blocks, textAtoms, gfx } = cellsPage(['1', '2', '3', '4', '5', '6']);
  mergeBadgeTemplates(blocks, textAtoms, gfx, join);
  assert.equal(blocks.length, 1);
  const L = cellsPage(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  mergeBadgeTemplates(L.blocks, L.textAtoms, L.gfx, join);
  assert.equal(L.blocks.length, 1);
});

test('badge template does not fire without a real sequence (seating plan names, gaps, unboxed)', () => {
  const names = cellsPage(['Ali', 'Ayşe', 'Can', 'Ece', 'Efe', 'Nur']);
  mergeBadgeTemplates(names.blocks, names.textAtoms, names.gfx, join);
  assert.equal(names.blocks.length, 6, 'names under photos stay separate');
  const gaps = cellsPage(['1', '3', '5', '7', '9', '2']);
  mergeBadgeTemplates(gaps.blocks, gaps.textAtoms, gaps.gfx, join);
  assert.equal(gaps.blocks.length, 6, 'no consecutive run of 3');
  const loose = cellsPage(['1', '2', '3', '4', '5', '6'], false);
  mergeBadgeTemplates(loose.blocks, loose.textAtoms, loose.gfx, join);
  assert.equal(loose.blocks.length, 6, 'numbers without badge boxes are not badges');
});

// A grid of separate photos with name captions: every photo and every name is its own block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildParagraphs, clusterAtoms, groupRows } from '../src/engines/segmentation/cluster.js';

function grid(rows, cols) {
  const atoms = [], lines = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = 60 + c * 160, y = 100 + r * 230;
    atoms.push({ kind: 'image', b: { x0: x, y0: y, x1: x + 140, y1: y + 160 }, area: 140 * 160 });
    const b = { x0: x + 40, y0: y + 170, x1: x + 100, y1: y + 186 };
    lines.push({ text: `Name${r}${c}`, b, baseline: y + 182, size: 14, glyphs: [{ uni: 'N', b, idx: r * 10 + c }] });
  }
  return { atoms, lines };
}

test('photo grid: N photos + N captions stay N image blocks + N text blocks', () => {
  const geo = { width: 842, height: 1190 };
  const { atoms, lines } = grid(4, 5);
  const paras = buildParagraphs(lines, [], { x0: 0, y0: 0, x1: geo.width, y1: geo.height });
  const rows = groupRows(clusterAtoms([...paras, ...atoms], geo), geo);
  assert.equal(rows.length, 40);
  let img = 0, txt = 0;
  for (const row of rows) {
    assert.equal(row.length, 1);
    const kinds = new Set(row[0].members.map((m) => m.kind));
    assert.equal(kinds.size, 1, 'a block never mixes a photo with text');
    if (kinds.has('image')) img++; else txt++;
  }
  assert.deepEqual([img, txt], [20, 20]);
});

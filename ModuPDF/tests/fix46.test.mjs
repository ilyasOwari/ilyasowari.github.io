import test from 'node:test';
import assert from 'node:assert/strict';
import { applySingleInsertedEdit } from '../src/core/insertedBlocks.js';
import { layoutInserted, insFrame } from '../src/engines/text/insertedLayout.js';

async function textBlock(text, extra = {}) {
  const ins = { type: 'text', paras: [{ text }], size: 11, font: 'Carlito-Regular.ttf', align: 'left', lineStep: 13, maxW: 0, box: null };
  const F = insFrame(ins, await layoutInserted(ins));
  return { id: 'b', x: 100, y: 200, bw: F.bw, bh: F.bh, s: 1, inserted: ins, ...extra };
}
const edited = (text) => [{ type: 'text', deleted: false, edit: { clusters: [{ paras: [{ text }], k: 1 }] } }];

test('fix46 Adım 5 (updated fix177): unboxed free text expands freely on 1 line up to page width (wraps only at page edge)', async () => {
  const b = await textBlock('When does Alex have Art?');
  const { x, y, bh } = b;
  await applySingleInsertedEdit(b, edited('When does Alex have Art? Write the answer in a full sentence, please.'), undefined, null, 595);
  assert.equal(b.x, x, 'left edge kept');
  assert.equal(b.y, y, 'top kept');
  assert.equal(b.inserted.maxW, 0, 'no forced narrow origW wrap wall on unboxed text');
  assert.equal(b.bh, bh, 'fits on 1 line without forced wrap');
  assert.equal(b.inserted.size, 11, 'no shrink needed');
});

test('fix46 Adım 5: a text linked to its frame cannot grow, the whole block shrinks to fit', async () => {
  const b = await textBlock('I have music on Tuesday.', { _link: 'L1' });
  const { x, y, bw, bh } = b;
  await applySingleInsertedEdit(b, edited('I have music on Tuesday and Friday afternoon.'));
  assert.ok(b.inserted.size < 11, 'font shrinks');
  assert.ok(b.x >= x - 0.01 && b.x + b.bw <= x + bw + 0.6 && b.y >= y - 0.01 && b.y + b.bh <= y + bh + 0.6, 'inside the original area');
});

test('fix46 Adım 5: an edit that still fits keeps the old behaviour (no wrap width, no shrink)', async () => {
  const b = await textBlock('I have music on Tuesday.', { _link: 'L1' });
  await applySingleInsertedEdit(b, edited('I have music on Monday.'));
  assert.equal(b.inserted.size, 11);
  assert.equal(b.inserted.maxW, 0);
});

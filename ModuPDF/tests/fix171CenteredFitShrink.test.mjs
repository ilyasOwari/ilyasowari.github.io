import test from 'node:test';
import assert from 'node:assert/strict';
import { applySingleInsertedEdit } from '../src/core/insertedBlocks.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';

function makeObj(paras) {
  return {
    type: 'text',
    deleted: false,
    edit: { clusters: [{ paras, k: 1 }] },
  };
}

test('fix171.1: centered unlinked Story text wraps without runaway shrink to 5.5pt', async () => {
  const oldLines = [
    'Bazen güler, ağlarım,',
    'Dikkatim dağılsa da',
    'Bazen kendim başarırım.',
  ];
  const editedLines = [
    'Bazen güler, ağlarım,',
    'Dikkatim dağılsa daAa',
    'Bazen kendim başarırım.A',
  ];
  const baseIns = {
    type: 'text',
    font: 'Nunito-Regular.ttf',
    size: 14,
    lineStep: 19.6,
    align: 'center',
    color: [29, 36, 51],
    maxW: 0,
    origW: 157.68,
    origTotalW: 410,
    origLineCount: 3,
    _calibrated: true,
    paras: oldLines.map((text) => ({ text })),
    box: null,
  };
  const L0 = await layoutInserted(baseIns);
  const blk = {
    id: 'b_poem',
    kind: 'inserted',
    x: 215,
    y: 155,
    s: 1,
    bw: 146,
    bh: L0.h + 4,
    parts: [],
    free: true,
    _storyText: true,
    inserted: structuredClone(baseIns),
  };
  const obj = makeObj(editedLines.map((text) => ({
    text,
    align: 'center',
    st: [{ a: 0, b: Array.from(text).length, s: { z: 14, f: 'lib:Nunito', c: '#1d2433', al: 'center' } }],
  })));
  const ok = await applySingleInsertedEdit(blk, [obj]);
  assert.equal(ok, true);
  assert.equal(blk.inserted.size, 14, 'font size must stay 14pt instead of collapsing to 5.5pt');
  assert.ok(blk.bh >= L0.h, `box height should grow cleanly for wrap (got ${blk.bh})`);
});

test('fix171.2: linked centered bubble text fits inside frame without runaway shrink', async () => {
  const ins = {
    type: 'text',
    font: 'Carlito-Regular.ttf',
    size: 12,
    align: 'center',
    color: [20, 20, 20],
    maxW: 0,
    _calibrated: true,
    paras: [{ text: 'Hello friend!' }],
    box: null,
  };
  const blk = {
    id: 'b_bub',
    kind: 'inserted',
    x: 100,
    y: 100,
    s: 1,
    bw: 90,
    bh: 24,
    parts: [],
    free: true,
    _link: 'lk1',
    inserted: structuredClone(ins),
  };
  const frame = { x: 80, y: 85, w: 130, h: 55 };
  const text = 'Hello dear friend!';
  const obj = makeObj([{
    text,
    align: 'center',
    st: [{ a: 0, b: Array.from(text).length, s: { z: 12, f: 'lib:Carlito', c: '#141414', al: 'center' } }],
  }]);
  const ok = await applySingleInsertedEdit(blk, [obj], undefined, frame);
  assert.equal(ok, true);
  assert.ok(blk.inserted.size >= 10, `linked bubble text should not crush to tiny size (got ${blk.inserted.size})`);
  assert.ok(blk.bw <= frame.w + 0.5 && blk.bh <= frame.h + 0.5);
});

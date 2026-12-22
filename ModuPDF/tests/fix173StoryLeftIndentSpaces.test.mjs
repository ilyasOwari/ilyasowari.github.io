import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLeftIndentSpaces } from '../src/engines/story/storyTextEntries.js';
import { applySingleInsertedEdit } from '../src/core/insertedBlocks.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';

test('fix173.1: left-aligned Story block prepends proportional leading spaces and shifts rich style indices', () => {
  const paras = [
    { text: 'Çocukların dünyasında pek çok duygu.', st: [{ a: 0, b: 10, s: { b: 1, z: 12 } }] },
    { text: 'istedikleri bir şey için beklemek,' },
    { text: 'Öz düzenleme olarak adlandırılan bu.', st: [{ a: 3, b: 12, s: { i: 1, z: 12 } }] },
    { text: 'yaşamda edinilen deneyimlerle güçlenir.' },
  ];
  const rawLines = [
    { b: { x0: 58, x1: 300, y0: 10, y1: 24 } },
    { b: { x0: 40, x1: 300, y0: 28, y1: 42 } },
    { b: { x0: 58, x1: 300, y0: 46, y1: 60 } },
    { b: { x0: 40, x1: 300, y0: 64, y1: 78 } },
  ];
  const { paras: out, extraIndentW } = applyLeftIndentSpaces(paras, rawLines, 'left', 0, 12, 260, 3);
  assert.equal(out[0].text.startsWith('      '), true, '18pt / 3pt = 6 leading spaces on paragraph 1');
  assert.equal(out[0].text.trimStart(), paras[0].text);
  assert.deepEqual(out[0].st, [{ a: 6, b: 16, s: { b: 1, z: 12 } }], 'style range shifts by +6');
  assert.equal(out[1].text, paras[1].text, 'flush-left line stays unindented');
  assert.equal(out[2].text.startsWith('      '), true, '6 leading spaces on paragraph 2');
  assert.deepEqual(out[2].st, [{ a: 9, b: 18, s: { i: 1, z: 12 } }], 'style range shifts by +6');
  assert.equal(out[3].text, paras[3].text, 'flush-left line stays unindented');
  assert.equal(extraIndentW, 36);
});

test('fix173.2: centered and right-aligned Story blocks NEVER get leading indent spaces', () => {
  const paras = [{ text: 'Kısa satır' }, { text: 'Daha uzun ikinci satır' }];
  const rawLines = [
    { b: { x0: 100, x1: 180, y0: 10, y1: 24 } },
    { b: { x0: 60, x1: 220, y0: 28, y1: 42 } },
  ];
  for (const align of ['center', 'right']) {
    const res = applyLeftIndentSpaces(paras, rawLines, align, 0, 12, 160, 3);
    assert.equal(res.extraIndentW, 0);
    assert.equal(res.paras, paras);
  }
});

test('fix173.3: editing a left-indented Story block preserves leading spaces and font size', async () => {
  const paras = [
    { text: '      First indented paragraph line.' },
    { text: 'Second flush-left line in paragraph.' },
    { text: '      Second indented paragraph line.' },
    { text: 'Final flush-left line ends here.' },
  ];
  const ins = {
    type: 'text',
    font: 'Carlito-Regular.ttf',
    size: 12,
    align: 'left',
    color: [20, 20, 20],
    maxW: 0,
    origW: 240,
    _calibrated: true,
    paras,
    box: null,
  };
  const L0 = await layoutInserted(ins);
  const blk = {
    id: 'b_ind',
    kind: 'inserted',
    x: 40,
    y: 100,
    s: 1,
    bw: L0.w + 4,
    bh: L0.h + 4,
    parts: [],
    free: true,
    _storyText: true,
    inserted: structuredClone(ins),
  };
  const edited = paras.map((p, i) => (i === 3 ? { text: p.text + 'asd' } : { text: p.text }));
  const obj = {
    type: 'text',
    deleted: false,
    edit: { clusters: [{ paras: edited.map((p) => ({ ...p, st: [{ a: 0, b: p.text.length, s: { z: 12, f: 'lib:Carlito', c: '#141414' } }] })), k: 1 }] },
  };
  await applySingleInsertedEdit(blk, [obj]);
  assert.equal(blk.inserted.size, 12);
  assert.equal(blk.inserted.paras[0].text.startsWith('      '), true);
  assert.equal(blk.inserted.paras[2].text.startsWith('      '), true);
  assert.equal(blk.inserted.paras[1].text.startsWith(' '), false);
  assert.match(blk.inserted.paras[3].text, /ends here\.asd$/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applySingleInsertedEdit } from '../src/core/insertedBlocks.js';
import { splitInsertedTextBlock } from '../src/core/splitInsertedText.js';
import { selectBlocksOrCutout } from '../src/engines/image/scanRegionOps.js';
import { classifyPageTier } from '../src/engines/story/pageModes.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('fix172.1: unlinked free text NEVER auto-shrinks (wraps only), linked bubble still shrinks', async () => {
  const ins = {
    type: 'text',
    font: 'Carlito-Regular.ttf',
    size: 14,
    align: 'left',
    color: [20, 20, 20],
    maxW: 0,
    origW: 80,
    _calibrated: true,
    paras: [{ text: 'Kısa' }],
    box: null,
  };
  const blk = {
    id: 'b_free',
    kind: 'inserted',
    x: 40,
    y: 40,
    s: 1,
    bw: 84,
    bh: 24,
    parts: [],
    free: true,
    _storyText: true,
    inserted: structuredClone(ins),
  };
  const longWord = 'SuperkalifrajilistikexpialidokiusUzunKelime';
  const obj = {
    type: 'text',
    deleted: false,
    edit: { clusters: [{ paras: [{ text: longWord, st: [{ a: 0, b: longWord.length, s: { z: 14, f: 'lib:Carlito', c: '#141414' } }] }], k: 1 }] },
  };
  await applySingleInsertedEdit(blk, [obj]);
  assert.equal(blk.inserted.size, 14, 'unlinked free text must keep 14pt font size');

  // Linked bubble with tight frame still shrinks
  const bub = {
    id: 'b_bub',
    kind: 'inserted',
    x: 100,
    y: 100,
    s: 1,
    bw: 80,
    bh: 24,
    parts: [],
    free: true,
    _link: 'lk1',
    inserted: structuredClone(ins),
  };
  const frame = { x: 90, y: 95, w: 90, h: 30 };
  const text2 = 'This is a much longer sentence that must shrink inside the bubble';
  const obj2 = {
    type: 'text',
    deleted: false,
    edit: { clusters: [{ paras: [{ text: text2, st: [{ a: 0, b: text2.length, s: { z: 14, f: 'lib:Carlito', c: '#141414' } }] }], k: 1 }] },
  };
  await applySingleInsertedEdit(bub, [obj2], undefined, frame);
  assert.ok(bub.inserted.size < 14, `linked bubble text should shrink to fit (got ${bub.inserted.size})`);
});

test('fix172.2: splitInsertedTextBlock splits Story/inserted text into real editable text blocks (rect, cross, lasso) obeying 0.5 word rule', async () => {
  const ins = {
    type: 'text',
    font: 'Carlito-Regular.ttf',
    size: 14,
    align: 'left',
    color: [30, 40, 60],
    maxW: 0,
    box: null,
    paras: [
      { text: 'Birinci satir burada' },
      { text: 'Ikinci satir burada' },
      { text: 'Ucuncu satir burada' },
    ],
  };
  const L = await layoutInserted(ins);
  const blk = {
    id: 'b_txt',
    kind: 'inserted',
    x: 50,
    y: 100,
    s: 1,
    bw: L.w + 6,
    bh: L.h + 6,
    parts: [],
    free: true,
    _storyText: true,
    inserted: ins,
  };

  // Horizontal split (top row vs bottom 2 rows)
  const hRes = await splitInsertedTextBlock(blk, { x: 40, y: 95, w: 200, h: 25 }, { w: 595, h: 842 });
  assert.equal(hRes.ok, true);
  assert.equal(hRes.extractedBlock.inserted.type, 'text', 'extracted piece stays real editable text');
  assert.equal(hRes.remainingBlocks[0].inserted.type, 'text', 'remaining piece stays real editable text');
  const extTxt = hRes.extractedBlock.inserted.paras.map((p) => p.text).join(' ');
  const remTxt = hRes.remainingBlocks.flatMap((b) => b.inserted.paras.map((p) => p.text)).join(' ');
  assert.match(extTxt, /Birinci satir burada/);
  assert.match(remTxt, /Ikinci/);
  assert.match(remTxt, /Ucuncu/);

  // 4-way cross split
  const cRes = await splitInsertedTextBlock(blk, { mode: 'cross', cutX: 50 + L.w * 0.5, cutY: 100 + L.h * 0.5 }, { w: 595, h: 842 });
  assert.equal(cRes.ok, true);
  assert.ok(cRes.remainingBlocks.length >= 2);
  assert.equal(cRes.extractedBlock.inserted.type, 'text');

  // Lasso split
  const lRes = await splitInsertedTextBlock(blk, {
    kind: 'lasso',
    pts: [{ x: 40, y: 90 }, { x: 260, y: 90 }, { x: 260, y: 122 }, { x: 40, y: 122 }],
  }, { w: 595, h: 842 });
  assert.equal(lRes.ok, true);
  assert.equal(lRes.extractedBlock.inserted.type, 'text');
  assert.match(lRes.extractedBlock.inserted.paras.map((p) => p.text).join(' '), /Birinci/);

  // Graze (<50%) of a word stays outside and does not split off half-word
  const graze = await splitInsertedTextBlock(blk, { x: 48, y: 95, w: 8, h: 25 }, { w: 595, h: 842 });
  assert.equal(graze.ok, false, 'grazing <50% of a word must not produce a broken piece');
});

test('fix172.3: centered red Text Only pill, watermark marquee ignore, and clamped multiBounds', () => {
  const wsCss = read('../src/styles/workspace.css');
  assert.ok(wsCss.includes('.text-only-banner .tob-pill'), 'compact centered pill CSS exists');
  assert.ok(wsCss.includes('background: #dc2626'), 'close button is attention-grabbing red');
  const pv = read('../src/ui/workspace/pdfPageView.js');
  assert.ok(pv.includes('Math.max(0, Math.min(...rs.map((r) => r.x)))'), 'multiBounds clamped to page bounds');

  const pg = {
    id: 'p1',
    w: 595,
    h: 842,
    blocks: [
      { id: 'wm', x: -40, y: 0, bw: 996, bh: 842, s: 1, watermark: true, _safeWatermark: true },
      { id: 't1', x: 50, y: 50, bw: 120, bh: 30, s: 1 },
    ],
  };
  const pick = selectBlocksOrCutout(null, pg, { x: 0, y: 0, w: 595, h: 842 });
  assert.deepEqual(pick.ids, ['t1'], 'marquee selection skips watermark blocks');
});

test('fix172.4: concentric nested illustration rings do NOT trigger fusedMultiCard', () => {
  const gfx = [];
  for (let i = 0; i < 6; i++) {
    gfx.push({ kind: 'path', fill: true, stroke: false, rgb: [248 - i * 4, 210 - i * 5, 40], b: { x0: 70 + i * 2, y0: 335 + i * 2, x1: 525 - i * 2, y1: 770 - i * 2 } });
  }
  const paras = [
    { kind: 'text', decor: false, b: { x0: 160, y0: 420, x1: 240, y1: 450 } },
    { kind: 'text', decor: false, b: { x0: 340, y0: 420, x1: 430, y1: 450 } },
    { kind: 'text', decor: false, b: { x0: 250, y0: 620, x1: 350, y1: 650 } },
  ];
  const an = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: Array.from({ length: 80 }, () => ({ uni: 'a', size: 10 })) },
    atoms: { gfx, bgItems: [], paras },
    seg: {
      textAtoms: paras.map((p) => ({ b: p.b, text: 'NEFES', decor: false })),
      blocks: [{ id: 'star', kind: 'box', x: 30, y: 305, bw: 540, bh: 520, s: 1, parts: [] }],
    },
  };
  assert.equal(classifyPageTier(an).tier, 'modular', 'concentric rings count as 1 shape, not 3+ cards');
});

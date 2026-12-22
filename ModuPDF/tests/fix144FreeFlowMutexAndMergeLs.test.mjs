// fix144: Serbest Akış <-> Mıknatıs mutual exclusion, true free resize/move/shield,
// new freeFlow icon & symmetric Akış buttons, and preserved line spacing on "Tek hücre yap".
import test from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../src/core/session.js';
import { Controller } from '../src/core/controller.js';
import { setFreeFlow, setMagnet, isBlockFree } from '../src/core/freeFlow.js';
import { planResize, planMultiResize } from '../src/model/clamp.js';
import { computeMergedExtraLs, applyLsToParas } from '../src/engines/text/mergeLineSpacing.js';
import { mergeInsertedTextBlocksInPage } from '../src/app/mergeTextCellCommand.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';

const mkBlk = (id, x, y, bw = 100, bh = 50, extra = {}) => ({
  id, x, y, bw, bh, s: 1, parts: [{ dx: 0, dy: 0, dw: bw, dh: bh, sc: 1 }], ...extra,
});

test('fix144.1: Serbest Akış and Mıknatıs are mutually exclusive', () => {
  const b1 = mkBlk('b1', 40, 40, 100, 40, { inLayout: true });
  const pg = { id: 'p1', w: 595, h: 842, blocks: [b1] };
  const s = new Session();
  s.pages = [pg];
  assert.equal(s.freeFlow, true);
  assert.equal(s.magnet, false);

  // Turning Mıknatıs ON automatically turns Serbest Akış OFF and clears inLayout
  setMagnet(s, true);
  assert.equal(s.magnet, true);
  assert.equal(s.freeFlow, false);
  assert.equal(b1.inLayout, undefined);

  // Turning Serbest Akış ON automatically turns Mıknatıs OFF
  setFreeFlow(s, true);
  assert.equal(s.freeFlow, true);
  assert.equal(s.magnet, false);
});

test('fix144.2: Under Serbest Akış ON, moving & resizing never push or collide with neighbor blocks', () => {
  const b1 = mkBlk('b1', 50, 50, 100, 50);
  const b2 = mkBlk('b2', 50, 110, 100, 50);
  const pg = { id: 'p1', w: 595, h: 842, blocks: [b1, b2], deleted: [], erase: [] };
  const s = new Session();
  s.pages = [pg];
  s.ensurePage = () => pg;
  s.selection = { pageId: 'p1', ids: new Set(['b1']) };
  const c = new Controller(s, { emit() {} });

  // Move b1 directly on top of b2: b1 moves freely, b2 does NOT move!
  assert.equal(isBlockFree(s, b1), true);
  c.move(pg, ['b1'], 0, 60);
  assert.equal(b1.y, 110);
  assert.equal(b2.y, 110, 'neighbor must not be pushed when Serbest Akış is ON');

  // Resize b1 freely over b2 without clamping or pushing
  b1.y = 50;
  const rp = planResize(pg, 'b1', 2, 'se', { push: false, free: isBlockFree(s, b1) });
  assert.equal(rp.clamped, false);
  assert.equal(rp.push, 0);
  assert.ok(rp.h >= 99);

  // Multi-resize also ignores collisions when free
  const b3 = mkBlk('b3', 180, 50, 100, 50);
  pg.blocks.push(b3);
  const mp = planMultiResize(pg, ['b1', 'b3'], 1.5, 'se', { free: true });
  assert.equal(mp.clamped, false);
});

test('fix144.3: Tek hücre yap computes original extra line spacing (ls), stamps paras, and layoutInserted renders it', async () => {
  // 6 stacked sentences with 28pt pitch and 11pt font (baseStep ~13.75 -> extraLs ~14pt)
  const bands = Array.from({ length: 6 }, (_, i) => ({
    y0: 100 + i * 28, y1: 114 + i * 28,
  }));
  const ls = computeMergedExtraLs(bands, 13.75, 0, 1);
  assert.equal(ls, 14);

  const styled = applyLsToParas([
    { text: '1. Hello world', marker: false, st: [{ a: 0, b: 2, s: { b: 1 } }] },
    { text: '2. Second line', marker: false },
  ], ls);
  assert.equal(styled[0].st[0].s.b, 1, 'existing bold preserved');
  assert.equal(styled[0].st[0].s.ls, 14, 'ls merged onto bold span');
  assert.equal(styled[0].st[1].s.ls, 14, 'ls covers rest of line');
  assert.equal(styled[1].st[0].s.ls, 14, 'ls applied to plain line');

  // End-to-end inserted text merge on main page + layoutInserted
  const mkIns = (id, y, text) => ({
    id, kind: 'inserted', x: 50, y, bw: 260, bh: 16, s: 1, parts: [],
    inserted: { type: 'text', text, paras: [{ text, marker: false }], size: 12, font: 'Carlito-Regular.ttf', color: [0, 0, 0] },
  });
  const pg = {
    id: 'p1', w: 595, h: 842,
    blocks: [
      mkIns('t1', 100, '1. I use a toothbrush to _______ my teeth.'),
      mkIns('t2', 128, '2. We _______ our ideas with our classmates.'),
      mkIns('t3', 156, '3. Please _______ on the task, not on your phone.'),
    ],
  };
  const merged = mergeInsertedTextBlocksInPage(pg, ['t1', 't2', 't3']);
  assert.ok(merged && merged.id);
  const mb = pg.blocks.find((b) => b.id === merged.id);
  assert.equal(mb.inserted.paras.length, 3);
  const stampedLs = mb.inserted.paras[0].st?.[0]?.s?.ls || 0;
  assert.equal(stampedLs, 13, '28pt pitch - 15pt baseStep (12*1.25) = 13pt ls');

  const L = await layoutInserted(mb.inserted);
  assert.equal(L.lines.length, 3);
  const actualPitch = L.lines[1].baseline - L.lines[0].baseline;
  assert.ok(Math.abs(actualPitch - 28) <= 1, `rendered pitch (${actualPitch}) matches original ~28pt`);
});

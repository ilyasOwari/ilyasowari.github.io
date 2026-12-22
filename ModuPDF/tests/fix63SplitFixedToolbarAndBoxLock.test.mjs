import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitBoxArea } from '../src/model/splitOps.js';
import { splitArea } from '../src/model/areaOps.js';

const mkPart = (id, x, y, w, h) => ({
  id, kind: 'text', editable: true,
  src: { x, y, w, h },
  dx: 0, dy: 0, dw: w, dh: h, sc: 1,
});

test('fix63.1: splitBoxArea with blockId splits ONLY the target block even when drag box starts outside and overlaps neighbor', () => {
  const target = {
    id: 'blk_target', kind: 'box', x: 100, y: 120, s: 1, bw: 240, bh: 160,
    parts: [mkPart('p1', 100, 120, 240, 160)],
  };
  const neighbor = {
    id: 'blk_neighbor', kind: 'box', x: 50, y: 80, s: 1, bw: 320, bh: 30,
    parts: [mkPart('p2', 50, 80, 320, 30)],
  };
  const bg = {
    id: 'bg', kind: 'inserted', x: 0, y: 0, s: 1, bw: 595, bh: 842,
    parts: [], free: true, _cleanBg: true, _ghostBg: true,
  };
  const page = { id: 'pg1', srcIndex: null, w: 595, h: 842, blocks: [bg, neighbor, target], deleted: [], erase: [] };

  // User starts dragging outside target (x: 40, y: 70) overlapping neighbor AND bg, ending inside target (x: 240, y: 210)
  const res = splitBoxArea(page, { x: 40, y: 70, w: 200, h: 140, boxSeparate: true, blockId: 'blk_target' });
  assert.equal(res.ok, true);
  assert.equal(page.blocks.find((b) => b.id === 'blk_neighbor').parts.length, 1, 'neighbor must stay untouched');
  assert.equal(page.blocks.find((b) => b.id === 'blk_neighbor').bw, 320);
  const extracted = page.blocks.find((b) => b.id === res.extractedId);
  assert.ok(extracted);
  assert.ok(extracted.x >= 100 - 0.5 && extracted.y >= 120 - 0.5, 'extracted piece stays strictly inside target bounds');
});

test('fix63.2: splitArea line cut with blockId splits ONLY the target block', () => {
  const b1 = { id: 'b1', kind: 'box', x: 60, y: 100, s: 1, bw: 200, bh: 100, parts: [mkPart('p1', 60, 100, 200, 100)] };
  const b2 = { id: 'b2', kind: 'box', x: 300, y: 100, s: 1, bw: 200, bh: 100, parts: [mkPart('p2', 300, 100, 200, 100)] };
  const page = { id: 'pg1', srcIndex: null, w: 595, h: 842, blocks: [b1, b2], deleted: [], erase: [] };

  const res = splitArea(page, { x: 0, y: 150, w: 595, h: 80, blockId: 'b1' });
  assert.equal(res.ok, true);
  assert.equal(b2.bh, 100, 'adjacent b2 must not be cut when blockId is locked to b1');
  assert.ok(b1.bh < 100, 'b1 was split horizontally');
});

test('fix63.3: fixed splitToolbar, default Seçerek Böl mode, Detaylı label, and main.js wiring', () => {
  const scSrc = readFileSync(new URL('../src/ui/workspace/scissors.js', import.meta.url), 'utf8');
  assert.match(scSrc, /this\.mode\s*=\s*'box'/);
  assert.doesNotMatch(scSrc, /renderToolbar\s*\(/);
  assert.match(scSrc, /sc-focus-frame/);
  assert.match(scSrc, /sc-box-clip/);

  const tbSrc = readFileSync(new URL('../src/ui/workspace/splitToolbar.js', import.meta.url), 'utf8');
  assert.match(tbSrc, /sc-mode-box/);
  assert.match(tbSrc, /sc-axis-h/);
  assert.match(tbSrc, /sc-axis-v/);
  assert.match(tbSrc, /sc-mode-cross/);
  assert.doesNotMatch(tbSrc, /sc-mode-l/);
  assert.match(tbSrc, /sc-exit-btn/);
  assert.match(tbSrc, /splitDetailedLabel/);

  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(mainSrc, /showSplitToolbar\(this\)/);
  assert.match(mainSrc, /hideSplitToolbar\(\)/);
});

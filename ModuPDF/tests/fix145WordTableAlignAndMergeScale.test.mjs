// fix145: Thin Word table border fills stay modular (not richBodyDesign flatBg),
// single-line left-flush box text stays align:'left', and Düzenle Tek hücre yap preserves base.w/base.dw scale.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyPageTier } from '../src/engines/story/pageModes.js';
import { buildTextEntry } from '../src/engines/story/storyTextEntries.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('fix145.1: classifyPageTier ignores thin filled border strips (<=3.5pt) so Word tables stay modular', () => {
  const gfx = [];
  // 85 thin 0.5pt blue table border strips spanning the page body (Word PDF pattern)
  for (let r = 0; r < 15; r++) {
    const y = 160 + r * 28;
    gfx.push({ kind: 'path', fill: true, stroke: false, rgb: [142, 163, 196], b: { x0: 50, y0: y, x1: 545, y1: y + 0.5 } });
    gfx.push({ kind: 'path', fill: true, stroke: false, rgb: [142, 163, 196], b: { x0: 50, y0: y, x1: 50.5, y1: y + 28 } });
    gfx.push({ kind: 'path', fill: true, stroke: false, rgb: [142, 163, 196], b: { x0: 200, y0: y, x1: 200.5, y1: y + 28 } });
    gfx.push({ kind: 'path', fill: true, stroke: false, rgb: [142, 163, 196], b: { x0: 544.5, y0: y, x1: 545, y1: y + 28 } });
    gfx.push({ kind: 'path', fill: true, stroke: false, rgb: [233, 238, 246], b: { x0: 51, y0: y + 0.5, x1: 200, y1: y + 3.5 } });
    gfx.push({ kind: 'path', fill: true, stroke: false, rgb: [233, 238, 246], b: { x0: 51, y0: y + 25, x1: 200, y1: y + 28 } });
  }
  const an = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: Array.from({ length: 200 }, (_, i) => ({ uni: 'a', size: 10, bbox: { x0: 60 + (i % 40) * 8, y0: 400 + Math.floor(i / 40) * 14, x1: 66 + (i % 40) * 8, y1: 410 + Math.floor(i / 40) * 14 } })), items: [] },
    atoms: { gfx, bgItems: [], paras: [] },
    seg: { blocks: [], textAtoms: [] },
  };
  const res = classifyPageTier(an);
  assert.equal(res.tier, 'modular', `Word table page should stay modular, got ${JSON.stringify(res)}`);
  assert.equal(res.metrics.bodyColoredFills, 0, 'thin <=3.5pt border strips are not counted as body illustration fills');
});

test('fix145.2: buildTextEntry keeps single-line left-flush text inside an enclosing box left-aligned (while centered stays center)', async () => {
  const mkEnc = () => ({
    shape: 'rect',
    containerRect: { x: 51, y: 218, w: 150, h: 31 },
    bodyRect: { x: 51, y: 218, w: 150, h: 31 },
    box: { fc: '#e9eef6', bc: null, bw: 0 },
  });
  const mkGroup = (x0, x1, text) => ({
    text, size: 10, color: [0, 0, 0], font: 'Carlito-Bold.ttf', align: 'left',
    b: { x0, y0: 229, x1, y1: 239 },
    lines: [{ text, b: { x0, y0: 229, x1, y1: 239 } }],
    rawLines: [{ text, b: { x0, y0: 229, x1, y1: 239 } }],
    paras: [{ text, marker: false }],
    glyphs: [],
  });
  const page = { w: 595, h: 842 };

  // Left-flush cell label ("Kurum / Kuruluş": leftPad=6, rightPad=79) -> align:'left'
  const leftEntry = await buildTextEntry(mkGroup(57, 122, 'Kurum / Kuruluş'), mkEnc(), page);
  assert.equal(leftEntry.block.inserted.align, 'left');

  // Truly centered bubble text (leftPad=40, rightPad=40) -> align:'center'
  const centerEntry = await buildTextEntry(mkGroup(91, 161, 'Centered'), mkEnc(), page);
  assert.equal(centerEntry.block.inserted.align, 'center');
});

test('fix145.3: aeAdjacentMerge preserves po._base.w / po._base.dw and h / dh scale ratios when expanding to unionW / unionH', () => {
  const src = read('../src/ui/modals/ae/aeAdjacentMerge.js');
  assert.match(src, /const bScW = \(po\._base && po\._base\.dw > 0 && po\._base\.w > 0\) \? \(po\._base\.w \/ po\._base\.dw\)/);
  assert.match(src, /const bScH = \(po\._base && po\._base\.dh > 0 && po\._base\.h > 0\) \? \(po\._base\.h \/ po\._base\.dh\)/);
  assert.match(src, /w: bw, h: bh, dw: bw \/ bScW, dh: bh \/ bScH/);
});

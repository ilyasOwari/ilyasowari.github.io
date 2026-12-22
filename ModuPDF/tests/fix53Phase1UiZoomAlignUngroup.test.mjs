import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { extractOuterFrames } from '../src/engines/segmentation/watermarks.js';
import { segmentPage } from '../src/engines/segmentation/segment.js';
import { isHollowFrameInterior, topBlockAt, ungroupBlock } from '../src/model/blockOps.js';
import { alignBlocksOnPage, canAlignBlocksOnPage } from '../src/model/alignOps.js';

function findMebPdfPath() {
  const dir = 'F:\\İndirilenler';
  if (!existsSync(dir)) return null;
  const f = readdirSync(dir).find((n) => n.normalize('NFC') === 'MEB İNGİLİZCE SORULAR.pdf');
  return f ? join(dir, f) : null;
}
const MEB_PDF = findMebPdfPath();

const mkBlk = (id, x, y, bw, bh, extra = {}) => ({ id, x, y, bw, bh, s: 1, free: false, parts: [], ...extra });
const mkPage = (blocks, w = 595, h = 842) => ({ id: 'pg1', srcIndex: null, w, h, blocks, deleted: [], erase: [] });

test('fix53.1: floating toolbar (.ftb) and context menu (.ctx) disable text selection', () => {
  const css = readFileSync(new URL('../src/styles/blocks.css', import.meta.url), 'utf8');
  assert.match(css, /\.ftb\s*\{[^}]*user-select:\s*none/);
  assert.match(css, /\.ctx\s*\{[^}]*user-select:\s*none/);
  assert.match(css, /\.ftb\s*\*,\s*\.ctx\s*\*\s*\{[^}]*user-select:\s*none/);
});

test('fix53.2: extractOuterFrames rejects center-divider + header/footer rules, keeps genuine 4-sided borders', () => {
  const geo = { width: 595, height: 842 };
  const textAtoms = Array.from({ length: 8 }, (_, i) => ({
    text: `Question ${i + 1}`,
    baseline: 120 + i * 70,
    b: { x0: 60, y0: 110 + i * 70, x1: 240, y1: 122 + i * 70 },
  }));

  // Case A: header rule + footer rule + two overlapping vertical center-divider strokes (x=276)
  const fakeBars = [
    { kind: 'path', stroke: true, b: { x0: 40, y0: 34, x1: 555, y1: 35 } },
    { kind: 'path', stroke: true, b: { x0: 40, y0: 743, x1: 555, y1: 744 } },
    { kind: 'path', stroke: true, b: { x0: 276, y0: 45, x1: 277, y1: 729 } },
    { kind: 'path', stroke: true, b: { x0: 276, y0: 45, x1: 277, y1: 729 } },
  ];
  const resFake = extractOuterFrames(textAtoms, fakeBars, geo, (p) => `${p}${Math.random()}`);
  assert.equal(resFake.frameBlocks.length, 0, 'center-divider + header/footer must not form an _outerFrame');

  // Case B: genuine 4-sided page border meeting at corners
  const realBars = [
    { kind: 'path', stroke: true, b: { x0: 30, y0: 30, x1: 565, y1: 31 } },
    { kind: 'path', stroke: true, b: { x0: 30, y0: 810, x1: 565, y1: 811 } },
    { kind: 'path', stroke: true, b: { x0: 30, y0: 30, x1: 31, y1: 811 } },
    { kind: 'path', stroke: true, b: { x0: 564, y0: 30, x1: 565, y1: 811 } },
  ];
  const resReal = extractOuterFrames(textAtoms, realBars, geo, (p) => `${p}${Math.random()}`);
  assert.equal(resReal.frameBlocks.length, 1, 'genuine 4-sided border must be detected');
  assert.equal(resReal.frameBlocks[0]._outerFrame, true);
});

test('fix53.2b: real PDF page 4 (MEB INGILIZCE SORULAR) produces no giant _outerFrame block', { skip: !MEB_PDF }, async () => {
  const bytes = new Uint8Array(readFileSync(MEB_PDF));
  const { doc } = await loadPdfLib(bytes);
  const std14 = await loadStd14();
  const fc = new FontCache(doc.context, std14);
  const an = analyzePage(doc, 3, fc);
  const blocks = (an.seg && an.seg.blocks) || [];
  const giantFrames = blocks.filter((b) => b._outerFrame && (b.bw * b.bh) > an.geo.width * an.geo.height * 0.4);
  assert.equal(giantFrames.length, 0, 'Page 4 must not fabricate a giant _outerFrame from center dividers');
});

test('fix53.2c: hollow _outerFrame interior passes clicks through while border edge still hits', () => {
  const frame = mkBlk('f1', 20, 20, 550, 780, { _outerFrame: true });
  const inner = mkBlk('t1', 80, 120, 180, 40, { kind: 'text' });

  assert.equal(isHollowFrameInterior(frame, { x: 200, y: 300 }), true);
  assert.equal(isHollowFrameInterior(frame, { x: 23, y: 300 }), false, 'near left border edge hits frame');

  // Empty interior behind frame: topBlockAt returns null (not frame)
  assert.equal(topBlockAt([frame, inner], { x: 300, y: 400 }), null);
  // Inner text block inside hollow frame: inner wins even if frame had equal/higher tier
  assert.equal(topBlockAt([inner, frame], { x: 100, y: 140 }).id, 't1');
  // Near frame border: frame hits
  assert.equal(topBlockAt([inner, frame], { x: 23, y: 140 }).id, 'f1');

  const pageViewSrc = readFileSync(new URL('../src/ui/workspace/pdfPageView.js', import.meta.url), 'utf8');
  assert.match(pageViewSrc, /isSel\s*&&\s*sel\.ids\.size\s*===\s*1\s*&&\s*!b\._outerFrame/);
});

test('fix53.3: pageView render cache key includes zoom (this.z) so live text stays synced when scale is capped', () => {
  const pageViewSrc = readFileSync(new URL('../src/ui/workspace/pdfPageView.js', import.meta.url), 'utf8');
  assert.match(pageViewSrc, /scale,\s*this\.z,\s*this\.page\.whiteBg/);
});

test('fix53.4: rowAlign reflows stacked blocks side-by-side and colAlign reflows side-by-side blocks vertically', () => {
  // Vertically stacked cards -> rowAlign puts them on one row side-by-side
  const a = mkBlk('a', 60, 100, 120, 50);
  const b = mkBlk('b', 60, 180, 140, 50);
  const pg1 = mkPage([a, b]);
  assert.equal(canAlignBlocksOnPage(pg1, ['a', 'b'], 'rowAlign'), true);
  assert.equal(alignBlocksOnPage(pg1, ['a', 'b'], 'rowAlign'), true);
  assert.ok(Math.abs(a.y - b.y) < 0.5, 'stacked cards share row Y after rowAlign');
  assert.ok(b.x >= a.x + a.bw + 11.5, 'second card placed to the right with gap');

  // Side-by-side cards -> colAlign stacks them vertically
  const c = mkBlk('c', 60, 100, 120, 50);
  const d = mkBlk('d', 220, 100, 120, 60);
  const pg2 = mkPage([c, d]);
  assert.equal(canAlignBlocksOnPage(pg2, ['c', 'd'], 'colAlign'), true);
  assert.equal(alignBlocksOnPage(pg2, ['c', 'd'], 'colAlign'), true);
  assert.ok(Math.abs(c.x - d.x) < 0.5, 'side-by-side cards share column X after colAlign');
  assert.ok(d.y >= c.y + c.bh + 11.5, 'second card placed below with gap');

  // Overflow guard: too wide for rowAlign / too tall for colAlign
  const w1 = mkBlk('w1', 50, 100, 320, 40);
  const w2 = mkBlk('w2', 50, 160, 320, 40);
  assert.equal(alignBlocksOnPage(mkPage([w1, w2]), ['w1', 'w2'], 'rowAlign'), false);
  const t1 = mkBlk('t1', 50, 100, 120, 450);
  const t2 = mkBlk('t2', 200, 100, 120, 450);
  assert.equal(alignBlocksOnPage(mkPage([t1, t2]), ['t1', 't2'], 'colAlign'), false);
});

test('fix53.5: ungroup command in main.js matches cmdState for single-part _diagram blocks', () => {
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(mainSrc, /if\s*\(!b\s*\|\|\s*\(b\.parts\.length\s*<\s*2\s*&&\s*!b\._diagram\)\)/);

  const diag = mkBlk('d1', 40, 40, 120, 100, {
    kind: 'graphic',
    _diagram: true,
    _diagramLocked: true,
    parts: [{ id: 'p1', dx: 0, dy: 0, dw: 120, dh: 100, kind: 'graphic', diagram: true, keep: [1] }],
  });
  const pg = mkPage([diag]);
  const out = ungroupBlock(pg, 'd1');
  assert.deepEqual(out, ['d1']);
  assert.equal(diag._diagram, undefined);
  assert.equal(diag.parts[0].editable, true);
  assert.equal(diag.parts[0].kind, 'box');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildParagraphs } from '../src/engines/segmentation/cluster.js';
import { mergeColumnTextRuns } from '../src/engines/segmentation/mergeTextRuns.js';
import { extractWatermarks, extractOuterFrames, orderBlockLayers } from '../src/engines/segmentation/watermarks.js';

function mkLine(text, x0, y0, size = 11, opts = {}) {
  const family = opts.family || 'Carlito';
  const bold = !!opts.bold;
  const rgb = opts.rgb || [20, 20, 20];
  const w = text.length * size * 0.52;
  const gs = Array.from(text).map((ch, i) => ({
    idx: (opts.baseIdx || 0) + i,
    uni: ch,
    space: ch === ' ',
    b: { x0: x0 + i * size * 0.5, y0, x1: x0 + (i + 1) * size * 0.5, y1: y0 + size },
    g: { font: { style: { family, weight: bold ? 700 : 400 } }, fillRgb: rgb, ca: opts.ca ?? 1 },
  }));
  return {
    kind: 'text',
    text,
    size,
    baseline: y0 + size * 0.82,
    b: { x0, y0, x1: x0 + w, y1: y0 + size },
    decor: false,
    bold,
    rgb,
    glyphs: gs,
  };
}

test('Faz 3: extractOuterFrames separates page borders >=45% as behind:true so inner questions stay independent', () => {
  const geo = { width: 595, height: 842 };
  const frameGfx = { kind: 'path', fill: false, stroke: true, b: { x0: 25, y0: 30, x1: 570, y1: 810 }, item: { id: 'frame1' } };
  const innerGfx = { kind: 'path', fill: true, stroke: false, b: { x0: 50, y0: 100, x1: 200, y1: 140 }, item: { id: 'btn1' } };
  const t1 = mkLine('1. Question one', 50, 110);
  const t2 = mkLine('2. Question two', 50, 240);
  const { gfx, frameBlocks } = extractOuterFrames([t1, t2], [frameGfx, innerGfx], geo);
  assert.equal(frameBlocks.length, 1);
  assert.equal(frameBlocks[0]._outerFrame, true);
  assert.equal(frameBlocks[0].behind, true);
  assert.equal(frameBlocks[0].free, true);
  assert.equal(gfx.length, 1);
  assert.equal(gfx[0], innerGfx);
});

test('Faz 3: orderBlockLayers pushes overlapping pure-graphic frame behind text blocks', () => {
  const headerGraphic = {
    id: 'g1', kind: 'graphic', x: 30, y: 20, bw: 500, bh: 60,
    parts: [{ kind: 'graphic', editable: false, decor: false }],
  };
  const titleText = {
    id: 't1', kind: 'text', x: 60, y: 30, bw: 260, bh: 24,
    parts: [{ kind: 'text', editable: true }],
  };
  const ordered = orderBlockLayers([titleText, headerGraphic]);
  assert.equal(headerGraphic.behind, true);
  assert.equal(ordered[0].id, 'g1');
  assert.equal(ordered[1].id, 't1');
});

test('Faz 3: buildParagraphs & mergeColumnTextRuns split on >15% size diff, font change, color change, and horizontal dividers', () => {
  const l1 = mkLine('Normal line A', 50, 100, 11, { family: 'Carlito', rgb: [20, 20, 20] });
  const lDiffSize = mkLine('Bigger line B', 50, 116, 13.5, { family: 'Carlito', rgb: [20, 20, 20] }); // >15%
  const lDiffFont = mkLine('Different font C', 50, 134, 13.5, { family: 'TimesNewRoman', rgb: [20, 20, 20] });
  const lDiffColor = mkLine('Red alert line D', 50, 152, 13.5, { family: 'TimesNewRoman', rgb: [210, 30, 30] });
  const paras = buildParagraphs([l1, lDiffSize, lDiffFont, lDiffColor], []);
  assert.equal(paras.length, 4);

  const lTop = mkLine('Above rule', 50, 200, 11, { family: 'Carlito' });
  const lBot = mkLine('Below rule', 50, 218, 11, { family: 'Carlito' });
  const rule = { kind: 'path', fill: true, stroke: false, b: { x0: 45, y0: 213, x1: 300, y1: 215 } };
  const ruleParas = buildParagraphs([lTop, lBot], [rule]);
  assert.equal(ruleParas.length, 2);

  const blkA = { id: 'ba', kind: 'text', x: 50, y: 100, bw: 150, bh: 14, parts: [{ id: 'pa', kind: 'text', editable: true, decor: false, src: { x: 50, y: 100, w: 150, h: 14 } }] };
  const blkB = { id: 'bb', kind: 'text', x: 50, y: 118, bw: 150, bh: 14, parts: [{ id: 'pb', kind: 'text', editable: true, decor: false, src: { x: 50, y: 118, w: 150, h: 14 } }] };
  const c1 = mkLine('Normal font', 52, 102, 11, { family: 'Carlito' });
  const c2 = mkLine('Other font', 52, 120, 11, { family: 'Georgia' });
  const blocks = [blkA, blkB];
  mergeColumnTextRuns(blocks, [c1, c2], [], { width: 595, height: 842 });
  assert.equal(blocks.length, 2);
});

test('Faz 3: extractWatermarks catches pale header/repeated text & nearby sibling fragments while protecting white text on dark banner', () => {
  const geo = { width: 595, height: 842 };
  const paleTwinMain = { kind: 'path', fill: true, stroke: false, rgb: [218, 218, 218], ca: 0.35, b: { x0: 200, y0: 200, x1: 380, y1: 340 }, item: { nSub: 3 } };
  const paleRing = { kind: 'path', fill: false, stroke: true, strokeRgb: [220, 220, 220], CA: 0.4, b: { x0: 388, y0: 220, x1: 410, y1: 242 }, item: { id: 'rg' } };
  const darkBanner = { kind: 'path', fill: true, stroke: false, rgb: [30, 50, 90], ca: 1, b: { x0: 40, y0: 500, x1: 300, y1: 540 }, item: { nSub: 1 } };

  const darkQuestion = mkLine('Normal question inside page', 210, 260, 12, { rgb: [20, 20, 20], baseIdx: 10 });
  const faintWmText = mkLine('TEMEL EĞİTİM GENEL MÜDÜRLÜĞÜ', 180, 25, 11, { rgb: [214, 214, 214], ca: 0.45, baseIdx: 100 });
  const whiteBannerText = mkLine('BAŞLIK YAZISI', 60, 512, 14, { rgb: [248, 248, 248], ca: 1, baseIdx: 200 });

  const out = extractWatermarks(
    [darkQuestion, faintWmText, whiteBannerText],
    [paleTwinMain, paleRing, darkBanner],
    geo,
    [],
  );
  assert.ok(out.wmItemSet.has(paleRing.item), '18pt sibling fragment absorbed into watermark');
  assert.equal(out.textAtoms.includes(faintWmText), false, 'faint watermark text stripped');
  assert.equal(out.textAtoms.includes(darkQuestion), true, 'dark question preserved');
  assert.equal(out.textAtoms.includes(whiteBannerText), true, 'white title on dark banner preserved');
});

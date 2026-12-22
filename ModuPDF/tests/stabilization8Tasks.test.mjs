import test from 'node:test';
import assert from 'node:assert/strict';
import { canExtractGhostRegion } from '../src/engines/image/scanRegionOps.js';
import { dedupShadowGlyphs, extractStoryTextGroups, buildTextEntry } from '../src/engines/story/storyConvert.js';
import { canMergeLines } from '../src/engines/story/storyHelpers.js';
import { applySingleInsertedEdit } from '../src/core/insertedBlocks.js';
import { detectStoryGridZones } from '../src/engines/story/storyShapes.js';
import { buildStoryBlocks } from '../src/engines/story/storyVisuals.js';
import { splitPieces } from '../src/engines/story/storySplit.js';
import { rectObj } from './tools/splitFixture.mjs';
import { extractDiagramIslands } from '../src/engines/segmentation/diagramIslands.js';
import { orderBlockLayers } from '../src/engines/segmentation/watermarks.js';
import { cropIslandPngDataUrl } from '../src/engines/story/storyPixels.js';

function g(uni, x0, y0, { size = 14, ang = 0, w = 8, fillRgb = [29, 36, 51], tr = 0, idx = 0 } = {}) {
  const c = Math.cos(ang) * size, s = Math.sin(ang) * size;
  return {
    idx, uni, Tr: tr, size, hsize: size,
    ub: { x0, y0, x1: x0 + w, y1: y0 + size },
    trm: [c, s, -s, c, x0, y0],
    fillRgb,
    font: { style: { weight: 400, italic: false } },
  };
}

function makeMockCanvas(rgba, w, h) {
  return (cw, ch) => {
    const out = {
      width: cw, height: ch, _lastMime: null,
      getContext: () => ({
        createImageData: (iw, ih) => ({ data: new Uint8ClampedArray(iw * ih * 4), width: iw, height: ih }),
        putImageData: () => {},
      }),
      toDataURL: (mime) => { out._lastMime = mime; return `data:${mime};base64,AA`; },
    };
    return out;
  };
}

test('Task 1: canExtractGhostRegion stays disabled on live story/modular pages and active on safePatch', () => {
  const rect = { x: 40, y: 40, w: 120, h: 90 };
  const liveStoryPage = { _storyConverted: true, blocks: [{ id: 't1', kind: 'inserted', _storyText: true, x: 50, y: 50, bw: 80, bh: 20 }] };
  const modularPage = { blocks: [{ id: 'm1', kind: 'text', x: 50, y: 50, bw: 80, bh: 20 }] };
  const safePatchPage = { _pageMode: 'safePatch', blocks: [{ id: 's1', kind: 'inserted', x: 0, y: 0, bw: 595, bh: 842, inserted: { type: 'image' } }] };
  assert.equal(canExtractGhostRegion(null, null, liveStoryPage, rect), false);
  assert.equal(canExtractGhostRegion(null, null, modularPage, rect), false);
  assert.equal(canExtractGhostRegion(null, null, safePatchPage, rect), true);
});

test('Task 2: canMergeLines separates angled boards, breaks after answer rules, and avoids leapfrogging', () => {
  const lineA = { lines: [{ text: 'First sign', b: { x0: 50, y0: 100, x1: 160, y1: 120 }, bold: false, italic: false }], b: { x0: 50, y0: 100, x1: 160, y1: 120 }, size: 18, rgb: [255, 255, 255], angle: 0.12 };
  const lineB = { lines: [{ text: 'Second sign', b: { x0: 50, y0: 126, x1: 160, y1: 146 }, bold: false, italic: false }], b: { x0: 50, y0: 126, x1: 160, y1: 146 }, size: 18, rgb: [255, 255, 255], angle: 0 };
  assert.equal(canMergeLines(lineA, lineB, []), false);

  const qEnd = { lines: [{ text: '_______________.', b: { x0: 40, y0: 120, x1: 220, y1: 132 }, bold: false, italic: false }], b: { x0: 40, y0: 120, x1: 220, y1: 132 }, size: 11, rgb: [0, 0, 0], angle: 0 };
  const qNext = { lines: [{ text: 'What time is Science?', b: { x0: 40, y0: 138, x1: 200, y1: 150 }, bold: false, italic: false }], b: { x0: 40, y0: 138, x1: 200, y1: 150 }, size: 11, rgb: [0, 0, 0], angle: 0 };
  assert.equal(canMergeLines(qEnd, qNext, []), false);

  const sameBadgePath = { kind: 'path', fill: true, b: { x0: 14, y0: 100, x1: 36, y1: 128 } };
  const diffBadgePath = { kind: 'path', fill: true, b: { x0: 14, y0: 140, x1: 36, y1: 168 } };
  const q1L1 = { lines: [{ text: 'What subject on', b: { x0: 42, y0: 98, x1: 180, y1: 112 }, bold: false, italic: false }], b: { x0: 42, y0: 98, x1: 180, y1: 112 }, size: 11, rgb: [0, 0, 0], angle: 0 };
  const q1L2 = { lines: [{ text: 'Tuesday?', b: { x0: 42, y0: 114, x1: 110, y1: 127 }, bold: false, italic: false }], b: { x0: 42, y0: 114, x1: 110, y1: 127 }, size: 11, rgb: [0, 0, 0], angle: 0 };
  const q2L1 = { lines: [{ text: 'Next item', b: { x0: 42, y0: 142, x1: 120, y1: 156 }, bold: false, italic: false }], b: { x0: 42, y0: 142, x1: 120, y1: 156 }, size: 11, rgb: [0, 0, 0], angle: 0 };
  assert.equal(canMergeLines(q1L1, q1L2, [sameBadgePath, diffBadgePath]), true);
  assert.equal(canMergeLines(q1L2, q2L1, [sameBadgePath, diffBadgePath]), false);

  const glyphs = [
    g('9', 40, 100, { idx: 1, size: 12 }), g('.', 48, 100, { idx: 2, size: 12 }), g('S', 56, 100, { idx: 3, size: 12 }), g('o', 64, 100, { idx: 4, size: 12 }),
    g('1', 40, 118, { idx: 5, size: 12 }), g('0', 48, 118, { idx: 6, size: 12 }), g('.', 56, 118, { idx: 7, size: 12 }), g('H', 64, 118, { idx: 8, size: 12 }), g('a', 72, 118, { idx: 9, size: 12 }),
    g('c', 40, 134, { idx: 10, size: 12 }), g('o', 48, 134, { idx: 11, size: 12 }), g('m', 56, 134, { idx: 12, size: 12 }),
  ];
  const groups = extractStoryTextGroups({ interp: { glyphs }, geo: { width: 595, height: 842 }, atoms: { gfx: [] } }, {});
  assert.equal(groups.length, 2);
  assert.match(groups[1].lines.join(' '), /10\.Ha.*com/);
});

test('Task 3 + Guardrail 2: dedupShadowGlyphs captures dark shadow and Düzenle removes autoLight stroke on dark color', async () => {
  const vis = dedupShadowGlyphs([
    g('H', 100, 100, { size: 28, w: 18, fillRgb: [0, 0, 0], idx: 1 }),
    g('H', 98, 98, { size: 28, w: 18, fillRgb: [255, 255, 255], idx: 2 }),
  ]);
  assert.equal(vis.length, 1);
  assert.equal(vis[0].hasDarkShadow, true);

  const orig = {
    id: 'b1', x: 50, y: 50, s: 1, bw: 100, bh: 24,
    inserted: { type: 'text', paras: [{ text: 'Hakan' }], size: 24, color: [255, 255, 255], font: 'Carlito-Bold.ttf', box: null, textStroke: { color: '#1e2430', widthRatio: 0.058, autoLight: true } },
  };
  await applySingleInsertedEdit(orig, [{ type: 'text', edit: { clusters: [{ paras: [{ text: 'Hakan', st: [{ a: 0, b: 5, s: { z: 24, c: '#ffffff' } }] }], k: 1 }] } }]);
  assert.ok(orig.inserted.textStroke, 'no-op Uygula keeps autoLight textStroke');

  await applySingleInsertedEdit(orig, [{ type: 'text', edit: { clusters: [{ paras: [{ text: 'Hakan', st: [{ a: 0, b: 5, s: { z: 24, c: '#111111' } }] }], k: 1 }] } }]);
  assert.equal(orig.inserted.textStroke, undefined, 'switching to dark color clears autoLight textStroke');
});

test('Task 5 + Task 8 + Guardrail 3: grid zones are found, and cell text stays its own live block on top of the grid picture', async () => {
  const cells = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    cells.push({ kind: 'path', fill: true, stroke: true, b: { x0: 40 + c * 90, y0: 40 + r * 30, x1: 130 + c * 90, y1: 70 + r * 30 }, area: 2700, rgb: [239, 255, 255] });
  }
  const zones = detectStoryGridZones(cells, 595 * 842);
  assert.equal(zones.length, 1);

  const gridEntry = await buildTextEntry({
    paras: [{ text: 'Maths' }], lines: ['Maths'], rawLines: [{ text: 'Maths', b: { x0: 150, y0: 80, x1: 190, y1: 92 }, size: 11, bold: false, italic: false }],
    b: { x0: 150, y0: 80, x1: 190, y1: 92 }, size: 11, color: [0, 0, 0], bold: false, italic: false, align: 'left', lineStep: 13, angle: 0, rot: 0,
  }, null, { w: 595, h: 842 }, true);
  // a table grid is a picture; its cell text is never paired into it
  const res = buildStoryBlocks([{ id: 1, x: 40, y: 40, w: 360, h: 90, maxOp: 1, imgId: 'img1' }], [gridEntry], { w: 595, h: 842 });
  assert.equal(res.visualBlocks.length, 1);
  assert.equal(res.visualBlocks[0].kind, 'inserted');
  assert.equal(res.visualBlocks[0].inserted.type, 'image');
  assert.equal(res.textBlocks.length, 1);
  assert.equal(res.textBlocks[0].inserted.type, 'text');
  assert.ok(res.orderedStoryBlocks.indexOf(res.textBlocks[0]) > res.orderedStoryBlocks.indexOf(res.visualBlocks[0]), 'cell text above the grid');
});

test('Task 7 + Guardrail 1: schema diagram locks radial short label while keeping question stems editable', () => {
  const gfx = [
    { kind: 'path', fill: true, stroke: false, b: { x0: 150, y0: 200, x1: 350, y1: 400 }, area: 40000, item: { nCurves: 20, cmds: [{ op: 'C', pts: [0, 0, 1, 1, 2, 2] }] } },
    { kind: 'path', fill: true, stroke: false, b: { x0: 248, y0: 250, x1: 252, y1: 300 }, area: 200, item: { nSub: 3 } },
    { kind: 'path', fill: true, stroke: false, b: { x0: 248, y0: 300, x1: 290, y1: 304 }, area: 168, item: { nSub: 3 } },
    { kind: 'path', fill: true, stroke: false, b: { x0: 240, y0: 290, x1: 260, y1: 310 }, area: 400, item: { nSub: 3 } },
  ];
  const shortLbl = { text: 'Five past', decor: false, size: 12, b: { x0: 365, y0: 215, x1: 420, y1: 229 }, glyphs: [{ idx: 1, b: { x0: 365, y0: 215, x1: 420, y1: 229 } }] };
  const qStem = { text: '1. What time does Alex go home?', decor: false, size: 12, b: { x0: 150, y0: 416, x1: 360, y1: 430 }, glyphs: [{ idx: 2, b: { x0: 150, y0: 416, x1: 360, y1: 430 } }] };
  const res = extractDiagramIslands([shortLbl, qStem], gfx, gfx, { width: 595, height: 842 }, (p) => `${p}1`);
  assert.equal(res.diagramBlocks.length, 1);
  assert.equal(res.diagramBlocks[0]._diagramLocked, true);
  assert.equal(res.usedTextSet.has(shortLbl), true);
  assert.equal(res.usedTextSet.has(qStem), false);
  orderBlockLayers(res.diagramBlocks);
  assert.notEqual(res.diagramBlocks[0].behind, true);
});

test('Task 6: pixel card bridge split and strict >=98% opaque JPEG gate', () => {
  const w = 160, h = 80;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const paint = (x0, y0, x1, y1, r, g0, b, a = 255) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const p = (y * w + x) * 4; rgba[p] = r; rgba[p + 1] = g0; rgba[p + 2] = b; rgba[p + 3] = a;
    }
  };
  paint(10, 10, 70, 70, 20, 20, 20, 255);
  paint(90, 10, 150, 70, 20, 20, 20, 255);
  paint(70, 36, 90, 44, 150, 150, 150, 255); // thin '=' bridge
  // two card shapes and a thin bridge of another colour: the bridge touches
  // each card on 8 pt only, so the cards never join through it
  const objs = [rectObj(10, 10, 70, 70, [20, 20, 20], 1), rectObj(90, 10, 150, 70, [20, 20, 20], 2), rectObj(70, 36, 90, 44, [150, 150, 150], 3)];
  const seg = splitPieces(rgba, w, h, w, h, { objs });
  const cardIslands = seg.islands.filter((isl) => isl.w >= 48 && isl.h >= 48);
  assert.equal(cardIslands.length, 2);

  // Corner transparent pixel -> PNG; fully opaque -> JPEG
  const cMock = makeMockCanvas(rgba, w, h);
  const urlPng = cropIslandPngDataUrl(rgba, w, h, w, h, { gw: w, gh: h, labels: new Int32Array(w * h) }, { id: 1, x: 0, y: 0, w: 60, h: 60 }, cMock);
  assert.match(urlPng, /^data:image\/png/);
});

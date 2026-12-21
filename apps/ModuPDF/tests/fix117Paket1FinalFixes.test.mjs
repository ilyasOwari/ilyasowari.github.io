import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pageNaturalColor } from '../src/engines/render/pixels.js';
import { glyphRuns } from '../src/engines/render/glyphGeom.js';
import { extractDiagramIslands } from '../src/engines/segmentation/diagramIslands.js';
import { detectSafePatchSignals } from '../src/engines/story/pageModes.js';
import { analyzeVisualLayers } from '../src/engines/pdf/detectStoryDoc.js';

function fakeCanvas(w, h, paintFn) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paintFn(x, y, w, h);
      const i = (y * w + x) * 4;
      buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = 255;
    }
  }
  return {
    width: w, height: h,
    getContext() {
      return {
        getImageData(rx, ry, rw, rh) {
          const out = new Uint8ClampedArray(rw * rh * 4);
          for (let y = 0; y < rh; y++) {
            const srcOff = ((ry + y) * w + rx) * 4;
            out.set(buf.subarray(srcOff, srcOff + rw * 4), y * rw * 4);
          }
          return { data: out, width: rw, height: rh };
        },
      };
    },
  };
}

test('fix117.1: pageNaturalColor returns white on white pages with coloured top/bottom textbook banners', () => {
  const cv = fakeCanvas(200, 300, (x, y, w, h) => {
    if (y < 24 || y >= h - 24) return [255, 133, 92]; // orange top/bottom banners
    return [255, 255, 255];
  });
  assert.deepEqual(pageNaturalColor(cv), [255, 255, 255]);

  const creamCv = fakeCanvas(200, 300, () => [245, 238, 220]);
  const nat = pageNaturalColor(creamCv);
  assert.ok(nat[0] > 235 && nat[1] > 225 && nat[2] < 230, 'genuinely tinted paper keeps its tint');
});

test('fix117.2: glyphRuns skips bare "Z" paths so merged SVG runs always start with M', () => {
  const recs = [
    { d: 'Z', m: [10, 0, 0, -10, 77, 100], fill: '#2c2e35', alpha: 1 },
    { d: 'M0 0 L1 0 L1 1 Z', m: [10, 0, 0, -10, 79, 100], fill: '#2c2e35', alpha: 1 },
  ];
  const runs = glyphRuns(recs, 1);
  assert.equal(runs.length, 1);
  assert.ok(runs[0].d.startsWith('M'), `expected SVG path starting with M, got: ${runs[0].d}`);
});

test('fix117.3: extractDiagramIslands absorbs enclosed white backdrop so no duplicate QR block spawns', () => {
  const whiteBg = {
    kind: 'path', fill: true, stroke: false, rgb: [255, 255, 255], ca: 1,
    b: { x0: 218, y0: 317, x1: 400, y1: 499 }, area: 182 * 182,
    item: { isRect: true, nSub: 1 },
  };
  const qrArt = {
    kind: 'path', fill: true, stroke: false, rgb: [0, 0, 0], ca: 1,
    b: { x0: 218, y0: 317, x1: 400, y1: 499 }, area: 182 * 182,
    item: { nSub: 80, nCurves: 0 },
  };
  const { diagramBlocks, usedGfxSet } = extractDiagramIslands([], [whiteBg, qrArt], [whiteBg, qrArt], { width: 612, height: 792 }, (p) => p + '1');
  assert.equal(diagramBlocks.length, 1);
  assert.equal(usedGfxSet.has(qrArt), true);
  assert.equal(usedGfxSet.has(whiteBg), true, 'white backdrop under QR must also be claimed');
});

test('fix117.4: detectSafePatchSignals classifies compound-path outlined-text forms as safePatch', () => {
  const gfx = Array.from({ length: 20 }, (_, i) => ({
    kind: 'path', fill: true, stroke: false,
    b: { x0: 50, y0: 50 + i * 30, x1: 500, y1: 72 + i * 30 },
    item: { nSub: 40, nCurves: 120 },
  }));
  const glyphs = Array.from({ length: 12 }, (_, i) => ({
    uni: 'A', Tr: 0, ub: { x0: 50 + i * 6, y0: 20, x1: 55 + i * 6, y1: 30 },
  }));
  const sig = detectSafePatchSignals({ glyphs, gfx, bgItems: [], geo: { width: 612, height: 859 } });
  assert.equal(sig.isSafePatch, true);
  assert.equal(sig.reason, 'outlinedText');
});

test('fix117.5: analyzeVisualLayers keeps clean white-card statements with a single bg watermark out of Story mode', () => {
  const bgWatermark = { kind: 'image', b: { x0: 64, y0: 200, x1: 524, y1: 660 }, area: 460 * 460, item: { paintSeq: 1 } };
  const fgIcon = { kind: 'image', b: { x0: 360, y0: 648, x1: 502, y1: 735 }, area: 142 * 87, item: { paintSeq: 5 } };
  const whiteCard = { kind: 'path', fill: true, ca: 1, rgb: [255, 255, 255], b: { x0: 28, y0: 200, x1: 565, y1: 260 }, area: 537 * 60, item: { paintSeq: 10 } };
  const glyphs = Array.from({ length: 120 }, (_, i) => ({ uni: 'a', Tr: 0, ub: { x0: 40 + (i % 30) * 8, y0: 215 + Math.floor(i / 30) * 10, x1: 46 + (i % 30) * 8, y1: 223 + Math.floor(i / 30) * 10 } }));
  const textAtoms = Array.from({ length: 12 }, (_, i) => ({
    text: `Satir ${i}`, b: { x0: 40, y0: 210 + i * 12, x1: 260, y1: 220 + i * 12 }, glyphs: [],
  }));
  const an = {
    geo: { width: 595, height: 842 },
    interp: { glyphs },
    seg: { textAtoms },
    atoms: { gfx: [fgIcon, whiteCard], bgItems: [bgWatermark] },
    bgItemSet: new Set([bgWatermark.item]),
  };
  const layer = analyzeVisualLayers(an);
  assert.equal(layer.isStoryPage, false);
  assert.equal(layer.metrics.overlappingImagePairs, 0);
});

test('fix117.6: Uygula does not stall on stage preview ready and appendPdf rolls back on failure', () => {
  const tbSrc = fs.readFileSync('src/ui/modals/ae/aeToolbar.js', 'utf8');
  assert.doesNotMatch(tbSrc, /await\s+ready\s*;/);
  const sessSrc = fs.readFileSync('src/core/session.js', 'utf8');
  assert.match(sessSrc, /while\s*\(this\.workDoc\.getPageCount\(\)\s*>\s*baseCount\)/);
  const scSrc = fs.readFileSync('src/engines/story/storyConvert.js', 'utf8');
  assert.match(scSrc, /hasInnerIcon/);
});

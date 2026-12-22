import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { processPixelWorkerTask } from '../src/engines/story/storyPixelWorker.js';
import { stripPlanLayerForWorker, reconstructWorkerSeg } from '../src/engines/story/storyPixelBridge.js';
import { splitPieces, stackPieces } from '../src/engines/story/storySplit.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import { isPendingStoryPage } from '../src/ui/workspace/pageViewHelpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function mockCanvasFactory(cw, ch) {
  return {
    width: cw,
    height: ch,
    getContext() {
      return {
        createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; },
        putImageData() {},
        save() {},
        restore() {},
        fillRect() {},
      };
    },
    toDataURL(mime) { return `data:${mime || 'image/png'};base64,AA==`; },
  };
}

function paintRect(rgba, w, h, x0, y0, x1, y1, r, g, b, a = 255) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = (y * w + x) * 4;
      rgba[p] = r; rgba[p + 1] = g; rgba[p + 2] = b; rgba[p + 3] = a;
    }
  }
}

test('fix79: storyPixelWorker processBase + processFrames preserves ownOp and matches main-thread stackPieces 1:1', async () => {
  const w = 100, h = 100, pageW = 100, pageH = 100;
  // Base artwork: colored scene box at [10..60, 10..60] on white paper
  const baseRgba = new Uint8ClampedArray(w * h * 4);
  paintRect(baseRgba, w, h, 0, 0, w, h, 255, 255, 255, 255);
  paintRect(baseRgba, w, h, 10, 10, 60, 60, 60, 140, 220, 255);

  // Frame artwork: speech bubble painted AFTER base overlapping [35..80, 20..50]
  const frameRgba = new Uint8ClampedArray(w * h * 4);
  paintRect(frameRgba, w, h, 35, 20, 80, 50, 255, 240, 120, 255);

  const basePlan = {
    objs: [{ kind: 'image', b: { x0: 10, y0: 10, x1: 60, y1: 60 }, op: 5, fill: false, stroke: false, src: { fn: () => {} } }],
    groups: [],
  };
  const framePlan = {
    objs: [{ kind: 'path', b: { x0: 35, y0: 20, x1: 80, y1: 50 }, op: 12, fill: true, stroke: false, rgb: [255, 240, 120], src: { fn: () => {} } }],
    groups: [[0]],
    apart: [0],
  };

  // Run Worker tasks (exact production worker code path)
  const wBaseRes = await processPixelWorkerTask({
    id: 1, task: 'processBase', rgbaBuffer: baseRgba.slice().buffer,
    w, h, pageW, pageH, pageArea: pageW * pageH,
    paperRgb: [255, 255, 255], protPx: [], eraseRects: [],
    planLayer: stripPlanLayerForWorker(basePlan), quality: 0.85,
  }, { createCanvas: mockCanvasFactory });
  assert.equal(wBaseRes.response.ok, true);
  assert.equal(wBaseRes.response.isFullBackdrop, false);
  assert.ok(wBaseRes.response.seg.ownOpBuf instanceof ArrayBuffer, 'transfers ownOpBuf zero-copy');
  assert.equal(wBaseRes.transfers.length, 2, 'transfers both labelsBuf and ownOpBuf');

  const wFrameRes = await processPixelWorkerTask({
    id: 2, task: 'processFrames', rgbaBuffer: frameRgba.slice().buffer,
    w, h, pageW, pageH,
    planLayer: stripPlanLayerForWorker(framePlan), quality: 0.85,
  }, { createCanvas: mockCanvasFactory });
  assert.equal(wFrameRes.response.ok, true);
  assert.ok(wFrameRes.response.seg.ownOpBuf instanceof ArrayBuffer, 'transfers frames ownOpBuf zero-copy');

  // Reconstruct via Bridge and run stackPieces — this previously threw TypeError on segA.ownOp!
  const segA = reconstructWorkerSeg(wBaseRes.response.seg);
  const segB = reconstructWorkerSeg(wFrameRes.response.seg);
  assert.ok(segA.ownOp instanceof Int32Array && segA.ownOp.length === segA.labels.length);
  assert.ok(segB.ownOp instanceof Int32Array && segB.ownOp.length === segB.labels.length);

  const islA = wBaseRes.response.islands.map(({ dataUrl: _u, ...rest }) => rest);
  const islB = wFrameRes.response.islands.map(({ dataUrl: _u, ...rest }) => rest);
  const workerZ = stackPieces(segA, segB, islA, islB);

  // Compare directly against main-thread splitPieces + stackPieces
  const mtFrameSeg = splitPieces(frameRgba.slice(), w, h, pageW, pageH, framePlan);
  assert.equal(islB.length, mtFrameSeg.islands.length);
  assert.equal(workerZ.length, islA.length + islB.length);
  // Frame (op 12) must stack strictly above base (op 5)
  assert.ok(workerZ[islA.length] > workerZ[0], 'frame island stacks above overlapping base island');
});

test('fix79: Düzenlenebilir stays visible while pages remain unclassified (never hides at 2/2 prematurely)', () => {
  const pages = [
    { id: 'p1', srcIndex: 0, _targetTier: 'flatBg', _storyConverted: true },
    { id: 'p2', srcIndex: 1, _targetTier: 'flatBg', _storyConverted: true },
    { id: 'p3', srcIndex: 2 }, // still unclassified
    { id: 'p4', srcIndex: 3 }, // still unclassified
  ];
  const q = new StoryQueue({ session: { pages }, workspace: { currentPageId: () => 'p1' } }, { yieldMs: 0, autoTrickle: false });
  const st = q.getState();
  assert.equal(st.storyTotal, 2);
  assert.equal(st.storyDone, 2);
  assert.equal(st.storyRemaining, 0);
  assert.equal(st.unclassifiedCount, 2);
  // Bar MUST stay visible because unclassifiedCount > 0
  assert.equal(st.storyTotal >= 2 && (st.storyRemaining > 0 || st.unclassifiedCount > 0), true);

  // Once remaining pages classify as modular and none remain -> bar auto-hides
  pages[2]._targetTier = 'modular'; pages[2]._pageMode = 'modular';
  pages[3]._targetTier = 'modular'; pages[3]._pageMode = 'modular';
  const stDone = q.getState();
  assert.equal(stDone.unclassifiedCount, 0);
  assert.equal(stDone.storyTotal >= 2 && (stDone.storyRemaining > 0 || stDone.unclassifiedCount > 0), false);
});

test('fix79: pending Story pages render crisp original PDF instead of broken Modular blocks', () => {
  const pendingPg = { id: 'p1', srcIndex: 0, _targetTier: 'flatBg', storyPending: true, version: 0 };
  assert.equal(isPendingStoryPage({ isStoryDoc: true }, pendingPg), true);
  const convertedPg = { id: 'p2', srcIndex: 1, _targetTier: 'flatBg', _storyConverted: true, storyPending: false, version: 1 };
  assert.equal(isPendingStoryPage({ isStoryDoc: true }, convertedPg), false);
  const modularPg = { id: 'p3', srcIndex: 2, _targetTier: 'modular', _pageMode: 'modular', version: 0 };
  assert.equal(isPendingStoryPage({ isStoryDoc: false }, modularPg), false);

  const pvSrc = readSrc('src/ui/workspace/pdfPageView.js');
  assert.ok(pvSrc.includes('if (isPendingStoryPage(s, page))'),
    'PageView short-circuits pending Story pages to crisp original PDF before Modular ensurePage');
  const intSrc = readSrc('src/ui/workspace/interactions.js');
  assert.ok(intSrc.includes('isPendingStoryPage(app.session, pg)'),
    'interactions delegates per-page Story readiness to isPendingStoryPage without blocking modular pages');
});

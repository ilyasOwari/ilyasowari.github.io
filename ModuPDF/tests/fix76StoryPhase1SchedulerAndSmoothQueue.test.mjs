import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDeviceBudget, isHeapWithinBudget, InteractionGate, canvasToDataUrlAsync,
} from '../src/engines/story/storyScheduler.js';
import { cropIslandPngDataUrlAsync } from '../src/engines/story/storyPixels.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import { initDocumentCorridors } from '../src/engines/story/pageModes.js';

test('detectDeviceBudget & isHeapWithinBudget adapt smoothly to high/mid/low hardware and enforce RAM cap', () => {
  const high = detectDeviceBudget({ navigator: { deviceMemory: 8, hardwareConcurrency: 12 } });
  const mid = detectDeviceBudget({ navigator: { deviceMemory: 4, hardwareConcurrency: 4 } });
  const low = detectDeviceBudget({ navigator: { deviceMemory: 2, hardwareConcurrency: 2 } });

  assert.equal(high.tier, 'high');
  assert.equal(mid.tier, 'mid');
  assert.equal(low.tier, 'low');
  assert.ok(high.maxAutoPages > mid.maxAutoPages && mid.maxAutoPages > low.maxAutoPages);
  assert.ok(high.trickleDelayMs < mid.trickleDelayMs && mid.trickleDelayMs < low.trickleDelayMs);

  assert.equal(isHeapWithinBudget(mid, { usedJSHeapSize: 300e6, jsHeapSizeLimit: 4e9 }), true);
  assert.equal(isHeapWithinBudget(mid, { usedJSHeapSize: 900e6, jsHeapSizeLimit: 4e9 }), false, 'blocks when over heapCapBytes');
  assert.equal(isHeapWithinBudget(high, { usedJSHeapSize: 1.5e9, jsHeapSizeLimit: 2e9 }), false, 'blocks when over heapCapRatio');
});

test('InteractionGate pauses background work during user scroll/clicks and resumes when idle', async () => {
  let fakeNow = 1000;
  const gate = new InteractionGate(() => fakeNow);
  assert.equal(gate.isBusy(500), false);

  gate.noteActivity();
  assert.equal(gate.isBusy(500), true);

  fakeNow = 1300;
  assert.equal(gate.isBusy(500), true);

  fakeNow = 1550;
  assert.equal(gate.isBusy(500), false);
  const ok = await gate.waitUntilIdle(500);
  assert.equal(ok, true);
});

test('cropIslandPngDataUrlAsync uses async encoding and zeroes temporary canvas', async () => {
  let createdCanvas = null;
  const fakeCreate = (cw, ch) => {
    createdCanvas = {
      width: cw,
      height: ch,
      getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
        putImageData() {},
      }),
      toDataURL: (mime) => `data:${mime};base64,TEST`,
    };
    return createdCanvas;
  };
  const rgba = new Uint8ClampedArray(40 * 40 * 4).fill(255);
  const seg = { gw: 40, gh: 40, labels: new Int32Array(40 * 40).fill(1) };
  const url = await cropIslandPngDataUrlAsync(rgba, 40, 40, 40, 40, seg, { id: 1, x: 0, y: 0, w: 20, h: 20 }, fakeCreate);
  assert.equal(url, 'data:image/png;base64,TEST');
  assert.equal(createdCanvas.width, 0, 'temp canvas width zeroed');
  assert.equal(createdCanvas.height, 0, 'temp canvas height zeroed');

  // Direct canvasToDataUrlAsync fallback test
  const url2 = await canvasToDataUrlAsync({ toDataURL: () => 'data:image/jpeg;base64,OK' }, 'image/jpeg', 0.9);
  assert.equal(url2, 'data:image/jpeg;base64,OK');
});

test('StoryQueue adaptive slow trickle converts pages gently after idle, pauses on activity, and stops at RAM cap', async () => {
  const pages = Array.from({ length: 6 }, (_, i) => ({
    id: `pg${i + 1}`, srcIndex: i, w: 595, h: 842, blocks: null, deleted: [], erase: [],
    whiteBg: false, version: 0, storyPending: true, _targetTier: 'flatBg',
  }));
  const converted = [];
  let fakeHeap = 200e6;
  const app = {
    session: { pages, evictAnalysis() {}, images: null },
    rasters: { dropPage() {} },
    bus: { emit() {} },
    workspace: { currentPageId: () => 'pg1', view: () => ({ setPreparing() {}, purge() {}, render() {} }) },
    scheduleSave() {},
  };
  const q = new StoryQueue(app, {
    yieldMs: 5,
    autoTrickle: true,
    budget: { maxAutoPages: 3, trickleDelayMs: 85, interactionPauseMs: 40, heapCapRatio: 0.75, heapCapBytes: 500e6 },
    memCheck: () => ({ usedJSHeapSize: fakeHeap, jsHeapSizeLimit: 4e9 }),
    convertPage: async (_s, pg) => {
      converted.push(pg.id);
      pg._storyConverted = true;
      pg.storyPending = false;
      pg.version = 1;
      // After pg3 converts, simulate RAM hitting cap -> pg4..pg6 must NOT trickle!
      if (pg.id === 'pg3') fakeHeap = 600e6;
    },
  });

  // Start priority pg1; slow trickle should pick up pg2 & pg3 gently, then stop at RAM cap!
  q.enqueuePages(['pg1']);
  await new Promise((r) => setTimeout(r, 380));
  assert.deepEqual(converted, ['pg1', 'pg2', 'pg3'], 'trickle converts gently then halts immediately at RAM cap');
  assert.equal(!!pages[3]._storyConverted, false, 'pg4 held back when RAM cap reached');
  q.reset();
});

test('initDocumentCorridors shows original PDF IMMEDIATELY before Story conversion completes (zero startup freeze)', async () => {
  const events = [];
  const pages = [
    { id: 'pg1', srcIndex: 0, w: 595, h: 842, blocks: null, deleted: [], erase: [], whiteBg: false, version: 0 },
    { id: 'pg2', srcIndex: 1, w: 595, h: 842, blocks: null, deleted: [], erase: [], whiteBg: false, version: 0 },
  ];
  const heavyPaths = Array.from({ length: 700 }, (_, i) => ({
    kind: 'path', fill: true, stroke: false,
    b: { x0: (i * 17) % 500, y0: (i * 13) % 750, x1: ((i * 17) % 500) + 35, y1: ((i * 13) % 750) + 22 },
    area: 770, ca: 1, CA: 1, rgb: [40, 100, 180],
  }));
  const fakeAn = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: Array.from({ length: 60 }, (_, i) => ({ uni: 'a', size: 12, Tr: 0, ub: { x0: 40 + i * 4, y0: 100, x1: 46 + i * 4, y1: 112 } })) },
    atoms: { gfx: heavyPaths, bgItems: [] },
    seg: { textAtoms: [{ b: { x0: 40, y0: 100, x1: 240, y1: 112 }, text: 'Story text', glyphs: [] }] },
  };
  const s = {
    pages, workDoc: null, analyses: new Map(),
    analysis(idx) { this.analyses.set(idx, fakeAn); return fakeAn; },
    evictAnalysis(idx) { this.analyses.delete(idx); },
    analyzeAllInBackground(_onDone, onTier) { onTier(pages[1], fakeAn); },
  };
  const app = {
    session: s,
    rasters: { dropPage() {} },
    bus: { emit() {} },
    workspace: { currentPageId: () => 'pg1', view: () => ({ setPreparing() {}, purge() {}, render() {} }) },
    showEditor() { events.push('showEditor'); },
    scheduleSave() {},
  };
  app.storyQueue = new StoryQueue(app, {
    yieldMs: 0,
    convertPage: async (_sess, pg) => {
      await new Promise((r) => setTimeout(r, 15));
      events.push(`converted:${pg.id}`);
      pg._storyConverted = true;
      pg.storyPending = false;
      pg.version = 1;
    },
  });

  await initDocumentCorridors(app, s, null, () => ({ show() {}, update() {}, destroy() {} }));
  assert.equal(events[0], 'showEditor', 'showEditor displays original PDF immediately before slow conversion finishes');
  await new Promise((r) => setTimeout(r, 70));
  assert.deepEqual(events, ['showEditor', 'converted:pg1', 'converted:pg2']);
  app.storyQueue.reset();
});

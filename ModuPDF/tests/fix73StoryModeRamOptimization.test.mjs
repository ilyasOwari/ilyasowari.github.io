import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { liftGroupGlyphs } from '../src/engines/story/storyGlyphs.js';
import { cropIslandPngDataUrl } from '../src/engines/story/storyPixels.js';
import { Session, ANALYSIS_CACHE_MAX } from '../src/core/session.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import { initDocumentCorridors } from '../src/engines/story/pageModes.js';
import { isWipedStoryPage, paintWipedStoryBase } from '../src/ui/workspace/pageViewHelpers.js';
import { sortSectionsByRowBand } from '../src/ui/modals/areaEditorObjects.js';

test('fix73.1 (Görev 1): liftGroupGlyphs and all pdfjs.getPage call sites invoke pg.cleanup()', async () => {
  const prevDoc = globalThis.document;
  let cleaned = 0;
  let tempCanvas = null;
  globalThis.document = {
    createElement: (tag) => {
      if (tag === 'canvas') {
        tempCanvas = {
          width: 100,
          height: 100,
          getContext: () => ({
            save() {}, restore() {}, clearRect() {}, fillRect() {}, scale() {}, transform() {},
          }),
        };
        return tempCanvas;
      }
      return {};
    },
  };
  try {
    const fakePage = {
      getViewport: () => ({ width: 100, height: 100 }),
      render: () => ({ promise: Promise.resolve() }),
      cleanup: () => { cleaned++; },
    };
    const fakeSession = {
      pdfjs: { getPage: async () => fakePage },
      analysis: () => ({ seg: { glyphs: [] } }),
    };
    await liftGroupGlyphs(fakeSession, { srcIndex: 0 }, [{ b: { x0: 10, y0: 10, x1: 50, y1: 30 } }]);
    assert.ok(cleaned >= 1, 'liftGroupGlyphs must invoke pg.cleanup()');
    assert.equal(tempCanvas.width, 0);
    assert.equal(tempCanvas.height, 0);

    // Even when render rejects, finally block still cleans up pg and zeroes canvas
    let errCleaned = 0;
    const failingSession = {
      pdfjs: {
        getPage: async () => ({
          getViewport: () => ({ width: 100, height: 100 }),
          render: () => ({ promise: Promise.reject(new Error('render fail')) }),
          cleanup: () => { errCleaned++; },
        }),
      },
      analysis: () => ({ seg: { glyphs: [] } }),
    };
    await liftGroupGlyphs(failingSession, { srcIndex: 0 }, [{ b: { x0: 10, y0: 10, x1: 50, y1: 30 } }]);
    assert.ok(errCleaned >= 1, 'liftGroupGlyphs finally must invoke pg.cleanup() even on render error');
    assert.equal(tempCanvas.width, 0);
  } finally {
    globalThis.document = prevDoc;
  }

  for (const rel of [
    '../src/engines/story/storyGlyphs.js',
    '../src/ui/workspace/rasterCache.js',
    '../src/ui/sidebar/sidebar.js',
    '../src/engines/image/scanRegionOps.js',
    '../src/ui/modals/ae/aeVerify.js',
    '../src/ui/modals/pdfPagePickerModal.js',
  ]) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(src, /\.cleanup\(\)/, `${rel} must call pdf.js page.cleanup()`);
  }
});

test('fix73.2 (Görev 2): cropIslandPngDataUrl zeroes temporary island canvas immediately after encoding', () => {
  const w = 10, h = 10;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(220);
  const seg = { gw: 10, gh: 10, labels: new Int32Array(100).fill(1) };
  const island = { id: 1, x: 1, y: 1, w: 6, h: 6 };
  let created = null;
  const url = cropIslandPngDataUrl(rgba, w, h, 10, 10, seg, island, (cw, ch) => {
    created = {
      width: cw,
      height: ch,
      getContext: () => ({
        createImageData: (iw, ih) => ({ data: new Uint8ClampedArray(iw * ih * 4), width: iw, height: ih }),
        putImageData() {},
      }),
      toDataURL: (mime) => `data:${mime};base64,AAAA`,
    };
    return created;
  });
  assert.equal(url, 'data:image/png;base64,AAAA');
  assert.equal(created.width, 0, 'temporary island canvas width must be reset to 0');
  assert.equal(created.height, 0, 'temporary island canvas height must be reset to 0');
});

test('fix73.3 (Görev 3): wiped Story page skips full-page orig/clean rasters and uses 2x2 white base', () => {
  const storyPage = {
    id: 'p1', srcIndex: 0, w: 595, h: 842, _storyConverted: true, _pageMode: 'story',
    erase: [{ x: 0, y: 0, w: 595, h: 842, mode: 'white', storyBaseWipe: true }],
    blocks: [
      { id: 'img1', kind: 'inserted', x: 20, y: 20, bw: 120, bh: 90, s: 1, parts: [], inserted: { type: 'image', imgId: 'i1' } },
      { id: 'txt1', kind: 'inserted', x: 30, y: 40, bw: 80, bh: 24, s: 1, parts: [], inserted: { type: 'text', paras: [{ text: 'Hello' }] } },
    ],
  };
  assert.equal(isWipedStoryPage(storyPage), true);

  let fillCount = 0;
  const mockBase = {
    width: 1200,
    height: 1700,
    getContext: () => ({ fillStyle: '', fillRect() { fillCount++; } }),
  };
  paintWipedStoryBase(mockBase, storyPage);
  assert.equal(mockBase.width, 2, 'wiped story base canvas shrinks to 2px instead of ~32MB raster');
  assert.equal(mockBase.height, 2);
  assert.equal(fillCount, 1);

  const pvSrc = fs.readFileSync(new URL('../src/ui/workspace/pdfPageView.js', import.meta.url), 'utf8');
  assert.match(pvSrc, /if\s*\(isWipedStoryPage\(page\)\)/, 'PageView.render must short-circuit rasters.get on wiped story pages');
});

test('fix73.4 (Görev 4): Session.analyses enforces LRU cap <= 10 and evictAnalysis recomputes lazily', async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 16; i++) doc.addPage([200, 200]);
  const bytes = await doc.save();
  const s = new Session();
  const loaded = await PDFDocument.load(bytes);
  s.workDoc = loaded;
  s.avail = { noteUsed() {} };
  s.fontCache = { byRef: new Map(), get() { return null; } };
  assert.equal(ANALYSIS_CACHE_MAX, 10);

  for (let i = 0; i < 15; i++) s.analysis(i);
  assert.equal(s.analyses.size, 10, 'Session.analyses must never exceed ANALYSIS_CACHE_MAX');
  assert.equal(s.analyses.has(0), false, 'oldest page 0 evicted');
  assert.equal(s.analyses.has(14), true, 'newest page 14 retained');

  // Touching page 5 moves it to MRU so adding page 15 does NOT evict page 5
  s.analysis(5);
  s.analysis(15);
  assert.equal(s.analyses.size, 10);
  assert.equal(s.analyses.has(5), true, 'recently touched page 5 kept in LRU');
  assert.equal(s.analyses.has(6), false, 'page 6 evicted instead');

  // Explicit eviction after Story conversion drops cached tree and lazily recomputes if requested later
  assert.equal(s.evictAnalysis(15), true);
  assert.equal(s.analyses.has(15), false);
  const recomputed = s.analysis(15);
  assert.ok(recomputed && recomputed.geo.width === 200);
});

test('fix73.5 (Görev 5): initDocumentCorridors auto-converts only open + 1 lookahead page; onNavigate and enqueueAll work on demand', async () => {
  const prevRIC = globalThis.window;
  globalThis.window = { requestIdleCallback: (fn) => setTimeout(fn, 0) };
  try {
    const pages = Array.from({ length: 8 }, (_, i) => ({
      id: `pg${i + 1}`, srcIndex: i, w: 595, h: 842, blocks: null, deleted: [], erase: [], whiteBg: false, version: 0,
    }));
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
    const converted = [];
    const s = {
      pages,
      workDoc: null,
      analyses: new Map(),
      analysis(idx) { this.analyses.set(idx, fakeAn); return fakeAn; },
      evictAnalysis(idx) { this.analyses.delete(idx); return true; },
      analyzeAllInBackground(_onDone, onTier) {
        for (const p of this.pages) if (!p._storyConverted) onTier(p, fakeAn);
      },
    };
    let currentOpenId = 'pg1';
    const app = {
      session: s,
      rasters: { dropPage() {} },
      bus: { emit() {} },
      workspace: {
        currentPageId: () => currentOpenId,
        view: () => ({ setPreparing() {}, purge() {}, render() {} }),
      },
      showEditor() {},
      scheduleSave() {},
    };
    app.storyQueue = new StoryQueue(app, {
      yieldMs: 0,
      convertPage: async (_sess, pg) => {
        converted.push(pg.id);
        pg._storyConverted = true;
        pg.storyPending = false;
        pg.version = 1;
      },
    });
    // Mark pg1 already converted synchronously (simulating open page) and run corridor classifier for pg2..pg8
    pages[0]._storyConverted = true;
    pages[0]._targetTier = 'flatBg';
    let barMounted = false;
    await initDocumentCorridors(app, s, null, () => {
      barMounted = true;
      return { show() {}, update() {}, destroy() {} };
    });
    await new Promise((r) => setTimeout(r, 40));

    assert.equal(barMounted, true);
    assert.equal(s.isStoryDoc, true);
    // Only lookahead pg2 auto-converted — pg3..pg8 must remain unconverted in RAM!
    assert.deepEqual(converted, ['pg2']);
    for (let i = 2; i < 8; i++) assert.equal(!!pages[i]._storyConverted, false, `${pages[i].id} must not auto-convert at startup`);

    // Navigating to pg5 converts pg5 on demand + prefetches lookahead pg6
    currentOpenId = 'pg5';
    await app.storyQueue.onNavigate('pg5');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(!!pages[4]._storyConverted, true, 'visited pg5 converted on demand');
    assert.equal(!!pages[5]._storyConverted, true, 'lookahead pg6 prefetched');
    assert.equal(!!pages[7]._storyConverted, false, 'unvisited pg8 still untouched');

    // Clicking "Tüm sayfaları dönüştür" (enqueueAll) converts the remaining Story pages
    app.storyQueue.enqueueAll();
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(pages.every((p) => p._storyConverted), 'enqueueAll converts all remaining Story pages');
  } finally {
    globalThis.window = prevRIC;
  }
});

test('fix73.6: live SVG text zTier priority and left-to-right row-band ordering for side-by-side singleton blocks', () => {
  const pvSrc = fs.readFileSync(new URL('../src/ui/workspace/pdfPageView.js', import.meta.url), 'utf8');
  assert.match(pvSrc, /p\.obj\s*===\s*'text'/, 'edited text parts (p.obj === "text") must retain top live-text zTier');

  // Right speech bubble starts 6pt higher in Y than left speech bubble, but sits in the same horizontal band
  const secs = [
    { groupId: 'boyRight', x: 310, y: 94, _h: 44, o: { w: 150, h: 44 }, model: { text: "It's Maths.", lines: [], paras: [{ text: "It's Maths." }] } },
    { groupId: 'girlLeft', x: 40, y: 100, _h: 44, o: { w: 150, h: 44 }, model: { text: "What's your favourite lesson?", lines: [], paras: [{ text: "What's your favourite lesson?" }] } },
    { groupId: 'gradeFarRight', x: 490, y: 102, _h: 38, o: { w: 70, h: 38 }, model: { text: '5Th Grade', lines: [], paras: [{ text: '5Th Grade' }] } },
  ];
  sortSectionsByRowBand(secs);
  assert.deepEqual(secs.map((s) => s.groupId), ['girlLeft', 'boyRight', 'gradeFarRight']);
});

test('fix73.7 (fix73b): session.isStoryDoc never blocks left/right/double click on modular or noop pages', async () => {
  const interSrc = fs.readFileSync(new URL('../src/ui/workspace/interactions.js', import.meta.url), 'utf8');
  assert.ok(!interSrc.includes('isStoryDoc'), 'interactions.js must never gate clicks on document-wide session.isStoryDoc');
  assert.match(interSrc, /pg\.storyPending\s*===\s*true/, 'interactions.js must only intercept pages explicitly marked storyPending === true');

  // Also verify StoryQueue.convertOnDemand clears storyPending even on noop/error so clicks never lock
  const pgNoop = { id: 'pNoop', srcIndex: 0, storyPending: true, version: 0, blocks: [] };
  const pgErr = { id: 'pErr', srcIndex: 1, storyPending: true, version: 0, blocks: [] };
  const app = {
    session: { pages: [pgNoop, pgErr], isStoryDoc: true },
    workspace: { view: () => null },
  };
  const q = new StoryQueue(app, {
    convertPage: async (_s, p) => {
      if (p.id === 'pErr') throw new Error('boom');
      return { converted: false, noop: true };
    },
  });
  await q.convertOnDemand('pNoop');
  await q.convertOnDemand('pErr');
  assert.equal(pgNoop.storyPending, false);
  assert.equal(pgNoop._storyNoop, true);
  assert.equal(pgErr.storyPending, false);
  assert.equal(pgErr._storyNoop, true);
});

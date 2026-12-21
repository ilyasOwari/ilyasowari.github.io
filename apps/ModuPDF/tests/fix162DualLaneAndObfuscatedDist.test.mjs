import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { StoryQueue } from '../src/app/storyQueue.js';
import {
  getPdfjsWorkerPoolSize,
  getPdfjsBackgroundPoolSize,
  setPdfjsBackgroundPoolSize,
} from '../src/engines/render/pdfjs.js';
import {
  getPreviewObjectsPerTick,
  setFastSaveMode,
  getMaxConcurrentRenders,
  getMaxBackgroundRenders,
} from '../src/engines/render/preview.js';
import { startBackgroundCorridorAnalysis } from '../src/engines/story/pageModes.js';
import { buildDist } from '../tools/buildDist.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

test('fix162.1: Dual-lane PDFWorker & render slots isolate Foreground UI/Düzenle from Background StoryQueue across ALL devices', async () => {
  setFastSaveMode(false);
  assert.equal(getPreviewObjectsPerTick(), 600, 'normal mode uses 600 objectsPerTick instead of 80-tick bottleneck');
  setFastSaveMode(true);
  assert.equal(getPreviewObjectsPerTick(), Infinity, 'fast mode uses Infinity objectsPerTick');
  setFastSaveMode(false);

  // Even on a low-reported device (deviceMemory: 2, cores: 2), StoryQueue opens a dedicated background lane
  // while keeping foreground worker pool at 1 and foreground render slots untouched at 2, and does NOT pause on scroll!
  const pages = [
    { id: 'p1', srcIndex: 0, _storyConverted: false, _targetTier: 'flatBg', storyPending: true, version: 0 },
    { id: 'p2', srcIndex: 1, _storyConverted: false, _targetTier: 'flatBg', storyPending: true, version: 0 },
  ];
  let activeFgPoolDuringBg = 0;
  let activeBgPoolDuringBg = 0;
  let activeFgSlotsDuringBg = 0;
  let activeBgSlotsDuringBg = 0;

  const app = {
    session: { pages },
    workspace: { currentPageId: () => 'p1', view: () => ({ setPreparing() {}, purge() {}, render() {} }) },
    rasters: { dropPage() {} },
    bus: { emit() {} },
  };

  const q = new StoryQueue(app, {
    yieldMs: 0,
    autoTrickle: false,
    budget: { tier: 'low', memGb: 2, cores: 2, interactionPauseMs: 500 },
    convertPage: async (_s, pg, opts) => {
      activeFgPoolDuringBg = getPdfjsWorkerPoolSize();
      activeBgPoolDuringBg = getPdfjsBackgroundPoolSize();
      activeFgSlotsDuringBg = getMaxConcurrentRenders();
      activeBgSlotsDuringBg = getMaxBackgroundRenders();
      // Simulate continuous user scrolling/activity: background conversion MUST NOT pause!
      q.noteActivity();
      const t0 = Date.now();
      if (opts && opts.onYield) await opts.onYield();
      assert.ok(Date.now() - t0 < 150, 'background Story conversion flows smoothly without pausing on scroll activity');
      pg._storyConverted = true;
      return { converted: true };
    },
  });

  q.enqueuePages(['p1', 'p2']);
  await q.activePromise;

  assert.equal(activeFgPoolDuringBg, 1, 'foreground PDFWorker lane stays dedicated at 1');
  assert.equal(activeBgPoolDuringBg, 1, 'background PDFWorker lane opens even on low-reported device');
  assert.equal(activeFgSlotsDuringBg, 2, 'foreground render slots stay dedicated at 2');
  assert.equal(activeBgSlotsDuringBg, 1, 'background render slot runs independently');
  assert.equal(getPdfjsBackgroundPoolSize(), 0, 'background PDFWorker lane terminates and returns RAM to 0 when queue finishes');
  setPdfjsBackgroundPoolSize(0);
});

test('fix162.2: Fast Mode (Turbo) concurrency scales to 4-5 lanes even when browser masks hardwareConcurrency to 4', () => {
  const mkQueue = (cores) => new StoryQueue({ session: { pages: [] } }, {
    yieldMs: 0,
    autoTrickle: false,
    budget: { cores },
  });

  // Privacy-masked browsers (Firefox/Safari/Brave) reporting 4 cores get 4 parallel lanes instead of 2!
  assert.equal(mkQueue(4).fastConcurrency(), 4);
  assert.equal(mkQueue(6).fastConcurrency(), 4);
  // 8+ cores get full 5 parallel lanes
  assert.equal(mkQueue(8).fastConcurrency(), 5);
  assert.equal(mkQueue(12).fastConcurrency(), 5);
  // Very old 2-core fallback gets 3
  assert.equal(mkQueue(2).fastConcurrency(), 3);

  // Verify temporary Story readback canvases request willReadFrequently: true (zero GPU readback stall)
  const prevSrc = fs.readFileSync(path.join(repoRoot, 'src/engines/render/preview.js'), 'utf8');
  assert.ok(prevSrc.includes('backgroundLane: true') && prevSrc.includes('readFrequently: true'));
  const schedSrc = fs.readFileSync(path.join(repoRoot, 'src/engines/story/storyScheduler.js'), 'utf8');
  assert.ok(schedSrc.includes('MessageChannel') && schedSrc.includes('navigator.locks') && schedSrc.includes('installBackgroundSafeRaf'),
    'background-tab / Alt+Tab continuation mechanisms remain 100% intact');
});

test('fix162.3: enqueueAllFast streams newly classified Story pages immediately without waiting on 24ms trickle', async () => {
  const pages = [
    { id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: null, deleted: [], erase: [], version: 0 },
    { id: 'p2', srcIndex: 1, w: 595, h: 842, blocks: null, deleted: [], erase: [], version: 0 },
    { id: 'p3', srcIndex: 2, w: 595, h: 842, blocks: null, deleted: [], erase: [], version: 0 },
    { id: 'p4', srcIndex: 3, w: 595, h: 842, blocks: null, deleted: [], erase: [], version: 0 },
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
  };
  let usedFastSched = false;
  const session = {
    pages,
    workDoc: null,
    analysis: () => fakeAn,
    analyzeAllInBackground(_onDone, onTierPage, _first, isPaused) {
      usedFastSched = !!(isPaused && isPaused.fast);
      for (const p of pages) onTierPage(p, fakeAn);
    },
  };
  const app = {
    session,
    workspace: { currentPageId: () => 'p1', view: () => ({ setPreparing() {}, purge() {}, render() {} }) },
    rasters: { dropPage() {} },
    bus: { emit() {} },
  };
  const q = new StoryQueue(app, {
    yieldMs: 0,
    autoTrickle: false,
    convertPage: async (_s, pg) => { pg._storyConverted = true; return { converted: true }; },
  });
  app.storyQueue = q;

  // Press Turbo BEFORE pages p2..p4 are classified!
  q.enqueueAllFast();
  startBackgroundCorridorAnalysis(app, session, null, { fallbackIdx: 0 });
  if (q.activePromise) await q.activePromise;
  await new Promise((r) => setTimeout(r, 25));
  if (q.activePromise) await q.activePromise;

  assert.equal(usedFastSched, true, 'background classifier switches to zero-delay fastYield when Turbo/enqueueAll is active');
  assert.equal(pages.every((p) => p._storyConverted), true, 'all 4 pages convert even when unclassified at the moment Turbo was clicked');
  assert.equal(q.fastMode, false, 'fastMode auto-resets cleanly once all pages finish');
});

test('fix162.4: Obfuscated dist build hides internal identifiers & strings, bundles storyPixelWorker.min.js + all 10 CSS files, and executes cleanly', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfflow-obf-'));
  try {
    const manifest = buildDist({ outDir: tmp, skipStatic: true, checkSyntax: true, obfuscate: true });
    assert.equal(manifest.obfuscated, true);
    assert.ok(manifest.storyWorkerModules >= 3, 'storyPixelWorker and its pixel/split dependencies are bundled');
    assert.ok(fs.existsSync(path.join(tmp, 'storyPixelWorker.min.js')));

    const appJs = fs.readFileSync(path.join(tmp, 'app.min.js'), 'utf8');
    const storyWorkerJs = fs.readFileSync(path.join(tmp, 'storyPixelWorker.min.js'), 'utf8');
    const css = fs.readFileSync(path.join(tmp, 'app.min.css'), 'utf8');

    // Internal architecture function/class names and Turkish UI strings must NOT appear in clear text
    for (const secretIdent of ['convertStoryPage', 'promoteIrregularTables', 'makeExteriorPaperTransparent', 'classifyPageTier', 'StoryQueue']) {
      assert.equal(appJs.includes(secretIdent), false, `internal identifier "${secretIdent}" must be mangled in app.min.js`);
    }
    assert.equal(appJs.includes('Bu metin zaten düzenlenebilir'), false, 'Turkish UI string literals must be encoded in XOR string table');
    assert.equal(storyWorkerJs.includes('makeExteriorPaperTransparent'), false, 'worker internal identifiers must be mangled');

    // Mobile & Depot CSS rules from the extra 5 stylesheets must be present in dist/app.min.css
    assert.ok(css.includes('.depot-panel') && css.includes('.m-dock'), 'depot.css and mobile.css must be included in app.min.css');

    // Actually import and execute the obfuscated storyPixelWorker.min.js in Node.js to prove runtime correctness!
    const workerMod = await import(pathToFileURL(path.join(tmp, 'storyPixelWorker.min.js')).href);
    assert.equal(typeof workerMod.processPixelWorkerTask, 'function');
    const rgba = new Uint8ClampedArray(16 * 16 * 4).fill(255);
    const { response } = await workerMod.processPixelWorkerTask({
      id: 99,
      task: 'processFrames',
      rgbaBuffer: rgba.buffer,
      w: 16,
      h: 16,
      pageW: 100,
      pageH: 100,
      planLayer: { objs: [], groups: [], apart: [] },
      quality: 0.85,
    }, {
      createCanvas: (cw, ch) => ({
        width: cw,
        height: ch,
        getContext: () => ({
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
          putImageData() {},
        }),
        toDataURL: () => 'data:image/png;base64,OK',
      }),
    });
    assert.equal(response.ok, true);
    assert.equal(response.id, 99);

    // Check line limits <= 750 on all modified src/ files
    for (const rel of [
      'src/engines/render/pdfjs.js',
      'src/engines/render/preview.js',
      'src/app/storyQueue.js',
      'src/engines/story/pageModes.js',
      'src/engines/story/storyPixelBridge.js',
      'src/core/session.js',
    ]) {
      const n = fs.readFileSync(path.join(repoRoot, rel), 'utf8').split(/\r?\n/).length;
      assert.ok(n <= 750, `${rel} exceeds 750 lines (${n})`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

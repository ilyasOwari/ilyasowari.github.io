// fix156: Single-line free-growing text in Düzenle expands live without false early wrap,
// and StoryQueue background conversion stays responsive while the user browses pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import { detectDeviceBudget } from '../src/engines/story/storyScheduler.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('fix156.1: free single-line text grows on one line when adding chars/words (no false wrap mismatch)', async () => {
  await loadStd14();
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  page.drawText('Timetable', { x: 100, y: 700, size: 11, font });
  const doc = await PDFDocument.load(await pdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const blk = an.seg.blocks.find((b) => b.parts && b.parts.some((p) => p.src));
  assert.ok(blk, 'found Timetable block');
  const part = blk.parts[0];
  const model = openAllModels(an, part)[0];
  assert.ok(model, 'opened Timetable model');

  // Adding a space + extra letters ("Timetable AA") with horizontal room -> stays on 1 line with deltaX > 0
  const rFree = await applyTextEdit({
    an, part, model,
    paras: [{ text: 'Timetable AA', marker: false, st: [] }],
    avail: { canDraw: () => -1 },
    canGrow: () => true, canGrowX: () => true, canGrowLeft: () => false,
  });
  assert.equal((rFree.edit.lineEndAt || []).length, 0, 'must NOT insert a line break when horizontal room exists');
  assert.ok((rFree.edit.deltaX || 0) > 5, 'expands horizontally to match page render, got deltaX=' + rFree.edit.deltaX);

  // When genuinely constrained (canGrowX = false), still wraps at space
  const rTight = await applyTextEdit({
    an, part, model,
    paras: [{ text: 'Timetable AA', marker: false, st: [] }],
    avail: { canDraw: () => -1 },
    canGrow: () => true, canGrowX: () => false, canGrowLeft: () => false,
  });
  assert.ok((rTight.edit.lineEndAt || []).length >= 1, 'constrained single-line box still wraps when no room exists');

  // SectionEditor + areaEditor pass singleLineMaxGrowW into live wrap wall
  const seSrc = read('src/ui/modals/sectionEditor.js');
  const aeSrc = read('src/ui/modals/areaEditor.js');
  assert.match(seSrc, /this\._maxGrowW = \(!badge && maxGrowW > 0\) \? maxGrowW : 0;/);
  assert.match(seSrc, /else if \(this\._maxGrowW > 0 && it\.chars\.length > 0\)/);
  assert.match(aeSrc, /maxGrowW: singleLineMaxGrowW\(s\)/);
});

test('fix156.2: StoryQueue background conversion finishes smoothly even while user actively browses (noteActivity)', async () => {
  const pages = Array.from({ length: 4 }, (_, i) => ({
    id: `p${i + 1}`, srcIndex: i, w: 595, h: 842, blocks: null, deleted: [], erase: [],
    whiteBg: false, version: 0, storyPending: true, _targetTier: 'flatBg',
  }));
  const done = [];
  const app = {
    session: { pages, evictAnalysis() {}, images: null },
    rasters: { dropPage() {} },
    bus: { emit() {} },
    workspace: { currentPageId: () => 'p1', view: () => ({ setPreparing() {}, purge() {}, render() {} }) },
    scheduleSave() {},
  };
  const q = new StoryQueue(app, {
    yieldMs: 5,
    autoTrickle: true,
    budget: { maxAutoPages: 20, trickleDelayMs: 60, interactionPauseMs: 80, heapCapRatio: 0.8, heapCapBytes: 1e9 },
    memCheck: () => ({ usedJSHeapSize: 100e6, jsHeapSizeLimit: 4e9 }),
    convertPage: async (_s, pg, opts) => {
      // Simulate 10 yield checkpoints inside a single page conversion
      for (let k = 0; k < 10; k++) {
        if (opts && opts.onYield) await opts.onYield();
      }
      pg._storyConverted = true;
      pg.storyPending = false;
      pg.version = 1;
      done.push(pg.id);
    },
  });

  // Simulate user clicking/scrolling every 35 ms while p2 converts in background
  const actTimer = setInterval(() => q.noteActivity(), 35);
  const t0 = Date.now();
  q.enqueuePages(['p2']);
  await q.activePromise;
  clearInterval(actTimer);
  const elapsed = Date.now() - t0;
  q.reset();

  assert.deepEqual(done, ['p2'], 'background page p2 completed while user stayed on p1');
  assert.ok(elapsed < 600, `in-flight background page must not stall on noteActivity yields (took ${elapsed}ms)`);

  // Verify responsive device budgets
  const high = detectDeviceBudget({ navigator: { deviceMemory: 8, hardwareConcurrency: 12 } });
  const mid = detectDeviceBudget({ navigator: { deviceMemory: 4, hardwareConcurrency: 4 } });
  const low = detectDeviceBudget({ navigator: { deviceMemory: 2, hardwareConcurrency: 2 } });
  assert.ok(high.maxAutoPages >= 30 && mid.maxAutoPages >= 16 && low.maxAutoPages >= 6);
  assert.ok(high.interactionPauseMs <= 200 && mid.interactionPauseMs <= 220);
});

test('fix156.3: edited source files stay <= 750 lines', () => {
  for (const rel of [
    'src/ui/modals/sectionEditor.js',
    'src/ui/modals/areaEditor.js',
    'src/engines/text/applyEdit.js',
    'src/app/storyQueue.js',
    'src/engines/story/storyScheduler.js',
  ]) {
    const n = read(rel).split(/\r?\n/).length;
    assert.ok(n <= 750, `${rel} must be <= 750 lines (got ${n})`);
  }
});

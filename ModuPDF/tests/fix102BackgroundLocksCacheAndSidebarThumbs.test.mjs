import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectRasterBudget, RasterCache } from '../src/ui/workspace/rasterCache.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import { setPdfjsWorkerPoolSize, getPdfjsWorkerPoolSize } from '../src/engines/render/pdfjs.js';
import { setStoryPixelPoolSize, getStoryPixelPoolSize } from '../src/engines/story/storyPixelBridge.js';
import { fastYield, yieldToUi, withActiveJobLock } from '../src/engines/story/storyScheduler.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

test('fix102.1: RasterCache scales to 10 pages (40 MP / 56 MB stash) while keeping 6 pages on <=4 GB devices', () => {
  const high = detectRasterBudget({ navigator: { deviceMemory: 8 } });
  assert.equal(high.limit, 10);
  assert.equal(high.maxPixels, 40e6);
  assert.equal(high.stashMax, 56e6);

  const low = detectRasterBudget({ navigator: { deviceMemory: 4 } });
  assert.equal(low.limit, 6);
  assert.equal(low.maxPixels, 24e6);
  assert.equal(low.stashMax, 32e6);

  const rc = new RasterCache({ pages: [] }, high);
  assert.equal(rc.limit, 10);
  assert.equal(rc.maxPixels, 40e6);
});

test('fix102.2: Normal mode stays 1 worker while Fast Mode scales up to 5 workers and resets cleanly', async () => {
  const makeApp = (n) => ({
    session: {
      pages: Array.from({ length: n }, (_, i) => ({
        id: `p${i + 1}`, srcIndex: i, _storyConverted: false, _targetTier: 'flatBg', storyPending: true, version: 0,
      })),
    },
    workspace: { currentPageId: () => 'p1' },
  });

  let cur = 0, peak = 0;
  const app = makeApp(8);
  const q = new StoryQueue(app, {
    yieldMs: 0,
    autoTrickle: false,
    budget: { cores: 12, interactionPauseMs: 10 },
    convertPage: async (_s, pg) => {
      cur++;
      peak = Math.max(peak, cur);
      await new Promise((r) => setTimeout(r, 20));
      pg._storyConverted = true;
      cur--;
      return { converted: true };
    },
  });

  assert.equal(q.fastConcurrency(), 5);
  q.setFastMode(true);
  q.enqueueAll();
  await q.activePromise;
  assert.equal(peak, 5, '12-core Fast Mode should run 5 concurrent page conversions');
  assert.equal(getPdfjsWorkerPoolSize(), 1, 'pdf.js worker pool resets to 1 on completion');
  assert.equal(getStoryPixelPoolSize(), 1, 'pixel worker pool resets to 1 on completion');

  setPdfjsWorkerPoolSize(5);
  assert.equal(getPdfjsWorkerPoolSize(), 5);
  setPdfjsWorkerPoolSize(1);

  assert.ok(tr.storyBarTurboConfirm.includes("%140'a kadar") && !tr.storyBarTurboConfirm.includes('60-90'));
  assert.ok(en.storyBarTurboConfirm.includes('up to 140%'));
});

test('fix102.3: yieldToUi never hangs when requestAnimationFrame stalls on Alt+Tab, and withActiveJobLock holds shared Web Lock', async () => {
  const origDoc = globalThis.document;
  const origRaf = globalThis.requestAnimationFrame;
  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  try {
    // Simulate visible tab where Windows window-occlusion stops firing requestAnimationFrame
    globalThis.document = {
      visibilityState: 'visible',
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.requestAnimationFrame = () => 1; // intentionally never invokes callback
    const t0 = Date.now();
    await yieldToUi();
    const dt = Date.now() - t0;
    assert.ok(dt < 400, `50 ms watchdog must prevent infinite rAF freeze (took ${dt} ms)`);

    // Simulate hidden background tab -> fastYield via MessageChannel (< 30 ms)
    globalThis.document.visibilityState = 'hidden';
    const t1 = Date.now();
    await yieldToUi();
    await fastYield();
    assert.ok(Date.now() - t1 < 100, 'hidden-tab yield must bypass 1000 ms timer throttle');

    // Verify Web Locks acquisition and guaranteed release + single-run error propagation
    const events = [];
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        locks: {
          async request(name, opts, cb) {
            events.push(`acquire:${name}:${opts.mode}`);
            try {
              return await cb();
            } finally {
              events.push(`release:${name}`);
            }
          },
        },
      },
    });

    const val = await withActiveJobLock('pdfflow-test', async () => {
      events.push('work');
      return 42;
    });
    assert.equal(val, 42);
    assert.deepEqual(events, ['acquire:pdfflow-test:shared', 'work', 'release:pdfflow-test']);

    let runs = 0;
    await assert.rejects(
      () => withActiveJobLock('pdfflow-err', async () => { runs++; throw new Error('boom'); }),
      /boom/,
    );
    assert.equal(runs, 1, 'error inside job must not re-run fallback fn()');
  } finally {
    if (origDoc === undefined) delete globalThis.document; else globalThis.document = origDoc;
    if (origRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = origRaf;
    if (origNav) Object.defineProperty(globalThis, 'navigator', origNav); else delete globalThis.navigator;
  }
});

test('fix102.4: Sidebar draws coarse thumbnails even when Story conversion already incremented page.version > 0', () => {
  const sbSrc = fs.readFileSync(new URL('../src/ui/sidebar/sidebar.js', import.meta.url), 'utf8');
  assert.ok(!sbSrc.includes('if (!(p.version > 0))'), 'must not discard initialThumb when background Story conversion bumped p.version');
  assert.ok(sbSrc.includes('if (!(it && it.snapshotted))'), 'guards against overwriting only real live view snapshots');
  assert.ok(sbSrc.includes('_scheduleBackgroundThumbs'), 'schedules quiet background fill for offscreen sidebar pages');
});

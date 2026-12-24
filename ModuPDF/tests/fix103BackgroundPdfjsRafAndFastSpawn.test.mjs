import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { StoryQueue } from '../src/app/storyQueue.js';
import { installBackgroundSafeRaf, withActiveJobLock, setTurboRafBypass, resetTurboRafBypass } from '../src/engines/story/storyScheduler.js';

test('fix103.1: enqueueAllFast spawns all 5 workers even when autoTrickle already had 1 worker mid-flight', async () => {
  const pages = Array.from({ length: 10 }, (_, i) => ({
    id: `p${i + 1}`, srcIndex: i, _storyConverted: false, _targetTier: 'flatBg', storyPending: true, version: 0,
  }));
  const app = {
    session: { pages },
    workspace: { currentPageId: () => 'p1' },
  };

  let inFlight = 0;
  let peakAfterTurbo = 0;
  let turboActivated = false;
  let resolveFirstStarted = null;
  const firstStarted = new Promise((r) => { resolveFirstStarted = r; });

  const q = new StoryQueue(app, {
    yieldMs: 10,
    autoTrickle: false,
    budget: { cores: 12, interactionPauseMs: 500 },
    convertPage: async (_s, pg) => {
      inFlight++;
      if (turboActivated) peakAfterTurbo = Math.max(peakAfterTurbo, inFlight);
      if (pg.id === 'p1' && resolveFirstStarted) {
        const fn = resolveFirstStarted;
        resolveFirstStarted = null;
        fn();
        await new Promise((r) => setTimeout(r, 60));
      } else {
        await new Promise((r) => setTimeout(r, 35));
      }
      if (turboActivated) peakAfterTurbo = Math.max(peakAfterTurbo, inFlight);
      pg._storyConverted = true;
      inFlight--;
      return { converted: true };
    },
  });

  // Simulate background trickle already running 1 single page (queue is now empty, running === true)
  q.enqueuePages(['p1']);
  await firstStarted;
  assert.equal(q.running, true);
  assert.equal(q.queue.length, 0);
  assert.equal(inFlight, 1);

  // User clicks "Hızlı dönüştür (Yüksek RAM)" while that 1 trickle worker is mid-flight
  turboActivated = true;
  q.enqueueAllFast();
  await q.activePromise;

  assert.equal(peakAfterTurbo, 5, `expected Fast Mode to immediately scale from 1 trickle worker to 5 workers, got ${peakAfterTurbo}`);
  assert.equal(pages.every((p) => p._storyConverted), true);
  resetTurboRafBypass();
});

test('fix103.2: window.requestAnimationFrame (used directly inside vendor pdf.js render) never stalls in hidden tabs, occluded Alt+Tab windows, or turbo mode', async () => {
  const origWin = globalThis.window;
  const origDoc = globalThis.document;

  try {
    let nativeRafCalls = 0;
    // Simulate a stalled native window.requestAnimationFrame (never fires callback on hidden/Alt+Tab)
    const fakeWin = {
      requestAnimationFrame: () => { nativeRafCalls++; return 777; },
      cancelAnimationFrame: () => {},
    };
    globalThis.window = fakeWin;
    globalThis.document = {
      visibilityState: 'hidden',
      addEventListener() {},
      removeEventListener() {},
    };

    installBackgroundSafeRaf();
    assert.notEqual(fakeWin.requestAnimationFrame, undefined);

    // 1) Hidden background tab: pdf.js internal window.requestAnimationFrame resolves immediately via MessageChannel
    const tHidden = Date.now();
    await new Promise((resolve) => fakeWin.requestAnimationFrame(resolve));
    assert.ok(Date.now() - tHidden < 80, 'hidden-tab window.requestAnimationFrame must fire immediately without freezing');
    assert.equal(nativeRafCalls, 0, 'hidden tab must bypass stalled native rAF completely');

    // 2) Visible tab occluded behind Alt+Tab during active job: 45 ms watchdog fires callback once
    globalThis.document.visibilityState = 'visible';
    const tOccluded = Date.now();
    let cbCount = 0;
    await withActiveJobLock('pdfflow-test-alt-tab', async () => {
      await new Promise((resolve) => fakeWin.requestAnimationFrame(() => { cbCount++; resolve(); }));
    });
    const dtOccluded = Date.now() - tOccluded;
    assert.equal(cbCount, 1);
    assert.ok(dtOccluded < 350, `45 ms watchdog must unstick occluded window rAF (took ${dtOccluded} ms)`);

    // 3) Visible tab in Fast Mode / Turbo Export: skips 16.7 ms VSync wait completely
    const beforeNative = nativeRafCalls;
    setTurboRafBypass(true);
    await withActiveJobLock('pdfflow-test-turbo', async () => {
      const tTurbo = Date.now();
      for (let k = 0; k < 10; k++) {
        await new Promise((resolve) => fakeWin.requestAnimationFrame(resolve));
      }
      assert.ok(Date.now() - tTurbo < 60, '10 pdf.js rAF chunks in turbo mode must not wait 167 ms of VSync');
    });
    assert.equal(nativeRafCalls, beforeNative, 'turbo mode must bypass VSync rAF waits');
    resetTurboRafBypass();
  } finally {
    resetTurboRafBypass();
    if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin;
    if (origDoc === undefined) delete globalThis.document; else globalThis.document = origDoc;
  }
});

test('fix103.3: plainCanvas temporary PDFs bypass CaptureCanvasFactory and renderPage mode-barrier lock', () => {
  const pdfjsSrc = fs.readFileSync(new URL('../src/engines/render/pdfjs.js', import.meta.url), 'utf8');
  const prevSrc = fs.readFileSync(new URL('../src/engines/render/preview.js', import.meta.url), 'utf8');
  assert.ok(pdfjsSrc.includes('const bypassBarrier = !capture && !!(pdfPage && pdfPage._plainCanvas);'),
    'plainCanvas pages must bypass enterRenderMode barrier so 5 workers do not stall on liftGroupGlyphs');
  assert.ok(/\{ plainCanvas: true[,\s}]/.test(prevSrc),
    'createStoryPageRenderer and non-capture renderDoc must open pdf.js with plainCanvas: true');
});


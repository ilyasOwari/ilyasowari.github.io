import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StoryQueue } from '../src/app/storyQueue.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('fix80: toast keeps at most 2 visible notifications on screen (evicts oldest immediately)', () => {
  const src = readSrc('src/ui/common/toast.js');
  assert.ok(src.includes('const MAX_TOASTS = 2;'), 'caps concurrent visible toasts at 2');
  assert.ok(src.includes('while (active.length >= MAX_TOASTS)'), 'evicts oldest toast before appending new one');
});

test('fix80: StoryQueue.getState keeps autoActive=true across trickle pauses and storyConvertBar keeps label steady', async () => {
  const pages = [
    { id: 'p1', srcIndex: 0, _targetTier: 'flatBg', storyPending: true, version: 0 },
    { id: 'p2', srcIndex: 1, _targetTier: 'flatBg', storyPending: true, version: 0 },
  ];
  const seenStates = [];
  const q = new StoryQueue(
    {
      session: { pages },
      workspace: { currentPageId: () => 'p1' },
      rasters: { dropPage() {} },
      bus: { emit() {} },
    },
    {
      yieldMs: 1,
      autoTrickle: true,
      budget: { maxAutoPages: 4, trickleDelayMs: 80, interactionPauseMs: 5, heapCapRatio: 0.99, heapCapBytes: 1e12 },
      convertPage: async (_s, pg) => {
        pg._storyConverted = true;
        pg.storyPending = false;
        pg.version = 1;
        return { converted: true };
      },
      onStateChange: (st) => seenStates.push({ ...st }),
    },
  );
  q.enqueuePages(['p1']);
  await new Promise((r) => setTimeout(r, 35));
  // After p1 finishes, _scheduleSlowTrickle runs BEFORE _notify, so autoActive stays true (no flicker!)
  const mid = seenStates.find((s) => s.storyDone === 1 && !s.running);
  assert.ok(mid, 'observed post-p1 state before p2 starts');
  assert.equal(mid.autoActive, true, 'autoActive stays true between trickle pages so label never flickers');
  q.reset();

  const barSrc = readSrc('src/ui/modals/storyConvertBar.js');
  assert.ok(barSrc.includes('const isWorking = !!(state.running || state.autoActive);'),
    'storyConvertBar uses running || autoActive to keep label/progress steady until complete');
  assert.ok(barSrc.includes("statusEl.textContent = t('storyBarPreparing');"),
    'uses steady Preparing label instead of per-page flickering copy');
});

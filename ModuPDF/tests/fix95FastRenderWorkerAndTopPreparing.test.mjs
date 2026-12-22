import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { StoryQueue } from '../src/app/storyQueue.js';
import { detectDeviceBudget } from '../src/engines/story/storyScheduler.js';

test('fix95/96.1: preview.js uses objectsPerTick:Infinity on main-thread pdf.js without broken DOM-less render worker', () => {
  const previewSrc = fs.readFileSync('./src/engines/render/preview.js', 'utf8');
  assert.ok(previewSrc.includes('getPreviewObjectsPerTick()') && previewSrc.includes('fastSaveMode ? Infinity :'), 'doc.save uses Infinity in Fast Mode and yields cleanly in normal mode');
  assert.ok(!previewSrc.includes('storyRenderBridge'), 'broken detached-buffer render worker must not be imported');
  assert.equal(fs.existsSync('./src/engines/story/storyRenderWorker.js'), false);
  assert.equal(fs.existsSync('./src/engines/story/storyRenderBridge.js'), false);
});

test('fix95/96.2: detectDeviceBudget uses responsive trickleDelayMs (200/420/900 ms)', () => {
  assert.equal(detectDeviceBudget({ navigator: { deviceMemory: 16, hardwareConcurrency: 12 } }).trickleDelayMs, 200);
  assert.equal(detectDeviceBudget({ navigator: { deviceMemory: 4, hardwareConcurrency: 4 } }).trickleDelayMs, 420);
  assert.equal(detectDeviceBudget({ navigator: { deviceMemory: 2, hardwareConcurrency: 2 } }).trickleDelayMs, 900);
});

test('fix95/96.3: StoryQueue.enqueueAllFast runs with zero yield/interaction delay and auto-resets fastMode when done', async () => {
  const pages = Array.from({ length: 4 }, (_, i) => ({
    id: `p${i + 1}`, srcIndex: i, _storyConverted: false, _targetTier: 'flatBg', storyPending: true, version: 0,
  }));
  const app = { session: { pages }, workspace: { currentPageId: () => 'p1' } };
  const q = new StoryQueue(app, {
    yieldMs: 20,
    autoTrickle: false,
    budget: { cores: 12, interactionPauseMs: 500 },
    convertPage: async (_s, pg) => {
      await new Promise((r) => setTimeout(r, 15));
      pg._storyConverted = true;
      return { converted: true };
    },
  });
  q.enqueueAllFast();
  assert.equal(q.fastMode, true);
  await q.activePromise;
  assert.equal(q.fastMode, false, 'fastMode must auto-reset after enqueueAllFast finishes');
  assert.equal(pages.every((p) => p._storyConverted), true);
});

test('fix95/96.4: .page-preparing badge is top-sticky and turbo confirm UI exists in storyConvertBar', () => {
  const css = fs.readFileSync('./src/styles/workspace.css', 'utf8');
  assert.match(css, /\.page-preparing\s*\{[^}]*align-items:\s*flex-start/);
  assert.match(css, /\.pp-badge\s*\{[^}]*position:\s*sticky/);
  const barSrc = fs.readFileSync('./src/ui/modals/storyConvertBar.js', 'utf8');
  assert.ok(barSrc.includes('story-bar-turbo') && barSrc.includes('askTurboConfirm'));
});

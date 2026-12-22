// fix150 (Phase 2): Fast add-PDF picker previews, Story bar click unfreeze,
// 5-page preview retention cap, RAM leak cleanups, and O(1) ImageStore hashing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getPreviewObjectsPerTick, setFastSaveMode } from '../src/engines/render/preview.js';
import {
  PREVIEW_RETAIN_PAGES,
  cachePreview,
  clearPreviews,
  touchPreviewPage,
  _previewCacheSizeForTest,
} from '../src/ui/workspace/pdfPageView.js';
import { RasterCache, clearRasterStash, _rasterStashSizeForTest } from '../src/ui/workspace/rasterCache.js';
import { stashPreview, clearStash } from '../src/ui/workspace/previewStash.js';
import { ImageStore } from '../src/core/imageStore.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('fix150.1 (DİĞER #14): mergeFiles pauses StoryQueue before picker and uses plainCanvas + dedicatedWorker', () => {
  const imp = read('../src/app/fileImport.js');
  const pauseIdx = imp.indexOf('pausedQueueForImport = true');
  const peekIdx = imp.indexOf('openPdfjs(bytes, knownPw, { plainCanvas: true, dedicatedWorker: true })');
  assert.ok(pauseIdx > 0 && peekIdx > pauseIdx, 'StoryQueue is paused BEFORE opening peekDoc with plainCanvas + dedicatedWorker');
  assert.match(imp, /if\s*\(pausedQueueForImport\s*&&\s*this\.storyQueue/);

  const pdfjs = read('../src/engines/render/pdfjs.js');
  assert.match(pdfjs, /const\s+dedicatedWorker\s*=\s*!!\(/);
  assert.match(pdfjs, /tempWorker\.destroy\(\)/);
});

test('fix150.2 (DİĞER #12): preview.js yields via objectsPerTick in normal mode, Infinity in Fast Mode, and Story bar pauses on pointerdown', () => {
  setFastSaveMode(false);
  assert.equal(getPreviewObjectsPerTick(), 600, 'normal background renders slice pdf-lib save ticks');
  setFastSaveMode(true);
  assert.equal(getPreviewObjectsPerTick(), Infinity, 'Fast Mode uses unthrottled save ticks');
  setFastSaveMode(false);

  const sq = read('../src/app/storyQueue.js');
  assert.match(sq, /setFastSaveMode\(next\)/);

  const bar = read('../src/ui/modals/storyConvertBar.js');
  assert.match(bar, /STORY_BAR_MAX_PAUSE_MS\s*=\s*3000/);
  assert.match(bar, /el\.addEventListener\('pointerdown'/);
  assert.match(bar, /autoResumeMs:\s*STORY_BAR_MAX_PAUSE_MS/);
  assert.match(bar, /setBarPause\(false\)/);
});

test('fix150.3 (DİĞER #16): PageView bounds preview cache to last 5 visited pages and zeroes evicted canvases cleanly', () => {
  assert.equal(PREVIEW_RETAIN_PAGES, 5);
  // Seed previews for 7 distinct pages and visit them in order
  const canvases = [];
  for (let i = 1; i <= 7; i++) {
    const pid = `phase2_p${i}`;
    clearPreviews(pid);
    const fakeCv = { width: 100, height: 100 };
    canvases.push(fakeCv);
    cachePreview(`["${pid}",0,1]`, fakeCv);
    touchPreviewPage(pid);
  }
  // Pages 1 and 2 must have been evicted and their canvas backing stores zeroed
  assert.equal(canvases[0].width, 0, 'oldest page 1 canvas zeroed on eviction');
  assert.equal(canvases[1].width, 0, 'oldest page 2 canvas zeroed on eviction');
  // Pages 3..7 (the last 5 visited pages) remain intact
  for (let i = 2; i < 7; i++) {
    assert.equal(canvases[i].width, 100, `recent page ${i + 1} stays cached`);
  }
  // Clean up all test entries
  for (let i = 1; i <= 7; i++) clearPreviews(`phase2_p${i}`);
  assert.equal(_previewCacheSizeForTest(), 0);

  // PageView.destroy() must purge previews for that page
  const pvSrc = read('../src/ui/workspace/pdfPageView.js');
  assert.match(pvSrc, /destroy\(\)\s*\{[\s\S]*clearPreviews\(this\.page\.id\)/);
  assert.ok(!pvSrc.includes('}, 200);'), '200ms canvas-zero timer race removed from cachePreview');
});

test('fix150.4 (DİĞER #16): stashPreview invokes onDone strictly after toBlob finishes', () => {
  let blobCb = null;
  let doneCalled = false;
  const fakeCv = {
    width: 64,
    height: 64,
    toBlob(cb) { blobCb = cb; },
  };
  const key = '["phase2_stash_test",0]';
  clearStash('["phase2_stash_test"');
  stashPreview(key, fakeCv, () => { doneCalled = true; });
  assert.equal(doneCalled, false, 'onDone must wait until toBlob finishes');
  blobCb({ size: 1234 });
  assert.equal(doneCalled, true, 'onDone fires once toBlob completes');
  clearStash('["phase2_stash_test"');
});

test('fix150.5 (DİĞER #16): new RasterCache clears stale cross-document raster stash', async () => {
  const rc1 = new RasterCache({ pages: [] }, { limit: 1, maxPixels: 10e6, stashMax: 10e6 });
  // Trigger a stash write via internal _release with a fake canvas
  const fakeCv = { width: 10, height: 10, toBlob(cb) { cb({ size: 512 }); } };
  rc1._release(Promise.resolve(fakeCv), 'old_doc_p1|1.000|0|0|595x842');
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(_rasterStashSizeForTest() >= 1, 'evicted raster entered module stash');

  // Opening a new document constructs a new RasterCache -> must wipe stale stash!
  const rc2 = new RasterCache({ pages: [] }, { limit: 6, maxPixels: 24e6, stashMax: 32e6 });
  void rc2;
  assert.equal(_rasterStashSizeForTest(), 0, 'new RasterCache wipes previous document stash');
  clearRasterStash();
});

test('fix150.6 (DİĞER #16): ImageStore fast sampled hash is collision-safe and blazing fast on multi-MB strings', () => {
  const store = new ImageStore();
  const body = 'A'.repeat(2 * 1024 * 1024); // 2 MB payload
  const img1 = 'data:image/png;base64,' + body;
  const img2 = img1.slice(0, 123456) + 'B' + img1.slice(123457); // differs at 1 unsampled middle byte!
  const t0 = performance.now();
  const id1 = store.put(img1);
  const id1Again = store.put(img1);
  const id2 = store.put(img2);
  const dt = performance.now() - t0;

  assert.equal(id1, id1Again, 'identical 2 MB images deduplicate to same id');
  assert.notEqual(id1, id2, 'images differing by even 1 middle byte get distinct ids (exact equality guard)');
  assert.equal(store.get(id1), img1);
  assert.equal(store.get(id2), img2);
  assert.ok(dt < 250, `hashing + storing 3x 2MB data URLs stayed fast (${dt.toFixed(1)}ms)`);
});

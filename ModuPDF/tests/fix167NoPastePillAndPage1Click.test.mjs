import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOBILE_TABS } from '../src/ui/mobile/mobileDefs.js';
import { isFullPageScanBlock } from '../src/engines/image/scanRegionOps.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('fix167.1: floating mobile paste pill is removed and mobilePaste lives dynamically at the left of Blok Düzeni tab', () => {
  const shellSrc = read('src/ui/mobile/mobileShell.js');
  assert.doesNotMatch(shellSrc, /m-paste-pill/, 'floating m-paste-pill must never render on mobile');
  assert.match(shellSrc, /if \(it\.cmd === 'mobilePaste'\)/, 'mobilePaste click handler wired');
  assert.match(shellSrc, /if \(cmd === 'mobilePaste'\)/, 'mobilePaste enablement synced');

  const blocksTab = MOBILE_TABS.find((tb) => tb.id === 'blocks');
  assert.ok(blocksTab, 'blocks tab exists');
  assert.equal(blocksTab.items[0].cmd, 'mobilePaste', 'mobilePaste is leftmost in Blok Düzeni tab');
  assert.equal(blocksTab.items[0].requireClip, true, 'mobilePaste appears only when clipboard has blocks');
  assert.equal(blocksTab.items[0].label, 'ctxPasteAction');

  const insertTab = MOBILE_TABS.find((tb) => tb.id === 'insert');
  assert.equal(insertTab.items.some((it) => it.cmd === 'mobilePaste'), false, 'mobilePaste removed from Ekle tab');

  const mainSrc = read('src/main.js');
  assert.match(mainSrc, /case 'copy':.*this\.mobileShell\.sync\(\)/);
});

test('fix167.2: StoryQueue does NOT wrongly abort a converted Story page after convertStoryPage bumps page.version', async () => {
  const sqSrc = read('src/app/storyQueue.js');
  assert.match(sqSrc, /if \(!page\._storyConverted && shouldCommit && !shouldCommit\(\)\) return \{ converted: false, aborted: true \};/);
  assert.doesNotMatch(sqSrc, /dbg-log/, 'no temporary debug logger left in storyQueue.js');
  assert.doesNotMatch(read('src/ui/workspace/pdfPageView.js'), /dbg-log/, 'no temporary debug logger left in pageView.js');

  // Behavioral check: simulate convertStoryPage bumping page.version from 0 -> 1 and setting _storyConverted = true
  let finished = 0;
  const page = { id: 'p1', srcIndex: 0, w: 595, h: 842, version: 0, storyPending: true, _targetTier: 'flatBg', _storyConverted: false, blocks: null, erase: [], deleted: [] };
  const app = {
    session: { pages: [page], selection: { pageId: null, ids: new Set() } },
    rasters: { dropPage: () => {} },
    bus: { emit: () => {} },
    workspace: { currentPageId: () => 'p1', view: () => ({ visible: true, purge() {}, setPreparing() {}, render() { finished++; } }) },
    scheduleSave: () => {},
  };
  const q = new StoryQueue(app, {
    yieldMs: 0,
    convertPage: async (_s, pg, opts) => {
      assert.equal(opts.shouldCommit(), true);
      pg._storyConverted = true;
      pg.version = 1;
      pg.blocks = [{ id: 'b1' }];
      pg.erase = [{ x: 0, y: 0, w: pg.w, h: pg.h, mode: 'white', storyBaseWipe: true }];
      // Even if a wrapper returns aborted:true AFTER mutation, _drain must still finalize!
      return { converted: true, aborted: false };
    },
  });
  q.enqueuePages(['p1'], { front: true });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(finished, 1, '_finishConvertedPage must render Page 1 immediately after conversion');
});

test('fix167.3: Story blocks/pages are never misclassified as full-page scan backdrops; workspace/restore guards in place; <= 750 lines & TR/EN 1:1', () => {
  const storyPage = { id: 'p1', w: 595, h: 842, _storyConverted: true, blocks: [] };
  const hugeVisual = { id: 'b1', x: 0, y: 0, bw: 595, bh: 842, s: 1, inserted: { type: 'image' } };
  assert.equal(isFullPageScanBlock(null, storyPage, hugeVisual), false);

  const nonStoryPage = { id: 'p2', w: 595, h: 842, _storyConverted: false, blocks: [] };
  assert.equal(isFullPageScanBlock(null, nonStoryPage, { ...hugeVisual, _storyVisual: true }), false);
  assert.equal(isFullPageScanBlock(null, nonStoryPage, { ...hugeVisual, _storyText: true }), false);
  assert.equal(isFullPageScanBlock(null, nonStoryPage, hugeVisual), true);

  const wsSrc = read('src/ui/workspace/workspace.js');
  assert.match(wsSrc, /this\.pagesEl\.append\(v\.el\);[\s\S]{0,80}if \(isNew\) this\.io\.observe\(v\.el\);/);
  assert.match(wsSrc, /v\.rendered\.version !== v\.page\.version/);

  const pmSrc = read('src/engines/story/pageModes.js');
  assert.match(pmSrc, /p\.blocks === null \|\| p\._targetTier === 'flatBg'/);

  assert.deepEqual(Object.keys(TR).sort(), Object.keys(EN).sort(), 'TR/EN keys must stay 1:1');

  for (const rel of [
    'src/app/storyQueue.js',
    'src/engines/image/scanRegionOps.js',
    'src/engines/story/pageModes.js',
    'src/ui/workspace/workspace.js',
    'src/ui/workspace/pdfPageView.js',
    'src/ui/mobile/mobileShell.js',
    'src/ui/mobile/mobileDefs.js',
    'src/main.js',
  ]) {
    const lines = read(rel).split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} must stay <= 750 lines (got ${lines})`);
  }
});

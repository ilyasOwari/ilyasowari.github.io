import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStoryBlocks } from '../src/engines/story/storyVisuals.js';
import { recordDeletedFootprints, storyFootClearsFor } from '../src/model/deletedFootprints.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import { initDocumentCorridors } from '../src/engines/story/pageModes.js';
import { autosave } from '../src/core/autosave.js';
import { Controller } from '../src/core/controller.js';
import { History } from '../src/core/history.js';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

test('fix161: workerBase parity — base Story visual islands do NOT get _storyFrame, enabling deletedFootprints cleanup', () => {
  // Base island (from workerBase or main-thread plan.base) has NO isFrame flag, whereas frame island has isFrame: true
  const pieces = [
    { x: 20, y: 20, w: 200, h: 120, imgId: 'img_base_1', maxOp: 3 },
    { x: 40, y: 40, w: 80, h: 40, imgId: 'img_frame_1', isFrame: true, maxOp: 8 },
  ];
  const page = { id: 'p1', w: 595, h: 842, blocks: [] };
  const { visualBlocks } = buildStoryBlocks(pieces, [], page);
  assert.equal(visualBlocks.length, 2);
  const baseBlk = visualBlocks.find((b) => b.inserted.imgId === 'img_base_1');
  const frameBlk = visualBlocks.find((b) => b.inserted.imgId === 'img_frame_1');
  assert.equal(baseBlk._storyVisual, true);
  assert.equal(baseBlk._storyFrame, undefined);
  assert.equal(frameBlk._storyVisual, true);
  assert.equal(frameBlk._storyFrame, true);

  // Verify storyConvert.js workerBase loop does not attach isFrame: true to base islands
  const src = fs.readFileSync(path.join(repoRoot, 'src/engines/story/storyConvert.js'), 'utf8');
  const workerBaseSlice = src.slice(src.indexOf('if (workerBase)'), src.indexOf('if (hasFrames)'));
  assert.equal(workerBaseSlice.includes('isFrame: true'), false, 'workerBase base islands must not carry isFrame: true');

  // Deleting baseBlk records footprint and clears overlap on remaining underlying Story pieces
  page._storyConverted = true;
  page.deleted = [];
  page.blocks = [
    { id: 'under', kind: 'inserted', x: 10, y: 10, s: 1, bw: 250, bh: 160, _storyVisual: true, inserted: { type: 'image', imgId: 'img_u' }, parts: [] },
    baseBlk,
    frameBlk,
  ];
  recordDeletedFootprints(page, [baseBlk, frameBlk]);
  page.blocks = [page.blocks[0]];
  assert.equal(page.deleted.filter((d) => d.storyFoot).length, 1, 'baseBlk records storyFoot while frameBlk is skipped');
  const clears = storyFootClearsFor(page, page.blocks[0]);
  assert.equal(clears.length, 1);
});

test('fix161: StoryQueue aborts stale in-flight conversion when page switches to safePatch or _modeEpoch changes', async () => {
  const pages = [
    { id: 'p1', srcIndex: 0, _storyConverted: false, storyPending: true, version: 0, _modeEpoch: 0 },
    { id: 'p2', srcIndex: 1, _storyConverted: false, storyPending: true, version: 0, _modeEpoch: 0 },
  ];
  const rendered = [];
  const app = {
    session: { pages },
    rasters: { dropPage: () => {} },
    bus: { emit: () => {} },
    workspace: { view: (id) => ({ purge: () => {}, render: () => rendered.push(id), setPreparing: () => {} }) },
    scheduleSave: () => {},
  };

  const q = new StoryQueue(app, {
    yieldMs: 0,
    convertPage: async (_s, pg, opts) => {
      if (pg.id === 'p1') {
        // Simulate user switching p1 to Görsel Modu (safePatch) while conversion is mid-flight
        pg._pageMode = 'safePatch';
        pg._modeEpoch = 1;
        pg.blocks = [];
        pg.version = 1;
      }
      if (opts && opts.shouldCommit && !opts.shouldCommit()) {
        return { converted: false, aborted: true };
      }
      pg._storyConverted = true;
      pg._pageMode = 'story';
      return { converted: true };
    },
  });

  q.enqueuePages(['p1', 'p2']);
  assert.equal(q.dequeuePage('p2'), true);
  assert.equal(q.queue.includes('p2'), false);
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(pages[0]._pageMode, 'safePatch', 'mid-flight StoryQueue job must not overwrite safePatch mode');
  assert.equal(pages[0]._storyConverted, false);
  assert.deepEqual(rendered, []);
});

test('fix161: autosave persists _pageMode/_modeEpoch/_targetTier and initDocumentCorridors resumes unprepared pages on restore', async () => {
  // Minimal mock IndexedDB in memory to test autosave.saveDoc + autosave.load round-trip
  const storeMap = new Map();
  const prevIdb = globalThis.indexedDB;
  globalThis.indexedDB = {
    open() {
      const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => {},
          close: () => {},
          transaction(_store, _mode) {
            const txObj = { oncomplete: null, onerror: null, onabort: null };
            const st = {
              delete(k) { storeMap.delete(k); },
              put(v, k) { storeMap.set(k, structuredClone(v)); },
              get(k) {
                const r = { result: storeMap.get(k), onsuccess: null };
                queueMicrotask(() => { if (r.onsuccess) r.onsuccess(); });
                return r;
              },
            };
            txObj.objectStore = () => st;
            queueMicrotask(() => { queueMicrotask(() => { if (txObj.oncomplete) txObj.oncomplete(); }); });
            return txObj;
          },
        };
        req.result = db;
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
  };

  try {
    const session = {
      docId: 'doc_test_161',
      name: 'test.pdf',
      srcBytes: new Uint8Array([37, 80, 68, 70]),
      dirty: true,
      images: { entries: () => [] },
      pages: [
        { id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: [], deleted: [], erase: [], whiteBg: false, _pageMode: 'safePatch', _modeEpoch: 3 },
        { id: 'p2', srcIndex: 1, w: 595, h: 842, blocks: null, deleted: [], erase: [], whiteBg: false, _targetTier: 'flatBg' },
      ],
    };
    await autosave.saveDoc(session, { zoom: 1.25, pageIndex: 0 });
    const loaded = await autosave.load();
    assert.ok(loaded && Array.isArray(loaded.pages));
    assert.equal(loaded.pages[0]._pageMode, 'safePatch');
    assert.equal(loaded.pages[0]._modeEpoch, 3);
    assert.equal(loaded.pages[1].blocks, null);
    assert.equal(loaded.pages[1]._targetTier, 'flatBg');

    // Simulate main.js restore mapping + initDocumentCorridors resuming unprepared page p2
    const restoredPages = loaded.pages.map((p) => {
      const prepared = !!(p.blocks !== null && p.blocks !== undefined) || !!p._storyConverted || !!p._pageMode
        || !!(p.deleted && p.deleted.length) || !!(p.erase && p.erase.length) || !!p.whiteBg;
      return { ...p, version: prepared ? 1 : 0 };
    });
    assert.equal(restoredPages[0].version, 1);
    assert.equal(restoredPages[1].version, 0, 'unprepared restored page keeps version 0 so Story Mode can convert it');

    let analyzedIds = null;
    const mockSession = {
      pages: restoredPages,
      workDoc: null,
      analyzeAllInBackground(_onProg, _onPage, _curFn, _busyFn, onlyIds) {
        analyzedIds = onlyIds ? [...onlyIds] : [];
      },
    };
    const mockApp = { showEditor: () => {}, storyQueue: null };
    await initDocumentCorridors(mockApp, mockSession, { ...loaded, _view: { pageIndex: 0 } }, null);
    assert.equal(mockSession.isStoryDoc, true);
    assert.deepEqual(analyzedIds, ['p2'], 'only unprepared restored pages are queued for background corridor analysis');
  } finally {
    globalThis.indexedDB = prevIdb;
  }
});

test('fix161: Controller._canCrossEntry guards safePatch modeEpoch cleanly, line limits <= 750, and TR/EN keys match 1:1', () => {
  const s = {
    pages: [{ id: 'p1', _pageMode: 'safePatch', _modeEpoch: 2, blocks: [], deleted: [], erase: [] }],
    history: new History(),
    pageById(id) { return this.pages.find((p) => p.id === id); },
  };
  const ctrl = new Controller(s, { emit: () => {} });
  assert.equal(ctrl._canCrossEntry({ type: 'depot' }, s.pages[0]), true);
  assert.equal(ctrl._canCrossEntry({ type: 'page', pageId: 'p1', mode: 'safePatch', modeEpoch: 1 }, s.pages[0]), false);
  assert.equal(ctrl._canCrossEntry({ type: 'page', pageId: 'p1', mode: 'safePatch', modeEpoch: 2 }, s.pages[0]), true);

  const modifiedFiles = [
    'src/engines/story/storyConvert.js',
    'src/app/storyQueue.js',
    'src/app/pageModeCommands.js',
    'src/core/autosave.js',
    'src/main.js',
    'src/engines/story/pageModes.js',
    'src/app/editCommands.js',
    'src/core/controller.js',
  ];
  for (const rel of modifiedFiles) {
    const lines = fs.readFileSync(path.join(repoRoot, rel), 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} exceeds 750 lines (${lines})`);
  }

  const trKeys = Object.keys(TR).sort();
  const enKeys = Object.keys(EN).sort();
  assert.deepEqual(trKeys, enKeys, 'tr.js and en.js i18n keys must remain 1:1 synced');
});

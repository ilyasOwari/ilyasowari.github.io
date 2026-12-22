import test from 'node:test';
import assert from 'node:assert/strict';
import { Controller } from '../src/core/controller.js';
import { History, snapshotPage } from '../src/core/history.js';
import { ImageStore, useImageStore, imgSrc, dehydratePage, collectImageIds, hydrateImg } from '../src/core/imageStore.js';

const big = 'data:image/png;base64,' + 'A'.repeat(2_000_000);
function session() {
  const p = { id: 'A', srcIndex: null, w: 600, h: 800, blocks: [], deleted: [], erase: [], whiteBg: false, version: 0 };
  p.initial = snapshotPage(p);
  return { pages: [p], history: new History(), selection: { pageId: null, ids: new Set() }, magnet: true, images: useImageStore(new ImageStore()),
    ensurePage(x) { return x; }, pageById(id) { return this.pages.find((q) => q.id === id); } };
}

test('inserted picture is stored once; model + history keep only the id', () => {
  const s = session();
  const C = new Controller(s, { emit() {} });
  const page = s.pages[0];
  C.commit(page, 'insert', (p) => { p.blocks.push({ id: 'b1', kind: 'inserted', x: 10, y: 10, s: 1, bw: 100, bh: 100, parts: [], inserted: { type: 'image', dataUrl: big }, free: true }); return true; });
  const b = page.blocks[0];
  assert.equal(b.inserted.dataUrl, undefined);
  assert.ok(b.inserted.imgId);
  assert.equal(imgSrc(b.inserted), big);
  for (let i = 0; i < 20; i++) C.nudge(page, ['b1'], 1, 0);
  const histSize = JSON.stringify(s.history.undoStack.map((e) => [e.before, e.after])).length;
  assert.ok(histSize < 50_000, 'history is small: ' + histSize);
  // same picture again -> same id (dedupe)
  C.commit(page, 'insert', (p) => { p.blocks.push({ id: 'b2', kind: 'inserted', x: 300, y: 300, s: 1, bw: 50, bh: 50, parts: [], inserted: { type: 'image', dataUrl: big }, free: true }); return true; });
  assert.equal(page.blocks[1].inserted.imgId, b.inserted.imgId);
  assert.equal(s.images.map.size, 1);
});

test('old autosave data with inline pictures is migrated', () => {
  useImageStore(new ImageStore());
  const pg = { id: 'A', blocks: [
    { id: 'b1', parts: [], inserted: { type: 'image', dataUrl: big } },
    { id: 'b2', parts: [{ id: 'p', kind: 'insimg', img: { dataUrl: big, rawDataUrl: big + 'B', iw: 1, ih: 1 } }] },
  ], initial: { blocks: [] } };
  assert.equal(dehydratePage(pg), true);
  assert.ok(!JSON.stringify(pg).includes('AAAA'));
  const ids = collectImageIds([pg]);
  assert.equal(ids.size, 2);
  assert.equal(hydrateImg(pg.blocks[1].parts[0].img).rawDataUrl, big + 'B');
});

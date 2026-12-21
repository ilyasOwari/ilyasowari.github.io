// Regression tests for undo/redo across pages (run: node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Controller } from '../src/core/controller.js';
import { History, snapshotPage } from '../src/core/history.js';

const blk = (id, x, y, w, h) => ({ id, x, y, s: 1, bw: w, bh: h, parts: [] });
// minimal session: pages are "unprepared" (blocks === null) until ensurePage,
// which builds them from fake PDF content like the real Session does
function mockSession(defs) {
  const src = new Map();
  const pages = defs.map((d) => {
    const p = { id: d.id, srcIndex: d.id.charCodeAt(0), w: 600, h: 800, blocks: null, deleted: [], erase: [], whiteBg: false, version: 0 };
    src.set(d.id, d.blocks);
    if (d.prepared) { p.blocks = structuredClone(d.blocks); p.initial = snapshotPage(p); }
    return p;
  });
  return {
    pages, history: new History(), selection: { pageId: null, ids: new Set() }, magnet: true, lockPage: false, dirty: false,
    ensurePage(p) { if (!p.blocks) { p.blocks = structuredClone(src.get(p.id) || []); p.initial = snapshotPage(p); } return p; },
    pageById(id) { return this.pages.find((p) => p.id === id); },
  };
}
const bus = () => { const ev = []; return { ev, emit: (n, a) => ev.push([n, a]) }; };
// every block id that is visible anywhere (unprepared pages show their PDF content)
function allIds(s) {
  const out = [];
  for (const p of s.pages) { const bs = p.blocks || []; out.push(...bs.map((b) => b.id)); }
  return out;
}
const noDup = (s) => { const ids = allIds(s); assert.equal(new Set(ids).size, ids.length, 'duplicate blocks: ' + ids.join(',')); };

test('move to an unprepared next page, then undo/redo: no duplicates', () => {
  const s = mockSession([
    { id: 'A', prepared: true, blocks: [blk('a1', 50, 50, 100, 40)] },
    { id: 'B', blocks: [blk('b1', 50, 300, 100, 40)] },
  ]);
  const C = new Controller(s, bus());
  const r = C.moveAdjacent(s.pages[0], ['a1'], 1);
  assert.equal(r.ok, true);
  assert.deepEqual(s.pages[1].blocks.map((b) => b.id).sort(), ['a1', 'b1']);
  C.undo();
  assert.deepEqual(s.pages[0].blocks.map((b) => b.id), ['a1']);
  assert.equal(s.pages[1].blocks, null, 'page B back to unprepared');
  noDup(s);
  s.ensurePage(s.pages[1]);
  assert.deepEqual(s.pages[1].blocks.map((b) => b.id), ['b1']);
  C.redo();
  assert.deepEqual(s.pages[0].blocks.map((b) => b.id), []);
  assert.deepEqual(s.pages[1].blocks.map((b) => b.id).sort(), ['a1', 'b1']);
  noDup(s);
  C.undo(); noDup(s);
  assert.deepEqual(s.pages[0].blocks.map((b) => b.id), ['a1']);
});

test('magnet + cross-page: moving down spills to a NEW page in ONE undo step', () => {
  const s = mockSession([
    { id: 'A', prepared: true, blocks: [blk('a1', 50, 50, 400, 100), blk('a2', 50, 170, 400, 100), blk('a3', 50, 600, 400, 100)] },
  ]);
  s.lockPage = true;
  const b = bus();
  const C = new Controller(s, b);
  const n0 = s.history.undoStack.length;
  const ok = C.move(s.pages[0], ['a1', 'a2'], 0, 400);
  assert.ok(ok, 'move applied');
  assert.equal(s.history.undoStack.length, n0 + 1, 'exactly one history step');
  assert.equal(s.pages.length, 2, 'a new page was added');
  assert.ok(b.ev.some(([n]) => n === 'pages:changed'), 'pages:changed emitted so the new page renders');
  noDup(s);
  const spilled = s.pages[1].blocks.map((x) => x.id);
  assert.ok(spilled.length > 0, 'something flowed to the next page');
  C.undo();
  assert.equal(s.pages.length, 1, 'new page removed by undo');
  assert.deepEqual(s.pages[0].blocks.map((x) => [x.id, x.y]), [['a1', 50], ['a2', 170], ['a3', 600]]);
  noDup(s);
  C.redo();
  assert.equal(s.pages.length, 2);
  assert.deepEqual(s.pages[1].blocks.map((x) => x.id), spilled);
  noDup(s);
  C.undo(); noDup(s);
});

test('magnet + cross-page into an existing unprepared next page', () => {
  const s = mockSession([
    { id: 'A', prepared: true, blocks: [blk('a1', 50, 50, 400, 100), blk('a2', 50, 600, 400, 100)] },
    { id: 'B', blocks: [blk('b1', 50, 60, 400, 100)] },
  ]);
  s.lockPage = true;
  const C = new Controller(s, bus());
  C.move(s.pages[0], ['a1'], 0, 520);
  noDup(s);
  C.undo();
  noDup(s);
  assert.equal(s.pages.length, 2);
  assert.deepEqual(s.pages[0].blocks.map((x) => x.id).sort(), ['a1', 'a2']);
  assert.equal(s.pages[1].blocks, null);
});

test('no history step when nothing changed', () => {
  const s = mockSession([{ id: 'A', prepared: true, blocks: [blk('a1', 50, 50, 100, 40)] }]);
  const C = new Controller(s, bus());
  C.move(s.pages[0], ['a1'], 0, 0);
  assert.equal(s.history.undoStack.length, 0);
  s.magnet = false;
  C.move(s.pages[0], ['a1'], 0, 0);
  assert.equal(s.history.undoStack.length, 0);
});

test('commitMulti: no history step when nothing changed (also when it only prepared a page)', async () => {
  const { commitMulti } = await import('../src/core/pageOps.js');
  const s = mockSession([{ id: 'A', prepared: true, blocks: [blk('a1', 50, 50, 100, 40)] }, { id: 'B', blocks: [blk('b1', 5, 5, 10, 10)] }]);
  const C = new Controller(s, bus());
  commitMulti(C, 'noop', () => { s.ensurePage(s.pages[1]); return true; });
  assert.equal(s.history.undoStack.length, 0);
});

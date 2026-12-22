import test from 'node:test';
import assert from 'node:assert/strict';
import { StoryQueue } from '../src/app/storyQueue.js';

function makeApp(pages) {
  const rendered = [];
  const emitted = [];
  return {
    rendered,
    emitted,
    session: { pages },
    rasters: { dropPage: () => {} },
    bus: { emit: (ev, p) => emitted.push([ev, p.id]) },
    workspace: { view: (id) => ({ render: () => rendered.push(id) }) },
    scheduleSave: () => {},
  };
}

test('StoryQueue converts queued pages sequentially and tracks progress', async () => {
  const pages = [
    { id: 'p1', srcIndex: 0, _storyConverted: true },
    { id: 'p2', srcIndex: 1, _storyConverted: false },
    { id: 'p3', srcIndex: 2, _storyConverted: false },
  ];
  const order = [];
  const app = makeApp(pages);
  const q = new StoryQueue(app, {
    yieldMs: 0,
    convertPage: async (_s, pg) => {
      order.push(pg.id);
      pg._storyConverted = true;
    },
  });
  q.enqueueAll();
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(order, ['p2', 'p3']);
  assert.deepEqual(app.rendered, ['p2', 'p3']);
  const st = q.getState();
  assert.equal(st.running, false);
  assert.equal(st.convertedCount, 3);
  assert.equal(st.totalConvertible, 3);
});

test('StoryQueue prioritizePage jumps selected page ahead in background queue and cancel stops cleanly', async () => {
  const pages = [
    { id: 'p1', srcIndex: 0, _storyConverted: false },
    { id: 'p2', srcIndex: 1, _storyConverted: false },
    { id: 'p3', srcIndex: 2, _storyConverted: false },
    { id: 'p4', srcIndex: 3, _storyConverted: false },
  ];
  const order = [];
  const app = makeApp(pages);
  let q;
  q = new StoryQueue(app, {
    yieldMs: 5,
    convertPage: async (_s, pg) => {
      order.push(pg.id);
      pg._storyConverted = true;
      if (pg.id === 'p1') q.prioritizePage('p4');
      if (pg.id === 'p4') q.cancel();
    },
  });
  q.enqueuePages(['p1', 'p2', 'p3', 'p4']);
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(order, ['p1', 'p4']);
  assert.equal(q.getState().cancelled, true);
  assert.equal(pages[1]._storyConverted, false);
});

test('StoryQueue convertOnDemand converts only requested page with preparing overlay state', async () => {
  const pages = [
    { id: 'p1', srcIndex: 0, _storyConverted: true, version: 1 },
    { id: 'p2', srcIndex: 1, _storyConverted: false, version: 0 },
    { id: 'p3', srcIndex: 2, _storyConverted: false, version: 0 },
  ];
  const prepLog = [];
  const app = {
    ...makeApp(pages),
    workspace: {
      view: (id) => ({
        setPreparing: (on) => prepLog.push([id, on]),
        purge: () => {},
        render: () => {},
      }),
    },
  };
  const q = new StoryQueue(app, {
    convertPage: async (_s, pg) => { pg._storyConverted = true; pg.version = 1; },
  });
  const ok = await q.convertOnDemand('p2');
  assert.equal(ok, true);
  assert.equal(pages[1]._storyConverted, true);
  assert.equal(pages[2]._storyConverted, false);
  assert.deepEqual(prepLog, [['p2', true], ['p2', false]]);
});

test('StoryQueue leaves a page with nothing to convert drawn (no purge on revisit)', async () => {
  const pages = [{ id: 'm1', srcIndex: 0, _storyConverted: false, version: 0 }];
  let purges = 0, converts = 0;
  const app = { ...makeApp(pages), workspace: { view: () => ({ setPreparing: () => {}, purge: () => { purges++; }, render: () => {} }) } };
  const q = new StoryQueue(app, { convertPage: async () => { converts++; return { converted: false, noop: true }; } });
  assert.equal(await q.convertOnDemand('m1'), false);
  assert.equal(await q.convertOnDemand('m1'), false);
  assert.equal(purges, 0);
  assert.equal(converts, 1);
});

// open page first: the page on screen is converted before the others, and a
// page that was never queued is put in front when the user opens it
test('StoryQueue converts the open page first and prioritizes an unqueued open page', async () => {
  const pages = ['p1', 'p2', 'p3', 'p4'].map((id, i) => ({ id, srcIndex: i, _storyConverted: false, storyPending: true }));
  const order = [];
  const app = makeApp(pages);
  let open = 'p3';
  app.workspace.currentPageId = () => open;
  const q = new StoryQueue(app, { yieldMs: 0, convertPage: async (_s, pg) => { order.push(pg.id); await new Promise((r) => setTimeout(r, 5)); pg._storyConverted = true; } });
  q.enqueuePages(['p1', 'p2', 'p3']);
  open = 'p4';
  assert.equal(q.prioritizePage('p4'), true);
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(order, ['p3', 'p4', 'p1', 'p2']);
});

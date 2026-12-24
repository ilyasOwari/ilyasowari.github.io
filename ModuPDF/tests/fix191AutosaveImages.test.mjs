// fix191: autosave pictures live once in the 'docImages' store; 'state' stays small.
import test from 'node:test';
import assert from 'node:assert/strict';

// ---- lightweight in-memory IndexedDB mock (multi-store, versioned, transactional) ----
function makeIDB(initial) {
  const data = { version: 0, stores: new Map() }; // name -> Map(key -> value)
  if (initial) { data.version = initial.version; for (const [n, m] of Object.entries(initial.stores)) data.stores.set(n, new Map(m)); }
  const stats = { puts: {}, deletes: {}, clears: {}, opens: [] };
  const bump = (o, s) => { o[s] = (o[s] || 0) + 1; };
  const clone = (v) => (v === undefined ? v : structuredClone(v));
  const openDbs = new Set();
  const indexedDB = {
    open(name, version) {
      stats.opens.push(version);
      const req = {};
      setTimeout(() => {
        const upgrade = version > data.version;
        const db = {
          closed: false,
          onversionchange: null,
          get objectStoreNames() { const names = [...data.stores.keys()]; return { contains: (n) => names.includes(n) }; },
          close() { this.closed = true; openDbs.delete(this); },
          createObjectStore(n) { if (!data.stores.has(n)) data.stores.set(n, new Map()); return {}; },
          transaction(storeNames, mode) {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            for (const n of names) if (!data.stores.has(n)) throw new Error('NotFoundError: ' + n);
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null, pending: 0, finished: false, mode };
            const backup = mode === 'readwrite' ? new Map(names.map((n) => [n, new Map(data.stores.get(n))])) : null;
            const settle = () => {
              if (tx.finished || tx.pending > 0) return;
              tx.finished = true;
              setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 0);
            };
            tx.abort = () => {
              if (tx.finished) return;
              tx.finished = true;
              if (backup) for (const [n, m] of backup) data.stores.set(n, m);
              setTimeout(() => { if (tx.onabort) tx.onabort(); }, 0);
            };
            const later = (fn) => { tx.pending++; setTimeout(() => { if (!tx.finished) fn(); tx.pending--; settle(); }, 0); };
            tx.objectStore = (n) => {
              if (!names.includes(n)) throw new Error('store not in tx: ' + n);
              const m = () => data.stores.get(n);
              const wr = () => { if (mode !== 'readwrite') throw new Error('read only'); };
              return {
                put(v, k) { wr(); bump(stats.puts, n); m().set(k, clone(v)); const r = {}; later(() => {}); return r; },
                get(k) { const r = {}; later(() => { r.result = clone(m().get(k)); if (r.onsuccess) r.onsuccess(); }); return r; },
                delete(k) { wr(); bump(stats.deletes, n); m().delete(k); const r = {}; later(() => {}); return r; },
                clear() { wr(); bump(stats.clears, n); m().clear(); const r = {}; later(() => {}); return r; },
                getAllKeys() { const r = {}; later(() => { r.result = [...m().keys()]; if (r.onsuccess) r.onsuccess(); }); return r; },
              };
            };
            setTimeout(settle, 0);
            return tx;
          },
        };
        req.result = db;
        if (upgrade) {
          if (req.onupgradeneeded) req.onupgradeneeded({ oldVersion: data.version });
          data.version = version;
        }
        openDbs.add(db);
        if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    },
  };
  return { indexedDB, data, stats, openDbs };
}

const imgPuts = (h) => h.stats.puts.docImages || 0;
const imgKeys = (h) => [...(h.data.stores.get('docImages') || new Map()).keys()];
const work = (h, k) => h.data.stores.get('work').get(k);

function session(docId, images, blocks) {
  const map = new Map(images);
  return {
    docId, name: docId + '.pdf', srcBytes: new Uint8Array([37, 80, 68, 70]), dirty: true,
    images: { map, entries: (ids) => [...map].filter(([k]) => !ids || ids.has(k)) },
    pages: [{ id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: blocks || images.map(([id], i) => ({ id: 'b' + i, inserted: { type: 'image', imgId: id } })), deleted: [], erase: [] }],
  };
}
const A = 'data:image/png;base64,AAAA', B = 'data:image/png;base64,BBBB', C = 'data:image/png;base64,CCCC';

async function withIDB(h, fn) {
  const prev = globalThis.indexedDB;
  globalThis.indexedDB = h.indexedDB;
  try { return await fn(); } finally { globalThis.indexedDB = prev; }
}
// fresh module instance (fresh in-memory tracker) = simulated page reload
let nonce = 0;
const freshAutosave = async () => (await import('../src/core/autosave.js?n=' + (++nonce))).autosave;

test('fix191: save writes pictures to docImages and a lightweight state record', async () => {
  const h = makeIDB();
  await withIDB(h, async () => {
    const autosave = await freshAutosave();
    await autosave.saveDoc(session('dA', [['imA', A], ['imB', B]]), { zoom: 1 });
    assert.equal(h.data.version, 2, 'DB_VERSION bumped 1 -> 2');
    assert.ok(h.data.stores.has('work') && h.data.stores.has('docImages'), 'both stores exist');
    const st = work(h, 'state');
    assert.equal(st.imagesExternal, true);
    assert.deepEqual(st.images, []);
    assert.deepEqual(st.imageKeys, ['imA', 'imB']);
    assert.ok(!JSON.stringify(st).includes('base64'), 'no picture payload in the state record');
    assert.deepEqual(imgKeys(h).sort(), ['dA\u0000imA', 'dA\u0000imB']);
    assert.equal(imgPuts(h), 2);
  });
});

test('fix191: later saves with unchanged pictures do 0 picture-store writes; add/remove only the delta', async () => {
  const h = makeIDB();
  await withIDB(h, async () => {
    const autosave = await freshAutosave();
    const s = session('dA', [['imA', A], ['imB', B]]);
    await autosave.saveDoc(s, {});
    const base = imgPuts(h);
    for (let i = 0; i < 5; i++) { s.pages[0].blocks[0].x = i; await autosave.save(s, { zoom: 1 + i, pageIndex: 0 }); }
    assert.equal(imgPuts(h), base, 'scroll/zoom/edit saves never rewrite pictures');
    assert.equal(work(h, 'state').settings.zoom, 5);

    s.images.map.set('imC', C);
    s.pages[0].blocks.push({ id: 'bC', inserted: { type: 'image', imgId: 'imC' } });
    await autosave.save(s, {});
    assert.equal(imgPuts(h), base + 1, 'only the 1 new picture is written');

    s.pages[0].blocks = s.pages[0].blocks.filter((b) => b.inserted.imgId !== 'imB');
    s.images.map.delete('imB');
    await autosave.save(s, {});
    assert.equal(imgPuts(h), base + 1, 'removal writes no picture');
    assert.deepEqual(imgKeys(h).sort(), ['dA\u0000imA', 'dA\u0000imC']);
    const loaded = await autosave.load();
    assert.deepEqual(loaded.images, [['imA', A], ['imC', C]]);
  });
});

test('fix191: load reconstructs the exact pictures; reload seeds tracker (0 rewrites)', async () => {
  const h = makeIDB();
  await withIDB(h, async () => {
    let autosave = await freshAutosave();
    const s = session('dA', [['imA', A], ['imB', B]]);
    await autosave.saveDoc(s, {});
    autosave = await freshAutosave(); // page reload
    const loaded = await autosave.load();
    assert.deepEqual(loaded.images, [['imA', A], ['imB', B]]);
    assert.equal(loaded.docId, 'dA');
    const base = imgPuts(h);
    const s2 = session('dA', loaded.images);
    await autosave.save(s2, { zoom: 2 });
    assert.equal(imgPuts(h), base, 'after load the unchanged pictures are not rewritten');
  });
});

test('fix191: legacy inline record loads intact and the next save migrates pictures out', async () => {
  const legacyState = {
    docId: 'dL', dirty: true, settings: {}, time: 1,
    pages: [{ id: 'p1', srcIndex: 0, w: 1, h: 1, blocks: [{ inserted: { imgId: 'imA' } }, { inserted: { imgId: 'imB' } }] }],
    images: [['imA', A], ['imB', B]],
  };
  const h = makeIDB({ version: 1, stores: { work: [['doc', { docId: 'dL', name: 'l.pdf', bytes: new Uint8Array([1, 2]) }], ['state', legacyState]] } });
  await withIDB(h, async () => {
    const autosave = await freshAutosave();
    const loaded = await autosave.load();
    assert.deepEqual(loaded.images, [['imA', A], ['imB', B]], 'legacy inline pictures returned as before');
    assert.equal(h.data.version, 2);
    assert.ok(h.data.stores.has('work'), 'existing store kept');
    const s = session('dL', loaded.images);
    await autosave.save(s, {});
    const st = work(h, 'state');
    assert.equal(st.imagesExternal, true);
    assert.deepEqual(st.images, []);
    assert.deepEqual(imgKeys(h).sort(), ['dL\u0000imA', 'dL\u0000imB']);
    assert.deepEqual((await autosave.load()).images, [['imA', A], ['imB', B]]);
  });
});

test('fix191: v5.1 legacy "last" record still loads', async () => {
  const h = makeIDB({ version: 1, stores: { work: [['last', { name: 'o.pdf', bytes: new Uint8Array([1]), pages: [{ id: 'p' }], images: [['imA', A]] }]] } });
  await withIDB(h, async () => {
    const loaded = await (await freshAutosave()).load();
    assert.equal(loaded.name, 'o.pdf');
    assert.deepEqual(loaded.images, [['imA', A]]);
  });
});

test('fix191: opening another document drops old pictures; clear() empties both stores', async () => {
  const h = makeIDB();
  await withIDB(h, async () => {
    const autosave = await freshAutosave();
    await autosave.saveDoc(session('dA', [['imA', A], ['imB', B]]), {});
    await autosave.saveDoc(session('dB', [['imC', C]]), {});
    assert.deepEqual(imgKeys(h), ['dB\u0000imC'], 'previous document pictures removed');
    assert.deepEqual((await autosave.load()).images, [['imC', C]]);
    await autosave.clear();
    assert.equal(work(h, 'state'), undefined);
    assert.equal(work(h, 'doc'), undefined);
    assert.deepEqual(imgKeys(h), []);
    assert.equal(await autosave.load(), null);
  });
});

test('fix191: a database without the picture store falls back to inline pictures (no crash)', async () => {
  const h = makeIDB();
  await withIDB(h, async () => {
    const autosave = await freshAutosave();
    const s = session('dA', [['imA', A]]);
    await autosave.saveDoc(s, {});
    h.data.stores.delete('docImages'); // older browser / broken upgrade: picture store missing
    s.images.map.set('imB', B);
    s.pages[0].blocks.push({ id: 'bB', inserted: { type: 'image', imgId: 'imB' } });
    await autosave.save(s, {});
    assert.equal(work(h, 'state').imagesExternal, undefined);
    assert.deepEqual(work(h, 'state').images, [['imA', A], ['imB', B]], 'stored inline');
    assert.deepEqual((await autosave.load()).images, [['imA', A], ['imB', B]]);
    await autosave.clear();
  });
});

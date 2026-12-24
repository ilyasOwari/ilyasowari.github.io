// Last-document memory in the browser's IndexedDB (no size limit like
// localStorage): the opened PDF's bytes are written ONCE when it is opened
// ('doc'), the editing state (page models, pictures, settings, view) after
// every change ('state'). Opening another PDF replaces both. Survives browser
// restarts (Chrome, Edge, Firefox, Brave); private windows forget it on close.
// fix191: pictures are kept once in the 'docImages' store (see autosaveImages.js);
// 'state' only lists their ids, so scroll / zoom / edit saves stay small.
import { collectImageIds } from './imageStore.js';
import {
  IMG_STORE, docKeyOf, hasImageStore, forgetPersisted, seedPersisted, markPersisted,
  planImageWrites, externalState, applyImagePlan, clearAllImages, readImages,
} from './autosaveImages.js';

const DB = 'pdfflow', STORE = 'work', LEGACY = 'last', DB_VERSION = 2;
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(IMG_STORE)) db.createObjectStore(IMG_STORE);
    };
    r.onsuccess = () => {
      const db = r.result;
      // another tab upgrading the database must never hang: release our connection
      db.onversionchange = () => { try { db.close(); } catch { /* ignore */ } };
      res(db);
    };
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('blocked'));
  });
}
// one transaction over 'work' (+ 'docImages' when present). fn(workStore, imageStore|null, tx)
async function tx(mode, fn, stores = [STORE]) {
  const db = await open();
  const useImg = stores.includes(IMG_STORE) && hasImageStore(db);
  return new Promise((res, rej) => {
    let t;
    try { t = db.transaction(useImg ? [STORE, IMG_STORE] : [STORE], mode); } catch (e) { db.close(); rej(e); return; }
    const st = t.objectStore(STORE);
    let out;
    try { out = fn(st, useImg ? t.objectStore(IMG_STORE) : null, t); } catch (e) { try { t.abort(); } catch { /* */ } db.close(); rej(e); return; }
    t.oncomplete = () => { db.close(); res(out && out.result !== undefined ? out.result : undefined); };
    t.onerror = () => { db.close(); rej(t.error); };
    t.onabort = () => { db.close(); rej(t.error || new Error('abort')); };
  });
}
const enabledLS = () => { try { return localStorage.getItem('pdfflow.autosave') !== '0'; } catch { return true; } };
let persistAsked = false;
function askPersistent() {
  // keeps the browser from evicting the saved document under storage pressure
  // (silent in Chromium browsers; Firefox would show a prompt, so not there)
  if (persistAsked) return; persistAsked = true;
  try {
    if (/firefox/i.test(navigator.userAgent)) return;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then((p) => { if (!p) navigator.storage.persist().catch(() => {}); }).catch(() => {});
  } catch { /* ignore */ }
}

function stateOf(session, view = {}) {
  const pages = session.pages.map((p) => ({
    id: p.id, srcIndex: p.srcIndex, w: p.w, h: p.h, blocks: p.blocks, deleted: p.deleted, erase: p.erase, whiteBg: p.whiteBg,
    ...(p.hideWatermark ? { hideWatermark: true } : {}),
    keepOriginal: p.keepOriginal || [], initial: p.initial || null, natural: p.natural || null,
    ...(p._storyConverted ? { _storyConverted: true } : {}),
    ...(p._storyNoop ? { _storyNoop: true } : {}),
    ...(p._pageMode ? { _pageMode: p._pageMode } : {}),
    ...(p._modeEpoch ? { _modeEpoch: p._modeEpoch } : {}),
    ...(p._spillPage ? { _spillPage: true } : {}),
    ...(p._targetTier ? { _targetTier: p._targetTier } : {}),
    ...(p._pendingAutoPad ? { _pendingAutoPad: p._pendingAutoPad } : {}),
  }));
  const images = session.images ? session.images.entries(collectImageIds(pages)) : [];
  const settings = {
    pageNums: session.pageNums || null, oldPageNumsAsked: !!session.oldPageNumsAsked,
    freeFlow: session.freeFlow !== false,
    magnet: session.magnet === true,
    insertFlow: !!session.insertFlow,
    zoom: view.zoom || null, pageIndex: view.pageIndex ?? null,
  };
  return { docId: session.docId, pages, images, settings, dirty: !!session.dirty, time: Date.now() };
}

// saves run one after another so the picture tracker always matches what is stored
let queue = Promise.resolve();
function enqueue(fn) { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; }

// write pictures (delta only) + state in ONE transaction; pictures first, state last.
// If the picture store is unavailable, fall back to the old inline format.
async function writeState(state, doc, replaceAll) {
  const docKey = docKeyOf(state.docId);
  if (replaceAll) forgetPersisted();
  try {
    let plan = null;
    const done = await tx('readwrite', (st, img) => {
      if (doc) { st.delete(LEGACY); st.put(doc, 'doc'); }
      if (!img) { st.put(state, 'state'); return; } // no picture store: legacy inline format
      plan = planImageWrites(docKey, state.images);
      applyImagePlan(img, docKey, plan, { replaceAll });
      st.put(externalState(state), 'state');
    }, [STORE, IMG_STORE]);
    void done;
    if (plan) markPersisted(docKey, plan.next); else forgetPersisted(docKey);
  } catch (e) {
    forgetPersisted(docKey);
    // fallback: keep the pictures inline exactly as before fix191
    await tx('readwrite', (st) => { if (doc) { st.delete(LEGACY); st.put(doc, 'doc'); } st.put(state, 'state'); });
  }
}

export const autosave = {
  enabled() { return enabledLS(); },
  setEnabled(v) { try { localStorage.setItem('pdfflow.autosave', v ? '1' : '0'); } catch { /* */ } if (!v) this.clear(); },
  // a newly opened document: forget the previous one, remember this one
  async saveDoc(session, view) {
    askPersistent();
    const doc = { docId: session.docId, name: session.name, bytes: session.srcBytes, wasEncrypted: !!session.wasEncrypted, time: Date.now() };
    const state = stateOf(session, view);
    return enqueue(() => writeState(state, doc, true));
  },
  async save(session, view) {
    if (!session.docId) return;
    const state = stateOf(session, view);
    return enqueue(() => writeState(state, null, false));
  },
  // { name, bytes, docId, pages|null, images, settings } or null
  async load() {
    try {
      await queue;
      const [doc, state, legacy] = await tx('readonly', (st) => {
        const out = { result: [] };
        const a = st.get('doc'), b = st.get('state'), c = st.get(LEGACY);
        a.onsuccess = () => { out.result[0] = a.result; }; b.onsuccess = () => { out.result[1] = b.result; }; c.onsuccess = () => { out.result[2] = c.result; };
        return out;
      });
      if (doc && doc.bytes && doc.bytes.length) {
        const ok = state && state.docId === doc.docId && Array.isArray(state.pages) && state.pages.length;
        let images = ok ? state.images || [] : [];
        if (ok && state.imagesExternal) {
          const docKey = docKeyOf(state.docId);
          images = [];
          try {
            images = (await tx('readonly', (st, img) => {
              const out = { result: null };
              out.result = img ? readImages(img, docKey, state.imageKeys) : Promise.resolve([]);
              return out;
            }, [STORE, IMG_STORE])) || [];
            seedPersisted(docKey, images); // next saves only write changed pictures
          } catch { images = []; forgetPersisted(docKey); }
        }
        // legacy inline record (no imagesExternal): tracker NOT seeded -> next save migrates the pictures
        return { name: doc.name, bytes: doc.bytes, docId: doc.docId, pages: ok ? state.pages : null, images, settings: ok ? state.settings || {} : {}, dirty: ok ? !!state.dirty : false };
      }
      // v5.1 and older: one record with bytes + pages (pictures inline)
      if (legacy && legacy.bytes && legacy.bytes.length && Array.isArray(legacy.pages)) {
        return { name: legacy.name, bytes: legacy.bytes, docId: null, pages: legacy.pages, images: legacy.images || [], settings: {}, dirty: true };
      }
      return null;
    } catch { return null; }
  },
  async clear() {
    return enqueue(async () => {
      forgetPersisted();
      try {
        await tx('readwrite', (st, img) => { st.delete('doc'); st.delete('state'); st.delete(LEGACY); if (img) clearAllImages(img); }, [STORE, IMG_STORE]);
      } catch { /* ignore */ }
    });
  },
};

// fix191: IndexedDB picture store for autosave. The heavy picture payloads
// (session.images entries: [imgId, dataUrl]) live ONCE in the 'docImages'
// object store of the 'pdfflow' database, keyed by docKey + NUL + imgId. The
// small 'state' record only keeps imagesExternal: true + imageKeys. An
// in-memory tracker per docKey remembers which pictures (by value) are already
// written, so scroll / zoom / text edits rewrite only the ~50 KB state record.

export const IMG_STORE = 'docImages';
const SEP = '\u0000';
const persisted = new Map(); // docKey -> Map(imgId -> dataUrl last written / loaded)

export const docKeyOf = (docId) => (docId ? String(docId) : 'doc');
export const hasImageStore = (db) => { try { return !!db.objectStoreNames && db.objectStoreNames.contains(IMG_STORE); } catch { return false; } };

export function forgetPersisted(docKey) { if (docKey === undefined) persisted.clear(); else persisted.delete(docKey); }

// loaded from the external store: remember it so the next saves skip rewriting
export function seedPersisted(docKey, entries) {
  const m = new Map();
  for (const e of entries || []) if (Array.isArray(e) && e[0]) m.set(e[0], e[1]);
  persisted.set(docKey, m);
}
export function markPersisted(docKey, next) { persisted.set(docKey, next); }

// what must be written / deleted in the picture store for this save
export function planImageWrites(docKey, entries) {
  const known = persisted.get(docKey);
  const next = new Map();
  const writes = [];
  for (const e of entries || []) {
    if (!Array.isArray(e) || !e[0]) continue;
    next.set(e[0], e[1]);
    if (!known || !known.has(e[0]) || known.get(e[0]) !== e[1]) writes.push([e[0], e[1]]);
  }
  const removed = [];
  if (known) for (const id of known.keys()) if (!next.has(id)) removed.push(id);
  return { writes, removed, next, known: !!known };
}

// state record without the picture payloads
export function externalState(state) {
  const imageKeys = (state.images || []).filter((e) => Array.isArray(e) && e[0]).map((e) => e[0]);
  return { ...state, images: [], imagesExternal: true, imageKeys };
}

const imgKey = (docKey, id) => docKey + SEP + id;
const clone = (v) => { try { return typeof structuredClone === 'function' ? structuredClone(v) : v; } catch { return v; } };

// scan keys and delete those matching pred (async request, queued in the same transaction)
function scanDelete(imgStore, pred) {
  if (!imgStore || typeof imgStore.getAllKeys !== 'function') return;
  const r = imgStore.getAllKeys();
  r.onsuccess = () => { for (const k of r.result || []) if (typeof k === 'string' && pred(k)) imgStore.delete(k); };
}

// queue picture writes/deletes inside an open readwrite transaction.
// opts.replaceAll: a newly opened document replaces the previous one -> the store is emptied first
// otherwise, when the tracker is unknown (fresh page load of a legacy record etc.),
// this doc's pictures that are not in the current set are dropped.
export function applyImagePlan(imgStore, docKey, plan, opts = {}) {
  if (opts.replaceAll) imgStore.clear();
  else if (!plan.known) {
    const keep = new Set(plan.next.keys());
    const pre = docKey + SEP;
    scanDelete(imgStore, (k) => k.startsWith(pre) && !keep.has(k.slice(pre.length)));
  }
  for (const [id, data] of plan.writes) imgStore.put(clone(data), imgKey(docKey, id));
  if (!opts.replaceAll) for (const id of plan.removed) imgStore.delete(imgKey(docKey, id));
}

export function clearDocImages(imgStore, docKey) { const pre = docKey + SEP; scanDelete(imgStore, (k) => k.startsWith(pre)); }
export function clearAllImages(imgStore) { imgStore.clear(); }

// read pictures back in imageKeys order -> [[imgId, dataUrl], ...]
export function readImages(imgStore, docKey, keys) {
  return new Promise((res) => {
    const out = [];
    const list = Array.isArray(keys) ? keys : [];
    if (!list.length) { res(out); return; }
    let left = list.length;
    const got = new Array(list.length);
    list.forEach((id, i) => {
      let r;
      try { r = imgStore.get(imgKey(docKey, id)); } catch { r = null; }
      const done = () => { if (--left === 0) { for (const g of got) if (g) out.push(g); res(out); } };
      if (!r) { done(); return; }
      r.onsuccess = () => { if (r.result !== undefined) got[i] = [id, r.result]; done(); };
      r.onerror = () => { done(); };
    });
  });
}

// In-memory DEPO (block/question staging pool) store.
// Preserved when appending PDFs via SAYFALAR; cleared only on full "Aç" (new document open).

let seq = 0;

export class DepotStore {
  constructor() {
    this.items = [];
    this.listeners = new Set();
  }

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    for (const fn of this.listeners) {
      try { fn(this.items); } catch (e) { console.warn('depot listener', e); }
    }
  }

  addItem({ label, thumbUrl = null, w, h, srcIndex = null, sourcePageId = null, sourceBlockIds = null, sourceRect = null, sourcePoly = null, blocks = [], images = [] }) {
    const id = `dp_${Date.now().toString(36)}_${++seq}`;
    const item = {
      id,
      label: (label || '').trim() || `Blok #${this.items.length + 1}`,
      thumbUrl,
      w: Math.max(8, Number(w) || 80),
      h: Math.max(8, Number(h) || 40),
      srcIndex: srcIndex ?? null,
      sourcePageId: sourcePageId ?? null,
      sourceBlockIds: Array.isArray(sourceBlockIds) ? sourceBlockIds.slice() : [],
      sourceRect: sourceRect ? { x: sourceRect.x, y: sourceRect.y, w: sourceRect.w, h: sourceRect.h } : null,
      sourcePoly: Array.isArray(sourcePoly) && sourcePoly.length >= 3 ? sourcePoly.map((p) => ({ x: p.x, y: p.y })) : null,
      blocks: Array.isArray(blocks) ? blocks : [],
      images: Array.isArray(images) ? images : [],
      selected: true,
      createdAt: Date.now(),
    };
    this.items.push(item);
    this._emit();
    return item;
  }

  get(id) {
    return this.items.find((it) => it.id === id) || null;
  }

  removeItem(id) {
    const before = this.items.length;
    this.items = this.items.filter((it) => it.id !== id);
    if (this.items.length !== before) this._emit();
    return this.items.length !== before;
  }

  toggleSelect(id, forced = null) {
    const it = this.get(id);
    if (!it) return false;
    it.selected = forced === null ? !it.selected : !!forced;
    this._emit();
    return it.selected;
  }

  selectAll(on = true) {
    let changed = false;
    for (const it of this.items) {
      if (it.selected !== !!on) { it.selected = !!on; changed = true; }
    }
    if (changed) this._emit();
  }

  moveItem(fromIdx, toIdx) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= this.items.length || toIdx >= this.items.length) return false;
    const [it] = this.items.splice(fromIdx, 1);
    this.items.splice(toIdx, 0, it);
    this._emit();
    return true;
  }

  clear() {
    if (!this.items.length) return false;
    this.items = [];
    this._emit();
    return true;
  }

  snapshot() {
    return this.items.slice();
  }

  restore(snap) {
    this.items = Array.isArray(snap) ? snap.slice() : [];
    this._emit();
  }

  allItems() {
    return this.items.slice();
  }

  selectedItems() {
    return this.items.filter((it) => it.selected);
  }

  count() {
    return this.items.length;
  }

  selectedCount() {
    let n = 0;
    for (const it of this.items) if (it.selected) n++;
    return n;
  }
}

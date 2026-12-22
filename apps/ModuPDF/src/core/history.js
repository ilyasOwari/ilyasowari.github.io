// Patch-based undo/redo: every entry stores the plain-data state of ONE page
// before and after the change (block lists are small JSON, no images).
const LIMIT = 200;

export class History {
  constructor() { this.undoStack = []; this.redoStack = []; }
  push(entry) {
    this.undoStack.push(entry);
    if (this.undoStack.length > LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  peekUndo() { return this.undoStack.length ? this.undoStack[this.undoStack.length - 1] : null; }
  peekRedo() { return this.redoStack.length ? this.redoStack[this.redoStack.length - 1] : null; }
  undo(allowFn = null) {
    const top = this.peekUndo();
    if (!top || (allowFn && !allowFn(top))) return null;
    const e = this.undoStack.pop();
    if (e) this.redoStack.push(e);
    return e;
  }
  redo(allowFn = null) {
    const top = this.peekRedo();
    if (!top || (allowFn && !allowFn(top))) return null;
    const e = this.redoStack.pop();
    if (e) this.undoStack.push(e);
    return e;
  }
  clear() { this.undoStack = []; this.redoStack = []; }
}

export function snapshotPage(p) {
  return structuredClone({
    blocks: p.blocks, deleted: p.deleted, erase: p.erase, whiteBg: p.whiteBg, hideWatermark: !!p.hideWatermark,
    keepOriginal: p.keepOriginal || [], w: p.w, h: p.h, srcIndex: p.srcIndex,
    _storyConverted: !!p._storyConverted, _pageMode: p._pageMode || null,
    _spillPage: !!p._spillPage,
  });
}
export function restorePage(p, snap) {
  const s = structuredClone(snap);
  p.blocks = s.blocks; p.deleted = s.deleted; p.erase = s.erase; p.whiteBg = s.whiteBg; p.hideWatermark = !!s.hideWatermark;
  p.keepOriginal = s.keepOriginal || [];
  if (s.w != null) p.w = s.w;
  if (s.h != null) p.h = s.h;
  if ('srcIndex' in s) p.srcIndex = s.srcIndex;
  p._storyConverted = !!s._storyConverted;
  p._pageMode = s._pageMode || null;
  p._spillPage = !!s._spillPage;
  p.version = (p.version || 0) + 1;
}

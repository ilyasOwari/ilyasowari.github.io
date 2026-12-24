// fix129: add / remove bend waypoints on a selected curved arrow (Kavisli Ok).
// - Double-click on the curve stroke, or the "+ Büküm" button, inserts a bend.
// - Double-click or right-click on a bend handle removes it (minimum 1 bend).
import { findBlock } from '../../model/blockOps.js';
import { fitLineShapeBlock, shapePointsInPage } from '../../engines/shapes/shapeGeom.js';
import { insertBendAt, removeBendAt, nearestOnCurvedArrow, isMultiBendArrow } from '../../engines/shapes/shapeCurve.js';

const isCurved = (b) => !!(b && b.inserted && b.inserted.type === 'shape' && b.inserted.shape === 'curvedArrow');

// Apply a new bend configuration (local coords) and refit the block box, committed for undo.
function commitBends(app, page, id, localBends) {
  return app.controller.commit(page, 'shape', (p) => {
    const b = findBlock(p, id);
    if (!isCurved(b)) return false;
    const s = b.s || 1;
    const pts = shapePointsInPage(b);
    const toPage = (q) => ({ x: b.x + q.x * s, y: b.y + q.y * s });
    if (localBends && localBends.length >= 2) {
      // fit works in page space; scale local bends to page (s) first
      const bp = localBends.map((q) => ({ x: b.x + q.x * s, y: b.y + q.y * s }));
      fitLineShapeBlock(b, pts.p1, pts.p2, pts.cp, bp);
    } else {
      const cpPage = localBends && localBends.cp ? toPage(localBends.cp) : pts.cp;
      delete b.inserted.bends;
      fitLineShapeBlock(b, pts.p1, pts.p2, cpPage, null);
    }
    return true;
  });
}

// Insert a bend. pagePt: page coordinates of the click, or null for the "+ Büküm" button.
export function addCurvedArrowBend(app, page, id, pagePt = null) {
  const b = findBlock(page, id);
  if (!isCurved(b)) return false;
  const s = b.s || 1;
  let local = null;
  if (pagePt) {
    local = { x: (pagePt.x - b.x) / s, y: (pagePt.y - b.y) / s };
    const near = nearestOnCurvedArrow(b.inserted, b.bw, b.bh, local);
    if (!near || near.d * s > 14) return false;
  }
  const bends = insertBendAt(b.inserted, b.bw, b.bh, local);
  commitBends(app, page, id, bends);
  return true;
}

export function removeCurvedArrowBend(app, page, id, index) {
  const b = findBlock(page, id);
  if (!isCurved(b) || !isMultiBendArrow(b.inserted)) return false;
  const res = removeBendAt(b.inserted, b.bw, b.bh, Number(index));
  if (!res) return false;
  if (res.bends) commitBends(app, page, id, res.bends);
  else commitBends(app, page, id, { cp: res.cp });
  return true;
}

// Hook dblclick / contextmenu on a page element. Returns true when the event was handled.
export function handleCurvedArrowBendEvent(e, view, app, kind) {
  const page = view.page;
  const handle = e.target.closest && e.target.closest('.shape-pt-handle');
  const sel = app.session.selection;
  if (handle) {
    if (handle.dataset.bendIndex == null) return false;
    const blockEl = handle.closest('[data-block-id]');
    const id = blockEl && blockEl.dataset.blockId;
    if (!id) return false;
    if (removeCurvedArrowBend(app, page, id, handle.dataset.bendIndex)) {
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
    return false;
  }
  if (kind !== 'dblclick') return false;
  if (!sel || sel.pageId !== page.id || sel.ids.size !== 1) return false;
  const id = [...sel.ids][0];
  const b = findBlock(page, id);
  if (!isCurved(b)) return false;
  const r = view.el.getBoundingClientRect();
  const pt = { x: (e.clientX - r.left) / view.z, y: (e.clientY - r.top) / view.z };
  if (addCurvedArrowBend(app, page, id, pt)) {
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  return false;
}

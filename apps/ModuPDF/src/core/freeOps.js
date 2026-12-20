// "Bağımsız hale getir": any block (or one picture of it) leaves the block layout and becomes a free
// object on the top layer (can lie over anything). "Düzene geri al" puts it
// back into the layout at the nearest free spot.
import * as ops from '../model/blockOps.js';
import { bestSpot } from './pageOps.js';
import { isFreeFlowOn, isBlockFree } from './freeFlow.js';

// inside a commit; returns the id of the free block or null
export function makeFree(session, page, id, pt) {
  void pt;
  const b = ops.findBlock(page, id);
  if (!b) return null;
  if (isFreeFlowOn(session)) {
    if (!b.inLayout) return b.id;
    delete b.inLayout;
    return b.id;
  }
  if (b.free) return b.id;
  b.free = true;
  b._userFree = true;
  b.home = { x: b.x, y: b.y, s: b.s || 1 };
  return b.id;
}

// back into the layout: same place if it is free there, else the nearest free spot
export function unfree(page, id, session = null) {
  const b = ops.findBlock(page, id);
  if (!b) return false;
  if (isFreeFlowOn(session)) {
    if (b.inLayout) return false;
    b.inLayout = true;
    const hadFree = !!b.free;
    delete b.free;
    delete b._userFree;
    const home = b.home; delete b.home;
    const lp = { ...page, blocks: page.blocks.filter((o) => o.id === b.id || !isBlockFree(session, o)) };
    if (!ops.collides(lp, b, b)) return true;
    if (hadFree && home) { const at = { x: home.x, y: home.y, s: home.s }; if (!ops.collides(lp, { ...b, s: home.s }, at)) { b.x = home.x; b.y = home.y; b.s = home.s; return true; } }
    const f = ops.nearestFree(lp, [b], 0, 0, new Set([b.id]), 400);
    if (f) { b.x += f.dx; b.y += f.dy; return true; }
    const sp = bestSpot(lp, b, home ? { x: home.x, y: home.y } : { x: b.x, y: b.y }, 0.8) || bestSpot(lp, b, { x: b.x, y: b.y }, 0.3);
    if (!sp) return false;
    b.x = sp.x; b.y = sp.y; b.s = sp.s;
    return true;
  }
  if (!b.free) return false;
  delete b.free;
  delete b._userFree;
  const home = b.home; delete b.home;
  if (!ops.collides(page, b, b)) return true;
  // where it came from, if that place is still empty
  if (home) { const at = { x: home.x, y: home.y, s: home.s }; if (!ops.collides(page, { ...b, s: home.s }, at)) { b.x = home.x; b.y = home.y; b.s = home.s; return true; } }
  const f = ops.nearestFree(page, [b], 0, 0, new Set([b.id]), 400);
  if (f) { b.x += f.dx; b.y += f.dy; return true; }
  const sp = bestSpot(page, b, home ? { x: home.x, y: home.y } : { x: b.x, y: b.y }, 0.8) || bestSpot(page, b, { x: b.x, y: b.y }, 0.3);
  if (!sp) return false;
  b.x = sp.x; b.y = sp.y; b.s = sp.s;
  return true;
}

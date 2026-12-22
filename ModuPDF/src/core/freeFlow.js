// Global "Serbest Akış" (Free Flow) helpers.
// When session.freeFlow is true (default), all blocks move freely unless explicitly
// opted into the layout (b.inLayout === true).
// When session.freeFlow is false, all blocks follow the layout unless explicitly
// set free (b.free === true).
import { blockRect } from '../model/blockOps.js';

export function isFreeFlowOn(session) {
  return !!(session && session.freeFlow === true);
}

export function isBlockFree(session, b) {
  if (!b) return false;
  if (isFreeFlowOn(session)) return !b.inLayout;
  return !!b.free;
}

export function planFreeMove(page, bs, dx, dy) {
  if (!bs || !bs.length) return null;
  const rs = bs.map(blockRect);
  const minX = -Math.min(...rs.map((r) => r.x));
  const maxX = page.w - Math.max(...rs.map((r) => r.x + r.w));
  const minY = -Math.min(...rs.map((r) => r.y));
  const maxY = page.h - Math.max(...rs.map((r) => r.y + r.h));
  const tx = Math.max(minX, Math.min(maxX, dx));
  const ty = Math.max(minY, Math.min(maxY, dy));
  return { dx: tx, dy: ty, clamped: Math.hypot(tx - dx, ty - dy) > 0.5 };
}

export function clearInLayoutFlags(session) {
  if (!session || !Array.isArray(session.pages)) return;
  for (const p of session.pages) {
    if (!p || !Array.isArray(p.blocks)) continue;
    for (const b of p.blocks) {
      if (b && b.inLayout) delete b.inLayout;
    }
  }
}

export function setFreeFlow(session, on) {
  if (!session) return false;
  session.freeFlow = !!on;
  if (session.freeFlow) session.magnet = false;
  else clearInLayoutFlags(session);
  return session.freeFlow;
}

export function setMagnet(session, on) {
  if (!session) return false;
  session.magnet = !!on;
  if (session.magnet) {
    session.freeFlow = false;
    clearInLayoutFlags(session);
  }
  return session.magnet;
}

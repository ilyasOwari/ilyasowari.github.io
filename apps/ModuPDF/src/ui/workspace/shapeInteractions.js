// Direct interactive handles for vector shapes:
// - Endpoint (p1, p2) & Curved Arrow bend control point (cp) dragging
// - Free non-proportional corner resizing for closed shapes (rect, roundRect, ellipse, triangle)
import { findBlock } from '../../model/blockOps.js';
import {
  isClosedShape,
  cpFromMidpoint,
  fitLineShapeBlock,
  shapePointsInPage,
} from '../../engines/shapes/shapeGeom.js';
import { isMultiBendArrow } from '../../engines/shapes/shapeCurve.js';
import { paintInsertedShape } from './shapeSvg.js';

function trackPointer(downEv, { onMove, onEnd }) {
  const pid = downEv.pointerId;
  const move = (ev) => { if (ev.pointerId === pid) onMove(ev); };
  let done = false;
  const end = (ev, cancelled) => {
    if (done || (ev && ev.pointerId !== pid)) return;
    done = true;
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', cancel, true);
    onEnd(ev, cancelled);
  };
  const up = (ev) => end(ev, false);
  const cancel = (ev) => end(ev, true);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', cancel, true);
}

// Drag p1, p2, or cp (curve midpoint bend handle) of a line / arrow / curvedArrow
export function startShapePointDrag(e, view, app, id, handleKind, bendIndex = null) {
  const page = view.page;
  const b = findBlock(page, id);
  const rec = view.blockEls.get(id);
  if (!b || !rec || !b.inserted || b.inserted.type !== 'shape') return false;
  e.preventDefault();
  e.stopPropagation();
  app.hideFloating();

  const orig = {
    x: b.x, y: b.y, bw: b.bw, bh: b.bh, s: b.s || 1,
    p1: b.inserted.p1 ? { ...b.inserted.p1 } : null,
    p2: b.inserted.p2 ? { ...b.inserted.p2 } : null,
    cp: b.inserted.cp ? { ...b.inserted.cp } : null,
    bends: Array.isArray(b.inserted.bends) ? b.inserted.bends.map((q) => ({ ...q })) : null,
  };
  const pts = shapePointsInPage(b);
  let p1 = { ...pts.p1 }, p2 = { ...pts.p2 }, cp = pts.cp ? { ...pts.cp } : null;
  const multi = isMultiBendArrow(b.inserted);
  let bends = multi ? pts.bends.map((q) => ({ ...q })) : null;
  const bi = bendIndex == null ? null : Number(bendIndex);
  let moved = false;

  const clampPt = (ev) => {
    const r = view.el.getBoundingClientRect();
    return {
      x: Math.max(4, Math.min(page.w - 4, (ev.clientX - r.left) / view.z)),
      y: Math.max(4, Math.min(page.h - 4, (ev.clientY - r.top) / view.z)),
    };
  };

  trackPointer(e, {
    onMove(ev) {
      moved = true;
      const pt = clampPt(ev);
      if (handleKind === 'p1') p1 = pt;
      else if (handleKind === 'p2') p2 = pt;
      else if (handleKind === 'cp' && multi && bi != null && bends[bi]) bends[bi] = pt;
      else if (handleKind === 'cp') cp = cpFromMidpoint(p1, pt, p2);
      fitLineShapeBlock(b, p1, p2, cp, bends);
      view.position(b, rec.el);
      paintInsertedShape(b, rec.el, view.z);
    },
    onEnd(_ev, cancelled) {
      // Restore original before committing so undo snapshot captures pre-drag state cleanly
      const finalState = {
        x: b.x, y: b.y, bw: b.bw, bh: b.bh, s: b.s,
        p1: b.inserted.p1 ? { ...b.inserted.p1 } : null,
        p2: b.inserted.p2 ? { ...b.inserted.p2 } : null,
        cp: b.inserted.cp ? { ...b.inserted.cp } : null,
        bends: Array.isArray(b.inserted.bends) ? b.inserted.bends.map((q) => ({ ...q })) : null,
      };
      b.x = orig.x; b.y = orig.y; b.bw = orig.bw; b.bh = orig.bh; b.s = orig.s;
      if (orig.p1) b.inserted.p1 = orig.p1;
      if (orig.p2) b.inserted.p2 = orig.p2;
      if (orig.cp) b.inserted.cp = orig.cp;
      if (orig.bends) b.inserted.bends = orig.bends; else if (multi) delete b.inserted.bends;

      if (!moved || cancelled) {
        view.position(b, rec.el);
        paintInsertedShape(b, rec.el, view.z);
        app.showFloating();
        return;
      }
      app.controller.commit(page, 'shape', (p) => {
        const cur = findBlock(p, id);
        if (!cur || !cur.inserted || cur.inserted.type !== 'shape') return false;
        cur.x = finalState.x; cur.y = finalState.y;
        cur.bw = finalState.bw; cur.bh = finalState.bh; cur.s = finalState.s;
        if (finalState.p1) cur.inserted.p1 = finalState.p1;
        if (finalState.p2) cur.inserted.p2 = finalState.p2;
        if (finalState.cp) cur.inserted.cp = finalState.cp;
        if (finalState.bends) cur.inserted.bends = finalState.bends;
        return true;
      });
      app.showFloating();
    },
  });
  return true;
}

// Free non-proportional corner resize for closed shapes (rect, roundRect, ellipse, triangle)
export function startClosedShapeResize(e, view, app, id, hd) {
  const page = view.page;
  const b = findBlock(page, id);
  const rec = view.blockEls.get(id);
  if (!b || !rec || !b.inserted || b.inserted.type !== 'shape' || !isClosedShape(b.inserted.shape)) return false;
  e.preventDefault();
  e.stopPropagation();
  app.hideFloating();

  const s0 = b.s || 1;
  const orig = { x: b.x, y: b.y, bw: b.bw, bh: b.bh, s: s0 };
  const x0 = e.clientX, y0 = e.clientY;
  const w0 = b.bw * s0, h0 = b.bh * s0;
  let cur = { x: b.x, y: b.y, bw: w0, bh: h0 };
  let moved = false;

  trackPointer(e, {
    onMove(ev) {
      moved = true;
      const dx = (ev.clientX - x0) / view.z;
      const dy = (ev.clientY - y0) / view.z;
      let nx = orig.x, ny = orig.y, nw = w0, nh = h0;
      if (hd.includes('e')) nw = Math.max(16, Math.min(page.w - orig.x - 4, w0 + dx));
      if (hd.includes('s')) nh = Math.max(16, Math.min(page.h - orig.y - 4, h0 + dy));
      if (hd.includes('w')) {
        const right = orig.x + w0;
        nx = Math.max(4, Math.min(right - 16, orig.x + dx));
        nw = right - nx;
      }
      if (hd.includes('n')) {
        const bottom = orig.y + h0;
        ny = Math.max(4, Math.min(bottom - 16, orig.y + dy));
        nh = bottom - ny;
      }
      if (ev.shiftKey) {
        const side = Math.max(16, Math.min(nw, nh));
        if (hd.includes('w')) nx = orig.x + w0 - side;
        if (hd.includes('n')) ny = orig.y + h0 - side;
        nw = side; nh = side;
      }
      cur = { x: nx, y: ny, bw: nw, bh: nh };
      b.x = cur.x; b.y = cur.y; b.bw = cur.bw; b.bh = cur.bh; b.s = 1;
      view.position(b, rec.el);
      paintInsertedShape(b, rec.el, view.z);
    },
    onEnd(_ev, cancelled) {
      b.x = orig.x; b.y = orig.y; b.bw = orig.bw; b.bh = orig.bh; b.s = orig.s;
      if (!moved || cancelled) {
        view.position(b, rec.el);
        paintInsertedShape(b, rec.el, view.z);
        app.showFloating();
        return;
      }
      app.controller.commit(page, 'shape', (p) => {
        const blk = findBlock(p, id);
        if (!blk) return false;
        blk.x = cur.x; blk.y = cur.y; blk.bw = cur.bw; blk.bh = cur.bh; blk.s = 1;
        return true;
      });
      app.showFloating();
    },
  });
  return true;
}

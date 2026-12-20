// Photos inside a block for the block editor: find them, then apply the
// user's changes (move / resize / delete / replace) and fit the block back
// into its slot (push the blocks below down, else shrink to fit).
import * as ops from './blockOps.js';
import { detectPageColumnsFromPage, columnForSpan } from '../core/pageColumns.js';

const inside = (o, i, t = 1) => i.x0 >= o.x - t && i.y0 >= o.y - t && i.x1 <= o.x + o.w + t && i.y1 <= o.y + o.h + t;

function normalise(b) {
  const s = b.s || 1;
  const minDx = Math.min(...b.parts.map((p) => p.dx)), minDy = Math.min(...b.parts.map((p) => p.dy));
  if (minDx < 0 || minDy < 0) {
    b.parts.forEach((p) => { p.dx -= Math.min(0, minDx); p.dy -= Math.min(0, minDy); });
    b.x += Math.min(0, minDx) * s; b.y += Math.min(0, minDy) * s;
  }
  ops.recalcBlock(b);
}

// Make the edited block fit again: push the blocks below down when they can
// move (all still on the page), otherwise shrink the block into its slot.
export function fitBack(page, b, before) {
  normalise(b);
  if (b.x < 0) b.x = 0;
  if (b.y < 0) b.y = 0;
  const rInit = ops.blockRect(b);
  const isTableBlock = !!(b._imageTable || (b.parts || []).some((p) => p.cell || p.imageTableBg || p.addedTable || (p.edit && p.edit.tableSpec)));
  const sideMargin = Math.min(52, Math.max(28, Math.round(page.w * 0.085)));
  const beyondMargin = !!(before && (before.x < sideMargin - 1 || before.x + before.w > page.w - sideMargin + 1));
  const mL = beyondMargin ? 8 : sideMargin;
  const mR = beyondMargin ? 8 : sideMargin;
  const maxW = Math.max(40, page.w - mL - mR);
  const grewW = !!(before && rInit.w > before.w + 1);
  if (grewW) {
    const cols = detectPageColumnsFromPage(page);
    const col = before ? columnForSpan(before.x, before.x + before.w, cols) : null;
    if (col) {
      const colL = Math.max(8, col.x0 - 4);
      const colR = Math.min(page.w - 8, col.x1 + 4);
      const colW = Math.max(40, colR - colL);
      if (rInit.w > colW) {
        const scaleX = colW / Math.max(1, rInit.w);
        b.x = colL;
        b.s = (b.s || 1) * scaleX;
      } else {
        const wantX = (before.x + rInit.w <= colR) ? Math.max(colL, before.x) : Math.max(colL, colR - rInit.w);
        if (Math.abs(wantX - b.x) > 0.5) b.x = wantX;
      }
    } else {
      const origCx = before ? (before.x + before.w * 0.5) : (page.w * 0.5);
      if (rInit.w > maxW) {
        const scaleX = maxW / Math.max(1, rInit.w);
        const newS = (b.s || 1) * scaleX;
        if (!ops.collides(page, b, { x: mL, y: b.y, s: newS })) {
          b.x = mL;
          b.s = newS;
        } else {
          b.x = Math.max(mL, Math.min(page.w - mR - rInit.w * scaleX, b.x));
          b.s = newS;
        }
      } else {
        const isPageCentered = !!(before && Math.abs(origCx - page.w * 0.5) <= Math.max(12, page.w * 0.03) && before.x > mL + 16);
        const hasCenterAlign = (b.parts || []).some((p) => p && p.edit && Array.isArray(p.edit.paras) && p.edit.paras.length > 0 && p.edit.paras.every((pr) => pr && pr.align === 'center'));
        let wantX;
        if (grewW && (isPageCentered || hasCenterAlign || isTableBlock)) {
          wantX = Math.max(mL, Math.min(page.w - mR - rInit.w, origCx - rInit.w * 0.5));
        } else if (grewW && before) {
          // Keep left edge anchored when there is room on the right; only shift left by overflow.
          const anchorX = b.x < before.x - 0.5 ? b.x : before.x;
          const minLeft = Math.min(mL, anchorX);
          wantX = Math.max(minLeft, Math.min(page.w - mR - rInit.w, anchorX));
        } else {
          wantX = Math.max(mL, Math.min(page.w - mR - rInit.w, b.x));
        }
        if (Math.abs(wantX - b.x) > 0.5) {
          if (!ops.collides(page, b, { x: wantX, y: b.y, s: b.s || 1 })) {
            b.x = wantX;
          } else {
            let lo = 0, hi = 1;
            for (let it = 0; it < 8; it++) {
              const m = (lo + hi) * 0.5;
              const tx = b.x + (wantX - b.x) * m;
              if (!ops.collides(page, b, { x: tx, y: b.y, s: b.s || 1 })) lo = m;
              else hi = m;
            }
            if (lo > 0.05) b.x = b.x + (wantX - b.x) * lo;
          }
        }
        const rPost = ops.blockRect(b);
        if (rPost.x + rPost.w > page.w - mR + 0.5) {
          const availW = Math.max(20, (page.w - mR) - rPost.x);
          b.s = (b.s || 1) * (availW / Math.max(1, rPost.w));
        }
      }
    }
  }
  const rNow = ops.blockRect(b);
  if (rNow.x + rNow.w > page.w) {
    const shiftX = (rNow.x + rNow.w) - page.w;
    b.x = Math.max(0, b.x - shiftX);
    const rShifted = ops.blockRect(b);
    if (rShifted.x + rShifted.w > page.w) {
      const availW = Math.max(20, page.w - rShifted.x);
      b.s = (b.s || 1) * (availW / Math.max(1, rShifted.w));
    }
  }
  if (!ops.collides(page, b, b)) return 'ok';
  const r = ops.blockRect(b);
  const oldBottom = before.y + before.h;
  const dy = r.y + r.h - oldBottom;
  if (dy > 0) {
    // cascade: every block below moves only as far as needed to clear what is
    // above it, so the free gaps between blocks are used up first
    const below = page.blocks.filter((o) => o.id !== b.id && !o.free && ops.blockRect(o).y >= before.y + 1).sort((a, c) => a.y - c.y);
    const saved = below.map((o) => o.y);
    const placed = [ops.blockRect(b)];
    let ok = true;
    for (const o of below) {
      const r0 = ops.blockRect(o);
      let need = 0;
      for (const q of placed) if (q.x < r0.x + r0.w - 0.05 && r0.x < q.x + q.w - 0.05 && q.y < r0.y + r0.h) need = Math.max(need, q.y + q.h + 1 - r0.y);
      if (need > 0) {
        if (ops.isPinned(page, o) && need > 0) { /* a footer may move a little if there is room */ }
        o.y += need;
      }
      const r1 = ops.blockRect(o);
      if (r1.y + r1.h > page.h - 8) { ok = false; break; }
      placed.push(r1);
    }
    if (ok && !ops.collides(page, b, b) && below.every((o) => !ops.collides(page, o, o))) return below.some((o, i) => o.y !== saved[i]) ? 'pushed' : 'ok';
    below.forEach((o, i) => { o.y = saved[i]; });
  }
  // Before shrinking, try nudging to the nearest free spot at full scale (prevents tiny collapse when a table widens into a side neighbor)
  const nf = ops.nearestFree(page, [b], 0, 0, new Set([b.id]), 96);
  if (nf) {
    b.x += nf.dx;
    b.y += nf.dy;
    return 'ok';
  }
  // shrink around the best anchor until it fits (never collapse to 5% due to a left-edge overlap)
  const s0 = b.s || 1;
  const tryShrinkAt = (ax, ay) => {
    let lo = 0.05, hi = 1;
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (ops.collides(page, b, { x: ax, y: ay, s: s0 * m })) hi = m; else lo = m; }
    return { x: ax, y: ay, lo };
  };
  const tryCenterShrink = () => {
    const cx = b.x + (b.bw * s0) * 0.5, cy = b.y + (b.bh * s0) * 0.5;
    let lo = 0.05, hi = 1;
    for (let i = 0; i < 20; i++) {
      const m = (lo + hi) / 2;
      const ax = cx - (b.bw * s0 * m) * 0.5, ay = cy - (b.bh * s0 * m) * 0.5;
      if (ops.collides(page, b, { x: ax, y: ay, s: s0 * m })) hi = m; else lo = m;
    }
    return { x: cx - (b.bw * s0 * lo) * 0.5, y: cy - (b.bh * s0 * lo) * 0.5, lo };
  };
  const anchors = [
    [b.x, b.y],
    [before.x, before.y],
    [Math.max(0, before.x + before.w - b.bw * s0), before.y],
  ];
  let best = tryShrinkAt(anchors[0][0], anchors[0][1]);
  for (let i = 1; i < anchors.length; i++) {
    const cand = tryShrinkAt(anchors[i][0], anchors[i][1]);
    if (cand.lo > best.lo) best = cand;
  }
  const cCand = tryCenterShrink();
  if (cCand.lo > best.lo) best = cCand;
  if (isTableBlock && !grewW) {
    // Table dimensions did not grow: never shrink an irregular/regular table into a thumbnail due to a neighbor touch
    const fitPage = Math.min(1, (page.w - 8) / Math.max(1, b.bw * s0), (page.h - 8) / Math.max(1, b.bh * s0));
    b.s = s0 * fitPage;
    b.x = Math.max(4, Math.min(page.w - b.bw * b.s - 4, b.x));
    b.y = Math.max(4, Math.min(page.h - b.bh * b.s - 4, b.y));
    b.free = true;
    return 'ok';
  }
  if (best.lo < (isTableBlock ? 0.92 : 0.72)) {
    // Never crush an edited block/table into a microscopic stamp due to a neighbor collision:
    // keep readable scale (clamped only to page bounds) on the floating layer.
    const fitPage = Math.min(1, (page.w - 8) / Math.max(1, b.bw * s0), (page.h - 8) / Math.max(1, b.bh * s0));
    const keepS = s0 * Math.max(0.75, fitPage);
    const rw = b.bw * keepS, rh = b.bh * keepS;
    b.s = keepS;
    b.x = Math.max(4, Math.min(page.w - rw - 4, b.x));
    b.y = Math.max(4, Math.min(page.h - rh - 4, b.y));
    b.free = true;
    return 'ok';
  }
  b.x = best.x; b.y = best.y; b.s = s0 * best.lo;
  return 'shrunk';
}

// Floating pages (story pages) have no layout flow: when an edited block grew
// downward, the floating blocks under its old bottom in the same columns move
// down by the same amount (never past the page bottom).
export function pushFreeBelow(page, b, before, skip = new Set()) {
  if (!before) return 0;
  const r = ops.blockRect(b);
  const dy = r.y + r.h - (before.y + before.h);
  if (!(dy > 0.5)) return 0;
  const x0 = Math.min(r.x, before.x), x1 = Math.max(r.x + r.w, before.x + before.w);
  const below = page.blocks.filter((o) => {
    if (o === b || skip.has(o.id) || !o.free) return false;
    const q = ops.blockRect(o);
    return q.y >= before.y + before.h - 2 && Math.min(q.x + q.w, x1) - Math.max(q.x, x0) > 1;
  });
  if (!below.length) return 0;
  const low = Math.max(...below.map((o) => { const q = ops.blockRect(o); return q.y + q.h; }));
  const d = Math.max(0, Math.min(dy, page.h - 2 - low));
  if (d > 0) for (const o of below) o.y += d;
  return d;
}

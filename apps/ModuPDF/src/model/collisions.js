// Post-edit collision shield: keeps content blocks from overlapping after edits,
// resizes, moves, or insertions, without pushing blocks past the page edges.
import { blockRect, blockRects } from './blockOps.js';

// A block's footprint is the union of its own parts, never its bounding box:
// an L-shaped block does not "overlap" a neighbour sitting in its notch.
function partsOverlap(A, B) {
  const ra = blockRects(A), rb = blockRects(B);
  for (const a of ra) for (const b of rb) if (overlapArea(a, b)) return true;
  return false;
}
const rectKey = (b) => { const r = blockRect(b); return `${r.x.toFixed(2)},${r.y.toFixed(2)},${r.w.toFixed(2)},${r.h.toFixed(2)}`; };
/** Snapshot of block footprints before an edit (for resolvePostEditCollisions). */
export function footprintSnapshot(page) {
  const m = new Map();
  for (const b of (page && page.blocks) || []) m.set(b.id, { key: rectKey(b), rects: blockRects(b).map((r) => ({ ...r })) });
  return m;
}
function overlappedBefore(pre, A, B) {
  const a = pre.get(A.id), b = pre.get(B.id);
  if (!a || !b) return false;
  for (const x of a.rects) for (const y of b.rects) if (overlapArea(x, y)) return true;
  return false;
}

function isShieldBlock(page, b, includeFree = false) {
  if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return false;
  if (b._diagram || b._ghostBg || b._cleanBg || b._outerFrame || b.watermark || b.behind || b.bgLocked) return false;
  if (b._storyVisual || b._storyText || (page && page._storyConverted)) return false;
  if (b._scanOrigin && b._scanOrigin.unpunched) return false;
  if (b.rot && Math.abs(b.rot) > 0.5) return false;
  if (!includeFree && b.free) return false;
  const r = blockRect(b);
  return r.w > 0.5 && r.h > 0.5;
}

function overlapArea(a, b) {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > 0.5 && oy > 0.5 ? { ox, oy } : null;
}

function boundsFor(r, pw, ph, margin) {
  const mx = Math.min(margin, Math.max(0, (pw - r.w) * 0.5));
  const my = Math.min(margin, Math.max(0, (ph - r.h) * 0.5));
  return {
    minX: mx,
    maxX: Math.max(mx, pw - r.w - mx),
    minY: my,
    maxY: Math.max(my, ph - r.h - my),
  };
}

function fitsWithoutHit(cand, items, skipSet) {
  for (const other of items) {
    if (skipSet.has(other.id)) continue;
    for (const r of blockRects(other)) if (overlapArea(cand, r)) return false;
  }
  return true;
}

function resolvePair(stay, mover, items, pw, ph, gap, margin, movedSet) {
  const ar = blockRect(stay);
  const br = blockRect(mover);
  const ov = overlapArea(ar, br);
  if (!ov) return false;

  const bLim = boundsFor(br, pw, ph, margin);
  const minW = Math.min(ar.w, br.w);
  const minH = Math.min(ar.h, br.h);
  const sameRow = Math.abs(br.y - ar.y) <= Math.max(6, minH * 0.45) && ov.ox < minW * 0.65;
  const skip = new Set([mover.id]);

  // 1) Sideways nudge for side-by-side blocks
  if (sameRow) {
    const rightX = ar.x + ar.w + gap;
    const leftX = ar.x - br.w - gap;
    const sideCands = br.x >= ar.x ? [rightX, leftX] : [leftX, rightX];
    for (const cx of sideCands) {
      if (cx >= bLim.minX && cx <= bLim.maxX && fitsWithoutHit({ x: cx, y: br.y, w: br.w, h: br.h }, items, skip)) {
        mover.x = cx;
        movedSet.add(mover.id);
        return true;
      }
    }
  }

  // 2) Vertical push down within page bottom
  const targetY = ar.y + ar.h + gap;
  if (targetY <= bLim.maxY + 0.01) {
    const clampedY = Math.min(bLim.maxY, targetY);
    if (Math.abs(clampedY - mover.y) > 0.25) {
      mover.y = clampedY;
      movedSet.add(mover.id);
      return true;
    }
  }

  // 3) Near page bottom: try horizontal separation so neither block overflows
  const altRight = ar.x + ar.w + gap;
  const altLeft = ar.x - br.w - gap;
  for (const cx of (br.x >= ar.x ? [altRight, altLeft] : [altLeft, altRight])) {
    if (cx >= bLim.minX && cx <= bLim.maxX && fitsWithoutHit({ x: cx, y: br.y, w: br.w, h: br.h }, items, skip)) {
      mover.x = cx;
      movedSet.add(mover.id);
      return true;
    }
  }

  // 4) Clamp mover at bottom margin and push blocker upward into free room above
  let changed = false;
  if (mover.y > bLim.maxY || (targetY > bLim.maxY && Math.abs(bLim.maxY - mover.y) > 0.25)) {
    mover.y = bLim.maxY;
    movedSet.add(mover.id);
    changed = true;
  }
  const aLim = boundsFor(ar, pw, ph, margin);
  const upY = Math.max(aLim.minY, Math.min(mover.y, br.y) - ar.h - gap);
  if (upY < stay.y - 0.25 && upY + ar.h <= mover.y + 0.05) {
    stay.y = upY;
    movedSet.add(stay.id);
    changed = true;
  }
  return changed;
}

/**
 * Separates overlapping modular/flow content blocks on `page` in-place while
 * keeping every moved block inside page margins. Returns `{ moved, ids }`.
 */
export function resolvePostEditCollisions(page, opts = {}) {
  const { anchorIds = null, gap = 2, margin = 4, includeFree = false, before = null } = opts || {};
  if (!page || !Array.isArray(page.blocks) || page.blocks.length < 2) return { moved: 0, ids: [] };

  // editing only free (floating) objects must never move anything else
  if (anchorIds && (anchorIds.size ?? anchorIds.length) > 0) {
    const aset = new Set(anchorIds);
    const anchored = page.blocks.filter((b) => aset.has(b.id));
    if (anchored.length && anchored.every((b) => b.free)) return { moved: 0, ids: [] };
  }
  const items = page.blocks.filter((b) => isShieldBlock(page, b, includeFree));
  if (items.length < 2) return { moved: 0, ids: [] };

  // Fast exit: guarantee zero mutations when no eligible pair overlaps (no-op invariant)
  let hasOverlap = false;
  for (let i = 0; i < items.length && !hasOverlap; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (partsOverlap(items[i], items[j])) { hasOverlap = true; break; }
    }
  }
  if (!hasOverlap) return { moved: 0, ids: [] };

  const pw = page.w || 595;
  const ph = page.h || 842;
  const anchors = new Set(anchorIds || []);
  const movedSet = new Set();

  for (let pass = 0; pass < 6; pass++) {
    let passMoved = false;
    const ordered = items.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    for (let i = 0; i < ordered.length; i++) {
      for (let j = i + 1; j < ordered.length; j++) {
        const A = ordered[i], B = ordered[j];
        if (!partsOverlap(A, B)) continue;
        // Only the edit's own consequences are resolved: a pair of blocks that
        // neither changed nor was pushed is none of this edit's business, and an
        // overlap that already existed before the edit is left exactly as it was
        // (segmented source content often touches; pushing it is what made
        // "move A" shift unrelated blocks B, C, D down the page).
        if (before) {
          const ch = (b) => movedSet.has(b.id) || !before.has(b.id) || before.get(b.id).key !== rectKey(b);
          if (!ch(A) && !ch(B)) continue;
          if (overlappedBefore(before, A, B) && !movedSet.has(A.id) && !movedSet.has(B.id)) continue;
        }
        const aAnchor = anchors.has(A.id), bAnchor = anchors.has(B.id);
        const stay = bAnchor && !aAnchor ? B : A;
        const mover = stay === A ? B : A;
        if (resolvePair(stay, mover, items, pw, ph, gap, margin, movedSet)) {
          passMoved = true;
        }
      }
    }
    if (!passMoved) break;
  }

  return { moved: movedSet.size, ids: [...movedSet] };
}

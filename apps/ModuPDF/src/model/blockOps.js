import { recordDeletedFootprints } from './deletedFootprints.js';
// Pure layout operations on a page model. Rule: blocks never overlap.
import { rectsOverlap } from '../core/geometry.js';
import { dehydrateImg } from '../core/imageStore.js';
import { isForeign } from './blockState.js';

let seq = 0;
export const newId = (p = 'b') => `${p}${Date.now().toString(36)}${(++seq).toString(36)}`;
const EPS = 0.05;

export function partRect(b, p, at = b) {
  const s = (at.s ?? b.s ?? 1) * (p.sc || 1);
  const bs = at.s ?? b.s ?? 1;
  return { x: at.x + p.dx * bs, y: at.y + p.dy * bs, w: p.dw * s, h: p.dh * s };
}
export function blockRects(b, at = b) {
  if (!b.parts.length) { const s = at.s ?? b.s ?? 1; return [{ x: at.x, y: at.y, w: b.bw * s, h: b.bh * s }]; }
  return b.parts.map((p) => partRect(b, p, at));
}
export function blockRect(b) { const s = b.s || 1; return { x: b.x, y: b.y, w: b.bw * s, h: b.bh * s }; }
export function isHollowFrameInterior(b, pt, edge = 8) {
  if (!b || !b._outerFrame || !pt) return false;
  const r = blockRect(b);
  if (r.w <= edge * 2.5 || r.h <= edge * 2.5) return false;
  return pt.x > r.x + edge && pt.x < r.x + r.w - edge && pt.y > r.y + edge && pt.y < r.y + r.h - edge;
}
function unrotatePt(b, pt) {
  if (!b || Math.abs(b.rot || 0) <= 0.01) return pt;
  const r = blockRect(b);
  const cx = r.x + r.w * 0.5, cy = r.y + r.h * 0.5;
  const rad = -(b.rot * Math.PI) / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  const dx = pt.x - cx, dy = pt.y - cy;
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}
function rotatedAABB(r, rotDeg) {
  if (!rotDeg || Math.abs(rotDeg) <= 0.01) return r;
  const cx = r.x + r.w * 0.5, cy = r.y + r.h * 0.5;
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad));
  const w = r.w * c + r.h * s, h = r.w * s + r.h * c;
  return { x: cx - w * 0.5, y: cy - h * 0.5, w, h };
}
export function blockHasPartAt(b, pt, pad = 2) {
  if (!b || !pt) return false;
  const p = Math.abs(b.rot || 0) > 0.01 ? unrotatePt(b, pt) : pt;
  const hitR = (r) => {
    const px = r.w < 10 ? Math.max(pad, 5) : pad;
    const py = r.h < 10 ? Math.max(pad, 5) : pad;
    return p.x >= r.x - px && p.x <= r.x + r.w + px && p.y >= r.y - py && p.y <= r.y + r.h + py;
  };
  if (b.box || !Array.isArray(b.parts) || b.parts.length <= 1) return hitR(blockRect(b));
  return blockRects(b).some(hitR);
}
// the block drawn on top at `pt`: a block whose real part is directly under `pt`
// beats an overlapping multi-part group's empty concave corner; then higher tier, then later in list.
// Falls back to a ±5pt hit slop for thin line/rule blocks (w < 10 or h < 10) when no exact hit exists.
export function topBlockAt(blocks, pt, tierOf = () => 0, skip = () => false) {
  let best = null, bestDirect = false, bestT = -Infinity, bestI = -1;
  let thinBest = null, thinDist = Infinity, thinT = -Infinity, thinI = -1;
  (blocks || []).forEach((b, i) => {
    if (!b || skip(b) || isHollowFrameInterior(b, pt)) return;
    const p = Math.abs(b.rot || 0) > 0.01 ? unrotatePt(b, pt) : pt;
    const r = blockRect(b);
    const exact = p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
    if (exact) {
      const direct = blockHasPartAt(b, pt);
      const t = tierOf(b) || 0;
      if ((direct && !bestDirect)
        || (direct === bestDirect && (t > bestT || (t === bestT && i > bestI)))) {
        best = b; bestDirect = direct; bestT = t; bestI = i;
      }
      return;
    }
    if (r.w < 10 || r.h < 10) {
      const slopX = r.w < 10 ? 5 : 1;
      const slopY = r.h < 10 ? 5 : 1;
      if (p.x >= r.x - slopX && p.x <= r.x + r.w + slopX && p.y >= r.y - slopY && p.y <= r.y + r.h + slopY) {
        const dx = p.x < r.x ? r.x - p.x : (p.x > r.x + r.w ? p.x - (r.x + r.w) : 0);
        const dy = p.y < r.y ? r.y - p.y : (p.y > r.y + r.h ? p.y - (r.y + r.h) : 0);
        const d = Math.hypot(dx, dy);
        const t = tierOf(b) || 0;
        if (d < thinDist - 0.1 || (Math.abs(d - thinDist) <= 0.1 && (t > thinT || (t === thinT && i > thinI)))) {
          thinBest = b; thinDist = d; thinT = t; thinI = i;
        }
      }
    }
  });
  return best || thinBest;
}
export function recalcBlock(b) {
  if (!b.parts.length) return b;
  b.bw = Math.max(...b.parts.map((p) => p.dx + p.dw * (p.sc || 1)));
  b.bh = Math.max(...b.parts.map((p) => p.dy + p.dh * (p.sc || 1)));
  return b;
}
export function findBlock(page, id) { return page.blocks.find((b) => b.id === id); }

// Would `b` placed at `at` overlap anything (other than `ignore`) or leave the page?
export function collides(page, b, at, ignore = new Set()) {
  const rot = b.rot || 0;
  const rs = blockRects(b, at).map((r) => rotatedAABB(r, rot));
  for (const r of rs) {
    if (r.x < -EPS || r.y < -EPS || r.x + r.w > page.w + EPS || r.y + r.h > page.h + EPS) return true;
  }
  // free (floating) objects sit on their own layer: they overlap anything
  if (b.free) return false;
  for (const o of page.blocks) {
    if (o.id === b.id || ignore.has(o.id) || o.free || o.bgLocked) continue;
    const ors = blockRects(o).map((r) => rotatedAABB(r, o.rot || 0));
    for (const r of rs) for (const q of ors) if (rectsOverlap(r, q, EPS)) return true;
  }
  return false;
}

// Nearest free spot to (dx,dy) for a set of blocks (page edges clamp first).
export function nearestFree(page, bs, dx, dy, set, maxR = 72) {
  const ok = (ddx, ddy) => bs.every((b) => !collides(page, b, { x: b.x + ddx, y: b.y + ddy, s: b.s }, set));
  // keep inside the page
  const rs = bs.map(blockRect);
  const minX = -Math.min(...rs.map((r) => r.x)), maxX = page.w - Math.max(...rs.map((r) => r.x + r.w));
  const minY = -Math.min(...rs.map((r) => r.y)), maxY = page.h - Math.max(...rs.map((r) => r.y + r.h));
  dx = Math.max(minX, Math.min(maxX, dx)); dy = Math.max(minY, Math.min(maxY, dy));
  if (ok(dx, dy)) return { dx, dy };
  for (let r = 2; r <= maxR; r += 2) {
    let best = null;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      const cx = dx + Math.cos(a) * r, cy = dy + Math.sin(a) * r;
      if (ok(cx, cy)) { const d = Math.hypot(cx, cy); if (!best || d < best.d) best = { dx: cx, dy: cy, d }; }
    }
    if (best) {
      // tighten toward the target
      let lo = 0, hi = 1;
      for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (ok(best.dx + (dx - best.dx) * m, best.dy + (dy - best.dy) * m)) lo = m; else hi = m; }
      return { dx: best.dx + (dx - best.dx) * lo, dy: best.dy + (dy - best.dy) * lo };
    }
  }
  return null;
}
export function moveClamped(page, ids, dx, dy) {
  const set = new Set(ids);
  const bs = page.blocks.filter((b) => set.has(b.id));
  if (!bs.length) return false;
  const f = nearestFree(page, bs, dx, dy, set);
  if (!f || Math.hypot(f.dx, f.dy) < 0.5) return false;
  bs.forEach((b) => { b.x += f.dx; b.y += f.dy; });
  return Math.hypot(f.dx - dx, f.dy - dy) > 0.5 ? 'clamped' : true;
}

export function isPinned(page, b) {
  if (b.free) return true; // floating objects never get pushed around
  const r = blockRect(b);
  return (r.y > page.h * 0.9 && r.h < page.h * 0.07) || (r.y + r.h < page.h * 0.06);
}

// Delete blocks completely; rows below move up into freed horizontal bands.
export function deleteBlocks(page, ids, { compact = true } = {}) {
  const set = new Set(ids);
  for (const b of page.blocks) if (b && b.bgLocked) set.delete(b.id); // fix130: locked background is never deleted
  const gone = page.blocks.filter((b) => set.has(b.id));
  if (!gone.length) return false;
  recordDeletedFootprints(page, gone); // fix136
  for (const b of gone) if (!isForeign(b)) for (const p of b.parts) if (p.src && !p.addedText && !p.addedTable) page.deleted.push({ x: p.src.x, y: p.src.y, w: p.src.w, h: p.src.h });
  page.blocks = page.blocks.filter((b) => !set.has(b.id));
  if (compact) {
    const bands = gone.filter((b) => !b.free).map(blockRect).sort((a, b) => b.y - a.y);
    for (const band of bands) { const before = page.blocks.map((b) => b.y).join(); compactBand(page, band); if (before === page.blocks.map((b) => b.y).join()) closeGap(page, band, Infinity, band.y); }
  }
  return true;
}
export function compactBand(page, band) {
  const y0 = band.y, y1 = band.y + band.h;
  const movable = page.blocks.filter((b) => !isPinned(page, b) && !b.bgLocked);
  // anything still occupying the band? then nothing moves (side-by-side layout)
  const occupied = page.blocks.some((b) => { if (b.free) return false; const r = blockRect(b); return r.y < y1 - 0.5 && r.y + r.h > y0 + 0.5; });
  if (occupied) return;
  const below = movable.filter((b) => blockRect(b).y >= y1 - 0.5);
  if (!below.length) return;
  const nextTop = Math.min(...below.map((b) => blockRect(b).y));
  const shift = nextTop - y0;
  if (shift <= 0.5) return;
  // don't pull blocks up over pinned blocks or other blocks (safety check)
  const ids = new Set(below.map((b) => b.id));
  for (const b of below) if (collides(page, b, { x: b.x, y: b.y - shift, s: b.s }, ids)) return;
  below.forEach((b) => { b.y -= shift; });
}

// Find the nearest overlapping neighbor in a cardinal direction.
export function findSwapNeighbor(page, id, dir) {
  const a = findBlock(page, id);
  if (!a || !page || !page.blocks) return null;
  const A = blockRect(a);
  const vertical = dir === 'up' || dir === 'down';
  const overlap = (r) => (vertical ? Math.min(A.x + A.w, r.x + r.w) - Math.max(A.x, r.x) : Math.min(A.y + A.h, r.y + r.h) - Math.max(A.y, r.y));
  let best = null, bestD = Infinity;
  for (const o of page.blocks) {
    if (o.id === id) continue;
    const R = blockRect(o);
    if (overlap(R) <= 1) continue;
    let d;
    if (dir === 'down') d = R.y - (A.y + A.h); else if (dir === 'up') d = A.y - (R.y + R.h);
    else if (dir === 'right') d = R.x - (A.x + A.w); else d = A.x - (R.x + R.w);
    if (d < -1) continue;
    if (d < bestD) { bestD = d; best = o; }
  }
  return best;
}
export function canSwapDirection(page, id, dir) {
  return !!findSwapNeighbor(page, id, dir);
}

// Swap with the nearest neighbour in a direction; returns 'none' if there is no neighbour.
export function swapDirection(page, id, dir) {
  const a = findBlock(page, id);
  if (!a) return 'none';
  const A = blockRect(a);
  const best = findSwapNeighbor(page, id, dir);
  if (!best) return 'none';
  const B = blockRect(best);
  let na, nb;
  if (dir === 'down') { nb = { x: best.x, y: A.y }; na = { x: a.x, y: B.y + B.h - A.h }; }
  else if (dir === 'up') { na = { x: a.x, y: B.y }; nb = { x: best.x, y: A.y + A.h - B.h }; }
  else if (dir === 'right') { nb = { x: A.x, y: best.y }; na = { x: B.x + B.w - A.w, y: a.y }; }
  else { na = { x: B.x, y: a.y }; nb = { x: A.x + A.w - B.w, y: best.y }; }
  const ign = new Set([a.id, best.id]);
  const ra = blockRects(a, { ...na, s: a.s }), rb = blockRects(best, { ...nb, s: best.s });
  const mutual = ra.some((r) => rb.some((q) => rectsOverlap(r, q, EPS)));
  if (mutual) return 'blocked';
  const okA = !collides(page, a, { ...na, s: a.s }, ign);
  const okB = !collides(page, best, { ...nb, s: best.s }, ign);
  if (!okA || !okB) {
    if (dir === 'up' || dir === 'down') {
      const targetRects = [...ra, ...rb];
      const maxSwapArea = Math.max(A.w * A.h, B.w * B.h);
      const blockers = page.blocks.filter((o) => {
        if (ign.has(o.id) || o.free || isPinned(page, o)) return false;
        const or = blockRects(o);
        return or.some((r) => targetRects.some((t) => rectsOverlap(r, t, EPS)));
      });
      const allSmallSide = blockers.length > 0 && blockers.every((o) => {
        const R = blockRect(o);
        return R.w * R.h <= maxSwapArea * 0.24 && R.w <= page.w * 0.32;
      });
      if (allSmallSide) {
        const allMoved = new Set([a.id, best.id, ...blockers.map((o) => o.id)]);
        const inPage = (nx, ny, R) => nx >= 4 && ny >= 4 && nx + R.w <= page.w - 4 && ny + R.h <= page.h - 4;
        const freeSpot = (o, nx, ny, placed) => {
          const R = blockRect(o);
          if (!inPage(nx, ny, R)) return false;
          const cand = blockRects(o, { x: nx, y: ny, s: o.s });
          if (cand.some((r) => targetRects.some((t) => rectsOverlap(r, t, EPS)))) return false;
          for (const p of placed) {
            if (cand.some((r) => p.rects.some((t) => rectsOverlap(r, t, EPS)))) return false;
          }
          return !collides(page, o, { x: nx, y: ny, s: o.s }, allMoved);
        };
        const placed = [];
        const moves = [];
        for (const o of blockers) {
          const R = blockRect(o);
          let found = null;
          const tryDirs = [[0, -1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [1, 1], [-1, 1]];
          for (let dist = 8; dist <= 180 && !found; dist += 8) {
            for (const [ux, uy] of tryDirs) {
              const nx = o.x + ux * dist, ny = o.y + uy * dist;
              if (freeSpot(o, nx, ny, placed)) { found = { x: nx, y: ny }; break; }
            }
          }
          if (!found) { found = null; break; }
          moves.push({ o, x: found.x, y: found.y });
          placed.push({ rects: blockRects(o, { x: found.x, y: found.y, s: o.s }) });
        }
        if (moves.length === blockers.length) {
          for (const m of moves) { m.o.x = m.x; m.o.y = m.y; }
          a.x = na.x; a.y = na.y; best.x = nb.x; best.y = nb.y;
          return 'swapped';
        }
      }
    }
    return 'blocked';
  }
  a.x = na.x; a.y = na.y; best.x = nb.x; best.y = nb.y;
  return 'swapped';
}

export function setBackground(page, ids, mode) {
  const set = new Set(ids);
  for (const b of page.blocks) {
    if (!set.has(b.id)) continue;
    (b.parts || []).forEach((p) => { p.bgMode = mode || null; });
    if (mode === 'white' || mode === 'natural') {
      if (b.box && !b._savedBox) { b._savedBox = b.box; b.box = null; }
      if (b.inserted && b.inserted.box && !b.inserted._savedBox) {
        b.inserted._savedBox = b.inserted.box;
        b.inserted.box = null;
      }
    } else {
      if (b._savedBox && !b.box) { b.box = b._savedBox; delete b._savedBox; }
      if (b.inserted && b.inserted._savedBox && !b.inserted.box) {
        b.inserted.box = b.inserted._savedBox;
        delete b.inserted._savedBox;
      }
    }
  }
}

const isLiveTextPart = (p) => p && (p.kind === 'text' || p.kind === 'instext' || p.obj === 'text');

export function defaultBlockZTier(b, isGhost = false) {
  if (!b || isGhost || b._cleanBg || b._ghostBg || b.behind || b.watermark || b._outerFrame) return 0;
  if (b._scanCutout) return 6;
  const isPureLiveText = (b.inserted && b.inserted.type === 'text' && !(b.inserted.box && (b.inserted.box.fc || b.inserted.box.bc)))
    || (Array.isArray(b.parts) && b.parts.length > 0 && b.parts.every(isLiveTextPart));
  if (isPureLiveText) return 4;
  if (b._extractedOverlay) return 3;
  const hasAnyLiveText = (b.inserted && b.inserted.type === 'text')
    || (Array.isArray(b.parts) && b.parts.some(isLiveTextPart));
  if (hasAnyLiveText) return 3;
  const isPureVisual = b._storyVisual
    || (b.inserted && b.inserted.type === 'image')
    || (Array.isArray(b.parts) && b.parts.length > 0 && b.parts.every((p) => !p.editable && !isLiveTextPart(p)));
  return isPureVisual ? 1 : 2;
}

export function effectiveBlockZTier(b, isGhost = false) {
  if (!b || isGhost || b._cleanBg || b._ghostBg || b.behind || b.watermark || b._outerFrame) return 0;
  if (Number.isFinite(b.zLayer)) return Math.max(1, Math.min(8, Math.round(b.zLayer)));
  return defaultBlockZTier(b, false);
}

export function sortBlocksByLayer(blocks) {
  const arr = blocks || [];
  return arr
    .map((b, i) => ({ b, i, t: effectiveBlockZTier(b) }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map((e) => e.b);
}

export function reorderBlocksLayer(page, ids, dir) {
  if (!page || !Array.isArray(page.blocks) || !ids || !ids.length) return false;
  const set = new Set(ids);
  const pickedIdxs = [];
  for (let i = 0; i < page.blocks.length; i++) if (set.has(page.blocks[i].id)) pickedIdxs.push(i);
  if (!pickedIdxs.length) return false;
  const picked = pickedIdxs.map((i) => page.blocks[i]);
  const rest = page.blocks.filter((b) => !set.has(b.id));
  const isBgFloor = (b) => !!(b._cleanBg || b._ghostBg || b.behind);
  const firstNonBg = rest.findIndex((b) => !isBgFloor(b));
  const minIdx = firstNonBg < 0 ? rest.length : firstNonBg;
  const visual = sortBlocksByLayer(page.blocks);
  const visPickedIdxs = [];
  for (let i = 0; i < visual.length; i++) if (set.has(visual[i].id)) visPickedIdxs.push(i);
  const prevTiers = picked.map((b) => effectiveBlockZTier(b));
  let next;
  let nextTiers = prevTiers.slice();
  if (dir === 'front') {
    const nonBgRest = rest.filter((b) => !isBgFloor(b));
    const maxRestTier = nonBgRest.reduce((m, b) => Math.max(m, effectiveBlockZTier(b)), 1);
    next = [...rest, ...picked];
    nextTiers = picked.map((b, i) => Math.max(prevTiers[i], maxRestTier, defaultBlockZTier(b)));
  } else if (dir === 'back') {
    const nonBgRest = rest.filter((b) => !isBgFloor(b));
    const minRestTier = nonBgRest.length ? nonBgRest.reduce((m, b) => Math.min(m, effectiveBlockZTier(b)), 8) : 1;
    next = [...rest.slice(0, minIdx), ...picked, ...rest.slice(minIdx)];
    nextTiers = picked.map((b, i) => Math.min(prevTiers[i], minRestTier, Math.max(1, defaultBlockZTier(b))));
  } else if (dir === 'forward') {
    const maxVisP = visPickedIdxs[visPickedIdxs.length - 1];
    if (maxVisP >= visual.length - 1) return false;
    const pRects = picked.map(blockRect);
    let target = -1;
    for (let j = maxVisP + 1; j < visual.length; j++) {
      const rj = blockRect(visual[j]);
      if (pRects.some((pr) => rectsOverlap(pr, rj, 0))) { target = j; break; }
    }
    if (target < 0) target = Math.min(visual.length - 1, maxVisP + 1);
    const targetBlk = visual[target];
    const targetTier = effectiveBlockZTier(targetBlk);
    const restPos = rest.indexOf(targetBlk);
    const insAt = restPos >= 0 ? restPos + 1 : rest.length;
    next = [...rest.slice(0, insAt), ...picked, ...rest.slice(insAt)];
    nextTiers = prevTiers.map((t) => Math.max(t, targetTier));
  } else {
    const minVisP = visPickedIdxs[0];
    const floorVis = visual.findIndex((b) => !isBgFloor(b));
    const loVis = floorVis < 0 ? visual.length : floorVis;
    if (minVisP <= loVis) return false;
    const pRects = picked.map(blockRect);
    let target = -1;
    for (let j = minVisP - 1; j >= loVis; j--) {
      const rj = blockRect(visual[j]);
      if (pRects.some((pr) => rectsOverlap(pr, rj, 0))) { target = j; break; }
    }
    if (target < 0) target = Math.max(loVis, minVisP - 1);
    const targetBlk = visual[target];
    const targetTier = effectiveBlockZTier(targetBlk);
    const restPos = rest.indexOf(targetBlk);
    const insAt = Math.max(minIdx, restPos >= 0 ? restPos : minIdx);
    next = [...rest.slice(0, insAt), ...picked, ...rest.slice(insAt)];
    nextTiers = prevTiers.map((t) => Math.min(t, targetTier));
  }
  const orderChanged = next.some((b, i) => b !== page.blocks[i]);
  const tierChanged = nextTiers.some((t, i) => t !== prevTiers[i]);
  if (!orderChanged && !tierChanged) return false;
  picked.forEach((b, i) => {
    if (!isBgFloor(b) && !b.watermark && !b._outerFrame) b.zLayer = nextTiers[i];
  });
  page.blocks = next;
  return true;
}

export function mergeBlocks(page, ids) {
  const set = new Set(ids);
  const bs = page.blocks.filter((b) => set.has(b.id) && (b.parts.length || b.inserted));
  if (bs.length < 2) return null;
  const srcBlocks = bs.filter((b) => !b.inserted && b.parts.some((p) => p.src));
  const origins = new Set(srcBlocks.map((b) => (isForeign(b) ? `f:${b.from}` : 'native')));
  if (origins.size > 1) return null;
  const sharedFrom = srcBlocks.length && isForeign(srcBlocks[0]) ? srcBlocks[0].from : undefined;
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  const parts = [];
  for (const b of bs) {
    const s = b.s || 1;
    const baseGid = b.id;
    if (b.inserted) {
      if (b.inserted.type === 'image') {
        parts.push({
          id: newId('p'), kind: 'insimg', src: null, editable: false, _srcGroup: baseGid,
          img: { ...dehydrateImg({ dataUrl: b.inserted.dataUrl, imgId: b.inserted.imgId }), iw: b.bw, ih: b.bh, aspect: b.bh / Math.max(1, b.bw), caption: '', capSize: 0, anchor: 0, wrap: false, width: 1 },
          dx: b.x - x, dy: b.y - y, dw: b.bw, dh: b.bh, sc: s,
        });
      } else if (b.inserted.type === 'text') {
        parts.push({
          id: newId('p'), kind: 'instext', src: null, editable: false, _srcGroup: baseGid,
          inserted: JSON.parse(JSON.stringify(b.inserted)),
          dx: b.x - x, dy: b.y - y, dw: b.bw, dh: b.bh, sc: s,
        });
      }
      continue;
    }
    for (const p of b.parts) parts.push({ ...p, _srcGroup: p._srcGroup || baseGid, dx: b.x + p.dx * s - x, dy: b.y + p.dy * s - y, sc: (p.sc || 1) * s });
  }
  const nb = recalcBlock({ id: newId('b'), kind: 'group', x, y, s: 1, bw: 0, bh: 0, parts, ...(sharedFrom !== undefined ? { from: sharedFrom } : {}) });
  const idx = page.blocks.findIndex((b) => set.has(b.id));
  page.blocks = page.blocks.filter((b) => !set.has(b.id));
  page.blocks.splice(Math.max(0, idx), 0, nb);
  return nb.id;
}
export function ungroupBlock(page, id) {
  const b = findBlock(page, id);
  if (b && b.parts.length === 1 && b._diagram) {
    delete b._diagram; delete b._diagramLocked;
    const p = b.parts[0];
    delete p.diagram; delete p.obj; delete p.keep; delete p.keepG;
    p.kind = 'box'; p.editable = true;
    b.kind = 'box';
    return [b.id];
  }
  if (!b || b.parts.length < 2) return null;
  const s = b.s || 1;
  const fromProp = isForeign(b) ? { from: b.from } : {};
  const freeProp = b.free ? { free: true } : {};
  const out = b.parts.map((p) => {
    const ps = (p.sc || 1) * s;
    const x = b.x + p.dx * s, y = b.y + p.dy * s;
    const rotProp = (p.rot || b.rot) ? { rot: p.rot || b.rot } : {};
    if (p.kind === 'instext' && p.inserted) {
      return { id: newId('b'), kind: 'inserted', x, y, s: 1, bw: p.dw * ps, bh: p.dh * ps, parts: [], ...freeProp, ...rotProp, inserted: JSON.parse(JSON.stringify(p.inserted)) };
    }
    if (p.kind === 'insimg' && p.img) {
      const insImg = { type: 'image', ...(p.img.imgId ? { imgId: p.img.imgId } : { dataUrl: p.img.dataUrl }) };
      return { id: newId('b'), kind: 'inserted', x, y, s: 1, bw: p.dw * ps, bh: p.dh * ps, parts: [], ...freeProp, ...rotProp, ...(b._storyVisual ? { _storyVisual: true } : {}), inserted: insImg };
    }
    const np = { ...p, dx: 0, dy: 0, sc: ps };
    delete np._srcGroup;
    return recalcBlock({
      id: newId('b'), kind: p.kind || 'graphic', x, y, s: 1, bw: 0, bh: 0,
      ...(p.src ? fromProp : {}), ...freeProp, ...rotProp,
      parts: [np],
    });
  });
  // Keep thin divider rules and overlapping pure-graphic backdrops behind
  // text/box/logo siblings so ungrouping never cuts a rule across badges.
  const isPureGraphic = (o) => !o.inserted && Array.isArray(o.parts) && o.parts.length > 0 && o.parts.every((p) => (p.kind === 'graphic' || p.decor) && !p.editable);
  const isThinRule = (o) => isPureGraphic(o) && Math.min(o.bw, o.bh) <= 8 && Math.max(o.bw, o.bh) >= 60;
  const overlapsSibling = (o) => out.some((q) => {
    if (q === o || isThinRule(q)) return false;
    const ix = Math.min(o.x + o.bw, q.x + q.bw) - Math.max(o.x, q.x);
    const iy = Math.min(o.y + o.bh, q.y + q.bh) - Math.max(o.y, q.y);
    return ix > 1 && iy > 0.5;
  });
  for (const o of out) {
    if (isThinRule(o) && overlapsSibling(o)) o.behind = true;
  }
  const tierOf = (o) => {
    if (o.behind || isThinRule(o)) return 0;
    if (isPureGraphic(o) || (o.inserted && o.inserted.type === 'image') || o.kind === 'image') return 1;
    if (o.kind === 'text' || (o.inserted && o.inserted.type === 'text') || (o.parts && o.parts.length && o.parts.every((p) => p.kind === 'text'))) return 3;
    return 2;
  };
  const ranked = out.map((o, i) => ({ o, i, t: tierOf(o) })).sort((a, c) => (a.t - c.t) || (a.i - c.i)).map((e) => e.o);
  const idx = page.blocks.indexOf(b);
  page.blocks.splice(idx, 1, ...ranked);
  return ranked.map((o) => o.id);
}

// "Mıknatıs": blocks under `rect` (same columns) move up, at most `maxShift`
// and never above `topLimit`, as far as nothing collides.
// Manual gaps (> 30pt) are preserved: only the freed height (`y1 - topLimit`)
// is closed, and all blocks below move together so their relative distances stay intact.
export function closeGap(page, rect, maxShift, topLimit = rect.y) {
  const y1 = rect.y + rect.h;
  const hov = (r) => Math.min(r.x + r.w, rect.x + rect.w) - Math.max(r.x, rect.x) > 1;
  const col = page.blocks.filter((b) => !isPinned(page, b) && !b.bgLocked && blockRect(b).y >= y1 - 1 && hov(blockRect(b)));
  if (!col.length) return 0;
  // everything below the first moved block (in those columns) comes along
  const top = Math.min(...col.map((b) => blockRect(b).y));
  const gap = Math.max(0, top - y1);
  const limitShift = gap > 30 ? Math.max(0, y1 - topLimit) : (top - topLimit);
  let shift = Math.min(maxShift, limitShift);
  if (!(shift > 0.5)) return 0;
  const movers = page.blocks.filter((b) => !isPinned(page, b) && !b.bgLocked && blockRect(b).y >= top - 0.5 && (hov(blockRect(b)) || col.some((c) => { const r = blockRect(c), q = blockRect(b); return Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x) > 1; })));
  const ids = new Set(movers.map((b) => b.id));
  const ok = (d) => movers.every((b) => !collides(page, b, { x: b.x, y: b.y - d, s: b.s }, ids));
  if (!ok(shift)) {
    let lo = 0, hi = shift;
    for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
    shift = lo;
  }
  if (shift < 0.5) return 0;
  movers.forEach((b) => { b.y -= shift; });
  return shift;
}

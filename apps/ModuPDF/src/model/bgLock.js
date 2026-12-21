// fix130: "Arka planı sabitle / hayalet katman" (background lock / ghost layer).
// A block pinned as background carries a plain-data flag, so it is kept by
// undo/redo snapshots and by the pdfflow autosave. Locked background blocks stay
// painted in their own layer but are click-through: they cannot be selected,
// moved, resized, deleted or pushed, and foreground blocks never collide with
// them. PDF export ignores the flag, so output stays full fidelity.
import { blockRect, newId } from './blockOps.js';

export const isBgLocked = (b) => !!(b && b.bgLocked);

const isGhostLayer = (b) => !!(b && (b._cleanBg || b._ghostBg));

const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/**
 * Blocks that form the page background on ANY page kind (modular, scan,
 * story/ghost, safe patch): ghost backdrops, behind/watermark/frame layers,
 * (near) full-page blocks, and large blocks that other blocks sit on top of.
 */
export function backgroundBlocksOf(page) {
  const blocks = (page && page.blocks) || [];
  const pw = (page && page.w) || 595, ph = (page && page.h) || 842;
  const pageArea = Math.max(1, pw * ph);
  const out = [];
  blocks.forEach((b, i) => {
    if (!b) return;
    if (isGhostLayer(b) || b.behind || b.watermark || b._outerFrame) { out.push(b); return; }
    const r = blockRect(b);
    const area = Math.max(0, r.w) * Math.max(0, r.h);
    const frac = area / pageArea;
    if (frac >= 0.6) { out.push(b); return; }
    if (frac < 0.2) return;
    // a sizeable block that lies under blocks painted later is a backdrop
    const under = blocks.slice(i + 1).some((o) => {
      if (!o || o.id === b.id || isGhostLayer(o) || !overlaps(r, blockRect(o))) return false;
      const q = blockRect(o);
      return q.w * q.h < area * 0.9;
    });
    if (under) out.push(b);
  });
  return out;
}

/** Topmost locked block on a page under a point (for right-click "Kilidi aç"). */
export function lockedBlockAtPoint(page, pt) {
  if (!page || !pt) return null;
  const list = page.blocks || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    if (!isBgLocked(b)) continue;
    const r = blockRect(b);
    if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) return b;
  }
  return null;
}

export function lockedIds(page) {
  return ((page && page.blocks) || []).filter(isBgLocked).map((b) => b.id);
}

/** Document toggle state: active when any block anywhere is locked. */
export function documentBgLockActive(session) {
  return !!(session && (session.pages || []).some((p) => p && (p.blocks || []).some(isBgLocked)));
}

export function documentHasLockTargets(session) {
  return !!(session && (session.pages || []).some((p) => p && p.blocks && (backgroundBlocksOf(p).length || p.blocks.some(isBgLocked))));
}

/** Lock background blocks on every page. Returns how many blocks were newly locked. */
export function lockAllBackgrounds(session) {
  let n = 0;
  for (const p of (session && session.pages) || []) {
    if (!p || !p.blocks) continue;
    for (const b of backgroundBlocksOf(p)) if (!b.bgLocked) { b.bgLocked = true; n++; }
  }
  return n;
}

export function bgLockGroupIds(page, block) {
  if (!block) return [];
  if (!block.bgLockGroup || !page || !Array.isArray(page.blocks)) return [block.id];
  const ids = page.blocks
    .filter((b) => b && b.bgLocked && b.bgLockGroup === block.bgLockGroup)
    .map((b) => b.id);
  return ids.length ? ids : [block.id];
}

/** Unlock every locked block on every page. Returns how many were unlocked. */
export function unlockAllBackgrounds(session) {
  let n = 0;
  for (const p of (session && session.pages) || []) {
    for (const b of (p && p.blocks) || []) if (b && b.bgLocked) { delete b.bgLocked; delete b.bgLockGroup; n++; }
  }
  return n;
}

/** Pin / unpin the given blocks of one page as background. Returns changed count. */
export function setBlocksBgLocked(page, ids, on) {
  const set = new Set(ids || []);
  const all = (page && page.blocks) || [];
  const targets = all.filter((b) => b && set.has(b.id));
  if (on && targets.length) {
    const tRects = targets.map(blockRect);
    for (const o of all) {
      if (!o || set.has(o.id) || o.bgLocked || !(o.behind || o.watermark || o._outerFrame)) continue;
      const r = blockRect(o), oa = Math.max(1, r.w * r.h);
      const coLocated = tRects.some((tr) => {
        const ix = Math.max(0, Math.min(r.x + r.w, tr.x + tr.w) - Math.max(r.x, tr.x));
        const iy = Math.max(0, Math.min(r.y + r.h, tr.y + tr.h) - Math.max(r.y, tr.y));
        return ix * iy >= Math.min(oa, Math.max(1, tr.w * tr.h)) * 0.8;
      });
      if (coLocated) { set.add(o.id); targets.push(o); }
    }
  }
  const grpId = on && targets.length >= 2 ? newId('lg') : null;
  let n = 0;
  for (const b of targets) {
    if (on) {
      if (!b.bgLocked) { b.bgLocked = true; n++; }
      if (grpId) b.bgLockGroup = grpId;
      else delete b.bgLockGroup;
    } else if (b.bgLocked) {
      delete b.bgLocked;
      delete b.bgLockGroup;
      n++;
    }
  }
  return n;
}

/** Drop locked ids from a selection / id list. */
export function withoutLocked(page, ids) {
  if (!page || !ids) return ids ? [...ids] : [];
  const locked = new Set(lockedIds(page));
  if (!locked.size) return [...ids];
  return [...ids].filter((id) => !locked.has(id));
}

// Operations that touch more than one page (one undo step for all of them):
// move blocks to a new page, make room by pushing blocks down (overflow goes
// to a new page), and placing new content near a point with shrink-to-fit.
import { snapshotPage, restorePage } from './history.js';
import * as ops from '../model/blockOps.js';
import { srcIndexOf, isForeign } from '../model/blockState.js';
import { dehydrateBlocks } from './imageStore.js';

// A page whose block model was never prepared is recorded as `null`: restoring
// it puts the page back to "unprepared" (rebuilt from the PDF on next use), so
// content moved onto such a page never survives an undo.
const pageState = (p) => (p.blocks ? snapshotPage(p) : null);
export function snapshotAll(s) {
  return {
    order: s.pages.slice(),
    states: new Map(s.pages.map((p) => [p.id, pageState(p)])),
    pageNums: s.pageNums ? { ...s.pageNums } : null,
    oldPageNumsAsked: !!s.oldPageNumsAsked,
  };
}
// Lazy variant for single-page operations that may spill onto other pages:
// only pages passed to touch() (BEFORE they are prepared or changed) are recorded.
export function snapshotLazy(s, pages = []) {
  const snap = { order: s.pages.slice(), states: new Map(), pageNums: s.pageNums ? { ...s.pageNums } : null, oldPageNumsAsked: !!s.oldPageNumsAsked };
  snap.touch = (p) => { if (p && !snap.states.has(p.id)) snap.states.set(p.id, pageState(p)); };
  pages.forEach(snap.touch);
  return snap;
}
// the "after" counterpart of a lazy snapshot: same page ids (+ pages added since)
export function snapshotLike(s, before) {
  const ids = new Set(before.states.keys());
  for (const p of s.pages) if (!before.order.includes(p)) ids.add(p.id);
  const byId = new Map(s.pages.concat(before.order).map((p) => [p.id, p]));
  const states = new Map();
  for (const id of ids) { const p = byId.get(id); if (p) states.set(id, pageState(p)); }
  return { order: s.pages.slice(), states, pageNums: s.pageNums ? { ...s.pageNums } : null, oldPageNumsAsked: !!s.oldPageNumsAsked };
}
export function restoreAll(s, snap) {
  const byId = new Map(s.pages.concat(snap.order).map((p) => [p.id, p]));
  s.pages = snap.order.slice();
  for (const [id, st] of snap.states) {
    const p = byId.get(id);
    if (!p) continue;
    if (st) restorePage(p, st);
    else if (p.blocks) { p.blocks = null; p.initial = undefined; p.deleted = []; p.erase = []; p.keepOriginal = []; p.whiteBg = false; p.hideWatermark = false; p.version = (p.version || 0) + 1; }
  }
  if ('pageNums' in snap) s.pageNums = snap.pageNums ? { ...snap.pageNums } : null;
  if ('oldPageNumsAsked' in snap) s.oldPageNumsAsked = !!snap.oldPageNumsAsked;
}
// true when two snapshots describe the same document state
// (an unprepared page equals the same page freshly prepared and untouched)
export function sameSnap(s, a, b) {
  if (a.order.length !== b.order.length || a.order.some((p, i) => p !== b.order[i])) return false;
  if (JSON.stringify(a.pageNums) !== JSON.stringify(b.pageNums)) return false;
  const byId = new Map(s.pages.concat(a.order, b.order).map((p) => [p.id, p]));
  const ids = new Set([...a.states.keys(), ...b.states.keys()]);
  for (const id of ids) {
    let x = a.states.get(id), y = b.states.get(id);
    if (x === undefined || y === undefined) continue;
    const p = byId.get(id);
    if (x === null && y === null) continue;
    if (x === null) x = p && p.initial; if (y === null) y = p && p.initial;
    if (JSON.stringify(x) !== JSON.stringify(y)) return false;
  }
  return true;
}
// notify views about a restored / changed set of pages
export function emitSnap(C, snap, orderChanged = true) {
  if (orderChanged) C.bus.emit('pages:changed');
  for (const id of snap.states.keys()) { const p = C.s.pageById(id); if (p) C.bus.emit('page:changed', p); }
}
// run fn(); record one history entry covering every page it changed
export function commitMulti(C, label, fn) {
  const s = C.s;
  const before = snapshotAll(s);
  let r;
  try { r = fn(); } catch (e) { restoreAll(s, before); throw e; }
  if (r === false || r === null || r === undefined) { restoreAll(s, before); C.bus.emit('pages:changed'); return r; }
  for (const p of s.pages) dehydrateBlocks(p.blocks);
  const after = snapshotAll(s);
  if (sameSnap(s, before, after)) { C.bus.emit('pages:changed'); return r; }
  s.history.push({ type: 'multi', before, after, label });
  s.dirty = true;
  for (const p of s.pages) if (p.blocks) p.version = (p.version || 0) + 1;
  C.bus.emit('pages:changed');
  for (const p of s.pages) if (p.blocks) C.bus.emit('page:changed', p);
  C.bus.emit('history');
  return r;
}

export function newBlankPage(s, ref) {
  const pg = { id: ops.newId('pg'), srcIndex: null, w: ref.w, h: ref.h, blocks: [], deleted: [], erase: [], whiteBg: false, version: 0 };
  pg.initial = snapshotPage(pg);
  return pg;
}
const topMargin = (page) => {
  const ys = (page.blocks || []).filter((b) => !ops.isPinned(page, b)).map((b) => b.y);
  return Math.max(24, Math.min(60, ys.length ? Math.min(...ys) : 50));
};

// Take blocks off `page` (leaving their area empty) and return them ready for another page.
export function detach(page, bs) {
  for (const b of bs) {
    if (!isForeign(b)) for (const p of b.parts) if (p.src && !p.addedText && !p.addedTable) page.deleted.push({ x: p.src.x, y: p.src.y, w: p.src.w, h: p.src.h });
    b.from = srcIndexOf(page, b);
    if (b.from === null) delete b.from; // blank-page content (inserted items) needs no source
  }
  const set = new Set(bs.map((b) => b.id));
  page.blocks = page.blocks.filter((b) => !set.has(b.id));
  return bs;
}

// Push everything at or below y down by dy; blocks that no longer fit move
// (in reading order) to a new page inserted after this one.
export function pushDown(s, page, y, dy, ignore = new Set()) {
  const movers = page.blocks.filter((b) => !ignore.has(b.id) && b.y >= y - 0.5 && !ops.isPinned(page, b)).sort((a, b) => a.y - b.y);
  const bottom = page.h - Math.max(24, page.h * 0.07);
  const overflow = [];
  for (const b of movers) {
    const r = ops.blockRect(b);
    if (r.y + dy + r.h > bottom) overflow.push(b); else b.y += dy;
  }
  if (!overflow.length) return null;
  const np = newBlankPage(s, page);
  s.pages.splice(s.pages.indexOf(page) + 1, 0, np);
  const top = Math.min(...overflow.map((b) => b.y));
  const m = topMargin(page);
  detach(page, overflow).forEach((b) => { b.y = b.y - top + m; np.blocks.push(b); });
  return np;
}

// Best free spot near `pref` (page coords), shrinking down to `minS`.
export function bestSpot(page, block, pref, minS = 0.6) {
  let best = null;
  for (let s = 1; s >= minS - 1e-9; s -= 0.1) {
    const w = block.bw * s, h = block.bh * s;
    const m = 18;
    for (let y = m; y + h <= page.h - m; y += 4) {
      for (let x = m; x + w <= page.w - m; x += 4) {
        if (ops.collides(page, block, { x, y, s })) continue;
        const d = Math.hypot(Math.max(0, x - pref.x, pref.x - (x + w)) * 0.5, y - pref.y) + (1 - s) * 260;
        if (!best || d < best.d) best = { x, y, s, d };
      }
    }
    if (best && best.d < 60 + (1 - s) * 260) break;
  }
  return best;
}

// Insert a new block near pref; if nothing fits, open room below pref (overflow to a new page).
export function insertNear(C, page, block, pref, exact = false) {
  return commitMulti(C, 'insert', () => {
    C.s.ensurePage(page);
    if (block.free) {
      // floating objects: an empty spot near the point if there is one, else on top
      let spot = null;
      if (!exact) { block.free = false; spot = bestSpot(page, block, pref, 1); block.free = true; }
      if (!spot) {
        const k = Math.min(1, (page.w - 8) / block.bw, (page.h - 8) / block.bh);
        spot = { x: Math.max(4, Math.min(pref.x, page.w - block.bw * k - 4)), y: Math.max(4, Math.min(pref.y, page.h - block.bh * k - 4)), s: k };
      }
      block.x = spot.x; block.y = spot.y; block.s = spot.s;
      page.blocks.push(block);
      return block.id;
    }
    let spot = bestSpot(page, block, pref);
    if (!spot) {
      const y = Math.max(18, Math.min(pref.y, page.h - block.bh - 30));
      const below = page.blocks.filter((b) => b.y >= y - 0.5 && !ops.isPinned(page, b));
      const yTop = below.length ? Math.min(...below.map((b) => b.y)) : y;
      pushDown(C.s, page, yTop, block.bh + 6);
      spot = bestSpot(page, block, { x: pref.x, y: yTop }, 1) || bestSpot(page, block, pref, 0.3);
      if (!spot) return false;
    }
    block.x = spot.x; block.y = spot.y; block.s = spot.s;
    page.blocks.push(block);
    return block.id;
  });
}

// "Önceki sayfa" / "Sonraki sayfa": strict single-page Magnet-style compaction.
// Next page places strictly at TOP; Previous page places strictly at BOTTOM
// (never jumping into middle holes or beside unrelated rows). If compacting the
// target page's horizontal row bands down to 12pt gaps still cannot fit, a new
// blank page is inserted automatically in one undoable step.
const COMPACT_GAP = 12;
const isTallThinRule = (page, b) => {
  const r = ops.blockRect(b);
  return r.w <= 12 && r.h > (page.h || 842) * 0.45;
};
// True geometric header/footer pins only (never exclude normal `b.free` content blocks
// such as Story Mode, Serbest Akış-dragged, inserted, or overlay blocks).
const isHeaderFooterPin = (page, b) => {
  if (!b || b.behind || b.watermark || b._outerFrame || b._ghostBg || b._cleanBg || b._autoPadFill || b.bgLocked) return false;
  const r = ops.blockRect(b);
  return (r.y > page.h * 0.9 && r.h < page.h * 0.07) || (r.y + r.h < page.h * 0.06);
};
const isBgChrome = (page, b) => !b || !!(b.behind || b.watermark || b._outerFrame || b._ghostBg || b._cleanBg || b._autoPadFill || b.bgLocked || isHeaderFooterPin(page, b) || isTallThinRule(page, b));
const contentBlocks = (page) => (page.blocks || []).filter((b) => !isBgChrome(page, b));
function marginsOf(page, refPage = null) {
  const cb = contentBlocks(page).map(ops.blockRect);
  const pins = (page.blocks || []).filter((b) => isHeaderFooterPin(page, b)).map(ops.blockRect);
  const widePins = pins.filter((r) => r.w > (page.w || 595) * 0.45);
  const hdrBot = Math.max(0, ...widePins.filter((r) => r.y + r.h < page.h * 0.12).map((r) => r.y + r.h + 6));
  const ftrTop = Math.min(page.h, ...widePins.filter((r) => r.y > page.h * 0.6).map((r) => r.y - 6));
  const top = Math.max(24, hdrBot, cb.length ? Math.min(52, Math.min(...cb.map((r) => r.y))) : (refPage ? topMargin(refPage) : 40));
  const bot = Math.min(ftrTop, page.h - 24);
  const left = cb.length ? Math.max(18, Math.min(48, Math.min(...cb.map((r) => r.x)))) : 36;
  const right = cb.length ? Math.max(18, Math.min(48, page.w - Math.max(...cb.map((r) => r.x + r.w)))) : 36;
  return { top, bot, left, right, hdrBot, ftrTop, pins };
}
function rowBandsOf(cb) {
  const sorted = cb.slice().sort((a, b) => ops.blockRect(a).y - ops.blockRect(b).y || ops.blockRect(a).x - ops.blockRect(b).x);
  const rows = [];
  for (const blk of sorted) {
    const r = ops.blockRect(blk);
    const ry0 = r.y, ry1 = r.y + r.h;
    const last = rows[rows.length - 1];
    if (last && ry0 < last.y1 - 1) {
      last.blocks.push(blk);
      last.y0 = Math.min(last.y0, ry0);
      last.y1 = Math.max(last.y1, ry1);
    } else {
      rows.push({ y0: ry0, y1: ry1, blocks: [blk] });
    }
  }
  return rows;
}
function groupBox(bs) {
  const rs = bs.map(ops.blockRect);
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
}
function putGroup(target, bs, gx, gy) {
  const g = groupBox(bs);
  const dx = gx - g.x, dy = gy - g.y;
  bs.forEach((b) => { b.x += dx; b.y += dy; target.blocks.push(b); });
}
function clampX(origX, gw, target, m) {
  const maxX = Math.max(m.left, target.w - m.right - gw);
  return Math.max(m.left, Math.min(origX, maxX));
}

function hitsPinAt(pins, blk, dy) {
  if (!pins.length) return false;
  const r = ops.blockRect(blk);
  const y0 = r.y + dy, y1 = y0 + r.h;
  for (const p of pins) {
    if (r.x < p.x + p.w - 0.5 && r.x + r.w > p.x + 0.5 && y0 < p.y + p.h + 4 && y1 > p.y - 4) return true;
  }
  return false;
}
function groupHitsPinAt(pins, bs, g, gx, gy) {
  if (!pins.length) return false;
  const dx = gx - g.x, dy = gy - g.y;
  return bs.some((b) => {
    const r = ops.blockRect(b);
    const x0 = r.x + dx, x1 = x0 + r.w, y0 = r.y + dy, y1 = y0 + r.h;
    return pins.some((p) => x0 < p.x + p.w - 0.5 && x1 > p.x + 0.5 && y0 < p.y + p.h + 4 && y1 > p.y - 4);
  });
}

// Strict NEXT-page fit: ONLY at the top of `target` (never in middle holes).
// Compacts `target`'s horizontal row bands downward preserving <=12pt gaps and closing >12pt gaps to 12pt.
export function tryPlaceNext(target, bs, srcPage = null) {
  const m = marginsOf(target, srcPage);
  const g = groupBox(bs);
  const cb = contentBlocks(target);
  const pins = m.pins;
  const prefX = clampX(g.x, g.w, target, m);
  // Narrow top header pins overlapping the incoming block's X span push topLim down only for that X span.
  const narrowTopClear = Math.max(0, ...pins
    .filter((p) => p.y + p.h < target.h * 0.12 && prefX < p.x + p.w - 0.5 && prefX + g.w > p.x + 0.5)
    .map((p) => p.y + p.h + 6));
  const topLim = Math.max(24, m.hdrBot, narrowTopClear);
  if (!cb.length) {
    const y0 = Math.max(topLim, m.top);
    if (y0 + g.h > m.bot + 0.5 || groupHitsPinAt(pins, bs, g, prefX, y0)) {
      if (topLim + g.h > m.bot + 0.5 || groupHitsPinAt(pins, bs, g, prefX, topLim)) return null;
      putGroup(target, bs, prefX, topLim);
      return { compacted: false };
    }
    putGroup(target, bs, prefX, y0);
    return { compacted: false };
  }
  const rows = rowBandsOf(cb);
  const topY = rows[0].y0;
  const lastRow = rows[rows.length - 1];
  const effTop = Math.min(topLim, Math.max(14, topY));
  const effBot = Math.max(m.bot, Math.min(target.h - 14, lastRow.y1));
  if (g.h > (effBot - effTop) + 0.5) return null;
  // 1) Direct fit strictly above top-most row without moving anything
  if (topY - COMPACT_GAP - g.h >= topLim - 0.5) {
    const gy = Math.max(topLim, Math.min(m.top, topY - COMPACT_GAP - g.h));
    if (!groupHitsPinAt(pins, bs, g, prefX, gy)) {
      putGroup(target, bs, prefX, gy);
      return { compacted: false };
    }
  }
  // 2) Magnet-compact rows downward from top (prefer page top margin, then topLim, then effTop)
  const starts = [];
  for (const cand of [Math.max(topLim, Math.min(m.top, topY)), topLim, effTop]) {
    if (!starts.some((v) => Math.abs(v - cand) < 0.5)) starts.push(cand);
  }
  for (const yPlace of starts) {
    if (groupHitsPinAt(pins, bs, g, prefX, yPlace)) continue;
    const shifts = new Array(rows.length).fill(0);
    let prevNewBot = yPlace + g.h;
    let valid = prevNewBot <= effBot + 0.5;
    for (let i = 0; i < rows.length && valid; i++) {
      const row = rows[i];
      const origGap = i === 0 ? (row.y0 - yPlace) : (row.y0 - rows[i - 1].y1);
      const minGap = i === 0 ? COMPACT_GAP : (origGap <= COMPACT_GAP ? origGap : COMPACT_GAP);
      const sdy = Math.max(0, (prevNewBot + minGap) - row.y0);
      shifts[i] = sdy;
      prevNewBot = row.y1 + sdy;
      if (sdy > 0.01) {
        if (prevNewBot > effBot + 0.5) { valid = false; break; }
        if (row.blocks.some((b) => hitsPinAt(pins, b, sdy))) { valid = false; break; }
      }
    }
    if (valid) {
      for (let i = 0; i < rows.length; i++) {
        if (shifts[i] > 0.01) rows[i].blocks.forEach((b) => { b.y += shifts[i]; });
      }
      putGroup(target, bs, prefX, yPlace);
      return { compacted: shifts.some((d) => d > 0.01) };
    }
  }
  return null;
}

// Strict PREVIOUS-page fit: ONLY at the bottom of `target` (never in middle holes).
// Compacts `target`'s horizontal row bands upward preserving <=12pt gaps and closing >12pt gaps to 12pt.
export function tryPlacePrev(target, bs, srcPage = null) {
  const m = marginsOf(target, srcPage);
  const g = groupBox(bs);
  const cb = contentBlocks(target);
  const pins = m.pins;
  const prefX = clampX(g.x, g.w, target, m);
  const topLim = Math.max(24, m.hdrBot);
  const narrowBotClear = Math.min(target.h, ...pins
    .filter((p) => p.y > target.h * 0.6 && prefX < p.x + p.w - 0.5 && prefX + g.w > p.x + 0.5)
    .map((p) => p.y - 6));
  if (!cb.length) {
    const botCap = Math.min(m.bot, narrowBotClear);
    if (g.h > (botCap - topLim) + 0.5) return null;
    putGroup(target, bs, prefX, Math.max(topLim, m.top));
    return { compacted: false };
  }
  const rows = rowBandsOf(cb);
  const lastRow = rows[rows.length - 1];
  const botY = lastRow.y1;
  const effTop = Math.min(topLim, Math.max(14, rows[0].y0));
  const effBot = Math.min(narrowBotClear, Math.max(m.bot, Math.min(target.h - 14, botY)));
  if (g.h > (effBot - effTop) + 0.5) return null;
  // 1) Direct fit strictly below bottom-most row without moving anything
  if (botY + COMPACT_GAP + g.h <= effBot + 0.5 && !groupHitsPinAt(pins, bs, g, prefX, botY + COMPACT_GAP)) {
    putGroup(target, bs, prefX, botY + COMPACT_GAP);
    return { compacted: false };
  }
  // 2) Magnet-compact rows upward from bottom (closing >12pt gaps down to 12pt, keeping <=12pt gaps exact)
  const targetLastBot = effBot - g.h - COMPACT_GAP;
  const shifts = new Array(rows.length).fill(0);
  let nextNewTop = targetLastBot;
  let valid = true;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const origGap = i === rows.length - 1 ? COMPACT_GAP : (rows[i + 1].y0 - row.y1);
    const reqY1 = i === rows.length - 1
      ? targetLastBot
      : nextNewTop - (origGap <= COMPACT_GAP ? origGap : COMPACT_GAP);
    const sdy = Math.min(0, reqY1 - row.y1);
    shifts[i] = sdy;
    nextNewTop = row.y0 + sdy;
    if (sdy < -0.01) {
      if (nextNewTop < effTop - 0.5) { valid = false; break; }
      if (row.blocks.some((b) => hitsPinAt(pins, b, sdy))) { valid = false; break; }
    }
  }
  const newBotY = lastRow.y1 + shifts[rows.length - 1];
  if (!valid || newBotY + COMPACT_GAP + g.h > effBot + 0.5 || groupHitsPinAt(pins, bs, g, prefX, newBotY + COMPACT_GAP)) return null;
  for (let i = 0; i < rows.length; i++) {
    if (shifts[i] < -0.01) rows[i].blocks.forEach((b) => { b.y += shifts[i]; });
  }
  putGroup(target, bs, prefX, newBotY + COMPACT_GAP);
  return { compacted: shifts.some((d) => d < -0.01) };
}

function moveToNewBlank(C, page, ids, insertIdx, label) {
  const s = C.s;
  let np = null;
  commitMulti(C, label, () => {
    const bs = page.blocks.filter((b) => ids.includes(b.id)).sort((a, b) => a.y - b.y || a.x - b.x);
    np = newBlankPage(s, page);
    s.pages.splice(insertIdx, 0, np);
    const m = topMargin(page);
    const top = Math.min(...bs.map((b) => ops.blockRect(b).y));
    detach(page, bs).forEach((b) => { b.y = b.y - top + m; np.blocks.push(b); });
    return np;
  });
  return { ok: true, page: np, blanked: true, compacted: false };
}

export function movePageAdjacent(C, page, ids, dir, mode = 'auto') {
  const s = C.s;
  const srcBs = page.blocks.filter((b) => ids.includes(b.id)).sort((a, b) => a.y - b.y || a.x - b.x);
  if (!srcBs.length) return { ok: false, reason: 'none' };
  const idx = s.pages.indexOf(page);
  const label = dir < 0 ? 'toPrevPage' : 'toNextPage';
  if (dir < 0) {
    if (idx <= 0) return { ok: false, reason: 'noSpacePrev' };
    if (mode === 'blank') return moveToNewBlank(C, page, ids, idx, label);
    let target = null, resInfo = null;
    const ok = commitMulti(C, label, () => {
      const prev = s.pages[idx - 1];
      s.ensurePage(prev);
      const bs = page.blocks.filter((b) => ids.includes(b.id)).sort((a, b) => a.y - b.y || a.x - b.x);
      detach(page, bs);
      resInfo = tryPlacePrev(prev, bs, page);
      if (!resInfo) return false;
      target = prev; return prev;
    });
    if (ok) return { ok: true, page: target, compacted: !!resInfo?.compacted, blanked: false };
    return moveToNewBlank(C, page, ids, idx, label);
  }
  if (mode === 'blank' || idx + 1 >= s.pages.length) {
    return moveToNewBlank(C, page, ids, idx + 1, label);
  }
  let target = null, resInfo = null;
  const ok = commitMulti(C, label, () => {
    const next = s.pages[idx + 1];
    s.ensurePage(next);
    const bs = page.blocks.filter((b) => ids.includes(b.id)).sort((a, b) => a.y - b.y || a.x - b.x);
    detach(page, bs);
    resInfo = tryPlaceNext(next, bs, page);
    if (!resInfo) return false;
    target = next; return next;
  });
  if (ok) return { ok: true, page: target, compacted: !!resInfo?.compacted, blanked: false };
  return moveToNewBlank(C, page, ids, idx + 1, label);
}

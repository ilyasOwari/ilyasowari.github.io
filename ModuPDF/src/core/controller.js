// All model mutations go through here: per-page history entries + events.
import { snapshotPage, restorePage } from './history.js';
import * as ops from '../model/blockOps.js';
import * as area from '../model/areaOps.js';
import { alignBlocksOnPage, distributeBlocksOnPage } from '../model/alignOps.js';
import { planMove, applyMovePlan, planMagnetMove, applyResizePlan, applyMultiResizePlan } from '../model/clamp.js';
import { openBlockText, applyBlockText } from './textEdits.js';
import { restoreAll, snapshotLazy, snapshotLike, sameSnap, emitSnap, insertNear, movePageAdjacent, commitMulti, detach } from './pageOps.js';
import { cascadeDown } from './magnetFlow.js';
import { cropBlock } from '../model/cropOps.js';
import { dehydrateBlocks, imageStore, collectSessionImageIds } from './imageStore.js';
import { makeFree, unfree } from './freeOps.js';
import { isFreeFlowOn, isBlockFree } from './freeFlow.js';
import { compactAndFitOnPage } from './crossPageFit.js';
import { punchScanOriginIfNeeded, punchOriginRect, updateScanHoleFill } from '../engines/image/scanRegionOps.js';
import { resolvePostEditCollisions, footprintSnapshot } from '../model/collisions.js';

const SHIELD_LABELS = new Set(['layout', 'edit', 'text', 'move', 'resize', 'insert', 'align', 'unfree']);

const blockSig = (b) => `${b.x},${b.y},${b.bw},${b.bh},${b.s || 1},${b.rot || 0},${b.inserted?.imgId || ''},${(b.parts || []).map((p) => `${p.dw}x${p.dh}:${p.edit ? 1 : 0}`).join(';')}`;
function captureUnpunchedOrigins(page) {
  const map = new Map();
  for (const b of (page && page.blocks) || []) {
    if (b && b._scanOrigin && b._scanOrigin.unpunched) {
      map.set(b.id, { orig: { ...b._scanOrigin }, sig: blockSig(b) });
    }
  }
  return map;
}
function finalizeUnpunchedOrigins(page, map, session) {
  if (!map || !map.size) return;
  for (const [id, prev] of map) {
    const cur = ops.findBlock(page, id);
    if (!cur) { punchOriginRect(page, prev.orig, session); continue; }
    if (cur._scanOrigin && cur._scanOrigin.unpunched && blockSig(cur) !== prev.sig) {
      delete cur._scanOrigin;
      punchOriginRect(page, prev.orig, session);
    }
  }
}

function collectNewScanHoles(page, prevHoleIds) {
  const out = [];
  for (const e of (page && page.erase) || []) {
    if (e && e._scanHoleId && !prevHoleIds.has(e._scanHoleId)) {
      out.push({ holeId: e._scanHoleId, rect: { x: e.x, y: e.y, w: e.w, h: e.h } });
    }
  }
  return out;
}

export class Controller {
  constructor(session, bus) { this.s = session; this.bus = bus; }

  commit(page, label, fn) {
    this.s.ensurePage(page);
    const before = snapshotPage(page);
    const preFoot = footprintSnapshot(page);
    const trackedOrigins = captureUnpunchedOrigins(page);
    const prevHoleIds = new Set((page.erase || []).map((e) => e && e._scanHoleId).filter(Boolean));
    let r;
    try { r = fn(page); } catch (e) { restorePage(page, before); throw e; }
    if (r === false || r === null) { restorePage(page, before); return r; }
    finalizeUnpunchedOrigins(page, trackedOrigins, this.s);
    const punchedHoles = collectNewScanHoles(page, prevHoleIds);
    if (SHIELD_LABELS.has(label)) {
      const selIds = this.s.selection?.pageId === page.id ? this.s.selection.ids : null;
      const actedOnlyFree = (label === 'move' || label === 'resize') && selIds && selIds.size > 0
        && [...selIds].every((id) => isBlockFree(this.s, ops.findBlock(page, id)));
      if (!actedOnlyFree) {
        resolvePostEditCollisions(page, { anchorIds: selIds, before: preFoot });
      }
    }
    dehydrateBlocks(page.blocks); // pictures live in the image store, the model keeps ids
    const after = snapshotPage(page);
    if (JSON.stringify(before) === JSON.stringify(after)) return r;
    this.s.history.push({
      type: 'page',
      pageId: page.id,
      mode: page._pageMode || 'modular',
      modeEpoch: page._modeEpoch || 0,
      before,
      after,
      label,
    });
    this.changed(page);
    if (punchedHoles.length) {
      const last = punchedHoles[punchedHoles.length - 1];
      this.bus.emit('scan:holePunched', { page, holeId: last.holeId, rect: last.rect });
    }
    return r;
  }
  changed(page) {
    page.version = (page.version || 0) + 1;
    this.s.dirty = true;
    this.bus.emit('page:changed', page);
    this.bus.emit('history');
  }
  _canCrossEntry(e, activePage = null) {
    if (!e) return false;
    if (e.type === 'depot') return true;
    const p = activePage || (e.pageId ? this.s.pageById(e.pageId) : null);
    if (p && p._pageMode === 'safePatch') {
      if (e.type === 'page' || e.type === 'multi') {
        return e.pageId === p.id && e.mode === 'safePatch' && (e.modeEpoch || 0) === (p._modeEpoch || 0);
      }
      return false;
    }
    return true;
  }
  undo(activePage = null) {
    const e = this.s.history.undo((top) => this._canCrossEntry(top, activePage));
    if (e) this.apply(e, 'before');
    return !!e;
  }
  redo(activePage = null) {
    const e = this.s.history.redo((top) => this._canCrossEntry(top, activePage));
    if (e) this.apply(e, 'after');
    return !!e;
  }
  apply(e, which) {
    if (e.type === 'depot') {
      if (typeof e.restore === 'function') e.restore(e[which]);
      this.bus.emit('history');
      return;
    }
    if (e.type === 'multi') {
      restoreAll(this.s, e[which]);
      for (const id of (e[which]?.states?.keys() || [])) {
        const pg = this.s.pageById(id);
        if (pg) pg._repaintSeq = (pg._repaintSeq || 0) + 1;
      }
      this.s.selection = { pageId: null, ids: new Set() };
      this.s.dirty = true;
      emitSnap(this, e[which]);
      this.bus.emit('selection');
      this.bus.emit('history');
      return;
    }
    if (e.type === 'pages') {
      this.s.pages = e[which].slice();
      this.s.dirty = true;
      this.bus.emit('pages:changed');
      this.bus.emit('history');
      return;
    }
    const page = this.s.pageById(e.pageId);
    if (!page) return;
    restorePage(page, e[which]);
    page._repaintSeq = (page._repaintSeq || 0) + 1;
    this.s.selection = { pageId: page.id, ids: new Set() };
    this.s.dirty = true;
    this.bus.emit('page:changed', page);
    this.bus.emit('selection');
    this.bus.emit('history');
    this.bus.emit('reveal', page);
  }

  // ---- block operations (return truthy on success) ----
  move(page, ids, dx, dy, plan = null, { allowSpill = false, usePageBottom = false, bypassMagnet = false } = {}) {
    const mag = this.s.magnet === true && !bypassMagnet;
    const freeFlow = isFreeFlowOn(this.s);
    const effFree = (b) => isBlockFree(this.s, b);
    const set = new Set(ids);
    const mv = (page.blocks || []).filter((b) => set.has(b.id));
    if (!mag || !mv.length || mv.some(effFree)) {
      return this.commit(page, 'move', (p) => {
        for (const b of p.blocks || []) if (set.has(b.id)) punchScanOriginIfNeeded(p, b, this.s);
        const opts = freeFlow ? { forceFree: mv.length > 0 && mv.every(effFree), isFree: effFree } : null;
        return applyMovePlan(p, ids, plan || planMove(p, ids, dx, dy, opts));
      });
    }
    const canSpill = !!(allowSpill || this.s.lockPage);
    return this.flowCommit(page, 'move', (p, touch) => {
      const pPlan = plan || planMagnetMove(p, ids, dx, dy, { lockPage: canSpill, isFree: freeFlow ? effFree : null });
      if (canSpill && pPlan && pPlan.spillCutY != null) {
        cascadeDown(this.s, p, touch, { usePageBottom: true, spillCutY: pPlan.spillCutY, excludeIds: ids });
        const selfPlan = { dx: pPlan.dx, dy: pPlan.dy, clamped: pPlan.clamped, shifts: new Map() };
        applyMovePlan(p, ids, selfPlan);
        return pPlan.clamped ? 'clamped' : true;
      }
      const r = applyMovePlan(p, ids, pPlan);
      if (!r) return false;
      if (canSpill && (pPlan.dy > 0.5 || pPlan.hitBottom)) {
        cascadeDown(this.s, p, touch, { usePageBottom, excludeIds: ids });
      }
      return r;
    });
  }
  moveAcrossPages(fromPage, toPage, ids, deltaX, deltaY) {
    if (!fromPage || !toPage || fromPage === toPage || !ids.length) return false;
    const set = new Set(ids);
    const mag = this.s.magnet === true;
    return commitMulti(this, 'move', () => {
      this.s.ensurePage(fromPage); this.s.ensurePage(toPage);
      const bs = fromPage.blocks.filter((b) => set.has(b.id));
      if (!bs.length) return false;
      const oldRects = bs.map(ops.blockRect);
      const cand = bs.map((b) => {
        const r = ops.blockRect(b);
        return { b, x: Math.max(4, Math.min(toPage.w - r.w - 4, b.x + deltaX)), y: Math.max(4, Math.min(toPage.h - r.h - 4, b.y + deltaY)) };
      });
      const allFreeCross = bs.every((b) => isBlockFree(this.s, b));
      const fitsAt = (dx, dy) => allFreeCross || cand.every(({ b, x, y }) => !ops.collides(toPage, b, { x: x + dx, y: y + dy, s: b.s }, set));
      let adjX = 0, adjY = 0;
      if (!fitsAt(0, 0)) {
        // search nearby free spot on target page without overlapping; if tight, compact movable rows first
        let found = null;
        for (let r = 4; r <= 120 && !found; r += 4) {
          for (let k = 0; k < 24; k++) {
            const a = (k / 24) * Math.PI * 2;
            const ox = Math.cos(a) * r, oy = Math.sin(a) * r;
            if (fitsAt(ox, oy)) { found = [ox, oy]; break; }
          }
        }
        if (found) {
          adjX = found[0]; adjY = found[1];
        } else if (!compactAndFitOnPage(toPage, bs, cand, set)) {
          return false;
        }
      }
      for (const b of bs) punchScanOriginIfNeeded(fromPage, b, this.s);
      detach(fromPage, bs);
      cand.forEach(({ b, x, y }) => { b.x = x + adjX; b.y = y + adjY; toPage.blocks.push(b); });
      return true;
    });
  }
  nudge(page, ids, dx, dy) {
    const set = new Set(ids);
    return this.commit(page, 'move', (p) => {
      for (const b of p.blocks || []) if (set.has(b.id)) punchScanOriginIfNeeded(p, b, this.s);
      return !!ops.moveClamped(p, ids, dx, dy);
    });
  }
  resize(page, plan) {
    const mag = this.s.magnet === true;
    const fn = (p) => {
      const blk = plan && plan.id ? ops.findBlock(p, plan.id) : null;
      if (blk) punchScanOriginIfNeeded(p, blk, this.s);
      return applyResizePlan(p, plan, mag);
    };
    return this.commit(page, 'resize', fn);
  }
  resizeMulti(page, plan) {
    return this.commit(page, 'resize', (p) => {
      for (const it of (plan && plan.items) || []) {
        const blk = ops.findBlock(p, it.id);
        if (blk) punchScanOriginIfNeeded(p, blk, this.s);
      }
      return applyMultiResizePlan(p, plan);
    });
  }
  remove(page, ids) {
    const set = new Set(ids);
    const fn = (p) => {
      for (const b of (p.blocks || []).slice()) if (set.has(b.id)) punchScanOriginIfNeeded(p, b, this.s);
      return ops.deleteBlocks(p, ids, { compact: false });
    };
    return this.commit(page, 'delete', fn);
  }
  // a change with the magnet on: the page change, then rows from the following
  // pages flow up into the freed room; all of it is ONE undo step
  // a change with the magnet on: the page change, then (with "Sayfalar arası
  // geçiş") rows flow between pages. Every page it touches, and pages it adds,
  // go into ONE undo step; nothing is recorded when nothing changed.
  flowCommit(page, label, fn, opts = {}) {
    const s = this.s;
    const before = snapshotLazy(s, [page]);
    s.ensurePage(page);
    const preFoot = footprintSnapshot(page);
    const trackedOrigins = captureUnpunchedOrigins(page);
    const prevHoleIds = new Set((page.erase || []).map((e) => e && e._scanHoleId).filter(Boolean));
    let r;
    try {
      r = fn(page, before.touch);
      if (r !== false && r !== null) {
        finalizeUnpunchedOrigins(page, trackedOrigins, s);
        if (SHIELD_LABELS.has(label)) {
          resolvePostEditCollisions(page, { anchorIds: s.selection?.pageId === page.id ? s.selection.ids : null, before: preFoot });
        }
      }
    } catch (e) { restoreAll(s, before); emitSnap(this, before); throw e; }
    if (r === false || r === null) {
      const orderChanged = s.pages.length !== before.order.length || s.pages.some((p, i) => p !== before.order[i]);
      restoreAll(s, before);
      if (orderChanged) emitSnap(this, before);
      return r;
    }
    const punchedHoles = collectNewScanHoles(page, prevHoleIds);
    for (const id of before.states.keys()) { const p = s.pageById(id); if (p) dehydrateBlocks(p.blocks); }
    const after = snapshotLike(s, before);
    if (sameSnap(s, before, after)) return r;
    const orderChanged = after.order.length !== before.order.length || after.order.some((p, i) => p !== before.order[i]);
    delete before.touch;
    s.history.push({
      type: 'multi',
      pageId: page.id,
      mode: page._pageMode || 'modular',
      modeEpoch: page._modeEpoch || 0,
      before,
      after,
      label,
    });
    s.dirty = true;
    for (const id of after.states.keys()) { const p = s.pageById(id); if (p) p.version = (p.version || 0) + 1; }
    emitSnap(this, after, orderChanged);
    this.bus.emit('history');
    if (punchedHoles.length) {
      const last = punchedHoles[punchedHoles.length - 1];
      this.bus.emit('scan:holePunched', { page, holeId: last.holeId, rect: last.rect });
    }
    return r;
  }
  swap(page, id, dir) {
    let res;
    this.commit(page, 'swap', (p) => { res = ops.swapDirection(p, id, dir); return res === 'swapped'; });
    return res;
  }
  align(page, ids, mode) {
    let res;
    this.commit(page, 'align', (p) => { res = alignBlocksOnPage(p, ids, mode); return res === true; });
    return res;
  }
  distribute(page, ids, axis) {
    let res;
    this.commit(page, 'align', (p) => { res = distributeBlocksOnPage(p, ids, axis); return res === true; });
    return res;
  }
  merge(page, ids) { return this.commit(page, 'merge', (p) => ops.mergeBlocks(p, ids)); }
  ungroup(page, id) { return this.commit(page, 'ungroup', (p) => ops.ungroupBlock(p, id)); }
  setBg(page, ids, mode) { return this.commit(page, 'bg', (p) => { ops.setBackground(p, ids, mode); return true; }); }
  reorderLayer(page, ids, dir) { return this.commit(page, 'layer', (p) => ops.reorderBlocksLayer(p, ids, dir)); }
  setWhiteBg(page, on) { return this.commit(page, 'whitebg', (p) => { p.whiteBg = !!on; return true; }); }
  split(page, rect) {
    let res;
    this.commit(page, 'split', (p) => { res = area.splitArea(p, rect, this.s); return res.ok; });
    return res;
  }
  erase(page, rect) { return this.commit(page, 'erase', (p) => area.eraseArea(p, rect, 'white', null, this.s)); }
  cover(page, rect, fill) { return this.commit(page, 'cover', (p) => area.coverArea(p, rect, fill, this.s)); }
  setScanHoleFill(page, holeId, fill) { return this.commit(page, 'cover', (p) => updateScanHoleFill(p, holeId, fill)); }
  crop(page, id, rect) { return this.commit(page, 'crop', (p) => { const blk = ops.findBlock(p, id); if (blk) punchScanOriginIfNeeded(p, blk, this.s); return cropBlock(p, id, rect, this.s); }); }
  makeFree(page, id, pt) { let out = null; this.commit(page, 'free', (p) => { out = makeFree(this.s, p, id, pt); return !!out; }); return out; }
  unfree(page, id) { return this.commit(page, 'unfree', (p) => unfree(p, id, this.s)); }
  moveAdjacent(page, ids, dir, mode = 'auto') { return movePageAdjacent(this, page, ids, dir, mode); }
  _pruneImages() {
    const keep = collectSessionImageIds(this.s);
    if (this.s.images) this.s.images.prune(keep);
    if (imageStore() !== this.s.images) imageStore().prune(keep);
  }
  resetPage(page) {
    if (!page.initial) return false;
    const ok = this.commit(page, 'reset', (p) => { restorePage(p, p.initial); return true; });
    if (ok) this._pruneImages();
    return ok;
  }
  moveToNextPage(page, ids, mode = 'auto') { return movePageAdjacent(this, page, ids, 1, mode); }
  insertNear(page, block, pref, exact) { return insertNear(this, page, block, pref, exact); }
  insertBlock(page, block) {
    return this.commit(page, 'insert', (p) => {
      const spot = findFreeSpot(p, block);
      if (!spot) return false;
      block.x = spot.x; block.y = spot.y;
      p.blocks.push(block);
      return block.id;
    });
  }
  addBlankPage(afterId, atIndex = null) {
    const before = this.s.pages.slice();
    const hasAt = Number.isInteger(atIndex);
    const pos = hasAt ? Math.max(0, Math.min(this.s.pages.length, atIndex)) : null;
    const ref = hasAt
      ? (this.s.pages[Math.min(this.s.pages.length - 1, pos)] || this.s.pages[0])
      : (this.s.pageById(afterId) || this.s.pages[this.s.pages.length - 1]);
    const pg = { id: ops.newId('pg'), srcIndex: null, w: ref.w, h: ref.h, blocks: [], deleted: [], erase: [], whiteBg: false, version: 0 };
    pg.initial = snapshotPage(pg);
    if (hasAt) this.s.pages.splice(pos, 0, pg);
    else this.s.pages.splice(this.s.pages.indexOf(ref) + 1, 0, pg);
    this.s.history.push({ type: 'pages', before, after: this.s.pages.slice() });
    this.s.dirty = true;
    this.bus.emit('pages:changed');
    this.bus.emit('history');
    return pg;
  }
  deletePage(id) {
    if (this.s.pages.length <= 1) return false;
    const before = this.s.pages.slice();
    this.s.pages = this.s.pages.filter((p) => p.id !== id);
    this.s.history.push({ type: 'pages', before, after: this.s.pages.slice() });
    this._pruneImages();
    this.s.dirty = true;
    this.bus.emit('pages:changed');
    this.bus.emit('history');
    return true;
  }
  deletePages(ids) {
    const set = new Set(ids || []);
    if (!set.size) return false;
    const after = this.s.pages.filter((p) => !set.has(p.id));
    if (after.length < 1 || after.length === this.s.pages.length) return false;
    const before = this.s.pages.slice();
    this.s.pages = after;
    this.s.history.push({ type: 'pages', before, after: this.s.pages.slice() });
    this._pruneImages();
    this.s.dirty = true;
    this.bus.emit('pages:changed');
    this.bus.emit('history');
    return true;
  }
  reorderPages(orderedIds) {
    if (!Array.isArray(orderedIds) || orderedIds.length !== this.s.pages.length) return false;
    const byId = new Map(this.s.pages.map((p) => [p.id, p]));
    const after = orderedIds.map((id) => byId.get(id)).filter(Boolean);
    if (after.length !== this.s.pages.length) return false;
    if (after.every((p, i) => p === this.s.pages[i])) return false;
    const before = this.s.pages.slice();
    this.s.pages = after;
    this.s.history.push({ type: 'pages', before, after: this.s.pages.slice() });
    this.s.dirty = true;
    this.bus.emit('pages:changed');
    this.bus.emit('history');
    return true;
  }
  insertPagesAt(index, newPages) {
    if (!Array.isArray(newPages) || !newPages.length) return false;
    const before = this.s.pages.slice();
    const pos = Math.max(0, Math.min(this.s.pages.length, Math.floor(Number(index) || 0)));
    this.s.pages.splice(pos, 0, ...newPages);
    this.s.history.push({ type: 'pages', before, after: this.s.pages.slice() });
    this.s.dirty = true;
    this.bus.emit('pages:changed');
    this.bus.emit('history');
    return newPages;
  }
  insertPagesAfter(afterId, newPages) {
    if (!Array.isArray(newPages) || !newPages.length) return false;
    const ref = this.s.pageById(afterId) || this.s.pages[this.s.pages.length - 1];
    const i = ref ? this.s.pages.indexOf(ref) : this.s.pages.length - 1;
    return this.insertPagesAt(i + 1, newPages);
  }

  // ---- text editing (all text groups of a block in one go) ----
  openText(page, blockId) { this.s.ensurePage(page); return openBlockText(this.s, page, blockId); }
  applyText(ctx, results) { return applyBlockText(this, ctx, results); }
  setRotation(page, blockId, deg) {
    let d = Number(deg) || 0;
    while (d > 180) d -= 360;
    while (d <= -180) d += 360;
    d = Math.abs(d) < 0.05 ? 0 : Math.round(d * 10) / 10;
    return this.commit(page, 'rotate', (p) => {
      const b = ops.findBlock(p, blockId);
      if (!b || (b.rot || 0) === d) return false;
      punchScanOriginIfNeeded(p, b, this.s);
      b.rot = d;
      if (Math.abs(d) > 0.1) b.free = true;
      return true;
    });
  }
}

// first free position for a new block: top-down scan with 6pt steps
export function findFreeSpot(page, block, prefer) {
  const w = block.bw * (block.s || 1), h = block.bh * (block.s || 1);
  const tryAt = (x, y) => !ops.collides(page, block, { x, y, s: block.s || 1 });
  if (prefer && tryAt(prefer.x, prefer.y)) return prefer;
  const m = Math.min(36, page.w * 0.06);
  for (let y = m; y + h <= page.h - m / 2; y += 6) {
    for (let x = m; x + w <= page.w - m / 2; x += 6) if (tryAt(x, y)) return { x, y };
  }
  return null;
}


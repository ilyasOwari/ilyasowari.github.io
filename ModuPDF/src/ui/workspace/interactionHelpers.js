import { findScanHoleAt } from '../../engines/image/scanRegionOps.js';
import { openScanFillBar } from './scanFillBar.js';
// Small pure helpers for pointer interactions (kept out of interactions.js: 750-line limit).
import { findBlock, blockRect } from '../../model/blockOps.js';
import { editTargets } from '../../model/blockLinks.js';
import { blockContainsText } from '../mobile/mobileMode.js';
import { canInlineEditBlock, openInlineTextEdit } from './inlineTextEdit.js';

// True when `pt` lies inside an already-selected block's bounds (e.g. the empty
// interior of a selected hollow _outerFrame card) or the union bounds of a 2+ selection,
// so right-clicking there opens the selected block's menu instead of the empty-page menu.
export function inMultiSelectionBounds(page, sel, pt, isGhost) {
  if (!(sel.pageId === page.id && sel.ids.size >= 1)) return false;
  const rects = [...sel.ids].map((id) => findBlock(page, id)).filter((b) => b && !isGhost(b)).map(blockRect);
  if (!rects.length) return false;
  const ux0 = Math.min(...rects.map((r) => r.x)), uy0 = Math.min(...rects.map((r) => r.y));
  const ux1 = Math.max(...rects.map((r) => r.x + r.w)), uy1 = Math.max(...rects.map((r) => r.y + r.h));
  return pt.x >= ux0 && pt.x <= ux1 && pt.y >= uy0 && pt.y <= uy1;
}

// Double-click on the page: opens Düzenle for the hit block (or the whole multi-selection).
export function editOnDoubleClick(view, app, id, pt) {
  const sel = app.session.selection;
  const ids = sel.pageId === view.page.id && sel.ids.has(id) && sel.ids.size > 1 ? [...sel.ids] : [id];
  const hitB = findBlock(view.page, id);
  if (hitB && hitB.inserted && hitB.inserted.type === 'shape') return;
  const targets = editTargets(view.page, ids);
  if (app.isMobileUi && app.isMobileUi() && !targets.some((tid) => blockContainsText(findBlock(view.page, tid)))) return;
  if (ids.length === 1 && targets.length === 1 && canInlineEditBlock(view.page, hitB)) {
    openInlineTextEdit({ view, app, page: view.page, blockId: targets[0], point: pt });
    return;
  }
  app.editArea(view.page, targets, { point: pt });
}

// Mobile touch Tap-to-Select-First helper:
// - Dragging an UNSELECTED block lets native scroll/pinch run; lifting finger without moving (< 10px) selects the block!
export function handleTouchTapToSelect(el, view, app, e, { page, id, toPt }) {
  const pid = e.pointerId, x0 = e.clientX, y0 = e.clientY;
  let moved = false;
  const move = (ev) => {
    if (ev.pointerId !== pid) return;
    if (app._pinchActive || Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) moved = true;
  };
  const cleanup = () => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', end, true);
    window.removeEventListener('pointercancel', end, true);
  };
  const end = (ev) => {
    if (ev.pointerId !== undefined && ev.pointerId !== pid) return;
    cleanup();
    if (ev.type !== 'pointerup' || moved || app._pinchActive) return;
    if (app.floating) app.floating.setAnchor(page.id, toPt(ev));
    app.select(page, [id]);
    // fix197: this selecting tap is the FIRST tap of a double-tap. Selected blocks use
    // touch-action:none, so the browser never fires dblclick for the second tap; without
    // recording it here a real double-tap on an unselected block only selected it.
    app._lastSelTouchTap = { pageId: page.id, id, at: Date.now(), x: Number.isFinite(ev.clientX) ? ev.clientX : x0, y: Number.isFinite(ev.clientY) ? ev.clientY : y0 };
  };
  window.addEventListener('pointermove', move, { capture: true, passive: true });
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}

// Mobile Edit Mode: double-tapping an ALREADY selected block opens Düzenle
// (browsers suppress native dblclick when touch-action: none is active on selected blocks).
export function handleSelectedTouchTap(view, app, id, ev, toPt, downX = null, downY = null) {
  const now = Date.now();
  const x = ev && Number.isFinite(ev.clientX) ? ev.clientX : 0;
  const y = ev && Number.isFinite(ev.clientY) ? ev.clientY : 0;
  // fix197: finger jitter of 3-10 px was treated as a drag and swallowed the tap; a touch
  // that moved less than 10 px (same slack as tap-to-select) still counts as a tap.
  if (Number.isFinite(downX) && Number.isFinite(downY) && Math.hypot(x - downX, y - downY) >= 10) return false;
  const prev = app._lastSelTouchTap;
  if (prev && prev.pageId === view.page.id && prev.id === id && (now - prev.at) <= 420 && Math.hypot(x - prev.x, y - prev.y) <= 28) {
    app._lastSelTouchTap = null;
    app._lastSelTouchEditAt = now;
    editOnDoubleClick(view, app, id, toPt(ev));
    return true;
  }
  app._lastSelTouchTap = { pageId: view.page.id, id, at: now, x, y };
  return false;
}

// Handles touch Tap-to-Select-First on pointerdown; returns true if handled.
export function interceptMobileTouchSelect(el, view, app, e, { page, id, tool, sel, toPt }) {
  if (tool !== 'select' || app.mobileMultiSelect) return false;
  if (e.pointerType === 'touch' && (sel.pageId !== page.id || !sel.ids.has(id))) {
    handleTouchTapToSelect(el, view, app, e, { page, id, toPt });
    return true;
  }
  return false;
}

// Tablet PC-mode touch bridge: synthetic 480ms long-press right-click menu
// (works even when startDrag captures pointer) + reliable touch double-tap to edit.
export function attachTabletPcTouch(el, view, app, { toPt, blockAt, blockOfEl, isGhostBlock, needsOnDemandStory }) {
  let lpTimer = 0, lpPid = null, lpX = 0, lpY = 0, lpMoved = false, lpTarget = null, lpFired = false;
  let lastTap = null;
  const clearLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; } lpPid = null; lpTarget = null; };
  el.addEventListener('pointerdown', (e) => {
    clearLp();
    if (e.pointerType !== 'touch' || (app.isMobileUi && app.isMobileUi()) || app.busy || app._pinchActive) return;
    if (e.target && e.target.closest && e.target.closest('.handle, .shape-pt-handle, [data-multi-handle]')) return;
    lpPid = e.pointerId; lpX = e.clientX; lpY = e.clientY; lpMoved = false; lpTarget = e.target; lpFired = false;
    lpTimer = setTimeout(() => {
      lpTimer = 0;
      if (lpMoved || app._pinchActive || (app.isMobileUi && app.isMobileUi())) return;
      lpFired = true;
      if (typeof app._abortTouchDrag === 'function') app._abortTouchDrag();
      const page = view.page;
      if (needsOnDemandStory(page)) { app.storyQueue.convertOnDemand(page.id); return; }
      app.session.ensurePage(page);
      const pt = toPt({ clientX: lpX, clientY: lpY });
      let bEl = blockOfEl(lpTarget, pt);
      if (!bEl) { const hid = blockAt(pt, { clientX: lpX, clientY: lpY }); if (hid) bEl = view.blockEls.get(hid)?.el || null; }
      const sel = app.session.selection;
      const inMulti = !bEl && inMultiSelectionBounds(page, sel, pt, (b) => isGhostBlock(b, page));
      if (app.floating) app.floating.suppressForCtx = true;
      try {
        if (bEl && (sel.pageId !== page.id || !sel.ids.has(bEl.dataset.blockId))) app.select(page, [bEl.dataset.blockId]);
        if (!bEl && !inMulti && sel.pageId !== page.id) app.select(page, []);
        app._suppressNativeCtxUntil = Date.now() + 500;
        app.showContextMenu(lpX, lpY, page, pt, !!(bEl || inMulti));
      } finally {
        if (app.floating) app.floating.suppressForCtx = false;
      }
    }, 480);
  }, true);
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lpPid) return;
    if (Math.hypot(e.clientX - lpX, e.clientY - lpY) > 8 || app._pinchActive) { lpMoved = true; clearLp(); }
  }, true);
  const onEnd = (e) => {
    const wasTarget = e.pointerId === lpPid;
    const moved = lpMoved, fired = lpFired, x0 = lpX, y0 = lpY;
    clearLp();
    if (!wasTarget || moved || fired || e.type !== 'pointerup') return;
    if (app.session.tool !== 'select' || app._pinchActive || (app.isMobileUi && app.isMobileUi())) return;
    const pt = toPt({ clientX: x0, clientY: y0 });
    const id = blockAt(pt, { clientX: x0, clientY: y0 });
    const now = Date.now();
    if (app._lastSelTouchEditAt && now - app._lastSelTouchEditAt < 450) { lastTap = null; return; }
    if (id && lastTap && lastTap.id === id && (now - lastTap.at) <= 320 && Math.hypot(x0 - lastTap.x, y0 - lastTap.y) <= 18) {
      lastTap = null;
      editOnDoubleClick(view, app, id, pt);
    } else {
      lastTap = id ? { id, at: now, x: x0, y: y0 } : null;
    }
  };
  el.addEventListener('pointerup', onEnd, true);
  el.addEventListener('pointercancel', onEnd, true);
}

// Prevent iOS Safari / Android native scroll while actively dragging or resizing
// an already-selected block with a single finger (2-finger pinch stays unlocked).
export function lockTouchScrollForDrag(el, app) {
  const ws = app && app.workspace && app.workspace.el;
  const prevEl = el && el.style ? el.style.touchAction : '';
  const prevWs = ws && ws.style ? ws.style.touchAction : '';
  if (el && el.style) el.style.touchAction = 'none';
  if (ws && ws.style) ws.style.touchAction = 'none';
  const onTouchMove = (ev) => {
    if (ev.touches && ev.touches.length === 1 && !(app && app._pinchActive)) {
      ev.preventDefault();
    }
  };
  const hasWin = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
  if (hasWin) window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (hasWin) window.removeEventListener('touchmove', onTouchMove, { capture: true });
    if (el && el.style) el.style.touchAction = prevEl;
    if (ws && ws.style) ws.style.touchAction = prevWs;
  };
}

export function isMobileBoxMultiSelect(app) {
  return !!(app && app.mobileMultiSelect && app.mobileMultiMode !== 'tap');
}

export function tryOpenScanHoleAt(app, page, pt) {
  const hole = findScanHoleAt(page, pt);
  if (!hole) return false;
  openScanFillBar(app, page, hole._scanHoleId, hole);
  return true;
}

export function handleMarqueeTapFallback(app, page, hitId, p0) {
  if (isMobileBoxMultiSelect(app)) {
    if (!hitId) return;
    const sel = app.session.selection;
    if (sel.pageId !== page.id) app.select(page, [hitId]);
    else { const ids = new Set(sel.ids); if (ids.has(hitId)) ids.delete(hitId); else ids.add(hitId); app.select(page, [...ids]); }
    return;
  }
  if (!hitId && tryOpenScanHoleAt(app, page, p0)) return;
  if (hitId && app.floating) app.floating.setAnchor(page.id, p0);
  app.select(page, hitId ? [hitId] : []);
}

// fix202: iOS WebKit (Safari & Chrome) fallback double-tap detector. Watches touch pointerdown/up
// in the capture phase on the page, independent of drag / resize / handle paths, and opens the
// inline editor when two quick taps land on the same editable text block.
export function attachMobileDoubleTap(el, view, app, { toPt, blockAt, needsOnDemandStory }) {
  let down = null;
  let last = null;
  const isMob = () => !!(app.isMobileUi && app.isMobileUi());
  const blockIdAt = (ev) => {
    const tEl = ev.target && ev.target.closest ? ev.target.closest('.block[data-block-id]') : null;
    if (tEl && el.contains(tEl)) return tEl.dataset.blockId;
    try { return blockAt(toPt(ev), ev) || null; } catch { return null; }
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !isMob()) return;
    down = { pid: e.pointerId, x: e.clientX, y: e.clientY, at: Date.now(), moved: false };
  }, true);
  el.addEventListener('pointermove', (e) => {
    if (down && e.pointerId === down.pid && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 14) down.moved = true;
  }, true);
  const up = (e) => {
    if (e.pointerType !== 'touch' || !isMob() || !down || e.pointerId !== down.pid) return;
    const d = down; down = null;
    if (app.session.tool !== 'select' || app._pinchActive || app.mobileMultiSelect || app.busy) { last = null; return; }
    const x = Number.isFinite(e.clientX) ? e.clientX : d.x, y = Number.isFinite(e.clientY) ? e.clientY : d.y;
    if (d.moved || Math.hypot(x - d.x, y - d.y) > 14 || Date.now() - d.at > 600) { last = null; return; }
    const pg = view.page;
    if (needsOnDemandStory && needsOnDemandStory(pg)) return;
    const id = blockIdAt({ target: e.target, clientX: x, clientY: y });
    const now = Date.now();
    if (app._lastSelTouchEditAt && now - app._lastSelTouchEditAt < 500) { last = null; return; }
    if (id && last && last.id === id && last.pageId === pg.id && now - last.at <= 480 && Math.hypot(x - last.x, y - last.y) <= 36) {
      last = null;
      app._lastSelTouchTap = null;
      app._lastSelTouchEditAt = now;
      editOnDoubleClick(view, app, id, toPt({ clientX: x, clientY: y }));
      return;
    }
    last = id ? { id, pageId: pg.id, at: now, x, y } : null;
  };
  el.addEventListener('pointerup', up, true);
  el.addEventListener('pointercancel', (e) => {
    // iOS may cancel the pointer when it briefly considers a scroll; still count a still finger as a tap
    if (e.pointerType === 'touch' && down && e.pointerId === down.pid && !down.moved) up(e);
    else if (down && e.pointerId === down.pid) down = null;
  }, true);
}

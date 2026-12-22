// Small pure helpers for pointer interactions (kept out of interactions.js: 750-line limit).
import { findBlock, blockRect } from '../../model/blockOps.js';
import { editTargets } from '../../model/blockLinks.js';
import { blockContainsText } from '../mobile/mobileMode.js';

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
  if (app.isMobileUi && app.isMobileUi() && !blockContainsText(hitB)) return;
  app.editArea(view.page, editTargets(view.page, ids), { point: pt });
}

// Mobile touch Tap-to-Select-First + Browse-Mode double-tap-to-edit helper:
// - In Browse Mode (mobileBrowseMode): single tap does NOT select or drag; double-tap on a block switches to Edit Mode and selects it.
// - In Edit Mode on touch: dragging an UNSELECTED block lets native scroll/pinch run; lifting finger without moving (< 10px) selects the block!
export function handleTouchTapToSelect(el, view, app, e, { page, id, toPt, isBrowse }) {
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
    const now = Date.now();
    if (isBrowse) {
      const prev = app._lastBrowseTap;
      if (prev && prev.pageId === page.id && prev.id === id && (now - prev.at) <= 360 && Math.hypot(x0 - prev.x, y0 - prev.y) <= 24) {
        app._lastBrowseTap = null;
        if (app.mobileShell && app.mobileShell.setBrowseMode) app.mobileShell.setBrowseMode(false);
        else app.mobileBrowseMode = false;
        if (app.floating) app.floating.setAnchor(page.id, toPt(ev));
        app.select(page, [id]);
      } else {
        app._lastBrowseTap = { pageId: page.id, id, at: now, x: x0, y: y0 };
      }
      return;
    }
    if (app.floating) app.floating.setAnchor(page.id, toPt(ev));
    app.select(page, [id]);
  };
  window.addEventListener('pointermove', move, { capture: true, passive: true });
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}

// Handles mobile Browse Mode / Tap-to-Select-First on pointerdown; returns true if handled.
export function interceptMobileTouchSelect(el, view, app, e, { page, id, tool, sel, toPt }) {
  if (tool !== 'select') return false;
  if (app.isMobileUi && app.isMobileUi() && app.mobileBrowseMode) {
    if (e.pointerType === 'touch') handleTouchTapToSelect(el, view, app, e, { page, id, toPt, isBrowse: true });
    return true;
  }
  if (app.mobileMultiSelect) return false;
  if (e.pointerType === 'touch' && (sel.pageId !== page.id || !sel.ids.has(id))) {
    handleTouchTapToSelect(el, view, app, e, { page, id, toPt, isBrowse: false });
    return true;
  }
  return false;
}

// Exits mobile Browse Mode on double-click of a block and selects it; returns true if handled.
export function handleBrowseDblClick(view, app, e, { toPt, blockAt }) {
  if (!(app.isMobileUi && app.isMobileUi() && app.mobileBrowseMode)) return false;
  const id = blockAt(toPt(e), e);
  if (!id) return true;
  if (app.mobileShell && app.mobileShell.setBrowseMode) app.mobileShell.setBrowseMode(false);
  else app.mobileBrowseMode = false;
  app.select(view.page, [id]);
  return true;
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

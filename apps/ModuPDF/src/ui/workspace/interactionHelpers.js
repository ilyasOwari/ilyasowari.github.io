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

// Pointer interactions on a page: select, drag (first press), resize,
// marquee (select / split / erase), double-click edit, context menu.
import { h } from '../common/dom.js';
import { startShapePointDrag, startClosedShapeResize } from './shapeInteractions.js';
import { startTextWidthResize } from './textWidthResize.js';
import { handleCurvedArrowBendEvent } from './shapeBendActions.js';
import { findBlock, blockRect, topBlockAt, isHollowFrameInterior, blockHasPartAt } from '../../model/blockOps.js';
import { Scissors } from './scissors.js';
import { CropTool } from './cropTool.js';
import { FreeShapeCropTool } from './freeShapeCropTool.js';
import { InsertGuide } from './insertGuide.js';
import { planMove, planMagnetMove, planAltGlideDrop, planResize, planMultiResize, previewResize } from '../../model/clamp.js';
import { isFreeFlowOn, isBlockFree } from '../../core/freeFlow.js';
import { computeWorkspaceSnap, verifyActualGuides, computeResizeSnap, verifyResizeGuides, renderWorkspaceGuides } from './snapGuides.js';
import { isFlatScanPage, isFullPageScanBlock, isSafePatchBackdropImage, isSafePatchEmbedded, canExtractGhostRegion, selectBlocksOrCutout, clampRectAgainstCutouts } from '../../engines/image/scanRegionOps.js';
import { smoothLassoPoints, polygonArea } from '../../engines/image/maskCrop.js';
import { blockContainsText } from '../mobile/mobileMode.js';
import { askMagnetOverflow } from '../modals/simpleModals.js';
import { isPendingStoryPage } from './pageViewHelpers.js';
import { closeScanFillBar } from './scanFillBar.js';
import { syncPaintSelToolbar } from './paintSelToolbar.js';
import { inMultiSelectionBounds, editOnDoubleClick, attachTabletPcTouch, interceptMobileTouchSelect, handleSelectedTouchTap, lockTouchScrollForDrag, isMobileBoxMultiSelect, tryOpenScanHoleAt, handleMarqueeTapFallback, attachMobileDoubleTap } from './interactionHelpers.js';
import { openMobilePaintRectAdjust, openMobilePaintLassoAdjust, closeMobilePaintAdjust } from './mobilePaintAdjust.js';
const DRAG_THRESHOLD = 3;
const isGhostBlock = (b, pg = null) => !!(b && (b._cleanBg || b._ghostBg || b.bgLocked || b.watermark || b._safeWatermark || (pg && isSafePatchEmbedded(pg, b)))); // fix130/fix172: locked bg & watermarks click-through

export function attachInteractions(view, app) {
  const el = view.el;
  const scissors = new Scissors(view, app);
  view.scissors = scissors;
  const crop = new CropTool(view, app);
  view.crop = crop;
  const freeCrop = new FreeShapeCropTool(view, app);
  view.freeCrop = freeCrop;
  const insertGuide = new InsertGuide(view, app);
  view.insertGuide = insertGuide;
  const toPt = (e) => { const r = el.getBoundingClientRect(); return { x: (e.clientX - r.left) / view.z, y: (e.clientY - r.top) / view.z }; };
  const isTextOnly = () => !!(app.isTextOnlyActive ? app.isTextOnlyActive() : (app.isMobileUi && app.isMobileUi() && app.textOnlyMode));
  const blockedByTextOnly = (b) => !!(isTextOnly() && b && !b._scanCutout && !blockContainsText(b));
  const blockOfEl = (rawEl, pt = null) => {
    const elB = rawEl && rawEl.closest ? rawEl.closest('.block') : null;
    if (!elB) return null;
    const blk = findBlock(view.page, elB.dataset.blockId);
    if (isGhostBlock(blk) || blockedByTextOnly(blk) || (pt && isHollowFrameInterior(blk, pt))) return null;
    return elB;
  };

  const needsOnDemandStory = (pg) => !!(
    app.storyQueue && app.session && isPendingStoryPage(app.session, pg) && pg.storyPending === true
  );

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || app.busy || app._pinchActive) return;
    app.hideContextMenu();
    if (app.isMobileUi && app.isMobileUi() && app.sidebar && !app.sidebar.collapsed) app.sidebar.setCollapsed(true);
    const page = view.page;
    if (needsOnDemandStory(page)) {
      e.preventDefault();
      app.storyQueue.convertOnDemand(page.id);
      return;
    }
    app.session.ensurePage(page);
    const tool = app.session.tool;
    if (tool === 'insertSpot') { insertGuide.down(e); return; }
    const handle = e.target.closest('.handle');
    const shapeHandleEarly = e.target.closest('.shape-pt-handle');
    const pt = toPt(e);
    let blockEl = (handle || shapeHandleEarly) ? blockOfEl(e.target) : null;
    if (!blockEl && !handle && !shapeHandleEarly) {
      const hitId = blockAt(pt, e);
      if (hitId) blockEl = view.blockEls.get(hitId)?.el || null;
      else blockEl = blockOfEl(e.target, pt);
    }
    if (tool === 'split') { if (!e.target.closest('.sc-label, .sc-bar')) scissors.down(e); return; }
    if (tool === 'crop') {
      if (e.target.closest('.crop-frame,.crop-bar')) return;
      if (blockEl) { app._cropTarget = { pageId: page.id, id: blockEl.dataset.blockId }; crop.start(blockEl.dataset.blockId); } else { crop.cancel(); app._cropTarget = null; if (!app.toolSticky) app.setTool('select'); }
      return;
    }
    if (tool === 'lassoCrop') {
      if (e.target.closest('.fsc-bar')) return;
      let lassoId = blockEl ? blockEl.dataset.blockId : null;
      if (!lassoId && app._cropTarget && app._cropTarget.pageId === page.id) {
        const tb = findBlock(page, app._cropTarget.id);
        if (tb) {
          const tr = blockRect(tb);
          if (pt.x >= tr.x - 14 && pt.x <= tr.x + tr.w + 14 && pt.y >= tr.y - 14 && pt.y <= tr.y + tr.h + 14) lassoId = tb.id;
        }
      }
      if (lassoId) { app._cropTarget = { pageId: page.id, id: lassoId }; freeCrop.downLasso(e, lassoId); } else { freeCrop.cancel(); app._cropTarget = null; if (!app.toolSticky) app.setTool('select'); }
      return;
    }
    if (tool === 'shapeCrop') {
      if (e.target.closest('.fsc-frame,.fsc-bar')) return;
      if (blockEl) { app._cropTarget = { pageId: page.id, id: blockEl.dataset.blockId }; freeCrop.startShape(blockEl.dataset.blockId, app.shapeCropPreset); } else { freeCrop.cancel(); app._cropTarget = null; if (!app.toolSticky) app.setTool('select'); }
      return;
    }
    const sel = app.session.selection;
    const mHandle = e.target.closest('[data-multi-handle]');
    if (tool === 'select' && mHandle && sel.pageId === page.id && sel.ids.size >= 2) {
      startMultiResize(e, [...sel.ids], mHandle.dataset.multiHandle);
      return;
    }
    const isMobPaint = !!(app.isMobileUi && app.isMobileUi() && isFlatScanPage(app.session, page));
    const mobilePaintDraw = isMobPaint && (app._paintSelMode === 'rect' || app._paintSelMode === 'lasso');
    if (tool === 'select' && isMobileBoxMultiSelect(app)) { startMarquee(e, 'select'); return; }
    if (tool === 'select' && !blockEl && (e.pointerType === 'touch' || isMobPaint) && !mobilePaintDraw) {
      if (tryOpenScanHoleAt(app, page, toPt(e))) return;
      if (!app.mobileMultiSelect && sel.ids.size) app.select(null, []);
      return;
    }
    if (tool === 'erase' || tool === 'marquee' || tool === 'cover' || tool === 'scanArea' || tool === 'restoreArea' || !blockEl) { startMarquee(e, tool); return; }
    const id = blockEl.dataset.blockId;
    const hitBlk = findBlock(page, id);
    if (tool === 'select' && hitBlk && (isSafePatchEmbedded(page, hitBlk) || (isSafePatchBackdropImage(app.session, page, hitBlk) && !(sel.pageId === page.id && sel.ids.has(id))))) {
      if ((e.pointerType === 'touch' || isMobPaint) && !mobilePaintDraw) return;
      startMarquee(e, 'select');
      return;
    }
    const shapeHandle = e.target.closest('.shape-pt-handle');
    if (shapeHandle && sel.pageId === page.id && sel.ids.size === 1 && sel.ids.has(id)) {
      if (startShapePointDrag(e, view, app, id, shapeHandle.dataset.shapeHandle, shapeHandle.dataset.bendIndex ?? null)) return;
    }
    if (handle && sel.pageId === page.id && sel.ids.size === 1 && sel.ids.has(id)) {
      if (startClosedShapeResize(e, view, app, id, handle.dataset.handle)) return;
      if (startTextWidthResize(e, view, app, id, handle.dataset.handle)) return;
      startResize(e, id, handle.dataset.handle);
      return;
    }
    if (e.pointerType === 'touch') app._preTouchSel = { at: Date.now(), pageId: sel.pageId, ids: [...sel.ids] };
    if (app.floating) app.floating.setAnchor(page.id, toPt(e));
    if (interceptMobileTouchSelect(el, view, app, e, { page, id, tool, sel, toPt })) return;
    if (app.mobileMultiSelect && tool === 'select') {
      if (sel.pageId !== page.id) app.select(page, [id]);
      else { const ids = new Set(sel.ids); if (ids.has(id)) ids.delete(id); else ids.add(id); app.select(page, [...ids]); }
      return;
    }
    if (e.shiftKey) {
      if (sel.pageId !== page.id) app.select(page, [id]);
      else { const ids = new Set(sel.ids); if (ids.has(id)) ids.delete(id); else ids.add(id); app.select(page, [...ids]); }
      if (!app.session.selection.ids.has(id)) return;
    } else if (e.ctrlKey || e.metaKey) {
      // Defer Ctrl multi-select toggle to pointerup without drag so Ctrl+Drag glides cleanly
      const dragIds = (sel.pageId === page.id && sel.ids.has(id)) ? [...sel.ids] : [id];
      startDrag(e, dragIds, { ctrlClickId: id });
      return;
    } else if (sel.pageId !== page.id || !sel.ids.has(id)) app.select(page, [id]);
    startDrag(e, [...app.session.selection.ids]);
  });
  // Top-most block at pointer (DOM stacking = z tier, not model order).
  const blockAt = (pt, e = null) => {
    if (e && typeof document !== 'undefined' && document.elementsFromPoint) {
      let fallbackId = null;
      for (const n of document.elementsFromPoint(e.clientX, e.clientY)) {
        if (!el.contains(n)) continue;
        const bEl = blockOfEl(n, pt);
        if (!bEl) continue;
        const bid = bEl.dataset.blockId;
        const blk = findBlock(view.page, bid);
        if (blockHasPartAt(blk, pt)) return bid;
        if (!fallbackId) fallbackId = bid;
      }
      if (fallbackId) return fallbackId;
    }
    const hit = topBlockAt(view.page.blocks, pt, (b) => (view.blockEls.get(b.id) || {}).zTier || 0, (b) => isGhostBlock(b, view.page) || blockedByTextOnly(b));
    return hit ? hit.id : null;
  };
  attachTabletPcTouch(el, view, app, { toPt, blockAt, blockOfEl, isGhostBlock, needsOnDemandStory });
  attachMobileDoubleTap(el, view, app, { toPt, blockAt, needsOnDemandStory });
  el.addEventListener('dblclick', (e) => {
    if (app.session.tool !== 'select' || app._pinchActive || app.mobileMultiSelect) return;
    if (handleCurvedArrowBendEvent(e, view, app, 'dblclick')) return;
    const pg = view.page;
    if (needsOnDemandStory(pg)) {
      e.preventDefault();
      app.storyQueue.convertOnDemand(pg.id);
      return;
    }
    const pt = toPt(e);
    const id = blockAt(pt, e);
    if (!id) return;
    editOnDoubleClick(view, app, id, pt);
  });

  el.addEventListener('contextmenu', (e) => {
    if (handleCurvedArrowBendEvent(e, view, app, 'contextmenu')) return;
    e.preventDefault();
    if (app.isMobileUi && app.isMobileUi()) return;
    if (app._suppressNativeCtxUntil && Date.now() < app._suppressNativeCtxUntil) return;
    const page = view.page;
    if (needsOnDemandStory(page)) {
      app.storyQueue.convertOnDemand(page.id);
      return;
    }
    app.session.ensurePage(page);
    const pt = toPt(e);
    let blockEl = blockOfEl(e.target, pt);
    if (!blockEl) {
      const hitId = blockAt(pt, e);
      if (hitId) blockEl = view.blockEls.get(hitId)?.el || null;
    }
    const sel = app.session.selection;
    const inMultiBounds = !blockEl && inMultiSelectionBounds(page, sel, pt, (b) => isGhostBlock(b, page));

    if (app.floating) app.floating.suppressForCtx = true;
    try {
      if (blockEl && (sel.pageId !== page.id || !sel.ids.has(blockEl.dataset.blockId))) app.select(page, [blockEl.dataset.blockId]);
      if (!blockEl && !inMultiBounds && sel.pageId !== page.id) app.select(page, []);
      app.showContextMenu(e.clientX, e.clientY, page, toPt(e), !!(blockEl || inMultiBounds));
    } finally {
      if (app.floating) app.floating.suppressForCtx = false;
    }
  });
  // Shared pointer tracking: ends exactly once (up, cancel, lost capture or
  // Escape); the live preview is updated at most once per animation frame.
  function track(e, { onMove, onEnd }) {
    el.setPointerCapture(e.pointerId);
    const unlockTouch = e.pointerType === 'touch' ? lockTouchScrollForDrag(el, app) : null;
    let last = e, raf = 0, ended = false;
    const frame = () => { raf = 0; onMove(last); };
    const move = (ev) => { if (ev.pointerId !== e.pointerId) return; last = ev; if (!raf) raf = requestAnimationFrame(frame); };
    const finish = (ev, cancelled) => {
      if (ended) return;
      ended = true;
      if (app._abortTouchDrag === abort) app._abortTouchDrag = null;
      if (raf) cancelAnimationFrame(raf); if (unlockTouch) unlockTouch();
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.removeEventListener('lostpointercapture', up); window.removeEventListener('pointerup', up, true); window.removeEventListener('keydown', key, true);
      try { el.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      if (ev && ev.clientX !== undefined && !cancelled) last = ev;
      onEnd(last, cancelled);
    };
    const abort = () => finish(null, true);
    if (e.pointerType === 'touch') app._abortTouchDrag = abort;
    const up = (ev) => { if (ev.pointerId !== undefined && ev.pointerId !== e.pointerId) return; finish(ev.type === 'pointerup' ? ev : null, false); };
    const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); finish(null, true); } };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up); window.addEventListener('pointerup', up, true); window.addEventListener('keydown', key, true);
  }
  const elsOf = (ids) => ids.map((id) => view.blockEls.get(id)).filter(Boolean).map((r) => r.el);

  function startDrag(e, ids, { ctrlClickId = null } = {}) {
    const page = view.page;
    const els = elsOf(ids);
    const x0 = e.clientX, y0 = e.clientY;
    const ws = app.workspace && app.workspace.el;
    const scrollL0 = ws ? ws.scrollLeft : 0, scrollT0 = ws ? ws.scrollTop : 0;
    const viewList = [...app.workspace.views.values()];
    const myViewIdx = viewList.indexOf(view);
    const hasPrevPage = myViewIdx > 0;
    const hasNextPage = myViewIdx >= 0 && myViewIdx < viewList.length - 1;
    let dragging = false, crossFloating = false, lastEv = e, autoScrollRaf = 0;
    app.hideFloating();
    const rawDelta = (ev) => ({
      dx: (ev.clientX - x0) + ((ws ? ws.scrollLeft : 0) - scrollL0),
      dy: (ev.clientY - y0) + ((ws ? ws.scrollTop : 0) - scrollT0),
    });
    const pageUnder = (ev) => {
      for (const v of app.workspace.views.values()) {
        const r = v.el.getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) return v;
      }
      return null;
    };
    const nearestOtherPage = (ev) => {
      const hit = pageUnder(ev);
      if (hit) return hit;
      let best = null, bestScore = Infinity;
      for (const v of app.workspace.views.values()) {
        if (v === view) continue;
        const r = v.el.getBoundingClientRect();
        if (ev.clientX < r.left - 80 || ev.clientX > r.right + 80) continue;
        const dy = ev.clientY < r.top ? r.top - ev.clientY : (ev.clientY > r.bottom ? ev.clientY - r.bottom : 0);
        if (dy > 72) continue;
        const dx = ev.clientX < r.left ? r.left - ev.clientX : (ev.clientX > r.right ? ev.clientX - r.right : 0);
        const sc = dy + dx * 0.25;
        if (sc < bestScore) { bestScore = sc; best = v; }
      }
      return best;
    };
    const bs = ids.map((id) => findBlock(page, id)).filter(Boolean);
    const bRects = bs.map(blockRect);
    const minBy = bRects.length ? Math.min(...bRects.map((r) => r.y)) : 0;
    const maxBy = bRects.length ? Math.max(...bRects.map((r) => r.y + r.h)) : 0;
    const hasGlideKey = (ev = null) => !!(ev && (ev.ctrlKey || ev.metaKey));
    const freeFlow = isFreeFlowOn(app.session), effFree = (b) => isBlockFree(app.session, b);
    const magnetOn = app.session.magnet === true && bs.length && !bs.some((b) => !!(b && (b.behind || b.watermark || b._outerFrame || b._ghostBg || b._cleanBg || b._autoPadFill || b.bgLocked || b._userFree)));
    const useMagnet = (ev = null) => magnetOn && !hasGlideKey(ev);
    const isAltGlide = (ev = null) => !!(hasGlideKey(ev) && magnetOn);
    const rotCssOf = (pg, bid) => { const blk = findBlock(pg, bid); return blk && blk.rot ? `rotate(${blk.rot}deg)` : ''; };
    const clearFollowerTransforms = () => {
      for (const bEl of view.el.querySelectorAll('.block[data-block-id]')) {
        if (!ids.includes(bEl.dataset.blockId)) bEl.style.transform = rotCssOf(page, bEl.dataset.blockId);
      }
    };
    const clearGuides = () => { if (view.guidesEl) view.guidesEl.textContent = ''; };
    const planAt = (ev) => {
      const { dx, dy } = rawDelta(ev);
      const rawDxPt = dx / view.z, rawDyPt = dy / view.z;
      const snapRes = computeWorkspaceSnap(page, ids, rawDxPt, rawDyPt, {
        thresholdPt: Math.min(5, 6 / Math.max(0.25, view.z)),
        disableSnap: !!ev?.altKey || hasGlideKey(ev),
      });
      const plan = useMagnet(ev)
        ? planMagnetMove(page, ids, snapRes.dx, snapRes.dy, { lockPage: false, isFree: freeFlow ? effFree : null, magnetAll: true })
        : planMove(page, ids, snapRes.dx, snapRes.dy, freeFlow ? { forceFree: bs.every(effFree), isFree: effFree } : null);
      return { plan, snapRes };
    };
    const applyDragMove = (ev) => {
      const { dx, dy } = rawDelta(ev);
      const tv = pageUnder(ev);
      const vr = view.el.getBoundingClientRect();
      const grpTop = vr.top + minBy * view.z + dy;
      const grpBot = vr.top + maxBy * view.z + dy;
      crossFloating = !!(
        (tv && tv !== view)
        || (hasNextPage && (ev.clientY > vr.bottom - 6 || grpBot > vr.bottom + 8))
        || (hasPrevPage && (ev.clientY < vr.top + 6 || grpTop < vr.top - 8))
      );
      if (crossFloating) {
        clearGuides();
        clearFollowerTransforms();
        els.forEach((bEl) => { const rot = rotCssOf(page, bEl.dataset.blockId); bEl.classList.remove('alt-glide', 'alt-glide-blocked'); bEl.classList.add('cross-page'); bEl.style.transform = `translate(${dx}px, ${dy}px)${rot ? ' ' + rot : ''}`; });
        return;
      }
      els.forEach((b) => b.classList.remove('cross-page'));
      if (isAltGlide(ev)) {
        clearGuides();
        clearFollowerTransforms();
        const rawDxPt = dx / view.z, rawDyPt = dy / view.z;
        const minX = -Math.min(...bRects.map((r) => r.x)), maxX = page.w - Math.max(...bRects.map((r) => r.x + r.w));
        const minY = -Math.min(...bRects.map((r) => r.y)), maxY = page.h - Math.max(...bRects.map((r) => r.y + r.h));
        const tx = Math.max(minX, Math.min(maxX, rawDxPt));
        const ty = Math.max(minY, Math.min(maxY, rawDyPt));
        const drop = planAltGlideDrop(page, ids, rawDxPt, rawDyPt);
        const blocked = !!(drop && !drop.valid);
        els.forEach((bEl) => {
          const rot = rotCssOf(page, bEl.dataset.blockId);
          bEl.classList.add('alt-glide');
          bEl.classList.toggle('alt-glide-blocked', blocked);
          bEl.style.transform = `translate(${tx * view.z}px, ${ty * view.z}px)${rot ? ' ' + rot : ''}`;
        });
        return;
      }
      els.forEach((b) => b.classList.remove('alt-glide', 'alt-glide-blocked'));
      const { plan: p, snapRes } = planAt(ev);
      clearFollowerTransforms();
      if (p) {
        renderWorkspaceGuides(view.guidesEl, verifyActualGuides(snapRes, p.dx, p.dy, page), view.z);
        els.forEach((bEl) => { const rot = rotCssOf(page, bEl.dataset.blockId); bEl.style.transform = `translate(${p.dx * view.z}px, ${p.dy * view.z}px)${rot ? ' ' + rot : ''}`; });
        if (p.shifts && p.shifts.size) {
          for (const [bid, sh] of p.shifts) {
            const sx = typeof sh === 'number' ? 0 : (sh.dx || 0);
            const sy = typeof sh === 'number' ? sh : (sh.dy || 0);
            const fEl = view.blockEls?.get(bid)?.el || view.el.querySelector(`.block[data-block-id="${bid}"]`);
            if (fEl) { const rCss = rotCssOf(page, bid); fEl.style.transform = `translate(${sx * view.z}px, ${sy * view.z}px)${rCss ? ' ' + rCss : ''}`; }
          }
        }
      } else {
        clearGuides();
      }
    };
    const stopAutoScroll = () => {
      if (autoScrollRaf) { cancelAnimationFrame(autoScrollRaf); autoScrollRaf = 0; }
    };
    const ensureAutoScroll = () => {
      if (autoScrollRaf || !ws || !dragging || !crossFloating) return;
      const step = () => {
        autoScrollRaf = 0;
        if (!dragging || !crossFloating || !ws) return;
        const wr = ws.getBoundingClientRect();
        let spd = 0;
        if (hasNextPage && lastEv.clientY > wr.bottom - 54) spd = Math.min(22, Math.max(4, (lastEv.clientY - (wr.bottom - 54)) * 0.4));
        else if (hasPrevPage && lastEv.clientY < wr.top + 54) spd = -Math.min(22, Math.max(4, ((wr.top + 54) - lastEv.clientY) * 0.4));
        if (!spd) return;
        const before = ws.scrollTop;
        ws.scrollTop += spd;
        if (ws.scrollTop !== before) applyDragMove(lastEv);
        autoScrollRaf = requestAnimationFrame(step);
      };
      autoScrollRaf = requestAnimationFrame(step);
    };
    const snapBackEls = () => {
      els.forEach((bEl) => {
        const rot = rotCssOf(page, bEl.dataset.blockId);
        if (bEl.style.transform && bEl.style.transform !== 'translate(0px, 0px)') bEl.classList.add('snapback');
        bEl.style.transform = rot;
      });
      setTimeout(() => els.forEach((b) => b.classList.remove('snapback')), 230);
    };
    const dragCovers = [];
    const showOriginCovers = () => {
      if (dragCovers.length) return;
      for (const b of bs) {
        const orig = b._scanOrigin && b._scanOrigin.unpunched ? b._scanOrigin : null;
        if (!orig) continue;
        const cov = h('div', {
          style: {
            position: 'absolute', left: orig.x * view.z + 'px', top: orig.y * view.z + 'px',
            width: orig.w * view.z + 'px', height: orig.h * view.z + 'px',
            background: '#fff', zIndex: '3', pointerEvents: 'none',
          },
        });
        view.el.append(cov);
        dragCovers.push(cov);
      }
    };
    const clearOriginCovers = () => { while (dragCovers.length) dragCovers.pop().remove(); };
    track(e, {
      onMove(ev) {
        lastEv = ev;
        if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < (e.pointerType === 'touch' ? 10 : DRAG_THRESHOLD)) return;
        if (!dragging) {
          dragging = true;
          if (ctrlClickId && (app.session.selection.pageId !== page.id || !app.session.selection.ids.has(ctrlClickId))) {
            app.select(page, ids);
          }
          view.el.style.zIndex = '20'; els.forEach((b) => b.classList.add('dragging')); showOriginCovers();
        }
        applyDragMove(ev);
        if (crossFloating) ensureAutoScroll(); else stopAutoScroll();
      },
      onEnd(ev, cancelled) {
        stopAutoScroll();
        clearGuides();
        clearOriginCovers();
        view.el.style.zIndex = '';
        els.forEach((b) => b.classList.remove('dragging', 'cross-page', 'alt-glide', 'alt-glide-blocked'));
        const endEv = ev || lastEv;
        if (!dragging && !cancelled && Math.hypot(endEv.clientX - x0, endEv.clientY - y0) >= (e.pointerType === 'touch' ? 10 : DRAG_THRESHOLD)) dragging = true;
        if (!dragging || cancelled) {
          clearFollowerTransforms(); snapBackEls();
          if (!dragging && !cancelled && ctrlClickId) {
            const s0 = app.session.selection;
            if (s0.pageId !== page.id) app.select(page, [ctrlClickId]);
            else {
              const nextIds = new Set(s0.ids);
              if (nextIds.has(ctrlClickId)) nextIds.delete(ctrlClickId); else nextIds.add(ctrlClickId);
              app.select(page, [...nextIds]);
            }
          }
          if (!dragging && !cancelled && e.pointerType === 'touch' && !app._pinchActive && !app.mobileMultiSelect && app.session.tool === 'select' && ids.includes(id) && handleSelectedTouchTap(view, app, id, endEv, toPt, e.clientX, e.clientY)) return;
          app.showFloating();
          return;
        }
        // a newly inserted block keeps its glow until the user moves it once
        if (app.freshBlocks && ids.some((id) => app.freshBlocks.has(id))) {
          ids.forEach((id) => app.freshBlocks.delete(id));
          els.forEach((b) => b.classList.remove('just-inserted'));
        }
        const tv = pageUnder(endEv) || (crossFloating ? nearestOtherPage(endEv) : null);
        if (tv && tv !== view) {
          clearFollowerTransforms();
          const { dx, dy } = rawDelta(endEv);
          const sr = view.el.getBoundingClientRect(), tr = tv.el.getBoundingClientRect();
          const dxTarget = (dx - (tr.left - sr.left)) / tv.z;
          const dyTarget = (dy - (tr.top - sr.top)) / tv.z;
          const ok = app.controller.moveAcrossPages(page, tv.page, ids, dxTarget, dyTarget);
          if (ok) {
            if (app.floating) app.floating.setAnchor(tv.page.id, { x: (endEv.clientX - tr.left) / tv.z, y: (endEv.clientY - tr.top) / tv.z });
            app.select(tv.page, ids);
            const targetView = app.workspace.view(tv.page.id);
            const placedEls = targetView ? ids.map((bid) => targetView.blockEls.get(bid)?.el).filter(Boolean) : [];
            if (placedEls.length) {
              placedEls.forEach((b) => { b.style.transform = 'scale(1.015)'; });
              requestAnimationFrame(() => requestAnimationFrame(() => {
                placedEls.forEach((b) => { b.classList.add('cross-settle'); b.style.transform = rotCssOf(tv.page, b.dataset.blockId); });
                setTimeout(() => placedEls.forEach((b) => b.classList.remove('cross-settle')), 210);
              }));
            }
          } else { snapBackEls(); app.toastKey('noSpace'); }
          app.showFloating();
          return;
        }
        if (isAltGlide(endEv)) {
          const { dx, dy } = rawDelta(endEv);
          const drop = planAltGlideDrop(page, ids, dx / view.z, dy / view.z);
          if (drop && drop.valid && Math.hypot(drop.dx, drop.dy) >= 0.5) {
            const rAlt = app.controller.move(page, ids, drop.dx, drop.dy, drop, { bypassMagnet: true });
            if (!rAlt) { clearFollowerTransforms(); snapBackEls(); }
            else if (app.floating && endEv && endEv.clientX !== undefined) app.floating.setAnchor(page.id, toPt(endEv));
          } else {
            clearFollowerTransforms();
            snapBackEls();
          }
          app.showFloating();
          return;
        }
        const { plan: p } = planAt(endEv);
        const bypassMagnet = hasGlideKey(endEv);
        if (useMagnet(endEv) && app.session.lockPage === true && p && p.hitBottom && p.overflowPlan) {
          const ov = p.overflowPlan;
          askMagnetOverflow().then((confirmed) => {
            if (confirmed) {
              const rOv = app.controller.move(page, ids, ov.dx, ov.dy, ov, { allowSpill: true, usePageBottom: true });
              if (!rOv) { clearFollowerTransforms(); snapBackEls(); }
              else if (app.floating && endEv && endEv.clientX !== undefined) app.floating.setAnchor(page.id, toPt(endEv));
            } else {
              const rClamp = app.controller.move(page, ids, p.dx, p.dy, p);
              if (!rClamp) { clearFollowerTransforms(); snapBackEls(); }
              else if (app.floating && endEv && endEv.clientX !== undefined) app.floating.setAnchor(page.id, toPt(endEv));
            }
            app.showFloating();
          });
          return;
        }
        const r = p && app.controller.move(page, ids, p.dx, p.dy, p, { bypassMagnet });
        // clamping is silent: the block simply stops at the last free spot
        if (!r) { clearFollowerTransforms(); snapBackEls(); }
        else if (app.floating && endEv && endEv.clientX !== undefined) app.floating.setAnchor(page.id, toPt(endEv));
        app.showFloating();
      },
    });
  }

  function startResize(e, id, hd) {
    e.stopPropagation();
    const page = view.page;
    const b = findBlock(page, id);
    const rec = view.blockEls.get(id);
    if (!b || !rec) return;
    const R = blockRect(b);
    const x0 = e.clientX, y0 = e.clientY;
    let pushed = [];
    app.hideFloating();
    rec.el.classList.add('resizing');
    const planAt = (ev) => {
      const dx = (ev.clientX - x0) / view.z, dy = (ev.clientY - y0) / view.z;
      const kw = hd.includes('e') ? (R.w + dx) / R.w : hd.includes('w') ? (R.w - dx) / R.w : null;
      const kh = hd.includes('s') ? (R.h + dy) / R.h : hd.includes('n') ? (R.h - dy) / R.h : null;
      const k = kw !== null && kh !== null ? (kw * R.w + kh * R.h) / Math.max(1, R.w + R.h) : (kw ?? kh);
      const snap = computeResizeSnap(page, id, k, hd, { disableSnap: !!ev.altKey });
      const blkFree = isBlockFree(app.session, b);
      return planResize(page, id, snap.k, hd, { push: app.session.magnet === true && !blkFree, free: blkFree });
    };
    const show = (p, showGuides = true) => {
      const z = view.z;
      const rot = b.rot ? ` rotate(${b.rot}deg)` : '';
      rec.el.style.transformOrigin = p ? 'left top' : '50% 50%';
      rec.el.style.transform = p ? `translate(${(p.x - R.x) * z}px, ${(p.y - R.y) * z}px) scale(${p.f})${rot}` : (b.rot ? `rotate(${b.rot}deg)` : '');
      pushed.forEach((x) => { const blk = findBlock(page, x.dataset.blockId); x.style.transform = blk && blk.rot ? `rotate(${blk.rot}deg)` : ''; });
      pushed = p && p.push > 0 ? elsOf(p.pushIds) : [];
      pushed.forEach((x) => { const blk = findBlock(page, x.dataset.blockId); x.style.transform = `translate(0px, ${p.push * z}px)${blk && blk.rot ? ` rotate(${blk.rot}deg)` : ''}`; });
      // Mıknatıs: while shrinking, the blocks below follow up live (same gap)
      const lift = previewResize(page, p, app.session.magnet === true);
      for (const [bid, d] of lift) {
        const r = view.blockEls.get(bid); if (!r) continue;
        const blk = findBlock(page, bid);
        r.el.style.transform = `translate(0px, ${d * z}px)${blk && blk.rot ? ` rotate(${blk.rot}deg)` : ''}`; pushed.push(r.el);
      }
      if (showGuides) renderWorkspaceGuides(view.guidesEl, verifyResizeGuides(page, id, p, hd), z);
      else if (view.guidesEl) view.guidesEl.textContent = '';
    };
    const reset = () => { show(null, false); rec.el.style.transformOrigin = ''; rec.el.classList.remove('resizing'); };
    track(e, {
      onMove(ev) { show(planAt(ev)); },
      onEnd(ev, cancelled) {
        if (view.guidesEl) view.guidesEl.textContent = '';
        const p = cancelled ? null : planAt(ev);
        const moved = Math.hypot(ev.clientX - x0, ev.clientY - y0) > 2;
        void moved;
        if (!p || p.unchanged) { reset(); app.showFloating(); return; }
        show(p, false);
        rec.el.classList.remove('resizing');
        const r = app.controller.resize(page, p);
        if (!r) reset();
        else if (r === 'pushed') app.toastKey('resizePushed');
        app.showFloating();
      },
    });
  }

  function startMultiResize(e, ids, hd) {
    e.stopPropagation();
    const page = view.page;
    const bs = ids.map((id) => findBlock(page, id)).filter(Boolean);
    if (bs.length < 2) return;
    const rs = bs.map(blockRect);
    const U = {
      x: Math.min(...rs.map((r) => r.x)), y: Math.min(...rs.map((r) => r.y)),
      w: Math.max(...rs.map((r) => r.x + r.w)) - Math.min(...rs.map((r) => r.x)),
      h: Math.max(...rs.map((r) => r.y + r.h)) - Math.min(...rs.map((r) => r.y)),
    };
    const x0 = e.clientX, y0 = e.clientY;
    app.hideFloating();
    const els = elsOf(ids);
    els.forEach((bEl) => bEl.classList.add('resizing'));
    const planAt = (ev) => {
      const dx = (ev.clientX - x0) / view.z, dy = (ev.clientY - y0) / view.z;
      const kw = hd.includes('e') ? (U.w + dx) / Math.max(1, U.w) : (U.w - dx) / Math.max(1, U.w);
      const kh = hd.includes('s') ? (U.h + dy) / Math.max(1, U.h) : (U.h - dy) / Math.max(1, U.h);
      return planMultiResize(page, ids, (kw * U.w + kh * U.h) / Math.max(1, U.w + U.h), hd, { free: bs.every((b) => isBlockFree(app.session, b)) });
    };
    const show = (p) => {
      const z = view.z;
      for (const b of bs) {
        const rec = view.blockEls.get(b.id);
        if (!rec) continue;
        const rot = b.rot ? ` rotate(${b.rot}deg)` : '';
        if (!p) { rec.el.style.transformOrigin = '50% 50%'; rec.el.style.transform = rot.trim(); continue; }
        const it = p.items.find((x) => x.id === b.id);
        if (!it) continue;
        rec.el.style.transformOrigin = 'left top';
        rec.el.style.transform = `translate(${(it.x - b.x) * z}px, ${(it.y - b.y) * z}px) scale(${p.f})${rot}`;
      }
      if (view.multiBoundsEl) {
        if (p) Object.assign(view.multiBoundsEl.style, { left: p.x * z + 'px', top: p.y * z + 'px', width: p.w * z + 'px', height: p.h * z + 'px' });
        else view.syncMultiBounds();
      }
    };
    const reset = () => { show(null); els.forEach((bEl) => bEl.classList.remove('resizing')); };
    track(e, {
      onMove(ev) { show(planAt(ev)); },
      onEnd(ev, cancelled) {
        const p = cancelled ? null : planAt(ev);
        if (!p || p.unchanged) { reset(); app.showFloating(); return; }
        show(p);
        els.forEach((bEl) => bEl.classList.remove('resizing'));
        const r = app.controller.resizeMulti(page, p);
        if (!r) reset();
        app.showFloating();
      },
    });
  }

  function startPaintLasso(e) {
    closeScanFillBar();
    const page = view.page;
    const clampPt = (ev) => {
      const p = toPt(ev);
      return { x: Math.max(0, Math.min(page.w, p.x)), y: Math.max(0, Math.min(page.h, p.y)) };
    };
    const p0 = clampPt(e);
    const pts = [p0];
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'fsc-svg');
    let shown = false;
    el.setPointerCapture(e.pointerId);
    const draw = () => {
      const z = view.z, pw = (page.w || 595) * z, ph = (page.h || 842) * z;
      svg.setAttribute('viewBox', `0 0 ${pw} ${ph}`);
      Object.assign(svg.style, { left: '0px', top: '0px', width: pw + 'px', height: ph + 'px' });
      const dOpen = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * z).toFixed(1)} ${(p.y * z).toFixed(1)}`).join(' ');
      const first = pts[0], last = pts[pts.length - 1];
      const closeLine = pts.length >= 2
        ? `<line x1="${(last.x * z).toFixed(1)}" y1="${(last.y * z).toFixed(1)}" x2="${(first.x * z).toFixed(1)}" y2="${(first.y * z).toFixed(1)}" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="4 3" opacity="0.72"/>`
        : '';
      const startDot = `<circle cx="${(first.x * z).toFixed(1)}" cy="${(first.y * z).toFixed(1)}" r="3.5" fill="#ffffff" stroke="#2563eb" stroke-width="1.8"/>`;
      svg.innerHTML =
        `<path d="${dOpen} Z" fill="rgba(37,99,235,0.16)" stroke="none"/>` +
        `<path d="${dOpen}" fill="none" stroke="#2563eb" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` +
        closeLine + startDot;
    };
    const move = (ev) => {
      const p = clampPt(ev), prev = pts[pts.length - 1];
      if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 1.8) {
        pts.push(p);
        if (!shown && pts.length >= 2) { el.append(svg); shown = true; }
        draw();
      }
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      svg.remove();
      const sm = smoothLassoPoints(pts);
      if (sm.length < 3 || polygonArea(sm) < 24) {
        const blockEl = blockOfEl(e.target);
        const hitB = blockEl ? findBlock(page, blockEl.dataset.blockId) : null;
        handleMarqueeTapFallback(app, page, hitB && !isGhostBlock(hitB, page) ? blockEl.dataset.blockId : null, p0);
        return;
      }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of sm) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; }
      const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      if (rect.w >= 4 && rect.h >= 4 && app.extractScanRegion) {
        if (app.isMobileUi && app.isMobileUi()) {
          openMobilePaintLassoAdjust(view, app, page, sm);
        } else {
          app.extractScanRegion(page, rect, { eraseUnder: false, poly: sm });
        }
      }
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  function startMarquee(e, tool) {
    closeScanFillBar();
    closeMobilePaintAdjust();
    const page = view.page;
    const p0 = toPt(e);
    const paintClamp = tool === 'select' && !e.shiftKey && isFlatScanPage(app.session, page);
    if (paintClamp && app._paintSelMode === 'lasso') { startPaintLasso(e); return; }
    const box = h('div', { class: 'marquee ' + (tool === 'split' ? 'split' : tool === 'erase' ? 'erase' : (tool === 'cover' || tool === 'scanArea' || tool === 'restoreArea') ? 'cover' : '') });
    let shown = false;
    el.setPointerCapture(e.pointerId);
    let rect = null, lastPt = p0;
    const move = (ev) => {
      const p = toPt(ev);
      lastPt = p;
      if (paintClamp) {
        const cr = clampRectAgainstCutouts(page, p0, p);
        rect = { x: cr.x, y: cr.y, w: cr.w, h: cr.h };
      } else {
        const x = Math.max(0, Math.min(p0.x, p.x)), y = Math.max(0, Math.min(p0.y, p.y));
        const x2 = Math.min(page.w, Math.max(p0.x, p.x)), y2 = Math.min(page.h, Math.max(p0.y, p.y));
        rect = { x, y, w: x2 - x, h: y2 - y };
      }
      if (!shown && (rect.w > 2 || rect.h > 2)) { el.append(box); shown = true; }
      Object.assign(box.style, { left: rect.x * view.z + 'px', top: rect.y * view.z + 'px', width: rect.w * view.z + 'px', height: rect.h * view.z + 'px' });
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      box.remove();
      if (!rect || rect.w < 3 || rect.h < 3) {
        // plain click on empty area (or tiny marquee): select under pointer / clear
        const blockEl = blockOfEl(e.target);
        const hitB = blockEl ? findBlock(page, blockEl.dataset.blockId) : null;
        const clickable = hitB && !isGhostBlock(hitB, page);
        if (clickable && app.floating) app.floating.setAnchor(page.id, p0);
        app.select(page, clickable ? [blockEl.dataset.blockId] : []);
        return;
      }
      if (tool === 'split') app.splitArea(page, rect);
      else if (tool === 'erase') app.eraseArea(page, rect);
      else if (tool === 'cover') app.coverArea(page, rect);
      else if (tool === 'scanArea') app.scanPageRegion(page, rect);
      else if (tool === 'restoreArea') app.restoreArea(page, rect);
      else {
        const pick = selectBlocksOrCutout(app.session, page, rect);
        if (pick.mode === 'select' && pick.ids.length) {
          if (app.floating) app.floating.setAnchor(page.id, lastPt);
          app.select(page, pick.ids);
        } else if (pick.mode === 'extract' && app.extractScanRegion
            && (isFlatScanPage(app.session, page) || (rect.w >= 10 && rect.h >= 10 && canExtractGhostRegion(view, app.session, page, rect)))) {
          if (app.isMobileUi && app.isMobileUi() && isFlatScanPage(app.session, page)) {
            openMobilePaintRectAdjust(view, app, page, rect);
          } else {
            app.extractScanRegion(page, rect, { eraseUnder: false, anchor: paintClamp ? p0 : null });
          }
        } else {
          const allIds = page.blocks.filter((b) => { if (isGhostBlock(b, page)) return false; const r = blockRect(b); return r.x < rect.x + rect.w && r.x + r.w > rect.x && r.y < rect.y + rect.h && r.y + r.h > rect.y; }).map((b) => b.id);
          if (allIds.length && app.floating) app.floating.setAnchor(page.id, lastPt);
          app.select(page, allIds);
        }
      }
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
}

// Clean 2-finger touch pinch-to-zoom on #workspace:
// - Cancels any accidental single-finger drag/selection started milliseconds before the 2nd finger lands.
// - Applies 60fps GPU CSS scale preview during the gesture (no mid-pinch PDF re-rasterization lag).
// - Commits crisp sharp workspace.setZoom(finalZoom, midpoint) when fingers lift.

export function attachPinchZoom(workspace, app) {
  const el = workspace && workspace.el;
  if (!el || typeof window === 'undefined') return () => {};

  const touches = new Map(); // pointerId -> { x, y }
  let pinch = null;
  let cooldownT = 0;

  const distOf = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const midOf = (a, b) => ({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });

  const startPinch = () => {
    const pts = [...touches.values()];
    if (pts.length < 2) return;
    const d0 = Math.max(12, distOf(pts[0], pts[1]));
    const m0 = midOf(pts[0], pts[1]);
    const wr = el.getBoundingClientRect();
    const pagesEl = workspace.pagesEl;

    clearTimeout(cooldownT);
    app._pinchActive = true;

    // Abort any touch drag/resize started by finger 1
    if (typeof app._abortTouchDrag === 'function') {
      try { app._abortTouchDrag(); } catch { /* ignore */ }
    }
    // Restore selection if finger 1 landed on a block right before finger 2 (<260ms)
    const pre = app._preTouchSel;
    if (pre && Date.now() - pre.at < 260 && app.session) {
      app._preTouchSel = null;
      const prevPg = pre.pageId ? app.session.pageById(pre.pageId) : null;
      app.select(prevPg, pre.ids || []);
    }

    const pr = pagesEl ? pagesEl.getBoundingClientRect() : wr;
    const originX = m0.x - pr.left;
    const originY = m0.y - pr.top;
    if (pagesEl) {
      pagesEl.style.transformOrigin = `${originX}px ${originY}px`;
      pagesEl.style.willChange = 'transform';
    }
    pinch = {
      d0,
      startZoom: app.zoom || 1,
      ratio: 1,
      midClient: m0,
      lastMidClient: m0,
    };
  };

  const endPinch = () => {
    if (!pinch) return;
    const finalZoom = Math.max(0.25, Math.min(4, pinch.startZoom * pinch.ratio));
    const wr = el.getBoundingClientRect();
    const anchor = {
      x: pinch.midClient.x - wr.left,
      y: pinch.midClient.y - wr.top,
      toX: pinch.lastMidClient.x - wr.left,
      toY: pinch.lastMidClient.y - wr.top,
    };
    const panDist = Math.hypot(pinch.lastMidClient.x - pinch.midClient.x, pinch.lastMidClient.y - pinch.midClient.y);
    const changed = Math.abs(finalZoom - pinch.startZoom) > 0.01 || panDist > 2;
    const pagesEl = workspace.pagesEl;
    if (pagesEl) {
      pagesEl.style.transform = '';
      pagesEl.style.transformOrigin = '';
      pagesEl.style.willChange = '';
    }
    pinch = null;
    if (changed && app.session) workspace.setZoom(finalZoom, anchor);
    clearTimeout(cooldownT);
    cooldownT = setTimeout(() => { app._pinchActive = false; }, 100);
  };

  const onDown = (e) => {
    if (e.pointerType !== 'touch') return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size >= 2) {
      e.preventDefault();
      e.stopPropagation();
      if (!pinch) startPinch();
    }
  };

  const onMove = (e) => {
    if (e.pointerType !== 'touch' || !touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch || touches.size < 2) return;
    e.preventDefault();
    e.stopPropagation();
    const pts = [...touches.values()];
    const d = Math.max(12, distOf(pts[0], pts[1]));
    const rawRatio = d / pinch.d0;
    const minRatio = 0.25 / Math.max(0.1, pinch.startZoom);
    const maxRatio = 4.0 / Math.max(0.1, pinch.startZoom);
    pinch.ratio = Math.max(minRatio, Math.min(maxRatio, rawRatio));
    pinch.lastMidClient = midOf(pts[0], pts[1]);
    if (workspace.pagesEl) {
      const dx = pinch.lastMidClient.x - pinch.midClient.x;
      const dy = pinch.lastMidClient.y - pinch.midClient.y;
      workspace.pagesEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${pinch.ratio.toFixed(4)})`;
    }
  };

  const onUp = (e) => {
    if (e.pointerType !== 'touch') return;
    touches.delete(e.pointerId);
    if (pinch && touches.size < 2) endPinch();
  };

  // Block native browser page pinch-zoom on mobile and coarse-pointer touch devices
  // (including tablet/mobile PC Mode) while leaving desktop mouse Ctrl+Wheel untouched.
  const isMob = () => !!(app && app.isMobileUi && app.isMobileUi()) || (typeof document !== 'undefined' && document.body && document.body.classList.contains('mobile-ui'));
  const isCoarse = () => !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const shouldGuardTouchPinch = () => isMob() || isCoarse();
  const onGesture = (e) => { if (shouldGuardTouchPinch()) e.preventDefault(); };
  const onTouchPinchGuard = (e) => {
    if (shouldGuardTouchPinch() && e.touches && e.touches.length >= 2) e.preventDefault();
  };
  const resetPinchState = () => {
    touches.clear();
    if (pinch) {
      if (workspace.pagesEl) {
        workspace.pagesEl.style.transform = '';
        workspace.pagesEl.style.transformOrigin = '';
        workspace.pagesEl.style.willChange = '';
      }
      pinch = null;
    }
    clearTimeout(cooldownT);
    app._pinchActive = false;
  };
  const onVisReset = () => { if (typeof document !== 'undefined' && document.visibilityState === 'hidden') resetPinchState(); };

  el.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove, { capture: true, passive: false });
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
  window.addEventListener('gesturestart', onGesture, { capture: true, passive: false });
  window.addEventListener('gesturechange', onGesture, { capture: true, passive: false });
  window.addEventListener('gestureend', onGesture, { capture: true, passive: false });
  window.addEventListener('touchstart', onTouchPinchGuard, { capture: true, passive: false });
  window.addEventListener('touchmove', onTouchPinchGuard, { capture: true, passive: false });
  window.addEventListener('blur', resetPinchState);
  document.addEventListener('visibilitychange', onVisReset);

  return () => {
    resetPinchState();
    el.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    window.removeEventListener('gesturestart', onGesture, true);
    window.removeEventListener('gesturechange', onGesture, true);
    window.removeEventListener('gestureend', onGesture, true);
    window.removeEventListener('touchstart', onTouchPinchGuard, true);
    window.removeEventListener('touchmove', onTouchPinchGuard, true);
    window.removeEventListener('blur', resetPinchState);
    document.removeEventListener('visibilitychange', onVisReset);
  };
}

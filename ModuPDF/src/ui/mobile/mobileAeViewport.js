// fix202: keep the mobile "Düzenle" modal (text and image) inside the visible viewport on iPhone.
// fix209: after the keyboard opened and closed, keep the modal fullscreen (never centred).
// fix211: prevent brief downward jump / top-of-page flash when dismissing the keyboard by
// immediately switching off m-ae-kb-pin to m-ae-full (top: 0, --m-ae-kb-top: 0px, scrollTo(0, 0))
// on focusout / keyboard close and guarding against spurious positive offsetTop spikes.

const KB_MIN_SHRINK = 120;
const EDITABLE_SEL = '.te-paper, [contenteditable="true"], [contenteditable=""]';

export function fitMobileAeViewport(modalEl) {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!modalEl || !vv || typeof vv.addEventListener !== 'function') return () => {};
  let baseW = 0;
  let baseH = 0;
  let kbWas = false;
  let closingKb = false;
  let timers = [];
  const layoutH = () => Math.max(window.innerHeight || 0, (document.documentElement && document.documentElement.clientHeight) || 0);
  const clearTimers = () => { for (const t of timers) clearTimeout(t); timers = []; };

  const isEditableEl = (el) => {
    if (!el || el === document.body) return false;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return true;
    return !!(el.closest && el.closest(EDITABLE_SEL));
  };
  const isEditableFocused = () => {
    if (typeof modalEl.contains !== 'function') return !closingKb;
    const ae = typeof document !== 'undefined' ? document.activeElement : null;
    return !!(ae && modalEl.contains(ae) && isEditableEl(ae));
  };
  const resetWindowScroll = () => {
    try { if ((window.scrollY || 0) !== 0 || (window.scrollX || 0) !== 0) window.scrollTo(0, 0); } catch { /* ignore */ }
  };

  const pinFull = (hgt) => {
    modalEl.classList.add('m-ae-vv-fit', 'm-ae-full');
    modalEl.classList.remove('m-ae-kb-pin');
    modalEl.style.removeProperty('--m-ae-kb-h');
    modalEl.style.setProperty('--m-ae-kb-top', '0px');
    modalEl.style.top = '';
    modalEl.style.height = '';
    modalEl.style.maxHeight = '';
    if (hgt) modalEl.style.setProperty('--m-ae-vvh', hgt + 'px');
  };

  const clear = () => {
    clearTimers();
    modalEl.style.removeProperty('--m-ae-vvh');
    modalEl.style.removeProperty('--m-ae-kb-h');
    modalEl.style.removeProperty('--m-ae-kb-top');
    modalEl.classList.remove('m-ae-vv-fit', 'm-ae-full', 'm-ae-kb-pin');
    modalEl.style.top = '';
    modalEl.style.left = ''; modalEl.style.right = ''; modalEl.style.width = '';
    modalEl._mAeVvApply = null;
    modalEl._mAeVvClose = null;
  };

  const apply = () => {
    const hgt = Math.round(vv.height || 0);
    if (!hgt) return;
    const w = Math.round(vv.width || window.innerWidth || 0);
    const lh = layoutH();
    // orientation change / new window: restart the baseline
    if (!baseH || Math.abs(w - baseW) > 40) { baseW = w; baseH = Math.max(hgt, lh); }
    const zoomed = !!(vv.scale && vv.scale > 1.05);
    // Android "resizes-content" shrinks the layout viewport together with the visual one
    const shrunk = Math.max(baseH - hgt, lh - hgt);
    const kb = !zoomed && shrunk > KB_MIN_SHRINK && hgt < baseH * 0.8;
    if (!kb) {
      baseH = Math.max(baseH, hgt, lh);
      closingKb = false;
    }
    modalEl.classList.add('m-ae-vv-fit');
    if (kb && !closingKb) {
      const safeTop = isEditableFocused() ? Math.max(0, Math.round(vv.offsetTop || 0)) : 0;
      modalEl.classList.remove('m-ae-full');
      modalEl.classList.add('m-ae-kb-pin');
      modalEl.style.setProperty('--m-ae-kb-h', hgt + 'px');
      modalEl.style.setProperty('--m-ae-kb-top', safeTop + 'px');
      modalEl.style.top = safeTop + 'px';
      kbWas = true;
    } else {
      // full screen or mid-dismiss: CSS pins top:0; never let positive offsetTop push modal down
      pinFull(closingKb ? Math.max(baseH, lh, hgt) : hgt);
      if (kbWas || closingKb) {
        kbWas = false;
        resetWindowScroll();
      }
    }
    if (vv.offsetLeft > 0.5 || (vv.scale && vv.scale > 1.01)) {
      modalEl.style.left = Math.round(vv.offsetLeft || 0) + 'px';
      modalEl.style.right = 'auto';
      modalEl.style.width = Math.round(vv.width) + 'px';
    } else { modalEl.style.left = ''; modalEl.style.right = ''; modalEl.style.width = ''; }
    modalEl._mAeVvApply = apply;
    modalEl._mAeVvClose = onKeyboardClose;
  };

  // immediate + settled re-syncs: keyboard open/close animations last ~100-350 ms on iOS/Android
  const settle = () => {
    apply();
    clearTimers();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(apply);
    timers = [80, 180, 360, 650].map((ms) => setTimeout(apply, ms));
  };

  const onKeyboardClose = () => {
    closingKb = true;
    kbWas = false;
    pinFull(Math.max(baseH, layoutH(), Math.round(vv.height || 0)));
    resetWindowScroll();
    settle();
  };

  const onFocusIn = (ev) => {
    const tg = ev && ev.target ? ev.target : (typeof document !== 'undefined' ? document.activeElement : null);
    if (!tg || isEditableEl(tg)) closingKb = false;
    settle();
  };

  const onFocusOut = (ev) => {
    const rel = ev && ev.relatedTarget ? ev.relatedTarget : null;
    if (rel && typeof modalEl.contains === 'function' && modalEl.contains(rel) && isEditableEl(rel)) {
      settle();
      return;
    }
    onKeyboardClose();
  };

  apply();
  vv.addEventListener('resize', settle);
  vv.addEventListener('scroll', apply);
  window.addEventListener('resize', settle);
  window.addEventListener('orientationchange', settle);
  modalEl.addEventListener('focusin', onFocusIn);
  modalEl.addEventListener('focusout', onFocusOut);
  const t1 = setTimeout(apply, 120);
  return () => {
    clearTimeout(t1);
    vv.removeEventListener('resize', settle);
    vv.removeEventListener('scroll', apply);
    window.removeEventListener('resize', settle);
    window.removeEventListener('orientationchange', settle);
    modalEl.removeEventListener('focusin', onFocusIn);
    modalEl.removeEventListener('focusout', onFocusOut);
    clear();
  };
}

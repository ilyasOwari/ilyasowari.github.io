// fix202: keep the mobile "Düzenle" modal (text and image) inside the visible viewport on iPhone.
// iOS Safari/Chrome can report 100dvh taller than the visible area (bottom browser bar), which pushed
// the bottom "Klavyeyi Aç" / image bar under the home indicator. Size the modal to visualViewport.
//
// fix209: after the keyboard opened and closed, the modal could end up vertically centred with the
// PDF page showing above and below. Causes: (a) --m-ae-vvh kept a keyboard-sized height (image
// Düzenle never sets ae-kb-open; text Düzenle could store a mid-animation height once ae-kb-open
// dropped), and (b) .modal-back is a flex centring container and, with backdrop-filter, the
// containing block of the position:fixed modal, so a modal shorter than the screen was centred.
// Now, whenever the keyboard is NOT open the modal is pinned to top:0 with the visible-viewport height (CSS
// .m-ae-full in fix202Mobile.css; the backdrop aligns to flex-start so a short modal is never centred); while the
// keyboard IS open it is pinned to the visual viewport (top = vv.offsetTop, height = vv.height).
// Keyboard state comes from visualViewport itself (not from ae-kb-open), with settled re-syncs.

const KB_MIN_SHRINK = 120;

export function fitMobileAeViewport(modalEl) {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!modalEl || !vv || typeof vv.addEventListener !== 'function') return () => {};
  let baseW = 0;
  let baseH = 0;
  let kbWas = false;
  let timers = [];
  const layoutH = () => Math.max(window.innerHeight || 0, (document.documentElement && document.documentElement.clientHeight) || 0);
  const clearTimers = () => { for (const t of timers) clearTimeout(t); timers = []; };
  const clear = () => {
    clearTimers();
    modalEl.style.removeProperty('--m-ae-vvh');
    modalEl.style.removeProperty('--m-ae-kb-h');
    modalEl.style.removeProperty('--m-ae-kb-top');
    modalEl.classList.remove('m-ae-vv-fit', 'm-ae-full', 'm-ae-kb-pin');
    modalEl.style.top = '';
    modalEl.style.left = ''; modalEl.style.right = ''; modalEl.style.width = '';
    modalEl._mAeVvApply = null;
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
    if (!kb) baseH = Math.max(baseH, hgt, lh);
    modalEl.classList.add('m-ae-vv-fit');
    if (kb) {
      modalEl.classList.remove('m-ae-full');
      modalEl.classList.add('m-ae-kb-pin');
      modalEl.style.setProperty('--m-ae-kb-h', hgt + 'px');
      modalEl.style.setProperty('--m-ae-kb-top', Math.max(0, Math.round(vv.offsetTop || 0)) + 'px');
      modalEl.style.top = Math.round(vv.offsetTop || 0) + 'px';
      kbWas = true;
    } else {
      // full screen: CSS pins top:0 / bottom:0; drop every keyboard-time inline value
      modalEl.classList.remove('m-ae-kb-pin');
      modalEl.classList.add('m-ae-full');
      modalEl.style.removeProperty('--m-ae-kb-h');
      modalEl.style.removeProperty('--m-ae-kb-top');
      modalEl.style.height = '';
      modalEl.style.maxHeight = '';
      modalEl.style.setProperty('--m-ae-vvh', hgt + 'px');
      modalEl.style.top = vv.offsetTop > 0.5 && !kbWas ? Math.round(vv.offsetTop) + 'px' : '';
      if (kbWas) {
        kbWas = false;
        // iOS may leave the layout viewport scrolled after the keyboard closes
        try { if ((window.scrollY || 0) !== 0 || (window.scrollX || 0) !== 0) window.scrollTo(0, 0); } catch { /* ignore */ }
      }
      if (vv.offsetTop <= 0.5) modalEl.style.top = '';
    }
    if (vv.offsetLeft > 0.5 || (vv.scale && vv.scale > 1.01)) {
      modalEl.style.left = Math.round(vv.offsetLeft || 0) + 'px';
      modalEl.style.right = 'auto';
      modalEl.style.width = Math.round(vv.width) + 'px';
    } else { modalEl.style.left = ''; modalEl.style.right = ''; modalEl.style.width = ''; }
    modalEl._mAeVvApply = apply;
  };
  // immediate + settled re-syncs: keyboard open/close animations last ~100-350 ms on iOS/Android
  const settle = () => {
    apply();
    clearTimers();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(apply);
    timers = [80, 180, 360, 650].map((ms) => setTimeout(apply, ms));
  };
  const onFocusOut = () => settle();
  apply();
  vv.addEventListener('resize', settle);
  vv.addEventListener('scroll', apply);
  window.addEventListener('resize', settle);
  window.addEventListener('orientationchange', settle);
  modalEl.addEventListener('focusin', settle);
  modalEl.addEventListener('focusout', onFocusOut);
  const t1 = setTimeout(apply, 120);
  return () => {
    clearTimeout(t1);
    vv.removeEventListener('resize', settle);
    vv.removeEventListener('scroll', apply);
    window.removeEventListener('resize', settle);
    window.removeEventListener('orientationchange', settle);
    modalEl.removeEventListener('focusin', settle);
    modalEl.removeEventListener('focusout', onFocusOut);
    clear();
  };
}

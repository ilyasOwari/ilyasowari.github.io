// fix209: hide the mobile bottom dock (.m-dock) and the floating pills / selection toolbar above it
// while the on-screen keyboard is open or page inline text editing is active (iOS + Android).
// position:fixed; bottom:0 elements are lifted by the browser onto the keyboard and cover the text.
// body.m-kb-open  = an editable element has focus AND the visual viewport is clearly shorter.
// body.ite-active = page inline text editing is open (set by inlineTextEdit.js, also detected via .ite-host).
// The inline B I U bar (.ite-bar) is never hidden.

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'file', 'color', 'button', 'submit', 'reset', 'image', 'hidden']);
const KB_MIN_SHRINK = 120;

export function isTextEditableEl(el) {
  if (!el || !el.tagName) return false;
  const tag = String(el.tagName).toUpperCase();
  if (tag === 'TEXTAREA') return !el.readOnly && !el.disabled;
  if (tag === 'INPUT') {
    const type = String(el.getAttribute && el.getAttribute('type') || el.type || 'text').toLowerCase();
    return !NON_TEXT_INPUTS.has(type) && !el.readOnly && !el.disabled;
  }
  if (el.isContentEditable) return true;
  const ce = el.getAttribute && el.getAttribute('contenteditable');
  return ce === 'true' || ce === '' || ce === 'plaintext-only';
}

export function initMobileKbDock() {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) return () => {};
  if (window._mKbDockInit) return window._mKbDockInit;
  const body = document.body;
  const vv = window.visualViewport || null;
  let baseW = 0;
  let baseH = 0;
  let timers = [];
  const layoutH = () => Math.max(window.innerHeight || 0, (document.documentElement && document.documentElement.clientHeight) || 0);
  const isMobile = () => body.classList.contains('mobile-ui');
  const inlineActive = () => !!body.querySelector('.ite-host') || !!body.querySelector('.ite-kb-prime');

  const update = () => {
    const focused = isTextEditableEl(document.activeElement);
    let kb = false;
    if (vv && isMobile()) {
      const hgt = Math.round(vv.height || 0);
      const w = Math.round(vv.width || window.innerWidth || 0);
      const lh = layoutH();
      if (hgt) {
        if (!baseH || Math.abs(w - baseW) > 40) { baseW = w; baseH = Math.max(hgt, lh); }
        const zoomed = !!(vv.scale && vv.scale > 1.05);
        const shrunk = Math.max(baseH - hgt, lh - hgt);
        kb = focused && !zoomed && shrunk > KB_MIN_SHRINK && hgt < baseH * 0.8;
        if (!kb && !(shrunk > KB_MIN_SHRINK)) baseH = Math.max(baseH, hgt, lh);
      }
    }
    body.classList.toggle('m-kb-open', kb);
    // mirror inline editing on the body (covers any close path that forgot to clear it)
    const ite = inlineActive();
    if (ite) body.classList.add('ite-active');
    else if (body.classList.contains('ite-active') && !body._iteOpening) body.classList.remove('ite-active');
  };
  const schedule = () => {
    update();
    armGuard();
    for (const t of timers) clearTimeout(t);
    timers = [60, 160, 320, 600].map((ms) => setTimeout(update, ms));
  };
  if (vv && typeof vv.addEventListener === 'function') {
    vv.addEventListener('resize', schedule);
    vv.addEventListener('scroll', update);
  }
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  document.addEventListener('focusin', schedule, true);
  document.addEventListener('focusout', schedule, true);
  // inline editor host appears / disappears
  if (typeof MutationObserver === 'function') {
    try { new MutationObserver(() => { update(); armGuard(); }).observe(body, { childList: true, subtree: true }); } catch { /* ignore */ }
  }
  // safety net: never leave the dock hidden after a missed event (runs only while something is hidden)
  let guard = null;
  const guardTick = () => {
    guard = null;
    if (!body.classList.contains('m-kb-open') && !body.classList.contains('ite-active')) return;
    update();
    if (body.classList.contains('m-kb-open') || body.classList.contains('ite-active')) guard = setTimeout(guardTick, 700);
  };
  const armGuard = () => { if (!guard && (body.classList.contains('m-kb-open') || body.classList.contains('ite-active'))) guard = setTimeout(guardTick, 700); };
  document.addEventListener('visibilitychange', schedule);
  update();
  window._mKbDockInit = () => {};
  return window._mKbDockInit;
}

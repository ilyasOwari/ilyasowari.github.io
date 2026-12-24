// fix202: keep the mobile "Düzenle" modal (text and image) inside the visible viewport on iPhone.
// iOS Safari/Chrome can report 100dvh taller than the visible area (bottom browser bar), which pushed
// the bottom "Klavyeyi Aç" / image bar under the home indicator. Size the modal to visualViewport.
export function fitMobileAeViewport(modalEl) {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!modalEl || !vv || typeof vv.addEventListener !== 'function') return () => {};
  const clear = () => {
    modalEl.style.removeProperty('--m-ae-vvh');
    modalEl.classList.remove('m-ae-vv-fit');
    if (!modalEl.classList.contains('ae-kb-open')) modalEl.style.top = '';
  };
  const apply = () => {
    // keyboard open: mobileAeBar owns the height while the keyboard is up
    if (modalEl.classList.contains('ae-kb-open')) return;
    const hgt = Math.round(vv.height || 0);
    if (!hgt) return;
    modalEl.style.setProperty('--m-ae-vvh', hgt + 'px');
    modalEl.classList.add('m-ae-vv-fit');
    modalEl.style.top = vv.offsetTop > 0.5 ? Math.round(vv.offsetTop) + 'px' : '';
  };
  apply();
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  const t1 = setTimeout(apply, 120);
  return () => {
    clearTimeout(t1);
    vv.removeEventListener('resize', apply);
    vv.removeEventListener('scroll', apply);
    clear();
  };
}

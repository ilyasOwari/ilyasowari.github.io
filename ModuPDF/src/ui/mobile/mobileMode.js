// Responsive layout mode engine (Auto <= 2:3 portrait -> Mobile Dock, else Desktop Ribbon)
// plus Text-Only lock preference persisted in localStorage.

export const UI_MODE_KEY = 'pdfflow.uiMode';
export const TEXT_ONLY_KEY = 'pdfflow.textOnly';
export const MOBILE_AUTO_KB_KEY = 'pdfflow.mobileAutoKb';
export const MOBILE_ASPECT_THRESHOLD = (3 / 4) + 0.005; // 3:4 portrait tablets & steeper vertical screens (2:3, 9:16)
export const WIDE_MOBILE_MIN_WIDTH = 540; // tablets & wide portrait windows get 6th PC Modu tab

export function isCoarsePointerDevice() {
  try {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(pointer: coarse)').matches;
    }
  } catch { /* ignore */ }
  return false;
}
export const isTouchDevice = isCoarsePointerDevice;

export function isPortraitMobileViewport(w, h, coarsePointer = false) {
  if (!(w > 0 && h > 0)) return false;
  // All finger-primary touch devices (phones + portrait & landscape tablets) open in Mobile Dock;
  // mouse/trackpad PCs (including touchscreen laptops where pointer:fine) stay Desktop unless <= 3:4.
  if (coarsePointer) return true;
  return (w / h) <= MOBILE_ASPECT_THRESHOLD;
}

export function isWideMobileViewport(w) {
  return w >= WIDE_MOBILE_MIN_WIDTH;
}

export function getUiModePref() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(UI_MODE_KEY) : null;
    if (v === 'pc' || v === 'mobile' || v === 'auto') return v;
  } catch { /* ignore */ }
  return 'auto';
}

export function setUiModePref(mode) {
  const clean = (mode === 'pc' || mode === 'mobile') ? mode : 'auto';
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(UI_MODE_KEY, clean);
  } catch { /* ignore */ }
  return clean;
}

export function resolveMobileUi(pref, w, h, touch = false) {
  if (pref === 'mobile') return true;
  if (pref === 'pc') return false;
  return isPortraitMobileViewport(w, h, touch);
}

export function getTextOnlyPref() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(TEXT_ONLY_KEY) === '1';
  } catch { return false; }
}

export function setTextOnlyPref(on) {
  const v = !!on;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(TEXT_ONLY_KEY, v ? '1' : '0');
  } catch { /* ignore */ }
  return v;
}

export function getMobileAutoKbPref() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MOBILE_AUTO_KB_KEY) === '1';
  } catch { return false; }
}

export function setMobileAutoKbPref(on) {
  const v = !!on;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(MOBILE_AUTO_KB_KEY, v ? '1' : '0');
  } catch { /* ignore */ }
  return v;
}

// Broad predicate for "Sadece Metin" mode: ANY block containing editable text
// (plain text, tables, framed/bordered headings & paragraphs, OCR text, inserted text),
// while locking out pure visuals (photos, _storyVisual, shapes, graphics, backgrounds).
export function blockContainsText(b) {
  if (!b || b.deleted || b.bgLocked || b._cleanBg || b._ghostBg || b._storyVisual || b.watermark || b._outerFrame) return false;
  if (b.inserted) return b.inserted.type === 'text';
  if (!Array.isArray(b.parts) || !b.parts.length) return false;
  return b.parts.some((p) => p && (
    p.editable === true
    || p.kind === 'text'
    || p.kind === 'instext'
    || p.obj === 'text'
    || p.addedText
    || p.addedTable
    || !!(p.edit && (p.edit.tableSpec || (p.edit.runs && p.edit.runs.length)))
  ));
}

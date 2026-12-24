// fix198: mobile "Geri Dön" button at the top of the left "Sayfalar" drawer -> Welcome / Home screen.
// The current document is flushed to autosave first (never deleted), so "Son dosya" can resume it.
import { autosave } from '../../core/autosave.js';
import { clearActiveDoc } from '../../app/sessionResume.js';
import { closeMobileSheet } from '../mobile/mobileSheets.js';

// fix200 (t427u): outline Home icon (no extra left arrow next to the drawer arrows)
export const SB_BACK_ARROW_SVG = '<svg class="icon icon-sm sb-back-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/></svg>';

export async function goHomeFromSidebar(app) {
  if (!app || app._goingHome) return false;
  app._goingHome = true;
  try {
    const sb = app.sidebar;
    if (sb) {
      if (sb.mobileMultiMode && typeof sb.setMobileMultiMode === 'function') sb.setMobileMultiMode(false);
      if (typeof sb.setCollapsed === 'function') sb.setCollapsed(true);
    }
    try { closeMobileSheet(); } catch { /* ignore */ }
    if (app.mobileMultiSelect && app.mobileShell && typeof app.mobileShell.setMultiSelect === 'function') {
      try { app.mobileShell.setMultiSelect(false); } catch { /* ignore */ }
    }
    // persist the latest edits before the session is torn down
    if (app.session && typeof app.flushSave === 'function') {
      try { app.flushSave(); } catch { /* ignore */ }
    }
    let saved = null;
    try {
      saved = autosave.enabled() ? await Promise.race([autosave.load(), new Promise((r) => setTimeout(() => r(null), 4000))]) : null;
    } catch { saved = null; }
    if (saved && !(saved.bytes && saved.bytes.length)) saved = null;
    // leaving on purpose: do not auto-reopen this document on the next launch; the autosave itself stays
    clearActiveDoc();
    if (typeof app.showWelcome === 'function') app.showWelcome(saved);
    // on mobile the drawer (z-index 65) would otherwise float above the welcome screen (z-index 50)
    const sbEl = (sb && sb.el) || (typeof document !== 'undefined' ? document.getElementById('sidebar') : null);
    if (sbEl) sbEl.hidden = true;
    return true;
  } finally {
    app._goingHome = false;
  }
}

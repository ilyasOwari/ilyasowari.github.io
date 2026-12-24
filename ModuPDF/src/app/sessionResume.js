// Active-session resume after mobile tab discard/reload and background RAM trim.
import { isMobileDevice } from '../ui/workspace/rasterCache.js';
import { clearStash } from '../ui/workspace/previewStash.js';

const ACTIVE_KEY = 'pdfflow.activeDoc';
const ATTEMPT_KEY = 'pdfflow.resumeAttempt';
const MAX_MOBILE_RESUME_AGE_MS = 2 * 60 * 60 * 1000;

export function markActiveDoc(docId) {
  if (!docId) return;
  try { sessionStorage.setItem(ACTIVE_KEY, String(docId)); sessionStorage.removeItem(ATTEMPT_KEY); } catch { /* ignore */ }
  try { localStorage.setItem(ACTIVE_KEY, JSON.stringify({ docId: String(docId), ts: Date.now() })); } catch { /* ignore */ }
}

export function clearActiveDoc() {
  try { sessionStorage.removeItem(ACTIVE_KEY); sessionStorage.removeItem(ATTEMPT_KEY); } catch { /* ignore */ }
  try { localStorage.removeItem(ACTIVE_KEY); } catch { /* ignore */ }
}

// fix197: startup auto-restore only when the load is NOT an explicit reload AND the
// document was saved/active less than 5 minutes ago. Otherwise Welcome is shown; the
// autosave stays in IndexedDB and "Son dosya" can still resume it.
export const AUTO_RESUME_MAX_AGE_MS = 5 * 60 * 1000;
export function navigationType(env = null) {
  if (env && env.navType) return env.navType;
  try {
    const perf = (env && env.performance) || (typeof performance !== 'undefined' ? performance : null);
    const nav = perf && perf.getEntriesByType ? perf.getEntriesByType('navigation')[0] : null;
    if (nav && nav.type) return nav.type;
    if (perf && perf.navigation && perf.navigation.type === 1) return 'reload';
  } catch { /* ignore */ }
  return 'navigate';
}
function activeTs(docId, env) {
  try {
    const ls = (env && env.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
    const raw = ls && ls.getItem(ACTIVE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && parsed.docId === docId ? Number(parsed.ts || 0) : 0;
  } catch { return 0; }
}

export function shouldAutoResume(saved, env = null) {
  if (!saved || !saved.docId || !(saved.bytes && saved.bytes.length)) return false;
  const docId = String(saved.docId);
  if (navigationType(env) === 'reload') return false;
  const now = env && Number.isFinite(env.now) ? env.now : Date.now();
  const last = Math.max(Number(saved.time || saved.savedAt || saved.updatedAt || 0), activeTs(docId, env));
  if (!(last > 0) || now - last >= AUTO_RESUME_MAX_AGE_MS) return false;
  try {
    const ss = (env && env.sessionStorage) || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
    if (ss) {
      if (ss.getItem(ATTEMPT_KEY) === docId) return false;
      if (ss.getItem(ACTIVE_KEY) === docId) {
        ss.setItem(ATTEMPT_KEY, docId);
        return true;
      }
    }
    if (isMobileDevice(env)) {
      const ls = (env && env.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
      const raw = ls && ls.getItem(ACTIVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.docId === docId && (Date.now() - Number(parsed.ts || 0)) <= MAX_MOBILE_RESUME_AGE_MS) {
          if (ss) ss.setItem(ATTEMPT_KEY, docId);
          return true;
        }
      }
    }
  } catch { /* ignore */ }
  return false;
}

export function handleVisibilityHidden(app) {
  if (!app) return;
  if (typeof app.flushSave === 'function') app.flushSave();
  if (!isMobileDevice()) return;
  try {
    const vis = new Set();
    if (app.workspace && app.workspace.views) {
      for (const [id, pv] of app.workspace.views) if (pv && pv.visible) vis.add(id);
    }
    if (app.rasters && typeof app.rasters.trimOffscreen === 'function') {
      app.rasters.trimOffscreen(vis, { clearStash: true });
    }
    clearStash();
  } catch { /* ignore */ }
}

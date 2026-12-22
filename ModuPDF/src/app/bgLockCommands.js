// fix130: commands for "Arka planı sabitle / hayalet katman".
// Ribbon toggle (all pages) + right-click "Arka plan olarak sabitle / Kilidi aç".
// Both go through undoable commits, so Undo/Redo and autosave keep the state.
import { commitMulti } from '../core/pageOps.js';
import { t } from '../i18n/i18n.js';
import { toast as showToast } from '../ui/common/toast.js';
const toast = (m) => { if (typeof document !== 'undefined') showToast(m); };
import {
  documentBgLockActive, documentHasLockTargets, lockAllBackgrounds, unlockAllBackgrounds,
  setBlocksBgLocked, isBgLocked, lockedBlockAtPoint, withoutLocked, bgLockGroupIds,
} from '../model/bgLock.js';

function dropLockedFromSelection(app) {
  const sel = app.session.selection;
  if (!sel || !sel.pageId) return;
  const page = app.session.pageById(sel.pageId);
  if (!page) return;
  const keep = withoutLocked(page, [...sel.ids]);
  if (keep.length !== sel.ids.size) app.select(page, keep);
}

function repaint(app) {
  for (const p of app.session.pages || []) if (p) p._repaintSeq = (p._repaintSeq || 0) + 1;
  app.ribbon.update();
  app.scheduleSave();
}

export function bgLockState(app) {
  const s = app.session;
  return { enabled: !!s && documentHasLockTargets(s), active: !!s && documentBgLockActive(s) };
}

export function toggleDocumentBgLock(app) {
  const s = app.session;
  if (!s) return;
  const wasActive = documentBgLockActive(s);
  let n = 0;
  commitMulti(app.controller, 'bgLock', () => {
    n = wasActive ? unlockAllBackgrounds(s) : lockAllBackgrounds(s);
    return n > 0;
  });
  if (!n) { toast(t('bgLockNone')); return; }
  dropLockedFromSelection(app);
  repaint(app);
  toast(t(wasActive ? 'bgLockOff' : 'bgLockOn'));
}

/** Right-click target: the locked block under the pointer, else the selection. */
export function bgLockMenuTarget(app, page, pt) {
  const sel = app.session.selection;
  const ids = sel && sel.pageId === page.id ? [...sel.ids] : [];
  if (ids.length) {
    const bs = ids.map((id) => (page.blocks || []).find((b) => b.id === id)).filter(Boolean);
    if (bs.length) return { ids: bs.map((b) => b.id), locked: bs.every(isBgLocked) };
  }
  const lb = lockedBlockAtPoint(page, pt);
  return lb ? { ids: bgLockGroupIds(page, lb), locked: true } : null;
}

export function toggleBlocksBgLock(app, page, ids, lock) {
  if (!page || !ids || !ids.length) return;
  let n = 0;
  app.controller.commit(page, 'bgLock', (p) => { n = setBlocksBgLocked(p, ids, lock); return n > 0; });
  if (!n) return;
  dropLockedFromSelection(app);
  repaint(app);
  toast(t(lock ? 'bgPinDone' : 'bgUnpinDone'));
}

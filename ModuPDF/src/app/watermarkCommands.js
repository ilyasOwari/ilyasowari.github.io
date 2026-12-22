// Ribbon & mobile commands for safely removing / restoring text watermarks
// ("Bu sayfadan kaldır" / "Tüm sayfalardan kaldır"), 100% undoable via Ctrl+Z.
import { t } from '../i18n/i18n.js';
import { toast } from '../ui/common/toast.js';
import { commitMulti } from '../core/pageOps.js';
import { buildCrossPageWatermarkSigSet, getSafeWatermarkGlyphSet } from '../engines/segmentation/safeWatermarks.js';
import { clearSourceForms } from '../engines/render/preview.js';

function refreshPageView(app, p) {
  if (!p) return;
  if (app.rasters) app.rasters.dropPage(p.id);
  if (p.srcIndex !== null && p.srcIndex !== undefined && app.session) {
    try { clearSourceForms(app.session.analysis(p.srcIndex)); } catch { /* ignore */ }
  }
  const v = app.workspace && app.workspace.view && app.workspace.view(p.id);
  if (v) { v.purge(); v.render(true); }
}

function deselectHiddenWatermark(app, p) {
  if (!app.session || app.session.selection.pageId !== p.id) return;
  const keep = [...app.session.selection.ids].filter((bid) => {
    const b = (p.blocks || []).find((x) => x && x.id === bid);
    return !(b && (b._safeWatermark || b.watermark));
  });
  if (keep.length !== app.session.selection.ids.size) app.select(p, keep);
}

export function watermarkCmdState(app) {
  const p = app && app.currentPage ? app.currentPage() : null;
  if (!p || p.srcIndex === null || p.srcIndex === undefined) return { enabled: false, active: false };
  return { enabled: true, active: !!p.hideWatermark };
}

export function openWatermarkMenu(app, anchor) {
  const p = app.currentPage();
  if (!p || p.srcIndex === null || p.srcIndex === undefined) return;
  const r = anchor ? anchor.getBoundingClientRect() : { left: 220, bottom: 100 };
  const pdfPages = (app.session.pages || []).filter((x) => x && x.srcIndex !== null && x.srcIndex !== undefined);
  const hiddenCount = pdfPages.filter((x) => x.hideWatermark).length;
  const items = [];
  if (!p.hideWatermark) {
    items.push({ label: t('wmRemovePage'), icon: 'cover', cmd: 'wmRemovePage' });
    if (pdfPages.length > 1) items.push({ label: t('wmRemoveAll'), icon: 'cover', cmd: 'wmRemoveAll' });
  } else {
    items.push({ label: t('wmRestorePage'), icon: 'reset', cmd: 'wmRestorePage' });
    if (pdfPages.length > hiddenCount) items.push({ label: t('wmRemoveAll'), icon: 'cover', cmd: 'wmRemoveAll' });
    if (hiddenCount > 1) items.push({ label: t('wmRestoreAll'), icon: 'reset', cmd: 'wmRestoreAll' });
  }
  app.contextMenu.show(r.left, r.bottom + 4, items);
}

export function handleWatermarkCmd(app, C, cmd, args = {}) {
  if (cmd === 'watermarkMenu') { openWatermarkMenu(app, args.anchor); return; }
  const s = app.session;
  if (!s) return;
  const pdfPages = (s.pages || []).filter((x) => x && x.srcIndex !== null && x.srcIndex !== undefined);
  if (cmd === 'wmRemovePage') {
    const p = app.currentPage();
    if (!p || p.srcIndex === null || p.srcIndex === undefined) return;
    if (!s._safeWmSigs && pdfPages.length >= 2) s._safeWmSigs = buildCrossPageWatermarkSigSet(s);
    const wmSet = getSafeWatermarkGlyphSet(s, p.srcIndex, s._safeWmSigs);
    if (!wmSet.size) { toast(t('wmNoneFound')); return; }
    C.commit(p, 'hideWatermark', (pg) => { pg.hideWatermark = true; return true; });
    deselectHiddenWatermark(app, p);
    refreshPageView(app, p);
    toast(t('wmRemovedOne'));
    return;
  }
  if (cmd === 'wmRemoveAll') {
    const sigSet = buildCrossPageWatermarkSigSet(s);
    s._safeWmSigs = sigSet;
    const targets = pdfPages.filter((p) => !p.hideWatermark && getSafeWatermarkGlyphSet(s, p.srcIndex, sigSet).size > 0);
    if (!targets.length) { toast(t('wmNoneFound')); return; }
    commitMulti(C, 'hideWatermarkAll', () => {
      for (const p of targets) { s.ensurePage(p); p.hideWatermark = true; }
      return true;
    });
    for (const p of targets) { deselectHiddenWatermark(app, p); refreshPageView(app, p); }
    toast(t('wmRemovedAll').replace('{n}', String(targets.length)));
    return;
  }
  if (cmd === 'wmRestorePage') {
    const p = app.currentPage();
    if (!p || !p.hideWatermark) return;
    C.commit(p, 'restoreWatermark', (pg) => { pg.hideWatermark = false; return true; });
    refreshPageView(app, p);
    toast(t('wmRestoredOne'));
    return;
  }
  if (cmd === 'wmRestoreAll') {
    const targets = pdfPages.filter((p) => p.hideWatermark);
    if (!targets.length) return;
    commitMulti(C, 'restoreWatermarkAll', () => {
      for (const p of targets) p.hideWatermark = false;
      return true;
    });
    for (const p of targets) refreshPageView(app, p);
    toast(t('wmRestoredAll').replace('{n}', String(targets.length)));
  }
}

// Per-page "Görsel Modu" toggle + background/alignment ribbon popovers mixed into App.prototype.
import { t } from '../i18n/i18n.js';
import { toast } from '../ui/common/toast.js';
import { showLoading, hideLoading } from '../ui/common/modal.js';
import { alignMenuItems } from '../ui/workspace/contextMenu.js';
import { snapshotPage, restorePage } from '../core/history.js';
import { dehydrateBlocks, collectSessionImageIds, imageStore } from '../core/imageStore.js';
import { applyPageMode, getEffectivePageMode, classifyPageTier, hasBlankPageImages } from '../engines/story/pageModes.js';
import { isFlatScanPage } from '../engines/image/scanRegionOps.js';
import { clearSourceForms } from '../engines/render/preview.js';
import { closeScanFillBar } from '../ui/workspace/scanFillBar.js';
import { syncPaintSelToolbar } from '../ui/workspace/paintSelToolbar.js';

const canUseImageMode = (p) => !!(p && ((p.srcIndex !== null && p.srcIndex !== undefined) || p._pageMode === 'safePatch' || hasBlankPageImages(p)));

function finishModeChange(app, s, page, mode, opts) {
  closeScanFillBar();
  dehydrateBlocks(page.blocks);
  s.dirty = true;
  if (s.selection && s.selection.pageId === page.id) app.select(page, []);
  if (app.rasters) app.rasters.dropPage(page.id, { keepOrig: true });
  if (page.srcIndex !== null && page.srcIndex !== undefined) clearSourceForms(s.analysis(page.srcIndex));
  if (s.images) {
    const keep = collectSessionImageIds(s);
    s.images.prune(keep);
    if (imageStore() === s.images) imageStore().prune(keep);
  }
  const v = app.workspace && app.workspace.view && app.workspace.view(page.id);
  if (v) { v.purge(); v.render(true); }
  app.bus.emit('page:changed', page);
  app.bus.emit('history');
  syncPaintSelToolbar(app);
  const msgKey = opts.toastKey || (mode === 'flatBg' || mode === 'story' ? 'pmSwitchedFlatBg' : (mode === 'safePatch' ? 'pmSwitchedSafePatch' : 'pmSwitchedModular'));
  toast(t(msgKey));
}

export const pageModeCommands = {
  bgMenu(anchor) {
    const r = anchor ? anchor.getBoundingClientRect() : { left: 200, bottom: 100 };
    this.contextMenu.show(r.left, r.bottom + 4, [
      { label: t('whiteBg'), icon: 'bgWhite', cmd: 'bg', args: { mode: 'white' } },
      { label: t('naturalBg'), icon: 'bgRemove', cmd: 'bg', args: { mode: 'natural' } },
      { label: t('ctxBringBack'), icon: 'reset', cmd: 'bg', args: { mode: null } },
    ]);
  },

  alignMenu(anchor, _count = this.session.selection.ids.size) {
    const r = anchor ? anchor.getBoundingClientRect() : { left: 260, bottom: 100 };
    const page = this.selPage();
    const ids = [...this.session.selection.ids];
    this.contextMenu.show(r.left, r.bottom + 4, alignMenuItems(page, ids));
  },

  pageModeState() {
    const p = this.currentPage();
    if (!canUseImageMode(p)) return { enabled: false, active: false };
    const active = getEffectivePageMode(this.session, p) === 'safePatch' || isFlatScanPage(this.session, p);
    return { enabled: true, active };
  },

  async toggleImageMode(pageArg = null) {
    const s = this.session;
    const page = pageArg || this.currentPage();
    if (!s || !canUseImageMode(page)) return false;
    const curMode = getEffectivePageMode(s, page);
    if (curMode === 'safePatch' || isFlatScanPage(s, page)) {
      if (page.srcIndex === null || page.srcIndex === undefined) {
        return this.setPageMode('modular', page, { toastKey: 'pmSwitchedAuto' });
      }
      if (page._preSafePatchSnap) {
        const snap = page._preSafePatchSnap;
        delete page._preSafePatchSnap;
        restorePage(page, snap);
        page._modeEpoch = (page._modeEpoch || 0) + 1;
        finishModeChange(this, s, page, page._pageMode || 'modular', { toastKey: 'pmSwitchedAuto' });
        return true;
      }
      const autoTier = classifyPageTier(s.analysis(page.srcIndex), { workDoc: s.workDoc }).tier;
      return this.setPageMode(autoTier === 'safePatch' ? 'modular' : autoTier, page, { toastKey: 'pmSwitchedAuto', force: true });
    }
    const ok = await this.setPageMode('safePatch', page);
    if (ok && this.setTool) this.setTool('select');
    return ok;
  },

  async enableImageModeAllPages() {
    const s = this.session;
    if (!s || !Array.isArray(s.pages) || !s.pages.length) return false;
    const targets = s.pages.filter((p) => canUseImageMode(p) && getEffectivePageMode(s, p) !== 'safePatch');
    if (!targets.length) { toast(t('pmSwitchedAllSafePatch')); return true; }
    this.busy = true;
    showLoading(t('preparing'));
    await new Promise((r) => setTimeout(r, 20));
    let changed = 0;
    try {
      for (const page of targets) {
        page.storyPending = false;
        if (this.storyQueue && this.storyQueue.dequeuePage) this.storyQueue.dequeuePage(page.id);
        s.ensurePage(page);
        const before = snapshotPage(page);
        if (page.srcIndex !== null && page.srcIndex !== undefined) page._preSafePatchSnap = before;
        page._modeEpoch = (page._modeEpoch || 0) + 1;
        const ok = await applyPageMode(s, page, 'safePatch');
        if (!ok) continue;
        closeScanFillBar();
        dehydrateBlocks(page.blocks);
        if (this.rasters) this.rasters.dropPage(page.id, { keepOrig: true });
        if (page.srcIndex !== null && page.srcIndex !== undefined) clearSourceForms(s.analysis(page.srcIndex));
        const v = this.workspace && this.workspace.view && this.workspace.view(page.id);
        if (v) { v.purge(); if (v.visible) v.render(true); }
        changed++;
      }
      if (changed > 0) {
        s.dirty = true;
        if (s.selection && s.selection.pageId) { const sp = s.pageById(s.selection.pageId); if (sp) this.select(sp, []); }
        if (s.images) {
          const keep = collectSessionImageIds(s);
          s.images.prune(keep);
          if (imageStore() === s.images) imageStore().prune(keep);
        }
        if (this.setTool) this.setTool('select');
        this.bus.emit('history');
        this.ribbon && this.ribbon.update();
        toast(t('pmSwitchedAllSafePatch'));
      }
      return changed > 0;
    } catch (err) {
      console.error('enableImageModeAllPages failed', err);
      toast(t('errGeneric') + ': ' + (err?.message || err), { error: true });
      return false;
    } finally {
      this.busy = false;
      hideLoading();
    }
  },

  async setPageMode(mode, pageArg = null, opts = {}) {
    const s = this.session;
    const page = pageArg || this.currentPage();
    if (!s || !canUseImageMode(page)) return false;
    const curMode = getEffectivePageMode(s, page);
    if (!opts.force && curMode === mode && !(mode === 'flatBg' && page._pageMode === 'story')) return false;

    page.storyPending = false;
    if (this.storyQueue && this.storyQueue.dequeuePage) this.storyQueue.dequeuePage(page.id);
    s.ensurePage(page);
    const before = snapshotPage(page);
    const prevEpoch = page._modeEpoch || 0;
    if (mode === 'safePatch' && curMode !== 'safePatch' && page.srcIndex !== null && page.srcIndex !== undefined) page._preSafePatchSnap = before;
    else if (mode !== 'safePatch') delete page._preSafePatchSnap;
    page._modeEpoch = prevEpoch + 1;
    this.busy = true;
    showLoading(t('preparing'));
    await new Promise((r) => setTimeout(r, 20));
    try {
      const ok = await applyPageMode(s, page, mode);
      if (!ok) { page._modeEpoch = prevEpoch; return false; }
      // Mode transitions are controlled explicitly via the Görsel Modu toggle, never exited by Ctrl+Z.
      finishModeChange(this, s, page, mode, opts);
      return true;
    } catch (err) {
      console.error('setPageMode failed', err);
      restorePage(page, before);
      page._modeEpoch = prevEpoch;
      toast(t('errGeneric') + ': ' + (err?.message || err), { error: true });
      return false;
    } finally {
      this.busy = false;
      hideLoading();
    }
  },
};

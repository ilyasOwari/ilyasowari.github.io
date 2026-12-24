// ModuPDF — İlyas S. KATIRCI — application shell.
import { Session, OpenError } from './core/session.js';
import { Controller } from './core/controller.js';
import { EventBus } from './core/eventBus.js';
import { autosave } from './core/autosave.js';
import { t, onLang } from './i18n/i18n.js';
import { h } from './ui/common/dom.js';
import { toast } from './ui/common/toast.js';
import { initTooltips } from './ui/common/tooltip.js';
import { showLoading, hideLoading } from './ui/common/modal.js';
import { renderWelcome } from './ui/welcome.js';
import { Ribbon } from './ui/ribbon/ribbon.js';
import { MobileShell } from './ui/mobile/mobileShell.js';
import { Sidebar } from './ui/sidebar/sidebar.js';
import { Workspace } from './ui/workspace/workspace.js';
import { FloatingToolbar } from './ui/workspace/floatingToolbar.js';
import { ContextMenu, blockMenuItems } from './ui/workspace/contextMenu.js';
import { TiltOverlay } from './ui/workspace/tiltOverlay.js';
import { showSplitToolbar, hideSplitToolbar } from './ui/workspace/splitToolbar.js';
import { showCropToolbar, hideCropToolbar, isCropTool, captureCropTarget } from './ui/workspace/cropToolbar.js';
import { syncPaintSelToolbar } from './ui/workspace/paintSelToolbar.js';
import { RasterCache } from './ui/workspace/rasterCache.js';
import { markActiveDoc, clearActiveDoc, shouldAutoResume, handleVisibilityHidden } from './app/sessionResume.js';
import { teardownSession } from './app/sessionTeardown.js';
import { editCommands } from './app/editCommands.js';
import { mergeTextCellsOnMainPage } from './app/mergeTextCellCommand.js';
import { pasteOps } from './app/pasteOps.js';
import { step2Commands } from './app/step2Commands.js';
import { pageModeCommands } from './app/pageModeCommands.js';
import { ocrScan } from './app/ocrScan.js';
import { ocrBatch } from './app/ocrBatch.js';
import { appActions } from './app/appActions.js';
import { fileImport } from './app/fileImport.js';
import { depotCommands } from './app/depotCommands.js';
import { askPassword, openSettings, askConfirmReplaceDoc } from './ui/modals/simpleModals.js';
import { openHugePdfModal } from './ui/modals/hugePdfModal.js';
import { findBlock } from './model/blockOps.js';
import { bgLockState, toggleDocumentBgLock, toggleBlocksBgLock } from './app/bgLockCommands.js';
import { watermarkCmdState, handleWatermarkCmd } from './app/watermarkCommands.js';
import { withoutLocked } from './model/bgLock.js';
import { isFreeFlowOn, isBlockFree, setFreeFlow, setMagnet } from './core/freeFlow.js';
import { canAlignBlocksOnPage } from './model/alignOps.js';
import { fallbackSrcIndex } from './model/blockState.js';
import { edgeFill, inkColor, dominantColors } from './ui/workspace/compose.js';
import { openCoverColorPicker, closeCoverColorPicker } from './ui/modals/coverColorPicker.js';
import { openScanFillBar, closeScanFillBar, syncScanFillBar } from './ui/workspace/scanFillBar.js';
import { closeOcrVerifyPanel } from './ui/modals/ocrVerifyPanel.js';
import { initDocumentCorridors } from './engines/story/pageModes.js';
import { splitNonNativeArea } from './engines/image/maskCrop.js';
import { cleanupTransientScanSelections } from './engines/image/scanRegionOps.js';
import { StoryQueue } from './app/storyQueue.js';
import { mountStoryConvertBar } from './ui/modals/storyConvertBar.js';
import { defaultPageNums, detectOldPageNumbers, removeOldPageNumbers } from './model/pageNumbers.js';
import { askRemoveOldPageNums } from './ui/modals/simpleModals.js';
import { commitMulti } from './core/pageOps.js';
import { openPageNumbers } from './ui/modals/pageNumbersModal.js';
import { showToolHint, hideToolHint } from './ui/common/toolHint.js';
import { icon } from '../assets/icons/icons.js';
import { APP_VERSION } from './core/version.js';
import { useImageStore, dehydratePage } from './core/imageStore.js';
import { initSaas } from './core/saasClient.js';
import { expandLinked, isLinkSelection, unlinkBlocks, editTargets } from './model/blockLinks.js';
import { removePageAutoPads, removeBatchAutoPads, toggleWhiteAll } from './app/autoPadCommands.js';
import { appMisc } from './app/appMisc.js';
const $ = (id) => document.getElementById(id);

class App {
  constructor() {
    this.bus = new EventBus();
    this.zoom = 1;
    this.toolSticky = false;
    this.textOnlyMode = false;
    this.mobileMultiSelect = false;
    this._copySeq = 0;
    this.pending = new Set();
    this.fontFaces = new Map();
    this.session = null;
    this.ribbon = new Ribbon($('ribbon'), this);
    this.workspace = new Workspace($('workspace'), this);
    this.sidebar = new Sidebar($('sidebar'), this);
    this.floating = new FloatingToolbar(this);
    this.contextMenu = new ContextMenu(this);
    this.tiltOverlay = new TiltOverlay(this);
    this.mobileShell = new MobileShell(this);
    this.mobileShell.mount();
    this.wire();
  }

  wire() {
    initTooltips();
    $('file-input').addEventListener('change', (e) => { const fs = [...(e.target.files || [])]; e.target.value = ''; if (fs.length) this.openFiles(fs); });
    this.bus.on('page:changed', (page) => { if (this._suppressNextPageRender === page.id) return; const v = this.workspace.view(page.id); if (v) v.render(); syncScanFillBar(page); this.afterChange(); });
    this.bus.on('scan:holePunched', ({ page, holeId, rect }) => { openScanFillBar(this, page, holeId, rect); });
    this.bus.on('pages:changed', () => { this.workspace.sync(); this.sidebar.sync(); this.afterChange(); });
    this.bus.on('selection', () => { this.refreshSelection(); });
    this.bus.on('history', () => { this.ribbon.update(); if (this.mobileShell) this.mobileShell.sync(); });
    this.bus.on('reveal', (page) => this.workspace.reveal(page));
    this.bus.on('page:rendered', (view) => { this.sidebar.refresh(view); if (this.session.selection.pageId === view.page.id) { view.refreshSelection(); this.floating.show(); } });
    this.bus.on('zoom', () => { this.ribbon.update(); this.floating.show(); syncScanFillBar(); this.scheduleSave(2500); });
    this.bus.on('scroll', () => {
      if (this.storyQueue) this.storyQueue.noteActivity(); this.floating.show();
      if (this.contextMenu && this.contextMenu.el && this.floating.isOutOfView(0.10)) this.hideContextMenu();
      clearTimeout(this.scrollT); clearTimeout(this.storyNavT);
      this.scrollT = setTimeout(() => { this.sidebar.setActive(this.workspace.currentPageId()); this.ribbon.update(); this.updateStatus(); this.scheduleSave(2500); }, 80);
      this.storyNavT = setTimeout(() => { if (this.storyQueue && (this.session?.isStoryDoc || this.storyQueue.queue.length || this.session?.pages?.some((p) => p && p.storyPending))) this.storyQueue.onNavigate(this.workspace.currentPageId()); }, 220);
    });
    document.addEventListener('keydown', (e) => this.onKey(e), { capture: true });
    document.addEventListener('contextmenu', (e) => {
      if (!e.defaultPrevented) this.hideContextMenu();
      // text fields keep the browser menu (copy / paste)
      if (e.target.closest && e.target.closest('input, textarea, [contenteditable]')) return;
      e.preventDefault();
    });
    document.addEventListener('pointerdown', (e) => {
      if (this.storyQueue) this.storyQueue.noteActivity(); if (e.button !== 0 || !this.session || $('welcome').hidden === false) return;
      if (document.getElementById('overlay-root').children.length) return;
      if (e.target.closest('.page, .workspace, .ftb, .ctx, .it-pop, .modal-back, .sb-item, .depot-panel, .m-topbar, .m-dock, .m-pills, .m-sheet-backdrop, .m-depot-pop, button, input, select, textarea, a, label, [role="menuitem"]')) return;
      this.hideContextMenu();
      if (this.session.tool === 'crop' || this.session.tool === 'insertSpot') this.setTool('select');
      if (this.session.selection.ids.size) this.select(null, []);
    });
    window.addEventListener('blur', () => { this._blurSinceCopy = true; });
    // tab hidden / browser closing: write the pending state right away
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { if (this.session) markActiveDoc(this.session.docId); handleVisibilityHidden(this); } });
    window.addEventListener('pagehide', () => { if (this.session) markActiveDoc(this.session.docId); this.flushSave(); });
    window.addEventListener('beforeunload', (e) => { if (this.session && this.session.dirty) { e.preventDefault(); e.returnValue = t('unsavedWarn'); return t('unsavedWarn'); } });
    // drop a new PDF onto the workspace
    const ws = $('workspace');
    ws.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
    ws.addEventListener('drop', (e) => { if ([...(e.dataTransfer?.types || [])].includes('application/x-pdfflow-depot')) return; const f = [...(e.dataTransfer?.files || [])][0]; if (f) { e.preventDefault(); if (/^image\//.test(f.type)) this.insertImageFile(f, { instant: true }); else this.confirmReplace(() => this.openFile(f)); } });
    window.addEventListener('wheel', (e) => {
      if (this.storyQueue) this.storyQueue.noteActivity(); if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (!this.session || $('welcome').hidden === false || document.getElementById('overlay-root').children.length) return;
      const r = ws.getBoundingClientRect();
      const inWs = e.target && ws.contains(e.target);
      const pt = inWs ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: r.width / 2, y: r.height / 2 };
      const baseZ = (this.workspace._gpuZoom ? this.workspace._gpuZoom.targetZ : this.zoom) || 1;
      const step = Math.abs(e.deltaY) < 40 ? (e.deltaY < 0 ? 1.06 : 1 / 1.06) : (e.deltaY < 0 ? 1.12 : 1 / 1.12);
      this.workspace.zoomPreview(baseZ * step, pt);
    }, { passive: false, capture: true });
    document.addEventListener('paste', (e) => this.handlePasteEvent(e));
    onLang(() => this.relabel());
  }

  async start() {
    this.showWelcome(null);
    await initSaas(this);
    let saved = null;
    try {
      saved = autosave.enabled() ? await Promise.race([autosave.load(), new Promise((r) => setTimeout(() => r(null), 4000))]) : null;
    } catch (e) { console.warn('autosave load', e); saved = null; }
    // only offer a usable saved document
    if (saved && !(saved.bytes && saved.bytes.length)) saved = null;
    if (saved && !this.session) { if (shouldAutoResume(saved)) this.resume(saved).catch(() => this.showWelcome(saved)); else this.showWelcome(saved); }
  }
  showWelcome(saved) {
    if (!saved && this.session) clearActiveDoc();
    if (this.depotPanel) this.depotPanel.hide();
    teardownSession(this, { clearSession: true });
    $('welcome').hidden = false;
    if (this.mobileShell) { if (this.mobileShell.dismissPastePill) this.mobileShell.dismissPastePill(); this.mobileShell.sync(); }
    renderWelcome($('welcome'), { onFile: (fs) => (Array.isArray(fs) ? this.openFiles(fs) : this.openFile(fs)), hasResume: !!saved, resumeName: saved ? saved.name + '.pdf' : '', onResume: () => this.resume(saved), onSample: () => this.openSamplePdf() });
  }
  relabel() {
    if (!this.session) { this.start(); return; }
    document.documentElement.lang = t('appName') && (localStorage.getItem('pdfflow.lang') || 'tr');
    this.ribbon.render(); this.sidebar.render(); if (this.floating) this.floating.destroy(); this.floating = new FloatingToolbar(this); this.workspace.relayout(); this.updateStatus();
    if (this.mobileShell) this.mobileShell.relabel();
    if (this.storyBar) { this.storyBar.destroy(); this.storyBar = mountStoryConvertBar(this, this.storyQueue); this.storyBar.show(); this.storyBar.update(this.storyQueue?.getState?.()); }
    if (this.depotPanel) this.depotPanel.relabel();
  }

  // ---------- open ---------- (handled by src/app/fileImport.js)
  // restore = a saved last document (autosave.load()) being reopened
  async openBytes(bytes, name, restore = null, opts = null) {
    teardownSession(this);
    showLoading(t('loading'));
    const timer = setTimeout(() => showLoading(t('preparing')), 1500);
    try {
      const onHugePdf = restore ? null : async (info) => {
        if (opts && (opts.hugePdfMode === 'a3' || opts.hugePdfMode === 'original')) return opts.hugePdfMode;
        clearTimeout(timer); hideLoading();
        const mode = await openHugePdfModal({ fileName: name, ...info });
        if (mode && mode !== 'cancel') showLoading(t('loading'));
        return mode;
      };
      const s = await Session.open(bytes, name, (wrong) => { hideLoading(); return askPassword(wrong).then((v) => { showLoading(t('loading')); return v; }); }, { onHugePdf });
      useImageStore(s.images);
      s.docId = (restore && restore.docId) || `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      let view = null;
      if (restore) {
        for (const [id, url] of restore.images || []) s.images.map.set(id, url);
        const n0 = s.pages.length;
        if (Array.isArray(restore.pages) && restore.pages.length && restore.pages.every((p) => p && (p.srcIndex === null || (p.srcIndex >= 0 && p.srcIndex < n0)))) {
          s.pages = restore.pages.map((p) => {
            const prepared = !!(p.blocks !== null && p.blocks !== undefined) || !!p._storyConverted || !!p._pageMode
              || !!(p.deleted && p.deleted.length) || !!(p.erase && p.erase.length) || !!p.whiteBg;
            return { ...p, version: prepared ? 1 : 0 };
          });
          s.pages.forEach(dehydratePage); // v5.1 saves kept pictures inline
          s.dirty = restore.dirty !== false;
        }
        const st = restore.settings || {};
        if (st.pageNums) s.pageNums = { ...st.pageNums };
        s.oldPageNumsAsked = !!st.oldPageNumsAsked;
        s.freeFlow = typeof st.freeFlow === 'boolean' ? st.freeFlow : true;
        if (typeof st.magnet === 'boolean') s.magnet = st.magnet;
        if (s.magnet) s.freeFlow = false;
        s.lockPage = false;
        s.insertFlow = false;
        view = { zoom: st.zoom || null, pageIndex: st.pageIndex ?? null };
      }
      if (this.session && this.session !== s && typeof this.session.dispose === 'function') this.session.dispose();
      this.session = s; markActiveDoc(s.docId);
      this.controller = new Controller(s, this.bus);
      this.rasters = new RasterCache(s);
      this.fileHandle = null;
      this.storyQueue = new StoryQueue(this, { onStateChange: (st) => this.storyBar && this.storyBar.update(st) });
      await initDocumentCorridors(this, s, restore ? { ...restore, _view: view } : null, mountStoryConvertBar);
      // remember this document (a new one replaces the previously saved one)
      if (autosave.enabled() && (!restore || !restore.docId)) autosave.saveDoc(s, this.viewState()).catch((e) => console.warn('autosave', e));
    } catch (e) {
      if (e instanceof OpenError) console.warn('open failed:', e.code, e.detail || ''); else console.error(e);
      if (e instanceof OpenError && e.code === 'cancelled') return;
      const msg = e instanceof OpenError ? t(e.code) : t('errBroken');
      toast(msg + (e.detail && !(e instanceof OpenError && e.code === 'errNotPdf') ? ` (${String(e.detail).slice(0, 80)})` : ''), { error: true });
    } finally { clearTimeout(timer); hideLoading(); }
  }
  async resume(saved) {
    await this.openBytes(saved.bytes, saved.name + '.pdf', saved);
  }
  viewState() {
    const s = this.session; if (!s || !this.workspace.views.size) return { zoom: this.zoom, pageIndex: 0 };
    const id = this.workspace.currentPageId();
    return { zoom: this.zoom, pageIndex: Math.max(0, s.pages.findIndex((p) => p.id === id)) };
  }
  // write the editing state soon (debounced); settings, zoom and scrolling count too
  scheduleSave(delay = 1500) {
    if (!this.session || !autosave.enabled()) return;
    clearTimeout(this.asT);
    this.asPending = true;
    this.asT = setTimeout(() => this.flushSave(), delay);
  }
  flushSave() {
    clearTimeout(this.asT);
    if (!this.asPending || !this.session) return;
    this.asPending = false;
    autosave.save(this.session, this.viewState()).catch((e) => console.warn('autosave', e));
  }
  showEditor(view = null) {
    $('welcome').hidden = true;
    $('ribbon').hidden = false; $('sidebar').hidden = false; $('statusbar').hidden = false;
    this.ribbon.render();
    this.workspace.build();
    this.sidebar.render();
    if (this.isMobileUi()) this.sidebar.collapseForMobileStart();
    this.initDepot();
    if (this.depotPanel) this.depotPanel.show();
    this.setTool('select');
    if (this.mobileShell) { if (this.mobileShell.dismissPastePill) this.mobileShell.dismissPastePill(); this.mobileShell.sync(); }
    requestAnimationFrame(() => {
      if (view && view.zoom) this.workspace.setZoom(view.zoom); else this.workspace.fitWidth(1.5);
      this.workspace.el.scrollTop = 0;
      const pg = view && view.pageIndex ? this.session.pages[view.pageIndex] : null;
      if (pg) this.workspace.scrollToPage(pg.id);
      this.updateStatus();
    });
    document.title = `${this.session.name} — ${t('appName')}`;
  }
  confirmReplace(onConfirm) {
    if (!this.session || !this.session.dirty) {
      if (typeof onConfirm === 'function') onConfirm();
      return true;
    }
    if (typeof onConfirm === 'function') {
      askConfirmReplaceDoc(onConfirm);
      return false;
    }
    return false;
  }

  // ---------- selection / tools ----------
  select(page, ids) {
    const keepSet = new Set(expandLinked(page, ids || []));
    if (this.session && Array.isArray(this.session.pages)) {
      for (const pg of this.session.pages) {
        const changed = cleanupTransientScanSelections(pg, page && pg.id === page.id ? keepSet : null);
        if (changed) {
          const v = this.workspace && this.workspace.view ? this.workspace.view(pg.id) : null;
          if (v && ((v.orig && v.orig.width > 0) || pg._storyConverted)) v.syncBlocks(v.orig, v.scale, v.token);
          else if (v && v.visible) v.render(true);
        }
      }
    }
    if (page) { const keep = new Set(withoutLocked(page, [...keepSet])); for (const id of [...keepSet]) if (!keep.has(id)) keepSet.delete(id); } // fix130: locked background is never selected
    this.session.selection = { pageId: page ? page.id : null, ids: keepSet };
    this.refreshSelection();
  }
  refreshSelection() {
    const sel = this.session.selection;
    for (const v of this.workspace.views.values()) { v.refreshSelection(); if (sel.pageId === v.page.id && sel.ids.size > 0 && v.blockEls.size === 0 && (v.page.blocks || []).length > 0) v.render(true); }
    this.floating.show(); this.ribbon.update(); syncPaintSelToolbar(this); if (this.mobileShell) this.mobileShell.sync(); this.updateStatus();
  }
  setTool(tool, opts = {}) {
    if (!opts.freeSplit) this._freeSplitOnly = false; // fix136
    const prev = this.session.tool;
    this.session.tool = tool;
    this.toolSticky = tool !== 'select' && !!opts.sticky;
    if (tool !== 'insertSpot') {
      this.pendingInsert = null;
      this.pendingInsertLabel = null;
      this.pendingInsertFreeLabel = null;
    }
    const sel = this.session.selection;
    const cropTarget = isCropTool(tool) ? captureCropTarget(this) : null;
    this._cropTarget = cropTarget;
    for (const v of this.workspace.views.values()) {
      if (v.scissors && tool !== 'split') v.scissors.cancel();
      if (v.crop && tool !== 'crop') v.crop.cancel();
      if (v.freeCrop && tool !== 'lassoCrop' && tool !== 'shapeCrop') v.freeCrop.cancel();
      if (v.insertGuide && tool !== 'insertSpot') v.insertGuide.cancel();
      // Böl ve Ayır started with one block selected: the scissors stay in it
      if (v.scissors && tool === 'split' && prev !== 'split') {
        v.scissors.focusId = sel.pageId === v.page.id && sel.ids.size === 1 ? [...sel.ids][0] : null;
        v.scissors.setMode(opts.splitMode || 'box', opts.splitAxis || 'h');
        if (v.scissors.focusId) v.scissors.renderFocusFrame();
      }
    }
    for (const v of this.workspace.views.values()) {
      v.el.classList.toggle('tool-split', tool === 'split');
      v.el.classList.toggle('split-box-mode', tool === 'split' && (this._splitMode || 'box') === 'box');
      v.el.classList.toggle('tool-erase', tool === 'erase');
      v.el.classList.toggle('tool-marquee', tool === 'marquee');
      v.el.classList.toggle('tool-cover', tool === 'cover' || tool === 'scanArea' || tool === 'restoreArea');
      v.el.classList.toggle('tool-crop', isCropTool(tool));
      v.el.classList.toggle('tool-lassoCrop', tool === 'lassoCrop');
      v.el.classList.toggle('tool-insertSpot', tool === 'insertSpot');
    }
    if (tool === 'split') {
      this._splitMode = opts.splitMode || 'box'; this._splitAxis = opts.splitAxis || 'h';
      hideCropToolbar(); hideToolHint(); showSplitToolbar(this);
    } else if (tool === 'lassoCrop' && this._freeSplitOnly) {
      hideCropToolbar(); hideToolHint(); showSplitToolbar(this);
    } else if (isCropTool(tool)) {
      hideSplitToolbar(); hideToolHint(); showCropToolbar(this);
    } else {
      hideSplitToolbar(); hideCropToolbar();
      if (tool === 'cover') showToolHint(t(this.coverMode === 'letter' ? 'letterHint' : 'coverHint')); else if (tool === 'scanArea') showToolHint(t('scanAreaHint')); else if (tool === 'restoreArea') showToolHint(t('restoreAreaHint')); else if (tool === 'insertSpot') showToolHint(t('insertGuideHint')); else hideToolHint();
    }
    if (tool === 'crop' && cropTarget) { const v = this.workspace.view(cropTarget.pageId); if (v && v.crop) v.crop.start(cropTarget.id); }
    if (tool === 'shapeCrop' && cropTarget) { const v = this.workspace.view(cropTarget.pageId); if (v && v.freeCrop) v.freeCrop.startShape(cropTarget.id, this.shapeCropPreset); }
    this.floating.show(); this.ribbon.update(); syncPaintSelToolbar(this);
    if (this.mobileShell) this.mobileShell.sync();
  }
  selPage() { const s = this.session.selection; return s.pageId ? this.session.pageById(s.pageId) : null; }
  selBlocks() { const p = this.selPage(); if (!p || !p.blocks) return []; return [...this.session.selection.ids].map((id) => findBlock(p, id)).filter(Boolean); }
  currentPage() { return this.session.pageById(this.workspace.currentPageId()) || this.selPage() || this.session.pages[0]; }
  canEdit(page, b) {
    if (b.inserted) return b.inserted.type === 'text' || b.inserted.type === 'image';
    return fallbackSrcIndex(this.session, page) !== null && b.parts.some((p) => p.src || p.kind === 'instext' || p.kind === 'insimg' || p.addedTable);
  }
  hideFloating() { this.floating.hide(); }
  showFloating() { this.floating.show(); }
  hideContextMenu() { this.contextMenu.hide(); }
  markMenuInsert(args) { if (this.ctxPoint) this.ctxPoint.forInsert = !!(args && args.viaMenu); }
  async showContextMenu(x, y, page, pt, onBlock) {
    const cp = { page, pt, at: Date.now() };
    this.ctxPoint = cp;
    this.hideFloating();
    let canPaste = false;
    if (!onBlock) canPaste = await this.probeCanPaste();
    if (this.ctxPoint !== cp) return;
    this.contextMenu.show(x, y, blockMenuItems(this, page, onBlock, { canPaste, pt }));
  }
  toastKey(k) { toast(t(k)); }
  goToPage(id) {
    if (this.storyQueue) this.storyQueue.onNavigate(id);
    this.workspace.scrollToPage(id); this.sidebar.setActive(id); this.ribbon.update();
  }

  // ---------- commands ----------
  cmdState(cmd) {
    const s = this.session;
    if (!s) return { enabled: false };
    const sel = this.selBlocks();
    const page = this.selPage();
    switch (cmd) {
      case 'undo': return { enabled: s.history.canUndo() };
      case 'redo': return { enabled: s.history.canRedo() };
      case 'tool:select': case 'tool:marquee': case 'tool:split': case 'tool:erase': case 'tool:lassoCrop': case 'tool:shapeCrop': case 'tool:cover': case 'coverMenu': {
        const active = s.tool === (cmd === 'coverMenu' ? 'cover' : cmd.slice(5));
        return { enabled: true, active, sticky: !!(active && this.toolSticky) };
      }
      case 'tool:scanArea': case 'tool:restoreArea': {
        if (!this.experimentalOcrEnabled()) return { enabled: false, active: false, tip: t('ocrExperimentalHint') };
        const active = s.tool === cmd.slice(5);
        return { enabled: true, active, sticky: !!(active && this.toolSticky) };
      }
      case 'tool:crop': case 'cropMenu': {
        const active = isCropTool(s.tool);
        return { enabled: true, active, sticky: !!(active && this.toolSticky) };
      }
      case 'freeFlow': return { enabled: true, active: isFreeFlowOn(s) };
      case 'magnet': return { enabled: true, active: s.magnet === true };
      case 'bgLock': return bgLockState(this); case 'textOnly': return { enabled: true, active: !!this.textOnlyMode };
      case 'insertFlow': return { enabled: true, active: !!s.insertFlow };
      case 'pageNums': return { enabled: true, active: !!(s.pageNums && s.pageNums.on) };
      case 'toPrevPage': case 'toNextPageAdj': return { enabled: sel.length > 0 };
      case 'makeFree': return { enabled: sel.length >= 1 && sel.some((b) => !isBlockFree(s, b)) };
      case 'unfree': return { enabled: sel.length >= 1 && sel.some((b) => isBlockFree(s, b)) };
      case 'edit': case 'editText': { const eb = isLinkSelection(page, sel) ? sel.filter((b) => b.inserted && b.inserted.type === 'text') : sel; return { enabled: eb.length >= 1 && eb.every((b) => this.canEdit(page, b)) }; }
      case 'delete': case 'toNextPage': return { enabled: sel.length > 0 };
      case 'merge': return { enabled: sel.length > 1 };
      case 'ungroup': return { enabled: (sel.length === 1 && (sel[0].parts.length > 1 || !!sel[0]._diagram)) || isLinkSelection(page, sel) };
      case 'bgMenu': return { enabled: sel.length > 0 && sel.some((b) => b.parts.some((p) => p.src) || !!b.box || !!b._savedBox || !!(b.inserted && (b.inserted.box || b.inserted._savedBox))) };
      case 'alignCenter': {
        if (!sel.length || !page) return { enabled: false };
        const ids0 = sel.map((b) => b.id);
        const ok = sel.length === 1 || isLinkSelection(page, sel)
          ? canAlignBlocksOnPage(page, ids0, 'centerPage')
          : ['equalizeGrid', 'rowAlign', 'colAlign', 'centerPage'].some((m) => canAlignBlocksOnPage(page, ids0, m));
        return { enabled: ok };
      }
      case 'alignMenu': {
        if (!sel.length || !page) return { enabled: false };
        const ids0 = sel.map((b) => b.id);
        return { enabled: ['equalizeGrid', 'rowAlign', 'colAlign', 'centerPage'].some((m) => canAlignBlocksOnPage(page, ids0, m)) };
      }
      case 'copy': case 'cut': return { enabled: sel.length > 0 };
      case 'scanPage': { if (!this.experimentalOcrEnabled()) return { enabled: false, tip: t('ocrExperimentalHint') }; const p = this.currentPage(); return { enabled: !!p && !!(this.workspace && this.workspace.view(p.id)) }; }
      case 'scanMenu': { if (!this.experimentalOcrEnabled()) return { enabled: false, active: false, tip: t('ocrExperimentalHint') }; const p = this.currentPage(); return { enabled: !!p && !!(this.workspace && this.workspace.view(p.id)), active: s.tool === 'scanArea' || s.tool === 'restoreArea' }; }
      case 'pageSetup': return { enabled: !!(s.pages && s.pages.length) };
      case 'findText': return { enabled: !!(s.pages && s.pages.length), active: !!this.findBarOpen };
      case 'whiteAll': { const p = this.currentPage(); return { enabled: !!p && p.srcIndex !== null, active: !!(p && p.whiteBg) }; } case 'watermarkMenu': return watermarkCmdState(this);
      case 'toggleImageMode': case 'pageModeMenu': return this.pageModeState();
      case 'resetPage': { const p = this.currentPage(); return { enabled: !!p && !!p.blocks }; }
      case 'save': case 'saveAs': return { enabled: true };
      default: return { enabled: true };
    }
  }
  async cmd(cmd, args = {}) {
    if (!this.session || this.busy) return;
    const C = this.controller;
    const page = this.selPage();
    const ids = [...this.session.selection.ids];
    try {
      switch (cmd) {
        case 'undo': C.undo(this.currentPage()); break; case 'redo': C.redo(this.currentPage()); break;
        case 'coverMenu': case 'tool:cover': this.coverMode = 'natural'; this.setTool(this.session.tool === 'cover' ? 'select' : 'cover'); break;
        case 'freeFlow': {
          const on = setFreeFlow(this.session, !this.session.freeFlow);
          toast(t(on ? 'freeFlowOn' : 'freeFlowOff'));
          this.ribbon.update();
          this.scheduleSave();
          break;
        }
        case 'magnet': {
          const on = setMagnet(this.session, this.session.magnet !== true);
          toast(t(on ? 'magnetOn' : 'magnetOff'));
          this.ribbon.update();
          this.scheduleSave();
          break;
        }
        case 'bgLock': toggleDocumentBgLock(this); break; case 'textOnly': this.setTextOnlyMode(!this.textOnlyMode); break;
        case 'mergeTextCell': { const pg = (args.pageId && this.session.pageById(args.pageId)) || page; await mergeTextCellsOnMainPage(this, pg, args.ids || ids); break; }
      case 'bgPin': case 'bgUnpin': { const pg = (args.pageId && this.session.pageById(args.pageId)) || page; toggleBlocksBgLock(this, pg, args.ids || ids, cmd === 'bgPin'); break; }
        case 'insertFlow': this.session.insertFlow = !this.session.insertFlow; toast(t(this.session.insertFlow ? 'insertFlowOn' : 'insertFlowOff')); this.scheduleSave(); break;
        case 'pageNums': openPageNumbers(this, this.session.pageNums || defaultPageNums(), async (cfg) => {
          const s = this.session;
          let matches = [], doDelete = false;
          if (cfg.on && !s.oldPageNumsAsked) {
            matches = detectOldPageNumbers(s);
            if (matches.length) doDelete = await askRemoveOldPageNums();
          }
          commitMulti(this.controller, 'pageNums', () => {
            s.pageNums = cfg;
            if (cfg.on && !s.oldPageNumsAsked) s.oldPageNumsAsked = true;
            if (doDelete && matches.length) {
              removeOldPageNumbers(s, matches);
            }
            return true;
          });
          s.dirty = true;
          this.workspace.relayout();
          this.ribbon.update();
        }); break;
        case 'makeFree': {
          const list = this.selBlocks().filter((b) => !isBlockFree(this.session, b));
          if (!list.length) break;
          const pt = list.length === 1 && this.ctxPoint && Date.now() - this.ctxPoint.at < 60000 ? this.ctxPoint.pt : null;
          const outIds = [];
          for (const b of list) { const id = C.makeFree(page, b.id, list.length === 1 ? pt : null); if (id) outIds.push(id); }
          if (outIds.length) this.select(page, outIds);
          break;
        }
        case 'unfree': {
          const list = this.selBlocks().filter((b) => isBlockFree(this.session, b));
          if (!list.length) break;
          let failed = false;
          for (const b of list) if (!C.unfree(page, b.id)) failed = true;
          if (failed) toast(t('noSpace'));
          this.select(page, list.map((b) => b.id));
          break;
        }
        case 'toPrevPage': case 'toNextPageAdj': {
          await this.moveToPage(page, ids, cmd === 'toPrevPage' ? -1 : 1);
          break;
        }
        case 'tool:select': case 'tool:marquee': case 'tool:split': case 'tool:erase': case 'tool:lassoCrop': case 'tool:shapeCrop': case 'tool:scanArea': case 'tool:restoreArea': {
          const tl = cmd.slice(5);
          if ((tl === 'scanArea' || tl === 'restoreArea') && !this.experimentalOcrEnabled()) break;
          const activeSame = this.session.tool === tl || (tl === 'split' && this.session.tool === 'lassoCrop' && this._freeSplitOnly);
          this.setTool(activeSame && tl !== 'select' ? 'select' : tl);
          break;
        }
        case 'tool:crop': case 'cropMenu': {
          this.setTool(isCropTool(this.session.tool) && !this._freeSplitOnly ? 'select' : 'crop');
          break;
        }
        case 'stickyTool': {
          const tl = args.tool;
          if (!tl || ((tl === 'scanArea' || tl === 'restoreArea') && !this.experimentalOcrEnabled())) break;
          if (this.session.tool === tl && this.toolSticky) this.setTool('select');
          else { if (tl === 'cover') this.coverMode = 'natural'; this.setTool(tl, { sticky: true }); }
          break;
        }
        case 'ctxCrop': {
          const b = this.selBlocks()[0];
          if (!b || !page) break;
          this.setTool(args.mode || 'crop');
          break;
        }
        case 'tiltMode': { const b = this.selBlocks()[0]; if (b && page) this.tiltOverlay.open(page, b); break; }
        case 'layerForward': case 'layerBackward': case 'layerFront': case 'layerBack': { if (page && ids.length) C.reorderLayer(page, ids, cmd.slice(5).toLowerCase()); break; }
        case 'edit': case 'editText': if (page && ids.length) this.editArea(page, editTargets(page, ids)); break;
        case 'addToDepot': if (page && ids.length) this.addSelectionToDepot(page, ids); break;
        case 'delete': if (page && ids.length) { C.remove(page, ids); this.select(page, []); } break;
        case 'merge': {
          if (ids.length < 2) { toast(t('needTwo')); break; }
          const id = C.merge(page, ids);
          if (id) this.select(page, [id]);
          break;
        }
        case 'ungroup': {
          if (isLinkSelection(page, this.selBlocks())) { C.commit(page, 'unlink', (p) => unlinkBlocks(p, ids)); this.select(page, [ids[0]]); break; }
          const b = this.selBlocks()[0];
          if (!b || (b.parts.length < 2 && !b._diagram)) { toast(t('cannotUngroup')); break; }
          const out = C.ungroup(page, b.id);
          if (out) this.select(page, out);
          break;
        }
        case 'swap:up': case 'swap:down': case 'swap:left': case 'swap:right': {
          if (ids.length !== 1) break;
          const r = C.swap(page, ids[0], cmd.slice(5));
          if (r === 'none') toast(t('noSwapNeighbor'));
          else if (r === 'blocked') toast(t('noSpace'));
          else if (r === 'swapped') {
            requestAnimationFrame(() => {
              const wsEl = this.workspace.el, v = this.workspace.view(page.id);
              const bEl = v && v.blockEls && v.blockEls.get(ids[0]) && v.blockEls.get(ids[0]).el;
              if (!wsEl || !bEl) return;
              const vr = wsEl.getBoundingClientRect(), br = bEl.getBoundingClientRect();
              if (br.bottom <= vr.top) wsEl.scrollTo({ top: wsEl.scrollTop + (br.top - vr.top - 8), behavior: 'smooth' });
              else if (br.top >= vr.bottom) wsEl.scrollTo({ top: wsEl.scrollTop + (br.bottom - vr.bottom + 8), behavior: 'smooth' });
            });
          }
          break;
        }
        case 'bgMenu': this.bgMenu(args.anchor); break;
        case 'alignMenu': this.alignMenu(args.anchor, ids.length); break;
        case 'alignCenter': {
          if (!page || !ids.length) break;
          if (ids.length >= 2 && args.anchor && !isLinkSelection(page, this.selBlocks())) { this.alignMenu(args.anchor, ids.length); break; }
          if (C.align(page, ids, 'centerPage') === false) toast(t('noSpace'));
          break;
        }
        case 'align:left': case 'align:centerX': case 'align:right': case 'align:top': case 'align:middleY': case 'align:bottom': case 'align:centerPage': case 'align:equalizeGrid': case 'align:rowAlign': case 'align:colAlign': {
          if (!page || !ids.length) break;
          if (C.align(page, ids, cmd.slice(6)) === false) toast(t('noSpace'));
          break;
        }
        case 'distribute:v': case 'distribute:h': {
          if (!page || ids.length < 3) break;
          if (C.distribute(page, ids, cmd.slice(11)) === false) toast(t('noSpace'));
          break;
        }
        case 'copy': if (this.copySelection()) { this._copySeq++; toast(t('copied')); if (this.mobileShell) this.mobileShell.sync(); } break;
        case 'cut': if (this.cutSelection()) { this._copySeq++; toast(t('cutDone')); } break;
        case 'scanPage': case 'scanCurrentModal': if (this.experimentalOcrEnabled()) await this.scanPageDialog('current'); break;
        case 'scanAllModal': if (this.experimentalOcrEnabled()) await this.scanPageDialog('all'); break;
        case 'scanMenu': if (this.experimentalOcrEnabled()) this.scanMenu(args.anchor); break;
        case 'pageSetup': this.openPageSetup(); break;
        case 'findText': this.openFindBar(); break;
        case 'bg': if (page && ids.length) { C.setBg(page, ids, args.mode); toast(t('bgDone')); } break;
        case 'whiteAll': toggleWhiteAll(this, C); break; case 'watermarkMenu': case 'wmRemovePage': case 'wmRemoveAll': case 'wmRestorePage': case 'wmRestoreAll': handleWatermarkCmd(this, C, cmd, args); break;
        case 'removePageAutoPads': removePageAutoPads(this, C, args, page); break;
        case 'removeBatchAutoPads': removeBatchAutoPads(this, C, args); break;
        case 'resetPage': { const p = args.pageId ? this.session.pageById(args.pageId) : this.currentPage(); if (!p) break; let ok = false; this._suppressNextPageRender = p.id; try { ok = C.resetPage(p); } finally { this._suppressNextPageRender = null; } if (ok) { if (this.session.selection.pageId === p.id) this.select(p, []); this.purgePage(p); toast(t('pageReset')); } break; }
        case 'blankPage': {
          const p = C.addBlankPage(args.after || (this.currentPage() && this.currentPage().id), Number.isInteger(args.insertIndex) ? args.insertIndex : null);
          toast(t('blankAdded'));
          setTimeout(() => this.goToPage(p.id), 50);
          break;
        }
        case 'deletePage': if (args.pageId) C.deletePage(args.pageId); break;
        case 'deletePages': if (Array.isArray(args.pageIds)) C.deletePages(args.pageIds); break;
        case 'reorderPages': {
          if (Array.isArray(args.order) && C.reorderPages(args.order) && args.focusId) {
            this.sidebar.setActive(args.focusId);
          }
          break;
        }
        case 'mergePdf': {
          const targetAfterId = args.after || (this.currentPage() && this.currentPage().id);
          const mergeOpts = Number.isInteger(args.insertIndex) ? { insertIndex: args.insertIndex } : (targetAfterId ? { afterId: targetAfterId } : null);
          let inp = $('merge-pdf-input');
          if (!inp) {
            inp = h('input', { id: 'merge-pdf-input', type: 'file', accept: 'application/pdf,.pdf,image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp,.svg,.avif', multiple: true, hidden: true });
            document.body.append(inp);
          }
          inp.onchange = async () => {
            const fs = [...(inp.files || [])];
            inp.value = '';
            if (fs.length) await this.mergeFiles(fs, mergeOpts);
          };
          inp.click();
          break;
        }
        case 'selectAll': { const p = args.pageId ? this.session.pageById(args.pageId) : this.currentPage(); this.session.ensurePage(p); this.select(p, p.blocks.filter((b) => !b._cleanBg && !b._ghostBg && !b.bgLocked).map((b) => b.id)); break; }
        // only an insert picked from the right-click menu goes to the clicked
        // point; the ribbon, keys and drops use the middle of the screen
        case 'insertText': this.markMenuInsert(args); this.insertText(); break;
        case 'pasteHere': case 'pasteGuided': {
          if (args.viaMenu && this.ctxPoint && this.ctxPoint.page && this.ctxPoint.pt) {
            await this.pasteAtPoint(this.ctxPoint.page, this.ctxPoint.pt);
          } else {
            await this.startGuidedPaste();
          }
          break;
        }
        case 'toNextPage': await this.moveToPage(page, ids, 1); break;
        case 'insertImage': { this.markMenuInsert(args); const inp = $('image-input'); inp.onchange = () => { const f = inp.files[0]; inp.value = ''; if (f) this.insertImageFile(f); }; inp.click(); break; }
        case 'insertShapeMenu': this.markMenuInsert(args); this.insertShapeMenu(args.anchor); break;
        case 'insertTableMenu': this.markMenuInsert(args); this.insertTableMenu(args.anchor); break;
        case 'insertTableModal': this.markMenuInsert(args); this.insertTableModal(); break;
        case 'zoomIn': this.workspace.zoomPreview(((this.workspace._gpuZoom ? this.workspace._gpuZoom.targetZ : this.zoom) || 1) * 1.15); break;
        case 'zoomOut': this.workspace.zoomPreview(((this.workspace._gpuZoom ? this.workspace._gpuZoom.targetZ : this.zoom) || 1) / 1.15); break;
        case 'fitWidth': this.workspace.fitWidth(); break;
        case 'open': this.confirmReplace(() => $('file-input').click()); break;
        case 'settings': openSettings(this); break;
        case 'save': await this.save(false); break;
        case 'saveAs': if (args.anchor) this.saveAsMenu(args.anchor); else await this.save(true); break;
        case 'savePdfAs': await this.save(true); break;
        case 'saveCompressedPdf': await this.saveCompressedPdf(); break;
        case 'saveImg': await this.saveImages(args.type === 'png' ? 'png' : 'jpg'); break;
        case 'toggleImageMode': if (this.textOnlyMode && this.setTextOnlyMode) this.setTextOnlyMode(false); await this.toggleImageMode(); break;
        case 'enableImageModeAllPages': if (this.textOnlyMode && this.setTextOnlyMode) this.setTextOnlyMode(false); await this.enableImageModeAllPages(); break;
        case 'setPageMode': await this.setPageMode(args.mode); break;
        default: break;
      }
    } catch (e) {
      console.error(e);
      toast(t('errGeneric') + ': ' + (e.message || e), { error: true });
    }
    this.ribbon.update();
    if (this.mobileShell) this.mobileShell.sync();
  }
  async splitArea(page, rect) {
    const res = this.controller.split(page, rect);
    if (!res || !res.ok) {
      const storyHit = await splitNonNativeArea(this, page, rect);
      if (storyHit) return;
      toast(t(res && res.reason ? res.reason : 'nothingHere'));
      return;
    }
    this.select(page, res.newIds);
    this.finishToolAction();
  }
  coverArea(page, rect) {
    const view = this.workspace.view(page.id);
    if (this.coverMode === 'letter') {
      // replace lettering drawn as a picture: fill its plain background, then type new text
      const fill = view ? edgeFill(view, rect) : null;
      if (!fill || fill.fit < 0.72) { toast(t('aeBusyBg')); return; }
      const color = inkColor(view, rect, fill);
      const { fit, ...f } = fill; void fit;
      this.controller.cover(page, rect, f);
      this.coverMode = 'natural'; this.finishToolAction();
      this.insertText(null, { page, at: rect, size: Math.max(8, Math.min(48, Math.round(rect.h * 0.62))), color, bold: true });
      return;
    }
    const colors = !view ? [[255, 255, 255]] : dominantColors(view, rect, 6);
    const vr = view && view.el ? view.el.getBoundingClientRect() : null;
    const z = view ? view.z : 1;
    const anchorRect = vr
      ? { left: vr.left + rect.x * z, top: vr.top + rect.y * z, bottom: vr.top + (rect.y + rect.h) * z }
      : null;
    this.finishToolAction();
    this.select(page, []);
    openCoverColorPicker({
      anchorRect,
      colors,
      onPick: (fill) => this.controller.cover(page, rect, fill),
      onCancel: () => closeCoverColorPicker(),
    });
  }
  startLetterReplace() { this.coverMode = 'letter'; this.setTool('cover'); }
  coverMenu() { this.coverMode = 'natural'; this.setTool(this.session.tool === 'cover' ? 'select' : 'cover'); }
  eraseArea(page, rect) {
    this.controller.erase(page, rect);
    this.finishToolAction();
    this.select(page, []);
  }

  // ---------- misc ----------
  afterChange() {
    this.ribbon.update();
    if (this.mobileShell) this.mobileShell.sync();
    if (this.tiltOverlay && this.tiltOverlay.el) this.tiltOverlay.sync();
    else this.floating.show();
    this.updateStatus();
    this.scheduleSave();
  }
}

Object.assign(App.prototype, editCommands, pasteOps, step2Commands, pageModeCommands, ocrScan, ocrBatch, appActions, fileImport, depotCommands, appMisc);
void icon;
// small version tag in the window corner (added first, so it shows even if startup fails)
document.body.appendChild(h('div', { class: 'ver-tag', 'data-testid': 'ver-tag' }, `v${APP_VERSION}`));
try {
  const app = new App();
  window.pdfFlow = app; // handy for debugging/tests
  const started = app.start(); // the opening screen is drawn synchronously, before any await
  if (document.querySelector('#welcome .dropzone')) window.__pfReady = true;
  started.catch((e) => { console.error('start', e); if (!window.__pfReady && window.__pfFail) window.__pfFail(e); });
} catch (e) {
  console.error(e);
  if (window.__pfFail) window.__pfFail(e);
}

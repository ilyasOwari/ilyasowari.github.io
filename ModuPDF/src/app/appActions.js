// Export actions (PDF / PNG / JPG save menu & download) and workspace keyboard shortcuts mixed into App.prototype.
import { t } from '../i18n/i18n.js';
import { h } from '../ui/common/dom.js';
import { toast } from '../ui/common/toast.js';
import { showLoading, hideLoading } from '../ui/common/modal.js';
import { buildOutput } from '../engines/export/exporter.js';
import { compressPdfBytes, formatBytes } from '../engines/export/pdfCompress.js';
import { compressPdfMaximum, shouldShowMaxCompression } from '../engines/export/pdfCompressMax.js';
import { openCompressPdfModal } from '../ui/modals/compressPdfModal.js';
import { openExportSizeModal } from '../ui/modals/exportSizeModal.js';
import { applyExportPageSize, normalizeExportPageSize } from '../engines/export/exportPageSize.js';
import { A3_W, A3_H } from '../engines/pdf/hugePdf.js';
import { fastYield, withActiveJobLock } from '../engines/story/storyScheduler.js';
import { renderImages, makeZip, DPI as IMG_DPI } from '../engines/export/imageExport.js';
import { authorizeSaasAction } from '../core/saasClient.js';
import { isCoarsePointerDevice } from '../ui/mobile/mobileMode.js';
import {
  MAX_GALLERY_SHARE_PAGES, buildImageFiles, canShareImageFiles, openGalleryShareModal,
} from '../ui/modals/galleryShareModal.js';
import { IMAGE_PICKER_THRESHOLD, openImagePagePickerModal } from '../ui/modals/imagePagePickerModal.js';

// Mobile-safe download delivery:
// 1) On touch devices (iOS/Android), prefer native Web Share Sheet ("Dosyalara Kaydet / Paylaş").
// 2) On fallback (or expired user gesture), wrap as application/octet-stream so iOS Safari never
//    navigates the active editor tab to a temporary blob: PDF preview (which causes /uuid 404s).
// 3) On desktop, keep the original Blob MIME type and standard <a download> click.
export async function deliverDownloadBlob(blob, name, { preferShare = false } = {}) {
  if (preferShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
    try {
      const file = new File([blob], name, { type: (blob && blob.type) || 'application/octet-stream' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        return 'shared';
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
      // Fall through to non-navigating blob download (e.g. NotAllowedError after async export).
    }
  }
  const dlBlob = preferShare ? new Blob([blob], { type: 'application/octet-stream' }) : blob;
  const url = URL.createObjectURL(dlBlob);
  const a = h('a', { href: url, download: name, rel: 'noopener', style: { display: 'none' } });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'downloaded';
}

export const appActions = {
  finishToolAction() {
    if (!this.toolSticky) this.setTool('select');
  },

  openRibbonContextMenu(cmd, x, y) {
    const s = this.session;
    if (!s || !this.contextMenu) return false;
    const isSt = (tl) => !!(this.toolSticky && s.tool === tl);
    let items = null;
    if (cmd === 'tool:crop' || cmd === 'cropMenu') {
      items = [
        { label: t('multiCropClassic'), icon: 'crop', cmd: 'stickyTool', args: { tool: 'crop' }, accent: isSt('crop') },
        { label: t('multiCropFreehand'), icon: 'split', cmd: 'stickyTool', args: { tool: 'lassoCrop' }, accent: isSt('lassoCrop') },
        { label: t('multiCropShape'), icon: 'crop', cmd: 'stickyTool', args: { tool: 'shapeCrop' }, accent: isSt('shapeCrop') },
      ];
    } else if (cmd === 'tool:cover') {
      items = [{ label: t('multiCover'), icon: 'cover', cmd: 'stickyTool', args: { tool: 'cover' }, accent: isSt('cover') }];
    } else if (cmd === 'tool:erase') {
      items = [{ label: t('multiErase'), icon: 'erase', cmd: 'stickyTool', args: { tool: 'erase' }, accent: isSt('erase') }];
    } else if (cmd === 'tool:split') {
      items = [{ label: t('multiSplit'), icon: 'split', cmd: 'stickyTool', args: { tool: 'split' }, accent: isSt('split') }];
    } else if (cmd === 'toggleImageMode') {
      items = [{ label: t('imageModeAllPages'), icon: 'image', cmd: 'enableImageModeAllPages' }];
    }
    if (!items) return false;
    this.contextMenu.show(x, y, items);
    return true;
  },

  saveAsMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    const items = [
      { label: t('saveAsPdf'), icon: 'saveAs', cmd: 'savePdfAs', 'data-testid': 'save-pdf' },
      { label: t('saveAsCompressedPdf'), icon: 'compress', cmd: 'saveCompressedPdf', 'data-testid': 'save-compressed-pdf' },
      { label: t('saveAsJpg'), icon: 'image', cmd: 'saveImg', args: { type: 'jpg' }, 'data-testid': 'save-jpg' },
    ];
    this.contextMenu.show(Math.min(r.left, window.innerWidth - 240), r.bottom + 4, items);
  },

  async download(blob, name) {
    const preferShare = !!(isCoarsePointerDevice() || (this.isMobileUi && this.isMobileUi()));
    return deliverDownloadBlob(blob, name, { preferShare });
  },

  // pictures of the final result (exactly what "Kaydet" writes), 300 DPI;
  // one page -> one file, more pages -> a folder named after the PDF
  async saveImages(type) {
    if (!(await authorizeSaasAction(this, 'export_img'))) return;
    const s = this.session;
    let pickedPages = null;
    if (s.pages.length >= IMAGE_PICKER_THRESHOLD) {
      const curPg = this.currentPage ? this.currentPage() : null;
      const curIdx = curPg ? Math.max(1, s.pages.indexOf(curPg) + 1) : 1;
      pickedPages = await openImagePagePickerModal({ totalPages: s.pages.length, currentPage: curIdx, type });
      if (!pickedPages || !pickedPages.length) return;
    }
    const base = (s.name || 'PDF').replace(/[\\/:*?"<>|]+/g, '_');
    const mime = type === 'png' ? 'image/png' : 'image/jpeg';
    const targetCount = pickedPages ? pickedPages.length : s.pages.length;
    const many = targetCount > 1;
    let dir = null, fileH = null;
    if (many && window.showDirectoryPicker) {
      try {
        const root = await window.showDirectoryPicker({ id: 'pdfflow-images', mode: 'readwrite' });
        dir = await root.getDirectoryHandle(base, { create: true });
      } catch (e) { if (e && e.name === 'AbortError') return; dir = null; }
    } else if (!many && window.showSaveFilePicker) {
      try { fileH = await window.showSaveFilePicker({ suggestedName: `${base}.${type}`, types: [{ description: type.toUpperCase(), accept: { [mime]: ['.' + type] } }] }); } catch (e) { if (e && e.name === 'AbortError') return; fileH = null; }
    }
    this.busy = true;
    showLoading(t('saving'));
    try {
      await withActiveJobLock('pdfflow-export', async () => {
        await Promise.allSettled([...this.pending]);
        if (this.storyQueue && this.storyQueue.pauseForExport) await this.storyQueue.pauseForExport();
        else if (this.storyQueue && this.storyQueue.activePromise) await this.storyQueue.activePromise;
        const bytes = await buildOutput(s, { skipUntouchedStory: true });
        const imgs = await renderImages(bytes, type, (i, n) => showLoading(`${t('saving')} ${i} / ${n}`), pickedPages ? { pageIndices: pickedPages } : null);
        const isMobile = !!(isCoarsePointerDevice() || (this.isMobileUi && this.isMobileUi()));
        const downloadZipOrSingle = async () => {
          if (imgs.length === 1) {
            const name = `${base}.${type}`;
            const r = await deliverDownloadBlob(imgs[0].blob, name, { preferShare: false });
            if (r !== 'cancelled') toast(t('savedAs') + name);
          } else {
            const zip = await makeZip([{ name: base + '/', dir: true }, ...imgs.map((f) => ({ name: `${base}/${f.name}`, blob: f.blob }))]);
            const r = await this.download(zip, base + '.zip');
            if (r !== 'cancelled') toast(t('savedAs') + base + '.zip');
          }
        };
        const shareFiles = (!dir && !fileH && isMobile && imgs.length <= MAX_GALLERY_SHARE_PAGES)
          ? buildImageFiles(imgs, base, type)
          : [];
        if (shareFiles.length && canShareImageFiles(shareFiles)) {
          hideLoading();
          const res = await openGalleryShareModal({
            files: shareFiles,
            title: base,
            onZipFallback: downloadZipOrSingle,
          });
          if (res === 'shared') toast(t('gallerySharedToast').replace('{n}', String(imgs.length)));
        } else if (imgs.length === 1 && !dir) {
          const name = `${base}.${type}`;
          if (fileH) { const w = await fileH.createWritable(); await w.write(imgs[0].blob); await w.close(); toast(t('savedAs') + fileH.name); }
          else { const r = await this.download(imgs[0].blob, name); if (r !== 'cancelled') toast(t('savedAs') + name); }
        } else if (dir) {
          for (const f of imgs) { const fh = await dir.getFileHandle(f.name, { create: true }); const w = await fh.createWritable(); await w.write(f.blob); await w.close(); }
          toast(t('savedFolder').replace('{n}', imgs.length) + base);
        } else {
          await downloadZipOrSingle();
        }
        const capped = imgs.find((f) => f.dpi && f.dpi < IMG_DPI);
        if (capped) setTimeout(() => toast(t('imgCapped').replace('{dpi}', capped.dpi).replace('{w}', capped.w).replace('{h}', capped.h), { ms: 6000 }), 400);
      }, { turbo: true });
    } catch (e) {
      console.error(e);
      toast(t('errSave') + (e.message || e), { error: true });
    } finally { this.busy = false; hideLoading(); }
  },

  async save(as, opts = null) {
    if (!(await authorizeSaasAction(this, 'export_pdf'))) return;
    const s = this.session;
    let pageSize = opts && opts.pageSize ? normalizeExportPageSize(opts.pageSize) : null;
    // fix137: ask for the output size only for documents larger than A3 (or opened
    // in lightweight A3 mode); A4 / Letter / A3 documents save directly as original.
    if (as && !pageSize && typeof document !== 'undefined' && needsExportSizeChoice(s.pages, !!s.openedLightweightA3)) {
      const picked = await openExportSizeModal({ pages: s.pages, openedLightweightA3: !!s.openedLightweightA3 });
      if (!picked) return;
      pageSize = normalizeExportPageSize(picked);
    }
    pageSize = pageSize || 'original';
    const baseOut = s.outName;
    const suggestedName = pageSize === 'original'
      ? baseOut
      : baseOut.replace(/\.pdf$/i, '') + `-${pageSize.toUpperCase()}.pdf`;
    let handle = as ? null : this.fileHandle;
    if (as && window.showSaveFilePicker) {
      try {
        handle = await window.showSaveFilePicker({ suggestedName, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
      } catch (e) { if (e && e.name === 'AbortError') return; handle = null; }
    }
    this.busy = true;
    showLoading(t('saving'));
    try {
      await withActiveJobLock('pdfflow-export', async () => {
        await Promise.allSettled([...this.pending]);
        if (this.storyQueue && this.storyQueue.pauseForExport) await this.storyQueue.pauseForExport();
        else if (this.storyQueue && this.storyQueue.activePromise) await this.storyQueue.activePromise;
        let bytes = await buildOutput(s, { skipUntouchedStory: true });
        if (pageSize !== 'original') {
          const sized = await applyExportPageSize(bytes, { pageSize });
          bytes = sized.bytes;
        }
        if (handle) {
          const w = await handle.createWritable(); await w.write(bytes); await w.close();
          this.fileHandle = handle;
          toast(t('savedAs') + handle.name);
        } else {
          const r = await this.download(new Blob([bytes], { type: 'application/pdf' }), suggestedName);
          if (r !== 'cancelled') toast(t('savedAs') + suggestedName);
        }
        s.dirty = false;
        this.lastOutput = bytes;
        this.scheduleSave();
      }, { turbo: true });
    } catch (e) {
      console.error(e);
      toast(t('errSave') + (e.message || e), { error: true });
    } finally { this.busy = false; hideLoading(); }
  },

  async saveCompressedPdf() {
    if (!(await authorizeSaasAction(this, 'export_pdf'))) return;
    const s = this.session;
    const base = (s.name || 'PDF').replace(/[\\/:*?"<>|]+/g, '_');
    const outName = `${base}${t('compressFileSuffix')}.pdf`;
    const origBytes = s.srcBytes ? s.srcBytes.length : 0;
    const hasSafePatch = (s.pages || []).some((p) => p && (p._pageMode === 'safePatch' || p.flatScan));
    const allowMax = shouldShowMaxCompression({
      isStoryDoc: !!s.isStoryDoc,
      isFlatScan: !!s.flatScan,
      hasSafePatch,
      origBytes,
      pageCount: (s.pages || []).length,
    });
    await openCompressPdfModal({
      initialQuality: 75,
      allowMax,
      estimatedOrigBytes: origBytes,
      onRun: async ({ mode, quality, maxDim, dpi, setProgress }) => {
        let handle = null;
        if (window.showSaveFilePicker) {
          try {
            handle = await window.showSaveFilePicker({
              suggestedName: outName,
              types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }],
            });
          } catch (e) { if (e && e.name === 'AbortError') return null; handle = null; }
        }
        this.busy = true;
        try {
          setProgress({ phase: 'build' });
          await fastYield();
          return await withActiveJobLock('pdfflow-export', async () => {
            await Promise.allSettled([...this.pending]);
            if (this.storyQueue && this.storyQueue.pauseForExport) await this.storyQueue.pauseForExport();
            else if (this.storyQueue && this.storyQueue.activePromise) await this.storyQueue.activePromise;
            const rawBytes = await buildOutput(s, { skipUntouchedStory: true });
            const res = mode === 'max'
              ? await compressPdfMaximum(rawBytes, {
                dpi,
                onProgress: ({ done, total, phase }) => setProgress({ done, total, phase: phase || 'pages' }),
              })
              : await compressPdfBytes(rawBytes, {
                quality,
                maxDim,
                onProgress: ({ done, total }) => setProgress({ done, total }),
              });
            setProgress({ phase: 'save' });
            let dlRes = 'downloaded';
            if (handle) {
              const w = await handle.createWritable(); await w.write(res.bytes); await w.close();
            } else {
              dlRes = await this.download(new Blob([res.bytes], { type: 'application/pdf' }), outName);
            }
            if (dlRes === 'cancelled') return res;
            const pct = Math.round(res.savedRatio * 100);
            if (pct >= 2) {
              toast(t('compressSavedToast')
                .replace('{orig}', formatBytes(res.originalBytes))
                .replace('{out}', formatBytes(res.compressedBytes))
                .replace('{pct}', String(pct)), { ms: 5500 });
            } else {
              toast(t('compressSavedMinimalToast').replace('{out}', formatBytes(res.compressedBytes)), { ms: 4500 });
            }
            return res;
          }, { turbo: true });
        } catch (e) {
          console.error(e);
          toast(t('errSave') + (e.message || e), { error: true });
          throw e;
        } finally { this.busy = false; }
      },
    });
  },

  onKey(e) {
    if (!this.session || document.getElementById('welcome').hidden === false) return;
    if (document.getElementById('overlay-root').children.length) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'f') { e.preventDefault(); this.cmd('findText'); return; }
    const tg = e.target;
    if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) return;
    if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); this.cmd('undo'); return; }
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); this.cmd('redo'); return; }
    if (mod && k === 's') { e.preventDefault(); this.cmd(e.shiftKey ? 'saveAs' : 'save'); return; }
    if (mod && k === 'c') { if (this.session.selection.ids.size) { e.preventDefault(); this.copySelection(); } return; }
    if (mod && k === 'x') { if (this.session.selection.ids.size) { e.preventDefault(); this.cmd('cut'); } return; }
    if (mod && k === 'v') {
      if (this.copiedBlocks && this.copiedBlocks.blocks.length && !this._blurSinceCopy) {
        e.preventDefault();
        const hp = this.hoverPoint;
        if (hp && hp.page && hp.pt && Date.now() - hp.at < 20000) this.pasteAtPoint(hp.page, hp.pt);
        else this.pasteSelection();
      }
      return;
    }
    if (mod && k === 'a') { e.preventDefault(); this.cmd('selectAll'); return; }
    if (mod && k === 'd') { if (this.session.selection.ids.size) { e.preventDefault(); this.cmd('addToDepot'); } return; }
    if (mod && (k === '+' || k === '=')) { e.preventDefault(); this.cmd('zoomIn'); return; }
    if (mod && k === '-') { e.preventDefault(); this.cmd('zoomOut'); return; }
    if (mod && k === '0') { e.preventDefault(); this.cmd('fitWidth'); return; }
    if (e.key === 'Delete' || e.key === 'Backspace' || e.code === 'Delete') {
      if (this.session.selection.ids.size) { e.preventDefault(); this.cmd('delete'); return; }
      if (this.sidebar && this.sidebar.hasFocus && !this.sidebar.collapsed && this.sidebar.selected.size >= 1) {
        e.preventDefault();
        e.stopPropagation();
        this.sidebar.deleteSelected();
      }
      return;
    }
    if (e.key === 'Escape') { this.contextMenu.hide(); if (this.session.tool !== 'select') this.setTool('select'); else this.select(null, []); return; }
    if (e.key === 'Enter' && this.session.selection.ids.size) { e.preventDefault(); this.cmd('edit'); return; }
    const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (arrows[e.key] && this.session.selection.ids.size) {
      e.preventDefault();
      const st = e.shiftKey ? 10 : 1;
      const page = this.selPage();
      if (!this.controller.nudge(page, [...this.session.selection.ids], arrows[e.key][0] * st, arrows[e.key][1] * st)) toast(t('noSpace'));
    }
  },
};

// fix137: true when some page is strictly larger than A3 (either orientation).
export function needsExportSizeChoice(pages, openedLightweightA3 = false) {
  if (openedLightweightA3) return true;
  return (pages || []).some((p) => {
    const w = Number(p && p.w) || 0, h = Number(p && p.h) || 0;
    if (!(w > 0 && h > 0)) return false;
    const long = Math.max(w, h), short = Math.min(w, h);
    return long > A3_H * 1.03 || short > A3_W * 1.03 || w * h > A3_W * A3_H * 1.06;
  });
}

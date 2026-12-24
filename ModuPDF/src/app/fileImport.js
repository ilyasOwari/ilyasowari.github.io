// Unified file open & merge commands for PDF and any image (A4 page).
// (Word import is parked in beklemede/word/.)
import { PDFDocument } from '../../vendor/pdf-lib.esm.min.js';
import { t } from '../i18n/i18n.js';
import { toast } from '../ui/common/toast.js';
import { showLoading, hideLoading } from '../ui/common/modal.js';
import { askPassword } from '../ui/modals/simpleModals.js';
import { Session, OpenError } from '../core/session.js';
import { Controller } from '../core/controller.js';
import { RasterCache } from '../ui/workspace/rasterCache.js';
import { useImageStore } from '../core/imageStore.js';
import { autosave } from '../core/autosave.js';
import { A4_W, A4_H, isImageFile, importImageFileAsPage } from '../engines/import/imageImport.js';
import { openPdfjs, isPasswordError } from '../engines/render/pdfjs.js';
import { getDocPortraitSize } from '../engines/pdf/normalizePageSize.js';
import { openPdfPagePickerModal } from '../ui/modals/pdfPagePickerModal.js';
import { startBackgroundCorridorAnalysis } from '../engines/story/pageModes.js';
import { mountStoryConvertBar } from '../ui/modals/storyConvertBar.js';
import { StoryQueue } from './storyQueue.js';
import { markActiveDoc } from './sessionResume.js';
import { teardownSession } from './sessionTeardown.js';

const isPdfFile = (f) => !!f && (/\.pdf$/i.test(f.name || '') || f.type === 'application/pdf');
// Word files (.doc and .docx; Word import is parked) get a clear message
const isLegacyDocFile = (f) => !!f && (/\.docx?$/i.test(f.name || '') || f.type === 'application/msword' || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');

async function createBlankA4PdfBytes() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([A4_W, A4_H]);
  return doc.save({ useObjectStreams: false, objectsPerTick: Infinity });
}

export const fileImport = {
  async openSamplePdf(url = './assets/samples/Deneme.pdf', name = 'Deneme.pdf') {
    showLoading(t('opening'));
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const bytes = new Uint8Array(await res.arrayBuffer());
      await this.openBytes(bytes, name);
    } catch (e) {
      console.error(e);
      hideLoading();
      toast(t('errGeneric'), { error: true });
    }
  },

  async openFile(file) {
    return this.openFiles(file ? [file] : []);
  },

  async openFiles(fileList) {
    const rawList = [...(fileList || [])];
    const files = rawList.filter((f) => isPdfFile(f) || isImageFile(f));
    if (!files.length) {
      if (rawList.some(isLegacyDocFile)) toast(t('errLegacyDoc'), { error: true, ms: 5500 });
      else toast(t('errNotPdf'), { error: true });
      return;
    }
    if (files.length === 1 && isPdfFile(files[0])) {
      const bytes = new Uint8Array(await files[0].arrayBuffer());
      await this.openBytes(bytes, files[0].name);
      return;
    }
    if (isPdfFile(files[0])) {
      const bytes = new Uint8Array(await files[0].arrayBuffer());
      await this.openBytes(bytes, files[0].name);
      if (files.length > 1 && this.session) await this.mergeFiles(files.slice(1));
      return;
    }

    showLoading(t('loading'));
    try {
      const blankBytes = await createBlankA4PdfBytes();
      const baseName = (files[0].name || 'Belge').replace(/\.[^.]+$/, '');
      const s = await Session.open(blankBytes, baseName + '.pdf', () => null);
      useImageStore(s.images);
      s.docId = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      const pages = [];
      for (const f of files) {
        if (isPdfFile(f)) {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const added = await s.appendPdf(bytes, (wrong) => {
            hideLoading();
            return askPassword(wrong).then((v) => { showLoading(t('loading')); return v; });
          });
          pages.push(...added);
        } else if (isImageFile(f)) {
          pages.push(await importImageFileAsPage(f));
        }
      }
      if (!pages.length) { toast(t('errBroken'), { error: true }); return; }
      s.pages = pages;
      s.dirty = true;
      teardownSession(this);
      this.session = s;
      markActiveDoc(s.docId);
      this.controller = new Controller(s, this.bus);
      this.rasters = new RasterCache(s);
      this.fileHandle = null;
      this.storyQueue = new StoryQueue(this, { onStateChange: (st) => this.storyBar && this.storyBar.update(st) });
      this.showEditor(null);
      if (autosave.enabled()) autosave.saveDoc(s, this.viewState()).catch((e) => console.warn('autosave', e));
    } catch (e) {
      if (e instanceof OpenError && e.code === 'cancelled') return;
      console.error(e);
      toast(t('errBroken') + (e && e.message ? ` (${String(e.message).slice(0, 80)})` : ''), { error: true });
    } finally {
      hideLoading();
    }
  },

  async mergeFiles(files, afterOrOpts = null) {
    if (!this.session || !files || !files.length) return;
    useImageStore(this.session.images);
    const rawList = [...files];
    const supported = rawList.filter((f) => isPdfFile(f) || isImageFile(f));
    if (!supported.length) {
      if (rawList.some(isLegacyDocFile)) toast(t('errLegacyDoc'), { error: true, ms: 5500 });
      else toast(t('errNotPdf'), { error: true });
      return;
    }
    const opts = (afterOrOpts && typeof afterOrOpts === 'object') ? afterOrOpts : { afterId: afterOrOpts };
    const cur = this.currentPage();
    const initialLockedIdx = Number.isInteger(opts.insertIndex)
      ? opts.insertIndex
      : (opts.afterId ? (() => { const k = this.session.pages.findIndex((p) => p.id === opts.afterId); return k >= 0 ? k + 1 : null; })() : null);
    let finalInsertIndex = initialLockedIdx;
    const anchorId = opts.afterId || (cur && cur.id) || (this.session.pages[this.session.pages.length - 1]?.id);
    const refPage = (opts.afterId && this.session.pageById(opts.afterId)) || cur || this.session.pages[0];
    const portraitSize = getDocPortraitSize(this.session, refPage);
    let pendingWaited = false;
    let pausedQueueForImport = false;
    if (this.storyQueue && this.storyQueue.setUiPaused) {
      this.storyQueue.setUiPaused(true);
      pausedQueueForImport = true;
    }
    const ensureIdleBeforeMutate = async () => {
      if (pendingWaited) return;
      pendingWaited = true;
      if (!pausedQueueForImport && this.storyQueue && this.storyQueue.setUiPaused) {
        this.storyQueue.setUiPaused(true);
        pausedQueueForImport = true;
      }
      const qWait = this.storyQueue
        ? [this.storyQueue.currentJobPromise, ...this.storyQueue.onDemandPromises.values()].filter(Boolean)
        : [];
      await Promise.allSettled([...this.pending, ...(this.rasters ? this.rasters.map.values() : []), ...qWait]);
    };
    showLoading(t('loading'));
    const timer = setTimeout(() => showLoading(t('preparing')), 1500);
    this.busy = true;
    try {
      const allAdded = [];
      for (const f of supported) {
        if (isPdfFile(f)) {
          const bytes = new Uint8Array(await f.arrayBuffer());
          let chosenIndices = null;
          let knownPw = '';
          if (typeof document !== 'undefined') {
            let peekDoc = null;
            for (;;) {
              try {
                peekDoc = await openPdfjs(bytes, knownPw, { plainCanvas: true, dedicatedWorker: true });
                break;
              } catch (e) {
                if (isPasswordError(e)) {
                  clearTimeout(timer);
                  hideLoading();
                  const pw = await askPassword(e.code === 2);
                  if (pw === null) throw new OpenError('cancelled');
                  knownPw = pw;
                  showLoading(t('loading'));
                  continue;
                }
                peekDoc = null;
                break;
              }
            }
            if (peekDoc && peekDoc.numPages >= 2) {
              clearTimeout(timer);
              hideLoading();
              const pick = await openPdfPagePickerModal({
                fileName: f.name || 'PDF',
                pdfjsDoc: peekDoc,
                totalPages: peekDoc.numPages,
                lockedInsertIndex: initialLockedIdx,
              });
              try { await peekDoc.destroy(); } catch { /* ignore */ }
              if (!pick) continue;
              chosenIndices = pick.indices;
              if (initialLockedIdx == null) {
                if (pick.position === 'start') finalInsertIndex = 0;
                else if (pick.position === 'end') finalInsertIndex = this.session.pages.length;
                else finalInsertIndex = null;
              }
              showLoading(t('loading'));
            } else if (peekDoc) {
              try { await peekDoc.destroy(); } catch { /* ignore */ }
            }
          }
          await ensureIdleBeforeMutate();
          let usedCachedPw = false;
          const added = await this.session.appendPdf(bytes, (wrong) => {
            if (!wrong && knownPw && !usedCachedPw) { usedCachedPw = true; return Promise.resolve(knownPw); }
            hideLoading();
            return askPassword(wrong).then((v) => { showLoading(t('loading')); return v; });
          }, chosenIndices, { targetPortrait: portraitSize });
          allAdded.push(...added);
        } else if (isImageFile(f)) {
          await ensureIdleBeforeMutate();
          allAdded.push(await importImageFileAsPage(f, { pageW: portraitSize.w, pageH: portraitSize.h }));
        }
      }
      if (allAdded.length) {
        if (finalInsertIndex != null) this.controller.insertPagesAt(finalInsertIndex, allAdded);
        else this.controller.insertPagesAfter(anchorId, allAdded);
        const addedPdfIds = new Set(allAdded.filter((p) => p && p.srcIndex !== null && p.srcIndex !== undefined).map((p) => p.id));
        if (addedPdfIds.size) {
          startBackgroundCorridorAnalysis(this, this.session, mountStoryConvertBar, { onlyIds: addedPdfIds });
        } else if (this.storyBar && this.storyQueue) {
          this.storyBar.update(this.storyQueue.getState());
        }
        if (autosave.enabled()) autosave.saveDoc(this.session, this.viewState()).catch((e) => console.warn('autosave', e));
        toast(t('pdfMerged').replace('{n}', String(allAdded.length)));
        setTimeout(() => this.goToPage(allAdded[0].id), 50);
      }
    } catch (e) {
      if (e instanceof OpenError && e.code === 'cancelled') return;
      const msg = e instanceof OpenError ? t(e.code) : t('errBroken');
      toast(msg + (e.detail && !(e instanceof OpenError && e.code === 'errNotPdf') ? ` (${String(e.detail).slice(0, 80)})` : ''), { error: true });
    } finally {
      if (pausedQueueForImport && this.storyQueue && this.storyQueue.setUiPaused) this.storyQueue.setUiPaused(false);
      this.busy = false;
      clearTimeout(timer);
      hideLoading();
    }
  },
};

// Open-document session: original bytes, pdf.js doc (rendering), pdf-lib doc
// (analysis), per-page analyses and the plain-data page model.
import { PDFDocument } from '../../vendor/pdf-lib.esm.min.js';
import fontkit from '../../vendor/fontkit.esm.js';
import { openPdfjs, isPasswordError } from '../engines/render/pdfjs.js';
import { FontCache } from '../engines/pdf/fonts.js';
import { analyzePage } from '../engines/pdf/analyze.js';
import { pageGeometry } from '../engines/pdf/interpreter.js';
import { fitCopiedPdfPageToPortrait } from '../engines/pdf/normalizePageSize.js';
import { detectVectorSolidPad, buildAutoPadBlocks } from '../engines/pdf/autoPadFill.js';
import { detectHugePages, scaleHugePdfDocToA3 } from '../engines/pdf/hugePdf.js';
import { FontAvailability } from '../engines/text/fontAvail.js';
import { loadPdfLib } from '../engines/pdf/pdfLoader.js';
import { flattenFreeTextAnnots } from '../engines/pdf/flattenAnnots.js';
import { History, snapshotPage } from './history.js';
import { newId } from '../model/blockOps.js';
import { loadStd14 } from '../engines/pdf/std14.js';
import { ImageStore } from './imageStore.js';
import { detectStoryDocument } from '../engines/pdf/detectStoryDoc.js';
import { clearSourceForms } from '../engines/render/preview.js';
import { fastYield } from '../engines/story/storyScheduler.js';

export const ANALYSIS_CACHE_MAX = 10;

export class OpenError extends Error { constructor(code, detail) { super(code); this.code = code; this.detail = detail; } }

export class Session {
  constructor() {
    this.history = new History();
    this.analyses = new Map();
    this.analysisCacheMax = ANALYSIS_CACHE_MAX;
    this.selection = { pageId: null, ids: new Set() };
    this.tool = 'select';
    this.dirty = false;
    this.zoom = 1;
    this.freeFlow = true;
    this.magnet = false;
    this.lockPage = false;
    this.insertFlow = false;
    this.images = new ImageStore(); // inserted pictures, by id
    this._disposed = false;
  }
  dispose() {
    this._disposed = true;
    for (const an of this.analyses.values()) { try { clearSourceForms(an); } catch { /* ignore */ } }
    this.analyses.clear();
    if (this.pdfjs) { try { this.pdfjs.destroy(); } catch { /* ignore */ } this.pdfjs = null; }
  }

  static async open(bytes, name, askPassword, opts = null) {
    const s = new Session();
    s.name = name.replace(/\.pdf$/i, '');
    await loadStd14().catch(() => null);
    const head = new TextDecoder('latin1').decode(bytes.slice(0, 1024));
    if (!head.includes('%PDF')) throw new OpenError('errNotPdf');
    // pdf.js (rendering) — may need a password
    let password = '';
    for (;;) {
      try { s.pdfjs = await openPdfjs(bytes, password); break; } catch (e) {
        if (isPasswordError(e)) {
          password = await askPassword(e.code === 2);
          if (password === null) throw new OpenError('cancelled');
          continue;
        }
        throw new OpenError('errBroken', e && e.message);
      }
    }
    // pdf-lib (analysis + export)
    let doc;
    try {
      const r = await loadPdfLib(bytes, password);
      doc = r.doc;
      if (r.decrypted) {
        // keep an unencrypted copy as the editing base: output stays editable
        bytes = await doc.save({ useObjectStreams: false, objectsPerTick: Infinity });
        doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
        s.wasEncrypted = true;
      }
      if (flattenFreeTextAnnots(doc) > 0) {
        bytes = await doc.save({ useObjectStreams: false, objectsPerTick: Infinity });
        doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
        try { await s.pdfjs.destroy(); } catch { /* ignore */ }
        s.pdfjs = await openPdfjs(bytes, '');
      }
    } catch (e) {
      if (s.pdfjs) { try { await s.pdfjs.destroy(); } catch { /* ignore */ } s.pdfjs = null; }
      if (e && e.code === 'unsupported') throw new OpenError('errEncrypted');
      throw new OpenError('errBroken', e && e.message);
    }
    if (opts && typeof opts.onHugePdf === 'function') {
      const hugeInfo = detectHugePages(doc);
      if (hugeInfo.isHuge) {
        const choice = await opts.onHugePdf(hugeInfo);
        if (!choice || choice === 'cancel') {
          try { await s.pdfjs.destroy(); } catch { /* ignore */ }
          throw new OpenError('cancelled');
        }
        if (choice === 'a3') {
          scaleHugePdfDocToA3(doc);
          bytes = await doc.save({ useObjectStreams: false, objectsPerTick: Infinity });
          doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
          try { await s.pdfjs.destroy(); } catch { /* ignore */ }
          s.pdfjs = await openPdfjs(bytes, '');
          s.openedLightweightA3 = true;
          s.origMaxPageSize = { w: hugeInfo.maxW, h: hugeInfo.maxH };
        }
      }
    }
    s.srcBytes = bytes;
    doc.registerFontkit(fontkit);
    s.workDoc = doc;
    s.fontCache = new FontCache(doc.context);
    s.avail = new FontAvailability(doc.context);
    const n = doc.getPageCount();
    if (n !== s.pdfjs.numPages) { try { await s.pdfjs.destroy(); } catch { /* ignore */ } s.pdfjs = null; throw new OpenError('errBroken', 'page count mismatch'); }
    s.pages = [];
    for (let i = 0; i < n; i++) {
      const g = pageGeometry(doc.getPage(i));
      s.pages.push({ id: newId('pg'), srcIndex: i, w: g.width, h: g.height, blocks: null, deleted: [], erase: [], whiteBg: false, version: 0 });
    }
    return s;
  }

  async appendPdf(bytes, askPassword, pageIndices = null, opts = null) {
    const head = new TextDecoder('latin1').decode(bytes.slice(0, 1024));
    if (!head.includes('%PDF')) throw new OpenError('errNotPdf');
    let password = '';
    for (;;) {
      try {
        const testPdf = await openPdfjs(bytes, password);
        try { await testPdf.destroy(); } catch { /* ignore */ }
        break;
      } catch (e) {
        if (isPasswordError(e)) {
          password = await askPassword(e.code === 2);
          if (password === null) throw new OpenError('cancelled');
          continue;
        }
        throw new OpenError('errBroken', e && e.message);
      }
    }
    let otherDoc;
    try {
      const r = await loadPdfLib(bytes, password);
      otherDoc = r.doc;
      if (r.decrypted || flattenFreeTextAnnots(otherDoc) > 0) {
        const cleanBytes = await otherDoc.save({ useObjectStreams: false, objectsPerTick: Infinity });
        otherDoc = await PDFDocument.load(cleanBytes, { updateMetadata: false, throwOnInvalidObject: false });
      }
    } catch (e) {
      if (e && e.code === 'unsupported') throw new OpenError('errEncrypted');
      throw new OpenError('errBroken', e && e.message);
    }
    const addCount = otherDoc.getPageCount();
    if (!addCount) return [];
    const baseCount = this.workDoc.getPageCount();
    const indices = Array.isArray(pageIndices) && pageIndices.length
      ? [...new Set(pageIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < addCount))].sort((a, b) => a - b)
      : Array.from({ length: addCount }, (_, i) => i);
    if (!indices.length) return [];
    const copied = await this.workDoc.copyPages(otherDoc, indices);
    const targetPort = opts && opts.targetPortrait;
    const importBatchId = newId('imp');
    const padFits = [];
    let mergedBytes, nextPdfjs;
    try {
      for (const pg of copied) {
        this.workDoc.addPage(pg);
        const fit = {};
        const fitted = targetPort ? fitCopiedPdfPageToPortrait(this.workDoc, pg, targetPort.w, targetPort.h, fit) : false;
        padFits.push(fitted && (fit.tx > 2 || fit.ty > 2) ? fit : null);
      }
      mergedBytes = await this.workDoc.save({ useObjectStreams: false, objectsPerTick: Infinity });
      nextPdfjs = await openPdfjs(mergedBytes);
      if (nextPdfjs.numPages < baseCount + indices.length) {
        try { await nextPdfjs.destroy(); } catch { /* ignore */ }
        throw new Error('merged page count mismatch');
      }
    } catch (e) {
      while (this.workDoc.getPageCount() > baseCount) {
        try { this.workDoc.removePage(this.workDoc.getPageCount() - 1); } catch { break; }
      }
      throw new OpenError('errBroken', e && e.message);
    }
    const prevPdfjs = this.pdfjs;
    this.srcBytes = mergedBytes;
    this.pdfjs = nextPdfjs;
    if (prevPdfjs) { try { await prevPdfjs.destroy(); } catch { /* ignore */ } }
    const newPages = [];
    for (let k = 0; k < indices.length; k++) {
      const srcIndex = baseCount + k;
      const g = pageGeometry(this.workDoc.getPage(srcIndex));
      const padFit = padFits[k] || null;
      newPages.push({
        id: newId('pg'), srcIndex, w: g.width, h: g.height, blocks: null, deleted: [], erase: [], whiteBg: false, version: 0,
        ...(padFit ? { _pendingAutoPad: { ...padFit, batchId: importBatchId } } : {}),
      });
    }
    return newPages;
  }

  analysis(srcIndex) {
    if (this.analyses.has(srcIndex)) {
      const hit = this.analyses.get(srcIndex);
      this.analyses.delete(srcIndex);
      this.analyses.set(srcIndex, hit);
      return hit;
    }
    const an = analyzePage(this.workDoc, srcIndex, this.fontCache);
    if (this.avail && this.avail.noteUsed) this.avail.noteUsed(an.interp.glyphs);
    this.analyses.set(srcIndex, an);
    const cap = Math.max(1, this.analysisCacheMax || ANALYSIS_CACHE_MAX);
    while (this.analyses.size > cap) {
      const [oldKey, oldAn] = this.analyses.entries().next().value;
      this.analyses.delete(oldKey);
      try { clearSourceForms(oldAn); } catch { /* ignore */ }
    }
    return an;
  }
  evictAnalysis(srcIndex) {
    if (srcIndex === null || srcIndex === undefined || !this.analyses.has(srcIndex)) return false;
    const oldAn = this.analyses.get(srcIndex);
    this.analyses.delete(srcIndex);
    try { clearSourceForms(oldAn); } catch { /* ignore */ }
    return true;
  }
  // make sure the page has its block model
  ensurePage(page) {
    if (page.blocks) return page;
    if (page.srcIndex === null) { page.blocks = []; page.initial = snapshotPage(page); return page; }
    const an = this.analysis(page.srcIndex);
    page.blocks = structuredClone(an.seg.blocks);
    if (page._pendingAutoPad) {
      const pad = page._pendingAutoPad;
      const vec = detectVectorSolidPad(an, pad);
      if (vec) {
        page.blocks = [...buildAutoPadBlocks(pad, vec.hex, pad.batchId, vec.span), ...page.blocks];
        page._pendingAutoPad = { ...pad, calibrate: true, span: vec.span, vecRgb: vec.rgb };
      }
    }
    page._strippedFrames = an.seg.strippedFrames || [];
    if (an.seg.autoPageMode === 'safePatch' && !page._pageMode) page._pageMode = 'safePatch';
    page.initial = snapshotPage(page);
    return page;
  }
  // first(): id of the page on screen - it is analysed (and classified) first;
  // isPaused(): optional predicate that pauses background analysis while user scrolls/interacts;
  // onlyIds: optional Set of page IDs to restrict analysis (e.g. newly appended PDF pages).
  analyzeAllInBackground(onDone, onTierPage = null, first = null, isPaused = null, onlyIds = null) {
    const done = new Set();
    const sched = (ms) => {
      if ((typeof document !== 'undefined' && document.visibilityState === 'hidden') || (isPaused && isPaused.fast === true)) {
        fastYield().then(step);
      } else if (ms > 0) setTimeout(step, ms);
      else (window.requestIdleCallback || setTimeout)(step);
    };
    const match = (q) => !done.has(q.id) && (!onlyIds || onlyIds.has(q.id));
    const step = () => {
      if (this._disposed) return;
      if (isPaused && isPaused()) { sched(180); return; }
      if (typeof document !== 'undefined' && document.querySelector('.modal-back')) { sched(180); return; }
      const cur = first ? first() : null;
      const p = (cur && this.pages.find((q) => q.id === cur && match(q))) || this.pages.find(match);
      if (!p) { if (onDone) onDone(); return; }
      done.add(p.id);
      if (p.srcIndex !== null) {
        try {
          const an = this.analysis(p.srcIndex);
          if (onTierPage && !p._pageMode && !p._storyConverted && (p.version || 0) === 0) onTierPage(p, an);
        } catch (e) { console.warn(e); }
      }
      sched(24);
    };
    step();
  }
  pageById(id) { return this.pages.find((p) => p.id === id); }
  detectStoryMode() {
    if (this._storyDetection) return this._storyDetection;
    const first = (this.pages || []).find((p) => p.srcIndex !== null && p.srcIndex !== undefined);
    let firstPageAnalysis = null;
    if (first) {
      try { firstPageAnalysis = this.analysis(first.srcIndex); } catch { /* ignore */ }
    }
    this._storyDetection = detectStoryDocument({
      workDoc: this.workDoc,
      srcBytes: this.srcBytes,
      pageCount: Math.max(1, (this.pages || []).length),
      firstPageAnalysis,
    });
    return this._storyDetection;
  }
  fontById(id) { for (const f of this.fontCache.byRef.values()) if (f.id === id) return f; return null; }
  get outName() { return `${this.name}-duzenlendi.pdf`; }
}

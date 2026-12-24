// One page in the continuous scroll: base raster with vacated areas filled
// in the natural colour, and each block drawn as its own element.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { origValid } from '../../engines/text/origText.js';
import { partNeedsPreview, partDestRect, isForeign, srcIndexOf, partTransparent, isPartIdentity, subsetPartTransparent } from '../../model/blockState.js';
import { renderPartPreview, pageHasBackgroundUnderBlocks } from '../../engines/render/preview.js';
import { pageNaturalColor, rgbCss } from '../../engines/render/pixels.js';
import { coverBands } from '../../engines/export/coverOps.js';
import { insertedBoxDiv } from './insertedPaint.js';
import { healPieceEdges, extendPiece } from '../../engines/render/pieceEdges.js';
import { paintInsertedSvg, makeTextSvg } from './insertedSvg.js';
import { paintInsertedShape } from './shapeSvg.js';
import { boxCss } from './boxCss.js';
import { boxGeom, roomAround } from '../../model/textBox.js';
import { blockRect, effectiveBlockZTier } from '../../model/blockOps.js';
import { blockContainsText } from '../mobile/mobileMode.js';
import { syncPageNumberBadge } from './pageNumBadge.js';
import { imgSrc } from '../../core/imageStore.js';
import { isFlatScanPage, isSafePatchEmbedded } from '../../engines/image/scanRegionOps.js';
import { promoteOrphanInkBlocks } from '../../engines/segmentation/orphanInk.js';
import { stashPreview, unstashPreview, clearStash } from './previewStash.js';
import { isMobileDevice } from './rasterCache.js';
import { assignGlyphs, dropInRects, glyphSvg, makeWmRecTest, makePartSkipTest } from './glyphLayer.js';
import { syncSelOutline } from './selOutline.js';
import { syncBgLockBadge, pruneBgLockBadges } from './bgLockBadge.js';
import { storyFootClearsFor, clearStoryFootprints } from '../../model/deletedFootprints.js';
import { shouldDropBlankCanvas, dropIfBlank, isWipedStoryPage, paintWipedStoryBase, snapshotPageView, isPendingStoryPage, runOrDebouncePreview, rescalePageVisuals, canSkipZoomRepaint, ensureViewVisibleIfOnScreen, cleanBaseRasterMode, isHiddenWatermarkBlock, makeHiddenGlyphTest, pageViewBudget as _pvBudget, isPristinePage } from './pageViewHelpers.js';
import { resolvePendingRasterPad } from '../../engines/pdf/autoPadFill.js';
import { canResizeTextWidth } from './textWidthResize.js';
export { shouldDropBlankCanvas };
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const previewCache = new Map();
const lastPreviewByPart = new WeakMap();
export const PREVIEW_RETAIN_PAGES = 5;
const recentPreviewPages = []; // MRU pageIds (most recently visited last)
export function clearPreviews(pageId) {
  const prefix = `["${pageId}"`;
  for (const k of [...previewCache.keys()]) {
    if (!k.startsWith(prefix)) continue;
    const c = previewCache.get(k);
    previewCache.delete(k);
    if (c && typeof c.width === 'number') { try { c.width = 0; c.height = 0; } catch { /* */ } }
  }
  clearStash(prefix);
  const idx = recentPreviewPages.indexOf(pageId);
  if (idx >= 0) recentPreviewPages.splice(idx, 1);
}
export const pageViewBudget = (env = null) => _pvBudget(isMobileDevice, env, PREVIEW_RETAIN_PAGES);
export function touchPreviewPage(pageId) {
  if (!pageId) return;
  const retain = pageViewBudget().retainPages, idx = recentPreviewPages.indexOf(pageId);
  if (idx >= 0) recentPreviewPages.splice(idx, 1);
  recentPreviewPages.push(pageId);
  if (recentPreviewPages.length <= retain) return;
  const active = new Set(resident.filter((pv) => pv.visible || (pv._isActivelyProtected && pv._isActivelyProtected())).map((pv) => pv.page.id));
  for (let i = 0; i < recentPreviewPages.length && recentPreviewPages.length > retain;) { const oldId = recentPreviewPages[i]; if (active.has(oldId)) { i++; continue; } clearPreviews(oldId); }
}
// Bounded by count & pixels; evict off-screen pages first into compressed PNG stash.
const PAGE_RASTER_MAX_PX = 8e6;
const resident = []; // PageViews, least recently visible first
const previewPx = () => { let n = 0; for (const c of previewCache.values()) n += (c && c.width * c.height) || 0; return n; };
const pickEvictKey = (maxCount) => {
  const vis = resident.filter((pv) => pv.visible).map((pv) => `["${pv.page.id}"`);
  for (const k of previewCache.keys()) if (!vis.some((p) => k.startsWith(p))) return k;
  return previewCache.size > maxCount ? previewCache.keys().next().value : null;
};
export function cachePreview(k, v) {
  const b = pageViewBudget();
  previewCache.set(k, v);
  while (previewCache.size > b.previewMax || (previewCache.size > Math.min(16, b.previewMax) && previewPx() > b.previewMaxPx)) {
    const oldK = pickEvictKey(b.previewMax); if (!oldK) break;
    const oldVal = previewCache.get(oldK); previewCache.delete(oldK);
    if (oldVal && typeof oldVal.width === 'number') {
      stashPreview(oldK, oldVal, () => {
        try { if (![...previewCache.values()].includes(oldVal)) { oldVal.width = 0; oldVal.height = 0; } } catch { /* */ }
      });
    }
  }
}
export function _previewCacheSizeForTest() { return previewCache.size; }
export class PageView {
  constructor(app, page) {
    this.app = app; this.page = page;
    this.base = h('canvas', { class: 'base' });
    this.orig = null;
    this.wmBlocksEl = h('div', { class: 'blocks wm-blocks' });
    this.blocksEl = h('div', { class: 'blocks' });
    this.bgLockLayerEl = h('div', { class: 'bg-lock-layer' });
    this.multiBoundsEl = h('div', { class: 'multi-bounds', hidden: true },
      ...['nw', 'ne', 'sw', 'se'].map((hd) => h('div', { class: 'handle ' + hd, 'data-multi-handle': hd })));
    this.findEl = h('div', { class: 'ws-find-layer' });
    this.guidesEl = h('div', { class: 'ws-guides' });
    this.label = h('div', { class: 'page-label' });
    this.loadingEl = h('div', { class: 'page-loading' }, t('loading'));
    this.preparingEl = h('div', { class: 'page-preparing', hidden: true },
      h('div', { class: 'pp-badge' }, h('div', { class: 'spinner' }), h('span', { class: 'pp-txt' }, t('storyPagePreparing'))));
    this.el = h('div', { class: 'page', 'data-page-id': page.id }, this.label, this.base, this.wmBlocksEl, this.blocksEl, this.bgLockLayerEl, this.multiBoundsEl, this.findEl, this.guidesEl, this.loadingEl, this.preparingEl);
    this.blockEls = new Map();
    this.visible = false;
    this.token = 0;
    this.rendered = null; // {scale, version}
  }
  // the page left the document (or a new document was opened)
  destroy() {
    this.token++;
    this.visible = false;
    { const at = resident.indexOf(this); if (at >= 0) resident.splice(at, 1); }
    if (this.scissors) this.scissors.destroy();
    if (this.insertGuide) this.insertGuide.destroy();
    if (this.crop) { try { this.crop.cancel(); } catch { /* */ } }
    if (this.freeCrop) { try { this.freeCrop.cancel(); } catch { /* */ } }
    for (const rec of this.blockEls.values()) {
      rec.el._paintTok = (rec.el._paintTok || 0) + 1;
      for (const c of rec.el.querySelectorAll('canvas')) { c.width = 0; c.height = 0; }
      rec.el.remove();
    }
    this.blockEls.clear();
    this.base.width = 0; this.base.height = 0;
    this.orig = null;
    clearPreviews(this.page.id);
    this.el.remove();
  }
  get z() { return this.app.zoom; }
  // device pixels per pt: the real pixel ratio (browser zoom / HiDPI up to 3x),
  // limited so that one page raster stays within ~20 MP (about 80 MB)
  rescaleVisuals(oldZ) { rescalePageVisuals(this, oldZ); }
  _canSkipZoomRepaint() { return canSkipZoomRepaint(this); }
  get scale() {
    const vv = window.visualViewport ? Math.max(1, window.visualViewport.scale || 1) : 1;
    const want = Math.max(0.5, Math.round(this.z * Math.min((window.devicePixelRatio || 1) * vv, 3) * 4) / 4);
    return Math.min(want, Math.max(this.z, Math.sqrt(PAGE_RASTER_MAX_PX / Math.max(1, this.page.w * this.page.h))));
  }
  layout(index) {
    this.el.style.width = this.page.w * this.z + 'px';
    this.el.style.height = this.page.h * this.z + 'px';
    if (index !== undefined) this.label.textContent = `${t('page')} ${index + 1}`;
    if (index !== undefined) this.index = index;
    this.drawPageNumber();
    if (this.app.syncFindHighlightsForView) this.app.syncFindHighlightsForView(this);
  }
  renderFindHits(hits = [], activeHit = null) {
    if (!this.findEl) return;
    this.findEl.textContent = '';
    const z = this.z;
    for (const ht of hits) {
      const d = h('div', { class: 'ws-find-hit' + (ht === activeHit ? ' active' : '') });
      Object.assign(d.style, {
        left: (ht.x * z - 2) + 'px',
        top: (ht.y * z - 1) + 'px',
        width: Math.max(8, ht.w * z + 4) + 'px',
        height: Math.max(10, ht.h * z + 2) + 'px',
      });
      this.findEl.append(d);
    }
  }
  // page number overlay (same place / size as in the saved PDF; double-click or drag to adjust)
  drawPageNumber() {
    syncPageNumberBadge(this);
  }
  setPreparing(on, label = null) {
    if (!this.preparingEl) return;
    if (label) {
      const txt = this.preparingEl.querySelector('.pp-txt');
      if (txt) txt.textContent = label;
    }
    this.preparingEl.hidden = !on;
    this.el.classList.toggle('is-preparing', !!on);
  }
  _isActivelyProtected() {
    const app = this.app;
    const selId = app && app.session && app.session.selection && app.session.selection.pageId;
    if (selId === this.page.id) return true;
    const ae = app && app.areaEditor;
    if (ae && ae.O && ae.O.ctx && ae.O.ctx.page === this.page && (!ae.modal || ae.modal.isConnected !== false)) return true;
    // the crop tools exist on every view; only an ACTIVE crop protects the page
    // (testing the objects themselves kept every page's rasters resident forever)
    if ((this.crop && this.crop.active && this.crop.active()) || (this.freeCrop && this.freeCrop.active && this.freeCrop.active())) return true;
    if (this.el && typeof this.el.querySelector === 'function' && this.el.querySelector('.dragging, .resizing')) return true;
    return false;
  }
  setVisible(v) {
    this.visible = v;
    const at = resident.indexOf(this);
    if (at >= 0) resident.splice(at, 1);
    resident.push(this);
    if (v) { touchPreviewPage(this.page.id); this.render(); return; }
    // keep the most recently seen pages drawn; release the older off-screen ones
    let extra = resident.length - pageViewBudget().residentPages;
    for (let i = 0; i < resident.length && extra > 0; i++) {
      const pv = resident[i];
      if (pv.visible || pv._isActivelyProtected()) continue;
      pv.release();
      resident.splice(i, 1); i--; extra--;
    }
  }
  // give back every canvas of an off-screen page (also cancels a render in flight)
  release() {
    if (!(this.rendered || this.base.width > 0 || this.blockEls.size)) return;
    this.token++;
    this.base.width = 0; this.base.height = 0;
    this.orig = null;
    for (const rec of this.blockEls.values()) {
      rec.el._paintTok = (rec.el._paintTok || 0) + 1;
      for (const c of rec.el.querySelectorAll('canvas')) { c.width = 0; c.height = 0; }
      rec.el.remove();
    }
    this.blockEls.clear();
    this.rendered = null;
  }
  natural() {
    const p = this.page;
    if (p.srcIndex === null) return [255, 255, 255];
    // what the screen shows (sampled from the rendered page margins)
    if (p.natural) return p.natural;
    const an = this.app.session.analysis(p.srcIndex);
    if (an.bgFill && an.bgFill.rgb) return an.bgFill.rgb.map((v) => Math.round(v));
    return [255, 255, 255];
  }
  async render(force = false) {
    if (!ensureViewVisibleIfOnScreen(this, force)) return;
    const page = this.page, s = this.app.session;
    const scale = this.scale;
    if (!force && this.rendered && this.rendered.scale === scale && this.rendered.version === page.version && Math.abs((this.rendered.z || this.z) - this.z) < 1e-4) return;
    const token = ++this.token;
    try {
      if (isPendingStoryPage(s, page)) {
        const orig = await this.app.rasters.get(page, scale, false);
        if (token !== this.token) return;
        if (orig && orig.width && orig.height) {
          if (!page.natural) page.natural = pageNaturalColor(orig);
          this.base.width = orig.width; this.base.height = orig.height;
          this.base.getContext('2d').drawImage(orig, 0, 0);
          this.drawOrig(orig);
        }
        this._pageGlyphs = null;
        if (this.glyphPageEl) { this.glyphPageEl.remove(); this.glyphPageEl = null; }
        for (const rec of this.blockEls.values()) { rec.el.remove(); }
        this.blockEls.clear();
        this.loadingEl.hidden = true;
        this.rendered = { scale, version: page.version, z: this.z };
        this.app.bus.emit('page:rendered', this);
        if (this.app.storyBar && this.app.storyQueue) this.app.storyBar.update(this.app.storyQueue.getState());
        return;
      }
      s.ensurePage(page);
      if (isWipedStoryPage(page)) {
        if (!page.natural) page.natural = [255, 255, 255];
        paintWipedStoryBase(this.base, page);
        this.orig = null;
        this._pageGlyphs = null;
        this.syncBlocks(null, scale, token, false);
        this.refreshSelection();
        this.loadingEl.hidden = true;
        this.rendered = { scale, version: page.version, z: this.z };
        this.app.bus.emit('page:rendered', this);
        return;
      }
      // modular / safe-patch pages: the raster holds no text, the text is a live layer on top
      const live = page.srcIndex !== null && !page._storyConverted && (!page._pageMode || page._pageMode === 'modular' || page._pageMode === 'safePatch') && !isFlatScanPage(s, page);
      const orig = await this.app.rasters.get(page, scale, live ? 'live' : false);
      if (token !== this.token) return;
      if (!page.natural && page.srcIndex !== null) page.natural = pageNaturalColor(orig);
      if (orig && !page._orphanScanned && page.srcIndex !== null
          && page._pageMode !== 'safePatch' && !page._storyConverted
          && !isFlatScanPage(s, page) && !(page.blocks || []).some((b) => b._ghostBg || b._cleanBg)) {
        promoteOrphanInkBlocks(page, orig, page.natural || [255, 255, 255]);
      }
      resolvePendingRasterPad(page, orig);
      const an = page.srcIndex !== null ? s.analysis(page.srcIndex) : null;
      const useCleanBase = !!(an && page._pageMode !== 'safePatch' && pageHasBackgroundUnderBlocks(an, page));
      const baseRaster = useCleanBase
        ? await this.app.rasters.get(page, scale, cleanBaseRasterMode(page))
        : (page.whiteBg ? await this.app.rasters.get(page, scale, true) : orig);
      if (token !== this.token) return;
      if (!orig || !orig.width || !orig.height || !baseRaster || !baseRaster.width || !baseRaster.height) return;
      this.drawBase(baseRaster, scale, useCleanBase);
      this.drawOrig(orig);
      this._pageGlyphs = baseRaster === orig ? orig._glyphs || null : null;
      this._zoomChanged = !!(this.rendered && Math.abs(this.rendered.scale - scale) > 0.01);
      this.syncBlocks(orig, scale, token, useCleanBase);
      this.refreshSelection();
      this.loadingEl.hidden = true;
      this.rendered = { scale, version: page.version, z: this.z };
      this.app.bus.emit('page:rendered', this);
    } catch (e) {
      console.error(e);
      this.loadingEl.hidden = false;
      this.loadingEl.textContent = t('errGeneric') + ': ' + (e.message || e);
    }
  }
  drawOrig(orig) {
    this.orig = orig && orig.width && orig.height ? orig : null;
  }
  holes(keepParts = false) {
    const p = this.page, out = [];
    if (p._pageMode === 'safePatch') {
      for (const d of p.deleted) out.push({ ...d, mode: d.mode || 'natural' });
      for (const e of p.erase) if (!e.storyBaseWipe) out.push({ ...e });
      return out;
    }
    for (const b of keepParts ? [] : p.blocks) {
      if (isForeign(b)) continue;
      for (const part of b.parts) if (part.src && !part.addedText && !part.addedTable) out.push({ ...part.src, mode: 'natural' });
    }
    if (p.srcIndex !== null && p.srcIndex !== undefined) {
      const an = this.app.session.analysis(p.srcIndex);
      for (const w of (an && an.widgets) || []) {
        out.push({ x: w.b.x0 + 1, y: w.b.y0 + 1, w: Math.max(1, w.b.x1 - w.b.x0 - 2), h: Math.max(1, w.b.y1 - w.b.y0 - 2), mode: 'natural' });
      }
    }
    for (const d of p.deleted) out.push({ ...d, mode: d.mode || 'natural' });
    for (const e of p.erase) out.push({ ...e });
    return out;
  }
  drawBase(raster, scale, clean = false) {
    if (!raster || !raster.width || !raster.height) return;
    const c = this.base;
    c.width = raster.width; c.height = raster.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(raster, 0, 0);
    const nat = this.page.whiteBg ? 'rgb(255,255,255)' : rgbCss(this.natural());
    const rawHoles = clean
      ? (this.page.erase || []).filter((r) => !(r.baked && !r.fill))
      : this.holes(isMobileDevice() && isPristinePage(this.page)); // fix206: mobile pristine page keeps part graphics on the base (their canvases are dropped)
    // clean === true: seamless background already kept by renderCleanPage; only raster orphanInk needs a hole.
    const orphanHoles = [];
    if (clean) for (const b of this.page.blocks || []) if (b._orphanInk && !isForeign(b)) {
      for (const part of b.parts || []) if (part.src && !part.addedText && !part.addedTable && !isPartIdentity(b, part)) orphanHoles.push({ ...part.src, mode: this.page.whiteBg ? 'white' : 'natural' });
    }
    const holes = clean ? rawHoles.concat(orphanHoles, (this.page.deleted || []).filter((d) => d.fill || d.mode === 'white')) : rawHoles;
    for (const r of holes.filter((x) => !x.fill).concat(holes.filter((x) => x.fill))) {
      const hasPoly = Array.isArray(r.poly) && r.poly.length >= 3;
      if (hasPoly) { ctx.save(); ctx.beginPath(); r.poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * scale, p.y * scale) : ctx.lineTo(p.x * scale, p.y * scale))); ctx.closePath(); ctx.clip(); }
      if (r.fill) {
        for (const q of coverBands(r)) { ctx.fillStyle = `rgb(${q.c.join(',')})`; const x0 = Math.floor(q.x * scale), y0 = Math.floor(q.y * scale); ctx.fillRect(x0, y0, Math.ceil((q.x + q.w) * scale) - x0, Math.ceil((q.y + q.h) * scale) - y0); }
        if (hasPoly) ctx.restore();
        continue;
      }
      const x0 = Math.floor(r.x * scale), y0 = Math.floor(r.y * scale), rw = Math.ceil((r.x + r.w) * scale) - x0, rh = Math.ceil((r.y + r.h) * scale) - y0;
      if (r.mode === 'transparent') ctx.clearRect(x0, y0, rw, rh);
      else { ctx.fillStyle = r.mode === 'white' ? '#fff' : nat; ctx.fillRect(x0, y0, rw, rh); }
      if (hasPoly) ctx.restore();
    }
  }
  // ---- blocks ----
  syncBlocks(raster, scale, token, useCleanBase = false) {
    if (this.guidesEl) this.guidesEl.textContent = '';
    this.syncGlyphs(raster);
    this._pristinePage = isPristinePage(this.page);
    const seen = new Set();
    const sel = this.app.session.selection;
    let prevEl = null;
    let prevWmEl = null;
    for (const b of this.textSpillOrder()) {
      if ((this.page.whiteBg && b._autoPadFill) || isHiddenWatermarkBlock(this.page, b)) continue;
      seen.add(b.id);
      const isWmLayer = !!(b.watermark || b._safeWatermark);
      const hostEl = isWmLayer ? this.wmBlocksEl : this.blocksEl;
      let rec = this.blockEls.get(b.id);
      if (!rec) {
        const el = h('div', { class: 'block', 'data-block-id': b.id });
        HANDLES.forEach((hd) => el.append(h('div', { class: 'handle ' + hd, 'data-handle': hd })));
        rec = { el, key: null };
        this.blockEls.set(b.id, rec);
        hostEl.append(el);
      }
      const pRef = isWmLayer ? prevWmEl : prevEl;
      if (rec.el.parentNode !== hostEl || rec.el.previousElementSibling !== pRef) {
        if (!pRef) hostEl.prepend(rec.el);
        else pRef.after(rec.el);
      }
      if (isWmLayer) prevWmEl = rec.el; else prevEl = rec.el;
      this.position(b, rec.el);
      const isGhost = !!(b._cleanBg || b._ghostBg || isSafePatchEmbedded(this.page, b));
      const partIdFlags = (b.parts || []).map((p) => (p.src ? (isPartIdentity(b, p) ? 1 : 0) : 2));
      const key = JSON.stringify([b.parts, partIdFlags, b.s, b.bw, b.bh, b.rot || 0, b.inserted ? b.inserted : 0, b.erase || 0, isGhost ? 1 : 0, b._storyVisual ? 1 : 0, scale, this.z, this.page.whiteBg, !!this.page.hideWatermark, useCleanBase, b.box || 0, !!b.free, this.page._repaintSeq || 0, b._storyVisual ? (this.page.deleted || []).filter((d) => d && d.storyFoot).length : 0]);
      rec.el.classList.toggle('free', !!b.free);
      rec.el.classList.toggle('story-visual', !!b._storyVisual);
      rec.el.classList.toggle('behind', !!b.behind);
      rec.el.classList.toggle('ghost-bg', isGhost);
      rec.el.classList.toggle('is-text-block', !isGhost && blockContainsText(b));
      rec.el.classList.toggle('canva-text-w', !isGhost && canResizeTextWidth(b)); // fix200: incl. original PDF text
      rec.el.classList.toggle('scan-cutout', !!b._scanCutout);
      rec.el.classList.toggle('thin-block', !isGhost && ((b.bw * b.s) < 10 || (b.bh * b.s) < 10));
      rec.el.classList.toggle('bg-locked', !!b.bgLocked && !isGhost); // fix130 workspace-only lock badge
      syncBgLockBadge(this, b, rec.el, !!b.bgLocked && !isGhost); // fix136 clickable badge
      const isTextPart = (p) => p && (p.kind === 'text' || p.kind === 'instext' || p.obj === 'text');
      const isPureLiveText = !isGhost && !b.behind && (
        (b.inserted && b.inserted.type === 'text' && !(b.inserted.box && (b.inserted.box.fc || b.inserted.box.bc)))
        || (Array.isArray(b.parts) && b.parts.length > 0 && b.parts.every(isTextPart))
      );
      const hasAnyLiveText = !isGhost && !b.behind && (
        (b.inserted && b.inserted.type === 'text')
        || (Array.isArray(b.parts) && b.parts.some(isTextPart))
      );
      const isPureVisual = b._storyVisual || (b.inserted && b.inserted.type === 'image') || (Array.isArray(b.parts) && b.parts.length > 0 && b.parts.every((p) => !p.editable && !isTextPart(p)));
      const baseZTier = isGhost || b.behind || b.watermark || b._outerFrame ? 0
        : (b._scanCutout ? 6 : (isPureLiveText ? 4 : (b._extractedOverlay || hasAnyLiveText ? 3 : (isPureVisual ? 1 : 2))));
      const zTier = baseZTier === 0 ? 0 : (Number.isFinite(b.zLayer) ? Math.max(1, Math.min(8, Math.round(b.zLayer))) : baseZTier);
      if (key !== rec.key) { rec.key = key; this.paintBlock(b, rec.el, raster, scale, token, useCleanBase); }
      const isSel = !isGhost && sel.pageId === this.page.id && sel.ids.has(b.id);
      rec.el.classList.toggle('selected', isSel);
      rec.el.classList.toggle('single', isSel && sel.ids.size === 1);
      // the selected block's handles must win over a neighbour lying on its corner
      rec.zTier = zTier; rec.el.style.zIndex = String(isSel && sel.ids.size === 1 && !b._outerFrame ? 15 : zTier);
      rec.el.classList.toggle('just-inserted', !!(this.app.freshBlocks && this.app.freshBlocks.has(b.id)));
    }
    for (const [id, rec] of this.blockEls) if (!seen.has(id)) { rec.el.remove(); this.blockEls.delete(id); }
    pruneBgLockBadges(this, seen);
    this.syncMultiBounds();
    if (this.app.tiltOverlay && this.app.tiltOverlay.pageId === this.page.id) this.app.tiltOverlay.sync();
  }
  // Blocks in stacking (DOM) order: a block whose original-font text runs past
  // its own edge onto another block (a speech bubble across two comic panels)
  // goes after the blocks it spills onto, so its letters stay visible.
  textSpillOrder() {
    const blocks = this.page.blocks || [], score = new Map();
    for (const b of blocks) {
      let n = 0;
      for (const part of b.parts || []) {
        const o = part.inserted && part.inserted.orig;
        if (!o || !o.bbox || !origValid(part.inserted)) continue;
        const d = partDestRect(b, part), k = d.w / Math.max(0.01, part.dw);
        const t = { x0: d.x + o.bbox[0] * k, y0: d.y + o.bbox[1] * k, x1: d.x + o.bbox[2] * k, y1: d.y + o.bbox[3] * k };
        for (const c of blocks) {
          if (c === b || c._ghostBg || c._cleanBg || c.behind) continue;
          if (Number.isFinite(c.zLayer) && effectiveBlockZTier(c) >= effectiveBlockZTier(b)) continue;
          const cs = c.s || 1, cr = { x0: c.x, y0: c.y, x1: c.x + c.bw * cs, y1: c.y + c.bh * cs };
          const over = t.x1 > cr.x0 + 1 && t.x0 < cr.x1 - 1 && t.y1 > cr.y0 + 1 && t.y0 < cr.y1 - 1;
          const inside = t.x0 >= cr.x0 - 1 && t.x1 <= cr.x1 + 1 && t.y0 >= cr.y0 - 1 && t.y1 <= cr.y1 + 1;
          if (over && !inside) n++;
        }
      }
      if (n) score.set(b, n);
    }
    if (!score.size) return blocks;
    return blocks.map((b, i) => ({ b, i, n: score.get(b) || 0 })).sort((x, y) => x.n - y.n || x.i - y.i).map((e) => e.b);
  }
  // which captured glyph belongs to which part; the rest sits on the page
  // (unless a deleted/erased area covers it)
  syncGlyphs(raster) {
    const G = raster && raster._glyphs;
    this._glyphOwn = null;
    if (!G) { if (this.glyphPageEl) { this.glyphPageEl.remove(); this.glyphPageEl = null; } return; }
    const parts = [];
    for (const b of this.page.blocks || []) if (!isForeign(b)) for (const p of b.parts || []) if (p.src && !p.addedText && !p.addedTable) parts.push(p);
    let an = null, isWm = null, skipPart = null, isOcc = null;
    if (this.page.srcIndex !== null && this.page.srcIndex !== undefined) {
      try { an = this.app.session.analysis(this.page.srcIndex); } catch { an = null; }
      if (an && parts.some((p) => p.watermark)) { try { isWm = makeWmRecTest(an, G.scale); } catch { isWm = null; } }
      if (an) { try { skipPart = makePartSkipTest(an, parts, G.scale); } catch { skipPart = null; } }
      if (an) { try { isOcc = makeHiddenGlyphTest(this.app.session, this.page, an, G.scale); } catch { isOcc = null; } }
    }
    const { own, rest } = assignGlyphs(G, parts, isWm, skipPart, isOcc);
    this._glyphOwn = own;
    const pg = this._pageGlyphs === G ? dropInRects(rest, G.scale, this.holes()) : [];
    const sig = pg.length + '|' + this.z + '|' + (pg[0] ? pg[0].m.join(',') : '');
    if (this.glyphPageEl && this.glyphPageEl._sig === sig && this.glyphPageEl.isConnected) return;
    if (this.glyphPageEl) this.glyphPageEl.remove();
    this.glyphPageEl = glyphSvg(pg, G.scale, { x: 0, y: 0, w: this.page.w, h: this.page.h }, { left: '0px', top: '0px', width: '100%', height: '100%' });
    if (this.glyphPageEl) { this.glyphPageEl._sig = sig; this.glyphPageEl.classList.add('page-glyphs'); this.base.after(this.glyphPageEl); }
  }
  // the live glyph layer of one part: `recs` in device px at `scale`, `box` the pt area it shows
  addPartGlyphs(el, b, part, d, recs, scale, box, before) {
    const z = this.z;
    const svg = glyphSvg(recs, scale, box, { zIndex: '2', left: (d.x - b.x) * z + 'px', top: (d.y - b.y) * z + 'px', width: d.w * z + 'px', height: d.h * z + 'px' });
    if (!svg) return null;
    svg._glyphPos = { x: d.x - b.x, y: d.y - b.y, w: d.w, h: d.h };
    el.insertBefore(svg, before && before.parentNode === el ? before.nextSibling : el.querySelector('.handle'));
    return svg;
  }
  position(b, el) {
    const z = this.z, s = b.s || 1;
    el.style.left = b.x * z + 'px'; el.style.top = b.y * z + 'px';
    el.style.width = b.bw * s * z + 'px'; el.style.height = b.bh * s * z + 'px';
    el.style.transformOrigin = '50% 50%';
    el.style.transform = b.rot ? `rotate(${b.rot}deg)` : '';
  }
  // forget everything drawn for this page (used by "reset page")
  purge() {
    clearPreviews(this.page.id);
    for (const rec of this.blockEls.values()) { rec.el._paintTok = (rec.el._paintTok || 0) + 1; rec.el.remove(); }
    this.blockEls.clear();
    pruneBgLockBadges(this, null);
    this.rendered = null;
    this.token++;
  }
  refreshSelection() {
    const sel = this.app.session.selection;
    const byId = new Map((this.page.blocks || []).map((b) => [b.id, b]));
    for (const [id, rec] of this.blockEls) {
      const b = byId.get(id);
      const isGhost = !!(b && (b._cleanBg || b._ghostBg || isSafePatchEmbedded(this.page, b)));
      const isSel = !isGhost && sel.pageId === this.page.id && sel.ids.has(id);
      rec.el.classList.toggle('selected', isSel);
      rec.el.classList.toggle('single', isSel && sel.ids.size === 1);
      if (rec.zTier != null) rec.el.style.zIndex = String(isSel && sel.ids.size === 1 && !(b && b._outerFrame) ? 15 : rec.zTier);
      rec.el.classList.toggle('just-inserted', !!(this.app.freshBlocks && this.app.freshBlocks.has(id)));
    }
    this.syncMultiBounds();
  }
  syncMultiBounds() {
    syncSelOutline(this);
    if (!this.multiBoundsEl) return;
    const sel = this.app.session.selection;
    if (sel.pageId !== this.page.id || sel.ids.size < 2) { this.multiBoundsEl.hidden = true; return; }
    const bs = (this.page.blocks || []).filter((b) => !(b._cleanBg || b._ghostBg || isSafePatchEmbedded(this.page, b) || isHiddenWatermarkBlock(this.page, b)) && sel.ids.has(b.id));
    if (bs.length < 2) { this.multiBoundsEl.hidden = true; return; }
    const rs = bs.map(blockRect);
    const x0 = Math.max(0, Math.min(...rs.map((r) => r.x))), y0 = Math.max(0, Math.min(...rs.map((r) => r.y)));
    const x1 = Math.min(this.page.w, Math.max(...rs.map((r) => r.x + r.w))), y1 = Math.min(this.page.h, Math.max(...rs.map((r) => r.y + r.h)));
    const z = this.z;
    this.multiBoundsEl.hidden = false;
    Object.assign(this.multiBoundsEl.style, { left: x0 * z + 'px', top: y0 * z + 'px', width: (x1 - x0) * z + 'px', height: (y1 - y0) * z + 'px' });
  }
  paintBlock(b, el, raster, scale, token, useCleanBase = false) {
    void token;
    const paintTok = (el._paintTok = (el._paintTok || 0) + 1);
    // everything a previous paint added (incl. live text layers and inserted-part wrappers)
    el.querySelectorAll('canvas,img,.box-deco,.ins-part,svg.live-text,svg.shape-svg,.shape-pt-handle,.shape-guide-svg').forEach((c) => { if (c.tagName === 'CANVAS') { try { c.width = 0; c.height = 0; } catch { /* */ } } c.remove(); });
    el.classList.remove('shape-block', 'shape-line');
    const z = this.z, bs = b.s || 1;
    if (b.inserted) { this.paintInserted(b, el, scale); return; }
    if (b.box) { const R = blockRect(b); const g = boxGeom(R, b.box, 10, roomAround(this.page, b)); el.insertBefore(boxCss({ ...g, x: g.x - R.x, y: g.y - R.y }, b.box, z), el.firstChild); }
    for (const part of b.parts) {
      const d = partDestRect(b, part);
      if (!part.src) {
        if (part.img) this.paintImagePart(b, part, d, el, scale);
        else if (part.inserted) this.paintInsertedPart(b, part, d, el, scale);
        continue;
      }
      const c = h('canvas');
      const ps = bs * (part.sc || 1);
      c.style.left = part.dx * bs * z + 'px'; c.style.top = part.dy * bs * z + 'px';
      c.style.width = d.w * z + 'px'; c.style.height = d.h * z + 'px';
      // crop from the raster (also used as placeholder for previews)
      const overOuterFrame = !part.bgMode && !part.opaqueCut && !isForeign(b) && !b._outerFrame && (this.page.blocks || []).some((ob) => (
        ob !== b && ob.behind && ob._outerFrame && part.src
        && Math.min(part.src.x + part.src.w, ob.x + ob.bw) - Math.max(part.src.x, ob.x) > 1
        && Math.min(part.src.y + part.src.h, ob.y + ob.bh) - Math.max(part.src.y, ob.y) > 1
      ));
      const overlapsOtherSrc = !this._pristinePage && !isForeign(b) && ((Array.isArray(part.removedG) && part.removedG.length > 0) || (Array.isArray(part.excludeGfx) && part.excludeGfx.length > 0) || (this.page.blocks || []).some((ob) => {
        if (ob === b || ob.behind || isForeign(ob)) return false;
        return (ob.parts || []).some((op) => op.src && Math.min(part.src.x + part.src.w, op.src.x + op.src.w) - Math.max(part.src.x, op.src.x) > 1 && Math.min(part.src.y + part.src.h, op.src.y + op.src.h) - Math.max(part.src.y, op.src.y) > 1);
      }));
      const scaledUp = !isForeign(b) && !part.bgMode && ps > 1.015;
      const movedOnBg = useCleanBase && !isForeign(b) && !isPartIdentity(b, part);
      const tp = partTransparent(part, b) || overOuterFrame || (overlapsOtherSrc && !part.bgMode && !part.opaqueCut) || subsetPartTransparent(part) || (useCleanBase && !part.bgMode && !part.opaqueCut && (movedOnBg || partNeedsPreview(part, b) || scaledUp));
      const needsPrev = partNeedsPreview(part, b) || scaledUp || movedOnBg || overlapsOtherSrc || tp;
      const pxs = scale * ps;
      const prevScale = scaledUp ? Math.min(pxs, Math.sqrt(16e6 / Math.max(1, part.dw * part.dh))) : pxs;
      const cwScale = scaledUp ? prevScale : pxs;
      c.width = Math.max(1, Math.round(part.dw * cwScale)); c.height = Math.max(1, Math.round(part.dh * cwScale));
      const ctx = c.getContext('2d');
      const sw = Math.min(part.src.w, part.dw), sh = Math.min(part.src.h, part.dh);
      const prevSnap = needsPrev ? lastPreviewByPart.get(part) : null;
      if (prevSnap && prevSnap.width) ctx.drawImage(prevSnap, 0, 0, c.width, c.height);
      else {
        if (!tp) { ctx.fillStyle = this.page.whiteBg ? '#fff' : rgbCss(this.natural()); ctx.fillRect(0, 0, c.width, c.height); }
        if (!isForeign(b) && (!tp || (!part.clip && !part.cut && !part.obj)) && !(tp && useCleanBase && part.edit) && !part.bgMode && raster && raster.width > 0 && raster.height > 0) ctx.drawImage(raster, part.src.x * scale, part.src.y * scale, sw * scale, sh * scale, 0, 0, Math.round(sw * cwScale), Math.round(sh * cwScale));
      }
      // whole-pixel copy for untouched parts (avoids fractional resampling blur)
      if (!needsPrev && !prevSnap && Math.abs(ps - 1) < 1e-9 && !tp && !isForeign(b) && !part.bgMode && part.dw <= part.src.w + 1e-6 && part.dh <= part.src.h + 1e-6 && raster && raster.width > 0 && raster.height > 0) {
        const sx0 = Math.floor(part.src.x * scale), sy0 = Math.floor(part.src.y * scale);
        const sx1 = Math.min(raster.width, Math.ceil((part.src.x + part.dw) * scale)), sy1 = Math.min(raster.height, Math.ceil((part.src.y + part.dh) * scale));
        if (sx1 > sx0 && sy1 > sy0) {
          const Dx = Math.round(d.x * scale - (part.src.x * scale - sx0)), Dy = Math.round(d.y * scale - (part.src.y * scale - sy0));
          c.width = sx1 - sx0; c.height = sy1 - sy0;
          c.style.left = (Dx / scale - b.x) * z + 'px'; c.style.top = (Dy / scale - b.y) * z + 'px';
          c.style.width = c.width / scale * z + 'px'; c.style.height = c.height / scale * z + 'px';
          c.getContext('2d').drawImage(raster, sx0, sy0, c.width, c.height, 0, 0, c.width, c.height);
        }
      }
      el.insertBefore(c, el.querySelector('.handle')); // parts paint in model order (later on top)
      // fix202: on mobile, an untouched part of an unchanged page is already drawn on the base raster;
      // its own canvas is a duplicate GPU layer (hundreds per dense page). Live glyph SVG stays.
      const dupOfBase = !needsPrev && this._pristinePage && !useCleanBase && isPartIdentity(b, part) && !part.bgMode && !part.opaqueCut && !isForeign(b);
      // live text: the page raster's glyphs of this part (a preview brings its own)
      const pageG = raster && raster._glyphs && !isForeign(b) ? raster._glyphs : null;
      const snapG = prevSnap && prevSnap._glyphs;
      let gsvg = snapG ? this.addPartGlyphs(el, b, part, d, snapG.recs, snapG.scale, { x: 0, y: 0, w: part.dw, h: part.dh }, c)
        : (pageG && this._glyphOwn ? this.addPartGlyphs(el, b, part, d, this._glyphOwn.get(part) || [], pageG.scale, { x: part.src.x, y: part.src.y, w: part.dw, h: part.dh }, c) : null);
      const keepCanvas = !!(part.opaqueCut || part.bgMode || b._scanCutout);
      const pageBgRgb = this.page.whiteBg ? [255, 255, 255] : this.natural();
      if (!needsPrev && pageG && gsvg) dropIfBlank(c, tp, keepCanvas, pageBgRgb);
      if (dupOfBase && pageG && c.parentNode && isMobileDevice()) { c.remove(); c.width = 0; c.height = 0; }
      if (needsPrev) {
        const k = JSON.stringify([this.page.id, srcIndexOf(this.page, b), part, this.page.whiteBg, prevScale.toFixed(3), tp, 'L']);
        const cached = previewCache.get(k);
        const draw = (src) => {
          if (!src || !src.width || !src.height) return;
          lastPreviewByPart.set(part, src);
          if (paintTok !== el._paintTok || !c.isConnected) return;
          c.width = src.width; c.height = src.height; const g2 = c.getContext('2d'); g2.clearRect(0, 0, c.width, c.height); g2.drawImage(src, 0, 0);
          if (b._storyVisual) {
            const ab = this.abutting(b, d), fx = healPieceEdges(g2, c.width, c.height, ab);
            extendPiece(c, ab.right && fx.right > 2, ab.bottom && fx.bottom > 2);
          }
          if (gsvg) { gsvg.remove(); gsvg = null; }
          if (src._glyphs) {
            if (!c.parentNode) el.insertBefore(c, el.querySelector('.handle'));
            gsvg = this.addPartGlyphs(el, b, part, d, src._glyphs.recs, src._glyphs.scale, { x: 0, y: 0, w: part.dw, h: part.dh }, c);
            if (gsvg) dropIfBlank(c, tp, keepCanvas, pageBgRgb);
          }
        };
        if (cached && cached.width) draw(cached);
        else {
          const delay = (prevSnap && prevSnap.width && this._zoomChanged) ? 160 : 0;
          runOrDebouncePreview(el, paintTok, delay, () => {
            const an = this.app.session.analysis(srcIndexOf(this.page, b));
            const job = unstashPreview(k).catch(() => null).then((st) => {
              if (st && st.width > 0 && st.height > 0) return st;
              const pc = document.createElement('canvas');
              return renderPartPreview(this.app.session, an, this.page, part, prevScale, pc, { transparent: tp, liveText: true });
            }).then((pc) => { if (pc && pc.width > 0 && pc.height > 0) { cachePreview(k, pc); draw(pc); this.app.bus.emit('page:rendered', this); } })
              .catch((e) => console.error('preview failed', e));
            this.app.pending.add(job); job.finally(() => this.app.pending.delete(job));
          });
        }
      }
    }
  }
  // does another picture piece start where this one ends (within 1.5 pt)?
  abutting(b, d) {
    const r = { right: false, bottom: false, left: false, top: false }, e = 1.5;
    for (const o of this.page.blocks || []) {
      if (o === b || !o._storyVisual) continue;
      const os = o.s || 1, ox = o.x, oy = o.y, ow = o.bw * os, oh = o.bh * os;
      const overlapY = Math.min(d.y + d.h, oy + oh) - Math.max(d.y, oy) > 4, overlapX = Math.min(d.x + d.w, ox + ow) - Math.max(d.x, ox) > 4;
      if (overlapY && Math.abs(ox - (d.x + d.w)) < e) r.right = true;
      if (overlapX && Math.abs(oy - (d.y + d.h)) < e) r.bottom = true;
      if (overlapY && Math.abs(ox + ow - d.x) < e) r.left = true;
      if (overlapX && Math.abs(oy + oh - d.y) < e) r.top = true;
    }
    return r;
  }
  paintImagePart(b, part, d, el, scale) {
    const z = this.z, bs = b.s || 1, ps = bs * (part.sc || 1);
    const c = h('canvas');
    c.style.left = part.dx * bs * z + 'px'; c.style.top = part.dy * bs * z + 'px';
    c.style.width = d.w * z + 'px'; c.style.height = d.h * z + 'px';
    const px = scale * ps;
    c.width = Math.max(1, Math.round(part.dw * px)); c.height = Math.max(1, Math.round(part.dh * px));
    el.insertBefore(c, el.querySelector('.handle'));
    const im = new Image();
    im.onload = () => {
      const ctx = c.getContext('2d');
      ctx.drawImage(im, 0, 0, part.img.iw * px, part.img.ih * px);
      for (const e of part.erase || []) {
        if (e.fill) {
          for (const q of coverBands(e)) { ctx.fillStyle = `rgb(${q.c.join(',')})`; ctx.fillRect(q.x * px, q.y * px, q.w * px, q.h * px); }
        } else if (b._storyVisual || e.mode === 'transparent' || /image\/png/.test((imgSrc(part.img) || '').slice(0, 24))) {
          ctx.clearRect(e.x * px, e.y * px, e.w * px, e.h * px);
        } else {
          ctx.fillStyle = e.mode === 'white' ? '#fff' : rgbCss(this.natural());
          ctx.fillRect(e.x * px, e.y * px, e.w * px, e.h * px);
        }
      }
      if (b._storyVisual) { const ab = this.abutting(b, d), fx = healPieceEdges(ctx, c.width, c.height, ab); extendPiece(c, ab.right && fx.right > 2, ab.bottom && fx.bottom > 2); }
      if (part.img.caption) this.addCaption(el, part, d, b);
      this.app.bus.emit('page:rendered', this);
    };
    im.src = imgSrc(part.img);
  }
  // photo caption: live SVG text under the picture, never baked into it
  addCaption(el, part, d, b) {
    const z = this.z, im = part.img;
    const svg = makeTextSvg({ left: (d.x - b.x) * z + 'px', top: (d.y - b.y) * z + 'px', width: d.w * z + 'px', height: d.h * z + 'px' });
    svg.setAttribute('viewBox', `0 0 ${part.dw} ${part.dh}`);
    const tx = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    Object.entries({ x: im.iw / 2, y: im.ih + im.capSize * 1.05, 'text-anchor': 'middle', 'font-size': im.capSize, 'font-style': 'italic', fill: 'rgb(64,69,82)', 'font-family': `"${this.app.fontFamilyFor('Carlito-Italic.ttf')}"` }).forEach(([a, v]) => tx.setAttribute(a, v));
    tx.textContent = im.caption;
    svg.append(tx);
    el.insertBefore(svg, el.querySelector('.handle'));
  }
  paintInsertedPart(b, part, d, el, scale) {
    const z = this.z, s = (b.s || 1) * (part.sc || 1);
    const rotStyle = part.rot ? { transformOrigin: '50% 50%', transform: `rotate(${part.rot}deg)` } : {};
    const wrap = h('div', { class: 'ins-part', style: { position: 'absolute', left: (d.x - b.x) * z + 'px', top: (d.y - b.y) * z + 'px', width: d.w * z + 'px', height: d.h * z + 'px', pointerEvents: 'none', ...rotStyle } });
    const fakeB = { x: d.x, y: d.y, s, bw: part.dw, bh: part.dh, inserted: part.inserted };
    void scale;
    // live text layer: vector SVG text on top, never a bitmap
    const svg = makeTextSvg({ width: d.w * z + 'px', height: d.h * z + 'px' });
    const bx = insertedBoxDiv(fakeB, z);
    wrap.append(svg);
    if (bx) wrap.insertBefore(bx, svg);
    el.insertBefore(wrap, el.querySelector('.handle'));
    const job = paintInsertedSvg(this.app, part.inserted, svg, part.dw, part.dh).then((lf) => { svg._laid = { ins: part.inserted, ...lf, x: d.x - b.x, y: d.y - b.y, s }; this.app.bus.emit('page:rendered', this); }).catch((e) => console.error(e));
    this.app.pending.add(job); job.finally(() => this.app.pending.delete(job));
  }
  paintInserted(b, el, scale) {
    const z = this.z, s = b.s || 1, ins = b.inserted;
    if (ins.type === 'shape') { paintInsertedShape(b, el, z); return; }
    if (ins.type === 'image') {
      const ab = b._storyVisual ? this.abutting(b, { x: b.x, y: b.y, w: b.bw * s, h: b.bh * s }) : null;
      const footClears = b._storyVisual ? storyFootClearsFor(this.page, b) : [];
      if ((b.erase && b.erase.length) || footClears.length || (ab && (ab.right || ab.bottom || ab.left || ab.top))) {
        const c = h('canvas', { style: { position: 'absolute', left: '0px', top: '0px', width: b.bw * s * z + 'px', height: b.bh * s * z + 'px', pointerEvents: 'none' } });
        const maxSide = Math.max(1, b.bw, b.bh);
        const px = Math.min(scale * s, 4096 / maxSide);
        c.width = Math.max(1, Math.round(b.bw * px));
        c.height = Math.max(1, Math.round(b.bh * px));
        el.insertBefore(c, el.firstChild);
        const im = new Image();
        im.onload = () => {
          const ctx = c.getContext('2d');
          ctx.clearRect(0, 0, c.width, c.height);
          ctx.drawImage(im, 0, 0, c.width, c.height);
          for (const e of (b.erase || [])) {
            const hasPoly = Array.isArray(e.poly) && e.poly.length >= 3;
            if (hasPoly) { ctx.save(); ctx.beginPath(); e.poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * px, p.y * px) : ctx.lineTo(p.x * px, p.y * px))); ctx.closePath(); ctx.clip(); }
            if (e.fill) {
              for (const q of coverBands(e)) {
                ctx.fillStyle = `rgb(${q.c.join(',')})`;
                ctx.fillRect(q.x * px, q.y * px, q.w * px, q.h * px);
              }
            } else if (!(e._scanHoleId && e.mode === 'white') && (b._storyVisual || e.mode === 'transparent' || /image\/png/.test((imgSrc(ins) || '').slice(0, 24)))) {
              ctx.clearRect(e.x * px, e.y * px, e.w * px, e.h * px);
            } else {
              ctx.fillStyle = e.mode === 'white' ? '#fff' : rgbCss(this.natural());
              ctx.fillRect(e.x * px, e.y * px, e.w * px, e.h * px);
            }
            if (hasPoly) ctx.restore();
          }
          if (footClears.length) clearStoryFootprints(ctx, footClears, px); // fix136 ghost removal (keeps page frame lines)
          if (ab) { const fx = healPieceEdges(ctx, c.width, c.height, ab); extendPiece(c, ab.right && fx.right > 2, ab.bottom && fx.bottom > 2); }
          this.app.bus.emit('page:rendered', this);
        };
        im.src = imgSrc(ins);
        return;
      }
      const img = h('img', { src: imgSrc(ins), draggable: 'false', style: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none' } });
      el.insertBefore(img, el.firstChild);
      return;
    }
    // live text layer: vector SVG text on top, never a bitmap
    const svg = makeTextSvg({ width: b.bw * s * z + 'px', height: b.bh * s * z + 'px' });
    const bx = insertedBoxDiv(b, z);
    el.insertBefore(svg, el.firstChild);
    if (bx) el.insertBefore(bx, el.firstChild);
    const job = paintInsertedSvg(this.app, ins, svg, b.bw, b.bh).then((lf) => { svg._laid = { ins, ...lf, x: 0, y: 0, s }; this.app.bus.emit('page:rendered', this); }).catch((e) => console.error(e));
    this.app.pending.add(job); job.finally(() => this.app.pending.delete(job));
  }
  // compose base + blocks into a small canvas for the sidebar thumbnail
  snapshot(target) { snapshotPageView(this, target); }
}

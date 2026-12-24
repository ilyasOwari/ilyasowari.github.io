// Pure helpers extracted from PageView to keep pdfPageView.js concise and <700 lines:
// blank-canvas pruning, zero-raster Story base painting, and sidebar thumbnail snapshots.
import { isForeign, isPartIdentity, partNeedsPreview } from '../../model/blockState.js';
import { coverBands } from '../../engines/export/coverOps.js';
import { drawSvgTextLayers } from './insertedSvg.js';
import { drawShapeOnCanvas } from './shapeSvg.js';
import { drawGlyphSvg, makeOccludedRecTest, makeSafeWmRecTest } from './glyphLayer.js';
import { getSafeWatermarkGlyphSet } from '../../engines/segmentation/safeWatermarks.js';
import { classifyPageTier } from '../../engines/story/pageModes.js';

export const cleanBaseRasterMode = (page) => (page && page.whiteBg
  ? (page.hideWatermark ? 'cleanWhiteNoWm' : 'cleanWhite')
  : (page && page.hideWatermark ? 'cleanNoWm' : 'clean'));

export const isHiddenWatermarkBlock = (page, b) => !!(page && page.hideWatermark && b && (b._safeWatermark || (b.watermark && !b._hasNonTextWm && Array.isArray(b.parts) && b.parts.every((p) => p && p.watermark))));

export function makeHiddenGlyphTest(session, page, an, scale) {
  const isOcc = makeOccludedRecTest(an, scale);
  if (!(page && page.hideWatermark)) return isOcc;
  const safeSet = getSafeWatermarkGlyphSet(session, page.srcIndex, session && session._safeWmSigs);
  const isSafeWm = makeSafeWmRecTest(an, scale, safeSet);
  if (!isSafeWm) return isOcc;
  return isOcc ? (r) => isOcc(r) || isSafeWm(r) : isSafeWm;
}

// Auto-heal view.visible when a forced render targets a page actually sitting inside
// the workspace viewport before IntersectionObserver has fired (e.g. initial open Page 1).
export function ensureViewVisibleIfOnScreen(view, force) {
  if (!view) return false;
  if (view.visible) return true;
  if (!force) return false;
  const wsEl = view.app && view.app.workspace && view.app.workspace.el;
  if (wsEl && view.el && typeof view.el.getBoundingClientRect === 'function' && typeof wsEl.getBoundingClientRect === 'function') {
    const wr = wsEl.getBoundingClientRect();
    const pr = view.el.getBoundingClientRect();
    if (wr.height > 0 && pr.height > 0 && pr.bottom > wr.top - 350 && pr.top < wr.bottom + 350) {
      view.visible = true;
      return true;
    }
  }
  return false;
}

// True when a Story page is still awaiting Story conversion (never render it in broken Modular Mode).
// If the document is already known to be a Story doc and this page hasn't been classified yet,
// classify it synchronously right before rendering so scrolling ahead never leaks Modular blocks.
export function isPendingStoryPage(session, page) {
  if (!page || page.srcIndex === null || page.srcIndex === undefined) return false;
  if (page._storyConverted || page._storyNoop || page._pageMode === 'safePatch' || page._pageMode === 'modular') return false;
  if ((page.version || 0) > 0) return false;
  if (page.storyPending === true || page._targetTier === 'flatBg') {
    page.storyPending = true;
    return true;
  }
  if (session && session.isStoryDoc && !page._targetTier) {
    try {
      const an = session.analysis(page.srcIndex);
      const t = classifyPageTier(an, { workDoc: session.workDoc }).tier;
      page._targetTier = t;
      if (t === 'flatBg') {
        page.storyPending = true;
        return true;
      }
      if (t === 'modular') page._pageMode = 'modular';
    } catch { /* fallback to normal render */ }
  }
  return false;
}

// Pure check: a part canvas may be dropped once live SVG text is lifted out
// ONLY when it is not an explicit opaque cutout/bg part and its pixels are
// wholly empty (transparent) or identical to the page background colour.
export function shouldDropBlankCanvas(px, width, height, { transparent = false, opaque = false, bgRgb = null } = {}) {
  if (opaque || !px || width < 1 || height < 1) return false;
  if (!transparent && (!Array.isArray(bgRgb) || bgRgb.length < 3)) return false;
  const totalPx = width * height;
  const step = (totalPx > 500000 ? Math.max(1, Math.floor(Math.sqrt(totalPx / 250000))) : 1) * 4;
  if (transparent) {
    for (let i = 0; i < px.length; i += step) if (px[i + 3] > 8) return false;
    return true;
  }
  const [br, bg, bb] = bgRgb;
  for (let i = 0; i < px.length; i += step) {
    if (px[i + 3] < 248 || Math.abs(px[i] - br) > 6 || Math.abs(px[i + 1] - bg) > 6 || Math.abs(px[i + 2] - bb) > 6) return false;
  }
  return true;
}

export function dropIfBlank(c, transparent, opaque = false, bgRgb = null) {
  if (opaque || !c.parentNode || c.width < 1 || c.height < 1) return;
  let px; try { px = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data; } catch { return; }
  if (!shouldDropBlankCanvas(px, c.width, c.height, { transparent, opaque, bgRgb })) return;
  c.remove(); c.width = 0; c.height = 0;
}

// True when a converted Story page wipes its original base to white and carries
// only inserted/foreign/added parts (so full-page pdf.js orig + clean rasters are redundant).
export function isWipedStoryPage(page) {
  if (!page || !page._storyConverted || page._pageMode === 'safePatch') return false;
  if (!(page.erase || []).some((e) => e && e.storyBaseWipe)) return false;
  for (const b of page.blocks || []) {
    if (!b || b.inserted || isForeign(b)) continue;
    if ((b.parts || []).some((p) => p && p.src && !p.addedText && !p.addedTable)) return false;
  }
  return true;
}

export function paintWipedStoryBase(baseCanvas, page) {
  if (!baseCanvas) return;
  const extraErases = (page.erase || []).filter((e) => e && !e.storyBaseWipe && (e.fill || e.mode));
  if (!extraErases.length) {
    baseCanvas.width = 2;
    baseCanvas.height = 2;
    const ctx = baseCanvas.getContext('2d');
    if (ctx) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 2, 2); }
    return;
  }
  const w = Math.max(2, Math.round(page.w || 595));
  const h = Math.max(2, Math.round(page.h || 842));
  baseCanvas.width = w;
  baseCanvas.height = h;
  const ctx = baseCanvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  for (const r of extraErases) {
    const hasPoly = Array.isArray(r.poly) && r.poly.length >= 3;
    if (hasPoly) { ctx.save(); ctx.beginPath(); r.poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y))); ctx.closePath(); ctx.clip(); }
    if (r.fill) {
      for (const q of coverBands(r)) {
        ctx.fillStyle = `rgb(${q.c.join(',')})`;
        ctx.fillRect(Math.floor(q.x), Math.floor(q.y), Math.ceil(q.w), Math.ceil(q.h));
      }
    } else {
      ctx.fillStyle = '#fff';
      ctx.fillRect(Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w), Math.ceil(r.h));
    }
    if (hasPoly) ctx.restore();
  }
}

export function snapshotPageView(view, target) {
  const ctx = target.getContext('2d');
  const k = target.width / view.page.w;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, target.width, target.height);
  if (view.base.width) ctx.drawImage(view.base, 0, 0, target.width, target.height);
  if (view.glyphPageEl) drawGlyphSvg(ctx, view.glyphPageEl, 0, 0, view.page.w, view.page.h, k);
  for (const b of view.page.blocks || []) {
    const rec = view.blockEls.get(b.id); if (!rec) continue;
    const bs = b.s || 1;
    const z = view.z;
    const drawSvgText = () => drawSvgTextLayers(view.app, ctx, rec.el, b.x, b.y, k);
    if (b.inserted) {
      if (b.inserted.type === 'shape') { drawShapeOnCanvas(ctx, b, k); continue; }
      const m = rec.el.querySelector('canvas,img');
      if (m) try { ctx.drawImage(m, b.x * k, b.y * k, b.bw * bs * k, b.bh * bs * k); } catch { /* not loaded */ }
      drawSvgText();
      continue;
    }
    for (const c of rec.el.querySelectorAll('canvas')) {
      try { ctx.drawImage(c, (b.x + parseFloat(c.style.left) / z) * k, (b.y + parseFloat(c.style.top) / z) * k, parseFloat(c.style.width) / z * k, parseFloat(c.style.height) / z * k); } catch { /* */ }
    }
    drawSvgText();
  }
}

// Debounces preview re-renders during active zoom when an existing snapshot is already visible,
// preventing intermediate pdf-lib/pdf.js render storms while keeping settled zoom crisp.
export function runOrDebouncePreview(el, paintTok, delayMs, run) {
  if (el._zoomPrevTimer) { clearTimeout(el._zoomPrevTimer); el._zoomPrevTimer = 0; }
  if (!(delayMs > 0)) { run(); return; }
  el._zoomPrevTimer = setTimeout(() => {
    el._zoomPrevTimer = 0;
    if (el._paintTok === paintTok && el.isConnected) run();
  }, delayMs);
}

// Synchronous CSS geometry rescale for zoom changes: keeps every rendered block,
// canvas, SVG text/glyph, box decoration, and multi-selection frame glued to the
// page at the new zoom in <1ms so text NEVER floats in mid-air while pdf.js renders.
export function rescalePageVisuals(view, oldZ) {
  const newZ = view.z;
  if (!(oldZ > 0) || !(newZ > 0) || Math.abs(newZ - oldZ) < 1e-6) return;
  const ratio = newZ / oldZ;
  const scalePx = (node) => {
    if (!node || !node.style) return;
    for (const prop of ['left', 'top', 'width', 'height']) {
      const raw = node.style[prop];
      if (raw && raw.endsWith('px')) {
        const val = parseFloat(raw);
        if (Number.isFinite(val)) node.style[prop] = (val * ratio) + 'px';
      }
    }
  };
  const byId = new Map((view.page.blocks || []).map((b) => [b.id, b]));
  for (const [id, rec] of view.blockEls) {
    const b = byId.get(id);
    if (b) view.position(b, rec.el);
    else scalePx(rec.el);
    for (const child of rec.el.children) {
      if (child.classList && child.classList.contains('handle')) continue;
      scalePx(child);
      if (child.classList && child.classList.contains('ins-part')) {
        for (const sub of child.children) scalePx(sub);
      }
    }
  }
  view.syncMultiBounds();
  if (view.app.tiltOverlay && view.app.tiltOverlay.pageId === view.page.id) view.app.tiltOverlay.sync();
}

// Purely vector/image Story pages need zero pdf.js re-rasterization or block canvas repaint
// on zoom: CSS geometry rescale alone is already pixel-sharp (SVG text + image elements).
export function canSkipZoomRepaint(view) {
  if (!view || !view.rendered || view.rendered.version !== view.page.version) return false;
  if (!isWipedStoryPage(view.page)) return false;
  for (const b of view.page.blocks || []) {
    if (!b || !b.inserted) continue;
    if (b.inserted.type === 'shape') return false;
    if (b.inserted.type === 'image' && ((b.erase && b.erase.length) || b._storyVisual)) {
      const rec = view.blockEls && view.blockEls.get(b.id);
      if (rec && rec.el && rec.el.querySelector('canvas')) return false;
    }
  }
  return true;
}

export function pageViewBudget(isMobileFn, env = null, desktopRetain = 5) {
  return isMobileFn(env)
    ? { previewMax: 18, previewMaxPx: 8e6, residentPages: 2, retainPages: 2 }
    : { previewMax: 60, previewMaxPx: 24e6, residentPages: 5, retainPages: desktopRetain };
}

// fix202: a page nobody changed yet. Its identity parts show exactly what the base raster shows,
// so overlapping source boxes (dense tables: 50-80 overlapping parts per page) need no part preview.
// Parts that really differ from the source (removedG, clip, free...) still preview via partNeedsPreview.
// segmentation can leave freshly opened parts a fraction of a pt off their source (0.15-0.45 pt)
const nearIdentity = (b, p) => {
  if (!p.src || isForeign(b)) return false;
  const s = (b.s || 1) * (p.sc || 1);
  return Math.abs(s - 1) < 1e-6 && Math.abs(b.x + p.dx * (b.s || 1) - p.src.x) < 0.6 && Math.abs(b.y + p.dy * (b.s || 1) - p.src.y) < 0.6;
};
export function isPristinePage(page) {
  if (!page || page.whiteBg || page._storyConverted || page._pageMode === 'safePatch') return false;
  if ((page.deleted && page.deleted.length) || (page.erase && page.erase.length)) return false;
  for (const b of page.blocks || []) {
    if (!b) continue;
    if (b.inserted || isForeign(b) || b.rot || b._storyVisual || (b.s && Math.abs(b.s - 1) > 1e-6)) return false;
    for (const p of b.parts || []) {
      if (!p || !p.src) { if (p && (p.img || p.inserted)) return false; continue; }
      // block.free alone does not change pixels; only real edits / moves do
      if (!nearIdentity(b, p) || p.edit || p.bgMode || (p.erase && p.erase.length) || p.cut || p.obj || b.rot) return false;
      if ((b.s && Math.abs(b.s - 1) > 1e-6) || (p.sc && Math.abs(p.sc - 1) > 1e-6)) return false;
    }
  }
  return true;
}

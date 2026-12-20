// Pure helpers extracted from PageView to keep pdfPageView.js concise and <700 lines:
// blank-canvas pruning, zero-raster Story base painting, and sidebar thumbnail snapshots.
import { isForeign } from '../../model/blockState.js';
import { coverBands } from '../../engines/export/coverOps.js';
import { drawSvgTextLayers } from './insertedSvg.js';
import { drawShapeOnCanvas } from './shapeSvg.js';
import { drawGlyphSvg } from './glyphLayer.js';
import { classifyPageTier } from '../../engines/story/pageModes.js';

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

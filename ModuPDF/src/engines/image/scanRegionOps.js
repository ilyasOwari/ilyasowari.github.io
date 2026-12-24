// Direct pixel cutout & splitting on scanned (`flatScan`) or ghost-backdrop pages
// without requiring OCR first ("Tara" demeden Sec / Kes / Kopyala / Yapistir / Bol).
import { putImage } from '../../core/imageStore.js';
import { newId, blockRect } from '../../model/blockOps.js';
import { eraseArea } from '../../model/areaOps.js';
import { composeRegion } from '../../ui/workspace/compose.js';
import { coverBands } from '../export/coverOps.js';
import { rgbCss } from '../render/pixels.js';
import { renderPageRegion } from '../render/pdfjs.js';

export const SCAN_CUTOUT_TARGET_PX = 3500;
export const SCAN_CUTOUT_MAX_SCALE = 4.2;
export function computeCutoutScale(pw, ph) {
  return Math.min(SCAN_CUTOUT_MAX_SCALE, SCAN_CUTOUT_TARGET_PX / Math.max(1, pw || 595, ph || 842));
}

const isGhost = (b) => !!(b && (b._cleanBg || b._ghostBg));
const overlapsRect = (a, b, tol = 0.5) => !!(a && b
  && (a.x + a.w) > b.x + tol && a.x < (b.x + b.w) - tol
  && (a.y + a.h) > b.y + tol && a.y < (b.y + b.h) - tol);

/**
 * Clamps a Paint-mode marquee rectangle dragged from `anchor` to `curPt` so it
 * stops cleanly at the border of any existing `_scanCutout` block on `page`
 * instead of overlapping or swallowing previously extracted cutouts.
 */
export function clampRectAgainstCutouts(page, anchor, curPt) {
  const pw = (page && page.w) || 595, ph = (page && page.h) || 842;
  const ax = Math.max(0, Math.min(pw, anchor.x));
  const ay = Math.max(0, Math.min(ph, anchor.y));
  let px = Math.max(0, Math.min(pw, curPt.x));
  let py = Math.max(0, Math.min(ph, curPt.y));
  const obstacles = ((page && page.blocks) || [])
    .filter((b) => b && b._scanCutout && !(b._scanOrigin && b._scanOrigin.unpunched && !b._scanOrigin.permanent))
    .map((b) => blockRect(b))
    .filter((r) => r && r.w > 0.5 && r.h > 0.5 && !(ax >= r.x + 0.5 && ax <= r.x + r.w - 0.5 && ay >= r.y + 0.5 && ay <= r.y + r.h - 0.5));
  let clamped = false;
  for (let pass = 0; pass < Math.max(1, obstacles.length + 1); pass++) {
    let changed = false;
    const rx0 = Math.min(ax, px), rx1 = Math.max(ax, px);
    const ry0 = Math.min(ay, py), ry1 = Math.max(ay, py);
    for (const obs of obstacles) {
      const ox0 = obs.x, ox1 = obs.x + obs.w, oy0 = obs.y, oy1 = obs.y + obs.h;
      if (rx1 <= ox0 + 0.1 || rx0 >= ox1 - 0.1 || ry1 <= oy0 + 0.1 || ry0 >= oy1 - 0.1) continue;
      const inYBand = ay >= oy0 && ay <= oy1;
      const inXBand = ax >= ox0 && ax <= ox1;
      const candPx = ax <= ox0 ? Math.min(px, ox0) : (ax >= ox1 ? Math.max(px, ox1) : px);
      const candPy = ay <= oy0 ? Math.min(py, oy0) : (ay >= oy1 ? Math.max(py, oy1) : py);
      if (inYBand && !inXBand) {
        if (candPx !== px) { px = candPx; clamped = true; changed = true; break; }
      } else if (inXBand && !inYBand) {
        if (candPy !== py) { py = candPy; clamped = true; changed = true; break; }
      } else {
        const areaX = Math.abs(candPx - ax) * Math.abs(py - ay);
        const areaY = Math.abs(px - ax) * Math.abs(candPy - ay);
        if (areaX >= areaY && candPx !== px) { px = candPx; clamped = true; changed = true; break; }
        if (candPy !== py) { py = candPy; clamped = true; changed = true; break; }
      }
    }
    if (!changed) break;
  }
  const x = Math.min(ax, px), y = Math.min(ay, py);
  return { x, y, w: Math.abs(px - ax), h: Math.abs(py - ay), clamped };
}

function visibleGlyphCount(session, page) {
  if (!session || page.srcIndex === null || page.srcIndex === undefined || typeof session.analysis !== 'function') return 0;
  try {
    const an = session.analysis(page.srcIndex);
    const gs = (an && an.interp && an.interp.glyphs) || [];
    let n = 0;
    for (const g of gs) if (g && g.Tr !== 3 && g.Tr !== 7 && g.uni && !/^\s*$/.test(g.uni)) n++;
    return n;
  } catch {
    return 0;
  }
}

export function isFullPageScanBlock(session, page, b) {
  if (!b || !page || isGhost(b) || page._storyConverted || b._storyVisual || b._storyText) return false;
  const r = blockRect(b);
  const pageArea = Math.max(1, (page.w || 595) * (page.h || 842));
  if (r.w * r.h < pageArea * 0.72) return false;
  if (b.inserted && b.inserted.type === 'image') return true;
  if (b.kind === 'image') return true;
  if (page.srcIndex !== null && page.srcIndex !== undefined && visibleGlyphCount(session, page) < 25) return true;
  return false;
}

export function isSafePatchEmbedded(page, b) {
  if (!page || !b || b._scanCutout || isGhost(b)) return false;
  if (page._pageMode !== 'safePatch') return false;
  return !!(b._safePatchEmbedded || ((page.srcIndex === null || page.srcIndex === undefined) && b.inserted && b.inserted.type === 'image'));
}

export function isSafePatchBackdropImage(session, page, b) {
  if (!b || !page || isGhost(b) || b._scanCutout) return false;
  if (isFullPageScanBlock(session, page, b)) return true;
  return isSafePatchEmbedded(page, b) && !!(b.inserted && b.inserted.type === 'image');
}

function hasPdfVisualContent(session, page) {
  if (!session || page.srcIndex === null || page.srcIndex === undefined || typeof session.analysis !== 'function') return true;
  try {
    const an = session.analysis(page.srcIndex);
    if (!an) return false;
    const hasItemsArr = !!(an.interp && Array.isArray(an.interp.items));
    const hasGfxArr = !!(an.atoms && Array.isArray(an.atoms.gfx));
    if (!hasItemsArr && !hasGfxArr) return true;
    return (hasItemsArr && an.interp.items.length > 0) || (hasGfxArr && an.atoms.gfx.length > 0);
  } catch {
    return true;
  }
}

export function isFlatScanPage(session, page) {
  if (!page) return false;
  if (page._pageMode === 'safePatch') return true;
  if (page._pageMode && page._pageMode !== 'safePatch') return false;
  const blocks = Array.isArray(page.blocks) ? page.blocks : [];
  if (page._storyConverted || blocks.some((b) => b && !isGhost(b) && !b._scanCutout
    && (b._storyText || b._storyVisual || b.kind === 'text' || b.kind === 'table' || b.kind === 'group' || b.kind === 'box'))) {
    return false;
  }
  const active = blocks.filter((b) => b && !isGhost(b) && !b._scanCutout);
  if (!active.length) {
    if (blocks.some(isGhost)) return true;
    if (page.srcIndex !== null && page.srcIndex !== undefined) {
      return hasPdfVisualContent(session, page) && visibleGlyphCount(session, page) < 25;
    }
    return false;
  }
  if (active.length === 1 && isFullPageScanBlock(session, page, active[0])) return true;
  if (page.srcIndex !== null && page.srcIndex !== undefined && visibleGlyphCount(session, page) < 25) {
    return active.every((b) => !b.inserted || b.inserted.type === 'image');
  }
  return false;
}

function buildHoleAwareBase(page, view, hiBase) {
  if (!hiBase || !hiBase.width || !hiBase.height || typeof document === 'undefined') return hiBase;
  const c = document.createElement('canvas');
  c.width = hiBase.width;
  c.height = hiBase.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(hiBase, 0, 0);
  const scale = hiBase.width / Math.max(1, page.w || 595);
  const natRgb = view && typeof view.natural === 'function' ? view.natural() : (page.natural || [255, 255, 255]);
  const nat = page.whiteBg ? 'rgb(255,255,255)' : rgbCss(natRgb);
  const holes = [...(page.deleted || []).map((d) => ({ ...d, mode: d.mode || 'natural' })), ...(page.erase || [])];
  for (const r of holes.filter((x) => !x.fill).concat(holes.filter((x) => x.fill))) {
    if (r.fill) {
      for (const q of coverBands(r)) {
        ctx.fillStyle = `rgb(${q.c.join(',')})`;
        const x0 = Math.floor(q.x * scale), y0 = Math.floor(q.y * scale);
        ctx.fillRect(x0, y0, Math.ceil((q.x + q.w) * scale) - x0, Math.ceil((q.y + q.h) * scale) - y0);
      }
      continue;
    }
    const x0 = Math.floor(r.x * scale), y0 = Math.floor(r.y * scale), rw = Math.ceil((r.x + r.w) * scale) - x0, rh = Math.ceil((r.y + r.h) * scale) - y0;
    if (r.mode === 'transparent') ctx.clearRect(x0, y0, rw, rh);
    else { ctx.fillStyle = r.mode === 'white' ? '#fff' : nat; ctx.fillRect(x0, y0, rw, rh); }
  }
  return c;
}

export function punchOriginRect(page, orig, session = null, view = null, opts = {}) {
  if (!page || !orig || orig.w < 0.5 || orig.h < 0.5) return false;
  void view;
  page.erase = page.erase || [];
  const holeId = opts.holeId || newId('sh');
  const fill = opts.fill ? structuredClone(opts.fill) : null;
  const mode = opts.mode || 'transparent';
  const poly = Array.isArray(orig.poly) && orig.poly.length >= 3 ? orig.poly.map((p) => ({ x: p.x, y: p.y })) : null;
  const entry = fill
    ? { x: orig.x, y: orig.y, w: orig.w, h: orig.h, mode: 'natural', clear: true, fill, _scanHoleId: holeId, ...(poly ? { poly } : {}) }
    : { x: orig.x, y: orig.y, w: orig.w, h: orig.h, mode, _scanHoleId: holeId, ...(poly ? { poly } : {}) };
  page.erase.push(entry);
  for (const b of page.blocks || []) {
    const isBackdropImg = b && !b._scanCutout && b.inserted && b.inserted.type === 'image'
      && (isGhost(b) || isSafePatchBackdropImage(session, page, b));
    if (!isBackdropImg) continue;
    const bs = b.s || 1;
    const ix0 = Math.max(orig.x, b.x), iy0 = Math.max(orig.y, b.y);
    const ix1 = Math.min(orig.x + orig.w, b.x + b.bw * bs), iy1 = Math.min(orig.y + orig.h, b.y + b.bh * bs);
    if (ix1 <= ix0 || iy1 <= iy0) continue;
    const bPoly = poly ? poly.map((p) => ({ x: (p.x - b.x) / bs, y: (p.y - b.y) / bs })) : null;
    b.erase = b.erase || [];
    b.erase.push(fill
      ? { x: (ix0 - b.x) / bs, y: (iy0 - b.y) / bs, w: (ix1 - ix0) / bs, h: (iy1 - iy0) / bs, mode: 'natural', clear: true, fill: structuredClone(fill), _scanHoleId: holeId, ...(bPoly ? { poly: bPoly } : {}) }
      : { x: (ix0 - b.x) / bs, y: (iy0 - b.y) / bs, w: (ix1 - ix0) / bs, h: (iy1 - iy0) / bs, mode, _scanHoleId: holeId, ...(bPoly ? { poly: bPoly } : {}) });
  }
  return true;
}

export function updateScanHoleFill(page, holeId, fill) {
  if (!page || !holeId) return false;
  let changed = false;
  const apply = (list) => {
    for (const e of list || []) {
      if (!e || e._scanHoleId !== holeId) continue;
      if (fill === 'transparent') {
        e.mode = 'transparent';
        delete e.fill;
        delete e.clear;
      } else if (!fill || fill === 'white') {
        e.mode = 'white';
        delete e.fill;
        delete e.clear;
      } else {
        e.mode = 'natural';
        e.clear = true;
        e.fill = structuredClone(fill);
      }
      changed = true;
    }
  };
  apply(page.erase);
  for (const b of page.blocks || []) apply(b && b.erase);
  return changed;
}

// Decide whether a marquee on a Paint/scan page intends to select existing
// blocks (substantial overlap) or extract a fresh region (ignore tiny edge grazes).
export function selectBlocksOrCutout(session, page, rect) {
  if (!page || !rect) return { mode: 'none', ids: [] };
  const flat = isFlatScanPage(session, page);
  const rArea = Math.max(1, rect.w * rect.h);
  const touched = [];
  let sumInter = 0;
  let strongHit = false;
  for (const b of page.blocks || []) {
    if (!b || b.watermark || b._safeWatermark || isGhost(b) || isSafePatchEmbedded(page, b) || isSafePatchBackdropImage(session, page, b)) continue;
    const br = blockRect(b);
    const ix0 = Math.max(rect.x, br.x), iy0 = Math.max(rect.y, br.y);
    const ix1 = Math.min(rect.x + rect.w, br.x + br.w), iy1 = Math.min(rect.y + rect.h, br.y + br.h);
    if (ix1 <= ix0 || iy1 <= iy0) continue;
    const iArea = (ix1 - ix0) * (iy1 - iy0);
    const bArea = Math.max(1, br.w * br.h);
    const bFrac = iArea / bArea;
    const rFrac = iArea / rArea;
    sumInter += iArea;
    if (bFrac >= 0.30 || rFrac >= 0.25) strongHit = true;
    touched.push({ id: b.id, bFrac, rFrac });
  }
  if (!flat) {
    return touched.length ? { mode: 'select', ids: touched.map((t) => t.id) } : { mode: 'none', ids: [] };
  }
  if (strongHit || (touched.length && sumInter / rArea >= 0.25)) {
    const picked = touched.filter((t) => t.bFrac >= 0.20 || t.rFrac >= 0.15).map((t) => t.id);
    return { mode: 'select', ids: picked.length ? picked : touched.map((t) => t.id) };
  }
  if (rect.w >= 8 && rect.h >= 8) return { mode: 'extract', ids: [] };
  return touched.length ? { mode: 'select', ids: touched.map((t) => t.id) } : { mode: 'none', ids: [] };
}

export function canExtractGhostRegion(view, session, page, rect) {
  void view;
  if (!page || !rect || rect.w < 10 || rect.h < 10) return false;
  return isFlatScanPage(session, page);
}

export function punchScanOriginIfNeeded(page, block, session = null, view = null) {
  if (!page || !block || !block._scanOrigin || !block._scanOrigin.unpunched) return false;
  const orig = block._scanOrigin;
  delete block._scanOrigin;
  return punchOriginRect(page, orig, session, view);
}

export function cleanupTransientScanSelections(page, keepIds = null) {
  if (!page || !Array.isArray(page.blocks)) return false;
  const keep = keepIds instanceof Set ? keepIds : new Set(keepIds || []);
  const before = page.blocks.length;
  page.blocks = page.blocks.filter((b) => !(b && b._scanOrigin && b._scanOrigin.unpunched && !b._scanOrigin.permanent && !keep.has(b.id)));
  return page.blocks.length !== before;
}

export function canUseVectorCutout(session, page, rect) {
  if (!session || !page || !rect || page.srcIndex === null || page.srcIndex === undefined) return false;
  if (page._storyConverted || (page.blocks || []).some(isGhost)) return false;
  if (typeof session.analysis !== 'function') return false;
  let an = null;
  try { an = session.analysis(page.srcIndex); } catch { return false; }
  if (!an || (an.interp && an.interp.failed)) return false;
  const hasVectorText = visibleGlyphCount(session, page) >= 15;
  const pathCount = ((an.atoms && an.atoms.gfx) || []).filter((g) => g && g.kind === 'path').length;
  if (!hasVectorText && pathCount < 15) return false;
  if ((page.erase || []).some((e) => overlapsRect(e, rect))) return false;
  if ((page.deleted || []).some((d) => overlapsRect(d, rect))) return false;
  for (const b of page.blocks || []) {
    if (!b || b.watermark || b._safeWatermark || isGhost(b) || isSafePatchEmbedded(page, b) || isSafePatchBackdropImage(session, page, b)) continue;
    if (overlapsRect(blockRect(b), rect)) return false;
  }
  return true;
}

function applyHolesToRegionCanvas(page, view, rect, canvas) {
  if (!canvas || !canvas.width || !canvas.height) return;
  const holes = [...(page.deleted || []).map((d) => ({ ...d, mode: d.mode || 'natural' })), ...(page.erase || [])]
    .filter((r) => overlapsRect(r, rect, 0.1));
  if (!holes.length) return;
  const ctx = canvas.getContext('2d');
  const scale = canvas.width / Math.max(1, rect.w);
  const natRgb = view && typeof view.natural === 'function' ? view.natural() : (page.natural || [255, 255, 255]);
  const nat = page.whiteBg ? 'rgb(255,255,255)' : rgbCss(natRgb);
  for (const r of holes.filter((x) => !x.fill).concat(holes.filter((x) => x.fill))) {
    const hasPoly = Array.isArray(r.poly) && r.poly.length >= 3;
    if (hasPoly) {
      ctx.save();
      ctx.beginPath();
      r.poly.forEach((p, idx) => { const px = (p.x - rect.x) * scale, py = (p.y - rect.y) * scale; if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
      ctx.closePath();
      ctx.clip();
    }
    if (r.fill) {
      for (const q of coverBands(r)) {
        ctx.fillStyle = `rgb(${q.c.join(',')})`;
        const x0 = Math.floor((q.x - rect.x) * scale), y0 = Math.floor((q.y - rect.y) * scale);
        ctx.fillRect(x0, y0, Math.ceil((q.x + q.w - rect.x) * scale) - x0, Math.ceil((q.y + q.h - rect.y) * scale) - y0);
      }
      if (hasPoly) ctx.restore();
      continue;
    }
    const x0 = Math.floor((r.x - rect.x) * scale), y0 = Math.floor((r.y - rect.y) * scale);
    const rw = Math.ceil((r.x + r.w - rect.x) * scale) - x0, rh = Math.ceil((r.y + r.h - rect.y) * scale) - y0;
    if (r.mode === 'transparent') {
      ctx.clearRect(x0, y0, rw, rh);
    } else {
      ctx.fillStyle = r.mode === 'white' ? '#fff' : nat;
      ctx.fillRect(x0, y0, rw, rh);
    }
    if (hasPoly) ctx.restore();
  }
}

export async function extractScanRegion(app, page, rawRect, { eraseUnder = true, keepCutout = false, mode = null, renderDataUrl = null, anchor = null, poly = null } = {}) {
  if (!app || !page || !rawRect) return null;
  const pw = page.w || 595, ph = page.h || 842;
  const cleanPoly = Array.isArray(poly) && poly.length >= 3
    ? poly.map((p) => ({ x: Math.max(0, Math.min(pw, p.x)), y: Math.max(0, Math.min(ph, p.y)) }))
    : null;
  let baseRect = rawRect;
  if (!cleanPoly && anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
    const farX = Math.abs(rawRect.x - anchor.x) >= Math.abs(rawRect.x + rawRect.w - anchor.x) ? rawRect.x : (rawRect.x + rawRect.w);
    const farY = Math.abs(rawRect.y - anchor.y) >= Math.abs(rawRect.y + rawRect.h - anchor.y) ? rawRect.y : (rawRect.y + rawRect.h);
    baseRect = clampRectAgainstCutouts(page, anchor, { x: farX, y: farY });
  }
  const x0 = Math.max(0, Math.min(pw, baseRect.x));
  const y0 = Math.max(0, Math.min(ph, baseRect.y));
  const x1 = Math.max(0, Math.min(pw, baseRect.x + baseRect.w));
  const y1 = Math.max(0, Math.min(ph, baseRect.y + baseRect.h));
  const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  if (rect.w < 4 || rect.h < 4) return null;

  const view = app.workspace && app.workspace.view ? app.workspace.view(page.id) : null;
  const newIdOut = newId('b');
  const finishCutout = (blockObj) => {
    if (eraseUnder) {
      app.controller.commit(page, 'split', (p) => {
        cleanupTransientScanSelections(p);
        eraseArea(p, rect, mode || (p.whiteBg ? 'white' : 'natural'), null, app.session);
        p.blocks.push(blockObj);
        return true;
      });
    } else if (keepCutout) {
      app.controller.commit(page, 'split', (p) => {
        cleanupTransientScanSelections(p);
        p.blocks.push(blockObj);
        return true;
      });
    } else {
      cleanupTransientScanSelections(page);
      page.blocks.push(blockObj);
      if (view && view.orig && view.orig.width > 0) {
        view.syncBlocks(view.orig, view.scale, view.token);
      } else if (view && view.visible) {
        view.render(true);
      }
    }
    if (app.select) app.select(page, [newIdOut]);
    if (app.showFloating) app.showFloating();
    return newIdOut;
  };

  if (!cleanPoly && typeof renderDataUrl !== 'function' && canUseVectorCutout(app.session, page, rect)) {
    return finishCutout({
      id: newIdOut,
      kind: 'box',
      x: rect.x,
      y: rect.y,
      s: 1,
      bw: rect.w,
      bh: rect.h,
      free: true,
      _scanCutout: true,
      _vectorCutout: true,
      ...(!eraseUnder ? { _scanOrigin: { x: rect.x, y: rect.y, w: rect.w, h: rect.h, ...(cleanPoly ? { poly: cleanPoly } : {}), unpunched: true, ...(keepCutout ? { permanent: true } : {}) } } : {}),
      parts: [{
        id: newId('p'),
        src: { ...rect },
        clip: { ...rect },
        dx: 0,
        dy: 0,
        dw: rect.w,
        dh: rect.h,
        kind: 'box',
        editable: true,
        cut: true,
        opaqueCut: true,
      }],
    });
  }

  const px = computeCutoutScale(pw, ph);
  let dataUrl = typeof renderDataUrl === 'function' ? await renderDataUrl(app, page, rect, px) : null;
  if (!dataUrl && typeof document !== 'undefined') {
    let canvas = null;
    const hasGhostBackdrop = !!(page._storyConverted || (page.blocks || []).some(isGhost));
    const hasOverlayInRect = (page.blocks || []).some((b) => b && !b._scanCutout && !isGhost(b) && !isSafePatchBackdropImage(app.session, page, b) && overlapsRect(blockRect(b), rect));
    if (!hasGhostBackdrop && !hasOverlayInRect && page.srcIndex !== null && page.srcIndex !== undefined && app.session && app.session.pdfjs && typeof app.session.pdfjs.getPage === 'function') {
      try {
        const pg = await app.session.pdfjs.getPage(page.srcIndex + 1);
        canvas = document.createElement('canvas');
        try {
          await renderPageRegion(pg, rect, px, canvas, false);
        } finally {
          try { pg.cleanup(); } catch { /* ignore */ }
        }
        applyHolesToRegionCanvas(page, view, rect, canvas);
      } catch {
        if (canvas) { canvas.width = 0; canvas.height = 0; }
        canvas = null;
      }
    }
    if (!canvas && !hasGhostBackdrop && page.srcIndex !== null && page.srcIndex !== undefined && app.rasters && app.rasters.get) {
      try {
        const hiBase = await app.rasters.get(page, px, false);
        const holeBase = buildHoleAwareBase(page, view, hiBase);
        if (view) {
          canvas = composeRegion(view, rect, px, holeBase, { excludeCutouts: true });
        } else if (holeBase && holeBase.width > 0) {
          canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(rect.w * px));
          canvas.height = Math.max(1, Math.round(rect.h * px));
          const sc = holeBase.width / Math.max(1, pw);
          canvas.getContext('2d').drawImage(holeBase, rect.x * sc, rect.y * sc, rect.w * sc, rect.h * sc, 0, 0, canvas.width, canvas.height);
        }
        if (holeBase && holeBase !== hiBase) { holeBase.width = 0; holeBase.height = 0; }
      } catch { canvas = null; }
    }
    if (!canvas && view) canvas = composeRegion(view, rect, px, view.base, { excludeCutouts: true });
    if (canvas) {
      if (cleanPoly) {
        const cctx = canvas.getContext('2d');
        const sx = canvas.width / Math.max(1e-6, rect.w), sy = canvas.height / Math.max(1e-6, rect.h);
        cctx.save();
        cctx.globalCompositeOperation = 'destination-in';
        cctx.beginPath();
        cleanPoly.forEach((p, idx) => { const x = (p.x - rect.x) * sx, y = (p.y - rect.y) * sy; if (idx === 0) cctx.moveTo(x, y); else cctx.lineTo(x, y); });
        cctx.closePath();
        cctx.fillStyle = '#000';
        cctx.fill();
        cctx.restore();
      }
      dataUrl = canvas.toDataURL('image/png');
      canvas.width = 0; canvas.height = 0;
    }
  }
  if (!dataUrl) return null;

  return finishCutout({
    id: newIdOut,
    kind: 'inserted',
    x: rect.x,
    y: rect.y,
    s: 1,
    bw: rect.w,
    bh: rect.h,
    parts: [],
    free: true,
    _scanCutout: true,
    ...(!eraseUnder ? { _scanOrigin: { x: rect.x, y: rect.y, w: rect.w, h: rect.h, ...(cleanPoly ? { poly: cleanPoly } : {}), unpunched: true } } : {}),
    inserted: { type: 'image', imgId: putImage(dataUrl) },
  });
}

function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    const intersect = ((yi > pt.y) !== (yj > pt.y)) && (pt.x < ((xj - xi) * (pt.y - yi)) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findScanHoleAt(page, pt) {
  if (!page || !pt || !Array.isArray(page.erase)) return null;
  for (let i = page.erase.length - 1; i >= 0; i--) {
    const e = page.erase[i];
    if (!e || !e._scanHoleId) continue;
    if (pt.x < e.x || pt.x > e.x + e.w || pt.y < e.y || pt.y > e.y + e.h) continue;
    if (Array.isArray(e.poly) && e.poly.length >= 3 && !pointInPoly(pt, e.poly)) continue;
    return e;
  }
  return null;
}

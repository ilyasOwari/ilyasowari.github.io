// Renders changed block parts (and white-background pages) exactly like the
// exporter would, by building a tiny one-page PDF with the same code and
// rendering it with pdf.js.
import { PDFDocument, PDFObjectCopier, PDFName, PDFArray, PDFNumber, PDFDict } from '../../../vendor/pdf-lib.esm.min.js';
import fontkit from '../../../vendor/fontkit.esm.js';
import { buildSourceForms, assemblePart, placementMatrix } from '../export/partBuilder.js';
import { vecRuleIdx } from '../export/vecRules.js';
import { naturalFillOps } from '../export/pageComposer.js';
import { FontEmbedder } from '../export/fontEmbedder.js';
import { filterStream, cloneResources, addXObjects } from '../pdf/filter.js';
import { clippedAway } from '../segmentation/atoms.js';
import { detectSafeWatermarkGlyphs } from '../segmentation/safeWatermarks.js';
import { transformBox, boxContains } from '../../core/geometry.js';
import { fmtNum as f } from '../pdf/lexer.js';
import { openPdfjs, renderPage } from './pdfjs.js';

const srcFormCache = new WeakMap(); // an -> Map(key -> forms), bounded per page
const MAX_FORM_CACHE_PER_PAGE = 24;
const MAX_CONCURRENT_RENDERS = 2;
const NORMAL_OBJECTS_PER_TICK = 600;
let maxConcurrentRenders = MAX_CONCURRENT_RENDERS;
let fastSaveMode = false;
let activeRenders = 0;
const renderWaiters = [];
let maxBgRenders = 1;
let activeBgRenders = 0;
const bgRenderWaiters = [];

export function setFastSaveMode(on) {
  fastSaveMode = !!on;
}

export function getPreviewObjectsPerTick() {
  return fastSaveMode ? Infinity : NORMAL_OBJECTS_PER_TICK;
}

export function setMaxConcurrentRenders(n) {
  maxConcurrentRenders = Math.max(1, Math.min(5, Math.floor(Number(n) || 2)));
  while (activeRenders < maxConcurrentRenders && renderWaiters.length) {
    const next = renderWaiters.shift();
    if (next) next();
  }
}

export function getMaxConcurrentRenders() {
  return maxConcurrentRenders;
}

export function setMaxBackgroundRenders(n) {
  maxBgRenders = Math.max(1, Math.min(5, Math.floor(Number(n) || 1)));
  while (activeBgRenders < maxBgRenders && bgRenderWaiters.length) {
    const next = bgRenderWaiters.shift();
    if (next) next();
  }
}

export function getMaxBackgroundRenders() {
  return maxBgRenders;
}

async function acquireRenderSlot(priority = false, background = false) {
  if (background) {
    if (activeBgRenders < maxBgRenders) { activeBgRenders++; return; }
    await new Promise((resolve) => bgRenderWaiters.push(resolve));
    activeBgRenders++;
    return;
  }
  if (activeRenders < maxConcurrentRenders) {
    activeRenders++;
    return;
  }
  await new Promise((resolve) => (priority ? renderWaiters.unshift(resolve) : renderWaiters.push(resolve)));
  activeRenders++;
}

function releaseRenderSlot(background = false) {
  if (background) {
    activeBgRenders = Math.max(0, activeBgRenders - 1);
    if (activeBgRenders < maxBgRenders) {
      const next = bgRenderWaiters.shift();
      if (next) next();
    }
    return;
  }
  activeRenders = Math.max(0, activeRenders - 1);
  if (activeRenders < maxConcurrentRenders) {
    const next = renderWaiters.shift();
    if (next) next();
  }
}

export function clearSourceForms(an) { srcFormCache.delete(an); }
function sourceForms(session, an, part, whiteBg, hideWatermark = false) {
  let m = srcFormCache.get(an);
  if (!m) { m = new Map(); srcFormCache.set(an, m); }
  const key = JSON.stringify([part.src, part.clip || 0, !!part.cut, !!part.opaqueCut, whiteBg, !!hideWatermark, part.edit ? [part.edit.removeGlyphs, part.edit.dropGfx || 0, part.edit.dropBoxes || 0] : 0, part.erase || 0, part.removedG || 0, part.excludeGfx || 0, part.bgMode || 0, (part.obj || part.diagram) ? [part.keep || 0, part.keepG || 0, vecRuleIdx(an, part)] : 0]);
  if (!m.has(key)) {
    while (m.size >= MAX_FORM_CACHE_PER_PAGE) {
      const oldest = m.keys().next().value;
      m.delete(oldest);
    }
    const safeWm = hideWatermark ? detectSafeWatermarkGlyphs(an, session && session._safeWmSigs) : null;
    m.set(key, buildSourceForms(session.workDoc, an, part, { whiteBg, hideWatermark, safeWm }));
  }
  return m.get(key);
}

async function newDoc() { const d = await PDFDocument.create({ updateMetadata: false }); d.registerFontkit(fontkit); return d; }
function setBox(page, box, rotate) {
  const arr = (b) => { const a = PDFArray.withContext(page.doc.context); [b.x0, b.y0, b.x1, b.y1].forEach((v) => a.push(PDFNumber.of(v))); return a; };
  page.node.set(PDFName.of('MediaBox'), arr(box));
  page.node.delete(PDFName.of('CropBox'));
  if (rotate) page.node.set(PDFName.of('Rotate'), PDFNumber.of(rotate));
}
export function copyPageGroup(copier, srcNode, dstNode) {
  if (!copier || !srcNode || !dstNode || typeof srcNode.get !== 'function') return false;
  const grp = srcNode.get(PDFName.of('Group'));
  if (!grp) return false;
  dstNode.set(PDFName.of('Group'), copier.copy(grp));
  return true;
}
async function renderDoc(doc, scale, canvas, transparent = false, capture = false, priority = true, fast = false, { background = false, readFrequently = false } = {}) {
  await acquireRenderSlot(priority, background);
  try {
    let bytes = await doc.save({ useObjectStreams: false, objectsPerTick: fast ? Infinity : getPreviewObjectsPerTick() });
    const pdf = await openPdfjs(bytes, undefined, capture ? (background ? { backgroundLane: true } : null) : { plainCanvas: true, ...(background ? { backgroundLane: true } : {}) });
    bytes = null;
    try {
      const pg = await pdf.getPage(1);
      try {
        await renderPage(pg, scale, canvas, transparent, capture, readFrequently);
      } finally {
        try { pg.cleanup(); } catch { /* ignore */ }
      }
    } finally {
      await pdf.destroy().catch(() => {});
    }
    return canvas;
  } finally {
    releaseRenderSlot(background);
  }
}

// Render one part as it will appear (unscaled part size), to `canvas` at `scale` px/pt
export async function renderPartPreview(session, an, pageModel, part, scale, canvas, opts = {}) {
  const doc = await newDoc();
  const copier = PDFObjectCopier.for(session.workDoc.context, doc.context);
  const env = {
    doc, an, copy: (x) => copier.copy(x), fonts: new FontEmbedder(doc),
    fontById: (id) => session.fontById(id),
    naturalFill: naturalFillOps(an, pageModel, true), whiteBg: !!pageModel.whiteBg,
  };
  const sf = sourceForms(session, an, part, !!pageModel.whiteBg, !!pageModel.hideWatermark);
  const form = await assemblePart(env, part, sf);
  const fakeBlock = { x: 0, y: 0, s: 1 };
  const p0 = { ...part, dx: 0, dy: 0, sc: 1 };
  const m = placementMatrix(an, p0, fakeBlock);
  const page = doc.addPage([10, 10]);
  const ui = { x0: 0, y0: 0, x1: part.dw, y1: part.dh };
  setBox(page, transformBox(an.Minv, ui), an.geo.rot);
  copyPageGroup(copier, an.page.node, page.node);
  const xd = doc.context.obj({}); xd.set(PDFName.of('P'), form);
  const res = doc.context.obj({}); res.set(PDFName.of('XObject'), xd);
  if (env.naturalFill.gs) { const gd = doc.context.obj({}); gd.set(PDFName.of(env.naturalFill.gs.name), copier.copy(env.naturalFill.gs.obj)); res.set(PDFName.of('ExtGState'), gd); }
  page.node.set(PDFName.of('Resources'), res);
  // natural colour under the part (as it would sit on the page)
  const bg = transformBox(an.Minv, ui);
  const fill = pageModel.whiteBg ? '1 g' : env.naturalFill(part.clip || part.src);
  // object parts are transparent: they are layered over each other
  const transparent = !!part.obj || opts.transparent;
  const content = (transparent ? '' : `q ${fill} ${f(bg.x0)} ${f(bg.y0)} ${f(bg.x1 - bg.x0)} ${f(bg.y1 - bg.y0)} re f Q\n`) + `q ${m.map(f).join(' ')} cm /P Do Q`;
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(content)));
  return renderDoc(doc, scale, canvas, transparent, !!opts.liveText, true, opts.fast !== false);
}

// Page with its background items removed (for "Tüm zemini beyaz yap")
export async function renderWhitePage(session, an, scale, canvas) {
  const doc = await newDoc();
  const src = session.workDoc;
  const copier = PDFObjectCopier.for(src.context, doc.context);
  const filtered = filterStream(src, an.rec, { removeGlyph: () => false, dropItem: (it) => an.bgItemSet.has(it) });
  const res = cloneResources(src.context, an.page.node.Resources());
  addXObjects(src.context, res, filtered.extraXObjects);
  const page = doc.addPage([10, 10]);
  setBox(page, an.geo.box, an.geo.rot);
  copyPageGroup(copier, an.page.node, page.node);
  page.node.set(PDFName.of('Resources'), copier.copy(res));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(filtered.bytes)));
  return renderDoc(doc, scale, canvas);
}

function segPartBoxes(an) {
  const boxes = [];
  for (const b of (an && an.seg && an.seg.blocks) || []) {
    if (b && b.watermark) continue;
    for (const p of b.parts || []) {
      if (p.src) boxes.push({ x0: p.src.x, y0: p.src.y, x1: p.src.x + p.src.w, y1: p.src.y + p.src.h });
    }
  }
  for (const w of (an && an.widgets) || []) if (w && w.b) boxes.push({ ...w.b });
  const union = boxes.map((b) => ({ ...b }));
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < union.length && !again; i++) {
      for (let j = i + 1; j < union.length; j++) {
        const a = union[i], b = union[j];
        if (a.x0 <= b.x1 + 1 && b.x0 <= a.x1 + 1 && a.y0 <= b.y1 + 1 && b.y0 <= a.y1 + 1) {
          union[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
          union.splice(j, 1);
          again = true;
          break;
        }
      }
    }
  }
  return { boxes, union };
}

export function pageHasBackgroundUnderBlocks(an, pageModel) {
  if (!an || (an.interp && an.interp.failed)) return false;
  if (pageModel && (pageModel.whiteBg || pageModel.hideWatermark)) return true;
  if (an.atoms && an.atoms.bgItems && an.atoms.bgItems.length > 0) return true;
  const { boxes, union } = segPartBoxes(an);
  for (const g of (an.atoms && an.atoms.gfx) || []) {
    if (!g || !g.b || (!g.fill && g.kind !== 'image' && g.kind !== 'shading')) continue;
    if (!boxes.some((h) => boxContains(h, g.b, 0.6)) && !union.some((uh) => boxContains(uh, g.b, 0.6))) return true;
  }
  return false;
}

// fix201: live page raster source with glyphs that are invisible in the original
// (wholly clipped away, e.g. repeated Form XObject text outside its clip window, or
// wholly outside the page) removed for real, so pdf.js never draws them. Returns null
// when nothing is hidden (the original page is rendered as before).
export async function buildVisiblePageDoc(session, an) {
  const gl = (an && an.interp && an.interp.glyphs) || [];
  if (!an || !an.rec || !gl.some((g) => clippedAway(g))) return null;
  const doc = await newDoc();
  const src = session.workDoc;
  const copier = PDFObjectCopier.for(src.context, doc.context);
  const filtered = filterStream(src, an.rec, { removeGlyph: (g) => clippedAway(g), dropItem: () => false });
  const res = cloneResources(src.context, an.page.node.Resources());
  addXObjects(src.context, res, filtered.extraXObjects);
  const page = doc.addPage([10, 10]);
  setBox(page, an.geo.box, an.geo.rot);
  copyPageGroup(copier, an.page.node, page.node);
  page.node.set(PDFName.of('Resources'), copier.copy(res));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(filtered.bytes)));
  const annots = an.page.node.get(PDFName.of('Annots'));
  if (annots) page.node.set(PDFName.of('Annots'), copier.copy(annots));
  return doc;
}
// renders the visible-only copy (null when the page has no hidden glyphs)
export async function renderVisiblePage(session, an, scale, canvas) {
  const doc = await buildVisiblePageDoc(session, an);
  if (!doc) return null;
  return renderDoc(doc, scale, canvas, false, true);
}

// Clean base page raster: original page with all segmented foreground blocks
// removed for real, keeping page backgrounds, cards, panels and gradients intact.
export async function renderCleanPage(session, an, scale, canvas, { whiteBg = false, hideWatermark = false } = {}) {
  const doc = await newDoc();
  const src = session.workDoc;
  const copier = PDFObjectCopier.for(src.context, doc.context);
  const { boxes, union } = segPartBoxes(an);
  const safeWm = hideWatermark ? detectSafeWatermarkGlyphs(an, session && session._safeWmSigs) : null;
  const filtered = filterStream(src, an.rec, {
    removeGlyph: (g) => clippedAway(g) || (safeWm && safeWm.has(g.idx)) || boxes.some((h) => g.ucx >= h.x0 && g.ucx <= h.x1 && g.ucy >= h.y0 && g.ucy <= h.y1),
    dropItem: (it) => {
      if (it && it.kind === 'form') return false;
      const b = an.uiBox(it);
      if (!b) return false;
      if (whiteBg && an.bgItemSet.has(it)) return true;
      if (an.bgItemSet.has(it)) return false;
      if (boxes.some((h) => boxContains(h, b, 0.6)) || union.some((uh) => boxContains(uh, b, 0.6))) return true;
      // Clean drop-shadow / outer stroke halos (<= 5.5pt offset) belonging to a single segmented block
      // so moving/deleting a card on a white page never leaves an unremovable shadow smudge behind.
      if (it.kind === 'path') {
        const bArea = Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0));
        return boxes.some((h) => {
          if (!boxContains(h, b, 5.5)) return false;
          const hArea = Math.max(1, (h.x1 - h.x0) * (h.y1 - h.y0));
          if (bArea > hArea * 1.25) return false;
          const ix = Math.max(0, Math.min(h.x1, b.x1) - Math.max(h.x0, b.x0));
          const iy = Math.max(0, Math.min(h.y1, b.y1) - Math.max(h.y0, b.y0));
          return ix * iy >= bArea * 0.72;
        });
      }
      return false;
    },
  });
  const res = cloneResources(src.context, an.page.node.Resources());
  addXObjects(src.context, res, filtered.extraXObjects);
  const page = doc.addPage([10, 10]);
  setBox(page, an.geo.box, an.geo.rot);
  copyPageGroup(copier, an.page.node, page.node);
  page.node.set(PDFName.of('Resources'), copier.copy(res));
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(filtered.bytes)));
  return renderDoc(doc, scale, canvas);
}

// Flat compressed Ghost JPEG backdrop for layered story/design PDFs:
// removes all extracted glyphs & standalone tables/callouts so remaining
// illustrations render cleanly with zero letter remnants.
export async function renderStoryLayerCanvas(session, an, { dropItemSet = null, keepItemSet = null, removeGlyphSet = null, keepGlyphSet = null, scale = 2.0, transparent = false } = {}) {
  const doc = await newDoc();
  const src = session.workDoc;
  const copier = PDFObjectCopier.for(src.context, doc.context);
  const filtered = filterStream(src, an.rec, {
    removeGlyph: (g) => {
      if (keepGlyphSet && g && keepGlyphSet.has(g.idx)) return false;
      return removeGlyphSet ? removeGlyphSet.has(g.idx) : true;
    },
    dropItem: (it) => {
      if (it && it.kind === 'form') return false;
      return keepItemSet ? !keepItemSet.has(it) : !!(dropItemSet && dropItemSet.has(it));
    },
  });
  const res = cloneResources(src.context, an.page.node.Resources());
  addXObjects(src.context, res, filtered.extraXObjects);
  const pg = doc.addPage([10, 10]);
  setBox(pg, an.geo.box, an.geo.rot);
  copyPageGroup(copier, an.page.node, pg.node);
  pg.node.set(PDFName.of('Resources'), copier.copy(res));
  pg.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(filtered.bytes)));
  const canvas = document.createElement('canvas');
  await renderDoc(doc, scale, canvas, transparent, false, false, false, { background: true, readFrequently: true });
  return canvas;
}

export async function renderStoryBackdrop(session, an, { dropItemSet = null, keepItemSet = null, removeGlyphSet = null, keepGlyphSet = null, scale = 2.0, quality = 0.85 } = {}) {
  const canvas = await renderStoryLayerCanvas(session, an, { dropItemSet, keepItemSet, removeGlyphSet, keepGlyphSet, scale, transparent: false });
  const url = canvas.toDataURL('image/jpeg', quality);
  canvas.width = 0; canvas.height = 0;
  return url;
}

// Shared-resource batch renderer for Story Mode: copies page /Resources ONCE across
// all passes (png1, base, baseInk, frames, framesInk) and opens pdf.js once per batch.
export function createStoryPageRenderer(session, an) {
  let doc = null;
  let copier = null;
  let sharedResDict = null;

  const ensureReady = async () => {
    if (doc) return;
    const src = session.workDoc;
    doc = await newDoc();
    copier = PDFObjectCopier.for(src.context, doc.context);
    const cloned = cloneResources(src.context, an.page.node.Resources());
    sharedResDict = copier.copy(cloned);
  };

  return {
    async renderBatch(specs) {
      if (!Array.isArray(specs) || !specs.length) return [];
      await ensureReady();
      const src = session.workDoc;
      while (doc.getPageCount() > 0) doc.removePage(0);

      for (const spec of specs) {
        const { dropItemSet = null, keepItemSet = null, removeGlyphSet = null, keepGlyphSet = null } = spec || {};
        const filtered = filterStream(src, an.rec, {
          removeGlyph: (g) => {
            if (keepGlyphSet && g && keepGlyphSet.has(g.idx)) return false;
            return removeGlyphSet ? removeGlyphSet.has(g.idx) : true;
          },
          dropItem: (it) => {
            if (it && it.kind === 'form') return false;
            return keepItemSet ? !keepItemSet.has(it) : !!(dropItemSet && dropItemSet.has(it));
          },
        });
        const pageRes = sharedResDict.clone(doc.context);
        if (filtered.extraXObjects && filtered.extraXObjects.size > 0) {
          const baseXo = pageRes.get(PDFName.of('XObject'));
          const xo = baseXo instanceof PDFDict ? baseXo.clone(doc.context) : doc.context.obj({});
          for (const [nm, ref] of filtered.extraXObjects.entries()) {
            xo.set(PDFName.of(nm), copier.copy(ref));
          }
          pageRes.set(PDFName.of('XObject'), xo);
        }
        const pg = doc.addPage([10, 10]);
        setBox(pg, an.geo.box, an.geo.rot);
        copyPageGroup(copier, an.page.node, pg.node);
        pg.node.set(PDFName.of('Resources'), pageRes);
        pg.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(filtered.bytes)));
      }

      let bytes = await doc.save({ useObjectStreams: false, objectsPerTick: getPreviewObjectsPerTick() });

      await acquireRenderSlot(false, true);
      const canvases = [];
      try {
        const pdf = await openPdfjs(bytes, undefined, { plainCanvas: true, backgroundLane: true });
        bytes = null;
        try {
          for (let k = 0; k < specs.length; k++) {
            const pg = await pdf.getPage(k + 1);
            const canvas = document.createElement('canvas');
            try {
              await renderPage(pg, (specs[k] && specs[k].scale) ?? 2.0, canvas, !!(specs[k] && specs[k].transparent), false, true);
            } finally {
              try { pg.cleanup(); } catch { /* ignore */ }
            }
            canvases.push(canvas);
          }
        } finally {
          await pdf.destroy().catch(() => {});
        }
      } catch (err) {
        for (const c of canvases) { c.width = 0; c.height = 0; }
        throw err;
      } finally {
        releaseRenderSlot(true);
      }
      return canvases;
    },
    dispose() {
      doc = null;
      copier = null;
      sharedResDict = null;
    },
  };
}

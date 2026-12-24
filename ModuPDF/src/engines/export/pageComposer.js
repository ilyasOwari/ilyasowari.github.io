// Composes one output page: the original content (with removed areas filtered
// out for real), natural-colour fills for vacated areas, then every changed
// block part as a form XObject at its new place. Unchanged blocks are left
// exactly as they are in the original content stream.
import { filterStream, cloneResources, addXObjects } from '../pdf/filter.js';
import { buildSourceForms, assemblePart, placementMatrix } from './partBuilder.js';
import { fillColorOps, rgbOps } from './colorOps.js';
import { fmtNum as f } from '../pdf/lexer.js';
import { mul, transformBox, boxContains, rectsOverlap } from '../../core/geometry.js';
import { PDFName, PDFDict, resolve } from '../pdf/pdfobj.js';
import { PDFArray, PDFString } from '../../../vendor/pdf-lib.esm.min.js';
import { isPartChanged, isPartIdentity, isForeign, partDestRect } from '../../model/blockState.js';
import { blockRect, effectiveBlockZTier, sortBlocksByLayer } from '../../model/blockOps.js';
import { drawInsertedBlock, blockBoxOps, drawImagePart } from './inserted.js';
import { uiRotMat } from './uiSpace.js';
import { coverFillOps, polyPathOps } from './coverOps.js';
import { detectSafeWatermarkGlyphs } from '../segmentation/safeWatermarks.js';

const inR = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const boxOfRect = (r) => ({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h });

// Unchanged parts holding glyphs that a changed (vacated) part explicitly does
// not draw (its removedG, or an object part's keepG): without a redraw the
// vacated rect would wipe them from the base stream (enclosing box + inner text).
export function deferredOwners(an, changedParts, baseParts) {
  const gl = (an && an.interp && an.interp.glyphs) || [];
  if (!gl.length || !baseParts.length) return [];
  const out = [];
  for (const { b, p } of changedParts) {
    if (!p.src || isForeign(b) || p.addedText || p.addedTable) continue;
    const rm = Array.isArray(p.removedG) && p.removedG.length ? new Set(p.removedG) : null;
    const keep = (p.obj || p.diagram) && Array.isArray(p.keepG) ? new Set(p.keepG) : null;
    if (!rm && !keep) continue;
    for (const g of gl) {
      if (!g || g.ucx == null || !inR(p.src, g.ucx, g.ucy)) continue;
      if (!((rm && rm.has(g.idx)) || (keep && !keep.has(g.idx)))) continue;
      for (const o of baseParts) {
        if (out.includes(o) || o.p === p || !inR(o.p.src, g.ucx, g.ucy)) continue;
        if (Array.isArray(o.p.removedG) && o.p.removedG.includes(g.idx)) continue;
        out.push(o);
      }
    }
  }
  return out;
}

function mergeTouchingBoxes(boxes, tol = 1.0) {
  const out = boxes.map((b) => ({ ...b }));
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < out.length && !again; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j];
        if (a.x0 <= b.x1 + tol && b.x0 <= a.x1 + tol && a.y0 <= b.y1 + tol && b.y0 <= a.y1 + tol) {
          out[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
          out.splice(j, 1);
          again = true;
          break;
        }
      }
    }
  }
  return out;
}

export function naturalFillOps(an, pageModel, noGs = false) {
  let gsObj = null;
  if (an.bgFill && an.bgFill.fill && an.bgFill.gs) gsObj = gsOf(an, an.bgFill.gs);
  const fn = () => {
    if (pageModel.whiteBg) return '1 g';
    if (an.bgFill && an.bgFill.fill && an.bgFill.rgb) {
      const ops = fillColorOps(an.bgFill.fill, an.bgFill.rgb, () => false);
      const gs = gsObj ? `/${an.bgFill.gs} gs ` : '';
      return gs + ops;
    }
    return rgbOps(pageModel.natural || [255, 255, 255]);
  };
  // forms that use this fill must carry the ExtGState in their resources
  fn.gs = gsObj && !pageModel.whiteBg ? { name: an.bgFill.gs, obj: gsObj } : null;
  void noGs;
  return fn;
}
function gsOf(an, name) {
  const res = an.page.node.Resources();
  const gd = res ? an.page.doc.context.lookup(res.get(PDFName.of('ExtGState'))) : null;
  return gd instanceof PDFDict ? gd.get(PDFName.of(name)) || null : null;
}
function hasGs(an, name) {
  const res = an.page.node.Resources();
  const gd = res ? an.page.doc.context.lookup(res.get(PDFName.of('ExtGState'))) : null;
  return gd instanceof PDFDict && !!gd.get(PDFName.of(name));
}

// env: { doc, copy, fonts, fontById }
export async function composePage(env, an, pageModel) {
  const doc = env.doc;
  const ctx = doc.context;
  const page = an.page;
  const holes = [];
  const changedParts = [];
  const ocrRects = [];
  const rmOrig = new Set();
  const baseParts = [];
  const orderedBlocks = sortBlocksByLayer(pageModel.blocks || []);
  const rankOf = new Map(orderedBlocks.map((b, i) => [b, i]));
  for (const b of orderedBlocks) {
    if (b._scanOrigin && b._scanOrigin.unpunched) continue;
    const bs = b.s || 1;
    if (b._ocrBlock) ocrRects.push({ x: b.x, y: b.y, w: b.bw * bs, h: b.bh * bs });
    if (!isForeign(b) && b._removedG) for (const gi of b._removedG) rmOrig.add(gi);
    for (const p of b.parts) {
      if (p.ocrPatch || p.ocr) ocrRects.push({ x: b.x + (p.dx || 0) * bs, y: b.y + (p.dy || 0) * bs, w: p.dw * bs * (p.sc || 1), h: p.dh * bs * (p.sc || 1) });
      if (!isForeign(b) && p.removedG) for (const gi of p.removedG) rmOrig.add(gi);
      // a picture that must keep its place among the parts (Metin tara's
      // cleaned background lies under the new text, not over it)
      if (p.kind === 'insimg' && p.inline && p.img) {
        if (p.origSrc) holes.push({ ...p.origSrc, mode: 'natural', vacated: true });
        changedParts.push({ b, p, img: true }); continue;
      }
      if (!p.src) continue;
      const isWmBlock = !!(b.watermark || b._safeWatermark);
      const isWmPart = isWmBlock || !!p.watermark;
      if (isWmPart) {
        if (pageModel.hideWatermark) continue;
        // Full-page diagonal watermarks carry b.free=true and p.src=[0,0,pageW,pageH];
        // never push p.src into holes or treat unmoved watermarks as changed.
        const wmChanged = isForeign(b) || !isPartIdentity(b, p) || Math.abs(b.rot || 0) > 0.01 || !!p.edit || !!(p.erase && p.erase.length);
        if (wmChanged) {
          if (!isForeign(b) && an.wmGlyphSet && an.wmGlyphSet.size) {
            for (const g of (an.interp && an.interp.glyphs) || []) {
              if (g && an.wmGlyphSet.has(g.idx) && g.ucx != null && inR(p.src, g.ucx, g.ucy)) rmOrig.add(g.idx);
            }
          }
          changedParts.push({ b, p });
        }
        continue;
      }
      if (isForeign(b)) { changedParts.push({ b, p }); continue; }
      if (isPartChanged(b, p) || (p.edit && p.edit.tableSpec)) { if (!p.addedText && !p.addedTable) holes.push({ ...p.src, mode: 'natural', vacated: true }); changedParts.push({ b, p }); }
      else if (!p.addedText && !p.addedTable) baseParts.push({ b, p });
    }
  }
  // fix121: an unchanged part whose letters a changed part leaves to it (removedG /
  // keepG) sits in that part's vacated rect: it is redrawn on top as its own form
  const promotedParts = new Set(changedParts.map((c) => c.p));
  for (const o of deferredOwners(an, changedParts, baseParts)) {
    if (promotedParts.has(o.p)) continue;
    promotedParts.add(o.p);
    holes.push({ ...o.p.src, mode: 'natural', vacated: true });
    changedParts.push(o);
  }
  // fix147: any untouched base part visually ABOVE an overlapping non-bg drawn block
  // (e.g. live text over an inserted image, or an image after text was sent behind it)
  // must be redrawn in layer order so exported PDF matches screen z-order.
  const drawnBlockSet = new Set(changedParts.map((c) => c.b));
  for (const b of orderedBlocks) {
    if (b.inserted || (b.parts || []).some((p) => (p.kind === 'insimg' && p.img && !p.inline) || (p.kind === 'instext' && p.inserted))) drawnBlockSet.add(b);
  }
  const lowerDrawn = orderedBlocks
    .filter((cb) => drawnBlockSet.has(cb) && effectiveBlockZTier(cb) > 0)
    .map((cb) => ({ cb, rank: rankOf.get(cb), rect: blockRect(cb) }));
  if (lowerDrawn.length && baseParts.length) {
    for (const o of baseParts) {
      if (promotedParts.has(o.p)) continue;
      const oRank = rankOf.get(o.b);
      const oRect = partDestRect(o.b, o.p);
      if (lowerDrawn.some(({ cb, rank, rect }) => cb !== o.b && rank < oRank && rectsOverlap(oRect, rect, 0))) {
        promotedParts.add(o.p);
        holes.push({ ...o.p.src, mode: 'natural', vacated: true });
        changedParts.push(o);
      }
    }
  }
  for (const d of pageModel.deleted || []) holes.push({ ...d, mode: d.mode || 'natural', vacated: !d.fill && d.mode !== 'white' });
  for (const e of pageModel.erase || []) {
    holes.push({ ...e });
    if (e.ocrId || e.cleanBgId) ocrRects.push({ x: e.x, y: e.y, w: e.w, h: e.h });
  }
  const natural = naturalFillOps(an, pageModel);
  const holeBoxes = holes.map(boxOfRect);
  const unionHoleBoxes = mergeTouchingBoxes(holeBoxes, 1.0);
  const isStoryWipe = !!(pageModel._storyConverted && (pageModel.erase || []).some((e) => e.storyBaseWipe));
  const safeWm = pageModel.hideWatermark ? detectSafeWatermarkGlyphs(an, env.safeWmSigs || null) : null;
  const hideWmSet = !!(pageModel.hideWatermark && an.wmGlyphSet && an.wmGlyphSet.size && (pageModel.blocks || []).some((b) => b && (b.watermark || b._safeWatermark)));
  const basePred = {
    removeGlyph: (g) => isStoryWipe || !!(g && g._occluded) || !!(safeWm && safeWm.has(g.idx)) || !!(hideWmSet && an.wmGlyphSet.has(g.idx)) || holes.some((h) => inR(h, g.ucx, g.ucy)) || rmOrig.has(g.idx) || ((g.Tr === 3 || g.Tr === 7) && ocrRects.some((r) => inR(r, g.ucx, g.ucy))),
    dropItem: (item) => {
      if (isStoryWipe) return true;
      if (item && item.kind === 'form') return false;
      const b = an.uiBox(item);
      if (!b) return false;
      if (pageModel.whiteBg && an.bgItemSet.has(item)) return true;
      if (an.bgItemSet.has(item)) return !!(pageModel._storyConverted && (pageModel.erase || []).some((e) => e.cleanBgId));
      return holeBoxes.some((h) => boxContains(h, b, 0.6)) || unionHoleBoxes.some((uh) => boxContains(uh, b, 0.6));
    },
  };
  const base = filterStream(doc, an.rec, basePred);
  const parts = base.bytes.length ? ['q\n', base.bytes, '\nQ\n'] : ['', base.bytes, ''];
  const xobjs = new Map(base.extraXObjects);
  const extraFonts = new Map();
  // vacated areas: filterStream already removed original glyphs & owned graphics,
  // so only emit opaque fills for explicit erase/cover rects or when parsing failed
  const fills = [];
  const interpFailed = !!(an.interp && an.interp.failed);
  for (const h of holes) {
    if (h.vacated && !interpFailed) continue;
    const bb = transformBox(an.Minv, boxOfRect(h));
    if (h.fill) { fills.push(...coverFillOps(an, h)); continue; }
    const col = (h.mode === 'white' || h.mode === 'transparent') ? '1 g' : natural(h);
    if (Array.isArray(h.poly) && h.poly.length >= 3) {
      fills.push(`q ${col} ${polyPathOps(an, h.poly)} f Q`);
    } else {
      fills.push(`q ${col} ${f(bb.x0)} ${f(bb.y0)} ${f(bb.x1 - bb.x0)} ${f(bb.y1 - bb.y0)} re f Q`);
    }
  }
  // changed parts & inserted items unified in exact screen layer order
  const env2 = { ...env, an, naturalFill: naturalFillOps(an, pageModel, true), whiteBg: !!pageModel.whiteBg };
  const draws = [];
  const extraGs = new Map();
  const boxed = new Set();
  const partsByBlock = new Map();
  for (const cp of changedParts) {
    let list = partsByBlock.get(cp.b);
    if (!list) { list = []; partsByBlock.set(cp.b, list); }
    list.push(cp);
  }
  let n = 0;
  let nIn = 0;
  let nPim = 0;
  const nextPimIdx = () => { while (xobjs.has('PIM' + (++nPim))) {} return nPim; };
  for (const b of orderedBlocks) {
    const cps = partsByBlock.get(b);
    if (cps) {
      for (const { p, img } of cps) {
        if (b.box && !boxed.has(b.id)) { boxed.add(b.id); draws.push(...blockBoxOps(env2, an, b, extraGs, pageModel)); }
        if (img) { draws.push(...await drawImagePart(env2, an, b, p, xobjs, extraFonts, () => 'U' + (++nIn))); continue; }
        if (pageModel.hideWatermark && (b._safeWatermark || (b.watermark && b.parts && b.parts.every((q) => q && q.watermark)))) continue;
        const anS = isForeign(b) ? env.analysisOf(b.from) : an;
        const sf = buildSourceForms(doc, anS, p, { whiteBg: pageModel.whiteBg, hideWatermark: !!pageModel.hideWatermark, safeWm: anS === an ? safeWm : null });
        const ref = await assemblePart({ ...env2, an: anS, copy: (x) => x }, p, sf);
        const name = `PFP${++n}`;
        xobjs.set(name, ref);
        let m = placementMatrix(anS, p, b, an);
        const rotUi = uiRotMat(b);
        if (rotUi) m = mul(m, mul(an.M, mul(rotUi, an.Minv)));
        draws.push(`q ${m.map(f).join(' ')} cm /${name} Do Q`);
      }
    }
    draws.push(...await drawInsertedBlock({ ...env2 }, an, pageModel, b, xobjs, extraFonts, extraGs, nextPimIdx));
  }
  if (env.pageExtras) draws.push(...await env.pageExtras(an, pageModel, extraFonts, extraGs));
  const enc = new TextEncoder();
  const tail = enc.encode(['', ...fills, ...draws, ''].join('\n'));
  const head = enc.encode(parts[0]);
  const mid = enc.encode(parts[2]);
  const all = new Uint8Array(head.length + base.bytes.length + mid.length + tail.length);
  let o = 0;
  for (const chunk of [head, base.bytes, mid, tail]) { all.set(chunk, o); o += chunk.length; }
  // resources
  const res = cloneResources(ctx, page.node.Resources());
  addXObjects(ctx, res, xobjs);
  if (extraFonts.size) {
    let fd = resolve(ctx, res.get(PDFName.of('Font')));
    fd = fd instanceof PDFDict ? fd.clone(ctx) : ctx.obj({});
    for (const [k, v] of extraFonts) fd.set(PDFName.of(k), v);
    res.set(PDFName.of('Font'), fd);
  }
  if (extraGs.size) {
    let gd = resolve(ctx, res.get(PDFName.of('ExtGState')));
    gd = gd instanceof PDFDict ? gd.clone(ctx) : ctx.obj({});
    for (const [k, v] of extraGs) gd.set(PDFName.of(k), v);
    res.set(PDFName.of('ExtGState'), gd);
  }
  page.node.set(PDFName.of('Resources'), res);
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(all)));
  // Preserve untouched PDF /Annots, remove old /Link annots inside vacated areas, and emit updated /Link annots
  try {
    const linkHits = (box, lb) => {
      if (boxContains(box, lb, 3)) return true;
      const ix = Math.max(0, Math.min(box.x1, lb.x1) - Math.max(box.x0, lb.x0));
      const iy = Math.max(0, Math.min(box.y1, lb.y1) - Math.max(box.y0, lb.y0));
      return (ix * iy) / Math.max(1, (lb.x1 - lb.x0) * (lb.y1 - lb.y0)) >= 0.5;
    };
    const newLinks = [];
    for (const { b, p } of changedParts) {
      if (p.edit && p.edit.runs) {
        const sc = (b.s || 1) * (p.sc || 1);
        const px0 = b.x + (p.dx || 0) * (b.s || 1), py0 = b.y + (p.dy || 0) * (b.s || 1);
        for (const r of p.edit.runs) {
          if (!r.link || !(r.w > 0)) continue;
          const sz = Math.abs(r.m[3]) || Math.hypot(r.m[0], r.m[1]) || 10;
          const rx = px0 + (r.x - p.src.x) * sc, ry = py0 + (r.y - p.src.y) * sc;
          const ub = transformBox(an.Minv, { x0: rx, y0: ry - sz * 0.85 * sc, x1: rx + r.w * sc, y1: ry + sz * 0.25 * sc });
          newLinks.push({ rect: [ub.x0, ub.y0, ub.x1, ub.y1], uri: r.link });
        }
      } else if (p.linkUri) {
        const sc = (b.s || 1) * (p.sc || 1);
        const px0 = b.x + (p.dx || 0) * (b.s || 1), py0 = b.y + (p.dy || 0) * (b.s || 1);
        const ub = transformBox(an.Minv, { x0: px0, y0: py0, x1: px0 + (p.dw || 0) * sc, y1: py0 + (p.dh || 0) * sc });
        newLinks.push({ rect: [ub.x0, ub.y0, ub.x1, ub.y1], uri: p.linkUri });
      } else if (p.src) {
        const anS = isForeign(b) ? env.analysisOf(b.from) : an;
        const pBox = boxOfRect(p.src);
        const sc = (b.s || 1) * (p.sc || 1);
        const px0 = b.x + (p.dx || 0) * (b.s || 1), py0 = b.y + (p.dy || 0) * (b.s || 1);
        for (const lk of (anS && anS.links) || []) {
          if (!linkHits(pBox, lk.b)) continue;
          const ub = transformBox(an.Minv, {
            x0: px0 + (lk.b.x0 - p.src.x) * sc,
            y0: py0 + (lk.b.y0 - p.src.y) * sc,
            x1: px0 + (lk.b.x1 - p.src.x) * sc,
            y1: py0 + (lk.b.y1 - p.src.y) * sc,
          });
          newLinks.push({ rect: [ub.x0, ub.y0, ub.x1, ub.y1], uri: lk.uri });
        }
      }
    }
    const existing = resolve(ctx, page.node.get(PDFName.of('Annots')));
    const editedSrcBoxes = changedParts.filter(({ b, p }) => !isForeign(b) && p.src && ((p.edit && p.edit.runs) || p._linkRemoved || p.linkUri !== undefined)).map(({ p }) => boxOfRect(p.src));
    const dropIdx = new Set((an.links || []).filter((lk) => holeBoxes.some((h) => linkHits(h, lk.b)) || editedSrcBoxes.some((eb) => linkHits(eb, lk.b))).map((lk) => lk.idx));
    for (const w of an.widgets || []) dropIdx.add(w.idx);
    for (const va of an.visualAnnots || []) if (holeBoxes.some((h) => boxContains(h, va.b, 1.5))) dropIdx.add(va.idx);
    if ((existing instanceof PDFArray && dropIdx.size) || newLinks.length) {
      const nextAnnots = ctx.obj([]);
      if (existing instanceof PDFArray) {
        for (let i = 0; i < existing.size(); i++) if (!dropIdx.has(i)) nextAnnots.push(existing.get(i));
      }
      for (const nl of newLinks) {
        const linkDict = ctx.obj({
          Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0], Rect: nl.rect,
          A: { Type: 'Action', S: 'URI', URI: PDFString.of(nl.uri) },
        });
        nextAnnots.push(ctx.register(linkDict));
      }
      page.node.set(PDFName.of('Annots'), nextAnnots);
    }
  } catch { /* ignore */ }
}

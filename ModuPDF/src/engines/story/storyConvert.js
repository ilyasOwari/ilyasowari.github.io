// Converts a layered story/design PDF page in one ordered pipeline:
//   1) every visible glyph -> live text group (invisible Tr 3/7 text stays out),
//   2) plain vector bubbles are redrawn as a vector box under their text,
//   3) the artwork is rendered without text and split into picture pieces along
//      the real shapes (storyPieces + storySplit); text-holding frames apart,
//   4) picture pieces below, every text block independent and on top.
import { renderStoryLayerCanvas, createStoryPageRenderer } from '../render/preview.js';
import { newId } from '../../model/blockOps.js';
import { putImage } from '../../core/imageStore.js';
import { snapshotPage } from '../../core/history.js';
import {
  uBox, cxOf, cyOf, lumOf, boxEncloses, ptInBox, isDuplicateShadowPair,
  chainBaselineLines, canMergeLines, contrastGuard, isPureBubbleShape, matchEnclosingBubble, plausibleEnclosure, storyOutlineStroke,
} from './storyHelpers.js';
import { buildStoryBlocks } from './storyVisuals.js';
import { detectVectorSolidPad, buildAutoPadBlocks } from '../pdf/autoPadFill.js';
import { pageObjects, planPieces } from './storyPieces.js';
import { splitPieces, stackPieces, keepShapesOpaque, inkMask } from './storySplit.js';
import { transformBox, boxArea } from '../../core/geometry.js';
import { matchSecondPassFrame, detectStoryGridZones } from './storyShapes.js';
import { SHAPE_CONF_MIN } from './storyConfidence.js';
import {
  detectPaperColor, makeExteriorPaperTransparent, sampleInteriorColor, isOpenPaperUnderBox, cropIslandPngDataUrlAsync, islandCropPlace,
} from './storyPixels.js';
import { yieldToUi, canvasToDataUrlAsync } from './storyScheduler.js';
import { canUseStoryPixelWorker, runPixelLayerInWorker } from './storyPixelBridge.js';
import { buildTextEntry, resolveVerticalTextOverlaps } from './storyTextEntries.js';
import { liftGroupGlyphs } from './storyGlyphs.js';
import { findSuspectOccludedGlyphs, markPixelOccludedGlyphs } from './storyOcclusion.js';
import { getSafeWatermarkGlyphSet } from '../segmentation/safeWatermarks.js';

export { matchEnclosingBubble, buildTextEntry, resolveVerticalTextOverlaps };

const szOf = (x) => (x && x.g && (x.g.hsize || x.g.size)) || x.size || 12;

export function buildStoryGfx(an, geoW = 595, geoH = 842) {
  const atomsGfx = (an && an.atoms && an.atoms.gfx) || [];
  const items = an && an.interp && Array.isArray(an.interp.items) ? an.interp.items : null;
  if (!items || !items.length || !an.M) return { gfx: atomsGfx, hitBoxes: [] };
  const pageArea = Math.max(1, geoW * geoH);
  const blendWhite = (rgb, a) => (!rgb || a == null || a >= 0.99 ? rgb : rgb.map((v) => Math.round(v * a + 255 * (1 - a))));
  const gfx = [];
  const hitBoxes = [];
  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx];
    if (!it || !it.bbox || it._occluded) continue;
    const b = transformBox(an.M, it.bbox);
    const cb = { x0: Math.max(0, b.x0), y0: Math.max(0, b.y0), x1: Math.min(geoW, b.x1), y1: Math.min(geoH, b.y1) };
    if (cb.x1 - cb.x0 < 0.1 || cb.y1 - cb.y0 < 0.1) continue;
    const area = boxArea(cb);
    if (area < 0.5 || area > pageArea * 0.45) continue;
    const ca = it.ca ?? 1, CA = it.CA ?? 1;
    const a = { kind: it.kind, item: it, op: idx, b: cb, area, fill: !!it.fill, stroke: !!it.stroke, rgb: blendWhite(it.fillRgb, ca), strokeRgb: blendWhite(it.strokeRgb, CA), ca, CA };
    if (ca <= 0.05 && !it.stroke) hitBoxes.push(a);
    else gfx.push(a);
  }
  return { gfx: gfx.length ? gfx : atomsGfx, hitBoxes };
}

function isClippedAway(g) {
  const c = g && g.clip, b = g && g.bbox;
  if (!c || !b) return false;
  return b.x1 <= c.x0 + 0.05 || b.x0 >= c.x1 - 0.05 || b.y1 <= c.y0 + 0.05 || b.y0 >= c.y1 - 0.05;
}

// fix120: a visible darker copy of the same glyph painted right under it is the
// PDF's own outline / shadow (Canva draws an outline font copy under a coloured
// fill). The old fixed thresholds (under < 95, top >= 195) missed mid-tone fills
// such as cyan or coral, so their live text lost the outline and looked faint.
export const outlinesUnder = (under, top) => !!under && !!top && (under.ca ?? 1) > 0.05
  && ((lumOf(under.rgb) < 95 && lumOf(top.rgb) >= 195) || (lumOf(under.rgb) < 110 && lumOf(top.rgb) - lumOf(under.rgb) >= 60));

export function dedupShadowGlyphs(glyphs, skipGlyphs = null, pageBounds = null) {
  const vis = [];
  for (let i = 0; i < (glyphs || []).length; i++) {
    const g = glyphs[i];
    if (!g) continue;
    const raw = g.g || g;
    const idx = g.idx ?? raw.idx ?? i;
    if (skipGlyphs && skipGlyphs.has(idx)) continue;
    const tr = raw.Tr ?? g.Tr;
    if (tr === 3 || tr === 7) continue;
    if (raw._occluded || g._occluded || isClippedAway(raw)) continue;
    const uni = g.uni ?? raw.uni ?? '';
    const b = g.ub || g.b || raw.ub || raw.b;
    if (!b || b.x1 <= b.x0 || b.y1 <= b.y0) continue;
    if (pageBounds && (b.x1 <= 0 || b.x0 >= pageBounds.w || b.y1 <= 0 || b.y0 >= pageBounds.h)) continue;
    const rawStrokeLum = (raw.Tr === 1 || raw.Tr === 2) && raw.strokeRgb ? lumOf(raw.strokeRgb) : 255;
    vis.push({
      raw, idx, uni, b,
      size: szOf({ g: raw, size: g.size }),
      rgb: raw.fillRgb || g.rgb || [29, 36, 51],
      hasExplicitRgb: !!(raw.fillRgb || g.rgb),
      hasDarkShadow: rawStrokeLum < 95,
      ca: raw.ca ?? g.ca ?? 1,
    });
  }
  const drop = new Set();
  const order = vis.map((_, idx) => idx).sort((i, j) => vis[i].b.y0 - vis[j].b.y0 || vis[i].b.x0 - vis[j].b.x0);
  for (let p = 0; p < order.length; p++) {
    const i = order[p];
    const a = vis[i];
    if (!a.uni || /^\s+$/.test(a.uni) || drop.has(i)) continue;
    for (let q = p + 1; q < order.length; q++) {
      const j = order[q];
      const b = vis[j];
      if (b.b.y0 > a.b.y1 + 4) break;
      if (b.uni !== a.uni || drop.has(j)) continue;
      if (isDuplicateShadowPair(a, b)) {
        if (i < j) {
          if (outlinesUnder(a, b)) { b.hasDarkShadow = true; b.shadowRgb = b.shadowRgb || a.rgb; }
          drop.add(i); break;
        }
        if (outlinesUnder(b, a)) { a.hasDarkShadow = true; a.shadowRgb = a.shadowRgb || b.rgb; }
        drop.add(j);
      }
    }
  }
  return vis.filter((_, idx) => !drop.has(idx));
}

export function groupStoryLines(visGlyphs, M = null) {
  return chainBaselineLines(visGlyphs, M);
}

export function extractStoryTextGroups(an, { skipGlyphs = null, gfxOverride = null, matchBubbles = true } = {}) {
  const rawGlyphs = (an && an.interp && an.interp.glyphs) || [];
  const pw = (an && an.geo && an.geo.width) || 595, ph = (an && an.geo && an.geo.height) || 842;
  const vis = dedupShadowGlyphs(rawGlyphs, skipGlyphs, { w: pw, h: ph });
  const M = (an && an.M) || null;
  const gfx = gfxOverride || (an && an.atoms && an.atoms.gfx) || [];
  const pageArea = Math.max(1, pw * ph);
  const lines = groupStoryLines(vis, M);
  if (!lines.length) return [];

  const blocks = lines.map((l) => ({
    lines: [l], b: { ...l.b }, size: l.size, rgb: l.rgb,
    hasExplicitRgb: l.hasExplicitRgb, bold: l.bold, italic: l.italic, angle: l.angle,
  }));

  const hasInterveningBlock = (A, B) => {
    const ang = A.angle || 0;
    if (Math.abs(ang) > 0.05) {
      const c = Math.cos(-ang), s = Math.sin(-ang);
      const rot = (x, y) => [x * c - y * s, x * s + y * c];
      const [ax, ay] = rot(cxOf(A.b), cyOf(A.b));
      const [bx, by] = rot(cxOf(B.b), cyOf(B.b));
      const yLo = Math.min(ay, by) + 1, yHi = Math.max(ay, by) - 1;
      const halfW = Math.max(Math.hypot(A.b.x1 - A.b.x0, A.b.y1 - A.b.y0), Math.hypot(B.b.x1 - B.b.x0, B.b.y1 - B.b.y0)) * 0.55;
      return blocks.some((C) => {
        if (C === A || C === B || Math.abs((C.angle || 0) - ang) > 0.22) return false;
        const [ccx, ccy] = rot(cxOf(C.b), cyOf(C.b));
        return ccy > yLo && ccy < yHi && Math.abs(ccx - (ax + bx) * 0.5) <= halfW;
      });
    }
    const xLo = Math.min(A.b.x0, B.b.x0), xHi = Math.max(A.b.x1, B.b.x1);
    const yLo = A.b.y0 + 1, yHi = B.b.y1 - 1;
    return blocks.some((C) => C !== A && C !== B && C.b.y0 >= A.b.y0 - 1 && C.b.y1 <= B.b.y1 + 1
      && C.b.y1 > yLo && C.b.y0 < yHi
      && Math.min(C.b.x1, xHi) - Math.max(C.b.x0, xLo) > 4);
  };

  const orderRy = (blk, ang) => {
    const c = Math.cos(-ang), s = Math.sin(-ang);
    return cxOf(blk.b) * s + cyOf(blk.b) * c;
  };
  for (let again = true, guard = 0; again && guard < 250; guard++) {
    again = false;
    blocks.sort((a, b) => a.b.y0 - b.b.y0 || a.b.x0 - b.b.x0);
    for (let i = 0; i < blocks.length && !again; i++) {
      const A = blocks[i];
      const tilted = Math.abs(A.angle || 0) > 0.05;
      const cands = [];
      for (let j = i + 1; j < blocks.length; j++) {
        const B = blocks[j];
        if (!tilted && B.b.y0 > A.b.y1 + 2.5 * Math.max(A.size, B.size) + 12) break;
        if (hasInterveningBlock(A, B) || !canMergeLines(A, B, gfx)) continue;
        cands.push(B);
      }
      if (!cands.length) continue;
      if (tilted) cands.sort((p, q) => orderRy(p, A.angle || 0) - orderRy(q, A.angle || 0));
      const B = cands[0];
      A.lines.push(...B.lines);
      if (tilted) {
        const ang = A.angle || 0;
        const c = Math.cos(-ang), s = Math.sin(-ang);
        A.lines.sort((p, q) => (cxOf(p.b) * s + cyOf(p.b) * c) - (cxOf(q.b) * s + cyOf(q.b) * c));
      }
      A.b = uBox(A.b, B.b);
      A.hasExplicitRgb = A.hasExplicitRgb || B.hasExplicitRgb;
      A.hasDarkShadow = A.hasDarkShadow || B.hasDarkShadow;
      A.size = Math.round((A.lines.reduce((s, l) => s + l.size, 0) / A.lines.length) * 2) / 2;
      blocks.splice(blocks.indexOf(B), 1);
      again = true;
    }
  }

  const pureBubbles = matchBubbles ? gfx.filter((a) => (a.item?.nCurves || 0) >= 2 && isPureBubbleShape(a, gfx, pageArea)) : [];
  for (let again = pureBubbles.length > 0, guard = 0; again && guard < 150; guard++) {
    again = false;
    for (let i = 0; i < blocks.length && !again; i++) {
      const A = blocks[i];
      if (Math.abs(A.angle || 0) >= 0.05) continue;
      const enc = pureBubbles.filter((a) => ptInBox(a.b, cxOf(A.b), cyOf(A.b), 1))
        .sort((a, b) => a.area - b.area)[0];
      if (!enc) continue;
      const insideAll = blocks.filter((b, idx) => idx > i && ptInBox(enc.b, cxOf(b.b), cyOf(b.b), 1)
        && boxEncloses(enc.b, b.b, Math.max(6, b.size * 0.55)));
      if (insideAll.some((b) => Math.abs(b.angle || 0) >= 0.05)) continue;
      const sideBySide = [A, ...insideAll].some((p, pi, arr) => arr.some((q, qi) => qi > pi
        && Math.min(p.b.y1, q.b.y1) - Math.max(p.b.y0, q.b.y0) > 2
        && Math.max(p.b.x0, q.b.x0) - Math.min(p.b.x1, q.b.x1) > 10));
      if (sideBySide) continue;
      if (insideAll.length >= 1 && insideAll.every((b) => !hasInterveningBlock(A, b)
        && canMergeLines(A, b, [], { allowDifferentColors: true, allowSizeSpread: true }))) {
        const baseSz = A.size;
        for (const l of A.lines) if (Math.abs(l.size - baseSz) >= 0.5) {
          const p = l.para || (l.para = { text: l.text });
          const len = Array.from(p.text || '').length;
          if (len && (!Array.isArray(p.st) || !p.st.length)) p.st = [{ a: 0, b: len, s: { z: l.size } }];
        }
        for (const B of insideAll) {
          for (const l of B.lines) if (Math.abs(l.size - baseSz) >= 0.5) {
            const p = l.para || (l.para = { text: l.text });
            const len = Array.from(p.text || '').length;
            if (len && (!Array.isArray(p.st) || !p.st.length)) p.st = [{ a: 0, b: len, s: { z: l.size } }];
          }
          A.lines.push(...B.lines);
          A.b = uBox(A.b, B.b);
          A.hasDarkShadow = A.hasDarkShadow || B.hasDarkShadow;
          blocks.splice(blocks.indexOf(B), 1);
        }
        A.size = Math.round((A.lines.reduce((s, l) => s + l.size, 0) / A.lines.length) * 2) / 2;
        again = true;
      }
    }
  }

  return blocks.map((blk) => {
    const ls = blk.lines;
    let step = blk.size * 1.25;
    if (ls.length > 1) {
      const steps = [];
      for (let k = 1; k < ls.length; k++) {
        const dUi = (ls[k].baselineUi != null && ls[k - 1].baselineUi != null)
          ? (ls[k].baselineUi - ls[k - 1].baselineUi)
          : (ls[k].b.y0 - ls[k - 1].b.y0);
        steps.push(dUi > 0 ? dUi : (ls[k].b.y0 - ls[k - 1].b.y0));
      }
      const med = steps.sort((a, b) => a - b)[steps.length >> 1];
      if (med >= blk.size * 0.72 && med <= blk.size * 1.8) step = med;
    }
    let isCentered = false;
    if (ls.length >= 2) {
      const lSp = Math.max(...ls.map((l) => l.b.x0)) - Math.min(...ls.map((l) => l.b.x0));
      const rSp = Math.max(...ls.map((l) => l.b.x1)) - Math.min(...ls.map((l) => l.b.x1));
      const cSp = Math.max(...ls.map((l) => cxOf(l.b))) - Math.min(...ls.map((l) => cxOf(l.b)));
      const isLeftAligned = lSp <= Math.max(3, blk.size * 0.25);
      const hasListPrefix = ls.some((l) => /^\s*(?:\d{1,2}[.)\-]|\([a-z0-9]+\)|[a-z][.)]|[•●▪▸►➔➜➤–—\-])\s*/i.test(l.text || ''));
      // "Name: text" whose continuation lines hang indented is left text, not centred
      const hangLabel = isHangingLabelBlock(ls, blk.size);
      if (!isLeftAligned && !hasListPrefix && !hangLabel) {
        isCentered = lSp >= Math.max(4, 0.35 * blk.size)
          && rSp >= Math.max(4, 0.35 * blk.size)
          && cSp <= 0.45 * Math.min(lSp, rSp);
      }
    }
    const rotDeg = Math.round(((blk.angle || 0) * 180 / Math.PI) * 10) / 10;
    const isTilted = Math.abs(rotDeg) >= 1.0;
    const color = contrastGuard(blk.rgb, blk.hasExplicitRgb, blk.b, gfx, pageArea);
    const maxLineW = Math.max(...ls.map((l) => l.b.x1 - l.b.x0));
    return {
      paras: ls.map((l) => l.para || { text: l.text }),
      lines: ls.map((l) => l.text),
      rawLines: ls,
      b: blk.b,
      firstBaselineUi: ls[0].baselineUi,
      size: blk.size,
      color,
      bold: ls.filter((l) => l.bold).length > ls.length * 0.5,
      italic: ls.filter((l) => l.italic).length > ls.length * 0.5,
      hasDarkShadow: ls.some((l) => l.hasDarkShadow),
      outlineRgb: (ls.find((l) => l.hasDarkShadow && l.outlineRgb) || {}).outlineRgb || null,
      align: isCentered || isTilted ? 'center' : 'left',
      lineStep: Math.round(step * 10) / 10,
      maxW: isTilted ? Math.max(40, Math.ceil(Math.hypot(blk.b.x1 - blk.b.x0, blk.b.y1 - blk.b.y0)) + 12) : Math.max(40, Math.ceil(maxLineW) + 8),
      angle: blk.angle || 0,
      rot: isTilted ? rotDeg : 0,
      glyphs: ls.flatMap((l) => l.glyphs),
    };
  });
}

// "Name: text" whose continuation lines hang indented is left text, not centred.
// Only with 2+ lines, and only when the continuation lines really hang: they share one
// left edge, and (with a single continuation line, where a centred heading looks the
// same) that edge sits under the text after the label. A centred "Reading: ..." heading
// whose shorter 2nd line merely starts further right stays centred.
export function isHangingLabelBlock(ls, size = 12) {
  if (!Array.isArray(ls) || ls.length < 2) return false;
  const m = /^\s*[^\s:]{1,18}:\s+/.exec(ls[0].text || '');
  if (!m) return false;
  const rest = ls.slice(1), x0 = ls[0].b.x0;
  if (!rest.every((l) => l.b.x0 >= x0 - 1)) return false;
  const tol = Math.max(3, (size || 12) * 0.6);
  const contX = rest.map((l) => l.b.x0);
  if (Math.max(...contX) - Math.min(...contX) > tol) return false;
  if (rest.length >= 2) return true;
  const gl = (ls[0].glyphs || []).filter((g) => g && g.b && String(g.uni || '').trim()).sort((a, b) => a.b.x0 - b.b.x0);
  const ci = gl.findIndex((g) => g.uni === ':');
  const textX = ci >= 0 && gl[ci + 1] ? gl[ci + 1].b.x0
    : x0 + (ls[0].b.x1 - x0) * (m[0].trimEnd().length + 1) / Math.max(1, Array.from(ls[0].text || '').length);
  return Math.abs(contX[0] - textX) <= tol || Math.abs(contX[0] - x0) <= 1;
}

// A masked image (soft mask, colour key, stencil) owns only the cells where it shows
// something, not its whole box: one render of just those images (1 px per pt) gives
// the cells. Overlapping masked images share the union (never less than before).
function applyInkCanvas(c, masked, pageW, pageH) {
  if (!c || !(c.width > 0) || !masked.length) return;
  try {
    const ink = inkMask(c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width, c.height, pageW, pageH);
    for (const o of masked) o.ink = ink;
  } finally {
    c.width = 0; c.height = 0;
  }
}

async function setImageInk(session, an, objs, pageW, pageH, renderVisualLayer) {
  const masked = objs.filter((o) => o.kind === 'image' && o.src && o.src.item && (o.src.item.soft || o.src.item.mask));
  if (!masked.length) return;
  try {
    const c = await renderVisualLayer(session, an, { dropItemSet: null, keepItemSet: new Set(masked.map((o) => o.src.item)), removeGlyphSet: null, scale: 1, transparent: true });
    applyInkCanvas(c, masked, pageW, pageH);
  } catch { /* no mask info: the image keeps its whole box */ }
}

export async function convertStoryPage(session, page, {
  scale = 2.0, quality = 0.85, maxSidePx = 1800, maxBubbleLines = 4, renderBackdrop = null, renderVisualLayer = renderStoryLayerCanvas, onYield = null, shouldCommit = null,
} = {}) {
  const breathe = async () => {
    if (typeof onYield === 'function') await onYield();
    else if (typeof requestAnimationFrame === 'function') await yieldToUi();
  };
  if (!session || !page || page.srcIndex === null || page.srcIndex === undefined) {
    return { converted: false, textCount: 0, tableCount: 0, bubbleCount: 0, visualCount: 0 };
  }
  const an = session.analysis(page.srcIndex);
  const pageW = page.w || 595, pageH = page.h || 842;
  const pageArea = Math.max(1, pageW * pageH);
  const { gfx, hitBoxes } = buildStoryGfx(an, pageW, pageH);
  const dropItemSet = new Set();
  const hasRawGlyphs = !!((an && an.interp && an.interp.glyphs && an.interp.glyphs.length > 0));

  const useBatchRenderer = !renderBackdrop && renderVisualLayer === renderStoryLayerCanvas && session && session.workDoc;
  const batchRenderer = useBatchRenderer ? createStoryPageRenderer(session, an) : null;
  try {
  // Pass 1: Fast text-free PNG_1 reference render (for true fill/border colors,
  // open-paper check, and pixel-exact verification of any paint-order-occluded glyphs).
  let png1 = null;
  if (!renderBackdrop && typeof renderVisualLayer === 'function' && hasRawGlyphs) {
    const suspects = findSuspectOccludedGlyphs(an, pageW, pageH);
    const png1Spec = { dropItemSet: null, keepItemSet: null, removeGlyphSet: null, scale: 1.0, transparent: false };
    const suspectSpec = suspects.length > 0
      ? { dropItemSet: null, keepItemSet: null, removeGlyphSet: null, keepGlyphSet: new Set(suspects.map((g) => g.idx)), scale: 1.0, transparent: false }
      : null;
    let refCanvas = null;
    let suspectCanvas = null;
    if (batchRenderer) {
      const res = await batchRenderer.renderBatch(suspectSpec ? [png1Spec, suspectSpec] : [png1Spec]);
      refCanvas = res[0] || null;
      suspectCanvas = res[1] || null;
    } else {
      refCanvas = await renderVisualLayer(session, an, png1Spec);
      if (suspectSpec) suspectCanvas = await renderVisualLayer(session, an, suspectSpec);
    }
    if (refCanvas && refCanvas.width > 0 && refCanvas.height > 0) {
      const rCtx = refCanvas.getContext('2d');
      const rData = rCtx.getImageData(0, 0, refCanvas.width, refCanvas.height);
      const paperRgb1 = detectPaperColor(rData.data, refCanvas.width, refCanvas.height);
      png1 = { rgba: rData.data, w: refCanvas.width, h: refCanvas.height, pageW, pageH, paperRgb: paperRgb1 };
      if (suspectCanvas && suspectCanvas.width === refCanvas.width && suspectCanvas.height === refCanvas.height) {
        const sData = suspectCanvas.getContext('2d').getImageData(0, 0, suspectCanvas.width, suspectCanvas.height);
        markPixelOccludedGlyphs(suspects, sData.data, rData.data, refCanvas.width, refCanvas.height, pageW, pageH);
      }
      refCanvas.width = 0; refCanvas.height = 0;
    }
    if (suspectCanvas) { suspectCanvas.width = 0; suspectCanvas.height = 0; }
  }

  // Step 1: every visible glyph becomes live text (diagram, table and clock
  // labels included); invisible Tr 3/7 and pixel-occluded buried glyphs stay out
  const groups = extractStoryTextGroups(an, { gfxOverride: gfx });
  const safeWm0 = getSafeWatermarkGlyphSet(session, page.srcIndex, session && session._safeWmSigs);
  await liftGroupGlyphs(session, page, groups, safeWm0);

  for (const g of groups) {
    const pdfOutline = storyOutlineStroke(g);
    if (pdfOutline) { g.textStroke = pdfOutline; continue; }
    if (lumOf(g.color) < 210) continue;
    if (g.hasDarkShadow) {
      g.textStroke = { color: '#1e2430', widthRatio: 0.058, autoLight: true };
    } else if (png1 && png1.rgba) {
      const bg = sampleInteriorColor(png1.rgba, png1.w, png1.h, pageW, pageH, g.b, []);
      if (bg && lumOf(bg) >= 145) g.textStroke = { color: '#1e2430', widthRatio: 0.048, autoLight: true };
    }
  }

  // Step 2: plain vector bubbles are redrawn as a vector box under their text
  const gridZones = detectStoryGridZones(gfx, pageArea);
  const canUseBubble = (g) => {
    if (!g) return false;
    if (gridZones.some((gz) => ptInBox(gz, cxOf(g.b), cyOf(g.b), 4))) return false;
    if ((g.lines?.length || 0) > maxBubbleLines) return false;
    if (Math.abs(g.angle || 0) > 0.08) return false;
    if ((g.lines || []).some((ln) => /\b[a-d][.)]\s+\S.*\b[b-e][.)]\s+\S/i.test(ln || ''))) return false;
    return true;
  };
  const matched = groups.map((g) => {
    let enc = canUseBubble(g) ? matchEnclosingBubble(g, gfx, groups, pageArea, an, png1) : null;
    if (enc && !plausibleEnclosure(enc, g)) enc = null;
    return { group: g, enc };
  });
  // Pass 2: Verify unmatched text against PNG_1 & PDF tree (catch subtle empty frames, reject open paper)
  for (const m of matched) {
    if (m.enc || !canUseBubble(m.group)) continue;
    if (png1 && png1.paperRgb && isOpenPaperUnderBox(png1.rgba, png1.w, png1.h, pageW, pageH, m.group.b, png1.paperRgb)) continue;
    const enc2 = matchSecondPassFrame(m.group, gfx, groups, pageArea, an, png1);
    if (enc2 && plausibleEnclosure(enc2, m.group)) {
      // the text must fit its redrawn box; otherwise the shape stays artwork
      const testEntry = await buildTextEntry(m.group, enc2, page, true);
      const tb = testEntry && testEntry.block;
      const bw0 = enc2.containerRect ? enc2.containerRect.w : enc2.bodyRect.w;
      const bh0 = enc2.containerRect ? enc2.containerRect.h : enc2.bodyRect.h;
      if (tb && (tb.bw > bw0 * 1.12 || tb.bh > bh0 * 1.18)) continue;
      m.enc = enc2;
    }
  }
  // Adım 4: a frame is redrawn as a vector box only when its shape is
  // near-certain (closed, rectangle/rounded/ellipse, flat inside, text
  // inside); otherwise it stays the original picture, text live on top.
  for (const m of matched) if (m.enc && !(m.enc.conf && m.enc.conf.score >= SHAPE_CONF_MIN)) m.enc = null;
  // Never replace a frame with an empty vector box if it encloses a separate icon/artwork
  // inside its interior (e.g. a sign/banner with a symbol beside its text).
  for (const m of matched) {
    if (!m.enc) continue;
    const cr = m.enc.containerRect || m.enc.bodyRect;
    if (!cr) continue;
    const bx = { x0: cr.x, y0: cr.y, x1: cr.x + cr.w, y1: cr.y + cr.h };
    const dropSet = new Set(m.enc.dropItems || []);
    const hasInnerIcon = gfx.some((g) => {
      if (!g || !g.b || dropSet.has(g.item)) return false;
      if (g.kind === 'path' && g.fill && !g.stroke && Array.isArray(g.rgb) && g.rgb[0] >= 246 && g.rgb[1] >= 246 && g.rgb[2] >= 246) return false;
      const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
      if (gw < 6 || gh < 6 || gw * gh < 40) return false;
      if (gh <= 3.5 && gw >= 14) return false; // thin underline/rule
      const ix = Math.max(0, Math.min(g.b.x1, bx.x1) - Math.max(g.b.x0, bx.x0));
      const iy = Math.max(0, Math.min(g.b.y1, bx.y1) - Math.max(g.b.y0, bx.y0));
      if ((ix * iy) / Math.max(1, gw * gh) < 0.7) return false;
      // Exclude concentric outer/inner border paths of the box itself
      return !(gw >= cr.w * 0.85 && gh >= cr.h * 0.85);
    });
    if (hasInnerIcon) m.enc = null;
  }
  // A comic picture carrying >= 4 speech bubbles keeps their drawn (hand-made)
  // shapes as artwork: they become frame pieces, the text stays live on top.
  for (const img of gfx.filter((a) => a && a.kind === 'image' && a.b && a.area >= pageArea * 0.25)) {
    const inside = matched.filter((m) => m.enc && ptInBox(img.b, cxOf(m.group.b), cyOf(m.group.b), 2));
    if (inside.length >= 4) for (const m of inside) m.enc = null;
  }
  let bubbleCount = 0;
  for (const m of matched) {
    if (!m.enc) continue;
    bubbleCount++;
    for (const it of m.enc.dropItems) dropItemSet.add(it);
    const cr = m.enc.containerRect;
    const box = cr ? { x0: cr.x, y0: cr.y, x1: cr.x + cr.w, y1: cr.y + cr.h } : m.group.b;
    for (const hb of hitBoxes) if (hb.item && ptInBox(box, cxOf(hb.b), cyOf(hb.b), 4)) dropItemSet.add(hb.item);
  }

  // Fallback for mocked unit tests that supply only renderBackdrop
  if (renderBackdrop) {
    const hasBg = !!((an && an.atoms && an.atoms.bgItems && an.atoms.bgItems.length) || gfx.some((a) => !dropItemSet.has(a.item)));
    const outBlocks = [];
    let ghostBlock = null;
    if (hasBg) {
      const jpegUrl = await renderBackdrop(session, an, { dropItemSet, removeGlyphSet: null, scale, quality });
      ghostBlock = {
        id: newId('b'), kind: 'inserted', x: 0, y: 0, s: 1, bw: pageW, bh: pageH,
        parts: [], free: true, behind: true, _cleanBg: true, _ghostBg: true, inserted: { type: 'image', imgId: putImage(jpegUrl) },
      };
      outBlocks.push(ghostBlock);
    }
    const safeWm = getSafeWatermarkGlyphSet(session, page.srcIndex, session && session._safeWmSigs);
    const entries = [];
    for (const m of matched) {
      const te = await buildTextEntry(m.group, m.enc, page, false);
      if (te && te.block && Array.isArray(m.group.glyphs) && m.group.glyphs.length) {
        const gIdx = (g) => g.idx ?? (g.raw && g.raw.idx);
        const isSafe = safeWm.size && m.group.glyphs.every((g) => safeWm.has(gIdx(g)));
        if (isSafe || (an.wmGlyphSet && an.wmGlyphSet.size && m.group.glyphs.every((g) => an.wmGlyphSet.has(gIdx(g))))) {
          te.block.behind = true; te.block.watermark = true; te.block.free = true; if (isSafe) te.block._safeWatermark = true;
          if (te.block.inserted) te.block.inserted.pageClip = { bx: te.block.x, by: te.block.y, bw: te.block.bw, bh: te.block.bh, rot: te.block.rot || 0, pw: pageW, ph: pageH };
        }
      }
      entries.push(te);
    }
    resolveVerticalTextOverlaps(entries, pageH);
    page.blocks = [...outBlocks, ...entries.map((e) => e.block)];
    page.erase = [{ x: 0, y: 0, w: pageW, h: pageH, mode: 'white', storyBaseWipe: true, ...(ghostBlock ? { cleanBgId: ghostBlock.id } : {}) }];
    page.deleted = []; page._storyConverted = true; page.version = (page.version || 0) + 1; page.initial = snapshotPage(page);
    return { converted: true, textCount: entries.length, tableCount: 0, bubbleCount, visualCount: 0 };
  }

  // Pass 3: artwork pieces, split along the real shapes. The shapes that hold
  // a live text (frames) render in their own pass, apart from the rest.
  const plan = planPieces(an, pageObjects(an, pageW, pageH), {
    dropItemSet, textGroups: matched.filter((m) => !m.enc).map((m) => m.group), hitBoxes, pageW, pageH,
  });
  const effScale = Math.min(scale, maxSidePx / Math.max(1, pageW, pageH));
  const outBlocks = [];
  const pieces = [];
  let ghostBlock = null, segA = null, islA = [];
  const baseDrop = new Set([...dropItemSet, ...plan.frameItems]);
  const maskedBase = plan.base.objs.filter((o) => o.kind === 'image' && o.src && o.src.item && (o.src.item.soft || o.src.item.mask));
  const hasFrames = plan.frames.objs.length > 0;
  const maskedFrames = hasFrames ? plan.frames.objs.filter((o) => o.kind === 'image' && o.src && o.src.item && (o.src.item.soft || o.src.item.mask)) : [];

  let canvas = null, fc = null;
  let preBaseInkCanvas = null, preFramesInkCanvas = null;
  if (batchRenderer) {
    const pass3Specs = [{ dropItemSet: baseDrop, keepItemSet: null, removeGlyphSet: null, scale: effScale, transparent: true }];
    let baseInkIdx = -1, framesIdx = -1, framesInkIdx = -1;
    // Madde 2: skip baseInk when png1 already confirmed paperRgb === null (full-bleed backdrop)
    if (maskedBase.length > 0 && (!png1 || png1.paperRgb !== null)) {
      baseInkIdx = pass3Specs.length;
      pass3Specs.push({ dropItemSet: null, keepItemSet: new Set(maskedBase.map((o) => o.src.item)), removeGlyphSet: null, scale: 1, transparent: true });
    }
    if (hasFrames) {
      framesIdx = pass3Specs.length;
      pass3Specs.push({ dropItemSet: null, keepItemSet: plan.frameItems, removeGlyphSet: null, scale: effScale, transparent: true });
      if (maskedFrames.length > 0) {
        framesInkIdx = pass3Specs.length;
        pass3Specs.push({ dropItemSet: null, keepItemSet: new Set(maskedFrames.map((o) => o.src.item)), removeGlyphSet: null, scale: 1, transparent: true });
      }
    }
    const rendered = await batchRenderer.renderBatch(pass3Specs);
    canvas = rendered[0] || null;
    if (baseInkIdx >= 0) preBaseInkCanvas = rendered[baseInkIdx] || null;
    if (framesIdx >= 0) fc = rendered[framesIdx] || null;
    if (framesInkIdx >= 0) preFramesInkCanvas = rendered[framesInkIdx] || null;
  } else {
    canvas = await renderVisualLayer(session, an, { dropItemSet: baseDrop, keepItemSet: null, removeGlyphSet: null, scale: effScale, transparent: true });
  }

  try {
  if (canvas && canvas.width > 0 && canvas.height > 0) {
    const ctx = canvas.getContext('2d');
    let imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let rgba = imgData.data;
    const w = canvas.width, h = canvas.height;
    const paperRgb = detectPaperColor(rgba, w, h) || (png1 && png1.paperRgb) || null;
    png1 = null;
    const sx = w / pageW, sy = h / pageH;
    const eraseRects = matched.map((m) => m.enc && m.enc.pixelEraseRect).filter(Boolean);
    // open paper becomes transparent (never inside a picture: pictures framed by paper are not protected)
    const protPx = plan.base.objs.filter((o) => o.kind === 'image' && !paperFramed(rgba, w, h, sx, sy, o.b, paperRgb))
      .map((o) => ({ x0: o.b.x0 * sx, y0: o.b.y0 * sy, x1: o.b.x1 * sx, y1: o.b.y1 * sy }));
    if (paperRgb) {
      if (preBaseInkCanvas) { applyInkCanvas(preBaseInkCanvas, maskedBase, pageW, pageH); preBaseInkCanvas = null; }
      else await setImageInk(session, an, plan.base.objs, pageW, pageH, renderVisualLayer);
    } else if (preBaseInkCanvas) {
      preBaseInkCanvas.width = 0; preBaseInkCanvas.height = 0; preBaseInkCanvas = null;
    }
    // Phase 2 (Level 1.5): offload heavy pixel flood-fill + shape splitting + PNG encoding to CPU core #2
    const workerBase = canUseStoryPixelWorker()
      ? await runPixelLayerInWorker({
        task: 'processBase', rgba, w, h, pageW, pageH, pageArea, paperRgb, protPx, eraseRects, planLayer: plan.base, quality,
      })
      : null;
    if (workerBase) {
      if (workerBase.isFullBackdrop) {
        ghostBlock = {
          id: newId('b'), kind: 'inserted', x: 0, y: 0, s: 1, bw: pageW, bh: pageH,
          parts: [], free: true, behind: true, _cleanBg: true, _ghostBg: true,
          inserted: { type: 'image', imgId: putImage(workerBase.backdropDataUrl) },
        };
        outBlocks.push(ghostBlock);
      } else {
        for (const isl of workerBase.islands) {
          const { dataUrl, place, ...rest } = isl;
          pieces.push({ ...rest, ...(place || {}), imgId: putImage(dataUrl) });
        }
        segA = workerBase.seg;
        islA = workerBase.islands.map(({ dataUrl: _u, place: _p, ...rest }) => rest);
      }
    } else {
      if (!rgba.byteLength) { imgData = ctx.getImageData(0, 0, w, h); rgba = imgData.data; }
      for (const er of eraseRects) {
        const x0 = Math.max(0, Math.floor((er.x0 + 1) * sx)), x1 = Math.min(w, Math.ceil((er.x1 - 1) * sx));
        const y0 = Math.max(0, Math.floor((er.y0 + 1) * sy)), y1 = Math.min(h, Math.ceil((er.y1 - 1) * sy));
        for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
          const p = (py * w + px) * 4; rgba[p] = 255; rgba[p + 1] = 255; rgba[p + 2] = 255; rgba[p + 3] = 255;
        }
      }
      if (paperRgb) {
        const alpha0 = new Uint8Array(w * h);
        for (let p = 0; p < w * h; p++) alpha0[p] = rgba[p * 4 + 3];
        makeExteriorPaperTransparent(rgba, w, h, paperRgb, protPx);
        await breathe();
        keepShapesOpaque(rgba, w, h, pageW, pageH, plan.base.objs, alpha0, paperRgb);
        await breathe();
      }
      const seg = splitPieces(rgba, w, h, pageW, pageH, plan.base);
      await breathe();
      const isFullBackdrop = !paperRgb || seg.islands.some((isl) => isl.area >= pageArea * 0.68);
      if (isFullBackdrop) {
        ctx.putImageData(imgData, 0, 0);
        ctx.save(); ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = paperRgb ? `rgb(${paperRgb.map((v) => Math.round(v)).join(',')})` : '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
        const bgUrl = await canvasToDataUrlAsync(canvas, 'image/jpeg', paperRgb ? 0.92 : 0.90);
        ghostBlock = {
          id: newId('b'), kind: 'inserted', x: 0, y: 0, s: 1, bw: pageW, bh: pageH,
          parts: [], free: true, behind: true, _cleanBg: true, _ghostBg: true,
          inserted: { type: 'image', imgId: putImage(bgUrl) },
        };
        outBlocks.push(ghostBlock);
      } else {
        for (let i = 0; i < seg.islands.length; i++) {
          const isl = seg.islands[i];
          const url = await cropIslandPngDataUrlAsync(rgba, w, h, pageW, pageH, seg, isl, undefined, { jpegQuality: quality });
          pieces.push({ ...isl, ...islandCropPlace(isl, w, h, pageW, pageH), imgId: putImage(url) });
          if ((i & 1) === 1) await breathe();
        }
        segA = seg; islA = seg.islands;
      }
    }
    canvas.width = 0; canvas.height = 0;
  }
  png1 = null;
  if (hasFrames) {
    if (!fc && !batchRenderer) {
      fc = await renderVisualLayer(session, an, { dropItemSet: null, keepItemSet: plan.frameItems, removeGlyphSet: null, scale: effScale, transparent: true });
    }
    if (fc && fc.width > 0 && fc.height > 0) {
      let rgba = fc.getContext('2d').getImageData(0, 0, fc.width, fc.height).data;
      if (preFramesInkCanvas) { applyInkCanvas(preFramesInkCanvas, maskedFrames, pageW, pageH); preFramesInkCanvas = null; }
      else await setImageInk(session, an, plan.frames.objs, pageW, pageH, renderVisualLayer);
      const workerFrames = canUseStoryPixelWorker()
        ? await runPixelLayerInWorker({
          task: 'processFrames', rgba, w: fc.width, h: fc.height, pageW, pageH, planLayer: plan.frames, quality,
        })
        : null;
      if (workerFrames) {
        for (const isl of workerFrames.islands) {
          const { dataUrl, place, ...rest } = isl;
          pieces.push({ ...rest, ...(place || {}), isFrame: true, imgId: putImage(dataUrl) });
        }
        const fIslands = workerFrames.islands.map(({ dataUrl: _u, place: _p, ...rest }) => rest);
        stackPieces(segA, workerFrames.seg, islA, fIslands).forEach((z, k) => { if (pieces[k]) pieces[k].maxOp = z; });
      } else {
        if (!rgba.byteLength) rgba = fc.getContext('2d').getImageData(0, 0, fc.width, fc.height).data;
        const seg = splitPieces(rgba, fc.width, fc.height, pageW, pageH, plan.frames);
        await breathe();
        for (let i = 0; i < seg.islands.length; i++) {
          const isl = seg.islands[i];
          const url = await cropIslandPngDataUrlAsync(rgba, fc.width, fc.height, pageW, pageH, seg, isl, undefined, { jpegQuality: quality });
          pieces.push({ ...isl, ...islandCropPlace(isl, fc.width, fc.height, pageW, pageH), isFrame: true, imgId: putImage(url) });
          if ((i & 1) === 1) await breathe();
        }
        stackPieces(segA, seg, islA, seg.islands).forEach((z, k) => { if (pieces[k]) pieces[k].maxOp = z; });
      }
      fc.width = 0; fc.height = 0;
    }
  }
  } finally {
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    if (fc) { fc.width = 0; fc.height = 0; }
    if (preBaseInkCanvas) { preBaseInkCanvas.width = 0; preBaseInkCanvas.height = 0; }
    if (preFramesInkCanvas) { preFramesInkCanvas.width = 0; preFramesInkCanvas.height = 0; }
  }

  // Step 4: picture pieces below, every text on top as its own block
  const safeWm = getSafeWatermarkGlyphSet(session, page.srcIndex, session && session._safeWmSigs);
  const entries = [];
  for (const m of matched) {
    const te = await buildTextEntry(m.group, m.enc, page, pieces.length > 0);
    if (te && te.block && Array.isArray(m.group.glyphs) && m.group.glyphs.length) {
      const gIdx = (g) => g.idx ?? (g.raw && g.raw.idx);
      const isSafe = safeWm.size && m.group.glyphs.every((g) => safeWm.has(gIdx(g)));
      if (isSafe || (an.wmGlyphSet && an.wmGlyphSet.size && m.group.glyphs.every((g) => an.wmGlyphSet.has(gIdx(g))))) {
        te.block.behind = true; te.block.watermark = true; te.block.free = true; if (isSafe) te.block._safeWatermark = true;
        if (te.block.inserted) te.block.inserted.pageClip = { bx: te.block.x, by: te.block.y, bw: te.block.bw, bh: te.block.bh, rot: te.block.rot || 0, pw: pageW, ph: pageH };
      }
    }
    entries.push(te);
  }
  resolveVerticalTextOverlaps(entries, pageH);
  const { visualBlocks, textBlocks, orderedStoryBlocks } = buildStoryBlocks(pieces, entries, page);

  if (typeof shouldCommit === 'function' && !shouldCommit()) {
    for (const g of groups) delete g._recs;
    return { converted: false, aborted: true, textCount: 0, tableCount: 0, bubbleCount: 0, visualCount: 0 };
  }
  const existingAutoPads = Array.isArray(page.blocks) ? page.blocks.filter((b) => b && b._autoPadFill) : [];
  let autoPadBlocks = existingAutoPads;
  if (!autoPadBlocks.length && page._pendingAutoPad) {
    const pad = page._pendingAutoPad;
    const vec = detectVectorSolidPad(an, pad);
    if (vec) {
      autoPadBlocks = buildAutoPadBlocks(pad, vec.hex, pad.batchId, vec.span);
      delete page._pendingAutoPad;
    }
  }
  page.blocks = [...autoPadBlocks, ...outBlocks, ...orderedStoryBlocks];
  page.erase = [{ x: 0, y: 0, w: pageW, h: pageH, mode: 'white', storyBaseWipe: true, ...(ghostBlock ? { cleanBgId: ghostBlock.id } : {}) }];
  page.deleted = [];
  page._storyConverted = true;
  page.version = (page.version || 0) + 1;
  page.initial = snapshotPage(page);

  for (const g of groups) delete g._recs;
  return { converted: true, textCount: textBlocks.length, tableCount: 0, bubbleCount, visualCount: visualBlocks.length };
  } finally {
    if (batchRenderer) batchRenderer.dispose();
  }
}

// a picture whose own border is open paper is not protected from the paper flood
function paperFramed(rgba, w, h, sx, sy, b, paperRgb) {
  if (!paperRgb) return false;
  const bx0 = Math.max(0, Math.floor(b.x0 * sx) + 1), bx1 = Math.min(w - 1, Math.ceil(b.x1 * sx) - 1);
  const by0 = Math.max(0, Math.floor(b.y0 * sy) + 1), by1 = Math.min(h - 1, Math.ceil(b.y1 * sy) - 1);
  if (bx1 <= bx0 + 2 || by1 <= by0 + 2) return false;
  let tot = 0, paper = 0;
  for (let t = 0; t < 8; t++) {
    const px = Math.round(bx0 + ((bx1 - bx0) * (t + 0.5)) / 8), py = Math.round(by0 + ((by1 - by0) * (t + 0.5)) / 8);
    for (const [qx, qy] of [[px, by0], [px, by1], [bx0, py], [bx1, py]]) {
      const p = (qy * w + qx) * 4; tot++;
      if (rgba[p + 3] < 32 || Math.abs(rgba[p] - paperRgb[0]) + Math.abs(rgba[p + 1] - paperRgb[1]) + Math.abs(rgba[p + 2] - paperRgb[2]) <= 26) paper++;
    }
  }
  return tot > 0 && paper / tot >= 0.65;
}

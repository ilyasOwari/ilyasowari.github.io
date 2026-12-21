// 4-way cross split, glyph-snapped line split, and draw-a-box separation helpers for areaOps.
import { newId, partRect, recalcBlock, blockRect, findBlock } from './blockOps.js';
import { rectsOverlap } from '../core/geometry.js';
import { srcIndexOf, isForeign } from './blockState.js';
import { purgePartOutside } from './partTextPurge.js';
import { blockInk, snapCut, snapGlyphCutX } from '../core/cutSnap.js';
import {
  SPLIT_WORD_THRESHOLD,
  extractBlockWords,
  snapBoxRectByWords,
  partitionPartWordsForBox,
  partitionPartWordsForRegions,
} from '../core/boxSplitText.js';

export function interRect(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  return x2 - x > 0.5 && y2 - y > 0.5 ? { x, y, w: x2 - x, h: y2 - y } : null;
}

export const containsRect = (o, i) => (
  i.x >= o.x - 0.3 && i.y >= o.y - 0.3
  && i.x + i.w <= o.x + o.w + 0.3 && i.y + i.h <= o.y + o.h + 0.3
);

export function recalcBlockKeepOrigin(b) {
  if (!b || !b.parts || !b.parts.length) return b;
  const s = b.s || 1;
  const minDx = Math.min(...b.parts.map((p) => p.dx));
  const minDy = Math.min(...b.parts.map((p) => p.dy));
  if (minDx > 0.01 || minDy > 0.01) {
    b.parts.forEach((p) => { p.dx -= minDx; p.dy -= minDy; });
    b.x += minDx * s;
    b.y += minDy * s;
  }
  return recalcBlock(b);
}

export function makeSubPart(an, b, p, d, qPage, forCreated, purgeOpts = null) {
  const bs = b.s || 1, sc = p.sc || 1;
  const baseOx = p.clip ? p.clip.x : p.src.x;
  const baseOy = p.clip ? p.clip.y : p.src.y;
  const kX = p.dw / d.w, kY = p.dh / d.h;
  const win = {
    x: baseOx + (qPage.x - d.x) * kX,
    y: baseOy + (qPage.y - d.y) * kY,
    w: qPage.w * kX,
    h: qPage.h * kY,
  };
  const cp = structuredClone(p);
  cp.id = newId('p');
  cp.cut = true;
  cp.erase = (p.erase || []).filter((e) => rectsOverlap(e, win));
  purgePartOutside(an, cp, { x: baseOx, y: baseOy, w: p.dw, h: p.dh }, win, purgeOpts);
  if (p.edit && p.obj === 'text' && !(p.keep && p.keep.length)) {
    const hasRuns = cp.edit && cp.edit.runs && cp.edit.runs.some((r) => (r.text || '').trim());
    const hasGlyph = Array.isArray(cp.keepG) && cp.keepG.length > 0;
    if (!hasRuns && !hasGlyph) return null;
  }
  if (!p.edit && !p.nine && !p.clip) {
    cp.src = { ...win };
    if (cp.full) cp.full = { ...win };
  } else if (p.obj === 'text' && !(p.keep && p.keep.length)) {
    cp.src = { ...win };
    if (cp.full) cp.full = { ...win };
    delete cp.clip;
    if (cp.edit) { delete cp.edit.delta; delete cp.edit.deltaX; delete cp.edit.deltaLeft; }
  } else {
    cp.clip = { ...win };
  }
  cp.dw = win.w; cp.dh = win.h;
  if (forCreated) { cp.dx = qPage.x; cp.dy = qPage.y; cp.sc = bs * sc; }
  else { cp.dx = p.dx + (qPage.x - d.x) / bs; cp.dy = p.dy + (qPage.y - d.y) / bs; }
  return cp;
}

function buildStandaloneBlock(srcBlock, parts) {
  if (!parts || !parts.length) return null;
  const minX = Math.min(...parts.map((pt) => pt.dx));
  const minY = Math.min(...parts.map((pt) => pt.dy));
  for (const pt of parts) { pt.dx -= minX; pt.dy -= minY; }
  return recalcBlock({
    id: newId('b'),
    kind: srcBlock.kind || parts[0].kind,
    x: minX,
    y: minY,
    s: 1,
    bw: 0,
    bh: 0,
    parts,
    ...(isForeign(srcBlock) ? { from: srcBlock.from } : {}),
  });
}

function splitPartsIntoRegions(page, session, b, regions) {
  const si = srcIndexOf(page, b);
  const an = session && session.analysis && si !== null && si !== undefined ? session.analysis(si) : null;
  const buckets = regions.map(() => []);
  for (const p of b.parts) {
    if (!p.src) continue;
    const d = partRect(b, p);
    const wordParts = partitionPartWordsForRegions(an, b, p, regions);
    for (let ri = 0; ri < regions.length; ri++) {
      const wp = wordParts[ri];
      let q = interRect(d, regions[ri]);
      if (wp && wp.ownedWords && wp.ownedWords.length) {
        let qx0 = q ? q.x : Infinity, qy0 = q ? q.y : Infinity;
        let qx1 = q ? q.x + q.w : -Infinity, qy1 = q ? q.y + q.h : -Infinity;
        let expanded = false;
        for (const w of wp.ownedWords) {
          const wx0 = Math.max(d.x, w.pageBox.x0 - 0.5);
          const wy0 = Math.max(d.y, w.pageBox.y0 - 0.5);
          const wx1 = Math.min(d.x + d.w, w.pageBox.x1 + 0.5);
          const wy1 = Math.min(d.y + d.h, w.pageBox.y1 + 0.5);
          if (wx0 < qx0 - 0.2 || wy0 < qy0 - 0.2 || wx1 > qx1 + 0.2 || wy1 > qy1 + 0.2) {
            qx0 = Math.min(qx0, wx0); qy0 = Math.min(qy0, wy0);
            qx1 = Math.max(qx1, wx1); qy1 = Math.max(qy1, wy1);
            expanded = true;
          }
        }
        if (expanded && qx1 - qx0 > 0.5 && qy1 - qy0 > 0.5) {
          q = { x: qx0, y: qy0, w: qx1 - qx0, h: qy1 - qy0 };
        }
      }
      if (!q || q.w <= 0.5 || q.h <= 0.5) continue;
      if (containsRect(q, d) && (!wp || !wp.dropSet || wp.dropSet.size === 0)) {
        buckets[ri].push({ ...structuredClone(p), dx: d.x, dy: d.y, sc: (b.s || 1) * (p.sc || 1) });
      } else {
        const purgeOpts = wp && wp.keepSet
          ? { keepSet: wp.keepSet, dropSet: wp.dropSet, wordThreshold: SPLIT_WORD_THRESHOLD }
          : {};
        const sub = makeSubPart(an, b, p, d, q, true, purgeOpts);
        if (sub) buckets[ri].push(sub);
      }
    }
  }
  return buckets.filter((pts) => pts.length > 0);
}

function replaceBlockWithPieces(page, srcBlock, buckets, preferFirstKeep = true) {
  if (!buckets.length) return [];
  const createdIds = [];
  if (preferFirstKeep) {
    const first = buckets[0];
    const minX = Math.min(...first.map((pt) => pt.dx));
    const minY = Math.min(...first.map((pt) => pt.dy));
    const bs = 1;
    srcBlock.x = minX; srcBlock.y = minY; srcBlock.s = bs;
    srcBlock.parts = first.map((pt) => ({ ...pt, dx: pt.dx - minX, dy: pt.dy - minY }));
    recalcBlock(srcBlock);
    createdIds.push(srcBlock.id);
    for (let k = 1; k < buckets.length; k++) {
      const nb = buildStandaloneBlock(srcBlock, buckets[k]);
      if (nb) { page.blocks.push(nb); createdIds.push(nb.id); }
    }
    return createdIds;
  }
  const idx = page.blocks.indexOf(srcBlock);
  if (idx >= 0) page.blocks.splice(idx, 1);
  for (const pts of buckets) {
    const nb = buildStandaloneBlock(srcBlock, pts);
    if (nb) { page.blocks.push(nb); createdIds.push(nb.id); }
  }
  return createdIds;
}

/**
 * 4-way cross split (`┼`): one click cuts both horizontally and vertically,
 * snapping to mid-gap vertically and glyph boundaries horizontally when mid-line.
 */
export function splitCrossArea(page, spec, session = null) {
  const cutX = spec.cutX, cutY = spec.cutY;
  const candidates = spec.blockId
    ? [findBlock(page, spec.blockId)].filter(Boolean)
    : (page.blocks || []).filter((b) => {
      if (!b || b._cleanBg || b._ghostBg || !Array.isArray(b.parts) || !b.parts.some((p) => p.src)) return false;
      const r = blockRect(b);
      return cutX > r.x + 1 && cutX < r.x + r.w - 1 && cutY > r.y + 1 && cutY < r.y + r.h - 1;
    });
  if (!candidates.length) return { ok: false, reason: 'nothingHere' };

  const allNewIds = [];
  for (const b of candidates) {
    if (!Array.isArray(b.parts) || !b.parts.some((p) => p.src)) continue;
    const R = blockRect(b);
    const ink = session ? blockInk(session, page, b, { textOnly: true }) : [];
    const cy = Math.max(R.y + 1, Math.min(R.y + R.h - 1, snapCut(ink, 'h', cutY, R.x, R.x + R.w, R.y + 1, R.y + R.h - 1)));
    const cx = Math.max(R.x + 1, Math.min(R.x + R.w - 1, snapGlyphCutX(ink, cutX, R.y, R.y + R.h, R.x + 1, R.x + R.w - 1, { focusY: cutY })));
    const quads = [
      { x: R.x, y: R.y, w: cx - R.x, h: cy - R.y },
      { x: cx, y: R.y, w: R.x + R.w - cx, h: cy - R.y },
      { x: R.x, y: cy, w: cx - R.x, h: R.y + R.h - cy },
      { x: cx, y: cy, w: R.x + R.w - cx, h: R.y + R.h - cy },
    ].filter((q) => q.w > 1 && q.h > 1);
    if (quads.length < 2) continue;
    const buckets = splitPartsIntoRegions(page, session, b, quads);
    if (buckets.length < 2) continue;
    allNewIds.push(...replaceBlockWithPieces(page, b, buckets, true));
  }
  if (!allNewIds.length) return { ok: false, reason: 'nothingHere' };
  return { ok: true, newIds: allNewIds };
}

function splitPartsForBoxSelection(page, session, b, rawSel, sel, strips) {
  const si = srcIndexOf(page, b);
  const an = session && session.analysis && si !== null && si !== undefined ? session.analysis(si) : null;
  const regions = [sel, ...strips];
  const buckets = regions.map(() => []);
  for (const p of b.parts) {
    if (!p.src) continue;
    const d = partRect(b, p);
    const wordParts = partitionPartWordsForBox(an, b, p, rawSel, strips, SPLIT_WORD_THRESHOLD);
    for (let ri = 0; ri < regions.length; ri++) {
      const wp = wordParts[ri];
      let q = interRect(d, regions[ri]);
      // On staggered/indented text lines, a whole word owned by this bucket (>=50%)
      // may poke slightly beyond the straight cut edge: expand q cleanly around the
      // owned whole words (non-owned words in that zone are suppressed by dropSet).
      if (wp && wp.ownedWords && wp.ownedWords.length) {
        let qx0 = q ? q.x : Infinity, qy0 = q ? q.y : Infinity;
        let qx1 = q ? q.x + q.w : -Infinity, qy1 = q ? q.y + q.h : -Infinity;
        let expanded = false;
        for (const w of wp.ownedWords) {
          const wx0 = Math.max(d.x, w.pageBox.x0 - 0.5);
          const wy0 = Math.max(d.y, w.pageBox.y0 - 0.5);
          const wx1 = Math.min(d.x + d.w, w.pageBox.x1 + 0.5);
          const wy1 = Math.min(d.y + d.h, w.pageBox.y1 + 0.5);
          if (wx0 < qx0 - 0.2 || wy0 < qy0 - 0.2 || wx1 > qx1 + 0.2 || wy1 > qy1 + 0.2) {
            qx0 = Math.min(qx0, wx0); qy0 = Math.min(qy0, wy0);
            qx1 = Math.max(qx1, wx1); qy1 = Math.max(qy1, wy1);
            expanded = true;
          }
        }
        if (expanded && qx1 - qx0 > 0.5 && qy1 - qy0 > 0.5) {
          q = { x: qx0, y: qy0, w: qx1 - qx0, h: qy1 - qy0 };
        }
      }
      if (!q || q.w <= 0.5 || q.h <= 0.5) continue;
      if (containsRect(q, d) && (!wp || !wp.dropSet || wp.dropSet.size === 0)) {
        buckets[ri].push({ ...structuredClone(p), dx: d.x, dy: d.y, sc: (b.s || 1) * (p.sc || 1) });
      } else {
        const baseOx = p.clip ? p.clip.x : p.src.x, baseOy = p.clip ? p.clip.y : p.src.y;
        const kX = p.dw / Math.max(1e-4, d.w), kY = p.dh / Math.max(1e-4, d.h);
        const rawSrcBox = {
          x0: baseOx + (rawSel.x - d.x) * kX,
          y0: baseOy + (rawSel.y - d.y) * kY,
          x1: baseOx + (rawSel.x + rawSel.w - d.x) * kX,
          y1: baseOy + (rawSel.y + rawSel.h - d.y) * kY,
        };
        const purgeOpts = wp && wp.keepSet
          ? {
            keepSet: wp.keepSet,
            dropSet: wp.dropSet,
            wordThreshold: SPLIT_WORD_THRESHOLD,
            ...(ri === 0 ? { rawBox: rawSrcBox } : { excludeRawBox: rawSrcBox }),
          }
          : {
            wordThreshold: SPLIT_WORD_THRESHOLD,
            ...(ri === 0 ? { rawBox: rawSrcBox } : { excludeRawBox: rawSrcBox }),
          };
        const sub = makeSubPart(an, b, p, d, q, true, purgeOpts);
        if (sub) buckets[ri].push(sub);
      }
    }
  }
  return {
    selParts: buckets[0],
    surrBuckets: buckets.slice(1).filter((pts) => pts.length > 0),
  };
}

/**
 * Draw-a-box separation: extracts the selected interior into its own block while
 * splitting intersected surroundings cleanly into 2–4 disjoint standalone blocks.
 * Uses 50% word-level ownership (Stage 1 collision-safe edge snap + Stage 2 per-glyph
 * whole-word assignment) so staggered lines never slice letters in half.
 */
export function splitBoxArea(page, box, session = null) {
  const onlyBlk = box.blockId ? findBlock(page, box.blockId) : null;
  const candList = onlyBlk ? [onlyBlk] : (page.blocks || []).slice();
  const hits = [];
  for (const b of candList) {
    if (!b || b._cleanBg || b._ghostBg || !Array.isArray(b.parts) || !b.parts.length) continue;
    const R = blockRect(b);
    const i = interRect(R, box);
    if (i && b.parts.some((p) => p.src)) hits.push({ b, R, i });
  }
  if (!hits.length) return { ok: false, reason: 'nothingHere' };

  const extractedIds = [];
  const surroundingIds = [];
  for (const { b, R, i } of hits) {
    if (containsRect(i, R)) { extractedIds.push(b.id); continue; }
    const words = session ? extractBlockWords(session, page, b) : [];
    const sel = words.length ? snapBoxRectByWords(R, i, words, SPLIT_WORD_THRESHOLD) : { ...i };

    const strips = [];
    if (sel.y > R.y + 0.5) strips.push({ x: R.x, y: R.y, w: R.w, h: sel.y - R.y });
    if (sel.y + sel.h < R.y + R.h - 0.5) strips.push({ x: R.x, y: sel.y + sel.h, w: R.w, h: R.y + R.h - sel.y - sel.h });
    if (sel.x > R.x + 0.5) strips.push({ x: R.x, y: sel.y, w: sel.x - R.x, h: sel.h });
    if (sel.x + sel.w < R.x + R.w - 0.5) strips.push({ x: sel.x + sel.w, y: sel.y, w: R.x + R.w - sel.x - sel.w, h: sel.h });

    const { selParts, surrBuckets } = splitPartsForBoxSelection(page, session, b, i, sel, strips);
    if (!selParts.length) continue;

    // Keep first surrounding piece in `b` if any exist, create separate blocks for remaining strips and extracted block
    if (surrBuckets.length) {
      surroundingIds.push(...replaceBlockWithPieces(page, b, surrBuckets, true));
      const extBlk = buildStandaloneBlock(b, selParts);
      if (extBlk) { page.blocks.push(extBlk); extractedIds.push(extBlk.id); }
    } else {
      extractedIds.push(...replaceBlockWithPieces(page, b, [selParts], true));
    }
  }
  if (!extractedIds.length) return { ok: false, reason: 'nothingHere' };
  return { ok: true, newIds: extractedIds, extractedId: extractedIds[0], surroundingIds };
}

/**
 * When a standard rectangular split cuts vertically mid-line across a block,
 * snap its cut x-boundary to the nearest clean glyph boundary before partitioning.
 */
export function refineVerticalCutRect(page, rect, session = null) {
  if (!rect || !session || rect.boxSeparate || rect.mode === 'cross') return rect;
  for (const b of page.blocks || []) {
    if (!b || !Array.isArray(b.parts) || !b.parts.some((p) => p.src)) continue;
    const R = blockRect(b);
    const fullV = rect.y <= R.y + 0.5 && rect.y + rect.h >= R.y + R.h - 0.5;
    if (!fullV) continue;
    const ink = blockInk(session, page, b, { textOnly: true });
    const leftEdgeCut = rect.x > R.x + 0.5 && rect.x < R.x + R.w - 0.5 && rect.x + rect.w >= R.x + R.w - 0.5;
    const rightEdgeCut = rect.x <= R.x + 0.5 && rect.x + rect.w > R.x + 0.5 && rect.x + rect.w < R.x + R.w - 0.5;
    if (leftEdgeCut) {
      const nx = snapGlyphCutX(ink, rect.x, R.y, R.y + R.h, R.x + 1, R.x + R.w - 1, { focusY: rect.clickY });
      return { ...rect, x: nx, w: rect.x + rect.w - nx };
    }
    if (rightEdgeCut) {
      const rx = rect.x + rect.w;
      const nx = snapGlyphCutX(ink, rx, R.y, R.y + R.h, R.x + 1, R.x + R.w - 1, { focusY: rect.clickY });
      return { ...rect, w: nx - rect.x };
    }
  }
  return rect;
}

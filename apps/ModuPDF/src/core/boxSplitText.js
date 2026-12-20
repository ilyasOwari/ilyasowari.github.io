// Smart 50% word-level text ownership and collision-safe edge snapping for "Seçerek Böl" (splitBoxArea).
// Ensures words/lines are never sliced in half even on staggered/indented multi-line layouts,
// without turning blocks into non-rectangular polygons.
import { partDestRect, srcIndexOf } from '../model/blockState.js';

export const SPLIT_WORD_THRESHOLD = 0.5;

export function overlapArea(a, b) {
  const x0 = Math.max(a.x0, b.x0), y0 = Math.max(a.y0, b.y0);
  const x1 = Math.min(a.x1, b.x1), y1 = Math.min(a.y1, b.y1);
  return (x1 > x0 && y1 > y0) ? (x1 - x0) * (y1 - y0) : 0;
}

export function rectToBox(r) {
  return { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
}

export function overlapRatio(wordBox, rect) {
  const area = Math.max(1e-4, (wordBox.x1 - wordBox.x0) * (wordBox.y1 - wordBox.y0));
  return overlapArea(wordBox, rectToBox(rect)) / area;
}

function groupLineGlyphsIntoWords(allLineGlyphs, inPart) {
  const ordered = allLineGlyphs
    .filter((g) => g && g.b)
    .slice()
    .sort((a, b) => a.b.x0 - b.b.x0 || a.b.x1 - b.b.x1);
  const liveOnly = ordered.filter((g) => !g.space && (g.uni || '').trim() && inPart(g));
  if (!liveOnly.length) return [];
  const avgH = liveOnly.reduce((acc, g) => acc + Math.max(4, g.b.y1 - g.b.y0), 0) / liveOnly.length;
  const gapLim = Math.max(1.6, avgH * 0.16);
  const words = [];
  let cur = [];
  let sawSpace = false;
  for (const g of ordered) {
    const isSpace = !!g.space || !(g.uni || '').trim();
    if (isSpace) {
      if (cur.length) sawSpace = true;
      continue;
    }
    if (!inPart(g)) continue;
    if (cur.length) {
      const prev = cur[cur.length - 1];
      if (sawSpace || (g.b.x0 - prev.b.x1 > gapLim)) {
        words.push(cur);
        cur = [g];
      } else {
        cur.push(g);
      }
      sawSpace = false;
    } else {
      cur.push(g);
      sawSpace = false;
    }
  }
  if (cur.length) words.push(cur);
  return words;
}

/**
 * Extract word boxes (in both source and page coordinates) with their glyph indices for a single part.
 */
export function extractPartWords(an, b, p) {
  if (!an || !an.seg || !Array.isArray(an.seg.textAtoms) || !p || !p.src) return [];
  const d = partDestRect(b, p);
  const ox = p.clip ? p.clip.x : p.src.x;
  const oy = p.clip ? p.clip.y : p.src.y;
  const kx = d.w / Math.max(1e-4, p.dw);
  const ky = d.h / Math.max(1e-4, p.dh);
  const mapBox = (bx) => ({
    x0: d.x + (bx.x0 - ox) * kx,
    y0: d.y + (bx.y0 - oy) * ky,
    x1: d.x + (bx.x1 - ox) * kx,
    y1: d.y + (bx.y1 - oy) * ky,
  });
  const keepSet = Array.isArray(p.keepG) && p.keepG.length ? new Set(p.keepG) : null;
  const rmSet = new Set([...(p.removedG || []), ...((p.edit && p.edit.removeGlyphs) || [])]);
  const inPart = (g) => {
    if (!g || !g.b || rmSet.has(g.idx)) return false;
    if (keepSet && !keepSet.has(g.idx)) return false;
    const cx = (g.b.x0 + g.b.x1) * 0.5, cy = (g.b.y0 + g.b.y1) * 0.5;
    return cx >= ox - 1 && cx <= ox + p.dw + 1 && cy >= oy - 1 && cy <= oy + p.dh + 1;
  };

  const out = [];
  for (const line of an.seg.textAtoms) {
    if (!line || !Array.isArray(line.glyphs)) continue;
    const wordGroups = groupLineGlyphsIntoWords(line.glyphs, inPart);
    if (!wordGroups.length) continue;
    for (const grp of wordGroups) {
      const srcBox = {
        x0: Math.min(...grp.map((g) => g.b.x0)),
        y0: Math.min(...grp.map((g) => g.b.y0)),
        x1: Math.max(...grp.map((g) => g.b.x1)),
        y1: Math.max(...grp.map((g) => g.b.y1)),
      };
      out.push({
        glyphIds: grp.map((g) => g.idx),
        srcBox,
        pageBox: mapBox(srcBox),
      });
    }
  }
  return out;
}

export function extractBlockWords(session, page, b) {
  if (!session || !page || !b || !Array.isArray(b.parts)) return [];
  const si = srcIndexOf(page, b);
  if (si === null || si === undefined || typeof session.analysis !== 'function') return [];
  let an = null;
  try { an = session.analysis(si); } catch { return []; }
  if (!an) return [];
  const words = [];
  for (const p of b.parts) {
    if (!p.src) continue;
    words.push(...extractPartWords(an, b, p));
  }
  return words;
}

function hitsAny(box, list, pad = 0.1) {
  for (const w of list) {
    const wb = w.pageBox;
    if (box.x0 < wb.x1 - pad && box.x1 > wb.x0 + pad && box.y0 < wb.y1 - pad && box.y1 > wb.y0 + pad) return true;
  }
  return false;
}

/**
 * Stage 1: Adjust a drawn box's 4 edges using the >=50% word inclusion threshold
 * ONLY where moving a straight edge stays collision-free with outside/inside words.
 * When lines are staggered and a straight move would collide, keep the edge clean
 * and let Stage 2's per-word glyph ownership partition whole words cleanly.
 */
export function snapBoxRectByWords(R, rawSel, words, threshold = SPLIT_WORD_THRESHOLD) {
  if (!words || !words.length) return { ...rawSel };
  const inside = [];
  const outside = [];
  for (const w of words) {
    if (overlapRatio(w.pageBox, rawSel) >= threshold) inside.push(w);
    else outside.push(w);
  }
  let x0 = rawSel.x, y0 = rawSel.y, x1 = rawSel.x + rawSel.w, y1 = rawSel.y + rawSel.h;
  const pad = 0.6;
  const clampX = (v) => Math.max(R.x, Math.min(R.x + R.w, v));
  const clampY = (v) => Math.max(R.y, Math.min(R.y + R.h, v));

  // 1. Expand edges outward to enclose partially-sticking-out inside words if no outside word blocks the strip
  if (inside.length) {
    const minInX = Math.min(...inside.map((w) => w.pageBox.x0));
    if (minInX < x0 && x0 > R.x + 0.5) {
      const cand = clampX(minInX - pad);
      if (!hitsAny({ x0: cand, y0, x1: x0, y1 }, outside)) x0 = cand;
    }
    const maxInX = Math.max(...inside.map((w) => w.pageBox.x1));
    if (maxInX > x1 && x1 < R.x + R.w - 0.5) {
      const cand = clampX(maxInX + pad);
      if (!hitsAny({ x0: x1, y0, x1: cand, y1 }, outside)) x1 = cand;
    }
    const minInY = Math.min(...inside.map((w) => w.pageBox.y0));
    if (minInY < y0 && y0 > R.y + 0.5) {
      const aboveOut = outside.filter((w) => w.pageBox.y1 <= minInY + 0.5 && w.pageBox.x0 < x1 && w.pageBox.x1 > x0);
      const prevBot = aboveOut.length ? Math.max(...aboveOut.map((w) => w.pageBox.y1)) : null;
      const gap = prevBot !== null ? (minInY - prevBot) : Infinity;
      const targetY0 = (prevBot !== null && gap > 0 && gap <= 36) ? (prevBot + minInY) * 0.5 : (minInY - pad);
      const cand = clampY(targetY0);
      if (!hitsAny({ x0, y0: cand, x1, y1: y0 }, outside)) y0 = cand;
    }
    const maxInY = Math.max(...inside.map((w) => w.pageBox.y1));
    if (maxInY > y1 && y1 < R.y + R.h - 0.5) {
      const belowOut = outside.filter((w) => w.pageBox.y0 >= maxInY - 0.5 && w.pageBox.x0 < x1 && w.pageBox.x1 > x0);
      const nextTop = belowOut.length ? Math.min(...belowOut.map((w) => w.pageBox.y0)) : null;
      const gap = nextTop !== null ? (nextTop - maxInY) : Infinity;
      const targetY1 = (nextTop !== null && gap > 0 && gap <= 36) ? (maxInY + nextTop) * 0.5 : (maxInY + pad);
      const cand = clampY(targetY1);
      if (!hitsAny({ x0, y0: y1, x1, y1: cand }, outside)) y1 = cand;
    }
  }

  // 2. Shrink edges inward past lightly-grazed (<50%) outside words if no inside word sits in that band
  const grazedOut = outside.filter((w) => overlapArea(w.pageBox, { x0, y0, x1, y1 }) > 0.2);
  for (const w of grazedOut) {
    const wb = w.pageBox;
    // Left graze
    if (wb.x0 < x0 && wb.x1 > x0 && wb.x1 + pad < x1 - 2) {
      const cand = clampX(wb.x1 + pad);
      if (!hitsAny({ x0, y0, x1: cand, y1 }, inside)) x0 = cand;
    }
    // Right graze
    if (wb.x1 > x1 && wb.x0 < x1 && wb.x0 - pad > x0 + 2) {
      const cand = clampX(wb.x0 - pad);
      if (!hitsAny({ x0: cand, y0, x1, y1 }, inside)) x1 = cand;
    }
    // Top graze -> snap to midpoint with first inside line below if available
    if (wb.y0 < y0 && wb.y1 > y0 && wb.y1 + pad < y1 - 2) {
      const belowIn = inside.filter((iw) => iw.pageBox.y0 >= wb.y1 - 0.5);
      const nextTop = belowIn.length ? Math.min(...belowIn.map((iw) => iw.pageBox.y0)) : null;
      const target = (nextTop !== null && nextTop - wb.y1 > 0 && nextTop - wb.y1 <= 36) ? (wb.y1 + nextTop) * 0.5 : (wb.y1 + pad);
      const cand = clampY(target);
      if (!hitsAny({ x0, y0, x1, y1: cand }, inside)) y0 = cand;
    }
    // Bottom graze -> snap to midpoint with last inside line above if available
    if (wb.y1 > y1 && wb.y0 < y1 && wb.y0 - pad > y0 + 2) {
      const aboveIn = inside.filter((iw) => iw.pageBox.y1 <= wb.y0 + 0.5);
      const prevBot = aboveIn.length ? Math.max(...aboveIn.map((iw) => iw.pageBox.y1)) : null;
      const target = (prevBot !== null && wb.y0 - prevBot > 0 && wb.y0 - prevBot <= 36) ? (prevBot + wb.y0) * 0.5 : (wb.y0 - pad);
      const cand = clampY(target);
      if (!hitsAny({ x0, y0: cand, x1, y1 }, inside)) y1 = cand;
    }
  }

  if (x1 - x0 < 1 || y1 - y0 < 1) return { ...rawSel };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Stage 2: Partition all words in a part cleanly across [sel, ...strips] so:
 * - Every word with >=50% overlap in rawSel belongs WHOLE to bucket 0 (sel).
 * - Every remaining word belongs WHOLE to the single strip with largest overlap (or nearest strip).
 * - Every bucket gets `{ keepSet, dropSet, ownedWords }` -> zero sliced or duplicated glyphs.
 */
export function partitionPartWordsForBox(an, b, p, rawSel, strips, threshold = SPLIT_WORD_THRESHOLD) {
  const words = extractPartWords(an, b, p);
  const nBuckets = 1 + strips.length;
  const bucketWords = Array.from({ length: nBuckets }, () => []);
  if (!words.length) {
    return bucketWords.map(() => ({ keepSet: null, dropSet: null, ownedWords: [] }));
  }

  for (const w of words) {
    if (overlapRatio(w.pageBox, rawSel) >= threshold) {
      bucketWords[0].push(w);
      continue;
    }
    if (!strips.length) {
      bucketWords[0].push(w);
      continue;
    }
    let bestIdx = 0;
    let bestArea = -1;
    for (let si = 0; si < strips.length; si++) {
      const a = overlapArea(w.pageBox, rectToBox(strips[si]));
      if (a > bestArea) { bestArea = a; bestIdx = si; }
    }
    if (bestArea <= 0) {
      // Fallback: nearest strip to word center
      const wcx = (w.pageBox.x0 + w.pageBox.x1) * 0.5;
      const wcy = (w.pageBox.y0 + w.pageBox.y1) * 0.5;
      let bestDist = Infinity;
      for (let si = 0; si < strips.length; si++) {
        const sr = strips[si];
        const dx = Math.max(sr.x - wcx, 0, wcx - (sr.x + sr.w));
        const dy = Math.max(sr.y - wcy, 0, wcy - (sr.y + sr.h));
        const dist = Math.hypot(dx, dy);
        if (dist < bestDist) { bestDist = dist; bestIdx = si; }
      }
    }
    bucketWords[1 + bestIdx].push(w);
  }

  const allGlyphIds = [];
  for (const w of words) allGlyphIds.push(...w.glyphIds);

  return bucketWords.map((owned) => {
    const keepSet = new Set();
    for (const w of owned) for (const id of w.glyphIds) keepSet.add(id);
    const dropSet = new Set();
    for (const id of allGlyphIds) if (!keepSet.has(id)) dropSet.add(id);
    return { keepSet, dropSet, ownedWords: owned };
  });
}

/**
 * Partition all words in a part across arbitrary disjoint `regions` (e.g. 4-way
 * cross split quadrants): each whole word belongs to the single region with the
 * largest overlap area (falling back to nearest region), so zero letters are sliced.
 */
export function partitionPartWordsForRegions(an, b, p, regions) {
  const words = extractPartWords(an, b, p);
  const bucketWords = (regions || []).map(() => []);
  if (!words.length || !bucketWords.length) {
    return bucketWords.map(() => ({ keepSet: null, dropSet: null, ownedWords: [] }));
  }

  for (const w of words) {
    let bestIdx = 0;
    let bestArea = -1;
    for (let ri = 0; ri < regions.length; ri++) {
      const a = overlapArea(w.pageBox, rectToBox(regions[ri]));
      if (a > bestArea) { bestArea = a; bestIdx = ri; }
    }
    if (bestArea <= 0) {
      const wcx = (w.pageBox.x0 + w.pageBox.x1) * 0.5;
      const wcy = (w.pageBox.y0 + w.pageBox.y1) * 0.5;
      let bestDist = Infinity;
      for (let ri = 0; ri < regions.length; ri++) {
        const sr = regions[ri];
        const dx = Math.max(sr.x - wcx, 0, wcx - (sr.x + sr.w));
        const dy = Math.max(sr.y - wcy, 0, wcy - (sr.y + sr.h));
        const dist = Math.hypot(dx, dy);
        if (dist < bestDist) { bestDist = dist; bestIdx = ri; }
      }
    }
    bucketWords[bestIdx].push(w);
  }

  const allGlyphIds = [];
  for (const w of words) allGlyphIds.push(...w.glyphIds);

  return bucketWords.map((owned) => {
    const keepSet = new Set();
    for (const w of owned) for (const id of w.glyphIds) keepSet.add(id);
    const dropSet = new Set();
    for (const id of allGlyphIds) if (!keepSet.has(id)) dropSet.add(id);
    return { keepSet, dropSet, ownedWords: owned };
  });
}

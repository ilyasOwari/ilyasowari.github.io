// Multi-block alignment and equal spacing distribution on a page (collision-safe).
import { rectsOverlap } from '../core/geometry.js';
import { blockRect, blockRects, collides } from './blockOps.js';
import { detectPageColumnsFromPage, columnForSpan } from '../core/pageColumns.js';

const EPS = 0.05;

function clampTargetToPage(t, page) {
  const r = blockRect(t.b);
  const ox = r.x - t.b.x, oy = r.y - t.b.y;
  const minX = 4 - ox, maxX = page.w - r.w - 4 - ox;
  const minY = 4 - oy, maxY = page.h - r.h - 4 - oy;
  if (r.x < 0 || r.x + r.w > page.w) {
    t.x = maxX >= minX ? Math.max(minX, Math.min(maxX, t.x)) : Math.max(-ox, Math.min(page.w - r.w - ox, t.x));
  }
  if (r.y < 0 || r.y + r.h > page.h) {
    t.y = maxY >= minY ? Math.max(minY, Math.min(maxY, t.y)) : Math.max(-oy, Math.min(page.h - r.h - oy, t.y));
  }
}

function resolveMutualOverlaps(targets, mode, page) {
  const nonFree = targets.filter(({ b }) => !b.free);
  if (nonFree.length < 2) return true;
  const horizAlign = mode === 'left' || mode === 'centerX' || mode === 'right';
  const vertAlign = mode === 'top' || mode === 'middleY' || mode === 'bottom';
  if (!horizAlign && !vertAlign) return true;

  const tryGap = (gap) => {
    const snap = nonFree.map((t) => ({ t, x: t.x, y: t.y }));
    const ordered = nonFree.slice().sort((a, b) => {
      const ra = blockRect(a.b), rb = blockRect(b.b);
      return horizAlign ? (ra.y - rb.y || ra.x - rb.x) : (ra.x - rb.x || ra.y - rb.y);
    });
    const placed = [];
    for (const cur of ordered) {
      for (let guard = 0; guard < ordered.length + 2; guard++) {
        const crs = blockRects(cur.b, { x: cur.x, y: cur.y, s: cur.b.s });
        let hitEdge = null;
        for (const p of placed) {
          const prs = blockRects(p.b, { x: p.x, y: p.y, s: p.b.s });
          if (crs.some((r) => prs.some((q) => rectsOverlap(r, q, EPS)))) {
            const edge = horizAlign
              ? Math.max(...prs.map((q) => q.y + q.h))
              : Math.max(...prs.map((q) => q.x + q.w));
            hitEdge = hitEdge == null ? edge : Math.max(hitEdge, edge);
          }
        }
        if (hitEdge == null) break;
        if (horizAlign) {
          const curTop = Math.min(...crs.map((r) => r.y));
          cur.y += (hitEdge + gap) - curTop;
        } else {
          const curLeft = Math.min(...crs.map((r) => r.x));
          cur.x += (hitEdge + gap) - curLeft;
        }
      }
      placed.push(cur);
    }
    if (horizAlign) {
      const allRects = ordered.flatMap((t) => blockRects(t.b, { x: t.x, y: t.y, s: t.b.s }));
      const maxBot = Math.max(...allRects.map((r) => r.y + r.h));
      const minTop = Math.min(...allRects.map((r) => r.y));
      if (maxBot > page.h - 2) {
        const pull = Math.min(minTop - 2, maxBot - (page.h - 2));
        if (pull > 0) ordered.forEach((t) => { t.y -= pull; });
      }
      const fits = ordered.every((t) => blockRects(t.b, { x: t.x, y: t.y, s: t.b.s }).every((r) => r.y >= -EPS && r.y + r.h <= page.h + EPS));
      if (fits) return true;
    } else {
      const allRects = ordered.flatMap((t) => blockRects(t.b, { x: t.x, y: t.y, s: t.b.s }));
      const maxRight = Math.max(...allRects.map((r) => r.x + r.w));
      const minLeft = Math.min(...allRects.map((r) => r.x));
      if (maxRight > page.w - 2) {
        const pull = Math.min(minLeft - 2, maxRight - (page.w - 2));
        if (pull > 0) ordered.forEach((t) => { t.x -= pull; });
      }
      const fits = ordered.every((t) => blockRects(t.b, { x: t.x, y: t.y, s: t.b.s }).every((r) => r.x >= -EPS && r.x + r.w <= page.w + EPS));
      if (fits) return true;
    }
    snap.forEach(({ t, x, y }) => { t.x = x; t.y = y; });
    return false;
  };

  for (const gap of [6, 2, 0.5]) if (tryGap(gap)) return true;
  return false;
}

function targetRects(t) {
  if (t.bw != null && t.bh != null) {
    const simB = { ...t.b, bw: t.bw, bh: t.bh, parts: [] };
    return blockRects(simB, { x: t.x, y: t.y, s: t.s ?? t.b.s });
  }
  return blockRects(t.b, { x: t.x, y: t.y, s: t.s ?? t.b.s });
}

// If aligned blocks touch non-selected blocks below, push those obstacles cleanly down on the page.
function planPushObstaclesDown(page, targets, set) {
  const nonFreeTargets = targets.filter(({ b }) => !b.free);
  if (!nonFreeTargets.length) return new Map();
  const minTargetTop = Math.min(...nonFreeTargets.flatMap((t) => targetRects(t).map((r) => r.y)));
  const others = (page.blocks || []).filter((b) => !set.has(b.id) && !b.free);
  const pos = new Map(others.map((b) => [b, { x: b.x, y: b.y }]));
  const activeRects = nonFreeTargets.flatMap((t) => targetRects(t));

  for (let pass = 0; pass < others.length + 4; pass++) {
    let movedAny = false;
    const sorted = others.slice().sort((a, b) => pos.get(a).y - pos.get(b).y);
    for (const o of sorted) {
      const p = pos.get(o);
      const ors = blockRects(o, { x: p.x, y: p.y, s: o.s });
      const oTop = Math.min(...ors.map((r) => r.y));
      const blockers = [...activeRects];
      for (const q of sorted) {
        if (q === o) continue;
        const qp = pos.get(q);
        blockers.push(...blockRects(q, { x: qp.x, y: qp.y, s: q.s }));
      }
      let hitBot = null;
      for (const r of ors) {
        for (const q of blockers) {
          if (rectsOverlap(r, q, EPS)) {
            if (oTop < minTargetTop - 4 && q.y <= oTop) continue;
            hitBot = hitBot == null ? q.y + q.h : Math.max(hitBot, q.y + q.h);
          }
        }
      }
      if (hitBot != null) {
        if (o.locked) return null;
        const dy = (hitBot + 6) - oTop;
        if (dy <= 0.1) return null;
        p.y += dy;
        const maxBot = Math.max(...blockRects(o, { x: p.x, y: p.y, s: o.s }).map((r) => r.y + r.h));
        if (maxBot > page.h + EPS) return null;
        movedAny = true;
      }
    }
    if (!movedAny) break;
  }

  // Final verification of all placed non-selected blocks
  const all = [...nonFreeTargets.map((t) => ({ isT: true, t })), ...others.map((o) => ({ isT: false, b: o, ...pos.get(o) }))];
  for (let i = 0; i < all.length; i++) {
    const ra = all[i].isT ? targetRects(all[i].t) : blockRects(all[i].b, all[i]);
    if (ra.some((r) => r.x < -EPS || r.y < -EPS || r.x + r.w > page.w + EPS || r.y + r.h > page.h + EPS)) return null;
    for (let j = i + 1; j < all.length; j++) {
      const rb = all[j].isT ? targetRects(all[j].t) : blockRects(all[j].b, all[j]);
      if (ra.some((r) => rb.some((q) => rectsOverlap(r, q, EPS)))) return null;
    }
  }
  const changed = new Map();
  for (const [b, p] of pos) if (Math.abs(p.y - b.y) > 0.05) changed.set(b, p.y);
  return changed;
}

function validateTargets(page, targets, set) {
  for (const t of targets) {
    const simB = (t.bw != null && t.bh != null) ? { ...t.b, bw: t.bw, bh: t.bh, parts: [] } : t.b;
    if (collides(page, simB, { x: t.x, y: t.y, s: t.s ?? t.b.s }, set)) return false;
  }
  const nonFree = targets.filter(({ b }) => !b.free);
  for (let i = 0; i < nonFree.length; i++) {
    const ra = targetRects(nonFree[i]);
    for (let j = i + 1; j < nonFree.length; j++) {
      const rb = targetRects(nonFree[j]);
      if (ra.some((r) => rb.some((q) => rectsOverlap(r, q, EPS)))) return false;
    }
  }
  return true;
}

function medianVal(arr, def = 0) {
  if (!arr.length) return def;
  const s = arr.slice().sort((a, b) => a - b);
  return s[s.length >> 1];
}

function groupIntoBands(rects, axis) {
  const horiz = axis === 'row';
  const sorted = rects.slice().sort((a, b) => horiz ? ((a.r.y + a.r.h * 0.5) - (b.r.y + b.r.h * 0.5)) : ((a.r.x + a.r.w * 0.5) - (b.r.x + b.r.w * 0.5)));
  const bands = [];
  for (const it of sorted) {
    const c = horiz ? (it.r.y + it.r.h * 0.5) : (it.r.x + it.r.w * 0.5);
    const sz = horiz ? it.r.h : it.r.w;
    const p0 = horiz ? it.r.y : it.r.x;
    const p1 = horiz ? (it.r.y + it.r.h) : (it.r.x + it.r.w);
    const hit = bands.find((bd) => {
      const ov = Math.min(bd.p1, p1) - Math.max(bd.p0, p0);
      return ov >= 0.25 * Math.min(bd.p1 - bd.p0, sz) || Math.abs(bd.avgC - c) <= 0.5 * Math.max(bd.avgSz, sz);
    });
    if (hit) {
      hit.items.push(it);
      hit.p0 = Math.min(hit.p0, p0);
      hit.p1 = Math.max(hit.p1, p1);
      hit.avgC = hit.items.reduce((s, x) => s + (horiz ? x.r.y + x.r.h * 0.5 : x.r.x + x.r.w * 0.5), 0) / hit.items.length;
      hit.avgSz = hit.items.reduce((s, x) => s + (horiz ? x.r.h : x.r.w), 0) / hit.items.length;
    } else {
      bands.push({ items: [it], p0, p1, avgC: c, avgSz: sz });
    }
  }
  for (const bd of bands) bd.items.sort((a, b) => horiz ? (a.r.x - b.r.x) : (a.r.y - b.r.y));
  bands.sort((a, b) => a.p0 - b.p0);
  return bands;
}

function commitTargets(targets, shifts) {
  targets.forEach(({ b, x, y, s, bw, bh }) => {
    b.x = x; b.y = y;
    if (s != null) b.s = s;
    if (bw != null) b.bw = bw;
    if (bh != null) b.bh = bh;
  });
  if (shifts) shifts.forEach((ny, b) => { b.y = ny; });
}

function equalSizeCluster(items) {
  const same = (a, b) => Math.abs(a.r.w - b.r.w) <= 0.18 * Math.max(a.r.w, b.r.w)
    && Math.abs(a.r.h - b.r.h) <= 0.18 * Math.max(a.r.h, b.r.h);
  let best = [];
  for (const a of items) {
    const cl = items.filter((b) => same(a, b));
    if (cl.length > best.length || (cl.length === best.length && best.length
      && cl.reduce((s, x) => s + x.r.w * x.r.h, 0) > best.reduce((s, x) => s + x.r.w * x.r.h, 0))) {
      best = cl;
    }
  }
  return best;
}

function buildEqualizeGridTargets(page, rects, minX, minY) {
  const rows = groupIntoBands(rects, 'row');
  const nRows = rows.length;
  const nCols = Math.max(...rows.map((rw) => rw.items.length));
  if (nRows < 1 || nCols < 1) return null;

  const xGaps = [];
  for (const rw of rows) {
    for (let i = 1; i < rw.items.length; i++) {
      const g = rw.items[i].r.x - (rw.items[i - 1].r.x + rw.items[i - 1].r.w);
      if (g > 1 && g < 120) xGaps.push(g);
    }
  }
  const yGaps = [];
  for (let i = 1; i < rows.length; i++) {
    const g = rows[i].p0 - rows[i - 1].p1;
    if (g > 1 && g < 120) yGaps.push(g);
  }
  const gapX = Math.max(8, Math.min(28, medianVal(xGaps, 14)));
  const gapY = Math.max(8, Math.min(28, medianVal(yGaps, 14)));

  // Single-column vertical stack (nCols === 1, nRows >= 2): equalize across ALL
  // selected blocks instead of per 1-item row (otherwise every row averages itself).
  let rowSpecs;
  if (nCols === 1 && nRows >= 2) {
    const cl = equalSizeCluster(rects);
    const pool = cl.length >= 2 ? cl : rects;
    const uw = Math.max(20, pool.reduce((s, x) => s + x.r.w, 0) / pool.length);
    const uh = Math.max(20, pool.reduce((s, x) => s + x.r.h, 0) / pool.length);
    const avgAspect = uh / Math.max(1, uw);
    const similarAspect = rects.every(({ r }) => Math.abs((r.h / Math.max(1, r.w)) - avgAspect) <= 0.30 * avgAspect);
    rowSpecs = rows.map((rw) => {
      if (cl.length >= 2 || similarAspect) {
        return { kind: 'majority', rw, cl, w: uw, h: uh, itemSizes: rw.items.map(() => ({ w: uw, h: uh })) };
      }
      const itemSizes = rw.items.map(({ r }) => ({ w: uw, h: Math.max(20, r.h * (uw / Math.max(1, r.w))) }));
      return { kind: 'majority', rw, cl: [], w: uw, h: Math.max(...itemSizes.map((sz) => sz.h)), itemSizes };
    });
  } else {
    // Within each row: if >= 2 cards match in (w, h), minority cards adopt the majority size.
    // If all cards in a row have mixed sizes/ratios, normalize to the row's average height.
    rowSpecs = rows.map((rw) => {
      const cl = equalSizeCluster(rw.items);
      if (cl.length >= 2) {
        const w = Math.max(20, cl.reduce((s, x) => s + x.r.w, 0) / cl.length);
        const h = Math.max(20, cl.reduce((s, x) => s + x.r.h, 0) / cl.length);
        return { kind: 'majority', rw, cl, w, h, itemSizes: rw.items.map(() => ({ w, h })) };
      }
      const h = Math.max(20, rw.items.reduce((s, x) => s + x.r.h, 0) / rw.items.length);
      return {
        kind: 'mixed', rw, cl: [], w: null, h,
        itemSizes: rw.items.map(({ r }) => ({ w: Math.max(16, r.w * (h / Math.max(1, r.h))), h })),
      };
    });

    // When multiple majority rows share the same visual card style (within 18%), unify into one grid size.
    const majSpecs = rowSpecs.filter((sp) => sp.kind === 'majority');
    if (majSpecs.length > 1) {
      const first = majSpecs[0];
      const allMatch = majSpecs.every((sp) => Math.abs(sp.w - first.w) <= 0.18 * Math.max(sp.w, first.w)
        && Math.abs(sp.h - first.h) <= 0.18 * Math.max(sp.h, first.h));
      if (allMatch) {
        const allMajItems = majSpecs.flatMap((sp) => sp.cl);
        const uw = Math.max(20, allMajItems.reduce((s, x) => s + x.r.w, 0) / allMajItems.length);
        const uh = Math.max(20, allMajItems.reduce((s, x) => s + x.r.h, 0) / allMajItems.length);
        for (const sp of majSpecs) {
          sp.w = uw; sp.h = uh;
          sp.itemSizes = sp.rw.items.map(() => ({ w: uw, h: uh }));
        }
      }
    }
    // Trailing/orphan 1-item row in a majority grid adopts the grid card size if aspect matches.
    if (majSpecs.length >= 1) {
      const uw = majSpecs[0].w, uh = majSpecs[0].h;
      const majAspect = uh / Math.max(1, uw);
      for (const sp of rowSpecs) {
        if (sp.kind !== 'mixed' || sp.rw.items.length !== 1) continue;
        const r0 = sp.rw.items[0].r;
        if (Math.abs((r0.h / Math.max(1, r0.w)) - majAspect) <= 0.30 * majAspect) {
          sp.kind = 'majority'; sp.w = uw; sp.h = uh;
          sp.itemSizes = [{ w: uw, h: uh }];
        }
      }
    }
  }

  const availW = Math.max(40, page.w - 16);
  const availH = Math.max(40, page.h - 16);
  for (const sp of rowSpecs) {
    const needW = sp.itemSizes.reduce((s, x) => s + x.w, 0) + Math.max(0, sp.itemSizes.length - 1) * gapX;
    if (needW > availW) {
      const sc = Math.max(0.15, (availW - Math.max(0, sp.itemSizes.length - 1) * gapX) / Math.max(1, sp.itemSizes.reduce((s, x) => s + x.w, 0)));
      sp.itemSizes = sp.itemSizes.map((sz) => ({ w: Math.max(16, sz.w * sc), h: Math.max(16, sz.h * sc) }));
      sp.h = Math.max(...sp.itemSizes.map((sz) => sz.h));
      if (sp.w != null) sp.w = Math.max(16, sp.w * sc);
    }
  }

  const totalRowsH = rowSpecs.reduce((s, sp) => s + sp.h, 0) + Math.max(0, rowSpecs.length - 1) * gapY;
  if (totalRowsH > availH) {
    const sc = Math.max(0.15, (availH - Math.max(0, rowSpecs.length - 1) * gapY) / Math.max(1, rowSpecs.reduce((s, sp) => s + sp.h, 0)));
    for (const sp of rowSpecs) {
      sp.itemSizes = sp.itemSizes.map((sz) => ({ w: Math.max(16, sz.w * sc), h: Math.max(16, sz.h * sc) }));
      sp.h = Math.max(16, sp.h * sc);
      if (sp.w != null) sp.w = Math.max(16, sp.w * sc);
    }
  }

  const rowWidths = rowSpecs.map((sp) => sp.itemSizes.reduce((s, x) => s + x.w, 0) + Math.max(0, sp.itemSizes.length - 1) * gapX);
  const gridW = Math.max(...rowWidths);
  const gridH = rowSpecs.reduce((s, sp) => s + sp.h, 0) + Math.max(0, rowSpecs.length - 1) * gapY;
  const startX = Math.max(8, Math.min(page.w - gridW - 8, minX));
  const startY = Math.max(8, Math.min(page.h - gridH - 8, minY));

  const targets = [];
  let curY = startY;
  for (let ri = 0; ri < rowSpecs.length; ri++) {
    const sp = rowSpecs[ri];
    const rowW = rowWidths[ri];
    let curX = startX + (sp.kind === 'mixed' ? Math.max(0, (gridW - rowW) * 0.5) : 0);
    for (let ci = 0; ci < sp.rw.items.length; ci++) {
      const { b, r } = sp.rw.items[ci];
      const { w: targetW, h: targetH } = sp.itemSizes[ci];
      const slotX = curX;
      const slotY = curY + (sp.h - targetH) * 0.5;
      curX += targetW + gapX;
      if (b.inserted && b.inserted.type === 'image') {
        targets.push({ b, x: slotX, y: slotY, s: 1, bw: targetW, bh: targetH });
      } else {
        const aspectB = r.h / Math.max(1, r.w);
        const aspectT = targetH / Math.max(1, targetW);
        const scaleMult = Math.abs(aspectB - aspectT) <= 0.22 * aspectT
          ? (targetW / Math.max(1, r.w))
          : Math.min(targetW / Math.max(1, r.w), targetH / Math.max(1, r.h));
        const newS = Math.max(0.15, (b.s || 1) * scaleMult);
        const scRatio = newS / Math.max(0.01, b.s || 1);
        const ox = r.x - b.x, oy = r.y - b.y;
        const newW = r.w * scRatio, newH = r.h * scRatio;
        const tx = slotX + Math.max(0, (targetW - newW) * 0.5) - ox * scRatio;
        const ty = slotY + Math.max(0, (targetH - newH) * 0.5) - oy * scRatio;
        targets.push({ b, x: tx, y: ty, s: newS });
      }
    }
    curY += sp.h + gapY;
  }
  return targets;
}

/**
 * Align selected blocks on `page` according to `mode`:
 * 'centerPage' | 'left' | 'centerX' | 'right' | 'top' | 'middleY' | 'bottom'
 * | 'equalizeGrid' | 'rowAlign' | 'colAlign'.
 * Automatically separates overlapping aligned blocks and clears obstacles below within the page.
 * Returns true on change, 'noop' if already aligned, false if impossible on page.
 */
export function alignBlocksOnPage(page, ids, mode) {
  if (!page || !ids || !ids.length) return false;
  const set = new Set(ids);
  const bs = (page.blocks || []).filter((b) => set.has(b.id));
  if (!bs.length) return false;

  const rects = bs.map((b) => ({ b, r: blockRect(b) }));
  const minX = Math.min(...rects.map(({ r }) => r.x));
  const maxX = Math.max(...rects.map(({ r }) => r.x + r.w));
  const minY = Math.min(...rects.map(({ r }) => r.y));
  const maxY = Math.max(...rects.map(({ r }) => r.y + r.h));

  if (mode === 'centerPage') {
    const cols = detectPageColumnsFromPage(page);
    const col = columnForSpan(minX, maxX, cols);
    const spanX0 = col ? col.x0 : 0;
    const spanW = col ? (col.x1 - col.x0) : page.w;
    const dx = spanX0 + (spanW - (maxX - minX)) * 0.5 - minX;
    if (Math.abs(dx) < 0.3) return 'noop';
    const targets = rects.map(({ b }) => ({ b, x: b.x + dx, y: b.y }));
    targets.forEach((t) => clampTargetToPage(t, page));
    if (validateTargets(page, targets, set)) { commitTargets(targets); return true; }
    const shifts = planPushObstaclesDown(page, targets, set);
    if (!shifts) return false;
    commitTargets(targets, shifts);
    return true;
  }

  if (bs.length < 2) return false;

  if (mode === 'equalizeGrid') {
    const targets = buildEqualizeGridTargets(page, rects, minX, minY);
    if (!targets || !targets.length) return false;
    const isNoop = targets.every((t) => {
      const r0 = blockRect(t.b);
      const r1 = targetRects(t)[0] || r0;
      return Math.abs(t.x - t.b.x) < 0.5 && Math.abs(t.y - t.b.y) < 0.5 && Math.abs(r1.w - r0.w) < 0.5 && Math.abs(r1.h - r0.h) < 0.5;
    });
    if (isNoop) return 'noop';
    if (validateTargets(page, targets, set)) { commitTargets(targets); return true; }
    const shifts = planPushObstaclesDown(page, targets, set);
    if (!shifts) return false;
    commitTargets(targets, shifts);
    return true;
  }

  if (mode === 'rowAlign') {
    const hasSideBySidePair = rects.some((a, i) => rects.slice(i + 1).some((b) => (
      Math.min(a.r.x + a.r.w, b.r.x + b.r.w) - Math.max(a.r.x, b.r.x) < 0.35 * Math.min(a.r.w, b.r.w)
    )));
    let targets;
    if (hasSideBySidePair) {
      const rows = groupIntoBands(rects, 'row');
      // Only preserve separate row bands for a genuine multi-row grid (>=2 rows, each with >=2 items).
      // Any stray singleton row collapses all selected blocks onto one row.
      const isMultiRowGrid = rows.length >= 2 && rows.every((rw) => rw.items.length >= 2);
      targets = isMultiRowGrid
        ? rows.flatMap((rw) => {
          const rMinY = Math.min(...rw.items.map(({ r }) => r.y));
          return rw.items.map(({ b, r }) => ({ b, x: b.x, y: rMinY - (r.y - b.y) }));
        })
        : rects.map(({ b, r }) => ({ b, x: b.x, y: minY - (r.y - b.y) }));
    } else {
      const ordered = rects.slice().sort((a, b) => (Math.abs(a.r.y - b.r.y) > 4 ? a.r.y - b.r.y : a.r.x - b.r.x));
      const sumW = ordered.reduce((s, it) => s + it.r.w, 0);
      const availW = Math.max(40, page.w - 16);
      const nGaps = Math.max(1, ordered.length - 1);
      let gapX = 12;
      if (sumW + (ordered.length - 1) * 12 > availW) {
        if (sumW + (ordered.length - 1) * 4 > availW) return false;
        gapX = Math.max(4, (availW - sumW) / nGaps);
      }
      const totalW = sumW + (ordered.length - 1) * gapX;
      const maxH = Math.max(...ordered.map((it) => it.r.h));
      let curX = Math.max(8, Math.min(page.w - totalW - 8, minX));
      const rowY = Math.max(8, Math.min(page.h - maxH - 8, minY));
      targets = ordered.map(({ b, r }) => {
        const tx = curX - (r.x - b.x);
        curX += r.w + gapX;
        return { b, x: tx, y: rowY - (r.y - b.y) };
      });
    }
    targets.forEach((t) => clampTargetToPage(t, page));
    if (!resolveMutualOverlaps(targets, 'top', page)) return false;
    if (targets.every(({ b, x, y }) => Math.abs(x - b.x) < 0.3 && Math.abs(y - b.y) < 0.3)) return 'noop';
    if (validateTargets(page, targets, set)) { commitTargets(targets); return true; }
    const shifts = planPushObstaclesDown(page, targets, set);
    if (!shifts) return false;
    commitTargets(targets, shifts);
    return true;
  }

  if (mode === 'colAlign') {
    const hasStackedPair = rects.some((a, i) => rects.slice(i + 1).some((b) => (
      Math.min(a.r.y + a.r.h, b.r.y + b.r.h) - Math.max(a.r.y, b.r.y) < 0.35 * Math.min(a.r.h, b.r.h)
    )));
    let targets;
    if (hasStackedPair) {
      const cols = groupIntoBands(rects, 'col');
      // Only preserve separate column bands for a genuine multi-column grid (>=2 cols, each with >=2 items).
      // Any stray singleton column collapses all selected blocks into one column.
      const isMultiColGrid = cols.length >= 2 && cols.every((cl) => cl.items.length >= 2);
      targets = isMultiColGrid
        ? cols.flatMap((cl) => {
          const cMinX = Math.min(...cl.items.map(({ r }) => r.x));
          return cl.items.map(({ b, r }) => ({ b, x: cMinX - (r.x - b.x), y: b.y }));
        })
        : rects.map(({ b, r }) => ({ b, x: minX - (r.x - b.x), y: b.y }));
    } else {
      const ordered = rects.slice().sort((a, b) => (Math.abs(a.r.x - b.r.x) > 4 ? a.r.x - b.r.x : a.r.y - b.r.y));
      const sumH = ordered.reduce((s, it) => s + it.r.h, 0);
      const availH = Math.max(40, page.h - 16);
      const nGaps = Math.max(1, ordered.length - 1);
      let gapY = 12;
      if (sumH + (ordered.length - 1) * 12 > availH) {
        if (sumH + (ordered.length - 1) * 4 > availH) return false;
        gapY = Math.max(4, (availH - sumH) / nGaps);
      }
      const totalH = sumH + (ordered.length - 1) * gapY;
      const maxW = Math.max(...ordered.map((it) => it.r.w));
      const colX = Math.max(8, Math.min(page.w - maxW - 8, minX));
      let curY = Math.max(8, Math.min(page.h - totalH - 8, minY));
      targets = ordered.map(({ b, r }) => {
        const ty = curY - (r.y - b.y);
        curY += r.h + gapY;
        return { b, x: colX - (r.x - b.x), y: ty };
      });
    }
    targets.forEach((t) => clampTargetToPage(t, page));
    if (!resolveMutualOverlaps(targets, 'left', page)) return false;
    if (targets.every(({ b, x, y }) => Math.abs(x - b.x) < 0.3 && Math.abs(y - b.y) < 0.3)) return 'noop';
    if (validateTargets(page, targets, set)) { commitTargets(targets); return true; }
    const shifts = planPushObstaclesDown(page, targets, set);
    if (!shifts) return false;
    commitTargets(targets, shifts);
    return true;
  }

  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;

  const targets = rects.map(({ b, r }) => {
    let x = b.x, y = b.y;
    if (mode === 'left') x = minX;
    else if (mode === 'centerX') x = midX - r.w * 0.5;
    else if (mode === 'right') x = maxX - r.w;
    else if (mode === 'top') y = minY;
    else if (mode === 'middleY') y = midY - r.h * 0.5;
    else if (mode === 'bottom') y = maxY - r.h;
    return { b, x, y };
  });
  targets.forEach((t) => clampTargetToPage(t, page));
  if (!resolveMutualOverlaps(targets, mode, page)) return false;

  if (targets.every(({ b, x, y }) => Math.abs(x - b.x) < 0.3 && Math.abs(y - b.y) < 0.3)) return 'noop';
  if (validateTargets(page, targets, set)) { commitTargets(targets); return true; }
  const shifts = planPushObstaclesDown(page, targets, set);
  if (!shifts) return false;
  commitTargets(targets, shifts);
  return true;
}

/**
 * Dry-run pre-check: returns true only when `mode` would actually align or adjust blocks on `page`.
 */
export function canAlignBlocksOnPage(page, ids, mode) {
  if (!page || !ids || !ids.length) return false;
  const simPage = {
    ...page,
    blocks: (page.blocks || []).map((b) => ({
      ...b,
      ...(b.inserted ? { inserted: { ...b.inserted } } : {}),
    })),
  };
  return alignBlocksOnPage(simPage, ids, mode) === true;
}

/**
 * Distribute 3+ selected blocks evenly along `axis` ('v' | 'h'), keeping outermost blocks anchored.
 * Returns true on change, 'noop' if already distributed, false if too tight or blocked.
 */
export function distributeBlocksOnPage(page, ids, axis = 'v') {
  if (!page || !ids || ids.length < 3) return false;
  const set = new Set(ids);
  const bs = (page.blocks || []).filter((b) => set.has(b.id));
  if (bs.length < 3) return false;

  const horiz = axis === 'h';
  const items = bs.map((b) => ({ b, r: blockRect(b) })).sort((a, b) => (
    horiz ? (a.r.x - b.r.x || a.r.y - b.r.y) : (a.r.y - b.r.y || a.r.x - b.r.x)
  ));

  const first = items[0].r;
  const last = items[items.length - 1].r;
  const span = horiz ? ((last.x + last.w) - first.x) : ((last.y + last.h) - first.y);
  const sumSize = items.reduce((s, it) => s + (horiz ? it.r.w : it.r.h), 0);
  const gap = (span - sumSize) / (items.length - 1);
  if (gap < 0) return false;

  let cursor = (horiz ? first.x : first.y) + (horiz ? first.w : first.h) + gap;
  const targets = [{ b: items[0].b, x: items[0].b.x, y: items[0].b.y }];
  for (let i = 1; i < items.length - 1; i++) {
    const it = items[i];
    targets.push({
      b: it.b,
      x: horiz ? cursor : it.b.x,
      y: horiz ? it.b.y : cursor,
    });
    cursor += (horiz ? it.r.w : it.r.h) + gap;
  }
  targets.push({ b: items[items.length - 1].b, x: items[items.length - 1].b.x, y: items[items.length - 1].b.y });

  if (targets.every(({ b, x, y }) => Math.abs(x - b.x) < 0.3 && Math.abs(y - b.y) < 0.3)) return 'noop';
  if (validateTargets(page, targets, set)) {
    targets.forEach(({ b, x, y }) => { b.x = x; b.y = y; });
    return true;
  }
  const shifts = planPushObstaclesDown(page, targets, set);
  if (!shifts) return false;
  targets.forEach(({ b, x, y }) => { b.x = x; b.y = y; });
  shifts.forEach((ny, b) => { b.y = ny; });
  return true;
}

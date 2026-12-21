// Pure deterministic Auto-Pack layout engine for DEPO items.
// Supports Normal / First-page top space / All-pages top space, centered titles,
// Sıkı / Normal / Çözüm boşluklu spacing, 1/2-col auto packing, optional column divider,
// and uniform page-saving "Sayfaya sığdır (en az %85)" scaling (tight mode only).

export const DEPOT_SPACING_PRESETS = {
  tight: { gapY: 10, gapX: 14 },
  normal: { gapY: 20, gapX: 18 },
  solution: { gapY: 50, gapX: 20 },
};

export const DEPOT_TITLE_SIZES = {
  standard: 14,
  large: 18,
  xlarge: 24,
};

export const DEPOT_MIN_FIT_SCALE = 0.85;
export const PT_PER_CM = 72 / 2.54;
export const DEPOT_MARGIN_PRESETS = { narrow: 1.0, normal: 2.0 };

const clampCm = (v, fb = 2.0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0.3, Math.min(6.0, n)) : fb;
};

export function resolveDepotPageGeom(opts = {}, fallbackW = 595, fallbackH = 842) {
  const rawW = Math.max(200, Number(opts.pageW) || fallbackW || 595);
  const rawH = Math.max(200, Number(opts.pageH) || fallbackH || 842);
  const ori = opts.orientation === 'landscape' ? 'landscape' : (opts.orientation === 'portrait' ? 'portrait' : null);
  const pageW = ori === 'landscape' ? Math.max(rawW, rawH) : (ori === 'portrait' ? Math.min(rawW, rawH) : rawW);
  const pageH = ori === 'landscape' ? Math.min(rawW, rawH) : (ori === 'portrait' ? Math.max(rawW, rawH) : rawH);
  const m = opts.margins;
  let marginLeft, marginRight, marginTop, marginBottom;
  if (m && typeof m === 'object') {
    if (m.mode === 'custom') {
      marginLeft = clampCm(m.left, 2.0) * PT_PER_CM;
      marginRight = clampCm(m.right, 2.0) * PT_PER_CM;
      marginTop = clampCm(m.top, 2.0) * PT_PER_CM;
      marginBottom = clampCm(m.bottom, 2.0) * PT_PER_CM;
    } else {
      const cm = DEPOT_MARGIN_PRESETS[m.mode] || DEPOT_MARGIN_PRESETS.normal;
      marginLeft = marginRight = marginTop = marginBottom = cm * PT_PER_CM;
    }
  } else {
    const mx = Number.isFinite(opts.marginX) ? opts.marginX : 36;
    marginLeft = Number.isFinite(opts.marginLeft) ? opts.marginLeft : mx;
    marginRight = Number.isFinite(opts.marginRight) ? opts.marginRight : mx;
    marginTop = Number.isFinite(opts.marginTop) ? opts.marginTop : 36;
    marginBottom = Number.isFinite(opts.marginBottom) ? opts.marginBottom : 36;
  }
  return { pageW, pageH, orientation: ori || (pageW > pageH ? 'landscape' : 'portrait'), marginLeft, marginRight, marginTop, marginBottom };
}

function titleReservedHeight(titleText, titleSize) {
  const txt = (titleText || '').trim();
  if (!txt) return 0;
  const pt = DEPOT_TITLE_SIZES[titleSize] || DEPOT_TITLE_SIZES.large;
  const lines = txt.split(/\r?\n/).filter((l) => l.trim()).length || 1;
  return Math.ceil(lines * pt * 1.32 + 16);
}

function pageTopInfo(pageIdx, { topMode, marginTop, reservedTop, titleText, titleSize }) {
  const hasTitle = !!(titleText && titleText.trim());
  const showTitle = hasTitle && (topMode === 'allTop' || pageIdx === 0);
  const titleH = showTitle ? titleReservedHeight(titleText, titleSize) : 0;
  const wantsExtraTop = topMode === 'allTop' || (topMode === 'firstTop' && pageIdx === 0);
  const contentTop = wantsExtraTop
    ? Math.max(reservedTop, marginTop + titleH)
    : (marginTop + titleH);
  return {
    contentTop,
    title: showTitle ? {
      text: titleText.trim(),
      size: DEPOT_TITLE_SIZES[titleSize] || DEPOT_TITLE_SIZES.large,
      y: wantsExtraTop ? Math.max(22, Math.round(marginTop * 0.75)) : Math.max(22, marginTop - 4),
    } : null,
  };
}

function layoutAtScale(items, scale, cfg) {
  const {
    pageW, pageH, marginLeft, marginRight, marginTop, marginBottom, reservedTop,
    topMode, titleText, titleSize, gapX, gapY, colMode, columnDivider, autoNumber,
  } = cfg;
  const numOn = !!(autoNumber && autoNumber.on);
  const numStyle = autoNumber && autoNumber.style === 'paren' ? 'paren' : 'dot';
  const numStart = Math.max(1, Math.round(Number(autoNumber && autoNumber.start) || 1));
  const numGutter = numOn ? 22 : 0;
  const usableW = Math.max(80, pageW - marginLeft - marginRight);
  const colW = Math.max(60, (usableW - gapX) * 0.5);
  const maxItemW = Math.max(56, usableW - numGutter);
  const maxColItemW = Math.max(44, colW - numGutter);
  const maxY = pageH - marginBottom;

  const prepared = items.map((it, idx) => {
    const rawW = Math.max(8, Number(it.w) || 80);
    const rawH = Math.max(8, Number(it.h) || 40);
    let effScale = scale;
    let sw = rawW * effScale;
    let sh = rawH * effScale;
    if (sw > maxItemW) {
      effScale *= maxItemW / sw;
      sw = maxItemW;
      sh = rawH * effScale;
    }
    const maxAvailH = Math.max(40, maxY - Math.max(marginTop, topMode === 'allTop' ? reservedTop : marginTop));
    if (sh > maxAvailH) {
      effScale *= maxAvailH / sh;
      sw = rawW * effScale;
      sh = maxAvailH;
    }
    let narrow = false;
    if (colMode === 'two') {
      if (sw <= usableW * 0.68) {
        if (sw > maxColItemW) {
          effScale *= maxColItemW / sw;
          sw = maxColItemW;
          sh = rawH * effScale;
        }
        narrow = true;
      }
    } else if (colMode === 'auto') {
      if (sw <= maxColItemW * 1.18) {
        if (sw > maxColItemW) {
          effScale *= maxColItemW / sw;
          sw = maxColItemW;
          sh = rawH * effScale;
        }
        narrow = true;
      }
    }
    return { itemIndex: idx, item: it, w: sw, h: sh, scale: effScale, narrow };
  });

  // In 'auto' mode, only activate 2-column packing if at least 2 items are narrow
  const narrowCount = prepared.filter((p) => p.narrow).length;
  const allowTwoCol = colMode === 'two' || (colMode === 'auto' && narrowCount >= 2);

  const pages = [];
  const startPage = () => {
    const idx = pages.length;
    const info = pageTopInfo(idx, { topMode, marginTop, reservedTop, titleText, titleSize });
    const pg = {
      index: idx,
      contentTop: info.contentTop,
      title: info.title,
      placements: [],
      yCol: [info.contentTop, info.contentTop],
      usedCols: new Set(),
      dividerLine: null,
    };
    pages.push(pg);
    return pg;
  };

  startPage();
  const colX = [marginLeft, marginLeft + colW + gapX];

  // Greedy First-Fit Top-Down packing: always fill open space on earlier pages
  // (left column top-to-bottom, then right column) before leaving blocks on lower pages.
  for (const p of prepared) {
    const isNarrow = allowTwoCol && p.narrow;
    if (!isNarrow) {
      let targetPg = null;
      for (const cand of pages) {
        const cy = Math.max(cand.yCol[0], cand.yCol[1]);
        if (cand.placements.length === 0 || cy + p.h <= maxY + 0.5) {
          targetPg = cand;
          break;
        }
      }
      if (!targetPg) targetPg = startPage();
      const y = targetPg.placements.length === 0 ? targetPg.contentTop : Math.max(targetPg.yCol[0], targetPg.yCol[1]);
      const totalW = p.w + numGutter;
      const baseX = marginLeft + Math.max(0, (usableW - totalW) * 0.5);
      const x = baseX + numGutter;
      targetPg.placements.push({
        itemIndex: p.itemIndex, item: p.item, x, y, w: p.w, h: p.h, scale: p.scale, col: -1,
        baseX, numBadge: null,
      });
      const nextY = y + p.h + gapY;
      targetPg.yCol[0] = nextY;
      targetPg.yCol[1] = nextY;
      continue;
    }

    let targetPg = null;
    let targetCol = 0;
    for (const cand of pages) {
      if (cand.yCol[0] + p.h <= maxY + 0.5) {
        targetPg = cand;
        targetCol = 0;
        break;
      }
      if (cand.yCol[1] + p.h <= maxY + 0.5) {
        targetPg = cand;
        targetCol = 1;
        break;
      }
      if (cand.placements.length === 0) {
        targetPg = cand;
        targetCol = 0;
        break;
      }
    }
    if (!targetPg) {
      targetPg = startPage();
      targetCol = 0;
    }
    const baseX = colX[targetCol];
    const x = baseX + numGutter;
    const y = targetPg.yCol[targetCol];
    targetPg.placements.push({
      itemIndex: p.itemIndex, item: p.item, x, y, w: p.w, h: p.h, scale: p.scale, col: targetCol,
      baseX, numBadge: null,
    });
    targetPg.usedCols.add(targetCol);
    targetPg.yCol[targetCol] = y + p.h + gapY;
  }

  // Sort each page's placements into natural reading order (banded by full-width items,
  // left column top-to-bottom then right column top-to-bottom) and assign sequential numbers.
  let numSeq = numStart;
  let anyTwoCol = false;
  for (const page of pages) {
    const fullYs = page.placements.filter((pl) => pl.col === -1).map((pl) => pl.y).sort((a, b) => a - b);
    const bandOf = (pl) => {
      let b = 0;
      for (const fy of fullYs) {
        if (pl.col === -1 && Math.abs(pl.y - fy) < 0.5) return b * 2 + 1;
        if (pl.y > fy + 0.5) b++;
      }
      return b * 2;
    };
    page.placements.sort((a, b) => {
      const ba = bandOf(a), bb = bandOf(b);
      if (ba !== bb) return ba - bb;
      if (a.col !== b.col) return a.col - b.col;
      return a.y - b.y;
    });
    for (const pl of page.placements) {
      if (numOn) {
        pl.numBadge = { text: numStyle === 'paren' ? `${numSeq})` : `${numSeq}.`, x: pl.baseX, y: pl.y, size: 11.5 };
        numSeq++;
      }
      delete pl.baseX;
    }
    const hasTwo = page.usedCols.has(0) && page.usedCols.has(1);
    if (hasTwo) anyTwoCol = true;
    if (columnDivider && hasTwo) {
      const twoPlacements = page.placements.filter((pl) => pl.col === 0 || pl.col === 1);
      const y0 = Math.min(...twoPlacements.map((pl) => pl.y));
      const y1 = Math.max(...twoPlacements.map((pl) => pl.y + pl.h));
      page.dividerLine = { x: marginLeft + usableW * 0.5, y0, y1: Math.max(y0 + 10, y1) };
    }
  }

  return {
    pages,
    pageW,
    pageH,
    marginLeft,
    marginRight,
    scale,
    scalePct: Math.round(scale * 100),
    usedTwoCols: anyTwoCol,
  };
}

/**
 * Computes the complete multi-page Auto-Pack plan for DEPO items.
 *
 * Fit-to-page rule (ONLY when spacing === 'tight' && fitToPage === true):
 * 1. First pack at 100% -> basePages.
 * 2. If basePages <= 1, keep 100%.
 * 3. Test minScale (85%). If page count does NOT decrease, keep 100% (never shrink needlessly).
 * 4. Otherwise binary-search the LARGEST integer percentage in [85..99] that achieves
 *    the reduced page count and apply it uniformly to all blocks.
 */
export function packDepotItems(items, opts = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!list.length) {
    return { pages: [], scale: 1, scalePct: 100, basePageCount: 0, savedPages: 0, usedTwoCols: false };
  }
  const geom = resolveDepotPageGeom(opts);
  const spacing = DEPOT_SPACING_PRESETS[opts.spacing] ? opts.spacing : 'normal';
  const sp = DEPOT_SPACING_PRESETS[spacing];
  const cfg = {
    pageW: geom.pageW,
    pageH: geom.pageH,
    marginLeft: geom.marginLeft,
    marginRight: geom.marginRight,
    marginTop: geom.marginTop,
    marginBottom: geom.marginBottom,
    reservedTop: Number.isFinite(opts.reservedTop) ? opts.reservedTop : Math.max(104, Math.round(geom.marginTop + 68)),
    topMode: ['normal', 'firstTop', 'allTop'].includes(opts.topMode) ? opts.topMode : 'normal',
    titleText: typeof opts.titleText === 'string' ? opts.titleText : '',
    titleSize: DEPOT_TITLE_SIZES[opts.titleSize] ? opts.titleSize : 'large',
    gapX: sp.gapX,
    gapY: sp.gapY,
    colMode: ['auto', 'one', 'two'].includes(opts.colMode) ? opts.colMode : 'auto',
    columnDivider: !!opts.columnDivider,
    autoNumber: opts.autoNumber && opts.autoNumber.on ? {
      on: true,
      style: opts.autoNumber.style === 'paren' ? 'paren' : 'dot',
      start: Math.max(1, Math.round(Number(opts.autoNumber.start) || 1)),
    } : null,
  };

  const base = layoutAtScale(list, 1.0, cfg);
  const basePageCount = base.pages.length;
  const allowFit = spacing === 'tight' && !!opts.fitToPage;
  const minPct = Math.max(70, Math.min(99, Math.round((opts.minScale || DEPOT_MIN_FIT_SCALE) * 100)));

  if (!allowFit || basePageCount <= 1) {
    return { ...base, basePageCount, savedPages: 0 };
  }

  const atMin = layoutAtScale(list, minPct / 100, cfg);
  if (atMin.pages.length >= basePageCount) {
    return { ...base, basePageCount, savedPages: 0 };
  }

  const targetPages = atMin.pages.length;
  let lo = minPct, hi = 99, bestPct = minPct, bestPlan = atMin;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cand = layoutAtScale(list, mid / 100, cfg);
    if (cand.pages.length <= targetPages) {
      bestPct = mid;
      bestPlan = cand;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return {
    ...bestPlan,
    scale: bestPct / 100,
    scalePct: bestPct,
    basePageCount,
    savedPages: basePageCount - bestPlan.pages.length,
  };
}

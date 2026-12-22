// Pure table style model (patterns + color palettes + border modes + cell fill calculation) shared by editor and PDF export.
export const TABLE_PATTERNS = ['sade', 'ust', 'sol', 'ustSol'];
export const TABLE_BORDER_MODES = ['cizgili', 'yatay', 'cizgisiz'];
export const TABLE_COLOR_ORDER = ['orijinal', 'renksiz', 'mavi', 'yesil', 'kirmizi', 'mor', 'sari', 'tirtikli', 'ozel'];
export const DEFAULT_CUSTOM = { koyu: [174, 190, 252], ilk: [238, 242, 255], ikinci: [255, 255, 255] };

export const TABLE_COLORS = {
  renksiz: {
    koyu: [255, 255, 255],
    normal: [255, 255, 255],
    soluk: [255, 255, 255],
    cizgi: [203, 213, 225],
    borderWidth: 0.75,
    innerH: true,
    innerV: true,
    outerBorder: true,
    radius: 0,
    borderStyle: 'solid',
    noVertLines: false,
    headerAccent: null,
  },
  mavi: {
    koyu: [186, 214, 252],
    normal: [255, 255, 255],
    soluk: [239, 246, 255],
    cizgi: [147, 197, 253],
    borderWidth: 0.75,
    innerH: true,
    innerV: true,
    outerBorder: true,
    radius: 0,
    borderStyle: 'solid',
    noVertLines: false,
    headerAccent: null,
  },
  yesil: {
    koyu: [182, 240, 204],
    normal: [255, 255, 255],
    soluk: [240, 253, 244],
    cizgi: [134, 239, 172],
    borderWidth: 0.75,
    innerH: true,
    innerV: true,
    outerBorder: true,
    radius: 0,
    borderStyle: 'solid',
    noVertLines: false,
    headerAccent: null,
  },
  kirmizi: {
    koyu: [252, 198, 198],
    normal: [255, 255, 255],
    soluk: [254, 242, 242],
    cizgi: [252, 165, 165],
    borderWidth: 0.75,
    innerH: true,
    innerV: true,
    outerBorder: true,
    radius: 0,
    borderStyle: 'solid',
    noVertLines: false,
    headerAccent: null,
  },
  mor: {
    koyu: [228, 204, 254],
    normal: [255, 255, 255],
    soluk: [250, 245, 255],
    cizgi: [216, 180, 254],
    borderWidth: 0.75,
    innerH: true,
    innerV: true,
    outerBorder: true,
    radius: 0,
    borderStyle: 'solid',
    noVertLines: false,
    headerAccent: null,
  },
  sari: {
    koyu: [252, 211, 77],
    normal: [255, 251, 235],
    soluk: [254, 243, 199],
    cizgi: [251, 191, 36],
    borderWidth: 0,
    innerH: false,
    innerV: false,
    outerBorder: false,
    radius: 6,
    borderStyle: 'solid',
    noVertLines: true,
    headerAccent: null,
  },
  tirtikli: {
    koyu: [210, 228, 254],
    normal: [255, 255, 255],
    soluk: [248, 251, 255],
    cizgi: [96, 165, 250],
    borderWidth: 1.25,
    innerH: false,
    innerV: false,
    outerBorder: true,
    radius: 0,
    borderStyle: 'scalloped',
    noVertLines: true,
    headerAccent: null,
  },
};

export function rgbEq(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function mixRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

const cloneCellColor = (c) => (Array.isArray(c) ? c.slice() : c ?? null);

export function cloneCellFills(cf) {
  if (!Array.isArray(cf)) return null;
  return cf.map((row) => (Array.isArray(row) ? row.map(cloneCellColor) : []));
}

export function insertCellFillRow(cf, afterRowIdx) {
  if (!Array.isArray(cf) || !cf.length) return;
  const srcIdx = Math.max(0, Math.min(cf.length - 1, afterRowIdx));
  const newRow = (cf[srcIdx] || []).map(cloneCellColor);
  cf.splice(Math.max(0, Math.min(cf.length, afterRowIdx + 1)), 0, newRow);
}

export function insertCellFillCol(cf, afterColIdx) {
  if (!Array.isArray(cf) || !cf.length) return;
  const targetCol = Math.max(0, afterColIdx + 1);
  for (const row of cf) {
    if (!Array.isArray(row)) continue;
    const pos = Math.min(row.length, targetCol);
    const L = pos > 0 ? row[pos - 1] : null;
    const R = pos < row.length ? row[pos] : null;
    let col = null;
    if (Array.isArray(L) && Array.isArray(R)) col = mixRgb(L, R, 0.5);
    else if (Array.isArray(L)) col = mixRgb(L, [255, 255, 255], 0.35);
    else if (Array.isArray(R)) col = mixRgb(R, [255, 255, 255], 0.35);
    row.splice(pos, 0, col);
  }
}

export function deleteCellFillRow(cf, rowIdx) {
  if (Array.isArray(cf) && rowIdx >= 0 && rowIdx < cf.length) cf.splice(rowIdx, 1);
}

export function deleteCellFillCol(cf, colIdx) {
  if (!Array.isArray(cf) || colIdx < 0) return;
  for (const row of cf) if (Array.isArray(row) && colIdx < row.length) row.splice(colIdx, 1);
}

export function swapCellFillRows(cf, rowA, rowB) {
  if (!Array.isArray(cf) || rowA < 0 || rowB < 0 || rowA >= cf.length || rowB >= cf.length) return;
  [cf[rowA], cf[rowB]] = [cf[rowB], cf[rowA]];
}

export function swapCellFillCols(cf, colA, colB) {
  if (!Array.isArray(cf) || colA < 0 || colB < 0) return;
  for (const row of cf) {
    if (Array.isArray(row) && colA < row.length && colB < row.length) {
      [row[colA], row[colB]] = [row[colB], row[colA]];
    }
  }
}

const validRgb = (a) => Array.isArray(a) && a.length === 3 && a.every((v) => typeof v === 'number' && Number.isFinite(v));

export function cloneCustom(custom) {
  const c = custom || {};
  return {
    koyu: validRgb(c.koyu) ? c.koyu.slice() : DEFAULT_CUSTOM.koyu.slice(),
    ilk: validRgb(c.ilk) ? c.ilk.slice() : DEFAULT_CUSTOM.ilk.slice(),
    ikinci: validRgb(c.ikinci) ? c.ikinci.slice() : DEFAULT_CUSTOM.ikinci.slice(),
  };
}

export function rgbToHex(rgb) {
  const c = validRgb(rgb) ? rgb : [255, 255, 255];
  return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

export function hexToRgb(hex) {
  const m = typeof hex === 'string' && hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function cellTone(pattern, r, c) {
  if (pattern === 'sade') return r % 2 === 0 ? 'soluk' : 'normal';
  if (pattern === 'ust') return r === 0 ? 'koyu' : (r % 2 === 1 ? 'soluk' : 'normal');
  if (pattern === 'sol') return c === 0 ? 'koyu' : (r % 2 === 0 ? 'soluk' : 'normal');
  if (pattern === 'ustSol') return (r === 0 || c === 0) ? 'koyu' : (r % 2 === 1 ? 'soluk' : 'normal');
  return null;
}

export function applyBorderMode(pal, borderMode) {
  if (!pal || !borderMode || !TABLE_BORDER_MODES.includes(borderMode)) return pal;
  if (borderMode === 'cizgisiz') {
    return { ...pal, innerH: false, innerV: false, outerBorder: false, noVertLines: true, borderWidth: 0 };
  }
  const bw = pal.borderWidth > 0 ? pal.borderWidth : 0.75;
  if (borderMode === 'yatay') {
    return { ...pal, innerH: true, innerV: false, outerBorder: false, noVertLines: true, borderWidth: bw };
  }
  return { ...pal, innerH: true, innerV: true, outerBorder: true, noVertLines: false, borderWidth: bw };
}

export function paletteFor(color, origPalette = null, custom = null, pattern = null, borderMode = null) {
  let base;
  if (color === 'ozel') {
    const cu = cloneCustom(custom);
    const lineBase = pattern === 'sade' ? cu.ilk : cu.koyu;
    base = {
      koyu: cu.koyu,
      normal: cu.ikinci,
      soluk: cu.ilk,
      cizgi: mixRgb(lineBase, [71, 85, 105], 0.32),
      borderWidth: 0.75,
      innerH: true,
      innerV: true,
      outerBorder: true,
      radius: 0,
      borderStyle: 'solid',
      noVertLines: false,
      headerAccent: null,
    };
  } else if (color === 'orijinal') {
    const op = origPalette || {};
    const normal = op.bodyBg || [255, 255, 255];
    const cizgi = op.borderColor || [203, 213, 225];
    const rawH = op.headerBg || null;
    const koyu = (rawH && !rgbEq(rawH, normal)) ? rawH : mixRgb(normal, cizgi, 0.42);
    const soluk = op.altRowBg || mixRgb(normal, koyu, 0.45);
    const innerV = op.innerV ?? true;
    const bw = op.borderWidth ?? 0.75;
    base = {
      koyu,
      normal,
      soluk,
      cizgi,
      borderWidth: bw,
      innerH: op.innerH ?? true,
      innerV,
      outerBorder: op.outerBorder ?? (bw > 0),
      radius: op.radius || 0,
      borderStyle: op.borderStyle || 'solid',
      noVertLines: op.noVertLines ?? !innerV,
      headerAccent: null,
    };
  } else {
    base = TABLE_COLORS[color] || TABLE_COLORS.mavi;
  }
  return applyBorderMode(base, borderMode);
}

export function cellFill(pattern, color, r, c, origPalette = null, custom = null) {
  if (color === 'renksiz') return [255, 255, 255];
  if (!pattern) {
    if (color === 'orijinal') {
      if (origPalette && Array.isArray(origPalette.cellFills) && origPalette.cellFills[r] && c < origPalette.cellFills[r].length) {
        return origPalette.cellFills[r][c];
      }
      if (r === 0 && origPalette && origPalette.headerBg) return origPalette.headerBg;
      if (r % 2 === 1 && origPalette && origPalette.altRowBg) return origPalette.altRowBg;
      if (origPalette && 'bodyBg' in origPalette && origPalette.bodyBg === null) return null;
      return (origPalette && origPalette.bodyBg) || [255, 255, 255];
    }
    if (color === 'sari') return TABLE_COLORS.sari.soluk;
    if (color === 'tirtikli') return [255, 255, 255];
    const defPal = paletteFor(color, origPalette, custom, 'ust');
    return defPal[cellTone('ust', r, c)] || defPal.normal;
  }
  const tone = cellTone(pattern, r, c);
  const pal = paletteFor(color, origPalette, custom, pattern);
  return (tone && pal[tone]) || pal.normal;
}

const LEGACY_PRESET_MAP = {
  blue: { pattern: 'ust', color: 'mavi' },
  green: { pattern: 'ust', color: 'yesil' },
  red: { pattern: 'ust', color: 'kirmizi' },
  purple: { pattern: 'ust', color: 'mor' },
  minimal: { pattern: 'ust', color: 'renksiz' },
  amberBox: { pattern: null, color: 'sari' },
  scallopBox: { pattern: null, color: 'tirtikli' },
  orig: { pattern: null, color: 'orijinal' },
};

export function migrateTableStyle(tableSpec) {
  const bm = tableSpec && TABLE_BORDER_MODES.includes(tableSpec.borderMode) ? tableSpec.borderMode : null;
  if (tableSpec && typeof tableSpec.color === 'string' && (tableSpec.color === 'orijinal' || tableSpec.color === 'ozel' || TABLE_COLORS[tableSpec.color])) {
    return {
      pattern: TABLE_PATTERNS.includes(tableSpec.pattern) ? tableSpec.pattern : null,
      color: tableSpec.color,
      custom: tableSpec.color === 'ozel' ? cloneCustom(tableSpec.custom) : null,
      ...(bm ? { borderMode: bm } : {}),
    };
  }
  const mapped = tableSpec && tableSpec.presetKey ? LEGACY_PRESET_MAP[tableSpec.presetKey] : null;
  return mapped ? { ...mapped, ...(bm ? { borderMode: bm } : {}) } : { pattern: null, color: 'orijinal', ...(bm ? { borderMode: bm } : {}) };
}

export function classifyRgbToBuiltInColor(rgb) {
  if (!validRgb(rgb)) return 'renksiz';
  const [r, g, b] = rgb;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const delta = mx - mn;
  if (delta < 20 || mx < 28 || mn > 240) return 'renksiz';
  let h = 0;
  if (mx === r) h = 60 * (((g - b) / delta) % 6);
  else if (mx === g) h = 60 * (((b - r) / delta) + 2);
  else h = 60 * (((r - g) / delta) + 4);
  if (h < 0) h += 360;
  if (h < 22 || h >= 332) return 'kirmizi';
  if (h < 72) return 'sari';
  if (h < 168) return 'yesil';
  if (h < 252) return 'mavi';
  return 'mor';
}

export function hasUsableOrigPalette(origPalette) {
  if (!origPalette) return false;
  if (origPalette._rasterSampled) return true;
  const hasLines = (origPalette.innerH || origPalette.innerV || origPalette.outerBorder) && (origPalette.borderWidth ?? 0) > 0;
  const hasHeader = validRgb(origPalette.headerBg) && !rgbEq(origPalette.headerBg, [255, 255, 255]);
  const hasBody = validRgb(origPalette.bodyBg) && !rgbEq(origPalette.bodyBg, [255, 255, 255]);
  const hasCellFills = Array.isArray(origPalette.cellFills)
    && origPalette.cellFills.some((row) => Array.isArray(row) && row.some((c) => validRgb(c) && !rgbEq(c, [255, 255, 255])));
  return !!(hasLines || hasHeader || hasBody || hasCellFills);
}

export function resolveAutoVectorStyle(origPalette, rasterSample = null) {
  if (hasUsableOrigPalette(origPalette)) return { mode: 'orig' };
  if (rasterSample && rasterSample.uniform && rasterSample.palette) {
    return { mode: 'rasterPalette', palette: rasterSample.palette };
  }
  const rgb = (rasterSample && rasterSample.dominantRgb)
    || (origPalette && (origPalette.headerBg || origPalette.bodyBg || origPalette.borderColor))
    || null;
  const color = classifyRgbToBuiltInColor(rgb);
  const pattern = color === 'renksiz' ? 'sade' : 'ust';
  const borderMode = color === 'sari' ? 'cizgili' : null;
  return { mode: 'builtin', color, pattern, borderMode };
}

export function buildTableStyleProps(pattern, color, origPalette, custom = null, borderMode = null) {
  const pal = paletteFor(color, origPalette, custom, pattern, borderMode);
  const hasNullCells = Array.isArray(origPalette?.cellFills)
    && origPalette.cellFills.some((row) => Array.isArray(row) && row.some((v) => v === null));
  const isTransOrig = color === 'orijinal' && !pattern && origPalette
    && (origPalette.bodyBg === null || hasNullCells);
  const bodyBg = isTransOrig ? null : ((color === 'sari' && !pattern) ? pal.soluk : pal.normal);
  const headerBg = cellFill(pattern, color, 0, 0, origPalette, custom);
  const altFill = cellFill(pattern, color, 1, 1, origPalette, custom);
  const altRowBg = altFill && (!bodyBg || !rgbEq(altFill, bodyBg)) ? altFill : null;
  return {
    pattern: pattern || null,
    color,
    borderMode: TABLE_BORDER_MODES.includes(borderMode) ? borderMode : null,
    custom: color === 'ozel' ? cloneCustom(custom) : null,
    origPalette: origPalette ? { ...origPalette, ...(Array.isArray(origPalette.cellFills) ? { cellFills: cloneCellFills(origPalette.cellFills) } : {}) } : origPalette,
    headerBg,
    bodyBg,
    altRowBg,
    borderColor: pal.cizgi,
    borderWidth: pal.borderWidth,
    innerH: pal.innerH,
    innerV: pal.innerV,
    outerBorder: pal.outerBorder,
    radius: pal.radius || 0,
    borderStyle: pal.borderStyle || 'solid',
    noVertLines: !!pal.noVertLines,
    headerAccent: null,
  };
}

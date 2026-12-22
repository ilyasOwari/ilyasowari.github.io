// Pure raster pixel sampler for regular tables whose background artwork is an image or flat box.
// Detects clean uniform cell fills, divider lines, and dominant chromatic hue without touching illustrations.

const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));

function medianChannel(arr) {
  if (!arr.length) return 255;
  arr.sort((a, b) => a - b);
  return arr[arr.length >> 1];
}

function sampleRegionStats(rgba, w, h, x0, y0, x1, y1) {
  const ix0 = clamp(Math.floor(x0), 0, w - 1);
  const iy0 = clamp(Math.floor(y0), 0, h - 1);
  const ix1 = clamp(Math.ceil(x1), ix0 + 1, w);
  const iy1 = clamp(Math.ceil(y1), iy0 + 1, h);
  const rw = ix1 - ix0, rh = iy1 - iy0;
  const nx = Math.min(rw, 13), ny = Math.min(rh, 9);
  const rs = [], gs = [], bs = [];
  let opaqueCount = 0, totalCount = 0;

  for (let j = 0; j < ny; j++) {
    const y = clamp(ix0 >= 0 ? iy0 + Math.floor(((j + 0.5) * rh) / ny) : iy0, iy0, iy1 - 1);
    for (let i = 0; i < nx; i++) {
      const x = clamp(ix0 + Math.floor(((i + 0.5) * rw) / nx), ix0, ix1 - 1);
      totalCount++;
      const off = (y * w + x) * 4;
      const a = rgba[off + 3];
      if (a < 180) continue;
      opaqueCount++;
      rs.push(rgba[off]);
      gs.push(rgba[off + 1]);
      bs.push(rgba[off + 2]);
    }
  }
  if (!rs.length || opaqueCount < Math.max(3, totalCount * 0.4)) {
    return { rgb: null, spread: 999, opaqueRatio: totalCount ? opaqueCount / totalCount : 0 };
  }
  // Ignore dark text-ink outliers when background is lighter than ink
  const medR = medianChannel(rs.slice());
  const medG = medianChannel(gs.slice());
  const medB = medianChannel(bs.slice());
  const medLum = 0.299 * medR + 0.587 * medG + 0.114 * medB;
  const kept = [];
  for (let i = 0; i < rs.length; i++) {
    const lum = 0.299 * rs[i] + 0.587 * gs[i] + 0.114 * bs[i];
    if (medLum > 140 && lum < medLum - 70) continue;
    kept.push([rs[i], gs[i], bs[i]]);
  }
  if (kept.length < Math.max(3, rs.length * 0.45)) {
    return { rgb: [medR, medG, medB], spread: 999, opaqueRatio: opaqueCount / totalCount };
  }
  const kr = kept.map((p) => p[0]), kg = kept.map((p) => p[1]), kb = kept.map((p) => p[2]);
  const r = medianChannel(kr), g = medianChannel(kg), b = medianChannel(kb);
  let madSum = 0;
  for (const [pr, pg, pb] of kept) {
    madSum += (Math.abs(pr - r) + Math.abs(pg - g) + Math.abs(pb - b)) / 3;
  }
  return { rgb: [r, g, b], spread: madSum / kept.length, opaqueRatio: opaqueCount / totalCount };
}

function rgbDist(a, b) {
  if (!a || !b) return 999;
  return (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
}

function sampleLineStroke(rgba, w, h, coords, isVertical, refBg) {
  let hitCount = 0;
  const linePixels = [];
  for (const pos of coords) {
    const p = clamp(Math.round(pos), 1, (isVertical ? w : h) - 2);
    const span = isVertical ? h : w;
    const step = Math.max(2, Math.floor(span / 24));
    let darkHits = 0, probes = 0;
    for (let s = Math.floor(span * 0.1); s < Math.floor(span * 0.9); s += step) {
      probes++;
      let bestRgb = null, bestDiff = -1;
      for (let d = -2; d <= 2; d++) {
        const x = isVertical ? clamp(p + d, 0, w - 1) : s;
        const y = isVertical ? s : clamp(p + d, 0, h - 1);
        const off = (y * w + x) * 4;
        if (rgba[off + 3] < 160) continue;
        const rgb = [rgba[off], rgba[off + 1], rgba[off + 2]];
        const diff = rgbDist(rgb, refBg);
        if (diff > bestDiff) { bestDiff = diff; bestRgb = rgb; }
      }
      if (bestRgb && bestDiff >= 24) {
        darkHits++;
        linePixels.push(bestRgb);
      }
    }
    if (probes > 0 && darkHits / probes >= 0.55) hitCount++;
  }
  if (!hitCount || !linePixels.length) return { present: false, color: null };
  const color = [
    medianChannel(linePixels.map((c) => c[0])),
    medianChannel(linePixels.map((c) => c[1])),
    medianChannel(linePixels.map((c) => c[2])),
  ];
  return { present: hitCount >= Math.max(1, Math.ceil(coords.length * 0.5)), color };
}

export function sampleTableRasterPalette(rgba, w, h, { colFracs, rowFracs } = {}) {
  if (!rgba || !w || !h || !Array.isArray(colFracs) || !Array.isArray(rowFracs)) return null;
  if (colFracs.length < 2 || rowFracs.length < 2) return null;
  const rows = rowFracs.length - 1, cols = colFracs.length - 1;
  const cellFills = [];
  let uniformCells = 0, totalCells = 0;
  const chromaticSamples = [];

  for (let r = 0; r < rows; r++) {
    const rowArr = [];
    const fy0 = rowFracs[r], fy1 = rowFracs[r + 1];
    const padY = (fy1 - fy0) * 0.16;
    for (let c = 0; c < cols; c++) {
      totalCells++;
      const fx0 = colFracs[c], fx1 = colFracs[c + 1];
      const padX = (fx1 - fx0) * 0.12;
      const st = sampleRegionStats(rgba, w, h, (fx0 + padX) * w, (fy0 + padY) * h, (fx1 - padX) * w, (fy1 - padY) * h);
      if (st.rgb) {
        const sat = Math.max(...st.rgb) - Math.min(...st.rgb);
        if (sat >= 20) chromaticSamples.push(st.rgb);
      }
      if (st.rgb && st.spread <= 14) {
        uniformCells++;
        rowArr.push(st.rgb);
      } else {
        rowArr.push(null);
      }
    }
    cellFills.push(rowArr);
  }

  let dominantRgb = null;
  if (chromaticSamples.length) {
    dominantRgb = [
      medianChannel(chromaticSamples.map((c) => c[0])),
      medianChannel(chromaticSamples.map((c) => c[1])),
      medianChannel(chromaticSamples.map((c) => c[2])),
    ];
  }

  const uniformRatio = totalCells ? uniformCells / totalCells : 0;
  const bodyCandidates = [];
  for (let r = (rows > 1 ? 1 : 0); r < rows; r++) {
    for (const c of cellFills[r]) if (c) bodyCandidates.push(c);
  }
  const refBg = bodyCandidates.length
    ? [
      medianChannel(bodyCandidates.map((c) => c[0])),
      medianChannel(bodyCandidates.map((c) => c[1])),
      medianChannel(bodyCandidates.map((c) => c[2])),
    ]
    : [255, 255, 255];

  const innerX = colFracs.slice(1, -1).map((f) => f * w);
  const innerY = rowFracs.slice(1, -1).map((f) => f * h);
  const outerX = [1, w - 2];
  const outerY = [1, h - 2];
  const iv = innerX.length ? sampleLineStroke(rgba, w, h, innerX, true, refBg) : { present: false, color: null };
  const ih = innerY.length ? sampleLineStroke(rgba, w, h, innerY, false, refBg) : { present: false, color: null };
  const ov = sampleLineStroke(rgba, w, h, outerX, true, refBg);
  const oh = sampleLineStroke(rgba, w, h, outerY, false, refBg);

  const hasLines = ih.present || iv.present || (oh.present && ov.present);
  const borderColor = ih.color || iv.color || oh.color || ov.color || [203, 213, 225];
  const headerCandidates = (cellFills[0] || []).filter(Boolean);
  const headerBg = headerCandidates.length
    ? [
      medianChannel(headerCandidates.map((c) => c[0])),
      medianChannel(headerCandidates.map((c) => c[1])),
      medianChannel(headerCandidates.map((c) => c[2])),
    ]
    : null;
  const hasNonWhiteFill = cellFills.flat().some((c) => c && (c[0] < 245 || c[1] < 245 || c[2] < 245));
  const uniform = uniformRatio >= 0.85 && (hasLines || hasNonWhiteFill);

  return {
    uniform,
    uniformRatio,
    dominantRgb,
    palette: {
      headerBg,
      bodyBg: refBg,
      altRowBg: null,
      cellFills,
      borderColor,
      borderWidth: hasLines ? 0.75 : 0,
      innerH: ih.present,
      innerV: iv.present,
      outerBorder: oh.present && ov.present,
      radius: 0,
      borderStyle: 'solid',
      noVertLines: !iv.present,
      headerAccent: null,
      _rasterSampled: uniform,
    },
  };
}

export function sampleCanvasTablePalette(canvas, colFracs, rowFracs) {
  if (!canvas || !canvas.width || !canvas.height || typeof canvas.getContext !== 'function') return null;
  try {
    const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx2d) return null;
    const img = ctx2d.getImageData(0, 0, canvas.width, canvas.height);
    return sampleTableRasterPalette(img.data, canvas.width, canvas.height, { colFracs, rowFracs });
  } catch {
    return null;
  }
}

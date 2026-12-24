// Per-page 3-corridor automatic architecture + manual "Görsel Modu":
//   Corridor 1 ('modular')   : Clean PDFs -> full block & native font editing
//   Corridor 2 ('flatBg')    : Heavy Canva/illustrated pages -> separated visual islands + live text on top
//   Corridor 3 ('safePatch') : Scanned / outlined-curve text / broken Unicode -> visual image/patch editing
import { analyzeVisualLayers } from '../pdf/detectStoryDoc.js';
import { renderStoryBackdrop } from '../render/preview.js';
import {
  buildStoryGfx, extractStoryTextGroups, buildTextEntry,
  resolveVerticalTextOverlaps, convertStoryPage,
} from './storyConvert.js';
import { liftGroupGlyphs } from './storyGlyphs.js';
import { segmentPage } from '../segmentation/segment.js';
import { newId } from '../../model/blockOps.js';
import { putImage } from '../../core/imageStore.js';
import { snapshotPage } from '../../core/history.js';

// Centralized single-location thresholds for easy calibration across PDF publishers
export const CORRIDOR_THRESHOLDS = {
  // Corridor 3 (Görsel Modu — scanned / outlined curves / broken Unicode)
  minVisibleGlyphs: 25,
  minOutlinedPaths: 320,
  outlinedToGlyphRatio: 2.5,
  minBrokenGlyphSample: 20,
  maxBrokenGlyphRatio: 0.35,
  // Top header strip (decorative banners confined here stay in Corridor 1)
  topHeaderBandFrac: 0.18,
  maxCleanBodyColoredFills: 32,
  // Corridor 2 (Görsel Ada + Canlı Metin — Canva / rich illustrated design)
  minBodyColoredFills: 80,
  minRichSpreadAreaFrac: 0.28,
  minHeavyVectorPaths: 650,
  minHeavySpreadAreaFrac: 0.42,
  minTextOverImageCount: 3,
  minOverlappingImagePairs: 1,
  storyScoreThreshold: 4,
  // A4/A3 print-balanced visual island rendering & bubble cap
  islandScale: 2.0,
  islandMaxSidePx: 1800,
  islandJpegQuality: 0.85,
  maxBubbleLines: 4,
  // Thresholds for graphic-heavy low-text poster/cover pages
  maxPosterRealWords: 12,
  minPosterVisualAreaFrac: 0.45,
};

function countPosterRealWords(glyphs = [], geo = null) {
  const vis = [];
  const topLim = geo ? (geo.height || 842) * 0.08 : 0;
  const botLim = geo ? (geo.height || 842) * 0.92 : Infinity;
  for (const g of glyphs || []) {
    if (!g) continue;
    const raw = g.g || g;
    const tr = raw.Tr ?? g.Tr;
    if (tr === 3 || tr === 7) continue;
    const u = g.uni ?? raw.uni ?? '';
    if (g.space || !u || /^\s+$/.test(u)) continue;
    const b = g.ub || g.b || raw.ub || raw.b;
    if (!b) continue;
    vis.push({
      u, b,
      cx: (b.x0 + b.x1) * 0.5,
      cy: (b.y0 + b.y1) * 0.5,
      sz: g.hsize || g.size || raw.hsize || raw.size || 10,
    });
  }
  if (!vis.length) return 0;
  vis.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  const words = [];
  let cur = '';
  let last = null;
  for (const g of vis) {
    const gapX = last ? (g.b.x0 - last.b.x1) : 0;
    const sameLine = last && Math.abs(g.cy - last.cy) <= Math.max(4, last.sz * 0.55);
    const sameWord = sameLine && gapX >= -last.sz * 0.25 && gapX <= last.sz * 0.28;
    if (sameWord) cur += g.u;
    else {
      if (cur) words.push({ txt: cur, cy: last.cy });
      cur = g.u;
    }
    last = g;
  }
  if (cur && last) words.push({ txt: cur, cy: last.cy });
  let count = 0;
  for (const w of words) {
    const clean = w.txt.trim();
    if (/^\d{1,3}$/.test(clean) && geo && (w.cy <= topLim || w.cy >= botLim)) continue;
    const alnum = clean.match(/[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü0-9]/g) || [];
    if (alnum.length >= 2) count++;
  }
  return count;
}

function estimateVisualAreaFrac(gfx = [], bgItems = [], geo = null) {
  const pw = (geo && geo.width) || 595, ph = (geo && geo.height) || 842;
  const cols = 20, rows = 28;
  const cellW = pw / cols, cellH = ph / rows;
  const hit = new Uint8Array(cols * rows);
  let hRules = 0, vRules = 0;
  const mark = (b) => {
    if (!b) return;
    const x0 = Math.max(0, Math.floor(b.x0 / cellW)), x1 = Math.min(cols - 1, Math.floor((b.x1 - 0.1) / cellW));
    const y0 = Math.max(0, Math.floor(b.y0 / cellH)), y1 = Math.min(rows - 1, Math.floor((b.y1 - 0.1) / cellH));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) hit[y * cols + x] = 1;
  };
  for (const a of [...(gfx || []), ...(bgItems || [])]) {
    if (!a || !a.b) continue;
    const w = a.b.x1 - a.b.x0, h = a.b.y1 - a.b.y0;
    if (a.kind === 'path' && (a.fill || a.stroke)) {
      if (h <= 4 && w >= pw * 0.25) hRules++;
      if (w <= 4 && h >= ph * 0.20) vRules++;
    }
    if (a.kind === 'image' || a.kind === 'shading') { mark(a.b); continue; }
    // large page/card fills are backgrounds, not "illustration area"
    if (a.kind === 'path' && a.fill && (a.ca ?? 1) > 0.15) {
      if (a.rgb && a.rgb[0] > 242 && a.rgb[1] > 242 && a.rgb[2] > 242) continue;
      if (w * h >= pw * ph * 0.35) continue;
      mark(a.b);
    }
  }
  let filled = 0;
  for (let i = 0; i < hit.length; i++) if (hit[i]) filled++;
  return { frac: filled / hit.length, isRuledTable: hRules >= 3 && vRules >= 2 };
}

export function detectSafePatchSignals({ glyphs = [], gfx = [], bgItems = [], interpFailed = false, geo = null } = {}) {
  const T = CORRIDOR_THRESHOLDS;
  if (interpFailed) {
    return {
      isSafePatch: true,
      reason: 'interpFailed',
      metrics: { visibleGlyphs: 0, brokenGlyphs: 0, brokenRatio: 0, letterSizedPaths: 0, pathCount: gfx.length, realWordCount: 0, visualAreaFrac: 0 },
    };
  }
  let visibleGlyphs = 0;
  let brokenGlyphs = 0;
  for (const g of glyphs || []) {
    if (!g) continue;
    const raw = g.g || g;
    const tr = raw.Tr ?? g.Tr;
    if (tr === 3 || tr === 7) continue;
    const u = g.uni ?? raw.uni ?? '';
    if (g.space || /^\s+$/.test(u)) continue;
    visibleGlyphs++;
    if (!u || u.includes('\uFFFD') || u.codePointAt(0) < 32 || /^[\uE000-\uF8FF]+$/.test(u)) {
      brokenGlyphs++;
    }
  }
  const brokenRatio = visibleGlyphs > 0 ? brokenGlyphs / visibleGlyphs : 0;

  let letterSizedPaths = 0;
  let compoundOutlinedSubpaths = 0;
  let compoundOutlinedCurves = 0;
  for (const a of gfx || []) {
    if (!a || a.kind !== 'path' || !a.b) continue;
    const w = a.b.x1 - a.b.x0, h = a.b.y1 - a.b.y0;
    if (w >= 1.5 && w <= 24 && h >= 2.5 && h <= 28 && w * h <= 450) letterSizedPaths++;
    if (a.fill && a.item) {
      const nSub = a.item.nSub || 1;
      const nCurves = a.item.nCurves || 0;
      if (nSub >= 3) {
        compoundOutlinedSubpaths += nSub;
        compoundOutlinedCurves += nCurves;
      }
    }
  }
  const realWordCount = countPosterRealWords(glyphs, geo);
  const { frac: visualAreaFrac, isRuledTable } = estimateVisualAreaFrac(gfx, bgItems, geo);

  const metrics = {
    visibleGlyphs,
    brokenGlyphs,
    brokenRatio: Math.round(brokenRatio * 1000) / 1000,
    letterSizedPaths,
    pathCount: (gfx || []).length,
    realWordCount,
    visualAreaFrac: Math.round(visualAreaFrac * 1000) / 1000,
    isRuledTable,
  };

  // Mixed pages with abundant real text (>=250 visible glyphs) alongside outlined board/artwork
  // paths stay out of hard safePatch so real text remains editable in Story mode (flatBg).
  if (visibleGlyphs < 250 && letterSizedPaths >= T.minOutlinedPaths && letterSizedPaths > visibleGlyphs * T.outlinedToGlyphRatio) {
    return { isSafePatch: true, reason: 'outlinedText', metrics };
  }
  // Compound-path outlined-text forms/documents: whole words/sentences merged into filled paths
  // with hundreds of glyph subpaths & curves while almost no real text glyphs exist.
  if (visibleGlyphs < 40 && realWordCount <= 4 && compoundOutlinedSubpaths >= 450 && compoundOutlinedCurves >= 1200) {
    return { isSafePatch: true, reason: 'outlinedText', metrics };
  }
  if (visibleGlyphs >= T.minBrokenGlyphSample && brokenRatio >= T.maxBrokenGlyphRatio) {
    return { isSafePatch: true, reason: 'brokenUnicode', metrics };
  }
  // a scan-like page: almost no real glyphs, but a photo/shading covers the sheet
  const pageArea = Math.max(1, ((geo && geo.width) || 595) * ((geo && geo.height) || 842));
  let imageArea = 0;
  for (const a of [...(gfx || []), ...(bgItems || [])]) {
    if (a && a.b && (a.kind === 'image' || a.kind === 'shading')) {
      imageArea += Math.max(0, (a.b.x1 - a.b.x0) * (a.b.y1 - a.b.y0));
    }
  }
  const hasPageImage = imageArea >= pageArea * 0.40;
  if (visibleGlyphs < T.minVisibleGlyphs && realWordCount < 2 && hasPageImage) {
    return { isSafePatch: true, reason: 'noText', metrics };
  }
  if (realWordCount <= T.maxPosterRealWords && visualAreaFrac >= T.minPosterVisualAreaFrac && !isRuledTable) {
    return { isSafePatch: true, reason: 'heavyVisualLowText', metrics };
  }
  return { isSafePatch: false, reason: null, metrics };
}

// Reasons that must skip modular clustering. "heavyVisualLowText" is soft:
// a Canva/illustrated page with extractable text should still become flatBg.
export function isHardSafePatch(sig) {
  return !!(sig && sig.isSafePatch && sig.reason !== 'heavyVisualLowText');
}

function hasFusedMultiCardMegaBlock(an, bodyColoredFills, isRuledTable) {
  // 3-lock universal safety net: route to Story Mode only when Modular segmentation
  // provably fused 3+ distinct colored text-bearing cards into one giant block.
  if (isRuledTable) return false;
  if (bodyColoredFills < 6) return false;
  const pageArea = Math.max(1, ((an.geo && an.geo.width) || 595) * ((an.geo && an.geo.height) || 842));
  const blocks = (an.seg && an.seg.blocks) || [];
  const gfx = (an.atoms && an.atoms.gfx) || [];
  const paras = ((an.atoms && an.atoms.paras) || []).filter((p) => p && p.b && !p.decor);
  for (const b of blocks) {
    if (!b || b.watermark || b._outerFrame || b._cleanBg || b._ghostBg || b.inserted) continue;
    const bs = b.s || 1;
    const bw = (b.bw || 0) * bs, bh = (b.bh || 0) * bs;
    if ((bw * bh) / pageArea < 0.35) continue;
    const bx0 = b.x - 2, by0 = b.y - 2, bx1 = b.x + bw + 2, by1 = b.y + bh + 2;
    const seen = new Set();
    const cards = [];
    for (const g of gfx) {
      if (!g || g.kind !== 'path' || !g.fill || !Array.isArray(g.rgb) || !g.b) continue;
      const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
      if (gw < 60 || gh < 35) continue;
      const [r, gr, bl] = g.rgb;
      if (Math.min(r, gr, bl) > 235 || Math.max(r, gr, bl) < 35) continue;
      if (g.b.x0 < bx0 || g.b.x1 > bx1 || g.b.y0 < by0 || g.b.y1 > by1) continue;
      const key = `${Math.round(g.b.x0 / 12)},${Math.round(g.b.y0 / 12)},${Math.round(gw / 12)},${Math.round(gh / 12)}`;
      if (seen.has(key)) continue;
      // Ignore concentric/nested rings of one illustration (e.g. glow/bevel layers)
      const gArea = gw * gh;
      const concentric = cards.some((cb) => {
        const iw = Math.min(cb.x1, g.b.x1) - Math.max(cb.x0, g.b.x0);
        const ih = Math.min(cb.y1, g.b.y1) - Math.max(cb.y0, g.b.y0);
        if (iw <= 0 || ih <= 0) return false;
        const cArea = (cb.x1 - cb.x0) * (cb.y1 - cb.y0);
        return iw * ih > 0.55 * Math.min(cArea, gArea);
      });
      if (concentric) continue;
      seen.add(key);
      cards.push(g.b);
    }
    if (cards.length < 3) continue;
    let cardsWithText = 0;
    for (const cb of cards) {
      if (paras.some((p) => Math.min(p.b.x1, cb.x1) - Math.max(p.b.x0, cb.x0) > 12 && Math.min(p.b.y1, cb.y1) - Math.max(p.b.y0, cb.y0) > 6)) {
        cardsWithText++;
        if (cardsWithText >= 3) return true;
      }
    }
  }
  return false;
}

function isBodyColoredFill(a, headerCutY) {
  if (!a || a.kind !== 'path' || !a.fill || !Array.isArray(a.rgb) || !a.b) return false;
  // Thin filled border/rule strips (e.g. Word/HTML 0.5-3pt table borders) are rules, not body illustrations.
  const bw = a.b.x1 - a.b.x0, bh = a.b.y1 - a.b.y0;
  if (Math.min(bw, bh) <= 3.5) return false;
  const [r, g, b] = a.rgb;
  if (Math.min(r, g, b) > 235 || Math.max(r, g, b) < 35) return false;
  const cy = (a.b.y0 + a.b.y1) * 0.5;
  return cy > headerCutY || a.b.y1 > headerCutY + 12;
}

export function classifyPageTier(an, { workDoc = null } = {}) {
  void workDoc;
  const T = CORRIDOR_THRESHOLDS;
  if (!an || !an.geo) {
    return { tier: 'modular', reason: 'empty', score: 0, metrics: {} };
  }
  const glyphs = (an.interp && an.interp.glyphs) || [];
  const gfx = (an.atoms && an.atoms.gfx) || [];
  const bgItems = (an.atoms && an.atoms.bgItems) || [];
  const patchSig = detectSafePatchSignals({
    glyphs,
    gfx,
    bgItems,
    geo: an.geo,
    interpFailed: !!(an.interp && an.interp.failed),
  });
  if (isHardSafePatch(patchSig)) {
    return { tier: 'safePatch', reason: patchSig.reason, score: 0, metrics: patchSig.metrics };
  }
  const layer = analyzeVisualLayers(an);
  const blockFlatBg = !!(layer.metrics.isExamOrMultiCol || layer.metrics.isWordOrArrowList || layer.metrics.isDisjointPhotoGrid);

  const pageW = an.geo.width || 595;
  const pageH = an.geo.height || 842;
  const pageArea = Math.max(1, pageW * pageH);
  const headerCutY = pageH * T.topHeaderBandFrac;
  let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
  let bodyColoredFills = 0;
  const seenFillKey = new Set();
  const cfGridCols = 10, cfGridRows = 14;
  const cfCellW = pageW / cfGridCols, cfCellH = pageH / cfGridRows;
  const cfCells = new Set();
  for (const g of gfx) {
    if (!g?.b) continue;
    if (g.b.x0 < gx0) gx0 = g.b.x0;
    if (g.b.y0 < gy0) gy0 = g.b.y0;
    if (g.b.x1 > gx1) gx1 = g.b.x1;
    if (g.b.y1 > gy1) gy1 = g.b.y1;
    if (isBodyColoredFill(g, headerCutY)) {
      // Deduplicate stacked/co-located drop-shadow or blend paths inside one clipart
      const bw = g.b.x1 - g.b.x0, bh = g.b.y1 - g.b.y0;
      const key = `${Math.round(g.b.x0 / 6)},${Math.round(g.b.y0 / 6)},${Math.round(bw / 8)},${Math.round(bh / 8)}`;
      if (!seenFillKey.has(key)) {
        seenFillKey.add(key);
        bodyColoredFills++;
      }
      const x0 = Math.max(0, Math.floor(g.b.x0 / cfCellW));
      const x1 = Math.min(cfGridCols - 1, Math.floor((g.b.x1 - 0.1) / cfCellW));
      const y0 = Math.max(0, Math.floor(g.b.y0 / cfCellH));
      const y1 = Math.min(cfGridRows - 1, Math.floor((g.b.y1 - 0.1) / cfCellH));
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) cfCells.add(cy * cfGridCols + cx);
    }
  }
  const cfSpreadFrac = cfCells.size / (cfGridCols * cfGridRows);
  const gfxSpanArea = gx1 > gx0 && gy1 > gy0 ? (gx1 - gx0) * (gy1 - gy0) : 0;
  const textAtoms = (an.seg && an.seg.textAtoms) || [];
  let mcqChoiceLines = 0;
  for (const l of textAtoms) {
    if (l && !l.decor && /^\s*[A-E]\)\s*\S/.test(l.text || '')) mcqChoiceLines++;
  }
  const isMcqExamPage = !!(layer.metrics.isExamOrMultiCol && mcqChoiceLines >= 4
    && (layer.metrics.overlappingImagePairs || 0) === 0
    && (layer.metrics.textOverImageCount || 0) < T.minTextOverImageCount
    && cfSpreadFrac < 0.45);
  const richBodyDesign = !isMcqExamPage && bodyColoredFills >= T.minBodyColoredFills
    && gfxSpanArea >= pageArea * T.minRichSpreadAreaFrac
    && cfSpreadFrac >= 0.22;
  const heavyVectors = gfx.length >= T.minHeavyVectorPaths && gfxSpanArea >= pageArea * T.minHeavySpreadAreaFrac && !blockFlatBg;
  const manyTextOverImg = (layer.metrics.textOverImageCount || 0) >= T.minTextOverImageCount && !blockFlatBg;
  const ovImgs = (layer.metrics.overlappingImagePairs || 0) >= T.minOverlappingImagePairs;
  const hasFullBgArt = bgItems.some((a) => a && (a.kind === 'image' || a.kind === 'shading') && a.b
    && ((a.b.x1 - a.b.x0) * (a.b.y1 - a.b.y0)) >= pageArea * 0.40);
  const topBannerOnly = !ovImgs && !hasFullBgArt && (layer.metrics.textOverImageCount || 0) < T.minTextOverImageCount
    && bodyColoredFills <= T.maxCleanBodyColoredFills && gfx.length < T.minHeavyVectorPaths;

  const extraMetrics = { ...layer.metrics, ...patchSig.metrics, bodyColoredFills, cfSpreadFrac: Math.round(cfSpreadFrac * 100) / 100 };
  if (richBodyDesign) {
    return { tier: 'flatBg', reason: 'richBodyDesign', score: Math.max(layer.score, T.storyScoreThreshold), metrics: extraMetrics };
  }
  if (!topBannerOnly && ((layer.isStoryPage && !blockFlatBg) || heavyVectors || manyTextOverImg)) {
    return {
      tier: 'flatBg',
      reason: heavyVectors && !layer.isStoryPage ? 'heavyVectors' : (layer.reasons[0] || 'layeredDesign'),
      score: layer.score,
      metrics: extraMetrics,
    };
  }
  // Never auto-downgrade pages that have real readable vector words (`heavyVisualLowText`)
  // into `safePatch` (which wipes selectable blocks); keep them modular so every block stays clickable.
  if (patchSig.isSafePatch && patchSig.reason === 'heavyVisualLowText' && (patchSig.metrics?.visibleGlyphs || 0) === 0) {
    return { tier: 'safePatch', reason: patchSig.reason, score: 0, metrics: extraMetrics };
  }
  if (hasFusedMultiCardMegaBlock(an, bodyColoredFills, !!patchSig.metrics?.isRuledTable)) {
    return { tier: 'flatBg', reason: 'fusedMultiCard', score: Math.max(layer.score, T.storyScoreThreshold), metrics: extraMetrics };
  }
  return { tier: 'modular', reason: 'clean', score: layer.score, metrics: extraMetrics };
}

export function getEffectivePageMode(session, page) {
  if (!page) return 'modular';
  if (page._pageMode) return page._pageMode;
  if (page._storyConverted) return 'story';
  if (session && page.srcIndex !== null && page.srcIndex !== undefined && session.analyses?.has?.(page.srcIndex)) {
    const an = session.analyses.get(page.srcIndex);
    if (an?.seg?.autoPageMode) return an.seg.autoPageMode;
  }
  return 'modular';
}

export async function flattenPageKeepText(session, page, {
  scale = CORRIDOR_THRESHOLDS.islandScale, quality = CORRIDOR_THRESHOLDS.islandJpegQuality, renderBackdrop = renderStoryBackdrop,
} = {}) {
  if (!session || !page || page.srcIndex === null || page.srcIndex === undefined) {
    return { converted: false, textCount: 0 };
  }
  const an = session.analysis(page.srcIndex);
  const pw = page.w || (an.geo && an.geo.width) || 595;
  const ph = page.h || (an.geo && an.geo.height) || 842;
  const { gfx } = buildStoryGfx(an, pw, ph);
  const groups = extractStoryTextGroups(an, { gfxOverride: gfx, matchBubbles: false });
  await liftGroupGlyphs(session, page, groups);
  const effScale = Math.min(scale, CORRIDOR_THRESHOLDS.islandMaxSidePx / Math.max(1, pw, ph));
  const bgUrl = await renderBackdrop(session, an, {
    dropItemSet: null,
    removeGlyphSet: null,
    scale: effScale,
    quality,
  });
  const ghostBlock = {
    id: newId('b'),
    kind: 'inserted',
    x: 0,
    y: 0,
    s: 1,
    bw: pw,
    bh: ph,
    parts: [],
    free: true,
    behind: true,
    _cleanBg: true,
    _ghostBg: true,
    inserted: { type: 'image', imgId: putImage(bgUrl) },
  };
  const entries = [];
  for (let i = 0; i < groups.length; i++) {
    entries.push(await buildTextEntry(groups[i], null, page, true));
    if (i > 0 && i % 25 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  resolveVerticalTextOverlaps(entries, ph, pw);
  page.blocks = [ghostBlock, ...entries.map((e) => e.block)];
  page.erase = [{ x: 0, y: 0, w: pw, h: ph, mode: 'white', storyBaseWipe: true, cleanBgId: ghostBlock.id }];
  page.deleted = [];
  page._storyConverted = true;
  page._pageMode = 'flatBg';
  page.version = (page.version || 0) + 1;
  return { converted: true, textCount: entries.length };
}

export function hasBlankPageImages(page) {
  return !!(page && (page.srcIndex === null || page.srcIndex === undefined)
    && Array.isArray(page.blocks)
    && page.blocks.some((b) => b && !b._cleanBg && !b._ghostBg && b.inserted && b.inserted.type === 'image'));
}

export async function applyPageMode(session, page, mode, opts = {}) {
  if (!session || !page) return false;
  if (page.srcIndex === null || page.srcIndex === undefined) {
    if (mode === 'safePatch') {
      if (!hasBlankPageImages(page)) return false;
      for (const b of page.blocks || []) {
        if (b && !b._scanCutout && !b._cleanBg && !b._ghostBg) b._safePatchEmbedded = true;
      }
      page._storyConverted = false;
      page._pageMode = 'safePatch';
      page.version = (page.version || 0) + 1;
      return true;
    }
    if (mode === 'modular') {
      for (const b of page.blocks || []) {
        if (b && b._safePatchEmbedded) delete b._safePatchEmbedded;
      }
      page._pageMode = 'modular';
      page.version = (page.version || 0) + 1;
      return true;
    }
    return false;
  }
  if (mode === 'modular') {
    const an = session.analysis(page.srcIndex);
    if (an.seg && an.seg.autoPageMode === 'safePatch' && !an.seg.regularBlocks) {
      an.seg.regularBlocks = segmentPage(an.interp, an.geo, { forceModular: true }).blocks;
    }
    page.blocks = structuredClone((an.seg && (an.seg.regularBlocks || an.seg.blocks)) || []);
    page.deleted = [];
    page.erase = [];
    page._storyConverted = false;
    page._pageMode = 'modular';
    page.version = (page.version || 0) + 1;
    return true;
  }
  if (mode === 'flatBg') {
    if (opts && opts.renderBackdrop) {
      await flattenPageKeepText(session, page, opts);
    } else {
      await convertStoryPage(session, page, {
        scale: CORRIDOR_THRESHOLDS.islandScale,
        quality: CORRIDOR_THRESHOLDS.islandJpegQuality,
        ...opts,
      });
      page._pageMode = 'flatBg';
    }
    return true;
  }
  if (mode === 'story') {
    await convertStoryPage(session, page, {
      scale: CORRIDOR_THRESHOLDS.islandScale,
      quality: CORRIDOR_THRESHOLDS.islandJpegQuality,
      ...opts,
    });
    page._pageMode = 'story';
    return true;
  }
  if (mode === 'safePatch') {
    page.blocks = [];
    page.deleted = [];
    page.erase = [];
    page._storyConverted = false;
    page._pageMode = 'safePatch';
    page.version = (page.version || 0) + 1;
    return true;
  }
  return false;
}

/**
 * Initialize first page corridor immediately on document open and enqueue remaining
 * Corridor 2 / Corridor 3 pages in background per-page without forcing document-wide mode.
 */
export async function initDocumentCorridors(app, s, restore, mountStoryConvertBar) {
  if (restore) {
    for (const p of s.pages || []) if (p) p.storyPending = false;
    s.isStoryDoc = !!s.pages.some((p) => p && (p._storyConverted || p._targetTier === 'flatBg'));
    app.showEditor(restore._view || null);
    app.storyQueue = app.storyQueue || null;
    const unpreparedIds = (s.pages || [])
      .filter((p) => p && p.srcIndex !== null && p.srcIndex !== undefined && !p._storyConverted && !p._storyNoop && p._pageMode !== 'safePatch' && p._pageMode !== 'modular' && (p.blocks === null || p._targetTier === 'flatBg'))
      .map((p) => p.id);
    const openIdx = (restore._view && Number.isInteger(restore._view.pageIndex) && restore._view.pageIndex >= 0 && restore._view.pageIndex < s.pages.length)
      ? restore._view.pageIndex : 0;
    const openPg = s.pages[openIdx];
    if (openPg && openPg.srcIndex !== null && openPg.srcIndex !== undefined && !openPg._storyConverted && !openPg._storyNoop && openPg._pageMode !== 'safePatch' && openPg._targetTier === 'flatBg' && app.storyQueue) {
      openPg.storyPending = true;
      if (!app.storyBar && mountStoryConvertBar) { app.storyBar = mountStoryConvertBar(app, app.storyQueue); app.storyBar.show(); }
      app.storyQueue.enqueuePages([openPg.id], { front: true });
      if (app.storyBar) app.storyBar.update(app.storyQueue.getState());
    }
    if (unpreparedIds.length > 0 && typeof s.analyzeAllInBackground === 'function') {
      startBackgroundCorridorAnalysis(app, s, mountStoryConvertBar, { fallbackIdx: openIdx, onlyIds: new Set(unpreparedIds) });
    }
    return;
  }
  s.isStoryDoc = false;
  // Convert ONLY the initially visible page synchronously, and auto-queue at most
  // the open page + 1 lookahead page in the background; remaining Story pages
  // convert on-demand when visited (or via "Tüm sayfaları dönüştür" in storyBar).
  const openIdx = (restore && restore._view && Number.isInteger(restore._view.pageIndex) && restore._view.pageIndex >= 0 && restore._view.pageIndex < s.pages.length)
    ? restore._view.pageIndex : 0;
  const openPg = s.pages[openIdx];
  let openIsStory = false;
  if (openPg && openPg.srcIndex !== null && !openPg._storyConverted) {
    try {
      const an0 = s.analysis(openPg.srcIndex);
      const t0 = classifyPageTier(an0, { workDoc: s.workDoc }).tier;
      openPg._targetTier = t0;
      if (t0 === 'flatBg') {
        s.isStoryDoc = true;
        openIsStory = true;
        openPg.storyPending = true;
        if (!app.storyQueue) {
          await convertStoryPage(s, openPg, {
            scale: CORRIDOR_THRESHOLDS.islandScale,
            quality: CORRIDOR_THRESHOLDS.islandJpegQuality,
          });
          openPg.storyPending = false;
          openPg._pageMode = 'story';
          openPg.initial = snapshotPage(openPg);
          if (s.evictAnalysis) s.evictAnalysis(openPg.srcIndex);
          openIsStory = false;
        }
      } else if (t0 === 'safePatch') {
        openPg.blocks = [];
        openPg.deleted = [];
        openPg.erase = [];
        openPg._storyConverted = false;
        openPg.storyPending = false;
        openPg._pageMode = 'safePatch';
        openPg.initial = snapshotPage(openPg);
      } else {
        openPg.storyPending = false;
        openPg._pageMode = 'modular';
      }
    } catch (err) { console.warn('corridor open-page init failed', err); }
  }
  // Show the original PDF IMMEDIATELY with zero startup freeze; open page + next page convert cleanly in priority order.
  app.showEditor(restore && restore._view ? restore._view : null);
  if (openIsStory && app.storyQueue && openPg) {
    if (!app.storyBar && mountStoryConvertBar) {
      app.storyBar = mountStoryConvertBar(app, app.storyQueue);
      app.storyBar.show();
    }
    app.storyQueue.enqueuePages([openPg.id], { front: true });
    if (app.storyBar) app.storyBar.update(app.storyQueue.getState());
  }
  startBackgroundCorridorAnalysis(app, s, mountStoryConvertBar, { fallbackIdx: openIdx });
}

export function startBackgroundCorridorAnalysis(app, s, mountStoryConvertBar, { fallbackIdx = 0, onlyIds = null } = {}) {
  const pausePred = () => !!(app.storyQueue && !app.storyQueue.fastMode && app.storyQueue.interactionGate && app.storyQueue.interactionGate.isBusy(220));
  Object.defineProperty(pausePred, 'fast', { get: () => !!(app.storyQueue && (app.storyQueue.fastMode || app.storyQueue._enqueueAllRequested)) });
  s.analyzeAllInBackground(null, (pg, an) => {
    if (app.session !== s || s._disposed) return;
    const t = classifyPageTier(an, { workDoc: s.workDoc }).tier;
    pg._targetTier = t;
    if (t === 'flatBg') {
      s.isStoryDoc = true;
      pg.storyPending = true;
      const curId = app.workspace && app.workspace.currentPageId ? app.workspace.currentPageId() : null;
      const curIdx = curId ? Math.max(0, s.pages.findIndex((p) => p.id === curId)) : fallbackIdx;
      const pgIdx = s.pages.indexOf(pg);
      if (app.storyQueue && (app.storyQueue.fastMode || app.storyQueue._enqueueAllRequested || (pgIdx >= curIdx && pgIdx <= curIdx + 1))) {
        app.storyQueue.enqueuePages([pg.id]);
      } else if (app.storyQueue && app.storyQueue._scheduleSlowTrickle) {
        app.storyQueue._scheduleSlowTrickle();
      }
      if (!app.storyBar && mountStoryConvertBar && app.storyQueue) {
        app.storyBar = mountStoryConvertBar(app, app.storyQueue);
      }
      if (app.storyBar && app.storyQueue) {
        app.storyBar.show();
        app.storyBar.update(app.storyQueue.getState());
      }
    } else if (t === 'safePatch') {
      pg.blocks = [];
      pg.deleted = [];
      pg.erase = [];
      pg._storyConverted = false;
      pg.storyPending = false;
      pg._pageMode = 'safePatch';
      pg.version = (pg.version || 0) + 1;
      pg.initial = snapshotPage(pg);
      if (app.rasters && app.rasters.dropPage) app.rasters.dropPage(pg.id);
      if (app.bus && app.bus.emit) app.bus.emit('page:changed', pg);
      if (app.ribbon && app.ribbon.update) app.ribbon.update();
      if (app.mobileShell && app.mobileShell.sync) app.mobileShell.sync();
      if (app.storyBar && app.storyQueue) app.storyBar.update(app.storyQueue.getState());
    } else {
      pg.storyPending = false;
      pg._pageMode = 'modular';
      if (app.storyBar && app.storyQueue) app.storyBar.update(app.storyQueue.getState());
    }
    const allDone = app.storyQueue && app.storyQueue._enqueueAllRequested
      && s.pages.every((p) => !p || p.srcIndex === null || p._targetTier || p._storyConverted || p._storyNoop || p._pageMode);
    if (allDone && !app.storyQueue.running && !app.storyQueue.queue.length) {
      app.storyQueue._enqueueAllRequested = false;
      if (app.storyQueue._autoResetFast) {
        app.storyQueue._autoResetFast = false;
        app.storyQueue.setFastMode(false);
      }
    }
  }, () => (app.workspace && app.workspace.currentPageId ? app.workspace.currentPageId() : null),
  pausePred,
  onlyIds);
}

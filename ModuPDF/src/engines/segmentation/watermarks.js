// Watermark cleanup, page-spanning outer frame isolation, and graphic/text layer ordering.
import { unionBox, boxArea } from '../../core/geometry.js';
import { isLockedDiagram } from './diagramIslands.js';

const PAD = 1.2;
const lum = (c) => (c ? 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] : 0);
const isPale = (c) => !!(c && lum(c) > 200);
const isDark = (c) => !c || lum(c) < 165;
const over = (a, b, pad = 0) => Math.min(a.x1, b.x1 + pad) > Math.max(a.x0, b.x0 - pad) && Math.min(a.y1, b.y1 + pad) > Math.max(a.y0, b.y0 - pad);

export function extractWatermarks(textAtoms, gfx, geo, bgItems = [], nid = (p) => p + Math.random().toString(36).slice(2, 7)) {
  const empty = { textAtoms, gfx, wmBlocks: [], wmItemSet: new Set(), wmGlyphSet: new Set() };
  if (!gfx.length && !textAtoms.length) return empty;
  const darkLines = textAtoms.filter((l) => isDark(l.rgb) && l.glyphs.filter((g) => !g.space).length >= 3);
  const allBg = [...gfx, ...(bgItems || [])];

  const isPaleGfx = (g) => {
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    if (g.kind === 'image') {
      if (gw <= 70 || gh <= 50 || g.area <= 4000) return false;
      if ((g.ca ?? 1) < 0.85) return darkLines.some((l) => over(g.b, l.b));
      const hits = darkLines.filter((l) => {
        if (!over(g.b, l.b)) return false;
        // a line only counts when its middle lies on the picture (a neighbour's bubble grazing it does not)
        const lcx = (l.b.x0 + l.b.x1) / 2, lcy = (l.b.y0 + l.b.y1) / 2;
        if (lcx < g.b.x0 || lcx > g.b.x1 || lcy < g.b.y0 || lcy > g.b.y1) return false;
        const ns = (l.text || l.glyphs.map((x) => x.uni || '').join('')).replace(/\s+/g, '');
        if (ns.length < 6) return false;
        // long speech lines lying INSIDE a picture (comic panels) do not make it a watermark;
        // only text that runs past the picture does (or any long line on a page-sized picture)
        return (ns.length >= 22 && g.area > geo.width * geo.height * 0.3) || l.b.x0 < g.b.x0 - 10 || l.b.x1 > g.b.x1 + 10;
      });
      if (hits.length < 2) return false;
      const ys = hits.map((l) => l.baseline);
      return Math.max(...ys) - Math.min(...ys) > 30;
    }
    if (g.kind !== 'path' || !(g.fill || g.stroke)) return false;
    if (g.fill && !g.stroke && g.item && g.item.nSub <= 1) return false;
    const hasAlpha = (g.fill && (g.ca ?? 1) < 0.55) || (g.stroke && (g.CA ?? 1) < 0.55);
    if (g.fill && !hasAlpha) return false;
    if (g.fill && !isPale(g.rgb) && (g.ca ?? 1) >= 0.55) return false;
    const stCol = g.strokeRgb || (g.item && g.item.strokeRgb);
    const strokePale = isPale(stCol) && lum(stCol) < 252;
    if (g.stroke && !hasAlpha && !strokePale) return false;
    // A stroked border sitting directly on an opaque filled card/panel is that card's
    // border, never a page watermark (prevents stacked cards' pale borders from fusing).
    if (!g.fill && g.stroke && gfx.some((q) => q && q !== g && q.kind === 'path' && q.fill && (q.ca ?? 1) >= 0.9 && q.b
      && Math.abs(q.b.x0 - g.b.x0) <= 4 && Math.abs(q.b.y0 - g.b.y0) <= 4
      && Math.abs(q.b.x1 - g.b.x1) <= 4 && Math.abs(q.b.y1 - g.b.y1) <= 4)) return false;
    return true;
  };

  const lineStr = (l) => (l && l.glyphs ? l.glyphs.map((g) => g.uni || '').join('').replace(/\s+/g, '') : '');
  const textFreq = new Map();
  const textPos = new Map();
  for (const l of textAtoms) {
    const s = lineStr(l);
    if (s.length < 6 || !l.b) continue;
    const prev = textPos.get(s) || [];
    // Co-located outline/shadow copies at the same (x, y) are one word, never a repeated watermark.
    if (prev.some((p) => Math.abs(p.x0 - l.b.x0) <= 12 && Math.abs(p.y0 - l.b.y0) <= 12)) continue;
    prev.push(l.b);
    textPos.set(s, prev);
    textFreq.set(s, prev.length);
  }
  const isShadowPair = (a, b) => {
    if (Math.abs((a.size || 0) - (b.size || 0)) > 2.5) return false;
    const sa = lineStr(a), sb = lineStr(b);
    if (sa && sb && sa === sb) return true;
    return Math.abs(a.b.x0 - b.b.x0) < 6 && Math.abs(a.b.y0 - b.b.y0) < 6 && Math.abs(a.b.x1 - b.b.x1) < 6;
  };
  const hasDarkBackdrop = (l) => allBg.some((g) => g && g.b && (g.kind === 'image' ? !isPaleGfx(g) : (g.fill && !isPale(g.rgb))) && over(g.b, l.b) && boxArea(g.b) > boxArea(l.b));
  const isPaleText = (l) => {
    if (!l || !l.glyphs || !l.glyphs.length) return false;
    if (l.glyphs.some((g) => g && g._shadowIdxs && g._shadowIdxs.length)) return false;
    const ca = l.glyphs[0]?.g?.ca ?? 1;
    const lLum = l.rgb ? lum(l.rgb) : 0;
    if (lLum >= 250 && ca >= 0.9) return false;
    if (hasDarkBackdrop(l)) return false;
    const overlapsDarkerText = darkLines.some((dl) => dl !== l && !isShadowPair(dl, l) && over(dl.b, l.b) && lLum > (dl.rgb ? lum(dl.rgb) : 0) + 45 && lLum > 155);
    if (overlapsDarkerText) return true;
    if (ca < 0.55) return true;
    const paleCol = isPale(l.rgb) && lLum < 252;
    if (lLum > 185 && lLum < 252) {
      if ((textFreq.get(lineStr(l)) || 0) >= 2) return true;
      if (lLum > 205 && (l.b.y1 < geo.height * 0.12 || l.b.y0 > geo.height * 0.88)) return true;
      if (lLum > 225 || l.size > 26) return true;
      if (paleCol && l.size >= 18) return true;
    }
    if (lLum > 220 && !darkLines.some((dl) => !isShadowPair(dl, l) && over(dl.b, l.b, 8))) return false;
    if (ca >= 0.55 && !(paleCol && l.size >= 18)) return false;
    return darkLines.some((dl) => !isShadowPair(dl, l) && over(dl.b, l.b, 8)) || l.size > 26;
  };

  const cands = gfx.filter(isPaleGfx);
  const textCands = textAtoms.filter(isPaleText);
  if (!cands.length && !textCands.length) return empty;
  const used = new Set();
  const wmGfx = new Set();
  const wmTexts = new Set();
  const wmBlocks = [];

  const sidCounts = new Map();
  const sidBounds = new Map();
  for (const g of gfx) {
    const sid = g.item && g.item.depth > 0 && g.item.sid;
    if (!sid) continue;
    sidCounts.set(sid, (sidCounts.get(sid) || 0) + 1);
    sidBounds.set(sid, unionBox(sidBounds.get(sid), g.b));
  }

  for (const seed of cands) {
    if (used.has(seed)) continue;
    const comp = [seed];
    used.add(seed);
    let ub = { ...seed.b };
    for (let added = true; added;) {
      added = false;
      for (const c of cands) {
        if (used.has(c) || !over(ub, c.b, 14)) continue;
        used.add(c);
        comp.push(c);
        ub = unionBox(ub, c.b);
        added = true;
      }
    }
    const uw = ub.x1 - ub.x0, uh = ub.y1 - ub.y0;
    if (uw < 80 || uh < 55 || uw * uh < 5000) continue;
    if (!darkLines.some((l) => over(ub, l.b))) continue;
    // Drop-shadow guard: a translucent graphic cluster sitting directly under a
    // similarly sized opaque card/shading painted later is that card's drop shadow,
    // never a standalone page watermark.
    const compSet = new Set(comp);
    const ubArea = Math.max(1, uw * uh);
    const compMinSeq = comp.reduce((m, c) => (c.item && c.item.paintSeq != null ? Math.min(m, c.item.paintSeq) : m), Infinity);
    const isCardShadowBox = (bx, minSeq) => {
      const ba = Math.max(1, boxArea(bx));
      return gfx.some((q) => {
        if (!q || compSet.has(q) || !q.b || !q.fill || (q.ca ?? 1) < 0.92) return false;
        if (q.kind !== 'path' && q.kind !== 'shading') return false;
        if (minSeq < Infinity && q.item && q.item.paintSeq != null && q.item.paintSeq <= minSeq) return false;
        const qa = boxArea(q.b);
        if (qa < ba * 0.45 || qa > ba * 1.7) return false;
        const ix = Math.min(bx.x1, q.b.x1) - Math.max(bx.x0, q.b.x0);
        const iy = Math.min(bx.y1, q.b.y1) - Math.max(bx.y0, q.b.y0);
        return ix > 0 && iy > 0 && (ix * iy) >= ba * 0.6;
      });
    };
    const coveredByOpaqueCard = isCardShadowBox(ub, compMinSeq)
      || (comp.length >= 2 && comp.every((c) => c && c.b && isCardShadowBox(c.b, c.item && c.item.paintSeq != null ? c.item.paintSeq : Infinity)));
    if (coveredByOpaqueCard) continue;
    const compSids = new Set(comp.map((c) => c.item && c.item.depth > 0 && c.item.sid).filter((sid) => {
      if (!sid || (sidCounts.get(sid) || 0) > 24) return false;
      const sb = sidBounds.get(sid);
      return !sb || boxArea(sb) < geo.width * geo.height * 0.45;
    }));
    for (let added = true; added;) {
      added = false;
      for (const g of gfx) {
        if (used.has(g)) continue;
        const solidOpaqueFill = g.fill && (g.ca ?? 1) >= 0.9 && (!g.rgb || !isPale(g.rgb) || lum(g.rgb) >= 252);
        const sameSid = !solidOpaqueFill && g.item && g.item.depth > 0 && compSids.has(g.item.sid);
        const whiteOutlined = g.kind === 'path' && g.fill && g.stroke && g.rgb && lum(g.rgb) > 240 && over(ub, g.b, 4);
        const stCol = g.strokeRgb || (g.item && g.item.strokeRgb);
        const fillPale = g.fill && ((g.ca ?? 1) < 0.7 || (isPale(g.rgb) && lum(g.rgb) < 252));
        const strokePale2 = g.stroke && ((g.CA ?? 1) < 0.7 || (isPale(stCol) && lum(stCol) < 252));
        const smallTwin = g.kind === 'path' && (g.fill || g.stroke) && boxArea(g.b) < 2500
          && (fillPale || strokePale2) && !solidOpaqueFill
          && over(ub, g.b, 18);
        if (sameSid || whiteOutlined || smallTwin) {
          used.add(g);
          comp.push(g);
          ub = unionBox(ub, g.b);
          added = true;
        }
      }
    }
    for (const c of comp) wmGfx.add(c);
    for (const l of textAtoms) {
      if (!isPale(l.rgb) || lum(l.rgb) >= 252 || !over(ub, l.b, 18)) continue;
      if (hasDarkBackdrop(l)) continue;
      if (lum(l.rgb) > 220 && !darkLines.some((dl) => !isShadowPair(dl, l) && over(dl.b, l.b, 8))) continue;
      wmTexts.add(l);
      ub = unionBox(ub, l.b);
    }
    const bx0 = Math.max(0, ub.x0 - PAD), by0 = Math.max(0, ub.y0 - PAD);
    const bx1 = Math.min(geo.width, ub.x1 + PAD), by1 = Math.min(geo.height, ub.y1 + PAD);
    const bw = bx1 - bx0, bh = by1 - by0;
    if (bw <= 0.5 || bh <= 0.5) continue;
    wmBlocks.push({
      id: nid('b'), kind: 'graphic', free: true, behind: true, watermark: true,
      x: bx0, y: by0, s: 1, bw, bh, origin: { x: bx0, y: by0 },
      parts: [{ id: nid('p'), src: { x: bx0, y: by0, w: bw, h: bh }, dx: 0, dy: 0, dw: bw, dh: bh, kind: 'graphic', editable: false, decor: true, tp: true, watermark: true }],
    });
  }
  for (const l of textCands) {
    if (wmTexts.has(l)) continue;
    wmTexts.add(l);
    const ub = l.b;
    const bx0 = Math.max(0, ub.x0 - PAD), by0 = Math.max(0, ub.y0 - PAD);
    const bx1 = Math.min(geo.width, ub.x1 + PAD), by1 = Math.min(geo.height, ub.y1 + PAD);
    const bw = bx1 - bx0, bh = by1 - by0;
    if (bw <= 0.5 || bh <= 0.5) continue;
    wmBlocks.push({
      id: nid('b'), kind: 'graphic', free: true, behind: true, watermark: true,
      x: bx0, y: by0, s: 1, bw, bh, origin: { x: bx0, y: by0 },
      parts: [{ id: nid('p'), src: { x: bx0, y: by0, w: bw, h: bh }, dx: 0, dy: 0, dw: bw, dh: bh, kind: 'graphic', editable: false, decor: true, tp: true, watermark: true }],
    });
  }
  if (!wmBlocks.length) return empty;
  const wmItemSet = new Set([...wmGfx].map((g) => g.item));
  const wmGlyphSet = new Set([...wmTexts].flatMap((l) => l.glyphs.map((g) => g.idx)));
  return {
    textAtoms: textAtoms.filter((l) => !wmTexts.has(l)),
    gfx: gfx.filter((g) => !wmGfx.has(g)),
    wmBlocks, wmItemSet, wmGlyphSet,
  };
}

export function extractOuterFrames(textAtoms, gfx, geo, nid = (p) => p + Math.random().toString(36).slice(2, 7)) {
  if (!Array.isArray(gfx) || !gfx.length || !geo) return { gfx, frameBlocks: [] };
  const pageArea = Math.max(1, geo.width * geo.height);
  const frameSet = new Set();
  const rects = [];

  const isRuledTableFrame = (fb) => {
    const fw = fb.x1 - fb.x0, fh = fb.y1 - fb.y0;
    let innerH = 0, innerV = 0;
    for (const q of gfx) {
      if (!q || q.kind !== 'path' || !(q.fill || q.stroke) || !q.b) continue;
      const qw = q.b.x1 - q.b.x0, qh = q.b.y1 - q.b.y0;
      if (qh <= 4 && qw >= fw * 0.55 && q.b.y0 > fb.y0 + 6 && q.b.y1 < fb.y1 - 6 && q.b.x0 >= fb.x0 - 4 && q.b.x1 <= fb.x1 + 4) innerH++;
      if (qw <= 4 && qh >= fh * 0.55 && q.b.x0 > fb.x0 + 6 && q.b.x1 < fb.x1 - 6 && q.b.y0 >= fb.y0 - 4 && q.b.y1 <= fb.y1 + 4) innerV++;
    }
    return innerH >= 2 && innerV >= 1 && (innerH + innerV) >= 4;
  };

  const minFrameH = Math.min(120, geo.height * 0.35);
  for (const g of gfx) {
    if (!g || g.kind !== 'path' || !(g.fill || g.stroke) || !g.b) continue;
    const w = g.b.x1 - g.b.x0, h = g.b.y1 - g.b.y0, area = w * h;
    if (area < pageArea * 0.04 || h < minFrameH) continue;
    if (isRuledTableFrame(g.b)) continue;
    const inLines = (textAtoms || []).filter((l) => {
      if (!l || l.decor || !l.b) return false;
      const cx = (l.b.x0 + l.b.x1) * 0.5, cy = (l.b.y0 + l.b.y1) * 0.5;
      return cx > g.b.x0 + 4 && cx < g.b.x1 - 4 && cy > g.b.y0 + 4 && cy < g.b.y1 - 4;
    });
    const isFullPageFrame = (w >= geo.width * 0.45 && h >= geo.height * 0.35 && area >= pageArea * 0.45
      && (area >= pageArea * 0.65 || inLines.length >= 2))
      || (w >= geo.width * 0.72 && h >= geo.height * 0.65 && inLines.length >= 4);
    let isContainerFrame = false;
    // the outline of a coloured panel is that panel's own border, not a frame
    const isColouredFill = (rgb) => !rgb || lum(rgb) < 242 || (Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2])) > 10;
    const panelBorder = !g.fill && gfx.some((q) => q && q !== g && q.kind === 'path' && q.fill && q.b
      && Math.abs(q.b.x0 - g.b.x0) <= 8 && Math.abs(q.b.y0 - g.b.y0) <= 8 && Math.abs(q.b.x1 - g.b.x1) <= 8 && Math.abs(q.b.y1 - g.b.y1) <= 8
      && isColouredFill(q.rgb));
    // Large translucent decorative washes (ca <= 0.65) and huge light-pastel background
    // zones (>=48% page height spanning multiple questions or touching a page edge) belong
    // behind the text as outer frames so they never glue columns or whole pages together.
    // A translucent fill sitting directly behind a similarly sized opaque card
    // painted later is that card's drop-shadow, never a standalone outer frame layer.
    const gSeq = g.item && g.item.paintSeq != null ? g.item.paintSeq : null;
    const isCardDropShadow = g.fill && !g.stroke && (g.ca ?? 1) <= 0.65 && gfx.some((q) => {
      if (!q || q === g || !q.b || !q.fill || (q.ca ?? 1) < 0.92) return false;
      if (q.kind !== 'path' && q.kind !== 'shading') return false;
      if (gSeq != null && q.item && q.item.paintSeq != null && q.item.paintSeq <= gSeq) return false;
      const qa = (q.b.x1 - q.b.x0) * (q.b.y1 - q.b.y0);
      if (qa < area * 0.5 || qa > area * 1.5) return false;
      const ix = Math.min(g.b.x1, q.b.x1) - Math.max(g.b.x0, q.b.x0);
      const iy = Math.min(g.b.y1, q.b.y1) - Math.max(g.b.y0, q.b.y0);
      return ix > 0 && iy > 0 && (ix * iy) >= area * 0.72;
    });
    const isTranslucentBgWash = g.fill && !g.stroke && (g.ca ?? 1) <= 0.65 && !isCardDropShadow
      && h >= geo.height * 0.35 && area >= pageArea * 0.04;
    const isHugePastelZone = g.fill && Array.isArray(g.rgb) && lum(g.rgb) >= 210
      && h >= geo.height * 0.48 && area >= pageArea * 0.14 && (() => {
        const hitLines = (textAtoms || []).filter((l) => l && !l.decor && l.b
          && Math.min(l.b.x1, g.b.x1) - Math.max(l.b.x0, g.b.x0) > 4
          && Math.min(l.b.y1, g.b.y1) - Math.max(l.b.y0, g.b.y0) > 2);
        if (hitLines.length < 4) return false;
        const touchesEdge = g.b.x0 <= 6 || g.b.x1 >= geo.width - 6;
        if (touchesEdge) return true;
        const ys = hitLines.map((l) => l.baseline).sort((a, b) => a - b);
        let bands = 1;
        for (let k = 1; k < ys.length; k++) if (ys[k] - ys[k - 1] > 18) bands++;
        return bands >= 2 && (ys[ys.length - 1] - ys[0]) >= 120;
      })();
    if (!isFullPageFrame && !panelBorder && !isTranslucentBgWash && !isHugePastelZone) {
      const it = g.item || {};
      const isHollowOrWhite = (!g.fill && g.stroke) || (g.fill && g.stroke && (!g.rgb || lum(g.rgb) >= 242));
      const isNeutralWhite = Array.isArray(g.rgb) && Math.min(g.rgb[0], g.rgb[1], g.rgb[2]) >= 245
        && (Math.max(g.rgb[0], g.rgb[1], g.rgb[2]) - Math.min(g.rgb[0], g.rgb[1], g.rgb[2])) <= 8;
      const hasMatchingBorder = g.fill && !g.stroke && gfx.some((q) => q && q !== g && q.kind === 'path' && q.stroke && !q.fill && q.b
        && Math.abs(q.b.x0 - g.b.x0) <= 6 && Math.abs(q.b.y0 - g.b.y0) <= 6 && Math.abs(q.b.x1 - g.b.x1) <= 6 && Math.abs(q.b.y1 - g.b.y1) <= 6);
      const isWideWhitePanel = g.fill && !g.stroke && isNeutralWhite && !hasMatchingBorder
        && (it.isRect || it.axisBox || (it.roundR > 0 && (it.nSub || 1) <= 2))
        && w >= geo.width * 0.65 && h >= 120 && area >= pageArea * 0.10;
      if ((isHollowOrWhite && w >= geo.width * 0.30 && h >= 120 && area >= pageArea * 0.10) || isWideWhitePanel) {
        const hasInnerImg = gfx.some((q) => q && q !== g && q.kind === 'image' && q.area >= 600
          && q.b.x0 >= g.b.x0 - 3 && q.b.x1 <= g.b.x1 + 3 && q.b.y0 >= g.b.y0 - 3 && q.b.y1 <= g.b.y1 + 3);
        const innerGfxCnt = gfx.filter((q) => q && q !== g && q.kind === 'path' && (q.fill || q.stroke) && q.b && q.area < area * 0.45
          && ((q.b.x1 - q.b.x0) >= 18 || (q.b.y1 - q.b.y0) >= 18)
          && q.b.x0 >= g.b.x0 - 3 && q.b.x1 <= g.b.x1 + 3 && q.b.y0 >= g.b.y0 - 3 && q.b.y1 <= g.b.y1 + 3).length;
        const ys = inLines.map((l) => l.baseline).sort((a, b) => a - b);
        let vBands = ys.length ? 1 : 0;
        for (let k = 1; k < ys.length; k++) if (ys[k] - ys[k - 1] > 18) vBands++;
        if (isWideWhitePanel) {
          if (innerGfxCnt >= 4 && (inLines.length >= 4 || hasInnerImg)) isContainerFrame = true;
        } else if ((h >= geo.height * 0.48 && inLines.length >= 4)
          || (vBands >= 2 && inLines.length >= 4 && (ys[ys.length - 1] - ys[0]) >= 80 && (hasInnerImg || innerGfxCnt >= 2))
          || (inLines.length >= 4 && (hasInnerImg || innerGfxCnt >= 4))) {
          isContainerFrame = true;
        }
      }
    }
    if (isFullPageFrame || isContainerFrame || isTranslucentBgWash || isHugePastelZone) {
      frameSet.add(g);
      rects.push({ ...g.b });
    }
  }

  // Also catch 4-piece separate line outer page borders
  if (!rects.length) {
    const hBars = gfx.filter((g) => g && g.kind === 'path' && (g.fill || g.stroke) && g.b && (g.b.y1 - g.b.y0) <= 6 && (g.b.x1 - g.b.x0) >= geo.width * 0.32);
    const vBars = gfx.filter((g) => g && g.kind === 'path' && (g.fill || g.stroke) && g.b && (g.b.x1 - g.b.x0) <= 6 && (g.b.y1 - g.b.y0) >= geo.height * 0.45);
    if (hBars.length >= 2 && vBars.length >= 2) {
      const top = [...hBars].sort((a, b) => a.b.y0 - b.b.y0)[0];
      const bot = [...hBars].sort((a, b) => b.b.y1 - a.b.y1)[0];
      const lef = [...vBars].sort((a, b) => a.b.x0 - b.b.x0)[0];
      const rig = [...vBars].sort((a, b) => b.b.x1 - a.b.x1)[0];
      const CORNER_TOL = 24;
      const hasCornerEnclosure = top !== bot && lef !== rig
        && (rig.b.x0 - lef.b.x1) >= geo.width * 0.30
        && (bot.b.y0 - top.b.y1) >= geo.height * 0.35
        && Math.abs(lef.b.x0 - top.b.x0) <= CORNER_TOL && Math.abs(lef.b.x0 - bot.b.x0) <= CORNER_TOL
        && Math.abs(rig.b.x1 - top.b.x1) <= CORNER_TOL && Math.abs(rig.b.x1 - bot.b.x1) <= CORNER_TOL
        && Math.abs(top.b.y0 - lef.b.y0) <= CORNER_TOL && Math.abs(top.b.y0 - rig.b.y0) <= CORNER_TOL
        && Math.abs(bot.b.y1 - lef.b.y1) <= CORNER_TOL && Math.abs(bot.b.y1 - rig.b.y1) <= CORNER_TOL;
      const fb = { x0: Math.min(top.b.x0, lef.b.x0), y0: Math.min(top.b.y0, lef.b.y0), x1: Math.max(bot.b.x1, rig.b.x1), y1: Math.max(bot.b.y1, rig.b.y1) };
      const fbW = fb.x1 - fb.x0, fbH = fb.y1 - fb.y0, fbArea = fbW * fbH;
      const innerCount = (textAtoms || []).filter((l) => {
        if (!l || l.decor || !l.b) return false;
        const cx = (l.b.x0 + l.b.x1) * 0.5, cy = (l.b.y0 + l.b.y1) * 0.5;
        return cx > fb.x0 + 4 && cx < fb.x1 - 4 && cy > fb.y0 + 4 && cy < fb.y1 - 4;
      }).length;
      if (hasCornerEnclosure && !isRuledTableFrame(fb) && (fbArea >= pageArea * 0.45 || (fbW >= geo.width * 0.32 && fbH >= geo.height * 0.45 && innerCount >= 4))) {
        [top, bot, lef, rig].forEach((x) => frameSet.add(x));
        rects.push(fb);
      }
    }
  }

  if (!rects.length) return { gfx, frameBlocks: [] };
  for (const g of gfx) {
    if (frameSet.has(g) || !g || g.kind !== 'path' || !(g.fill || g.stroke) || !g.b) continue;
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    // Matching outline, white card backing fill, or diagonal/dashed edge strokes of an already-extracted frame stay with it
    const isNeutralWhite = Array.isArray(g.rgb) && Math.min(g.rgb[0], g.rgb[1], g.rgb[2]) >= 245
      && (Math.max(g.rgb[0], g.rgb[1], g.rgb[2]) - Math.min(g.rgb[0], g.rgb[1], g.rgb[2])) <= 8;
    const isCoLocatedWhiteBacking = g.fill && !g.stroke && isNeutralWhite && rects.some((fb) => (
      Math.abs(g.b.x0 - fb.x0) <= 6 && Math.abs(g.b.y0 - fb.y0) <= 6
      && Math.abs(g.b.x1 - fb.x1) <= 6 && Math.abs(g.b.y1 - fb.y1) <= 6
    ));
    if (isCoLocatedWhiteBacking) {
      frameSet.add(g);
      continue;
    }
    if (!g.fill && g.stroke && rects.some((fb) => {
      const fw = fb.x1 - fb.x0, fh = fb.y1 - fb.y0;
      const inFb = g.b.x0 >= fb.x0 - 8 && g.b.x1 <= fb.x1 + 8 && g.b.y0 >= fb.y0 - 8 && g.b.y1 <= fb.y1 + 8;
      if (!inFb) return false;
      const sameWhole = Math.abs(g.b.x0 - fb.x0) <= 8 && Math.abs(g.b.y0 - fb.y0) <= 8 && Math.abs(g.b.x1 - fb.x1) <= 8 && Math.abs(g.b.y1 - fb.y1) <= 8;
      const diagEdge = !(g.item && g.item.isRect) && ((gh >= fh * 0.45 && gw <= fw * 0.30) || (gw >= fw * 0.45 && gh <= fh * 0.30));
      return sameWhole || diagEdge;
    })) {
      frameSet.add(g);
      continue;
    }
    if (Math.min(gw, gh) > 6) continue;
    if (rects.some((fb) => (gh <= 6 && (Math.abs(g.b.y0 - fb.y0) <= 3 || Math.abs(g.b.y1 - fb.y1) <= 3) && g.b.x0 >= fb.x0 - 4 && g.b.x1 <= fb.x1 + 4)
      || (gw <= 6 && (Math.abs(g.b.x0 - fb.x0) <= 3 || Math.abs(g.b.x1 - fb.x1) <= 3) && g.b.y0 >= fb.y0 - 4 && g.b.y1 <= fb.y1 + 4))) {
      frameSet.add(g);
    }
  }

  // the frame block draws ONLY its own frame paths (keep): a plain src crop
  // also carried every text / box inside it, so moving it left a copy behind
  const frameIdx = [...frameSet].map((g) => gfx.indexOf(g)).filter((i) => i >= 0);
  const frameBlocks = rects.map((ub) => {
    const x0 = Math.max(0, ub.x0 - PAD), y0 = Math.max(0, ub.y0 - PAD);
    const x1 = Math.min(geo.width, ub.x1 + PAD), y1 = Math.min(geo.height, ub.y1 + PAD);
    const bw = x1 - x0, bh = y1 - y0;
    const keep = frameIdx.filter((i) => { const b = gfx[i].b; return b.x0 >= x0 - 1 && b.y0 >= y0 - 1 && b.x1 <= x1 + 1 && b.y1 <= y1 + 1; }).sort((a, b) => a - b);
    return {
      id: nid('b'), kind: 'graphic', free: true, behind: true, _outerFrame: true,
      x: x0, y: y0, s: 1, bw, bh, origin: { x: x0, y: y0 },
      parts: [{ id: nid('p'), src: { x: x0, y: y0, w: bw, h: bh }, dx: 0, dy: 0, dw: bw, dh: bh, kind: 'graphic', editable: false, decor: true, tp: true, diagram: true, keep, keepG: [] }],
    };
  });

  return { gfx: gfx.filter((g) => !frameSet.has(g)), frameBlocks };
}

export function orderBlockLayers(blocks, textAtoms = [], gfx = []) {
  if (!Array.isArray(blocks) || blocks.length < 2) return blocks;
  const textBlocks = blocks.filter((b) => b && !b.watermark && !b._outerFrame && (b.parts || []).some((p) => p.kind === 'text' || p.kind === 'box'));
  const nonDecorText = (textAtoms || []).filter((l) => l && !l.decor && l.b);
  const gfxList = Array.isArray(gfx) ? gfx : [];
  for (const b of blocks) {
    if (!b || b.watermark || b._outerFrame || b._extractedOverlay || isLockedDiagram(b) || !b.parts || !b.parts.length) continue;
    const pureDiagramDecor = b._diagram && b.parts.every((p) => !p.keepG || !p.keepG.length);
    if (!pureDiagramDecor && !b.parts.every((p) => p.kind === 'graphic' || p.decor)) continue;
    const ba = Math.max(1, b.bw * b.bh);
    const hitTbs = textBlocks.filter((tb) => {
      const ix = Math.min(b.x + b.bw, tb.x + tb.bw) - Math.max(b.x, tb.x);
      const iy = Math.min(b.y + b.bh, tb.y + tb.bh) - Math.max(b.y, tb.y);
      if (ix <= 0 || iy <= 0) return false;
      const minA = Math.max(1, Math.min(ba, tb.bw * tb.bh));
      return ix * iy > minA * 0.15;
    });
    if (!hitTbs.length) continue;
    // A diagram/decoration painted ON TOP of a card box's opaque fill that does NOT
    // overlap any real text line belongs ABOVE that card (_extractedOverlay), never
    // behind the card fill where editing the card would bury it.
    if (pureDiagramDecor && hitTbs.every((tb) => (tb.parts || []).some((p) => p.kind === 'box'))) {
      const bBox = { x0: b.x, y0: b.y, x1: b.x + b.bw, y1: b.y + b.bh };
      const hitsRealText = nonDecorText.some((l) => {
        const lcx = (l.b.x0 + l.b.x1) * 0.5, lcy = (l.b.y0 + l.b.y1) * 0.5;
        if (lcx >= bBox.x0 && lcx <= bBox.x1 && lcy >= bBox.y0 && lcy <= bBox.y1) return true;
        const ix = Math.max(0, Math.min(bBox.x1, l.b.x1) - Math.max(bBox.x0, l.b.x0));
        const iy = Math.max(0, Math.min(bBox.y1, l.b.y1) - Math.max(bBox.y0, l.b.y0));
        return ix * iy >= Math.max(1, (l.b.x1 - l.b.x0) * (l.b.y1 - l.b.y0)) * 0.45;
      });
      const diagKeeps = new Set(b.parts.flatMap((p) => p.keep || []));
      const diagMinSeq = [...diagKeeps].reduce((m, gi) => {
        const s = gfxList[gi] && gfxList[gi].item && gfxList[gi].item.paintSeq;
        return s != null ? Math.min(m, s) : m;
      }, Infinity);
      const paintedOverCardFill = diagMinSeq < Infinity && hitTbs.some((tb) => {
        const tbArea = Math.max(1, tb.bw * tb.bh);
        return gfxList.some((g, gi) => {
          if (!g || !g.fill || !g.b || diagKeeps.has(gi)) return false;
          const s = g.item && g.item.paintSeq;
          if (s == null || s >= diagMinSeq) return false;
          const ga = Math.max(1, (g.b.x1 - g.b.x0) * (g.b.y1 - g.b.y0));
          if (ga < tbArea * 0.45) return false;
          return Math.min(g.b.x1, tb.x + tb.bw) - Math.max(g.b.x0, tb.x) > 4
            && Math.min(g.b.y1, tb.y + tb.bh) - Math.max(g.b.y0, tb.y) > 4;
        });
      });
      if (!hitsRealText && paintedOverCardFill) {
        b._extractedOverlay = true;
        b.free = true;
        continue;
      }
    }
    b.behind = true;
    b.free = true;
  }
  const paintTier = (b) => {
    if (!b || b.behind || b.watermark || b._outerFrame || b._cleanBg || b._ghostBg) return 0;
    const ps = b.parts || [];
    if (ps.length && ps.every((p) => p.kind === 'text')) return 3;
    // Illustrations/graphics extracted out of a box/group with an erase hole must paint ABOVE
    // their parent box/group (tier 2), otherwise the parent's opaque erase hole hides them.
    if (b._extractedOverlay) return 2.5;
    if (ps.some((p) => p.editable || p.kind === 'text' || p.kind === 'box')) return 2;
    return 1;
  };
  blocks.sort((a, b) => (paintTier(a) - paintTier(b)) || (a.y - b.y) || (a.x - b.x));
  return blocks;
}

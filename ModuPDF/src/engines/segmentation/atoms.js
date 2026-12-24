// Turns interpreter output into UI-space "atoms": text lines and graphic items.
import { transformBox, boxArea } from '../../core/geometry.js';

export function isDecorativeFont(font) {
  if (!font) return false;
  // Braille cells: dots, not letters (kept as pictures, never edited as text)
  if (font.isBraille && font.isBraille()) return true;
  // Type 3 fonts with a Unicode map (Chrome / Skia PDFs draw ALL text this way) are
  // real text; without one the glyphs are just drawings
  if (font.isType3) return !font.hasToUnicode;
  return false;
}

function colorDist(a, b) {
  if (!a || !b) return 0;
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

// a glyph lying wholly outside its clip area is never drawn (e.g. Word list
// numbers pushed left of a clipped text box). It still shapes the lines (a
// paragraph starts there) but it is not part of the editable text - otherwise
// editing its paragraph would rewrite it as visible text
export function clippedAway(g) {
  const c = g.clip, b = g.bbox;
  if (!c || !b) return false;
  const e = 0.05;
  return b.x1 <= c.x0 + e || b.x0 >= c.x1 - e || b.y1 <= c.y0 + e || b.y0 >= c.y1 - e;
}

// Universal co-located outline/shadow glyph deduplication: when a PDF paints
// the same glyph multiple times at the exact same position (e.g. dark outline
// passes under a coloured fill), absorb the earlier under-copies into the top
// glyph so segmentation produces one clean editable text layer.
export function dedupCoLocatedOutlineGlyphs(glyphs) {
  if (!Array.isArray(glyphs) || glyphs.length < 2) return;
  const visIdx = [];
  for (let i = 0; i < glyphs.length; i++) {
    const g = glyphs[i];
    if (!g || g.invisible || g.clipped || g.space || !g.uni || !g.b) continue;
    visIdx.push(i);
  }
  if (visIdx.length < 2) return;
  visIdx.sort((i, j) => glyphs[i].b.y0 - glyphs[j].b.y0 || glyphs[i].b.x0 - glyphs[j].b.x0);
  for (let p = 0; p < visIdx.length; p++) {
    const i = visIdx[p];
    const a = glyphs[i];
    if (a.invisible) continue;
    const aw = a.b.x1 - a.b.x0, ah = a.b.y1 - a.b.y0;
    if (aw <= 0 || ah <= 0) continue;
    for (let q = p + 1; q < visIdx.length; q++) {
      const j = visIdx[q];
      const b = glyphs[j];
      if (b.b.y0 > a.b.y1 + 4) break;
      if (b.invisible || b.uni !== a.uni) continue;
      const maxS = Math.max(a.size || 0, b.size || 0, 1);
      if (Math.abs((a.size || 0) - (b.size || 0)) > 0.25 * maxS) continue;
      const bw = b.b.x1 - b.b.x0, bh = b.b.y1 - b.b.y0;
      if (aw < 1.2 || bw < 1.2 || bh <= 0) continue;
      const diffColor = colorDist(a.rgb, b.rgb) >= 35;
      const diffTr = (a.g && b.g) ? (a.g.Tr ?? 0) !== (b.g.Tr ?? 0) : false;
      const diffFont = (a.g && b.g && a.g.font && b.g.font) ? a.g.font !== b.g.font : false;
      const ca = a.g && a.g.clip, cb = b.g && b.g.clip;
      const diffClip = !!(ca && cb && (Math.abs(ca.x0 - cb.x0) > 0.5 || Math.abs(ca.x1 - cb.x1) > 0.5 || Math.abs(ca.y0 - cb.y0) > 0.5 || Math.abs(ca.y1 - cb.y1) > 0.5));
      if (!diffColor && !diffTr && !diffFont && !diffClip) continue;
      const ix = Math.max(0, Math.min(a.b.x1, b.b.x1) - Math.max(a.b.x0, b.b.x0));
      const iy = Math.max(0, Math.min(a.b.y1, b.b.y1) - Math.max(a.b.y0, b.b.y0));
      if (ix < 0.5 * Math.min(aw, bw) || iy < 0.5 * Math.min(ah, bh)) continue;
      const d = Math.hypot(((b.b.x0 + b.b.x1) - (a.b.x0 + a.b.x1)) * 0.5, ((b.b.y0 + b.b.y1) - (a.b.y0 + a.b.y1)) * 0.5);
      if (d > (diffClip && !diffColor && !diffTr && !diffFont ? 0.08 : 0.28) * maxS) continue;
      const under = i < j ? a : b;
      const top = i < j ? b : a;
      under.invisible = true;
      under._shadowUnder = true;
      if (!top._shadowIdxs) top._shadowIdxs = [];
      top._shadowIdxs.push(under.idx);
      if (under._shadowIdxs) {
        top._shadowIdxs.push(...under._shadowIdxs);
        under._shadowIdxs = null;
      }
      if (under === a) break;
    }
  }
}

export function buildAtoms(interp, geo) {
  const M = geo.M;
  const pageArea = geo.width * geo.height;
  const blendWhite = (rgb, a) => (!rgb || a == null || a >= 0.99 ? rgb : rgb.map((v) => Math.round(v * a + 255 * (1 - a))));
  // ---- glyphs -> UI ----
  const glyphs = interp.glyphs.map((g, idx) => {
    const b = transformBox(M, g.bbox);
    return { g, idx, b, uni: g.uni, size: g.size, rgb: blendWhite(g.fillRgb, g.ca), ca: g.ca ?? 1, space: /^\s*$/.test(g.uni), invisible: g.Tr === 3 || g.Tr === 7, clipped: clippedAway(g) };
  });
  // ---- graphic items ----
  const bgItems = [];
  const gfx = [];
  for (const it of interp.items) {
    if (!it.bbox) continue;
    const b = transformBox(M, it.bbox);
    const cb = { x0: Math.max(0, b.x0), y0: Math.max(0, b.y0), x1: Math.min(geo.width, b.x1), y1: Math.min(geo.height, b.y1) };
    if (cb.x1 - cb.x0 < 0.1 || cb.y1 - cb.y0 < 0.1) continue;
    const area = boxArea(cb);
    if (area < 0.5) continue;
    const ca = it.ca ?? 1, CA = it.CA ?? 1;
    const a = { kind: it.kind, item: it, b: cb, area, fill: !!it.fill || it.kind === 'shading', stroke: !!it.stroke, rgb: blendWhite(it.fillRgb, ca), strokeRgb: blendWhite(it.strokeRgb, CA), ca, CA };
    if (area > pageArea * 0.4) { bgItems.push(a); continue; }
    gfx.push(a);
  }
  // Universal paint-order occlusion: glyphs or graphics drawn strictly earlier
  // and wholly covered by a later solid opaque full/large backdrop are invisible
  // in the original PDF (e.g. an underlying template painted over by a cover fill).
  const occluders = bgItems.filter((a) => {
    const it = a.item;
    if (!it || it.paintSeq == null || (it.ca ?? 1) < 0.99 || it.hasSmask || it.nonNormalBm) return false;
    if (it.kind === 'path') {
      return !!(it.fill && !it.isClip && it.nSub === 1 && (it.isRect || it.axisBox) && it.fillRgb != null && it.fillOp?.cs !== 'Pattern');
    }
    if (it.kind === 'image') return !it.mask && !it.soft;
    return false;
  });
  if (occluders.length) {
    const isOccluded = (b, seq) => {
      if (seq == null || !b) return false;
      const ba = Math.max(1e-6, (b.x1 - b.x0) * (b.y1 - b.y0));
      for (const occ of occluders) {
        if (occ.item.paintSeq <= seq) continue;
        if (b.x0 >= occ.b.x0 - 1.5 && b.x1 <= occ.b.x1 + 1.5
          && b.y0 >= occ.b.y0 - 1.5 && b.y1 <= occ.b.y1 + 1.5) return true;
        const ix = Math.min(b.x1, occ.b.x1) - Math.max(b.x0, occ.b.x0);
        const iy = Math.min(b.y1, occ.b.y1) - Math.max(b.y0, occ.b.y0);
        if (ix > 0 && iy > 0 && (ix * iy) / ba >= 0.98) return true;
      }
      return false;
    };
    for (const x of glyphs) {
      if (x.g && isOccluded(x.b, x.g.paintSeq)) {
        x.invisible = true;
        x.occluded = true;
        x.g._occluded = true;
      }
    }
    for (let i = gfx.length - 1; i >= 0; i--) {
      const a = gfx[i];
      if (a.item && isOccluded(a.b, a.item.paintSeq)) {
        a.item._occluded = true;
        gfx.splice(i, 1);
      }
    }
  }
  const vRules = [];
  for (const g of gfx) {
    if (!g || g.kind !== 'path' || !(g.stroke || g.fill) || !g.b) continue;
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    if (gw <= 3.5 && gh >= 12) {
      vRules.push({ x: (g.b.x0 + g.b.x1) * 0.5, y0: g.b.y0, y1: g.b.y1 });
    } else if (g.stroke && g.item && (g.item.isRect || g.item.axisBox) && gw >= 14 && gh >= 12) {
      vRules.push({ x: g.b.x0, y0: g.b.y0, y1: g.b.y1 });
      vRules.push({ x: g.b.x1, y0: g.b.y0, y1: g.b.y1 });
    }
  }
  const hasVRuleBetween = (xLeft, xRight, y0, y1) => {
    if (!vRules.length || xRight - xLeft < 1.5) return false;
    const ym = (y0 + y1) * 0.5;
    for (const r of vRules) {
      if (r.x > xLeft - 0.5 && r.x < xRight + 0.5 && r.y0 <= ym + 2 && r.y1 >= ym - 2) return true;
    }
    return false;
  };
  // ---- lines ----
  dedupCoLocatedOutlineGlyphs(glyphs);
  // Exclude wholly clipped-away glyphs before line assembly so horizontally
  // clipped strips (e.g. Form XObjects repeating a full page per clip window)
  // never produce duplicate/overlapping line atoms.
  const vis = glyphs.filter((x) => !x.invisible && !x.clipped && x.b.x1 > x.b.x0);
  const lines = [];
  let cur = null;
  const baseline = (x) => { const p = x.g.trm; return M[1] * p[4] + M[3] * p[5] + M[5]; };
  for (const x of vis) {
    const by = baseline(x);
    const p = x.g.trm;
    const ux = M[0] * p[0] + M[2] * p[1];
    const uy = M[1] * p[0] + M[3] * p[1];
    const ul = Math.hypot(ux, uy) || 1;
    const dx = ux / ul, dy = uy / ul;
    const isRot = Math.abs(dy) > 0.08;
    const ox = M[0] * p[4] + M[2] * p[5] + M[4];
    const oy = M[1] * p[4] + M[3] * p[5] + M[5];

    let startNew = true;
    if (cur) {
      if (cur.isRot && isRot && (cur.dx * dx + cur.dy * dy) > 0.96) {
        const perp = -(ox - cur.ox) * cur.dy + (oy - cur.oy) * cur.dx;
        const step = (ox - cur.lastOx) * cur.dx + (oy - cur.lastOy) * cur.dy;
        const sameColor = x.space || cur.lastSpace || colorDist(x.rgb, cur.rgb) <= 90 || step <= 0.15 * x.size;
        startNew = Math.abs(perp) > Math.max(0.45 * x.size, 2)
          || step < -0.35 * x.size
          || step > Math.max(2.2 * x.size, 12)
          || Math.abs(x.size - cur.size) > 0.35 * cur.size
          || !sameColor;
      } else if (!cur.isRot && !isRot) {
        startNew = Math.abs(by - cur.baseline) > Math.max(0.35 * x.size, 1)
          || x.b.x0 < cur.b.x1 - 0.5 * x.size
          || x.b.x0 - cur.b.x1 > Math.max(1.6 * x.size, 8)
          || (Math.abs(x.size - cur.size) > 0.35 * cur.size)
          || (!x.space && !cur.lastSpace && colorDist(x.rgb, cur.rgb) > 90 && x.b.x0 - cur.b.x1 > 0.15 * x.size)
          || (!x.space && colorDist(x.rgb, cur.rgb) > 90 && x.b.x0 - cur.b.x1 > 1.5)
          || (!x.space && hasVRuleBetween(cur.b.x1, x.b.x0, Math.min(cur.b.y0, x.b.y0), Math.max(cur.b.y1, x.b.y1)));
      }
    }
    if (startNew) {
      cur = { kind: 'text', glyphs: [], b: { ...x.b }, baseline: by, size: x.size, rgb: x.rgb, lastSpace: x.space, isRot, dx, dy, ox, oy, lastOx: ox, lastOy: oy };
      lines.push(cur);
    }
    cur.glyphs.push(x);
    cur.lastOx = ox; cur.lastOy = oy;
    if (!x.space) {
      cur.b.x0 = Math.min(cur.b.x0, x.b.x0); cur.b.x1 = Math.max(cur.b.x1, x.b.x1);
      cur.b.y0 = Math.min(cur.b.y0, x.b.y0); cur.b.y1 = Math.max(cur.b.y1, x.b.y1);
      if (!cur.rgbSet) { cur.rgb = x.rgb; cur.rgbSet = true; }
    }
    cur.lastSpace = x.space;
  }
  // Universal same-baseline "Label : value / Speaker : dialogue" rejoin:
  // when column-aligned dialogue names (e.g. shorter "Tina" vs wider "Rachel")
  // leave a tab gap > 1.6*size before ":", rejoin them into one line atom.
  {
    const txtOf = (l) => l.glyphs.map((g) => g.uni || '').join('').trim();
    const removed = new Set();
    for (let i = 0; i < lines.length; i++) {
      if (removed.has(i)) continue;
      const a = lines[i];
      if (a.isRot) continue;
      const ta = txtOf(a);
      if (!ta || ta.length > 26 || /[.?!:]$/.test(ta) || ta.split(/\s+/).length > 3) continue;
      let bestJ = -1, bestGap = Infinity;
      for (let j = 0; j < lines.length; j++) {
        if (j === i || removed.has(j)) continue;
        const b = lines[j];
        if (b.isRot) continue;
        const sz = Math.max(a.size, b.size);
        if (Math.abs(a.baseline - b.baseline) > Math.max(0.35 * sz, 1.5)) continue;
        if (Math.abs(a.size - b.size) > 0.35 * sz) continue;
        const gap = b.b.x0 - a.b.x1;
        if (gap < -0.5 * sz || gap > Math.max(6.5 * sz, 60)) continue;
        if (gap < bestGap) { bestGap = gap; bestJ = j; }
      }
      if (bestJ < 0) continue;
      const b = lines[bestJ];
      const tb = txtOf(b);
      if (!tb.startsWith(':')) continue;
      if (hasVRuleBetween(a.b.x1, b.b.x0, Math.min(a.b.y0, b.b.y0), Math.max(a.b.y1, b.b.y1))) continue;
      a.glyphs.push(...b.glyphs);
      a.b.x0 = Math.min(a.b.x0, b.b.x0); a.b.x1 = Math.max(a.b.x1, b.b.x1);
      a.b.y0 = Math.min(a.b.y0, b.b.y0); a.b.y1 = Math.max(a.b.y1, b.b.y1);
      removed.add(bestJ);
    }
    if (removed.size) {
      for (let k = lines.length - 1; k >= 0; k--) if (removed.has(k)) lines.splice(k, 1);
    }
  }
  // Strict question-number split: a line that starts with a BOLD "N." / "N)" (1-2 digits) followed by a clearly
  // wider-than-word gap is cut so the number becomes its own line atom - only when >= 2 such lines exist on the page.
  {
    const cands = [];
    for (const l of lines) {
      if (l.isRot || l.glyphs.length < 4) continue;
      const g = l.glyphs;
      let i = 0;
      while (i < g.length && g[i].space) i++;
      const start = i;
      while (i < g.length && !g[i].space && i - start < 3 && /[0-9]/.test(g[i].uni || '')) i++;
      const nd = i - start;
      if (nd < 1 || nd > 2 || i >= g.length || g[i].space || !/^[.)]$/.test(g[i].uni || '')) continue;
      const end = i + 1;
      const prefix = g.slice(start, end);
      if (!prefix.every((x) => x.g && x.g.font && x.g.font.style && x.g.font.style.weight >= 600)) continue;
      let j = end;
      while (j < g.length && g[j].space) j++;
      if (j >= g.length) continue;
      const gap = g[j].b.x0 - g[end - 1].b.x1;
      if (gap < 0.6 * (l.size || 10)) continue;
      cands.push({ l, start, end, j });
    }
    if (cands.length >= 2) {
      for (const { l, start, end, j } of cands) {
        const prefix = l.glyphs.slice(start, end);
        const num = { ...l, glyphs: prefix, qNum: true, b: { x0: Math.min(...prefix.map((x) => x.b.x0)), x1: Math.max(...prefix.map((x) => x.b.x1)), y0: Math.min(...prefix.map((x) => x.b.y0)), y1: Math.max(...prefix.map((x) => x.b.y1)) } };
        l.glyphs = l.glyphs.slice(j);
        const rest = l.glyphs.filter((x) => !x.space);
        l.b = { x0: Math.min(...rest.map((x) => x.b.x0)), x1: Math.max(...rest.map((x) => x.b.x1)), y0: Math.min(...rest.map((x) => x.b.y0)), y1: Math.max(...rest.map((x) => x.b.y1)) };
        lines.splice(lines.indexOf(l), 0, num);
      }
    }
  }
  // fix137: a small raised ordinal suffix (st/nd/rd/th) right after its number
  // ("1" + "st", "10" + "th") belongs to that number's line, not to its own row.
  {
    const txtOf = (l) => l.glyphs.map((g) => g.uni || '').join('').trim();
    const removed = new Set();
    for (let j = 0; j < lines.length; j++) {
      const b = lines[j];
      if (b.isRot || !/^(st|nd|rd|th)$/i.test(txtOf(b))) continue;
      let best = -1, bestGap = Infinity;
      for (let i = 0; i < lines.length; i++) {
        const a = lines[i];
        if (i === j || removed.has(i) || a.isRot || !/\d$/.test(txtOf(a))) continue;
        if (!(b.size <= 0.8 * a.size)) continue;
        const rise = a.baseline - b.baseline;
        if (!(rise >= 0.12 * a.size && rise <= 0.7 * a.size)) continue;
        const gap = b.b.x0 - a.b.x1;
        if (gap < -0.1 * a.size || gap > 0.3 * a.size) continue;
        if (gap < bestGap) { bestGap = gap; best = i; }
      }
      if (best < 0) continue;
      const a = lines[best];
      a.glyphs.push(...b.glyphs);
      a.glyphs.sort((p, q) => p.b.x0 - q.b.x0);
      a.b = { x0: Math.min(a.b.x0, b.b.x0), y0: Math.min(a.b.y0, b.b.y0), x1: Math.max(a.b.x1, b.b.x1), y1: Math.max(a.b.y1, b.b.y1) };
      removed.add(j);
    }
    if (removed.size) for (let k = lines.length - 1; k >= 0; k--) if (removed.has(k)) lines.splice(k, 1);
  }
  const isGlyphItalic = (x, isRot) => !!(
    (x.g.font && x.g.font.style && x.g.font.style.italic)
    || (!isRot && x.g.trm && Math.abs(x.g.trm[2]) > 0.12 * Math.max(0.1, Math.abs(x.g.trm[3])))
  );
  // a line whose letters are all clipped away is invisible in the original: not an editable text atom
  const textAtoms = lines.filter((l) => l.glyphs.some((x) => !x.space && !x.clipped)).map((l) => {
    // recompute bbox from non-space glyphs only
    const ns = l.glyphs.filter((x) => !x.space);
    const b = { x0: Math.min(...ns.map((x) => x.b.x0)), y0: Math.min(...ns.map((x) => x.b.y0)), x1: Math.max(...ns.map((x) => x.b.x1)), y1: Math.max(...ns.map((x) => x.b.y1)) };
    const decor = ns.some((x) => isDecorativeFont(x.g.font, x.size));
    const boldCount = ns.filter((x) => x.g.font && x.g.font.style && x.g.font.style.weight >= 600).length;
    const italicCount = ns.filter((x) => isGlyphItalic(x, l.isRot)).length;
    const bold = boldCount > ns.length / 2;
    const italic = italicCount > ns.length / 2;
    const allBold = ns.length > 0 && boldCount >= Math.ceil(ns.length * 0.8);
    const allItalic = ns.length > 0 && italicCount >= Math.ceil(ns.length * 0.8);
    return { ...l, b, text: l.glyphs.map((x) => x.uni).join(''), decor, bold, italic, allBold, allItalic };
  });
  return { glyphs, textAtoms, gfx, bgItems };
}

// fix201: glyph lookup by idx. seg.glyphs are positional (idx === position) unless a
// massive hidden glyph dump was pruned after analysis; then the array carries byIdx.
export function glyphAt(glyphs, idx) {
  if (!Array.isArray(glyphs) || !(idx >= 0)) return undefined;
  if (glyphs.byIdx) return glyphs.byIdx.get(idx);
  const g = glyphs[idx];
  if (g && g.idx === idx) return g;
  return g === undefined && idx < glyphs.length ? undefined : glyphs.find((x) => x && x.idx === idx);
}

// Vertical column text-run merging & oversized megablock splitting for segment.js.
import { findLineBgBox, lineFontFamily, lineColorRgb, colorsDiffer, MAX_BLOCK_LINES, lineAllBold, lineAllItalic, isStructuralLineStart, isSectionHeadingLine } from './cluster.js';
import { unionBox } from '../../core/geometry.js';
import { spreadRowStackBlocked } from './spreadRows.js';

const isBoldGlyph = (g) => {
  const f = g && (g.g ? g.g.font : g.font);
  return !!(f && f.style && f.style.weight >= 600);
};

const inkOf = (bl) => bl.parts.reduce((u, p) => {
  const k = p._ink;
  if (!k) return u;
  return u ? { x0: Math.min(u.x0, k.x0), y0: Math.min(u.y0, k.y0), x1: Math.max(u.x1, k.x1), y1: Math.max(u.y1, k.y1) } : { ...k };
}, null);

function joinBlocks(a, b) {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  const parts = [...a.parts, ...b.parts];
  parts.forEach((p) => { p.dx = p.src.x - x; p.dy = p.src.y - y; });
  a.parts = parts; a.x = x; a.y = y; a.origin = { x, y }; a.kind = 'group';
  a.bw = Math.max(...parts.map((p) => p.dx + p.dw));
  a.bh = Math.max(...parts.map((p) => p.dy + p.dh));
}

function rectTextInfo(x0, y0, x1, y1, textAtoms, gfx, pageBounds) {
  const lines = textAtoms.filter((l) => !l.decor
    && ((l.b.x0 + l.b.x1) / 2 >= x0 - 1) && ((l.b.x0 + l.b.x1) / 2 <= x1 + 1)
    && ((l.b.y0 + l.b.y1) / 2 >= y0 - 1) && ((l.b.y0 + l.b.y1) / 2 <= y1 + 1))
    .sort((p, q) => p.b.y0 - q.b.y0 || p.b.x0 - q.b.x0);
  if (!lines.length) return null;
  if (lines.some((l) => /(?:^|\s)[A-Ea-e][.)]\s+\S.*(?:^|\s)[B-Fb-f][.)]\s+\S/.test(l.text || ''))) return null;
  const bg0 = findLineBgBox(lines[0], gfx, pageBounds);
  if (lines.some((l) => findLineBgBox(l, gfx, pageBounds) !== bg0)) return null;
  const ns = lines.flatMap((l) => (l.glyphs || []).filter((g) => !g.space));
  if (!ns.length) return null;
  const sizes = lines.map((l) => l.size || 10).sort((p, q) => p - q);
  const size = sizes[sizes.length >> 1];
  const allBold = lines.every(lineAllBold) || ns.filter(isBoldGlyph).length > ns.length * 0.80;
  const allItalic = lines.every(lineAllItalic);
  const startsStructural = isStructuralLineStart(lines[0].text || '');
  const fams = lines.map(lineFontFamily).filter(Boolean);
  const fontFamily = fams.length ? fams[0] : '';
  const rgb = lineColorRgb(lines[0]);
  const lx0 = Math.min(...lines.map((l) => l.b.x0)), lx1 = Math.max(...lines.map((l) => l.b.x1));
  const ly0 = Math.min(...lines.map((l) => l.b.y0)), ly1 = Math.max(...lines.map((l) => l.b.y1));
  return {
    size, allBold, allItalic, startsStructural, lineCount: lines.length,
    fontFamily, rgb, bgBox: bg0, x0: lx0, x1: lx1, y0: ly0, y1: ly1,
    w: Math.max(1, lx1 - lx0), h: Math.max(1, ly1 - ly0),
    firstBaseline: lines[0].baseline, lastBaseline: lines[lines.length - 1].baseline,
  };
}

function canMergeVerticalPair(ia, ib, rxA, rxB, gfx, outerBlockOk) {
  if (ib.startsStructural) return false;
  if (ia.lineCount + ib.lineCount > MAX_BLOCK_LINES) return false;
  const vOv = Math.min(ia.y1, ib.y1) - Math.max(ia.y0, ib.y0);
  if (vOv > 0.5 || ib.firstBaseline <= ia.lastBaseline + 0.4 * Math.min(ia.size, ib.size)) return false;
  const gapY = ib.y0 - ia.y1;
  if (gapY < -0.5) return false;
  const maxSz = Math.max(ia.size, ib.size), minSz = Math.min(ia.size, ib.size);
  if ((maxSz - minSz) / Math.max(1, minSz) > 0.10) return false;
  if (ia.allBold !== ib.allBold || ia.allItalic !== ib.allItalic || ia.bgBox !== ib.bgBox) return false;
  if (ia.fontFamily && ib.fontFamily && ia.fontFamily !== ib.fontFamily) return false;
  if (colorsDiffer(ia.rgb, ib.rgb)) return false;
  if (gapY > 1.85 * maxSz) return 'tooFar';
  const leftClose = Math.abs(ia.x0 - ib.x0) <= 2.5 * maxSz || Math.abs(rxA.x - rxB.x) <= 2.5 * maxSz;
  const xOv = Math.min(ia.x1, ib.x1) - Math.max(ia.x0, ib.x0);
  const withinSpan = xOv >= 0.6 * Math.min(ia.w, ib.w);
  if (!leftClose && !withinSpan) return false;
  const ux0 = Math.min(rxA.x, rxB.x), ux1 = Math.max(rxA.x + rxA.w, rxB.x + rxB.w);
  const uy0 = Math.min(rxA.y, rxB.y), uy1 = Math.max(rxA.y + rxA.h, rxB.y + rxB.h);
  if (!outerBlockOk(ux0, uy0, ux1, uy1)) return false;
  const sepGfx = gfx.some((g) => g !== ia.bgBox && (g.fill || g.stroke || g.kind === 'image')
    && (g.b.x1 - g.b.x0 > 8 || g.b.y1 - g.b.y0 > 8)
    && g.b.y1 > ia.y1 - 2 && g.b.y0 < ib.y0 + 2
    && Math.min(g.b.x1, ux1) > Math.max(g.b.x0, ux0)
    && !(g.b.x0 <= ux0 + 2 && g.b.x1 >= ux1 - 2 && g.b.y0 <= uy0 + 2 && g.b.y1 >= uy1 - 2));
  return !sepGfx;
}

export function mergeColumnTextRuns(blocks, textAtoms, gfx, geo = null) {
  const pageBounds = geo ? { x0: 0, y0: 0, x1: geo.width, y1: geo.height } : null;
  const colTextInfo = (b) => {
    if (b.free || b._isGrid || b.watermark || !b.parts || !b.parts.length) return null;
    if (!b.parts.every((p) => p.kind === 'text' && !p.decor && p.editable)) return null;
    return rectTextInfo(b.x, b.y, b.x + b.bw, b.y + b.bh, textAtoms, gfx, pageBounds);
  };
  for (let again = true, guard = 0; again && guard < 160; guard++) {
    again = false;
    blocks.sort((p, q) => p.y - q.y || p.x - q.x);
    for (let i = 0; i < blocks.length && !again; i++) {
      const a = blocks[i];
      const ia = colTextInfo(a);
      if (!ia) continue;
      for (let j = i + 1; j < blocks.length; j++) {
        const b = blocks[j];
        const ib = colTextInfo(b);
        if (!ib) continue;
        if (spreadRowStackBlocked(a, b, blocks)) continue;
        const ok = canMergeVerticalPair(
          ia, ib,
          { x: a.x, y: a.y, w: a.bw, h: a.bh },
          { x: b.x, y: b.y, w: b.bw, h: b.bh },
          gfx,
          (ux0, uy0, ux1, uy1) => !blocks.some((q) => q !== a && q !== b && !q.free && Math.min(q.x + q.bw, ux1) > Math.max(q.x, ux0) + 1 && Math.min(q.y + q.bh, uy1) > Math.max(q.y, uy0) + 1),
        );
        if (ok === 'tooFar') { if (b.y - (a.y + a.bh) > 3.2 * Math.max(ia.size, ib.size)) break; continue; }
        if (!ok) continue;
        const inkU = unionBox(inkOf(a), inkOf(b));
        joinBlocks(a, b);
        const p0 = a.parts[0];
        a.kind = 'text';
        a.parts = [{ id: p0.id, src: { x: a.x, y: a.y, w: a.bw, h: a.bh }, dx: 0, dy: 0, dw: a.bw, dh: a.bh, kind: 'text', editable: true, decor: false, ...(inkU ? { _ink: inkU } : {}) }];
        blocks.splice(j, 1);
        again = true;
        break;
      }
    }
  }
  for (const b of blocks) {
    if (b.parts.length < 2 || !colTextInfo(b)) continue;
    const side = b.parts.some((p, pi) => b.parts.some((q, qi) => qi > pi && Math.min(p.src.y + p.src.h, q.src.y + q.src.h) - Math.max(p.src.y, q.src.y) > 0.4 * Math.min(p.src.h, q.src.h)));
    if (side) continue;
    const inkU = inkOf(b), p0 = b.parts[0];
    b.kind = 'text';
    b.parts = [{ id: p0.id, src: { x: b.x, y: b.y, w: b.bw, h: b.bh }, dx: 0, dy: 0, dw: b.bw, dh: b.bh, kind: 'text', editable: true, decor: false, ...(inkU ? { _ink: inkU } : {}) }];
  }
}

// Inside composite blocks (e.g. numbered section header + wide rule + body
// paragraphs), collapse vertically consecutive compatible text parts into a
// single unified text part so "Düzenle" and export treat them as one box.
export function collapseVerticalTextParts(blocks, textAtoms, gfx, geo = null) {
  const pageBounds = geo ? { x0: 0, y0: 0, x1: geo.width, y1: geo.height } : null;
  const partInfo = (p) => {
    if (!p || p.kind !== 'text' || p.decor || !p.editable) return null;
    return rectTextInfo(p.src.x, p.src.y, p.src.x + p.src.w, p.src.y + p.src.h, textAtoms, gfx, pageBounds);
  };
  const hasSideTextSibling = (b, p) => b.parts.some((q) => q !== p && q.kind === 'text' && !q.decor && q.editable
    && (q.src.w >= 18 || q.src.h >= 18)
    && Math.min(p.src.y + p.src.h, q.src.y + q.src.h) - Math.max(p.src.y, q.src.y) > 0.4 * Math.min(p.src.h, q.src.h));

  for (const b of blocks) {
    if (b.free || b._isGrid || b.watermark || !b.parts || b.parts.length < 2) continue;
    for (let again = true, guard = 0; again && guard < 120; guard++) {
      again = false;
      b.parts.sort((p, q) => p.src.y - q.src.y || p.src.x - q.src.x);
      for (let i = 0; i < b.parts.length && !again; i++) {
        const pa = b.parts[i];
        const ia = partInfo(pa);
        if (!ia || hasSideTextSibling(b, pa)) continue;
        for (let j = i + 1; j < b.parts.length; j++) {
          const pb = b.parts[j];
          const ib = partInfo(pb);
          if (!ib || hasSideTextSibling(b, pb)) continue;
          const ok = canMergeVerticalPair(
            ia, ib, pa.src, pb.src, gfx,
            (ux0, uy0, ux1, uy1) => {
              const partBetween = b.parts.some((q) => q !== pa && q !== pb
                && Math.min(q.src.x + q.src.w, ux1) > Math.max(q.src.x, ux0) + 1
                && q.src.y + q.src.h > pa.src.y + pa.src.h + 1 && q.src.y < pb.src.y - 1);
              if (partBetween) return false;
              return !blocks.some((ob) => ob !== b && !ob.free && Math.min(ob.x + ob.bw, ux1) > Math.max(ob.x, ux0) + 1 && Math.min(ob.y + ob.bh, uy1) > Math.max(ob.y, uy0) + 1);
            },
          );
          if (ok === 'tooFar') break;
          if (!ok) continue;
          const ux0 = Math.min(pa.src.x, pb.src.x), uy0 = Math.min(pa.src.y, pb.src.y);
          const ux1 = Math.max(pa.src.x + pa.src.w, pb.src.x + pb.src.w), uy1 = Math.max(pa.src.y + pa.src.h, pb.src.y + pb.src.h);
          const uw = ux1 - ux0, uh = uy1 - uy0;
          const inkU = pa._ink && pb._ink ? unionBox(pa._ink, pb._ink) : (pa._ink || pb._ink || null);
          b.parts[i] = {
            id: pa.id,
            src: { x: ux0, y: uy0, w: uw, h: uh },
            dx: ux0 - b.x, dy: uy0 - b.y, dw: uw, dh: uh,
            kind: 'text', editable: true, decor: false,
            ...(inkU ? { _ink: inkU } : {}),
          };
          b.parts.splice(j, 1);
          again = true;
          break;
        }
      }
    }
    if (b.parts.length === 1 && b.parts[0].kind === 'text') b.kind = 'text';
  }
}

function makeSubTextBlock(nid, parent, lines, x0, y0, x1, y1) {
  const b = {
    id: nid('b'),
    kind: 'text',
    x: x0, y: y0, s: 1,
    bw: Math.max(4, x1 - x0), bh: Math.max(4, y1 - y0),
    origin: { x: x0, y: y0 },
    parts: [{
      id: nid('p'),
      src: { x: x0, y: y0, w: Math.max(4, x1 - x0), h: Math.max(4, y1 - y0) },
      dx: 0, dy: 0, dw: Math.max(4, x1 - x0), dh: Math.max(4, y1 - y0),
      kind: 'text', editable: true, decor: false,
      _ink: lines.reduce((u, l) => unionBox(u, l.b), null),
    }],
  };
  if (parent.free) b.free = true;
  if (parent.behind) b.behind = true;
  return b;
}

function splitBandVertically(nid, b, lines, x0, y0, x1, y1, gfx, geo) {
  const bw = x1 - x0, bh = y1 - y0;
  const minBandH = Math.max(80, (geo?.height || 842) * 0.25);
  if (bh < minBandH && lines.length < 6) return [makeSubTextBlock(nid, b, lines, x0, y0, x1, y1)];
  const pageBounds = geo ? { x0: 0, y0: 0, x1: geo.width, y1: geo.height } : null;
  const sorted = [...lines].sort((p, q) => p.b.y0 - q.b.y0 || p.b.x0 - q.b.x0);
  // A break is a gap clearly larger than this block's own line rhythm (relative, like the
  // 1.85x-size merge rule): the median line gap plus half a line, at least 0.9 x font size.
  const rhythm = [];
  for (let i = 1, y1 = sorted[0].b.y1; i < sorted.length; i++) {
    const g = sorted[i].b.y0 - y1;
    if (g > 0) rhythm.push(g);
    y1 = Math.max(y1, sorted[i].b.y1);
  }
  rhythm.sort((p, q) => p - q);
  const medGap = rhythm.length ? rhythm[Math.floor(rhythm.length / 2)] : 0;
  const splits = [0];
  let runMaxY1 = sorted[0].b.y1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1], cur = sorted[i];
    if (cur.b.y0 <= runMaxY1 - 1 && Math.abs(cur.b.y0 - prev.b.y0) < Math.max(prev.size || 10, cur.size || 10) * 0.45) {
      runMaxY1 = Math.max(runMaxY1, cur.b.y1);
      continue;
    }
    const vGap = cur.b.y0 - runMaxY1;
    const headingBreak = isSectionHeadingLine(cur) && !isSectionHeadingLine(prev);
    const prevHeadBreak = isSectionHeadingLine(prev) && !isSectionHeadingLine(cur) && (vGap >= 4 || (prev.size || 10) > (cur.size || 10) * 1.12 || colorsDiffer(lineColorRgb(prev), lineColorRgb(cur)));
    const styleJump = (Math.abs((cur.size || 10) - (prev.size || 10)) > 0.18 * Math.min(cur.size || 10, prev.size || 10)
      || (isSectionHeadingLine(cur) && colorsDiffer(lineColorRgb(prev), lineColorRgb(cur)))
      || findLineBgBox(cur, gfx, pageBounds) !== findLineBgBox(prev, gfx, pageBounds));
    const sz = Math.max(prev.size || 10, cur.size || 10);
    if (vGap >= Math.max(0.9 * sz, medGap + 0.5 * sz) || headingBreak || prevHeadBreak || (vGap >= 0.45 * sz && styleJump)) {
      splits.push(i);
    }
    runMaxY1 = Math.max(runMaxY1, cur.b.y1);
  }
  if (splits.length <= 1) {
    void bw;
    return [makeSubTextBlock(nid, b, lines, x0, y0, x1, y1)];
  }
  const out = [];
  for (let s = 0; s < splits.length; s++) {
    const chunk = sorted.slice(splits[s], s + 1 < splits.length ? splits[s + 1] : sorted.length);
    if (!chunk.length) continue;
    const cx0 = Math.max(0, Math.min(...chunk.map((l) => l.b.x0)) - 1.2);
    const cy0 = Math.max(0, Math.min(...chunk.map((l) => l.b.y0)) - 1.2);
    const cx1 = Math.min(geo?.width || 595, Math.max(...chunk.map((l) => l.b.x1)) + 1.2);
    const cy1 = Math.min(geo?.height || 842, Math.max(...chunk.map((l) => l.b.y1)) + 1.2);
    out.push(makeSubTextBlock(nid, b, chunk, cx0, cy0, cx1, cy1));
  }
  return out;
}

export function splitOversizedTextBlocks(blocks, textAtoms, gfx, geo, nid) {
  if (!Array.isArray(blocks) || !blocks.length || !geo) return;
  const pageH = geo.height || 842, pageW = geo.width || 595;
  for (let idx = blocks.length - 1; idx >= 0; idx--) {
    const b = blocks[idx];
    if (!b || b.free || b.behind || b._diagram || b._isGrid) continue;
    const pureTextParts = (b.parts || []).length > 0 && b.parts.every((p) => p.kind === 'text' && !p.decor && p.editable);
    if (!pureTextParts) continue;
    if (b.bh < pageH * 0.42 && !(b.bw > pageW * 0.72 && b.bh > pageH * 0.28)) continue;
    const inside = (textAtoms || []).filter((l) => l && !l.decor && l.b
      && (l.b.x0 + l.b.x1) * 0.5 >= b.x - 1 && (l.b.x0 + l.b.x1) * 0.5 <= b.x + b.bw + 1
      && (l.b.y0 + l.b.y1) * 0.5 >= b.y - 1 && (l.b.y0 + l.b.y1) * 0.5 <= b.y + b.bh + 1);
    if (inside.length < 6) continue;

    // Check for a clear vertical column gutter inside the lower/body part of the block
    const sortedY = [...inside].sort((p, q) => p.b.y0 - q.b.y0 || p.b.x0 - q.b.x0);
    let bodyStartIdx = 0;
    while (bodyStartIdx < sortedY.length && (sortedY[bodyStartIdx].b.x1 - sortedY[bodyStartIdx].b.x0) > b.bw * 0.62) {
      bodyStartIdx++;
    }
    const colLines = sortedY.slice(bodyStartIdx);
    let bestGutter = null;
    if (colLines.length >= 6) {
      const startX = Math.round(b.x + b.bw * 0.25), endX = Math.round(b.x + b.bw * 0.75);
      for (let xg = startX; xg <= endX; xg += 4) {
        const L = [], R = [];
        let cross = 0;
        for (const l of colLines) {
          if (l.b.x1 <= xg + 1) L.push(l);
          else if (l.b.x0 >= xg - 1) R.push(l);
          else cross++;
        }
        if (cross > 0 || L.length < 3 || R.length < 3) continue;
        const gx0 = Math.max(...L.map((l) => l.b.x1)), gx1 = Math.min(...R.map((l) => l.b.x0));
        if (gx1 - gx0 >= 10 && (!bestGutter || gx1 - gx0 > bestGutter.w)) {
          bestGutter = { x0: gx0, x1: gx1, w: gx1 - gx0, L, R };
        }
      }
    }

    const replacements = [];
    if (bestGutter) {
      if (bodyStartIdx > 0) {
        const topLines = sortedY.slice(0, bodyStartIdx);
        replacements.push(...splitBandVertically(nid, b, topLines,
          Math.max(0, Math.min(...topLines.map((l) => l.b.x0)) - 1.2),
          Math.max(0, Math.min(...topLines.map((l) => l.b.y0)) - 1.2),
          Math.min(pageW, Math.max(...topLines.map((l) => l.b.x1)) + 1.2),
          Math.min(pageH, Math.max(...topLines.map((l) => l.b.y1)) + 1.2),
          gfx, geo));
      }
      for (const col of [bestGutter.L, bestGutter.R]) {
        replacements.push(...splitBandVertically(nid, b, col,
          Math.max(0, Math.min(...col.map((l) => l.b.x0)) - 1.2),
          Math.max(0, Math.min(...col.map((l) => l.b.y0)) - 1.2),
          Math.min(pageW, Math.max(...col.map((l) => l.b.x1)) + 1.2),
          Math.min(pageH, Math.max(...col.map((l) => l.b.y1)) + 1.2),
          gfx, geo));
      }
    } else {
      replacements.push(...splitBandVertically(nid, b, inside, b.x, b.y, b.x + b.bw, b.y + b.bh, gfx, geo));
    }
    if (replacements.length > 1) {
      blocks.splice(idx, 1, ...replacements);
    }
  }
}

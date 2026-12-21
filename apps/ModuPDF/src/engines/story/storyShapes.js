// Custom vector shape cloning (stars, clouds, double-outline labels, curved bubbles)
// and PNG_1 ground-truth fill/border color sampling for Story Mode.
import { cxOf, cyOf, lumOf, ptInBox, uBox, toHex, boxEncloses, isPureBubbleShape, isCoreBubbleOtherGroup } from './storyHelpers.js';
import { sampleInteriorColor, measureInteriorUniformity } from './storyPixels.js';
import { computeShapeBodyFrac } from '../../model/boxShapes.js';
import { shapeConfidence } from './storyConfidence.js';

const colorDist = (a, b) => (!a || !b ? 0 : Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]));

const applyUi = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];

function normalizeCmdsToUi(cmds, M, ub) {
  if (!Array.isArray(cmds) || !cmds.length) return null;
  const uw = Math.max(1, ub.x1 - ub.x0), uh = Math.max(1, ub.y1 - ub.y0);
  return cmds.map((c) => {
    if (c.op === 'Z') return { op: 'Z', pts: [] };
    const pts = [];
    for (let i = 0; i < c.pts.length; i += 2) {
      const [ux, uy] = M ? applyUi(M, c.pts[i], c.pts[i + 1]) : [c.pts[i], c.pts[i + 1]];
      pts.push(
        Math.round(((ux - ub.x0) / uw) * 10000) / 10000,
        Math.round(((uy - ub.y0) / uh) * 10000) / 10000,
      );
    }
    return { op: c.op, pts };
  });
}

function collectSiblings(enc, group, gfx, allGroups, loose = false) {
  const isSibling = (a) => {
    if (!a || a.kind !== 'path' || (!a.fill && !a.stroke) || !a.b) return false;
    if (a.op != null && enc.op != null && Math.abs(a.op - enc.op) > 24) return false;
    if (a.area < enc.area * 0.45 || a.area > enc.area * 2.4) return false;
    if (allGroups.some((o) => o !== group && ptInBox(a.b, cxOf(o.b), cyOf(o.b), 1))) return false;
    const dl = Math.abs(a.b.x0 - enc.b.x0), dr = Math.abs(a.b.x1 - enc.b.x1);
    const dt = Math.abs(a.b.y0 - enc.b.y0), db = Math.abs(a.b.y1 - enc.b.y1);
    const tolEdge = loose ? 10 : 8;
    const tightCount = [dl <= tolEdge, dr <= tolEdge, dt <= tolEdge, db <= tolEdge].filter(Boolean).length;
    return tightCount >= 2 && Math.max(dl, dr, dt, db) <= (loose ? 42 : 38);
  };
  const siblings = gfx.filter(isSibling).sort((a, b) => (a.op ?? 0) - (b.op ?? 0));
  if (!siblings.includes(enc)) siblings.push(enc);
  return siblings;
}

function isSpikyOrCloudContour(cmds, nCurves = 0) {
  if ((nCurves || 0) > 14) return true;
  if (!Array.isArray(cmds) || !cmds.length) return false;
  let curveOps = 0, lineOps = 0, sharpReversals = 0;
  let curX = 0, curY = 0, prevDx = null, prevDy = null, prevLen = 0;
  for (const c of cmds) {
    if (!c) continue;
    if (c.op === 'C' || c.op === 'Q' || c.op === 'V' || c.op === 'Y') {
      curveOps++;
      if (curveOps > 14) return true;
      if (c.pts && c.pts.length >= 2) { curX = c.pts[c.pts.length - 2]; curY = c.pts[c.pts.length - 1]; }
      prevDx = null; prevDy = null;
      continue;
    }
    if (c.op === 'M' && c.pts && c.pts.length >= 2) {
      curX = c.pts[0]; curY = c.pts[1]; prevDx = null; prevDy = null;
      continue;
    }
    if (c.op === 'L' && c.pts && c.pts.length >= 2) {
      lineOps++;
      const nx = c.pts[0], ny = c.pts[1];
      const dx = nx - curX, dy = ny - curY, len = Math.hypot(dx, dy);
      if (len > 0.5 && prevDx !== null && prevLen > 0.5) {
        const cross = prevDx * dy - prevDy * dx;
        const dot = (prevDx * dx + prevDy * dy) / (prevLen * len);
        if (dot < -0.15 || (lineOps >= 7 && cross < 0 && Math.abs(cross) > 0.1 * prevLen * len)) sharpReversals++;
      }
      curX = nx; curY = ny; prevDx = dx; prevDy = dy; prevLen = len;
    }
  }
  return lineOps >= 7 && sharpReversals >= 3;
}

function hasAttachedBadgeOrOrnament(eb, siblings, group, gfx, allGroups) {
  const sibSet = new Set(siblings);
  const ebArea = Math.max(1, (eb.x1 - eb.x0) * (eb.y1 - eb.y0));
  const inter = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const padEb = { x0: eb.x0 - 6, y0: eb.y0 - 6, x1: eb.x1 + 6, y1: eb.y1 + 6 };
  for (const o of allGroups || []) {
    if (!o || o === group || !o.b) continue;
    const txt = (o.lines || []).join('').trim();
    if (txt.length > 4) continue;
    if (inter(padEb, o.b) > 0) return true;
  }
  for (const a of gfx || []) {
    if (!a || sibSet.has(a) || a.kind !== 'path' || (!a.fill && !a.stroke) || !a.b) continue;
    if ((a.ca ?? 1) <= 0.15) continue;
    if (a.area < 80 || a.area > ebArea * 0.32) continue;
    const ia = inter(padEb, a.b);
    if (ia <= 0) continue;
    const insideRatio = ia / Math.max(1, a.area);
    if (insideRatio >= 0.08 && insideRatio <= 0.96) return true;
  }
  return false;
}

export function buildShapeMatch(enc, group, gfx, allGroups, an = null, png1 = null, { loose = false } = {}) {
  const hasRealCmds = !!(enc.item && Array.isArray(enc.item.cmds) && enc.item.cmds.length > 0);
  if (hasRealCmds && Math.abs(group.angle || 0) > 0.06) return null;
  if (isSpikyOrCloudContour(enc.item?.cmds, enc.item?.nCurves)) return null;
  const allSiblings = collectSiblings(enc, group, gfx, allGroups, loose);
  const siblings = allSiblings.filter((s) => (s.ca ?? 1) > 0.05 || s.stroke);
  if (!siblings.length) siblings.push(enc);
  if (siblings.some((s) => isSpikyOrCloudContour(s.item?.cmds, s.item?.nCurves))) return null;
  if (allSiblings.some((s) => s.item && (s.item.hasSmask || s.item.nonNormalBm))) return null;
  const dropItems = allSiblings.map((s) => s.item).filter(Boolean);
  // Artwork painted ON TOP of the frame and lying inside it (side panel, gradient, picture) means the
  // frame is a designed card, not a plain bubble: a vector box would drop that artwork.
  {
    const ebA = Math.max(1, (enc.b.x1 - enc.b.x0) * (enc.b.y1 - enc.b.y0));
    const sibS = new Set(allSiblings);
    const covered = (gfx || []).some((a) => {
      if (!a || sibS.has(a) || !a.b || (a.ca ?? 1) <= 0.15) return false;
      if (a.op == null || enc.op == null || a.op <= enc.op) return false;
      if (a.kind === 'path' && !a.fill && !a.stroke) return false;
      const w = a.b.x1 - a.b.x0, h = a.b.y1 - a.b.y0;
      if (w * h < ebA * 0.08 || h < (enc.b.y1 - enc.b.y0) * 0.5) return false;
      const ix = Math.min(a.b.x1, enc.b.x1) - Math.max(a.b.x0, enc.b.x0);
      const iy = Math.min(a.b.y1, enc.b.y1) - Math.max(a.b.y0, enc.b.y0);
      return ix > 0 && iy > 0 && (ix * iy) / Math.max(1, w * h) >= 0.8;
    });
    if (covered) return null;
  }
  const grpLum = lumOf(group.color || group.rgb || [29, 36, 51]);

  const isHollow = (s) => {
    if (!s.fill || s.stroke || !s.rgb || lumOf(s.rgb) >= 145) return false;
    if ((s.item?.nSub >= 2 && s.item?.nSub <= 12)
      && (siblings.some((o) => o !== s && o.fill && (o.item?.nSub || 1) === 1 && colorDist(o.rgb, s.rgb) > 35)
        || (lumOf(s.rgb) < 145 && grpLum < 145))) return true;
    return siblings.some((o) => o !== s && o.fill && o.rgb && lumOf(o.rgb) >= 200
      && [Math.abs(o.b.x0 - s.b.x0) <= 8, Math.abs(o.b.x1 - s.b.x1) <= 8, Math.abs(o.b.y0 - s.b.y0) <= 8, Math.abs(o.b.y1 - s.b.y1) <= 8].filter(Boolean).length >= 3);
  };
  const filled = siblings.filter((s) => s.fill && s.rgb && !isHollow(s));
  const topFill = filled.length ? filled[filled.length - 1] : (enc.fill && !isHollow(enc) ? enc : null);
  const backFill = filled.length >= 2 ? filled[0] : null;
  const strokeCand = siblings.find((s) => s.stroke && !s.fill) || siblings.find((s) => s.stroke) || (enc.stroke ? enc : null);

  let fc = topFill ? toHex(topFill.rgb) : null;
  let bc = strokeCand ? toHex(strokeCand.strokeRgb || strokeCand.rgb) : null;
  let bw = strokeCand && strokeCand.item && (strokeCand.item.lineWidth || strokeCand.item.lw)
    ? Math.max(1, Math.min(3, strokeCand.item.lineWidth || strokeCand.item.lw))
    : (strokeCand ? 1.5 : 0);

  if (!strokeCand && backFill && topFill && backFill !== topFill) {
    const dist = Math.abs(backFill.rgb[0] - topFill.rgb[0]) + Math.abs(backFill.rgb[1] - topFill.rgb[1]) + Math.abs(backFill.rgb[2] - topFill.rgb[2]);
    if (dist > 45) { bc = toHex(backFill.rgb); bw = 1.6; }
  }
  const hollowCand = siblings.find(isHollow);
  if (!strokeCand && !bc && hollowCand) {
    bc = toHex(hollowCand.rgb); fc = fc || '#ffffff'; bw = 1.8;
  }

  let eb = enc.b;
  for (const s of siblings) eb = uBox(eb, s.b);
  if (hasAttachedBadgeOrOrnament(eb, siblings, group, gfx, allGroups)) return null;
  let bodyB = topFill ? topFill.b : enc.b;
  const gb = group.b, ew = eb.x1 - eb.x0, eh = eb.y1 - eb.y0;
  const hasBorderFrame = !!(strokeCand || hollowCand || (backFill && topFill && backFill !== topFill));
  const strongVectorFill = !!(hasBorderFrame && topFill && topFill.fill && topFill.rgb && (topFill.ca ?? 1) > 0.8);

  // Reject illustration circles & paint splatters (e.g. Maths/IT/Music circles, Classroom Life splash),
  // while keeping bordered comic speech bubbles whose tail corners touch background artwork.
  let uni = null;
  if (png1 && png1.rgba) {
    const sampleBox = hasBorderFrame
      ? { x0: Math.max(bodyB.x0, gb.x0 - 8), y0: Math.max(bodyB.y0, gb.y0 - 6), x1: Math.min(bodyB.x1, gb.x1 + 8), y1: Math.min(bodyB.y1, gb.y1 + 6) }
      : bodyB;
    uni = measureInteriorUniformity(png1.rgba, png1.w, png1.h, png1.pageW, png1.pageH, sampleBox, [gb]);
    // A frame whose whole interior (not just around the text) holds an ornament / gradient side-panel
    // must stay artwork: redrawing it as a plain box would drop that decoration.
    if (hasBorderFrame && ew >= 60 && eh >= 30) {
      const full = measureInteriorUniformity(png1.rgba, png1.w, png1.h, png1.pageW, png1.pageH,
        { x0: eb.x0 + 4, y0: Math.max(eb.y0 + 4, gb.y0 - 6), x1: eb.x1 - 4, y1: Math.min(eb.y1 - 4, gb.y1 + 6) }, [gb]);
      if (full && full.uniformRatio < 0.72) return null;
    }
    if (uni) {
      if (hasBorderFrame) {
        if (!strongVectorFill && uni.uniformRatio < 0.42) return null;
      } else {
        if (uni.uniformRatio < 0.76 || uni.opaqueRatio < 0.70) return null;
        if (lumOf(uni.color) < 125 && grpLum > 145) return null;
      }
      const sLum = lumOf(uni.color);
      if (!strongVectorFill && !(grpLum > 160 && sLum > 190) && !(grpLum < 90 && sLum < 60 && !topFill)) {
        fc = toHex(uni.color);
      }
    } else {
      const sampled = sampleInteriorColor(png1.rgba, png1.w, png1.h, png1.pageW, png1.pageH, sampleBox, [gb]);
      if (!strongVectorFill && sampled) fc = toHex(sampled);
    }
  } else if (!hasBorderFrame && ew >= 85 && eh >= 85 && Math.abs(ew - eh) <= 6 && (gb.y1 - gb.y0) < eh * 0.38) {
    return null;
  }

  const topM = gb.y0 - eb.y0, botM = eb.y1 - gb.y1, leftM = gb.x0 - eb.x0, rightM = eb.x1 - gb.x1;

  let shape = 'round';
  if (!hasRealCmds && Math.abs(group.angle || 0) > 0.08) shape = 'burst';
  else if (botM - topM > 4.5) shape = leftM <= rightM ? 'bubble-bl' : 'bubble-br';
  else if (topM - botM > 4.5) shape = leftM <= rightM ? 'bubble-tl' : 'bubble-tr';
  else if (ew / Math.max(1, eh) >= 2.3 && eh <= 36) shape = 'pill';

  // Custom vector cloning only for simple clean shapes (nCurves <= 14)
  let customPaths = null;
  const allHaveCmds = siblings.length > 0 && siblings.every((s) => s.item && Array.isArray(s.item.cmds) && s.item.cmds.length >= 3);
  const hasRichVector = siblings.length >= 2 || siblings.some((s) => (s.item?.nCurves || 0) > 0 || (s.item?.cmds?.length || 0) > 6);
  if (allHaveCmds && hasRichVector) {
    const M = (an && an.M) || null;
    customPaths = siblings.map((s) => {
      const cmds = normalizeCmdsToUi(s.item.cmds, M, eb);
      if (!cmds) return null;
      const sFill = s.fill && s.rgb ? (s === topFill && fc ? fc : toHex(s.rgb)) : null;
      const sStroke = s.stroke ? toHex(s.strokeRgb || s.rgb || [0, 0, 0]) : null;
      const lw = s.stroke ? Math.max(0.8, Math.min(3.5, s.item.lw || s.item.lineWidth || bw || 1.4)) : 0;
      const role = sFill && sStroke ? 'both' : (sFill ? 'fill' : 'border');
      return { cmds, fill: sFill, stroke: sStroke, lw, fo: s.ca ?? 1, bo: s.CA ?? 1, role };
    }).filter(Boolean);
    if (customPaths.length) {
      if (hollowCand && !topFill && fc) {
        const subs = [];
        let cur = [];
        for (const c of hollowCand.item.cmds || []) {
          if (c.op === 'M' && cur.length) { subs.push(cur); cur = []; }
          cur.push(c);
        }
        if (cur.length) subs.push(cur);
        if (subs.length >= 2) {
          const spanOf = (cs) => {
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const c of cs) for (let i = 0; i < (c.pts || []).length; i += 2) {
              if (c.pts[i] < x0) x0 = c.pts[i]; if (c.pts[i] > x1) x1 = c.pts[i];
              if (c.pts[i + 1] < y0) y0 = c.pts[i + 1]; if (c.pts[i + 1] > y1) y1 = c.pts[i + 1];
            }
            return (x1 - x0) * (y1 - y0);
          };
          subs.sort((a, b) => spanOf(a) - spanOf(b));
          const innerNorm = subs[0].length >= 3 ? normalizeCmdsToUi(subs[0], M, eb) : null;
          if (innerNorm) customPaths.unshift({ cmds: innerNorm, fill: fc, stroke: null, lw: 0, fo: 1, bo: 1, role: 'fill' });
        }
      }
      shape = 'custom';
    } else customPaths = null;
  }

  const box = {
    shape,
    fc,
    fo: topFill ? (topFill.ca ?? 1) : (fc ? 1 : 0),
    bc,
    bo: strokeCand ? (strokeCand.CA ?? 1) : 1,
    bw,
    ...(customPaths ? { customPaths } : {}),
  };
  const bf = computeShapeBodyFrac(box);
  if (bf.y0 > 0.03 || bf.y1 < 0.97 || bf.x0 > 0.03 || bf.x1 < 0.97) {
    box.bodyFrac = bf;
    const strictInset = (bf.x1 - bf.x0) <= 0.78;
    bodyB = strictInset ? {
      x0: eb.x0 + bf.x0 * ew,
      y0: eb.y0 + bf.y0 * eh,
      x1: eb.x0 + bf.x1 * ew,
      y1: eb.y0 + bf.y1 * eh,
    } : {
      x0: Math.max(eb.x0, Math.min(gb.x0 - 2, eb.x0 + bf.x0 * ew)),
      y0: Math.max(eb.y0, Math.min(gb.y0 - 2, eb.y0 + bf.y0 * eh)),
      x1: Math.min(eb.x1, Math.max(gb.x1 + 2, eb.x0 + bf.x1 * ew)),
      y1: Math.min(eb.y1, Math.max(gb.y1 + 2, eb.y0 + bf.y1 * eh)),
    };
  }

  const maxOp = Math.max(0, ...allSiblings.map((s) => s.op ?? 0));
  return {
    box,
    conf: shapeConfidence(enc, (an && an.M) || null, uni, gb, bodyB),
    maxOp,
    dropItems,
    bodyRect: { x: bodyB.x0, y: bodyB.y0, w: bodyB.x1 - bodyB.x0, h: bodyB.y1 - bodyB.y0 },
    containerRect: { x: eb.x0, y: eb.y0, w: ew, h: eh },
  };
}

export function matchSecondPassFrame(group, gfx, allGroups, pageArea, an, png1) {
  if (!group || !group.b || !Array.isArray(gfx) || !gfx.length) return null;
  const tol = Math.max(8, (group.size || 12) * 0.7);
  const gcx = cxOf(group.b), gcy = cyOf(group.b);
  const grpLum = lumOf(group.color || group.rgb || [29, 36, 51]);
  const cands = gfx.filter((a) => a && a.b && ptInBox(a.b, gcx, gcy, 3) && boxEncloses(a.b, group.b, tol) && isPureBubbleShape(a, gfx, pageArea, { allowSubtleStroke: true })
    && !(!a.stroke && a.rgb && lumOf(a.rgb) < 135 && grpLum > 145)
    && !allGroups.some((o) => isCoreBubbleOtherGroup(a, group, o)))
    .sort((a, b) => a.area - b.area);
  const enc = cands[0];
  if (!enc) return null;
  return buildShapeMatch(enc, group, gfx, allGroups, an, png1, { loose: true });
}

export function detectStoryGridZones(gfx, pageArea) {
  if (!Array.isArray(gfx) || !gfx.length) return [];
  const cells = [];
  const hLines = [], vLines = [];
  for (const a of gfx) {
    if (!a || a.kind !== 'path' || (!a.fill && !a.stroke) || !a.b) continue;
    const w = a.b.x1 - a.b.x0, h = a.b.y1 - a.b.y0;
    if (h <= 4 && w >= 110) hLines.push(a.b);
    else if (w <= 4 && h >= 55) vLines.push(a.b);
    if ((a.ca ?? 1) <= 0.15 && !a.stroke) continue;
    if (w >= 26 && w <= 195 && h >= 14 && h <= 95 && a.area < pageArea * 0.06) {
      cells.push({ x0: a.b.x0, y0: a.b.y0, x1: a.b.x1, y1: a.b.y1 });
    }
  }
  const zones = [];
  if (cells.length >= 6) {
    const used = new Uint8Array(cells.length);
    const touch = (a, b) => a.x0 <= b.x1 + 6 && b.x0 <= a.x1 + 6 && a.y0 <= b.y1 + 6 && b.y0 <= a.y1 + 6;
    const distinctBuckets = (vals, tol) => {
      const s = [...vals].sort((a, b) => a - b);
      let n = 0, last = -Infinity;
      for (const v of s) if (v - last > tol) { n++; last = v; }
      return n;
    };
    for (let i = 0; i < cells.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const cl = [cells[i]];
      for (let q = 0; q < cl.length; q++) {
        for (let j = 0; j < cells.length; j++) {
          if (!used[j] && touch(cl[q], cells[j])) { used[j] = 1; cl.push(cells[j]); }
        }
      }
      if (cl.length < 6) continue;
      const rows = distinctBuckets(cl.map((c) => (c.y0 + c.y1) * 0.5), 14);
      const cols = distinctBuckets(cl.map((c) => (c.x0 + c.x1) * 0.5), 24);
      if (rows >= 2 && cols >= 2) {
        let ub = { ...cl[0] };
        for (const c of cl) ub = uBox(ub, c);
        zones.push(ub);
      }
    }
  }
  if (hLines.length >= 3 && vLines.length >= 3) {
    const usedH = hLines.filter((hb) => vLines.filter((vb) => vb.x0 <= hb.x1 + 4 && vb.x1 >= hb.x0 - 4 && vb.y0 <= hb.y1 + 4 && vb.y1 >= hb.y0 - 4).length >= 3);
    const usedV = vLines.filter((vb) => usedH.filter((hb) => vb.x0 <= hb.x1 + 4 && vb.x1 >= hb.x0 - 4 && vb.y0 <= hb.y1 + 4 && vb.y1 >= hb.y0 - 4).length >= 3);
    if (usedH.length >= 3 && usedV.length >= 3) {
      let ub = null;
      for (const b of [...usedH, ...usedV]) ub = uBox(ub, b);
      if (ub && !zones.some((z) => z.x0 <= ub.x0 + 6 && z.x1 >= ub.x1 - 6 && z.y0 <= ub.y0 + 6 && z.y1 >= ub.y1 - 6)) {
        zones.push(ub);
      }
    }
  }
  return zones;
}

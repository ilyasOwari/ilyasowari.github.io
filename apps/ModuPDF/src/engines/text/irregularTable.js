// Irregular-table & illustrated-card helpers (Faz 4):
//  1) Reject table candidates containing/adjacent to raster or vector illustrations.
//  2) Score irregularity (colSpan/rowSpan, uneven grid, >25% empty/misaligned, overflow).
//  3) Separate illustrations fused into card/table blocks so each stays selectable.
//  4) Promote irregular tables into image-backed `_imageTable` blocks (locked bg + fitted cell overlays).
//  5) Lock irregular/image-backed table geometry in Düzenle (no shrink, no overflow).
import { apply, unionBox } from '../../core/geometry.js';

const ovArea = (a, b) => {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  return ix * iy;
};

const clampBox = (b, lim) => (!lim ? b : {
  x0: Math.max(lim.x0, b.x0), y0: Math.max(lim.y0, b.y0),
  x1: Math.min(lim.x1, b.x1), y1: Math.min(lim.y1, b.y1),
});

export function inspectPathShape(g, M = null) {
  if (!g || g.kind !== 'path' || !g.b) return { organicCurves: 0, diagSegs: 0, nSub: 0 };
  const it = g.item || {};
  const organicCurves = !(it.roundR > 0) ? (it.nCurves || 0) : 0;
  let diagSegs = 0;
  if (Array.isArray(it.cmds) && it.cmds.length >= 2) {
    const pt = (x, y) => (M ? apply(M, x, y) : [x, y]);
    let cx = 0, cy = 0, sx = 0, sy = 0;
    for (const c of it.cmds) {
      const p = c.pts || [];
      if (c.op === 'M' && p.length >= 2) { [cx, cy] = pt(p[0], p[1]); sx = cx; sy = cy; }
      else if (c.op === 'L' && p.length >= 2) {
        const [ux, uy] = pt(p[0], p[1]);
        if (Math.abs(ux - cx) > 3.5 && Math.abs(uy - cy) > 3.5) diagSegs++;
        cx = ux; cy = uy;
      } else if (c.op === 'Z') {
        if (Math.abs(sx - cx) > 3.5 && Math.abs(sy - cy) > 3.5) diagSegs++;
        cx = sx; cy = sy;
      } else if (c.op === 'C' && p.length >= 6) {
        [cx, cy] = pt(p[4], p[5]);
      }
    }
  }
  return { organicCurves, diagSegs, nSub: Math.max(1, it.nSub || 1) };
}

export function hasTableIllustrationConflict(analysis, gridBox, partSrc = null) {
  if (!analysis || !gridBox) return false;
  const gfx = (analysis.atoms && analysis.atoms.gfx) || [];
  const bgSet = analysis.bgItemSet || null;
  const wmSet = analysis.wmItemSet || null;
  const partLim = partSrc ? { x0: partSrc.x - 2, y0: partSrc.y - 2, x1: partSrc.x + partSrc.w + 2, y1: partSrc.y + partSrc.h + 2 } : null;
  const checkBox = clampBox({ x0: gridBox.x0 - 6, y0: gridBox.y0 - 6, x1: gridBox.x1 + 6, y1: gridBox.y1 + 6 }, partLim);

  // 1) Locked _diagram islands overlapping or sitting immediately beside cells inside the same card
  for (const b of (analysis.seg && analysis.seg.blocks) || []) {
    if (!b || !b._diagram) continue;
    const db = { x0: b.x, y0: b.y, x1: b.x + b.bw, y1: b.y + b.bh };
    if (ovArea(checkBox, db) > 4) return true;
  }

  let organicCurves = 0, diagSegs = 0;
  for (const g of gfx) {
    if (!g || !g.b) continue;
    if (bgSet && g.item && bgSet.has(g.item)) continue;
    if (wmSet && g.item && wmSet.has(g.item)) continue;
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    const gArea = g.area || Math.max(0, gw * gh);

    // 2) Any real raster illustration (>= 18x18, >= 400pt²) inside or touching the grid
    if (g.kind === 'image') {
      if (gw >= 18 && gh >= 18 && gArea >= 400) {
        if (ovArea(gridBox, g.b) > 40 || ovArea(checkBox, g.b) >= gArea * 0.2) return true;
      }
      continue;
    }

    if (g.kind !== 'path' || !(g.fill || g.stroke)) continue;
    if (ovArea(gridBox, g.b) <= 4) continue;
    if ((gw <= 3.8 && gh >= 10) || (gh <= 3.8 && gw >= 14)) continue;
    const it = g.item || {};
    if (it.isRect || it.axisBox || (it.roundR > 0 && (it.nSub || 1) <= 2)) continue;
    const shape = inspectPathShape(g, analysis.M || (analysis.geo && analysis.geo.M) || null);
    organicCurves += shape.organicCurves;
    diagSegs += shape.diagSegs;
    if (organicCurves >= 3 || diagSegs >= 2 || (organicCurves >= 1 && diagSegs >= 1)) return true;
  }
  return false;
}

export function evaluateTableIrregularity({ xs, ys, slots, nonEmptySlots, hasVBorder, hasHBorder }) {
  const nRows = ys.length - 1, nCols = xs.length - 1;
  const hasSpans = slots.some((s) => (s.rowSpan || 1) > 1 || (s.colSpan || 1) > 1);
  const emptyRatio = (slots.length - nonEmptySlots.length) / Math.max(1, slots.length);

  let missingInternal = 0;
  for (let r = 0; r < nRows; r++) {
    for (let c = 1; c < nCols; c++) if (!hasVBorder(c, r, r + 1)) missingInternal++;
  }
  for (let r = 1; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) if (!hasHBorder(r, c, c + 1)) missingInternal++;
  }
  const slotsPerRow = Array.from({ length: nRows }, (_, r) => slots.filter((s) => s.r === r).length);
  const staggeredRows = slotsPerRow.some((cnt) => cnt !== nCols);
  const unevenGrid = slots.length !== nRows * nCols || staggeredRows || missingInternal > 0;

  let textOverflow = false;
  let misalignedCount = 0;
  const colLefts = new Map();
  for (const s of nonEmptySlots) {
    const sw = Math.max(1, s.x1 - s.x0), sh = Math.max(1, s.y1 - s.y0);
    const lx0 = Math.min(...s.lines.map((l) => l.b.x0));
    const lx1 = Math.max(...s.lines.map((l) => l.b.x1));
    const ly0 = Math.min(...s.lines.map((l) => l.b.y0));
    const ly1 = Math.max(...s.lines.map((l) => l.b.y1));
    if ((lx1 - lx0) > sw + 2.5 || (ly1 - ly0) > sh + 2.5 || lx0 < s.x0 - 2.5 || lx1 > s.x1 + 2.5) {
      textOverflow = true;
    }
    if (lx0 < s.x0 - 1.5 || lx1 > s.x1 + 1.5 || ly0 < s.y0 - 1.5 || ly1 > s.y1 + 1.5) {
      misalignedCount++;
    }
    if ((s.colSpan || 1) === 1) {
      if (!colLefts.has(s.c)) colLefts.set(s.c, []);
      colLefts.get(s.c).push({ off: lx0 - s.x0, sw });
    }
  }
  for (const list of colLefts.values()) {
    if (list.length < 3) continue;
    const minOff = Math.min(...list.map((v) => v.off));
    const bad = list.filter((v) => v.off - minOff > Math.max(14, v.sw * 0.4)).length;
    if (bad > 0 && bad < list.length) misalignedCount += Math.min(bad, list.length - bad);
  }
  const misaligned = nonEmptySlots.length > 0 && (misalignedCount / nonEmptySlots.length) > 0.25;
  const filledRows = new Set(nonEmptySlots.map((s) => s.r));
  const filledCols = new Set(nonEmptySlots.map((s) => s.c));
  const completeRegularGrid = !hasSpans && !unevenGrid && !textOverflow && !misaligned
    && filledRows.size === nRows && filledCols.size === nCols && emptyRatio <= 0.65;
  const manyEmpty = slots.length >= 4 && emptyRatio > 0.25 && !completeRegularGrid;
  const irregular = !!(hasSpans || manyEmpty || unevenGrid || textOverflow || misaligned);
  return {
    irregular,
    reasons: { hasSpans, manyEmpty, emptyRatio, unevenGrid, textOverflow, misaligned },
  };
}

// Separate raster/vector illustrations that clusterAtoms fused into a card/table block.
export function separateIllustratedTableBlocks(blocks, textAtoms, allGfx, geo, nid, M = null) {
  if (!Array.isArray(blocks) || !blocks.length || !Array.isArray(allGfx)) return;
  const PAD = 1.2;
  const clampRect = (b) => ({
    x0: Math.max(0, b.x0 - PAD), y0: Math.max(0, b.y0 - PAD),
    x1: Math.min(geo.width, b.x1 + PAD), y1: Math.min(geo.height, b.y1 + PAD),
  });
  const added = [];
  const alreadyOwnedGfx = new Set();
  const existingDiagramBoxes = [];
  for (const eb of blocks) {
    if (!eb || (!eb._diagram && eb.kind !== 'image')) continue;
    existingDiagramBoxes.push({ x0: eb.x, y0: eb.y, x1: eb.x + eb.bw, y1: eb.y + eb.bh });
    for (const ep of eb.parts || []) {
      for (const gi of ep.keep || []) alreadyOwnedGfx.add(gi);
    }
  }
  for (const b of blocks) {
    if (!b || b._diagram || b.watermark || b._outerFrame || b.free) continue;
    const bBox = { x0: b.x, y0: b.y, x1: b.x + b.bw, y1: b.y + b.bh };
    const bArea = Math.max(1, b.bw * b.bh);
    const inBlk = [];
    allGfx.forEach((g, gi) => {
      if (!g || !g.b || alreadyOwnedGfx.has(gi)) return;
      const cx = (g.b.x0 + g.b.x1) * 0.5, cy = (g.b.y0 + g.b.y1) * 0.5;
      if (cx >= bBox.x0 - 2 && cx <= bBox.x1 + 2 && cy >= bBox.y0 - 2 && cy <= bBox.y1 + 2) inBlk.push({ g, gi });
    });
    const blkLines = (textAtoms || []).filter((l) => !l.decor && l.b
      && (l.b.x0 + l.b.x1) * 0.5 >= bBox.x0 - 2 && (l.b.x0 + l.b.x1) * 0.5 <= bBox.x1 + 2
      && (l.b.y0 + l.b.y1) * 0.5 >= bBox.y0 - 2 && (l.b.y0 + l.b.y1) * 0.5 <= bBox.y1 + 2);
    if (blkLines.length < 2) continue;
    // picture grids / comic strips keep their pictures in the block: extracting would duplicate them
    if (inBlk.filter(({ g }) => g.kind === 'image' && g.area >= 400).length >= 3) continue;

    // Require genuine ruled grid structure (>=2 H + >=2 V rules) so non-table cards/posters stay untouched
    let hRules = 0, vRules = 0;
    for (const { g } of inBlk) {
      if (g.kind !== 'path' || !(g.fill || g.stroke)) continue;
      const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
      if (gh <= 3.8 && gw >= 20) hRules++;
      else if (gw <= 3.8 && gh >= 10) vRules++;
    }
    const isCardOrTable = (hRules >= 2 && vRules >= 2);
    if (!isCardOrTable) continue;

    // Collect illustration candidates: raster images or organic/diagonal vector components
    const illuRegions = [];
    for (const { g, gi } of inBlk) {
      if (g.kind !== 'image') continue;
      const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
      if (gw >= 20 && gh >= 20 && gw * gh >= 400 && gw * gh < bArea * 0.85) {
        illuRegions.push({ kind: 'image', ub: { ...g.b }, keep: [gi], diagram: false });
      }
    }
    const vecSeeds = inBlk.filter(({ g }) => {
      if (g.kind !== 'path' || !(g.fill || g.stroke)) return false;
      const it = g.item || {};
      if (it.isRect || it.axisBox || (it.roundR > 0 && (it.nSub || 1) <= 2)) return false;
      const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
      if ((gw <= 3.8 && gh >= 10) || (gh <= 3.8 && gw >= 14)) return false;
      const sh = inspectPathShape(g, M);
      return sh.organicCurves >= 1 || sh.diagSegs >= 1;
    });
    const seenVec = new Set();
    for (const seed of vecSeeds) {
      if (seenVec.has(seed)) continue;
      const comp = [seed];
      seenVec.add(seed);
      let ub = { ...seed.g.b };
      for (let ag = true; ag;) {
        ag = false;
        for (const item of inBlk) {
          if (seenVec.has(item) || item.g.kind !== 'path') continue;
          const it = item.g.item || {};
          const gw = item.g.b.x1 - item.g.b.x0, gh = item.g.b.y1 - item.g.b.y0;
          if ((it.isRect || it.axisBox) && gw * gh > bArea * 0.4) continue;
          if ((gw <= 3.8 && gh >= 45) || (gh <= 3.8 && gw >= 60)) continue;
          const hg = Math.max(ub.x0, item.g.b.x0) - Math.min(ub.x1, item.g.b.x1);
          const vg = Math.max(ub.y0, item.g.b.y0) - Math.min(ub.y1, item.g.b.y1);
          if (hg <= 3 && vg <= 3) { seenVec.add(item); comp.push(item); ub = unionBox(ub, item.g.b); ag = true; }
        }
      }
      let org = 0, diag = 0;
      for (const { g } of comp) {
        const sh = inspectPathShape(g, M);
        org += sh.organicCurves; diag += sh.diagSegs;
      }
      const cw = ub.x1 - ub.x0, ch = ub.y1 - ub.y0;
      if ((org >= 3 || diag >= 2 || (org >= 1 && diag >= 1)) && cw >= 18 && ch >= 18 && cw * ch < bArea * 0.85) {
        illuRegions.push({ kind: 'graphic', ub, keep: comp.map((x) => x.gi), diagram: true });
      }
    }
    if (!illuRegions.length) continue;

    // Only extract illustrations that actually leave separated text lines outside their bounds
    const extracted = [];
    for (const reg of illuRegions) {
      const regArea = Math.max(1, (reg.ub.x1 - reg.ub.x0) * (reg.ub.y1 - reg.ub.y0));
      if (existingDiagramBoxes.some((db) => ovArea(db, reg.ub) / regArea >= 0.7)) continue;
      // Never extract & erase a graphic whose bbox overlaps long text lines or slices across a line starting outside it
      const hitsRealText = blkLines.some((l) => {
        const s = (l.text || '').trim();
        if (!s || !l.b) return false;
        const hOv = Math.min(l.b.x1, reg.ub.x1) - Math.max(l.b.x0, reg.ub.x0);
        const vOv = Math.min(l.b.y1, reg.ub.y1) - Math.max(l.b.y0, reg.ub.y0);
        if (hOv < 6 || vOv < 4) return false;
        const crossesEdge = l.b.x0 < reg.ub.x0 - 4 || l.b.x1 > reg.ub.x1 + 4;
        return s.length > 18 || crossesEdge;
      });
      if (hitsRealText) continue;
      const outsideLines = blkLines.filter((l) => {
        const lcx = (l.b.x0 + l.b.x1) * 0.5, lcy = (l.b.y0 + l.b.y1) * 0.5;
        return lcx < reg.ub.x0 - 1 || lcx > reg.ub.x1 + 1 || lcy < reg.ub.y0 - 1 || lcy > reg.ub.y1 + 1;
      });
      if (outsideLines.length < 2) continue;
      const ib = clampRect(reg.ub);
      const iw = ib.x1 - ib.x0, ih = ib.y1 - ib.y0;
      if (iw < 14 || ih < 14) continue;
      // Include short labels (<18 chars) strictly inside or immediately touching the diagram
      const shortLabels = blkLines.filter((l) => {
        const s = (l.text || '').trim();
        if (!s || s.length > 18) return false;
        const lcx = (l.b.x0 + l.b.x1) * 0.5, lcy = (l.b.y0 + l.b.y1) * 0.5;
        return lcx >= reg.ub.x0 - 4 && lcx <= reg.ub.x1 + 4 && lcy >= reg.ub.y0 - 4 && lcy <= reg.ub.y1 + 12;
      });
      const keepG = reg.diagram
        ? [...new Set(shortLabels.flatMap((l) => (l.glyphs || []).filter((x) => !x.invisible && !x.clipped).map((x) => x.idx)))]
        : [];
      let fullUb = ib;
      for (const l of shortLabels) fullUb = unionBox(fullUb, l.b);
      const fb = clampRect(fullUb);
      const fw = fb.x1 - fb.x0, fh = fb.y1 - fb.y0;
      const newBlk = {
        id: nid('b'),
        kind: reg.diagram ? 'graphic' : 'image',
        ...(reg.diagram ? { _diagram: true } : {}),
        _extractedOverlay: true,
        free: true,
        x: fb.x0, y: fb.y0, s: 1, bw: fw, bh: fh, origin: { x: fb.x0, y: fb.y0 },
        parts: [{
          id: nid('p'),
          src: { x: fb.x0, y: fb.y0, w: fw, h: fh },
          dx: 0, dy: 0, dw: fw, dh: fh,
          kind: reg.diagram ? 'graphic' : 'image',
          editable: false,
          ...(reg.diagram ? { diagram: true, keep: reg.keep, keepG } : { keep: reg.keep, keepG: [] }),
        }],
      };
      added.push(newBlk);
      extracted.push({ rect: { x: fb.x0, y: fb.y0, w: fw, h: fh }, keepG, keep: reg.keep });
    }
    if (!extracted.length) continue;

    const extractedImgIdx = new Set(extracted.flatMap((ex) => ex.keep));
    const remainingParts = [];
    for (const p of b.parts || []) {
      const isPureExtractedImg = p.kind === 'image' && p.src && allGfx.some((g, gi) => extractedImgIdx.has(gi)
        && g && g.b && g.b.x0 >= p.src.x - 3 && g.b.x1 <= p.src.x + p.src.w + 3
        && g.b.y0 >= p.src.y - 3 && g.b.y1 <= p.src.y + p.src.h + 3);
      if (isPureExtractedImg) continue;
      p.erase = p.erase || [];
      p.removedG = p.removedG || [];
      const hasColoredBgUnder = (rect) => inBlk.some(({ g }) => {
        if (!g || !g.fill || !g.b || g.kind !== 'path') return false;
        const rgb = g.rgb || g.item?.fillRgb;
        if (!Array.isArray(rgb) || (rgb[0] >= 245 && rgb[1] >= 245 && rgb[2] >= 245)) return false;
        const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
        return gw > rect.w * 1.15 && gh > rect.h * 1.15
          && g.b.x0 <= rect.x + 2 && g.b.x1 >= rect.x + rect.w - 2
          && g.b.y0 <= rect.y + 2 && g.b.y1 >= rect.y + rect.h - 2;
      });
      for (const ex of extracted) {
        if (p.src && ex.rect.x < p.src.x + p.src.w && ex.rect.x + ex.rect.w > p.src.x
          && ex.rect.y < p.src.y + p.src.h && ex.rect.y + ex.rect.h > p.src.y
          && !hasColoredBgUnder(ex.rect)) {
          p.erase.push({ ...ex.rect, mode: 'natural' });
        }
        for (const gi of ex.keepG) if (!p.removedG.includes(gi)) p.removedG.push(gi);
      }
      remainingParts.push(p);
    }
    if (remainingParts.length && remainingParts.length < (b.parts || []).length) {
      b.parts = remainingParts;
      const ub = remainingParts.reduce((u, p) => unionBox(u, { x0: p.src.x, y0: p.src.y, x1: p.src.x + p.src.w, y1: p.src.y + p.src.h }), null);
      b.x = ub.x0; b.y = ub.y0; b.bw = ub.x1 - ub.x0; b.bh = ub.y1 - ub.y0; b.origin = { x: ub.x0, y: ub.y0 };
      b.kind = remainingParts.length > 1 ? 'group' : remainingParts[0].kind;
      for (const p of remainingParts) { p.dx = p.src.x - ub.x0; p.dy = p.src.y - ub.y0; }
    }
  }
  if (added.length) blocks.push(...added);
}

// Tag & build image-backed `_imageTable` structure for irregular ruled tables.
export function promoteIrregularTables(an, { extractGridTable, findClusters }) {
  if (!an || !an.seg || !Array.isArray(an.seg.blocks)) return;
  const textAtoms = an.seg.textAtoms || [];
  const gfx = (an.atoms && an.atoms.gfx) || [];
  const bgSet = an.bgItemSet || null;
  const wmSet = an.wmItemSet || null;

  for (const b of an.seg.blocks) {
    if (!b || b._diagram || b.watermark || b._outerFrame || b.inserted || b._imageTable) continue;
    if (!Array.isArray(b.parts) || !b.parts.length) continue;

    let nextParts = [];
    let promoted = false;
    for (const p of b.parts) {
      if (!p || !p.src || p.obj || p.decor || p.editable === false) {
        nextParts.push(p);
        continue;
      }
      const lines = textAtoms.filter((l) => !l.decor && l.b
        && (l.b.x0 + l.b.x1) * 0.5 >= p.src.x - 1 && (l.b.x0 + l.b.x1) * 0.5 <= p.src.x + p.src.w + 1
        && (l.b.y0 + l.b.y1) * 0.5 >= p.src.y - 1 && (l.b.y0 + l.b.y1) * 0.5 <= p.src.y + p.src.h + 1);
      if (lines.length < 2) { nextParts.push(p); continue; }

      const grid = extractGridTable(an, p, lines);
      if (!grid || !grid.cells || grid.cells.length < 2 || !grid.irregular) { nextParts.push(p); continue; }

      const clusters = findClusters(an, p);
      if (!clusters.length) { nextParts.push(p); continue; }

      const bgKeep = [];
      gfx.forEach((g, idx) => {
        if (!g || !g.b || g.kind === 'image') return;
        if (bgSet && g.item && bgSet.has(g.item)) return;
        if (wmSet && g.item && wmSet.has(g.item)) return;
        const cx = (g.b.x0 + g.b.x1) * 0.5, cy = (g.b.y0 + g.b.y1) * 0.5;
        if (cx >= p.src.x - 2 && cx <= p.src.x + p.src.w + 2 && cy >= p.src.y - 2 && cy <= p.src.y + p.src.h + 2) {
          bgKeep.push(idx);
        }
      });

      const overlayParts = [];
      const removedG = [];
      for (let ci = 0; ci < clusters.length; ci++) {
        const c = clusters[ci];
        const keepG = [];
        let bx = null;
        for (const l of (c.para && c.para.lines) || []) {
          for (const g of l.glyphs || []) {
            if (g.invisible || g.clipped) continue;
            keepG.push(g.idx);
            removedG.push(g.idx);
            if (!g.space && g.b) bx = unionBox(bx, g.b);
          }
        }
        if (!keepG.length || !bx) continue;
        const srcBx = { x: bx.x0 - 1, y: bx.y0 - 1, w: Math.max(4, bx.x1 - bx.x0 + 2), h: Math.max(4, bx.y1 - bx.y0 + 2) };
        const slotBox = c.cell && c.cell.slotBox ? c.cell.slotBox : null;
        let sc = 1;
        let dx = srcBx.x - b.x;
        let dy = srcBx.y - b.y;
        if (slotBox) {
          const sw = Math.max(8, slotBox.x1 - slotBox.x0 - 2);
          const sh = Math.max(8, slotBox.y1 - slotBox.y0 - 2);
          if (srcBx.w > sw + 1 || srcBx.h > sh + 1) {
            sc = Math.max(0.45, Math.min(sw / srcBx.w, sh / srcBx.h, 1));
            const fw = srcBx.w * sc, fh = srcBx.h * sc;
            dx = Math.max(slotBox.x0 + 1, Math.min(slotBox.x1 - 1 - fw, srcBx.x)) - b.x;
            dy = Math.max(slotBox.y0 + 1, Math.min(slotBox.y1 - 1 - fh, srcBx.y)) - b.y;
          }
        }
        overlayParts.push({
          id: `${p.id}_c${ci}`,
          kind: 'obj',
          obj: 'text',
          imageTableCell: true,
          editable: true,
          src: srcBx,
          full: { ...srcBx },
          dx, dy, dw: srcBx.w, dh: srcBx.h, sc,
          keep: [], keepG,
          ...(c.badge ? { badge: true } : {}),
          ...(c.cell ? { cell: { ...c.cell, irregular: true } } : {}),
          ...(c.cellRight ? { cellRight: c.cellRight } : {}),
        });
      }
      if (!overlayParts.length) { nextParts.push(p); continue; }

      promoted = true;
      b._imageTable = true;
      b._removedG = [...new Set(removedG)];
      b._irregularReasons = grid.irregularReasons;
      b._tableXs = grid.xs;
      b._tableYs = grid.ys;
      nextParts.push(
        {
          id: `${p.id}_bg`,
          kind: 'graphic',
          obj: 'deco',
          imageTableBg: true,
          editable: false,
          src: { ...p.src },
          full: { ...p.src },
          dx: p.dx, dy: p.dy, dw: p.dw, dh: p.dh, sc: 1,
          keep: bgKeep,
          keepG: [],
          removedG: [...new Set(removedG)],
        },
        ...overlayParts,
      );
    }
    // After "break megablocks", a ruled table is often a group of thin graphic
    // parts plus leftover text parts — no single part covers the whole grid.
    if (!promoted) {
      const ruleParts = (b.parts || []).filter((q) => q && q.src && (q.kind === 'graphic' || q.editable === false));
      if (ruleParts.length >= 3) {
        const uni = { id: (b.parts[0] && b.parts[0].id) || 't', src: { x: b.x, y: b.y, w: b.bw, h: b.bh }, dx: 0, dy: 0, dw: b.bw, dh: b.bh };
        const lines = textAtoms.filter((l) => !l.decor && l.b
          && (l.b.x0 + l.b.x1) * 0.5 >= uni.src.x - 1 && (l.b.x0 + l.b.x1) * 0.5 <= uni.src.x + uni.src.w + 1
          && (l.b.y0 + l.b.y1) * 0.5 >= uni.src.y - 1 && (l.b.y0 + l.b.y1) * 0.5 <= uni.src.y + uni.src.h + 1);
        const grid = lines.length >= 2 ? extractGridTable(an, uni, lines) : null;
        if (grid && grid.cells && grid.cells.length >= 2 && grid.irregular) {
          const clusters = findClusters(an, uni);
          if (clusters.length) {
            const bgKeep = [];
            gfx.forEach((g, idx) => {
              if (!g || !g.b || g.kind === 'image') return;
              if (bgSet && g.item && bgSet.has(g.item)) return;
              if (wmSet && g.item && wmSet.has(g.item)) return;
              const cx = (g.b.x0 + g.b.x1) * 0.5, cy = (g.b.y0 + g.b.y1) * 0.5;
              if (cx >= uni.src.x - 2 && cx <= uni.src.x + uni.src.w + 2 && cy >= uni.src.y - 2 && cy <= uni.src.y + uni.src.h + 2) bgKeep.push(idx);
            });
            const overlayParts = [];
            const removedG = [];
            for (let ci = 0; ci < clusters.length; ci++) {
              const c = clusters[ci];
              const keepG = [];
              let bx = null;
              for (const l of (c.para && c.para.lines) || []) {
                for (const g of l.glyphs || []) {
                  if (g.invisible || g.clipped) continue;
                  keepG.push(g.idx);
                  removedG.push(g.idx);
                  if (!g.space && g.b) bx = unionBox(bx, g.b);
                }
              }
              if (!keepG.length || !bx) continue;
              const srcBx = { x: bx.x0 - 1, y: bx.y0 - 1, w: Math.max(4, bx.x1 - bx.x0 + 2), h: Math.max(4, bx.y1 - bx.y0 + 2) };
              const slotBox = c.cell && c.cell.slotBox ? c.cell.slotBox : null;
              let sc = 1;
              let dx = srcBx.x - b.x;
              let dy = srcBx.y - b.y;
              if (slotBox) {
                const sw = Math.max(8, slotBox.x1 - slotBox.x0 - 2);
                const sh = Math.max(8, slotBox.y1 - slotBox.y0 - 2);
                if (srcBx.w > sw + 1 || srcBx.h > sh + 1) {
                  sc = Math.max(0.45, Math.min(sw / srcBx.w, sh / srcBx.h, 1));
                  const fw = srcBx.w * sc, fh = srcBx.h * sc;
                  dx = Math.max(slotBox.x0 + 1, Math.min(slotBox.x1 - 1 - fw, srcBx.x)) - b.x;
                  dy = Math.max(slotBox.y0 + 1, Math.min(slotBox.y1 - 1 - fh, srcBx.y)) - b.y;
                }
              }
              overlayParts.push({
                id: `${uni.id}_c${ci}`, kind: 'obj', obj: 'text', imageTableCell: true, editable: true,
                src: srcBx, full: { ...srcBx }, dx, dy, dw: srcBx.w, dh: srcBx.h, sc,
                keep: [], keepG,
                ...(c.badge ? { badge: true } : {}),
                ...(c.cell ? { cell: { ...c.cell, irregular: true } } : {}),
                ...(c.cellRight ? { cellRight: c.cellRight } : {}),
              });
            }
            if (overlayParts.length) {
              promoted = true;
              b._imageTable = true;
              b._removedG = [...new Set(removedG)];
              b._irregularReasons = grid.irregularReasons;
              b._tableXs = grid.xs;
              b._tableYs = grid.ys;
              nextParts = [
                {
                  id: `${uni.id}_bg`, kind: 'graphic', obj: 'deco', imageTableBg: true, editable: false,
                  src: { ...uni.src }, full: { ...uni.src }, dx: 0, dy: 0, dw: uni.src.w, dh: uni.src.h, sc: 1,
                  keep: bgKeep, keepG: [], removedG: [...new Set(removedG)],
                },
                ...overlayParts,
              ];
            }
          }
        }
      }
    }
    if (promoted) {
      b.parts = nextParts;
      if (b.parts.length > 1) b.kind = 'group';
    }
  }

  // Megablock-split cells remain as sibling text blocks after promotion.
  // Absorb them so export / editor do not paint the same glyphs twice.
  const absorbed = new Set();
  for (const b of an.seg.blocks) {
    if (b && b._imageTable && b._removedG) for (const gi of b._removedG) absorbed.add(gi);
  }
  if (absorbed.size) {
    const inBox = (r, x, y) => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    const glyphIds = (b) => {
      const ids = [];
      for (const p of b.parts || []) {
        if (p.keepG && p.keepG.length) { ids.push(...p.keepG); continue; }
        if (!p.src) continue;
        for (const g of (an.interp && an.interp.glyphs) || []) {
          if (!g || g.idx == null || g.space) continue;
          const x = g.ucx, y = g.ucy;
          if (x != null && y != null && inBox(p.src, x, y)) ids.push(g.idx);
        }
      }
      return ids;
    };
    an.seg.blocks = an.seg.blocks.filter((b) => {
      if (!b || b._imageTable || b._diagram || b.watermark || b._outerFrame || b.inserted) return true;
      const ids = glyphIds(b);
      if (!ids.length) return true;
      let n = 0;
      for (const gi of ids) if (absorbed.has(gi)) n++;
      return n < ids.length * 0.6;
    });
  }
}

// Keep irregular / image-backed tables locked at their original dimensions in Düzenle
// while shrinking/fitting edited cell text strictly inside each cell's slotBox.
export function syncIrregularImageTable(T) {
  const { colSecs, mainGrid, objs, place, scaleOf, applyLiveEditorTheme } = T;
  const gridSc = mainGrid ? scaleOf(mainGrid) : (T.tableSc || 1);
  if (mainGrid && !mainGrid.deleted && mainGrid._base) {
    mainGrid.imageTableBg = true;
    mainGrid.x = mainGrid._base.x;
    mainGrid.y = mainGrid._base.y;
    mainGrid.dw = mainGrid._base.dw;
    mainGrid.dh = mainGrid._base.dh;
    mainGrid.w = mainGrid._base.w;
    mainGrid.h = mainGrid._base.h;
    place(mainGrid);
  }
  const refGrid = mainGrid && mainGrid._base ? mainGrid._base : null;
  for (const s of colSecs) {
    if (!s || !s.o || s.o.deleted || !s.o._base) continue;
    const o = s.o;
    const baseSc = o._tblBaseSc ?? (o._base.w / Math.max(1, o._base.dw));
    const slotBox = (o.cell && o.cell.slotBox) || (s.model && s.model.cell && s.model.cell.slotBox) || null;
    if (slotBox) {
      const availPtW = Math.max(12, (slotBox.x1 - slotBox.x0) - 3);
      const availPtH = Math.max(10, (slotBox.y1 - slotBox.y0) - 2);
      if (s.model && s.model.area) {
        s.model.area.right = Math.max(s.model.area.left + 10, slotBox.x1 - 2);
      }
      s.maxGrowX = Math.max(0, (slotBox.x1 - 2) - (o._base.src.x + o._base.src.w));
      s.maxGrowY = Math.max(0, (slotBox.y1 - 2) - (o._base.src.y + o._base.src.h));

      const natW = o.dw * baseSc, natH = o.dh * baseSc;
      const maxUiW = availPtW * gridSc, maxUiH = availPtH * gridSc;
      const wasChanged = !!(o.edit || o.addedText);
      const fit = (wasChanged || natW > maxUiW + 1 || natH > maxUiH + 1)
        ? Math.max(0.35, Math.min(1, maxUiW / Math.max(1, natW), maxUiH / Math.max(1, natH)))
        : 1;
      o.w = natW * fit;
      o.h = natH * fit;
      if (refGrid) {
        const sL = refGrid.x + (slotBox.x0 - refGrid.src.x) * gridSc;
        const sR = refGrid.x + (slotBox.x1 - refGrid.src.x) * gridSc;
        const sT = refGrid.y + (slotBox.y0 - refGrid.src.y) * gridSc;
        const sB = refGrid.y + (slotBox.y1 - refGrid.src.y) * gridSc;
        o.x = Math.max(sL + 1, Math.min(sR - 1 - o.w, o._base.x));
        o.y = Math.max(sT + 1, Math.min(sB - 1 - o.h, o._base.y));
      } else {
        o.x = o._base.x;
        o.y = o._base.y;
      }
      const setAutoFit = (cell) => { if (!cell) return; if (fit < 0.999) cell.autoFit = true; else delete cell.autoFit; };
      setAutoFit(o.cell); setAutoFit(s.model && s.model.cell); setAutoFit(o._origPart && o._origPart.cell);
    } else {
      o.x = o._base.x;
      o.y = o._base.y;
      if (!o.edit && !o.addedText) { o.w = o._base.w; o.h = o._base.h; }
    }
    s.x = o.x; s.y = o.y;
    place(o);
    if (s.ed && s.ed.applyWall) s.ed.applyWall();
  }
  if (applyLiveEditorTheme) applyLiveEditorTheme();
  void objs;
}

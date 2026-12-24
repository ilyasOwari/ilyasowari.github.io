// fix199: inside a ruled grid that the universal table rule rejects, every text
// cluster (paragraph) becomes its own independent text block; the grid lines and
// cell backgrounds stay as background graphics. Rotated / vertical text is always
// its own block. Normal (non-grid) text is untouched.
import { findClusters } from './textModel.js';
import { extractGridTable } from './textModelTables.js';
import { nid } from '../segmentation/blockMerges.js';

const clusterGlyphs = (c) => ((c.para && c.para.lines) || []).flatMap((l) => (l.glyphs || []).filter((g) => !g.invisible && !g.clipped));
const clusterIsRot = (c) => !!((c.para && c.para.lines) || []).length && c.para.lines.every((l) => l.isRot);
const boxOf = (gs) => {
  const ink = gs.filter((g) => !g.space && g.b);
  if (!ink.length) return null;
  return { x0: Math.min(...ink.map((g) => g.b.x0)), y0: Math.min(...ink.map((g) => g.b.y0)), x1: Math.max(...ink.map((g) => g.b.x1)), y1: Math.max(...ink.map((g) => g.b.y1)) };
};
const lineAngle = (l) => Math.round(Math.atan2(l.dy || 0, l.dx ?? 1) * 1800 / Math.PI) / 10;

function linesIn(an, r) {
  return (an.seg.textAtoms || []).filter((l) => !l.decor && l.b
    && (l.b.x0 + l.b.x1) * 0.5 >= r.x - 1 && (l.b.x0 + l.b.x1) * 0.5 <= r.x + r.w + 1
    && (l.b.y0 + l.b.y1) * 0.5 >= r.y - 1 && (l.b.y0 + l.b.y1) * 0.5 <= r.y + r.h + 1);
}

// ruled grids rejected by extractGridTable (rejected: true) that touch this block
// ruled grids of the whole page that the universal rule rejects
function rejectedPageGrids(an) {
  const geo = an.geo || {};
  const r = { x: 0, y: 0, w: geo.width || 1e4, h: geo.height || 1e4 };
  const lines = (an.seg.textAtoms || []).filter((l) => !l.decor && l.b);
  if (lines.length < 2) return [];
  const grid = extractGridTable(an, { id: 'g', src: r }, lines);
  if (grid && grid.rejected && grid.xs && grid.ys) {
    return [{ x0: grid.xs[0], y0: grid.ys[0], x1: grid.xs[grid.xs.length - 1], y1: grid.ys[grid.ys.length - 1] }];
  }
  return [];
}

// page grids overlapping this block (a page can hold several tables: also probe the block)
function rejectedGridsFor(an, pageGrids, b) {
  const bb = { x0: b.x, y0: b.y, x1: b.x + b.bw, y1: b.y + b.bh };
  const out = pageGrids.filter((g) => Math.min(g.x1, bb.x1) - Math.max(g.x0, bb.x0) > 4 && Math.min(g.y1, bb.y1) - Math.max(g.y0, bb.y0) > 4);
  const cands = [{ x: b.x, y: b.y, w: b.bw, h: b.bh }, ...(b.parts || []).filter((p) => p && p.src && p.editable && !p.decor).map((p) => p.src)];
  for (const r of cands) {
    const lines = linesIn(an, r);
    if (lines.length < 2) continue;
    const grid = extractGridTable(an, { id: 'g', src: r }, lines);
    if (grid && grid.rejected && grid.xs && grid.ys) {
      const box = { x0: grid.xs[0], y0: grid.ys[0], x1: grid.xs[grid.xs.length - 1], y1: grid.ys[grid.ys.length - 1] };
      if (!out.some((o) => Math.abs(o.x0 - box.x0) < 2 && Math.abs(o.y0 - box.y0) < 2)) out.push(box);
    }
  }
  return out;
}

const centreIn = (box, r, pad = 2) => {
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  return cx >= box.x0 - pad && cx <= box.x1 + pad && cy >= box.y0 - pad && cy <= box.y1 + pad;
};

function textBlockFor(cluster, rot) {
  const gs = clusterGlyphs(cluster);
  const bx = boxOf(gs);
  if (!bx) return null;
  const src = { x: bx.x0 - 1, y: bx.y0 - 1, w: Math.max(3, bx.x1 - bx.x0 + 2), h: Math.max(3, bx.y1 - bx.y0 + 2) };
  const part = { id: nid('p'), src, dx: 0, dy: 0, dw: src.w, dh: src.h, kind: 'text', editable: true, decor: false, keepG: gs.map((g) => g.idx) };
  const blk = { id: nid('b'), kind: 'text', x: src.x, y: src.y, s: 1, bw: src.w, bh: src.h, origin: { x: src.x, y: src.y }, parts: [part] };
  if (rot) blk.textRot = rot;
  return blk;
}

export function freeRejectedGridText(an) {
  if (!an || !an.seg || !Array.isArray(an.seg.blocks)) return;
  const blocks = an.seg.blocks;
  const added = [];
  const drop = new Set();
  const freedGroups = new Set();
  const pageGrids = rejectedPageGrids(an);
  for (const b of blocks) {
    if (!b || b._diagram || b.watermark || b._outerFrame || b.inserted || b._imageTable || !Array.isArray(b.parts)) continue;
    const textParts = b.parts.filter((p) => p && p.src && p.editable && !p.decor && !p.obj && (p.kind === 'text' || p.kind === 'box'));
    if (!textParts.length) continue;
    const grids = rejectedGridsFor(an, pageGrids, b);
    const freed = [];
    const keepParts = [];
    let touched = false;
    for (const p of b.parts) {
      if (!textParts.includes(p)) { keepParts.push(p); continue; }
      const clusters = findClusters(an, p).map((c) => ({ c, gs: clusterGlyphs(c) })).filter((x) => x.gs.length);
      // inside a rejected grid, or side by side with another cluster of the same part
      // (columns), or rotated / vertical text
      const boxes = clusters.map((x) => boxOf(x.gs));
      const sideBySide = (i) => boxes.some((o, j) => j !== i && o && boxes[i]
        && Math.min(o.y1, boxes[i].y1) - Math.max(o.y0, boxes[i].y0) > 0.3 * Math.min(o.y1 - o.y0, boxes[i].y1 - boxes[i].y0)
        && (o.x1 <= boxes[i].x0 + 1 || boxes[i].x1 <= o.x0 + 1));
      // a grid holding rotated text is freed even when grid detection gave up on it
      const partHasRot = clusters.some((x) => clusterIsRot(x.c));
      const inGrid = clusters.filter((x, i) => {
        const bx = boxes[i];
        if (!bx || !(partHasRot || grids.some((g) => centreIn(g, bx)))) return false;
        if (clusterIsRot(x.c)) return true;
        return clusters.length >= 2;
      });
      const take = clusters.length >= 2 ? inGrid : inGrid.filter((x) => clusterIsRot(x.c));
      if (!take.length || (clusters.length < 2 && !take.length)) { keepParts.push(p); continue; }
      touched = true;
      const takenIds = new Set();
      for (const x of take) {
        const rotLine = clusterIsRot(x.c) ? x.c.para.lines[0] : null;
        // rotated lines that sit in different rows (a gap larger than one line) become separate blocks
        const pieces = [];
        if (rotLine) {
          let cur = [];
          let prev = null;
          for (const l of x.c.para.lines) {
            const lb = boxOf((l.glyphs || []).filter((g) => !g.invisible && !g.clipped));
            const vert = Math.abs(l.dx || 0) < 0.5;
            if (prev && lb) {
              const gap = vert ? Math.max(lb.y0 - prev.y1, prev.y0 - lb.y1) : Math.max(lb.x0 - prev.x1, prev.x0 - lb.x1);
              const size = vert ? Math.min(prev.x1 - prev.x0, lb.x1 - lb.x0) : Math.min(prev.y1 - prev.y0, lb.y1 - lb.y0);
              if (gap > size * 1.5) { pieces.push(cur); cur = []; }
            }
            cur.push(l);
            if (lb) prev = lb;
          }
          if (cur.length) pieces.push(cur);
        }
        if (pieces.length > 1) {
          for (const ls of pieces) { const nb = textBlockFor({ para: { lines: ls } }, lineAngle(ls[0])); if (nb) freed.push(nb); }
        } else {
          const nb = textBlockFor(x.c, rotLine ? lineAngle(rotLine) : 0);
          if (nb) freed.push(nb);
        }
        for (const g of x.gs) takenIds.add(g.idx);
      }
      const rest = clusters.filter((x) => !take.includes(x));
      if (rest.length) {
        // clusters outside the rejected grid stay in their part
        const restIds = rest.flatMap((x) => x.gs.map((g) => g.idx));
        keepParts.push({ ...p, keepG: restIds });
      } else if (p.kind === 'box') {
        // the cell / header background stays as a background graphic
        const bg = { ...p, kind: 'graphic', editable: false, decor: true, keepG: [], removedG: [...new Set([...(p.removedG || []), ...takenIds])] };
        keepParts.push(bg);
      }
    }
    if (!touched) continue;
    freedGroups.add(b);
    const remainingText = keepParts.some((p) => p && p.editable && !p.decor);
    const graphics = keepParts.filter((p) => p && !(p.editable && !p.decor));
    if (!remainingText && graphics.length) {
      b.parts = graphics;
      const ub = graphics.reduce((u, p) => ({ x0: Math.min(u.x0, p.src.x), y0: Math.min(u.y0, p.src.y), x1: Math.max(u.x1, p.src.x + p.src.w), y1: Math.max(u.y1, p.src.y + p.src.h) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
      b.x = ub.x0; b.y = ub.y0; b.bw = ub.x1 - ub.x0; b.bh = ub.y1 - ub.y0; b.origin = { x: ub.x0, y: ub.y0 };
      for (const p of graphics) { p.dx = p.src.x - b.x; p.dy = p.src.y - b.y; }
      b.kind = graphics.length > 1 ? 'group' : (graphics[0].kind || 'graphic');
      b.behind = true;
    } else if (!remainingText && !graphics.length) {
      drop.add(b);
    } else if (keepParts.length !== b.parts.length || freed.length) {
      b.parts = keepParts;
    }
    added.push(...freed);
  }
  // a group that mixes freed grid text with graphics: its remaining text parts
  // become independent blocks too (no "Çöz" needed), graphics stay behind
  for (const b of blocks) {
    if (drop.has(b) || !b || !Array.isArray(b.parts) || b.parts.length < 2 || b._diagram || b.watermark || b._outerFrame || b.inserted || b._imageTable) continue;
    if (!freedGroups.has(b)) continue;
    const txt = b.parts.filter((p) => p && p.src && p.editable && !p.decor);
    const gfx = b.parts.filter((p) => !(p && p.src && p.editable && !p.decor));
    if (!txt.length || !gfx.length) continue;
    for (const p of txt) {
      const x = p.src.x, y = p.src.y;
      added.push({ id: nid('b'), kind: p.kind === 'box' ? 'box' : 'text', x, y, s: 1, bw: p.src.w, bh: p.src.h, origin: { x, y }, parts: [{ ...p, dx: 0, dy: 0 }] });
    }
    b.parts = gfx;
    const ub = gfx.reduce((u, p) => ({ x0: Math.min(u.x0, p.src.x), y0: Math.min(u.y0, p.src.y), x1: Math.max(u.x1, p.src.x + p.src.w), y1: Math.max(u.y1, p.src.y + p.src.h) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    b.x = ub.x0; b.y = ub.y0; b.bw = ub.x1 - ub.x0; b.bh = ub.y1 - ub.y0; b.origin = { x: ub.x0, y: ub.y0 };
    for (const p of gfx) { p.dx = p.src.x - b.x; p.dy = p.src.y - b.y; }
    b.kind = gfx.length > 1 ? 'group' : (gfx[0].kind || 'graphic');
    b.behind = true;
  }
  if (drop.size) an.seg.blocks = blocks.filter((b) => !drop.has(b));
  if (added.length) an.seg.blocks.push(...added);
}

// Background document vectorization & Word preparation engine:
// Converts raw PDF tables into vector tableSpec grids, captures badge/container
// fills & borders as vector metadata, and applies metric-compatible Word fonts
// asynchronously with live percentage progress reporting.
import { decomposeBlocks, objToPart } from '../../core/areaObjects.js';
import { srcIndexOf } from '../../model/blockState.js';
import * as ops from '../../model/blockOps.js';
import { snapshotAll, restoreAll, sameSnap } from '../../core/pageOps.js';
import { dehydrateBlocks } from '../../core/imageStore.js';
import { openAllModels } from './editSession.js';
import { getManifest } from './fontMatch.js';
import { collectPageWordFontUpdates, applyPageUpdates } from './wordFonts.js';

const yieldUi = () => new Promise((r) => setTimeout(r, 0));
const clampByte = (v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
const rgbHex = (rgb) => rgb.slice(0, 3).map((v) => clampByte(v).toString(16).padStart(2, '0').toUpperCase()).join('');

function isNonWhiteRgb(rgb) {
  return Array.isArray(rgb) && rgb.length >= 3 && (rgb[0] < 246 || rgb[1] < 246 || rgb[2] < 246);
}

function dedupSorted(vals, tol = 2.0) {
  const sorted = vals.slice().sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) {
    if (!out.length || v - out[out.length - 1] > tol) out.push(v);
    else out[out.length - 1] = (out[out.length - 1] + v) * 0.5;
  }
  return out;
}

/**
 * Detect vector fill & border behind a badge, header banner, or container text model.
 */
export function detectModelVecBox(an, part, model) {
  if (part && part.vecBox) return part.vecBox;
  const gfx = (an && an.atoms && an.atoms.gfx) || [];
  if (!gfx.length) return null;

  let tx0, ty0, tx1, ty1;
  const lineBoxes = (model && model.lines ? model.lines : []).map((l) => l && l.b).filter(Boolean);
  if (model && model.container) {
    ({ x0: tx0, y0: ty0, x1: tx1, y1: ty1 } = model.container);
  } else if (lineBoxes.length) {
    tx0 = Math.min(...lineBoxes.map((b) => b.x0));
    ty0 = Math.min(...lineBoxes.map((b) => b.y0));
    tx1 = Math.max(...lineBoxes.map((b) => b.x1));
    ty1 = Math.max(...lineBoxes.map((b) => b.y1));
  } else if (part && part.src) {
    tx0 = part.src.x; ty0 = part.src.y; tx1 = tx0 + part.src.w; ty1 = ty0 + part.src.h;
  } else {
    return null;
  }

  const tw = Math.max(4, tx1 - tx0), th = Math.max(4, ty1 - ty0);
  const cx = (tx0 + tx1) * 0.5, cy = (ty0 + ty1) * 0.5;
  const isBadge = !!(model?.badge || part?.badge);
  const keepSet = part && part.keep && part.keep.length ? new Set(part.keep) : null;

  let shdHex = null;
  let border = null;

  const candidates = [];
  for (let i = 0; i < gfx.length; i++) {
    const g = gfx[i];
    if (!g || g.kind !== 'path' || !(g.fill || g.stroke) || !g.b) continue;
    if (keepSet && part.obj && !keepSet.has(i)) {
      if (cx < g.b.x0 || cx > g.b.x1 || cy < g.b.y0 || cy > g.b.y1) continue;
    }
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    if (gw < tw * 0.7 || gh < th * 0.65) continue;
    if (gw > Math.max(520, tw * 4.5) && !isBadge && !model?.container) continue;
    if (gh > Math.max(140, th * 4.2)) continue;
    if (cx < g.b.x0 - 2 || cx > g.b.x1 + 2 || cy < g.b.y0 - 2 || cy > g.b.y1 + 2) continue;
    candidates.push(g);
  }
  candidates.sort((a, b) => ((a.b.x1 - a.b.x0) * (a.b.y1 - a.b.y0)) - ((b.b.x1 - b.b.x0) * (b.b.y1 - b.b.y0)));

  for (const g of candidates) {
    if (!shdHex && g.fill && isNonWhiteRgb(g.rgb)) shdHex = rgbHex(g.rgb);
    if (!border && g.stroke) {
      const sc = g.item && g.item.strokeRgb;
      const colHex = isNonWhiteRgb(sc) ? rgbHex(sc) : '1E293B';
      border = { colorHex: colHex, widthPt: Math.max(0.5, Math.min(2.5, (g.item && g.item.lw) || 0.75)) };
    }
    if (shdHex && border) break;
  }
  return (shdHex || border) ? { ...(shdHex ? { shdHex } : {}), ...(border ? { border } : {}) } : null;
}

function isRuleGfx(g) {
  if (!g || g.kind !== 'path' || !(g.fill || g.stroke) || !g.b) return false;
  const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
  return (gw <= 3.8 && gh >= 10) || (gh <= 3.8 && gw >= 14) || (gw >= 16 && gh >= 10);
}

function buildVectorTableSpec(an, cellObjs, gridObjs) {
  const gfx = (an && an.atoms && an.atoms.gfx) || [];
  const keepIdx = new Set();
  for (const go of gridObjs) for (const gi of go.keep || []) keepIdx.add(gi);

  const sx0 = Math.min(...cellObjs.map((o) => o.src.x)) - 8;
  const sy0 = Math.min(...cellObjs.map((o) => o.src.y)) - 6;
  const sx1 = Math.max(...cellObjs.map((o) => o.src.x + o.src.w)) + 8;
  const sy1 = Math.max(...cellObjs.map((o) => o.src.y + o.src.h)) + 6;

  const rawXs = [], rawYs = [], headerFills = [], bodyFills = [];
  let borderColor = [203, 213, 225];
  let borderWidth = 0.75;
  let innerH = false, innerV = false, outer = false;

  const inspectGfx = (g) => {
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    if (gh <= 3.8 && gw >= 14) {
      const my = (g.b.y0 + g.b.y1) * 0.5;
      rawYs.push(my);
      if (my > sy0 + 8 && my < sy1 - 8) innerH = true; else outer = true;
      const lc = g.fill ? g.rgb : g.item && g.item.strokeRgb;
      if (isNonWhiteRgb(lc)) borderColor = lc.slice(0, 3);
      if (g.item && g.item.lw) borderWidth = Math.max(0.5, Math.min(2, g.item.lw));
    } else if (gw <= 3.8 && gh >= 10) {
      const mx = (g.b.x0 + g.b.x1) * 0.5;
      rawXs.push(mx);
      if (mx > sx0 + 8 && mx < sx1 - 8) innerV = true; else outer = true;
    } else if (gw >= 14 && gh >= 10) {
      rawXs.push(g.b.x0, g.b.x1);
      rawYs.push(g.b.y0, g.b.y1);
      if (g.stroke) outer = true;
      if (g.fill && isNonWhiteRgb(g.rgb) && gh < (sy1 - sy0) * 0.55) {
        const cy = (g.b.y0 + g.b.y1) * 0.5;
        if (cy < sy0 + (sy1 - sy0) * 0.35) headerFills.push(g.rgb);
        else bodyFills.push(g.rgb);
      }
    }
  };

  if (keepIdx.size) {
    for (const gi of keepIdx) {
      const g = gfx[gi];
      if (g && isRuleGfx(g)) inspectGfx(g);
    }
  } else {
    for (const g of gfx) {
      if (!isRuleGfx(g)) continue;
      if (g.b.x1 < sx0 || g.b.x0 > sx1 || g.b.y1 < sy0 || g.b.y0 > sy1) continue;
      inspectGfx(g);
    }
  }

  let xs = dedupSorted(rawXs, 2.0);
  let ys = dedupSorted(rawYs, 2.0);
  const maxC = Math.max(...cellObjs.map((o) => o.cell.col || 0));
  const maxR = Math.max(...cellObjs.map((o) => o.cell.gridRow ?? o.cell.row ?? 0));
  if (xs.length < maxC + 2) {
    xs = [sx0 + 6];
    for (let c = 0; c <= maxC; c++) {
      const match = cellObjs.find((o) => o.cell.col === c);
      xs.push(xs[xs.length - 1] + ((match && match.cell.colW) || ((sx1 - sx0) / (maxC + 1))));
    }
  }
  if (ys.length < maxR + 2) {
    ys = Array.from({ length: maxR + 2 }, (_, r) => sy0 + 4 + (r * (sy1 - sy0 - 8)) / (maxR + 1));
  }
  if (xs.length < 2 || ys.length < 2) return null;
  return {
    xs, ys,
    borderColor,
    borderWidth: innerH || innerV || outer ? borderWidth : 0.75,
    outerBorder: true,
    innerH: innerH || ys.length > 2,
    innerV: innerV || xs.length > 2,
    origPalette: {
      headerBg: headerFills[0] || null,
      bodyBg: bodyFills[0] || null,
      borderColor,
      borderWidth,
      innerH: innerH || ys.length > 2,
      innerV: innerV || xs.length > 2,
      outerBorder: true,
    },
    style: { pattern: 'orig', color: 'slate' },
  };
}

function vectorizeRawBlock(session, pg, b) {
  if (!b || b.inserted || !Array.isArray(b.parts) || !b.parts.length) return false;
  const hasRaw = b.parts.some((p) => p.src && !p.obj && !p.decor);
  const si = srcIndexOf(pg, b);
  const an = (si !== null && si !== undefined) ? session.analysis(si) : null;
  if (!an) return false;

  if (!hasRaw) {
    let tagged = false;
    for (const p of b.parts) {
      if (p.vecBox || !p.src || p.decor || p.obj === 'photo' || p.obj === 'deco' || p.obj === 'bg') continue;
      const ms = openAllModels(an, p);
      if (ms.length === 1) {
        const vb = detectModelVecBox(an, p, ms[0]);
        if (vb) { p.vecBox = vb; tagged = true; }
      }
    }
    return tagged;
  }

  let ctx;
  try { ctx = decomposeBlocks(session, pg, [b.id]); } catch { return false; }
  if (!ctx || ctx.error || !ctx.objects || !ctx.objects.length) return false;

  const objs = ctx.objects;
  const cellObjs = objs.filter((o) => o.type === 'text' && o.cell && o.cell.gridRow != null);
  if (cellObjs.length >= 2) {
    const gridObjs = objs.filter((o) => (o.type === 'deco' || o.type === 'bg' || (o.type === 'box' && o.w > 70)) && !o.edit?.tableSpec);
    const ts = buildVectorTableSpec(an, cellObjs, gridObjs);
    if (ts) {
      if (gridObjs.length) {
        gridObjs[0].edit = { ...(gridObjs[0].edit || {}), tableSpec: ts };
      } else {
        const w = ts.xs[ts.xs.length - 1] - ts.xs[0];
        const h = ts.ys[ts.ys.length - 1] - ts.ys[0];
        objs.unshift({
          id: 'o_vgrid_' + ops.newId('t'),
          type: 'deco',
          src: { x: ts.xs[0], y: ts.ys[0], w, h },
          full: { x: ts.xs[0], y: ts.ys[0], w, h },
          keep: [], keepG: [],
          edit: { tableSpec: ts },
          k: b.s || 1, dw: w, dh: h,
          x: b.x + (ts.xs[0] - (objs[0]?.src?.x ?? ts.xs[0])),
          y: b.y + (ts.ys[0] - (objs[0]?.src?.y ?? ts.ys[0])),
          w: w * (b.s || 1), h: h * (b.s || 1),
        });
      }
    }
  }

  b.parts = objs.map((o) => {
    const pt = objToPart(o, b.x, b.y);
    if (o.type === 'text' && pt.src) {
      const ms = openAllModels(an, pt);
      if (ms.length === 1) {
        const vb = detectModelVecBox(an, pt, ms[0]);
        if (vb) pt.vecBox = vb;
      }
    }
    return pt;
  });
  ops.recalcBlock(b);
  return true;
}

/**
 * Prepare all pages of the document for Word (.docx) export in small async slices
 * with live % progress reporting and one unified undo step.
 */
export async function prepareDocumentForWord(session, controller, opts = {}) {
  if (!session || !Array.isArray(session.pages) || !session.pages.length) {
    return { changed: 0, usedFiles: new Set(), cancelled: false };
  }
  const { onProgress = () => {}, isCancelled = () => false, pageLabel = (i, n) => `${i}/${n}` } = opts;
  await getManifest();

  const before = snapshotAll(controller.s);
  const usedFiles = new Set();
  let changed = 0;
  const totalPages = session.pages.length;

  onProgress(2, pageLabel(1, totalPages));
  await yieldUi();

  try {
    for (let pi = 0; pi < totalPages; pi++) {
      if (isCancelled()) {
        restoreAll(controller.s, before);
        controller.bus.emit('pages:changed');
        return { changed: 0, usedFiles, cancelled: true };
      }
      const pg = session.pages[pi];
      session.ensurePage(pg);

      const blocks = pg.blocks || [];
      const stepBase = (pi / totalPages) * 90;
      const stepSpan = 90 / totalPages;
      onProgress(stepBase + 1, pageLabel(pi + 1, totalPages));
      await yieldUi();

      let vecCount = 0;
      for (let bi = 0; bi < blocks.length; bi++) {
        if (isCancelled()) {
          restoreAll(controller.s, before);
          controller.bus.emit('pages:changed');
          return { changed: 0, usedFiles, cancelled: true };
        }
        const b = blocks[bi];
        if (!b.watermark && !b._cleanBg) {
          if (vectorizeRawBlock(session, pg, b)) vecCount++;
        }
        if (bi % 4 === 3) {
          onProgress(stepBase + stepSpan * ((bi + 1) / Math.max(1, blocks.length)) * 0.55, pageLabel(pi + 1, totalPages));
          await yieldUi();
        }
      }

      const upd = await collectPageWordFontUpdates(session, controller.s.avail, pg);
      for (const f of upd.usedFiles) usedFiles.add(f);
      const fontUpdated = applyPageUpdates(pg, upd);
      if (fontUpdated || vecCount > 0) {
        pg._wordPrepared = true;
        changed += upd.partUpdates.length + upd.insUpdates.length + vecCount;
      }
      onProgress(((pi + 1) / totalPages) * 92, pageLabel(pi + 1, totalPages));
      await yieldUi();
    }

    if (isCancelled()) {
      restoreAll(controller.s, before);
      controller.bus.emit('pages:changed');
      return { changed: 0, usedFiles, cancelled: true };
    }

    for (const p of controller.s.pages) dehydrateBlocks(p.blocks);
    const after = snapshotAll(controller.s);
    if (!sameSnap(controller.s, before, after)) {
      controller.s.history.push({ type: 'multi', before, after, label: 'text' });
      controller.s.dirty = true;
      for (const p of controller.s.pages) if (p.blocks) p.version = (p.version || 0) + 1;
      controller.bus.emit('pages:changed');
      for (const p of controller.s.pages) if (p.blocks) controller.bus.emit('page:changed', p);
      controller.bus.emit('history');
    }
    onProgress(100, pageLabel(totalPages, totalPages));
    return { changed, usedFiles, cancelled: false };
  } catch (e) {
    restoreAll(controller.s, before);
    controller.bus.emit('pages:changed');
    throw e;
  }
}

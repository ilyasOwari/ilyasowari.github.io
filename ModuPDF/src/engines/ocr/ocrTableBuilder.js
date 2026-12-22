// Converts ruled tables detected in scanned pages (detectPageStructure) into
// real editable vector table blocks (tableSpec + vector cell parts) while preserving
// single-column title banners and transparent stamp/seal cells.
import { buildTableStyleProps, rgbToHex } from '../../core/tableStyle.js';
import { fallbackSrcIndex } from '../../model/blockState.js';
import { newId, recalcBlock } from '../../model/blockOps.js';
import { openAllModels, applyTextEdit } from '../text/editSession.js';
import { clampRectAwayFromStructure } from './pageStructure.js';

const dedupClose = (arr, minGap) => {
  const s = [...arr].sort((a, b) => a - b);
  const out = [];
  for (const v of s) {
    if (!out.length || v - out[out.length - 1] > minGap) out.push(v);
    else out[out.length - 1] = (out[out.length - 1] + v) * 0.5;
  }
  return out;
};

const ov1D = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

function quantile(arr, q) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
}

function sampleRuleColor(img, rules, bgLum) {
  if (!img) return [80, 86, 96];
  const { data, width: W, height: H } = img;
  const rs = [], gs = [], bs = [];
  for (const r of rules) {
    const x0 = Math.max(0, Math.floor(r.x0)), x1 = Math.min(W - 1, Math.ceil(r.x1));
    const y0 = Math.max(0, Math.floor(r.y0)), y1 = Math.min(H - 1, Math.ceil(r.y1));
    const stepX = Math.max(1, Math.floor((x1 - x0) / 16));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 16));
    for (let y = y0; y <= y1; y += stepY) {
      for (let x = x0; x <= x1; x += stepX) {
        const i = (y * W + x) * 4;
        const lum = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
        if (lum < Math.min(200, bgLum - 25)) { rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]); }
      }
    }
  }
  if (!rs.length) return [80, 86, 96];
  const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  const cl = (v) => Math.max(35, Math.min(190, med(v)));
  return [cl(rs), cl(gs), cl(bs)];
}

function sampleCellFill(img, cx0, cy0, cx1, cy1, struct, px) {
  const logos = (struct && struct.logoZones) || [];
  const cArea = Math.max(1, (cx1 - cx0) * (cy1 - cy0));
  const logoOv = logos.reduce((s, z) => s + ov1D(cx0, cx1, z.x0, z.x1) * ov1D(cy0, cy1, z.y0, z.y1), 0);
  if (logoOv / cArea >= 0.08) return null;

  const bans = (struct && struct.banners) || [];
  const banOv = bans.reduce((s, b) => s + ov1D(cx0, cx1, b.x0, b.x1) * ov1D(cy0, cy1, b.y0, b.y1), 0);
  const inBan = banOv / cArea >= 0.5;
  if (!img) return inBan ? [32, 32, 34] : null;

  const { data, width: W, height: H } = img;
  const pad = Math.round(3 * px);
  const x0 = Math.max(0, Math.floor(cx0 + pad)), x1 = Math.min(W, Math.ceil(cx1 - pad));
  const y0 = Math.max(0, Math.floor(cy0 + pad)), y1 = Math.min(H, Math.ceil(cy1 - pad));
  if (x1 <= x0 + 2 || y1 <= y0 + 2) return inBan ? [32, 32, 34] : null;

  const rs = [], gs = [], bs = [];
  const stepX = Math.max(1, Math.floor((x1 - x0) / 14));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 14));
  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      if (logos.some((z) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1)) continue;
      const i = (y * W + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      if (inBan) {
        if (lum < 120) { rs.push(r); gs.push(g); bs.push(b); }
      } else if (lum >= 145) {
        rs.push(r); gs.push(g); bs.push(b);
      }
    }
  }
  if (!rs.length) return inBan ? [32, 32, 34] : null;
  const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  const rgb = [med(rs), med(gs), med(bs)];
  if (inBan) return rgb;
  const cellLum = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
  const bgLum = (struct && struct.bgLum) || 248;
  const chroma = Math.max(...rgb) - Math.min(...rgb);
  return (bgLum - cellLum >= 9 || chroma >= 14) ? rgb : null;
}

export function detectScannedTables(struct, digitizedBlocks, img, rect, px = 2) {
  const blocks = digitizedBlocks || [];
  if (!struct) return { tables: [], remainingBlocks: blocks };
  const hRules = (struct.hRules || []).filter((r) => (r.x1 - r.x0) >= 60 * px);
  const rawV = (struct.vSplits && struct.vSplits.length ? struct.vSplits : struct.vRules) || [];
  const vRules = rawV.filter((r) => (r.y1 - r.y0) >= 20 * px);
  if (!hRules.length || !vRules.length) return { tables: [], remainingBlocks: blocks };

  const items = [
    ...hRules.map((r) => ({ ...r, kind: 'h' })),
    ...vRules.map((r) => ({ ...r, kind: 'v' })),
  ];
  const parent = items.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const tol = 8 * px;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.x0 <= b.x1 + tol && b.x0 <= a.x1 + tol && a.y0 <= b.y1 + tol && b.y0 <= a.y1 + tol) {
        parent[find(i)] = find(j);
      }
    }
  }
  const comps = new Map();
  items.forEach((it, i) => {
    const r = find(i);
    if (!comps.has(r)) comps.set(r, { h: [], v: [] });
    comps.get(r)[it.kind].push(it);
  });

  const P = (v) => v / px;
  const bg = Math.min(255, Math.max(230, Math.round((struct && struct.bgLum) || 252)));
  const bgRgb = [bg, bg, bg];
  const claimed = new Set();
  const tables = [];

  for (const comp of comps.values()) {
    if (!comp.h.length || !comp.v.length) continue;
    const rawW = Math.max(...comp.h.map((h) => h.x1)) - Math.min(...comp.h.map((h) => h.x0));
    const majorH = comp.h.filter((h) => (h.x1 - h.x0) >= 0.55 * rawW);
    const hUse = majorH.length ? majorH : comp.h;
    const compX0 = quantile(hUse.map((h) => h.x0), 0.15);
    const compX1 = quantile(hUse.map((h) => h.x1), 0.85);
    const compW = compX1 - compX0;
    const compY0 = Math.min(...comp.h.map((h) => h.y0), ...comp.v.map((v) => v.y0));
    const compY1 = Math.max(...comp.h.map((h) => h.y1), ...comp.v.map((v) => v.y1));
    const compH = compY1 - compY0;
    if (compW < 95 * px || compH < 24 * px) continue;

    const spanV = comp.v.filter((v) => (v.y1 - v.y0) >= 0.3 * compH);
    if (!spanV.length) continue;
    let xsPx = dedupClose(spanV.map((v) => (v.x0 + v.x1) * 0.5), 4.5 * px);
    if (xsPx[0] - compX0 > 18 * px) xsPx.unshift(compX0);
    if (compX1 - xsPx[xsPx.length - 1] > 18 * px) xsPx.push(compX1);
    xsPx = dedupClose(xsPx, 20 * px);
    if (xsPx.length < 3 || xsPx.length > 13) continue;

    let ysPx = dedupClose(hUse.map((h) => (h.y0 + h.y1) * 0.5), 4.5 * px);
    if (ysPx[0] - compY0 > 12 * px) ysPx.unshift(compY0);
    if (compY1 - ysPx[ysPx.length - 1] > 12 * px) ysPx.push(compY1);
    ysPx = dedupClose(ysPx, 9 * px);
    if (ysPx.length < 2) continue;

    // Attach top banner ONLY when it is multi-column (never absorb 1-col section titles)
    const gx0 = xsPx[0], gx1 = xsPx[xsPx.length - 1], gw = gx1 - gx0;
    const topBan = (struct.banners || []).find((ban) => {
      if (ban.y0 >= ysPx[0] - 4 * px || ban.y1 > ysPx[0] + 8 * px || ysPx[0] - ban.y0 < 9 * px) return false;
      return ov1D(gx0, gx1, ban.x0, ban.x1) >= 0.72 * gw;
    });
    if (topBan) {
      const hasInnerV = xsPx.slice(1, -1).some((vx) => rawV.some((v) => Math.abs((v.x0 + v.x1) * 0.5 - vx) <= 6 * px && v.y0 <= topBan.y0 + 4 * px));
      const banCols = new Set();
      for (const blk of blocks) {
        if (claimed.has(blk.blockId)) continue;
        const b = blk.origBox || blk;
        const cxPx = (b.x + b.w * 0.5 - rect.x) * px, cyPx = (b.y + b.h * 0.5 - rect.y) * px;
        if (cxPx < topBan.x0 || cxPx > topBan.x1 || cyPx < topBan.y0 || cyPx > topBan.y1) continue;
        const ci = xsPx.findIndex((x, k) => k < xsPx.length - 1 && cxPx >= x - 2 && cxPx <= xsPx[k + 1] + 2);
        if (ci >= 0) banCols.add(ci);
      }
      if (hasInnerV || banCols.size >= 2) {
        ysPx.unshift(topBan.y0);
        ysPx = dedupClose(ysPx, 9 * px);
      }
    }

    const nCols = xsPx.length - 1, nRows = ysPx.length - 1;
    if (nCols < 2 || nRows < 1) continue;
    if (nRows === 1 && ysPx[1] - ysPx[0] < 28 * px) continue;

    const xs = xsPx.map((x) => rect.x + P(x));
    const ys = ysPx.map((y) => rect.y + P(y));
    const grid = Array.from({ length: nRows }, () => Array.from({ length: nCols }, () => []));
    const tblClaimed = [];
    for (const blk of blocks) {
      if (claimed.has(blk.blockId)) continue;
      const b = blk.origBox || blk;
      const cx = b.x + b.w * 0.5, cy = b.y + b.h * 0.5;
      if (cx < xs[0] - 2 || cx > xs[nCols] + 2 || cy < ys[0] - 2 || cy > ys[nRows] + 2) continue;
      const c = Math.max(0, Math.min(nCols - 1, xs.findIndex((x, k) => k < nCols && cx <= xs[k + 1] + 1)));
      const r = Math.max(0, Math.min(nRows - 1, ys.findIndex((y, k) => k < nRows && cy <= ys[k + 1] + 1)));
      const slotW = xs[c + 1] - xs[c];
      if (b.w > slotW * 1.35 + 12) continue;
      grid[r][c].push(blk);
      tblClaimed.push(blk.blockId);
    }
    const nonEmptyCells = grid.flat().filter((cell) => cell.length > 0).length;
    if (!tblClaimed.length) continue;
    if (nRows === 1 && nCols === 2 && nonEmptyCells < 2) continue;
    tblClaimed.forEach((id) => claimed.add(id));

    const borderColor = sampleRuleColor(img, [...comp.h, ...comp.v], struct.bgLum || 248);
    const cellFills = Array.from({ length: nRows }, (_, r) =>
      Array.from({ length: nCols }, (_, c) => sampleCellFill(img, xsPx[c], ysPx[r], xsPx[c + 1], ysPx[r + 1], struct, px)),
    );
    const ruleEraseRects = [];
    for (const r of [...comp.h, ...comp.v]) {
      const er = clampRectAwayFromStructure({
        x: Math.max(0, rect.x + P(r.x0) - 1.6),
        y: Math.max(0, rect.y + P(r.y0) - 1.6),
        w: P(r.x1 - r.x0) + 3.2,
        h: P(r.y1 - r.y0) + 3.2,
        c: bgRgb,
      }, { logoZones: struct.logoZones || [], px }, 0.7);
      if (er && er.w > 0.5 && er.h > 0.5) ruleEraseRects.push(er);
    }
    for (let r = 0; r < nRows; r++) {
      for (let c = 0; c < nCols; c++) {
        if (!cellFills[r][c]) continue;
        ruleEraseRects.push({
          x: xs[c] + 0.5, y: ys[r] + 0.5,
          w: Math.max(2, xs[c + 1] - xs[c] - 1), h: Math.max(2, ys[r + 1] - ys[r] - 1),
          c: cellFills[r][c],
        });
      }
    }
    tables.push({ xs, ys, grid, cellFills, borderColor, ruleEraseRects });
  }

  return { tables, remainingBlocks: blocks.filter((b) => !claimed.has(b.blockId)) };
}

function buildStyledParas(items, size, inkHex, align) {
  const paras = [];
  const paraOffsets = new Map();
  for (const it of items) {
    paraOffsets.set(it.blockId, paras.length);
    const b = it.bold ? 1 : 0;
    for (const p of it.paras || [{ text: '' }]) {
      const text = p.text || '';
      const len = Array.from(text).length;
      const st = len ? [{ a: 0, b: len, s: { f: 'lib:Carlito', z: size, c: inkHex, ...(b ? { b: 1 } : {}), ...(align === 'center' ? { al: 'center' } : {}) } }] : undefined;
      paras.push({ text, marker: false, ...(align === 'center' ? { align: 'center' } : {}), ...(st ? { st } : {}) });
    }
  }
  return { paras, paraOffsets };
}

export async function buildOcrTableBlocks(tables, { session, page, an = null, suspects = [] } = {}) {
  const si = fallbackSrcIndex(session, page);
  const useAn = an || (si !== null && si !== undefined && session && session.analysis ? session.analysis(si) : null);
  const avail = (session && session.avail) || { canDraw: () => -1 };
  const susByBlock = new Map();
  for (const s of suspects || []) {
    if (!susByBlock.has(s.blockId)) susByBlock.set(s.blockId, []);
    susByBlock.get(s.blockId).push(s);
  }
  const out = [];
  for (const tbl of tables || []) {
    const { xs, ys, grid, cellFills, borderColor, ruleEraseRects } = tbl;
    const nCols = xs.length - 1, nRows = ys.length - 1;
    const x0 = xs[0], y0 = ys[0], totalW = xs[nCols] - x0, totalH = ys[nRows] - y0;
    const r0 = cellFills[0] || [];
    const hBg = r0[0] && r0.every((c) => c && c[0] === r0[0][0] && c[1] === r0[0][1] && c[2] === r0[0][2]) ? r0[0] : null;
    const origPalette = {
      headerBg: hBg, bodyBg: null, altRowBg: null, borderColor, borderWidth: 0.75,
      innerH: true, innerV: true, outerBorder: true, radius: 0, borderStyle: 'solid',
      noVertLines: false, headerAccent: null, cellFills,
    };
    const styleProps = buildTableStyleProps(null, 'orijinal', origPalette);
    const tableId = newId('b');
    const gridPart = {
      id: newId('p'), kind: 'obj', obj: 'deco', addedTable: true, ocr: true,
      src: { x: x0, y: y0, w: totalW, h: totalH }, full: { x: x0, y: y0, w: totalW, h: totalH },
      keep: [], keepG: [], editable: false,
      edit: { removeGlyphs: [], runs: [], delta: 0, deltaX: 0, tableSpec: { xs: xs.slice(), ys: ys.slice(), gridMoved: true, structureEdited: true, ...styleProps } },
      dw: totalW, dh: totalH, dx: 0, dy: 0, sc: 1,
    };
    const parts = [gridPart];
    const eraseRects = [...ruleEraseRects];

    for (let r = 0; r < nRows; r++) {
      for (let c = 0; c < nCols; c++) {
        const slotW = xs[c + 1] - xs[c], slotH = ys[r + 1] - ys[r];
        const padX = Math.min(4.5, Math.max(2, slotW * 0.06));
        const cellInnerW = Math.max(12, slotW - padX * 2);
        const items = (grid[r][c] || []).slice().sort((a, b) => a.y - b.y);
        const cf = cellFills[r][c];
        const isDark = !!(cf && (0.3 * cf[0] + 0.59 * cf[1] + 0.11 * cf[2]) < 125);
        if (!items.length) {
          const cx = xs[c] + padX, cy = ys[r] + Math.min(3, slotH * 0.15), ch = Math.max(10, slotH - 6);
          parts.push({
            id: newId('p'), kind: 'obj', obj: 'text', addedText: true, ocr: true, refGlyphIdx: -1,
            fontSize: 10, baseW: cellInnerW, src: { x: cx, y: cy, w: cellInnerW, h: ch }, full: { x: cx, y: cy, w: cellInnerW, h: ch },
            keep: [], keepG: [], editable: true,
            edit: { clusters: [], removeGlyphs: [], runs: [], marks: [], dropGfx: [], dropBoxes: [], delta: 0, deltaX: 0, k: 1 },
            cell: { row: r, gridRow: r, col: c, colW: slotW }, dw: cellInnerW, dh: ch, dx: cx - x0, dy: cy - y0, sc: 1,
          });
          continue;
        }
        const rawSzs = items.map((it) => it.rawSz || it.size || 10).sort((a, b) => a - b);
        let fontSize = Math.max(6.5, Math.min(20, Math.round(rawSzs[rawSzs.length >> 1] * 10) / 10));
        const inkHex = rgbToHex(isDark ? [244, 244, 246] : (items[0].color || [29, 36, 51]));
        const align = items.every((it) => it.align === 'center') ? 'center' : 'left';
        const firstBox = items[0].origBox || items[0];
        const cx = align === 'center' ? xs[c] + padX : Math.max(xs[c] + 2, Math.min(xs[c + 1] - Math.min(firstBox.w, cellInnerW) - 2, firstBox.x));
        const cellInnerH = Math.max(10, slotH - 3);
        const makeBasePart = (pid, sz) => ({
          id: pid, kind: 'obj', obj: 'text', addedText: true, ocr: true, refGlyphIdx: -1,
          fontSize: sz, baseW: cellInnerW, lineStep: items.length === 1 ? items[0].lineStep : undefined,
          src: { x: cx, y: ys[r] + 1.5, w: cellInnerW, h: cellInnerH },
          full: { x: cx, y: ys[r] + 1.5, w: cellInnerW, h: cellInnerH },
          keep: [], keepG: [], editable: true, cell: { row: r, gridRow: r, col: c, colW: slotW }, dw: cellInnerW, dh: cellInnerH,
        });
        const partId = newId('p');
        let { paras, paraOffsets } = buildStyledParas(items, fontSize, inkHex, align);
        let cellPart = makeBasePart(partId, fontSize);
        let model = openAllModels(useAn, cellPart)[0];
        let applied = await applyTextEdit({ an: useAn, part: cellPart, model, paras, avail, canGrow: () => true, canGrowX: () => false, canGrowLeft: () => false });
        if (applied.dh > slotH - 1.5 && fontSize > 6.5) {
          fontSize = Math.max(6.5, Math.round(fontSize * Math.max(0.7, (slotH - 2) / Math.max(1, applied.dh)) * 10) / 10);
          ({ paras, paraOffsets } = buildStyledParas(items, fontSize, inkHex, align));
          cellPart = makeBasePart(partId, fontSize);
          model = openAllModels(useAn, cellPart)[0];
          applied = await applyTextEdit({ an: useAn, part: cellPart, model, paras, avail, canGrow: () => true, canGrowX: () => false, canGrowLeft: () => false });
        }
        const editObj = {
          ...applied.edit,
          clusters: [{
            clusterKey: model.clusterKey, area: { ...model.area }, paras: applied.edit.paras,
            charSrc: applied.edit.charSrc, lineEndAt: applied.edit.lineEndAt, runs: applied.edit.runs,
            removeGlyphs: applied.edit.removeGlyphs || [], marks: applied.edit.marks || [],
            dropGfx: applied.edit.dropGfx || [], dropBoxes: applied.edit.dropBoxes || [], k: applied.edit.k || 1,
          }],
        };
        const dh = Math.max(8, applied.dh), dw = Math.max(12, Math.min(cellInnerW, applied.dw || cellInnerW));
        const finalX = align === 'center' ? xs[c] + padX : Math.max(xs[c] + 2, Math.min(xs[c + 1] - dw - 2, firstBox.x));
        const cy = isDark
          ? ys[r] + Math.max(1, (slotH - dh) * 0.5)
          : Math.max(ys[r] + 1.5, Math.min(Math.max(ys[r] + 1.5, ys[r + 1] - dh - 1.5), firstBox.y));
        parts.push({
          ...cellPart, fontSize, src: { x: finalX, y: cy, w: dw, h: dh }, full: { x: finalX, y: cy, w: dw, h: dh },
          edit: editObj, dw, dh, dx: finalX - x0, dy: cy - y0, sc: 1,
        });
        for (const it of items) {
          for (const er of it.eraseRects || []) eraseRects.push(er);
          for (const sus of susByBlock.get(it.blockId) || []) {
            sus.blockId = tableId;
            sus.partId = partId;
            sus.paraIdx = (paraOffsets.get(it.blockId) || 0) + (sus.paraIdx ?? sus.lineIdx ?? 0);
          }
        }
      }
    }
    const block = recalcBlock({ id: tableId, kind: 'group', x: x0, y: y0, s: 1, bw: totalW, bh: totalH, parts, free: false, _ocrBlock: true });
    out.push({ block, eraseRects });
  }
  return out;
}

export async function applyCellWordCorrection(an, tableBlock, partId, paraIdx, wordIdx, newText, avail = null) {
  const part = tableBlock && (tableBlock.parts || []).find((p) => p.id === partId);
  if (!part) return null;
  const sub = part.edit && ((part.edit.clusters && part.edit.clusters[0]) || part.edit);
  const srcParas = sub && sub.paras;
  if (!srcParas || !srcParas[paraIdx]) return null;
  const paras = JSON.parse(JSON.stringify(srcParas));
  const cur = paras[paraIdx].text || '';
  const words = cur.split(/\s+/).filter(Boolean);
  if (wordIdx < 0 || wordIdx >= words.length) return null;
  words[wordIdx] = newText;
  const nextText = words.join(' ');
  const baseStyle = (paras[paraIdx].st && paras[paraIdx].st[0] && paras[paraIdx].st[0].s) || { f: 'lib:Carlito', z: part.fontSize || 10, c: '#1d2433' };
  const nextLen = Array.from(nextText).length;
  paras[paraIdx] = { ...paras[paraIdx], text: nextText, st: nextLen ? [{ a: 0, b: nextLen, s: { ...baseStyle } }] : undefined };

  const model = openAllModels(an, part)[0];
  const av = avail || { canDraw: () => -1 };
  const applied = await applyTextEdit({ an, part, model, paras, avail: av, canGrow: () => true, canGrowX: () => false, canGrowLeft: () => false });
  const edit = {
    ...applied.edit,
    clusters: [{
      clusterKey: model.clusterKey, area: { ...model.area }, paras: applied.edit.paras,
      charSrc: applied.edit.charSrc, lineEndAt: applied.edit.lineEndAt, runs: applied.edit.runs,
      removeGlyphs: applied.edit.removeGlyphs || [], marks: applied.edit.marks || [],
      dropGfx: applied.edit.dropGfx || [], dropBoxes: applied.edit.dropBoxes || [], k: applied.edit.k || 1,
    }],
  };
  return { edit, dw: Math.max(12, applied.dw || part.dw), dh: Math.max(8, applied.dh || part.dh) };
}

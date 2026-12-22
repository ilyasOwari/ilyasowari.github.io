// Table grid bounds, divider/slot extraction, original palette detection, and expand mode classification.
// Part of aeTableGrid.js: runs inside setupTableGrid(); `T` is the shared table state.
import { cloneCustom, cellFill, migrateTableStyle } from '../../../core/tableStyle.js';
import { classifyTableExpandMode } from '../../../core/tableLayout.js';

export function setupTableSlots(T, { isTableStructureGfx, tableGridObjs, outerDialogueObjs, nonTableSecs }) {
  const { an, cellRows, colSecs, ctx, mainGrid, objs, scaleOf } = T;
  const existingSpec = mainGrid && mainGrid.edit && mainGrid.edit.tableSpec ? mainGrid.edit.tableSpec : null;

  const dedupCoords = (arr, tol = 1.8) => {
    const sorted = [...arr].sort((a, b) => a - b);
    const out = [];
    for (const v of sorted) {
      if (!out.length || v - out[out.length - 1] > tol) out.push(v);
      else out[out.length - 1] = (out[out.length - 1] + v) * 0.5;
    }
    return out;
  };

  const rawVLines = [], rawHLines = [];
  let innerVSegCount = 0, innerHSegCount = 0, outerVSegCount = 0, outerHSegCount = 0, strokedCellRects = 0;
  if (existingSpec && Array.isArray(existingSpec.xs) && Array.isArray(existingSpec.ys)) {
    rawVLines.push(...existingSpec.xs);
    rawHLines.push(...existingSpec.ys);
    innerVSegCount = existingSpec.origPalette?.innerV ? 3 : 0;
    innerHSegCount = existingSpec.origPalette?.innerH ? 3 : 0;
    if (existingSpec.origPalette?.outerBorder) { outerVSegCount = 2; outerHSegCount = 2; }
  } else if (an && an.atoms && an.atoms.gfx && mainGrid && mainGrid.keep) {
    for (const gi of mainGrid.keep) {
      const g = an.atoms.gfx[gi];
      if (!isTableStructureGfx(g)) continue;
      const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
      if (gw <= 3.8 && gh >= 10) {
        const mx = (g.b.x0 + g.b.x1) * 0.5;
        rawVLines.push(mx);
        if (mx > mainGrid.src.x + 6 && mx < mainGrid.src.x + mainGrid.src.w - 6) innerVSegCount++;
        else outerVSegCount++;
      }
      if (gh <= 3.8 && gw >= 14) {
        const my = (g.b.y0 + g.b.y1) * 0.5;
        rawHLines.push(my);
        if (my > mainGrid.src.y + 6 && my < mainGrid.src.y + mainGrid.src.h - 6) innerHSegCount++;
        else outerHSegCount++;
      }
      if (gw > 14 && gh > 14) {
        rawVLines.push(g.b.x0, g.b.x1);
        rawHLines.push(g.b.y0, g.b.y1);
        if (g.stroke) {
          if (gw < mainGrid.src.w * 0.85 && (g.b.x0 > mainGrid.src.x + 6 || g.b.x1 < mainGrid.src.x + mainGrid.src.w - 6)) {
            innerVSegCount++;
            strokedCellRects++;
          }
          if (gh < mainGrid.src.h * 0.85 && (g.b.y0 > mainGrid.src.y + 6 || g.b.y1 < mainGrid.src.y + mainGrid.src.h - 6)) {
            innerHSegCount++;
            strokedCellRects++;
          }
        }
      }
    }
  }
  const pruneSliverLines = (coords, minSpan = 8) => {
    if (existingSpec || coords.length < 3) return coords;
    const out = [coords[0]];
    for (let i = 1; i < coords.length; i++) {
      const last = out[out.length - 1];
      if (coords[i] - last < minSpan) {
        if (i === coords.length - 1) out[out.length - 1] = coords[i];
        else if (out.length > 1) out[out.length - 1] = (last + coords[i]) * 0.5;
      } else {
        out.push(coords[i]);
      }
    }
    return out;
  };
  const tableVLines = pruneSliverLines(dedupCoords(rawVLines, 2.0));
  const tableHLines = pruneSliverLines(dedupCoords(rawHLines, 2.0));

  const detectOrigColors = () => {
    if (existingSpec && existingSpec.origPalette) return existingSpec.origPalette;
    const innerH = innerHSegCount >= 1;
    const innerV = innerVSegCount >= 1;
    const hasRealGrid = innerH || innerV;
    let hasOuterStroke = (outerHSegCount >= 2 && outerVSegCount >= 2) || strokedCellRects >= 2;
    let headerBg = null;
    let bodyBg = null;
    let borderColor = [203, 213, 225];
    let borderWidth = hasRealGrid ? 0.75 : 0;
    let radius = 0;
    let borderStyle = 'solid';

    const headerFills = [];
    const bodyFills = [];
    const dominantFill = (list, minTotalArea) => {
      if (!list.length) return null;
      const byCol = new Map();
      let total = 0;
      for (const it of list) {
        const k = it.rgb.join(',');
        total += it.area;
        const cur = byCol.get(k);
        if (cur) cur.area += it.area; else byCol.set(k, { rgb: it.rgb, area: it.area });
      }
      if (total < minTotalArea) return null;
      let best = null;
      for (const cur of byCol.values()) if (!best || cur.area > best.area) best = cur;
      return best ? best.rgb : null;
    };

    if (an && an.atoms && an.atoms.gfx && mainGrid && mainGrid.keep) {
      const r0Secs = colSecs.filter((s) => s.rowEl === cellRows[0]);
      const r0MinY = r0Secs.length ? Math.min(...r0Secs.map((s) => s.o.src.y)) - 8 : mainGrid.src.y;
      const r0MaxY = r0Secs.length ? Math.max(...r0Secs.map((s) => s.o.src.y + s.o.src.h)) + 8 : mainGrid.src.y + 35;

      for (const gi of mainGrid.keep) {
        const g = an.atoms.gfx[gi];
        if (!g || !g.b || !isTableStructureGfx(g)) continue;
        const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
        const fRgb = g.rgb || g.item?.fillRgb;
        const sRgb = g.item?.strokeRgb;

        if ((gw <= 3.5 && gh >= 12) || (gh <= 3.5 && gw >= 14)) {
          const lc = (g.fill && fRgb) ? fRgb : sRgb;
          if (lc && lc.length === 3 && (lc[0] < 248 || lc[1] < 248 || lc[2] < 248)) {
            borderColor = lc.map((v) => Math.round(v));
          }
          if (g.item?.lw) borderWidth = Math.max(0.5, Math.min(2.0, g.item.lw));
        } else if (gw > 10 && gh > 7) {
          if (g.fill && fRgb && gh > (mainGrid.src.h * 0.45) && gw > (mainGrid.src.w * 0.45)) {
            bodyBg = fRgb.map((v) => Math.round(v));
            if (!hasRealGrid) {
              headerBg = [...bodyBg];
              if (!g.item?.isRect) radius = 6;
            }
          } else if (hasRealGrid && g.fill && fRgb && gh >= 7 && gh <= 65 && g.b.y0 >= r0MinY - 12 && g.b.y1 <= r0MaxY + 14) {
            headerFills.push({ rgb: fRgb.map((v) => Math.round(v)), area: gw * gh });
          } else if (g.fill && fRgb && gh >= 7 && g.b.y1 > r0MaxY) {
            bodyFills.push({ rgb: fRgb.map((v) => Math.round(v)), area: gw * gh });
          }
          if (g.stroke && sRgb) {
            hasOuterStroke = true;
            borderColor = sRgb.map((v) => Math.round(v));
            borderWidth = Math.max(0.8, Math.min(2.2, g.item?.lw || 1.2));
            if (!hasRealGrid && g.item && !g.item.isRect && g.item.nSub > 4) {
              borderStyle = 'scalloped';
            }
          }
        }
      }
      const gridArea = Math.max(1, mainGrid.src.w * mainGrid.src.h);
      const r0Area = Math.max(1, mainGrid.src.w * Math.max(12, r0MaxY - r0MinY));
      if (!headerBg && headerFills.length) headerBg = dominantFill(headerFills, r0Area * 0.35);
      if (!bodyBg && bodyFills.length) bodyBg = dominantFill(bodyFills, Math.max(1, gridArea - r0Area) * 0.45);
    }
    const effBorderWidth = (hasOuterStroke || innerH || innerV) ? Math.max(0.5, borderWidth || 0.75) : 0;
    return {
      headerBg, bodyBg, altRowBg: null, borderColor, borderWidth: effBorderWidth,
      innerH, innerV, outerBorder: hasOuterStroke, radius, borderStyle,
      noVertLines: !innerV, headerAccent: null,
    };
  };
  const origPalette = detectOrigColors(); T.origPalette = origPalette;

  const initStyle = migrateTableStyle(existingSpec);
  T.tablePattern = initStyle.pattern;
  T.tableColor = initStyle.color;
  T.tableBorderMode = initStyle.borderMode || null;
  T.tableCustom = cloneCustom(initStyle.custom);

  const applyLiveEditorTheme = () => {
    const isOrig = T.tableColor === 'orijinal' && !T.tablePattern;
    cellRows.forEach((row, rIdx) => {
      const cells = row.querySelectorAll('.te-cell');
      cells.forEach((cellEl, domIdx) => {
        const cIdx = cellEl.dataset.col != null ? Number(cellEl.dataset.col) : domIdx;
        const paper = cellEl.querySelector('.te-paper') || cellEl;
        if (isOrig) {
          const sec = colSecs.find((s) => s.ed && s.ed.el === cellEl);
          if (sec && sec.ed && sec.ed._onStyleRefresh) sec.ed._onStyleRefresh();
          else if (sec && sec.ed && !sec.ed._rawBoxBgHex) paper.style.backgroundColor = '';
          return;
        }
        const cFill = cellFill(T.tablePattern, T.tableColor, rIdx, cIdx, origPalette, T.tableCustom) || [255, 255, 255];
        paper.style.backgroundColor = `rgb(${cFill.join(',')})`;
      });
    });
  }; T.applyLiveEditorTheme = applyLiveEditorTheme;

  const hasXsSpec = !!(existingSpec && Array.isArray(existingSpec.xs) && existingSpec.xs.length >= 2);
  const hasYsSpec = !!(existingSpec && Array.isArray(existingSpec.ys) && existingSpec.ys.length >= 2);
  const tableMinSrcX = hasXsSpec ? existingSpec.xs[0] : (mainGrid ? mainGrid.src.x : Math.min(...colSecs.map((s) => s.o.src.x)) - 8);
  const tableMaxSrcX = hasXsSpec ? existingSpec.xs[existingSpec.xs.length - 1] : (mainGrid ? mainGrid.src.x + (mainGrid.dw ?? mainGrid.src.w) : Math.max(...colSecs.map((s) => s.o.src.x + s.o.src.w)) + 8);
  const tableMinSrcY = hasYsSpec ? existingSpec.ys[0] : (mainGrid ? mainGrid.src.y : Math.min(...colSecs.map((s) => s.o.src.y)) - 5);
  const tableMaxSrcY = hasYsSpec ? existingSpec.ys[existingSpec.ys.length - 1] : (mainGrid ? mainGrid.src.y + (mainGrid.dh ?? mainGrid.src.h) : Math.max(...colSecs.map((s) => s.o.src.y + s.o.src.h)) + 5);
  const tableUiBounds = mainGrid ? { x: mainGrid.x, y: mainGrid.y, w: mainGrid.w, h: mainGrid.h } : null;
  const scInit0 = mainGrid ? scaleOf(mainGrid) : Math.max(...colSecs.map((s) => scaleOf(s.o)));
  if (tableUiBounds) {
    for (const x of objs) {
      if (x.deleted || !x._base || x._isSideDeco || tableGridObjs.includes(x) || outerDialogueObjs.includes(x)) continue;
      if (x.type !== 'deco' && x.type !== 'box' && x.type !== 'photo') continue;
      if (x.w > 65 * scInit0 || x.h > 65 * scInit0 || x.w >= tableUiBounds.w * 0.3 || x.h >= tableUiBounds.h * 0.55) continue;
      if (x.y + x.h < tableUiBounds.y - 10 * scInit0 || x.y > tableUiBounds.y + tableUiBounds.h + 10 * scInit0) continue;
      const cx = x.x + x.w * 0.5;
      const nearLeft = Math.abs(cx - tableUiBounds.x) <= 26 * scInit0;
      const nearRight = Math.abs(cx - (tableUiBounds.x + tableUiBounds.w)) <= 26 * scInit0;
      if (nearLeft || nearRight) x._isSideDeco = nearRight && cx > tableUiBounds.x + tableUiBounds.w * 0.5 ? 'right' : 'left';
    }
  }
  const sideTapeDecos = objs.filter((x) => !x.deleted && x._isSideDeco); T.sideTapeDecos = sideTapeDecos;
  const innerTableDecos = tableUiBounds ? objs.filter((x) => !x.deleted && x._base && x.type !== 'text' && !x._isSideDeco && !tableGridObjs.includes(x) && !outerDialogueObjs.includes(x) &&
    x.x >= tableUiBounds.x - 6 && x.x + x.w <= tableUiBounds.x + tableUiBounds.w + 6 &&
    x.y >= tableUiBounds.y - 6 && x.y + x.h <= tableUiBounds.y + tableUiBounds.h + 6) : []; T.innerTableDecos = innerTableDecos;
  const belowTableObjs = tableUiBounds ? objs.filter((x) => !x.deleted && x._base && !x._isSideDeco && !tableGridObjs.includes(x) && !outerDialogueObjs.includes(x) && !innerTableDecos.includes(x) &&
    !(x.cell && x.cell.col != null) && x.y >= tableUiBounds.y + tableUiBounds.h - 4) : []; T.belowTableObjs = belowTableObjs;
  for (const x of belowTableObjs) { x._baseYOnOpen = x.y; }
  for (const tObj of sideTapeDecos) { tObj._baseXOnOpen = tObj.x; }

  const refO0 = colSecs.find((s) => !s.o.addedText)?.o || colSecs[0].o;
  const scInit = mainGrid ? scaleOf(mainGrid) : Math.max(...colSecs.map((s) => scaleOf(s.o)));
  T.tableSc = scInit;
  T.existingSpec = existingSpec;
  const gridMain = mainGrid || refO0;
  const srcToUiX = (sx) => gridMain._base.x + (sx - gridMain._base.src.x) * scInit;
  const srcToUiY = (sy) => gridMain._base.y + (sy - gridMain._base.src.y) * scInit;
  const uiToSrcX = (ux) => gridMain._base.src.x + (ux - gridMain._base.x) / scInit;
  const uiToSrcY = (uy) => gridMain._base.src.y + (uy - gridMain._base.y) / scInit;

  const colBoundsUi = [];
  for (let c = 0; c < T.colCount; c++) {
    const allC = colSecs.filter((s) => s.model.cell.col === c);
    const singleC = allC.filter((s) => (s.model.cell.colSpan || 1) === 1);
    const cs = singleC.length ? singleC : allC;
    const minL = cs.length ? Math.min(...cs.map((s) => s.o.x)) : srcToUiX(tableMinSrcX);
    const maxR = cs.length ? Math.max(...cs.map((s) => s.o.x + (s.o._tblW0 ?? s.o.w))) : srcToUiX(tableMaxSrcX);
    colBoundsUi.push({ left: minL, right: maxR });
  }
  const uiVLines = tableVLines.map(srcToUiX);
  const colDividersUi = [];
  let tableLeftUi0, tableRightUi0;
  if (existingSpec && Array.isArray(existingSpec.xs) && existingSpec.xs.length === T.colCount + 1) {
    const exactXsUi = existingSpec.xs.map(srcToUiX);
    tableLeftUi0 = exactXsUi[0];
    tableRightUi0 = exactXsUi[T.colCount];
    for (let c = 0; c < T.colCount - 1; c++) colDividersUi[c] = exactXsUi[c + 1];
  } else {
    for (let c = 0; c < T.colCount - 1; c++) {
      const rA = colBoundsUi[c].right, lB = colBoundsUi[c + 1].left;
      const defaultDiv = lB > rA + 4 * scInit ? Math.max((rA + lB) * 0.5, lB - 5 * scInit) : (rA + lB) * 0.5;
      let best = null, bestD = Infinity;
      for (const vx of uiVLines) {
        if (vx >= rA - 10 * scInit && vx <= lB + 10 * scInit) {
          const d = Math.abs(vx - defaultDiv);
          if (d < bestD) { bestD = d; best = vx; }
        }
      }
      colDividersUi[c] = best ?? defaultDiv;
    }
    const boxL = mainGrid ? srcToUiX(tableMinSrcX) : null, boxR = mainGrid ? srcToUiX(tableMaxSrcX) : null;
    tableLeftUi0 = (boxL != null && boxL <= colBoundsUi[0].left + 1 * scInit) ? boxL
      : (([...uiVLines].reverse().find((vx) => vx <= colBoundsUi[0].left + 6 * scInit)) ?? Math.min(srcToUiX(tableMinSrcX), colBoundsUi[0].left - 6 * scInit));
    tableRightUi0 = (boxR != null && boxR >= colBoundsUi[T.colCount - 1].right - 1 * scInit) ? boxR
      : ((uiVLines.find((vx) => vx >= colBoundsUi[T.colCount - 1].right - 6 * scInit)) ?? Math.max(srcToUiX(tableMaxSrcX), colBoundsUi[T.colCount - 1].right + 6 * scInit));
  }

  const colSlots = []; T.colSlots = colSlots;
  const colOrigLeft = [], colOrigRight = [];
  const minOff = existingSpec ? 1.5 * scInit : 2.5 * scInit;
  for (let c = 0; c < T.colCount; c++) {
    const leftUi = c === 0 ? tableLeftUi0 : colDividersUi[c - 1];
    const rightUi = c === T.colCount - 1 ? tableRightUi0 : colDividersUi[c];
    const slotW = Math.max(24 * scInit, rightUi - leftUi);
    colOrigLeft[c] = colBoundsUi[c].left;
    colOrigRight[c] = colBoundsUi[c].right;
    for (const s of colSecs.filter((x) => x.model.cell.col === c)) {
      const rawOff = s.o.x - leftUi;
      s.o._offsetInSlotUi = s.o.addedText ? Math.max(minOff, Math.min(slotW * 0.35, rawOff)) : Math.max(0, Math.min(slotW * 0.35, rawOff));
    }
    colSlots.push({
      baseWUi: slotW,
      slotWUi: slotW,
      srcLeft: uiToSrcX(leftUi),
      srcRight: uiToSrcX(rightUi),
    });
  }
  const maxOrigColWidthSrc = Math.max(60, ...colSlots.map((sl) => sl.slotWUi / scInit)); T.maxOrigColWidthSrc = maxOrigColWidthSrc;

  const rowCount = T.isSpanGrid ? (T.rowCount || 1) : cellRows.length;
  const rowBoundsUi = [];
  for (let r = 0; r < rowCount; r++) {
    const allR = T.secsInRow ? T.secsInRow(r) : colSecs.filter((s) => s.rowEl === cellRows[r]);
    const singleR = allR.filter((s) => (s.model.cell.rowSpan || 1) === 1);
    const rs = singleR.length ? singleR : allR;
    const minT = rs.length ? Math.min(...rs.map((s) => s.o.y)) : srcToUiY(tableMinSrcY);
    const maxB = rs.length ? Math.max(...rs.map((s) => s.o.y + s.o.h)) : srcToUiY(tableMaxSrcY);
    rowBoundsUi.push({ top: minT, bottom: maxB });
  }
  const uiHLines = tableHLines.map(srcToUiY);
  const rowDividersUi = [];
  let tableTopUi0, tableBotUi0;
  if (existingSpec && Array.isArray(existingSpec.ys) && existingSpec.ys.length === rowCount + 1) {
    const exactYsUi = existingSpec.ys.map(srcToUiY);
    tableTopUi0 = exactYsUi[0];
    tableBotUi0 = exactYsUi[rowCount];
    for (let r = 0; r < rowCount - 1; r++) rowDividersUi[r] = exactYsUi[r + 1];
  } else {
    for (let r = 0; r < rowCount - 1; r++) {
      const bA = rowBoundsUi[r].bottom, tB = rowBoundsUi[r + 1].top;
      const mid = (bA + tB) * 0.5;
      let best = null, bestD = Infinity;
      for (const hy of uiHLines) {
        if (hy >= bA - 6 * scInit && hy <= tB + 6 * scInit) {
          const d = Math.abs(hy - mid);
          if (d < bestD) { bestD = d; best = hy; }
        }
      }
      rowDividersUi[r] = best ?? mid;
    }
    const padTopUi = Math.min(4 * scInit, Math.max(1.5 * scInit, (rowBoundsUi[0].bottom - rowBoundsUi[0].top) * 0.2));
    const boxT = mainGrid ? srcToUiY(tableMinSrcY) : null, boxB = mainGrid ? srcToUiY(tableMaxSrcY) : null;
    tableTopUi0 = (boxT != null && boxT <= rowBoundsUi[0].top + 1 * scInit) ? boxT
      : (([...uiHLines].reverse().find((hy) => hy <= rowBoundsUi[0].top + 3 * scInit && hy >= rowBoundsUi[0].top - 8 * scInit)) ?? (rowBoundsUi[0].top - padTopUi));
    tableBotUi0 = (boxB != null && boxB >= rowBoundsUi[rowCount - 1].bottom - 1 * scInit) ? boxB
      : ((uiHLines.find((hy) => hy >= rowBoundsUi[rowCount - 1].bottom - 3 * scInit && hy <= rowBoundsUi[rowCount - 1].bottom + 8 * scInit)) ?? (rowBoundsUi[rowCount - 1].bottom + padTopUi));
  }

  const rowSlots = []; T.rowSlots = rowSlots;
  for (let r = 0; r < rowCount; r++) {
    const topUi = r === 0 ? tableTopUi0 : rowDividersUi[r - 1];
    const botUi = r === cellRows.length - 1 ? tableBotUi0 : rowDividersUi[r];
    rowSlots.push({
      slotHUi: Math.max(8 * scInit, botUi - topUi),
      srcTop: uiToSrcY(topUi),
      srcBot: uiToSrcY(botUi),
    });
  }
  if (!origPalette.cellFills && an && an.atoms && an.atoms.gfx && mainGrid && colSlots.length && rowSlots.length) {
    const tblArea = Math.max(1, mainGrid.src.w * mainGrid.src.h);
    const tblItems = (mainGrid.keep || []).map((gi) => an.atoms.gfx[gi]).filter(Boolean);
    const areaItems = an.atoms.gfx.filter((g) => g && g.b && g.b.x1 >= mainGrid.src.x - 2 && g.b.x0 <= mainGrid.src.x + mainGrid.src.w + 2
      && g.b.y1 >= mainGrid.src.y - 2 && g.b.y0 <= mainGrid.src.y + mainGrid.src.h + 2);
    const sampleCellFill = (list, cx, cy) => {
      let bestSpecific = null, bestSpecA = Infinity, bestBackdrop = null;
      for (const g of list) {
        if (!g || !g.b || !isTableStructureGfx(g) || !g.fill) continue;
        const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
        if (gw <= 6 || gh <= 6) continue;
        const fRgb = g.rgb || g.item?.fillRgb;
        if (!fRgb || fRgb.length < 3) continue;
        if (cx >= g.b.x0 - 0.5 && cx <= g.b.x1 + 0.5 && cy >= g.b.y0 - 0.5 && cy <= g.b.y1 + 0.5) {
          const area = gw * gh;
          const col = fRgb.map((v) => Math.round(v));
          if (area < tblArea * 0.85) {
            if (area <= bestSpecA) { bestSpecA = area; bestSpecific = col; }
          } else {
            bestBackdrop = col;
          }
        }
      }
      return bestSpecific || bestBackdrop;
    };
    origPalette.cellFills = rowSlots.map((rSlot) => {
      const cy = (rSlot.srcTop + rSlot.srcBot) * 0.5;
      return colSlots.map((cSlot) => {
        const cx = (cSlot.srcLeft + cSlot.srcRight) * 0.5;
        return sampleCellFill(tblItems, cx, cy) || sampleCellFill(areaItems, cx, cy);
      });
    });
  }
  const initialTotalTableHUi = rowSlots.reduce((acc, sl) => acc + sl.slotHUi, 0); T.initialTotalTableHUi = initialTotalTableHUi;
  const initialTotalTableWUi = colSlots.reduce((acc, sl) => acc + sl.slotWUi, 0); T.initialTotalTableWUi = initialTotalTableWUi;
  const initialTableLeftUi = tableLeftUi0; T.initialTableLeftUi = initialTableLeftUi;
  const initialTableTopUi = tableTopUi0; T.initialTableTopUi = initialTableTopUi;

  const anchorCenterUiX = tableLeftUi0 + initialTotalTableWUi * 0.5; T.anchorCenterUiX = anchorCenterUiX;

  const aboveTableObjs = objs.filter((x) => !x.deleted && x._base && !x._isSideDeco
    && !tableGridObjs.includes(x) && !outerDialogueObjs.includes(x) && !innerTableDecos.includes(x)
    && !(x.cell && x.cell.col != null) && !colSecs.some((s) => s.o === x)
    && (x._base.y + x._base.h) <= initialTableTopUi + 4
    && Math.min(x._base.x + x._base.w, tableLeftUi0 + initialTotalTableWUi) > Math.max(x._base.x, tableLeftUi0) + 2);
  for (const ab of aboveTableObjs) ab._origGapToTable = Math.max(4, initialTableTopUi - (ab._base.y + ab._base.h));
  T.aboveTableObjs = aboveTableObjs;
  const leftOfTableObjs = objs.filter((x) => !x.deleted && x._base && !x._isSideDeco
    && !tableGridObjs.includes(x) && !outerDialogueObjs.includes(x) && !innerTableDecos.includes(x)
    && !aboveTableObjs.includes(x) && !belowTableObjs.includes(x)
    && !(x.cell && x.cell.col != null) && !colSecs.some((s) => s.o === x)
    && (x._base.x + x._base.w) <= initialTableLeftUi + 4
    && Math.min(x._base.y + x._base.h, initialTableTopUi + initialTotalTableHUi) > Math.max(x._base.y, initialTableTopUi - 6));
  for (const lo of leftOfTableObjs) {
    lo._baseXOnOpen = lo._base.x;
    lo._baseYOnOpen = lo._base.y;
    lo._origGapLeftOfTable = Math.max(2, initialTableLeftUi - (lo._base.x + lo._base.w));
  }
  T.leftOfTableObjs = leftOfTableObjs;
  T.outerDialogueObjs = outerDialogueObjs;
  for (const ou of outerDialogueObjs) {
    ou._origEnclosesTable = (ou._base.y + ou._base.h) >= (initialTableTopUi + initialTotalTableHUi - 16);
    ou._origPadBelowTable = Math.max(6, (ou._base.y + ou._base.h) - (initialTableTopUi + initialTotalTableHUi));
  }
  const initColLefts = [];
  let accCx = initialTableLeftUi;
  for (let c = 0; c < colSlots.length; c++) { initColLefts.push(accCx); accCx += colSlots[c].slotWUi; }
  const initRowTops = [];
  let accRy = initialTableTopUi;
  for (let r = 0; r < rowSlots.length; r++) { initRowTops.push(accRy); accRy += rowSlots[r].slotHUi; }
  for (const x of innerTableDecos) {
    x._baseXOnOpen = x.x;
    x._baseYOnOpen = x.y;
    const dcx = x.x + x.w * 0.5, dcy = x.y + x.h * 0.5;
    let ac = -1, ar = -1;
    for (let c = 0; c < colSlots.length; c++) {
      if (dcx >= initColLefts[c] - 2 && dcx <= initColLefts[c] + colSlots[c].slotWUi + 2 && x.w <= colSlots[c].slotWUi + 8) { ac = c; break; }
    }
    for (let r = 0; r < rowSlots.length; r++) {
      if (dcy >= initRowTops[r] - 2 && dcy <= initRowTops[r] + rowSlots[r].slotHUi + 2 && x.h <= rowSlots[r].slotHUi + 8) { ar = r; break; }
    }
    if (ac >= 0 && ar >= 0) {
      x._cellCol = ac;
      x._cellRow = ar;
      x._cellOffX = x.x - initColLefts[ac];
      x._cellOffY = x.y - initRowTops[ar];
    }
  }
  for (const tObj of sideTapeDecos) tObj._baseYOnOpen = tObj.y;

  const pageW = (ctx && ctx.page && ctx.page.w) || (an && an.geo && an.geo.width) || 595;
  T.pageW = pageW;
  const sideMarginPt = Math.min(52, Math.max(28, Math.round(pageW * 0.085)));
  const tblBeyondMargin = initialTableLeftUi < sideMarginPt - 1 || (initialTableLeftUi + initialTotalTableWUi) > pageW - sideMarginPt + 1;
  const minPageUiX = tblBeyondMargin ? 8 : sideMarginPt; T.minPageUiX = minPageUiX;
  const maxPageUiX = tblBeyondMargin ? (pageW - 8) : (pageW - sideMarginPt); T.maxPageUiX = maxPageUiX;
  const maxAllowedTableWUi = Math.max(160, maxPageUiX - minPageUiX); T.maxAllowedTableWUi = maxAllowedTableWUi;
  const spanOf = (list, get) => ({ l: Math.min(...list.map((x) => get(x).x)), r: Math.max(...list.map((x) => get(x).x + get(x).w)) });
  const refNonTableSecs = nonTableSecs.filter((s) => !leftOfTableObjs.includes(s.o));
  let refSpan;
  if (outerDialogueObjs.length) refSpan = spanOf(outerDialogueObjs, (o) => o._base);
  else if (aboveTableObjs.length) refSpan = spanOf(aboveTableObjs, (o) => o._base);
  else if (refNonTableSecs.length) refSpan = spanOf(refNonTableSecs, (s) => s.o._base);
  else refSpan = { l: minPageUiX, r: maxPageUiX };
  T.expandMode = (leftOfTableObjs.length && !outerDialogueObjs.length)
    ? 'right'
    : classifyTableExpandMode({ initLeft: initialTableLeftUi, initW: initialTotalTableWUi, refL: refSpan.l, refR: refSpan.r });
}

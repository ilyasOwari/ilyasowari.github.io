// Universal procedural vector table engine, bilateral 1.7cm margin expansion & live cell fill
import { isChoiceOptionToken } from '../../../engines/text/checkBoxOps.js';
import { setupTableGrid } from './aeTableGrid.js';
import { setupTableOps } from './aeTableOps.js';
import { setupTableSnap } from './aeTableSnap.js';
import { setupTableChrome } from './aeTableChrome.js';
import { setupTableProps } from './aeTableProps.js';

export function setupAeTable(st) {
  const T = {}; // shared table state (see aeTableGrid.js, aeTableOps.js, aeTableChrome.js, aeTableProps.js)
  const {
    an, ctx, doc, stage, guides, objs, sections, allEds, nonBadgeEds,
    savedColOffsets, scaleOf, isUnit, partOf,
    place, render, wireObjEl, makeSectionEditor, cloneParas,
    commitSnap, flushTextSync, touchedTextObjs,
  } = st;
  Object.assign(T, {
    st, an, ctx, doc, stage, guides, objs, sections, allEds, nonBadgeEds, savedColOffsets, scaleOf, isUnit,
    partOf, place, render, wireObjEl, makeSectionEditor, cloneParas, commitSnap, flushTextSync,
    touchedTextObjs,
    getActiveEd: () => st.focusedEd || st.lastEditTarget,
    getMultiRanges: () => st.multiRanges || [],
    holdSnaps: (on) => { st.snapHold = !!on; },
    onCleanup: (fn) => { (st.cleanups ||= []).push(fn); },
  });

  const cellRows = [...doc.querySelectorAll('.te-row.te-cells')].filter((r) => r.querySelectorAll('.te-cell[data-col]').length >= 2); T.cellRows = cellRows;
  T.colOffsets = [];
  T.syncColTable = () => {};
  T.syncColUi = () => {};

  const colSecsPre = sections.filter((s) => s.model && s.model.cell && s.model.cell.col != null && !s.o.deleted);
  const choiceLikeCount = colSecsPre.filter((s) => isChoiceOptionToken(s.model.text)).length;
  const isChoiceOptionGrid = colSecsPre.length >= 4 && (choiceLikeCount / colSecsPre.length) >= 0.6;
  const preColCount = colSecsPre.length ? Math.max(...colSecsPre.map((s) => s.model.cell.col)) + 1 : 0;
  const preIsSpanGrid = cellRows.length === 1 && cellRows[0].classList.contains('te-grid-span');
  const preRowCount = preIsSpanGrid
    ? (colSecsPre.length ? Math.max(...colSecsPre.map((s) => (s.model.cell.gridRow ?? s.model.cell.row ?? 0) + (s.model.cell.rowSpan || 1) - 1)) + 1 : 1)
    : cellRows.length;
  // fix154: a real table requires at least 2x2 cells (single-row 1xN blocks are never tables)
  // and must not have non-table sibling rows sandwiched inside or floating on its exact Y band.
  let hasTableBandConflict = false;
  if (cellRows.length >= 2) {
    const allDocRows = [...doc.querySelectorAll('.te-row')];
    const firstIdx = allDocRows.indexOf(cellRows[0]), lastIdx = allDocRows.indexOf(cellRows[cellRows.length - 1]);
    if (firstIdx >= 0 && lastIdx > firstIdx) {
      for (let ri = firstIdx + 1; ri < lastIdx; ri++) {
        if (!cellRows.includes(allDocRows[ri])) { hasTableBandConflict = true; break; }
      }
    }
  }
  if (!hasTableBandConflict && colSecsPre.length >= 2) {
    const colSet = new Set(colSecsPre);
    const tblTop = Math.min(...colSecsPre.map((s) => s.y));
    const tblBot = Math.max(...colSecsPre.map((s) => s.y + Math.max(10, (s.o && s.o.h) || 14)));
    const tblLeft = Math.min(...colSecsPre.map((s) => s.x));
    const tblRight = Math.max(...colSecsPre.map((s) => s.x + Math.max(10, (s.o && s.o.w) || 20)));
    hasTableBandConflict = sections.some((s) => {
      if (!s || s.badge || colSet.has(s) || (s.o && s.o.deleted)) return false;
      const sy0 = s.y, sy1 = sy0 + Math.max(10, (s.o && s.o.h) || 14);
      const sx0 = s.x, sx1 = sx0 + Math.max(10, (s.o && s.o.w) || 20);
      const vOv = Math.min(sy1, tblBot) - Math.max(sy0, tblTop);
      const beside = sx0 >= tblRight - 6 || sx1 <= tblLeft + 6;
      return vOv >= 8 && beside;
    });
  }
  const isValidTable = !!(cellRows.length && !isChoiceOptionGrid && preRowCount >= 2 && preColCount >= 2 && !hasTableBandConflict);
  if (isValidTable) {
    const colSecs = colSecsPre; T.colSecs = colSecs;
    T.colCount = preColCount;
    T.isSpanGrid = preIsSpanGrid;
    T.rowCount = preRowCount;
    T.rowIdxOf = (s) => (T.isSpanGrid ? (s?.model?.cell?.gridRow ?? s?.model?.cell?.row ?? 0) : cellRows.indexOf(s?.rowEl));
    T.secsInRow = (r) => colSecs.filter((s) => T.rowIdxOf(s) === r && !s.o.deleted);
    const rowCols = cellRows.map((r) => [...r.querySelectorAll('.te-cell[data-col]')].map((el) => Number(el.dataset.col)).sort((a, b) => a - b));
    const expectedCols = Array.from({ length: T.colCount }, (_, i) => i).join(',');
    const uniformRows = rowCols.length > 0 && rowCols.every((cols) => cols.length === T.colCount && cols.join(',') === expectedCols);
    const firstRowY = colSecs.filter((s) => s.rowEl === cellRows[0]).reduce((m, s) => Math.min(m, s.y), Infinity);
    const hasSpanningHeader = sections.some((s) => !s.badge && !colSecs.includes(s) && !s.o.deleted
      && s.y < firstRowY - 2 && firstRowY - s.y < 48
      && s.o._encBox && colSecs[0]?.o?._encBox && s.o._encBox === colSecs[0].o._encBox);
    const hasSpans = colSecs.some((s) => {
      const mc = s.model?.cell || s.o?.cell;
      return mc && ((mc.rowSpan || 1) > 1 || (mc.colSpan || 1) > 1 || !!mc.irregular);
    });
    const hasImageTable = objs.some((o) => !o.deleted && (o.imageTableBg || o.imageTableCell || (o.cell && o.cell.irregular)));
    T.isIrregularTable = !uniformRows || hasSpanningHeader || hasSpans || hasImageTable;
    T.isImageTable = hasImageTable || T.isIrregularTable;
    setupTableGrid(T);
    setupTableOps(T);
    setupTableSnap(T);
    setupTableChrome(T);
    setupTableProps(T);
  }
  st.colOffsets = T.colOffsets;
  st.syncColTable = T.syncColTable;
  st.syncColUi = T.syncColUi;
  st.captureTableSnap = T.captureTableSnap;
  st.restoreTableSnap = T.restoreTableSnap;
  st.hasTable = isValidTable;
  st.isIrregularTable = !!T.isIrregularTable;
  st.isImageTable = !!T.isImageTable;
  st.tableColCount = T.colCount || 0;
  st.tablePropsEl = T.propsEl || null;
  st.onTableFocusChange = T.syncPropsUi || null;
  st.clearTableStyle = T.clearTableStyle || null;
  st.normalizeTableStyle = T.normalizeTableStyle || null;
  st.applyHAlign = T.applyHAlign || null;
  st.applyVAlign = T.applyVAlign || null;
  st.getAlignState = T.getAlignState || null;
  st.getTableSelectedHandle = () => T.selectedHandle || null;
}
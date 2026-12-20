// Symmetric >=2x2 non-table grid detector and live promotion to Düzenle table editor.
import { h } from '../../common/dom.js';
import { isChoiceOptionToken } from '../../../engines/text/checkBoxOps.js';

function secCenterX(s) {
  const w = (s.o && s.o.w) || 40;
  return s.x + w * 0.5;
}

function secCenterY(s) {
  const h0 = Number.isFinite(s._h) ? s._h : ((s.o && s.o.h) || 14);
  return s.y + h0 * 0.5;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[s.length >> 1];
}

export function detectSymmetricGrid(sections) {
  const cands = (sections || []).filter((s) => (
    s && !s.badge && !s.cellDeleted && s.o && !s.o.deleted && !(s.model && s.model.cell)
  ));
  if (cands.length < 4) return null;

  const sorted = cands.slice().sort((a, b) => secCenterY(a) - secCenterY(b) || a.x - b.x);
  const bands = [];
  for (const s of sorted) {
    const cy = secCenterY(s);
    const last = bands[bands.length - 1];
    if (last && Math.abs(cy - last.cy) <= 10) {
      last.items.push(s);
      last.cy = last.items.reduce((acc, x) => acc + secCenterY(x), 0) / last.items.length;
    } else {
      bands.push({ cy, items: [s] });
    }
  }
  for (const b of bands) b.items.sort((a, b2) => a.x - b2.x);

  const validBlock = (run) => {
    if (run.length < 2) return false;
    const nCols = run[0].items.length;
    if (nCols < 2) return false;
    const allSecs = run.flatMap((r) => r.items);
    const choiceCnt = allSecs.filter((s) => isChoiceOptionToken(s.model && s.model.text)).length;
    if (choiceCnt / allSecs.length >= 0.6) return false;
    for (let c = 0; c < nCols; c++) {
      const xs = run.map((r) => secCenterX(r.items[c]));
      const med = median(xs);
      if (xs.some((x) => Math.abs(x - med) > 32)) return false;
    }
    return true;
  };

  let best = null;
  for (let i = 0; i < bands.length; i++) {
    const nCols = bands[i].items.length;
    if (nCols < 2) continue;
    let j = i + 1;
    while (j < bands.length && bands[j].items.length === nCols) j++;
    const run = bands.slice(i, j);
    if (validBlock(run) && (!best || run.length > best.rows.length)) {
      best = { rows: run.map((r) => r.items), cols: nCols, startRowIdx: i };
    }
    i = j - 1;
  }
  return best;
}

export function promoteGridToTable(st, grid, setupAeTable) {
  if (!st || !grid || !grid.rows || grid.rows.length < 2 || grid.cols < 2) return false;
  const { doc, rows, cols } = { doc: st.doc, rows: grid.rows, cols: grid.cols };
  const colLefts = [], colRights = [];
  for (let c = 0; c < cols; c++) {
    colLefts.push(Math.min(...rows.map((r) => r[c].x)));
    colRights.push(Math.max(...rows.map((r) => r[c].x + ((r[c].o && r[c].o.w) || 40))));
  }
  const colWidths = colLefts.map((l, c) => {
    const leftEdge = c === 0 ? l - 4 : (colRights[c - 1] + l) * 0.5;
    const rightEdge = c === cols - 1 ? colRights[c] + 4 : (colRights[c] + colLefts[c + 1]) * 0.5;
    return Math.max(36, Math.round(rightEdge - leftEdge));
  });

  const anchorNode = rows[0][0].rowEl || null;
  const oldRowEls = new Set(rows.flat().map((s) => s.rowEl).filter(Boolean));
  const newRows = [];

  rows.forEach((rowSecs, rIdx) => {
    const rowEl = h('div', { class: 'te-row te-cells', 'data-testid': 'te-cells' });
    rowSecs.forEach((s, cIdx) => {
      const cellMeta = { row: rIdx, gridRow: rIdx, col: cIdx, n: cols, colW: colWidths[cIdx] };
      if (s.model) s.model.cell = { ...cellMeta };
      if (s.o) {
        s.o.cell = { ...cellMeta };
        if (s.o._origPart) s.o._origPart.cell = { ...cellMeta };
      }
      if (s.ed && s.ed.el) {
        s.ed.el.classList.add('te-cell');
        s.ed.el.dataset.col = String(cIdx);
        s.ed.el.style.flex = `${colWidths[cIdx]} 1 0`;
        rowEl.append(s.ed.el);
      }
      s.rowEl = rowEl;
    });
    newRows.push(rowEl);
  });

  if (doc) {
    if (anchorNode && anchorNode.parentNode === doc) {
      for (const nr of newRows) doc.insertBefore(nr, anchorNode);
    } else {
      for (const nr of newRows) doc.append(nr);
    }
    for (const oldEl of oldRowEls) {
      if (oldEl && oldEl.parentNode === doc && !oldEl.children.length) oldEl.remove();
    }
  }

  setupAeTable(st);
  return !!st.hasTable;
}

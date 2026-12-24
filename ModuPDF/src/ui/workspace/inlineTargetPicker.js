// fix208 (t488u/t489u): page-level inline double-tap editing inside boxed multi-text blocks and real tables.
// Pure helpers: pick the text object / table cell under the tapped point, size the inline box,
// grow or shrink a table row after a cell edit, and hide only the edited text while editing.
import { glyphCentre, glyphRuns, runAttrs } from '../../engines/render/glyphGeom.js';

const isText = (o) => o && o.type === 'text' && !o.deleted;
export const isGridCell = (o) => isText(o) && !!o.cell && o.cell.gridRow != null;
const scOf = (o) => (o && o.dw ? (o.w / o.dw) : 1) || 1;
const objBox = (o) => ({ x0: o.x, y0: o.y, x1: o.x + o.w, y1: o.y + o.h });
const inside = (b, p, m = 0) => p.x >= b.x0 - m && p.x <= b.x1 + m && p.y >= b.y0 - m && p.y <= b.y1 + m;
const area = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);

export function isRealTable(block, objs) {
  void block;
  return (objs || []).filter(isGridCell).length >= 2;
}

// Pick the text object of a boxed block at `point` (page pt); null -> caller opens Düzenle.
export function pickTextObjectAt(objs, point) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const texts = (objs || []).filter(isText);
  const hits = texts.filter((o) => inside(objBox(o), point, 2));
  if (hits.length) return hits.sort((a, b) => area(objBox(a)) - area(objBox(b)))[0];
  let best = null, bd = 3;
  for (const o of texts) {
    const b = objBox(o);
    if (point.x < b.x0 - 2 || point.x > b.x1 + 2) continue;
    const d = point.y < b.y0 ? b.y0 - point.y : point.y - b.y1;
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

function frameOf(objs, cells) {
  // original (source) extents: a cell grown by an earlier edit may reach past the frame bottom
  const cx0 = Math.min(...cells.map((c) => c.src.x)), cy0 = Math.min(...cells.map((c) => c.src.y));
  const cx1 = Math.max(...cells.map((c) => c.src.x + c.src.w)), cy1 = Math.max(...cells.map((c) => c.src.y + c.src.h));
  const cands = (objs || []).filter((o) => o && !o.deleted && o.type !== 'text' && o.src
    && (o.imageTableBg || o.type === 'deco' || o.type === 'bg' || o.type === 'box')
    && o.src.x <= cx0 + 6 && o.src.y <= cy0 + 12 && o.src.x + o.src.w >= cx1 - 6 && o.src.y + o.src.h >= cy1 - 6);
  cands.sort((a, b) => (b.imageTableBg ? 1 : 0) - (a.imageTableBg ? 1 : 0) || (b.w * b.h) - (a.w * a.h));
  return cands[0] || null;
}

const cutsOf = (frame) => (frame && frame.edit && Array.isArray(frame.edit.cuts) ? frame.edit.cuts.filter((c) => c && !c.insert) : []);
// shift (source pt) applied by cuts above original source y
const shiftAt = (cuts, sy) => cuts.reduce((s, c) => s + ((c.delta || 0) && sy >= c.y1 - 0.01 ? c.delta : 0), 0);

// Source->page mapping of the table (from the frame when present, else from a cell).
function mapper(frame, cells) {
  const ref = frame || cells[0];
  const sc = scOf(ref);
  return { sc, ox: ref.x - ref.src.x * sc, oy: ref.y - ref.src.y * sc, ref };
}

// Grid geometry of a real table. Rows/cols are in ORIGINAL source pt (before inline row growth);
// `cuts` are the growths already applied by earlier inline edits.
export function tableGeometry(block, objs) {
  const cells = (objs || []).filter(isGridCell);
  if (cells.length < 2) return null;
  const frame = frameOf(objs, cells);
  const M = mapper(frame, cells);
  const cuts = cutsOf(frame);
  const origSrcY = (o) => o.src.y; // src stays the original source box; only x/y move
  const colKeys = [...new Set(cells.map((c) => c.cell.col))];
  const cols = colKeys.map((k) => {
    const cs = cells.filter((c) => c.cell.col === k);
    const sb = cs.map((c) => c.cell.slotBox).find(Boolean);
    if (sb) return { key: k, x0: sb.x0, x1: sb.x1 };
    const rights = cs.map((c) => c.cellRight).filter((v) => v > 0);
    const x1 = rights.length ? Math.max(...rights) : Math.max(...cs.map((c) => c.src.x + c.src.w)) + 3;
    const colW = cs.map((c) => c.cell.colW).find((v) => v > 0);
    const x0 = colW ? x1 - colW : Math.min(...cs.map((c) => c.src.x)) - 3;
    return { key: k, x0, x1 };
  }).sort((a, b) => a.x0 - b.x0);
  for (let i = 1; i < cols.length; i++) if (cols[i].x0 < cols[i - 1].x1 - 0.5 && cols[i].x0 > cols[i - 1].x0) cols[i - 1].x1 = cols[i].x0;

  const rowKeys = [...new Set(cells.map((c) => c.cell.gridRow))];
  let rows;
  if (cells.every((c) => c.cell.slotBox)) {
    rows = rowKeys.map((k) => {
      const cs = cells.filter((c) => c.cell.gridRow === k);
      return { key: k, y0: Math.min(...cs.map((c) => c.cell.slotBox.y0)), y1: Math.max(...cs.map((c) => c.cell.slotBox.y1)) };
    });
  } else {
    const info = rowKeys.map((k) => {
      const cs = cells.filter((c) => c.cell.gridRow === k);
      return { key: k, top: Math.min(...cs.map(origSrcY)), bot: Math.max(...cs.map((c) => origSrcY(c) + (c.src.h || c.dh))) };
    }).sort((a, b) => a.top - b.top);
    const fTop = frame ? frame.src.y : info[0].top - 4;
    const fBot = frame ? frame.src.y + frame.src.h : info[info.length - 1].bot + 4;
    rows = info.map((r, i) => ({
      key: r.key,
      y0: i === 0 ? Math.min(fTop, r.top) : (info[i - 1].bot + r.top) / 2,
      y1: i === info.length - 1 ? Math.max(fBot, r.bot) : (r.bot + info[i + 1].top) / 2,
    }));
  }
  rows.sort((a, b) => a.y0 - b.y0);
  return { cells, frame, cols, rows, cuts, M, origSrcY };
}

// The grid cell at `point` (page pt): { obj, row, col } or null (outside every cell / empty slot).
export function pickTableCellAt(block, objs, point) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const g = tableGeometry(block, objs);
  if (!g) return null;
  const { M, cuts } = g;
  const sx = (point.x - M.ox) / M.sc;
  const syCur = (point.y - M.oy) / M.sc;
  // undo earlier row growth: find original y
  let sy = syCur;
  for (let it = 0; it < 4; it++) sy = syCur - shiftAt(cuts, sy);
  const direct = g.cells.filter((o) => inside(objBox(o), point, 1)).sort((a, b) => area(objBox(a)) - area(objBox(b)))[0];
  const row = direct ? g.rows.find((r) => r.key === direct.cell.gridRow) : g.rows.find((r) => sy >= r.y0 - 0.5 && sy <= r.y1 + 0.5);
  const col = direct ? g.cols.find((c) => c.key === direct.cell.col) : g.cols.find((c) => sx >= c.x0 - 1 && sx <= c.x1 + 1);
  if (!row || !col) return null;
  const obj = direct || g.cells.find((o) => o.cell.gridRow === row.key && o.cell.col === col.key) || null;
  if (!obj) return null;
  return { obj, row, col, geom: g };
}

export function inlineBoxForText(o) {
  return { x: o.x, y: o.y, w: Math.max(8, o.w), h: Math.max(6, o.h) };
}

// Cell inline box (page pt): starts at the cell text, extends to the cell's inner right edge.
export function inlineBoxForCell(pick) {
  const o = pick.obj, sc = scOf(o);
  const colRightPage = o.x + (pick.col.x1 - o.src.x) * sc;
  const pad = Math.min(4, Math.max(1.5, (pick.col.x1 - pick.col.x0) * 0.03)) * sc;
  let right = colRightPage - pad;
  if (o.cellRight > 0) right = Math.max(right, o.x + (o.cellRight - o.src.x) * sc);
  right = Math.min(right, colRightPage - 0.5);
  right = Math.max(right, o.x + o.w);
  return { x: o.x, y: o.y, w: Math.max(12, right - o.x), h: Math.max(6, o.h) };
}

// After a cell edit changed its height: recompute each row's growth from its cells' text heights,
// stretch the original table artwork inside grown rows (cuts) and move rows / content below.
export function relayoutTableRows(block, objs) {
  const g = tableGeometry(block, objs);
  if (!g || !g.rows.length) return false;
  const { frame, cuts: prevCuts, M } = g;
  const extras = g.rows.map((r) => {
    const cs = g.cells.filter((c) => c.cell.gridRow === r.key);
    let extra = 0;
    for (const c of cs) {
      if (!c.edit && !c.addedText) continue;
      const baseH = c.src ? c.src.h : c.dh;
      const grow = c.dh - baseH;
      // a re-typeset cell box is ~1-1.5 pt taller than its source box even on one line
      if (grow > Math.max(3, baseH * 0.25)) {
        const bandH = r.y1 - r.y0;
        const topPad = Math.max(1.5, Math.min(5, c.src.y - r.y0));
        extra = Math.max(extra, grow, c.dh + topPad + 2.5 - bandH);
      }
    }
    return Math.max(0, extra);
  });
  const newCuts = [];
  g.rows.forEach((r, i) => {
    if (extras[i] <= 0.5) return;
    const h = r.y1 - r.y0;
    const strip = Math.max(1.5, Math.min(4, h * 0.25));
    const y1 = r.y1 - Math.max(1.5, Math.min(3, h * 0.15));
    newCuts.push({ y0: y1 - strip, y1, delta: Math.round(extras[i] * 100) / 100 });
  });
  for (const o of objs || []) {
    if (!o || o === frame || !o.src || o.deleted) continue;
    if (frame && (o.y + o.h < frame.y - 2 || o.y > frame.y + frame.h + 2)) continue;
    const osy = g.origSrcY(o);
    const d = (shiftAt(newCuts, osy + 0.5) - shiftAt(prevCuts, osy + 0.5)) * M.sc;
    if (Math.abs(d) > 0.01) o.y += d;
  }
  if (frame) {
    const total = newCuts.reduce((s, c) => s + c.delta, 0);
    const prevTotal = prevCuts.reduce((s, c) => s + (c.delta || 0), 0);
    if (Math.abs(total - prevTotal) > 0.01 || newCuts.length !== prevCuts.length) {
      const base = { ...(frame.edit || {}) };
      if (newCuts.length) {
        frame.edit = { ...base, removeGlyphs: base.removeGlyphs || [], runs: base.runs || [], cuts: newCuts, delta: total };
        frame.edit.inlineRowGrow = true;
      } else {
        delete base.cuts;
        if (base.inlineRowGrow) { base.delta = 0; delete base.inlineRowGrow; }
        frame.edit = Object.keys(base).length && (base.deltaX || base.delta || base.tableSpec || (base.runs && base.runs.length)) ? base : null;
      }
      const fsc = scOf(frame);
      frame.dh = frame.src.h + total;
      frame.h = frame.dh * fsc;
    }
  }
  return true;
}

// Hide only the glyphs inside `rect` (page pt) in the live glyph layers under `root`.
export function hideGlyphsInRect(root, rect) {
  const saved = [];
  if (!root || typeof root.querySelectorAll !== 'function' || !rect) return () => {};
  for (const svg of root.querySelectorAll('svg.glyph-text')) {
    const G = svg._glyphs;
    if (!G || !G.recs) continue;
    const box = { x0: rect.x, y0: rect.y, x1: rect.x + rect.w, y1: rect.y + rect.h };
    const keep = G.recs.filter((r) => !inside(box, glyphCentre(r, G.scale), 0.5));
    if (keep.length === G.recs.length) continue;
    saved.push([svg, svg.innerHTML]);
    const bx = G.box ? G.box.x : 0, by = G.box ? G.box.y : 0;
    svg.innerHTML = glyphRuns(keep, G.scale, bx, by).map((r) => `<path d="${r.d}" ${runAttrs(r)}/>`).join('');
  }
  return () => { for (const [svg, html] of saved) svg.innerHTML = html; };
}

// fix203 drops background-like deco/bg objects when a text is edited; inside a boxed block or table
// that artwork (box, panel, table frame) must stay. Mark it kept for this commit only.
export function protectBlockArtwork(objs) {
  const marked = [];
  for (const o of objs || []) {
    if (!o || o.deleted || (o.type !== 'deco' && o.type !== 'bg')) continue;
    if (o.diagram || o.imageTableBg || o.answerBar || o.rowRole) continue;
    o.rowRole = 'inlineKeep';
    marked.push(o);
  }
  return () => {
    for (const o of marked) {
      if (o.rowRole === 'inlineKeep') delete o.rowRole;
      for (const p of o._parts || []) if (p.rowRole === 'inlineKeep') delete p.rowRole;
    }
  };
}
export function clearInlineKeepRole(block) {
  for (const p of (block && block.parts) || []) if (p && p.rowRole === 'inlineKeep') delete p.rowRole;
}

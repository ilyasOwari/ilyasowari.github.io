// fix132 + fix133: Düzenle & ana sayfa "Tek hücre yap (N)" vs "Tek paragraf yap".
// Pure geometry, line-preserving merge, smart proximity guidance, contextual purple
// toolbar pill + floating pill, distant/intervening confirmation, and full undo.

import { t } from '../../../i18n/i18n.js';
import { icon } from '../../../../assets/icons/icons.js';
import { toast } from '../../common/toast.js';
import {
  computeMergedExtraLs,
  computePerParaLs,
  applyLsPerPara,
  modelParaSpans,
} from '../../../engines/text/mergeLineSpacing.js';

import { joinCellParas, joinCellsPreservingLines, joinCellsPreservingLinesWithMeta } from './aeJoinCells.js';
export { joinCellParas, joinCellsPreservingLines, joinCellsPreservingLinesWithMeta };

const num = (v, d = 0) => (Number.isFinite(v) ? v : d);

// Normalise a cell descriptor to a box { id, x0, y0, x1, y1, h, w }.
export function cellBox(c) {
  const x0 = num(c.x0, num(c.x)), y0 = num(c.y0, num(c.y));
  const x1 = Number.isFinite(c.x1) ? c.x1 : x0 + num(c.w);
  const y1 = Number.isFinite(c.y1) ? c.y1 : y0 + num(c.h);
  return { id: c.id, ref: c, x0, y0, x1, y1, w: Math.max(0, x1 - x0), h: Math.max(1, y1 - y0) };
}
const overlapLen = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

// Group cells into row bands sorted top-to-bottom, and left-to-right within each band.
export function readingOrderBands(cells) {
  const boxes = cells.map(cellBox);
  const byCy = boxes.slice().sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1) || a.x0 - b.x0);
  const bands = [];
  for (const b of byCy) {
    const cy = (b.y0 + b.y1) / 2;
    const band = bands.find((bd) => {
      const ov = overlapLen(b.y0, b.y1, bd.y0, bd.y1);
      if (!(ov >= Math.min(b.h, bd.minH) * 0.4 && Math.abs(cy - bd.cy) <= Math.max(b.h, bd.minH) * 0.6)) return false;
      // Two cells stacked vertically in the same column (overlapping X span, distinct Y centers)
      // belong to separate row bands, never joined onto a single horizontal line.
      return !bd.items.some((it) => {
        const xOv = overlapLen(b.x0, b.x1, it.x0, it.x1);
        const itCy = (it.y0 + it.y1) / 2;
        return xOv > Math.min(b.w, it.w) * 0.35 && Math.abs(cy - itCy) > Math.max(2, Math.min(b.h, it.h) * 0.25);
      });
    });
    if (band) {
      band.items.push(b);
      band.y0 = Math.min(band.y0, b.y0);
      band.y1 = Math.max(band.y1, b.y1);
      band.minH = Math.min(band.minH, b.h);
      band.cy = band.items.reduce((s, x) => s + (x.y0 + x.y1) / 2, 0) / band.items.length;
    } else {
      bands.push({ y0: b.y0, y1: b.y1, minH: b.h, cy, items: [b] });
    }
  }
  bands.sort((a, b) => a.y0 - b.y0);
  for (const bd of bands) bd.items.sort((a, b) => a.x0 - b.x0);
  return bands;
}

// Reading order: row bands top-to-bottom, left-to-right inside a band.
export function readingOrder(cells) {
  return readingOrderBands(cells).flatMap((bd) => bd.items);
}

// Horizontally allow at most 2 cells (current cell + 1 neighbour); vertically unlimited.
export function exceedsHorizontalMergeLimit(cells) {
  if (!Array.isArray(cells) || cells.length <= 2) return false;
  const bands = readingOrderBands(cells);
  if (bands.some((bd) => bd.items.length > 2)) return true;
  const cols = [];
  for (const b of bands.flatMap((bd) => bd.items).sort((a, c) => a.x0 - c.x0)) {
    const hit = cols.find((c) => overlapLen(b.x0, b.x1, c.x0, c.x1) > Math.min(b.w, c.x1 - c.x0) * 0.2 || Math.abs(b.x0 - c.x0) <= 24);
    if (hit) { hit.x0 = Math.min(hit.x0, b.x0); hit.x1 = Math.max(hit.x1, b.x1); }
    else cols.push({ x0: b.x0, x1: b.x1 });
  }
  return cols.length > 2;
}

// True when two cells are direct horizontal (same row) or vertical (same column) neighbours.
function pairAdjacent(a, b) {
  const refH = Math.max(10, Math.min(a.h, b.h));
  const yOv = overlapLen(a.y0, a.y1, b.y0, b.y1);
  const xGap = Math.max(b.x0 - a.x1, a.x0 - b.x1);
  if (yOv >= Math.min(a.h, b.h) * 0.4 && xGap <= Math.max(110, refH * 5.2)) return 'h';
  const xOv = overlapLen(a.x0, a.x1, b.x0, b.x1);
  const yGap = Math.max(b.y0 - a.y1, a.y0 - b.y1);
  const leftAligned = Math.abs(a.x0 - b.x0) <= Math.max(24, refH * 1.4);
  if ((xOv >= Math.min(a.w, b.w) * 0.25 || leftAligned) && yGap <= Math.max(38, refH * 2.2)) return 'v';
  return null;
}

// True when an unselected obstacle sits directly in the corridor between two paired cells.
function corridorBlocked(a, b, dir, obs) {
  const pad = 2;
  if (dir === 'h') {
    const left = a.x0 <= b.x0 ? a : b, right = left === a ? b : a;
    if (right.x0 <= left.x1 + 1) return false;
    const cy0 = Math.max(left.y0, right.y0) + pad, cy1 = Math.min(left.y1, right.y1) - pad;
    const cx0 = left.x1 - 1, cx1 = right.x0 + 1;
    return obs.some((o) => o.x1 > cx0 + 2 && o.x0 < cx1 - 2 && overlapLen(o.y0, o.y1, cy0, cy1) > Math.max(3, (cy1 - cy0) * 0.25));
  }
  const top = a.y0 <= b.y0 ? a : b, bot = top === a ? b : a;
  if (bot.y0 <= top.y1 + 1) return false;
  const cx0 = Math.max(top.x0, bot.x0) + pad, cx1 = Math.min(top.x1, bot.x1) - pad;
  const cy0 = top.y1 - 1, cy1 = bot.y0 + 1;
  return obs.some((o) => o.y1 > cy0 + 2 && o.y0 < cy1 - 2 && overlapLen(o.x0, o.x1, cx0, cx1) > Math.max(3, (cx1 - cx0) * 0.2));
}

/**
 * Check whether the selected text cells form one contiguous adjacent group with no
 * other text/image block sitting between them.
 */
export function areAdjacentTextCells(selectedCells, otherBlocks = []) {
  if (!Array.isArray(selectedCells) || selectedCells.length < 2) return { ok: false, reason: 'count' };
  const sel = selectedCells.map(cellBox);
  const selIds = new Set(sel.map((b) => b.id).filter((x) => x !== undefined));
  const obs = (otherBlocks || []).map(cellBox).filter((o) => !selIds.has(o.id) && o.w > 1 && o.h > 1);
  const n = sel.length;
  const adj = Array.from({ length: n }, () => []);
  let sawBlocked = false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dir = pairAdjacent(sel[i], sel[j]);
      if (!dir) continue;
      if (corridorBlocked(sel[i], sel[j], dir, obs)) { sawBlocked = true; continue; }
      adj[i].push(j); adj[j].push(i);
    }
  }
  const seen = new Set([0]);
  const q = [0];
  while (q.length) {
    const u = q.shift();
    for (const v of adj[u]) if (!seen.has(v)) { seen.add(v); q.push(v); }
  }
  if (seen.size < n) return { ok: false, reason: sawBlocked ? 'between' : 'gap' };
  const x0 = Math.min(...sel.map((b) => b.x0)), y0 = Math.min(...sel.map((b) => b.y0));
  const x1 = Math.max(...sel.map((b) => b.x1)), y1 = Math.max(...sel.map((b) => b.y1));
  const inside = obs.some((o) => {
    const ox = (o.x0 + o.x1) / 2, oy = (o.y0 + o.y1) / 2;
    return ox > x0 + 2 && ox < x1 - 2 && oy > y0 + 2 && oy < y1 - 2
      && overlapLen(o.x0, o.x1, x0, x1) > Math.min(o.w, 6)
      && overlapLen(o.y0, o.y1, y0, y1) > Math.min(o.h, 6);
  });
  if (inside) return { ok: false, reason: 'between' };
  return { ok: true, reason: null };
}

/**
 * Smart proximity classifier (<1 ms) for Ctrl/Shift+click visual guidance.
 * Returns nearbyIds (dashed highlight) and distantIds (softly dimmed, still clickable).
 */
export function classifyProximity(selectedCells, allCells, otherBlocks = []) {
  const sel = (selectedCells || []).map(cellBox);
  const selIds = new Set(sel.map((b) => b.id));
  const all = (allCells || []).map(cellBox);
  const obs = (otherBlocks || []).map(cellBox).filter((o) => !selIds.has(o.id) && o.w > 1 && o.h > 1);
  const nearbyIds = new Set();
  const distantIds = new Set();
  if (!sel.length) return { nearbyIds, distantIds, needsConfirm: false, reason: null };
  for (const c of all) {
    if (selIds.has(c.id)) continue;
    if (exceedsHorizontalMergeLimit([...sel, c])) { distantIds.add(c.id); continue; }
    const obsForC = obs.filter((o) => o.id !== c.id);
    const nearAny = sel.some((s) => {
      const dir = pairAdjacent(s, c);
      return dir && !corridorBlocked(s, c, dir, obsForC);
    });
    if (nearAny) nearbyIds.add(c.id);
    else distantIds.add(c.id);
  }
  const adjCheck = sel.length >= 2 ? areAdjacentTextCells(sel, obs) : { ok: true, reason: null };
  return { nearbyIds, distantIds, needsConfirm: sel.length >= 2 && !adjCheck.ok, reason: adjCheck.reason };
}

// Pure merge plan (fix132 single-paragraph API, preserved for backward compatibility).
export function mergeAdjacentTextCells(cells) {
  const ordered = readingOrder(cells);
  const primary = ordered[0];
  const x0 = Math.min(...ordered.map((b) => b.x0)), y0 = Math.min(...ordered.map((b) => b.y0));
  const x1 = Math.max(...ordered.map((b) => b.x1)), y1 = Math.max(...ordered.map((b) => b.y1));
  const para = joinCellParas(ordered.map((b) => (b.ref && b.ref.paras) || []));
  return {
    order: ordered.map((b) => b.id),
    primaryId: primary.id,
    secondaryIds: ordered.slice(1).map((b) => b.id),
    paras: [para],
    bbox: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
    origRects: ordered.map((b) => ({ id: b.id, x: b.x0, y: b.y0, w: b.w, h: b.h })),
  };
}

/**
 * fix133 "Tek hücre yap (N)" pure merge plan:
 * - Reading order (row bands top-to-bottom, left-to-right).
 * - Same-row cells joined with ' ', stacked cells joined with '\n' (separate paragraphs).
 * - Union bounding box (minX, minY, maxX, maxY).
 * - origRects contains ONLY each original cell's rect (background mask safety: never mask union bbox).
 */
export function mergeCellsIntoOneCell(cells) {
  const bands = readingOrderBands(cells);
  const ordered = bands.flatMap((bd) => bd.items);
  const primary = ordered[0];
  const x0 = Math.min(...ordered.map((b) => b.x0)), y0 = Math.min(...ordered.map((b) => b.y0));
  const x1 = Math.max(...ordered.map((b) => b.x1)), y1 = Math.max(...ordered.map((b) => b.y1));
  const { paras, paraMeta } = joinCellsPreservingLinesWithMeta(bands);
  return {
    order: ordered.map((b) => b.id),
    primaryId: primary.id,
    secondaryIds: ordered.slice(1).map((b) => b.id),
    paras,
    paraMeta,
    bands,
    bbox: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
    origRects: ordered.map((b) => ({ id: b.id, x: b.x0, y: b.y0, w: b.w, h: b.h })),
  };
}

// Clean single-line confirmation dialog for distant / intervening-block merges.
export function confirmMergeAction(message) {
  if (typeof document === 'undefined' || !document.body) return Promise.resolve(true);
  return new Promise((resolve) => {
    const prev = document.querySelector('.merge-confirm-backdrop');
    if (prev) prev.remove();
    const bd = document.createElement('div');
    bd.className = 'merge-confirm-backdrop';
    bd.dataset.testid = 'merge-cell-confirm';
    const card = document.createElement('div');
    card.className = 'merge-confirm-card';
    const txt = document.createElement('div');
    txt.className = 'merge-confirm-msg';
    txt.textContent = message;
    const acts = document.createElement('div');
    acts.className = 'merge-confirm-acts';
    const noBtn = document.createElement('button');
    noBtn.type = 'button';
    noBtn.className = 'btn';
    noBtn.dataset.testid = 'merge-confirm-no';
    noBtn.textContent = t('mergeCellConfirmNo');
    const yesBtn = document.createElement('button');
    yesBtn.type = 'button';
    yesBtn.className = 'btn merge-confirm-yes';
    yesBtn.dataset.testid = 'merge-confirm-yes';
    yesBtn.textContent = t('mergeCellConfirmYes');
    acts.append(noBtn, yesBtn);
    card.append(txt, acts);
    bd.append(card);
    const done = (ok) => {
      document.removeEventListener('keydown', onKey, true);
      bd.remove();
      resolve(ok);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
    };
    noBtn.onclick = () => done(false);
    yesBtn.onclick = () => done(true);
    bd.onclick = (e) => { if (e.target === bd) done(false); };
    document.addEventListener('keydown', onKey, true);
    document.body.append(bd);
    yesBtn.focus();
  });
}

// Snapshot helpers (used by undo history so widened layout areas & positions restore exactly).
export function snapMergeState(s) {
  const o = s.o || {};
  return {
    ar: s.model && s.model.area ? s.model.area.right : undefined,
    ab: s.model && s.model.area ? s.model.area.bottom : undefined,
    lb: s.model && s.model.area ? s.model.area.lastBaseline : undefined,
    ma: s.model && s.model._mergedArea ? { ...s.model._mergedArea } : null,
    bw: o.baseW, sx: o._ocrShiftX || 0, sy: o._ocrShiftY || 0,
    mx: s.model && s.model.area ? s.model.area.left : undefined,
    baseWh: o._base ? { w: o._base.w, h: o._base.h, dw: o._base.dw, dh: o._base.dh, sw: o._base.src && o._base.src.w, sh: o._base.src && o._base.src.h } : null,
    origWh: o._origPart && o._origPart.src ? { w: o._origPart.src.w, h: o._origPart.src.h } : null,
  };
}
export function restoreMergeState(s, m) {
  if (!s || !m) return;
  if (m.ar !== undefined && s.model && s.model.area && s.model.area.right !== m.ar) {
    s.model.area = { ...s.model.area, right: m.ar };
    if (s.model.partSrc && s.o && s.o.addedText) s.model.partSrc = { ...s.model.partSrc };
  }
  if (m.ab !== undefined && s.model && s.model.area && s.model.area.bottom !== m.ab) {
    s.model.area = { ...s.model.area, bottom: m.ab, ...(m.lb !== undefined ? { lastBaseline: m.lb } : {}) };
  }
  if (s.model) s.model._mergedArea = m.ma ? { ...m.ma } : null;
  if (s.o && m.baseWh && s.o._base) {
    s.o._base = {
      ...s.o._base,
      w: m.baseWh.w, h: m.baseWh.h, dw: m.baseWh.dw, dh: m.baseWh.dh,
      ...(s.o._base.src && m.baseWh.sw != null ? { src: { ...s.o._base.src, w: m.baseWh.sw, h: m.baseWh.sh } } : {}),
    };
  }
  if (s.o && m.origWh && s.o._origPart && s.o._origPart.src) {
    s.o._origPart.src = { ...s.o._origPart.src, w: m.origWh.w, h: m.origWh.h };
  }
  if (s.o && m.bw !== s.o.baseW && (m.bw !== undefined || s.o._adjMerged)) {
    if (m.bw === undefined) delete s.o.baseW; else s.o.baseW = m.bw;
  }
}

// ---------------- Düzenle wiring ----------------
const secVisible = (s) => s && s.ed && !s.badge && !s.cellDeleted && s.o && !s.o.deleted && !s.ed.el.hidden;

function secBox(s) {
  const o = s.o;
  const x = Number.isFinite(s.x) ? s.x : o.x;
  const y = Number.isFinite(s.y) ? s.y : o.y;
  const sameObjSecs = s._objSecCount || 1;
  const scW = o.w / (o.dw || o.w || 1);
  const scH = o.h / (o.dh || o.h || 1);
  const w = sameObjSecs > 1 && s.model && s.model.area ? Math.max(4, (s.model.area.right - s.model.area.left) * scW) : o.w;
  const modelH = (s.model && s.model.area && Number.isFinite(s.model.area.bottom) && Number.isFinite(s.model.area.top))
    ? Math.max(4, (s.model.area.bottom - s.model.area.top) * scH)
    : 0;
  const h = sameObjSecs > 1
    ? (Number.isFinite(s._h) && s._h > 0 ? s._h : (modelH > 0 ? modelH : (o.h || 1)))
    : Math.max(Number.isFinite(s._h) ? s._h : 0, o.h || 0, 1);
  const paras = s.ed.value();
  const rawSpans = s.model ? modelParaSpans(s.model, y, scH, x) : null;
  const paraSpans = rawSpans && rawSpans.length === paras.length ? rawSpans : undefined;
  const fontSize = ((s.model && s.model.lines && s.model.lines[0] && s.model.lines[0].size) || o.fontSize || 11) * scW;
  return { id: s._adjId, x, y, w: Math.max(1, w), h: Math.max(1, h), fontSize, paras, ...(paraSpans ? { paraSpans } : {}) };
}

export function setupAdjacentMerge(st, { joinParaBtn, syncSingle }) {
  const { sections, objs } = st;
  st.cellMultiSel = st.cellMultiSel || new Set();
  sections.forEach((s, i) => { if (!s._adjId) s._adjId = 'sec' + i + '_' + (s.o ? s.o.id : ''); });

  let stickyMode = false;

  const clearDomSel = () => {
    try { const sel = window.getSelection(); if (sel && sel.rangeCount) sel.removeAllRanges(); } catch { /* ignore */ }
  };

  // Horizontal floating bar right below the first selected cell: [ Tek hücre yap (N) | İptal ]
  const floatBar = document.createElement('div');
  floatBar.className = 'ae-merge-float-bar';
  floatBar.dataset.testid = 'ae-merge-cell-pill';
  floatBar.hidden = true;

  const goBtn = document.createElement('button');
  goBtn.type = 'button';
  goBtn.className = 'ae-merge-float-go';
  goBtn.dataset.testid = 'ae-merge-cell-go';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'ae-merge-float-cancel';
  cancelBtn.dataset.testid = 'ae-merge-cell-cancel';
  cancelBtn.textContent = t('mergeCellConfirmNo');

  floatBar.append(goBtn, cancelBtn);
  floatBar.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
  goBtn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (goBtn.disabled) return;
    merge().catch((err) => console.error(err));
  });
  cancelBtn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    exitStickyMode();
  });
  document.body.append(floatBar);

  const hideFloatBar = () => { floatBar.hidden = true; };

  const positionFloatBar = (selList) => {
    if (!selList || !selList.length || !st.textArea || !st.textArea.isConnected) { hideFloatBar(); return; }
    const n = selList.length;
    const ready = n >= 2;
    const label = t('mergeCellBtn').replace('{n}', String(n));
    goBtn.innerHTML = (ready ? icon('mergeCell', 'icon icon-sm') : '') + `<span>${label}</span>`;
    goBtn.disabled = !ready;
    goBtn.classList.toggle('is-ready', ready);
    goBtn.classList.toggle('is-waiting', !ready);
    goBtn.title = ready ? t('mergeCellHint') : t('mergeCellPickMore');
    cancelBtn.textContent = t('mergeCellConfirmNo');
    const modalFoot = st.foot || (st.textArea.closest && st.textArea.closest('.modal')?.querySelector(':scope > .modal-foot'));
    if (modalFoot) {
      if (floatBar.parentElement !== modalFoot) modalFoot.prepend(floatBar);
      floatBar.classList.add('is-docked');
      floatBar.style.left = '';
      floatBar.style.top = '';
      floatBar.hidden = false;
      return;
    }
    const first = selList[0];
    if (!first || !first.ed || !first.ed.el) { hideFloatBar(); return; }
    const r = first.ed.el.getBoundingClientRect();
    if (r.width <= 0 && r.height <= 0) { hideFloatBar(); return; }
    floatBar.classList.remove('is-docked');
    floatBar.hidden = false;
    const bw = floatBar.offsetWidth || 224;
    const bh = floatBar.offsetHeight || 34;
    const left = Math.max(12, Math.min(r.left, window.innerWidth - bw - 12));
    const belowTop = r.bottom + 6;
    const top = (belowTop + bh <= window.innerHeight - 12) ? belowTop : Math.max(12, r.top - bh - 6);
    floatBar.style.left = Math.round(left) + 'px';
    floatBar.style.top = Math.round(top) + 'px';
  };

  const selectedSections = () => {
    const live = sections.filter(secVisible);
    const stageObjs = st.multiSel && st.multiSel.size > 1 ? [...st.multiSel].filter((o) => o && !o.deleted) : [];
    if (stageObjs.length >= 2) {
      const textObjs = stageObjs.filter((o) => o.type === 'text');
      if (textObjs.length >= 2) return { list: live.filter((s) => textObjs.includes(s.o)), guiding: true };
      return { list: [], guiding: false };
    }
    const cells = [...st.cellMultiSel].filter((s) => live.includes(s));
    return { list: cells, guiding: cells.length >= 1 };
  };

  const obstacles = (sel) => {
    const selObjs = new Set(sel.map((s) => s.o));
    const out = [];
    for (const o of objs) {
      if (!o || o.deleted || selObjs.has(o) || o.ocrPatch || (o.el && o.el.hidden)) continue;
      if (o.type !== 'text' && o.type !== 'photo' && o.type !== 'img') continue;
      if (o.type === 'text' && !sections.some((s) => s.o === o && secVisible(s))) continue;
      out.push({ id: 'o_' + o.id, x: o.x, y: o.y, w: o.w, h: o.h });
    }
    return out;
  };

  const evaluate = () => {
    const live = sections.filter(secVisible);
    const counts = new Map();
    for (const s of live) counts.set(s.o, (counts.get(s.o) || 0) + 1);
    for (const s of live) s._objSecCount = counts.get(s.o);
    const { list, guiding } = selectedSections();
    const allCells = live.map(secBox);
    const selCells = list.map(secBox);
    const prox = guiding ? classifyProximity(selCells, allCells, obstacles(list)) : { nearbyIds: new Set(), distantIds: new Set(), needsConfirm: false, reason: null };
    if (list.length < 2) return { multi: false, guiding, list, prox };
    return { multi: true, ok: true, needsConfirm: prox.needsConfirm, reason: prox.reason, list, cells: selCells, prox };
  };

  const paint = () => {
    const ev = evaluate();
    const selSet = new Set(ev.list || []);
    for (const s of sections) {
      if (!s.ed || !s.ed.el) continue;
      const el = s.ed.el;
      const isSel = selSet.has(s);
      el.classList.toggle('te-cell-multisel', isSel);
      el.classList.toggle('te-cell-neighbor-hint', !isSel && ev.guiding && ev.prox.nearbyIds.has(s._adjId));
      el.classList.toggle('te-cell-distant-hint', !isSel && ev.guiding && ev.prox.distantIds.has(s._adjId));
    }
    return ev;
  };

  // Top-toolbar "Tek paragraf yap" button ALWAYS keeps its fixed label/icon/style.
  const sync = () => {
    const ev = paint();
    const mel = document.querySelector('.modal.ae'); if (mel) mel._adjacentMerge = st.adjacentMerge;
    if (stickyMode && !ev.list.length) stickyMode = false;
    if (stickyMode || ev.multi) {
      if (joinParaBtn) joinParaBtn.disabled = true;
      positionFloatBar(ev.list);
    } else {
      hideFloatBar();
      syncSingle();
    }
  };

  const exitStickyMode = () => {
    const wasActive = stickyMode || st.cellMultiSel.size > 0;
    stickyMode = false;
    st.cellMultiSel.clear();
    if (wasActive) sync();
    else hideFloatBar();
  };

  const merge = async ({ skipConfirm = false } = {}) => {
    const ev = evaluate();
    if (!ev.multi) return false;
    const cells = ev.list.map(secBox);
    if (exceedsHorizontalMergeLimit(cells)) {
      toast(t('mergeCellHorizLimit'));
      return false;
    }
    if (ev.needsConfirm && !skipConfirm) {
      const ok = await confirmMergeAction(t('mergeCellDistantConfirm'));
      if (!ok) return false;
    }
    st.flushTextSync && (await st.flushTextSync({ renderPreview: false }));
    const plan = mergeCellsIntoOneCell(cells);
    const byId = new Map(cells.map((c, i) => [c.id, ev.list[i]]));
    const prim = byId.get(plan.primaryId);
    const secs = plan.secondaryIds.map((id) => byId.get(id));
    st.commitSnap();
    const po = prim.o;
    const allSameObj = secs.every((s) => s.o === po);
    const dx = plan.bbox.x - (Number.isFinite(prim.x) ? prim.x : po.x);
    const dy = plan.bbox.y - (Number.isFinite(prim.y) ? prim.y : po.y);
    if (!allSameObj && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) {
      po.x += dx; po.y += dy;
      po._ocrShiftX = (po._ocrShiftX || 0) + dx;
      po._ocrShiftY = (po._ocrShiftY || 0) + dy;
    }
    if (prim.model && prim.model.area) {
      const sc = po.w / (po.dw || po.w || 1);
      const wantRight = prim.model.area.left + plan.bbox.w / sc;
      if (wantRight > prim.model.area.right) {
        prim.model.area = { ...prim.model.area, right: wantRight };
        if (po.addedText) po.baseW = Math.max(po.baseW || 0, plan.bbox.w / sc + 2);
      }
      prim.maxGrowX = Math.max(prim.maxGrowX || 0, 0);
      // fix137: stacked cells also need the union HEIGHT, otherwise Uygula squeezes
      // all merged lines into the first (one-line) cell's height and shrinks them.
      const a0 = prim.model.area;
      const unionBottom = a0.top + plan.bbox.h / sc;
      if (Number.isFinite(a0.top) && Number.isFinite(a0.bottom) && unionBottom > a0.bottom + 0.5) {
        const dBot = unionBottom - a0.bottom;
        prim.model.area = { ...a0, bottom: unionBottom, ...(Number.isFinite(a0.lastBaseline) ? { lastBaseline: a0.lastBaseline + dBot } : {}) };
      }
      prim.model._mergedArea = {
        right: prim.model.area.right,
        bottom: prim.model.area.bottom,
        ...(Number.isFinite(prim.model.area.lastBaseline) ? { lastBaseline: prim.model.area.lastBaseline } : {}),
      };
    }
    po._adjMerged = true;
    po._mergedOrigRects = plan.origRects;
    const scLs = (po.w / (po.dw || po.w || 1)) || 1;
    const baseStep = (prim.model && prim.model.area && prim.model.area.step) || ((po.fontSize || 11) * 1.25);
    const paraGap = (prim.model && prim.model.area && prim.model.area.paraGap) || 0;
    const perParaLs = computePerParaLs(plan.paraMeta, plan.bands, baseStep, paraGap, scLs);
    prim.ed.setParas(applyLsPerPara(plan.paras, perParaLs));
    prim.cellDeleted = false;
    for (const s of secs) {
      s.cellDeleted = true;
      if (!(s.model && s.model.cell)) s.ed.el.hidden = true;
      if ((s.model && s.model.cell) || s.o === po) s.ed.setParas([{ text: '', marker: false }]);
      const others = sections.filter((x) => x.o === s.o && x !== s && !x.cellDeleted);
      if (!others.length) {
        s.o.deleted = true;
        s.o._mergedDeleted = true;
        const patches = (s.o.ocrPatchObjs && s.o.ocrPatchObjs.length) ? s.o.ocrPatchObjs : (s.o.ocrPatchObj ? [s.o.ocrPatchObj] : []);
        for (const p of patches) { p.deleted = true; st.place(p); }
      }
      st.place(s.o);
      if (s.rowEl) {
        const anyVis = [...s.rowEl.children].some((ch) => !ch.hidden);
        s.rowEl.hidden = !anyVis;
      }
    }
    stickyMode = false;
    st.cellMultiSel.clear();
    if (st.multiSel) { st.multiSel.clear(); st.multiSel.add(po); }
    st.sel = po;
    if (st.syncMultiClasses) st.syncMultiClasses();
    st.place(po);
    // fix136: the merged cell must use the union width right away (as when Düzenle
    // is reopened): drop the compact OCR box when the union is wider than the
    // compact limit and widen the wrap wall to the union width.
    if (prim.ed && prim.ed.el) {
      const unionW = Math.max(plan.bbox.w, po.w || 0);
      const unionH = Math.max(plan.bbox.h, po.h || 0);
      const primW = Math.max(...cells.filter((c) => c.id === plan.primaryId).map((c) => c.w), 0);
      if (unionW > primW + 0.5 || unionW >= 290 || (plan.paras && plan.paras.length > 3)) prim.ed.el.classList.remove('te-compact-box');
      if (po.addedText) po.baseW = Math.max(po.baseW || 0, unionW);
      const bScW = (po._base && po._base.dw > 0 && po._base.w > 0) ? (po._base.w / po._base.dw) : ((po.dw > 0 && po.w > 0) ? (po.w / po.dw) : 1);
      const bScH = (po._base && po._base.dh > 0 && po._base.h > 0) ? (po._base.h / po._base.dh) : ((po.dh > 0 && po.h > 0) ? (po.h / po.dh) : 1);
      if (unionW > (po.w || 0) + 0.5) { po.w = unionW; po.dw = unionW / bScW; }
      if (unionH > (po.h || 0) + 0.5) { po.h = unionH; po.dh = unionH / bScH; }
      if (po._base) {
        const bw = Math.max(po._base.w || 0, unionW);
        const bh = Math.max(po._base.h || 0, unionH);
        po._base = {
          ...po._base,
          w: bw, h: bh, dw: bw / bScW, dh: bh / bScH,
          ...(po._base.src ? { src: { ...po._base.src, w: Math.max(po._base.src.w || 0, bw / bScW), h: Math.max(po._base.src.h || 0, bh / bScH) } } : {}),
        };
      }
      if (po._origPart && po._origPart.src) {
        po._origPart.src = {
          ...po._origPart.src,
          w: Math.max(po._origPart.src.w || 0, unionW / bScW),
          h: Math.max(po._origPart.src.h || 0, unionH / bScH),
        };
      }
    }
    await st.syncTextObj(po, { renderPreview: true });
    if (prim.ed && prim.ed.paper && prim.model && prim.model.area) {
      const pad = (() => { const cs = getComputedStyle(prim.ed.paper); return (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0); })();
      const inner = prim.ed.paper.clientWidth - pad;
      const wall = prim.ed.wallPx ? prim.ed.wallPx() : 0;
      if (inner > 0 && wall > 0 && wall < inner - 1 && prim.ed._sharedBlockW) prim.ed._sharedBlockW = Math.max(prim.ed._sharedBlockW, Math.min(inner, wall));
      if (prim.ed.applyWall) prim.ed.applyWall();
    }
    for (const s of secs) if (s.o !== po && !s.o.deleted) await st.syncTextObj(s.o, { renderPreview: true });
    st.syncLayout && st.syncLayout();
    st.drawHandles && st.drawHandles();
    st.syncButtons && st.syncButtons();
    st.commitSnap();
    sync();
    try { prim.ed.focusEnd && prim.ed.focusEnd(); } catch (e) { /* ignore */ }
    return true;
  };

  const findHitSection = (target) => {
    const host = target && target.closest && target.closest('.te-para, .te-paper, .te-editor, .te-cell');
    if (!host) return null;
    const s = sections.find((x) => x.ed && (x.ed.el === host || x.ed.el.contains(host)));
    return (s && secVisible(s)) ? s : null;
  };

  // Single Ctrl/Shift/Cmd + left-click enters sticky multi-select mode;
  // while active, plain left-clicks toggle cells and clicking empty space exits.
  const onAreaDown = (e) => {
    if (e.button !== 0) return;
    const s = findHitSection(e.target);
    if (!stickyMode) {
      if (!(e.shiftKey || e.ctrlKey || e.metaKey) || !s) return;
      e.preventDefault(); e.stopPropagation();
      stickyMode = true;
      if (document.activeElement && st.textArea.contains(document.activeElement)) {
        try { document.activeElement.blur(); } catch { /* ignore */ }
      }
      clearDomSel();
      st.cellMultiSel.add(s);
      if (st.multiSel && st.multiSel.size > 1) st.multiSel.clear();
      sync();
      return;
    }
    if (s) {
      e.preventDefault(); e.stopPropagation();
      clearDomSel();
      if (st.cellMultiSel.has(s)) {
        st.cellMultiSel.delete(s);
        if (!st.cellMultiSel.size) { exitStickyMode(); return; }
      } else {
        const cand = [...st.cellMultiSel, s].filter(secVisible).map(secBox);
        if (exceedsHorizontalMergeLimit(cand)) {
          toast(t('mergeCellHorizLimit'));
          return;
        }
        st.cellMultiSel.add(s);
      }
      sync();
      return;
    }
    exitStickyMode();
  };
  st.textArea.addEventListener('pointerdown', onAreaDown, true);
  const onAreaMouseDown = (e) => {
    if (e.button !== 0) return;
    if (!findHitSection(e.target)) return;
    if (stickyMode || e.shiftKey || e.ctrlKey || e.metaKey) { e.preventDefault(); clearDomSel(); }
  };
  st.textArea.addEventListener('mousedown', onAreaMouseDown, true);

  // Prevent browser word/text highlighting on mouseup/click while sticky mode is active
  const onAreaClick = (e) => {
    if (!stickyMode) return;
    const s = findHitSection(e.target);
    if (!s) return;
    e.preventDefault(); e.stopPropagation();
    clearDomSel();
  };
  st.textArea.addEventListener('click', onAreaClick, true);

  // Clicking outside text cells on empty modal space exits sticky mode
  const onDocDown = (e) => {
    if (!stickyMode || !st.textArea.isConnected) return;
    if (floatBar.contains(e.target) || st.textArea.contains(e.target)) return;
    if (e.target && e.target.closest && e.target.closest('.merge-confirm-backdrop')) return;
    exitStickyMode();
  };
  document.addEventListener('pointerdown', onDocDown, true);

  // Smart Esc: capture on window fires BEFORE modal.js's document capture listener,
  // so the first Esc closes ONLY sticky mode and keeps Düzenle open.
  const onWindowKey = (e) => {
    if (e.key !== 'Escape' || !stickyMode || !st.textArea.isConnected) return;
    if (document.querySelector('.merge-confirm-backdrop')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    e.stopPropagation();
    exitStickyMode();
  };
  window.addEventListener('keydown', onWindowKey, true);

  const onScroll = () => {
    const ev = evaluate();
    if (stickyMode || ev.multi) positionFloatBar(ev.list);
  };
  st.textArea.addEventListener('scroll', onScroll, { passive: true });

  // Auto-clean listeners & floating bar when Düzenle modal closes
  const mo = new MutationObserver(() => {
    if (!st.textArea.isConnected) {
      stickyMode = false;
      floatBar.remove();
      document.removeEventListener('pointerdown', onDocDown, true);
      window.removeEventListener('keydown', onWindowKey, true);
      mo.disconnect();
    }
  });
  mo.observe(document.body, { childList: true, subtree: true });

  const prevSync = st.syncButtons;
  st.syncButtons = (...a) => { const r = prevSync ? prevSync.apply(st, a) : undefined; sync(); return r; };
  st.syncJoinParaBtn = sync;
  st.adjacentMerge = { evaluate, merge, sync, clear: exitStickyMode, exitSticky: exitStickyMode, isSticky: () => stickyMode, floatPill: floatBar };
  sync();
}

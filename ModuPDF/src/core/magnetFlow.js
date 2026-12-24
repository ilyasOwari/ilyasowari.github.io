// Mıknatıs across pages: after something on a page got smaller or was deleted,
// rows from the top of the next page that now fit move up to the end of this
// page (same gap as the page's own rows), then the next page closes its gap and
// pulls from the page after it, and so on. Runs inside one history entry.
import * as ops from '../model/blockOps.js';
import { detach, newBlankPage } from './pageOps.js';

const flow = (page) => (page.blocks || []).filter((b) => !b.free && !ops.isPinned(page, b));

// the lowest point the page's own content originally reached (never grow past it)
function limitOf(page) {
  const init = page.initial && page.initial.blocks ? page.initial.blocks : [];
  const bots = init.filter((b) => !b.free && !ops.isPinned(page, b)).map((b) => ops.blockRect(b)).map((r) => r.y + r.h);
  const pins = (page.blocks || []).filter((b) => !b.free && ops.isPinned(page, b)).map(ops.blockRect).filter((r) => r.y > page.h * 0.6).map((r) => r.y - 4);
  let lim = bots.length ? Math.max(...bots) + 1 : page.h - 40;
  if (pins.length) lim = Math.min(lim, ...pins);
  return Math.min(lim, page.h - 12);
}
// usual vertical gap between rows on this page
function gapOf(page) {
  const rs = flow(page).map(ops.blockRect).sort((a, b) => a.y - b.y);
  const gs = [];
  for (let i = 1; i < rs.length; i++) { const g = rs[i].y - Math.max(...rs.slice(0, i).map((r) => r.y + r.h)); if (g > 0.5 && g < 60) gs.push(g); }
  if (!gs.length) return 10;
  gs.sort((a, b) => a - b);
  return Math.max(3, Math.min(30, gs[gs.length >> 1]));
}
// the highest point the page's own content originally started at
function topOf(page) {
  const init = page.initial && page.initial.blocks ? page.initial.blocks : [];
  const tops = init.filter((b) => !b.free && !ops.isPinned(page, b)).map((b) => ops.blockRect(b).y);
  return tops.length ? Math.min(...tops) : 36;
}
// the top row of a page: the first block plus everything overlapping its height
function topRow(page) {
  const fs = flow(page).map((b) => [b, ops.blockRect(b)]).sort((a, c) => a[1].y - c[1].y);
  if (!fs.length) return null;
  let y0 = fs[0][1].y, y1 = fs[0][1].y + fs[0][1].h;
  const row = [fs[0]];
  for (const it of fs.slice(1)) { if (it[1].y < y1 - 1) { row.push(it); y1 = Math.max(y1, it[1].y + it[1].h); } }
  return { blocks: row.map((x) => x[0]), y0, y1 };
}

function pullUpPair(s, pg, nx, onTouch) {
  onTouch(pg); onTouch(nx); s.ensurePage(pg); s.ensurePage(nx);
  if (pg.w !== nx.w) return false;
  const lim = limitOf(pg), gap = gapOf(pg), nxTop0 = topOf(nx);
  let moved = false;
  for (let guard = 0; guard < 60; guard++) {
    const row = topRow(nx);
    if (!row) break;
    const extraTop = Math.max(0, row.y0 - nxTop0);
    const own = flow(pg).map(ops.blockRect);
    const bottom = own.length ? Math.max(...own.map((r) => r.y + r.h)) : 36;
    const y = bottom + (own.length ? gap : 0) + (extraTop > 30 ? extraTop : 0);
    const dy = y - row.y0;
    if (y + (row.y1 - row.y0) > lim) break;
    // must not land on anything already on this page
    const ids = new Set(row.blocks.map((b) => b.id));
    if (row.blocks.some((b) => ops.collides(pg, b, { x: b.x, y: b.y + dy, s: b.s }, ids))) break;
    detach(nx, row.blocks);
    row.blocks.forEach((b) => { b.y += dy; pg.blocks.push(b); });
    // the next page closes the hole at its top (its own gaps stay the same)
    ops.closeGap(nx, { x: 0, y: row.y0, w: nx.w, h: row.y1 - row.y0 }, Infinity, row.y0);
    moved = true;
  }
  return moved;
}

export function cascadeUp(s, startPage, onTouch = () => {}) {
  let i = s.pages.indexOf(startPage);
  let movedAny = false;
  for (; i >= 0 && i < s.pages.length - 1; i++) {
    if (!pullUpPair(s, s.pages[i], s.pages[i + 1], onTouch)) break;
    movedAny = true;
  }
  return movedAny;
}

export function cascadeUpAll(s, onTouch = () => {}) {
  let movedAny = false;
  for (let i = 0; i < s.pages.length - 1; i++) {
    if (pullUpPair(s, s.pages[i], s.pages[i + 1], onTouch)) movedAny = true;
  }
  return movedAny;
}

const isPageChrome = (pg, b) => {
  if (!b) return true;
  if (b._ghostBg || b._outerFrame || b._watermark || b._cleanBg) return true;
  const r = ops.blockRect(b);
  return (r.y > pg.h * 0.9 && r.h < pg.h * 0.07) || (r.y + r.h < pg.h * 0.06);
};

// Moves blocks overflowing past the bottom of `startPage` (or at/below `spillCutY`)
// onto an auto-created blank spill page immediately after it (never touching
// original PDF pages). Preserves exact horizontal and relative vertical layout
// with an A4-appropriate top margin.
export function cascadeDown(s, startPage, onTouch = () => {}, { usePageBottom = false, spillCutY = null, excludeIds = null, _depth = 0 } = {}) {
  if (_depth > 10) return false;
  const i = s.pages.indexOf(startPage);
  if (i < 0) return false;
  const pg = s.pages[i];
  onTouch(pg); s.ensurePage(pg);
  const excl = new Set(excludeIds || []);
  const pins = (pg.blocks || []).filter((b) => !b.free && ops.isPinned(pageOrPg(pg), b)).map(ops.blockRect).filter((r) => r.y > pg.h * 0.6).map((r) => r.y - 4);
  const pageLim = Math.min(pg.h - 12, ...(pins.length ? pins : [pg.h - 12]));
  const lim = usePageBottom ? pageLim : limitOf(pg);
  let over;
  if (spillCutY != null) {
    over = (pg.blocks || []).filter((b) => {
      if (excl.has(b.id) || isPageChrome(pg, b)) return false;
      const r = ops.blockRect(b);
      return r.y >= spillCutY - 2 || (r.y + r.h * 0.5 >= spillCutY && r.y > spillCutY - 24);
    });
  } else {
    const initOver = flow(pg).filter((b) => !excl.has(b.id) && ops.blockRect(b).y + ops.blockRect(b).h > lim + 0.5);
    if (!initOver.length) return false;
    const cutY = Math.min(...initOver.map((b) => ops.blockRect(b).y));
    over = (pg.blocks || []).filter((b) => {
      if (excl.has(b.id) || isPageChrome(pg, b)) return false;
      const r = ops.blockRect(b);
      return r.y >= cutY - 2 || (r.y + r.h * 0.5 >= cutY && r.y > cutY - 24);
    });
  }
  if (!over.length) return false;
  const overSet = new Set(over.map((b) => b.id));
  const links = new Set(over.map((b) => b._link).filter(Boolean));
  if (links.size) {
    for (const b of pg.blocks || []) {
      if (!overSet.has(b.id) && !excl.has(b.id) && !isPageChrome(pg, b) && b._link && links.has(b._link)) {
        over.push(b);
        overSet.add(b.id);
      }
    }
  }
  over.sort((a, b) => ops.blockRect(a).y - ops.blockRect(b).y);
  const existingNext = s.pages[i + 1];
  const canReuseSpill = !!(existingNext && existingNext.srcIndex === null && existingNext.w === pg.w
    && Array.isArray(existingNext.blocks) && (existingNext.blocks.length === 0 || existingNext._spillPage === true));
  let nx;
  if (canReuseSpill) {
    nx = existingNext;
  } else {
    nx = newBlankPage(s, pg);
    nx._spillPage = true;
    s.pages.splice(i + 1, 0, nx);
  }
  onTouch(nx); s.ensurePage(nx);
  nx._spillPage = true;
  const topO = Math.min(...over.map((b) => ops.blockRect(b).y));
  const botO = Math.max(...over.map((b) => { const r = ops.blockRect(b); return r.y + r.h; }));
  const inH = Math.max(0, botO - topO);
  const origTop = topOf(pg);
  const mTop = Math.max(54, Math.min(72, Number.isFinite(origTop) ? origTop : 56));
  const existingFlow = (nx.blocks || []).filter((b) => !isPageChrome(nx, b));
  if (existingFlow.length) {
    const gap = Math.max(10, gapOf(pg));
    const exTop = Math.min(...existingFlow.map((b) => ops.blockRect(b).y));
    const shiftDown = Math.max(0, (mTop + inH + gap) - exTop);
    if (shiftDown > 0.5) {
      for (const eb of existingFlow) eb.y += shiftDown;
    }
  }
  detach(pg, over).forEach((b) => { b.y = (b.y - topO) + mTop; nx.blocks.push(b); });
  // Only spill further if this auto-created spill page itself now ran out of space
  const nxLim = nx.h - 12;
  if (flow(nx).some((b) => { const r = ops.blockRect(b); return r.y + r.h > nxLim + 0.5; })) {
    cascadeDown(s, nx, onTouch, { usePageBottom: true, _depth: _depth + 1 });
  }
  return true;
}
function pageOrPg(pg) { return pg; }

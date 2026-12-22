// Universal 1 / 2 / 3-column page layout detector (explicit dividers + whitespace corridors).
import { blockRect } from '../model/blockOps.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const vSpan = (arr) => (arr.length ? [Math.min(...arr.map((b) => b.y0)), Math.max(...arr.map((b) => b.y1))] : [0, 0]);
const spanOv = (a, b) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));

function mergeDividers(rawDividers, pageW, pageH) {
  const raw = (rawDividers || [])
    .filter((d) => d && (d.x1 - d.x0) <= 6 && (d.y1 - d.y0) >= pageH * 0.35)
    .map((d) => ({ x0: d.x0, x1: d.x1, y0: d.y0, y1: d.y1, mid: (d.x0 + d.x1) * 0.5 }))
    .filter((d) => d.mid >= pageW * 0.22 && d.mid <= pageW * 0.78)
    .sort((a, b) => a.mid - b.mid);
  const out = [];
  for (const d of raw) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(d.mid - prev.mid) <= 8) {
      prev.x0 = Math.min(prev.x0, d.x0);
      prev.x1 = Math.max(prev.x1, d.x1);
      prev.y0 = Math.min(prev.y0, d.y0);
      prev.y1 = Math.max(prev.y1, d.y1);
      prev.mid = (prev.x0 + prev.x1) * 0.5;
    } else {
      out.push({ ...d });
    }
  }
  return out;
}

function buildColumns(gutters, groups, pageW) {
  const first = groups[0];
  const last = groups[groups.length - 1];
  const rawL = first.length ? Math.min(...first.map((b) => b.x0)) : 28;
  const rawR = last.length ? pageW - Math.max(...last.map((b) => b.x1)) : 28;
  let mL = clamp(rawL, 14, 72);
  let mR = clamp(rawR, 14, 72);
  if (Math.abs(mL - mR) <= 24) {
    const sym = Math.min(mL, mR);
    mL = sym;
    mR = sym;
  }
  const columns = [];
  let prevX = mL;
  for (const g of gutters) {
    columns.push({ x0: prevX, x1: Math.max(prevX + 20, g.x0) });
    prevX = g.x1;
  }
  columns.push({ x0: prevX, x1: Math.max(prevX + 20, pageW - mR) });
  return { count: columns.length, gutters, columns };
}

function makeDividerGutter(d, leftBoxes, rightBoxes) {
  const maxL = leftBoxes.length ? Math.max(...leftBoxes.map((b) => b.x1)) : d.x0;
  const minR = rightBoxes.length ? Math.min(...rightBoxes.map((b) => b.x0)) : d.x1;
  let x0 = Math.min(d.x0, maxL);
  let x1 = Math.max(d.x1, minR);
  if (x1 - x0 < 8) {
    x0 = Math.min(x0, d.mid - 6);
    x1 = Math.max(x1, d.mid + 6);
  }
  return { x0, x1, mid: (x0 + x1) * 0.5 };
}

function tryDividers(body, divs, pageW, pageH) {
  if (!divs.length || body.length < 4) return null;
  if (divs.length >= 2) {
    const d1 = divs.find((d) => d.mid >= pageW * 0.24 && d.mid <= pageW * 0.44);
    const d2 = divs.find((d) => d1 && d !== d1 && d.mid >= pageW * 0.56 && d.mid <= pageW * 0.76 && (d.mid - d1.mid) >= pageW * 0.20);
    if (d1 && d2) {
      const narrow = body.filter((b) => (b.x1 - b.x0) < pageW * 0.34);
      const L = [], M = [], R = [];
      let cross = 0;
      for (const b of narrow) {
        if (b.y1 <= Math.min(d1.y0, d2.y0) + 2 || b.y0 >= Math.max(d1.y1, d2.y1) - 2) continue;
        if (b.x1 <= d1.x0 + 4) L.push(b);
        else if (b.x0 >= d1.x1 - 4 && b.x1 <= d2.x0 + 4) M.push(b);
        else if (b.x0 >= d2.x1 - 4) R.push(b);
        else cross++;
      }
      if (cross === 0 && L.length >= 2 && M.length >= 2 && R.length >= 2) {
        const sL = vSpan(L), sM = vSpan(M), sR = vSpan(R);
        if (spanOv(sL, sM) >= pageH * 0.18 && spanOv(sM, sR) >= pageH * 0.18) {
          const g1 = makeDividerGutter(d1, L, M);
          const g2 = makeDividerGutter(d2, M, R);
          return buildColumns([g1, g2], [L, M, R], pageW);
        }
      }
    }
  }
  const cands = divs.filter((d) => d.mid >= pageW * 0.34 && d.mid <= pageW * 0.66)
    .sort((a, b) => Math.abs(a.mid - pageW * 0.5) - Math.abs(b.mid - pageW * 0.5));
  for (const d of cands) {
    const narrow = body.filter((b) => (b.x1 - b.x0) < pageW * 0.50);
    const L = [], R = [];
    let cross = 0;
    for (const b of narrow) {
      if (b.y1 <= d.y0 + 2 || b.y0 >= d.y1 - 2) continue;
      if (b.x1 <= d.x0 + 4) L.push(b);
      else if (b.x0 >= d.x1 - 4) R.push(b);
      else cross++;
    }
    if (cross === 0 && L.length >= 2 && R.length >= 2 && spanOv(vSpan(L), vSpan(R)) >= pageH * 0.20) {
      return buildColumns([makeDividerGutter(d, L, R)], [L, R], pageW);
    }
  }
  return null;
}

function tryWhitespace3(body, pageW, pageH) {
  const narrow = body.filter((b) => (b.x1 - b.x0) < pageW * 0.36 && b.y1 > pageH * 0.06 && b.y0 < pageH * 0.94);
  if (narrow.length < 9) return null;
  let best = null;
  for (let x1 = Math.round(pageW * 0.25); x1 <= Math.round(pageW * 0.42); x1 += 4) {
    for (let x2 = Math.max(x1 + Math.round(pageW * 0.20), Math.round(pageW * 0.58)); x2 <= Math.round(pageW * 0.75); x2 += 4) {
      const L = [], M = [], R = [];
      let cross = 0;
      for (const b of narrow) {
        if (b.x1 <= x1 + 1) L.push(b);
        else if (b.x0 >= x1 - 1 && b.x1 <= x2 + 1) M.push(b);
        else if (b.x0 >= x2 - 1) R.push(b);
        else cross++;
      }
      if (cross > 0 || L.length < 3 || M.length < 3 || R.length < 3) continue;
      const g1x0 = Math.max(...L.map((b) => b.x1)), g1x1 = Math.min(...M.map((b) => b.x0));
      const g2x0 = Math.max(...M.map((b) => b.x1)), g2x1 = Math.min(...R.map((b) => b.x0));
      if (g1x1 - g1x0 < 10 || g2x1 - g2x0 < 10) continue;
      const wL = g1x0 - Math.min(...L.map((b) => b.x0));
      const wM = g2x0 - g1x1;
      const wR = Math.max(...R.map((b) => b.x1)) - g2x1;
      if (wL < pageW * 0.12 || wM < pageW * 0.12 || wR < pageW * 0.12) continue;
      const sL = vSpan(L), sM = vSpan(M), sR = vSpan(R);
      if (spanOv(sL, sM) < pageH * 0.20 || spanOv(sM, sR) < pageH * 0.20) continue;
      const score = Math.min(g1x1 - g1x0, g2x1 - g2x0);
      if (!best || score > best.score) {
        best = {
          score,
          g1: { x0: g1x0, x1: g1x1, mid: (g1x0 + g1x1) * 0.5 },
          g2: { x0: g2x0, x1: g2x1, mid: (g2x0 + g2x1) * 0.5 },
          L, M, R,
        };
      }
    }
  }
  return best ? buildColumns([best.g1, best.g2], [best.L, best.M, best.R], pageW) : null;
}

function tryWhitespace2(body, pageW, pageH) {
  const narrow = body.filter((b) => (b.x1 - b.x0) < pageW * 0.48 && b.y1 > pageH * 0.06 && b.y0 < pageH * 0.94);
  if (narrow.length < 8) return null;
  let best = null;
  for (let x = Math.round(pageW * 0.34); x <= Math.round(pageW * 0.66); x += 4) {
    const L = [], R = [];
    let cross = 0;
    for (const b of narrow) {
      if (b.x1 <= x + 1) L.push(b);
      else if (b.x0 >= x - 1) R.push(b);
      else cross++;
    }
    if (cross > 0 || L.length < 4 || R.length < 4) continue;
    const gx0 = Math.max(...L.map((b) => b.x1)), gx1 = Math.min(...R.map((b) => b.x0));
    if (gx1 - gx0 < 10) continue;
    const wL = gx0 - Math.min(...L.map((b) => b.x0));
    const wR = Math.max(...R.map((b) => b.x1)) - gx1;
    if (wL < pageW * 0.16 || wR < pageW * 0.16) continue;
    if (spanOv(vSpan(L), vSpan(R)) < pageH * 0.25) continue;
    const w = gx1 - gx0;
    if (!best || w > best.w) best = { w, g: { x0: gx0, x1: gx1, mid: (gx0 + gx1) * 0.5 }, L, R };
  }
  return best ? buildColumns([best.g], [best.L, best.R], pageW) : null;
}

export function detectColumnsFromBoxes(boxes, pageW, pageH, vDividers = []) {
  const fallback = { count: 1, gutters: [], columns: [{ x0: 0, x1: pageW || 595 }] };
  if (!pageW || !pageH || !Array.isArray(boxes) || !boxes.length) return fallback;
  const body = boxes.filter((b) => b && (b.x1 - b.x0) >= 6 && (b.y1 - b.y0) >= 6
    && (b.x1 - b.x0) < pageW * 0.58 && (b.y1 - b.y0) < pageH * 0.75);
  const divs = mergeDividers(vDividers, pageW, pageH);
  return tryDividers(body, divs, pageW, pageH)
    || tryWhitespace3(body, pageW, pageH)
    || tryWhitespace2(body, pageW, pageH)
    || fallback;
}

export function detectPageColumns(textAtoms, gfx, geo) {
  if (!geo) return { count: 1, gutters: [], columns: [{ x0: 0, x1: 595 }] };
  const boxes = (textAtoms || []).filter((l) => l && !l.decor && l.b).map((l) => l.b);
  const vDividers = (gfx || []).filter((g) => g && g.kind === 'path' && (g.fill || g.stroke) && g.b).map((g) => g.b);
  return detectColumnsFromBoxes(boxes, geo.width, geo.height, vDividers);
}

export function detectPageColumnsFromPage(page) {
  if (!page) return { count: 1, gutters: [], columns: [{ x0: 0, x1: 595 }] };
  const boxes = [], vDividers = [];
  for (const b of page.blocks || []) {
    if (!b || b.watermark || b._outerFrame || b._cleanBg || b._ghostBg) continue;
    const r = blockRect(b);
    const box = { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
    if (r.w <= 6 && r.h >= page.h * 0.35) vDividers.push(box);
    else boxes.push(box);
  }
  return detectColumnsFromBoxes(boxes, page.w, page.h, vDividers);
}

export function crossesAnyGutter(a, b, gutters) {
  const list = Array.isArray(gutters) ? gutters : (gutters && gutters.x0 != null ? [gutters] : []);
  if (!list.length || !a || !b) return false;
  const ax0 = a.x0 ?? a.x, ax1 = a.x1 ?? (a.x + a.bw);
  const bx0 = b.x0 ?? b.x, bx1 = b.x1 ?? (b.x + b.bw);
  for (const g of list) {
    const aL = ax1 <= g.x1 + 4, aR = ax0 >= g.x0 - 4;
    const bL = bx1 <= g.x1 + 4, bR = bx0 >= g.x0 - 4;
    if ((aL && bR) || (bL && aR)) return true;
  }
  return false;
}

export function columnForSpan(x0, x1, cols) {
  if (!cols || cols.count < 2 || !Array.isArray(cols.columns)) return null;
  for (const g of cols.gutters || []) {
    const mid = g.mid ?? (g.x0 + g.x1) * 0.5;
    if (x0 < mid - 8 && x1 > mid + 8) return null;
  }
  const w = x1 - x0;
  return cols.columns.find((c) => x0 >= c.x0 - 14 && x1 <= c.x1 + 14 && w <= (c.x1 - c.x0) + 12) || null;
}

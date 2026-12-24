// Pure geometric, spacing, deskewing, inline-style, contrast, and speech-bubble helpers for Story Mode.
import { glyphIsBold, glyphIsItalic } from '../text/richStyle.js';
import { buildShapeMatch } from './storyShapes.js';

export const toHex = (rgb) => {
  if (!Array.isArray(rgb) || rgb.length < 3) return '#1d2433';
  return '#' + rgb.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, '0')).join('');
};

export const normAngle = (a) => {
  let d = a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

export const uBox = (a, b) => (a ? {
  x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
} : { ...b });

export const cxOf = (b) => (b.x0 + b.x1) * 0.5;
export const cyOf = (b) => (b.y0 + b.y1) * 0.5;
export const lumOf = (rgb) => (rgb ? 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] : 0);
export const sameColor = (a, b) => !a || !b || (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) < 85;
export const boxEncloses = (outer, inner, tol = 2) => outer.x0 <= inner.x0 + tol && outer.y0 <= inner.y0 + tol && outer.x1 >= inner.x1 - tol && outer.y1 >= inner.y1 - tol;
export const ptInBox = (b, x, y, pad = 0) => x >= b.x0 - pad && x <= b.x1 + pad && y >= b.y0 - pad && y <= b.y1 + pad;

function applyMat(M, x, y) {
  return [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
}

export function isDuplicateShadowPair(a, b) {
  if (a.raw && b.raw && a.raw.sid && a.raw.sid === b.raw.sid && a.raw.opIndex === b.raw.opIndex) return false;
  const maxS = Math.max(a.size, b.size), minS = Math.max(1, Math.min(a.size, b.size));
  if (maxS / minS > 1.18) return false;
  const aw = Math.max(0.5, a.b.x1 - a.b.x0), bw = Math.max(0.5, b.b.x1 - b.b.x0);
  const ah = Math.max(0.5, a.b.y1 - a.b.y0), bh = Math.max(0.5, b.b.y1 - b.b.y0);
  const ix = Math.max(0, Math.min(a.b.x1, b.b.x1) - Math.max(a.b.x0, b.b.x0));
  const iy = Math.max(0, Math.min(a.b.y1, b.b.y1) - Math.max(a.b.y0, b.b.y0));
  if (ix < 0.5 * Math.min(aw, bw) || iy < 0.5 * Math.min(ah, bh)) return false;
  return Math.hypot(cxOf(b.b) - cxOf(a.b), cyOf(b.b) - cyOf(a.b)) <= 0.28 * maxS;
}

export function glyphUiMetrics(vg, M) {
  const raw = vg.raw || vg;
  const hasAdv = M && Number.isFinite(raw.x) && Number.isFinite(raw.y) && Number.isFinite(raw.ex) && Number.isFinite(raw.ey);
  let ox = cxOf(vg.b), oy = vg.b.y1 - vg.size * 0.2, ex = ox, ey = oy, advLen = 0;
  if (hasAdv) {
    [ox, oy] = applyMat(M, raw.x, raw.y);
    [ex, ey] = applyMat(M, raw.ex, raw.ey);
    advLen = Math.hypot(ex - ox, ey - oy);
  }
  let ang = 0;
  if (advLen > 0.05) {
    ang = Math.atan2(ey - oy, ex - ox);
  } else if (Array.isArray(raw.trm) && raw.trm.length >= 4) {
    if (M) {
      const dx = M[0] * raw.trm[0] + M[2] * raw.trm[1];
      const dy = M[1] * raw.trm[0] + M[3] * raw.trm[1];
      ang = Math.atan2(dy, dx);
    } else {
      ang = Math.atan2(raw.trm[1], raw.trm[0]);
    }
  }
  if (Math.abs(ang) < 0.015) ang = 0;
  return { ox, oy, ex, ey, hasAdv: advLen > 0.05, ang, cx: cxOf(vg.b), cy: cyOf(vg.b) };
}

function projInterval(g, ux, uy) {
  if (g.hasAdv) {
    const a = g.ox * ux + g.oy * uy, b = g.ex * ux + g.ey * uy;
    return [Math.min(a, b), Math.max(a, b)];
  }
  const corners = [[g.b.x0, g.b.y0], [g.b.x1, g.b.y0], [g.b.x0, g.b.y1], [g.b.x1, g.b.y1]];
  let lo = Infinity, hi = -Infinity;
  for (const [x, y] of corners) {
    const p = x * ux + y * uy;
    if (p < lo) lo = p;
    if (p > hi) hi = p;
  }
  return [lo, hi];
}

export function normFontFamily(raw) {
  const name = raw && raw.font ? (raw.font.cleanName || raw.font.name || '') : '';
  if (!name) return '';
  let s = String(name).replace(/^[A-Z]{6}\+/, '');
  s = s.replace(/([-_, ]*(bold|semibold|demibold|extrabold|ultrabold|black|heavy|medium|regular|normal|book|light|extralight|thin|italic|oblique|condensed|narrow|mt|ps|std|pro|lt|bd|bi|it|rg))+$/i, '');
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function dominantFontFamily(chain) {
  const counts = new Map();
  let best = '', bestN = 0;
  for (const g of chain) {
    if (!g || !g.uni || /^\s+$/.test(g.uni)) continue;
    const fam = normFontFamily(g.raw);
    if (!fam) continue;
    const n = (counts.get(fam) || 0) + 1;
    counts.set(fam, n);
    if (n > bestN) { bestN = n; best = fam; }
  }
  return best;
}

function dominantColor(chain) {
  const counts = new Map();
  let bestRgb = chain[0].rgb || [29, 36, 51], bestN = -1;
  for (const g of chain) {
    const hex = toHex(g.rgb || [29, 36, 51]);
    const n = (counts.get(hex) || 0) + 1;
    counts.set(hex, n);
    if (n > bestN) { bestN = n; bestRgb = g.rgb || [29, 36, 51]; }
  }
  return bestRgb;
}

function buildLinePara(txt, charStyles, baseHex, baseBold, baseItalic) {
  const st = [];
  for (let i = 0; i < charStyles.length; i++) {
    const cs = charStyles[i];
    if (!cs) continue;
    const diff = {};
    if (cs.c !== baseHex) diff.c = cs.c;
    if (cs.b !== (baseBold ? 1 : 0)) diff.b = cs.b;
    if (cs.i !== (baseItalic ? 1 : 0)) diff.i = cs.i;
    if (!Object.keys(diff).length) continue;
    const sig = JSON.stringify(diff);
    const prev = st[st.length - 1];
    if (prev && prev._sig === sig && prev.b === i) prev.b = i + 1;
    else st.push({ a: i, b: i + 1, s: diff, _sig: sig });
  }
  return st.length ? { text: txt, st: st.map(({ a, b, s }) => ({ a, b, s })) } : { text: txt };
}

export function chainBaselineLines(visGlyphs, M = null) {
  const mapped = (visGlyphs || []).map((g) => ({ ...g, ...glyphUiMetrics(g, M), isSpace: !g.uni || /^\s+$/.test(g.uni) }));
  const allItems = mapped.filter((g) => !g.isSpace);
  if (!allItems.length) return [];
  const spaces = mapped.filter((g) => g.isSpace).sort((a, b) => a.cy - b.cy);
  const lowerY = (arr, targetY) => {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid].cy < targetY) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const hasSpaceNear = (prevP1, curP0, g, ux, uy, ref) => {
    const win = ref + 4;
    for (let si = lowerY(spaces, g.cy - win); si < spaces.length && spaces[si].cy <= g.cy + win; si++) {
      const sp = spaces[si];
      const spP = sp.cx * ux + sp.cy * uy;
      if (spP > prevP1 - 0.5 && spP < curP0 + 0.5 && Math.abs((sp.cy - g.cy) * ux - (sp.cx - g.cx) * uy) <= ref * 0.65) return true;
    }
    return false;
  };
  const lines = [];

  const finalizeChain = (chain, avgAng) => {
    const sz = chain.reduce((s, g) => s + g.size, 0) / chain.length;
    if (Math.abs(avgAng) < 0.025) avgAng = 0;
    const ux = Math.cos(avgAng), uy = Math.sin(avgAng);
    chain.sort((a, b) => (a.cx * ux + a.cy * uy) - (b.cx * ux + b.cy * uy));

    let txt = '', box = null, boldCount = 0, italicCount = 0, prevProj = null;
    const charStyles = [];
    for (let k = 0; k < chain.length; k++) {
      const g = chain[k];
      box = uBox(box, g.b);
      const gb = glyphIsBold(g.raw), gi = glyphIsItalic(g.raw);
      if (gb) boldCount++;
      if (gi) italicCount++;
      const curProj = projInterval(g, ux, uy);
      if (k > 0) {
        const prev = chain[k - 1];
        const ref = Math.min(prev.size, g.size);
        const gap = curProj[0] - prevProj[1];
        const thr = (prev.hasAdv && g.hasAdv) ? 0.11 * ref : 0.14 * ref;
        if (gap > thr || hasSpaceNear(prevProj[1], curProj[0], g, ux, uy, ref)) { txt += ' '; charStyles.push(null); }
      }
      const stObj = { c: toHex(g.rgb || [29, 36, 51]), b: gb ? 1 : 0, i: gi ? 1 : 0 };
      for (const _ of Array.from(g.uni)) charStyles.push(stObj);
      txt += g.uni;
      prevProj = curProj;
    }
    const lead = txt.length - txt.trimStart().length;
    const trimmed = txt.trim();
    const trimStyles = charStyles.slice(lead, lead + trimmed.length);
    const domRgb = dominantColor(chain);
    const lineBold = boldCount > chain.length * 0.5;
    const lineItalic = italicCount > chain.length * 0.5;
    const advItems = chain.filter((g) => g.hasAdv);
    const baselineUi = advItems.length ? advItems.reduce((s, g) => s + g.oy, 0) / advItems.length : null;
    const hasDarkShadow = chain.filter((g) => g.hasDarkShadow).length >= Math.max(1, chain.length * 0.3);
    lines.push({
      text: trimmed,
      para: buildLinePara(trimmed, trimStyles, toHex(domRgb), lineBold, lineItalic),
      b: box,
      baselineUi,
      size: Math.round(sz * 2) / 2,
      rgb: domRgb,
      hasExplicitRgb: chain.some((g) => g.hasExplicitRgb),
      hasDarkShadow,
      outlineRgb: hasDarkShadow ? ((chain.find((g) => g.shadowRgb) || {}).shadowRgb || null) : null,
      bold: lineBold,
      italic: lineItalic,
      fontFamily: dominantFontFamily(chain),
      angle: avgAng,
      glyphs: chain,
    });
  };

  // Pass A: Deskew spatially-clustered angled glyphs (e.g. interleaved rotated Canva bubbles)
  const angled = allItems.filter((g) => Math.abs(g.ang) >= 0.035);
  const angledDone = new Set();
  const aUsed = new Uint8Array(angled.length);
  for (let i = 0; i < angled.length; i++) {
    if (aUsed[i]) continue;
    aUsed[i] = 1;
    const cl = [angled[i]];
    for (let q = 0; q < cl.length; q++) {
      const ref = cl[q];
      for (let j = 0; j < angled.length; j++) {
        if (aUsed[j]) continue;
        const cand = angled[j];
        const maxS = Math.max(ref.size, cand.size);
        if (maxS / Math.max(1, Math.min(ref.size, cand.size)) > 1.45) continue;
        if (Math.abs(normAngle(cand.ang - ref.ang)) > 0.22) continue;
        if (Math.hypot(cand.cx - ref.cx, cand.cy - ref.cy) <= 2.4 * maxS) {
          aUsed[j] = 1; cl.push(cand);
        }
      }
    }
    if (cl.length < 2) continue;
    for (const g of cl) angledDone.add(g);
    const sortedAng = cl.map((g) => g.ang).sort((a, b) => a - b);
    const clusterAng = sortedAng[sortedAng.length >> 1];
    const cos = Math.cos(-clusterAng), sin = Math.sin(-clusterAng);
    const cx0 = cl.reduce((s, g) => s + g.cx, 0) / cl.length;
    const cy0 = cl.reduce((s, g) => s + g.cy, 0) / cl.length;
    const flat = cl.map((g) => {
      const dx = (g.hasAdv ? g.ox : g.cx) - cx0, dy = (g.hasAdv ? g.oy : g.cy) - cy0;
      return { g, rx: dx * cos - dy * sin, ry: dx * sin + dy * cos };
    }).sort((a, b) => a.ry - b.ry || a.rx - b.rx);
    const rows = [];
    for (const it of flat) {
      const lastRow = rows[rows.length - 1];
      const tolY = Math.max(4, it.g.size * 0.48);
      if (lastRow && Math.abs(it.ry - lastRow.ry) <= tolY) {
        lastRow.items.push(it.g);
        lastRow.ry = (lastRow.ry * (lastRow.items.length - 1) + it.ry) / lastRow.items.length;
      } else {
        rows.push({ ry: it.ry, items: [it.g] });
      }
    }
    for (const r of rows) {
      const ux = Math.cos(clusterAng), uy = Math.sin(clusterAng);
      const sorted = [...r.items].sort((a, b) => projInterval(a, ux, uy)[0] - projInterval(b, ux, uy)[0]);
      let cur = [];
      let prevEnd = null;
      for (const it of sorted) {
        const [p0, p1] = projInterval(it, ux, uy);
        if (cur.length && p0 - prevEnd > 1.65 * Math.max(cur[cur.length - 1].size, it.size)) {
          finalizeChain(cur, clusterAng);
          cur = [];
        }
        cur.push(it);
        prevEnd = prevEnd === null || p1 > prevEnd ? p1 : prevEnd;
      }
      if (cur.length) finalizeChain(cur, clusterAng);
    }
  }

  // Pass B: Standard horizontal baseline chaining for remaining glyphs (Y-indexed to avoid O(N^2))
  const items = allItems.filter((g) => !angledDone.has(g)).sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  const used = new Uint8Array(items.length);
  const canStep = (ref, cand, dir) => {
    const maxS = Math.max(ref.size, cand.size), minS = Math.max(1, Math.min(ref.size, cand.size));
    if (maxS / minS > 1.45) return null;
    if (Math.abs(normAngle(cand.ang - ref.ang)) > 0.30) return null;
    const ux = Math.cos(ref.ang) * dir, uy = Math.sin(ref.ang) * dir;
    const nx = -uy, ny = ux;
    const dx = cand.cx - ref.cx, dy = cand.cy - ref.cy;
    const along = dx * ux + dy * uy;
    const perp = Math.abs(dx * nx + dy * ny);
    if (along < -0.35 * maxS || along > 1.75 * maxS) return null;
    if (perp > 0.52 * maxS) return null;
    return Math.max(0, along) + perp * 2.5;
  };

  for (let i = 0; i < items.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const chain = [items[i]];
    for (let grew = true; grew;) {
      grew = false;
      const tail = chain[chain.length - 1];
      const winY = Math.max(36, tail.size * 2.5);
      let bestIdx = -1, bestScore = Infinity;
      for (let j = lowerY(items, tail.cy - winY); j < items.length && items[j].cy <= tail.cy + winY; j++) {
        if (used[j]) continue;
        const sc = canStep(tail, items[j], 1);
        if (sc !== null && sc < bestScore) { bestScore = sc; bestIdx = j; }
      }
      if (bestIdx >= 0) { used[bestIdx] = 1; chain.push(items[bestIdx]); grew = true; }
    }
    for (let grew = true; grew;) {
      grew = false;
      const head = chain[0];
      const winY = Math.max(36, head.size * 2.5);
      let bestIdx = -1, bestScore = Infinity;
      for (let j = lowerY(items, head.cy - winY); j < items.length && items[j].cy <= head.cy + winY; j++) {
        if (used[j]) continue;
        const sc = canStep(head, items[j], -1);
        if (sc !== null && sc < bestScore) { bestScore = sc; bestIdx = j; }
      }
      if (bestIdx >= 0) { used[bestIdx] = 1; chain.unshift(items[bestIdx]); grew = true; }
    }

    let avgAng = chain.reduce((s, g) => s + g.ang, 0) / chain.length;
    const sz = chain.reduce((s, g) => s + g.size, 0) / chain.length;
    if (chain.length >= 2) {
      const f = chain[0], l = chain[chain.length - 1];
      if (f.hasAdv && l.hasAdv) {
        const span = Math.hypot(l.ex - f.ox, l.ey - f.oy);
        if (span >= 1.1 * sz) {
          const lineAng = Math.atan2(l.ey - f.oy, l.ex - f.ox);
          if (Math.abs(lineAng) >= 0.018 && Math.abs(normAngle(lineAng - avgAng)) <= 0.35) avgAng = lineAng;
        }
      }
    }
    finalizeChain(chain, avgAng);
  }
  return lines.sort((a, b) => a.b.y0 - b.b.y0 || a.b.x0 - b.b.x0);
}

export const isListStart = (text) => /^\s*(?:\d{1,2}[\.\)](?:\s+\S|[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü])|\(\d{1,2}\)\s*\S|(?:I{1,3}|IV|V|VI{0,3}|IX|X)[\.\)\-]\s+\S|[a-zA-Z][\.\)]\s+\S|[•▪▸-]\s*\S)/.test(text || '');
export const isAnswerRuleLine = (text) => /(?:_{3,}|\.{4,}|-{4,}|—{2,})\s*[.?!]?$/.test((text || '').trim());
const isOptionToken = (text) => {
  const t = (text || '').trim();
  return t.length <= 14 && /^(?:true|false|yes|no)(?:\s+(?:true|false|yes|no))*$/i.test(t);
};

function findEnclosingBoard(lineB, gfx) {
  if (!Array.isArray(gfx) || !gfx.length) return null;
  const cx = cxOf(lineB), cy = cyOf(lineB);
  let best = null;
  for (const g of gfx) {
    if (!g || g.kind !== 'path' || (!g.fill && !g.stroke) || !g.b) continue;
    if (g.area < 400 || g.area >= 95000) continue;
    if (ptInBox(g.b, cx, cy, 1)) {
      if (!best || g.area < best.area) best = g;
    }
  }
  return best;
}

function hasDividerBetween(bA, bB, gfx) {
  const arr = Array.isArray(gfx) ? gfx : (gfx && Array.isArray(gfx.paths) ? gfx.paths.map((b) => ({ kind: 'path', b })) : []);
  if (!arr.length) return false;
  const yLo = Math.min(bA.y1, bB.y1) - 3, yHi = Math.max(bA.y0, bB.y0) + 3;
  const xLo = Math.min(bA.x0, bB.x0), xHi = Math.max(bA.x1, bB.x1);
  for (const g of arr) {
    if (!g || (g.kind !== 'path' && g.kind !== 'image') || !g.b) continue;
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    const isHorizRule = gh <= 6 && gw >= 24 && g.b.y0 >= yLo && g.b.y1 <= yHi && g.b.x1 >= xLo && g.b.x0 <= xHi;
    const isBetweenBox = g.b.y0 >= bA.y1 - 2 && g.b.y1 <= bB.y0 + 2 && (gw >= 16 || gh >= 8) && g.b.x1 >= xLo && g.b.x0 <= xHi;
    if (isHorizRule || isBetweenBox) return true;
  }
  return false;
}

export const STORY_BOTH_DIFF_SIZE_RATIO = 1.28;
export const STORY_ROT_GAP_LINES = 1.5;
export function canMergeLines(A, B, gfx, { allowDifferentColors = false, allowSizeSpread = false } = {}) {
  const lastA = A.lines[A.lines.length - 1];
  const firstB = B.lines[0];
  const maxSz = Math.max(A.size, B.size), minSz = Math.max(1, Math.min(A.size, B.size));
  if (maxSz / minSz > (allowSizeSpread ? 2.1 : 1.12)) return false;
  if (Math.abs(normAngle((A.angle || 0) - (B.angle || 0))) > 0.06) return false;
  if (!allowDifferentColors && !sameColor(A.rgb, B.rgb)) return false;
  if (!allowSizeSpread && (!!lastA.bold !== !!firstB.bold || !!lastA.italic !== !!firstB.italic)) return false;
  if (!allowSizeSpread && lastA.fontFamily && firstB.fontFamily && lastA.fontFamily !== firstB.fontFamily) return false;
  if (!allowSizeSpread && A.lines.length + B.lines.length > 14) return false;
  // fix200 (t423u): on the loose bubble path, split only when BOTH colour AND size differ clearly
  if ((allowDifferentColors || allowSizeSpread) && maxSz / minSz > STORY_BOTH_DIFF_SIZE_RATIO
    && A.rgb && B.rgb && !sameColor(A.rgb, B.rgb)) return false;
  if (isAnswerRuleLine(lastA.text)) return false;
  if (isListStart(firstB.text) || isOptionToken(lastA.text) || isOptionToken(firstB.text)) return false;
  if (hasDividerBetween(lastA.b, firstB.b, gfx)) return false;
  const rawPaths = Array.isArray(gfx) ? gfx.filter((g) => g && g.kind === 'path' && g.b).map((g) => g.b) : (gfx?.paths || []);
  if (rawPaths.length) {
    const leftIconOf = (lineB) => {
      let best = null, bestArea = -1;
      for (const p of rawPaths) {
        const pw = p.x1 - p.x0, ph = p.y1 - p.y0;
        if (pw < 3 || pw > 40 || ph < 3 || ph > 30) continue;
        if (p.x1 > lineB.x0 + 6 || p.x0 < lineB.x0 - 44) continue;
        if (Math.min(p.y1, lineB.y1) - Math.max(p.y0, lineB.y0) <= 1) continue;
        const area = pw * ph;
        if (area > bestArea) { bestArea = area; best = p; }
      }
      return best;
    };
    const iconA = leftIconOf(lastA.b), iconB = leftIconOf(firstB.b);
    const sameBadge = iconA && iconB && Math.min(iconA.x1, iconB.x1) > Math.max(iconA.x0, iconB.x0)
      && Math.min(iconA.y1, iconB.y1) > Math.max(iconA.y0, iconB.y0);
    if (iconB && !sameBadge) return false;
  }
  const boardA = findEnclosingBoard(lastA.b, gfx), boardB = findEnclosingBoard(firstB.b, gfx);
  if (boardA && boardB && boardA !== boardB) return false;

  const ang = A.angle || 0;
  if (Math.abs(ang) > 0.05) {
    const c = Math.cos(-ang), s = Math.sin(-ang);
    const rot = (x, y) => [x * c - y * s, x * s + y * c];
    const [ax, ay] = rot(cxOf(lastA.b), cyOf(lastA.b));
    const [bx, by] = rot(cxOf(firstB.b), cyOf(firstB.b));
    const wA = Math.hypot(lastA.b.x1 - lastA.b.x0, lastA.b.y1 - lastA.b.y0);
    const wB = Math.hypot(firstB.b.x1 - firstB.b.x0, firstB.b.y1 - firstB.b.y0);
    const dy = by - ay, dx = Math.abs(bx - ax);
    // fix200 (t422u): same rule as Modular Mode - split rotated lines when the gap between them > 1.5 line sizes
    const thick = (bx) => Math.abs(Math.sin(ang)) * (bx.x1 - bx.x0) + Math.abs(Math.cos(ang)) * (bx.y1 - bx.y0);
    const gapRot = dy - (thick(lastA.b) + thick(firstB.b)) / 2;
    return dy >= 0.4 * maxSz && gapRot <= STORY_ROT_GAP_LINES * maxSz && dx <= Math.min(wA, wB) * 0.55 + 1.2 * maxSz;
  }

  const gapY = firstB.b.y0 - lastA.b.y1;
  if (gapY > (allowSizeSpread ? 1.8 : 1.35) * maxSz || gapY < (allowSizeSpread ? -0.55 : -0.35) * maxSz) return false;
  // Preserve explicit paragraph breaks: if A already has >=2 lines with tight intra-paragraph
  // spacing, never swallow a next line separated by a visibly larger blank paragraph gap.
  if (!allowSizeSpread && A.lines.length >= 2) {
    let minIntra = Infinity;
    for (let k = 1; k < A.lines.length; k++) {
      const g = A.lines[k].b.y0 - A.lines[k - 1].b.y1;
      if (g >= -2 && g < minIntra) minIntra = g;
    }
    const baseGap = Number.isFinite(minIntra) ? Math.max(1.5, minIntra) : maxSz * 0.35;
    if (gapY > Math.max(baseGap * 1.9 + 2.5, maxSz * 0.72)) return false;
  }
  // Never merge across a new labeled/speaker paragraph ("Name: ...") when preceded by a paragraph gap
  const hasLeadLabel = (ln) => /^\s*[A-ZÇĞİÖŞÜ][A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü'.-]{1,18}\s*:\s+\S/.test(ln.text || '');
  if (!allowSizeSpread && hasLeadLabel(firstB) && gapY > maxSz * 0.65) return false;
  const hOv = Math.min(A.b.x1, B.b.x1) - Math.max(A.b.x0, B.b.x0);
  const wrapShift = A.lines.length === 1 && (isListStart(lastA.text) || hasLeadLabel(lastA)) && gapY <= 0.95 * maxSz;
  const hangingLead = hasLeadLabel(lastA) && !hasLeadLabel(firstB) && gapY <= 0.65 * maxSz
    && firstB.b.x0 >= lastA.b.x0 - 2 && (firstB.b.x0 - lastA.b.x0) <= 5.5 * maxSz;
  const leftOk = hangingLead || Math.abs(A.b.x0 - B.b.x0) <= (wrapShift ? 2.6 : 2.2) * maxSz;
  const centerOk = Math.abs(cxOf(A.b) - cxOf(B.b)) <= 2.0 * maxSz;
  return (leftOk || centerOk) && hOv > 0;
}

export function contrastGuard(rgb, hasExplicitRgb, groupBbox, gfx, pageArea) {
  if (hasExplicitRgb || !Array.isArray(gfx) || !gfx.length || !groupBbox) return rgb;
  const cx = cxOf(groupBbox), cy = cyOf(groupBbox);
  const bgCands = gfx
    .filter((a) => a && a.kind === 'path' && a.fill && a.rgb && a.b
      && (a.ca ?? 1) > 0.25 && (a.item?.nSub || 1) === 1
      && a.area > 60 && a.area < pageArea * 0.48 && ptInBox(a.b, cx, cy, 4))
    .sort((a, b) => (b.op ?? 0) - (a.op ?? 0) || a.area - b.area);
  const bg = bgCands[0];
  if (bg && lumOf(bg.rgb) < 90 && lumOf(rgb) < 85) return [255, 255, 255];
  return rgb;
}

export function isPureBubbleShape(a, gfx, pageArea, { allowSubtleStroke = false } = {}) {
  if (!a || a.kind !== 'path' || (!a.fill && !a.stroke) || !a.b) return false;
  if (a.item && (a.item.hasSmask || a.item.nonNormalBm)) return false;
  if ((a.ca ?? 1) <= 0.05 && !a.stroke) return false;
  if (a.area < 120 || a.area >= pageArea * 0.16) return false;
  const nSub = a.item?.nSub || 1;
  const nCurves = a.item?.nCurves || 0;
  if (nSub > 12 || nCurves > 14) return false;
  if (nSub === 1 && a.fill && (!a.rgb || lumOf(a.rgb) < 115) && !a.stroke) {
    const hasBrightTop = gfx.some((g) => g && g !== a && g.kind === 'path' && g.fill && (g.ca ?? 1) > 0.05
      && g.rgb && lumOf(g.rgb) >= 150 && (g.op ?? 0) >= (a.op ?? 0)
      && g.area >= a.area * 0.45 && g.area <= a.area * 1.15 && ptInBox(a.b, cxOf(g.b), cyOf(g.b), 4));
    if (nCurves > 14 && !hasBrightTop) return false;
  }
  let innerPaths = 0;
  for (const g of gfx) {
    if (!g || g === a || !g.b) continue;
    if (g.kind === 'image') {
      const drawnAfter = (g.op != null && a.op != null) ? (g.op > a.op) : (g.area < a.area * 0.9);
      if (drawnAfter && g.area < a.area * 1.1) {
        const ix = Math.max(0, Math.min(a.b.x1, g.b.x1) - Math.max(a.b.x0, g.b.x0));
        const iy = Math.max(0, Math.min(a.b.y1, g.b.y1) - Math.max(a.b.y0, g.b.y0));
        if (ix * iy >= Math.max(1, Math.min(a.area, g.area)) * 0.18) return false;
      }
    } else if (g.kind === 'path' && (g.ca ?? 1) > 0.05 && (g.op == null || a.op == null || g.op > a.op) && g.area >= Math.max(260, a.area * 0.09) && g.area < a.area * 0.80) {
      const aw = a.b.x1 - a.b.x0, ah = a.b.y1 - a.b.y0;
      const core = { x0: a.b.x0 + aw * 0.16, y0: a.b.y0 + ah * 0.16, x1: a.b.x1 - aw * 0.16, y1: a.b.y1 - ah * 0.16 };
      if (ptInBox(core, cxOf(g.b), cyOf(g.b), 0)) {
        const sameFrame = Math.abs(g.b.x0 - a.b.x0) <= 8 && Math.abs(g.b.x1 - a.b.x1) <= 8 && Math.abs(g.b.y0 - a.b.y0) <= 8 && Math.abs(g.b.y1 - a.b.y1) <= 8;
        if (!sameFrame && ++innerPaths > (allowSubtleStroke ? 5 : 3)) return false;
      }
    }
  }
  return true;
}

export const isCoreBubbleOtherGroup = (a, group, o) => {
  if (o === group || !ptInBox(a.b, cxOf(o.b), cyOf(o.b), 1)) return false;
  const txt = (o.lines || []).join('').trim();
  if (txt.length <= 2) {
    const aw = a.b.x1 - a.b.x0, ah = a.b.y1 - a.b.y0;
    const core = { x0: a.b.x0 + aw * 0.18, y0: a.b.y0 + ah * 0.18, x1: a.b.x1 - aw * 0.18, y1: a.b.y1 - ah * 0.18 };
    if (!ptInBox(core, cxOf(o.b), cyOf(o.b), 0)) return false;
  }
  return true;
};

// A matched frame must look like the text's own bubble: when it is much bigger
// than the text and the text sits far off its centre it is a panel / picture
// frame, not a bubble — such a match is uncertain, so the shape stays in the
// artwork (white fill and outline visible) and only the text goes on top.
export function plausibleEnclosure(enc, group) {
  if (!enc || !group || !group.b) return !!enc;
  const r = enc.containerRect || enc.bodyRect;
  if (!r) return true;
  const tw = Math.max(1, group.b.x1 - group.b.x0), th = Math.max(1, group.b.y1 - group.b.y0);
  if (r.w * r.h <= 6 * tw * th) return true;
  const dx = Math.abs(cxOf(group.b) - (r.x + r.w / 2)) / r.w, dy = Math.abs(cyOf(group.b) - (r.y + r.h / 2)) / r.h;
  return dx <= 0.25 && dy <= 0.25;
}

export function matchEnclosingBubble(group, gfx, allGroups, pageArea, an = null, png1 = null) {
  if (!group || !group.b || !Array.isArray(gfx) || !gfx.length) return null;
  const tol = Math.max(6, (group.size || 12) * 0.55);
  const gcx = cxOf(group.b), gcy = cyOf(group.b);
  const grpLum = lumOf(group.color || group.rgb || [29, 36, 51]);
  const cands = gfx.filter((a) => a && a.b && ptInBox(a.b, gcx, gcy, 2) && boxEncloses(a.b, group.b, tol) && isPureBubbleShape(a, gfx, pageArea)
    && !(!a.stroke && a.rgb && lumOf(a.rgb) < 135 && grpLum > 145)
    && !allGroups.some((o) => isCoreBubbleOtherGroup(a, group, o)));
  if (!cands.length) return null;
  const minArea = Math.min(...cands.map((a) => a.area));
  const isFrameCand = (a) => !!(a.stroke || (a.item?.nSub || 1) >= 2 || cands.some((o) => o !== a
    && (o.stroke || (o.item?.nSub || 1) >= 2)
    && Math.abs(o.b.x0 - a.b.x0) <= 6 && Math.abs(o.b.x1 - a.b.x1) <= 6
    && Math.abs(o.b.y0 - a.b.y0) <= 6 && Math.abs(o.b.y1 - a.b.y1) <= 6));
  cands.sort((a, b) => {
    const af = a.area <= minArea * 2.6 && isFrameCand(a);
    const bf = b.area <= minArea * 2.6 && isFrameCand(b);
    if (af !== bf) return af ? -1 : 1;
    if (Math.max(a.area, b.area) <= Math.min(a.area, b.area) * 2.4 && (a.op ?? 0) !== (b.op ?? 0)) {
      return (b.op ?? 0) - (a.op ?? 0);
    }
    return a.area - b.area;
  });
  const enc = cands[0];
  if (!enc) return null;
  return buildShapeMatch(enc, group, gfx, allGroups, an, png1);
}

// fix120: the outline the PDF itself draws under a text (see outlinesUnder in
// storyConvert.js), in its own colour; kept even if the fill is recoloured.
export function storyOutlineStroke(g) {
  if (!g || !g.hasDarkShadow || !Array.isArray(g.outlineRgb)) return null;
  if (lumOf(g.color) - lumOf(g.outlineRgb) < 60) return null;
  return { color: toHex(g.outlineRgb), widthRatio: 0.085, autoLight: false, fromPdf: true };
}

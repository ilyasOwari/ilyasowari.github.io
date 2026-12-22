// Semantic block segmentation: paragraphs, containers (box + everything inside),
// badges glued to their text, captions glued to images, and row groups.
import { unionBox, boxArea, intersectBox } from '../../core/geometry.js';
import { crossesAnyGutter } from '../../core/pageColumns.js';

class UF {
  constructor(n) { this.p = Array.from({ length: n }, (_, i) => i); }
  find(i) { while (this.p[i] !== i) { this.p[i] = this.p[this.p[i]]; i = this.p[i]; } return i; }
  union(a, b) { a = this.find(a); b = this.find(b); if (a !== b) this.p[b] = a; }
  dbg(a, b, why, atoms) { if (globalThis.SEG_DEBUG) { const f = (x) => [x.b.x0, x.b.y0, x.b.x1, x.b.y1].map((v) => v.toFixed(0)).join(','); console.log('U', why, atoms[a].kind, f(atoms[a]), atoms[b].kind, f(atoms[b])); } this.union(a, b); }
}
const vOverlap = (a, b) => Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const hOverlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
const hGap = (a, b) => Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);
const vGap = (a, b) => Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);

// Two substantial objects (both > 18pt each way) that only graze each other
// - the overlap is under 10% of the smaller one - are separate things (two
// speech bubbles whose tails touch, a title brushing a photo edge).
export function realContact(A, B) {
  const o = intersectBox(A, B);
  if (!o) return false;
  const sub = (b) => (b.x1 - b.x0) > 18 && (b.y1 - b.y0) > 18;
  if (!sub(A) || !sub(B)) return true;
  return boxArea(o) >= 0.10 * Math.min(boxArea(A), boxArea(B));
}
const big = (g) => (g.b.x1 - g.b.x0) > 18 && (g.b.y1 - g.b.y0) > 18;
const sameColor = (a, b) => a.rgb && b.rgb && Math.abs(a.rgb[0] - b.rgb[0]) + Math.abs(a.rgb[1] - b.rgb[1]) + Math.abs(a.rgb[2] - b.rgb[2]) < 0.06;
// two graphics count as one drawing only when they really touch
function touches(A, B) {
  const gx = hGap(A.b, B.b), gy = vGap(A.b, B.b);
  if (gx >= 0.8 || gy >= 0.8) return false;
  if (gx <= 0 && gy <= 0) return realContact(A.b, B.b);
  // an edge-to-edge contact between a large panel/tile and anything of another colour is a layout gap
  if ((big(A) || big(B)) && !sameColor(A, B)) return false;
  return Math.max(gx, gy) < 0.8;
}

export function lineFontFamily(l) {
  const gs = (l && l.glyphs ? l.glyphs : []).filter((g) => g && !g.space);
  if (!gs.length) return '';
  const counts = new Map();
  for (const x of gs) {
    const f = x.g ? x.g.font : x.font;
    const raw = (f && (f.style?.family || f.baseName || f.name)) || '';
    const norm = String(raw)
      .replace(/^[A-Z]{6}\+/, '')
      .replace(/[-,](?:Bold|Italic|Oblique|Regular|Medium|Light|Semibold|SemiBold|Black|ExtraBold|Thin|Book|Roman|MT|PS|Std|Pro).*$/i, '')
      .trim()
      .toLowerCase();
    if (norm) counts.set(norm, (counts.get(norm) || 0) + 1);
  }
  let best = '', bn = 0;
  for (const [k, n] of counts) if (n > bn) { bn = n; best = k; }
  return best;
}

export function lineColorRgb(l) {
  if (!l) return null;
  let c = Array.isArray(l.rgb) && l.rgb.length >= 3 ? l.rgb : null;
  if (!c) {
    const first = (l.glyphs || []).find((g) => g && !g.space && ((g.g && Array.isArray(g.g.fillRgb)) || Array.isArray(g.fillRgb)));
    c = first ? (first.g ? first.g.fillRgb : first.fillRgb) : null;
  }
  if (!Array.isArray(c) || c.length < 3) return null;
  const frac = (c[0] > 0 && c[0] < 1) || (c[1] > 0 && c[1] < 1) || (c[2] > 0 && c[2] < 1);
  return frac && Math.max(c[0], c[1], c[2]) <= 1.001
    ? [Math.round(c[0] * 255), Math.round(c[1] * 255), Math.round(c[2] * 255)]
    : [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])];
}

export function colorsDiffer(c1, c2) {
  if (!c1 || !c2) return false;
  return Math.abs(c1[0] - c2[0]) + Math.abs(c1[1] - c2[1]) + Math.abs(c1[2] - c2[2]) > 45;
}

export const MAX_BLOCK_LINES = 14;

export function lineAllBold(l) {
  if (!l) return false;
  if (l.allBold !== undefined) return !!l.allBold;
  const ns = (l.glyphs || []).filter((g) => g && !g.space);
  if (!ns.length) return !!l.bold;
  const cnt = ns.filter((g) => { const f = g.g ? g.g.font : g.font; return f && f.style && f.style.weight >= 600; }).length;
  return cnt >= Math.ceil(ns.length * 0.8);
}

export function lineAllItalic(l) {
  if (!l) return false;
  if (l.allItalic !== undefined) return !!l.allItalic;
  const ns = (l.glyphs || []).filter((g) => g && !g.space);
  if (!ns.length) return !!l.italic;
  const cnt = ns.filter((g) => {
    const raw = g.g || g;
    const f = raw.font;
    return !!(f && f.style && f.style.italic)
      || (!l.isRot && raw.trm && Math.abs(raw.trm[2]) > 0.12 * Math.max(0.1, Math.abs(raw.trm[3])));
  }).length;
  return cnt >= Math.ceil(ns.length * 0.8);
}

export function isSectionHeadingLine(l) {
  if (!l) return false;
  const txt = (l.text != null ? l.text : (l.glyphs || []).map((g) => g.uni || '').join('')).trim();
  if (!txt || txt.length > 72) return false;
  const letters = txt.match(/[A-Za-zÀ-ÿÇĞİÖŞÜçğıöşü]/g) || [];
  if (letters.length < 3) return false;
  const hasLower = /[a-zà-ÿçğıöşü]/.test(txt);
  const allCaps = !hasLower;
  const sz = l.size || 10;
  return allCaps && (sz >= 10.5 || lineAllBold(l) || !!l._bgBox);
}

export function isStructuralLineStart(s) {
  const t = String(s || '').trimStart();
  if (!t) return false;
  if (/^\d{1,2}\s*[.)\-]\s+\S/.test(t) || /^\(\d{1,2}\)\s*\S/.test(t)) return true;
  if (/^[A-Ea-e]\s*[.)]\s+\S/.test(t)) return true;
  if (/^(?:I{1,3}|IV|V|VI{0,3}|IX|X)\s*[.)\-]\s+\S/.test(t)) return true;
  if (/^[•●○◦▪▫‣▸►✓✔*\-–—]\s+\S/.test(t)) return true;
  if (/(?:^|\s)[A-Ea-e]\s*[.)]\s+\S.*(?:^|\s)[B-Fb-f]\s*[.)]\s+\S/.test(t)) return true;
  return false;
}

export function hasDividerBetween(a, b, gfx, ignoreBox = null) {
  if (!Array.isArray(gfx) || !gfx.length || !a || !b) return false;
  const ux0 = Math.min(a.x0, b.x0), ux1 = Math.max(a.x1, b.x1);
  const uy0 = Math.min(a.y0, b.y0), uy1 = Math.max(a.y1, b.y1);
  return gfx.some((g) => g && g !== ignoreBox && (g.fill || g.stroke || g.kind === 'image')
    && g.b && ((g.b.x1 - g.b.x0) > 10 || (g.b.y1 - g.b.y0) > 10)
    && g.b.y1 > a.y1 - 1 && g.b.y0 < b.y0 + 1
    && Math.min(g.b.x1, ux1) > Math.max(g.b.x0, ux0) + 1
    && !(g.b.x0 <= ux0 + 2 && g.b.x1 >= ux1 - 2 && g.b.y0 <= uy0 + 2 && g.b.y1 >= uy1 - 2));
}

export function findLineBgBox(l, gfx, bounds = null) {
  if (!gfx || !gfx.length) return null;
  const cx = (l.b.x0 + l.b.x1) / 2, cy = (l.b.y0 + l.b.y1) / 2;
  const lw = Math.max(1, l.b.x1 - l.b.x0), lh = Math.max(1, l.b.y1 - l.b.y0);
  const bArea = bounds ? (bounds.w ?? (bounds.x1 - bounds.x0)) * (bounds.h ?? (bounds.y1 - bounds.y0)) : Infinity;
  let best = null, bestA = Infinity;
  for (const a of gfx) {
    if (a.kind !== 'path' || !(a.fill || a.stroke)) continue;
    const ab = a.b;
    if (cx < ab.x0 - 1 || cx > ab.x1 + 1 || cy < ab.y0 - 1 || cy > ab.y1 + 1) continue;
    const ah = ab.y1 - ab.y0, aw = ab.x1 - ab.x0, area = aw * ah;
    if (bounds && area > 0.55 * bArea) continue;
    if (ah > Math.max(6 * (l.size || 10), 4.5 * lh)) continue;
    const ox = Math.min(ab.x1, l.b.x1) - Math.max(ab.x0, l.b.x0);
    if (ox < 0.55 * lw) continue;
    if (area < bestA) { bestA = area; best = a; }
  }
  return best;
}

export function buildParagraphs(lines, gfx = null, bounds = null) {
  const sorted = [...lines].sort((a, b) => a.b.y0 - b.b.y0 || a.b.x0 - b.b.x0);
  if (gfx) for (const l of sorted) l._bgBox = findLineBgBox(l, gfx, bounds);
  const lineStr = (x) => (x.text != null ? x.text : (x.glyphs || []).map((g) => g.uni || '').join(''));
  const paras = [];
  for (const l of sorted) {
    l._fam = lineFontFamily(l);
    l._col = lineColorRgb(l);
    const lTxt = lineStr(l).trimStart();
    let target = null;
    for (const p of paras) {
      const last = p.lines[p.lines.length - 1];
      const lastTxt = lineStr(last).trimEnd();
      const hyphenCont = /(?:[^\s\-])-$/.test(lastTxt);
      const lowerCont = /^[a-zçğıöşü]/.test(lTxt);
      if (isStructuralLineStart(lTxt) && !hyphenCont) continue;
      if (isSectionHeadingLine(l) !== isSectionHeadingLine(last)) continue;
      if (/(?:^|\s)[A-Ea-e]\s*[.)]\s+\S.*(?:^|\s)[B-Fb-f]\s*[.)]\s+\S/.test(lastTxt)) continue;
      if (p.lines.length >= MAX_BLOCK_LINES || (p.lines.length >= 12 && /[.!?…:"”]$/.test(lastTxt))) continue;
      const step = l.baseline - last.baseline;
      const maxSz = Math.max(l.size, last.size), minSz = Math.min(l.size, last.size);
      if (step <= 0.3 * l.size || step > 1.68 * maxSz) continue;
      if (Math.abs(l.size - last.size) > 0.10 * minSz) continue;
      if (l.decor !== last.decor) continue;
      if (l._fam && last._fam && l._fam !== last._fam) continue;
      if (colorsDiffer(l._col, last._col)) continue;
      if (lineAllBold(l) !== lineAllBold(last)) continue;
      if (lineAllItalic(l) !== lineAllItalic(last)) continue;
      if (!!l.bold !== !!last.bold) {
        const lastEnded = /[.!?…:"”)]$/.test(lastTxt);
        const lastNs = (last.glyphs || []).filter((g) => !g.space);
        const lastBoldCnt = lastNs.filter((g) => { const f = g && (g.g ? g.g.font : g.font); return f && f.style && f.style.weight >= 600; }).length;
        const mixedBold = lastBoldCnt > 0 && lastBoldCnt < lastNs.length;
        if (lastEnded && !mixedBold && !hyphenCont && !lowerCont) continue;
        if (step > 1.5 * maxSz) continue;
      }
      if (gfx && l._bgBox !== last._bgBox) continue;
      if (gfx && hasDividerBetween(last.b, l.b, gfx, l._bgBox)) continue;
      if (p.step && step > 1.3 * p.step && !hyphenCont && !lowerCont) continue;
      const midL = (l.b.x0 + l.b.x1) / 2, midP = (p.b.x0 + p.b.x1) / 2;
      const centeredAxis = Math.abs(midL - midP) <= Math.max(4, 0.5 * l.size) && l.b.x1 >= p.b.x0 && p.b.x1 >= l.b.x0;
      const sameCenter = centeredAxis || (Math.abs(midL - midP) <= 2.5 * l.size && l.b.x0 >= p.b.x0 - 2 * l.size && l.b.x1 <= p.b.x1 + 2 * l.size);
      const hasXOv = hOverlap(l.b, p.b) >= 0.3 * Math.min(l.b.x1 - l.b.x0, p.b.x1 - p.b.x0);
      // hyphen / lowercase continuations still need to sit in the same column
      if (!hasXOv && !centeredAxis) continue;
      if (Math.abs(l.b.x0 - p.b.x0) > 6 * l.size && !sameCenter) continue;
      target = p; break;
    }
    if (target) { const last = target.lines[target.lines.length - 1]; target.step = target.step || (l.baseline - last.baseline); target.lines.push(l); target.b = unionBox(target.b, l.b); }
    else paras.push({ kind: 'text', lines: [l], b: { ...l.b }, size: l.size, decor: l.decor });
  }
  return paras;
}

function membersOverlap(ca, cb) {
  for (const m of ca.members) for (const k of cb.members) {
    const o = intersectBox(m.b, k.b);
    if (o && boxArea(o) >= 0.5 && Math.min(o.x1 - o.x0, o.y1 - o.y0) >= 1.5 && realContact(m.b, k.b)) return true;
  }
  return false;
}

export function clusterAtoms(atoms, geo) {
  const n = atoms.length;
  const uf = new UF(n);
  const pageArea = Math.max(1, (geo?.width || 595) * (geo?.height || 842));
  const hRuleAtoms = [];
  const vRuleAtoms = [];
  for (const m of atoms) {
    if (!m || m.kind !== 'path' || !(m.fill || m.stroke) || !m.b) continue;
    const w = m.b.x1 - m.b.x0, h = m.b.y1 - m.b.y0;
    if (h <= 6 && w >= 14) hRuleAtoms.push({ x0: m.b.x0, x1: m.b.x1, y: (m.b.y0 + m.b.y1) * 0.5 });
    else if (w <= 6 && h >= 14) vRuleAtoms.push({ y0: m.b.y0, y1: m.b.y1, x: (m.b.x0 + m.b.x1) * 0.5 });
  }
  const isTableRule = (m, isHoriz) => {
    if (isHoriz) {
      const xs = [];
      for (const v of vRuleAtoms) {
        if (v.x >= m.b.x0 - 4 && v.x <= m.b.x1 + 4 && v.y0 <= m.b.y1 + 4 && v.y1 >= m.b.y0 - 4) {
          if (!xs.some((x) => Math.abs(x - v.x) < 16)) xs.push(v.x);
        }
      }
      return xs.length >= 2;
    }
    const ys = [];
    for (const hr of hRuleAtoms) {
      if (hr.y >= m.b.y0 - 4 && hr.y <= m.b.y1 + 4 && hr.x0 <= m.b.x1 + 4 && hr.x1 >= m.b.x0 - 4) {
        if (!ys.some((y) => Math.abs(y - hr.y) < 12)) ys.push(hr.y);
      }
    }
    return ys.length >= 3;
  };
  const isBridgeGfx = (m) => {
    if (!m || m.kind === 'text' || !m.b) return false;
    const w = m.b.x1 - m.b.x0, h = m.b.y1 - m.b.y0;
    const isHDiv = w > (geo?.width || 595) * 0.35 && h <= 6 && !isTableRule(m, true);
    const isVDiv = h > (geo?.height || 842) * 0.30 && w <= 6 && !isTableRule(m, false);
    const isLargePanel = boxArea(m.b) > pageArea * 0.14 || h > (geo?.height || 842) * 0.32 || (w > (geo?.width || 595) * 0.65 && h > 45);
    return isHDiv || isVDiv || isLargePanel;
  };
  const isShortQuestionBadge = (m) => {
    if (!m || m.kind !== 'text' || !m.lines || m.lines.length !== 1) return false;
    const s = (m.lines[0].text || (m.lines[0].glyphs || []).map((g) => g.uni || '').join('')).trim();
    return /^(?:\d{1,2}[.)]?|\(\d{1,2}\))$/.test(s);
  };
  const isSectionHeadingAtom = (m) => !!(m && m.kind === 'text' && m.lines && m.lines.length === 1 && isSectionHeadingLine(m.lines[0]));
  // Strict rule: number-only atoms forming a left-aligned column that counts up 1,2,3,... (>=3 in a row)
  // are question numbers of a list; they stay their own blocks instead of gluing to the text beside them.
  const numSeq = new Set();
  {
    const nums = [];
    atoms.forEach((m) => { if (m.kind === 'text' && m.lines && m.lines[0] && m.lines[0].qNum) numSeq.add(m); });
    atoms.forEach((m) => {
      if (!isShortQuestionBadge(m)) return;
      const s = (m.lines[0].text || (m.lines[0].glyphs || []).map((g) => g.uni || '').join('')).trim();
      const v = /^\(?(\d{1,2})[.)]?\)?$/.exec(s);
      if (v) nums.push({ m, v: +v[1] });
    });
    const cols = [];
    for (const it of nums) {
      const col = cols.find((c) => Math.abs(c.x0 - it.m.b.x0) <= 3);
      if (col) col.items.push(it); else cols.push({ x0: it.m.b.x0, items: [it] });
    }
    for (const c of cols) {
      const its = c.items.sort((p, q) => p.m.b.y0 - q.m.b.y0);
      let run = [its[0]];
      const flush = () => { if (run.length >= 3) run.forEach((r) => numSeq.add(r.m)); };
      for (let k = 1; k < its.length; k++) {
        if (its[k].v === run[run.length - 1].v + 1) run.push(its[k]); else { flush(); run = [its[k]]; }
      }
      flush();
    }
  }
  const core = (a) => {
    if (a.kind !== 'text') return a.b;
    const s = a.size || 10;
    const first = a.lines[0], last = a.lines[a.lines.length - 1];
    return { x0: a.b.x0, x1: a.b.x1, y0: first.baseline - 0.72 * first.size, y1: last.baseline + 0.12 * last.size };
  };
  const cores = atoms.map(core);
  const bridges = atoms.map(isBridgeGfx);
  const headings = atoms.map(isSectionHeadingAtom);
  const order = Array.from({ length: n }, (_, k) => k).sort((p, q) => cores[p].y0 - cores[q].y0 || cores[p].x0 - cores[q].x0);
  // Precompute max vertical caption reach so sweep-line pruning is exact (zero missed pairs)
  let maxTextSz = 12;
  for (let k = 0; k < n; k++) if (atoms[k].kind === 'text' && (atoms[k].size || 10) > maxTextSz) maxTextSz = atoms[k].size;
  const maxReach = Math.max(24, 1.6 * maxTextSz + 4);
  for (let pi = 0; pi < n; pi++) {
    const i = order[pi];
    if (bridges[i]) continue;
    const A = atoms[i], a = cores[i];
    const yLimit = Math.max(a.y1, A.b.y1) + maxReach;
    for (let pj = pi + 1; pj < n; pj++) {
      const j = order[pj];
      if (bridges[j]) continue;
      const B = atoms[j], b = cores[j];
      if (b.y0 > yLimit && B.b.y0 > yLimit) break;
      const bothText = A.kind === 'text' && B.kind === 'text';
      if (bothText && headings[i] !== headings[j]) continue;
      // 1) overlap / containment
      if (intersectBox(a, b) && realContact(a, b)) {
        if (!bothText || vOverlap(a, b) > 0.25 * Math.min(a.y1 - a.y0, b.y1 - b.y0)) { uf.dbg(i, j, 'overlap', atoms); continue; }
      }
      const T = A.kind === 'text' ? A : (B.kind === 'text' ? B : null);
      const G = T === A ? B : A;
      // 2) badge / bullet glued horizontally to its text line
      if (T && G.kind !== 'text') {
        const s = T.size || 10;
        const firstLine = T.lines ? T.lines[0].b : T.b;
        const gArea = boxArea(G.b);
        if (gArea < (4 * s) * (4 * s) && hGap(firstLine, G.b) < 1.1 * s && hGap(firstLine, G.b) > -0.5 * s
          && vOverlap(firstLine, G.b) > 0.4 * Math.min(firstLine.y1 - firstLine.y0, G.b.y1 - G.b.y0)) { uf.dbg(i, j, 'badge', atoms); continue; }
        // caption right under/over an image or box, within its horizontal span
        if (G.kind === 'image' && !isPhotoSized(G.b) && T.b.y0 >= G.b.y1 - 2 && G.b.x1 - G.b.x0 > 2 * s && hOverlap(T.b, G.b) > 0.65 * Math.min(T.b.x1 - T.b.x0, G.b.x1 - G.b.x0) && vGap(T.b, G.b) < 1.2 * s && ((T.b.x1 - T.b.x0) < (G.b.x1 - G.b.x0) * 1.35 || (G.b.x1 - G.b.x0 < 95 && G.b.y1 - G.b.y0 < 95 && T.b.x1 - T.b.x0 < 95 && T.lines.length === 1 && Math.abs((T.b.x0 + T.b.x1) / 2 - (G.b.x0 + G.b.x1) / 2) < 20))) { uf.dbg(i, j, 'caption', atoms); continue; }
      }
      // 3) text-text on the same baseline, close together (e.g. number + text)
      if (bothText) {
        const s = Math.max(A.size, B.size);
        const qLeft = isShortQuestionBadge(A) && !numSeq.has(A) && B.b.x0 >= A.b.x0 - 2;
        const qRight = isShortQuestionBadge(B) && !numSeq.has(B) && A.b.x0 >= B.b.x0 - 2;
        const maxGap = (qLeft || qRight) ? 1.5 * s : 0.9 * s;
        if (!numSeq.has(A) && !numSeq.has(B) && A.lines.length === 1 && B.lines.length === 1 && Math.abs(A.lines[0].baseline - B.lines[0].baseline) < 0.3 * s && hGap(a, b) < maxGap && hGap(a, b) > -0.2 * s && !A.decor === !B.decor) { uf.dbg(i, j, 'textrow', atoms); continue; }
      }
      // 4) graphics touching each other (not two separate panels / tiles)
      if (!T && touches(A, B)) { uf.dbg(i, j, 'gfxtouch', atoms); continue; }
    }
  }
  const groups = new Map();
  atoms.forEach((a, i) => { const r = uf.find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(a); });
  let clusters = [...groups.values()].map((members) => ({ members, b: members.reduce((acc, m) => unionBox(acc, m.b), null) }));
  const isLargeBridgeCluster = (c) => {
    const cw = c.b.x1 - c.b.x0, ch = c.b.y1 - c.b.y0;
    return ch > (geo?.height || 842) * 0.35 || cw > (geo?.width || 595) * 0.60 || c.members.some(isBridgeGfx);
  };
  const isHeadingCluster = (c) => c.members.length === 1 && isSectionHeadingAtom(c.members[0]);
  // enforce: no two clusters overlap (without chaining across columns, headings, or large frames)
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const ca = clusters[i], cb = clusters[j];
        const ov = intersectBox(ca.b, cb.b);
        if (!ov) continue;
        if (boxArea(ov) < 0.5 || Math.min(ov.x1 - ov.x0, ov.y1 - ov.y0) < 1.5) continue; // hairline: trimmed later
        // A cluster's footprint is its members, not its bounding box: two
        // clusters merge only when their own ink actually overlaps. Bounding
        // boxes that merely intersect (an L-shaped card around a picture, a
        // tall list next to a wide title) stay separate blocks; ownership keeps
        // each one's glyphs and paths apart on move / delete / export.
        if (!membersOverlap(ca, cb)) continue;
        const aHasText = ca.members.some((m) => m.kind === 'text' && !m.decor);
        const bHasText = cb.members.some((m) => m.kind === 'text' && !m.decor);
        if ((isLargeBridgeCluster(ca) || isLargeBridgeCluster(cb)) && aHasText && bHasText) continue;
        if (aHasText && bHasText && (isHeadingCluster(ca) || isHeadingCluster(cb)) && !(isHeadingCluster(ca) && isHeadingCluster(cb))) continue;
        clusters[i] = { members: [...ca.members, ...cb.members], b: unionBox(ca.b, cb.b) };
        clusters.splice(j, 1); changed = true; break outer;
      }
    }
  }
  return clusters;
}

// rows: clusters sharing a horizontal band are moved together.
// Only genuine text/content signboard cards (not worksheet photo/badge slots) split rows horizontally.
function isCardCluster(c) {
  if (!c || !c.members || c.members.length < 2) return false;
  const cw = c.b.x1 - c.b.x0, ch = c.b.y1 - c.b.y0;
  if (cw < 55 || ch < 40) return false;
  const cArea = cw * ch;
  const hasFrame = c.members.some((m) => m.kind === 'path' && (m.fill || m.stroke) && boxArea(m.b) >= 0.65 * cArea);
  if (!hasFrame) return false;
  let imgArea = 0;
  let textChars = 0;
  for (const m of c.members) {
    if (m.kind === 'image') imgArea += boxArea(m.b);
    else if (m.kind === 'text' && !m.decor) {
      const s = (m.lines || []).map((l) => (l.text != null ? l.text : (l.glyphs || []).map((g) => g.uni || '').join(''))).join('');
      textChars += s.replace(/[\s.)\]:-]+/g, '').length;
    }
  }
  if (imgArea >= 0.45 * cArea) return false;
  if (textChars <= 3) return false;
  if (imgArea >= 0.25 * cArea && textChars <= 6) return false;
  return true;
}

// a real photo (not an icon / sticker) is its own block; its caption is a separate text block
const isPhotoSized = (b) => (b.x1 - b.x0) >= 100 && (b.y1 - b.y0) >= 100;
const hasPicture = (c) => !!(c.members && c.members.some((m) => m.kind === 'image'));

export function groupRows(clusters, geo, cols = null) {
  const items = clusters.map((c, i) => ({ c, i }));
  const uf = new UF(clusters.length);
  const maxH = geo.height * 0.28;
  const gutters = cols && Array.isArray(cols.gutters) ? cols.gutters : (cols && cols.x0 != null ? [cols] : []);
  const pureText = (c) => c.members && c.members.length > 0 && c.members.every((m) => m.kind === 'text' && !m.decor);
  for (let i = 0; i < clusters.length; i++) {
    for (let j = i + 1; j < clusters.length; j++) {
      if (pureText(clusters[i]) && pureText(clusters[j])) continue;
      // separate pictures sitting in one band (a photo grid) are independent blocks
      if (hasPicture(clusters[i]) && hasPicture(clusters[j])) continue;
      const a = clusters[i].b, b = clusters[j].b;
      // a standalone photo next to a separate text card/box stays its own block
      if (hasPicture(clusters[i]) !== hasPicture(clusters[j]) && hGap(a, b) >= 6) continue;
      if (gutters.length && crossesAnyGutter(a, b, gutters)) continue;
      if (isCardCluster(clusters[i]) && isCardCluster(clusters[j]) && hGap(a, b) >= 6) continue;
      if ((pureText(clusters[i]) || pureText(clusters[j])) && hGap(a, b) > 14) continue;
      const isBadgeSlot = (c) => {
        if (!c || !c.members || c.members.length < 2) return false;
        const area = Math.max(1, (c.b.x1 - c.b.x0) * (c.b.y1 - c.b.y0));
        const hasBigBox = c.members.some((m) => m.kind !== 'text' && boxArea(m.b) >= 0.5 * area);
        const tms = c.members.filter((m) => m.kind === 'text' && !m.decor);
        const chars = tms.reduce((s, m) => s + (m.lines || []).map((l) => l.text || '').join('').trim().length, 0);
        return hasBigBox && tms.length <= 2 && chars <= 6;
      };
      if (hGap(a, b) > (isBadgeSlot(clusters[i]) && isBadgeSlot(clusters[j]) ? 36 : 18)) continue;
      const ha = a.y1 - a.y0, hb = b.y1 - b.y0;
      if (ha > maxH || hb > maxH) continue;
      const ov = vOverlap(a, b);
      if (ov > 0.6 * Math.min(ha, hb) && Math.min(ha, hb) > 0.55 * Math.max(ha, hb)) uf.union(i, j);
    }
  }
  const rows = new Map();
  items.forEach(({ c, i }) => { const r = uf.find(i); if (!rows.has(r)) rows.set(r, []); rows.get(r).push(c); });
  return [...rows.values()];
}

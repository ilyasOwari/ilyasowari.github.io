// Block merge passes used by the segmentation pipeline (segment.js).
import { realContact, findLineBgBox, lineFontFamily, lineColorRgb, colorsDiffer, MAX_BLOCK_LINES, lineAllBold, lineAllItalic, isStructuralLineStart } from './cluster.js';
import { unionBox } from '../../core/geometry.js';
import { isLockedDiagram } from './diagramIslands.js';
import { crossesAnyGutter } from '../../core/pageColumns.js';
import { spreadRowStackBlocked } from './spreadRows.js';

let seq = 0;
export const nid = (p) => `${p}${Date.now().toString(36)}${(++seq).toString(36)}`;
const isBoldGlyph = (g) => {
  const f = g && (g.g ? g.g.font : g.font);
  return !!(f && f.style && f.style.weight >= 600);
};

// the real ink of a cluster: pictures / drawings exactly, text lines without
// their empty ascender / descender room
export function inkBox(c) {
  let u = null;
  const add = (b) => { u = u ? { x0: Math.min(u.x0, b.x0), y0: Math.min(u.y0, b.y0), x1: Math.max(u.x1, b.x1), y1: Math.max(u.y1, b.y1) } : { ...b }; };
  const walk = (m) => {
    if (m.kind === 'text' && m.lines) { for (const l of m.lines) { const hh = l.b.y1 - l.b.y0; add({ x0: l.b.x0, x1: l.b.x1, y0: l.b.y0 + hh * 0.2, y1: l.b.y1 - hh * 0.2 }); } return; }
    if (m.kind === 'text') { const hh = m.b.y1 - m.b.y0; add({ x0: m.b.x0, x1: m.b.x1, y0: m.b.y0 + hh * 0.2, y1: m.b.y1 - hh * 0.2 }); return; }
    add(m.b);
  };
  for (const m of c.members || []) walk(m);
  return u || c.b;
}
const inkOf = (bl) => bl.parts.reduce((u, p) => { const k = p._ink; if (!k) return u; return u ? { x0: Math.min(u.x0, k.x0), y0: Math.min(u.y0, k.y0), x1: Math.max(u.x1, k.x1), y1: Math.max(u.y1, k.y1) } : { ...k }; }, null);
// blocks whose real content overlaps are one thing (a picture and the label
// box sitting on it, a code and its caption...): never cut between them
export function detectColumnGutter(textAtoms, geo) {
  if (!geo || !Array.isArray(textAtoms) || textAtoms.length < 8) return null;
  const lines = textAtoms.filter((l) => l && !l.decor && l.b && (l.b.x1 - l.b.x0) < geo.width * 0.56);
  if (lines.length < 8) return null;
  let best = null;
  for (let x = Math.round(geo.width * 0.28); x <= Math.round(geo.width * 0.72); x += 4) {
    const L = [], R = [];
    let cross = 0;
    for (const l of lines) {
      if (l.b.x1 <= x + 1) L.push(l);
      else if (l.b.x0 >= x - 1) R.push(l);
      else cross++;
    }
    if (cross > 0 || L.length < 4 || R.length < 4) continue;
    const gx0 = Math.max(...L.map((l) => l.b.x1)), gx1 = Math.min(...R.map((l) => l.b.x0));
    if (gx1 - gx0 < 10) continue;
    const spanY = Math.min(Math.max(...L.map((l) => l.b.y1)), Math.max(...R.map((l) => l.b.y1)))
      - Math.max(Math.min(...L.map((l) => l.b.y0)), Math.min(...R.map((l) => l.b.y0)));
    if (spanY >= geo.height * 0.28 && (!best || gx1 - gx0 > best.w)) best = { x0: gx0, x1: gx1, w: gx1 - gx0 };
  }
  return best;
}
function blocksCrossGutter(a, b, gutter) {
  return crossesAnyGutter(a, b, gutter);
}
export function mergeInkOverlaps(blocks, gutter = null, geo = null) {
  // per part: a picture and the label box sitting on it, a code and its caption
  const hit = (P, Q) => P && Q && Math.min(P.x1, Q.x1) - Math.max(P.x0, Q.x0) > 0.3 && Math.min(P.y1, Q.y1) - Math.max(P.y0, Q.y0) > 0.3 && realContact(P, Q);
  const pageW = geo?.width || 595, pageH = geo?.height || 842, pageArea = Math.max(1, pageW * pageH);
  const isSpanningContainer = (bl) => geo && bl.parts.length === 1 && !bl.parts[0].editable
    && bl.parts[0].kind === 'graphic'
    && ((bl.bw > pageW * 0.65 && bl.bh > 45) || (bl.bw * bl.bh > pageArea * 0.14));
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < blocks.length && !again; i++) for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i], b = blocks[j];
      if (isSpanningContainer(a) || isSpanningContainer(b)) continue;
      if (blocksCrossGutter(a, b, gutter)) continue;
      if (!a.parts.some((p) => b.parts.some((q) => hit(p._ink, q._ink)))) continue;
      joinBlocks(a, b); blocks.splice(j, 1); again = true; break;
    }
  }
}

// Coalesce heavily overlapping opaque source-crop parts inside the same group block
// so an opaque sibling crop never paints over another sibling's text or duplicates boxes.
export function coalesceOverlappingGroupParts(blocks) {
  if (!Array.isArray(blocks) || !blocks.length) return;
  const isOpaqueCrop = (p) => !!(p && p.src && !p.obj && !p.diagram && !p.tp && Math.min(p.src.w, p.src.h) > 6);
  const ovBox = (a, b) => {
    const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return ix > 0 && iy > 0 ? ix * iy : 0;
  };
  for (const b of blocks) {
    if (!b || b._diagram || b.watermark || b._outerFrame || !Array.isArray(b.parts) || b.parts.length < 2) continue;
    let changed = false;
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < b.parts.length && !again; i++) {
        const p = b.parts[i];
        if (!isOpaqueCrop(p)) continue;
        for (let j = i + 1; j < b.parts.length; j++) {
          const q = b.parts[j];
          if (!isOpaqueCrop(q)) continue;
          const ov = ovBox(p.src, q.src);
          const minA = Math.max(1, Math.min(p.src.w * p.src.h, q.src.w * q.src.h));
          if (ov < minA * 0.12) continue;
          const x0 = Math.min(p.src.x, q.src.x), y0 = Math.min(p.src.y, q.src.y);
          const x1 = Math.max(p.src.x + p.src.w, q.src.x + q.src.w), y1 = Math.max(p.src.y + p.src.h, q.src.y + q.src.h);
          const u = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
          const invadesOther = blocks.some((o) => {
            if (o === b || o.watermark || o._outerFrame || o.behind) return false;
            const ob = { x: o.x, y: o.y, w: o.bw, h: o.bh };
            const uOv = ovBox(u, ob);
            if (uOv <= 6) return false;
            const curOv = ovBox(p.src, ob) + ovBox(q.src, ob);
            return uOv > curOv + 6;
          });
          if (invadesOther) continue;
          p.src = u;
          p.dw = u.w;
          p.dh = u.h;
          p.editable = !!(p.editable || q.editable);
          p.decor = !!(p.decor && q.decor);
          const hasGfx = p.kind === 'box' || q.kind === 'box' || p.kind === 'graphic' || q.kind === 'graphic' || p.kind === 'image' || q.kind === 'image';
          p.kind = p.editable ? (hasGfx ? 'box' : 'text') : ((p.kind === 'image' || q.kind === 'image') ? 'image' : 'graphic');
          if (p._ink && q._ink) p._ink = unionBox(p._ink, q._ink);
          else p._ink = p._ink || q._ink || { x0, y0, x1, y1 };
          b.parts.splice(j, 1);
          changed = true;
          again = true;
          break;
        }
      }
    }
    if (changed) {
      refit(b);
      if (b.parts.length === 1) b.kind = b.parts[0].kind;
    }
  }
}
// Keep thin long non-editable divider rules at the bottom (front) of a group's
// parts list so they never paint on top of overlapping logos, badges, or text.
export function orderGroupParts(parts) {
  if (!Array.isArray(parts) || parts.length < 2) return parts;
  const isThinRulePart = (p) => {
    if (!p || !p.src || p.editable || p.kind === 'text' || p.kind === 'image') return false;
    const w = p.src.w || p.dw || 0, h = p.src.h || p.dh || 0;
    return Math.min(w, h) <= 8 && Math.max(w, h) >= 60;
  };
  if (!parts.some(isThinRulePart)) return parts;
  const rules = [], rest = [];
  for (const p of parts) (isThinRulePart(p) ? rules : rest).push(p);
  return [...rules, ...rest];
}

export function joinBlocks(a, b) {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  const parts = orderGroupParts([...a.parts, ...b.parts]);
  parts.forEach((p) => { p.dx = p.src.x - x; p.dy = p.src.y - y; });
  a.parts = parts; a.x = x; a.y = y; a.origin = { x, y }; a.kind = 'group';
  a.bw = Math.max(...parts.map((p) => p.dx + p.dw)); a.bh = Math.max(...parts.map((p) => p.dy + p.dh));
  // a picture kept inside the block must not stay hidden under another part's erase of that same picture
  const imgs = parts.filter((p) => p.kind === 'image' && p.src);
  if (imgs.length) {
    for (const p of parts) {
      if (!p.erase || !p.erase.length) continue;
      p.erase = p.erase.filter((e) => !imgs.some((q) => q !== p && Math.abs(e.x - q.src.x) < 1.5 && Math.abs(e.y - q.src.y) < 1.5 && Math.abs(e.w - q.src.w) < 1.5 && Math.abs(e.h - q.src.h) < 1.5));
      if (!p.erase.length) delete p.erase;
    }
  }
}
// very small boxes right next to a bigger block (letter labels under photos,
// tick boxes...) belong to it

// small drawings with no text (frame pieces, ribbons, stars, underline bars)
// join the bigger block lying within a short radius, as long as the joined box
// does not run into any third block
export function mergeNearDecor(blocks, R = 6, gutter = null) {
  const gapOf = (a, b) => Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.bw, b.x + b.bw), Math.max(a.y, b.y) - Math.min(a.y + a.bh, b.y + b.bh));
  const deco = (b) => b.parts.every((p) => p.kind === 'graphic' || p.decor);
  const over = (a, r) => Math.min(a.x + a.bw, r.x1) - Math.max(a.x, r.x0) > 0.5 && Math.min(a.y + a.bh, r.y1) - Math.max(a.y, r.y0) > 0.5;
  for (let again = true, guard = 0; again && guard < 400; guard++) {
    again = false;
    for (const t of blocks) {
      if (!deco(t) || t.bw * t.bh >= 4000) continue;
      let best = null;
      for (const o of blocks) {
        if (o === t || o.bw * o.bh < 3 * t.bw * t.bh || blocksCrossGutter(t, o, gutter)) continue;
        const g = gapOf(t, o);
        const underCard = t.bw <= 65 && t.bh <= 32 && t.y >= o.y + o.bh - 2 && Math.abs((t.x + t.bw * 0.5) - (o.x + o.bw * 0.5)) <= o.bw * 0.35;
        if (g > (underCard ? 14 : R) || (best && g >= best.g)) continue;
        const u = { x0: Math.min(t.x, o.x), y0: Math.min(t.y, o.y), x1: Math.max(t.x + t.bw, o.x + o.bw), y1: Math.max(t.y + t.bh, o.y + o.bh) };
        if (blocks.some((q) => q !== t && q !== o && over(q, u))) continue;
        best = { o, g };
      }
      if (best) { joinBlocks(best.o, t); blocks.splice(blocks.indexOf(t), 1); again = true; break; }
    }
  }
}
// padding can make neighbouring blocks overlap by a hair: cut in the empty gap
// between their real content (never through a picture, drawing or text line)
export function resolvePadOverlaps(blocks, gutter = null, textAtoms = []) {
  const inkP = (p) => p._ink || { x0: p.src.x, y0: p.src.y, x1: p.src.x + p.src.w, y1: p.src.y + p.src.h };
  const box = (bl) => inkOf(bl) || { x0: bl.x, y0: bl.y, x1: bl.x + bl.bw, y1: bl.y + bl.bh };
  for (let again = true, guard = 0; again && guard < 200; guard++) {
    again = false;
    outer: for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i], b = blocks[j];
        const partsOverlap = a.parts.some((p) => b.parts.some((q) => Math.min(p.src.x + p.src.w, q.src.x + q.src.w) - Math.max(p.src.x, q.src.x) > 0 && Math.min(p.src.y + p.src.h, q.src.y + q.src.h) - Math.max(p.src.y, q.src.y) > 0));
        const ox = Math.min(a.x + a.bw, b.x + b.bw) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.bh, b.y + b.bh) - Math.max(a.y, b.y);
        if (ox <= 0 || oy <= 0) continue;
        if (a._diagram || b._diagram) {
          const vertD = oy <= ox;
          const other = a._diagram ? b : a;
          const diag = a._diagram ? a : b;
          if (!other._diagram && (vertD ? oy : ox) <= 5) {
            const d = (vertD ? oy : ox) + 0.05;
            if (vertD) shrink(other, other.y < diag.y ? 'bottom' : 'top', d, textAtoms);
            else shrink(other, other.x < diag.x ? 'right' : 'left', d, textAtoms);
          }
          continue;
        }
        if (!partsOverlap && (a._isGrid || b._isGrid) && Math.min(ox, oy) > 3) continue;
        const vert = oy <= ox;
        const first = vert ? (a.y < b.y ? a : b) : (a.x < b.x ? a : b), second = first === a ? b : a;
        const F = box(first), S = box(second);
        const lo = vert ? F.y1 : F.x1, hi = vert ? S.y0 : S.x0; // the clear gap between the two contents
        if (hi > lo) {
          const edge = vert ? first.y + first.bh : first.x + first.bw, start = vert ? second.y : second.x;
          const mid = Math.min(Math.max((edge + start) / 2, lo), hi);
          shrink(first, vert ? 'bottom' : 'right', edge - mid + 0.01, textAtoms); shrink(second, vert ? 'top' : 'left', mid - start + 0.01, textAtoms);
          continue;
        }
        const inkHit = a.parts.some((p) => b.parts.some((q) => {
          const P = inkP(p), Q = inkP(q);
          return Math.min(P.x1, Q.x1) - Math.max(P.x0, Q.x0) > 0.4 && Math.min(P.y1, Q.y1) - Math.max(P.y0, Q.y0) > 0.4;
        }));
        const aHasGfx = a.parts.some((p) => p.kind === 'image' || p.kind === 'graphic' || p.kind === 'box');
        const bHasGfx = b.parts.some((p) => p.kind === 'image' || p.kind === 'graphic' || p.kind === 'box');
        const aPureTxt = a.parts.every((p) => p.kind === 'text');
        const bPureTxt = b.parts.every((p) => p.kind === 'text');
        if (!inkHit && ((!partsOverlap && (vert ? oy : ox) <= 5) || (aHasGfx && bPureTxt) || (bHasGfx && aPureTxt))) {
          const d = (vert ? oy : ox) / 2 + 0.05;
          shrink(first, vert ? 'bottom' : 'right', d, textAtoms); shrink(second, vert ? 'top' : 'left', d, textAtoms);
          continue;
        }
        // no clear gap: parts that only sit beside the other block become their own block
        const beside = (bl, other, P) => (vert ? P.x1 <= other.x + 0.3 || P.x0 >= other.x + other.bw - 0.3 : P.y1 <= other.y + 0.3 || P.y0 >= other.y + other.bh - 0.3);
        for (const [bl, other] of [[second, first], [first, second]]) {
          if (bl.parts.length < 2) continue;
          const off = bl.parts.filter((p) => { const P = inkP(p); const bad = bl === second ? (vert ? P.y0 < lo : P.x0 < lo) : (vert ? P.y1 > hi : P.x1 > hi); return bad && beside(bl, other, { x0: p.src.x, y0: p.src.y, x1: p.src.x + p.src.w, y1: p.src.y + p.src.h }); });
          if (!off.length || off.length === bl.parts.length) continue;
          const ar = (ps) => ps.reduce((t, p) => t + p.src.w * p.src.h, 0);
          if (ar(off) > 0.3 * ar(bl.parts)) continue; // only small things (a code, a caption) are split off
          bl.parts = bl.parts.filter((p) => !off.includes(p));
          refit(bl);
          const nb = { id: nid('b'), kind: off.length > 1 ? 'group' : off[0].kind, x: 0, y: 0, s: 1, bw: 0, bh: 0, parts: off, origin: { x: 0, y: 0 } };
          refit(nb); if (bl.parts.length === 1) bl.kind = bl.parts[0].kind;
          blocks.push(nb);
          again = true; break outer;
        }
        // still tangled: never fuse opposite sides of a column gutter, nor two
        // objects that only graze each other (< 10% contact: two bubbles' tails)
        if (blocksCrossGutter(a, b, gutter)) continue;
        if (!a.parts.some((p) => b.parts.some((q) => realContact(inkP(p), inkP(q))))) continue;
        const gutterList = Array.isArray(gutter) ? gutter : (gutter ? [gutter] : []);
        if (gutterList.length) {
          const wideDeco = [a, b].find((q) => q.parts.every((p) => p.kind === 'graphic' || p.decor)
            && gutterList.some((g) => q.x < g.x0 && q.x + q.bw > g.x1));
          if (wideDeco) { wideDeco.behind = true; wideDeco.free = true; continue; }
        }
        joinBlocks(a, b); blocks.splice(j, 1); again = true; break outer;
      }
    }
  }
}
function refit(bl) {
  const ub = bl.parts.reduce((u, p) => unionBox(u, { x0: p.src.x, y0: p.src.y, x1: p.src.x + p.src.w, y1: p.src.y + p.src.h }), null);
  bl.x = ub.x0; bl.y = ub.y0; bl.bw = ub.x1 - ub.x0; bl.bh = ub.y1 - ub.y0; bl.origin = { x: ub.x0, y: ub.y0 };
  bl.parts.forEach((p) => { p.dx = p.src.x - ub.x0; p.dy = p.src.y - ub.y0; p.dw = p.src.w; p.dh = p.src.h; });
}
function ownedTextBox(bl, textAtoms) {
  let u = null;
  for (const l of textAtoms || []) {
    if (!l || l.decor || !l.b) continue;
    const cx = (l.b.x0 + l.b.x1) * 0.5, cy = (l.b.y0 + l.b.y1) * 0.5;
    if (cx < bl.x - 0.5 || cx > bl.x + bl.bw + 0.5 || cy < bl.y - 0.5 || cy > bl.y + bl.bh + 0.5) continue;
    u = u ? { x0: Math.min(u.x0, l.b.x0), y0: Math.min(u.y0, l.b.y0), x1: Math.max(u.x1, l.b.x1), y1: Math.max(u.y1, l.b.y1) } : { ...l.b };
  }
  return u;
}

function shrink(bl, side, d, textAtoms = []) {
  if (!(d > 0)) return;
  const tb = ownedTextBox(bl, textAtoms);
  const ik = inkOf(bl);
  const safe = {
    x0: tb ? Math.min(tb.x0, ik ? ik.x0 : tb.x0) : (ik ? ik.x0 : null),
    y0: tb ? Math.min(tb.y0, ik ? ik.y0 : tb.y0) : (ik ? ik.y0 : null),
    x1: tb ? Math.max(tb.x1, ik ? ik.x1 : tb.x1) : (ik ? ik.x1 : null),
    y1: tb ? Math.max(tb.y1, ik ? ik.y1 : tb.y1) : (ik ? ik.y1 : null),
  };
  if (side === 'bottom' && safe.y1 !== null) d = Math.min(d, Math.max(0, (bl.y + bl.bh) - (safe.y1 + 0.6)));
  if (side === 'top' && safe.y0 !== null) d = Math.min(d, Math.max(0, (safe.y0 - 0.6) - bl.y));
  if (side === 'right' && safe.x1 !== null) d = Math.min(d, Math.max(0, (bl.x + bl.bw) - (safe.x1 + 0.6)));
  if (side === 'left' && safe.x0 !== null) d = Math.min(d, Math.max(0, (safe.x0 - 0.6) - bl.x));
  if (!(d > 0.01)) return;
  for (const p of bl.parts) {
    if (side === 'bottom' && p.dy + p.dh > bl.bh - d - 0.01) { p.src.h -= d; p.dh -= d; }
    if (side === 'right' && p.dx + p.dw > bl.bw - d - 0.01) { p.src.w -= d; p.dw -= d; }
    if (side === 'top' && p.dy < d) { p.src.y += d; p.src.h -= d; p.dh -= d; p.dy = Math.max(0, p.dy - d); }
    if (side === 'left' && p.dx < d) { p.src.x += d; p.src.w -= d; p.dw -= d; p.dx = Math.max(0, p.dx - d); }
  }
  if (side === 'bottom') bl.bh -= d;
  if (side === 'right') bl.bw -= d;
  if (side === 'top') { bl.y += d; bl.bh -= d; bl.origin.y += d; }
  if (side === 'left') { bl.x += d; bl.bw -= d; bl.origin.x += d; }
}

// Small picture/QR code + adjacent short caption/title ("Track R.1") belong together

// Pattern recognition: consecutive sequential badge rows ("a-b-c-d" + "e-f-g", "1-2-3" + "4-5-6") form one grid block



function blockUniformLineInfo(b, textAtoms, gfx = [], pageBounds = null) {
  if (!b.parts.every((p) => p.kind === 'text') || b.bw > 280) return null;
  const lines = textAtoms
    .filter((l) => !l.decor && ((l.b.x0 + l.b.x1) / 2 >= b.x - 1) && ((l.b.x0 + l.b.x1) / 2 <= b.x + b.bw + 1)
      && ((l.b.y0 + l.b.y1) / 2 >= b.y - 1) && ((l.b.y0 + l.b.y1) / 2 <= b.y + b.bh + 1))
    .sort((p, q) => p.b.y0 - q.b.y0 || p.b.x0 - q.b.x0);
  if (!lines.length || lines.length > MAX_BLOCK_LINES) return null;
  const firstBold = lineAllBold(lines[0]);
  const firstItalic = lineAllItalic(lines[0]);
  const firstSize = lines[0].size || 10;
  const firstX = lines[0].b.x0;
  const firstFam = lineFontFamily(lines[0]);
  const firstRgb = lines[0].rgb ? lines[0].rgb.join(',') : '';
  const firstBg = findLineBgBox(lines[0], gfx, pageBounds);
  for (const l of lines) {
    if (l.b.y1 - l.b.y0 > 64) return null;
    if (Math.abs((l.size || 10) - firstSize) > 0.10 * Math.min(firstSize, l.size || 10)) return null;
    if (lineAllBold(l) !== firstBold || lineAllItalic(l) !== firstItalic) return null;
    const fam = lineFontFamily(l);
    if (firstFam && fam && fam !== firstFam) return null;
    if (findLineBgBox(l, gfx, pageBounds) !== firstBg) return null;
    const rgb = l.rgb ? l.rgb.join(',') : '';
    if (rgb !== firstRgb) return null;
    const txt = (l.glyphs || []).map((g) => g.uni || '').join('').trim();
    if (isStructuralLineStart(txt)) return null;
  }
  return {
    size: firstSize, bold: firstBold, italic: firstItalic, fontFamily: firstFam,
    rgb: firstRgb, bgBox: firstBg, lineCount: lines.length,
    lineH: lines[0].b.y1 - lines[0].b.y0, firstX, centerX: b.x + b.bw * 0.5,
  };
}

export function mergeAlignedUniformLines(blocks, textAtoms, gfx = [], geo = null) {
  const pageBounds = geo ? { x0: 0, y0: 0, x1: geo.width, y1: geo.height } : null;
  for (let again = true, guard = 0; again && guard < 120; guard++) {
    again = false;
    blocks.sort((p, q) => p.y - q.y || p.x - q.x);
    for (let i = 0; i < blocks.length && !again; i++) {
      const a = blocks[i];
      const ia = blockUniformLineInfo(a, textAtoms, gfx, pageBounds);
      if (!ia) continue;
      for (let j = i + 1; j < blocks.length; j++) {
        const b = blocks[j];
        if (b.y < a.y + a.bh - 2) continue;
        const vGap = b.y - (a.y + a.bh);
        if (vGap > Math.min(22, ia.size * 1.95)) break;
        const ib = blockUniformLineInfo(b, textAtoms, gfx, pageBounds);
        if (!ib || ib.bold !== ia.bold || ib.italic !== ia.italic || ib.rgb !== ia.rgb || ib.bgBox !== ia.bgBox) continue;
        if (ia.fontFamily && ib.fontFamily && ia.fontFamily !== ib.fontFamily) continue;
        if (ia.lineCount + ib.lineCount > MAX_BLOCK_LINES) continue;
        if (Math.abs(ib.size - ia.size) > 0.10 * Math.min(ia.size, ib.size)) continue;
        const sameLeft = Math.abs(ib.firstX - ia.firstX) <= 10;
        const sameCenter = Math.abs(ib.centerX - ia.centerX) <= 18;
        if (!sameLeft && !sameCenter) continue;
        if (spreadRowStackBlocked(a, b, blocks)) continue;
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x + a.bw, b.x + b.bw);
        const between = blocks.some((q) => q !== a && q !== b && !q.free && q.y + q.bh > a.y + a.bh + 1 && q.y < b.y - 1 && Math.min(q.x + q.bw, x1) > Math.max(q.x, x0));
        if (between) continue;
        const betweenGfx = gfx.some((g) => g !== ia.bgBox && (g.fill || g.stroke || g.kind === 'image')
          && (g.b.x1 - g.b.x0 > 8 || g.b.y1 - g.b.y0 > 8)
          && g.b.y1 > a.y + a.bh - 1 && g.b.y0 < b.y + 1
          && Math.min(g.b.x1, x1) > Math.max(g.b.x0, x0));
        if (betweenGfx) continue;
        joinBlocks(a, b); blocks.splice(j, 1); again = true; break;
      }
    }
  }
}

export function mergeAlignedBodyParagraphs(blocks, textAtoms, gfx, geo = null) {
  const pageBounds = geo ? { x0: 0, y0: 0, x1: geo.width, y1: geo.height } : null;
  const bodyInfo = (b) => {
    if (b.free || !b.parts.every((p) => p.kind === 'text' || (p.kind === 'graphic' && p.src.w <= 14 && p.src.h <= 14)) || b.bw < 180) return null;
    const lines = textAtoms.filter((l) => !l.decor
      && ((l.b.x0 + l.b.x1) / 2 >= b.x - 1) && ((l.b.x0 + l.b.x1) / 2 <= b.x + b.bw + 1)
      && ((l.b.y0 + l.b.y1) / 2 >= b.y - 1) && ((l.b.y0 + l.b.y1) / 2 <= b.y + b.bh + 1))
      .sort((p, q) => p.b.y0 - q.b.y0 || p.b.x0 - q.b.x0);
    if (!lines.length || lines.length > MAX_BLOCK_LINES) return null;
    const ns = lines.flatMap((l) => l.glyphs.filter((g) => !g.space));
    if (ns.length < 15) return null;
    if (lines.every(lineAllBold) || ns.filter(isBoldGlyph).length > ns.length * 0.80) return null;
    const fams = lines.map(lineFontFamily).filter(Boolean);
    return {
      size: lines[0].size || 10,
      allItalic: lines.every(lineAllItalic),
      startsStructural: isStructuralLineStart(lines[0].text || ''),
      lineCount: lines.length,
      fontFamily: fams[0] || '',
      rgb: lineColorRgb(lines[0]),
      bgBox: findLineBgBox(lines[0], gfx, pageBounds),
    };
  };
  for (let again = true, guard = 0; again && guard < 120; guard++) {
    again = false;
    blocks.sort((p, q) => p.y - q.y || p.x - q.x);
    for (let i = 0; i < blocks.length && !again; i++) {
      const a = blocks[i];
      const ia = bodyInfo(a);
      if (!ia) continue;
      for (let j = i + 1; j < blocks.length; j++) {
        const b = blocks[j];
        if (b.y < a.y + a.bh - 2) continue;
        const vGap = b.y - (a.y + a.bh);
        if (vGap > Math.max(22, ia.size * 1.95)) break;
        if (Math.abs(a.x - b.x) > 28) continue;
        const ib = bodyInfo(b);
        if (!ib || ib.startsStructural || ia.allItalic !== ib.allItalic) continue;
        if (ia.lineCount + ib.lineCount > MAX_BLOCK_LINES) continue;
        const maxSz = Math.max(ia.size, ib.size), minSz = Math.min(ia.size, ib.size);
        if ((maxSz - minSz) / Math.max(1, minSz) > 0.10) continue;
        if (ia.fontFamily && ib.fontFamily && ia.fontFamily !== ib.fontFamily) continue;
        if (colorsDiffer(ia.rgb, ib.rgb) || ia.bgBox !== ib.bgBox) continue;
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x + a.bw, b.x + b.bw);
        if (Math.min(a.x + a.bw, b.x + b.bw) - Math.max(a.x, b.x) < 0.6 * Math.min(a.bw, b.bw)) continue;
        const betweenBlk = blocks.some((q) => q !== a && q !== b && !q.free && q.y + q.bh > a.y + a.bh + 1 && q.y < b.y - 1 && Math.min(q.x + q.bw, x1) > Math.max(q.x, x0));
        if (betweenBlk) continue;
        const betweenGfx = gfx.some((g) => g !== ia.bgBox && (g.fill || g.stroke || g.kind === 'image') && (g.b.x1 - g.b.x0 > 8 || g.b.y1 - g.b.y0 > 8) && g.b.y1 > a.y + a.bh - 1 && g.b.y0 < b.y + 1 && Math.min(g.b.x1, x1) > Math.max(g.b.x0, x0));
        if (betweenGfx) continue;
        joinBlocks(a, b); blocks.splice(j, 1); again = true; break;
      }
    }
  }
}

export function mergeChecklistBlocks(blocks, textAtoms, gfx) {
  const infoOf = (b) => {
    if (b.free || b.bw < 140) return null;
    if (!b.parts.every((p) => p.kind === 'text' || (p.kind === 'graphic' && p.src.w <= 22 && p.src.h <= 22))) return null;
    const lines = textAtoms.filter((l) => !l.decor
      && ((l.b.x0 + l.b.x1) / 2 >= b.x - 1) && ((l.b.x0 + l.b.x1) / 2 <= b.x + b.bw + 1)
      && ((l.b.y0 + l.b.y1) / 2 >= b.y - 1) && ((l.b.y0 + l.b.y1) / 2 <= b.y + b.bh + 1));
    if (!lines.length || lines.length > MAX_BLOCK_LINES) return null;
    const ns = lines.flatMap((l) => l.glyphs.filter((g) => !g.space));
    if (ns.length < 10) return null;
    if (lines.every(lineAllBold) || ns.filter(isBoldGlyph).length > ns.length * 0.80) return null;
    const hasBox = b.parts.some((p) => p.kind === 'graphic');
    const textX = Math.min(...lines.map((l) => l.b.x0));
    const fams = lines.map(lineFontFamily).filter(Boolean);
    return {
      size: lines[0].size || 10, hasBox, textX,
      lineCount: lines.length, allItalic: lines.every(lineAllItalic), fontFamily: fams[0] || '',
    };
  };
  for (let again = true, guard = 0; again && guard < 120; guard++) {
    again = false;
    blocks.sort((p, q) => p.y - q.y || p.x - q.x);
    for (let i = 0; i < blocks.length && !again; i++) {
      const a = blocks[i];
      const ia = infoOf(a);
      if (!ia) continue;
      for (let j = i + 1; j < blocks.length; j++) {
        const b = blocks[j];
        if (b.y < a.y + a.bh - 2) continue;
        const vGap = b.y - (a.y + a.bh);
        if (vGap > Math.max(22, ia.size * 2.2)) break;
        const ib = infoOf(b);
        if (!ib || (!ia.hasBox && !ib.hasBox) || Math.abs(ib.size - ia.size) > 0.10 * Math.min(ia.size, ib.size)) continue;
        if (ia.allItalic !== ib.allItalic || ia.lineCount + ib.lineCount > MAX_BLOCK_LINES) continue;
        if (ia.fontFamily && ib.fontFamily && ia.fontFamily !== ib.fontFamily) continue;
        if (Math.abs(a.x - b.x) > 22 && Math.abs(ia.textX - ib.textX) > 16) continue;
        const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x + a.bw, b.x + b.bw);
        const betweenBlk = blocks.some((q) => q !== a && q !== b && !q.free && q.y + q.bh > a.y + a.bh + 1 && q.y < b.y - 1 && Math.min(q.x + q.bw, x1) > Math.max(q.x, x0));
        if (betweenBlk) continue;
        const betweenGfx = gfx.some((g) => (g.fill || g.stroke) && g.b.y1 > a.y + a.bh - 1 && g.b.y0 < b.y + 1 && Math.min(g.b.x1, x1) > Math.max(g.b.x0, x0) && (g.b.x1 - g.b.x0 > 16 || g.b.y1 - g.b.y0 > 16));
        if (betweenGfx) continue;
        joinBlocks(a, b); blocks.splice(j, 1); again = true; break;
      }
    }
  }
}

// glyph centre (segmentation glyphs carry b; analysed ones ucx/ucy)
const gcx = (g) => g.ucx ?? (g.b ? (g.b.x0 + g.b.x1) / 2 : NaN);
const gcy = (g) => g.ucy ?? (g.b ? (g.b.y0 + g.b.y1) / 2 : NaN);

// Prevent blocks/parts (e.g. an illustration/badge group whose bounding box
// extends beside neighboring prose) from rendering or stealing foreign glyphs.
// Universal ruled-grid cell absorption:
// When a part contains a genuine multi-cell ruled grid (>=3 H & >=2 V or
// >=2 H & >=3 V distinct grid coordinates), any text part/block sitting
// strictly inside that grid's bounding box belongs to the table itself—not
// as an overlapping sibling part that would strip glyphs out of the grid.
function isRuledGridRect(rect, gfx) {
  if (!rect || !Array.isArray(gfx) || rect.w < 40 || rect.h < 24) return false;
  const x0 = rect.x - 3, y0 = rect.y - 3, x1 = rect.x + rect.w + 3, y1 = rect.y + rect.h + 3;
  const hYs = [], vXs = [];
  const addCoord = (arr, v) => { if (!arr.some((c) => Math.abs(c - v) <= 3)) arr.push(v); };
  for (const g of gfx) {
    if (!g || g.kind !== 'path' || !(g.stroke || g.fill) || !g.b) continue;
    if (g.b.x0 < x0 || g.b.x1 > x1 || g.b.y0 < y0 || g.b.y1 > y1) continue;
    const gw = g.b.x1 - g.b.x0, gh = g.b.y1 - g.b.y0;
    if (gh <= 4 && gw >= Math.min(28, rect.w * 0.25)) {
      addCoord(hYs, (g.b.y0 + g.b.y1) * 0.5);
    } else if (gw <= 4 && gh >= Math.min(18, rect.h * 0.2)) {
      addCoord(vXs, (g.b.x0 + g.b.x1) * 0.5);
    } else if (g.item && (g.item.isRect || g.item.axisBox) && gw >= 18 && gh >= 10) {
      addCoord(hYs, g.b.y0); addCoord(hYs, g.b.y1);
      addCoord(vXs, g.b.x0); addCoord(vXs, g.b.x1);
    }
  }
  return (hYs.length >= 3 && vXs.length >= 2) || (hYs.length >= 2 && vXs.length >= 3);
}

export function absorbTableCellParts(blocks, gfx) {
  if (!Array.isArray(blocks) || !blocks.length || !Array.isArray(gfx)) return;
  const strictlyInside = (child, host, tol = 2.5) => (
    child.x >= host.x - tol && child.x + child.w <= host.x + host.w + tol
    && child.y >= host.y - tol && child.y + child.h <= host.y + host.h + tol
    && (child.w * child.h) < (host.w * host.h) * 0.85
  );
  // 1) Collect all ruled-grid host parts across blocks
  const hosts = [];
  for (const b of blocks) {
    if (!b || b._diagram || b.watermark || b._outerFrame || b.free) continue;
    for (const p of b.parts || []) {
      if (p && p.src && isRuledGridRect(p.src, gfx)) hosts.push({ b, p });
    }
  }
  if (!hosts.length) return;
  // 2) Intra-block: absorb overlapping interior pure-text parts into their grid host part
  for (const { b, p: host } of hosts) {
    if (!b.parts || b.parts.length < 2 || !b.parts.includes(host)) continue;
    const keep = [];
    let absorbed = false;
    for (const q of b.parts) {
      if (q !== host && q.src && q.kind === 'text' && q.editable && !q.decor && strictlyInside(q.src, host.src)) {
        if (q._ink) host._ink = host._ink ? unionBox(host._ink, q._ink) : { ...q._ink };
        host.editable = true;
        absorbed = true;
      } else {
        keep.push(q);
      }
    }
    if (absorbed) {
      b.parts = keep;
      const ub = keep.reduce((u, pt) => unionBox(u, { x0: pt.src.x, y0: pt.src.y, x1: pt.src.x + pt.src.w, y1: pt.src.y + pt.src.h }), null);
      if (ub) {
        b.x = ub.x0; b.y = ub.y0; b.bw = ub.x1 - ub.x0; b.bh = ub.y1 - ub.y0; b.origin = { x: ub.x0, y: ub.y0 };
        for (const pt of keep) { pt.dx = pt.src.x - ub.x0; pt.dy = pt.src.y - ub.y0; }
      }
      if (b.parts.length === 1) b.kind = b.parts[0].kind;
    }
  }
  // 3) Inter-block: absorb standalone pure-text blocks sitting strictly inside a grid host
  for (let i = blocks.length - 1; i >= 0; i--) {
    const tb = blocks[i];
    if (!tb || tb._diagram || tb.watermark || tb._outerFrame || tb.free) continue;
    if (!tb.parts || !tb.parts.length || !tb.parts.every((q) => q.kind === 'text' && q.editable && !q.decor && q.src)) continue;
    const tRect = { x: tb.x, y: tb.y, w: tb.bw, h: tb.bh };
    const hit = hosts.find(({ b, p }) => b !== tb && blocks.includes(b) && strictlyInside(tRect, p.src));
    if (!hit) continue;
    for (const q of tb.parts) {
      if (q._ink) hit.p._ink = hit.p._ink ? unionBox(hit.p._ink, q._ink) : { ...q._ink };
    }
    hit.p.editable = true;
    blocks.splice(i, 1);
  }
}

export function isolateForeignBlockGlyphs(blocks, textAtoms, glyphs) {
  if (!Array.isArray(blocks) || !blocks.length || !Array.isArray(glyphs) || !glyphs.length) return;
  const partInk = (p) => p._ink || (p.src ? { x0: p.src.x, y0: p.src.y, x1: p.src.x + p.src.w, y1: p.src.y + p.src.h } : null);
  const inBox = (r, x, y) => r && x >= r.x0 - 0.5 && x <= r.x1 + 0.5 && y >= r.y0 - 0.5 && y <= r.y1 + 0.5;
  const lineOwners = new Map();
  for (const l of textAtoms || []) {
    if (!l || l.decor || !l.b || !l.glyphs) continue;
    const cx = (l.b.x0 + l.b.x1) * 0.5, cy = (l.b.y0 + l.b.y1) * 0.5;
    let owner = null, bestArea = Infinity;
    for (const b of blocks) {
      if (!b || b.watermark || b._outerFrame || b._diagram) continue;
      for (const p of b.parts || []) {
        if (!p.editable || !p.src) continue;
        const ik = partInk(p);
        if (inBox(ik, cx, cy)) {
          const area = Math.max(1, p.src.w * p.src.h);
          if (area < bestArea) { bestArea = area; owner = { b, p }; }
        }
      }
    }
    if (owner) {
      for (const g of l.glyphs) lineOwners.set(g.idx, owner);
    }
  }
  for (const b of blocks) {
    if (!b || b.watermark || b._outerFrame) continue;
    for (const p of b.parts || []) {
      if (!p.src) continue;
      if (p.diagram) continue;
      const sx0 = p.src.x - 1, sy0 = p.src.y - 1, sx1 = p.src.x + p.src.w + 1, sy1 = p.src.y + p.src.h + 1;
      const rm = p.removedG ? new Set(p.removedG) : new Set();
      let changed = false;
      for (const g of glyphs) {
        if (!g || rm.has(g.idx)) continue;
        const gx = gcx(g), gy = gcy(g);
        if (!(gx >= sx0 && gx <= sx1 && gy >= sy0 && gy <= sy1)) continue;
        const own = lineOwners.get(g.idx);
        // each glyph is drawn by one part only: a graphic keeps the text no
        // text part owns (word-art titles), a sibling part's text is not repeated
        if (!p.editable || (own && own.b === b && own.p !== p)) {
          if (own && own.p !== p) { rm.add(g.idx); changed = true; }
          continue;
        }
        if (own && own.b !== b && own.p !== p) {
          const ik = partInk(p);
          if (!ik || !inBox(ik, gx, gy)) { rm.add(g.idx); changed = true; }
        }
      }
      if (changed) p.removedG = [...rm];
    }
  }
}

// A word-art label sitting on a locked drawing (glyph ink only), or a second
// layer of the same drawing (e.g. the desk and the person of a seating-plan
// icon, same box), belongs to that drawing: its glyphs join the drawing's own glyphs,
// so the label never moves apart from its plate. Only its text is live on top.
export function labelsIntoDiagrams(blocks, gfx, glyphs) {
  const inside = (r, o) => r.x >= o.x - 2 && r.y >= o.y - 2 && r.x + r.w <= o.x + o.w + 2 && r.y + r.h <= o.y + o.h + 2;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (!b || b._diagram || b.watermark || !(b.parts || []).length || !b.parts.every((p) => p.src && !p.editable && p.kind === 'graphic')) continue;
    const r = { x: b.x, y: b.y, w: b.bw, h: b.bh };
    const host = blocks.find((d) => d !== b && isLockedDiagram(d) && d.parts.length === 1 && Array.isArray(d.parts[0].keepG) && inside(r, { x: d.x, y: d.y, w: d.bw, h: d.bh }));
    if (!host) continue;
    const inR = (x, y) => b.parts.some((p) => x >= p.src.x && y >= p.src.y && x <= p.src.x + p.src.w && y <= p.src.y + p.src.h);
    const kept = new Set(host.parts[0].keep || []);
    const ownGfx = gfx.map((g, gi) => (g && g.b && !kept.has(gi) && inR((g.b.x0 + g.b.x1) / 2, (g.b.y0 + g.b.y1) / 2) ? gi : -1)).filter((gi) => gi >= 0);
    // paths of its own: only a second layer of the same drawing (covering most of it) joins
    if (ownGfx.length && b.bw * b.bh < 0.5 * host.bw * host.bh) continue;
    const own = glyphs.filter((g) => g && !g.invisible && inR(gcx(g), gcy(g))).map((g) => g.idx);
    if (!own.length && !ownGfx.length) continue;
    const hp = host.parts[0];
    hp.keepG = [...new Set([...hp.keepG, ...own])].sort((x, y) => x - y);
    if (ownGfx.length) hp.keep = [...new Set([...(hp.keep || []), ...ownGfx])].sort((x, y) => x - y);
    blocks.splice(i, 1);
  }
}

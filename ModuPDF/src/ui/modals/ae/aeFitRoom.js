// Vertical growth in Düzenle (line spacing, extra lines): the background grows
// and the blocks below are pushed down; when even then the page has no room
// (page bottom reached), the edited lines are shrunk uniformly - positions
// about the first line and the font size together - until they fit.
// A size the user typed is never overridden; below MIN_PT nothing shrinks
// further (the overflow is left as it is and reported on T.fitWarn).
import { t } from '../../../i18n/i18n.js';
import { toast } from '../../common/toast.js';

export const MIN_PT = 6.5;

// tell the user once per editor session why the lines still run past the room
function warn(T, kind) {
  if (T.fitWarn === kind) return;
  T.fitWarn = kind;
  try { toast(t(kind === 'min-size' ? 'aeFitMinSize' : 'aeFitTypedSize'), { error: true }); } catch { /* no DOM (tests) */ }
}

// free room under the edited area on the page: the area plus every block below
// it in the same columns may move down until the page bottom (minus margin)
export function roomBelow(T, margin = 8) {
  const { page, R, ctx } = T || {};
  if (!page || !R) return Infinity;
  const ids = new Set((ctx && ctx.ids) || []);
  let low = R.y + R.h;
  for (const b of page.blocks || []) {
    if (ids.has(b.id) || b._ghostBg || b._cleanBg || b.behind || b.watermark || b._outerFrame) continue;
    const s = b.s || 1, bw = b.bw * s, bh = b.bh * s;
    if (Math.min(b.x + bw, R.x + R.w) - Math.max(b.x, R.x) > 1 && b.y >= R.y + R.h - 2) low = Math.max(low, b.y + bh);
  }
  return Math.max(0, (page.h || 842) - margin - low);
}

// Cascade vertical room below `R`: sums only the heights of blocks below `R` in its
// columns, leaving free vertical gaps between them available before shrinking fonts.
export function cascadeRoomBelow(T, margin = 8) {
  const { page, R, ctx } = T || {};
  if (!page || !R) return Infinity;
  const ids = new Set((ctx && ctx.ids) || []);
  const ivs = [];
  for (const b of page.blocks || []) {
    if (ids.has(b.id) || b.free || b._ghostBg || b._cleanBg || b.behind || b.watermark || b._outerFrame) continue;
    const s = b.s || 1, bw = b.bw * s, bh = b.bh * s;
    if (Math.min(b.x + bw, R.x + R.w) - Math.max(b.x, R.x) > 1 && b.y >= R.y + R.h - 2) {
      ivs.push([b.y, b.y + bh]);
    }
  }
  if (!ivs.length) return Math.max(0, (page.h || 842) - margin - (R.y + R.h));
  ivs.sort((a, b) => a[0] - b[0]);
  const merged = [ivs[0].slice()];
  for (let i = 1; i < ivs.length; i++) {
    const last = merged[merged.length - 1];
    if (ivs[i][0] <= last[1] + 1) last[1] = Math.max(last[1], ivs[i][1]);
    else merged.push(ivs[i].slice());
  }
  const occupiedH = merged.reduce((sum, [y0, y1]) => sum + Math.max(0, y1 - y0) + 1, 0);
  return Math.max(0, (page.h || 842) - margin - (R.y + R.h) - occupiedH);
}

const zOfParas = (paras) => {
  for (const p of paras || []) for (const r of (p && p.st) || []) if (r && r.s && r.s.z > 0) return Number(r.s.z);
  return 0;
};

// the font sizes of the lines' sections, or null when one was set by the user
function sizesOf(T, texts) {
  const out = [];
  for (const s of T.sections || []) {
    if (!texts.includes(s.o) || !s.ed || !s.ed.sizeOf) continue;
    const orig = s._fitOrigZ || zOfParas(s.model && s.model.paras) || s.ed.baseSize || 0;
    const cur = s.ed.sizeOf(s.ed.wholeRange());
    if (!(orig > 0) || cur == null) return null;
    if (Math.abs(cur - orig) > 0.05 && !(s._fitZ && Math.abs(cur - s._fitZ) <= 0.05)) return null;
    out.push({ s, orig, cur });
  }
  return out;
}

// undo the last shrink of incrementally positioned lines (before moving them again)
export function unfitLines(members, state) {
  const k = (state && state._fitK) || 1;
  if (k === 1) return;
  const ms = (members || []).filter((m) => m && !m.deleted && m._base);
  if (!ms.length) return;
  const top = Math.min(...ms.map((m) => m._base.y));
  for (const m of ms) m.y = top + (m.y - top) / k;
  state._fitK = 1;
}

// k = (H0 + room) / (H0 + need): the lines (top fixed) end exactly at the room
export function fitFactor(H0, need, room, minK = 0) {
  if (!(need > room + 0.5) || !(H0 + need > 0)) return 1;
  return Math.max(minK, Math.min(1, (H0 + room) / (H0 + need)));
}

// members: everything that moves with the lines (texts, choices, bars ...).
// state: where the last factor is kept when the positions are incremental
// (a stack); null when the caller lays the lines out from scratch (row card).
// Returns the factor used (1 = no shrink needed / allowed).
export function fitLinesToRoom(T, members, place, state = null) {
  const ms = (members || []).filter((m) => m && !m.deleted && m._base && m.type !== 'img' && !(T.isUnit && T.isUnit(m)));
  const texts = ms.filter((m) => m.type === 'text');
  if (texts.length < 2) return 1;
  const top = Math.min(...ms.map((m) => m._base.y));
  const prevK = (state && state._fitK) || 1;
  if (prevK !== 1) for (const m of ms) m.y = top + (m.y - top) / prevK;
  const H0 = Math.max(...ms.map((m) => m._base.y + m._base.h)) - top;
  const need = Math.max(...ms.map((m) => m.y + m.h)) - (top + H0);
  const sizes = sizesOf(T, texts);
  const room = cascadeRoomBelow(T);
  const want = fitFactor(H0, need, room);
  const done = (k) => { if (state) state._fitK = k; if (k !== prevK) for (const m of ms) place(m); return k; };
  if (want >= 1 && !(sizes && sizes.some((x) => x.s._fitZ))) return done(1);
  if (!sizes) { if (want < 1) warn(T, 'typed-size'); return done(1); }
  const minK = Math.max(...sizes.map((x) => MIN_PT / x.orig));
  const k = Math.max(want, Math.min(1, minK));
  if (want < minK) warn(T, 'min-size');
  for (const m of ms) { m.y = top + (m.y - top) * k; place(m); }
  for (const x of sizes) {
    const z = k < 1 ? Math.round(x.orig * k * 10) / 10 : x.orig;
    x.s._fitOrigZ = x.orig;
    if (Math.abs(x.cur - z) <= 0.05) continue;
    x.s._fitZ = k < 1 ? z : 0;
    x.s.ed.applyStyle({ setSize: z }, x.s.ed.wholeRange(), { batch: true });
  }
  if (state) state._fitK = k;
  return k;
}

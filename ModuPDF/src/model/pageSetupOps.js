// Page geometry standardization ("Sayfa Yapısı"): Portrait/Landscape + standard sizes (A4/A3/A5/Letter)
// while scaling blocks uniformly to avoid overflow and preserving original source references.
import { blockRect, newId } from './blockOps.js';

export const PAGE_PRESETS = {
  A4: [595, 842],
  A3: [842, 1191],
  A5: [420, 595],
  Letter: [612, 792],
};

export function resolveTargetPageSize(curW, curH, preset = 'A4', orientation = 'portrait') {
  const base = preset === 'keep'
    ? [Math.min(curW || 595, curH || 842), Math.max(curW || 595, curH || 842)]
    : (PAGE_PRESETS[preset] || PAGE_PRESETS.A4);
  const a = Math.min(base[0], base[1]);
  const b = Math.max(base[0], base[1]);
  return orientation === 'landscape' ? { w: b, h: a } : { w: a, h: b };
}

export function detectPresetKey(w, h) {
  const lo = Math.min(w || 0, h || 0), hi = Math.max(w || 0, h || 0);
  for (const [k, [pw, ph]] of Object.entries(PAGE_PRESETS)) {
    if (Math.abs(lo - pw) <= 6 && Math.abs(hi - ph) <= 6) return k;
  }
  return 'keep';
}

function detachPageSourceRefs(session, page) {
  const oldSi = page.srcIndex;
  if (oldSi === null || oldSi === undefined) return;
  const an = session && typeof session.analysis === 'function' ? session.analysis(oldSi) : null;

  if (an && an.bgItemSet && an.bgItemSet.size && !page.whiteBg && !page.blocks.some((b) => b._cleanBg)) {
    const bgIdx = [];
    const gfx = (an.atoms && an.atoms.gfx) || [];
    for (let gi = 0; gi < gfx.length; gi++) {
      const g = gfx[gi];
      if (!g || !g.item || !an.bgItemSet.has(g.item)) continue;
      if (g.fill && !g.stroke && Array.isArray(g.rgb) && g.rgb[0] >= 252 && g.rgb[1] >= 252 && g.rgb[2] >= 252) continue;
      if (g.b) bgIdx.push(gi);
    }
    if (bgIdx.length) {
      const x0 = Math.min(...bgIdx.map((gi) => gfx[gi].b.x0));
      const y0 = Math.min(...bgIdx.map((gi) => gfx[gi].b.y0));
      const x1 = Math.max(...bgIdx.map((gi) => gfx[gi].b.x1));
      const y1 = Math.max(...bgIdx.map((gi) => gfx[gi].b.y1));
      if (x1 > x0 + 2 && y1 > y0 + 2) {
        page.blocks.unshift({
          id: newId('b'),
          kind: 'group',
          x: x0, y: y0, s: 1, bw: x1 - x0, bh: y1 - y0,
          free: true, behind: true, from: oldSi,
          parts: [{
            id: newId('p'), kind: 'obj', obj: 'bg',
            src: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
            full: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
            keep: bgIdx, keepG: [], editable: false,
            dx: 0, dy: 0, dw: x1 - x0, dh: y1 - y0, sc: 1,
          }],
        });
      }
    }
  }

  const persistentErases = [
    ...(page.erase || []),
    ...(page.deleted || []).filter((d) => d.fill || d.mode === 'white'),
  ];
  for (const b of page.blocks) {
    if (!b.inserted && (b.from === undefined || b.from === null)) {
      if ((b.parts || []).some((p) => p.src)) b.from = oldSi;
    }
    if (persistentErases.length && !b.inserted) {
      for (const p of b.parts || []) {
        if (!p.src || p.addedText || p.addedTable) continue;
        for (const e of persistentErases) {
          const ix0 = Math.max(p.src.x, e.x), iy0 = Math.max(p.src.y, e.y);
          const ix1 = Math.min(p.src.x + p.src.w, e.x + e.w), iy1 = Math.min(p.src.y + p.src.h, e.y + e.h);
          if (ix1 > ix0 + 0.5 && iy1 > iy0 + 0.5) {
            p.erase = p.erase || [];
            p.erase.push({ ...e, x: ix0, y: iy0, w: ix1 - ix0, h: iy1 - iy0 });
          }
        }
      }
    }
  }
  page.srcIndex = null;
  page.deleted = [];
  page.erase = [];
}

/**
 * Standardize `page` to `(newW, newH)` points, preserving original page blocks
 * and scaling proportionally when necessary so nothing overflows the target page.
 */
export function standardizePageToSize(session, page, newW, newH) {
  if (!page || !(newW > 40) || !(newH > 40)) return false;
  if (Math.abs(newW - page.w) < 0.8 && Math.abs(newH - page.h) < 0.8) return false;
  if (session && typeof session.ensurePage === 'function') session.ensurePage(page);
  page.blocks = page.blocks || [];

  detachPageSourceRefs(session, page);

  if (page.blocks.length) {
    const rs = page.blocks.map(blockRect);
    const cx0 = Math.min(...rs.map((r) => r.x));
    const cy0 = Math.min(...rs.map((r) => r.y));
    const cx1 = Math.max(...rs.map((r) => r.x + r.w));
    const cy1 = Math.max(...rs.map((r) => r.y + r.h));
    const cw = Math.max(1, cx1 - cx0);
    const ch = Math.max(1, cy1 - cy0);

    const hasFullBleed = page.blocks.some((b) => {
      if (!b.behind && !b._cleanBg) return false;
      const r = blockRect(b);
      return r.w >= page.w * 0.9 && r.h >= page.h * 0.9;
    });
    const pad = hasFullBleed ? 0 : Math.min(20, Math.round(Math.min(newW, newH) * 0.035));
    const availW = Math.max(40, newW - 2 * pad);
    const availH = Math.max(40, newH - 2 * pad);
    const k = Math.min(1, availW / cw, availH / ch);

    const nx0 = (newW - cw * k) * 0.5;
    const ny0 = k < 0.999
      ? (newH - ch * k) * 0.5
      : Math.max(pad, Math.min(newH - ch - pad, cy0 + (newH - page.h) * 0.5));

    for (const b of page.blocks) {
      b.x = nx0 + (b.x - cx0) * k;
      b.y = ny0 + (b.y - cy0) * k;
      b.s = (b.s || 1) * k;
    }
  }

  page.w = Math.round(newW * 100) / 100;
  page.h = Math.round(newH * 100) / 100;
  page.version = (page.version || 0) + 1;
  return true;
}

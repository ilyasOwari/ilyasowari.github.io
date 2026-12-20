// While a picture / mixed block is selected it is lifted above everything
// (z 15) so its handles win - and the live text lying on it disappears behind
// it. This draws a temporary outline copy of that text on top (transparent
// fill, visible stroke). Display only: no model, history or export change.
import { blockRect } from '../../model/blockOps.js';

const overlaps = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

// Returns false when the selected picture is transparent right over the text
// (e.g. a hollow starburst outline or L-shaped cutout): the real text already
// shines straight through, so drawing a sketch copy on top would double it up.
function isOpaqueOverText(srec, sr, tr) {
  try {
    const media = srec && srec.el && srec.el.querySelector('canvas, img');
    if (!media) return true;
    const mw = media.tagName === 'IMG' ? media.naturalWidth : media.width;
    const mh = media.tagName === 'IMG' ? media.naturalHeight : media.height;
    if (!mw || !mh) return true;
    const ix0 = Math.max(sr.x, tr.x), iy0 = Math.max(sr.y, tr.y);
    const ix1 = Math.min(sr.x + sr.w, tr.x + tr.w), iy1 = Math.min(sr.y + sr.h, tr.y + tr.h);
    if (ix1 <= ix0 || iy1 <= iy0) return false;
    const pts = [
      [(ix0 + ix1) * 0.5, (iy0 + iy1) * 0.5],
      [ix0 + (ix1 - ix0) * 0.25, iy0 + (iy1 - iy0) * 0.3],
      [ix0 + (ix1 - ix0) * 0.75, iy0 + (iy1 - iy0) * 0.3],
      [ix0 + (ix1 - ix0) * 0.25, iy0 + (iy1 - iy0) * 0.7],
      [ix0 + (ix1 - ix0) * 0.75, iy0 + (iy1 - iy0) * 0.7],
    ];
    let ctx = null;
    if (media.tagName === 'CANVAS') {
      ctx = media.getContext('2d', { willReadFrequently: true });
    } else {
      const c = document.createElement('canvas');
      c.width = 5; c.height = 1;
      ctx = c.getContext('2d', { willReadFrequently: true });
      pts.forEach(([px, py], i) => {
        const sx = Math.max(0, Math.min(mw - 1, Math.round(((px - sr.x) / Math.max(1e-4, sr.w)) * mw)));
        const sy = Math.max(0, Math.min(mh - 1, Math.round(((py - sr.y) / Math.max(1e-4, sr.h)) * mh)));
        ctx.drawImage(media, sx, sy, 1, 1, i, 0, 1, 1);
      });
      const d = ctx.getImageData(0, 0, 5, 1).data;
      c.width = 0; c.height = 0;
      let opaque = 0;
      for (let i = 0; i < 5; i++) if (d[i * 4 + 3] >= 40) opaque++;
      return opaque >= 2;
    }
    if (!ctx) return true;
    let opaque = 0;
    for (const [px, py] of pts) {
      const sx = Math.max(0, Math.min(mw - 1, Math.round(((px - sr.x) / Math.max(1e-4, sr.w)) * mw)));
      const sy = Math.max(0, Math.min(mh - 1, Math.round(((py - sr.y) / Math.max(1e-4, sr.h)) * mh)));
      if (ctx.getImageData(sx, sy, 1, 1).data[3] >= 40) opaque++;
    }
    return opaque >= 2;
  } catch { return true; }
}

export function clearSelOutline(view) {
  if (view.selOutlineEls) for (const n of view.selOutlineEls) n.remove();
  view.selOutlineEls = [];
}

export function syncSelOutline(view) {
  clearSelOutline(view);
  const sel = view.app && view.app.session && view.app.session.selection;
  if (!sel || sel.pageId !== view.page.id || sel.ids.size !== 1) return;
  const [selId] = sel.ids;
  const blocks = view.page.blocks || [];
  const sb = blocks.find((b) => b.id === selId);
  const sIdx = blocks.indexOf(sb);
  const srec = view.blockEls && view.blockEls.get(selId);
  if (!sb || !srec || srec.zTier >= 4 || srec.zTier == null) return; // pure live text or explicitly elevated front block is never covered
  const sr = blockRect(sb);
  const ghostZ = String(Math.max(16, (Number(srec.el.style.zIndex) || 15) + 1));
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];
    if (b.id === selId) continue;
    const rec = view.blockEls.get(b.id);
    const isVisuallyAbove = rec && (rec.zTier > srec.zTier || (rec.zTier === srec.zTier && bi > sIdx));
    const isCoveredText = isVisuallyAbove && (rec.zTier === 4 || (rec.zTier === 3 && srec.zTier < 3));
    const tr = blockRect(b);
    if (!isCoveredText || !overlaps(sr, tr) || !isOpaqueOverText(srec, sr, tr)) continue;
    const svgs = rec.el.querySelectorAll('svg');
    if (!svgs.length) continue;
    const ghost = rec.el.cloneNode(false);
    ghost.className = 'block sel-text-outline';
    ghost.removeAttribute('data-block-id');
    ghost.removeAttribute('data-testid');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.zIndex = ghostZ;
    ghost.style.pointerEvents = 'none';
    ghost.style.transformOrigin = rec.el.style.transformOrigin || '50% 50%';
    ghost.style.transform = rec.el.style.transform || (b.rot ? `rotate(${b.rot}deg)` : '');
    const addedWraps = new Set();
    for (const s of svgs) {
      const wrap = typeof s.closest === 'function' ? s.closest('.ins-part') : null;
      if (wrap && typeof rec.el.contains === 'function' && rec.el.contains(wrap)) {
        if (addedWraps.has(wrap)) continue;
        addedWraps.add(wrap);
        const wClone = wrap.cloneNode(false);
        for (const ws of wrap.querySelectorAll('svg')) wClone.appendChild(ws.cloneNode(true));
        ghost.appendChild(wClone);
      } else {
        ghost.appendChild(s.cloneNode(true));
      }
    }
    rec.el.parentNode.appendChild(ghost);
    view.selOutlineEls.push(ghost);
  }
}

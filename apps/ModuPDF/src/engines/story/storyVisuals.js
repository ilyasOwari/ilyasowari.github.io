// Story page block assembly: picture pieces below, every text block on top.
// No text is paired into a picture: a label, caption or bubble text is its own
// block, so moving or resizing a picture never moves or scales text (the user
// can still group them by hand). A text that is near-certainly inside a
// bubble / box piece is only linked to it (see storyLinks.js).
import { newId } from '../../model/blockOps.js';
import { linkTextBoxes } from './storyLinks.js';

const interArea = (a, b) => {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  return ix * iy;
};
const rectOf = (b) => ({ x0: b.x, y0: b.y, x1: b.x + b.bw, y1: b.y + b.bh });

/**
 * pieces: [{x,y,w,h,maxOp,imgId}] picture pieces; textEntries: buildTextEntry() results.
 * Order: pieces by PDF paint order, then text in a vector box, then free text on top.
 * A tiny piece painted over a boxed text's corner (a ? badge on a bubble) keeps
 * that order, but never over the letters.
 */
export function buildStoryBlocks(pieces, textEntries, page) {
  const pageArea = Math.max(1, (page.w || 595) * (page.h || 842));
  const visualBlocks = pieces.filter((p) => p.imgId).map((p) => ({
    id: newId('b'), kind: 'inserted', x: p.x, y: p.y, s: 1, bw: p.w, bh: p.h,
    parts: [], free: true, _storyVisual: true, ...(p.isFrame ? { _storyFrame: true } : {}), _zOp: p.maxOp ?? 0,
    inserted: { type: 'image', imgId: p.imgId },
  }));
  const entries = textEntries.filter((te) => te && te.block);
  entries.forEach((te, i) => {
    if (te.enc && Number.isFinite(te.enc.maxOp)) te.block._zOp = 100000 + te.enc.maxOp;
    else { te.block._zOp = 900000 + i; te.block._storyTextTop = true; }
  });
  const coversGlyphs = (box) => entries.some((te) => {
    const gs = (te.group && te.group.glyphs) || [];
    let hit = 0;
    for (const gl of gs) {
      const gb = gl && (gl.ub || gl.b);
      if (!gb) continue;
      if (interArea(box, gb) > Math.max(1, (gb.x1 - gb.x0) * (gb.y1 - gb.y0)) * 0.35 && ++hit >= 2) return true;
    }
    return false;
  });
  visualBlocks.forEach((vb, k) => {
    const p = pieces.filter((q) => q.imgId)[k];
    if (p.w * p.h >= pageArea * 0.015) return;
    const box = rectOf(vb);
    const overBoxed = entries.some((te) => te.enc && (p.maxOp ?? 0) > (te.enc.maxOp ?? 0) && interArea(box, rectOf(te.block)) > 0);
    const overFree = entries.some((te) => !te.enc && interArea(box, rectOf(te.block)) > 0);
    if (overBoxed && !overFree && !coversGlyphs(box)) { vb._zOp = 100000 + (p.maxOp ?? 0); vb._storyStickerTop = true; }
  });
  const tier = (b) => (b._storyStickerTop ? 2 : b._storyVisual ? 1 : b._storyTextTop ? 3 : 2);
  const textBlocks = entries.map((te) => te.block);
  linkTextBoxes(visualBlocks, textBlocks, page); // near-certain text-in-bubble pairs move together
  const orderedStoryBlocks = [...visualBlocks, ...textBlocks].sort((a, b) => (tier(a) - tier(b)) || ((a._zOp ?? 0) - (b._zOp ?? 0)));
  return { visualBlocks, textBlocks, orderedStoryBlocks };
}

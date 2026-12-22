// Story pages: a text that sits in a speech bubble / closed box drawn as a
// picture piece is linked to that piece - only when it is near-certain:
//  1. the box is the ONLY close-fitting picture piece around the text
//     (text area >= 15% of the piece; bigger scenery pieces around it, where
//     the text is a small part, are ignored as background);
//  2. the text lies entirely inside the piece and near its middle;
//  3. no other text block lies inside that piece;
//  4. the piece is box-sized (not a large picture: <= 4% of the page) and no
//     other piece is painted over the text.
// The text stays its own live block: the link only makes them select, move
// and resize together; "Çöz" removes it. No text is ever baked.
import { newId } from '../../model/blockOps.js';

const R = (b) => ({ x: b.x, y: b.y, w: b.bw * (b.s || 1), h: b.bh * (b.s || 1) });
const inside = (a, b, m = 0.5) => a.x >= b.x - m && a.y >= b.y - m && a.x + a.w <= b.x + b.w + m && a.y + a.h <= b.y + b.h + m;
const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

export const LINK_MIN_FILL = 0.15;
export const LINK_MAX_PAGE = 0.04;

// returns [[textBlock, pieceBlock, why]] - pure geometry, no pixels
export function findTextBoxLinks(visualBlocks, textBlocks, page) {
  const pageArea = Math.max(1, (page && page.w || 595) * (page && page.h || 842));
  const out = [];
  for (const t of textBlocks) {
    if (!t || !t.inserted || t.inserted.type !== 'text') continue;
    if (t.inserted.box && (t.inserted.box.fc || t.inserted.box.bc)) continue; // already owns its box
    const tr = R(t), ta = Math.max(1, tr.w * tr.h);
    const around = visualBlocks.filter((v) => inside(tr, R(v)));
    const close = around.filter((v) => { const r = R(v); return ta / Math.max(1, r.w * r.h) >= LINK_MIN_FILL; });
    if (close.length !== 1) continue;
    const box = close[0], br = R(box);
    if (br.w * br.h > pageArea * LINK_MAX_PAGE) continue;
    const cx = tr.x + tr.w / 2 - (br.x + br.w / 2), cy = tr.y + tr.h / 2 - (br.y + br.h / 2);
    if (Math.abs(cx) > br.w * 0.25 || Math.abs(cy) > br.h * 0.3) continue;
    if (textBlocks.some((o) => o !== t && inter(R(o), br) > 0.5 * R(o).w * R(o).h)) continue;
    const boxIdx = visualBlocks.indexOf(box);
    const over = visualBlocks.some((v, i) => v !== box && !around.includes(v) && inter(R(v), tr) > 0.02 * ta && (v._zOp ?? 0) >= (box._zOp ?? 0) && i !== boxIdx);
    if (over) continue;
    out.push([t, box]);
  }
  return out;
}

export function linkTextBoxes(visualBlocks, textBlocks, page) {
  const pairs = findTextBoxLinks(visualBlocks, textBlocks, page);
  for (const [t, box] of pairs) { const id = newId('L'); t._link = id; box._link = id; }
  return pairs.length;
}

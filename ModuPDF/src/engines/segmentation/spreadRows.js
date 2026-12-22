// fix120: word-bank / option rows. A row of short items spread across the page
// (soap opera  detective  hip hop ...) is cut into one block per chunk; the
// next row is often staggered. Stacking a chunk of one row onto the chunk that
// happens to sit under it made unrelated words one paragraph ("cross merges").
// Two such chunks are only stacked when they really form a column: the same
// left edge, right edge or centre (within a point or two).

const isTextOnly = (b) => !!(b && b.parts && b.parts.length && b.parts.every((p) => p.kind === 'text'));
const vOverlap = (a, b) => Math.min(a.y + a.bh, b.y + b.bh) - Math.max(a.y, b.y);
const hGapOf = (a, b) => Math.max(a.x - (b.x + b.bw), b.x - (a.x + a.bw));

/** single-line text block with at least two other single-line text chunks on its row, each a wide gap apart */
export function isSpreadRowChunk(b, blocks) {
  if (!isTextOnly(b) || b.free || !(b.bh > 0)) return false;
  const h = b.bh;
  let siblings = 0;
  for (const q of blocks || []) {
    if (q === b || !isTextOnly(q) || q.free) continue;
    if (q.bh > 1.6 * h || h > 1.6 * q.bh) continue;
    if (vOverlap(b, q) < 0.7 * Math.min(h, q.bh)) continue;
    if (hGapOf(b, q) < 0.8 * h) continue;
    if (++siblings >= 2) return true;
  }
  return false;
}

/** true when a and b are chunks of two different spread rows that do not line up as a column */
export function spreadRowStackBlocked(a, b, blocks) {
  if (!a || !b || vOverlap(a, b) > 0) return false;
  if (!isSpreadRowChunk(a, blocks) || !isSpreadRowChunk(b, blocks)) return false;
  const tol = Math.max(1.5, 0.12 * Math.min(a.bh, b.bh));
  const left = Math.abs(a.x - b.x) <= tol;
  const right = Math.abs((a.x + a.bw) - (b.x + b.bw)) <= tol;
  const centre = Math.abs((a.x + a.bw / 2) - (b.x + b.bw / 2)) <= tol;
  return !(left || right || centre);
}

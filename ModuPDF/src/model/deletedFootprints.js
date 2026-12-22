// fix136: story-mode pieces are cut out of the page artwork, but faint
// anti-aliased remainders of a piece can stay inside the picture piece(s) that
// lie UNDER it. While the piece is present they are hidden; once it is deleted
// they show as faint ghost outlines. Deleting a block therefore records its
// page footprint (storyFoot), and every story picture painted below that block
// clears the footprint (plus a small bleed) — except where another surviving
// piece that was painted ABOVE that picture covers it, so neighbours stay intact.
import { blockRect } from './blockOps.js';

export const STORY_FOOT_BLEED = 2; // pt

const isBgLayer = (b) => !!(b && (b._cleanBg || b._ghostBg));

/** Record footprints of blocks that are about to be deleted (story pages only). */
export function recordDeletedFootprints(page, gone) {
  if (!page || !page._storyConverted) return;
  page.deleted = page.deleted || [];
  for (const b of gone || []) {
    if (!b || isBgLayer(b)) continue;
    // Live text blocks, user-inserted objects, and separate-pass frame pieces
    // (speech bubbles/cards rendered in the frames pass) are NOT baked into the
    // base artwork underneath, so cutting/deleting them must never punch holes in
    // underlying illustrations.
    if (!b._storyVisual || b._storyFrame) continue;
    const r = blockRect(b);
    if (!(r.w > 0 && r.h > 0)) continue;
    const idx = page.blocks.indexOf(b);
    const belowIds = page.blocks.slice(0, idx < 0 ? 0 : idx).filter((o) => o && o._storyVisual).map((o) => o.id);
    page.deleted.push({ x: r.x, y: r.y, w: r.w, h: r.h, storyFoot: true, belowIds });
  }
}

const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Subtract rectangle c from rectangle r; returns up to 4 rectangles. */
function subtract(r, c) {
  if (!overlaps(r, c)) return [r];
  const out = [];
  const rx1 = r.x + r.w, ry1 = r.y + r.h, cx1 = c.x + c.w, cy1 = c.y + c.h;
  if (c.y > r.y) out.push({ x: r.x, y: r.y, w: r.w, h: c.y - r.y });
  if (cy1 < ry1) out.push({ x: r.x, y: cy1, w: r.w, h: ry1 - cy1 });
  const my0 = Math.max(r.y, c.y), my1 = Math.min(ry1, cy1);
  if (my1 > my0) {
    if (c.x > r.x) out.push({ x: r.x, y: my0, w: c.x - r.x, h: my1 - my0 });
    if (cx1 < rx1) out.push({ x: cx1, y: my0, w: rx1 - cx1, h: my1 - my0 });
  }
  return out.filter((q) => q.w > 0.01 && q.h > 0.01);
}

/**
 * Local (block pt) clear rectangles for story picture block b: deleted
 * footprints of blocks that were painted above b.
 */
export function storyFootClearsFor(page, b) {
  if (!page || !b || !b._storyVisual || !Array.isArray(page.deleted)) return [];
  const feet = page.deleted.filter((d) => d && d.storyFoot);
  if (!feet.length) return [];
  const blocks = page.blocks || [];
  const bi = blocks.indexOf(b);
  const s = b.s || 1;
  const br = { x: b.x, y: b.y, w: b.bw * s, h: b.bh * s };
  const out = [];
  for (const f of feet) {
    if (!Array.isArray(f.belowIds) || !f.belowIds.includes(b.id)) continue; // deleted block was not above b
    const e = STORY_FOOT_BLEED;
    let parts = [{ x: f.x - e, y: f.y - e, w: f.w + 2 * e, h: f.h + 2 * e }];
    if (!overlaps(parts[0], br)) continue;
    // keep surviving pieces that were painted above b untouched (their own
    // remainders are covered by them anyway)
    for (let j = bi + 1; j < blocks.length; j++) {
      const o = blocks[j];
      if (!o || o === b || isBgLayer(o)) continue;
      const or = blockRect(o);
      parts = parts.flatMap((p) => subtract(p, or));
      if (!parts.length) break;
    }
    for (const p of parts) {
      const x0 = Math.max(p.x, br.x), y0 = Math.max(p.y, br.y);
      const x1 = Math.min(p.x + p.w, br.x + br.w), y1 = Math.min(p.y + p.h, br.y + br.h);
      if (x1 - x0 > 0.01 && y1 - y0 > 0.01) out.push({ x: (x0 - b.x) / s, y: (y0 - b.y) / s, w: (x1 - x0) / s, h: (y1 - y0) / s });
    }
  }
  return out;
}

// fix136: a deleted footprint may overlap the page's own frame / rule lines that
// live in the picture underneath. Those are long, thin, straight strokes, while
// ghost remainders are short fragments, so long thin line components are kept.
const LINE_MIN_LEN_PT = 90;
const LINE_MAX_THICK_PT = 8;

/**
 * Clear story-footprint rectangles on a canvas, keeping pixels that belong to
 * long thin straight line components (page borders, rules). px = canvas px per pt.
 */
export function clearStoryFootprints(ctx, rects, px) {
  if (!ctx || !rects || !rects.length) return;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  let img;
  try { img = ctx.getImageData(0, 0, W, H); } catch { for (const e of rects) ctx.clearRect(e.x * px, e.y * px, e.w * px, e.h * px); return; }
  const d = img.data;
  const vis = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < vis.length; i++, p += 4) if (d[p + 3] > 8) vis[i] = 1;
  const keep = new Uint8Array(W * H);
  const seen = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  const minLen = LINE_MIN_LEN_PT * px, maxThick = Math.max(3, LINE_MAX_THICK_PT * px);
  for (let s0 = 0; s0 < vis.length; s0++) {
    if (!vis[s0] || seen[s0]) continue;
    let sp = 0, n = 0;
    stack[sp++] = s0; seen[s0] = 1;
    const members = [];
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    while (sp) {
      const i = stack[--sp];
      members.push(i); n++;
      const x = i % W, y = (i - x) / W;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < W && ny < H) {
          const j = ny * W + nx;
          if (vis[j] && !seen[j]) { seen[j] = 1; stack[sp++] = j; }
        }
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const line = (bw >= minLen && bh <= maxThick) || (bh >= minLen && bw <= maxThick);
    if (line) for (const i of members) keep[i] = 1;
    void n;
  }
  for (const e of rects) {
    const rx0 = Math.max(0, Math.floor(e.x * px)), ry0 = Math.max(0, Math.floor(e.y * px));
    const rx1 = Math.min(W, Math.ceil((e.x + e.w) * px)), ry1 = Math.min(H, Math.ceil((e.y + e.h) * px));
    for (let y = ry0; y < ry1; y++) for (let x = rx0; x < rx1; x++) {
      const i = y * W + x;
      if (keep[i]) continue;
      d[i * 4 + 3] = 0;
    }
  }
  ctx.putImageData(img, 0, 0);
}

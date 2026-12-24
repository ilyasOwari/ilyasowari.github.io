// Helpers shared by areaEditor.js and its parts.

export const clone = (v) => JSON.parse(JSON.stringify(v));

export const cloneParas = (ps) => (ps || []).map((p) => ({
  text: p.text, marker: !!p.marker,
  ...(p.align ? { align: p.align } : {}),
  ...(p.cb ? { cb: clone(p.cb) } : {}),
  ...(p.st && p.st.length ? { st: p.st.map((r) => ({ a: r.a, b: r.b, s: clone(r.s) })) } : {}),
}));

// Compute tight display width/height (dw, dh) for an edited text object.
// Keeps existing PDF text / table cell widths intact while tightly hugging
// standalone added text, symbols, and emojis with balanced padding.
export function computeEditedTextBox({
  origPart, runs = [], marks = [], delta = 0, deltaX = 0, deltaLeft = 0,
  addedText = false, badge = false, cell = false, baseW = 0, fontSize = 10, hasTrailEmpty = false,
}) {
  const srcX = (origPart && origPart.src && origPart.src.x) || 0;
  const srcY = (origPart && origPart.src && origPart.src.y) || 0;
  const srcW = (origPart && origPart.src && origPart.src.w) || 0;
  const srcH = (origPart && origPart.src && origPart.src.h) || 0;

  let dw = srcW + deltaX + deltaLeft;
  let dh = addedText && runs.length
    ? (hasTrailEmpty ? Math.max(4, (fontSize || 10) * 1.2 + Math.max(0, delta)) : 4)
    : Math.max(4, srcH + delta);

  for (const mk of marks) {
    for (const mr of mk.rects || []) dh = Math.max(dh, mr.y + mr.h - srcY + 1.5);
  }
  for (const r of runs) {
    const rSz = (r.m && (Math.abs(r.m[3]) || Math.hypot(r.m[0], r.m[1]))) || 10;
    const isEmoji = r.font === 'emoji';
    const desc = isEmoji ? 0.2 : (addedText ? 0.26 : 0.3);
    const padB = isEmoji ? 0.8 : (addedText ? 1.2 : 1.5);
    dh = Math.max(dh, r.y + desc * rSz - srcY + padB);
  }

  if (addedText && badge) {
    for (const r of runs) dw = Math.max(dw, r.x + (r.w || 0) - (srcX - deltaLeft) + 1);
  } else if (addedText) {
    const spanW = (baseW || srcW) + deltaX + deltaLeft;
    if (cell) {
      const maxR = runs.length
        ? Math.max(...runs.map((r) => r.x + (r.w || 0) - (srcX - deltaLeft) + 4))
        : (baseW || srcW);
      dw = !runs.length ? Math.max(24, (baseW || srcW) + deltaX) : Math.max(24, Math.min(spanW, maxR));
    } else if (runs.length) {
      const padR = runs.every((r) => r.font === 'emoji') ? 1.2 : 1.5;
      const maxR = Math.max(...runs.map((r) => r.x + (r.w || 0) - (srcX - deltaLeft) + padR));
      dw = Math.max(6, maxR);
    } else {
      dw = Math.max(24, Math.min(spanW, 40));
    }
    for (const mk of marks) {
      for (const mr of mk.rects || []) dw = Math.max(dw, mr.x + mr.w - (srcX - deltaLeft) + 2);
    }
  } else {
    for (const r of runs) dw = Math.max(dw, r.x + (r.w || 0) - (srcX - deltaLeft) + 1);
    for (const mk of marks) {
      for (const mr of mk.rects || []) dw = Math.max(dw, mr.x + mr.w - (srcX - deltaLeft) + 2);
    }
  }
  // fix203: rotated text (+-90) grows along its baseline, not to the right.
  const rr = runs.filter((r) => r.m && Math.abs(r.m[1]) > Math.abs(r.m[0]) * 4);
  if (rr.length && rr.length === runs.length) {
    let x0 = srcX, y0 = srcY, x1 = srcX + srcW, y1 = srcY + srcH;
    for (const r of rr) {
      const sz = Math.hypot(r.m[0], r.m[1]) || 10;
      const L = Math.hypot(r.m[0], r.m[1]) || 1;
      // baseline direction (UI) and the glyph "up" direction, both unit vectors
      const bx = r.m[0] / L, by = -r.m[1] / L;
      const ux = r.m[2] / L, uy = -r.m[3] / L;
      const w = r.w || 0;
      for (const [a, t] of [[0, -0.3 * sz], [0, 1.0 * sz], [w, -0.3 * sz], [w, 1.0 * sz]]) {
        const px = r.x + a * bx + t * ux, py = r.y + a * by + t * uy;
        x0 = Math.min(x0, px - 1); y0 = Math.min(y0, py - 1); x1 = Math.max(x1, px + 1); y1 = Math.max(y1, py + 1);
      }
    }
    return { dw: Math.max(srcW, x1 - srcX), dh: Math.max(srcH, y1 - srcY), left: Math.max(0, srcX - x0), top: Math.max(0, srcY - y0) };
  }
  return { dw, dh };
}

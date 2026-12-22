// A picture piece is re-rendered from the PDF clipped to its (fractional) pixel
// box, so its outermost pixel row/column comes out half transparent. Two pieces
// of one illustration then leave a hairline of paper between them. Copying the
// next row/column outwards closes the seam (1 device px of the picture).
export function healPieceEdges(ctx, w, h, sides = { top: 1, bottom: 1, left: 1, right: 1 }) {
  const fixed = { top: 0, bottom: 0, left: 0, right: 0 };
  if (w < 6 || h < 6) return fixed;
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  // only a faded (half transparent) edge pixel is replaced; an opaque edge is the picture's own outline
  const cp = (from, to, side) => { if (d[to + 3] < d[from + 3] - 16) { for (let k = 0; k < 4; k++) d[to + k] = d[from + k]; fixed[side]++; } };
  for (let x = 0; x < w; x++) { if (sides.top) cp((1 * w + x) * 4, x * 4, 'top'); if (sides.bottom) cp(((h - 2) * w + x) * 4, ((h - 1) * w + x) * 4, 'bottom'); }
  for (let y = 0; y < h; y++) { if (sides.left) cp((y * w + 1) * 4, y * w * 4, 'left'); if (sides.right) cp((y * w + w - 2) * 4, (y * w + w - 1) * 4, 'right'); }
  ctx.putImageData(img, 0, 0);
  return fixed;
}

// A piece that meets another piece of the illustration on a fractional pixel
// can end a whole device pixel short of it (each canvas snaps on its own). The
// bitmap is grown by `ext` device pixels at the abutting side(s) by repeating
// its edge row/column; the CSS size grows by the same number of device pixels,
// so nothing is stretched.
export function extendPiece(c, right, bottom, ext = 1) {
  if (!right && !bottom) return;
  const w = c.width, h = c.height;
  if (w < 6 || h < 6) return;
  const cssW = parseFloat(c.style.width), cssH = parseFloat(c.style.height);
  const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h; tmp.getContext('2d').drawImage(c, 0, 0);
  const nw = w + (right ? ext : 0), nh = h + (bottom ? ext : 0);
  c.width = nw; c.height = nh;
  const g = c.getContext('2d');
  g.clearRect(0, 0, nw, nh);
  g.drawImage(tmp, 0, 0);
  if (right) g.drawImage(tmp, w - 1, 0, 1, h, w, 0, ext, h);
  if (bottom) g.drawImage(c, 0, h - 1, w, 1, 0, h, w, ext);
  if (cssW) c.style.width = cssW * nw / w + 'px';
  if (cssH) c.style.height = cssH * nh / h + 'px';
}

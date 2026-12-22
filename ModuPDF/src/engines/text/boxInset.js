// How far text keeps from the left / right inner edge of the box it sits in.
// Shape-aware: rectangles need only a small inset; rounded boxes add part of
// their corner radius; pills, ovals, speech / thought bubbles and drawn
// (custom) frames add a share of their height, since their sides curve in.
// All values are in the box's own units (pt at scale 1).
export function shapeCurveInset(box, bw, bh) {
  const shape = (box && box.shape) || 'round';
  const m = Math.max(0, Math.min(bw, bh));
  if (shape === 'sharp' || shape === 'rect' || shape === 'square') return 0;
  if (shape === 'round') return (box && box.r > 0 ? Math.min(box.r, m * 0.5) : m * 0.18) * 0.5;
  return m * 0.3; // pill, oval, bubble-*, thought, burst, custom
}

// { l, r }: the distances from the box's left / right edge to the text area
export function boxSideInset(box, bw, bh, bodyOffX, bodyW, size) {
  const base = Math.max(3, Math.min(8, (size || 12) * 0.35)) + (box && box.bc ? Number(box.bw) || 0 : 0);
  const curve = shapeCurveInset(box, bw, bh) + base;
  const bx0 = Number.isFinite(bodyOffX) ? bodyOffX : 0;
  const bx1 = Number.isFinite(bodyW) && bodyW > 0 ? bx0 + bodyW : bw;
  return { l: Math.max(bx0 + base, curve), r: Math.max(bw - bx1 + base, curve) };
}

// left edge (box units) of a text line block of width w for an alignment
export function alignedOx(align, w, bw, inset) {
  const room = bw - inset.l - inset.r;
  if (room <= w) return Math.max(0, inset.l + (room - w) * 0.5);
  if (align === 'right') return bw - inset.r - w;
  if (align === 'center') return inset.l + (room - w) * 0.5;
  return inset.l;
}

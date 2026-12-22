// fix120: room for a one-line text that sits in a row stripe / filled box
// (model.container) of the Düzenle editor. Such text was given no room at all
// (growX = 0, growLeft = 0), so one extra letter wrapped the line and the last
// word or letter dropped onto a new line. A one-line text may now grow inside
// its own container, never past it and never into a neighbouring text of the
// same row; a text anchored at the container's right edge grows to the left.
const PAD = 3, GAP = 4;

/**
 * o: editor text object ({ _base: { src }, keep, hasBorder, src }), model: its text model
 * ({ container: {x0,y0,x1,y1}, badge, lines, paras }), objs: all editor objects.
 * Returns null when the rule does not apply, else { right, left, rightAnchored } in page units.
 */
export function containerLineRoom(o, model, objs = []) {
  if (!o || !model || model.badge || o.hasBorder || (o.keep && o.keep.length)) return null;
  const c = model.container;
  if (!c || !(c.x1 > c.x0)) return null;
  if ((model.lines && model.lines.length > 1) || (model.paras && model.paras.length > 1) || (o.origLines || 1) > 1) return null;
  const b = (o._base && o._base.src) || o.src;
  if (!b) return null;
  const x0 = b.x, x1 = b.x + b.w, y0 = b.y, y1 = b.y + b.h;
  if (x0 < c.x0 - 1 || x1 > c.x1 + 1) return null;
  let limR = c.x1 - PAD, limL = c.x0 + PAD;
  for (const s of objs) {
    if (!s || s === o || s.deleted || s.ocrPatch || s.type !== 'text') continue;
    const sb = (s._base && s._base.src) || s.src;
    if (!sb || Math.min(sb.y + sb.h, y1) - Math.max(sb.y, y0) <= 1) continue;
    if (sb.x >= x1 - 1) limR = Math.min(limR, sb.x - GAP);
    else if (sb.x + sb.w <= x0 + 1) limL = Math.max(limL, sb.x + sb.w + GAP);
  }
  const right = Math.max(0, limR - x1), left = Math.max(0, x0 - limL);
  const rightAnchored = (c.x1 - x1) < (x0 - c.x0) && (c.x1 - x1) <= Math.max(12, 0.25 * (c.x1 - c.x0));
  return { right, left, rightAnchored };
}

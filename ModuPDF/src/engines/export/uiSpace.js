// helpers for drawing in page-UI coordinates (y down) inside a PDF page
import { fmtNum as f } from '../pdf/lexer.js';
import { mul } from '../../core/geometry.js';
import { blockRect } from '../../model/blockOps.js';

export const mstrOf = (m) => m.map(f).join(' ');

export function uiRotMat(b) {
  const deg = Number(b && b.rot) || 0;
  if (Math.abs(deg) < 0.01) return null;
  const r = blockRect(b);
  const cx = r.x + r.w * 0.5, cy = r.y + r.h * 0.5;
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  return mul(mul([1, 0, 0, 1, -cx, -cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, cx, cy]);
}

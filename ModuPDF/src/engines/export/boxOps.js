// PDF drawing ops in page-UI coordinates (callers wrap them in `q <Minv> cm ... Q`):
// rounded / oval / sharp boxes, opacity graphics states, styled text runs.
import { fmtNum as f } from '../pdf/lexer.js';
import { PDFName } from '../pdf/pdfobj.js';
import { hexRgb } from '../text/insertedLayout.js';
import { isCustomSvgShape, buildBoxShapeCommands, scaleNormalizedCmds, shapeToPdfOps } from '../../model/boxShapes.js';

const K = 0.5523;
export function boxPath({ x, y, w, h, r, oval }) {
  if (oval) {
    const rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry;
    return `${f(cx + rx)} ${f(cy)} m ${f(cx + rx)} ${f(cy + ry * K)} ${f(cx + rx * K)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)} c `
      + `${f(cx - rx * K)} ${f(cy + ry)} ${f(cx - rx)} ${f(cy + ry * K)} ${f(cx - rx)} ${f(cy)} c `
      + `${f(cx - rx)} ${f(cy - ry * K)} ${f(cx - rx * K)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)} c `
      + `${f(cx + rx * K)} ${f(cy - ry)} ${f(cx + rx)} ${f(cy - ry * K)} ${f(cx + rx)} ${f(cy)} c h`;
  }
  r = Math.max(0, Math.min(r || 0, w / 2, h / 2));
  if (r < 0.01) return `${f(x)} ${f(y)} ${f(w)} ${f(h)} re`;
  const k = r * K;
  return `${f(x + r)} ${f(y)} m ${f(x + w - r)} ${f(y)} l ${f(x + w - r + k)} ${f(y)} ${f(x + w)} ${f(y + r - k)} ${f(x + w)} ${f(y + r)} c `
    + `${f(x + w)} ${f(y + h - r)} l ${f(x + w)} ${f(y + h - r + k)} ${f(x + w - r + k)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)} c `
    + `${f(x + r)} ${f(y + h)} l ${f(x + r - k)} ${f(y + h)} ${f(x)} ${f(y + h - r + k)} ${f(x)} ${f(y + h - r)} c `
    + `${f(x)} ${f(y + r)} l ${f(x)} ${f(y + r - k)} ${f(x + r - k)} ${f(y)} ${f(x + r)} ${f(y)} c h`;
}
const rgbOp = (hex, op) => hexRgb(hex).map((v) => f(v / 255)).join(' ') + ' ' + op;

// opacity: one ExtGState per value, collected in extraGs (name -> obj)
export function gsName(env, extraGs, ca, CA = ca) {
  if (ca >= 0.999 && CA >= 0.999) return '';
  const name = `PFA${Math.round(ca * 100)}_${Math.round(CA * 100)}`;
  if (!extraGs.has(name)) extraGs.set(name, env.doc.context.obj({ Type: PDFName.of('ExtGState'), ca, CA }));
  return `/${name} gs `;
}
// fill + border of a box; g = geometry (pt, UI coords), box spec
export function boxOps(env, extraGs, g, box) {
  const out = [];
  if (isCustomSvgShape(box.shape, box)) {
    if (box.shape === 'custom' && Array.isArray(box.customPaths) && box.customPaths.length) {
      for (const cp of box.customPaths) {
        const pathStr = shapeToPdfOps(scaleNormalizedCmds(cp.cmds, g), f);
        const fHex = cp.role === 'border' ? null : (cp.fill || (cp.role === 'fill' ? box.fc : null));
        const sHex = cp.role === 'fill' ? null : (cp.stroke || (cp.role === 'border' || cp.role === 'both' ? box.bc : null));
        const sw = sHex ? (cp.lw ?? box.bw ?? 1.5) : 0;
        if (fHex) out.push(`q ${gsName(env, extraGs, cp.fo ?? box.fo ?? 1)}${rgbOp(fHex, 'rg')} ${pathStr} f Q`);
        if (sHex && sw > 0) out.push(`q ${gsName(env, extraGs, 1, cp.bo ?? box.bo ?? 1)}${rgbOp(sHex, 'RG')} 1 j 1 J ${f(sw)} w ${pathStr} S Q`);
      }
      return out;
    }
    const { cmds, extras } = buildBoxShapeCommands(g, box.shape);
    const paths = [cmds, ...(extras || [])].filter((p) => p && p.length);
    for (const p of paths) {
      const pathStr = shapeToPdfOps(p, f);
      if (box.fc) out.push(`q ${gsName(env, extraGs, box.fo ?? 1)}${rgbOp(box.fc, 'rg')} ${pathStr} f Q`);
      if (box.bc && box.bw > 0) out.push(`q ${gsName(env, extraGs, 1, box.bo ?? 1)}${rgbOp(box.bc, 'RG')} 1 j ${f(box.bw)} w ${pathStr} S Q`);
    }
    return out;
  }
  const rectG = box.shape === 'pill' ? { ...g, r: Math.min(g.w, g.h) / 2 } : g;
  if (box.fc) out.push(`q ${gsName(env, extraGs, box.fo ?? 1)}${rgbOp(box.fc, 'rg')} ${boxPath(rectG)} f Q`);
  if (box.bc && box.bw > 0) {
    const i = box.bw / 2; // stroke grows outward so text and inner padding are never squeezed
    const gi = { ...rectG, x: rectG.x - i, y: rectG.y - i, w: rectG.w + 2 * i, h: rectG.h + 2 * i, r: rectG.r ? rectG.r + i : rectG.r };
    out.push(`q ${gsName(env, extraGs, 1, box.bo ?? 1)}${rgbOp(box.bc, 'RG')} ${f(box.bw)} w ${boxPath(gi)} S Q`);
  }
  return out;
}

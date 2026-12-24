// A positioned div that shows a box (fill / border / shape) like the PDF does.
import { h } from '../common/dom.js';
import { hexRgb } from '../../engines/text/insertedLayout.js';
import { isCustomSvgShape, buildBoxShapeCommands, scaleNormalizedCmds, shapeToSvgPath } from '../../model/boxShapes.js';

const rgba = (hex, a) => `rgba(${hexRgb(hex).join(',')},${a})`;
export function boxCss(g, box, z, s = 1) {
  const shape = box.shape || g.shape || 'round';
  if (isCustomSvgShape(shape, box)) {
    const sc = s || 1;
    const uw = g.w / sc, uh = g.h / sc;
    let pathsHtml = '', padL = 2, padT = 2, padR = 2, padB = 2;
    if (shape === 'custom' && Array.isArray(box.customPaths) && box.customPaths.length) {
      const defFill = box.fc ? rgba(box.fc, box.fo ?? 1) : 'none';
      const defStroke = box.bc && box.bw > 0 ? rgba(box.bc, box.bo ?? 1) : 'none';
      const defSw = box.bc && box.bw > 0 ? box.bw : 0;
      pathsHtml = box.customPaths.map((cp) => {
        const cmds = scaleNormalizedCmds(cp.cmds, { x: 0, y: 0, w: uw, h: uh });
        const fCol = cp.role === 'border' ? 'none' : (cp.fill ? rgba(cp.fill, cp.fo ?? box.fo ?? 1) : (cp.role === 'fill' ? defFill : 'none'));
        const sCol = cp.role === 'fill' ? 'none' : (cp.stroke ? rgba(cp.stroke, cp.bo ?? box.bo ?? 1) : (cp.role === 'border' || cp.role === 'both' ? defStroke : 'none'));
        const sw = sCol !== 'none' ? (cp.lw ?? defSw ?? 1.5) : 0;
        return `<path d="${shapeToSvgPath(cmds)}" fill="${fCol}" stroke="${sCol}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
      }).join('');
    } else {
      const { cmds, extras, viewPad } = buildBoxShapeCommands({ x: 0, y: 0, w: uw, h: uh, r: (g.r || 0) / sc }, shape);
      padL = viewPad.l || 2; padT = viewPad.t || 2; padR = viewPad.r || 2; padB = viewPad.b || 2;
      const fill = box.fc ? rgba(box.fc, box.fo ?? 1) : 'none';
      const stroke = box.bc && box.bw > 0 ? rgba(box.bc, box.bo ?? 1) : 'none';
      const sw = box.bc && box.bw > 0 ? box.bw : 0;
      pathsHtml = [cmds, ...(extras || [])]
        .filter((p) => p && p.length)
        .map((p) => `<path d="${shapeToSvgPath(p)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`)
        .join('');
    }
    const vw = uw + padL + padR, vh = uh + padT + padB;
    const el = h('div', {
      class: 'box-deco box-svg',
      'data-testid': 'box-deco',
      html: `<svg viewBox="${-padL} ${-padT} ${vw} ${vh}" width="100%" height="100%" style="display:block;overflow:visible">${pathsHtml}</svg>`,
    });
    Object.assign(el.style, {
      left: (g.x - padL * sc) * z + 'px', top: (g.y - padT * sc) * z + 'px',
      width: vw * sc * z + 'px', height: vh * sc * z + 'px',
    });
    return el;
  }
  const el = h('div', { class: 'box-deco', 'data-testid': 'box-deco' });
  const br = g.oval ? '50%' : shape === 'pill' ? (Math.min(g.w, g.h) * 0.5) * z + 'px' : (g.r || 0) * z + 'px';
  Object.assign(el.style, {
    left: g.x * z + 'px', top: g.y * z + 'px', width: g.w * z + 'px', height: g.h * z + 'px',
    borderRadius: br,
    background: box.fc ? rgba(box.fc, box.fo ?? 1) : 'transparent',
    border: box.bc && box.bw > 0 ? `${box.bw * s * z}px solid ${rgba(box.bc, box.bo ?? 1)}` : '0',
  });
  return el;
}

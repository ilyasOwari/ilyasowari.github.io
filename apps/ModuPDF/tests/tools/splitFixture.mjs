// Synthetic artwork for the shape splitter tests: objects are painted in
// order into an RGBA buffer (1 px = 1 pt) and described like splitObject() output.
export function rectObj(x0, y0, x1, y1, rgb, op = 0, kind = 'path') {
  return { kind, b: { x0, y0, x1, y1 }, op, fill: true, stroke: false, rgb, lw: 1, evenOdd: false,
    subs: kind === 'path' ? [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]] : null, _paint: { t: 'rect' } };
}
export function discObj(cx, cy, r, rgb, op = 0) {
  const pts = [];
  for (let k = 0; k < 48; k++) pts.push([cx + r * Math.cos((k / 48) * 2 * Math.PI), cy + r * Math.sin((k / 48) * 2 * Math.PI)]);
  return { kind: 'path', b: { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r }, op, fill: true, stroke: false, rgb, lw: 1, evenOdd: false, subs: [pts], _paint: { t: 'disc', cx, cy, r } };
}
// a list of objects painted on a transparent canvas, in order
export function paint(w, h, objs) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (const o of objs) {
    const P = o._paint || { t: 'rect' };
    for (let y = Math.max(0, Math.floor(o.b.y0)); y < Math.min(h, Math.ceil(o.b.y1)); y++) {
      for (let x = Math.max(0, Math.floor(o.b.x0)); x < Math.min(w, Math.ceil(o.b.x1)); x++) {
        if (P.t === 'disc' && (x + 0.5 - P.cx) ** 2 + (y + 0.5 - P.cy) ** 2 > P.r * P.r) continue;
        if (P.mask && !P.mask(x, y)) continue;
        const i = (y * w + x) * 4;
        rgba[i] = o.rgb[0]; rgba[i + 1] = o.rgb[1]; rgba[i + 2] = o.rgb[2]; rgba[i + 3] = 255;
      }
    }
  }
  return rgba;
}

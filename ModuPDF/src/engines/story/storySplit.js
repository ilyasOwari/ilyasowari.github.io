// Shape-based splitting of the story artwork into picture pieces.
// Every cell (1 pt) of the rendered artwork belongs to the last painted PDF
// object whose real shape covers it (fill rule / stroke band / image box), not
// to a bounding rectangle. Objects then join into pieces:
//   - forced elements (a locked diagram, a Canva element box) stay one piece
//     where their marks hang together (marks far apart are split, see splitApart),
//   - two pieces join when their shared edge is at least 10% of the shorter
//     outline of the two; an edge across a colour change counts for a third,
//     and two pictures (raster images) join only when one is embedded,
//   - tiny marks join the nearest bigger piece close by.
// Nothing is carved by rectangles, so a bubble never takes a chunk of the
// figure under it and a figure never loses a rectangle to a bubble.
import { apply } from '../../core/geometry.js';

const ON_FRAME = 0.4, CONTACT = 0.10, COLOUR_STEP = 60, CROSS_COLOUR_W = 0.35, TINY = 150, TINY_GAP = 8;

function flatten(cmds, M) {
  const subs = []; let cur = null, px = 0, py = 0;
  const pt = (x, y) => (M ? apply(M, x, y) : [x, y]);
  for (const c of cmds) {
    const p = c.pts || [];
    if (c.op === 'M' && p.length >= 2) { cur = [pt(p[0], p[1])]; subs.push(cur); px = p[0]; py = p[1]; }
    else if (c.op === 'L' && p.length >= 2) { if (!cur) { cur = [pt(px, py)]; subs.push(cur); } cur.push(pt(p[0], p[1])); px = p[0]; py = p[1]; }
    else if (c.op === 'C' && p.length >= 6) {
      if (!cur) { cur = [pt(px, py)]; subs.push(cur); }
      for (let k = 1; k <= 6; k++) {
        const t = k / 6, u = 1 - t;
        cur.push(pt(u * u * u * px + 3 * u * u * t * p[0] + 3 * u * t * t * p[2] + t * t * t * p[4],
          u * u * u * py + 3 * u * u * t * p[1] + 3 * u * t * t * p[3] + t * t * t * p[5]));
      }
      px = p[4]; py = p[5];
    } else if (c.op === 'Z') cur = null;
  }
  return subs.filter((s) => s.length >= 2);
}

// calls put(cellIndex) for every grid cell the object paints
export function coverCells(obj, gw, gh, put) {
  const b = obj.b;
  const x0 = Math.max(0, Math.floor(b.x0)), y0 = Math.max(0, Math.floor(b.y0));
  const x1 = Math.min(gw - 1, Math.ceil(b.x1) - 1), y1 = Math.min(gh - 1, Math.ceil(b.y1) - 1);
  if (x1 < x0 || y1 < y0) return;
  // an image with a soft/colour-key/stencil mask owns only its visible pixels (obj.ink: 1 cell = something shows)
  const ink = obj.kind === 'image' ? obj.ink : null;
  const box = () => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!ink || ink[y * gw + x]) put(y * gw + x); };
  if (obj.kind !== 'path' || !obj.subs) { box(); return; }
  if (obj.fill) {
    const eo = !!obj.evenOdd;
    for (let y = y0; y <= y1; y++) {
      const yc = y + 0.5, xs = [];
      for (const s of obj.subs) for (let i = 0; i < s.length; i++) {
        const [ax, ay] = s[i], [bx, by] = s[(i + 1) % s.length];
        if ((ay <= yc) !== (by <= yc)) xs.push([ax + (yc - ay) / (by - ay) * (bx - ax), by > ay ? 1 : -1]);
      }
      if (xs.length < 2) continue;
      xs.sort((p, q) => p[0] - q[0]);
      let wind = 0;
      for (let k = 0; k < xs.length - 1; k++) {
        wind += eo ? 1 : xs[k][1];
        const inside = eo ? wind % 2 === 1 : wind !== 0;
        if (!inside) continue;
        const a = Math.max(x0, Math.ceil(xs[k][0] - 0.5)), e = Math.min(x1, Math.floor(xs[k + 1][0] - 0.5));
        for (let x = a; x <= e; x++) put(y * gw + x);
      }
    }
  }
  if (obj.stroke) {
    const r = Math.max(0.6, (obj.lw || 1) / 2), r2 = (r + 0.5) * (r + 0.5);
    for (const s of obj.subs) for (let i = 0; i + 1 < s.length; i++) {
      const [ax, ay] = s[i], [bx, by] = s[i + 1], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
      const sx0 = Math.max(x0, Math.floor(Math.min(ax, bx) - r - 1)), sx1 = Math.min(x1, Math.ceil(Math.max(ax, bx) + r));
      const sy0 = Math.max(y0, Math.floor(Math.min(ay, by) - r - 1)), sy1 = Math.min(y1, Math.ceil(Math.max(ay, by) + r));
      for (let y = sy0; y <= sy1; y++) for (let x = sx0; x <= sx1; x++) {
        const t = Math.max(0, Math.min(1, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / L));
        const ex = ax + t * dx - x - 0.5, ey = ay + t * dy - y - 0.5;
        if (ex * ex + ey * ey <= r2) put(y * gw + x);
      }
    }
  }
}

// story gfx atom -> splitter object (shape in page points)
export function splitObject(a, M) {
  const it = a.item || {};
  const subs = a.kind === 'path' && Array.isArray(it.cmds) && it.cmds.length ? flatten(it.cmds, M) : null;
  const sc = M ? Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) : 1;
  return { kind: a.kind, b: a.b, op: a.op ?? 0, fill: !!a.fill, stroke: !!a.stroke, dash: !!(it.dash && Array.isArray(it.dash.arr) && it.dash.arr.length), rgb: a.rgb || null, lw: (it.lw || 1) * sc, evenOdd: /\*/.test(it.op || ''), subs, src: a };
}

// 1 per cell where a layer rendered at about 1 px per pt shows anything (transparent = 0)
export function inkMask(rgba, w, h, pageW, pageH) {
  return gridMask(rgba, w, h, Math.max(1, Math.ceil(pageW)), Math.max(1, Math.ceil(pageH))).mask;
}

function gridMask(rgba, w, h, gw, gh) {
  const sx = w / gw, sy = h / gh, mask = new Uint8Array(gw * gh), col = new Uint8Array(gw * gh * 3);
  for (let gy = 0; gy < gh; gy++) {
    const py0 = Math.floor(gy * sy), py1 = Math.min(h, Math.max(py0 + 1, Math.ceil((gy + 1) * sy)));
    for (let gx = 0; gx < gw; gx++) {
      const px0 = Math.floor(gx * sx), px1 = Math.min(w, Math.max(px0 + 1, Math.ceil((gx + 1) * sx)));
      let on = 0;
      for (let py = py0; py < py1 && !on; py++) for (let px = px0; px < px1; px++) if (rgba[(py * w + px) * 4 + 3] > 20) { on = 1; break; }
      const i = gy * gw + gx; mask[i] = on;
      const p = (Math.min(h - 1, Math.floor((gy + 0.5) * sy)) * w + Math.min(w - 1, Math.floor((gx + 0.5) * sx))) * 4;
      col[i * 3] = rgba[p]; col[i * 3 + 1] = rgba[p + 1]; col[i * 3 + 2] = rgba[p + 2];
    }
  }
  return { mask, col };
}

/**
 * objs: splitter objects in paint order; groups: arrays of object indexes that
 * must stay together (elements / frames); merge=false keeps exactly those groups.
 * Returns { gw, gh, labels, islands:[{id,x,y,w,h,area,maxOp}] } like the old segmenter.
 */
export function splitPieces(rgba, w, h, pageW, pageH, { objs = [], groups = [], apart = [], merge = true } = {}) {
  const gw = Math.max(1, Math.ceil(pageW)), gh = Math.max(1, Math.ceil(pageH)), N = gw * gh;
  const { mask, col } = gridMask(rgba, w, h, gw, gh);
  const top = new Int32Array(N); // object index + 1
  const cover = new Float64Array(objs.length);
  objs.forEach((o, k) => {
    coverCells(o, gw, gh, (i) => {
      cover[k]++;
      if (!mask[i]) return;
      // a picture's transparent corner over a flat fill: the fill shows through
      if (o.kind === 'image' && top[i]) {
        const u = objs[top[i] - 1];
        if (u.kind === 'path' && u.fill && u.rgb && Math.abs(col[i * 3] - u.rgb[0]) + Math.abs(col[i * 3 + 1] - u.rgb[1]) + Math.abs(col[i * 3 + 2] - u.rgb[2]) <= 24) return;
      }
      top[i] = k + 1;
    });
  });
  // a page-sized sheet (the paper, a page tint) that shows only as thin
  // antialias rims around everything owns nothing: it would chain all pieces
  const owned = new Float64Array(objs.length);
  for (let i = 0; i < N; i++) if (top[i]) owned[top[i] - 1]++;
  const sheet = objs.map((o, k) => o.kind === 'path' && cover[k] >= N * 0.2 && owned[k] < cover[k] * 0.25);
  for (let i = 0; i < N; i++) if (top[i] && sheet[top[i] - 1]) top[i] = 0;
  const ownOp = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (top[i]) ownOp[i] = objs[top[i] - 1].op ?? 0;
  // union-find over objects (+ extra ids for unowned ink)
  const par = [];
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let k = 0; k < objs.length; k++) par.push(k);
  for (const g of groups) for (let j = 1; j < g.length; j++) { const a = find(g[0]), b = find(g[j]); if (a !== b) par[b] = a; }
  const label = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (mask[i] && top[i]) label[i] = top[i] - 1;
  // unowned ink (antialiasing, shadings without shape): nearest owned neighbour
  const q = new Int32Array(N); let qh = 0, qt = 0;
  for (let i = 0; i < N; i++) if (label[i] >= 0) q[qt++] = i;
  while (qh < qt) {
    const i = q[qh++], x = i % gw;
    for (const j of [i - 1, i + 1, i - gw, i + gw]) {
      if (j < 0 || j >= N || (j === i - 1 && x === 0) || (j === i + 1 && x === gw - 1)) continue;
      if (mask[j] && label[j] < 0) { label[j] = label[i]; q[qt++] = j; }
    }
  }
  for (let i = 0; i < N; i++) {
    if (!mask[i] || label[i] >= 0) continue;
    const id = par.length; par.push(id); label[i] = id; qh = 0; qt = 0; q[qt++] = i;
    while (qh < qt) {
      const c = q[qh++], x = c % gw;
      for (const j of [c - 1, c + 1, c - gw, c + gw]) {
        if (j < 0 || j >= N || (j === c - 1 && x === 0) || (j === c + 1 && x === gw - 1)) continue;
        if (mask[j] && label[j] < 0) { label[j] = id; q[qt++] = j; }
      }
    }
  }
  for (let i = 0; i < N; i++) if (label[i] >= 0) label[i] = find(label[i]);
  // the cells an object's own shape covers (also where a later object hides it)
  const coverOf = (L, put) => objs.forEach((o, k) => { if (find(k) === L) coverCells(o, gw, gh, put); });
  splitApart(label, gw, gh, par, mask, coverOf);
  // piece statistics
  const st = new Map();
  const S = (g) => { let s = st.get(g); if (!s) { s = { area: 0, per: 0, x0: gw, y0: gh, x1: -1, y1: -1, img: 0, fr: false, hasObj: false, nonStroke: false, dashed: false, maxOp: 0, link: new Map() }; st.set(g, s); } return s; };
  for (const gi of apart) if (groups[gi] && groups[gi].length) S(find(groups[gi][0])).fr = true;
  for (let i = 0; i < N; i++) {
    const g = label[i]; if (g < 0) continue;
    const s = S(g), x = i % gw, y = (i - x) / gw;
    s.area++; if (top[i]) { const o = objs[top[i] - 1]; s.hasObj = true; if (!(o.kind === 'path' && o.stroke && !o.fill)) s.nonStroke = true; if (o.dash) s.dashed = true; if (o.kind === 'image') s.img++; if (ownOp[i] > s.maxOp) s.maxOp = ownOp[i]; }
    if (x < s.x0) s.x0 = x; if (x > s.x1) s.x1 = x; if (y < s.y0) s.y0 = y; if (y > s.y1) s.y1 = y;
    for (const [j, ok] of [[i + 1, x + 1 < gw], [i + gw, y + 1 < gh], [i - 1, x > 0], [i - gw, y > 0]]) {
      const o = ok ? label[j] : -1;
      if (o === g) continue;
      s.per++;
      if (o < 0 || j < i) continue; // count each contact once
      const d = Math.abs(col[i * 3] - col[j * 3]) + Math.abs(col[i * 3 + 1] - col[j * 3 + 1]) + Math.abs(col[i * 3 + 2] - col[j * 3 + 2]);
      const wgt = d <= COLOUR_STEP ? 1 : CROSS_COLOUR_W;
      for (const [a, b] of [[g, o], [o, g]]) { const L = S(a).link; const e = L.get(b) || { n: 0, w: 0 }; e.n++; e.w += wgt; L.set(b, e); }
    }
  }
  const join = (a, b) => { // b into a
    const A = st.get(a), B = st.get(b), e = A.link.get(b) || { n: 0 };
    A.per = A.per + B.per - 2 * e.n; A.area += B.area; A.img += B.img; A.fr = A.fr || B.fr; A.hasObj = A.hasObj || B.hasObj; A.nonStroke = A.nonStroke || B.nonStroke; A.dashed = A.dashed || B.dashed; A.maxOp = Math.max(A.maxOp, B.maxOp);
    A.x0 = Math.min(A.x0, B.x0); A.y0 = Math.min(A.y0, B.y0); A.x1 = Math.max(A.x1, B.x1); A.y1 = Math.max(A.y1, B.y1);
    A.link.delete(b);
    for (const [c, f] of B.link) {
      if (c === a) continue;
      const C = st.get(c); C.link.delete(b);
      const ea = A.link.get(c) || { n: 0, w: 0 }; ea.n += f.n; ea.w += f.w; A.link.set(c, ea);
      const ec = C.link.get(a) || { n: 0, w: 0 }; ec.n += f.n; ec.w += f.w; C.link.set(a, ec);
    }
    st.delete(b); par[b] = a;
  };
  if (merge) {
    for (;;) {
      let best = null, bestR = CONTACT;
      for (const [a, A] of st) for (const [b, e] of A.link) {
        if (b < a) continue;
        const B = st.get(b);
        const r = e.w / Math.max(1, Math.min(A.per, B.per));
        // a piece holds a picture when its picture part is more than a crumb
        // (a shape that took a tiny picture crumb is still a shape)
        if ((A.img >= TINY && B.img >= TINY && r < 0.5) || (A.fr && B.fr)) continue; // two frames never join
        // a frame takes a picture only when the picture sits on it (most of its
        // outline on the frame), never a figure that the bubble merely overlaps
        if (A.fr !== B.fr && e.n < (A.fr ? B : A).per * ON_FRAME) continue;
        if (r >= bestR) { bestR = r; best = [a, b]; }
      }
      if (!best) break;
      const [a, b] = st.get(best[0]).area >= st.get(best[1]).area ? best : [best[1], best[0]];
      join(a, b);
    }
    // dashed / thin stroke segments of a single border box (e.g. InDesign dashed rounded rect)
    // chain-join before tiny-mark cleanup so individual dashes/edges are not dropped or split
    const gap = (A, B) => Math.hypot(Math.max(0, Math.max(A.x0, B.x0) - Math.min(A.x1, B.x1) - 1), Math.max(0, Math.max(A.y0, B.y0) - Math.min(A.y1, B.y1) - 1));
    const isStrokeOnly = (X) => X.hasObj && !X.nonStroke;
    for (;;) {
      let mergedStroke = false;
      for (const [a, A] of [...st]) {
        if (!st.has(a) || A.fr || A.img > 0) continue;
        const aStroke = isStrokeOnly(A);
        if (!aStroke && !(A.dashed && A.area < TINY * 2)) continue;
        for (const [b, B] of [...st]) {
          if (b <= a || !st.has(b) || B.fr || B.img > 0) continue;
          const bStroke = isStrokeOnly(B);
          if (!bStroke && !(B.dashed && B.area < TINY * 2)) continue;
          const d = gap(A, B);
          const okDash = A.dashed && B.dashed && d <= 6;
          const okDashConn = ((A.dashed && bStroke && B.area < 40) || (B.dashed && aStroke && A.area < 40)) && d <= 4.5;
          const okTinyStroke = aStroke && bStroke && A.area < 40 && B.area < 40 && d <= 4;
          if (!okDash && !okDashConn && !okTinyStroke) continue;
          if (A.area >= B.area) join(a, b);
          else join(b, a);
          mergedStroke = true;
          break;
        }
        if (mergedStroke) break;
      }
      if (!mergedStroke) break;
    }
    // tiny marks join the nearest bigger piece close by (standalone hollow boxes stay separate unless inside B)
    for (const [a, A] of [...st].sort((p, q2) => p[1].area - q2[1].area)) {
      if (!st.has(a) || A.area >= TINY) continue;
      const aw = A.x1 - A.x0 + 1, ah = A.y1 - A.y0 + 1;
      const isHollowBox = aw >= 18 && ah >= 18 && aw * ah >= TINY * 2 && A.area >= 24;
      let bestB = null, bestD = TINY_GAP;
      for (const [b, B] of st) {
        if (b === a || B.area < Math.max(TINY, A.area * 4) || (A.fr && B.fr)) continue;
        if (isHollowBox) {
          const ix = Math.max(0, Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) + 1);
          const iy = Math.max(0, Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0) + 1);
          if (ix * iy < aw * ah * 0.5) continue;
        }
        const d = gap(A, B);
        if (d < bestD) { bestD = d; bestB = b; }
      }
      if (bestB !== null) join(bestB, a);
    }
  }
  const root = (g) => { while (par[g] !== g && !st.has(g)) g = par[g]; return st.has(g) ? g : find(g); };
  const ids = new Map(); let next = 1;
  const labels = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    if (label[i] < 0) continue;
    const g = root(label[i]);
    let id = ids.get(g); if (!id) { id = next++; ids.set(g, id); }
    labels[i] = id;
  }
  const islands = [];
  for (const [g, id] of ids) {
    const s = st.get(g); if (!s) continue;
    const iw = s.x1 - s.x0 + 1, ih = s.y1 - s.y0 + 1;
    // Preserve thin structural column/section divider rules (1-2pt thick, >=40pt long) and dashed border loops
    const isLongRule = (iw >= 40 && ih >= 1) || (ih >= 40 && iw >= 1);
    const isDashedStroke = s.dashed && (iw >= 8 || ih >= 8) && s.area >= 4;
    if (!isLongRule && !isDashedStroke && (s.area < 9 || iw < 3 || ih < 3)) continue;
    islands.push({ id, x: s.x0, y: s.y0, w: Math.min(iw, pageW - s.x0), h: Math.min(ih, pageH - s.y0), area: s.area, maxOp: s.maxOp });
  }
  return { gw, gh, labels, islands, ownOp };
}

// one object drawn as separate marks far apart (all arrows of a page in one
// path) becomes one piece per mark cluster. A forced element (a locked
// diagram, a Canva element box) splits the same way: pictures that do not
// touch are separate pieces even when they came from one source object; marks
// closer than the tiny gap stay together and tiny ones rejoin a neighbour later.
// Two visible parts of one shape that a later picture splits (a circle with a
// book painted across it) are still one shape: they connect under the picture.
function splitApart(label, gw, gh, par, mask, coverOf) {
  const N = gw * gh, comp = new Int32Array(N).fill(-1), boxes = [];
  const q = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    if (label[i] < 0 || comp[i] >= 0) continue;
    const L = label[i], id = boxes.length, b = { L, n: 0, x0: gw, y0: gh, x1: -1, y1: -1 };
    boxes.push(b); comp[i] = id; let qh = 0, qt = 0; q[qt++] = i;
    while (qh < qt) {
      const c = q[qh++], x = c % gw, y = (c - x) / gw; b.n++;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const j = ny * gw + nx;
        if (label[j] === L && comp[j] < 0) { comp[j] = id; q[qt++] = j; }
      }
    }
  }
  // clusters: marks of one object closer than the tiny gap stay together. The
  // gap is the real distance between the marks, not between their boxes (two
  // round pictures side by side have touching boxes but do not touch)
  const byL = new Map();
  boxes.forEach((b, id) => (byL.get(b.L) || byL.set(b.L, []).get(b.L)).push(id));
  const cp = boxes.map((_, k) => k);
  const cf = (a) => { while (cp[a] !== a) { cp[a] = cp[cp[a]]; a = cp[a]; } return a; };
  const multi = new Set();
  for (const ids of byL.values()) if (ids.length > 1) for (const id of ids) multi.add(id);
  if (multi.size && coverOf) {
    const cov = new Uint8Array(N), seen = new Int32Array(N).fill(-1);
    for (const [L, ids] of byL) {
      if (ids.length < 2) continue;
      const set = [];
      coverOf(L, (i) => { if (!cov[i]) { cov[i] = 1; set.push(i); } });
      for (const id of ids) {
        if (cf(id) !== id) continue;
        // flood from this part over its own cells and over its hidden shape
        let qh = 0, qt = 0;
        const bx = boxes[id];
        for (let y = bx.y0; y <= bx.y1; y++) for (let x = bx.x0; x <= bx.x1; x++) { const i = y * gw + x; if (comp[i] === id) { q[qt++] = i; seen[i] = id; } }
        while (qh < qt) {
          const c = q[qh++], x = c % gw;
          for (const j of [c - 1, c + 1, c - gw, c + gw]) {
            if (j < 0 || j >= N || (j === c - 1 && x === 0) || (j === c + 1 && x === gw - 1) || seen[j] === id) continue;
            if (label[j] === L) { seen[j] = id; q[qt++] = j; const o = comp[j]; if (o >= 0 && o !== id && cf(o) !== cf(id)) cp[cf(o)] = cf(id); }
            else if (cov[j] && mask[j]) { seen[j] = id; q[qt++] = j; }
          }
        }
      }
      for (const i of set) cov[i] = 0;
    }
  }
  // parts of one object within R of each other (real distance, boundary cells)
  const scanNear = (R, want, hit) => {
    const R2 = (R + 1) * (R + 1);
    for (let i = 0; i < N; i++) {
      const a = comp[i];
      if (a < 0 || !want(a)) continue;
      const x = i % gw, y = (i - x) / gw;
      if (x > 0 && x < gw - 1 && y > 0 && y < gh - 1 && comp[i - 1] === a && comp[i + 1] === a && comp[i - gw] === a && comp[i + gw] === a) continue;
      const L = boxes[a].L;
      for (let dy = -R - 1; dy <= R + 1; dy++) {
        const ny = y + dy; if (ny < 0 || ny >= gh) continue;
        for (let dx = -R - 1; dx <= R + 1; dx++) {
          const nx = x + dx; if (nx < 0 || nx >= gw || dx * dx + dy * dy > R2) continue;
          const c = comp[ny * gw + nx];
          if (c >= 0 && c !== a && boxes[c].L === L && cf(c) !== cf(a)) hit(a, c);
        }
      }
    }
  };
  if (multi.size) {
    scanNear(TINY_GAP, (a) => multi.has(a), (a, c) => { cp[cf(c)] = cf(a); });
    // a small accent (under a quarter of the main part) close to the main part
    // of its object stays with it; parts of similar size stay apart
    const rootN = new Map(), big = new Map();
    boxes.forEach((b, id) => { if (multi.has(id)) rootN.set(cf(id), (rootN.get(cf(id)) || 0) + b.n); });
    for (const [r, n] of rootN) { const L = boxes[r].L, g = big.get(L); if (g === undefined || n > rootN.get(g)) big.set(L, r); }
    scanNear(2 * TINY_GAP, (a) => multi.has(a) && cf(a) !== big.get(boxes[a].L) && rootN.get(cf(a)) * 4 < rootN.get(big.get(boxes[a].L)),
      (a, c) => { const g = big.get(boxes[a].L); if (cf(c) === g && cf(a) !== g) cp[cf(a)] = g; });
  }
  const newId = new Map();
  for (const ids of byL.values()) {
    const roots = new Set(ids.map(cf));
    if (roots.size < 2) continue;
    let first = true;
    for (const r of roots) { if (first) { newId.set(r, boxes[r].L); first = false; } else { const id = par.length; par.push(id); newId.set(r, id); } }
  }
  if (!newId.size) return;
  for (let i = 0; i < N; i++) if (comp[i] >= 0) { const v = newId.get(cf(comp[i])); if (v !== undefined) label[i] = v; }
}

/**
 * Stacking of the frame pieces against the rest: where both passes have ink,
 * the later painted object is on top. Returns z per piece (A then B) so the
 * order never hides a picture under one painted before it.
 */
export function stackPieces(segA, segB, islandsA, islandsB) {
  const all = [...islandsA.map((p) => ({ p, seg: segA })), ...islandsB.map((p) => ({ p, seg: segB }))];
  const z = all.map((e) => e.p.maxOp || 0);
  if (!segA || !segB || !islandsA.length || !islandsB.length) return z;
  const ia = new Map(islandsA.map((p, k) => [p.id, k])), ib = new Map(islandsB.map((p, k) => [p.id, islandsA.length + k]));
  const votes = new Map();
  const N = Math.min(segA.labels.length, segB.labels.length);
  for (let i = 0; i < N; i++) {
    const a = ia.get(segA.labels[i]), b = ib.get(segB.labels[i]);
    if (a === undefined || b === undefined || segA.ownOp[i] < 0 || segB.ownOp[i] < 0) continue;
    const key = a * 65536 + b, v = votes.get(key) || 0;
    votes.set(key, v + (segA.ownOp[i] > segB.ownOp[i] ? 1 : -1));
  }
  const above = [];
  for (const [key, v] of votes) { const a = Math.floor(key / 65536), b = key % 65536; if (v > 0) above.push([a, b]); else if (v < 0) above.push([b, a]); }
  for (let it = 0; it < 30; it++) {
    let moved = false;
    for (const [hi, lo] of above) if (z[hi] <= z[lo]) { z[hi] = z[lo] + 1; moved = true; }
    if (!moved) break;
  }
  return z;
}

/**
 * After the open-paper flood: a filled shape whose own colour is not the
 * paper (a pale table cell, a light card) gets its pixels back, so a near-white
 * fill never turns into a hole. alpha0 is the alpha channel before the flood.
 */
export function keepShapesOpaque(rgba, w, h, pageW, pageH, objs, alpha0, paperRgb) {
  if (!paperRgb || !alpha0) return;
  const gw = Math.max(1, Math.ceil(pageW)), gh = Math.max(1, Math.ceil(pageH)), sx = w / gw, sy = h / gh;
  for (const o of objs) {
    if (o.kind !== 'path' || !o.fill || !o.rgb) continue;
    const d = Math.max(...o.rgb.map((v, k) => Math.abs(v - paperRgb[k])));
    if (d < 4) continue; // a paper-coloured sheet stays open paper
    coverCells(o, gw, gh, (i) => {
      const gx = i % gw, gy = (i - gx) / gw;
      const px0 = Math.floor(gx * sx), px1 = Math.min(w, Math.ceil((gx + 1) * sx));
      const py0 = Math.floor(gy * sy), py1 = Math.min(h, Math.ceil((gy + 1) * sy));
      for (let py = py0; py < py1; py++) for (let px = px0; px < px1; px++) {
        const p = py * w + px;
        if (!rgba[p * 4 + 3] && alpha0[p]) rgba[p * 4 + 3] = alpha0[p];
      }
    });
  }
}

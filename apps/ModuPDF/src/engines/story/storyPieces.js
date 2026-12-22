// Plans the picture pieces of a story page from the PDF objects themselves:
//   - frames: the closed shape that holds a live text (bubble, starburst, card)
//     together with the small things drawn on it or right next to it
//     (? badges, starburst spikes),
//   - elements: objects that must stay one piece (a locked diagram, a Canva
//     element box),
//   - everything else, split later by real shape and contact (storySplit).
// Frames are rendered in their own pass, so the figure under a bubble keeps
// its pixels and the bubble carries none of the figure.
import { transformBox } from '../../core/geometry.js';
import { isLockedDiagram } from '../segmentation/diagramIslands.js';
import { splitObject } from './storySplit.js';

const TINY_MARK = 150, MARK_GAP = 8;
const gapOf = (a, b) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
const sameBox = (a, b, t) => Math.abs(a.x0 - b.x0) <= t && Math.abs(a.y0 - b.y0) <= t && Math.abs(a.x1 - b.x1) <= t && Math.abs(a.y1 - b.y1) <= t;
const area = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
const inter = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const holds = (o, i, t) => o.x0 <= i.x0 + t && o.y0 <= i.y0 + t && o.x1 >= i.x1 - t && o.y1 >= i.y1 - t;
const blendWhite = (rgb, a) => (!rgb || a == null || a >= 0.99 ? rgb : rgb.map((v) => Math.round(v * a + 255 * (1 - a))));

// every visible painted object of the page (no size cap: a big comic picture counts too)
export function pageObjects(an, pageW, pageH) {
  const items = (an && an.interp && an.interp.items) || [];
  const out = [];
  if (!an || !an.M) return out;
  items.forEach((it, idx) => {
    if (!it || !it.bbox || it.isClip || !(it.kind === 'path' || it.kind === 'image' || it.kind === 'shading')) return;
    if (it.kind === 'path' && !it.fill && !it.stroke) return;
    const ca = it.ca ?? 1;
    if (ca <= 0.05 && !it.stroke) return; // invisible hit box
    const b0 = transformBox(an.M, it.bbox);
    const b = { x0: Math.max(0, b0.x0), y0: Math.max(0, b0.y0), x1: Math.min(pageW, b0.x1), y1: Math.min(pageH, b0.y1) };
    if (b.x1 - b.x0 < 0.1 || b.y1 - b.y0 < 0.1) return;
    out.push({ kind: it.kind, item: it, op: idx, b, area: area(b), fill: !!it.fill || it.kind === 'shading', stroke: !!it.stroke, rgb: blendWhite(it.fillRgb, ca) });
  });
  return out;
}

/**
 * atoms: pageObjects(); dropItemSet: items drawn elsewhere (vector bubbles…);
 * textGroups: the live text groups (no vector bubble); hitBoxes: Canva element boxes.
 * Returns base + frame objects/groups for storySplit and the frame items to render apart.
 */
export function planPieces(an, atoms, { dropItemSet = new Set(), textGroups = [], hitBoxes = [], pageW = 595, pageH = 842 } = {}) {
  const pageArea = Math.max(1, pageW * pageH);
  const objs = atoms.filter((a) => !dropItemSet.has(a.item));
  const n = objs.length;
  const byItem = new Map(objs.map((a, k) => [a.item, k]));
  const isShadowLike = (a) => !!(a && a.item && (a.item.hasSmask || a.item.nonNormalBm));
  // frames: smallest closed shape around each live text
  const frameOf = new Int32Array(n).fill(-1);
  const frames = [];
  for (const g of textGroups) {
    if (!g || !g.b) continue;
    const tol = Math.max(3, (g.size || 10) * 0.3), ta = Math.max(1, area(g.b));
    let best = -1;
    for (let k = 0; k < n; k++) {
      const a = objs[k];
      if ((a.kind !== 'path' && a.kind !== 'shading') || !a.fill || isShadowLike(a) || a.area > pageArea * 0.25 || a.area < ta * 1.2 || !holds(a.b, g.b, tol)) continue;
      if (best < 0 || a.area < objs[best].area) best = k;
    }
    if (best < 0) continue;
    if (frameOf[best] < 0) { frameOf[best] = frames.length; frames.push({ k: best, b: objs[best].b, members: [best] }); }
  }
  // table cells (frames tiled edge to edge with two or more others) are not
  // frames: the grid stays one picture with its cell text live on top
  const tiled = frames.filter((f) => frames.filter((o) => o !== f && gapOf(o.b, f.b) <= 2).length >= 2);
  if (tiled.length) {
    for (const f of tiled) frameOf[f.k] = -1;
    const keep = frames.filter((f) => !tiled.includes(f));
    frames.length = 0;
    for (const f of keep) { frameOf[f.k] = frames.length; frames.push(f); }
  }
  // elements: union-find over objects
  const par = Array.from({ length: n }, (_, k) => k);
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const frameRoot = new Map(); // root -> frame index
  for (const f of frames) frameRoot.set(f.k, frameOf[f.k]);
  const unite = (ks) => {
    const fr = new Set(ks.filter((k) => frameOf[k] >= 0).map((k) => frameOf[k]));
    for (const k of ks) for (const r of [find(k)]) if (frameRoot.has(r)) fr.add(frameRoot.get(r));
    if (fr.size > 1) { uniteAcross(ks, fr); return; } // never fuse two frames
    if (fr.size === 1) {
      const fi = [...fr][0], f = frames[fi], fArea = Math.max(1, area(f.b)), fOp = objs[f.k].op;
      const hasEarlierBiggerBg = ks.some((k) => frameOf[k] < 0 && !frameRoot.has(find(k)) && objs[k].op < fOp && objs[k].area > fArea * 2.5);
      if (hasEarlierBiggerBg) { uniteAcross(ks, fr); return; }
    }
    for (let j = 1; j < ks.length; j++) {
      const a = find(ks[0]), b = find(ks[j]);
      if (a === b) continue;
      const fa = frameRoot.get(a), fb = frameRoot.get(b);
      par[b] = a;
      if (fa === undefined && fb !== undefined) frameRoot.set(a, fb);
    }
  };
  // one element spanning several frames (a locked diagram holding a row of
  // circles, a comic scene holding its bubbles): each object goes to the frame
  // it is drawn on (or is the same shape as: a bubble's outline); the rest stays
  // together only where it really hangs together (boxes overlapping)
  const uniteAcross = (ks, fr) => {
    const fis = [...fr], byF = new Map(), rest = [];
    for (const k of ks) {
      if (frameOf[k] >= 0 || frameRoot.has(find(k))) continue;
      const b = objs[k].b, ea = Math.max(1e-6, area(b));
      let best = -1;
      for (const fi of fis) {
        const f = frames[fi].b, fb = { x0: f.x0 - 4, y0: f.y0 - 4, x1: f.x1 + 4, y1: f.y1 + 4 };
        // drawn on the shape (painted after it, mostly inside), not a figure under it
        const on = objs[k].op > objs[frames[fi].k].op && ea < area(f) * 0.6 && inter(fb, b) / ea >= 0.6;
        if ((on || sameBox(f, b, 4)) && (best < 0 || area(f) < area(frames[best].b))) best = fi;
      }
      if (best >= 0) (byF.get(best) || byF.set(best, []).get(best)).push(k); else rest.push(k);
    }
    for (const [fi, list] of byF) unite([frames[fi].k, ...list]);
    const rp = rest.map((_, j) => j);
    const rf = (a) => { while (rp[a] !== a) { rp[a] = rp[rp[a]]; a = rp[a]; } return a; };
    for (let a = 0; a < rest.length; a++) for (let c = a + 1; c < rest.length; c++) if (gapOf(objs[rest[a]].b, objs[rest[c]].b) <= 2) rp[rf(c)] = rf(a);
    const clusters = new Map();
    rest.forEach((k, j) => (clusters.get(rf(j)) || clusters.set(rf(j), []).get(rf(j))).push(k));
    for (const c of clusters.values()) if (c.length > 1) unite(c);
  };
  const segBlocks = (an && an.seg && an.seg.blocks) || [];
  const gfxList = (an && an.atoms && an.atoms.gfx) || [];
  for (const blk of segBlocks) {
    if (!isLockedDiagram(blk)) continue;
    const ks = [];
    for (const p of blk.parts || []) for (const gi of p.keep || []) { const k = byItem.get(gfxList[gi] && gfxList[gi].item); if (k !== undefined) ks.push(k); }
    if (ks.length > 1) unite(ks);
  }
  // Canva element boxes: an object belongs to one element only. Objects of an
  // element are painted in a run, so an object stays in the element of the
  // object painted before it when that box holds it, else the smallest box.
  const boxes = hitBoxes.filter((hb) => hb && hb.b && area(hb.b) <= pageArea * 0.15);
  const members = boxes.map(() => []);
  let cur = -1;
  for (let k = 0; k < n; k++) {
    const b = objs[k].b;
    if (cur < 0 || frameOf[k] >= 0 || !holds(boxes[cur].b, b, 2)) {
      cur = -1;
      boxes.forEach((hb, j) => { if (holds(hb.b, b, 2) && (cur < 0 || area(hb.b) < area(boxes[cur].b))) cur = j; });
    }
    if (cur >= 0) members[cur].push(k);
  }
  for (const ks of members) if (ks.length > 1) unite(ks);
  // A small/medium stroke-only picture frame (no live text inside) belongs together with
  // the enclosed photo/caption images inside it so the hollow border never traps clicks on top.
  for (let k = 0; k < n; k++) {
    const a = objs[k];
    if (frameOf[k] >= 0 || a.kind !== 'path' || a.fill || !a.stroke) continue;
    if (a.area < 800 || a.area > pageArea * 0.12) continue;
    if (textGroups.some((g) => g && g.b && holds(a.b, g.b, 4))) continue;
    const inside = [k];
    let hasImg = false;
    for (let j = 0; j < n; j++) {
      if (j === k || frameOf[j] >= 0) continue;
      const o = objs[j];
      if (o.area >= a.area * 0.98 || !holds(a.b, o.b, 3)) continue;
      if (o.kind === 'image') hasImg = true;
      inside.push(j);
    }
    if (hasImg && inside.length >= 2) unite(inside);
  }
  // whole elements that sit mostly on a frame belong to it
  const elems = new Map();
  for (let k = 0; k < n; k++) { const r = find(k); const e = elems.get(r) || { ks: [], b: null }; e.ks.push(k); const b = objs[k].b; e.b = e.b ? { x0: Math.min(e.b.x0, b.x0), y0: Math.min(e.b.y0, b.y0), x1: Math.max(e.b.x1, b.x1), y1: Math.max(e.b.y1, b.y1) } : { ...b }; elems.set(r, e); }
  const frameOfElem = new Map();
  for (const [r, e] of elems) {
    if (frameRoot.has(r)) { frameOfElem.set(r, frameRoot.get(r)); continue; }
    const ea = Math.max(1e-6, area(e.b));
    let bestF = -1, bestFrac = 0.6;
    frames.forEach((f, fi) => {
      if (ea >= area(f.b) * 0.6) return;
      const fb = { x0: f.b.x0 - 4, y0: f.b.y0 - 4, x1: f.b.x1 + 4, y1: f.b.y1 + 4 };
      const frac = inter(fb, e.b) / ea;
      if (frac >= bestFrac) { bestFrac = frac; bestF = fi; }
    });
    // the same shape drawn twice (the fill and its border, or an offset drop-shadow under it) is one frame
    const isDropShadowOf = (fb, eb, wide = false) => {
      const fw = fb.x1 - fb.x0, fh = fb.y1 - fb.y0;
      const ew = eb.x1 - eb.x0, eh = eb.y1 - eb.y0;
      const sizeTol = wide ? 22 : 8, offTol = wide ? 16 : 7;
      if (Math.abs(ew - fw) > sizeTol || Math.abs(eh - fh) > sizeTol) return false;
      const dx = eb.x0 - fb.x0, dy = eb.y0 - fb.y0;
      return Math.abs(dx) <= offTol && Math.abs(dy) <= offTol;
    };
    if (bestF < 0) frames.forEach((f, fi) => {
      if (bestF >= 0) return;
      if (sameBox(f.b, e.b, 4)) { bestF = fi; return; }
      const underAll = e.ks.every((k) => objs[k].op < objs[f.k].op);
      if (!underAll) return;
      if (e.ks.every((k) => isShadowLike(objs[k])) && isDropShadowOf(f.b, e.b, true)) { bestF = fi; return; }
      if (e.ks.every((k) => objs[k].kind === 'path') && isDropShadowOf(f.b, e.b, false)) bestF = fi;
    });
    // a tiny mark right next to a frame (a starburst spike) goes with it
    if (bestF < 0 && ea <= TINY_MARK) {
      let bestD = MARK_GAP;
      frames.forEach((f, fi) => { const d = gapOf(f.b, e.b); if (d <= bestD) { bestD = d; bestF = fi; } });
    }
    if (bestF >= 0) frameOfElem.set(r, bestF);
  }
  // an element painted over a frame (a book over a board) renders with the
  // frames, as its own piece, so it stays above the frame and nothing else moves
  const fBox = new Map(), fMin = new Map();
  for (const [r, e] of elems) {
    const fi = frameOfElem.get(r);
    if (fi === undefined) continue;
    const b = fBox.get(fi);
    fBox.set(fi, b ? { x0: Math.min(b.x0, e.b.x0), y0: Math.min(b.y0, e.b.y0), x1: Math.max(b.x1, e.b.x1), y1: Math.max(b.y1, e.b.y1) } : { ...e.b });
  }
  frames.forEach((f, fi) => fMin.set(fi, objs[f.k].op));
  const over = new Set();
  const isPaperWhite = (c) => Array.isArray(c) && c[0] >= 250 && c[1] >= 250 && c[2] >= 250;
  const largeBgObjs = objs.filter((o) => o.kind !== 'image' && o.fill && o.area >= pageArea * 0.45 && !isPaperWhite(o.rgb));
  for (const [r, e] of elems) {
    if (frameOfElem.has(r)) continue;
    const ea = Math.max(1e-6, area(e.b));
    if (ea > pageArea * 0.15) continue;
    // painted after the frame shape and covering a real part of it (a bbox graze is not enough)
    let matched = false;
    for (const [fi] of fBox) {
      const fs = frames[fi].b;
      if (e.ks.some((k) => objs[k].op > fMin.get(fi) && inter(fs, objs[k].b) > 0) && inter(fs, e.b) > Math.min(ea, area(fs)) * 0.1) { over.add(r); matched = true; break; }
    }
    // Distinct bounded raster photo painted on top of a page/panel-sized background fill:
    // keep it in the foreground pass so deleting/moving the background never deletes the photo.
    if (!matched && largeBgObjs.length && ea >= 400 && e.ks.every((k) => objs[k].kind === 'image')) {
      const minImgOp = Math.min(...e.ks.map((k) => objs[k].op));
      if (largeBgObjs.some((bg) => minImgOp > bg.op && inter(bg.b, e.b) >= ea * 0.5)) over.add(r);
    }
  }
  const inB = (k) => frameOfElem.has(find(k)) || over.has(find(k));
  const baseIdx = [], frameIdx = [];
  for (let k = 0; k < n; k++) (inB(k) ? frameIdx : baseIdx).push(k);
  const remap = (ks) => { const m = new Map(ks.map((k, j) => [k, j])); return m; };
  const mA = remap(baseIdx), mB = remap(frameIdx);
  const groupsA = [], groupsB = [];
  for (const [r, e] of elems) {
    if (frameOfElem.has(r) || over.has(r)) continue;
    if (e.ks.length > 1) groupsA.push(e.ks.map((k) => mA.get(k)));
  }
  const perFrame = new Map();
  for (const k of frameIdx) { const r = find(k), fi = frameOfElem.has(r) ? frameOfElem.get(r) : 'o' + r; (perFrame.get(fi) || perFrame.set(fi, []).get(fi)).push(mB.get(k)); }
  const apart = [];
  for (const [fi, ks] of perFrame) { if (typeof fi === 'number') apart.push(groupsB.length); groupsB.push(ks); }
  const M = an && an.M;
  return {
    base: { objs: baseIdx.map((k) => splitObject(objs[k], M)), groups: groupsA },
    frames: { objs: frameIdx.map((k) => splitObject(objs[k], M)), groups: groupsB, apart },
    frameItems: new Set(frameIdx.map((k) => objs[k].item)),
  };
}

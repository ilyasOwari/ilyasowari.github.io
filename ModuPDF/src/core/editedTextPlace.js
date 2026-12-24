// fix203: committing an edited PDF text block must keep it exactly where it was.
// 1) Background bands / cell fills that were only picked up as a cropped deco
//    window around the text are not part of the text: drop them so no opaque
//    colour patch is baked onto (and travels with) the edited text.
// 2) The layout fitter (fitBack) must not move / shrink the edited text block
//    to a "free spot" when its grown box touches neighbours or table rules.

const gfxBox = (an, i) => {
  const g = an && an.atoms && an.atoms.gfx && an.atoms.gfx[i];
  return g ? (g.b || (g.item && g.item.bbox) || null) : null;
};

// A deco object that is a small window onto page background graphics (bands,
// row fills) far larger than the text itself.
export function isBackgroundPatchDeco(o, an, textObj) {
  if (!o || (o.type !== 'deco' && o.type !== 'bg') || !Array.isArray(o.keep) || !o.keep.length || !textObj) return false;
  if (o.diagram || o.imageTableBg || o.answerBar || o.rowRole) return false;
  const t = textObj.src;
  const tArea = Math.max(1, t.w * t.h);
  return o.keep.some((i) => {
    const b = gfxBox(an, i);
    if (!b) return false;
    const w = b.x1 - b.x0, h = b.y1 - b.y0;
    // thin rules / borders are real decorations, not background patches
    if (Math.min(w, h) < 2.5) return false;
    // a band / fill reaching well past the text on one axis is page background
    if ((w > t.w * 1.3 && w * h > tArea * 1.2) || (h > t.h * 1.3 && w * h > tArea * 1.2)) return true;
    // ...or a fill that continues past the text box on opposite sides
    const outX = b.x0 < t.x - 1.5 && b.x1 > t.x + t.w + 1.5;
    const outY = b.y0 < t.y - 1.5 && b.y1 > t.y + t.h + 1.5;
    return outX || outY;
  });
}

export function dropBackgroundPatchDecos(ctx, objects) {
  const keep = objects.filter((o) => !o.deleted);
  const texts = keep.filter((o) => o.type === 'text' && o.edit && o.edit.runs && o.edit.runs.length && o.src);
  if (!texts.length) return objects;
  for (const o of keep) {
    if (texts.some((t) => isBackgroundPatchDeco(o, ctx.an, t))) o.deleted = true;
  }
  return objects;
}

export function hasEditedText(b) {
  return !!(b && Array.isArray(b.parts) && b.parts.some((p) => p && p.edit && Array.isArray(p.edit.runs) && p.edit.runs.length));
}

// Put the edited block back at the anchor applyObjects computed from its objects.
export function keepEditedTextAnchor(nb, X0, Y0) {
  if (!hasEditedText(nb)) return;
  if (Math.abs(nb.x - X0) > 0.01 || Math.abs(nb.y - Y0) > 0.01 || Math.abs((nb.s || 1) - 1) > 1e-6) {
    nb.x = X0; nb.y = Y0; nb.s = 1;
    nb.free = true;
  }
  // rotated text whose box grew above / left of its source: keep the glyphs on
  // the source origin (the box start moved, the text must not).
  for (const p of nb.parts || []) {
    const runs = p && p.edit && p.edit.runs;
    if (!p.src || !runs || !runs.length) continue;
    if (!runs.every((r) => r.m && Math.abs(r.m[1]) > Math.abs(r.m[0]) * 4)) continue;
    const ddx = p.src.x - (nb.x + (p.dx || 0)), ddy = p.src.y - (nb.y + (p.dy || 0));
    if (Math.abs(ddx) > 0.01) p.dx = (p.dx || 0) + ddx;
    if (Math.abs(ddy) > 0.01) p.dy = (p.dy || 0) + ddy;
  }
}

// fix203: a rotated text edit may extend above / left of its source box
// (computeEditedTextBox returns `top` / `left`); move the object so the box
// still starts at the source origin and covers the grown glyphs.
export function applyRotatedBoxGrowth(o, box, sc0 = 1) {
  if (!o || !box) return;
  const top = box.top || 0, left = box.left || 0;
  if (top > 0.01) {
    o.y -= top * sc0; o.h += top * sc0; o.dh += top;
  }
  if (left > 0.01) {
    o.x -= left * sc0; o.w += left * sc0; o.dw += left;
  }
}

// fix203 (t454u/t455u): the inline editor shows the PDF's visual wraps as te-lb
// markers. If they come back as separate paragraphs (hard breaks), untouched
// lines re-wrap their last word onto an orphan line. When the committed
// paragraphs are exactly the model's original visual lines, join them back
// into the model's own paragraphs. Real Enter presses elsewhere change the
// paragraph count or the line texts, so they are kept.
export function joinVisualLineParas(model, paras) {
  if (!model || !Array.isArray(paras) || !Array.isArray(model.paras) || !model.paras.length) return paras;
  const ends = Array.isArray(model.lineEndAt) ? model.lineEndAt : [];
  const lines = Array.isArray(model.lines) ? model.lines.length : 0;
  if (paras.length <= model.paras.length || ends.length < 1 || lines < 2) return paras;
  const full = model.paras.map((p) => p.text || '').join('\n');
  const cuts = [0, ...ends.filter((e) => e > 0 && e < full.length), full.length];
  const pieces = [];
  for (let i = 1; i < cuts.length; i++) pieces.push(full.slice(cuts[i - 1], cuts[i]));
  if (pieces.length !== paras.length) return paras;
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < pieces.length - 1; i++) if (norm(pieces[i]) !== norm(paras[i].text)) return paras;
  const lastPiece = norm(pieces[pieces.length - 1]), lastGot = norm(paras[paras.length - 1].text);
  if (!(lastGot === lastPiece || lastGot.startsWith(lastPiece))) return paras;
  if (model.paras.length !== 1) return paras;
  const text = paras.map((p) => p.text || '').join('');
  const st = [];
  let off = 0;
  for (const p of paras) {
    for (const r of p.st || []) st.push({ a: r.a + off, b: r.b + off, s: { ...r.s } });
    off += Array.from(p.text || '').length;
  }
  const first = { ...paras[0], text, marker: !!model.paras[0].marker };
  delete first.st;
  if (st.length) first.st = st;
  return [first];
}

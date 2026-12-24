// fix200: side '|' width handles for ORIGINAL PDF text blocks. The block keeps its
// original PDF glyphs/font: the text engine re-flows the same paragraphs inside the
// chosen width (original line breaks released so widening can join lines again).
import { findBlock, blockRect } from '../../model/blockOps.js';
import { decomposeBlocks, applyObjects } from '../../core/areaObjects.js';
import { openAllModels, applyTextEdit } from '../../engines/text/editSession.js';
import { computeEditedTextBox } from '../modals/areaEditorShared.js';

const rotated = (v) => Math.abs(Number(v) || 0) > 0.5;

// Pure, upright, single-part original PDF text (fresh 'text' part or an edited 'obj' text part).
export function isOriginalPdfTextBlock(b) {
  if (!b || b.inserted || b.table || b._imageTable || b._link || b.bgLocked || b._ghostBg || b._cleanBg || b._storyVisual) return false;
  if (rotated(b.rot) || rotated(b.textRot)) return false;
  const parts = Array.isArray(b.parts) ? b.parts : [];
  if (parts.length !== 1) return false;
  const p = parts[0];
  if (!p || !p.src || p.editable === false || p.cell || p.badge || p.addedTable || p.diagram || rotated(p.rot)) return false;
  return p.kind === 'text' || (p.kind === 'obj' && p.obj === 'text');
}

function partOfObj(o) {
  return {
    id: o.id, obj: o.type, src: { ...o.src }, full: o.full ? { ...o.full } : undefined,
    keep: o.keep, keepG: o.keepG, edit: o.edit || undefined, nine: o.nine || undefined,
    clip: o.clip || undefined, bgMode: o.bgMode || undefined, addedText: o.addedText || undefined,
    refGlyphIdx: o.refGlyphIdx, fontSize: o.fontSize, baseW: o.baseW,
    insFont: o.insFont || undefined, insColor: Array.isArray(o.insColor) ? o.insColor.slice(0, 3) : undefined,
    ocr: o.ocr || undefined, ocrGroup: o.ocrGroup || undefined, origLines: o.origLines || undefined, lineStep: o.lineStep || undefined,
    dw: o.nine ? o.nine.w : o.dw, dh: o.nine ? o.nine.h : o.dh, dx: 0, dy: 0, sc: 1,
  };
}

// fix204: padding between the home left edge (source units) and the text area start.
function homePadL(b, m, ps0x) {
  if (Number.isFinite(b._twPadL)) return b._twPadL;
  const gap = m.area.left - ps0x;
  if (!b._userTextW) return Math.max(0, gap);
  return Math.max(0.5, Math.min(Math.max(0, gap), 2));
}

// fix204: home left edge of the box in source coordinates.
function homeLeftOf(b, R0, m, ps0x, sc, srcOff, padL) {
  if (Number.isFinite(b._twHomeL)) {
    const moved = Number.isFinite(b._twRefX) ? R0.x - b._twRefX : 0;
    return (b._twHomeL + moved) / sc + srcOff;
  }
  if (!b._userTextW) return ps0x;
  // legacy block resized before fix204: the text area start sits padL right of home
  return m.area.left - padL;
}

// Re-flow one original PDF text block to `newW` (page units). `hd` 'w' keeps the right edge.
// Runs inside app.controller.commit when `commit` is given. Returns the new block id or null.
export async function reflowPdfTextBlockWidth(app, page, id, newW, hd = 'e') {
  const b = findBlock(page, id);
  if (!isOriginalPdfTextBlock(b) || !(newW > 4)) return null;
  const R0 = blockRect(b);
  let ctx;
  try { ctx = decomposeBlocks(app.session, page, [id]); } catch { return null; }
  if (!ctx || ctx.error) return null;
  const active = (ctx.objects || []).filter((o) => !o.deleted);
  const texts = active.filter((o) => o.type === 'text');
  if (texts.length !== 1 || active.some((o) => o.cell || o.type === 'photo' || o.type === 'img')) return null;
  const o = texts[0];
  const part = partOfObj(o);
  let models = [];
  try { models = openAllModels(ctx.an, part) || []; } catch { return null; }
  if (models.length !== 1 || models[0].cell || models[0].badge || models[0].rot) return null;
  const m = models[0];
  const sc = o.w / (o.nine ? o.nine.w : o.dw || o.w || 1) || 1;
  const ps0 = m.partSrc || part.src;
  const ps0x = ps0.x;
  const areaW = m.area.right - m.area.left;
  if (!(areaW > 2)) return null;
  // fix204: anchor the wrap window to the block's HOME left edge (the left edge at which the
  // text sits at its natural left padding), not to the previous drag. Left-handle drags move the
  // source window with the left edge, so a shift measured from the previous width pushed the
  // text right and shrank the window after the box had been widened with the left handle.
  const srcOff = ps0x - R0.x / sc;
  const padL = homePadL(b, m, ps0x);
  const homeLeftSrc = homeLeftOf(b, R0, m, ps0x, sc, srcOff, padL);
  const newLeftPage = hd === 'w' ? (R0.x + R0.w - newW) : R0.x;
  const newLeftSrc = newLeftPage / sc + srcOff;
  const newRightSrc = newLeftSrc + newW / sc;
  const srcW0 = (part.full && part.full.w) || ps0.w;
  let padR = homeLeftSrc + srcW0 - m.area.right;
  if (!(padR >= 0 && padR <= Math.max(3, padL + 1))) padR = Math.max(0.5, Math.min(padL, 2));
  const centered = m.align === 'center' || (m.paras || []).some((q) => q && q.align === 'center');
  // left-aligned text follows the left edge only while that edge is right of home;
  // centred text is always laid out inside the current box.
  const wrapLeft = centered ? newLeftSrc + padL : m.area.left + Math.max(0, newLeftSrc - homeLeftSrc);
  const wrapRight = Math.max(wrapLeft + 4, newRightSrc - padR);
  const area = { ...m.area, left: wrapLeft, right: wrapRight };
  const partSrc = { ...ps0, w: Math.max(ps0.w, area.right - ps0.x + 1) };
  const model = { ...m, area, partSrc, lineEndAt: [] };
  const paras = (m.paras || []).map((q) => ({ ...q }));
  let res;
  try {
    res = await applyTextEdit({ an: ctx.an, part, model, paras, avail: app.controller?.s?.avail ?? null, canGrow: () => true, canGrowX: () => false, canGrowLeft: () => false });
  } catch { return null; }
  const e = res && res.edit;
  if (!e) return null;
  o.edit = {
    clusters: [e], removeGlyphs: e.removeGlyphs || [], runs: e.runs || [], marks: e.marks || [],
    dropGfx: e.dropGfx || [], dropBoxes: e.dropBoxes || [], delta: e.delta || 0, oldBottom: e.oldBottom ?? null,
    deltaX: e.deltaX || 0, deltaLeft: e.deltaLeft || 0, cutX: e.cutX ?? null, cutLeftX: e.cutLeftX ?? null, k: 1,
  };
  const box = computeEditedTextBox({
    origPart: part, runs: o.edit.runs, marks: o.edit.marks, delta: o.edit.delta, deltaX: 0, deltaLeft: 0,
    addedText: !!o.addedText, badge: false, cell: false, baseW: o.baseW || 0, fontSize: o.fontSize || 10, hasTrailEmpty: false,
  });
  const wantDw = newW / sc;
  o.dw = wantDw;
  // fix204: the box height follows the re-flowed text, so widening back shrinks it again
  o.dh = box.dh > 2 ? box.dh : Math.max(box.dh, o.dh || 0);
  o.w = o.dw * sc;
  o.h = o.dh * sc;
  let newId = null;
  const place = (p) => {
    const r = applyObjects(p, ctx, ctx.objects);
    const nb = r && r.id ? findBlock(p, r.id) : null;
    if (!nb) return false;
    const s = nb.s || 1;
    nb.bw = wantDw;
    for (const q of nb.parts || []) q.dw = wantDw;
    if (hd === 'w') {
      // left handle: move the left edge, keep the right edge (source clip moves by the same amount,
      // so the re-flowed glyphs keep their page position)
      const dxPage = (R0.x + R0.w) - nb.bw * s - R0.x;
      nb.x = R0.x + dxPage;
      for (const q of nb.parts || []) {
        if (q.src) { q.src = { ...q.src, x: q.src.x + dxPage / s }; }
        if (q.full) { q.full = { ...q.full, x: q.full.x + dxPage / s }; }
      }
    } else nb.x = R0.x;
    nb.y = R0.y;
    nb._userTextW = true;
    nb._twHomeL = homeLeftSrc - srcOff; // page units
    nb._twRefX = nb.x;
    nb._twPadL = padL;
    if (b.free) nb.free = true;
    newId = nb.id;
    return true;
  };
  app.controller.commit(page, 'resize', place);
  return newId;
}

export function startPdfTextWidthResize(e, view, app, id, hd) {
  if (hd !== 'e' && hd !== 'w') return false;
  const page = view.page;
  const b = findBlock(page, id);
  const rec = view.blockEls.get(id);
  if (!b || !rec || !isOriginalPdfTextBlock(b)) return false;
  e.stopPropagation();
  e.preventDefault();
  const R = blockRect(b);
  const origRight = R.x + R.w;
  const minW = Math.min(R.w, 24);
  const x0 = e.clientX;
  const pid = e.pointerId;
  const target = e.currentTarget || view.el;
  try { target.setPointerCapture && target.setPointerCapture(pid); } catch { /* ignore */ }
  if (app.hideFloating) app.hideFloating();
  rec.el.classList.add('resizing-text-w');
  let curW = R.w;
  let finished = false;
  const paint = (w) => {
    const z = view.z || 1;
    rec.el.style.width = `${w * z}px`;
    rec.el.style.left = `${(hd === 'w' ? origRight - w : R.x) * z}px`;
  };
  const onMove = (ev) => {
    if (finished || (ev.pointerId !== undefined && ev.pointerId !== pid)) return;
    const dx = (ev.clientX - x0) / (view.z || 1);
    let w = R.w + (hd === 'e' ? dx : -dx);
    const limit = hd === 'e' ? (page.w || 595) - 4 - R.x : origRight - 4;
    curW = Math.max(minW, Math.min(w, Math.max(minW, limit)));
    paint(curW);
  };
  const cleanup = () => {
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    try { target.releasePointerCapture && target.releasePointerCapture(pid); } catch { /* ignore */ }
    rec.el.classList.remove('resizing-text-w');
  };
  const onUp = async (ev) => {
    if (finished || (ev && ev.pointerId !== undefined && ev.pointerId !== pid)) return;
    finished = true;
    cleanup();
    paint(R.w);
    if ((ev && ev.type === 'pointercancel') || Math.abs(curW - R.w) < 1.5) {
      if (view.render) view.render();
      if (app.floating) app.floating.show();
      return;
    }
    const nid = await reflowPdfTextBlockWidth(app, page, id, Math.round(curW * 100) / 100, hd);
    if (nid && app.select) app.select(page, [nid]);
    if (view.render) view.render();
    if (app.floating) app.floating.show();
  };
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
  return true;
}

// Canva-style side '|' handles for inserted/Story text blocks: dragging the
// left ('w') or right ('e') edge bar narrows or widens the text wrap box and
// reflows lines live while keeping the font size completely unchanged.
import { findBlock, blockRect } from '../../model/blockOps.js';
import { layoutInserted, insFrame, insPadding } from '../../engines/text/insertedLayout.js';
import { makeTextSvg, paintInsertedSvg } from './insertedSvg.js';
import { insertedBoxDiv } from './insertedPaint.js';
import { isOriginalPdfTextBlock, startPdfTextWidthResize } from './pdfTextWidthResize.js';

export const CANVA_TEXT_WIDTH_HANDLES_ENABLED = true;

export function canResizeTextWidth(b) {
  if (!CANVA_TEXT_WIDTH_HANDLES_ENABLED) return false;
  // fix200: original PDF text blocks get the same side bars (upright, pure text only)
  if (b && !b.inserted) return isOriginalPdfTextBlock(b);
  return !!(b && b.inserted && b.inserted.type === 'text' && !b._link && !b.bgLocked && !b._ghostBg && Math.abs(Number(b.rot) || 0) <= 0.5);
}

export function makeReflowClone(ins, newW, origS = 1) {
  const next = JSON.parse(JSON.stringify(ins));
  if (next.editFont && next.editFont !== next.font) next.font = next.editFont;
  if (Math.abs(origS - 1) > 0.005) {
    next.size = Math.round(((next.size || 12) * origS) * 100) / 100;
    if (next.lineStep) next.lineStep = Math.round((next.lineStep * origS) * 100) / 100;
    if (next.paraGap) next.paraGap = Math.round((next.paraGap * origS) * 100) / 100;
    if (next.box && next.box.bw) next.box.bw = Math.round((next.box.bw * origS) * 100) / 100;
    for (const p of next.paras || []) {
      for (const r of p.st || []) {
        if (r && r.s && r.s.z > 0) r.s.z = Math.round((r.s.z * origS) * 100) / 100;
      }
    }
  }
  delete next.orig;
  delete next.origPdf;
  delete next.paraYs;
  delete next._autoCharSpacing;
  delete next.fixedBox;
  if (next.charSpacing === -0.04) delete next.charSpacing;
  const pad = insPadding(next);
  next.maxW = Math.max(20 + 2 * pad, Math.round(newW * 100) / 100);
  next._userMaxW = true;
  return { next, pad };
}

export function estimateMinWordWidth(ins, origS = 1) {
  const sz = ((ins && ins.size) || 12) * origS;
  let longest = 1;
  const paras = (ins && Array.isArray(ins.paras)) ? ins.paras : [];
  for (const p of paras) {
    for (const w of String((p && p.text) || '').split(/\s+/)) {
      if (w.length > longest) longest = w.length;
    }
  }
  const pad = ins ? insPadding(ins) * origS : 2;
  return Math.max(24, longest * sz * 0.52 + 2 * pad);
}

export function startTextWidthResize(e, view, app, id, hd) {
  if (hd !== 'e' && hd !== 'w') return false;
  const page = view.page;
  const b = findBlock(page, id);
  const rec = view.blockEls.get(id);
  if (!b || !rec || !canResizeTextWidth(b)) return false;
  if (!b.inserted) return startPdfTextWidthResize(e, view, app, id, hd);

  e.stopPropagation();
  e.preventDefault();
  const R = blockRect(b);
  const origRight = R.x + R.w;
  const origW = R.w;
  const origH = R.h;
  const origX = R.x;
  const origS = b.s || 1;
  const ins0 = b.inserted;
  let minW = Math.min(origW, Math.max(24, ((ins0.size || 12) * 1.4) * origS, estimateMinWordWidth(ins0, origS)));
  const maxWPage = Math.max(minW, (page.w || 595) - 12);
  const rotRad = ((Number(b.rot) || 0) * Math.PI) / 180;
  const cosR = Math.cos(rotRad), sinR = Math.sin(rotRad);
  const x0 = e.clientX, y0 = e.clientY;
  const target = e.currentTarget || view.el;
  const pid = e.pointerId;
  try { target.setPointerCapture && target.setPointerCapture(pid); } catch { /* ignore */ }

  if (app.hideFloating) app.hideFloating();
  rec.el.classList.add('resizing-text-w');
  let curW = origW;
  let curH = origH;
  let curX = origX;
  let previewSeq = 0;
  let rafId = 0;
  let layoutBusy = false;
  let pendingReflow = false;
  let finished = false;

  const paintLive = (w, h, x) => {
    const z = view.z;
    rec.el.style.left = `${x * z}px`;
    rec.el.style.width = `${w * z}px`;
    if (h > 0) rec.el.style.height = `${h * z}px`;
  };

  // Swap SVG only after the new live-text vector is fully painted so dragging never flickers.
  const repaintPreviewText = async (next, w, h, x, seq) => {
    if (finished || !rec.el) return;
    const z = view.z;
    const svg = makeTextSvg({ width: `${w * z}px`, height: `${h * z}px` });
    const bx = insertedBoxDiv({ ...b, x, bw: w, bh: h, s: 1, inserted: next }, z);
    try {
      const lf = await paintInsertedSvg(app, next, svg, w, h);
      if (finished || seq !== previewSeq || !rec.el) return;
      svg._laid = { ins: next, ...lf, x: 0, y: 0, s: 1 };
      const oldNodes = [...rec.el.querySelectorAll('svg.live-text,.box-deco,canvas')];
      rec.el.insertBefore(svg, rec.el.firstChild);
      if (bx) rec.el.insertBefore(bx, rec.el.firstChild);
      for (const n of oldNodes) n.remove();
    } catch {
      if (finished || seq !== previewSeq || !rec.el || !view.paintInserted) return;
      rec.el.querySelectorAll('svg.live-text,.box-deco,canvas').forEach((n) => n.remove());
      view.paintInserted({ ...b, x, bw: w, bh: h, s: 1, inserted: next }, rec.el, view.scale || 1);
    }
  };

  const runReflow = () => {
    if (finished) return;
    if (layoutBusy) { pendingReflow = true; return; }
    layoutBusy = true;
    pendingReflow = false;
    const targetW = Math.max(minW, curW);
    const seq = ++previewSeq;
    const { next } = makeReflowClone(ins0, targetW, origS);
    layoutInserted(next).then((L) => {
      if (finished || seq !== previewSeq) return;
      const F = insFrame(next, L);
      const liveW = Math.max(targetW, F.bw);
      const liveH = Math.max(18, F.bh);
      const liveX = hd === 'w' ? (origRight - liveW) : origX;
      curH = liveH;
      paintLive(liveW, liveH, liveX);
      return repaintPreviewText(next, liveW, liveH, liveX, seq);
    }).catch(() => {}).finally(() => {
      layoutBusy = false;
      if (!finished && pendingReflow) {
        pendingReflow = false;
        scheduleReflow();
      }
    });
  };

  const scheduleReflow = () => {
    if (finished || rafId) return;
    const req = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
    rafId = req(() => {
      rafId = 0;
      runReflow();
    });
  };

  // Exact widest-unbreakable-word floor via layoutInserted(maxW: 1) so dragging stops hard there.
  {
    const { next: probe } = makeReflowClone(ins0, 1, origS);
    probe.maxW = 1;
    layoutInserted(probe).then((Lmin) => {
      if (finished) return;
      const Fmin = insFrame(probe, Lmin);
      const exactMin = Math.ceil(Math.max(24, Fmin.bw));
      minW = Math.min(origW, Math.max(minW, exactMin));
      if (curW < minW) {
        curW = minW;
        curX = hd === 'w' ? (origRight - curW) : origX;
        paintLive(curW, curH, curX);
        scheduleReflow();
      }
    }).catch(() => {});
  }

  const computeAt = (ev) => {
    const dx = (ev.clientX - x0) / view.z;
    const dy = (ev.clientY - y0) / view.z;
    const dxLocal = dx * cosR + dy * sinR;
    let nextW = origW + (hd === 'e' ? dxLocal : -dxLocal);
    if (hd === 'e') nextW = Math.min(nextW, Math.max(minW, (page.w || 595) - 4 - origX));
    else nextW = Math.min(nextW, Math.max(minW, origRight - 4));
    nextW = Math.max(minW, Math.min(maxWPage, nextW));
    const nextX = hd === 'w' ? (origRight - nextW) : origX;
    return { nextW, nextX };
  };

  const onMove = (ev) => {
    if (finished || (ev.pointerId !== undefined && ev.pointerId !== pid)) return;
    const { nextW, nextX } = computeAt(ev);
    curW = nextW;
    curX = nextX;
    paintLive(curW, curH, curX);
    scheduleReflow();
  };

  const cleanup = () => {
    if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    rafId = 0;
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
    if ((ev && ev.type === 'pointercancel') || Math.abs(curW - origW) < 1.5) {
      paintLive(origW, origH, origX);
      if (view && view.render) view.render();
      if (app.floating) app.floating.show();
      return;
    }
    const finalW = Math.round(Math.max(minW, curW) * 100) / 100;
    const { next } = makeReflowClone(ins0, finalW, origS);
    let F;
    try {
      const L = await layoutInserted(next);
      F = insFrame(next, L);
    } catch {
      paintLive(origW, origH, origX);
      if (view && view.render) view.render();
      if (app.floating) app.floating.show();
      return;
    }
    const commitW = Math.max(finalW, F.bw);
    const commitH = Math.max(18, F.bh);
    const commitX = hd === 'w' ? Math.max(4, origRight - commitW) : origX;
    app.controller.commit(page, 'resize', (p) => {
      const blk = findBlock(p, id);
      if (!blk) return false;
      blk.inserted = next;
      blk.bw = commitW;
      blk.bh = commitH;
      blk.s = 1;
      blk.x = commitX;
      return true;
    });
    if (app.floating) app.floating.show();
  };

  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
  return true;
}

// Double-click / double-tap inline quick text editing directly on the page (PC & Mobile).
// Reuses ModuPDF's SectionEditor + applyTextEdit + applyObjects / applySingleInsertedEdit
// pipeline so live SVG rendering, PDF export, and undo/redo stay 100% consistent.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { toast } from '../common/toast.js';
import { findBlock, blockRect } from '../../model/blockOps.js';
import { normalizeInsertedForEdit, clearPreparedInserted, applySingleInsertedEdit, linkedInnerArea } from '../../core/insertedBlocks.js';
import { decomposeBlocks, applyObjects } from '../../core/areaObjects.js';
import { openAllModels, applyTextEdit } from '../../engines/text/editSession.js';
import { getManifest, matchFont } from '../../engines/text/fontMatch.js';
import { isGoogleFontFile, parseGoogleFontFile, ensureGoogleFontFace, makeGoogleFontFile, findGoogleFontEntry } from '../../engines/text/googleFontLoader.js';
import { fontChoices } from '../../engines/text/richStyle.js';
import { SectionEditor } from '../modals/sectionEditor.js';
import { setFontCss } from '../modals/richText.js';
import { computeEditedTextBox, cloneParas } from '../modals/areaEditorShared.js';
import { applyRotatedBoxGrowth, joinVisualLineParas } from '../../core/editedTextPlace.js';
import { blockContainsText } from '../mobile/mobileMode.js';
import { createInlineTextBar } from './inlineTextBar.js';
import { registerLibraryFaces } from '../modals/richToolbar.js';
import { primeMobileKeyboard } from './mobileKbPrime.js';
import { fitInlineForMobile, placeCaretNearPoint } from './inlineMobileFit.js';
import { isRealTable, pickTextObjectAt, pickTableCellAt, inlineBoxForText, inlineBoxForCell, relayoutTableRows, hideGlyphsInRect, protectBlockArtwork, clearInlineKeepRole } from './inlineTargetPicker.js';

const parasSig = (ps) => JSON.stringify((ps || []).map((p) => [p.text, !!p.marker, p.st || [], p.align || '', p.cb || null]));


// fix196: inline editor line-height follows the block's real PDF line spacing.
// Unitless ratio, so it scales with the final rendered font size (fix190 96% scale + fit shrink).
export const INLINE_LH_SINGLE = 1.28;
export const INLINE_LH_MIN = 1.12;
export const INLINE_LH_MAX = 2.3;
export function measureInlineLineHeight(model, obj = null, block = null) {
  const lines = (model && Array.isArray(model.lines) ? model.lines : [])
    .filter((l) => l && Number.isFinite(l.baseline))
    .slice().sort((a, b) => a.baseline - b.baseline);
  const sizes = lines.map((l) => l.size).filter((v) => v > 0).sort((a, b) => a - b);
  const ins = block && block.inserted && block.inserted.type === 'text' ? block.inserted : null;
  const size = sizes.length ? sizes[Math.floor(sizes.length / 2)]
    : ((model && model.baseSize) || (obj && obj.fontSize) || (ins && ins.size) || 0);
  if (!(size > 0)) return INLINE_LH_SINGLE;
  const steps = [];
  for (let i = 1; i < lines.length; i++) {
    const dy = lines[i].baseline - lines[i - 1].baseline;
    if (dy > size * 0.5 && dy <= size * 4) steps.push(dy);
  }
  let step = 0;
  if (steps.length) {
    steps.sort((a, b) => a - b);
    step = steps[Math.floor(steps.length / 2)];
  } else {
    const nLines = Math.max(lines.length, (obj && obj.origLines) || 0, model && Array.isArray(model.paras) ? model.paras.length : 0);
    const ls = (obj && obj.lineStep) || (ins && ins.lineStep) || 0;
    if (nLines >= 2 && ls > 0) step = ls;
  }
  if (!(step > 0)) return INLINE_LH_SINGLE;
  return Math.round(Math.max(INLINE_LH_MIN, Math.min(INLINE_LH_MAX, step / size)) * 1000) / 1000;
}

// fix200: does the inline editor wrap inside the block's own width?
export function inlineWrapsInsideWidth(model, obj = null, block = null) {
  const ins = block && block.inserted && block.inserted.type === 'text' ? block.inserted : null;
  if (model && model.cell) return true;
  if (ins && (ins.bubble || ins.shape === 'bubble' || ins.fixedWidth || ins._userMaxW)) return true;
  if (block && block._userTextW) return true;
  const paras = (model && Array.isArray(model.paras)) ? model.paras : [];
  const lineBreaks = paras.reduce((n, p) => n + (String((p && p.text) || '').match(/\n/g) || []).length, 0);
  const nLines = Math.max(
    (model && Array.isArray(model.lines)) ? model.lines.length : 0,
    paras.length + lineBreaks,
    (obj && obj.origLines) || 0,
    (ins && ins.origLineCount) || 0,
  );
  return nLines >= 2;
}

// fix205 (t461u): a wrapped inline box that is not locked to a user/cell/bubble width may grow
// sideways for a single word wider than the box (the PDF layout grows such headings too),
// instead of breaking that word mid-way onto an extra line. Spaces still wrap at the box width.
export function inlineWrapGrowsForLongWord(model, obj = null, block = null) {
  if (!inlineWrapsInsideWidth(model, obj, block)) return false;
  if (block && block._userTextW) return false;
  if (model && model.cell) return false;
  const ins = block && block.inserted && block.inserted.type === 'text' ? block.inserted : null;
  if (ins && (ins.bubble || ins.shape === 'bubble' || ins.fixedWidth || ins._userMaxW)) return false;
  return true;
}

// Fast synchronous eligibility check for single-block inline quick text editing.
export function canInlineEditBlock(page, block) {
  if (!page || !block) return false;
  if (block._ghostBg || block._cleanBg || block.bgLocked || block._storyVisual) return false;
  if (block.inserted) {
    if (block.inserted.type !== 'text') return false;
    return true;
  }
  return !!blockContainsText(block);
}

function buildOrigPartFromObj(o) {
  const dw = o.nine ? o.nine.w : o.dw;
  const dh = o.nine ? o.nine.h : o.dh;
  return {
    type: 'pdf',
    src: { ...o.src },
    full: o.full ? { ...o.full } : undefined,
    clip: o.clip ? { ...o.clip } : undefined,
    keep: o.keep, keepG: o.keepG, removedG: o.removedG,
    edit: o.edit, erase: o.erase, nine: o.nine, bgMode: o.bgMode, badge: o.badge, cell: o.cell, hasBorder: o.hasBorder,
    addedText: o.addedText || undefined, addedTable: o.addedTable || undefined,
    refGlyphIdx: o.refGlyphIdx, fontSize: o.fontSize, baseW: o.baseW,
    insFont: o.insFont || undefined,
    insColor: Array.isArray(o.insColor) ? o.insColor.slice(0, 3) : undefined,
    ocr: o.ocr || undefined, ocrGroup: o.ocrGroup || undefined,
    ocrPatchFlat: o.ocrPatchFlat || undefined, ocrBgHex: o.ocrBgHex || undefined,
    origLines: o.origLines || undefined, lineStep: o.lineStep || undefined,
    dw, dh, dx: 0, dy: 0, sc: 1,
  };
}

// fix186: resolve the font the inline editor should draw with (Google twin or bundled
// library font) + its readable name, and make sure its "PFL <family>" face exists.
function readableFamily(fam, fonts) {
  const hit = fonts && (fonts.lib || []).find((f) => f.family === fam);
  return (hit && hit.name) || String(fam || '').replace(/([a-z])([A-Z])/g, '$1 $2');
}
function resolveInlineFontFile(file, man, fonts) {
  if (!file) return null;
  if (isGoogleFontFile(file)) {
    const pf = parseGoogleFontFile(file);
    if (!pf || !pf.id) return null;
    return { css: `"PFL ${pf.id}", sans-serif`, label: readableFamily(pf.id, fonts), load: () => ensureGoogleFontFace(pf.id, pf.weight, pf.italic).catch(() => {}) };
  }
  // "lib:<Family>" style id (paragraph styles) -> google twin or bundled file
  if (file.startsWith('lib:')) {
    const fam = file.slice(4);
    if (man && man.some((x) => x.family === fam)) return resolveInlineFontFile((man.find((x) => x.family === fam) || {}).file, man, fonts);
    return findGoogleFontEntry(fam).then((e) => (e ? resolveInlineFontFile(makeGoogleFontFile(e.id, 400, false), man, fonts) : null)).catch(() => null);
  }
  const m = man && man.find((x) => x.file === file);
  if (!m || !m.family) return null;
  return {
    css: `"PFL ${m.family}", sans-serif`, label: readableFamily(m.family, fonts),
    load: () => {
      try {
        registerLibraryFaces(man);
        if (typeof document !== 'undefined' && document.fonts && document.fonts.load) return document.fonts.load(`16px "PFL ${m.family}"`).catch(() => {});
      } catch { /* ignore */ }
    },
  };
}

// fix187: one-time on-open visual fit of the inline box font size to the original block box.
// Pure display-only scaling (never touches model / baseSize / paragraph styles).
export function computeInlineFitFontSize(basePx, measuredW, measuredH, targetW, targetH) {
  if (!(measuredW > 0 && measuredH > 0 && targetW > 0 && targetH > 0)) return basePx;
  const ratio = Math.max(0.65, Math.min(1.0, Math.min(targetW / measuredW, targetH / measuredH)));
  return Math.max(10, Math.round(basePx * ratio * 10) / 10);
}

// Rendered text extent: widest paragraph text run (Range rect) and total paragraph height.
function measureInlineContent(paper) {
  const paras = [...paper.querySelectorAll(':scope > .te-para')];
  if (!paras.length) return { w: paper.scrollWidth || 0, h: paper.scrollHeight || 0 };
  let w = 0, top = Infinity, bottom = -Infinity;
  for (const p of paras) {
    const pr = p.getBoundingClientRect();
    top = Math.min(top, pr.top); bottom = Math.max(bottom, pr.bottom);
    let pw = 0;
    try {
      const rg = document.createRange();
      rg.selectNodeContents(p);
      for (const r of rg.getClientRects()) pw = Math.max(pw, r.width);
    } catch { /* ignore */ }
    w = Math.max(w, pw || p.scrollWidth || 0);
  }
  return { w, h: bottom > top ? bottom - top : (paper.scrollHeight || 0) };
}

export async function openInlineTextEdit({ view, app, page, blockId, point = null }) {
  if (!view || !app || !page || !blockId) return false;
  if (app._inlineEditor && app._inlineEditor.blockId === blockId && app._inlineEditor.pageId === page.id) return true;
  if (app._openingInlineEditor || app._openingAreaEditor) return false;
  const origBlock = findBlock(page, blockId);
  if (!canInlineEditBlock(page, origBlock)) return false;
  const kbPrime = primeMobileKeyboard(app); // fix197: focus inside the double-tap gesture, before any await
  if (app._inlineEditor) await app._inlineEditor.commit();
  // fix209: inline editing active -> mobile bottom dock hides (keyboard must not push it over the text)
  if (kbPrime && typeof document !== 'undefined' && document.body) { document.body._iteOpening = true; document.body.classList.add('ite-active'); }

  app._openingInlineEditor = true;
  let ctx = null, man = null, fonts = null;
  try {
    try { await normalizeInsertedForEdit(app.session, page, [blockId], app.controller.s.avail); } catch (e) { console.warn(e); }
    try { ctx = decomposeBlocks(app.session, page, [blockId]); } catch (e) { clearPreparedInserted(page, [blockId]); console.warn(e); return false; }
    clearPreparedInserted(page, [blockId]);
    if (!ctx || ctx.error) {
      if (kbPrime) kbPrime.drop();
      app.editArea(page, [blockId], { point });
      return false;
    }
    const activeObjs = (ctx.objects || []).filter((o) => !o.deleted);
    const textObjs = activeObjs.filter((o) => o.type === 'text');
    const hasVisualOrTable = activeObjs.some((o) => o.type === 'photo' || o.type === 'img' || (o.cell && o.cell.col != null));
    // fix208: boxed multi-text blocks and real tables edit only the tapped text / cell inline
    let sub = null; // { kind: 'text' | 'cell', pick? }
    let o;
    const fallback = () => { if (kbPrime) kbPrime.drop(); app.editArea(page, [blockId], { point }); return false; };
    if (textObjs.length === 1 && !hasVisualOrTable) {
      o = textObjs[0];
    } else {
      if (origBlock.rot || !point) return fallback();
      if (isRealTable(origBlock, activeObjs)) {
        const pick = pickTableCellAt(origBlock, activeObjs, point);
        if (!pick) return fallback();
        o = pick.obj; sub = { kind: 'cell', pick };
      } else {
        const hit = pickTextObjectAt(activeObjs, point);
        if (!hit) return fallback();
        o = hit; sub = { kind: 'text' };
      }
    }
    const origPart = buildOrigPartFromObj(o);
    const prevDl = (o.edit && o.edit.deltaLeft > 0.01) ? o.edit.deltaLeft : 0;
    const sc0 = o.w / (o.nine ? o.nine.w : o.dw);
    const baseSrc = o.src ? { ...o.src } : null;
    let baseDw = o.dw, baseX = o.x;
    if (prevDl > 0 && baseSrc) {
      baseSrc.x += prevDl;
      baseSrc.w = Math.max(4, baseSrc.w - prevDl);
      baseDw = Math.max(4, baseDw - prevDl);
      baseX += prevDl * sc0;
      origPart.src = { ...baseSrc };
      origPart.dw = baseDw;
    }
    const models = openAllModels(ctx.an, origPart);
    const cellOk = !!(sub && models && models.length === 1 && !models[0].badge);
    if (!models || models.length !== 1 || (models[0].cell && !cellOk) || models[0].badge) {
      if (kbPrime) kbPrime.drop();
      app.editArea(page, [blockId], { point });
      return false;
    }
    try {
      man = await getManifest();
      fonts = ctx.an
        ? await fontChoices(ctx.an, app.controller.s.avail)
        : { orig: [], lib: [...new Set((man || []).map((m) => m.family))].map((f) => ({ id: 'lib:' + f, name: f.replace(/([a-z])([A-Z])/g, '$1 $2'), family: f })) };
    } catch (e) { console.warn(e); }

    const model = models[0];
    const initialSig = parasSig(model.paras);
    const isMobile = !!(app.isMobileUi && app.isMobileUi());
    let dirty = false;
    let closed = false;
    const onVvFit = () => { if (!closed) reposition(); }; // fix206

    app.hideFloating();
    const rec = view.blockEls && view.blockEls.get(blockId);
    const blockDomEl = rec && rec.el ? rec.el : null;
    // fix187: the original block stays visible until the inline box is fitted (zero-flash reveal).

    const rect = !sub ? blockRect(origBlock) : (sub.kind === 'cell' ? inlineBoxForCell(sub.pick) : inlineBoxForText(o));
    const z = view.z || 1;
    // fix185: spans get their font-family (data-rs f) from the font-css resolver when
    // rendered; register it BEFORE the editor renders, otherwise styled spans keep
    // the paper font (Carlito) until a later re-render.
    if (fonts) {
      const famOf = new Map();
      for (const f of fonts.orig || []) famOf.set(f.id, f.family);
      for (const f of fonts.lib || []) famOf.set(f.id, f.family);
      setFontCss((id) => (famOf.has(id) ? `"PFL ${famOf.get(id)}", sans-serif` : null));
    }
    let inlineLh = INLINE_LH_SINGLE;
    try { inlineLh = measureInlineLineHeight(model, o, origBlock); } catch { inlineLh = INLINE_LH_SINGLE; }
    const ed = new SectionEditor(model, {
      badge: false,
      // fix199: keep the PDF's own line breaks (te-lb) so a multi-line block opens
      // as the same lines as on the page instead of one flattened line
      noLiveBreaks: false,
      onChange: () => { dirty = true; bar.sync(); },
    });

    const host = h('div', { class: 'ite-host', 'data-testid': 'ite-host' }, ed.el);
    host.style.visibility = 'hidden';
    host.style.left = (rect.x * z) + 'px';
    host.style.top = (rect.y * z) + 'px';
    const targetW = Math.max(24, rect.w * z), targetH = Math.max(12, rect.h * z);
    // fix199 (t420u): no width lock - typing rightwards may widen the box freely
    host.style.minWidth = targetW + 'px';
    host.style.minHeight = targetH + 'px';
    // fix199 (t420u): original PDF text has no fixed box width, so typing rightwards
    // grows the line freely; table cells / speech bubbles keep their fixed width
    const ins = origBlock && origBlock.inserted;
    // fix200 (t421u): Canva/PowerPoint balance - single-line boxes type freely rightwards;
    // multi-line paragraphs, boxes whose width the user set with the '|' handles, table
    // cells and speech bubbles wrap inside their own width.
    const wrapW = sub && sub.kind === 'cell' ? true : inlineWrapsInsideWidth(model, o, origBlock);
    if (!wrapW) host.classList.add('ite-free-w');
    else {
      host.classList.add('ite-wrap-w');
      host.style.width = targetW + 'px';
      // fix205: inner text area at least the block width (host padding 2px per side, border-box)
      if (!(sub && sub.kind === 'cell') && inlineWrapGrowsForLongWord(model, o, origBlock)) {
        host.classList.add('ite-wrap-grow');
        host.style.width = (targetW + 4) + 'px';
        host.style.left = (rect.x * z - 2) + 'px';
      }
    }
    const basePt = ed.baseSize || o.fontSize || 12;
    // fix190: 96% visual scale so inline editing stays slightly tighter than the rendered block (no letter-spacing change)
    ed.paper.style.fontSize = Math.max(10, Math.round(basePt * z * 0.96 * 10) / 10) + 'px';
    // fix196: measured original line spacing (unitless; follows the rendered font size)
    ed.paper.style.setProperty('--ite-lh', String(inlineLh));
    const primaryInfo = (model.refGlyph && model.refGlyph.g && model.refGlyph.g.font)
      || ((model.charGlyph || []).find((g) => g && !g.space && g.g && g.g.font)?.g?.font) || null;
    // fix186: the editing box draws with the matched font (Google twin or bundled
    // library font). fix187: the inline bar has no font picker any more.
    let revealed = false;
    let restoreGlyphs = null;
    const applyMatched = async (r) => {
      r = await r;
      if (closed || revealed || !r) return;
      await r.load();
      // never swap the font after the box became visible (no flash)
      if (closed || revealed) return;
      ed.paper.style.fontFamily = r.css;
    };
    let fontReady;
    if (primaryInfo) {
      fontReady = matchFont(primaryInfo).then((m) => (m ? applyMatched(resolveInlineFontFile(m.file, man, fonts)) : null)).catch(() => {});
    } else {
      // Inserted / Story text: the paragraph styles carry the font actually drawn
      // (e.g. the Story twin lib:Fredoka while insFont is still the Carlito placeholder).
      const styleFonts = new Set((model.paras || []).flatMap((p) => (p.st || []).map((r) => r.s && r.s.f)).filter(Boolean));
      const styleFont = styleFonts.size === 1 ? [...styleFonts][0] : null;
      if (styleFont && styleFont.startsWith('lib:')) {
        fontReady = applyMatched(resolveInlineFontFile(styleFont, man, fonts)).catch(() => {});
      } else if (model.insFont) {
        fontReady = applyMatched(resolveInlineFontFile(model.insFont, man, fonts)).catch(() => {});
      }
    }
    fontReady = Promise.resolve(fontReady);
    host.addEventListener('pointerdown', (e) => e.stopPropagation());
    host.addEventListener('dblclick', (e) => e.stopPropagation());
    view.el.append(host);

    const bar = createInlineTextBar({
      ed, fonts, man, isMobile,
      onMutate: () => { dirty = true; },
      onApply: () => { finish(true); },
      onCancel: () => { finish(false); },
    });
    bar.el.style.visibility = 'hidden';
    document.body.append(bar.el);
    bar.sync();
    const reposition = () => {
      if (closed) return;
      bar.positionForBox(host.getBoundingClientRect());
    };
    // fix205: when a long word widened the box, keep centred text centred on the block
    const inlineCentred = model.align === 'center' || ((model.paras || []).length > 0 && model.paras.every((q) => q && q.align === 'center'));
    const keepGrownCentre = () => {
      if (closed || !host.classList.contains('ite-wrap-grow') || !inlineCentred) return;
      const extra = (host.offsetWidth || 0) - (targetW + 4);
      host.style.left = (rect.x * z - 2 - Math.max(0, extra) / 2) + 'px';
    };
    if (host.classList.contains('ite-wrap-grow')) {
      ed.paper.addEventListener('input', () => requestAnimationFrame(keepGrownCentre));
      if (typeof ResizeObserver === 'function') { try { new ResizeObserver(keepGrownCentre).observe(host); } catch { /* ignore */ } }
    }

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        finish(true);
      }
    };
    const onOutsideDown = (e) => {
      if (closed) return;
      const tg = e.target;
      if (host.contains(tg) || bar.containsNode(tg)) return;
      finish(true);
    };
    const wsEl = app.workspace && app.workspace.el;
    ed.paper.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onOutsideDown, true);
    window.addEventListener('resize', reposition);
    if (wsEl) wsEl.addEventListener('scroll', reposition, { passive: true });

    function cleanup() {
      if (typeof document !== 'undefined' && document.body) { document.body._iteOpening = false; document.body.classList.remove('ite-active'); } // fix209
      if (isMobile && window.visualViewport) window.visualViewport.removeEventListener('resize', onVvFit);
      ed.paper.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onOutsideDown, true);
      window.removeEventListener('resize', reposition);
      if (wsEl) wsEl.removeEventListener('scroll', reposition);
      bar.destroy();
      host.remove();
      if (blockDomEl) blockDomEl.classList.remove('ite-source-hidden');
      if (restoreGlyphs) { restoreGlyphs(); restoreGlyphs = null; }
      if (app._inlineEditor && app._inlineEditor.host === host) app._inlineEditor = null;
    }

    async function finish(shouldCommit) {
      if (closed) return;
      closed = true;
      const paras = joinVisualLineParas(model, cloneParas(ed.value())); // fix203
      const changed = shouldCommit && (dirty || parasSig(paras) !== initialSig);
      cleanup();
      if (!changed) {
        if (!isMobile && app.floating) app.floating.show();
        return;
      }
      try {
        const allEmpty = !paras.length || paras.every((p) => !(p.text || '').replace(/\u00a0/g, ' ').trim());
        if (allEmpty && !(sub && sub.kind === 'cell')) {
          o.deleted = true;
          o.h = 0;
        } else {
          const pageRightRoom = Math.max(0, ((page.w || 600) - 16 - (baseX + o.w)) / sc0);
          const res = await applyTextEdit({
            an: ctx.an,
            part: origPart,
            model,
            paras,
            avail: app.controller.s.avail,
            canGrow: () => true,
            canGrowX: wrapW || (sub && sub.kind === 'cell') ? () => false : (dx) => dx <= Math.max(pageRightRoom, 240) + 0.1,
            wrapCell: !!(sub && sub.kind === 'cell'), // fix208: cell text wraps at the fixed column width
            canGrowLeft: () => false,
          });
          const e = res.edit;
          const runs = e.runs || [];
          const delta = e.delta || 0;
          const deltaX = e.deltaX || 0;
          const deltaLeft = e.deltaLeft || 0;
          o.deleted = false;
          o.edit = {
            clusters: [e], removeGlyphs: e.removeGlyphs || [], runs,
            marks: e.marks || [], dropGfx: e.dropGfx || [], dropBoxes: e.dropBoxes || [],
            delta, oldBottom: e.oldBottom ?? null, deltaX, deltaLeft,
            cutX: e.cutX ?? null, cutLeftX: e.cutLeftX ?? null, k: 1,
          };
          const hasTrailEmpty = !!(o.addedText && paras.length > 1 && !(paras[paras.length - 1].text || '').trim());
          const boxDims = computeEditedTextBox({
            origPart, runs, marks: o.edit.marks, delta, deltaX, deltaLeft,
            addedText: !!o.addedText, badge: false, cell: !!(sub && sub.kind === 'cell' && o.cell),
            baseW: o.baseW || 0, fontSize: o.fontSize || 10, hasTrailEmpty,
          });
          const { dw, dh } = boxDims;
          o.src.x = origPart.src.x - deltaLeft;
          o.src.w = origPart.src.w + deltaLeft;
          o.x = baseX - deltaLeft * sc0;
          o.dw = dw; o.dh = dh; o.w = dw * sc0; o.h = dh * sc0;
          applyRotatedBoxGrowth(o, boxDims, sc0);
          if (o.addedText) { o.src.w = o.dw; o.full.w = o.dw; o.src.h = origPart.src.h; o.full.h = origPart.src.h; }
        }

        const objs = ctx.objects;
        if (sub && sub.kind === 'cell') { try { relayoutTableRows(origBlock, objs); } catch (e) { console.warn('table row layout', e); } }
        const singleInsOrig = !!(origBlock.inserted && origBlock.inserted.type === 'text'
          && objs.filter((x) => !x.deleted).length <= 1);
        const singleClone = singleInsOrig ? JSON.parse(JSON.stringify(origBlock)) : null;
        const mate = singleClone && origBlock._link ? (page.blocks || []).find((b) => b !== origBlock && b._link === origBlock._link) : null;
        const preparedInsRes = singleClone ? await applySingleInsertedEdit(singleClone, objs, origBlock.inserted.box || null, linkedInnerArea(origBlock, mate), page.w || 0) : null;
        let commitRes = null;
        const unprotect = sub ? protectBlockArtwork(objs) : null; // fix208: keep box / table frame
        app.controller.commit(page, 'layout', (p) => {
          if (singleInsOrig && preparedInsRes) {
            const blk = findBlock(p, origBlock.id);
            if (!blk) return false;
            if (preparedInsRes === 'delete') {
              p.blocks = p.blocks.filter((x) => x.id !== origBlock.id);
              commitRes = { id: null, how: 'deleted' };
              return true;
            }
            Object.assign(blk, { inserted: singleClone.inserted, bw: singleClone.bw, bh: singleClone.bh, s: 1, x: singleClone.x, y: singleClone.y });
            commitRes = { id: blk.id, how: 'placed' };
            return true;
          }
          commitRes = applyObjects(p, ctx, objs);
          if (unprotect) { unprotect(); if (commitRes && commitRes.id) clearInlineKeepRole(findBlock(p, commitRes.id)); }
          return true;
        });
        if (unprotect) unprotect();
        if (commitRes && commitRes.id) app.select(page, [commitRes.id]);
        else app.select(page, []);
        if (!isMobile && app.floating) app.floating.show();
      } catch (err) {
        console.error(err);
        toast(t('errGeneric'), { error: true });
      }
    }

    app._inlineEditor = {
      pageId: page.id,
      blockId,
      host,
      bar,
      commit: () => finish(true),
      cancel: () => finish(false),
    };

    // fix187: wait (max 150 ms) for the matched font, fit once while hidden, then reveal
    // everything in one synchronous step so no wrong-size intermediate state is painted.
    await Promise.race([fontReady, new Promise((res) => setTimeout(res, 150))]);
    if (closed) return true;
    try {
      let px = parseFloat(ed.paper.style.fontSize) || 12;
      let m = measureInlineContent(ed.paper);
      const fitW = Math.max(20, Math.round((targetW - 4) * 0.96 * 10) / 10);
      const fit1 = computeInlineFitFontSize(px, m.w, m.h, fitW, targetH);
      if (fit1 !== px) { px = fit1; ed.paper.style.fontSize = px + 'px'; m = measureInlineContent(ed.paper); }
      if (m.w > fitW + 0.5 || m.h > targetH + 0.5) {
        const fit2 = computeInlineFitFontSize(px, m.w, m.h, fitW, targetH);
        if (fit2 < px) ed.paper.style.fontSize = fit2 + 'px';
      }
    } catch { /* ignore: show with the base size */ }
    // fix196: line-height is unitless, so rescale by nominal/final px to keep the on-screen
    // baseline step equal to the original PDF step despite the fix190 96% scale / fit shrink.
    try {
      const finalPx = parseFloat(ed.paper.style.fontSize) || 0;
      const nominalPx = basePt * z;
      if (inlineLh !== INLINE_LH_SINGLE && finalPx > 0 && nominalPx > 0) {
        const adj = Math.max(INLINE_LH_MIN, Math.min(INLINE_LH_MAX, inlineLh * nominalPx / finalPx));
        ed.paper.style.setProperty('--ite-lh', String(Math.round(adj * 1000) / 1000));
      }
    } catch { /* keep measured ratio */ }
    keepGrownCentre();
    revealed = true;
    // fix208: in boxed / table blocks only the edited text is hidden; box, borders, other texts stay
    if (sub) restoreGlyphs = hideGlyphsInRect(view.el, { x: o.x, y: o.y, w: o.w, h: o.h });
    else if (blockDomEl) blockDomEl.classList.add('ite-source-hidden');
    host.style.visibility = '';
    bar.el.style.visibility = '';
    // Focus paper: on PC immediately place caret at end. fix197: a mobile double-tap always
    // opens the keyboard (the Düzenle keyboard setting only applies inside the modal).
    if (isMobile) { try { ed.paper.setAttribute('inputmode', 'text'); } catch { /* ignore */ } } // fix206
    if (true) { // fix206: always focus + caret at end, independent of the Düzenle keyboard lock
      try { ed.paper.focus({ preventScroll: true }); } catch { ed.paper.focus(); }
      const sel = typeof getSelection === 'function' ? getSelection() : null;
      if (sel) {
        // fix206 (t493u): caret near the tapped point; end of text only as fallback
        if (!placeCaretNearPoint(view, ed.paper, point)) {
          try {
            const lastP = ed.paper.lastElementChild || ed.paper;
            const r = document.createRange();
            r.selectNodeContents(lastP);
            r.collapse(false);
            sel.removeAllRanges();
            sel.addRange(r);
          } catch { /* ignore */ }
        }
      }
    }
    if (kbPrime) { if (isMobile) { if (bar.kbCtrl) bar.kbCtrl.unlockForDoubleTap(); kbPrime.transfer(ed.paper); } else kbPrime.drop(); }
    if (isMobile) fitInlineForMobile(app, host);
    reposition();
    if (isMobile && window.visualViewport) {
      window.visualViewport.addEventListener('resize', onVvFit);
    }
    return true;
  } finally {
    if (kbPrime) kbPrime.drop();
    app._openingInlineEditor = false;
    // fix209: opening failed / fell back to Düzenle -> never leave the dock hidden
    if (kbPrime && typeof document !== 'undefined' && document.body) { document.body._iteOpening = false; if (!app._inlineEditor) document.body.classList.remove('ite-active'); }
  }
}

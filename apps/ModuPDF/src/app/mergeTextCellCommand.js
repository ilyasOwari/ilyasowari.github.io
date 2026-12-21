// fix133: Main-page right-click "Tek hücre yap (N metin)" command.
// Filters strictly to editable text blocks (type === 'text'), never touches images,
// photos, shapes, or locked background blocks, preserves line structure & per-cell
// background mask safety, places the merged text above images with transparent bg,
// and commits as ONE atomic history entry so a single Ctrl+Z restores everything.

import { t } from '../i18n/i18n.js';
import { toast } from '../ui/common/toast.js';
import { findBlock, blockRect, newId } from '../model/blockOps.js';
import { decomposeBlocks, applyObjects } from '../core/areaObjects.js';
import { normalizeInsertedForEdit, clearPreparedInserted } from '../core/insertedBlocks.js';
import { openAllModels, applyTextEdit } from '../engines/text/editSession.js';
import { computeEditedTextBox } from '../ui/modals/areaEditorShared.js';
import {
  areAdjacentTextCells,
  mergeCellsIntoOneCell,
  confirmMergeAction,
} from '../ui/modals/ae/aeAdjacentMerge.js';
import {
  computePerParaLs,
  applyLsPerPara,
  modelParaSpans,
  insertedParaSpans,
} from '../engines/text/mergeLineSpacing.js';
import { layoutInserted, insFrame, insPadding } from '../engines/text/insertedLayout.js';

export function isEditableTextBlock(b) {
  if (!b || b.deleted || b.bgLocked || b._cleanBg || b._ghostBg || b._storyVisual) return false;
  if (b.inserted) return b.inserted.type === 'text';
  if (!Array.isArray(b.parts) || !b.parts.length) return false;
  const isTextPart = (p) => p && (
    p.kind === 'text'
    || p.kind === 'instext'
    || (p.kind === 'obj' && (p.obj === 'text' || p.obj === 'box') && p.editable !== false)
  );
  return b.parts.every(isTextPart) && b.parts.some((p) => p.editable !== false);
}

// Strict text-only filter for main-page marquee/multi selection.
export function filterMergeableTextBlocks(blocks) {
  return (blocks || []).filter(isEditableTextBlock);
}

function isPureVisualBlock(b) {
  if (!b || b.deleted) return false;
  if (b._storyVisual || b._cleanBg || b._ghostBg || b.bgLocked) return true;
  if (b.inserted && (b.inserted.type === 'image' || b.inserted.type === 'shape')) return true;
  if (Array.isArray(b.parts) && b.parts.length && b.parts.every((p) => !p.editable && p.kind !== 'text' && p.kind !== 'instext')) return true;
  return false;
}

function rectsOverlap(a, b) {
  return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1
    && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
}

// Ensure merged text block sits ABOVE any overlapping image/photo/background block in z-order.
function liftAboveOverlappingImages(page, blockId) {
  if (!page || !Array.isArray(page.blocks)) return;
  const idx = page.blocks.findIndex((b) => b.id === blockId);
  if (idx < 0) return;
  const nb = page.blocks[idx];
  const r = blockRect(nb);
  let maxImgIdx = -1;
  for (let i = 0; i < page.blocks.length; i++) {
    const o = page.blocks[i];
    if (o === nb || !isPureVisualBlock(o)) continue;
    if (rectsOverlap(r, blockRect(o))) maxImgIdx = Math.max(maxImgIdx, i);
  }
  if (maxImgIdx >= idx) {
    page.blocks.splice(idx, 1);
    page.blocks.splice(maxImgIdx, 0, nb);
  }
}

function partOfObj(o) {
  return {
    id: o.id, obj: o.type, src: { ...o.src }, keep: o.keep, keepG: o.keepG,
    edit: o.edit || undefined, nine: o.nine || undefined, erase: o.erase || undefined,
    bgMode: o.bgMode || undefined, clip: o.clip || undefined,
    cell: o.cell || undefined, cellRight: o.cellRight || undefined, container: o.container || undefined,
    badge: o.badge || undefined, badgeBaseline: o.badgeBaseline ?? undefined, removedG: o.removedG || undefined,
    addedText: o.addedText || undefined, refGlyphIdx: o.refGlyphIdx, fontSize: o.fontSize, baseW: o.baseW,
    insFont: o.insFont || undefined, insColor: Array.isArray(o.insColor) ? o.insColor.slice(0, 3) : undefined,
    ocr: o.ocr || undefined, ocrGroup: o.ocrGroup || undefined, ocrPatchFlat: o.ocrPatchFlat || undefined,
    ocrBgHex: o.ocrBgHex || undefined, origLines: o.origLines || undefined, lineStep: o.lineStep || undefined,
    dw: o.nine ? o.nine.w : o.dw, dh: o.nine ? o.nine.h : o.dh, dx: 0, dy: 0, sc: 1,
  };
}

// Build merged inserted text block + exact per-paragraph PDF baseline spacing.
function buildMergedInsertedBlock(page, textIds) {
  const blocks = textIds.map((id) => findBlock(page, id)).filter(isEditableTextBlock);
  if (blocks.length < 2) return null;
  const cells = blocks.map((b) => {
    const r = blockRect(b);
    const ins = b.inserted || {};
    const paras = Array.isArray(ins.paras) && ins.paras.length
      ? ins.paras
      : [{ text: String(ins.text || ''), marker: false }];
    const paraSpans = insertedParaSpans(b, r);
    const fontSize = (ins.size || 14) * (b.s > 0.01 ? b.s : 1);
    return { id: b.id, x: r.x, y: r.y, w: r.w, h: r.h, fontSize, paras, paraSpans, block: b };
  });
  const plan = mergeCellsIntoOneCell(cells);
  const prim = blocks.find((b) => b.id === plan.primaryId) || blocks[0];
  const baseIns = JSON.parse(JSON.stringify(prim.inserted || { type: 'text' }));
  delete baseIns.orig;
  delete baseIns.paraYs;
  delete baseIns.fixedBox;
  const insSize = baseIns.size || 14;
  const insStepMul = baseIns.lineStep > 0 && insSize > 0 ? Math.max(0.72, Math.min(1.8, baseIns.lineStep / insSize)) : 1.25;
  const step = insSize * insStepMul;
  const pGap = Number(baseIns.paraGap) > 0 ? Number(baseIns.paraGap) : 0;
  const perParaLs = computePerParaLs(plan.paraMeta, plan.bands, step, pGap, 1);
  baseIns.paras = applyLsPerPara(plan.paras, perParaLs);
  baseIns.text = baseIns.paras.map((p) => p.text).join('\n');
  delete baseIns.lines;
  baseIns.w = Math.max(24, plan.bbox.w);
  if (baseIns.maxW > 0) baseIns.maxW = Math.max(baseIns.maxW, plan.bbox.w);
  // Transparent background unless primary explicitly had a styled frame/fill
  if (baseIns.box && !baseIns.box.fc && !baseIns.box.bc) delete baseIns.box;

  // Synchronous height & first-baseline alignment so text never overflows the selection box
  const pad = insPadding(baseIns);
  let estY = 0;
  for (let i = 0; i + 1 < baseIns.paras.length; i++) {
    estY += Math.max(insSize * 0.65, step + (perParaLs[i] || 0)) + pGap;
  }
  const estH = Math.max(insSize * 1.2, estY + insSize * 1.2) + 2 * pad;
  const firstY = plan.paraMeta && plan.paraMeta[0] && Number.isFinite(plan.paraMeta[0].firstY)
    ? plan.paraMeta[0].firstY
    : null;
  const alignedY = firstY !== null
    ? Math.max(0, Math.round((firstY - (pad + insSize * 0.95)) * 100) / 100)
    : plan.bbox.y;

  const block = {
    id: newId('b'),
    kind: 'inserted',
    x: plan.bbox.x,
    y: alignedY,
    s: 1,
    bw: Math.max(24, plan.bbox.w),
    bh: Math.max(14, estH),
    parts: [],
    ...(blocks.some((b) => b.free) ? { free: true } : {}),
    inserted: baseIns,
  };
  return { block, plan, sourceIds: blocks.map((b) => b.id) };
}

// Merge pure user-inserted text blocks directly in ONE atomic commit (transparent bg, above images).
export function mergeInsertedTextBlocksInPage(page, textIds) {
  const draft = buildMergedInsertedBlock(page, textIds);
  if (!draft) return null;
  const idSet = new Set(draft.sourceIds);
  const firstIdx = Math.min(...draft.sourceIds.map((id) => page.blocks.findIndex((b) => b.id === id)).filter((i) => i >= 0));
  page.blocks = page.blocks.filter((b) => !idSet.has(b.id));
  page.blocks.splice(Math.max(0, Math.min(firstIdx, page.blocks.length)), 0, draft.block);
  liftAboveOverlappingImages(page, draft.block.id);
  return { id: draft.block.id, plan: draft.plan };
}

export async function mergeTextCellsOnMainPage(app, page, ids, opts = {}) {
  if (!app || !page) return false;
  const rawBlocks = (ids || []).map((id) => findBlock(page, id)).filter(Boolean);
  const textBlocks = filterMergeableTextBlocks(rawBlocks);
  if (textBlocks.length < 2) return false;

  const textIdSet = new Set(textBlocks.map((b) => b.id));
  const selBoxes = textBlocks.map((b) => { const r = blockRect(b); return { id: b.id, x: r.x, y: r.y, w: r.w, h: r.h }; });
  const unionX0 = Math.min(...selBoxes.map((b) => b.x));
  const unionY0 = Math.min(...selBoxes.map((b) => b.y));
  const unionX1 = Math.max(...selBoxes.map((b) => b.x + b.w));
  const unionY1 = Math.max(...selBoxes.map((b) => b.y + b.h));
  // Obstacles for distant/intervening warning: ignore large backdrop visuals that enclose the text
  const obstacles = (page.blocks || [])
    .filter((b) => b && !b.deleted && !textIdSet.has(b.id) && !b._cleanBg && !b._ghostBg && !b.bgLocked)
    .map((b) => { const r = blockRect(b); return { id: b.id, x: r.x, y: r.y, w: r.w, h: r.h, b }; })
    .filter((o) => {
      if (isPureVisualBlock(o.b) && o.x <= unionX0 + 4 && o.y <= unionY0 + 4 && o.x + o.w >= unionX1 - 4 && o.y + o.h >= unionY1 - 4) return false;
      return true;
    });

  const adj = areAdjacentTextCells(selBoxes, obstacles);
  if (!adj.ok && !opts.skipConfirm) {
    const confirmed = await confirmMergeAction(t('mergeCellDistantConfirm'));
    if (!confirmed) return false;
  }

  const textIds = textBlocks.map((b) => b.id);
  const allInserted = textBlocks.every((b) => b.inserted && b.inserted.type === 'text');
  if (allInserted) {
    const draft = buildMergedInsertedBlock(page, textIds);
    if (!draft) return false;
    try {
      const L = await layoutInserted(draft.block.inserted);
      const F = insFrame(draft.block.inserted, L);
      draft.block.bw = Math.max(24, F.bw);
      draft.block.bh = Math.max(14, F.bh);
      const firstY = draft.plan.paraMeta && draft.plan.paraMeta[0] && draft.plan.paraMeta[0].firstY;
      if (Number.isFinite(firstY) && L.lines && L.lines[0]) {
        draft.block.y = Math.max(0, Math.round((firstY - (F.oy + L.lines[0].baseline)) * 100) / 100);
      }
    } catch { /* keep synchronous estimate */ }
    const idSet = new Set(draft.sourceIds);
    app.controller.commit(page, 'mergeTextCell', (p) => {
      const firstIdx = Math.min(...draft.sourceIds.map((id) => p.blocks.findIndex((b) => b.id === id)).filter((i) => i >= 0));
      p.blocks = p.blocks.filter((b) => !idSet.has(b.id));
      p.blocks.splice(Math.max(0, Math.min(firstIdx, p.blocks.length)), 0, draft.block);
      liftAboveOverlappingImages(p, draft.block.id);
      return true;
    });
    app.select(page, [draft.block.id]);
    if (!opts.silent) toast(t('mergeTextCellDone'));
    return true;
  }

  // Original PDF text blocks (or mixed): decompose ONLY textIds (images/shapes untouched),
  // apply line-preserving merge with per-cell mask safety, and commit as ONE atomic undo step.
  try { await normalizeInsertedForEdit(app.session, page, textIds, app.controller.s.avail); } catch (e) { console.warn(e); }
  let ctx;
  try { ctx = decomposeBlocks(app.session, page, textIds); }
  catch (e) { clearPreparedInserted(page, textIds); console.error(e); toast(t('errGeneric'), { error: true }); return false; }
  clearPreparedInserted(page, textIds);
  if (!ctx || ctx.error) { toast(t('notEditable')); return false; }

  const textObjs = (ctx.objects || []).filter((o) => o && !o.deleted && o.type === 'text');
  if (textObjs.length < 2) return false;

  const entries = [];
  for (const o of textObjs) {
    const part = partOfObj(o);
    const models = openAllModels(ctx.an, part) || [];
    const paras = models.flatMap((m) => m.paras || []);
    const oSc = (o.h / (o.nine ? o.nine.h : o.dh || o.h || 1)) || 1;
    const oScW = (o.w / (o.nine ? o.nine.w : o.dw || o.w || 1)) || 1;
    const paraSpans = models.flatMap((m) => modelParaSpans(m, o.y, oSc, o.x));
    const fontSize = ((models[0] && models[0].lines && models[0].lines[0] && models[0].lines[0].size) || o.fontSize || 11) * oScW;
    entries.push({ id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, fontSize, paras, ...(paraSpans.length === paras.length ? { paraSpans } : {}), o, part, models });
  }
  const plan = mergeCellsIntoOneCell(entries);
  const primEntry = entries.find((e) => e.id === plan.primaryId) || entries[0];
  const po = primEntry.o;
  const primModel = primEntry.models[0];
  if (!primModel) return false;

  const dx = plan.bbox.x - po.x;
  const dy = plan.bbox.y - po.y;
  po.x = plan.bbox.x;
  po.y = plan.bbox.y;
  const sc = (po.w / (po.nine ? po.nine.w : po.dw || po.w || 1)) || 1;
  const wantW = plan.bbox.w / sc;
  const wantH = plan.bbox.h / sc;
  const area = primModel.area ? { ...primModel.area } : null;
  let nextLastBaseline = primModel.lastBaseline;
  if (area) {
    if (area.left + wantW > area.right) area.right = area.left + wantW;
    if (area.top + wantH > area.bottom) {
      const dhArea = (area.top + wantH) - area.bottom;
      area.bottom = area.top + wantH;
      if (Number.isFinite(area.lastBaseline)) area.lastBaseline += dhArea;
      if (Number.isFinite(nextLastBaseline)) nextLastBaseline += dhArea;
    }
  }
  const modelCopy = { ...primModel, area, lastBaseline: nextLastBaseline };
  if (po.addedText) po.baseW = Math.max(po.baseW || 0, wantW + 2);
  const baseStep = (area && area.step) || ((po.fontSize || 11) * 1.25);
  const paraGap = (area && area.paraGap) || 0;
  const perParaLs = computePerParaLs(plan.paraMeta, plan.bands, baseStep, paraGap, sc);
  const mergedParas = applyLsPerPara(plan.paras, perParaLs);
  const applied = await applyTextEdit({
    an: ctx.an,
    part: primEntry.part,
    model: modelCopy,
    paras: mergedParas,
    avail: app.controller.s.avail,
    canGrow: () => true,
    canGrowX: () => true,
    canGrowLeft: () => false,
  });
  const e0 = applied.edit || {};
  if (area) {
    e0.mergedArea = {
      right: area.right,
      bottom: area.bottom,
      ...(Number.isFinite(nextLastBaseline) ? { lastBaseline: nextLastBaseline } : {}),
    };
  }
  // fix146: keep ls stamped on paras for Düzenle UI, but strip trailing last-line ls
  // added below the final merged line by applyEdit's tailLsOf(L) so the merged box
  // hugs the actual last line / union height without an empty bottom gap.
  const tailLs = perParaLs.length ? (perParaLs[perParaLs.length - 1] || 0) : 0;
  if (tailLs > 0 && (e0.delta || 0) > 0) {
    e0.delta = Math.max(0, e0.delta - tailLs * (e0.k || 1));
  }
  po.edit = {
    clusters: [e0],
    removeGlyphs: e0.removeGlyphs || [],
    runs: e0.runs || [],
    marks: e0.marks || [],
    dropGfx: e0.dropGfx || [],
    dropBoxes: e0.dropBoxes || [],
    delta: e0.delta || 0,
    oldBottom: e0.oldBottom || 0,
    deltaX: e0.deltaX || 0,
    deltaLeft: e0.deltaLeft || 0,
    cutX: e0.cutX || 0,
    cutLeftX: e0.cutLeftX || 0,
    k: 1,
  };
  const { dw, dh } = computeEditedTextBox({
    origPart: primEntry.part,
    runs: po.edit.runs,
    marks: po.edit.marks,
    delta: po.edit.delta,
    deltaX: po.edit.deltaX,
    deltaLeft: po.edit.deltaLeft,
    addedText: !!po.addedText,
    badge: !!po.badge,
    cell: !!po.cell,
    baseW: po.baseW || 0,
    fontSize: po.fontSize || 10,
    hasTrailEmpty: false,
  });
  po.dw = Math.max(dw, wantW);
  po.dh = Math.max(dh, wantH);
  po.w = po.dw * sc;
  po.h = po.dh * sc;
  po.bgMode = null; // transparent background so underlying images stay visible
  if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
    po._ocrShiftX = (po._ocrShiftX || 0) + dx;
    po._ocrShiftY = (po._ocrShiftY || 0) + dy;
  }
  for (const e of entries) {
    if (e.o !== po) e.o.deleted = true;
  }

  let res = null;
  app.controller.commit(page, 'mergeTextCell', (p) => {
    res = applyObjects(p, ctx, ctx.objects);
    if (res && res.id) {
      const nb = findBlock(p, res.id);
      if (nb) {
        delete nb.bgMode;
        liftAboveOverlappingImages(p, nb.id);
      }
    }
    return !!(res && res.id);
  });
  if (res && res.id) {
    app.select(page, [res.id]);
    if (!opts.silent) toast(t('mergeTextCellDone'));
    return true;
  }
  return false;
}

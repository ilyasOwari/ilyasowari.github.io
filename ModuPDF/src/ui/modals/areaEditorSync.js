// Düzenle editor - undo/redo history (snapshots) and syncing text edits back to the stage objects (enclosure/sibling adjustment, text relayout).
// Part of areaEditor.js: runs inside openAreaEditor(); `T` is the shared editor state built there.
import { h } from '../common/dom.js';
import { applyTextEdit } from '../../engines/text/editSession.js';
import { emptyBox } from './boxControl.js';
import { clone, cloneParas, computeEditedTextBox } from './areaEditorShared.js';
import { applyRotatedBoxGrowth } from '../../core/editedTextPlace.js';
import { syncOcrEnclosures, ocrPatchesOf } from './ae/aeOcr.js';
import { normalizeRetouch, syncObjRetouchPreview, attachImageActionPills } from './ae/aeRetouch.js';
import { setupAeRowSync } from './ae/aeRowSync.js';
import { detectLineStacks, relayoutLineStack, keepsPitch } from './ae/aeLineStack.js';
import { growEnclosingBg } from './ae/aeGrowBg.js';
import { fitLinesToRoom, unfitLines } from './ae/aeFitRoom.js';
import { snapMergeState, restoreMergeState } from './ae/aeAdjacentMerge.js';

export function setupAreaSync(T) {
  const {
    an, app, boxCfg, computeMaxGrowLeft, computeMaxGrowX, computeMaxGrowY, guides, isUnit, objs, place,
    render, renderPlaceholderView, scaleOf, sections, st, stage, syncSlotBox,
  } = T;
  const { syncRowCard, adjustEnclosureAndSibs } = setupAeRowSync(T);
  Object.assign(T, { commitSnap, scheduleTypeSnap, resetBaseline, undo, redo, syncTextObj, flushTextSync, isDirty: () => (userMutated || touchedTextObjs.size > 0) && history.length > 0 && snapSig(takeSnap()) !== snapSig(history[0]) });

  // ---------- history (Ctrl+Z / Ctrl+Y) ----------
  const history = [];
  let histIdx = -1;
  let restoring = false;
  let userMutated = false;
  T.typeTimer = 0;
  T.syncTimer = 0;

  function takeSnap() {
    return {
      order: objs.map((o) => o.id),
      objs: objs.map((o) => ({
        id: o.id, deleted: !!o.deleted, mergedDeleted: !!o._mergedDeleted, type: o.type, addedText: !!o.addedText, placeholder: !!o.placeholder,
        x: o.x, y: o.y, w: o.w, h: o.h, dw: o.dw, dh: o.dh,
        ocrShiftX: o._ocrShiftX || 0, ocrShiftY: o._ocrShiftY || 0, stackOff: o._stackOff || 0,
        baseX: o._base ? o._base.x : undefined, baseY: o._base ? o._base.y : undefined,
        src: o.src ? { ...o.src } : null, full: o.full ? { ...o.full } : null, clip: o.clip ? { ...o.clip } : null,
        nine: o.nine ? { ...o.nine } : null, edit: o.edit ? clone(o.edit) : null,
        img: o.img ? { ...o.img } : null, keep: Array.isArray(o.keep) ? o.keep.slice() : null, retouch: normalizeRetouch(o._retouch),
        keepG: Array.isArray(o.keepG) ? o.keepG.slice() : null, removedG: Array.isArray(o.removedG) ? o.removedG.slice() : null,
      })),
      sections: sections.map((s) => ({ oid: s.o.id, cid: s.model.clusterKey, cellDeleted: !!s.cellDeleted, paras: cloneParas(s.ed.value()), mg: snapMergeState(s) })),
      boxCfg: { ...boxCfg },
      insertSideMode: !!st.insertSideMode,
      table: st.captureTableSnap ? st.captureTableSnap() : null,
    };
  }
  const snapSig = (sn) => JSON.stringify(sn);
  function commitSnap() {
    clearTimeout(T.typeTimer); T.typeTimer = 0;
    // a change made to many texts at once (table A− / A+) is one undo step
    if (restoring || (T.st && T.st.snapHold)) return;
    const sn = takeSnap();
    const cur = history[histIdx];
    if (cur && snapSig(cur) === snapSig(sn)) return;
    if (history.length >= 1) userMutated = true;
    history.splice(histIdx + 1);
    history.push(sn);
    histIdx = history.length - 1;
  }
  function resetBaseline() {
    if (restoring || userMutated || touchedTextObjs.size > 0 || history.length > 1) return;
    const sn = takeSnap();
    if (history.length === 1 && JSON.stringify(sn.sections) !== JSON.stringify(history[0].sections)) return;
    if (history.length) history[0] = sn;
    else history.push(sn);
    histIdx = 0;
  }
  function scheduleTypeSnap() {
    if (restoring) return;
    userMutated = true;
    clearTimeout(T.typeTimer);
    T.typeTimer = setTimeout(() => commitSnap(), 350);
  }
  function restoreSnap(sn) {
    restoring = true;
    clearTimeout(T.typeTimer); T.typeTimer = 0;
    clearTimeout(T.syncTimer); T.syncTimer = 0;
    try {
      const byId = new Map(objs.map((o) => [o.id, o]));
      const snapIds = new Set(sn.objs.map((os) => os.id));
      for (const o of objs) if (!snapIds.has(o.id)) { o.deleted = true; place(o); }
      const reordered = sn.order.map((id) => byId.get(id)).filter(Boolean);
      for (const o of objs) if (!reordered.includes(o)) reordered.push(o);
      objs.length = 0; objs.push(...reordered);
      objs.forEach((o) => stage.insertBefore(o.el, guides));
      for (const os of sn.objs) {
        const o = byId.get(os.id); if (!o) continue;
        const keepChanged = Array.isArray(os.keep) && JSON.stringify(o.keep) !== JSON.stringify(os.keep);
        if (keepChanged) o.keep = os.keep.slice(); // (dropped highlight / repaired-letter shapes come back)
        const keepGChanged = Array.isArray(os.keepG) && JSON.stringify(o.keepG) !== JSON.stringify(os.keepG);
        if (keepGChanged) o.keepG = os.keepG.slice();
        const rmGChanged = JSON.stringify(o.removedG || null) !== JSON.stringify(os.removedG || null);
        if (rmGChanged) o.removedG = os.removedG ? os.removedG.slice() : [];
        const clipChanged = JSON.stringify(o.clip || null) !== JSON.stringify(os.clip || null);
        if (clipChanged) o.clip = os.clip ? { ...os.clip } : null;
        const needRender = o.type !== 'img' && (keepChanged || keepGChanged || rmGChanged || clipChanged || o.w !== os.w || o.h !== os.h || JSON.stringify(o.edit) !== JSON.stringify(os.edit) || JSON.stringify(o.src) !== JSON.stringify(os.src) || JSON.stringify(o.nine) !== JSON.stringify(os.nine) || (o.type !== os.type));
        o.deleted = os.deleted; o._mergedDeleted = !!os.mergedDeleted; o.x = os.x; o.y = os.y; o.w = os.w; o.h = os.h; o.dw = os.dw; o.dh = os.dh; o._stackOff = os.stackOff || 0;
        o._ocrShiftX = os.ocrShiftX || 0; o._ocrShiftY = os.ocrShiftY || 0;
        if (os.baseX != null && o._base) { o._base.x = os.baseX; o._base.y = os.baseY; }
        o.placeholder = !!os.placeholder;
        if (os.src) o.src = { ...os.src };
        if (os.full) o.full = { ...os.full };
        o.nine = os.nine ? { ...os.nine } : null;
        o.edit = os.edit ? clone(os.edit) : null;
        if (os.type === 'img' && (os.placeholder || (os.img && os.img.placeholder) || !(os.img && os.img.dataUrl))) {
          o.type = 'img';
          o.img = os.img ? { ...os.img } : { dataUrl: '', anchor: 0, wrap: false, width: 1 };
          o.el.dataset.type = 'img';
          o.el.className = 'ae-obj ae-img ae-placeholder' + (st.sel === o ? ' on' : '');
          renderPlaceholderView(o);
        } else if (os.type === 'img' && os.img) {
          o.type = 'img'; o.placeholder = false; o.img = { ...os.img }; o.el.dataset.type = 'img'; o.el.className = 'ae-obj ae-img' + (o.ocrPatch ? ' ae-ocr-patch' : '') + (st.sel === o ? ' on' : '');
          o.canvas = null; o.view.textContent = ''; o.view.append(h('img', { src: o.img.dataUrl, draggable: 'false' }));
        } else if (o.type !== os.type) {
          o.type = os.type; o.el.dataset.type = os.type; o.el.className = 'ae-obj ae-' + os.type + (o.ocr ? ' ae-ocr-text' : '') + (st.sel === o ? ' on' : '');
        }
        o._retouch = normalizeRetouch(os.retouch);
        attachImageActionPills(o, st);
        syncObjRetouchPreview(o);
        if (isUnit(o)) o._hasOcrEdit = !!(o.edit && (o.edit.deltaX || o.edit.delta || (o.edit.colCuts && o.edit.colCuts.length) || (o.edit.cuts && o.edit.cuts.length)));
        place(o);
        if (needRender && !o.deleted) render(o);
      }
      if (st.syncRetouchSelection) st.syncRetouchSelection(st.sel);
      const secRecs = sn.sections || [];
      sections.forEach((s, i) => {
        const match = secRecs.find((x) => x.oid === s.o.id && (!x.cid || x.cid === s.model.clusterKey)) || secRecs[i];
        const ps = match && match.paras ? match.paras : (Array.isArray(match) ? match : null);
        if (!ps || (match && match.cellDeleted)) {
          s.cellDeleted = !!(match && match.cellDeleted);
          s.ed.setParas([{ text: '', marker: false }]);
          s.ed.el.hidden = true;
          s.lastSyncedParas = [{ text: '', marker: false }];
          if (s.rowEl) {
            const anyVis = [...s.rowEl.children].some((ch) => !ch.hidden);
            s.rowEl.hidden = !anyVis;
          }
          return;
        }
        s.cellDeleted = false;
        s.ed.el.hidden = false;
        s.ed.setParas(ps);
        s.lastSyncedParas = cloneParas(ps);
        const restoredSub = s.o.edit
          ? (Array.isArray(s.o.edit.clusters)
            ? s.o.edit.clusters.find((c) => c.clusterKey === s.model.clusterKey)
            : (s.o.edit.clusterKey === s.model.clusterKey ? s.o.edit : null))
          : null;
        if (restoredSub && Array.isArray(restoredSub.lineEndAt) && s.ed.applyLiveLayout) {
          s.ed.applyLiveLayout({
            lineEndAt: restoredSub.lineEndAt,
            k: restoredSub.k || 1,
            deltaX: restoredSub.deltaX || 0,
            deltaLeft: restoredSub.deltaLeft || 0,
            paras: ps,
          });
        } else if (s.ed.resetLiveLayout) {
          s.ed.resetLiveLayout();
        }
        if (s.rowEl) s.rowEl.hidden = !!s.o.deleted;
        if (match && match.mg) restoreMergeState(s, match.mg);
      });
      Object.assign(boxCfg, emptyBox(), sn.boxCfg || {});
      st.insertSideMode = !!sn.insertSideMode;
      st.bx && st.bx.setBox(boxCfg);
      if (sn.table && st.restoreTableSnap) st.restoreTableSnap(sn.table);
      if (st.sel && st.sel.deleted) st.sel = null;
      objs.forEach((x) => x.el.classList.toggle('on', x === st.sel));
      st.syncLayout(); syncSlotBox(); st.drawHandles(); st.syncButtons();
    } finally {
      restoring = false;
    }
  }
  function undo() {
    commitSnap();
    if (histIdx <= 0) return;
    restoreSnap(history[--histIdx]);
  }
  function redo() {
    clearTimeout(T.typeTimer); T.typeTimer = 0;
    if (histIdx >= history.length - 1) return;
    restoreSnap(history[++histIdx]);
  }

  // ---------- sync text changes back to stage / template ----------
  let pendingText = Promise.resolve();
  const touchedTextObjs = new Set(); T.touchedTextObjs = touchedTextObjs;
  const parasEqual = (a, b) => JSON.stringify((a || []).map((p) => [p.text, !!p.marker, p.st || [], p.align || '', p.cb || null])) === JSON.stringify((b || []).map((p) => [p.text, !!p.marker, p.st || [], p.align || '', p.cb || null]));

  async function syncTextObj(o, { renderPreview = true } = {}) {
    if (!o || !o._base) return;
    const mySecs = sections.filter((s) => s.o === o);
    if (!mySecs.length) return;
    const prevY = o.y, prevH = o.deleted ? 0 : o.h, prevBot = prevY + prevH;
    const base = o._base;
    const origPart = o._origPart;
    const sc0 = o._tblBaseSc ?? (base.w / base.dw);
    if (o.addedText) {
      const emptyAdded = mySecs.every((s) => {
        const ps = s.ed.value();
        return !ps || ps.every((p) => !p.text.replace(/\u00a0/g, ' ').trim());
      });
      if (emptyAdded) {
        for (const s of mySecs) {
          s.lastSyncedParas = cloneParas(s.ed.value());
          if (s.ed && s.ed.resetLiveLayout) s.ed.resetLiveLayout();
        }
        o.deleted = mySecs.every((s) => !!s.cellDeleted);
        // Tablo hücresiyse boş olsa bile kaydedildiğinde kaybolmaması için boş edit objesi tut
        o.edit = (o.cell && o.cell.col != null)
          ? { clusters: [], removeGlyphs: [], runs: [], marks: [], dropGfx: [], dropBoxes: [], delta: 0, deltaX: 0, k: 1 }
          : null;
        o.dw = base.dw; o.dh = base.dh; o.w = o.dw * sc0; o.h = o.dh * sc0;
        o._inkW = 0;
        o.x = (o._colTargetX ?? base.x) + (o._ocrShiftX || 0);
        o.y = (o._rowTargetY ?? base.y) + (o._ocrShiftY || 0);
        if (o.ocr && o._encBox) await syncOcrEnclosures({ objs, isUnit, scaleOf, place, render, renderPreview });
        if (o.canvas && o.canvas.width) o.canvas.getContext('2d').clearRect(0, 0, o.canvas.width, o.canvas.height);
        place(o); st.drawHandles(); syncSlotBox();
        return;
      }
    }
    const subs = [];
    let anyChanged = false;
    let delta = 0, oldBottom = null, deltaX = 0, deltaLeft = 0, cutX = null, cutLeftX = null;
    for (const s of mySecs) {
      const paras = s.ed.value();
      s.lastSyncedParas = cloneParas(paras);
      const hasParaAlign = paras.some((p) => p.align);
      const widthMoved = (hasParaAlign || !!(o.addedText || s.model.prevEdit))
        && !(o.keep && o.keep.length)
        && s.model && s.model.area && s._lastLayoutRight != null
        && Math.abs(s._lastLayoutRight - s.model.area.right) > 1.0;
      const changed = !parasEqual(paras, s.model.paras) || widthMoved;
      if (!changed && !s.model.prevEdit && !o.addedText) {
        if (s.ed && s.ed.resetLiveLayout) s.ed.resetLiveLayout();
        continue;
      }
      anyChanged = true;
      if (!changed && s.model.prevEdit) {
        subs.push(s.model.prevEdit);
        if (s.ed && s.ed.applyLiveLayout) {
          s.ed.applyLiveLayout({
            lineEndAt: s.model.prevEdit.lineEndAt || [],
            k: s.model.prevEdit.k || 1,
            deltaX: s.model.prevEdit.deltaX || 0,
            deltaLeft: s.model.prevEdit.deltaLeft || 0,
            paras,
          });
        }
        if (s.model.prevEdit.delta && Math.abs(s.model.prevEdit.delta) > 0.01) { delta = s.model.prevEdit.delta; oldBottom = s.model.prevEdit.oldBottom; }
        if (s.model.prevEdit.deltaX && s.model.prevEdit.deltaX > deltaX) { deltaX = s.model.prevEdit.deltaX; cutX = s.model.prevEdit.cutX; }
        if (s.model.prevEdit.deltaLeft && s.model.prevEdit.deltaLeft > deltaLeft) { deltaLeft = s.model.prevEdit.deltaLeft; cutLeftX = s.model.prevEdit.cutLeftX; }
        continue;
      }
      const liveMaxX = computeMaxGrowX(o, s.model);
      const liveMaxLeft = computeMaxGrowLeft(o, s.model);
      const liveMaxY = computeMaxGrowY(o, s.model);
      const canGrowX = Number.isFinite(liveMaxX) ? (dx) => dx <= liveMaxX + 0.1 : () => true;
      const canGrowLeft = Number.isFinite(liveMaxLeft) ? (dl) => dl <= liveMaxLeft + 0.1 : () => false;
      const canGrow = Number.isFinite(liveMaxY) ? (dy) => dy <= liveMaxY + 0.1 : () => true;
      if (!o.cell && !o.badge && s.model && s.model.area) {
        const sc = scaleOf(o) || 1;
        const excl = [];
        for (const sib of objs) {
          if (!sib || sib === o || sib.deleted || sib.ocrPatch) continue;
          if (sib.type !== 'photo' && sib.type !== 'img') continue;
          // stage offset from the text object's current top-left, in page units
          const sx0 = o.src.x + ((sib.x - o.x) / sc);
          const sy0 = o.src.y + ((sib.y - o.y) / sc);
          const sw = (sib.w || 0) / sc, sh = (sib.h || 0) / sc;
          if (sw > 4 && sh > 4) excl.push({ x0: sx0, y0: sy0, x1: sx0 + sw, y1: sy0 + sh });
        }
        s.model.exclusions = excl.length ? excl : null;
      }
      const res = await applyTextEdit({ an, part: origPart, model: s.model, paras, avail: app.controller.s.avail, canGrow, canGrowX, canGrowLeft });
      if (s.model && s.model.area) s._lastLayoutRight = s.model.area.right;
      const e = res.edit;
      if (s.model && s.model._mergedArea) e.mergedArea = { ...s.model._mergedArea };
      if (s.ed && s.ed.applyLiveLayout) {
        s.ed.applyLiveLayout({
          lineEndAt: e.lineEndAt || [],
          k: e.k || 1,
          deltaX: e.deltaX || 0,
          deltaLeft: e.deltaLeft || 0,
          paras,
        });
      }
      subs.push(e);
      if (e.delta && Math.abs(e.delta) > 0.01) { delta = e.delta; oldBottom = e.oldBottom; }
      if (e.deltaX && e.deltaX > deltaX) { deltaX = e.deltaX; cutX = e.cutX; }
      if (e.deltaLeft && e.deltaLeft > deltaLeft) { deltaLeft = e.deltaLeft; cutLeftX = e.cutLeftX; }
    }
    if (!anyChanged && !base.edit) {
      o.deleted = false; o.edit = null;
      o.x = (o._colTargetX ?? base.x) + (o._ocrShiftX || 0);
      if (base.src) o.src = { ...base.src };
      o.dw = base.dw; o.dh = base.dh; o.w = o.dw * sc0; o.h = o.dh * sc0;
      place(o);
    } else {
      const allEmpty = subs.length >= mySecs.length && mySecs.every((s) => {
        const ps = s.ed.value();
        return !ps || ps.every((p) => !p.text.replace(/\u00a0/g, ' ').trim());
      });
      if (allEmpty && (!o.cell || mySecs.every((s) => s.cellDeleted))) {
        o.deleted = true; o.h = 0; place(o);
      } else {
        const runs = subs.flatMap((c) => c.runs || []);
        o.deleted = false;
        o.edit = {
          clusters: subs, removeGlyphs: subs.flatMap((c) => c.removeGlyphs || []), runs,
          marks: subs.flatMap((c) => c.marks || []), dropGfx: subs.flatMap((c) => c.dropGfx || []), dropBoxes: subs.flatMap((c) => c.dropBoxes || []),
          delta, oldBottom, deltaX, deltaLeft, cutX, cutLeftX, k: 1,
        };
        const hasTrailEmpty = o.addedText && mySecs.some((s) => {
          const ps = s.ed.value();
          return ps && ps.length > 1 && !(ps[ps.length - 1].text || '').trim();
        });
        const boxDims = computeEditedTextBox({
          origPart, runs, marks: o.edit.marks, delta, deltaX, deltaLeft,
          addedText: !!o.addedText, badge: !!o.badge, cell: !!o.cell,
          baseW: o.baseW || 0, fontSize: o.fontSize || 10, hasTrailEmpty,
        });
        o.src.x = origPart.src.x - deltaLeft;
        o.src.w = origPart.src.w + deltaLeft;
        o.x = (o._colTargetX ?? base.x) - deltaLeft * sc0 + (o._ocrShiftX || 0);
        if (o.ocr) o.y = (o._rowTargetY ?? base.y) + (o._ocrShiftY || 0);
        const { dw, dh } = boxDims;
        o.dw = dw; o.dh = dh; o.w = o.dw * sc0; o.h = o.dh * sc0;
        applyRotatedBoxGrowth(o, boxDims, sc0); // fix203
        // ink width (what the text really occupies), used by table columns: the
        // box width follows the wrap area and would otherwise widen the column
        const hasHAlign = mySecs.some((s) => s.ed.value().some((p) => p.align));
        let inkSpanSrc = origPart.src.w + deltaLeft;
        if (runs.length) {
          if (hasHAlign) {
            const lineExt = new Map();
            for (const r of runs) {
              const ky = Math.round((r.y || 0) * 2);
              const cur = lineExt.get(ky) || [Infinity, -Infinity];
              lineExt.set(ky, [Math.min(cur[0], r.x), Math.max(cur[1], r.x + (r.w || 0))]);
            }
            inkSpanSrc = Math.max(1, ...[...lineExt.values()].map(([l, r]) => r - l));
          } else {
            inkSpanSrc = Math.max(...runs.map((r) => r.x + (r.w || 0) - (origPart.src.x - deltaLeft)));
          }
        }
        o._inkW = Math.min(o.w, inkSpanSrc * sc0);
        if (o.addedText) { o.src.w = o.dw; o.full.w = o.dw; o.src.h = origPart.src.h; o.full.h = origPart.src.h; }
        place(o);
      }
    }
    if (o.badge && o._badgeBgObj && !o._badgeBgObj.deleted) {
      const bg = o._badgeBgObj, bgBase = bg._base || bg, scBg = scaleOf(bg);
      const origBgSrc = bgBase.src || bg.src;
      let bgChanged = false;
      if (deltaLeft > 0.05) {
        bg.edit = { removeGlyphs: [], runs: [], deltaLeft, cutLeftX };
        bg.src = { ...origBgSrc, x: origBgSrc.x - deltaLeft, w: origBgSrc.w + deltaLeft };
        bg.dw = origBgSrc.w + deltaLeft;
        bg.w = bg.dw * scBg;
        bg.x = bgBase.x - deltaLeft * scBg;
        bgChanged = true;
      } else if (bg.edit && bg.edit.deltaLeft) {
        bg.edit = null;
        bg.src = { ...origBgSrc };
        bg.dw = bgBase.dw;
        bg.w = bg.dw * scBg;
        bg.x = bgBase.x;
        bgChanged = true;
      }
      if (bgChanged) {
        place(bg);
        if (renderPreview) await render(bg);
      }
    }
    if (o.ocr) {
      if (o.deleted) for (const p of ocrPatchesOf(o)) { p.deleted = true; place(p); }
      await syncOcrEnclosures({ objs, isUnit, scaleOf, place, render, renderPreview });
    } else if (o._rowCard) {
      await syncRowCard(o._rowCard, { renderPreview });
    } else {
      // a line of an evenly spaced stack that only got smaller keeps the stack's rhythm
      if (!T.lineStacks) T.lineStacks = detectLineStacks(objs, sections);
      const stack = T.lineStacks.find((k) => k.includes(o));
      if (!(stack && o.h < prevH && keepsPitch(o, sections))) adjustEnclosureAndSibs(o, prevY, prevH, prevBot);
      if (stack) { unfitLines(stack, stack); relayoutLineStack(stack, sections, scaleOf, place); fitLinesToRoom(T, stack, place, stack); await growEnclosingBg(stack, objs, place, { pushBelow: true }); }
    }
    if (!o.ocr && !o._rowCard && o._encBox && !o._encBox.deleted && !(o.cell && o.cell.col != null)) {
      const u = o._encBox, ub = u._base || u, scU = scaleOf(u);
      const prevPull = u._pulledL || 0;
      const enclosed = objs.filter((t) => t === o || (t !== u && !t.deleted && !isUnit(t) && t.x >= u.x - 4 && t.x < u.x + u.w + 4 && t.y >= u.y - 4 && t.y + t.h <= u.y + u.h + 4));
      const maxTextR = enclosed.length ? Math.max(...enclosed.map((t) => t.x + t.w + prevPull)) : (o.x + o.w + prevPull);
      const needExpand = Math.max(0, maxTextR + 4 - (ub.x + ub.w));
      const growR = Math.min(needExpand, (o._encGrowR || 0) * sc0);
      const pullL = Math.max(0, Math.min(needExpand - growR, (o._encPullL || 0) * sc0));
      const dPull = pullL - prevPull;
      if (Math.abs(dPull) > 0.3) {
        u._pulledL = pullL;
        u.x = ub.x - pullL;
        for (const t of enclosed) { t.x -= dPull; place(t); }
      }
      if (growR > 0.3 || (u.edit && u.edit.deltaX)) {
        const dxU = growR / scU;
        if (dxU > 0.05) {
          u.edit = { ...(u.edit || {}), removeGlyphs: [], runs: [], deltaX: dxU, cutX: u.src.x + u.src.w * 0.5 };
          u.dw = u.src.w + dxU; u.w = u.dw * scU;
        } else if (u.edit) {
          delete u.edit.deltaX;
          u.dw = u.src.w; u.w = u.dw * scU;
          if (!u.edit.delta) u.edit = null;
        }
        place(u); render(u);
        for (const x of objs) {
          if (x === u || x.deleted || !x._base || isUnit(x)) continue;
          const xb = x._base;
          if (xb.x >= ub.x + ub.w - 16 && xb.x <= ub.x + ub.w + 24 && Math.min(xb.y + xb.h, ub.y + ub.h) - Math.max(xb.y, ub.y) > 2 && (x.type === 'img' || x.type === 'photo' || (xb.w < 40 && xb.h < 40))) {
            x.x = xb.x + growR;
            place(x);
          }
        }
      } else if (Math.abs(dPull) > 0.3) {
        place(u);
      }
    }
    // Sync dropped inline mark gfx out of sibling deco/bg objects so old highlights don't remain behind
    const droppedG = new Set(), droppedB = [];
    for (const t of objs) {
      if (t.deleted || t.type !== 'text' || !t.edit) continue;
      for (const gi of t.edit.dropGfx || []) droppedG.add(gi);
      for (const db of t.edit.dropBoxes || []) droppedB.push(db);
    }
    for (const d of objs) {
      if (d.type !== 'deco' && d.type !== 'bg' && d.type !== 'box') continue;
      if (!d._baseKeep) d._baseKeep = (d.keep || []).slice();
      if (!d._baseKeep.length) continue;
      const nextKeep = d._baseKeep.filter((gi) => {
        if (droppedG.has(gi)) return false;
        const gb = an && an.atoms && an.atoms.gfx && an.atoms.gfx[gi] && an.atoms.gfx[gi].b;
        if (gb && droppedB.some((db) => db.x0 - 1.5 <= gb.x0 && gb.x1 <= db.x1 + 1.5 && db.y0 - 1.5 <= gb.y0 && gb.y1 <= db.y1 + 1.5)) return false;
        return true;
      });
      if (nextKeep.length !== (d.keep || []).length) {
        d.keep = nextKeep;
        d.deleted = nextKeep.length === 0;
        place(d);
        if (renderPreview && !d.deleted) await render(d);
      }
    }
    st.drawHandles(); syncSlotBox();
    if (renderPreview && !o.deleted) await render(o);
  }

  function flushTextSync({ renderPreview = true } = {}) {
    const list = [...touchedTextObjs];
    if (list.length > 0 && !restoring && history.length >= 1) userMutated = true;
    touchedTextObjs.clear();
    for (const s of sections) {
      const widthMoved = s.model && s.model.area && s._lastLayoutRight != null
        && Math.abs(s._lastLayoutRight - s.model.area.right) > 1.0
        && !(s.o.keep && s.o.keep.length)
        && (s.o.addedText || s.model.prevEdit || (s.ed.hasAlign && s.ed.hasAlign()));
      if (!s.lastSyncedParas || !parasEqual(s.ed.value(), s.lastSyncedParas) || widthMoved) list.push(s.o);
    }
    const uniq = [...new Set(list)];
    if (uniq.length > 1 && uniq.every((o) => o.badge)) {
      pendingText = pendingText.then(() => Promise.all(uniq.map((o) => syncTextObj(o, { renderPreview })))).catch((e) => console.error(e));
    } else {
      for (const o of uniq) pendingText = pendingText.then(() => syncTextObj(o, { renderPreview })).catch((e) => console.error(e));
    }
    pendingText = pendingText.then(() => { st.syncColTable(); }).catch((e) => console.error(e));
    return pendingText;
  }
}

// Combined "Düzenle" editor: whole-block collective text editing at the bottom
// (using all formatting & word-background tools directly under the top bar),
// plus the visual object stage above whenever the block contains real photos/images.
// Supports unified Ctrl+Z / Ctrl+Y undo & redo across both text and objects.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { SectionEditor } from './sectionEditor.js';
import { emptyBox, boxActive } from './boxControl.js';
import { boxGeom } from '../../model/textBox.js';
import { boxCss } from '../workspace/boxCss.js';
import { setupAeTable } from './ae/aeTable.js';
import { setupAePhotoGrid, isGenuinePhotoGrid } from './ae/aePhotoGrid.js';
import { setupAeTextNav } from './ae/aeTextNav.js';
import { setupAeStage } from './ae/aeStage.js';
import { setupAeToolbar } from './ae/aeToolbar.js';
import { setupAeVerify } from './ae/aeVerify.js';
import { restoreSuppressedOcrText, applySectionBoxStyle } from './ae/aeOcr.js';
import { isChoiceOptionToken } from '../../engines/text/checkBoxOps.js';
import { registerLibraryFaces } from './richToolbar.js';
import { setFontCss } from './richText.js';
import { setupAreaObjects } from './areaEditorObjects.js';
import { setupAreaSync } from './areaEditorSync.js';
import { cloneParas } from './areaEditorShared.js';

export function openAreaEditor({ app, ctx, fonts, man, onApply, lettering = false, point = null, box = null, colOffsets: savedColOffsets = null, cropOnOpen = false }) {
  const T = {}; // shared editor state (see areaEditorObjects.js, areaEditorSync.js)
  Object.assign(T, {
    app, ctx, syncSlotBox,
  });
  const { R, an, page } = ctx;
  Object.assign(T, { R, an, page });
  const objs = ctx.objects; T.objs = objs;
  const session = app.session; T.session = session;
  const pad = 12;
  const extra = Math.max(12, Math.min(24, R.h * 0.08));
  const textObjs = objs.filter((o) => o.type === 'text' && !o.deleted);
  const hasBottomText = textObjs.length > 0;
  const hasSmallTemplateBoxes = objs.some((o) => !o.deleted && (o.type === 'deco' || o.type === 'box') && o.w <= 85 && o.h <= 46);
  const badgeOnlyText = textObjs.every((o) => o.badge) && (hasBottomText || hasSmallTemplateBoxes);
  const isPhotoGridLikely = isGenuinePhotoGrid(objs, null, badgeOnlyText);
  const side = false; T.side = side;
  const wideW = Math.min(window.innerWidth * 0.96, 1340);
  const sideTextW = 0; T.sideTextW = sideTextW;
  const availW = isPhotoGridLikely
    ? Math.max(300, Math.min(wideW - 390, 920))
    : Math.min(window.innerWidth * 0.94 - 64, 1080);
  const availH = isPhotoGridLikely
    ? Math.max(240, Math.floor(Math.min(window.innerHeight * 0.92, 880) * 0.74))
    : Math.max(180, Math.min(Math.floor(window.innerHeight * 0.90) - (hasBottomText ? 400 : 210), hasBottomText ? 390 : 460));
  const k = Math.min(availW / (R.w + 2 * pad), availH / (R.h + pad + extra), 3); T.k = k;
  const O = { x: R.x - pad, y: R.y - pad };
  const X = (x) => (x - O.x) * T.k, Y = (y) => (y - O.y) * T.k;
  Object.assign(T, { X, Y });
  const dpr = window.devicePixelRatio || 1; T.dpr = dpr;
  const stage = h('div', { class: 'ae-stage', 'data-testid': 'ae-stage', tabindex: '0' }); T.stage = stage;
  Object.assign(stage.style, { width: (R.w + 2 * pad) * T.k + 'px', height: (R.h + pad + extra) * T.k + 'px' });
  const slotBoxWrap = h('div', { class: 'ae-slot-box' });
  const slot = h('div', { class: 'ae-slot' });
  Object.assign(slot.style, { left: X(R.x) + 'px', top: Y(R.y) + 'px', width: R.w * T.k + 'px', height: R.h * T.k + 'px' });
  stage.append(slotBoxWrap, slot);
  const boxCfg = Object.assign(emptyBox(), box || {}); T.boxCfg = boxCfg;
  const isUnit = (o) => o.type === 'deco' || o.type === 'bg'; T.isUnit = isUnit;

  function contentBox() {
    const act = objs.filter((o) => !o.deleted);
    if (!act.length) return R;
    const x0 = Math.min(...act.map((o) => o.x)), y0 = Math.min(...act.map((o) => o.y));
    const x1 = Math.max(...act.map((o) => o.x + o.w)), y1 = Math.max(...act.map((o) => o.y + o.h));
    return { x: x0, y: y0, w: Math.max(12, x1 - x0), h: Math.max(12, y1 - y0) };
  }
  function syncSlotBox() {
    slotBoxWrap.textContent = '';
    if (!boxActive(boxCfg)) return;
    if (ctx.exactSlotBox) {
      const act = objs.filter((o) => !o.deleted && o.type === 'text');
      const o0 = act[0];
      const base = o0 && o0._base ? o0._base : o0;
      const dxGrow = o0 && base ? Math.max(0, o0.w - base.w) : 0;
      const dyGrow = o0 && base ? Math.max(0, o0.h - base.h) : 0;
      const gw = R.w + dxGrow, gh = R.h + dyGrow;
      const gx = R.x - dxGrow * 0.5, gy = R.y - dyGrow * 0.5;
      const g = { x: gx - O.x, y: gy - O.y, w: gw, h: gh, r: Math.min(gw, gh) * 0.14, oval: boxCfg.shape === 'oval', shape: boxCfg.shape || 'round' };
      slotBoxWrap.append(boxCss(g, boxCfg, T.k, 1));
      return;
    }
    const g = boxGeom(contentBox(), boxCfg, 10);
    slotBoxWrap.append(boxCss({ ...g, x: g.x - O.x, y: g.y - O.y }, boxCfg, T.k, 1));
  }
  function rescaleStage(wPx, hPx) {
    if (!(wPx > 0 && hPx > 0)) return;
    const newK = Math.max(0.25, Math.min(wPx / (R.w + 2 * pad), hPx / (R.h + pad + extra), 3));
    if (Math.abs(newK - T.k) < 0.015) return;
    T.k = newK;
    st.k = newK;
    Object.assign(stage.style, { width: (R.w + 2 * pad) * newK + 'px', height: (R.h + pad + extra) * newK + 'px' });
    Object.assign(slot.style, { left: X(R.x) + 'px', top: Y(R.y) + 'px', width: R.w * newK + 'px', height: R.h * newK + 'px' });
    stage.dataset.map = JSON.stringify({ x: O.x, y: O.y, k: newK });
    for (const o of objs) {
      T.place(o);
      if (o.deleted || o.type === 'img') continue;
      const wantS = Math.min(T.scaleOf(o) * newK * Math.min(dpr, 1.5), 2.0);
      if (!o.rendered || !(o._renderScale > 0) || wantS > o._renderScale * 1.35) T.render(o);
    }
    syncSlotBox();
    st.drawHandles();
    if (st.rebuildPhotoGridStrips) st.rebuildPhotoGridStrips();
  }
  const guides = h('div', { class: 'ae-guides' }); T.guides = guides;
  const st = {
    sel: null, mode: null, multiSel: new Set(), panMode: null,
    focusedEd: null, lastEditTarget: null, wideModal: false, insertSideMode: false,
    colOffsets: [], syncColTable: () => {}, syncColUi: () => {},
    syncLayout: () => {}, syncButtons: () => {}, drawHandles: () => {}, rescaleStage,
  }; T.st = st;

  setupAreaObjects(T);
  setupAreaSync(T);
  // Register library font faces and CSS family mapping BEFORE creating SectionEditors
  // so Frame 0 renders with the real font stack instead of flashing from fallback.
  if (man) registerLibraryFaces(man);
  if (fonts) {
    const famMap = new Map();
    for (const f of fonts.orig || []) famMap.set(f.id, f.family);
    for (const f of fonts.lib || []) famMap.set(f.id, f.family);
    setFontCss((id) => (famMap.has(id) ? `"PFL ${famMap.get(id)}", sans-serif` : null));
  }
  // ---------- create SectionEditors & lay out .te-doc ----------
  const doc = h('div', { class: 'te-doc' });
  const textArea = h('div', { class: 'te-area ae-text-area', 'data-testid': 'ae-textbox' }, doc); T.textArea = textArea;
  textArea.addEventListener('pointerdown', (e) => e.stopPropagation());
  textArea.addEventListener('dblclick', (e) => e.stopPropagation());

  function deleteSectionCell(s) {
    T.commitSnap();
    s.cellDeleted = true;
    s.ed.setParas([{ text: '', marker: false }]);
    if (!(s.model && s.model.cell)) {
      s.ed.el.hidden = true;
      if (s.o && Array.isArray(s.o._pairedChoices)) {
        for (const chObj of s.o._pairedChoices) {
          chObj.deleted = true;
          T.place(chObj);
          const chSec = T.sections.find((x) => x.o === chObj);
          if (chSec) { chSec.cellDeleted = true; chSec.ed.setParas([{ text: '', marker: false }]); chSec.ed.el.hidden = true; }
        }
      }
      if (s.rowEl) {
        const anyVis = [...s.rowEl.children].some((ch) => !ch.hidden);
        s.rowEl.hidden = !anyVis;
      }
    }
    const patches = (s.o.ocrPatchObjs && s.o.ocrPatchObjs.length) ? s.o.ocrPatchObjs : (s.o.ocrPatchObj ? [s.o.ocrPatchObj] : []);
    for (const p of patches) { p.deleted = true; T.place(p); }
    restoreSuppressedOcrText(s.o, objs, { place: T.place, render: T.render });
    T.syncTextObj(s.o, { renderPreview: true }).then(() => T.commitSnap());
  }

  const hasVisualStageInit = objs.some((o) => !o.deleted && (o.type === 'photo' || o.type === 'img')) || lettering;
  const isSpeechBubbleSec = (s) => {
    if (!s || s.badge || (s.model && (s.model.cell || s.model.sharedPanel)) || (s.o && s.o._rowCard)) return false;
    const c = s.model && s.model.container;
    if (!c) return false;
    const ownBubbleGfx = !!(s.o && s.o.keep && s.o.keep.length > 0);
    const compactBubble = (c.y1 - c.y0) <= 150 && ((s.model.paras && s.model.paras.length) || 0) <= 2;
    return hasVisualStageInit && (ownBubbleGfx || compactBubble);
  };

  const singleLineMaxGrowW = (s) => {
    if (!s || s.badge || (s.model && s.model.cell)) return 0;
    if (s.o && s.o._freeInsText) return Math.max(0, s.maxGrowX || 0) + Math.max(0, s.maxGrowLeft || 0) || Infinity;
    if (s.model && s.model.lineEndAt && s.model.lineEndAt.length) return 0;
    if (((s.model && s.model.lines && s.model.lines.length) || 0) > 1 || ((s.model && s.model.paras && s.model.paras.length) || 0) > 1) return 0;
    return Math.max(0, s.maxGrowX || 0) + Math.max(0, s.maxGrowLeft || 0);
  };

  function makeSectionEditor(s) {
    const ed = new SectionEditor(s.model, {
      badge: s.badge,
      noLiveBreaks: isSpeechBubbleSec(s) || !!(s.o && s.o._freeInsText),
      maxGrowW: singleLineMaxGrowW(s),
      onFocus: (e) => {
        st.focusedEd = e;
        if (!e.badge) st.lastEditTarget = e;
        objs.forEach((x) => x.el.classList.toggle('editing', x === s.o));
        if (st.onTableFocusChange) st.onTableFocusChange();
        if (st.syncJoinParaBtn) st.syncJoinParaBtn();
      },
      onChange: (e, reason) => {
        st.focusedEd = e; if (!e.badge) st.lastEditTarget = e;
        if (st.syncJoinParaBtn) st.syncJoinParaBtn();
        T.touchedTextObjs.add(s.o);
        if (reason === 'style' || reason === 'para') T.commitSnap();
        else if (reason !== 'style-batch') T.scheduleTypeSnap();
        const showStage = !!(st.shouldShowStage && st.shouldShowStage());
        clearTimeout(T.syncTimer);
        T.syncTimer = setTimeout(() => T.flushTextSync({ renderPreview: showStage }), 180);
      },
    });
    if (!s.badge) {
      const delBtn = h('button', {
        class: 'te-cell-del', 'data-testid': 'te-cell-del', type: 'button', title: t('del'),
        onpointerdown: (ev) => ev.preventDefault(),
        onclick: (ev) => { ev.stopPropagation(); deleteSectionCell(s); },
      }, '×');
      ed.el.prepend(delBtn);
    }
    return ed;
  }

  for (const s of T.sections) {
    s.ed = makeSectionEditor(s);
    s.lastSyncedParas = cloneParas(s.model.paras);
  }
  const singleLineNonBadge = (s) => !s.badge && s.model.lines.length <= 1 && s.model.paras.length <= 1;
  const groupSecCount = new Map();
  for (const s of T.sections) {
    if (s && !s.badge && s.groupId) groupSecCount.set(s.groupId, (groupSecCount.get(s.groupId) || 0) + 1);
  }
  const isCompactPeerSec = (s) => {
    if (!s || s.badge || (s.model && s.model.cell)) return false;
    const txt = (s.model && s.model.text ? s.model.text : '').trim();
    const lCnt = Math.max((s.model?.lines?.length) || 0, (s.model?.paras?.length) || 1, txt ? txt.split('\n').length : 1);
    return lCnt <= 4 && txt.length <= 160;
  };
  const canPairGroups = (a, b) => {
    if (!a || !b) return false;
    if (!a.groupId || !b.groupId || a.groupId === b.groupId) return true;
    return groupSecCount.get(a.groupId) === 1 && groupSecCount.get(b.groupId) === 1
      && isCompactPeerSec(a) && isCompactPeerSec(b);
  };
  const rowSpan = (s) => {
    const ls = (s.model && s.model.lines) || [];
    if (!ls.length) {
      const o = s.o;
      if (o && Number.isFinite(o.x) && Number.isFinite(o.y) && o.w > 0 && o.h > 0) {
        return { top: o.y, bot: o.y + o.h, left: o.x, right: o.x + o.w };
      }
      const ar = s.model && s.model.area;
      if (ar && Number.isFinite(ar.left) && Number.isFinite(ar.right)) {
        return { top: ar.top ?? s.y, bot: ar.bottom ?? (s.y + 14), left: ar.left, right: ar.right };
      }
      return { top: s.y, bot: s.y + 12, left: s.x, right: s.x + 20 };
    }
    const rawTop = Math.min(...ls.map((l) => (l.b ? l.b.y0 : s.y)));
    const rawBot = Math.max(...ls.map((l) => (l.b ? l.b.y1 : s.y + (l.size || 10))));
    const rawLeft = Math.min(...ls.map((l) => l.left ?? s.x));
    const rawRight = Math.max(...ls.map((l) => l.right ?? s.x + 20));
    const o = s.o;
    if (o && o.src && T.scaleOf) {
      const sc0 = T.scaleOf(o);
      return {
        top: o.y + (rawTop - o.src.y) * sc0,
        bot: o.y + (rawBot - o.src.y) * sc0,
        left: o.x + (rawLeft - o.src.x) * sc0,
        right: o.x + (rawRight - o.src.x) * sc0,
      };
    }
    return { top: rawTop, bot: rawBot, left: rawLeft, right: rawRight };
  };
  const geomLabRe = /^(?:[A-Z]{1,3}|\d{1,3}\s*°|\d+\s*(?:br|cm|mm|m))$/;
  const sideBySideRow = (a, b, anchor = a) => {
    if (!a || !b || a.badge || b.badge) return false;
    if (!!(a.model && a.model.cell) !== !!(b.model && b.model.cell)) return false;
    const crossGroup = !!(a.groupId && b.groupId && a.groupId !== b.groupId);
    if (crossGroup && !canPairGroups(a, b)) return false;
    const ta = (a.model && a.model.text ? a.model.text : '').trim();
    const tb = (b.model && b.model.text ? b.model.text : '').trim();
    if (geomLabRe.test(ta) || geomLabRe.test(tb)) return false;
    const ra = rowSpan(a), rb = rowSpan(b), r0 = anchor === a ? ra : rowSpan(anchor);
    const minGap = crossGroup ? 10 : 8;
    if (rb.left < ra.right + minGap) return false;
    const ha = Math.max(8, ra.bot - ra.top), hb = Math.max(8, rb.bot - rb.top), h0 = Math.max(8, r0.bot - r0.top);
    const vOv = Math.min(r0.bot, rb.bot) - Math.max(r0.top, rb.top);
    const cy0 = (r0.top + r0.bot) * 0.5, cyB = (rb.top + rb.bot) * 0.5;
    if (crossGroup) return vOv >= Math.min(h0, hb) * 0.25 && Math.abs(cyB - cy0) <= Math.max(h0, hb) * 0.55;
    return (cyB >= r0.top - 6 && cyB <= r0.bot + 6) || (vOv >= Math.min(ha, hb) * 0.35 && Math.abs(cyB - cy0) <= Math.max(h0, hb) * 0.55);
  };
  // Group TRUE/FALSE / YES/NO choice tokens 1-to-1 onto the same row right beside their statement
  {
    const isTableCellSec = (s) => !!(s && s.model && s.model.cell);
    const secSz = (s) => (s && s.model && s.model.lines && s.model.lines[0] && s.model.lines[0].size) || (s && s.o && s.o.fontSize) || 11;
    const rawStmts = T.sections.filter((s) => !s.badge && !isTableCellSec(s) && !isChoiceOptionToken(s.model?.text));
    const rawChoices = T.sections.filter((s) => !s.badge && !isTableCellSec(s) && isChoiceOptionToken(s.model?.text));
    const stmtSzs = rawStmts.map(secSz).sort((a, b) => a - b);
    const stmtMedSz = stmtSzs.length ? stmtSzs[stmtSzs.length >> 1] : 11;
    // fix157 (14.jpg): single-letter drop-caps (e.g. 54pt "Y" on the left) must never be
    // hijacked as True/False choice columns; single-char choice tokens require body scale & >=2 choices.
    const validChoices = rawChoices.filter((c) => {
      const txt = (c.model?.text || '').trim();
      if (txt.length === 1 && secSz(c) > stmtMedSz * 1.65) return false;
      return true;
    });
    const allSingleChar = validChoices.length > 0 && validChoices.every((c) => (c.model?.text || '').trim().length === 1);
    const choices = allSingleChar && validChoices.length < 2 ? [] : validChoices;
    const choiceSet = new Set(choices);
    const stmts = T.sections.filter((s) => !s.badge && !isTableCellSec(s) && !choiceSet.has(s));
    if (stmts.length > 0 && choices.length > 0) {
      const cyOfSec = (sec) => {
        const rs = rowSpan(sec);
        return (rs.top + rs.bot) * 0.5;
      };
      // Cluster choice tokens into horizontal rows first (e.g. [TRUE, FALSE])
      const choiceRows = [];
      for (const c of [...choices].sort((a, b) => cyOfSec(a) - cyOfSec(b) || a.x - b.x)) {
        const cy = cyOfSec(c);
        const tok = (c.model?.text || '').trim().toLowerCase();
        const last = choiceRows[choiceRows.length - 1];
        const sameTokInRow = last && last.items.some((x) => (x.model?.text || '').trim().toLowerCase() === tok);
        if (last && Math.abs(cy - last.cy) <= 6 && !sameTokInRow) {
          last.items.push(c);
          last.cy = last.items.reduce((sum, x) => sum + cyOfSec(x), 0) / last.items.length;
        } else {
          choiceRows.push({ cy, items: [c] });
        }
      }
      for (const cr of choiceRows) cr.items.sort((a, b) => a.x - b.x);
      const byY = [...stmts].sort((a, b) => cyOfSec(a) - cyOfSec(b));
      const firstRowCy = choiceRows[0].cy;
      const topHeading = stmts.length > choiceRows.length && byY.length >= 2
        && rowSpan(byY[0]).bot < firstRowCy - 8
        && Math.abs(cyOfSec(byY[0]) - firstRowCy) > Math.abs(cyOfSec(byY[1]) - firstRowCy) + 6
        ? byY[0] : null;
      const candStmts = topHeading ? stmts.filter((s) => s !== topHeading) : stmts;
      const usedStmts = new Set();
      const attached = new Set();
      const sortedStmts = [...candStmts].sort((a, b) => cyOfSec(a) - cyOfSec(b));
      const rowCanPair = (cr, s) => !cr.items.every((c) => (c.model?.text || '').trim().length === 1 && c.x < s.x);
      const canPairByIndex = sortedStmts.length === choiceRows.length
        && choiceRows.every((cr, idx) => Math.abs(cyOfSec(sortedStmts[idx]) - cr.cy) <= 28 && rowCanPair(cr, sortedStmts[idx]));
      for (let ci = 0; ci < choiceRows.length; ci++) {
        const cr = choiceRows[ci];
        let bestS = canPairByIndex ? sortedStmts[ci] : null;
        if (!bestS) {
          let bestD = 26;
          for (const s of sortedStmts) {
            if (usedStmts.has(s) || !rowCanPair(cr, s)) continue;
            const d = Math.abs(cyOfSec(s) - cr.cy);
            if (d < bestD) { bestD = d; bestS = s; }
          }
        }
        if (bestS) {
          usedStmts.add(bestS);
          bestS.o._pairedChoices = bestS.o._pairedChoices || [];
          for (const c of cr.items) {
            attached.add(c);
            c._choiceForRow = bestS;
            if (!bestS.o._pairedChoices.includes(c.o)) bestS.o._pairedChoices.push(c.o);
            c.o._isChoiceFor = bestS.o;
          }
        }
      }
      const reordered = [];
      for (const s of T.sections) {
        if (choiceSet.has(s)) continue;
        reordered.push(s);
        if (!s.badge && usedStmts.has(s)) {
          for (const c of choices) if (c._choiceForRow === s) reordered.push(c);
        }
      }
      for (const c of choices) if (!attached.has(c)) reordered.push(c);
      T.sections.length = 0;
      T.sections.push(...reordered);
      if (T.buildRowCards) {
        T.buildRowCards();
        for (const s of T.sections) {
          if (!s.o || !s.o._rowCard) continue;
          s.model.sharedPanel = true;
          const sc0 = T.scaleOf(s.o);
          if (s.o._rowCard.innerRightUi != null && s.o._base) {
            const origInnerRightUi = s.o._rowCard.innerRightUi - s.o._rowCard.baseCardDxUi;
            const innerRightSrc = s.o._base.src.x + (origInnerRightUi - s.o._base.x) / sc0;
            const origMaxRight = s.model.lines.length ? Math.max(...s.model.lines.map((l) => l.right)) : s.model.area.right;
            s.model.area.right = Math.max(s.model.area.left + 20, origMaxRight, innerRightSrc);
          }
          s.maxGrowX = T.computeMaxGrowX(s.o, s.model);
          if (s.ed) s.ed._maxGrowW = singleLineMaxGrowW(s);
          if (s.ed && s.ed.applyWall) s.ed.applyWall();
        }
      }
    }
  }
  st.wideModal = false;
  const cellColW = new Map();
  let tableMaxColsAll = 0;
  const rowColCounts = new Map();
  for (const x of T.sections) {
    const mc = !x.badge && x.model && x.model.cell;
    if (!mc || mc.col == null) continue;
    const n = mc.n || (mc.col + (mc.colSpan || 1));
    if (n > tableMaxColsAll) tableMaxColsAll = n;
    if ((mc.colSpan || 1) === 1 && mc.colW > 0) cellColW.set(mc.col, Math.max(cellColW.get(mc.col) || 0, Math.round(mc.colW)));
    const rk = mc.gridRow ?? mc.row ?? Math.round(x.y / 12);
    rowColCounts.set(rk, (rowColCounts.get(rk) || 0) + (mc.colSpan || 1));
  }
  const hasSparseTableRow = tableMaxColsAll >= 2 && [...rowColCounts.values()].some((cnt) => cnt < tableMaxColsAll);
  const gridTemplateForCols = (nCols) => (cellColW.size
    ? Array.from({ length: nCols }, (_, c) => `minmax(68px, ${Math.max(28, cellColW.get(c) || 40)}fr)`).join(' ')
    : `repeat(${nCols}, minmax(68px, 1fr))`);
  let prevGroupId = null, prevWasCell = null, prevWasChoiceRow = false, hasAppendedRow = false;
  const appendDocRow = (rowEl, groupId, isCellRow, isChoiceRow = false) => {
    const skipSep = isChoiceRow && prevWasChoiceRow;
    if (hasAppendedRow && !skipSep && ((groupId && prevGroupId && groupId !== prevGroupId) || isCellRow !== prevWasCell)) {
      doc.append(h('div', { class: 'te-group-sep', 'data-testid': 'te-group-sep' }));
    }
    doc.append(rowEl);
    hasAppendedRow = true;
    prevGroupId = groupId || prevGroupId;
    prevWasCell = isCellRow;
    prevWasChoiceRow = !!isChoiceRow;
  };
  for (let i = 0; i < T.sections.length; i++) {
    const s = T.sections[i];
    const sameGroup = (a, b) => !(a && b && a.groupId && b.groupId && a.groupId !== b.groupId);
    if (s.badge && T.sections[i + 1] && !T.sections[i + 1].badge && sameGroup(s, T.sections[i + 1]) && Math.abs(T.sections[i + 1].y - s.y) < 14) {
      const row = h('div', { class: 'te-row' }, T.sections[i].ed.el, T.sections[i + 1].ed.el);
      T.sections[i].rowEl = row; T.sections[i + 1].rowEl = row;
      appendDocRow(row, s.groupId, false);
      i++;
    } else if (s.badge && T.sections[i + 1] && T.sections[i + 1].badge && Math.abs(T.sections[i + 1].y - s.y) < 14) {
      const row = h('div', { class: 'te-row te-row-badges' });
      let j = i;
      while (j < T.sections.length && T.sections[j].badge && Math.abs(T.sections[j].y - s.y) < 14) {
        if (T.sections[j + 1] && !T.sections[j + 1].badge && Math.abs(T.sections[j + 1].y - T.sections[j].y) < 14) break;
        row.append(T.sections[j].ed.el);
        T.sections[j].rowEl = row;
        j++;
      }
      appendDocRow(row, s.groupId, false); i = j - 1;
    } else if (!s.badge && ((s.model && s.model.cell) || (T.sections[i + 1] && T.sections[i + 1]._choiceForRow === s) || sideBySideRow(s, T.sections[i + 1]) || (singleLineNonBadge(s) && T.sections[i + 1] && singleLineNonBadge(T.sections[i + 1]) && !(T.sections[i + 1].model && T.sections[i + 1].model.cell) && sameGroup(s, T.sections[i + 1]) && Math.abs(T.sections[i + 1].y - s.y) < 8 && rowSpan(T.sections[i + 1]).left >= rowSpan(s).right + 6))) {
      const isCell = !!(s.model && s.model.cell);
      let spanTableEnd = i;
      let tableHasSpans = false;
      if (isCell) {
        while (spanTableEnd < T.sections.length && !T.sections[spanTableEnd].badge && T.sections[spanTableEnd].model && T.sections[spanTableEnd].model.cell) {
          const mc = T.sections[spanTableEnd].model.cell;
          if ((mc.rowSpan || 1) > 1 || (mc.colSpan || 1) > 1) tableHasSpans = true;
          spanTableEnd++;
        }
      }
      if (!isCell) {
        let k = i;
        while (k < T.sections.length && !T.sections[k].badge && !(T.sections[k].model && T.sections[k].model.cell)) {
          if (k > i && T.sections[k]._choiceForRow !== s && !sideBySideRow(T.sections[k - 1], T.sections[k], s) && !(singleLineNonBadge(T.sections[k]) && sameGroup(s, T.sections[k]) && Math.abs(T.sections[k].y - s.y) < 8 && rowSpan(T.sections[k]).left >= rowSpan(T.sections[k - 1]).right + 6)) break;
          k++;
        }
        // Hanging narrow question label (e.g. "C)", "1.") sitting to the left of an
        // aligned multi-row grid below: place the label on its own row above so
        // the table/grid header columns align 1-to-1 with the data rows underneath.
        const leadTxt = (s.model && s.model.text ? s.model.text : '').trim();
        const leadLines = (s.model && s.model.lines && s.model.lines.length) || 1;
        if (k - i >= 3 && leadLines <= 1 && !leadTxt.includes('\n') && leadTxt.length <= 6
          && (!s.o || s.o.w <= 36) && T.sections[k] && sameGroup(s, T.sections[k])) {
          const r0 = rowSpan(s), r1 = rowSpan(T.sections[i + 1]), rn = rowSpan(T.sections[k]);
          if (rn.left >= r0.right - 2 && Math.abs(rn.left - r1.left) <= 24) {
            const row = h('div', { class: 'te-row' }, s.ed.el);
            s.rowEl = row;
            appendDocRow(row, s.groupId, false);
            continue;
          }
        }
        const nonChoices = T.sections.slice(i, k).filter((x) => x._choiceForRow !== s);
        if (nonChoices.length >= 4) {
          const allCompactCells = nonChoices.every((x) => {
            const txt = (x.model && x.model.text ? x.model.text : '').trim();
            const linesCnt = Math.max((x.model && x.model.lines && x.model.lines.length) || 1, txt ? txt.split('\n').length : 1);
            return (linesCnt <= 2 && txt.length <= 24) || (nonChoices.length >= 6 && linesCnt <= 3 && txt.length <= 36);
          });
          if (!allCompactCells) {
            for (let m = i; m < k; m++) {
              const sm = T.sections[m];
              const row = h('div', { class: 'te-row' }, sm.ed.el);
              sm.rowEl = row;
              appendDocRow(row, sm.groupId, false);
            }
            i = k - 1;
            continue;
          }
          st.wideModal = true;
        }
      }
      const row = h('div', { class: 'te-row te-cells' + (tableHasSpans ? ' te-grid-span' : ''), 'data-testid': 'te-cells' });
      let j = i;
      let rowCols = 0, rowMinW = 0;
      let maxNCols = (s.model && s.model.cell && s.model.cell.n) || 0;
      const rowCells = [];
      while (j < T.sections.length && !T.sections[j].badge) {
        if (j > i) {
          if (T.sections[j]._choiceForRow === s) { /* keep choice beside statement */ }
          else if (isCell) {
            const sc = s.model && s.model.cell, jc = T.sections[j].model && T.sections[j].model.cell;
            if (!jc) break;
            if (jc.n && jc.n > maxNCols) maxNCols = jc.n;
            if (!tableHasSpans) {
              const rA = sc.gridRow ?? sc.row, rB = jc.gridRow ?? jc.row;
              if (rA != null && rB != null) { if (rA !== rB || (T.sections[j].o !== s.o && Math.abs(T.sections[j].y - s.y) >= 20)) break; }
              else if (Math.abs(T.sections[j].y - s.y) >= 10) break;
            }
          } else {
            if (T.sections[j].model && T.sections[j].model.cell) break;
            const prevSec = T.sections[j - 1];
            const pairOk = sideBySideRow(prevSec, T.sections[j], s)
              || (sameGroup(s, T.sections[j]) && singleLineNonBadge(T.sections[j]) && Math.abs(T.sections[j].y - s.y) < 8 && rowSpan(T.sections[j]).left >= rowSpan(prevSec).right + 6);
            if (!pairOk) break;
          }
        }
        T.sections[j].ed.el.classList.add('te-cell');
        const sm = T.sections[j].model;
        const colW = sm && sm.cell && sm.cell.colW ? Math.max(28, Math.round(sm.cell.colW)) : 0;
        if (!isCell && isChoiceOptionToken(sm && sm.text)) {
          const baseW = T.sections[j].o && T.sections[j].o._base ? T.sections[j].o._base.w : 38;
          const estW = Math.max(64, Math.min(96, Math.round(baseW * 1.45 + 26)));
          T.sections[j].ed.el.style.flex = `0 0 ${estW}px`;
          T.sections[j].ed.el.style.width = `${estW}px`;
        } else {
          const propW = colW || (!isCell && T.sections[j].o && T.sections[j].o.w > 12 ? Math.max(32, Math.min(180, Math.round(T.sections[j].o.w))) : 0);
          T.sections[j].ed.el.style.flex = propW ? `${propW} 1 0` : '1 1 0';
          if (colW && sm && sm.text) {
            const maxWord = Math.max(0, ...sm.text.split(/\s+/).map((w) => w.length));
            const minCellPx = Math.min(150, Math.max(68, Math.ceil(maxWord * 7.5 + 34)));
            T.sections[j].ed.el.style.minWidth = `${minCellPx}px`;
            rowMinW += minCellPx;
          } else if (isCell) {
            T.sections[j].ed.el.style.minWidth = '68px';
            rowMinW += 68;
          }
        }
        if (T.sections[j].model && T.sections[j].model.cell) {
          const mc = T.sections[j].model.cell;
          T.sections[j].ed.el.dataset.col = mc.col;
          rowCells.push({ el: T.sections[j].ed.el, mc });
        }
        T.sections[j].rowEl = row;
        row.append(T.sections[j].ed.el);
        rowCols++;
        j++;
      }
      if (tableHasSpans && maxNCols >= 2) {
        row.style.gridTemplateColumns = gridTemplateForCols(maxNCols);
        for (const { el, mc } of rowCells) {
          el.style.gridColumn = `${mc.col + 1} / span ${mc.colSpan || 1}`;
          el.style.gridRow = `${(mc.gridRow ?? mc.row) + 1} / span ${mc.rowSpan || 1}`;
          el.style.minWidth = '0';
        }
        if (maxNCols >= 3) st.wideModal = true;
      } else if (isCell && maxNCols >= 2 && (rowCols < maxNCols || hasSparseTableRow)) {
        row.classList.add('te-grid-span');
        row.style.gridTemplateColumns = gridTemplateForCols(maxNCols);
        for (const { el, mc } of rowCells) {
          el.style.gridColumn = String(mc.col + 1);
          el.style.minWidth = '0';
        }
      }
      const rowTextChars = !isCell ? T.sections.slice(i, j).reduce((sum, x) => sum + ((x.model && x.model.text ? x.model.text.length : 0)), 0) : 0;
      if (rowCols >= 3 || rowMinW > 720 || (!isCell && rowCols >= 2 && rowTextChars >= 28)) st.wideModal = true;
      const lastGrp = T.sections[j - 1] && T.sections[j - 1].groupId ? T.sections[j - 1].groupId : s.groupId;
      const isChoiceRow = !isCell && T.sections.slice(i + 1, j).some((x) => x._choiceForRow === s);
      appendDocRow(row, s.groupId, isCell, isChoiceRow);
      prevGroupId = lastGrp || prevGroupId;
      i = j - 1;
    } else {
      const row = h('div', { class: 'te-row' + (s.badge ? ' te-row-badge' : '') }, s.ed.el);
      s.rowEl = row;
      appendDocRow(row, s.groupId, !!(s.model && s.model.cell));
    }
  }
  const pageView = app && app.workspace && app.workspace.view && T.page ? app.workspace.view(T.page.id) : null;
  const bgCanvas = pageView && ((pageView.orig && pageView.orig.width > 4) ? pageView.orig : (pageView.base && pageView.base.width > 4 ? pageView.base : null));
  const nonBadgeCount = T.sections.filter((s) => !s.badge).length;
  const fallbackBoxFc = (boxActive(boxCfg) && boxCfg.fc && (boxCfg.fo ?? 1) > 0.08 && nonBadgeCount === 1) ? boxCfg.fc : null;
  for (const s of T.sections) {
    if (fallbackBoxFc && !s.o.boxFillHex) s.o.boxFillHex = fallbackBoxFc;
    applySectionBoxStyle(s, an, T.scaleOf, null, objs, T.page, bgCanvas);
  }
  // Keep stacked single-column text boxes uniform width: if any solo-row box is full-width,
  // drop compact-pill narrowing from its siblings so stacked rows align cleanly.
  const soloRowSecs = T.sections.filter((s) => !s.badge && !(s.model && s.model.cell) && s.ed && s.ed.el
    && (!s.rowEl || s.rowEl.querySelectorAll('.te-paper-wrap').length === 1));
  if (soloRowSecs.length >= 2 && soloRowSecs.some((s) => !s.ed.el.classList.contains('te-compact-box'))) {
    for (const s of soloRowSecs) s.ed.el.classList.remove('te-compact-box');
  }
  st.refreshSectionBoxStyle = (s) => applySectionBoxStyle(s, an, T.scaleOf, null, objs, T.page, bgCanvas);

  const allEds = T.sections.map((s) => s.ed);
  const nonBadgeEds = allEds.filter((e) => !e.badge);

  Object.assign(st, {
    app, ctx, page: T.page, fonts, man, onApply, lettering, boxCfg, savedColOffsets,
    an, objs, sections: T.sections, allEds, nonBadgeEds, doc, textArea, stage, slot, guides,
    R, O, pad, extra, k: T.k, X, Y, badgeOnlyText, side, sideTextW, ready: T.ready, rescaleStage,
    isUnit, cropable: T.cropable, partOf: T.partOf, scaleOf: T.scaleOf, place: T.place, render: T.render, wireObjEl: T.wireObjEl, makeSectionEditor,
    cloneParas, deleteSectionCell, commitSnap: T.commitSnap, resetBaseline: T.resetBaseline, undo: T.undo, redo: T.redo, syncTextObj: T.syncTextObj, flushTextSync: T.flushTextSync, isDirty: T.isDirty,
    touchedTextObjs: T.touchedTextObjs, pageLimitRight: T.pageLimitRight, pageLimitLeft: T.pageLimitLeft, syncSlotBox, scheduleTypeSnap: T.scheduleTypeSnap,
    clearTimers: () => { clearTimeout(T.typeTimer); clearTimeout(T.syncTimer); },
  });
  setupAeTable(st);
  setupAePhotoGrid(st);
  setupAeTextNav(st);
  setupAeStage(st);
  setupAeToolbar(st);
  setupAeVerify(st);
  // (text verification - layers 3 and 4 - lives in ae/aeVerify.js)
  // Focus initial editor (all sections stay open and visible together!)
  // plain text (no table): shown about 4 pt bigger and centred. Display only:
  // the wrap wall scales with the font, so the PDF's line breaks are kept.
  // Display-only zoom & centering in Düzenle:
  // - Plain text (no table): ~4pt larger + centered as one shared-width column (so short & long rows share the same left edge!).
  // - Non-plain / table modals: ~3pt larger (via CSS .modal.ae .te-paper) and non-cell texts centered as one shared-width column.
  function zoomPlainText() {
    const hasCells = !!doc.querySelector('.te-cell');
    const isMob = typeof document !== 'undefined' && document.body && document.body.classList.contains('mobile-ui');
    const plainSecs = T.sections.filter((s) => !s.badge && !(s.model && s.model.cell) && s.ed && !s.ed.el.classList.contains('te-cell') && !s.ed.noLiveBreaks && s.ed.paper && s.ed.paper.isConnected && s.ed.wallPx);
    const freeSecs = T.sections.filter((s) => !s.badge && !(s.model && s.model.cell) && s.o && s.o._freeInsText && s.ed && !s.ed.el.classList.contains('te-cell') && s.ed.paper && s.ed.paper.isConnected);
    if (!plainSecs.length && !freeSecs.length) return;
    if (!hasCells) doc.classList.add('te-doc-plain');
    const ptBoost = hasCells ? 0 : 1.5; // .modal.ae .te-paper is already +3pt (17.5px); plain text gets ~+4pt total
    for (const s of freeSecs) {
      const ed = s.ed;
      const cs = getComputedStyle(ed.paper);
      const fs = parseFloat(cs.fontSize) || (isMob ? 18 : 15);
      if (isMob && !hasCells) {
        ed.paper.style.fontSize = Math.max(18, Math.min(24, fs)).toFixed(2) + 'px';
      } else if (ptBoost > 0) {
        const bs = Math.max(4, ed.baseSize || 11);
        const zoom = (bs + ptBoost) / bs;
        if (zoom > 1.03) ed.paper.style.fontSize = (fs * zoom).toFixed(2) + 'px';
      }
      ed.applyWall();
    }
    if (!plainSecs.length) return;
    let mobScale = 1;
    if (isMob && !hasCells) {
      let bestRatio = Infinity;
      for (const s of plainSecs) {
        const cs = getComputedStyle(s.ed.paper);
        const avail = s.ed.paper.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - 8;
        const w0 = s.ed.wallPx();
        if (w0 > 0 && avail > 0) bestRatio = Math.min(bestRatio, avail / w0);
      }
      if (Number.isFinite(bestRatio) && bestRatio > 0) mobScale = bestRatio;
    }
    let maxW = 0;
    for (const s of plainSecs) {
      const ed = s.ed;
      const cs = getComputedStyle(ed.paper);
      const fs = parseFloat(cs.fontSize) || (isMob ? 18 : 15);
      const avail = ed.paper.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - 8;
      const w0 = ed.wallPx();
      ed._centerBlock = true;
      if (isMob && !hasCells) {
        // Mobile display-only scaling: fills phone width cleanly within [18px..28px]
        // without touching real PDF font sizes or line breaks.
        const targetPx = Math.max(18, Math.min(28, fs * mobScale));
        ed.paper.style.fontSize = targetPx.toFixed(2) + 'px';
        ed.fitToLines();
      } else if (ptBoost > 0 && w0 > 0 && avail > 0) {
        const bs = Math.max(4, ed.baseSize || 11);
        const zoom = Math.min((bs + ptBoost) / bs, avail / w0);
        if (zoom > 1.03) { ed.paper.style.fontSize = (fs * zoom).toFixed(2) + 'px'; ed.fitToLines(); }
      }
      const wNow = ed.wallPx();
      if (wNow > maxW) maxW = wNow;
    }
    for (const s of plainSecs) {
      s.ed._sharedBlockW = maxW;
      const avail = s.ed.paperInnerWidth ? s.ed.paperInnerWidth() : 0;
      if (Number.isFinite(avail) && avail > 20 && maxW > 0) {
        s.ed._centerLeftPx = Math.max(0, Math.round((avail - maxW) * 0.5));
      }
      s.ed.applyWall();
    }
  }
  // Apply initial fit, plain-text display zoom/centering, and paragraph marks
  // SYNCHRONOUSLY right after openModal appends the dialog (before Frame 1 paints),
  // eliminating the visible left->center jump and font-size/wrap pop on merged cells.
  const applyInitialTextLayout = () => {
    allEds.forEach((ed) => ed.fitToLines && ed.fitToLines());
    zoomPlainText();
    allEds.forEach((ed) => ed.placeMarks && ed.placeMarks());
  };
  const hasLaidOutPaper = allEds.some((ed) => !ed.badge && ed.paper && ed.paper.clientWidth > 20);
  if (hasLaidOutPaper) applyInitialTextLayout();
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (st.closed || !st.m || !st.m.modal || !st.m.modal.isConnected) return;
      allEds.forEach((ed) => { ed.applyWall && ed.applyWall(); ed.placeMarks && ed.placeMarks(); });
    }).catch(() => {});
  }
  requestAnimationFrame(() => {
    if (st.closed || !st.m || !st.m.modal || !st.m.modal.isConnected) return;
    if (!hasLaidOutPaper || allEds.some((ed) => !ed.badge && !ed._didInitialFit)) applyInitialTextLayout();
    else allEds.forEach((ed) => ed.placeMarks && ed.placeMarks());
    if (T.sections.length) {
      let target = null;
      if (point) {
        let best = Infinity;
        for (const s of T.sections) {
          if (s.badge) continue;
          const b = s.o._base;
          const sc0 = b.w / b.dw;
          const x0 = b.x + (s.model.area.left - b.src.x) * sc0, x1 = b.x + (s.model.area.right - b.src.x) * sc0;
          const y0 = b.y + (s.model.area.top - b.src.y) * sc0, y1 = b.y + (s.model.area.bottom - b.src.y) * sc0;
          const d = Math.hypot(Math.max(x0 - point.x, 0, point.x - x1), Math.max(y0 - point.y, 0, point.y - y1));
          if (d < best) { best = d; target = s; }
        }
      }
      if (!target) {
        const mainSecs = T.sections.filter((s) => !s.badge).sort((a, b) => b.model.text.length - a.model.text.length);
        target = mainSecs[0] || T.sections[0];
      }
      if (target && target.ed) { st.focusedEd = target.ed; if (!target.ed.badge) st.lastEditTarget = target.ed; target.ed.focusEnd(); if (st.onTableFocusChange) st.onTableFocusChange(); }
    } else {
      stage.focus();
      if (cropOnOpen && objs[0] && objs[0].type === 'img' && objs[0].img?.dataUrl) {
        const o0 = objs[0];
        const im = new Image();
        im.onload = () => { st.applyCoverImageToObj(o0, o0.img.dataUrl, im); st.select(o0); st.mode = 'crop'; st.drawHandles(); st.syncButtons(); };
        im.src = o0.img.dataUrl;
      }
    }
    if (T.resetBaseline) T.resetBaseline();
  });
  return { modal: st.m, ready: T.ready, objects: objs, get k() { return T.k; }, O, verify: st.verify };
}

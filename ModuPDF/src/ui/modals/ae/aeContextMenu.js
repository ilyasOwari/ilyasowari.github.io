// Area editor context menu, cross-modal clipboard (Ctrl+C/X/V), and global keyboard shortcuts.
import { h } from '../../common/dom.js';
import { t } from '../../../i18n/i18n.js';
import { icon } from '../../../../assets/icons/icons.js';
import {
  getAeClip, setAeStageClip, setAeTextClip,
  captureStageObjects, extractMultiRangesRich, clearMultiRangesSelection,
  pasteStageItems, pasteImageBlobToStage,
} from './aeClipboard.js';

let modalSeq = 0;

export function setupAeContextMenu(st, deps) {
  const {
    R, stage, guides, objs, sections, allEds, textArea, doc, lettering,
    modalElRef, body, wireObjEl, place, select, syncLayout, syncSlotBox,
    commitSnap, undo, redo, del, enterPanMode, viewCenterSpot, markFresh,
    deleteSectionCell, visibleEdsInOrder, renderMultiRanges,
  } = deps;

  const modalId = ++modalSeq;
  let aeCtxEl = null;
  let handledNativePasteAt = 0;
  const hideAeCtx = () => { if (aeCtxEl) { aeCtxEl.remove(); aeCtxEl = null; } };
  const onDocDownCtx = (e) => { if (aeCtxEl && !aeCtxEl.contains(e.target)) hideAeCtx(); };
  document.addEventListener('pointerdown', onDocDownCtx, true);

  const selectedStageObjs = () => {
    if (st.multiSel && st.multiSel.size > 0) {
      const list = [...st.multiSel].filter((x) => x && !x.deleted);
      if (list.length) return list;
    }
    return (st.sel && !st.sel.deleted) ? [st.sel] : [];
  };

  const copySelectedStage = () => {
    const items = captureStageObjects(selectedStageObjs());
    if (!items.length) return false;
    const prevClip = getAeClip();
    const prevOsText = prevClip && prevClip.kind === 'text' ? prevClip.text : '';
    setAeStageClip(items, { sourceId: modalId, prevOsText });
    try { navigator.clipboard?.writeText?.('').catch(() => {}); } catch {}
    return true;
  };

  const pasteFromClip = async ({ targetEd = null, savedRange = null, restoreRange = null, forceText = false, osText = null } = {}) => {
    const clip = getAeClip();
    if (!forceText && clip && clip.kind === 'stage' && clip.items && clip.items.length) {
      const hasNewerExternalText = typeof osText === 'string' && osText.length > 0 && osText !== (clip.prevOsText || '');
      if (!hasNewerExternalText) {
        pasteStageItems(clip.items, st, deps, { sameModal: clip.sourceId === modalId });
        return true;
      }
    }
    const ed = targetEd || st.focusedEd || st.lastEditTarget || visibleEdsInOrder()[0] || null;
    if (!ed) return false;
    let txt = typeof osText === 'string' ? osText : '';
    if (!txt) {
      try { const cl = await navigator.clipboard?.readText?.(); if (cl) txt = cl; } catch {}
    }
    if (!txt && clip && clip.kind === 'text') txt = clip.text;
    if (!txt) return false;
    const normTxt = txt.replace(/\r\n?/g, '\n');
    const richParas = (clip && clip.kind === 'text' && clip.text.replace(/\r\n?/g, '\n') === normTxt) ? clip.paras : null;
    ed.paper.focus();
    if (savedRange && restoreRange) restoreRange();
    if (ed.insertPasted) ed.insertPasted(normTxt, richParas);
    else document.execCommand('insertText', false, normTxt);
    return true;
  };

  const showAeCtx = (x, y, e) => {
    hideAeCtx();
    const sObj = getSelection();
    const savedRange = (sObj && sObj.rangeCount && textArea.contains(sObj.getRangeAt(0).commonAncestorContainer)) ? sObj.getRangeAt(0).cloneRange() : null;
    const targetEd = allEds.find((ed) => ed.paper.contains(e.target)) || st.focusedEd || st.lastEditTarget;
    const inStage = stage.contains(e.target);
    const inText = !inStage && !!(textArea.contains(e.target) || (savedRange && textArea.contains(savedRange.commonAncestorContainer)));
    const restoreRange = () => {
      if (!savedRange) return;
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(savedRange);
    };
    const hasTextSel = !!(savedRange && !savedRange.collapsed);
    const hitParas = [...doc.querySelectorAll('.te-para.te-sp-hit')];
    const multiTargets = !inText && st.multiSel && st.multiSel.size >= 2 ? [...st.multiSel].filter((x) => !x.deleted) : [];
    const hasStageSel = !inText && st.sel && !st.sel.deleted;
    const canAlignImg = hasStageSel && multiTargets.length < 2 && (st.sel.type === 'img' || (st.sel.type === 'photo' && st.sel.full && (st.sel.full.w > st.sel.src.w + 1 || st.sel.full.h > st.sel.src.h + 1)));

    const alignStageObjs = (mode) => {
      const list = [...st.multiSel].filter((x) => !x.deleted);
      if (list.length < 2) return;
      commitSnap();
      const items = list.map((o) => ({ o, r0: { x: o.x, y: o.y, w: o.w, h: o.h }, fol: st.followersOf ? st.followersOf(o) : [] }));
      const minX = Math.min(...items.map((it) => it.o.x)), maxX = Math.max(...items.map((it) => it.o.x + it.o.w));
      const minY = Math.min(...items.map((it) => it.o.y)), maxY = Math.max(...items.map((it) => it.o.y + it.o.h));
      const midX = (minX + maxX) * 0.5, midY = (minY + maxY) * 0.5;
      for (const it of items) {
        const o = it.o;
        if (mode === 'left') o.x = minX;
        else if (mode === 'centerX') o.x = midX - o.w * 0.5;
        else if (mode === 'right') o.x = maxX - o.w;
        else if (mode === 'top') o.y = minY;
        else if (mode === 'middleY') o.y = midY - o.h * 0.5;
        else if (mode === 'bottom') o.y = maxY - o.h;
      }
      if (mode === 'distH' || mode === 'distV') {
        if (items.length >= 3) {
          const horiz = mode === 'distH';
          items.sort((a, b) => horiz ? (a.o.x - b.o.x || a.o.y - b.o.y) : (a.o.y - b.o.y || a.o.x - b.o.x));
          const f = items[0].o, l = items[items.length - 1].o;
          const span = horiz ? ((l.x + l.w) - f.x) : ((l.y + l.h) - f.y);
          const sum = items.reduce((s, it) => s + (horiz ? it.o.w : it.o.h), 0);
          const gap = Math.max(0, (span - sum) / (items.length - 1));
          let cur = (horiz ? f.x : f.y) + (horiz ? f.w : f.h) + gap;
          for (let i = 1; i < items.length - 1; i++) {
            if (horiz) items[i].o.x = cur; else items[i].o.y = cur;
            cur += (horiz ? items[i].o.w : items[i].o.h) + gap;
          }
        }
      }
      for (const it of items) {
        it.o.x = Math.max(R.x, Math.min(R.x + Math.max(0, R.w - it.o.w), it.o.x));
        it.o.y = Math.max(R.y, Math.min(R.y + Math.max(0, R.h - it.o.h), it.o.y));
        place(it.o);
        if (st.carry && it.fol.length) st.carry(it.fol, it.r0, { x: it.o.x, y: it.o.y, w: it.o.w, h: it.o.h });
      }
      syncSlotBox();
      if (st.drawHandles) st.drawHandles();
      commitSnap();
    };

    const items = [
      ...(multiTargets.length >= 2 ? [
        { label: t('alignLeft'), icon: 'alignCenter', act: () => alignStageObjs('left') },
        { label: t('alignCenterX'), act: () => alignStageObjs('centerX') },
        { label: t('alignRight'), act: () => alignStageObjs('right') },
        { label: t('alignTop'), act: () => alignStageObjs('top') },
        { label: t('alignMiddleY'), act: () => alignStageObjs('middleY') },
        { label: t('alignBottom'), act: () => alignStageObjs('bottom') },
        ...(multiTargets.length >= 3 ? [
          { label: t('distVertical'), act: () => alignStageObjs('distV') },
          { label: t('distHorizontal'), act: () => alignStageObjs('distH') },
        ] : []),
        { sep: true },
      ] : []),
      ...(canAlignImg ? [
        { label: t('alignImage'), icon: 'image', act: () => enterPanMode(st.sel) },
        { sep: true },
      ] : []),
      { label: t('ctxCut'), icon: 'cut', act: () => {
        if (st.multiRanges && st.multiRanges.length) {
          const r = extractMultiRangesRich(st.multiRanges);
          if (r) { setAeTextClip(r.text, r.paras); navigator.clipboard?.writeText?.(r.text).catch(() => {}); }
          clearMultiRangesSelection(st, { commitSnap, renderMultiRanges });
        } else if (hasTextSel) {
          const txt = savedRange.toString();
          setAeTextClip(txt, null);
          navigator.clipboard?.writeText?.(txt).catch(() => {});
          restoreRange();
          document.execCommand('delete');
        } else if (hasStageSel) {
          if (copySelectedStage()) del();
        }
      } },
      { label: t('ctxCopy'), icon: 'copy', act: () => {
        if (st.multiRanges && st.multiRanges.length) {
          const r = extractMultiRangesRich(st.multiRanges);
          if (r) { setAeTextClip(r.text, r.paras); navigator.clipboard?.writeText?.(r.text).catch(() => {}); }
        } else if (hasTextSel) {
          const txt = savedRange.toString();
          setAeTextClip(txt, null);
          navigator.clipboard?.writeText?.(txt).catch(() => {});
        } else if (hasStageSel) {
          copySelectedStage();
        }
      } },
      { label: t('ctxPasteAction'), icon: 'paste', act: async () => {
        await pasteFromClip({ targetEd, savedRange, restoreRange, forceText: inText && getAeClip()?.kind !== 'stage' });
      } },
      { label: t('del'), icon: 'trash', danger: true, act: () => {
        if (inText) {
          if (hitParas.length) {
            const hitSecs = sections.filter((s) => hitParas.some((p) => s.ed.paper.contains(p)));
            doc.querySelectorAll('.te-row .te-para.te-sp-hit').forEach((p) => p.classList.remove('te-sp-hit'));
            hitSecs.forEach((s, idx) => {
              if (idx === hitSecs.length - 1 && hitSecs.length === sections.length) s.ed.setParas([{ text: '', marker: false }]);
              else deleteSectionCell(s);
            });
          } else if (hasTextSel) {
            restoreRange();
            document.execCommand('delete');
          }
        } else if (hasStageSel) {
          del();
        }
      } },
    ];
    aeCtxEl = h('div', { class: 'ctx', role: 'menu', 'data-testid': 'ae-ctx' },
      h('div', { class: 'ctx-list' }, items.map((it) => {
        if (it.sep) return h('div', { class: 'ae-ctx-sep' });
        const row = h('div', { class: 'item' + (it.danger ? ' danger' : ''), role: 'menuitem', onpointerdown: (ev) => ev.preventDefault() });
        row.innerHTML = (it.icon ? icon(it.icon, 'icon icon-sm') : '') + `<span>${it.label}</span>`;
        row.onclick = (ev) => { ev.stopPropagation(); hideAeCtx(); it.act(); };
        return row;
      })));
    document.body.append(aeCtxEl);
    const r = aeCtxEl.getBoundingClientRect();
    aeCtxEl.style.left = Math.min(x, window.innerWidth - r.width - 6) + 'px';
    aeCtxEl.style.top = Math.min(y, window.innerHeight - r.height - 6) + 'px';
  };
  const onModalCtxMenu = (e) => {
    const isMobUi = !!(typeof document !== 'undefined' && document.body && document.body.classList.contains('mobile-ui'));
    const inNativeText = !!(e.target && e.target.closest && e.target.closest('.te-paper, input, textarea, [contenteditable]'));
    // On mobile UI (or native touch text fields), let the OS handle Cut/Copy/Paste/Select All natively.
    if (isMobUi) return;
    if (inNativeText && e.pointerType === 'touch') return;
    const hitEl = e.target && e.target.closest && e.target.closest('.ae-obj[data-oid]');
    if (hitEl) {
      const hitObj = objs.find((x) => x.id === hitEl.dataset.oid && !x.deleted);
      if (hitObj && !(st.multiSel && st.multiSel.size > 1 && st.multiSel.has(hitObj)) && st.sel !== hitObj) select(hitObj);
    }
    e.preventDefault();
    e.stopPropagation();
    showAeCtx(e.clientX, e.clientY, e);
  };
  (modalElRef || body).addEventListener('contextmenu', onModalCtxMenu, true);

  const onKeyCapture = (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace' || e.code === 'Delete') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tg = e.target;
      const inEditable = tg && ((tg.closest && tg.closest('.te-paper, .te-badge')) || tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName));
      if (!inEditable && st.sel && !st.sel.deleted) {
        e.preventDefault(); e.stopPropagation();
        del();
        return;
      }
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = (e.key || '').toLowerCase();
    if (key === 'z' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); undo(); return; }
    if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); redo(); return; }
    if (key === 'a' && !e.shiftKey) {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const eds = visibleEdsInOrder();
      if (!eds.length) return;
      e.preventDefault(); e.stopPropagation();
      getSelection()?.removeAllRanges();
      st.multiRanges = eds.map((ed) => {
        const paras = [...ed.paper.children];
        const i1 = Math.max(0, paras.length - 1);
        const e1 = paras[i1] ? paras[i1].textContent.length : 0;
        return { ed, i0: 0, s0: 0, i1, e1 };
      });
      renderMultiRanges();
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    // 1) Multi-cell / Ctrl+A selection (st.multiRanges) supports Ctrl+C / Ctrl+X / Ctrl+V
    if (st.multiRanges && st.multiRanges.length) {
      if (key === 'c') {
        const r = extractMultiRangesRich(st.multiRanges);
        if (r) {
          e.preventDefault(); e.stopPropagation();
          setAeTextClip(r.text, r.paras);
          navigator.clipboard?.writeText?.(r.text).catch(() => {});
        }
        return;
      }
      if (key === 'x') {
        const r = extractMultiRangesRich(st.multiRanges);
        if (r) {
          e.preventDefault(); e.stopPropagation();
          setAeTextClip(r.text, r.paras);
          navigator.clipboard?.writeText?.(r.text).catch(() => {});
          clearMultiRangesSelection(st, { commitSnap, renderMultiRanges });
        }
        return;
      }
      if (key === 'v') {
        const clip = getAeClip();
        if (clip && clip.kind === 'stage') {
          e.preventDefault(); e.stopPropagation();
          pasteStageItems(clip.items, st, deps, { sameModal: clip.sourceId === modalId });
          return;
        }
        const firstEd = st.multiRanges[0] && st.multiRanges[0].ed;
        clearMultiRangesSelection(st, { commitSnap, renderMultiRanges });
        e.preventDefault(); e.stopPropagation();
        pasteFromClip({ targetEd: firstEd, forceText: true });
        return;
      }
    }

    // 2) Clean-list multi-row drag selection (.te-para.te-sp-hit)
    const hitParas = [...doc.querySelectorAll('.te-row .te-para.te-sp-hit')];
    if (hitParas.length && (key === 'c' || key === 'x')) {
      const txt = hitParas.map((p) => p.textContent || '').join('\n');
      if (txt) {
        e.preventDefault(); e.stopPropagation();
        setAeTextClip(txt, null);
        navigator.clipboard?.writeText?.(txt).catch(() => {});
        if (key === 'x') {
          const hitSecs = sections.filter((s) => hitParas.some((p) => s.ed.paper.contains(p)));
          hitParas.forEach((p) => p.classList.remove('te-sp-hit'));
          hitSecs.forEach((s, idx) => {
            if (idx === hitSecs.length - 1 && hitSecs.length === sections.length) s.ed.setParas([{ text: '', marker: false }]);
            else deleteSectionCell(s);
          });
        }
      }
      return;
    }

    const inText = !!(e.target && e.target.closest && e.target.closest('.te-paper, .te-badge'));
    const hasStageSelection = selectedStageObjs().length > 0;

    // 3) Stage object Ctrl+C / Ctrl+X (single or multi-selected images/photos)
    if (!inText && hasStageSelection) {
      if (key === 'c') {
        if (copySelectedStage()) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
      if (key === 'x') {
        if (copySelectedStage()) { e.preventDefault(); e.stopPropagation(); del(); }
        return;
      }
    }

    // 4) Ctrl+V when focus is outside text editors (works across different blocks' Düzenle modals!)
    if (!inText && key === 'v') {
      const clip = getAeClip();
      if (clip && clip.kind === 'stage' && clip.items && clip.items.length) {
        e.preventDefault(); e.stopPropagation();
        handledNativePasteAt = Date.now();
        pasteStageItems(clip.items, st, deps, { sameModal: clip.sourceId === modalId });
      } else if (clip && clip.kind === 'text') {
        e.preventDefault(); e.stopPropagation();
        handledNativePasteAt = Date.now();
        pasteFromClip({ forceText: true });
      }
    }
  };
  document.addEventListener('keydown', onKeyCapture, true);

  // Capture-phase native paste handler inside the modal:
  // - pastes external OS images (e.g. screenshots) onto the stage
  // - pastes cross-modal copied stage images even if the newly opened block auto-focused a text box
  const onModalPaste = (e) => {
    if (Date.now() - handledNativePasteAt < 80) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const cd = e.clipboardData;
    if (cd && cd.items) {
      for (let i = 0; i < cd.items.length; i++) {
        const it = cd.items[i];
        if (it && it.type && it.type.startsWith('image/')) {
          const blob = it.getAsFile && it.getAsFile();
          if (blob) {
            e.preventDefault();
            e.stopImmediatePropagation();
            pasteImageBlobToStage(blob, st, deps);
            return;
          }
        }
      }
    }
    const clip = getAeClip();
    if (clip && clip.kind === 'stage' && clip.items && clip.items.length) {
      const osText = (cd && cd.getData('text/plain')) || '';
      if (!osText || osText === (clip.prevOsText || '')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        pasteStageItems(clip.items, st, deps, { sameModal: clip.sourceId === modalId });
      }
    }
  };
  (modalElRef || body).addEventListener('paste', onModalPaste, true);

  return {
    hideAeCtx,
    isOpen: () => !!aeCtxEl,
    destroy() {
      hideAeCtx();
      document.removeEventListener('pointerdown', onDocDownCtx, true);
      (modalElRef || body).removeEventListener('contextmenu', onModalCtxMenu, true);
      (modalElRef || body).removeEventListener('paste', onModalPaste, true);
      document.removeEventListener('keydown', onKeyCapture, true);
    },
  };
}

// Compact quick-format floating bar for on-page inline text editing (PC & Mobile).
// fix187: no font picker here (B | I | U | - size + | color | check | cancel); font choice lives in the "Düzenle" modal.
// Includes Android Chrome & iPhone Safari compatible keyboard lock / open toggle.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { toast } from '../common/toast.js';
import { icon } from '../../../assets/icons/icons.js';
import { customSwatch } from '../common/colorPick.js';
import { setFontCss } from '../modals/richText.js';
import { registerLibraryFaces } from '../modals/richToolbar.js';
import { getMobileAutoKbPref, setMobileAutoKbPref } from '../mobile/mobileMode.js';

const SVG_KB = '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M6.5 9.5h.01M10 9.5h.01M13.5 9.5h.01M17 9.5h.01M6.5 12.8h.01M10 12.8h.01M13.5 12.8h.01M17 12.8h.01M8 16h8"/></svg>';
const SVG_LOCK = '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const SVG_UNLOCK = '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-1.9"/></svg>';

export function createInlineTextBar({ ed, fonts, man, isMobile, onApply, onCancel, onMutate }) {
  if (man) registerLibraryFaces(man);
  const famOf = new Map();
  if (fonts) {
    for (const f of fonts.orig || []) famOf.set(f.id, f.family);
    for (const f of fonts.lib || []) famOf.set(f.id, f.family);
  }
  setFontCss((id) => (famOf.has(id) ? `"PFL ${famOf.get(id)}", sans-serif` : null));

  const paper = ed.paper;
  const keep = (e) => { e.preventDefault(); e.stopPropagation(); };
  const hasLiveSel = () => {
    const s = typeof getSelection === 'function' ? getSelection() : null;
    return !!(s && s.rangeCount && !s.getRangeAt(0).collapsed && paper.contains(s.anchorNode));
  };
  const activeRange = () => (hasLiveSel() ? null : ed.wholeRange());

  let savedColorRange = null;
  const rememberSel = () => {
    const s = typeof getSelection === 'function' ? getSelection() : null;
    if (s && s.rangeCount && paper.contains(s.anchorNode)) {
      savedColorRange = s.getRangeAt(0).collapsed ? ed.wholeRange() : ed.saveSelection();
    } else {
      savedColorRange = ed.wholeRange();
    }
  };

  const applyOp = (op, explicitRange = undefined) => {
    const rng = explicitRange !== undefined ? explicitRange : activeRange();
    if (op.toggle) {
      const on = ed.rangeAllOn ? !ed.rangeAllOn(op.toggle, rng) : undefined;
      ed.applyStyle({ ...op, ...(on !== undefined ? { on } : {}) }, rng);
    } else {
      ed.applyStyle(op, rng);
    }
    if (onMutate) onMutate();
    sync();
  };

  const mkToggle = (key, label, tip) => h('button', {
    type: 'button',
    class: 'ite-btn ite-' + key,
    'data-testid': 'ite-' + key,
    'aria-label': tip,
    title: tip,
    onpointerdown: keep,
    onclick: (e) => { e.stopPropagation(); applyOp({ toggle: key }); },
  }, label);

  const bB = mkToggle('b', 'B', t('rtBold'));
  const bI = mkToggle('i', 'I', t('rtItalic'));
  const bU = mkToggle('u', 'U', t('rtUnderline'));

  const sizeLabel = h('span', { class: 'ite-size-val', 'data-testid': 'ite-size-val' }, '–');
  const sizeMinus = h('button', {
    type: 'button', class: 'ite-btn ite-size-btn', 'data-testid': 'ite-size-minus',
    'aria-label': t('rtSmaller'), title: t('rtSmaller'), onpointerdown: keep,
    onclick: (e) => { e.stopPropagation(); applyOp({ size: -1 }); },
  }, '−');
  const sizePlus = h('button', {
    type: 'button', class: 'ite-btn ite-size-btn', 'data-testid': 'ite-size-plus',
    'aria-label': t('rtBigger'), title: t('rtBigger'), onpointerdown: keep,
    onclick: (e) => { e.stopPropagation(); applyOp({ size: +1 }); },
  }, '+');

  // Native overlay <input type='color'> via customSwatch (works on PC, Android Chrome & iOS Safari)
  const colorChip = customSwatch({
    testid: 'ite-color',
    beforeOpen: () => { rememberSel(); },
    onPick: (hex) => { applyOp({ color: hex }, savedColorRange || ed.wholeRange()); },
  });
  colorChip.classList.add('ite-color-chip');
  colorChip.setAttribute('aria-label', t('inlineEditColor'));
  colorChip.title = t('inlineEditColor');

  const applyBtn = h('button', {
    type: 'button', class: 'ite-btn ite-apply', 'data-testid': 'ite-apply',
    'aria-label': t('inlineEditApply'), title: t('inlineEditApply'),
    onpointerdown: keep,
    onclick: (e) => { e.stopPropagation(); onApply && onApply(); },
    html: icon('check', 'icon icon-xs'),
  });
  const cancelBtn = h('button', {
    type: 'button', class: 'ite-btn ite-cancel', 'data-testid': 'ite-cancel',
    'aria-label': t('inlineEditCancel'), title: t('inlineEditCancel'),
    onpointerdown: keep,
    onclick: (e) => { e.stopPropagation(); onCancel && onCancel(); },
  }, '✕');

  const fmtRow = h('div', { class: 'ite-row ite-fmt-row' },
    bB, bI, bU,
    h('span', { class: 'ite-sep' }),
    sizeMinus, sizeLabel, sizePlus,
    h('span', { class: 'ite-sep' }),
    colorChip,
    h('span', { class: 'ite-sep' }),
    applyBtn, cancelBtn,
  );

  const barEl = h('div', { class: 'ite-bar' + (isMobile ? ' ite-bar-mobile' : ''), 'data-testid': 'ite-bar' }, fmtRow);
  barEl.addEventListener('pointerdown', (e) => e.stopPropagation());
  barEl.addEventListener('dblclick', (e) => e.stopPropagation());

  const cleanups = [];

  // Mobile Keyboard Lock / Open controller (mirrors mobileAeBar.js Android + iOS Safari pattern)
  let kbCtrl = null;
  if (isMobile) {
    let autoKb = getMobileAutoKbPref();
    let kbUnlocked = autoKb;
    let wasKbOpen = false;
    let pendingRange = null;

    const setPaperMode = (mode) => {
      if (mode) paper.setAttribute('inputmode', mode);
      else paper.removeAttribute('inputmode');
    };
    const captureRange = () => {
      const s = typeof getSelection === 'function' ? getSelection() : null;
      if (s && s.rangeCount && paper.contains(s.getRangeAt(0).commonAncestorContainer)) {
        return s.getRangeAt(0).cloneRange();
      }
      return null;
    };
    const lockKeyboard = (shouldBlur = false) => {
      kbUnlocked = autoKb;
      wasKbOpen = false;
      pendingRange = null;
      barEl.classList.remove('ite-kb-unlocked', 'ite-kb-open');
      setPaperMode(autoKb ? 'text' : 'none');
      barEl.style.bottom = '';
      if (shouldBlur && document.activeElement === paper && typeof paper.blur === 'function') paper.blur();
    };
    const prepareKeyboardOpen = (e) => {
      e.stopPropagation();
      // Do NOT preventDefault on pointerdown: iOS Safari needs blur before click so
      // the subsequent focus inside click triggers the virtual keyboard on tap 1.
      pendingRange = captureRange();
      setPaperMode('text');
      if (document.activeElement === paper && typeof paper.blur === 'function') paper.blur();
    };
    const openKeyboardAtCaret = () => {
      const savedRange = pendingRange || captureRange();
      const sel = typeof getSelection === 'function' ? getSelection() : null;
      kbUnlocked = true;
      barEl.classList.add('ite-kb-unlocked');
      setPaperMode('text');
      if (document.activeElement === paper && typeof paper.blur === 'function') paper.blur();
      if (typeof paper.focus === 'function') {
        try { paper.focus({ preventScroll: true }); } catch { paper.focus(); }
      }
      if (sel) {
        try {
          sel.removeAllRanges();
          if (savedRange) sel.addRange(savedRange);
          else {
            const lastPara = paper.lastElementChild || paper;
            const r = document.createRange();
            r.selectNodeContents(lastPara);
            r.collapse(false);
            sel.addRange(r);
          }
        } catch { /* ignore */ }
      }
      pendingRange = null;
    };

    const onPaperTouch = () => {
      if (!kbUnlocked && !autoKb) setPaperMode('none');
      else setPaperMode('text');
    };
    paper.addEventListener('pointerdown', onPaperTouch, true);
    paper.addEventListener('focusin', onPaperTouch, true);
    setPaperMode(autoKb ? 'text' : 'none');
    barEl.classList.toggle('ite-kb-auto', autoKb);
    cleanups.push(() => {
      paper.removeEventListener('pointerdown', onPaperTouch, true);
      paper.removeEventListener('focusin', onPaperTouch, true);
      setPaperMode(null);
    });

    const lockBtn = h('button', {
      type: 'button',
      class: 'ite-kb-lock',
      'data-testid': 'ite-kb-auto-toggle',
      'aria-label': t('mAeAutoKbLockTip'),
      title: t('mAeAutoKbLockTip'),
      onpointerdown: keep,
      onclick: (e) => {
        e.stopPropagation();
        autoKb = setMobileAutoKbPref(!autoKb);
        kbUnlocked = autoKb;
        barEl.classList.toggle('ite-kb-auto', autoKb);
        setPaperMode(autoKb ? 'text' : 'none');
        updateLockBtn();
        toast(t(autoKb ? 'mAeAutoKbOn' : 'mAeAutoKbOff'));
      },
    });
    const updateLockBtn = () => {
      lockBtn.classList.toggle('active', autoKb);
      lockBtn.setAttribute('aria-pressed', autoKb ? 'true' : 'false');
      lockBtn.innerHTML = autoKb ? SVG_UNLOCK : SVG_LOCK;
    };
    updateLockBtn();

    const openKbBtn = h('button', {
      type: 'button',
      class: 'ite-open-kb',
      'data-testid': 'ite-open-kb',
      onpointerdown: prepareKeyboardOpen,
      onclick: (e) => { e.stopPropagation(); openKeyboardAtCaret(); },
      html: SVG_KB + '<span>' + t('mAeOpenKb') + '</span>',
    });

    const kbRow = h('div', { class: 'ite-kb-row', 'data-testid': 'ite-kb-bar' }, lockBtn, openKbBtn);
    barEl.append(kbRow);

    const baseH = Math.max(window.innerHeight || 0, (window.visualViewport && window.visualViewport.height) || 0);
    const syncKb = () => {
      const vv = window.visualViewport;
      if (!vv || !baseH) return;
      const kbOpen = vv.height < baseH * 0.78 && (baseH - vv.height) > 120;
      barEl.classList.toggle('ite-kb-open', kbOpen);
      if (kbOpen) {
        wasKbOpen = true;
        kbUnlocked = true;
        barEl.classList.add('ite-kb-unlocked');
        setPaperMode('text');
        const offsetBottom = Math.max(0, Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0)));
        barEl.style.bottom = (offsetBottom + 8) + 'px';
      } else {
        barEl.style.bottom = '';
        if (wasKbOpen) lockKeyboard(false);
      }
    };
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncKb);
      cleanups.push(() => window.visualViewport.removeEventListener('resize', syncKb));
    }
    const unlockForDoubleTap = () => { kbUnlocked = true; barEl.classList.add('ite-kb-unlocked'); setPaperMode('text'); }; // fix197
    kbCtrl = { autoKb: () => autoKb, lockKeyboard, openKeyboardAtCaret, unlockForDoubleTap };
  }

  function positionForBox(rectPx) {
    if (isMobile) return;
    const w = barEl.offsetWidth || 360;
    const hgt = barEl.offsetHeight || 40;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, (rectPx.left + rectPx.right - w) * 0.5));
    let top = rectPx.top - hgt - 10;
    if (top < 8) top = Math.min(window.innerHeight - hgt - 8, rectPx.bottom + 10);
    barEl.style.left = Math.round(left) + 'px';
    barEl.style.top = Math.round(top) + 'px';
  }

  function sync() {
    const rng = activeRange();
    bB.classList.toggle('on', !!(ed.rangeAllOn && ed.rangeAllOn('b', rng)));
    bI.classList.toggle('on', !!(ed.rangeAllOn && ed.rangeAllOn('i', rng)));
    bU.classList.toggle('on', !!(ed.rangeAllOn && ed.rangeAllOn('u', rng)));
    const sz = ed.sizeOf ? ed.sizeOf(rng) : null;
    sizeLabel.textContent = sz != null ? `${Math.round(sz * 10) / 10} pt` : '–';
  }

  const onSelChange = () => {
    const s = typeof getSelection === 'function' ? getSelection() : null;
    if (s && s.rangeCount && paper.contains(s.anchorNode)) sync();
  };
  document.addEventListener('selectionchange', onSelChange);
  cleanups.push(() => document.removeEventListener('selectionchange', onSelChange));

  function destroy() {
    for (const fn of cleanups) { try { fn(); } catch { /* ignore */ } }
    barEl.remove();
  }

  return {
    el: barEl,
    kbCtrl,
    sync,
    positionForBox,
    containsNode: (n) => !!(n && barEl.contains(n)),
    destroy,
  };
}

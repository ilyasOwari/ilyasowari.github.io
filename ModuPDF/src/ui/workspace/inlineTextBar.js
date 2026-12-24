// Compact quick-format floating bar for on-page inline text editing (PC & Mobile).
// fix187: no font picker here (B | I | U | - size + | color | check | cancel); font choice lives in the "Düzenle" modal.
// Includes Android Chrome & iPhone Safari compatible keyboard lock / open toggle.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';
import { customSwatch } from '../common/colorPick.js';
import { setFontCss } from '../modals/richText.js';
import { registerLibraryFaces } from '../modals/richToolbar.js';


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

  // fix206: page inline editing is independent of the Düzenle keyboard lock. No lock / "Klavyeyi Aç"
  // row here: the native keyboard is always allowed (never inputmode="none").
  let kbCtrl = null;
  if (isMobile) {
    const nativeKb = () => { if (paper.getAttribute('inputmode') !== 'text') paper.setAttribute('inputmode', 'text'); };
    nativeKb();
    paper.addEventListener('pointerdown', nativeKb, true);
    paper.addEventListener('focusin', nativeKb, true);
    cleanups.push(() => {
      paper.removeEventListener('pointerdown', nativeKb, true);
      paper.removeEventListener('focusin', nativeKb, true);
    });
    const onVv = () => { if (typeof barEl._iteReposition === 'function') barEl._iteReposition(); };
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onVv);
      window.visualViewport.addEventListener('scroll', onVv);
      cleanups.push(() => { window.visualViewport.removeEventListener('resize', onVv); window.visualViewport.removeEventListener('scroll', onVv); });
    }
    kbCtrl = { autoKb: () => true, lockKeyboard() {}, openKeyboardAtCaret() { nativeKb(); try { paper.focus({ preventScroll: true }); } catch { /* ignore */ } }, unlockForDoubleTap: nativeKb };
  }

  // fix206: B I U always sits clearly ABOVE the edited box (gap 12px) on PC and mobile;
  // only when there is no room above does it go below the box (gap 12px). Never covers the text.
  function positionForBox(rectPx) {
    if (!rectPx) return;
    barEl._iteRect = rectPx;
    const vv = window.visualViewport;
    const vL = vv ? vv.offsetLeft || 0 : 0, vT = vv ? vv.offsetTop || 0 : 0;
    const vW = vv && vv.width ? vv.width : window.innerWidth, vH = vv && vv.height ? vv.height : window.innerHeight;
    const w = barEl.offsetWidth || 360;
    const hgt = barEl.offsetHeight || 40;
    const gap = 12;
    let topSafe = vT + 8;
    if (isMobile) {
      const tb = document.getElementById('mobile-topbar');
      const tr = tb && !tb.hidden ? tb.getBoundingClientRect() : null;
      if (tr && tr.height > 0) topSafe = Math.max(topSafe, tr.bottom + 6);
    }
    const left = Math.max(vL + 6, Math.min(vL + vW - w - 6, (rectPx.left + rectPx.right - w) * 0.5));
    let top = rectPx.top - hgt - gap;
    let below = false;
    if (top < topSafe) { top = rectPx.bottom + gap; below = true; }
    if (below && top + hgt > vT + vH - 6) top = Math.max(topSafe, Math.min(top, vT + vH - hgt - 6));
    const set = (k, v) => barEl.style.setProperty(k, v, 'important');
    set('left', Math.round(left) + 'px');
    set('top', Math.round(top) + 'px');
    set('bottom', 'auto');
    set('right', 'auto');
    set('transform', 'none');
    barEl.classList.toggle('ite-below', below);
  }
  barEl._iteReposition = () => { if (barEl._iteRect && barEl.isConnected) positionForBox(barEl._iteRect); };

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

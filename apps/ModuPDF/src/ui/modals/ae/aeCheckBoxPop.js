// "İşaret kutusu" toolbar popover UI (extracted from richToolbar.js to stay well under 700 lines).
import { h } from '../../common/dom.js';
import { t } from '../../../i18n/i18n.js';
import { icon } from '../../../../assets/icons/icons.js';
import { customSwatch } from '../../common/colorPick.js';

const CB_ICONS = {
  square: `<svg viewBox="0 0 16 14" width="14" height="12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="2" width="10" height="10" rx="1.8"/></svg>`,
  rect: `<svg viewBox="0 0 20 14" width="18" height="12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="1.5" y="2" width="17" height="10" rx="1.8"/></svg>`,
  circle: `<svg viewBox="0 0 16 14" width="14" height="12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="7" r="5"/></svg>`,
};
const CB_COLORS = ['#334155', '#111827', '#d62828', '#2563eb', '#16a34a'];

/** Creates the "İşaret kutusu" toolbar button & popover with leading/trailing cleanup checkboxes and Confirm button. */
export function createCheckBoxPopover({ keep, onCheckBox, getCheckBoxState, onCleanCheckBox, onSmartOrderCheckBox, onOpenWillShow, refresh }) {
  const cbState = { count: 1, shape: 'square', bc: '#334155', noBorder: false, cleanStart: true, cleanEnd: true };
  let cbPop = null;
  let syncCbPop = () => {};

  const posBtns = new Map();
  const shapeBtns = new Map();
  const bcSwatches = new Map();
  const cleanStartInp = h('input', { type: 'checkbox', checked: true, 'data-testid': 'rt-cb-clean-start' });
  const cleanEndInp = h('input', { type: 'checkbox', checked: true, 'data-testid': 'rt-cb-clean-end' });
  cleanStartInp.addEventListener('change', () => { cbState.cleanStart = !!cleanStartInp.checked; });
  cleanEndInp.addEventListener('change', () => { cbState.cleanEnd = !!cleanEndInp.checked; });

  const curCb = () => {
    const s0 = getCheckBoxState ? getCheckBoxState() : null;
    return {
      pos: s0 ? s0.pos : 'none',
      count: 1,
      shape: (s0 && s0.shape) || cbState.shape,
      bc: (s0 && s0.bc) || cbState.bc,
      noBorder: false,
      fromOrig: !!(s0 && s0.fromOrig),
    };
  };

  const cbBtn = h('button', {
    type: 'button',
    class: 'rt-btn rt-spacing rt-cb',
    'data-testid': 'rt-cb',
    'data-tip': t('cbTitle'),
    'aria-label': t('cbTitle'),
    onpointerdown: keep,
    onclick: () => toggleCbPop(),
    html: icon('checkBox', 'icon icon-sm') + `<span>${t('cbBtn')}</span>`,
  });

  syncCbPop = () => {
    const stC = curCb();
    for (const [k, btn] of posBtns) btn.classList.toggle('on', stC.pos === k);
    for (const [k, btn] of shapeBtns) btn.classList.toggle('on', stC.shape === k);
    for (const [k, swBtn] of bcSwatches) swBtn.classList.toggle('on', stC.bc.toLowerCase() === k);
    if (cbPop) cbBtn.classList.toggle('on', !cbPop.hidden || !!(stC.pos && stC.pos !== 'none' && !stC.fromOrig));
  };

  const applyCheckBox = (patch = {}, { cleanEdges = false } = {}) => {
    const cur = curCb();
    const pos = 'pos' in patch ? patch.pos : (cur.pos && cur.pos !== 'none' ? cur.pos : 'right');
    if ('shape' in patch) cbState.shape = patch.shape; else if (cur.shape) cbState.shape = cur.shape;
    if ('bc' in patch) cbState.bc = patch.bc; else if (cur.bc) cbState.bc = cur.bc;
    onCheckBox({
      pos,
      count: 1,
      shape: cbState.shape,
      bc: cbState.bc,
      noBorder: false,
      clearOther: cbState.cleanStart || cbState.cleanEnd,
      cleanStart: cleanEdges && cbState.cleanStart,
      cleanEnd: cleanEdges && cbState.cleanEnd,
    });
    refresh();
    syncCbPop();
  };

  const mkPosBtn = (k, labelKey) => {
    const b = h('button', {
      type: 'button',
      class: 'rt-cb-btn',
      'data-testid': 'rt-cb-pos-' + k,
      onpointerdown: keep,
      onclick: (e) => { e.stopPropagation(); applyCheckBox({ pos: k }); },
    }, t(labelKey));
    posBtns.set(k, b);
    return b;
  };
  const mkShapeBtn = (k, labelKey) => {
    const b = h('button', {
      type: 'button',
      class: 'rt-cb-btn',
      'data-testid': 'rt-cb-shape-' + k,
      onpointerdown: keep,
      onclick: (e) => { e.stopPropagation(); applyCheckBox({ shape: k }); },
    }, h('span', { html: CB_ICONS[k] }), h('span', {}, t(labelKey)));
    shapeBtns.set(k, b);
    return b;
  };
  const bcSwWrap = h('div', { class: 'rt-swatches' },
    ...CB_COLORS.map((c) => {
      const b = h('button', {
        type: 'button',
        class: 'rt-sw',
        'data-testid': 'rt-cb-bc',
        'data-color': c,
        style: { background: c },
        onpointerdown: keep,
        onclick: (e) => { e.stopPropagation(); applyCheckBox({ bc: c }); },
      });
      bcSwatches.set(c, b);
      return b;
    }),
    customSwatch({ testid: 'rt-cb-bc-custom', value: cbState.bc, onPick: (c) => applyCheckBox({ bc: c }) }));

  cbPop = h('div', { class: 'bx-pop rt-cb-pop', hidden: true, 'data-testid': 'rt-cb-pop' },
    h('div', { class: 'rt-align-title' }, t('cbTitle')),
    h('div', { class: 'rt-cb-row' }, h('span', { class: 'rt-cb-lab' }, t('cbPos')), h('div', { class: 'rt-cb-seg' }, mkPosBtn('none', 'cbPosNone'), mkPosBtn('left', 'cbPosLeft'), mkPosBtn('right', 'cbPosRight'))),
    h('div', { class: 'rt-cb-row' }, h('span', { class: 'rt-cb-lab' }, t('cbShape')), h('div', { class: 'rt-cb-seg' }, mkShapeBtn('square', 'cbSquare'), mkShapeBtn('rect', 'cbRect'), mkShapeBtn('circle', 'cbCircle'))),
    h('div', { class: 'rt-cb-row' }, h('span', { class: 'rt-cb-lab' }, t('cbBorder')), bcSwWrap),
    h('label', { class: 'rt-cb-opt' }, cleanStartInp, h('span', {}, t('cbCleanStartBoxes'))),
    h('label', { class: 'rt-cb-opt' }, cleanEndInp, h('span', {}, t('cbCleanEndBoxes'))),
    ...(onSmartOrderCheckBox ? [
      h('div', { class: 'rt-link-sep' }),
      h('div', { class: 'rt-cb-row rt-cb-sort-row' },
        h('span', { class: 'rt-cb-lab rt-cb-sort-lab' }, t('smartOrder')),
        h('div', { class: 'ae-sort-pair rt-cb-sort-pair' },
          h('button', { type: 'button', class: 'ae-sort-pill num', 'data-testid': 'rt-cb-sort-num', onpointerdown: keep, onclick: (e) => { e.stopPropagation(); onSmartOrderCheckBox('num'); refresh(); syncCbPop(); } }, '1, 2, 3…'),
          h('button', { type: 'button', class: 'ae-sort-pill alpha', 'data-testid': 'rt-cb-sort-alpha', onpointerdown: keep, onclick: (e) => { e.stopPropagation(); onSmartOrderCheckBox('alpha'); refresh(); syncCbPop(); } }, 'a, b, c…'))),
    ] : []),
    h('button', {
      type: 'button',
      class: 'rt-cb-confirm',
      'data-testid': 'rt-cb-confirm',
      onpointerdown: keep,
      onclick: (e) => {
        e.stopPropagation();
        applyCheckBox({}, { cleanEdges: true });
        cbPop.hidden = true;
        syncCbPop();
      },
    }, t('cbConfirm')));

  const toggleCbPop = () => {
    if (!cbPop.hidden) { cbPop.hidden = true; syncCbPop(); return; }
    onOpenWillShow && onOpenWillShow();
    if (cbPop.parentNode !== document.body) {
      document.querySelectorAll('body > .rt-cb-pop').forEach((n) => { if (n !== cbPop) n.remove(); });
      document.body.appendChild(cbPop);
    }
    cbPop.hidden = false;
    syncCbPop();
    const r = cbBtn.getBoundingClientRect();
    cbPop.style.left = Math.max(8, Math.min(window.innerWidth - 348, r.left)) + 'px';
    cbPop.style.top = Math.min(r.bottom + 6, Math.max(8, window.innerHeight - cbPop.offsetHeight - 8)) + 'px';
  };

  return { cbBtn, cbPop, syncCbPop, toggleCbPop };
}

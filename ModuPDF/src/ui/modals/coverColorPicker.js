// Floating popover asking which dominant background color to fill a "Gizle" area with.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';

let activePicker = null;

export function closeCoverColorPicker() {
  if (activePicker) {
    activePicker.destroy();
    activePicker = null;
  }
}

const toHex = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const fromHex = (hx) => [parseInt(hx.slice(1, 3), 16), parseInt(hx.slice(3, 5), 16), parseInt(hx.slice(5, 7), 16)];

export function openCoverColorPicker({ anchorRect, colors, onPick, onCancel }) {
  closeCoverColorPicker();
  const list = (colors && colors.length ? colors : [[255, 255, 255]]).slice(0, 6);
  const pop = h('div', { class: 'cover-color-pop', 'data-testid': 'cover-color-picker' });
  const title = h('div', { class: 'ccp-title' }, t('coverPickPrompt'));
  const swatches = h('div', { class: 'ccp-swatches' });

  const pick = (rgb) => {
    closeCoverColorPicker();
    if (onPick) onPick({ type: 'solid', c: rgb });
  };

  for (const rgb of list) {
    const hex = toHex(rgb);
    swatches.append(h('button', {
      type: 'button', class: 'ccp-swatch', title: hex.toUpperCase(),
      style: { backgroundColor: `rgb(${rgb[0]},${rgb[1]},${rgb[2]})` },
      onclick: (e) => { e.stopPropagation(); pick(rgb); },
    }));
  }

  const customInp = h('input', {
    type: 'color', value: toHex(list[0]), class: 'ccp-native',
    onchange: (e) => pick(fromHex(e.target.value)),
  });
  const customBtn = h('label', { class: 'btn ccp-custom' }, t('coverPickCustom'), customInp);
  const cancelBtn = h('button', {
    type: 'button', class: 'btn ccp-cancel',
    onclick: (e) => { e.stopPropagation(); closeCoverColorPicker(); if (onCancel) onCancel(); },
  }, t('cancel'));
  const foot = h('div', { class: 'ccp-foot' }, customBtn, cancelBtn);
  pop.append(title, swatches, foot);
  document.body.append(pop);

  const vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
  const pw = pop.offsetWidth || 250, ph = pop.offsetHeight || 110;
  const ax = anchorRect ? anchorRect.left : vw / 2 - pw / 2;
  const ay = anchorRect ? anchorRect.bottom + 8 : vh / 2 - ph / 2;
  const left = Math.max(8, Math.min(vw - pw - 8, ax));
  const top = ay + ph + 8 <= vh ? ay : Math.max(8, (anchorRect ? anchorRect.top - ph - 8 : vh - ph - 8));
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;

  const onDown = (e) => { if (!pop.contains(e.target)) { closeCoverColorPicker(); if (onCancel) onCancel(); } };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); closeCoverColorPicker(); if (onCancel) onCancel(); } };
  setTimeout(() => {
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
  }, 0);

  const api = {
    el: pop,
    destroy() {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      pop.remove();
      if (activePicker === api) activePicker = null;
    },
  };
  activePicker = api;
  return api;
}

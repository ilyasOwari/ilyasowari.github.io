// "Sayfa Yapısı" modal: standard page dimensions (A4/A3/A5/Letter/keep), portrait/landscape, and scope.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { openModal } from '../common/modal.js';
import { detectPresetKey } from '../../model/pageSetupOps.js';

export function openPageSetupModal({ currentPage, pages = [], currentPageNum = 1, onConfirm } = {}) {
  const pageCount = pages.length || 1;
  const initPreset = detectPresetKey(currentPage?.w, currentPage?.h);
  let orientation = currentPage && currentPage.w > currentPage.h ? 'landscape' : 'portrait';
  const hasMixedDims = pageCount > 1 && pages.some((p) => Math.abs(p.w - pages[0].w) > 4 || Math.abs(p.h - pages[0].h) > 4);

  const sizeSel = h('select', { 'data-testid': 'ps-size' },
    h('option', { value: 'A4' }, 'A4 (210 × 297 mm)'),
    h('option', { value: 'A3' }, 'A3 (297 × 420 mm)'),
    h('option', { value: 'A5' }, 'A5 (148 × 210 mm)'),
    h('option', { value: 'Letter' }, 'Letter (216 × 279 mm)'),
    h('option', { value: 'keep' }, t('psKeepSize')),
  );
  sizeSel.value = initPreset === 'keep' ? 'A4' : initPreset;

  const portBtn = h('button', { type: 'button', class: orientation === 'portrait' ? 'on' : '', 'data-testid': 'ps-portrait' }, t('psPortrait'));
  const landBtn = h('button', { type: 'button', class: orientation === 'landscape' ? 'on' : '', 'data-testid': 'ps-landscape' }, t('psLandscape'));
  const setOrient = (next) => {
    orientation = next;
    portBtn.classList.toggle('on', orientation === 'portrait');
    landBtn.classList.toggle('on', orientation === 'landscape');
  };
  portBtn.onclick = () => setOrient('portrait');
  landBtn.onclick = () => setOrient('landscape');

  let scope = hasMixedDims ? 'all' : 'current';
  const scopeBox = pageCount > 1 ? h('div', { class: 'scan-scope' }) : null;
  if (scopeBox) {
    const mkRadio = (val, label, checked) => {
      const inp = h('input', { type: 'radio', name: 'psscope', value: val, 'data-testid': 'ps-scope-' + val });
      inp.checked = checked;
      inp.onchange = () => { if (inp.checked) scope = val; };
      return h('label', { class: 'scan-scope-row' }, inp, h('span', {}, label));
    };
    scopeBox.append(
      h('div', { class: 'scan-scope-head' }, t('psScopeLabel')),
      mkRadio('current', t('psScopeCurrent').replace('{n}', String(currentPageNum)), scope === 'current'),
      mkRadio('all', t('psScopeAll').replace('{n}', String(pageCount)), scope === 'all'),
    );
  }

  const body = h('div', { class: 'modal-body', style: { width: '360px' } },
    h('div', { class: 'field' }, h('label', {}, t('psSizeLabel')), sizeSel),
    h('div', { class: 'field', style: { marginTop: '10px' } },
      h('label', {}, t('psOrientLabel')),
      h('div', { class: 'seg' }, portBtn, landBtn)),
    scopeBox,
  );
  const ok = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'ps-apply' }, t('apply'));
  const foot = h('div', { class: 'modal-foot' },
    h('div', { class: 'grow' }),
    h('button', { type: 'button', class: 'btn', onclick: () => m.close(null) }, t('cancel')),
    ok);
  const m = openModal({ title: t('pageSetupTitle'), body, foot, closeOnBackdrop: true });
  ok.onclick = () => {
    m.close(true);
    if (onConfirm) onConfirm({ preset: sizeSel.value, orientation, scope });
  };
  return m;
}

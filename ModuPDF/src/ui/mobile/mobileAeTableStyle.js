// Mobile "Düzenle" Table Style view swap:
// Shows a full-width "Tablo Stili" button at the top of the table editor;
// tapping it swaps the table view for stacked Kalıp / Çizgi / Renk controls
// with a "Tabloya Dön" button at the bottom. Desktop table editor is untouched.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';

export function setupMobileAeTableStyle({ modalEl, mainSlot, tablePropsEl }) {
  if (!modalEl || !mainSlot || !tablePropsEl) return () => {};
  modalEl.classList.add('m-ae-has-tbl-style');

  let open = false;
  const setOpen = (v) => {
    open = !!v;
    modalEl.classList.toggle('m-ae-tbl-style-open', open);
    openBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) tablePropsEl.scrollTop = 0;
  };

  const openBtn = h('button', {
    type: 'button',
    class: 'm-ae-tbl-style-btn',
    'data-testid': 'm-ae-tbl-style-btn',
    'aria-expanded': 'false',
    onclick: (e) => { e.stopPropagation(); setOpen(true); },
    html: icon('sliders', 'icon icon-sm') + `<span>${t('mTblStyleBtn')}</span>`,
  });

  const backBtn = h('button', {
    type: 'button',
    class: 'm-ae-tbl-back-btn',
    'data-testid': 'm-ae-tbl-back-btn',
    onclick: (e) => { e.stopPropagation(); setOpen(false); },
    html: icon('left', 'icon icon-sm') + `<span>${t('mTblBackBtn')}</span>`,
  });

  mainSlot.prepend(openBtn);
  tablePropsEl.append(backBtn);

  return () => {
    modalEl.classList.remove('m-ae-has-tbl-style', 'm-ae-tbl-style-open');
    openBtn.remove();
    backBtn.remove();
  };
}

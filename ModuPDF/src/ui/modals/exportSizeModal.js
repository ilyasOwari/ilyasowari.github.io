// Modal dialog for choosing PDF export page size: Original / A3 (with image downsampling).
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { openModal } from '../common/modal.js';
import { formatPtsCm } from '../../engines/pdf/hugePdf.js';

/**
 * Prompts the user to pick an output PDF page size ('original' | 'a3').
 * Resolves to 'original' | 'a4' | 'a3' | null (if cancelled).
 */
export function openExportSizeModal({ pages = [], openedLightweightA3 = false, initialSize = 'original' } = {}) {
  return new Promise((resolve) => {
    let selected = initialSize === 'a3' ? 'a3' : 'original';
    let settled = false;
    const finish = (val, m) => {
      if (settled) return;
      settled = true;
      if (m) m.close();
      resolve(val);
    };

    const first = pages && pages[0];
    const origDim = first && first.w && first.h ? formatPtsCm(first.w, first.h) : '';
    const options = [
      {
        id: 'original',
        title: t('exportSizeOriginal'),
        dim: origDim || t('exportSizeOriginalDim'),
        desc: t('exportSizeOriginalDesc'),
        testid: 'export-size-original',
      },
      {
        id: 'a3',
        title: 'A3',
        dim: '29.7 × 42 cm',
        desc: t('exportSizeA3Desc'),
        testid: 'export-size-a3',
      },
    ];

    const noteEl = h('div', { class: 'exp-size-note', 'data-testid': 'export-size-note' }, '');
    const cards = [];

    const syncUi = () => {
      for (const { id, el } of cards) {
        const on = id === selected;
        el.classList.toggle('on', on);
        el.setAttribute('aria-checked', on ? 'true' : 'false');
      }
      noteEl.textContent = selected === 'original'
        ? t('exportSizeNoteOriginal')
        : t('exportSizeNoteScaled').replace('{size}', selected.toUpperCase());
    };

    const grid = h('div', { class: 'exp-size-grid', role: 'radiogroup', 'aria-label': t('exportSizeLabel') });
    for (const opt of options) {
      const card = h('button', {
        type: 'button',
        class: 'exp-size-card',
        role: 'radio',
        'data-testid': opt.testid,
        'data-size': opt.id,
        onclick: () => { selected = opt.id; syncUi(); },
      },
      h('div', { class: 'exp-size-top' },
        h('span', { class: 'exp-size-name' }, opt.title),
        h('span', { class: 'exp-size-dim' }, opt.dim),
      ),
      h('div', { class: 'exp-size-desc' }, opt.desc));
      cards.push({ id: opt.id, el: card });
      grid.append(card);
    }

    const body = h('div', { class: 'modal-body exp-size-body', 'data-testid': 'export-size-modal' },
      h('div', { class: 'exp-size-lead' }, t('exportSizeLabel')),
      grid,
      noteEl,
      ...(openedLightweightA3 ? [h('div', { class: 'exp-size-hint' }, t('exportSizeLightweightHint'))] : []),
    );

    const confirmBtn = h('button', {
      type: 'button',
      class: 'btn primary',
      'data-testid': 'export-size-confirm',
      onclick: () => finish(selected, modal),
    }, t('exportSizeSaveBtn'));

    const foot = h('div', { class: 'modal-foot' },
      h('button', { type: 'button', class: 'btn', 'data-testid': 'export-size-cancel', onclick: () => finish(null, modal) }, t('cancel')),
      confirmBtn,
    );

    const modal = openModal({
      title: t('exportSizeTitle'),
      body,
      foot,
      cls: 'exp-size-modal',
      closeOnBackdrop: true,
      onEscape: (e, close) => { e.stopPropagation(); close(); finish(null); },
      onClose: () => finish(null),
    });

    syncUi();
    setTimeout(() => { try { confirmBtn.focus(); } catch { /* ignore */ } }, 20);
  });
}

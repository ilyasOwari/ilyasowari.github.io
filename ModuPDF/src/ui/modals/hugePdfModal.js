// Modal prompt shown when opening a huge PDF (>2x A3), offering A3 lightweight mode or Original size.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { openModal } from '../common/modal.js';
import { formatPtsCm } from '../../engines/pdf/hugePdf.js';

/**
 * Sleek PC/mobile confirmation dialog shown after clicking a huge-PDF open mode card.
 */
function confirmHugeChoice(choice) {
  return new Promise((resolve) => {
    let done = false;
    const settle = (ok, cm) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      if (cm) { try { cm.close(); } catch { /* ignore */ } }
      resolve(!!ok);
    };
    const onKey = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); settle(true, cm); }
    };
    const title = choice === 'original' ? t('hugePdfOpenOriginal') : t('hugePdfOpenA3');
    const body = h('div', { class: 'modal-body', style: { width: 'min(390px, 92vw)' } },
      h('p', { style: { margin: '0', lineHeight: '1.45', color: 'var(--ink)', fontWeight: '600' } }, t('hugePdfConfirmBody')));
    const bCancel = h('button', { type: 'button', class: 'btn', 'data-testid': 'huge-confirm-cancel', onclick: () => settle(false, cm) }, t('cancel'));
    const bYes = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'huge-confirm-yes', onclick: () => settle(true, cm) }, t('hugePdfConfirmYes'));
    const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), bCancel, bYes);
    const cm = openModal({
      title,
      body,
      foot,
      tone: choice === 'original' ? 'warn' : 'info',
      closeOnBackdrop: true,
      onEscape: (e, close) => { e.stopPropagation(); close(); settle(false); },
      onClose: () => settle(false),
    });
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => { try { bYes.focus(); } catch { /* ignore */ } }, 20);
  });
}

/**
 * Prompts the user how to open a huge (>2x A3) PDF.
 * Resolves to 'a3' | 'original' | 'cancel'.
 */
export function openHugePdfModal({ fileName = '', maxW = 0, maxH = 0, hugePageCount = 1, totalPages = 1 } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let confirming = false;
    const finish = (choice, m) => {
      if (settled) return;
      settled = true;
      if (m) m.close();
      resolve(choice);
    };
    const pickChoice = async (choice) => {
      if (settled || confirming) return;
      confirming = true;
      try {
        const ok = await confirmHugeChoice(choice);
        if (ok && !settled) finish(choice, modal);
      } finally {
        confirming = false;
      }
    };

    const cmText = formatPtsCm(maxW, maxH);
    const ptText = `${Math.round(maxW)} × ${Math.round(maxH)} pt`;
    const pagesNote = totalPages > 1
      ? t('hugePdfPagesCount').replace('{huge}', String(hugePageCount)).replace('{total}', String(totalPages))
      : '';

    const meta = h('div', { class: 'huge-meta', 'data-testid': 'huge-pdf-meta' },
      h('span', { class: 'huge-meta-size' }, cmText),
      h('span', { class: 'huge-meta-pt' }, ptText),
      ...(pagesNote ? [h('span', { class: 'huge-meta-pages' }, pagesNote)] : []),
    );

    const intro = h('p', { class: 'huge-desc' },
      t('hugePdfDesc').replace('{size}', cmText),
    );

    const cardA3 = h('button', {
      type: 'button',
      class: 'huge-choice-card is-primary',
      'data-testid': 'huge-pdf-a3',
      onclick: () => pickChoice('a3'),
    },
    h('div', { class: 'huge-choice-head' },
      h('span', { class: 'huge-choice-title' }, t('hugePdfOpenA3')),
      h('span', { class: 'huge-badge' }, t('hugePdfRecommended')),
    ),
    h('div', { class: 'huge-choice-desc' }, t('hugePdfOpenA3Desc')));

    const cardOrig = h('button', {
      type: 'button',
      class: 'huge-choice-card',
      'data-testid': 'huge-pdf-original',
      onclick: () => pickChoice('original'),
    },
    h('div', { class: 'huge-choice-head' },
      h('span', { class: 'huge-choice-title' }, t('hugePdfOpenOriginal')),
    ),
    h('div', { class: 'huge-choice-desc' }, t('hugePdfOpenOriginalDesc')));

    const body = h('div', { class: 'modal-body huge-body', 'data-testid': 'huge-pdf-modal' },
      ...(fileName ? [h('div', { class: 'huge-fname' }, fileName)] : []),
      meta,
      intro,
      h('div', { class: 'huge-choices' }, cardA3, cardOrig),
    );

    const modal = openModal({
      title: t('hugePdfTitle'),
      body,
      foot: null,
      cls: 'huge-modal',
      closeOnBackdrop: false,
      onEscape: (e, close) => { e.stopPropagation(); close(); finish('cancel'); },
      onClose: () => finish('cancel'),
    });

    setTimeout(() => { try { cardA3.focus(); } catch { /* ignore */ } }, 20);
  });
}

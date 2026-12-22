// Floating Ctrl+F / "Ara" & "Bul ve Değiştir" panel with tabs and Enter-to-Find-Next behavior.
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { icon } from '../../../assets/icons/icons.js';

export function createFindBar({ onQuery, onStep, onReplace, onReplaceAll, onClose } = {}) {
  let mode = 'find'; // 'find' | 'replace'

  const tabFind = h('button', {
    type: 'button', class: 'pf-find-tab on', 'data-testid': 'find-tab-search',
    onclick: () => setMode('find'),
  }, t('findTabSearch'));
  const tabReplace = h('button', {
    type: 'button', class: 'pf-find-tab', 'data-testid': 'find-tab-replace',
    onclick: () => setMode('replace'),
  }, t('findTabReplace'));
  const closeBtn = h('button', {
    type: 'button', class: 'pf-find-btn', title: t('close'), 'data-testid': 'find-close',
    onclick: () => onClose && onClose(),
    html: icon('close', 'icon icon-xs'),
  });
  const head = h('div', { class: 'pf-find-tabs' },
    h('div', { class: 'pf-find-tab-grp' }, tabFind, tabReplace),
    closeBtn,
  );

  // --- Find-only body ---
  const inp = h('input', {
    type: 'text', class: 'pf-find-inp', placeholder: t('findPlaceholder'), 'data-testid': 'find-input',
  });
  const countEl = h('span', { class: 'pf-find-cnt', 'data-testid': 'find-count' }, '0 / 0');
  const prevBtn = h('button', {
    type: 'button', class: 'pf-find-btn', title: t('findPrev'), 'data-testid': 'find-prev',
    onclick: () => onStep && onStep(-1),
    html: icon('up', 'icon icon-xs'),
  });
  const nextBtn = h('button', {
    type: 'button', class: 'pf-find-btn', title: t('findNext'), 'data-testid': 'find-next',
    onclick: () => onStep && onStep(1),
    html: icon('down', 'icon icon-xs'),
  });
  const findRow = h('div', { class: 'pf-find-row', 'data-testid': 'find-mode-row' },
    h('span', { class: 'pf-find-ico', html: icon('search', 'icon icon-xs') }),
    inp,
    countEl,
    prevBtn,
    nextBtn,
  );

  // --- Replace body ("Aranan", "Yeni değer", "Değiştir", "Tümünü Değiştir", "Sonrakini Bul (Enter)", "İptal") ---
  const repQueryInp = h('input', {
    type: 'text', class: 'pf-find-inp pf-rep-inp', placeholder: t('findPlaceholder'), 'data-testid': 'replace-search-input',
  });
  const repValInp = h('input', {
    type: 'text', class: 'pf-find-inp pf-rep-inp', 'data-testid': 'replace-value-input',
  });
  const repCountEl = h('span', { class: 'pf-find-cnt', 'data-testid': 'replace-count' }, '0 / 0');

  const btnReplaceOne = h('button', {
    type: 'button', class: 'pf-rep-btn', 'data-testid': 'replace-one-btn',
    onclick: () => onReplace && onReplace(repQueryInp.value, repValInp.value),
  }, t('findReplaceOne'));
  const btnReplaceAll = h('button', {
    type: 'button', class: 'pf-rep-btn', 'data-testid': 'replace-all-btn',
    onclick: () => onReplaceAll && onReplaceAll(repQueryInp.value, repValInp.value),
  }, t('findReplaceAll'));
  const btnFindNext = h('button', {
    type: 'button', class: 'pf-rep-btn pf-rep-next', 'data-testid': 'replace-next-btn',
    onclick: () => onStep && onStep(1),
  }, h('span', {}, t('findNextBtn')), h('small', { class: 'pf-rep-sub' }, t('findNextEnterSub')));
  const btnCancel = h('button', {
    type: 'button', class: 'pf-rep-btn', 'data-testid': 'replace-cancel-btn',
    onclick: () => onClose && onClose(),
  }, t('cancel'));

  const replacePane = h('div', { class: 'pf-rep-pane', hidden: true, 'data-testid': 'replace-mode-pane' },
    h('label', { class: 'pf-rep-field' },
      h('span', { class: 'pf-rep-lab' }, t('findSearchLabel')),
      repQueryInp,
      repCountEl),
    h('label', { class: 'pf-rep-field' },
      h('span', { class: 'pf-rep-lab' }, t('findReplaceLabel')),
      repValInp),
    h('div', { class: 'pf-rep-acts' }, btnReplaceOne, btnReplaceAll, btnFindNext, btnCancel),
  );

  const el = h('div', { class: 'pf-find-bar pf-find-tabbed', role: 'search', 'data-testid': 'find-bar' },
    head,
    findRow,
    replacePane,
  );

  function setMode(next) {
    mode = next === 'replace' ? 'replace' : 'find';
    tabFind.classList.toggle('on', mode === 'find');
    tabReplace.classList.toggle('on', mode === 'replace');
    findRow.hidden = mode !== 'find';
    replacePane.hidden = mode !== 'replace';
    if (mode === 'replace') {
      if (inp.value && !repQueryInp.value) repQueryInp.value = inp.value;
      repQueryInp.focus();
      repQueryInp.select();
    } else {
      if (repQueryInp.value && !inp.value) inp.value = repQueryInp.value;
      inp.focus();
      inp.select();
    }
  }

  const syncInputs = (from, to) => {
    to.value = from.value;
    onQuery && onQuery(from.value);
  };
  inp.addEventListener('input', () => syncInputs(inp, repQueryInp));
  repQueryInp.addEventListener('input', () => syncInputs(repQueryInp, inp));

  // Enter always triggers Find Next (never replaces accidentally)
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose && onClose(); return; }
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onStep && onStep(e.shiftKey ? -1 : 1); }
  };
  inp.addEventListener('keydown', onKeyDown);
  repQueryInp.addEventListener('keydown', onKeyDown);
  repValInp.addEventListener('keydown', onKeyDown);

  return {
    el,
    input: inp,
    setMode,
    focus() { const target = mode === 'replace' ? repQueryInp : inp; target.focus(); target.select(); },
    setStatus(activeIdx, total) {
      const has = total > 0;
      const txt = has ? `${activeIdx + 1} / ${total}` : '0 / 0';
      countEl.textContent = txt;
      repCountEl.textContent = txt;
      prevBtn.disabled = !has;
      nextBtn.disabled = !has;
      btnReplaceOne.disabled = !has;
      btnReplaceAll.disabled = !has;
      btnFindNext.disabled = !has;
    },
    destroy() { el.remove(); },
  };
}

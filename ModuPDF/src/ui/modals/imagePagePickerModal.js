// Page-selection dialog for saving 16+ page PDFs as PNG/JPG images.
// Mobile-first (bottom-sheet style on body.mobile-ui, centered modal on PC).
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { openModal } from '../common/modal.js';

export const IMAGE_PICKER_THRESHOLD = 16;

// Parses user input such as '1, 3-5, 8' or '5-3' into a sorted unique 1-based array.
export function parsePageRangeInput(raw, totalPages) {
  const max = Math.max(1, Math.trunc(Number(totalPages) || 1));
  const text = String(raw || '').trim();
  if (!text) return { ok: false, errorKey: 'imgPickRangeEmpty' };
  const parts = text.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { ok: false, errorKey: 'imgPickRangeEmpty' };
  const out = new Set();
  for (const part of parts) {
    const normalized = part.replace(/[–—]/g, '-');
    if (/^\d+$/.test(normalized)) {
      const n = Number(normalized);
      if (n < 1 || n > max) return { ok: false, errorKey: 'imgPickRangeInvalid' };
      out.add(n);
    } else if (/^\d+\s*-\s*\d+$/.test(normalized)) {
      const [aStr, bStr] = normalized.split('-');
      const a = Number(aStr.trim());
      const b = Number(bStr.trim());
      if (a < 1 || a > max || b < 1 || b > max) return { ok: false, errorKey: 'imgPickRangeInvalid' };
      const lo = Math.min(a, b), hi = Math.max(a, b);
      for (let k = lo; k <= hi; k++) out.add(k);
    } else {
      return { ok: false, errorKey: 'imgPickRangeInvalid' };
    }
  }
  const pages = [...out].sort((a, b) => a - b);
  if (!pages.length) return { ok: false, errorKey: 'imgPickRangeEmpty' };
  return { ok: true, pages };
}

export function openImagePagePickerModal({ totalPages, currentPage = 1, type = 'jpg' }) {
  const total = Math.max(1, Math.trunc(Number(totalPages) || 1));
  const cur = Math.max(1, Math.min(total, Math.trunc(Number(currentPage) || 1)));
  return new Promise((resolve) => {
    let settled = false;
    let mode = 'all'; // 'all' | 'current' | 'range'
    const finish = (pages) => {
      if (settled) return;
      settled = true;
      try { m.close(); } catch { /* ignore */ }
      resolve(pages);
    };

    const rangeInput = h('input', {
      type: 'text',
      class: 'img-pick-range-inp',
      'data-testid': 'img-pick-range-input',
      placeholder: t('imgPickRangePlaceholder'),
      inputmode: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    const rangeHint = h('div', { class: 'img-pick-range-hint', 'data-testid': 'img-pick-range-hint' });
    const saveBtn = h('button', {
      type: 'button',
      class: 'btn primary',
      'data-testid': 'img-pick-confirm',
    }, t('imgPickSaveBtn'));

    const cards = new Map();
    const mkOption = (key, title, sub, extra = null) => {
      const radio = h('input', { type: 'radio', name: 'img-pick-mode', value: key, checked: key === mode });
      const card = h('label', {
        class: 'img-pick-card' + (key === mode ? ' on' : ''),
        'data-testid': 'img-pick-opt-' + key,
      },
        h('span', { class: 'img-pick-card-head' },
          radio,
          h('span', { class: 'img-pick-card-title' }, title),
          sub ? h('span', { class: 'img-pick-card-sub' }, sub) : null,
        ),
        extra,
      );
      radio.addEventListener('change', () => {
        if (radio.checked) setMode(key);
      });
      cards.set(key, { card, radio });
      return card;
    };

    const syncValidation = () => {
      if (mode !== 'range') {
        rangeHint.textContent = '';
        rangeHint.classList.remove('err');
        saveBtn.disabled = false;
        return;
      }
      const parsed = parsePageRangeInput(rangeInput.value, total);
      if (parsed.ok) {
        rangeHint.textContent = t('imgPickRangeCount').replace('{n}', String(parsed.pages.length));
        rangeHint.classList.remove('err');
        saveBtn.disabled = false;
      } else {
        rangeHint.textContent = t(parsed.errorKey).replace('{max}', String(total));
        rangeHint.classList.add('err');
        saveBtn.disabled = true;
      }
    };

    const setMode = (next) => {
      mode = next;
      for (const [k, rec] of cards) {
        rec.radio.checked = k === mode;
        rec.card.classList.toggle('on', k === mode);
      }
      syncValidation();
    };

    rangeInput.addEventListener('focus', () => { if (mode !== 'range') setMode('range'); });
    rangeInput.addEventListener('input', () => { if (mode !== 'range') setMode('range'); else syncValidation(); });
    rangeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !saveBtn.disabled) {
        e.preventDefault();
        saveBtn.click();
      }
    });

    saveBtn.onclick = () => {
      if (mode === 'all') {
        finish(Array.from({ length: total }, (_, i) => i + 1));
      } else if (mode === 'current') {
        finish([cur]);
      } else {
        const parsed = parsePageRangeInput(rangeInput.value, total);
        if (!parsed.ok) { syncValidation(); return; }
        finish(parsed.pages);
      }
    };

    const body = h('div', { class: 'modal-body img-pick-body', 'data-testid': 'img-pick-modal' },
      mkOption('all', t('imgPickAll'), t('imgPickAllSub').replace('{n}', String(total))),
      mkOption('current', t('imgPickCurrent'), t('imgPickCurrentSub').replace('{p}', String(cur))),
      mkOption('range', t('imgPickRange'), '', h('div', { class: 'img-pick-range-wrap' }, rangeInput, rangeHint)),
      h('div', { class: 'img-pick-note', 'data-testid': 'img-pick-gallery-note' }, t('imgPickGalleryNote')),
    );

    const foot = h('div', { class: 'modal-foot img-pick-foot' },
      h('div', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn', 'data-testid': 'img-pick-cancel', onclick: () => finish(null) }, t('cancel')),
      saveBtn,
    );

    const fmtLabel = String(type || 'jpg').toUpperCase();
    const m = openModal({
      title: t('imgPickTitle') + ' (' + fmtLabel + ')',
      body,
      foot,
      cls: 'img-pick-modal',
      closeOnBackdrop: true,
      onClose: () => finish(null),
    });
    syncValidation();
  });
}

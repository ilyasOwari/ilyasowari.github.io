// Floating top-right live progress bar panel for background conversions (e.g., Word vector prep).
import { h } from './dom.js';

export function createProgressPanel({ title = '', label = '', cancelLabel = null, onCancel = null } = {}) {
  if (typeof document === 'undefined' || !document.body) {
    return { update() {}, isCancelled: () => false, close() {} };
  }
  let cancelled = false;
  const titleEl = h('span', { class: 'pf-pp-title' }, title);
  const pctEl = h('span', { class: 'pf-pp-pct' }, '%0');
  const labelEl = h('div', { class: 'pf-pp-label' }, label);
  const fillEl = h('div', { class: 'pf-pp-fill', style: { width: '0%' } });
  const barEl = h('div', { class: 'pf-pp-bar' }, fillEl);
  const cancelBtn = (cancelLabel && typeof onCancel === 'function')
    ? h('button', {
      type: 'button',
      class: 'btn sm pf-pp-cancel',
      onclick: () => {
        cancelled = true;
        cancelBtn.disabled = true;
        onCancel();
      },
    }, cancelLabel)
    : null;
  const el = h('div', { class: 'pf-pp-panel', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'pf-pp-head' }, titleEl, pctEl),
    barEl,
    h('div', { class: 'pf-pp-foot' }, labelEl, cancelBtn),
  );
  document.body.append(el);

  return {
    update(pct, nextLabel) {
      const p = Math.max(0, Math.min(100, Math.round(pct || 0)));
      pctEl.textContent = `%${p}`;
      fillEl.style.width = `${p}%`;
      if (nextLabel != null) labelEl.textContent = nextLabel;
    },
    isCancelled: () => cancelled,
    close() {
      if (el && el.parentNode) el.remove();
    },
  };
}

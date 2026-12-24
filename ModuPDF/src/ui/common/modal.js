// Modal dialogs. closeOnBackdrop=false for editors (close only via buttons).
import { h } from './dom.js';
import { icon } from '../../../assets/icons/icons.js';

const TONE_ICONS = {
  danger: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>',
  warn: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 8v4.5M12 16h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v5M12 8h.01"/></svg>',
};

export function openModal({ title, body, foot, cls = '', tone = null, closeOnBackdrop = false, onClose, closeButton = true, onEscape = null }) {
  const root = document.getElementById('overlay-root');
  const toneCls = tone && TONE_ICONS[tone] ? `pf-confirm is-${tone}` : '';
  const head = h('div', { class: 'modal-head' },
    ...(toneCls ? [h('span', { class: 'pf-confirm-ico', html: TONE_ICONS[tone] })] : []),
    h('div', { class: 'grow' }, title),
  );
  const modalCls = ['modal', cls, toneCls].filter(Boolean).join(' ');
  const modal = h('div', { class: modalCls, role: 'dialog', 'aria-modal': 'true' }, head, body, foot);
  const back = h('div', { class: 'modal-back' }, modal);
  const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); if (onClose) onClose(v); };
  if (closeButton) head.append(h('button', { class: 'rb-icon', 'aria-label': 'close', onclick: () => close(null), html: icon('close') }));
  if (closeOnBackdrop) back.addEventListener('pointerdown', (e) => { if (e.target === back) close(null); });
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    if (root.lastElementChild !== back) return;
    if (typeof onEscape === 'function') { onEscape(e, close); return; }
    if (closeOnBackdrop) { e.stopPropagation(); close(null); }
  };
  document.addEventListener('keydown', onKey, true);
  root.append(back);
  return { modal, close, back };
}

let loadingEl;
let loadingCancelFn = null;
export function showLoading(text, opts = {}) {
  if (!loadingEl) {
    const cancelBtn = h('button', {
      type: 'button',
      class: 'btn danger lcancel',
      hidden: true,
      onclick: () => { if (loadingCancelFn) loadingCancelFn(); },
    });
    loadingEl = h('div', { class: 'loading' }, h('div', { class: 'box' }, h('div', { class: 'spinner' }), h('span', { class: 'ltxt' }), cancelBtn));
  }
  loadingEl.querySelector('.ltxt').textContent = text;
  const cancelBtn = loadingEl.querySelector('.lcancel');
  if (opts && typeof opts.onCancel === 'function') {
    loadingCancelFn = opts.onCancel;
    cancelBtn.textContent = opts.cancelLabel || 'Durdur';
    cancelBtn.hidden = false;
  } else {
    loadingCancelFn = null;
    cancelBtn.hidden = true;
  }
  if (!loadingEl.isConnected) document.body.append(loadingEl);
}
export function hideLoading() {
  loadingCancelFn = null;
  if (loadingEl) {
    const btn = loadingEl.querySelector('.lcancel');
    if (btn) btn.hidden = true;
    loadingEl.remove();
  }
}

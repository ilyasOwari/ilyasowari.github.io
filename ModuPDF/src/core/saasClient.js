// SaaS session & quota bridge. Completely inactive in local/offline desktop mode
// (returns true immediately with zero network calls unless window.__PF_SAAS__.enabled === true).
import { h } from '../ui/common/dom.js';
import { t } from '../i18n/i18n.js';
import { openModal } from '../ui/common/modal.js';
import { toast } from '../ui/common/toast.js';

let currentSession = null;

export function isSaasMode() {
  return typeof window !== 'undefined' && !!(window.__PF_SAAS__ && window.__PF_SAAS__.enabled);
}

export function getSaasSession() {
  return currentSession;
}

export function setSaasSession(s) {
  currentSession = s || null;
  if (typeof window !== 'undefined') window.__PF_SAAS_SESSION__ = currentSession;
  return currentSession;
}

async function apiJson(url, opts = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { ok: res.ok, status: res.status, data };
}

export async function refreshSaasSession() {
  if (!isSaasMode()) return null;
  const r = await apiJson('/api/saas/session', { method: 'GET' });
  if (r.ok && r.data) {
    setSaasSession(r.data);
    return r.data;
  }
  return null;
}

export function openSaasLoginModal({ app, dismissible = false } = {}) {
  return new Promise((resolve) => {
    const inp = h('input', {
      type: 'password', autocomplete: 'off', placeholder: t('saasKeyPlaceholder'),
      'data-testid': 'saas-key-inp',
    });
    const err = h('div', { class: 'err' });
    const ok = h('button', { class: 'btn primary', 'data-testid': 'saas-login-btn' }, t('saasLoginBtn'));
    const body = h('div', { class: 'modal-body', style: { width: '380px' } },
      h('div', { class: 'field' }, h('label', {}, t('saasKeyLabel')), inp),
      err);
    const footChildren = [h('div', { class: 'grow' })];
    if (dismissible) footChildren.push(h('button', { class: 'btn', onclick: () => m.close(null) }, t('cancel')));
    footChildren.push(ok);
    const foot = h('div', { class: 'modal-foot' }, ...footChildren);
    let done = false;
    const m = openModal({
      title: t('saasLoginTitle'), body, foot,
      closeOnBackdrop: dismissible, closeButton: dismissible,
      onClose: () => { if (!done) resolve(null); },
    });
    const submit = async () => {
      const key = inp.value.trim();
      if (!key) { err.textContent = t('saasInvalidKey'); inp.focus(); return; }
      ok.disabled = true;
      const r = await apiJson('/api/saas/login', { method: 'POST', body: JSON.stringify({ key }) }).catch(() => ({ ok: false, status: 500 }));
      ok.disabled = false;
      if (!r.ok || !r.data || !r.data.authenticated) {
        err.textContent = t('saasInvalidKey');
        inp.focus(); inp.select();
        return;
      }
      setSaasSession(r.data);
      if (app && app.updateStatus) app.updateStatus();
      done = true; m.close(r.data); resolve(r.data);
    };
    ok.onclick = submit;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    setTimeout(() => inp.focus(), 30);
  });
}

export async function initSaas(app) {
  if (!isSaasMode()) return null;
  const s = await refreshSaasSession().catch(() => null);
  if (s && s.requireAuth && !s.authenticated) {
    await openSaasLoginModal({ app, dismissible: false });
  }
  if (app && app.updateStatus) app.updateStatus();
  return getSaasSession();
}

export async function logoutSaas(app) {
  if (!isSaasMode()) return;
  await apiJson('/api/saas/logout', { method: 'POST', body: '{}' }).catch(() => null);
  const s = await refreshSaasSession().catch(() => null);
  if (app && app.updateStatus) app.updateStatus();
  if (s && s.requireAuth && !s.authenticated) {
    await openSaasLoginModal({ app, dismissible: false });
  }
}

export async function authorizeSaasAction(app, action) {
  if (!isSaasMode()) return true;
  const r = await apiJson('/api/saas/authorize-action', {
    method: 'POST',
    body: JSON.stringify({ action }),
  }).catch(() => ({ ok: false, status: 0, data: null }));
  if (r.ok && r.data && r.data.allowed) {
    if (r.data.session) setSaasSession(r.data.session);
    if (app && app.updateStatus) app.updateStatus();
    return true;
  }
  if (r.status === 401) {
    const s = await openSaasLoginModal({ app, dismissible: true });
    if (!s) return false;
    return authorizeSaasAction(app, action);
  }
  if (r.status === 403) { toast(t('saasFeatureLocked'), { error: true }); return false; }
  if (r.status === 429) { toast(t('saasQuotaExceeded'), { error: true }); return false; }
  return false;
}

export function renderSaasStatusBadge(app) {
  if (!isSaasMode() || !currentSession) return null;
  const plan = String(currentSession.plan || 'free').toUpperCase();
  const rem = currentSession.remaining ? `${t('saasRemaining')} ${currentSession.remaining.export}/${currentSession.remaining.ocr}` : '';
  const btn = h('button', {
    type: 'button',
    class: 'btn',
    style: { height: '20px', padding: '0 8px', fontSize: '11px', marginLeft: '6px' },
    onclick: () => (currentSession.authenticated ? logoutSaas(app) : openSaasLoginModal({ app, dismissible: true })),
  }, `${plan}${rem ? ' · ' + rem : ''}`);
  return btn;
}

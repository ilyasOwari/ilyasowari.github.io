// PWA standalone safe-area detection & lightweight Service Worker registration.
import { APP_ASSET_V } from '../core/appVersion.js';

export function isStandalonePwa(win = typeof window !== 'undefined' ? window : null, nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!win) return false;
  try {
    if (nav && nav.standalone === true) return true;
    if (win.matchMedia && win.matchMedia('(display-mode: standalone)').matches) return true;
  } catch { /* ignore */ }
  return false;
}

export function canRegisterSw(loc = typeof location !== 'undefined' ? location : null, nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!loc || !nav || !('serviceWorker' in nav)) return false;
  const proto = String(loc.protocol || '');
  const host = String(loc.hostname || '');
  if (proto === 'https:') return true;
  if (proto === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]')) return true;
  return false;
}

let inited = false;
export function initPwa() {
  if (inited || typeof window === 'undefined' || typeof document === 'undefined') return;
  inited = true;

  const syncStandalone = () => {
    try {
      if (document.body) document.body.classList.toggle('pwa-standalone', isStandalonePwa());
    } catch { /* ignore */ }
  };
  syncStandalone();
  try {
    const mq = window.matchMedia && window.matchMedia('(display-mode: standalone)');
    if (mq && mq.addEventListener) mq.addEventListener('change', syncStandalone);
  } catch { /* ignore */ }

  if (!canRegisterSw()) return;
  const reg = () => {
    try {
      navigator.serviceWorker.register(`./sw.js?v=${APP_ASSET_V}`, { scope: './' }).then((r) => { if (r && typeof r.update === 'function') r.update().catch(() => {}); }).catch(() => {});
    } catch { /* ignore */ }
  };
  if (document.readyState === 'complete') reg();
  else window.addEventListener('load', reg, { once: true });
}

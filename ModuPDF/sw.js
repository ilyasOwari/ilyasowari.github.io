// ModuPDF Service Worker — Network-First (no-store) shell with offline fallback + safe COOP/COEP (iOS PWA safe).
const APP_VERSION = 'v1.03';
const CACHE_NAME = 'modupdf-shell-' + APP_VERSION;
let coepCredentialless = true;

function shouldSkip(req, url) {
  if (!req || req.method !== 'GET') return true;
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return true;
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.includes('/__pdfflow')) return true;
  // Never intercept PDFs or heavy binary models — avoids iOS WebKit PWA stream aborts.
  if (/\.(?:pdf|wasm|onnx|bin)$/i.test(url.pathname)) return true;
  return false;
}

function isCacheableShell(req, url) {
  if (req.mode === 'navigate') return true;
  return /\.(?:html|js|mjs|css|svg|png|json|woff2|ttf)$/i.test(url.pathname);
}

function needsIsolationHeaders(req) {
  return req.mode === 'navigate' || req.destination === 'document' || req.destination === 'worker' || req.destination === 'sharedworker';
}

function withIsolationHeaders(req, response) {
  if (!needsIsolationHeaders(req)) return response;
  if (!response || response.status === 0 || response.type === 'opaque') return response;
  try {
    const headers = new Headers(response.headers);
    if (!headers.has('Cross-Origin-Opener-Policy')) {
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    }
    if (!headers.has('Cross-Origin-Embedder-Policy')) {
      headers.set('Cross-Origin-Embedder-Policy', coepCredentialless ? 'credentialless' : 'require-corp');
    }
    if (!coepCredentialless && !headers.has('Cross-Origin-Resource-Policy')) {
      headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return response;
  }
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (ev) => {
  if (!ev.data) return;
  if (ev.data.type === 'coepCredentialless') {
    coepCredentialless = !!ev.data.value;
  } else if (ev.data.type === 'deregister') {
    self.registration.unregister().then(() => self.clients.matchAll()).then((clients) => {
      clients.forEach((c) => c.navigate(c.url));
    });
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (shouldSkip(req, url)) return;

  const cacheable = isCacheableShell(req, url);
  event.respondWith((async () => {
    try {
      let netRes;
      if (cacheable) {
        netRes = req.mode === 'navigate'
          ? await fetch(req.url, { cache: 'no-store', credentials: 'same-origin' })
          : await fetch(req, { cache: 'no-store' });
      } else {
        netRes = await fetch(req);
      }
      if (cacheable && netRes && netRes.ok && netRes.type === 'basic') {
        const clone = netRes.clone();
        caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
      }
      return withIsolationHeaders(req, netRes);
    } catch {
      const cached = await caches.match(req);
      if (cached) return withIsolationHeaders(req, cached);
      if (req.mode === 'navigate') {
        const fallback = await caches.match('./index.html') || await caches.match('./');
        if (fallback) return withIsolationHeaders(req, fallback);
      }
      throw new Error('offline');
    }
  })());
});

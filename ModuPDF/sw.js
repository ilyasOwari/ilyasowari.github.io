// ModuPDF Service Worker — Resilient Shell (Network-First HTML + Cache-First versioned assets on prod,
// Network-First on localhost) + precache + safe COOP/COEP + iOS WebKit PWA wake-up hardening.
const APP_VERSION = 'v1.11';
const ASSET_V = APP_VERSION.replace(/^v/, '');
const CACHE_NAME = 'modupdf-shell-' + APP_VERSION;
const IS_LOCALHOST = /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(self.location.hostname || '');
const NAV_NET_TIMEOUT_MS = 4500;
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './favicon.svg',
  `./app.min.css?v=${ASSET_V}`,
  `./app.min.js?v=${ASSET_V}`,
  './storyPixelWorker.min.js',
  `./saas-config.js?v=${ASSET_V}`,
  './assets/fonts/manifest.json',
  './assets/fonts/Carlito-Regular.ttf',
  './assets/fonts/Carlito-Bold.ttf',
  './assets/fonts/LiberationSans-Regular.ttf',
  './assets/fonts/LiberationSans-Bold.ttf',
];
let coepCredentialless = true;

function shouldSkip(req, url) {
  if (!req || req.method !== 'GET') return true;
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return true;
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.includes('/__pdfflow')) return true;
  // Emergency bypass used by index.html self-healing retry so a wedged SW can never block app boot.
  if (url.searchParams.has('_nocache')) return true;
  // Never intercept PDFs, heavy binary models, or pdf.js module worker — avoids iOS WebKit SW ReadableStream module-worker failures.
  if (/\.(?:pdf|wasm|onnx|bin)$/i.test(url.pathname)) return true;
  if (/\/pdf\.worker(?:\.min)?\.m?js$/i.test(url.pathname)) return true;
  return false;
}

function isCacheableShell(req, url) {
  if (req.mode === 'navigate') return true;
  return /\.(?:html|js|mjs|css|svg|png|json|woff2|ttf)$/i.test(url.pathname);
}

function isValidAssetResponse(res, url) {
  if (!res || !res.ok) return false;
  if (res.type !== 'basic' && res.type !== 'default') return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const isCodeAsset = /\.(?:js|mjs|css|json)$/i.test(url.pathname);
  if (isCodeAsset && ct.includes('text/html')) return false;
  return true;
}

function isVersionedImmutableAsset(req, url) {
  if (IS_LOCALHOST || req.mode === 'navigate') return false;
  if (url.searchParams.get('v') === ASSET_V && /\.(?:js|mjs|css)$/i.test(url.pathname)) return true;
  if (url.pathname.includes('/assets/fonts/') && /\.(?:json|ttf|woff2)$/i.test(url.pathname)) return true;
  if (/\.(?:woff2|ttf|svg|png)$/i.test(url.pathname)) return true;
  return false;
}

function needsIsolationHeaders(req) {
  return req.mode === 'navigate' || req.destination === 'document' || req.destination === 'worker' || req.destination === 'sharedworker';
}

function withIsolationHeaders(req, response) {
  if (!needsIsolationHeaders(req)) return response;
  if (!response || response.status === 0 || response.type === 'opaque') return response;
  if (response.headers.has('Cross-Origin-Opener-Policy') && response.headers.has('Cross-Origin-Embedder-Policy')) return response;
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

async function matchCached(req, url) {
  try {
    const cache = await caches.open(CACHE_NAME);
    const hit = (await cache.match(url.href)) || (await cache.match(req));
    if (hit) return hit;
  } catch { /* ignore */ }
  return (await caches.match(url.href)) || (await caches.match(req));
}

function fetchWithTimeout(urlStr, init, ms) {
  if (!(ms > 0)) return fetch(urlStr, init);
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; reject(new Error('timeout')); }
    }, ms);
    fetch(urlStr, init).then(
      (res) => { if (!settled) { settled = true; clearTimeout(timer); resolve(res); } },
      (err) => { if (!settled) { settled = true; clearTimeout(timer); reject(err); } },
    );
  });
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  if (IS_LOCALHOST) return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      const scope = (self.registration && self.registration.scope) || self.location.href;
      await Promise.all(PRECACHE_URLS.map(async (rel) => {
        try {
          const abs = new URL(rel, scope);
          const res = await fetch(abs.href, { cache: 'no-store', credentials: 'same-origin' });
          if (isValidAssetResponse(res, abs)) await cache.put(abs.href, res.clone());
        } catch { /* optional file or offline during install */ }
      }));
    } catch { /* ignore */ }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME && k !== 'modupdf-fonts-v1').map((k) => caches.delete(k))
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
  const immutable = isVersionedImmutableAsset(req, url);

  event.respondWith((async () => {
    // 1. Production versioned JS/CSS/fonts/icons: Cache-First for instant, offline-safe mobile relaunch.
    if (immutable) {
      const cached = await matchCached(req, url);
      if (cached && isValidAssetResponse(cached, url)) {
        return withIsolationHeaders(req, cached);
      }
      try {
        const netRes = await fetch(url.href, { credentials: 'same-origin' });
        if (isValidAssetResponse(netRes, url)) {
          const clone = netRes.clone();
          caches.open(CACHE_NAME).then((c) => c.put(url.href, clone)).catch(() => {});
          return withIsolationHeaders(req, netRes);
        }
        if (cached) return withIsolationHeaders(req, cached);
        return withIsolationHeaders(req, netRes);
      } catch {
        if (cached) return withIsolationHeaders(req, cached);
        throw new Error('offline');
      }
    }

    // 2. Navigation (index.html) & unversioned/localhost assets: Network-First (no-store) with resilient cache fallback.
    const cached = cacheable ? await matchCached(req, url) : null;
    try {
      let netRes;
      if (cacheable) {
        const init = { cache: 'no-store', credentials: 'same-origin' };
        netRes = (req.mode === 'navigate' && cached)
          ? await fetchWithTimeout(url.href, init, NAV_NET_TIMEOUT_MS)
          : await fetch(url.href, init);
      } else {
        netRes = await fetch(req);
      }
      if (cacheable && isValidAssetResponse(netRes, url)) {
        const clone = netRes.clone();
        caches.open(CACHE_NAME).then((c) => c.put(url.href, clone)).catch(() => {});
        return withIsolationHeaders(req, netRes);
      }
      // Never hand a 502/503/HTML-error response to a JS/CSS asset when a valid cached copy exists.
      if (cached && isValidAssetResponse(cached, url)) {
        return withIsolationHeaders(req, cached);
      }
      return withIsolationHeaders(req, netRes);
    } catch {
      if (cached && isValidAssetResponse(cached, url)) return withIsolationHeaders(req, cached);
      if (req.mode === 'navigate') {
        const scope = (self.registration && self.registration.scope) || self.location.href;
        const fallback = (await caches.match(new URL('./index.html', scope).href))
          || (await caches.match(new URL('./', scope).href))
          || (await caches.match('./index.html'))
          || (await caches.match('./'));
        if (fallback) return withIsolationHeaders(req, fallback);
      }
      throw new Error('offline');
    }
  })());
});

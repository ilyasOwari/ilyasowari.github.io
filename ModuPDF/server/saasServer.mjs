// Production SaaS HTTP server: serves only minified `dist/`, sets COOP/COEP/CSP headers,
// and exposes `/api/saas/*` endpoints for license verification and quota control.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { SaasAuthStore, parseCookies } from './saasAuth.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.ttf': 'font/ttf',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream',
  '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.wasm']);

const SEC_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' data: blob:;",
};

function readJsonBody(req, maxBytes = 16384) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > maxBytes) { req.destroy(); resolve(null); }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { resolve(null); }
    });
    req.on('error', () => resolve(null));
  });
}

function sendJson(res, status, obj, extraHeaders = {}) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC_HEADERS, ...extraHeaders });
  res.end(payload);
}

function resolveDistFile(distDir, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0].split('#')[0]); } catch { return null; }
  if (p.includes('\0') || p.includes('..')) return null;
  if (p === '/' || p === '') p = '/index.html';
  if (p === '/favicon.ico') p = '/favicon.svg';
  const full = path.resolve(distDir, '.' + path.posix.normalize('/' + p.replace(/\\/g, '/')));
  const rel = path.relative(distDir, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (rel.split(path.sep).some((s) => s.startsWith('.'))) return null;
  return full;
}

export function createSaasServer({
  distDir = path.join(ROOT, 'dist'),
  auth = null,
  cookieSecure = process.env.NODE_ENV === 'production',
} = {}) {
  const store = auth || new SaasAuthStore({ requireAuth: process.env.SAAS_REQUIRE_AUTH !== 'false' });

  return http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
    const cookies = parseCookies(req.headers.cookie);
    const claims = store.verifyToken(cookies.pf_session);

    if (urlPath === '/api/saas/session' && req.method === 'GET') {
      return sendJson(res, 200, store.sessionInfo(claims, ip));
    }
    if (urlPath === '/api/saas/login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const resAuth = store.authenticate(body && body.key, ip);
      if (!resAuth.ok) return sendJson(res, resAuth.status, { authenticated: false, error: resAuth.error });
      const cookie = `pf_session=${encodeURIComponent(resAuth.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${store.tokenTtlSec}${cookieSecure ? '; Secure' : ''}`;
      return sendJson(res, 200, resAuth.session, { 'Set-Cookie': cookie });
    }
    if (urlPath === '/api/saas/logout' && req.method === 'POST') {
      const clear = 'pf_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
      return sendJson(res, 200, store.sessionInfo(null, ip), { 'Set-Cookie': clear });
    }
    if (urlPath === '/api/saas/authorize-action' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const act = body && typeof body.action === 'string' ? body.action : 'export_pdf';
      const check = store.authorizeAction(claims, ip, act);
      return sendJson(res, check.status, check);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, SEC_HEADERS); res.end(); return;
    }

    // Dynamic SaaS config injected cleanly so standalone `dist/` still works offline
    if (urlPath === '/saas-config.js') {
      const js = 'window.__PF_SAAS__={enabled:true};';
      res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store', ...SEC_HEADERS });
      res.end(js);
      return;
    }

    const full = resolveDistFile(distDir, req.url || '/');
    if (!full) { res.writeHead(403, SEC_HEADERS); res.end('Forbidden'); return; }
    fs.stat(full, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, SEC_HEADERS); res.end('Not found'); return; }
      const ext = path.extname(full).toLowerCase();
      const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
      const isImmutable = ext === '.wasm' || ext === '.onnx' || ext === '.gz' || ext === '.ttf';
      const cacheCtrl = isImmutable ? 'public, max-age=604800' : 'no-cache';
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': cacheCtrl, ...SEC_HEADERS });
        res.end(); return;
      }
      const acceptGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || '')) && COMPRESSIBLE.has(ext) && st.size > 1024;
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': cacheCtrl,
        ETag: etag,
        ...SEC_HEADERS,
        ...(acceptGzip ? { 'Content-Encoding': 'gzip' } : { 'Content-Length': st.size }),
      };
      res.writeHead(200, headers);
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fs.createReadStream(full);
      if (acceptGzip) stream.pipe(zlib.createGzip()).pipe(res);
      else stream.pipe(res);
    });
  });
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || '0.0.0.0';
  const srv = createSaasServer();
  srv.listen(port, host, () => {
    console.log(`ModuPDF SaaS server listening on http://${host}:${port}/`);
  });
}

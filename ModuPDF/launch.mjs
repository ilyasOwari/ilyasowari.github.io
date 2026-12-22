// ModuPDF — İlyas S. KATIRCI — local launcher. Serves this folder on 127.0.0.1 only
// and opens the browser. Works fully offline.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const BASE_PORT = 4173;
const VERSION = '1.0';
// identifies THIS copy (version + folder): an already running window of another
// copy / older version is never reused, so the browser always gets these files
const BUILD_ID = `${VERSION}:${createHash('sha1').update(ROOT).digest('hex').slice(0, 12)}`;
const MAX_PORT = BASE_PORT + 20;
// ports browsers refuse to open (fetch spec "bad ports") inside our range
const BROWSER_BLOCKED = new Set([4190]);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream',
  '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
};

function resolveSafe(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0].split('#')[0]); } catch { return null; }
  if (p.includes('\0')) return null;
  if (p === '/' || p === '') p = '/index.html';
  if (p === '/favicon.ico') p = '/favicon.svg';
  const full = path.resolve(ROOT, '.' + path.posix.normalize('/' + p.replace(/\\/g, '/')));
  const rel = path.relative(ROOT, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  // never serve the launcher scripts or dot-files
  if (rel.split(path.sep).some((s) => s.startsWith('.'))) return null;
  return full;
}

let SERVER_PORT = 0;
// only answer requests addressed to this machine (blocks DNS-rebinding pages)
function hostOk(req) {
  const h = String(req.headers.host || '').toLowerCase();
  return h === `127.0.0.1:${SERVER_PORT}` || h === `localhost:${SERVER_PORT}`;
}
// cross-origin isolation: lets the OCR engine (onnxruntime-web) use several
// CPU threads. Everything is served from this same origin, so nothing breaks.
const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

function serve(req, res) {
  if (!hostOk(req)) { res.writeHead(403); res.end('Forbidden'); return; }
  const url = (req.url || '/').split('?')[0];
  // identity: lets a second launch recognise an already running ModuPDF
  if (url === '/__pdfflow') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-PDFFlow-Build': BUILD_ID });
    res.end(JSON.stringify({ app: 'pdfflow', version: VERSION, build: BUILD_ID }));
    return;
  }
  // hand the port over to a newer / other copy that is being started (custom
  // header + no Origin: a web page cannot send this request)
  if (url === '/__pdfflow/quit' && req.method === 'POST' && req.headers['x-pdfflow-quit'] === '1' && !req.headers.origin) {
    res.writeHead(200); res.end('bye');
    console.log('\nBaşka bir ModuPDF kopyası açıldı, bu pencere kapatılıyor. / Another ModuPDF copy took over.');
    setTimeout(() => process.exit(0), 150);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  const full = resolveSafe(req.url || '/');
  if (!full) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    // big, never-edited files (OCR models, WASM runtimes): the browser may keep
    // them and only asks "still the same?" (ETag) - everything else: no-store
    const big = st.size > 4e6 && /\.(onnx|wasm|gz|traineddata)$/i.test(full);
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    if (big && req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache', ...ISOLATION }); res.end(); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size, 'Cache-Control': big ? 'no-cache' : 'no-store', ...(big ? { ETag: etag } : {}),
      'X-Content-Type-Options': 'nosniff', 'X-PDFFlow-Build': BUILD_ID, ...ISOLATION,
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(full).pipe(res);
  });
}

function request(port, path, { method = 'GET', headers = {}, timeout = 800 } = {}) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers, timeout }, (r) => {
      let body = '';
      r.setEncoding('utf8');
      r.on('data', (c) => { if (body.length < 4096) body += c; });
      r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, body }));
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.end();
  });
}
// what is listening on `port`? 'same' | 'pdfflow' (newer copy) | 'pdfflow-old' | 'other'
async function identify(port) {
  const r = await request(port, '/__pdfflow');
  if (r && r.status === 200) {
    try { const j = JSON.parse(r.body); if (j && j.app === 'pdfflow') return j.build === BUILD_ID ? 'same' : 'pdfflow'; } catch { /* */ }
  }
  const r2 = await request(port, '/index.html', { method: 'HEAD' });
  if (r2 && r2.headers['x-pdfflow-build']) return r2.headers['x-pdfflow-build'] === BUILD_ID ? 'same' : 'pdfflow-old';
  return 'other';
}
function openBrowser(url) {
  if (process.env.PDFFLOW_NO_BROWSER) return;
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}
function tryListen(server, port) {
  return new Promise((resolve) => {
    const onErr = (err) => { server.off('listening', onOk); resolve(err.code || 'ERR'); };
    const onOk = () => { server.off('error', onErr); resolve('ok'); };
    server.once('error', onErr);
    server.once('listening', onOk);
    server.listen(port, '127.0.0.1');
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFree(server, port, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    await sleep(500);
    if ((await tryListen(server, port)) === 'ok') return true;
  }
  return false;
}

async function start() {
  const port0 = Number(process.env.PDFFLOW_PORT) || BASE_PORT;
  const server = http.createServer(serve);
  let port = port0;
  let res = await tryListen(server, port);
  if (res === 'EADDRINUSE') {
    const who = await identify(port);
    if (who === 'same') {
      const url = `http://127.0.0.1:${port}/`;
      console.log(`ModuPDF (İlyas S. KATIRCI) zaten açık: ${url}`);
      openBrowser(url);
      setTimeout(() => process.exit(0), 300);
      return;
    }
    if (who === 'pdfflow') {
      // another (newer/other folder) copy: ask it to hand over the port
      await request(port, '/__pdfflow/quit', { method: 'POST', headers: { 'X-PDFFlow-Quit': '1' } });
      res = (await waitFree(server, port, 10)) ? 'ok' : 'EADDRINUSE';
    } else if (who === 'pdfflow-old') {
      console.log('');
      console.log(`Eski bir ModuPDF sürümü ${port} portunda açık.`);
      console.log('Lütfen onun siyah penceresini kapatın; bu pencere port boşalınca kendiliğinden devam eder...');
      console.log(`(An older ModuPDF is running on port ${port}. Close its window; this one continues automatically.)`);
      res = (await waitFree(server, port, 120)) ? 'ok' : 'EADDRINUSE';
    }
    if (res !== 'ok') {
      // a different program owns the port: run elsewhere, but say what that means
      for (port = port0 + 1; port <= MAX_PORT; port++) { if (BROWSER_BLOCKED.has(port)) continue; res = await tryListen(server, port); if (res === 'ok') break; }
      if (res === 'ok') {
        console.log('');
        console.log('UYARI: ' + port0 + ' portunu başka bir program kullanıyor; ModuPDF ' + port + ' portunda açıldı.');
        console.log('Bu portta, ' + port0 + ' portunda kaydedilmiş oturum (son belge, ayarlar) GÖRÜNMEZ.');
        console.log('Kayıtlı oturumunuza dönmek için ' + port0 + ' portunu kullanan programı kapatıp ModuPDF\'u yeniden başlatın.');
        console.log(`WARNING: port ${port0} is used by another program; ModuPDF runs on ${port}. Saved session data from port ${port0} is not visible here.`);
      }
    }
  }
  if (res !== 'ok') { console.error('Sunucu başlatılamadı / Could not start server:', res); process.exit(1); }
  SERVER_PORT = server.address().port;
  const url = `http://127.0.0.1:${SERVER_PORT}/`;
  console.log(`ModuPDF (İlyas S. KATIRCI) çalışıyor: ${url}`);
  console.log('Kapatmak için bu pencereyi kapatın.');
  openBrowser(url);
}
start();

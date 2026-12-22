import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { minifyJs, minifyCss } from '../tools/jsMinify.js';
import { buildDist } from '../tools/buildDist.mjs';
import { SaasAuthStore } from '../server/saasAuth.mjs';
import { createSaasServer } from '../server/saasServer.mjs';

test('jsMinify strips comments cleanly without corrupting strings, regexes, or template literals', () => {
  const sample = `
    // top comment
    const re = /foo\\/bar\\/*/gi;
    const url = "https://example.com//not-comment/*keep*/";
    /* multi
       line comment */
    const tpl = \`hello \${1 /* inline */ + 2} // kept\`;
    export const val = 42;
  `;
  const min = minifyJs(sample);
  assert.ok(!min.includes('top comment'));
  assert.ok(!min.includes('multi'));
  assert.ok(!min.includes('inline'));
  assert.ok(min.includes('https://example.com//not-comment/*keep*/'));
  assert.ok(min.includes('// kept'));
  assert.ok(min.includes('/foo\\/bar\\/*/gi'));

  const css = minifyCss('/* c */ .a { color: #fff; margin: 0; }');
  assert.equal(css, '.a{color:#fff;margin:0}');
});

test('buildDist compiles all ES modules into syntax-valid dist/app.min.js, paddleWorker.min.js & app.min.css without sourcemaps', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfflow-dist-'));
  try {
    const manifest = buildDist({ outDir: tmp, skipStatic: true, checkSyntax: true });
    assert.ok(manifest.appModules >= 150, 'tüm uygulama modülleri derlenmeli');
    assert.equal(manifest.workerModules, 1);

    const appJs = fs.readFileSync(path.join(tmp, 'app.min.js'), 'utf8');
    const html = fs.readFileSync(path.join(tmp, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(tmp, 'app.min.css'), 'utf8');

    assert.ok(!appJs.includes('sourceMappingURL'), 'kaynak haritası eklenmemeli');
    assert.ok(!appJs.includes("from './src/"), 'iç modül yolları gömülmüş olmalı');
    assert.ok(appJs.includes("'./vendor/pdf-lib.esm.min.js'"), 'vendor bağımlılıkları korunmalı');
    assert.ok(html.includes('app.min.js') && html.includes('app.min.css') && html.includes('saas-config.js'));
    assert.ok(css.includes('url("assets/fonts/Nunito-Regular.ttf")'), 'CSS font yolları dist köküne uyarlanmalı');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('SaasAuthStore handles HMAC token verification, tampering rejection, quota enforcement & rate limiting', () => {
  const auth = new SaasAuthStore({
    secret: 'test-secret-key',
    requireAuth: true,
    keys: {
      'FREE-KEY': { plan: 'free', label: 'Free User' },
      'PRO-KEY': { plan: 'pro', label: 'Pro User' },
    },
    maxFailedAttempts: 2,
  });

  const bad1 = auth.authenticate('WRONG', '1.2.3.4');
  assert.equal(bad1.ok, false);
  assert.equal(bad1.status, 401);
  auth.authenticate('WRONG-2', '1.2.3.4');
  const blocked = auth.authenticate('PRO-KEY', '1.2.3.4');
  assert.equal(blocked.status, 429, 'arka arkaya hatalı denemede hız sınırı uygulanmalı');

  const okFree = auth.authenticate('FREE-KEY', '9.9.9.9');
  assert.equal(okFree.ok, true);
  const claimsFree = auth.verifyToken(okFree.token);
  assert.equal(claimsFree.plan, 'free');

  // Kurcalanmış token reddedilmeli
  const tampered = okFree.token.slice(0, -4) + 'AAAA';
  assert.equal(auth.verifyToken(tampered), null);

  // Free planda DOCX yetkisi reddedilmeli (403)
  assert.equal(auth.authorizeAction(claimsFree, '9.9.9.9', 'export_docx').status, 403);

  // Free günlük 5 export kotası sonrası 429 vermeli
  for (let i = 0; i < 5; i++) {
    assert.equal(auth.authorizeAction(claimsFree, '9.9.9.9', 'export_pdf').allowed, true);
  }
  assert.equal(auth.authorizeAction(claimsFree, '9.9.9.9', 'export_pdf').status, 429);

  // Pro plan hem DOCX hem yüksek kota vermeli
  const okPro = auth.authenticate('PRO-KEY', '8.8.8.8');
  const claimsPro = auth.verifyToken(okPro.token);
  assert.equal(auth.authorizeAction(claimsPro, '8.8.8.8', 'export_docx').allowed, true);
});

test('createSaasServer serves dist only, sets COOP/COEP headers, blocks source traversal, and enforces login + quota over HTTP', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfflow-srv-'));
  buildDist({ outDir: tmp, skipStatic: true, checkSyntax: false });

  const auth = new SaasAuthStore({
    secret: 'http-test-secret',
    requireAuth: true,
    keys: { 'PASS-PRO-1': { plan: 'pro', label: 'Demo' } },
  });
  const srv = createSaasServer({ distDir: tmp, auth, cookieSecure: false });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1) Statik index.html ve COOP/COEP başlıkları
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.equal(home.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(home.headers.get('cross-origin-embedder-policy'), 'require-corp');

    // 2) Kaynak kod ve path traversal engellenmeli
    const trav = await fetch(`${base}/../src/main.js`);
    assert.ok(trav.status === 403 || trav.status === 404);
    const srcLeak = await fetch(`${base}/src/main.js`);
    assert.equal(srcLeak.status, 404);

    // 3) Giriş yapmadan yetkili işlem 401 dönmeli
    const unauth = await fetch(`${base}/api/saas/authorize-action`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"export_pdf"}',
    });
    assert.equal(unauth.status, 401);

    // 4) Giriş yap -> çerezi al -> session + authorize-action başarılı
    const login = await fetch(`${base}/api/saas/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"key":"PASS-PRO-1"}',
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];

    const sessRes = await fetch(`${base}/api/saas/session`, { headers: { Cookie: cookie } });
    const sess = await sessRes.json();
    assert.equal(sess.authenticated, true);
    assert.equal(sess.features.docx, true);

    const authAct = await fetch(`${base}/api/saas/authorize-action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: '{"action":"export_docx"}',
    });
    assert.equal(authAct.status, 200);
    const actJson = await authAct.json();
    assert.equal(actJson.allowed, true);
  } finally {
    await new Promise((r) => srv.close(r));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

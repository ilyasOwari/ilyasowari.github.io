import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isStandalonePwa, canRegisterSw } from '../src/app/pwaInit.js';
import {
  MAX_GALLERY_SHARE_PAGES, buildImageFiles, canShareImageFiles,
} from '../src/ui/modals/galleryShareModal.js';
import {
  resolveFontTwin, isGoogleFontFile, makeGoogleFontFile, parseGoogleFontFile,
  getGoogleFontIndex, getPickerGoogleFonts, loadGoogleFontEmbedBytes,
} from '../src/engines/text/googleFontLoader.js';
import { matchFont, loadFallbackFont } from '../src/engines/text/fontMatch.js';
import { fontChoices, pickVariant } from '../src/engines/text/richStyle.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

test('paket3.1: PWA manifest, icons, sw.js, index.html, and standalone safe-area CSS', () => {
  const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
  assert.equal(manifest.name, 'ModuPDF');
  assert.equal(manifest.short_name, 'ModuPDF');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192' && i.src.endsWith('icon-192.png')));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.src.endsWith('icon-512.png')));

  for (const p of ['assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/apple-touch-icon.png']) {
    const buf = fs.readFileSync(p);
    assert.equal(buf[0], 0x89);
    assert.equal(buf[1], 0x50); // PNG signature
    assert.ok(buf.length > 500, `${p} looks too small`);
  }

  const sw = fs.readFileSync('sw.js', 'utf8');
  assert.match(sw, /__pdfflow/);
  assert.match(sw, /req\.method !== 'GET'/);
  assert.match(sw, /Cross-Origin-Opener-Policy/);
  assert.match(sw, /caches\.match/);

  const html = fs.readFileSync('index.html', 'utf8');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /rel="manifest" href="\.\/manifest\.json"/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /src\/styles\/pwa\.css/);

  const css = fs.readFileSync('src/styles/pwa.css', 'utf8');
  assert.match(css, /@media \(display-mode: standalone\)/);
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /body\.pwa-standalone/);

  assert.equal(isStandalonePwa({ matchMedia: () => ({ matches: true }) }, {}), true);
  assert.equal(isStandalonePwa({ matchMedia: () => ({ matches: false }) }, { standalone: true }), true);
  assert.equal(isStandalonePwa({ matchMedia: () => ({ matches: false }) }, {}), false);
  assert.equal(canRegisterSw({ protocol: 'https:', hostname: 'ilyasowari.com' }, { serviceWorker: {} }), true);
  assert.equal(canRegisterSw({ protocol: 'http:', hostname: 'localhost' }, { serviceWorker: {} }), true);
  assert.equal(canRegisterSw({ protocol: 'file:', hostname: '' }, { serviceWorker: {} }), false);
});

test('paket3.2: ilyasowari.com branding links exist in welcome, settings, and desktop ribbon', () => {
  const welcome = fs.readFileSync('src/ui/welcome.js', 'utf8');
  const modals = fs.readFileSync('src/ui/modals/simpleModals.js', 'utf8');
  const ribbon = fs.readFileSync('src/ui/ribbon/ribbon.js', 'utf8');
  assert.match(welcome, /https:\/\/ilyasowari\.com\//);
  assert.match(welcome, /welcome-site-link/);
  assert.match(modals, /https:\/\/ilyasowari\.com\//);
  assert.match(modals, /settings-site-link/);
  assert.match(ribbon, /https:\/\/ilyasowari\.com\//);
  assert.match(ribbon, /desktop-site-badge/);
});

test('paket3.3: multi-page mobile gallery share enforces <= 15 page cap and File[] support', () => {
  assert.equal(MAX_GALLERY_SHARE_PAGES, 15);
  const mkImgs = (n) => Array.from({ length: n }, (_, i) => ({
    name: `Sayfa ${String(i + 1).padStart(2, '0')}.jpg`,
    blob: new Blob(['img'], { type: 'image/jpeg' }),
  }));
  const files5 = buildImageFiles(mkImgs(5), 'TestDoc', 'jpg');
  assert.equal(files5.length, 5);
  assert.equal(files5[0].name, 'Sayfa 01.jpg');

  const files1 = buildImageFiles(mkImgs(1), 'TestDoc', 'png');
  assert.equal(files1[0].name, 'TestDoc.png');

  const mockNavOk = { canShare: ({ files }) => Array.isArray(files) && files.length <= 15, share: async () => {} };
  assert.equal(canShareImageFiles(files5, mockNavOk), true);
  assert.equal(canShareImageFiles([], mockNavOk), false);
  const files16 = buildImageFiles(mkImgs(16), 'BigDoc', 'jpg');
  assert.equal(canShareImageFiles(files16, mockNavOk), false);
  assert.equal(canShareImageFiles(files5, { canShare: () => false, share: async () => {} }), false);
});

test('paket3.4: hidden Google Fonts index, Deneme.pdf twin mapping, display picker & offline fallback', async () => {
  const idx = await getGoogleFontIndex();
  assert.ok(idx.length >= 20, `expected >=20 open-source Google Fonts, got ${idx.length}`);
  for (const e of idx) {
    assert.ok(e.license === 'OFL-1.1' || e.license === 'Apache-2.0', `non-OSS license in ${e.id}`);
    assert.ok(e.fallbackFile && fs.existsSync(`assets/fonts/${e.fallbackFile}`), `missing fallback ${e.fallbackFile}`);
  }

  const picker = await getPickerGoogleFonts();
  const pickerNames = picker.map((e) => e.name);
  for (const want of ['Fredoka', 'Patrick Hand', 'Pacifico', 'Londrina Solid', 'Shantell Sans']) {
    assert.ok(pickerNames.includes(want), `missing display font in picker: ${want}`);
  }

  // Deneme.pdf + commercial twin mapping checks
  assert.equal(resolveFontTwin('ABCDEF+Gluten-Bold').google, 'Gluten');
  assert.equal(resolveFontTwin('LuckiestGuy-Regular').google, 'LuckiestGuy');
  assert.equal(resolveFontTwin('ShantellSans-Regular').google, 'ShantellSans');
  assert.equal(resolveFontTwin('Aptos-Bold').local, 'Carlito');
  assert.equal(resolveFontTwin('Helveticasinav-Regular').local, 'LiberationSans');
  assert.equal(resolveFontTwin('TeXGyreBonum-Regular').local, 'Caladea');
  assert.equal(resolveFontTwin('MinniePlay').google, 'Fredoka');
  assert.equal(resolveFontTwin('Brevia-Bold').google, 'Fredoka');
  assert.equal(resolveFontTwin('Calibri').local, 'Carlito');
  assert.equal(resolveFontTwin('Cambria').local, 'Caladea');
  assert.equal(resolveFontTwin('ComicSansMS').local, 'ComicRelief');
  assert.equal(resolveFontTwin('Georgia').google, 'Merriweather');
  assert.equal(resolveFontTwin('Garamond').google, 'EBGaramond');
  assert.equal(resolveFontTwin('CenturyGothic').google, 'Poppins');

  // matchFont maps Deneme.pdf Gluten -> gfont:Gluten-* and Aptos -> Carlito
  const fakeInfo = (baseFont) => ({
    baseFont,
    style: { family: baseFont, weight: 400, italic: false, serif: false, mono: false },
    fromUni: new Map(),
    widthOf: () => 0,
  });
  const mGluten = await matchFont(fakeInfo('ABCDEF+Gluten-Regular'));
  assert.equal(mGluten.remote, true);
  assert.ok(isGoogleFontFile(mGluten.file));
  assert.equal(parseGoogleFontFile(mGluten.file).id, 'Gluten');

  const mAptos = await matchFont(fakeInfo('Aptos'));
  assert.equal(mAptos.family, 'Carlito');

  // Offline / no-fetch fallback: loadGoogleFontEmbedBytes & loadFallbackFont never throw
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    const gfFile = makeGoogleFontFile('Fredoka', 700, false);
    const res = await loadGoogleFontEmbedBytes(gfFile);
    assert.equal(res.remote, false);
    assert.ok(res.bytes.length > 1000);
    const fb = await loadFallbackFont(gfFile);
    assert.ok(fb.fk && fb.upm > 0);
  } finally {
    globalThis.fetch = prevFetch;
  }

  // fontChoices exposes the 5 Turkish-capable display fonts
  const choices = await fontChoices({ seg: { glyphs: [] } }, { canDraw: () => -1 });
  const remoteChoices = choices.lib.filter((f) => f.remote);
  assert.equal(remoteChoices.length, 5);
  const vFredoka = pickVariant([], 'Fredoka', true, false);
  assert.ok(vFredoka && isGoogleFontFile(vFredoka.file));
});

test('paket3.5: TR/EN i18n 1:1 parity and all Paket 3 touched source files <= 750 lines', () => {
  const trKeys = Object.keys(tr).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(trKeys, enKeys);

  const files = [
    'index.html',
    'sw.js',
    'tools/buildDist.mjs',
    'src/app/pwaInit.js',
    'src/styles/pwa.css',
    'src/ui/welcome.js',
    'src/ui/modals/simpleModals.js',
    'src/ui/ribbon/ribbon.js',
    'src/ui/modals/galleryShareModal.js',
    'src/app/appActions.js',
    'src/app/editCommands.js',
    'src/ui/mobile/mobileShell.js',
    'src/engines/text/googleFontLoader.js',
    'src/engines/text/fontMatch.js',
    'src/engines/text/richStyle.js',
    'src/engines/export/fontEmbedder.js',
    'src/ui/modals/richToolbar.js',
    'src/i18n/trExtra.js',
    'src/i18n/enExtra.js',
  ];
  for (const f of files) {
    const n = fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
    assert.ok(n <= 750, `${f} exceeded 750 lines (${n})`);
  }
});

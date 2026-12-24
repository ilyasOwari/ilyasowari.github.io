// fix192: mobile bars redesign (top bar, upper tool tray, bottom category tabs) + welcome "Ana Sayfa / Home" link.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const theme = read('src/styles/mobileDockTheme.css');

test('fix192.1: welcome link shows "Ana Sayfa · ilyasowari.com" (TR) / "Home · ilyasowari.com" (EN)', () => {
  const welcome = read('src/ui/welcome.js');
  assert.ok(!welcome.includes("'by Owari '"), 'hardcoded "by Owari" removed from welcome pill');
  assert.match(welcome, /t\('siteHomeLabel'\)/);
  assert.match(welcome, /https:\/\/ilyasowari\.com\//);
  assert.match(welcome, /welcome-site-link/);
  assert.equal(tr.siteHomeLabel, 'Ana Sayfa');
  assert.equal(en.siteHomeLabel, 'Home');
});

test('fix192.2: TR/EN dictionaries stay strictly 1:1', () => {
  const tk = Object.keys(tr).sort();
  const ek = Object.keys(en).sort();
  assert.deepEqual(tk, ek);
  for (const f of ['trExtra', 'enExtra']) assert.ok(read(`src/i18n/${f}.js`).includes('siteHomeLabel'));
  const kx = (f) => [...read(`src/i18n/${f}.js`).matchAll(/^\s+([A-Za-z0-9_]+):/gm)].map((m) => m[1]).sort();
  assert.deepEqual(kx('trExtra'), kx('enExtra'));
});

test('fix192.3: new theme stylesheet is loaded in index.html and bundled by buildDist', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('src/styles/mobileDockTheme.css') > html.indexOf('src/styles/mobile.css'));
  assert.match(read('tools/buildDist.mjs'), /'src\/styles\/mobileDockTheme\.css'/);
});

test('fix192.4: top bar buttons are borderless at rest, gray on press, soft blue when toggled', () => {
  assert.match(theme, /\.m-topbar \.m-top-btn\.m-top-box \{[^}]*border-color: transparent;[^}]*background: transparent;/);
  assert.match(theme, /\.m-topbar \.m-top-btn:not\(\.m-top-save\):active:not\(:disabled\) \{[^}]*background: #eef2f7;[^}]*border-radius: 10px;/);
  assert.match(theme, /\.m-topbar \.m-top-btn\.m-top-toggle\.active \{[^}]*background: #eff6ff;[^}]*border-color: #93c5fd;[^}]*color: #1d4ed8;/);
  assert.match(theme, /\.m-topbar \.m-top-btn\.m-top-save \{[^}]*border-radius: 12px;/);
});

test('fix192.5: upper tool strip is one light-gray tray with white active/pressed pill', () => {
  assert.match(theme, /\.m-dock \.m-tools \{[^}]*background: #f1f5f9;/);
  assert.match(theme, /\.m-dock \.m-tools \.m-tool,[\s\S]*?\{[^}]*background: transparent;[^}]*box-shadow: none;/);
  assert.match(theme, /\.m-dock \.m-tools \.m-tool\.active,[\s\S]*?\.m-dock \.m-tools \.m-tool:active:not\(:disabled\) \{[^}]*background: #ffffff;[^}]*border-radius: 12px;[^}]*box-shadow: 0 1px 4px rgba\(15, 23, 42, 0\.12\)/);
  assert.match(theme, /\.m-dock \.m-tools \.m-tool\.sticky/);
});

test('fix192.6: bottom category tabs pastel when inactive, solid category color + white text when active/pressed', () => {
  assert.match(theme, /\.m-dock \.m-tabs \{ gap: 6px; \}/);
  assert.match(theme, /\.m-dock \.m-tabs \.m-tab \{[^}]*border-radius: 12px;[^}]*background: color-mix\(in srgb, var\(--m-tab-color, #2563eb\) 12%, #ffffff\);/);
  assert.match(theme, /\.m-dock \.m-tabs \.m-tab\.active,\s*\.m-dock \.m-tabs \.m-tab:active \{[^}]*color: #ffffff;/);
  assert.match(theme, /var\(--m-tab-color/);
});

test('fix192.7: every theme selector is mobile-scoped (desktop ribbon untouched)', () => {
  const noComments = theme.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...noComments.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@'));
  assert.ok(selectors.length > 8);
  for (const group of selectors) {
    for (const sel of group.split(',').map((s) => s.trim()).filter(Boolean)) {
      assert.ok(/^(body\.mobile-ui\b|\.m-)/.test(sel), `selector not mobile-scoped: ${sel}`);
      assert.ok(!/#ribbon|\.rb-|\.ribbon/.test(sel), `desktop ribbon selector: ${sel}`);
    }
  }
});

test('fix192.8: all touched source files stay <= 750 lines', () => {
  for (const f of ['index.html', 'tools/buildDist.mjs', 'src/ui/welcome.js', 'src/i18n/tr.js', 'src/i18n/en.js',
    'src/i18n/trExtra.js', 'src/i18n/enExtra.js', 'src/styles/mobileDockTheme.css', 'tests/fix192MobileUiAndHomeLink.test.mjs']) {
    const lines = read(f).split(/\r?\n/).length;
    assert.ok(lines <= 750, `${f} has ${lines} lines`);
  }
});

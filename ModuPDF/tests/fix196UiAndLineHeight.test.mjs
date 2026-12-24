// fix196: inline line-height from original PDF line spacing, welcome home pill, Sayfalar hint delay, modal footer padding.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { measureInlineLineHeight, INLINE_LH_SINGLE } from '../src/ui/workspace/inlineTextEdit.js';
import { PAGES_HINT_VISIBLE_MS } from '../src/ui/sidebar/sidebar.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const mkLines = (base, step, n, size = 10) => Array.from({ length: n }, (_, i) => ({ baseline: base + i * step, size }));

test('fix196.1: multi-line tight block uses its measured baseline step / font size', () => {
  const lh = measureInlineLineHeight({ lines: mkLines(100, 11.5, 4) });
  assert.ok(Math.abs(lh - 1.15) < 1e-6, 'tight lh ' + lh);
});

test('fix196.2: multi-line spaced block keeps its roomier ratio; extremes are clamped', () => {
  assert.ok(Math.abs(measureInlineLineHeight({ lines: mkLines(50, 18, 3) }) - 1.8) < 1e-6);
  assert.equal(measureInlineLineHeight({ lines: mkLines(0, 10.2, 3) }), 1.12);
  assert.equal(measureInlineLineHeight({ lines: mkLines(0, 40, 3) }), 2.3);
  // a paragraph gap does not distort the median line step
  const lh = measureInlineLineHeight({ lines: [{ baseline: 0, size: 10 }, { baseline: 14, size: 10 }, { baseline: 28, size: 10 }, { baseline: 55, size: 10 }] });
  assert.ok(Math.abs(lh - 1.4) < 1e-6, 'median lh ' + lh);
});

test('fix196.3: single-line / unmeasurable blocks fall back to a clean 1.28; lineStep fallback for OCR parts', () => {
  assert.equal(measureInlineLineHeight({ lines: mkLines(10, 12, 1) }), INLINE_LH_SINGLE);
  assert.equal(measureInlineLineHeight({ lines: [] }), INLINE_LH_SINGLE);
  assert.equal(INLINE_LH_SINGLE, 1.28);
  assert.ok(Math.abs(measureInlineLineHeight({ lines: [] }, { lineStep: 15, origLines: 3, fontSize: 10 }) - 1.5) < 1e-6);
});

test('fix196.4: inline editor applies the measured ratio as a CSS variable and rescales for the rendered font size', () => {
  const js = read('src/ui/workspace/inlineTextEdit.js');
  assert.match(js, /inlineLh = measureInlineLineHeight\(model, o, origBlock\)/);
  assert.match(js, /setProperty\('--ite-lh', String\(inlineLh\)\)/);
  assert.match(js, /inlineLh \* nominalPx \/ finalPx/);
  const css = read('src/styles/inlineTextEdit.css');
  assert.match(css, /\.ite-host \.te-paper \{[^}]*line-height: var\(--ite-lh, 1\.28\);/);
  assert.match(css, /\.ite-host \.te-para \{[^}]*line-height: var\(--ite-lh, 1\.28\);/);
  assert.ok(!/line-height: 1\.06;/.test(css));
});

test('fix196.5: welcome "Ana Sayfa" pill sits immediately above the Türkçe / English switch with pastel styling', () => {
  const w = read('src/ui/welcome.js');
  const foot = w.indexOf("class: 'welcome-foot'");
  const link = w.indexOf("class: 'welcome-site-link'");
  const lang = w.indexOf("class: 'lang' }");
  const pills = w.indexOf("class: 'welcome-pills'");
  assert.ok(foot < link && link < lang && lang < pills, 'order: home pill, language switch, feature pills');
  assert.equal((w.match(/class: 'welcome-site-link'/g) || []).length, 1);
  const css = read('src/styles/pwa.css');
  const rule = css.match(/\.welcome-site-link \{[^}]*\}/)[0];
  for (const decl of ['display: inline-flex', 'border-radius: 999px', 'background: #eef4ff', 'border: 1px solid #d6e4ff', 'padding: 6px 14px']) assert.ok(rule.includes(decl), decl);
  assert.match(css, /\.welcome-site-link:hover \{[^}]*background: #e0ecff;/);
});

test('fix196.6: left "Sayfalar" hint stays 2.5-3 s and a manual page tap still hides it immediately', () => {
  assert.ok(PAGES_HINT_VISIBLE_MS >= 2500 && PAGES_HINT_VISIBLE_MS <= 3000, 'delay ' + PAGES_HINT_VISIBLE_MS);
  const sb = read('src/ui/sidebar/sidebar.js');
  assert.match(sb, /\}, PAGES_HINT_VISIBLE_MS\);/);
  assert.match(sb, /setCollapsed\(v\) \{\s*\/\/ fix196[^\n]*\n\s*if \(this\._hintTimer\) \{ clearTimeout\(this\._hintTimer\); this\._hintTimer = 0; \}/);
  assert.match(read('src/ui/workspace/interactions.js'), /app\.sidebar\.setCollapsed\(true\)/);
  assert.match(read('src/ui/workspace/workspace.js'), /this\.app\.sidebar\.setCollapsed\(true\)/);
});

test('fix196.7: modal footer buttons keep side & bottom padding on desktop and mobile', () => {
  const desk = read('src/styles/modals.css').match(/\/\* fix196[^*]*\*\/\s*\.modal > \.modal-foot,[\s\S]*?\}/)[0];
  assert.match(desk, /padding: 12px 18px 18px;/);
  const mob = read('src/styles/mobileModals.css');
  const mrule = mob.slice(mob.lastIndexOf('/* fix196'));
  assert.match(mrule, /padding: 12px 16px calc\(16px \+ env\(safe-area-inset-bottom, 0px\)\) !important;/);
  assert.ok(mob.trimEnd().endsWith('}'), 'mobile override is last so it wins');
  for (const f of ['src/styles/modals.css', 'src/styles/mobileModals.css', 'src/styles/mobile.css']) {
    assert.ok(!/.modal-foot(?![^{]*\.btn)[^{]*\{[^}]*padding:\s*0[;\s}]/.test(read(f)), f + ' must not reset footer padding');
  }
});

test('fix196.8: touched sources stay <= 750 lines', () => {
  for (const f of ['src/ui/workspace/inlineTextEdit.js', 'src/ui/welcome.js', 'src/ui/sidebar/sidebar.js', 'src/styles/inlineTextEdit.css', 'src/styles/pwa.css', 'src/styles/modals.css', 'src/styles/mobileModals.css']) {
    assert.ok(read(f).split('\n').length <= 750, f);
  }
});

test('fix196.9: Sayfa Numarası modal uses the shared .modal-foot, which keeps side & bottom padding on mobile and desktop', () => {
  const pn = read('src/ui/modals/pageNumbersModal.js');
  assert.match(pn, /const foot = h\('div', \{ class: 'modal-foot' \}/);
  assert.match(pn, /t\('cancel'\)\), ok\)/);
  const mob = read('src/styles/mobileModals.css');
  assert.match(mob.slice(mob.lastIndexOf('/* fix196')), /body\.mobile-ui \.modal:not\(\.ae\) > \.modal-foot,\s*body\.mobile-ui \.modal\.pf-confirm > \.modal-foot \{\s*padding: 12px 16px calc\(16px \+ env\(safe-area-inset-bottom, 0px\)\) !important;/);
  assert.match(read('src/styles/modals.css'), /body \.modal > \.modal-foot \{\s*padding: 12px 18px 18px;/);
  // no stylesheet zeroes the footer padding
  for (const f of ['modals', 'mobileModals', 'mobile', 'mobileDockTheme', 'mobilePaket2', 'pwa']) {
    assert.ok(!/\.modal-foot(?![^{]*\.btn)[^{]*\{[^}]*padding:\s*0[;\s}]/.test(read('src/styles/' + f + '.css')), f);
  }
});

test('fix196.10: mobile floating tool pill is suppressed; active continuous tool expands inline in the upper tray with [Tek | Sürekli] + İptal', () => {
  const js = read('src/ui/mobile/mobileShell.js');
  assert.ok(!js.includes("class: 'm-pill m-pill-tool'"), 'floating tool pill is no longer built');
  assert.match(js, /syncInlineToolCapsule\(\) \{/);
  assert.match(js, /this\.renderPills\(\);\s*this\.syncInlineToolCapsule\(\);/);
  assert.match(js, /btn\.replaceWith\(cap\);\s*cap\.append\(btn\);/);
  assert.match(js, /class: 'm-tool-seg', role: 'group'/);
  assert.match(js, /'data-testid': 'm-tool-once'/);
  assert.match(js, /'data-testid': 'm-tool-sticky'/);
  assert.match(js, /'data-testid': 'm-tool-cancel'/);
  assert.match(js, /this\.app\.toolSticky = false; this\.sync\(\)/);
  assert.match(js, /this\.app\.toolSticky = true; toast\(t\('mToolStickyOn'\)\)/);
  assert.match(js, /bOnce\.classList\.toggle\('active', !on\)/);
  const css = read('src/styles/mobileDockTheme.css');
  assert.match(css, /\.m-pills \.m-pill\.m-pill-tool \{ display: none !important; \}/);
  assert.match(css, /\.m-dock \.m-tools \.m-tool-capsule \{[^}]*border-radius: 12px;[^}]*background: #ffffff;/);
  assert.match(css, /\.m-dock \.m-tools \.m-tool-capsule-cancel \{[^}]*background: #fff1f2;/);
});

test('fix196.11: mToolSingle is Tek / Single and TR/EN stay 1:1', async () => {
  const tr = (await import('../src/i18n/tr.js')).default;
  const en = (await import('../src/i18n/en.js')).default;
  assert.equal(tr.mToolSingle, 'Tek');
  assert.equal(en.mToolSingle, 'Single');
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});

test('fix196.12: bottom category tabs are milkier when inactive, subtle gradient when active, icons +2.5px, Ekle uses circle-plus', () => {
  const css = read('src/styles/mobileDockTheme.css');
  assert.match(css, /\.m-dock \.m-tabs \.m-tab \{[^}]*background: color-mix\(in srgb, var\(--m-tab-color, #2563eb\) 7%, #ffffff\);/);
  assert.equal((css.match(/linear-gradient\(180deg, color-mix\(in srgb, var\(--m-tab-color, #2563eb\) 93%, #ffffff\), color-mix\(in srgb, var\(--m-tab-color, #2563eb\) 93%, #000000\)\)/g) || []).length, 2);
  assert.match(css, /\.m-dock \.m-tabs \.m-tab \.m-tab-ic \.icon\.icon-sm \{ width: 18\.5px; height: 18\.5px; \}/);
  assert.match(read('src/ui/mobile/mobileDefs.js'), /id: 'insert',\s*label: 'mTabInsert',\s*icon: 'plusCircle',/);
  assert.match(read('assets/icons/icons.js'), /plusCircle: '<circle cx="12" cy="12" r="8\.5"\/><path d="M12 8\.5v7M8\.5 12h7"\/>'/);
  for (const f of ['src/ui/mobile/mobileShell.js', 'src/styles/mobileDockTheme.css', 'src/i18n/trExtra.js', 'src/i18n/enExtra.js']) {
    assert.ok(read(f).split('\n').length <= 750, f);
  }
});

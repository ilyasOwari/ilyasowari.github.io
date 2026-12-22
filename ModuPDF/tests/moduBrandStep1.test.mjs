import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

test('ModuPDF Step 1: favicon.svg uses transparent capsule-puzzle M vector design with PDF curl', () => {
  const svg = fs.readFileSync(new URL('../favicon.svg', import.meta.url), 'utf8');
  assert.ok(svg.includes('<svg') && svg.includes('viewBox="0 0 64 64"'));
  assert.ok(!svg.includes('mTile'), 'favicon background must stay transparent');
  assert.ok(svg.includes('mLeft') && svg.includes('mCyan') && svg.includes('mViolet') && svg.includes('mCurl'));
});

test('ModuPDF Step 1: i18n appName is ModuPDF and all brand/welcome keys match between tr & en', () => {
  assert.equal(tr.appName, 'ModuPDF');
  assert.equal(en.appName, 'ModuPDF');
  assert.equal(tr.appBrandSub, 'İlyas S. KATIRCI');
  assert.equal(en.appBrandSub, 'İlyas S. KATIRCI');
  for (const key of ['appBrandSub', 'quickStart', 'resumeAction', 'featModular', 'featOcr', 'featOffline']) {
    assert.ok(typeof tr[key] === 'string' && tr[key].length > 0, `missing tr.${key}`);
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `missing en.${key}`);
  }
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});

test('ModuPDF Step 1: welcome screen & index.html preserve boot selector guards', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>ModuPDF — İlyas S\. KATIRCI<\/title>/);
  assert.ok(html.includes('id="welcome"') && html.includes('class="dropzone"') === false);

  const welcomeJs = fs.readFileSync(new URL('../src/ui/welcome.js', import.meta.url), 'utf8');
  assert.ok(welcomeJs.includes("class: 'dropzone'"));
  assert.ok(welcomeJs.includes("id: 'add-pdf'"));
  assert.ok(welcomeJs.includes("'data-testid': 'resume'"));
  assert.ok(welcomeJs.includes("'data-testid': 'app-version'"));
});

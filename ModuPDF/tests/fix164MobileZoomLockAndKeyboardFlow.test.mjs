import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('fix164.1: mobile viewport and pinch zoom lock prevent top/bottom chrome scaling', () => {
  const html = read('index.html');
  assert.match(html, /maximum-scale=1\.0,\s*user-scalable=no/);

  const pinchSrc = read('src/ui/workspace/pinchZoom.js');
  assert.match(pinchSrc, /gesturestart/);
  assert.match(pinchSrc, /gesturechange/);
  assert.match(pinchSrc, /e\.touches\.length >= 2/);
  assert.match(pinchSrc, /removeEventListener\('gesturestart'/);
  assert.match(pinchSrc, /removeEventListener\('touchmove'/);

  const mobCss = read('src/styles/mobile.css');
  assert.match(mobCss, /\.m-topbar,\s*\.m-dock,\s*\.m-tabs\s*\{\s*touch-action:\s*none;/);
  assert.match(mobCss, /\.m-tools\s*\{\s*touch-action:\s*pan-x;/);
});

test('fix164.2: emoji/symbol insertion preserves inputmode="none" when mobile keyboard is closed', () => {
  const aeTb = read('src/ui/modals/ae/aeToolbar.js');
  assert.match(aeTb, /ae-kb-unlocked/);
  assert.match(aeTb, /if \(isMob && !kbOpen && ed\.paper\) ed\.paper\.setAttribute\('inputmode', 'none'\)/);
});

test('fix164.3: mobile Düzenle fixes Cancel/Apply in top header, tracks offsetTop, and provides single-tap Klavyeyi aç/kapat', async () => {
  const barSrc = read('src/ui/mobile/mobileAeBar.js');
  assert.match(barSrc, /data-testid': 'm-ae-open-kb'/);
  assert.match(barSrc, /data-testid': 'm-ae-close-kb'/);
  assert.match(barSrc, /applyPaperInputMode\(autoKb \? 'text' : 'none'\)/);
  assert.match(barSrc, /applyPaperInputMode\('text'\)/);
  assert.match(barSrc, /onpointerdown:\s*prepareKeyboardOpen/);
  assert.match(barSrc, /addEventListener\('resize',\s*syncKb\)/);

  const aeCss = read('src/styles/mobileAe.css');
  assert.match(aeCss, /body\.mobile-ui \.modal\.ae\.m-ae-mobile \.m-ae-kb-btn\s*\{\s*display:\s*inline-flex;\s*\}/);
  assert.match(aeCss, /body\.mobile-ui \.modal\.ae\.m-ae-mobile \.modal-foot\s*\{\s*display:\s*none !important;\s*\}/);
  assert.match(aeCss, /\.m-ae-kb-bar\s*\{/);
  assert.match(aeCss, /\.m-ae-open-kb\s*\{/);
  assert.match(aeCss, /\.m-ae-close-kb\s*\{/);

  const TR = (await import('../src/i18n/tr.js')).default;
  const EN = (await import('../src/i18n/en.js')).default;
  assert.equal(TR.mAeOpenKb, 'Klavyeyi Aç');
  assert.equal(TR.mAeCloseKb, 'Klavyeyi Kapat');
  assert.equal(EN.mAeOpenKb, 'Open keyboard');
  assert.equal(EN.mAeCloseKb, 'Hide keyboard');
  assert.deepEqual(Object.keys(TR).sort(), Object.keys(EN).sort(), 'TR/EN keys must stay 1:1');

  for (const rel of ['src/ui/workspace/pinchZoom.js', 'src/ui/modals/ae/aeToolbar.js', 'src/ui/mobile/mobileAeBar.js', 'src/ui/mobile/mobileShell.js']) {
    const lines = read(rel).split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} should stay <= 750 lines (got ${lines})`);
  }
});

test('fix164.4: linked bubble+text pair on mobile uses single-unit Düzenle + Çöz row instead of multi Blokları birleştir', () => {
  const shellSrc = read('src/ui/mobile/mobileShell.js');
  assert.match(shellSrc, /import\s*\{\s*isLinkSelection\s*\}\s*from\s*'\.\.\/\.\.\/model\/blockLinks\.js'/);
  assert.match(shellSrc, /const isLink = isLinkSelection\(selPage, selBlocks\)/);
  assert.match(shellSrc, /selIds\.length === 1 \|\| isLink/);
  assert.match(shellSrc, /const canUngroup = rowMode === 'single' && !!this\.app\.cmdState\('ungroup'\)\.enabled/);
  assert.match(shellSrc, /cmd: 'ungroup'/);
});

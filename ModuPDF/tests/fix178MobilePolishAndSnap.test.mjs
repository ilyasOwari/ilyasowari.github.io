import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MOBILE_TABS } from '../src/ui/mobile/mobileDefs.js';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';

test('fix178.1: mobile dock has 5 balanced tabs (blocks, insert, page, bg, view) with dynamic paste & clean layout', () => {
  assert.deepEqual(MOBILE_TABS.map((tb) => tb.id), ['blocks', 'insert', 'page', 'bg', 'view']);

  const blocks = MOBILE_TABS[0].items;
  assert.equal(blocks[0].cmd, 'mobilePaste');
  assert.equal(blocks[0].requireClip, true);
  assert.equal(blocks[0].primary, true);
  assert.deepEqual(blocks.slice(1).map((i) => i.cmd), ['tool:split', 'tool:crop', 'tool:cover', 'tool:erase', 'merge', 'ungroup']);

  const insert = MOBILE_TABS[1].items;
  assert.deepEqual(insert.map((i) => i.cmd), ['insertText', 'insertImage', 'insertShapeMenu', 'insertTableMenu', 'blankPage']);

  const page = MOBILE_TABS[2].items;
  assert.deepEqual(page.map((i) => i.cmd), ['pageSetup', 'pageNums', 'resetPage']);

  const bg = MOBILE_TABS[3].items;
  assert.deepEqual(bg.map((i) => i.cmd), ['toggleImageMode', 'whiteAll', 'watermarkMenu', 'scanMenu', 'tool:restoreArea']);
  const restoreItem = bg.find((i) => i.cmd === 'tool:restoreArea');
  assert.equal(restoreItem.requireOcr, true);
  assert.equal(restoreItem.requireRestoreArea, true);

  const view = MOBILE_TABS[4].items;
  assert.deepEqual(view.map((i) => i.cmd), ['fitWidth', 'zoomOut', 'zoomIn', 'beforeAfter', 'settings', 'uiMode:pc']);
  assert.equal(view.some((i) => i.cmd === 'findText'), false, 'duplicate Ara removed from Görünüm');
  assert.equal(page.some((i) => i.cmd === 'alignCenter') || bg.some((i) => i.cmd === 'alignCenter'), false, 'alignCenter moved to Gelişmiş');
});

test('fix178.2: mobile top bar groups mode toggles (Çoklu · Metin) + Ara and drops stuck Compare button', () => {
  const shell = fs.readFileSync('src/ui/mobile/mobileShell.js', 'utf8');
  assert.match(shell, /this\.topEl\.append\(undoBtn,\s*redoBtn,\s*multiBtn,\s*textBtn,\s*findBtn,\s*openBtn,\s*saveBtn\);/);
  assert.match(shell, /!\s*it\.requireClip\s*\|\|\s*hasClip/);
  assert.match(shell, /!\s*it\.requireRestoreArea\s*\|\|\s*canRestoreArea/);
  assert.match(shell, /syncTextOnlyBanner/);
});

test('fix178.3: Gelişmiş uses compact 2x2 Kes/Kopyala + Ortala/Döndür and tiltOverlay snaps cleanly at 90° multiples (±4°)', () => {
  const sheets = fs.readFileSync('src/ui/mobile/mobileSheets.js', 'utf8');
  assert.match(sheets, /pill\('cut',\s*t\('ctxCut'\)/);
  assert.match(sheets, /pill\('copy',\s*t\('ctxCopy'\)/);
  assert.match(sheets, /pill\('alignCenter',\s*t\('alignCenter'\)/);
  assert.match(sheets, /pill\('rotate',\s*t\('ctxTilt'\),\s*\(\)\s*=>\s*app\.cmd\('tiltMode'\)/);
  assert.doesNotMatch(sheets, /mRotateLeft|mRotateRight|mRotateZero|mRotateFree|ctxPasteAction/);

  const tilt = fs.readFileSync('src/ui/workspace/tiltOverlay.js', 'utf8');
  assert.match(tilt, /const snap90 = Math\.round\(d \/ 90\) \* 90;/);
  assert.match(tilt, /Math\.abs\(d - snap90\) <= 4/);
});

test('fix178.4: left-edge Pages & Depo handles centered symmetrically, mobile Text-Only banner flush with short text, TR/EN 1:1 & files <= 750', () => {
  const mobCss = fs.readFileSync('src/styles/mobile.css', 'utf8');
  assert.match(mobCss, /body\.mobile-ui \.sidebar\.collapsed\s*\{[^}]*top:\s*calc\(50% - 110px\);/);
  assert.match(mobCss, /\.m-edge-depot\s*\{[^}]*top:\s*calc\(50% - 30px\);/);
  assert.match(mobCss, /\.m-tabs\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*1fr\);/);
  assert.match(mobCss, /\.m-tabs\.has-pc-tab\s*\{\s*grid-template-columns:\s*repeat\(6,\s*1fr\);/);

  const wsCss = fs.readFileSync('src/styles/workspace.css', 'utf8');
  assert.match(wsCss, /body\.mobile-ui \.text-only-banner\s*\{[^}]*position:\s*fixed;[^}]*top:\s*calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*64px\);/);

  const misc = fs.readFileSync('src/app/appMisc.js', 'utf8');
  assert.match(misc, /textOnlyBannerMobile/);
  assert.equal(TR.textOnlyBannerMobile, 'Bu modda yalnızca metinler düzenlenebilir');
  assert.equal(TR.mTabPage, 'Sayfa');
  assert.equal(TR.mTabBg, 'Zemin');
  assert.deepEqual(Object.keys(TR).sort(), Object.keys(EN).sort());

  for (const f of [
    'src/ui/mobile/mobileDefs.js',
    'src/ui/mobile/mobileShell.js',
    'src/ui/mobile/mobileSheets.js',
    'src/ui/workspace/tiltOverlay.js',
    'src/app/appMisc.js',
  ]) {
    const n = fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
    assert.ok(n <= 750, `${f} exceeded 750 lines (${n})`);
  }
});

test('fix179: mobile beforeAfter uses pointer capture & auto-reset, Depo ink matches dark arrow, Text-Only banner clears topbar', () => {
  const shell = fs.readFileSync('src/ui/mobile/mobileShell.js', 'utf8');
  assert.doesNotMatch(shell, /m-top-compare/);
  assert.match(shell, /_resetBeforeAfter\(\)/);
  assert.match(shell, /setPointerCapture/);
  assert.match(shell, /window\.addEventListener\('pointerup',\s*release,\s*true\)/);
  assert.match(shell, /window\.addEventListener\('pointercancel',\s*release,\s*true\)/);
  assert.match(shell, /window\.addEventListener\('blur',\s*onBlur\)/);

  const mobCss = fs.readFileSync('src/styles/mobile.css', 'utf8');
  assert.doesNotMatch(mobCss, /\.m-top-btn\.m-top-compare/);
  assert.match(mobCss, /body\.mobile-ui \.sidebar\.collapsed \.sb-expand-strip\s*\{[^}]*color:\s*#0f172a;/);
  assert.match(mobCss, /\.m-edge-depot\s*\{[^}]*color:\s*#0f172a;/);

  const wsCss = fs.readFileSync('src/styles/workspace.css', 'utf8');
  assert.match(wsCss, /body\.mobile-ui \.text-only-banner\s*\{[^}]*top:\s*calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*64px\);/);

  assert.equal(TR.beforeAfter, 'Öncesi / Sonrası');
  assert.equal(EN.beforeAfter, 'Before / After');
});

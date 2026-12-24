import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildStoryBlocks } from '../src/engines/story/storyVisuals.js';
import { canMergeLines, normFontFamily } from '../src/engines/story/storyHelpers.js';
import { MOBILE_TABS, MOBILE_PC_TAB } from '../src/ui/mobile/mobileDefs.js';
import { getMobileAutoKbPref, setMobileAutoKbPref } from '../src/ui/mobile/mobileMode.js';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';

test('fix175.1 (#6): buildStoryBlocks never auto-links text blocks to underlying picture pieces', () => {
  const pieces = [{ x: 100, y: 100, w: 120, h: 60, maxOp: 10, imgId: 'img1' }];
  const textEntries = [{
    block: {
      id: 't1', x: 120, y: 118, bw: 80, bh: 24, s: 1,
      parts: [], free: true, inserted: { type: 'text', runs: [{ t: 'Etiket' }] },
    },
    enc: null,
    group: { glyphs: [] },
  }];
  const { visualBlocks, textBlocks } = buildStoryBlocks(pieces, textEntries, { w: 595, h: 842 });
  assert.equal(visualBlocks[0]._link, undefined, 'visual piece must not get auto _link');
  assert.equal(textBlocks[0]._link, undefined, 'text block must not get auto _link');
});

test('fix175.2 (#6): normFontFamily & canMergeLines split distinct font families without splitting bold/regular of same family', () => {
  assert.equal(normFontFamily({ font: { name: 'ABCDEF+Carlito-Bold' } }), 'carlito');
  assert.equal(normFontFamily({ font: { name: 'XYZQRS+Carlito-Regular' } }), 'carlito');
  assert.equal(normFontFamily({ font: { name: 'ABCDEF+Roboto-MediumItalic' } }), 'roboto');

  const mkBlock = (y, fam, text) => ({
    b: { x0: 40, y0: y, x1: 240, y1: y + 14 },
    size: 12, rgb: [0, 0, 0], angle: 0,
    lines: [{ text, b: { x0: 40, y0: y, x1: 240, y1: y + 14 }, bold: false, italic: false, fontFamily: fam }],
  });
  assert.equal(canMergeLines(mkBlock(100, 'carlito', 'Baslik'), mkBlock(118, 'roboto', 'Govde metin'), []), false);
  assert.equal(canMergeLines(mkBlock(100, 'carlito', 'Satir 1'), mkBlock(118, 'carlito', 'Satir 2'), []), true);

  const sc = fs.readFileSync('src/engines/story/storyConvert.js', 'utf8');
  assert.match(sc, /\(a\.item\?\.nCurves \|\| 0\) >= 2 && isPureBubbleShape/);
});

test('fix175.3 (#8 #9 #11): left-edge vertical Depo tab, 5-tab dock, 4 corner handles only, and no legacy mode pill', () => {
  assert.deepEqual(MOBILE_TABS.map((t) => t.id), ['blocks', 'insert', 'page', 'bg', 'view']);
  assert.equal(MOBILE_PC_TAB.id, 'pcMode');

  const shellSrc = fs.readFileSync('src/ui/mobile/mobileShell.js', 'utf8');
  assert.match(shellSrc, /m-edge-depot/);
  assert.match(shellSrc, /toggleDepot\(\)/);
  assert.doesNotMatch(shellSrc, /m-top-compare/);
  assert.doesNotMatch(shellSrc, /'m-mode-pill'/);

  const sbSrc = fs.readFileSync('src/ui/sidebar/sidebar.js', 'utf8');
  assert.match(sbSrc, /if \(this\.app\.mobileShell\) this\.app\.mobileShell\.sync\(\);/);

  const css = fs.readFileSync('src/styles/mobile.css', 'utf8');
  assert.match(css, /\.m-tabs\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*1fr\);/);
  assert.match(css, /\.m-tabs\.has-pc-tab\s*\{\s*grid-template-columns:\s*repeat\(6,\s*1fr\);/);
  assert.match(css, /\.m-edge-depot\s*\{/);
  assert.match(css, /writing-mode:\s*vertical-rl;/);
  assert.match(css, /body\.mobile-ui \.block \.handle\.n,/);
  assert.match(css, /display:\s*none !important;/);
});

test('fix175.4 (#12): mobile keyboard auto/manual lock preference, UI toggle, Settings sync, and 1:1 i18n keys', () => {
  const store = new Map();
  const prevLs = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
  try {
    assert.equal(getMobileAutoKbPref(), false);
    assert.equal(setMobileAutoKbPref(true), true);
    assert.equal(getMobileAutoKbPref(), true);
    assert.equal(setMobileAutoKbPref(false), false);
    assert.equal(getMobileAutoKbPref(), false);
  } finally {
    if (prevLs === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLs;
  }

  const aeBar = fs.readFileSync('src/ui/mobile/mobileAeBar.js', 'utf8');
  assert.match(aeBar, /m-ae-kb-auto-toggle/);
  assert.match(aeBar, /getMobileAutoKbPref/);
  assert.match(aeBar, /setMobileAutoKbPref/);

  const sm = fs.readFileSync('src/ui/modals/simpleModals.js', 'utf8');
  assert.match(sm, /settings-mobile-auto-kb/);
  assert.match(sm, /setMobileAutoKbPref/);

  const trKeys = Object.keys(TR).sort();
  const enKeys = Object.keys(EN).sort();
  assert.deepEqual(trKeys, enKeys, 'TR and EN i18n keys must match 1:1');
});

test('fix175.5 (#13): PC Mode touch ergonomics stay strictly behind pointer:coarse / pointerType:touch and files <= 750 lines', () => {
  const blocksCss = fs.readFileSync('src/styles/blocks.css', 'utf8');
  assert.match(blocksCss, /@media \(pointer: coarse\)[\s\S]*\.page,\s*\.block\s*\{\s*touch-action:\s*pan-x pan-y;/);

  const ribbonCss = fs.readFileSync('src/styles/ribbon.css', 'utf8');
  assert.match(ribbonCss, /@media \(pointer: coarse\)[\s\S]*touch-action:\s*pan-x;/);

  const pinch = fs.readFileSync('src/ui/workspace/pinchZoom.js', 'utf8');
  assert.match(pinch, /shouldGuardTouchPinch/);
  assert.match(pinch, /pointer:\s*coarse/);

  const files = [
    'src/engines/story/storyVisuals.js',
    'src/engines/story/storyHelpers.js',
    'src/engines/story/storyConvert.js',
    'src/ui/mobile/mobileDefs.js',
    'src/ui/mobile/mobileShell.js',
    'src/ui/mobile/mobileMode.js',
    'src/ui/mobile/mobileAeBar.js',
    'src/ui/modals/simpleModals.js',
    'src/ui/sidebar/sidebar.js',
    'src/ui/workspace/pinchZoom.js',
    'src/ui/workspace/interactions.js',
    'src/ui/workspace/interactionHelpers.js',
    'src/i18n/tr.js',
    'src/i18n/en.js',
  ];
  for (const f of files) {
    const n = fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
    assert.ok(n <= 750, `${f} exceeded 750 lines (${n})`);
  }
});

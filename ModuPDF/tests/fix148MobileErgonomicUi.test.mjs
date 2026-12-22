// fix148: Mobile / Vertical (<= 2:3) ergonomic Bottom Dock UI, Text-Only lock mode,
// Multi-Select toggle, Advanced bottom sheet, Paste pill, and PC/Mobile view switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isPortraitMobileViewport,
  isWideMobileViewport,
  resolveMobileUi,
  getUiModePref,
  setUiModePref,
  getTextOnlyPref,
  setTextOnlyPref,
  blockContainsText,
} from '../src/ui/mobile/mobileMode.js';
import {
  MOBILE_TABS,
  MOBILE_PC_TAB,
  MOBILE_SINGLE_ACTIONS,
  MOBILE_MULTI_ACTIONS,
} from '../src/ui/mobile/mobileDefs.js';
import { MobileShell } from '../src/ui/mobile/mobileShell.js';
import { openAdvancedSheet, openSaveSheet, closeMobileSheet } from '../src/ui/mobile/mobileSheets.js';
import { setupMobileAeBar } from '../src/ui/mobile/mobileAeBar.js';
import { MobileDepotTray } from '../src/ui/mobile/mobileDepotTray.js';
import { attachPinchZoom } from '../src/ui/workspace/pinchZoom.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('fix148.1: all coarse-pointer phones & tablets (portrait or landscape) and <= 3:4 windows resolve to Mobile UI while fine-pointer PCs stay Desktop', () => {
  assert.equal(isPortraitMobileViewport(390, 844, true), true, 'phone portrait -> mobile');
  assert.equal(isPortraitMobileViewport(400, 600, false), true, '2:3 -> mobile');
  assert.equal(isPortraitMobileViewport(768, 1024, true), true, '3:4 portrait tablet -> mobile');
  assert.equal(isPortraitMobileViewport(1024, 768, true), true, '4:3 landscape tablet (pointer:coarse) -> mobile');
  assert.equal(isPortraitMobileViewport(1280, 800, true), true, 'landscape Android tablet (pointer:coarse) -> mobile');
  assert.equal(isPortraitMobileViewport(768, 1024, false), true, '3:4 narrow portrait PC window -> mobile');
  assert.equal(isPortraitMobileViewport(1280, 800, false), false, 'desktop / touchscreen laptop (pointer:fine) -> desktop');

  assert.equal(isWideMobileViewport(390), false, 'phone < 540px keeps 5 spacious tabs');
  assert.equal(isWideMobileViewport(768), true, 'tablet >= 540px gets 6th PC Modu tab');

  assert.equal(resolveMobileUi('auto', 390, 844, true), true);
  assert.equal(resolveMobileUi('auto', 768, 1024, true), true);
  assert.equal(resolveMobileUi('auto', 1024, 768, true), true);
  assert.equal(resolveMobileUi('auto', 1366, 768, false), false);
  assert.equal(resolveMobileUi('mobile', 1440, 900, false), true, 'manual mobile override');
  assert.equal(resolveMobileUi('pc', 1024, 768, true), false, 'manual pc override on tablet');
});

test('fix148.2: mobile dock has 5 phone tabs (+6th PC Modu on tablets; Depo on left-edge tab), sliders icon on Advanced, bgLock removed & conditional OCR inside Zemin', () => {
  assert.deepEqual(MOBILE_TABS.map((t) => t.id), ['blocks', 'insert', 'page', 'bg', 'view']);
  assert.equal(MOBILE_PC_TAB.id, 'pcMode');
  assert.equal(MOBILE_PC_TAB.action, 'uiMode:pc');
  const allCmds = MOBILE_TABS.flatMap((t) => t.items.map((i) => i.cmd));
  assert.equal(allCmds.includes('tool:select'), false, 'no Select button in mobile dock');

  const pageItems = MOBILE_TABS.find((t) => t.id === 'page').items;
  const bgItems = MOBILE_TABS.find((t) => t.id === 'bg').items;
  assert.equal(pageItems.some((i) => i.cmd === 'bgLock') || bgItems.some((i) => i.cmd === 'bgLock'), false, 'bgLock removed from mobile tabs (lives in Gelişmiş / right-click)');
  const ocrItems = bgItems.filter((i) => i.requireOcr);
  assert.deepEqual(ocrItems.map((i) => i.cmd), ['scanMenu', 'tool:restoreArea'], 'OCR tools live conditionally inside Zemin');

  const viewCmds = MOBILE_TABS.find((t) => t.id === 'view').items.map((i) => i.cmd);
  assert.equal(viewCmds.includes('beforeAfter'), false, 'duplicate beforeAfter removed from Görünüm tab in fix177 (lives in top bar)');
  assert.ok(viewCmds.includes('settings'), 'Ayarlar lives inside Görünüm tab');
  assert.ok(viewCmds.includes('uiMode:pc'), 'PC view switch lives inside Görünüm tab for <540px phones');

  assert.deepEqual(
    MOBILE_SINGLE_ACTIONS.map((a) => a.cmd),
    ['edit', 'mobileAdvanced', 'addToDepot', 'delete'],
    'single selection bar is Düzenle · Gelişmiş · Depola · Sil',
  );
  assert.equal(MOBILE_SINGLE_ACTIONS[1].icon, 'sliders', 'Gelişmiş uses sliders icon');
  assert.deepEqual(
    MOBILE_MULTI_ACTIONS.map((a) => a.cmd),
    ['merge', 'addToDepot', 'delete'],
    'multi selection bar is Blokları birleştir · Depola · Sil',
  );
});

test('fix148.3: Advanced sheet excludes page-transfer and flow toggles, includes compact 2x2 cut/copy/center/tilt, layer, bgRemove, bgPin', () => {
  const sheetsSrc = read('../src/ui/mobile/mobileSheets.js');
  assert.match(sheetsSrc, /app\.cmd\('cut'\)/);
  assert.match(sheetsSrc, /app\.cmd\('copy'\)/);
  assert.match(sheetsSrc, /app\.cmd\('alignCenter'\)/);
  assert.match(sheetsSrc, /app\.cmd\('tiltMode'\)/);
  assert.match(sheetsSrc, /layerForward/);
  assert.match(sheetsSrc, /layerFront/);
  assert.match(sheetsSrc, /layerBackward/);
  assert.match(sheetsSrc, /layerBack/);
  assert.match(sheetsSrc, /st\('bgMenu'\)/);
  assert.match(sheetsSrc, /bgPin/);
  assert.doesNotMatch(sheetsSrc, /toPrevPage|toNextPageAdj|makeFree|unfree/, 'pruned desktop-only context actions must not appear in mobile Gelişmiş');
});

test('fix148.4: Text-Only lock, Multi-Select tap toggle, auto-closing sidebar, and Settings UI mode selector are wired', () => {
  const interSrc = read('../src/ui/workspace/interactions.js');
  assert.match(interSrc, /blockedByTextOnly\(blk\)/);
  assert.match(interSrc, /app\.mobileMultiSelect\s*&&\s*tool\s*===\s*'select'/);
  assert.match(interSrc, /app\.isMobileUi\s*&&\s*app\.isMobileUi\(\)\s*&&\s*app\.sidebar\s*&&\s*!app\.sidebar\.collapsed/);
  assert.match(interSrc, /if\s*\(app\.isMobileUi\s*&&\s*app\.isMobileUi\(\)\)\s*return;/);

  // blockContainsText allows tables, framed headings, bordered paragraphs, plain & inserted text,
  // while blocking pure photos, _storyVisual, vector shapes, and pure graphics
  assert.equal(blockContainsText({ parts: [{ kind: 'table', editable: true }] }), true, 'table with text is allowed');
  assert.equal(blockContainsText({ parts: [{ kind: 'mixed', editable: true }] }), true, 'framed/bordered text block is allowed');
  assert.equal(blockContainsText({ parts: [{ kind: 'text', editable: true }] }), true, 'plain text is allowed');
  assert.equal(blockContainsText({ inserted: { type: 'text', text: 'Hi' }, parts: [] }), true, 'inserted text is allowed');
  assert.equal(blockContainsText({ parts: [{ addedTable: true }] }), true, 'inserted table is allowed');
  assert.equal(blockContainsText({ _storyVisual: true, inserted: { type: 'image' }, parts: [] }), false, 'story visual locked');
  assert.equal(blockContainsText({ inserted: { type: 'image' }, parts: [] }), false, 'inserted image locked');
  assert.equal(blockContainsText({ inserted: { type: 'shape' }, parts: [] }), false, 'inserted shape locked');
  assert.equal(blockContainsText({ parts: [{ kind: 'graphic', editable: false }] }), false, 'pure graphic locked');

  // Mobile Düzenle never opens visual stage when editable text sections exist (standalone image still opens stage)
  const aeTbSrc = read('../src/ui/modals/ae/aeToolbar.js');
  assert.match(aeTbSrc, /if\s*\(isMobileAe\(\)\s*&&\s*sections\.length\s*>\s*0\)\s*return\s*false;/);

  const modalsSrc = read('../src/ui/modals/simpleModals.js');
  assert.match(modalsSrc, /settings-ui-mode/);
  assert.match(modalsSrc, /setUiModePref/);

  const html = read('../index.html');
  assert.match(html, /src\/styles\/mobile\.css/);
  assert.match(html, /src\/styles\/mobileModals\.css/);

  // Mobile inserts skip desktop hover-to-place (insertSpot) and 7x6 mouse-hover table grid
  const editCmdsSrc = read('../src/app/editCommands.js');
  assert.match(editCmdsSrc, /if\s*\(this\.isMobileUi\s*&&\s*this\.isMobileUi\(\)\)\s*\{\s*this\.insertTableModal\(\);/);
  assert.match(editCmdsSrc, /if\s*\(instant\s*\|\|\s*\(this\.isMobileUi\s*&&\s*this\.isMobileUi\(\)\)\)/);

  // Verify localStorage helpers fail-safe cleanly in Node without localStorage
  assert.equal(getUiModePref(), 'auto');
  assert.equal(setUiModePref('mobile'), 'mobile');
  assert.equal(getTextOnlyPref(), false);
  assert.equal(setTextOnlyPref(true), true);
});

test('fix148.5: MobileShell & mobileSheets ESM imports resolve cleanly, all mobile i18n keys exist, and tr/en remain 1:1 key-synced', () => {
  assert.equal(typeof MobileShell, 'function');
  assert.equal(typeof openAdvancedSheet, 'function');
  assert.equal(typeof openSaveSheet, 'function');
  assert.equal(typeof closeMobileSheet, 'function');
  assert.equal(typeof setupMobileAeBar, 'function');
  assert.equal(typeof MobileDepotTray, 'function');
  assert.equal(typeof attachPinchZoom, 'function');
  const mobileFiles = [
    '../src/ui/mobile/mobileDefs.js',
    '../src/ui/mobile/mobileShell.js',
    '../src/ui/mobile/mobileSheets.js',
    '../src/ui/mobile/mobileAeBar.js',
    '../src/ui/mobile/mobileDepotTray.js',
  ];
  for (const rel of mobileFiles) {
    const src = read(rel);
    for (const m of src.matchAll(/\bt\('([^']+)'\)|\blabel:\s*'([^']+)'/g)) {
      const k = m[1] || m[2];
      assert.ok(k in tr, `missing TR key "${k}" referenced in ${rel}`);
      assert.ok(k in en, `missing EN key "${k}" referenced in ${rel}`);
    }
    assert.doesNotMatch(src, /h\([^)]*\),\s*icon\(/, `icon() HTML string must be passed via html: option, not child arg in ${rel}`);
  }
  const tk = Object.keys(tr).sort();
  const ek = Object.keys(en).sort();
  assert.deepEqual(tk, ek, 'tr.js and en.js must have identical keys');
});

test('fix148.6: Story pill visible on mobile without turbo button, and total count stays stable (no 13->10 shrink)', async () => {
  const { StoryQueue } = await import('../src/app/storyQueue.js');
  // 13-page PDF: 2 initial flatBg (1 done), 11 unclassified -> then 3 classify as modular, 8 as flatBg (3 more done)
  const pages = Array.from({ length: 13 }, (_, i) => ({
    id: `p${i}`, srcIndex: i, version: 0,
    _targetTier: i < 2 ? 'flatBg' : undefined,
    storyPending: i === 1,
    _storyConverted: i === 0,
  }));
  const q = new StoryQueue({ session: { pages } });
  const st1 = q.getState();
  assert.equal(st1.srcTotal, 13);
  assert.equal(st1.storyTotal, 2);
  assert.equal(st1.unclassifiedCount, 11);
  // 3 pages turn out to be modular, 8 turn out to be flatBg (2 more converted)
  for (let i = 2; i < 5; i++) pages[i]._targetTier = 'modular';
  for (let i = 5; i < 13; i++) { pages[i]._targetTier = 'flatBg'; pages[i].storyPending = i >= 7; pages[i]._storyConverted = i < 7; }
  const st2 = q.getState();
  assert.equal(st2.srcTotal, 13, 'srcTotal stays fixed at 13');
  assert.equal(st2.storyTotal, 10);
  assert.equal(st2.unclassifiedCount, 0);
  assert.equal(st2.srcTotal - st2.storyRemaining - st2.unclassifiedCount, 6, 'done counts converted (3) + ready modular (3) = 6/13');

  const barSrc = read('../src/ui/modals/storyConvertBar.js');
  assert.match(barSrc, /useSrcTotal/);
  assert.match(barSrc, /state\.srcTotal/);

  const mobCss = read('../src/styles/mobile.css');
  assert.match(mobCss, /body\.mobile-ui \.depot-panel\s*\{\s*display:\s*none !important;/);
  assert.doesNotMatch(mobCss, /body\.mobile-ui #right-float-dock\s*\{\s*display:\s*none/);
  assert.match(mobCss, /body\.mobile-ui \.sb-bar-turbo\s*\{\s*display:\s*none !important;/);
});

test('fix148.7 (Phase 1): Mobile Düzenle uses in-place Row 1 drawers, centered title, no Kutu, no 3 color dots, no number spinners, horizontal Symbol/Emoji strips', () => {
  const html = read('../index.html');
  assert.match(html, /src\/styles\/mobileAe\.css/);

  const aeBar = read('../src/ui/mobile/mobileAeBar.js');
  // In-place drawers instead of floating sub-popups
  assert.doesNotMatch(aeBar, /m-ae-subpop/);
  assert.doesNotMatch(aeBar, /mAeBox/);
  for (const id of ['m-ae-drawer-color', 'm-ae-drawer-para', 'm-ae-drawer-space', 'm-ae-drawer-format', 'm-ae-drawer-symbol', 'm-ae-drawer-emoji', 'm-ae-drawer-link']) {
    assert.ok(aeBar.includes(id), `mobileAeBar must build in-place drawer ${id}`);
  }
  assert.match(aeBar, /MOBILE_COLOR_PALETTE/);
  assert.match(aeBar, /SYMBOL_CATEGORIES/);
  assert.match(aeBar, /EMOJI_CATEGORIES/);
  assert.match(aeBar, /m-ae-scroll-strip/);
  assert.match(aeBar, /makeEmojiSprite\('😀'/);

  const aeCss = read('../src/styles/mobileAe.css');
  assert.match(aeCss, /\.modal\.ae \.modal-head > \.grow/);
  assert.match(aeCss, /text-align:\s*center/);
  assert.match(aeCss, /\.m-ae-row1 \.rt-size-unit\s*\{\s*display:\s*none !important;/);
  assert.match(aeCss, /\.m-ae-color-dot/);
  assert.match(aeCss, /::-webkit-inner-spin-button/);
  assert.match(aeCss, /grid-template-columns:\s*repeat\(5,/);
  assert.match(aeCss, /\.m-ae-row1-link/);
});

test('fix148.8 (Phase 2): Mobile canvas toolbars, touch resize handles, tilt overlay flip, crop/cover/shape bars are adapted under body.mobile-ui', () => {
  const modCss = read('../src/styles/mobileModals.css');
  for (const pat of [
    /body\.mobile-ui \.sc-fixed-wrap/,
    /body\.mobile-ui \.block \.handle::after/,
    /body\.mobile-ui \.shape-pt-handle/,
    /body\.mobile-ui \.crop-h::after/,
    /body\.mobile-ui \.fsc-bar/,
    /body\.mobile-ui \.tilt-knob/,
    /body\.mobile-ui \.scan-fill-bar/,
    /body\.mobile-ui \.cover-color-pop/,
    /body\.mobile-ui \.is-pop/,
    /body\.mobile-ui \.spb \.spb-step/,
  ]) {
    assert.match(modCss, pat, `mobileModals.css missing Phase 2 rule ${pat}`);
  }
  const tiltSrc = read('../src/ui/workspace/tiltOverlay.js');
  assert.match(tiltSrc, /mobile-ui/);
  assert.match(tiltSrc, /getBoundingClientRect\(\)/);
});

test('fix148.9 (Phase 3): Welcome screen, standalone image Düzenle, Page Picker, Huge PDF, Export Size, OCR Verify Panel, and dialogs are mobile-adapted', () => {
  const modCss = read('../src/styles/mobileModals.css');
  for (const pat of [
    /body\.mobile-ui \.welcome/,
    /body\.mobile-ui \.modal\.pp-modal/,
    /body\.mobile-ui \.huge-choice-card/,
    /body\.mobile-ui \.exp-size-card/,
    /body\.mobile-ui \.ocr-vpanel/,
    /body\.mobile-ui \.toast/,
  ]) {
    assert.match(modCss, pat, `mobileModals.css missing Phase 3 rule ${pat}`);
  }
  const aeCss = read('../src/styles/mobileAe.css');
  assert.match(aeCss, /body\.mobile-ui \.modal\.ae:not\(\.ae-has-text\)/);
});

test('fix148.10: Hover-only Split modes (Yatay/Dikey/4e Böl) are disabled on mobile, touch-action:none protects finger drag tools, and Paint mode defaults to Seç/pan on touch', () => {
  const splitSrc = read('../src/ui/workspace/splitToolbar.js');
  assert.match(splitSrc, /const isMob = !!\(app && app\.isMobileUi && app\.isMobileUi\(\)\)/);
  assert.match(splitSrc, /isMob \? \{\} : \{/);

  const scSrc = read('../src/ui/workspace/scissors.js');
  assert.match(scSrc, /this\.mode = isMob \? 'box' : \(mode \|\| 'box'\)/);

  const paintSrc = read('../src/ui/workspace/paintSelToolbar.js');
  assert.match(paintSrc, /ps-mode-pan/);
  assert.match(paintSrc, /paint-draw-touch/);

  const modCss = read('../src/styles/mobileModals.css');
  assert.match(modCss, /body\.mobile-ui \.page\.tool-split[\s\S]*?touch-action:\s*none;/);
  assert.match(modCss, /body\.mobile-ui \.page\.tool-lassoCrop/);
  assert.match(modCss, /body\.mobile-ui \.page\.paint-draw-touch/);
});

test('fix148.11: Mobile Paint pre-cutout adjust resamples 6..12 spaced spline dots, interpolates smoothly through every dot, and clamps to page bounds', async () => {
  const { resampleClosedControlPoints, evalClosedCatmullRom } = await import('../src/ui/workspace/mobilePaintAdjust.js');
  // Small circle (perimeter ~125 px at z=1) -> clamped to minimum 6 dots
  const smallCircle = Array.from({ length: 40 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2;
    return { x: 100 + Math.cos(a) * 20, y: 100 + Math.sin(a) * 20 };
  });
  const cSmall = resampleClosedControlPoints(smallCircle, 1);
  assert.equal(cSmall.length, 6, 'small shape clamps to 6 thumb-friendly dots');

  // Huge circle (perimeter ~1885 px at z=1) -> clamped to maximum 12 dots
  const bigCircle = Array.from({ length: 120 }, (_, i) => {
    const a = (i / 120) * Math.PI * 2;
    return { x: 300 + Math.cos(a) * 300, y: 400 + Math.sin(a) * 300 };
  });
  const cBig = resampleClosedControlPoints(bigCircle, 1);
  assert.equal(cBig.length, 12, 'large shape caps at 12 clean dots');

  // Pulling one dot inward smoothly bends the Catmull-Rom curve and passes directly through every dot
  const pulled = cSmall.map((p, idx) => (idx === 0 ? { x: p.x - 8, y: p.y } : { ...p }));
  const dense = evalClosedCatmullRom(pulled, 10, { w: 595, h: 842 });
  assert.equal(dense.length, pulled.length * 10);
  for (let i = 0; i < pulled.length; i++) {
    assert.ok(Math.abs(dense[i * 10].x - pulled[i].x) < 1e-6 && Math.abs(dense[i * 10].y - pulled[i].y) < 1e-6,
      `Catmull-Rom curve must pass directly through control dot ${i}`);
  }
  // Bounds clamping near page edge
  const edgePts = [{ x: 0, y: 50 }, { x: 40, y: 0 }, { x: 80, y: 50 }, { x: 40, y: 100 }];
  const clamped = evalClosedCatmullRom(edgePts, 8, { w: 100, h: 100 });
  assert.ok(clamped.every((p) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100), 'spline stays inside page bounds');
});

test('fix148.12: Native confirm() replaced with in-app modal, and mobile Paint Kes creates permanent movable cutouts', async () => {
  const mainSrc = read('../src/main.js');
  assert.doesNotMatch(mainSrc, /\bconfirm\s*\(/, 'main.js must use in-app askConfirmReplaceDoc instead of ugly browser confirm()');
  assert.match(mainSrc, /askConfirmReplaceDoc/);

  const { cleanupTransientScanSelections } = await import('../src/engines/image/scanRegionOps.js');
  const page = {
    blocks: [
      { id: 'transient1', _scanCutout: true, _scanOrigin: { x: 0, y: 0, w: 50, h: 50, unpunched: true } },
      { id: 'perm1', _scanCutout: true, _scanOrigin: { x: 60, y: 60, w: 50, h: 50, unpunched: true, permanent: true } },
    ],
  };
  const changed = cleanupTransientScanSelections(page, null);
  assert.equal(changed, true);
  assert.deepEqual(page.blocks.map((b) => b.id), ['perm1'], 'permanent mobile Paint Kes cutout survives deselect and subsequent cuts');

  const { loadRecentEmojis, recordRecentEmoji } = await import('../src/ui/modals/ae/aeSymbolCatalog.js');
  const mem = new Map();
  const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(loadRecentEmojis(st), []);
  recordRecentEmoji('😀', st);
  recordRecentEmoji('🏆', st);
  recordRecentEmoji('😀', st);
  assert.deepEqual(loadRecentEmojis(st), ['😀', '🏆'], 'recent emojis deduplicate and sort most-recent first');

  const modCss = read('../src/styles/mobileModals.css');
  assert.match(modCss, /body\.mobile-ui \.dp-margins-custom:not\(\[hidden\]\)/);
  const aeCss = read('../src/styles/mobileAe.css');
  assert.match(aeCss, /flex-direction:\s*row !important;/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';
import { createDefaultShape, MOBILE_SHAPE_SCALE } from '../src/engines/shapes/shapeGeom.js';
import { STANDALONE_EMOJI_PT, MOBILE_STANDALONE_EMOJI_PT } from '../src/ui/modals/ae/standaloneEmojiSize.js';
import { punchOriginRect, updateScanHoleFill, findScanHoleAt } from '../src/engines/image/scanRegionOps.js';
import { SEEN_LEFT_DRAWER_KEY } from '../src/ui/sidebar/sidebar.js';
import { MOBILE_INSERT_TEXT_PT } from '../src/app/editCommands.js';

const readSrc = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('Paket2.1: contextMenu delegates to mobile bottom sheet on mobile-ui & mobilePaket2.css bounds all 4 small popovers', () => {
  const cm = readSrc('src/ui/workspace/contextMenu.js');
  const ms = readSrc('src/ui/mobile/mobileSheets.js');
  const css = readSrc('src/styles/mobilePaket2.css');
  assert.ok(cm.includes('openContextMenuSheet'), 'contextMenu imports openContextMenuSheet');
  assert.ok(cm.includes("classList.contains('mobile-ui')"), 'contextMenu detects mobile-ui');
  assert.ok(ms.includes('export function openContextMenuSheet'), 'mobileSheets exports openContextMenuSheet');
  for (const sel of ['.crop-pop', '.cover-color-pop', '.bx-pop', '.rt-sp-pop']) {
    assert.ok(css.includes(sel), 'mobilePaket2.css styles ' + sel);
  }
});

test('Paket2.2: TR/EN i18n keys are strictly 1:1 and Turkish menu labels use consistent Title Case', () => {
  const tk = Object.keys(TR);
  const ek = Object.keys(EN);
  assert.deepEqual(tk.filter((k) => !(k in EN)), [], 'no TR-only keys');
  assert.deepEqual(ek.filter((k) => !(k in TR)), [], 'no EN-only keys');
  assert.equal(TR.rbRemoveWm, 'Filigranı Kaldır');
  assert.equal(TR.imageModeBtn, 'Görsel Mod');
  assert.equal(TR.insertText, 'Metin Ekle');
  assert.equal(TR.insertImage, 'Görsel Ekle');
  assert.equal(TR.mTblStyleBtn, 'Tablo Stili');
  assert.equal(TR.mTblBackBtn, 'Tabloya Dön');
  assert.equal(TR.mMultiBox, 'Alan Seç');
  assert.equal(TR.mMultiTap, 'Tek Tek Seç');
  assert.equal(TR.ocrScan, 'Metin Tara');
  assert.equal(TR.bgLock, 'Arka Planı Sabitle');
});

test('Paket2.3 & 2.4: Mobile Düzenle wires Tablo Stili view swap & Image Editing bottom bar', () => {
  const tb = readSrc('src/ui/modals/ae/aeToolbar.js');
  const tbl = readSrc('src/ui/mobile/mobileAeTableStyle.js');
  const img = readSrc('src/ui/mobile/mobileAeImageBar.js');
  const css = readSrc('src/styles/mobilePaket2.css');
  assert.ok(tb.includes('setupMobileAeTableStyle'), 'aeToolbar wires mobile table style');
  assert.ok(tb.includes('setupMobileAeImageBar'), 'aeToolbar wires mobile image bar');
  assert.ok(tbl.includes('m-ae-tbl-style-btn') && tbl.includes('m-ae-tbl-back-btn'));
  for (const id of ['replace', 'crop', 'retouch', 'del', 'layer', 'ocr', 'link']) {
    assert.ok(img.includes("'" + id + "'"), 'mobile image bar includes ' + id);
  }
  assert.ok(css.includes('.m-ae-img-mode .ae-img-pill') && css.includes('display: none !important'));
});

test('Paket2.5: Mobile Çoklu Seçim provides Alan Seç (default) / Tek Tek Seç toggles and bottom ✕ close button', () => {
  const shell = readSrc('src/ui/mobile/mobileShell.js');
  const ih = readSrc('src/ui/workspace/interactionHelpers.js');
  assert.ok(shell.includes('m-multi-box') && shell.includes('m-multi-tap'));
  assert.ok(shell.includes('m-multi-close') && shell.includes("'✕'"));
  assert.ok(shell.includes("this.app.mobileMultiMode = 'box'"));
  assert.ok(ih.includes('export function isMobileBoxMultiSelect'));
});

test('Paket2.6: Görsel Mod has Görsel Mod ✕ exit button, transparent default cutout hole, and clickable hole lookup', () => {
  const pst = readSrc('src/ui/workspace/paintSelToolbar.js');
  const sfb = readSrc('src/ui/workspace/scanFillBar.js');
  assert.ok(pst.includes('ps-exit-image-mode') && pst.includes("t('imageModeBtn') + ' ✕'"));
  assert.ok(sfb.includes('sfb-transparent'));

  const page = { id: 'p1', w: 595, h: 842, blocks: [], erase: [] };
  assert.equal(punchOriginRect(page, { x: 40, y: 50, w: 100, h: 60 }), true);
  const hole = page.erase[0];
  assert.equal(hole.mode, 'transparent');
  assert.equal(hole.fill, undefined);
  assert.equal(findScanHoleAt(page, { x: 80, y: 75 }), hole);
  assert.equal(findScanHoleAt(page, { x: 10, y: 10 }), null);

  assert.equal(updateScanHoleFill(page, hole._scanHoleId, { type: 'solid', c: [200, 220, 255] }), true);
  assert.deepEqual(hole.fill.c, [200, 220, 255]);
  assert.equal(updateScanHoleFill(page, hole._scanHoleId, 'transparent'), true);
  assert.equal(hole.mode, 'transparent');
  assert.equal(hole.fill, undefined);
});

test('Paket2.7: First-open Sayfalar/Depo onboarding hint uses pdfflow.* localStorage key and runs once', () => {
  assert.ok(SEEN_LEFT_DRAWER_KEY.startsWith('pdfflow.'));
  const sb = readSrc('src/ui/sidebar/sidebar.js');
  assert.ok(sb.includes('collapseForMobileStart()') && sb.includes('sb-hint-pulse'));
});

test('Paket2.8: ShapePropsBar fixes Dolgu fill picker (quick swatches + native overlay input/change) and compact mobile .spb', () => {
  const spb = readSrc('src/ui/workspace/shapePropsBar.js');
  const css = readSrc('src/styles/mobilePaket2.css');
  assert.ok(spb.includes('QUICK_FILLS') && spb.includes('spb-fill-pop'));
  assert.ok(spb.includes('oninput: onFillPick') && spb.includes('onchange: onFillPick'));
  assert.ok(spb.includes('oninput: onStrokePick') && spb.includes('onchange: onStrokePick'));
  assert.ok(css.includes('body.mobile-ui .spb') && css.includes('max-width: calc(100vw - 16px)'));
});

test('Paket2.9: Mobile defaults scale up inserted shapes (~1.45x), text (20pt), and standalone emojis (52pt) while PC is unchanged', () => {
  assert.equal(MOBILE_SHAPE_SCALE, 1.45);
  assert.equal(MOBILE_INSERT_TEXT_PT, 20);
  assert.equal(STANDALONE_EMOJI_PT, 36);
  assert.equal(MOBILE_STANDALONE_EMOJI_PT, 52);

  for (const sh of ['rect', 'ellipse', 'triangle', 'line', 'arrow', 'curvedArrow']) {
    const pc = createDefaultShape(sh);
    const mob = createDefaultShape(sh, { mobile: true });
    assert.equal(mob.bw, Math.round(pc.bw * MOBILE_SHAPE_SCALE), sh + ' mobile bw');
    assert.equal(mob.bh, Math.round(pc.bh * MOBILE_SHAPE_SCALE), sh + ' mobile bh');
  }
  assert.equal(createDefaultShape('rect').bw, 144);
  assert.equal(createDefaultShape('ellipse').bw, 112);
});

test('Paket2.10: All modified and added source files stay <= 750 lines', () => {
  const touched = [
    'src/i18n/tr.js', 'src/i18n/en.js', 'src/i18n/trExtra.js', 'src/i18n/enExtra.js',
    'src/ui/mobile/mobileSheets.js', 'src/ui/mobile/mobileShell.js',
    'src/ui/mobile/mobileAeTableStyle.js', 'src/ui/mobile/mobileAeImageBar.js',
    'src/ui/workspace/contextMenu.js', 'src/ui/workspace/paintSelToolbar.js',
    'src/ui/workspace/scanFillBar.js', 'src/ui/workspace/shapePropsBar.js',
    'src/ui/workspace/pdfPageView.js', 'src/ui/workspace/interactionHelpers.js',
    'src/ui/workspace/interactions.js', 'src/ui/modals/ae/aeToolbar.js',
    'src/ui/modals/ae/standaloneEmojiSize.js', 'src/ui/sidebar/sidebar.js',
    'src/engines/image/scanRegionOps.js', 'src/engines/shapes/shapeGeom.js',
    'src/app/editCommands.js', 'src/main.js', 'src/styles/mobilePaket2.css',
  ];
  for (const rel of touched) {
    const lines = readSrc(rel).split('\n').length;
    assert.ok(lines <= 750, `${rel} has ${lines} lines (> 750)`);
  }
});

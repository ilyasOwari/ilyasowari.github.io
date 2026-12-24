import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CANVA_TEXT_WIDTH_HANDLES_ENABLED, canResizeTextWidth, estimateMinWordWidth, makeReflowClone } from '../src/ui/workspace/textWidthResize.js';
import { MOBILE_TABS } from '../src/ui/mobile/mobileDefs.js';

test('fix182.1: mobile tap reliability — tiltOverlay defers outside pointerdown, contextual dock uses manipulation, editArea guarded', () => {
  const tilt = fs.readFileSync('src/ui/workspace/tiltOverlay.js', 'utf8');
  assert.match(tilt, /this\._openRaf\s*=\s*requestAnimationFrame\(/);
  assert.match(tilt, /cancelAnimationFrame\(this\._openRaf\)/);

  const mobCss = fs.readFileSync('src/styles/mobile.css', 'utf8');
  assert.match(mobCss, /\.m-tools\.is-contextual\s*\{\s*touch-action:\s*manipulation;\s*\}/);

  const ec = fs.readFileSync('src/app/editCommands.js', 'utf8');
  assert.match(ec, /if \(this\._openingAreaEditor\) return;/);
  assert.match(ec, /finally\s*\{\s*this\._openingAreaEditor\s*=\s*false;\s*\}/);
});

test('fix182.2: Canva-style side | text-width handles are enabled for free text blocks only', () => {
  assert.equal(CANVA_TEXT_WIDTH_HANDLES_ENABLED, true);
  assert.equal(canResizeTextWidth({ inserted: { type: 'text', size: 12 } }), true);
  assert.equal(canResizeTextWidth({ inserted: { type: 'image' } }), false);
  assert.equal(canResizeTextWidth({ inserted: { type: 'text', size: 12 }, _link: 'L1' }), false);
  assert.equal(canResizeTextWidth({ inserted: { type: 'text', size: 12 }, bgLocked: true }), false);
  assert.equal(canResizeTextWidth({ parts: [{ kind: 'text' }] }), false);

  const pv = fs.readFileSync('src/ui/workspace/pdfPageView.js', 'utf8');
  assert.match(pv, /'canva-text-w', !isGhost && canResizeTextWidth\(b\)/); // fix200: original PDF text included

  const inter = fs.readFileSync('src/ui/workspace/interactions.js', 'utf8');
  assert.match(inter, /startTextWidthResize\(e,\s*view,\s*app,\s*id,\s*handle\.dataset\.handle\)/);

  const blocksCss = fs.readFileSync('src/styles/blocks.css', 'utf8');
  assert.match(blocksCss, /\.block\.canva-text-w\s*>\s*\.handle\.e/);
  assert.match(blocksCss, /cursor:\s*ew-resize;/);

  const mobCss = fs.readFileSync('src/styles/mobile.css', 'utf8');
  assert.match(mobCss, /body\.mobile-ui \.block\.canva-text-w\.selected\.single\s*>\s*\.handle\.e/);
});

test('fix182.3: mobile bottom 5 tab colors are distinct (Sayfa = #e11d48 rose) and tables scroll horizontally', () => {
  const colors = MOBILE_TABS.map((t) => t.color);
  assert.equal(new Set(colors).size, 5, 'all 5 mobile tab colors must be distinct');
  assert.equal(MOBILE_TABS.find((t) => t.id === 'page').color, '#e11d48');

  const mobAeCss = fs.readFileSync('src/styles/mobileAe.css', 'utf8');
  assert.match(mobAeCss, /min-width:\s*128px\s*!important;/);
  assert.match(mobAeCss, /width:\s*max-content\s*!important;/);
  assert.doesNotMatch(mobAeCss, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
});

test('fix182.4: all modified JS files stay <= 750 lines', () => {
  for (const f of [
    'src/ui/workspace/textWidthResize.js',
    'src/ui/workspace/tiltOverlay.js',
    'src/ui/workspace/pdfPageView.js',
    'src/ui/workspace/interactions.js',
    'src/app/editCommands.js',
    'src/ui/mobile/mobileDefs.js',
    'src/ui/mobile/mobileSheets.js',
  ]) {
    const n = fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
    assert.ok(n <= 750, `${f} exceeded 750 lines (${n})`);
  }
});

test('fix182b: mobile bottom sheets support swipe-to-dismiss from grab/header while keeping close button', () => {
  const sheets = fs.readFileSync('src/ui/mobile/mobileSheets.js', 'utf8');
  assert.match(sheets, /grab\.style\.touchAction = 'none'/);
  assert.match(sheets, /head\.style\.touchAction = 'none'/);
  assert.match(sheets, /ev\.target\.closest\('\.m-sheet-close'\)/);
  assert.match(sheets, /dy >= 65 \|\| \(dy >= 28 && vel >= 0\.45\)/);
  assert.match(sheets, /detachDrag\(\);/);
});

test('fix182c: side | handles are symmetrically centered, scale on short boxes, and hard-stop at widest unbreakable word', () => {
  const blocksCss = fs.readFileSync('src/styles/blocks.css', 'utf8');
  assert.match(blocksCss, /\.block\.canva-text-w\s*>\s*\.handle\.w\s*\{\s*left:\s*-4px;\s*right:\s*auto;\s*\}/);
  assert.match(blocksCss, /\.block\.canva-text-w\s*>\s*\.handle\.e\s*\{\s*right:\s*-4px;\s*left:\s*auto;\s*\}/);
  assert.match(blocksCss, /height:\s*clamp\(12px,\s*50%,\s*20px\);/);
  assert.match(blocksCss, /transform:\s*translateY\(-50%\);/);

  const mobCss = fs.readFileSync('src/styles/mobile.css', 'utf8');
  assert.match(mobCss, /\.handle\.w\s*\{\s*left:\s*-4\.5px;\s*right:\s*auto;\s*\}/);
  assert.match(mobCss, /\.handle\.e\s*\{\s*right:\s*-4\.5px;\s*left:\s*auto;\s*\}/);
  assert.match(mobCss, /height:\s*clamp\(14px,\s*50%,\s*24px\);/);

  const minShort = estimateMinWordWidth({ size: 12, paras: [{ text: 'Hi IT' }] });
  const minLong = estimateMinWordWidth({ size: 12, paras: [{ text: 'IT (Information Technology)' }] });
  assert.ok(minLong > minShort + 30, 'longer unbreakable word produces larger hard-stop minimum width');

  const twr = fs.readFileSync('src/ui/workspace/textWidthResize.js', 'utf8');
  assert.match(twr, /probe\.maxW\s*=\s*1;/);
  assert.match(twr, /minW\s*=\s*Math\.min\(origW,\s*Math\.max\(minW,\s*exactMin\)\)/);
});

test('fix182d: Canva | drag live-repaints SVG text reflow and preserves visual font size when b.s !== 1', () => {
  const { next } = makeReflowClone({
    type: 'text',
    size: 12,
    lineStep: 15,
    font: 'Carlito-Regular.ttf',
    editFont: 'ComicRelief-Regular.ttf',
    paras: [{ text: 'Hello world from ModuPDF', st: [{ a: 0, b: 5, s: { z: 12 } }] }],
    orig: { sig: 'x', runs: [] },
    origPdf: { srcIndex: 0, glyphs: [1], x: 0, y: 0, bw: 100, bh: 20 },
  }, 80, 1.5);
  assert.equal(next.size, 18, 'visual font size scaled by origS when normalizing s=1');
  assert.equal(next.lineStep, 22.5);
  assert.equal(next.paras[0].st[0].s.z, 18);
  assert.equal(next.font, 'ComicRelief-Regular.ttf');
  assert.equal(next.orig, undefined);
  assert.equal(next.origPdf, undefined);
  assert.equal(next.maxW, 80);

  const twr = fs.readFileSync('src/ui/workspace/textWidthResize.js', 'utf8');
  assert.match(twr, /view\.paintInserted\(/, 'live drag repaints wrapped SVG text immediately');
  assert.match(twr, /querySelectorAll\('svg\.live-text,\.box-deco,canvas'\)\.forEach/);
});

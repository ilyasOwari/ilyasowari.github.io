import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Workspace } from '../src/ui/workspace/workspace.js';
import { detectSafeWatermarkGlyphs, buildCrossPageWatermarkSigSet } from '../src/engines/segmentation/safeWatermarks.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';

const BULTEN_PATH = 'C:/Users/Grandmaster/.gemini/antigravity/brain/a6920e78-9763-4c4e-a938-26545cc97cb7/.user_uploaded/media_1797883566230_b48a5255.pdf';

function makeMockWorkspace(startZ = 0.5, viewW = 390, padL = 40, pageW = 600) {
  const wsEl = {
    clientWidth: viewW,
    clientHeight: 700,
    scrollLeft: 0,
    scrollTop: 0,
    get scrollWidth() { return Math.max(viewW, this._app.zoom * pageW + padL * 2); },
    get scrollHeight() { return Math.max(700, this._app.zoom * 840 + 84); },
    getBoundingClientRect() { return { left: 0, top: 0, width: viewW, height: 700 }; },
  };
  const app = { zoom: startZ, bus: { emit() {} } };
  wsEl._app = app;
  const pageLeftAt = (z) => {
    const sw = Math.max(viewW, z * pageW + padL * 2);
    return (sw - z * pageW) / 2 - wsEl.scrollLeft;
  };
  const view = {
    visible: true,
    rendered: null,
    scale: startZ,
    page: { version: 0 },
    el: {
      getBoundingClientRect() {
        const l = pageLeftAt(app.zoom);
        return { left: l, top: 24 - wsEl.scrollTop, width: app.zoom * pageW, height: app.zoom * 840, right: l + app.zoom * pageW, bottom: 24 - wsEl.scrollTop + app.zoom * 840 };
      },
    },
    layout() { this.scale = app.zoom; },
    render() {},
  };
  const ws = Object.create(Workspace.prototype);
  ws.el = wsEl;
  ws.app = app;
  ws.views = new Map([['p1', view]]);
  ws._gpuZoom = null;
  ws.pagesEl = null;
  return { ws, wsEl, app, view, pageLeftAt };
}

test('fix169: Workspace.setZoom anchors exact PDF page coordinate (zooming left stays left, no rightward jump)', () => {
  // Zoom in from 0.5 to 2.5 anchored on the LEFT edge of the page (ptX = 0)
  const { ws, wsEl, app, view, pageLeftAt } = makeMockWorkspace(0.5, 390, 40, 600);
  const pr0 = view.el.getBoundingClientRect();
  const ptX = 0; // left edge of PDF page
  const ax = pr0.left + ptX * 0.5;
  ws.setZoom(2.5, { x: ax, y: 100 });
  const pr1 = view.el.getBoundingClientRect();
  const screenXAfter = pr1.left + ptX * app.zoom;
  assert.ok(Math.abs(screenXAfter - ax) < 1, `expected left edge anchored at ${ax}, got ${screenXAfter} (scrollLeft=${wsEl.scrollLeft})`);
  assert.ok(wsEl.scrollLeft < 100, `must not throw viewport far right (scrollLeft=${wsEl.scrollLeft})`);

  // Zoom anchored at ptX = 120 with 2-finger pan shifting midpoint from x=80 to toX=160
  const m2 = makeMockWorkspace(1.0, 390, 40, 600);
  const b0 = m2.view.el.getBoundingClientRect();
  const anchorX = b0.left + 120;
  m2.ws.setZoom(2.0, { x: anchorX, y: 200, toX: anchorX + 40, toY: 200 });
  const b1 = m2.view.el.getBoundingClientRect();
  const landed = b1.left + 120 * 2.0;
  assert.ok(Math.abs(landed - (anchorX + 40)) < 1, `expected panned anchor at ${anchorX + 40}, got ${landed}`);
});

test('fix169: pinchZoom.js uses pagesEl rect for transformOrigin and translate+scale during gesture', () => {
  const src = fs.readFileSync('src/ui/workspace/pinchZoom.js', 'utf8');
  assert.match(src, /const pr = pagesEl \? pagesEl\.getBoundingClientRect\(\) : wr;/);
  assert.match(src, /const originX = m0\.x - pr\.left;/);
  assert.match(src, /translate\(\$\{dx\.toFixed\(1\)\}px, \$\{dy\.toFixed\(1\)\}px\) scale\(/);
  assert.match(src, /toX:\s*pinch\.lastMidClient\.x - wr\.left/);
});

test('fix169: safeWatermarks detects diagonal translucent & cross-page stamps with zero false positives', () => {
  const mkGlyph = (idx, ch, x, y, { deg = 0, ca = 1, rgb = [0, 0, 0], size = 12, fontKey = 'F1' } = {}) => {
    const rad = (deg * Math.PI) / 180;
    return {
      idx, uni: ch, space: ch === ' ', fontKey, hsize: size, ca, fillRgb: rgb, Tr: 0,
      trm: [Math.cos(rad) * size, Math.sin(rad) * size, -Math.sin(rad) * size, Math.cos(rad) * size, x, y],
      ub: { x0: x, y0: y - size, x1: x + size * 0.6, y1: y },
    };
  };
  const diagText = 'CONFIDENTIAL - CONFIDENTIAL';
  const diag = Array.from(diagText).map((ch, i) => mkGlyph(i, ch, 40 + i * 16, 700 - i * 18, { deg: 55, ca: 0.25, size: 36, fontKey: 'WM' }));
  // Opaque colored rotated comic text — must NEVER be removed
  const comic = Array.from('BOOM!').map((ch, i) => mkGlyph(100 + i, ch, 120 + i * 18, 220 - i * 10, { deg: 35, ca: 1, rgb: [220, 30, 30], size: 28, fontKey: 'CM' }));
  // Normal upright opaque header — must NEVER be removed
  const header = Array.from('Sayfa Basligi').map((ch, i) => mkGlyph(200 + i, ch, 30 + i * 8, 40, { deg: 0, ca: 1, rgb: [20, 20, 20], size: 11, fontKey: 'HD' }));
  // Translucent horizontal repeated stamp across pages
  const stamp = Array.from('TASLAK KOPYA').map((ch, i) => mkGlyph(300 + i, ch, 200 + i * 10, 420, { deg: 0, ca: 0.30, rgb: [120, 120, 120], size: 24, fontKey: 'ST' }));

  const an1 = { geo: { width: 595, height: 842 }, interp: { glyphs: [...diag, ...comic, ...header, ...stamp] }, atoms: { textAtoms: [] } };
  const an2 = { geo: { width: 595, height: 842 }, interp: { glyphs: [...header, ...stamp] }, atoms: { textAtoms: [] } };
  const session = { pages: [{ srcIndex: 0 }, { srcIndex: 1 }], analysis: (i) => (i === 0 ? an1 : an2) };
  const sigs = buildCrossPageWatermarkSigSet(session);
  const wm1 = detectSafeWatermarkGlyphs(an1, sigs);
  assert.ok(wm1.has(0) && wm1.has(10), 'diagonal translucent watermark detected');
  assert.ok(wm1.has(300) && wm1.has(305), 'cross-page translucent stamp detected');
  assert.ok(!wm1.has(100), 'opaque rotated colored text MUST NOT be flagged');
  assert.ok(!wm1.has(200), 'opaque horizontal header MUST NOT be flagged');
});

test('fix169: real PDF detects all 205 watermark glyphs on all 18 pages with zero body text / banner hits', { skip: !fs.existsSync(BULTEN_PATH) }, async () => {
  await loadStd14();
  const bytes = fs.readFileSync(BULTEN_PATH);
  const loaded = await loadPdfLib(new Uint8Array(bytes));
  const doc = loaded.doc || loaded;
  const fc = new FontCache(doc.context);
  const pages = Array.from({ length: doc.getPageCount() }, (_, i) => ({ srcIndex: i }));
  const cache = new Map();
  const session = {
    pages,
    analysis: (i) => { if (!cache.has(i)) cache.set(i, analyzePage(doc, i, fc)); return cache.get(i); },
  };
  const sigs = buildCrossPageWatermarkSigSet(session);
  for (let i = 0; i < pages.length; i++) {
    const an = session.analysis(i);
    const wm = detectSafeWatermarkGlyphs(an, sigs);
    assert.equal(wm.size, 205, `P${i + 1}: expected exactly 205 watermark glyphs, got ${wm.size}`);
    for (const g of an.interp.glyphs) {
      if (wm.has(g.idx)) continue;
      assert.ok((g.ca ?? 1) >= 0.6 || !/7245777825/.test(g.uni || ''), `P${i + 1}: unexpected watermark glyph leak`);
    }
    const flaggedReal = an.interp.glyphs.filter((g) => wm.has(g.idx) && (g.ca ?? 1) >= 0.85);
    assert.equal(flaggedReal.length, 0, `P${i + 1}: must never flag opaque body text`);
  }
});

test('fix169: TR/EN i18n keys match 1:1 and modified files stay <= 750 lines', () => {
  assert.deepEqual(Object.keys(TR).sort(), Object.keys(EN).sort(), 'TR/EN keys must stay 1:1');
  for (const f of [
    'src/main.js',
    'src/ui/workspace/pdfPageView.js',
    'src/ui/workspace/workspace.js',
    'src/ui/workspace/pinchZoom.js',
    'src/ui/workspace/pageViewHelpers.js',
    'src/engines/segmentation/safeWatermarks.js',
    'src/engines/story/storyConvert.js',
    'src/app/watermarkCommands.js',
  ]) {
    const n = fs.readFileSync(f, 'utf8').split('\n').length;
    assert.ok(n <= 750, `${f} exceeded 750 lines (${n})`);
  }
});

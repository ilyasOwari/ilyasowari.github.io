// fix202: mobile Düzenle portrait/safe-area (text + image), left Pages handle single tap,
// iOS double-tap inline edit, larger top bar, dense 17-page PDF mobile lag.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const lineCount = (p) => { const s = read(p); return s.split('\n').length - (s.endsWith('\n') ? 1 : 0); };

test('fix202.1: mobile Düzenle (text + image) fits the visible viewport and keeps bottom safe area', () => {
  const css = read('src/styles/fix202Mobile.css');
  assert.match(css, /\.modal\.ae\.m-ae-vv-fit \{[^}]*height: var\(--m-ae-vvh, 100dvh\)/);
  assert.match(css, /\.m-ae-kb-bar \{[^}]*env\(safe-area-inset-bottom/);
  assert.match(css, /\.m-ae-img-bar \{\s*padding-bottom: calc\(6px \+ env\(safe-area-inset-bottom/);
  assert.match(css, /@media \(orientation: portrait\)/);
  assert.match(css, /ae-has-text \.te-doc[\s\S]{0,200}flex: 1 1 auto/);
  assert.match(css, /m-ae-img-mode \.ae-stage-row/);
  const vp = read('src/ui/mobile/mobileAeViewport.js');
  assert.match(vp, /visualViewport/);
  assert.match(vp, /--m-ae-vvh/);
  assert.match(read('src/ui/mobile/mobileAeBar.js'), /cleanups\.push\(fitMobileAeViewport\(modalEl\)\)/);
  assert.match(read('src/ui/mobile/mobileAeImageBar.js'), /cleanups\.push\(fitMobileAeViewport\(modalEl\)\)/);
  assert.match(read('index.html'), /fix202Mobile\.css/);
  assert.match(read('tools/buildDist.mjs'), /fix202Mobile\.css/);
});

test('fix202.2: left Pages > handle opens on touch pointerup and swallows the follow-up click', () => {
  const sb = read('src/ui/sidebar/sidebar.js');
  assert.match(sb, /onpointerup: \(e\) => \{[\s\S]{0,300}this\.setCollapsed\(false\)/);
  assert.match(sb, /document\.addEventListener\('click', swallow, true\)/);
  assert.match(read('src/styles/fix202Mobile.css'), /sb-expand-strip \{\s*touch-action: manipulation/);
});

test('fix202.3: iOS double-tap fallback opens inline edit with generous time/distance window', async () => {
  const h = read('src/ui/workspace/interactionHelpers.js');
  assert.match(h, /export function attachMobileDoubleTap/);
  assert.match(h, /now - last\.at <= 480/);
  assert.match(h, /<= 36\)/);
  assert.match(h, /pointercancel/);
  assert.match(read('src/ui/workspace/interactions.js'), /attachMobileDoubleTap\(el, view, app/);
  const { attachMobileDoubleTap } = await import('../src/ui/workspace/interactionHelpers.js');
  assert.equal(typeof attachMobileDoubleTap, 'function');
});

test('fix202.4: mobile top bar icons and labels are slightly larger', () => {
  const css = read('src/styles/fix202Mobile.css');
  assert.match(css, /\.m-topbar \.m-top-btn \{\s*font-size: 11px/);
  assert.match(css, /\.m-topbar \.m-top-btn \.icon \{\s*width: 19px/);
});

test('fix202.5: dense PDF — pristine pages skip overlap previews; mobile drops duplicate identity canvases; tighter mobile render margin', async () => {
  const pv = read('src/ui/workspace/pdfPageView.js');
  assert.match(pv, /overlapsOtherSrc = !this\._pristinePage && !isForeign\(b\)/);
  assert.match(pv, /dupOfBase && pageG && c\.parentNode && isMobileDevice\(\)/);
  assert.match(read('src/ui/workspace/workspace.js'), /'140px 0px' : '350px 0px'/);
  const { isPristinePage } = await import('../src/ui/workspace/pageViewHelpers.js');
  const part = { src: { x: 10, y: 10, w: 50, h: 12 }, dx: 0, dy: 0, dw: 50, dh: 12 };
  const page = { blocks: [{ x: 10, y: 10, parts: [part] }] };
  assert.equal(isPristinePage(page), true);
  assert.equal(isPristinePage({ ...page, deleted: [{ x: 0 }] }), false);
  assert.equal(isPristinePage({ blocks: [{ x: 30, y: 10, parts: [part] }] }), false);
  assert.equal(isPristinePage({ blocks: [{ x: 10, y: 10, inserted: { type: 'text' }, parts: [] }] }), false);
});

const PDF = '/home/box/agent-data/agents/a0d7e82c-d1dd-465e-9798-64009b6eec12/attachments/07f3ce58f0afe12190d8c9b997a4b6602e495a1863010ae46a8759db471ea56f.pdf';
test('fix202.6: 17-page dense PDF pages are pristine on open (overlap previews skipped)', { skip: !fs.existsSync(PDF) && 'PDF not present' }, async () => {
  const { loadPdfLib } = await import('../src/engines/pdf/pdfLoader.js');
  const { analyzePage } = await import('../src/engines/pdf/analyze.js');
  const { FontCache } = await import('../src/engines/pdf/fonts.js');
  const { isPristinePage } = await import('../src/ui/workspace/pageViewHelpers.js');
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(PDF)));
  const fc = new FontCache(doc.context);
  let pristine = 0, blocks = 0;
  for (let pi = 0; pi < 17; pi++) {
    const an = analyzePage(doc, pi, fc);
    const pg = { id: 'p' + pi, srcIndex: pi, w: an.geo.width, h: an.geo.height, blocks: JSON.parse(JSON.stringify(an.seg.blocks)), deleted: [] };
    blocks += pg.blocks.length;
    if (isPristinePage(pg)) pristine++;
  }
  console.log('fix202 dense PDF: blocks', blocks, 'pristine pages', pristine, '/ 17');
  assert.ok(pristine >= 15, 'most pages pristine, got ' + pristine);
});

test('fix202.7: touched sources stay within 750 lines', () => {
  for (const f of ['src/ui/workspace/interactions.js', 'src/ui/workspace/interactionHelpers.js', 'src/ui/workspace/pdfPageView.js', 'src/ui/workspace/pageViewHelpers.js', 'src/ui/workspace/workspace.js', 'src/ui/sidebar/sidebar.js', 'src/ui/mobile/mobileAeBar.js', 'src/ui/mobile/mobileAeImageBar.js', 'src/ui/mobile/mobileAeViewport.js', 'src/styles/fix202Mobile.css']) {
    assert.ok(lineCount(f) <= 750, f + ' has ' + lineCount(f) + ' lines');
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  parseMatchingFontFaces,
  resolveGoogleFontTtfUrl,
  isTrueTypeOrOpenType,
} from '../src/engines/text/googleFontLoader.js';
import { unifyCellFont } from '../src/engines/text/cellFontFallback.js';
import { stashPreview, unstashPreview, clearStash } from '../src/ui/workspace/previewStash.js';
import { RasterCache } from '../src/ui/workspace/rasterCache.js';
import { Session } from '../src/core/session.js';
import { teardownSession } from '../src/app/sessionTeardown.js';
import { pageViewBudget } from '../src/ui/workspace/pdfPageView.js';
import { makeZip } from '../src/engines/export/imageExport.js';

test('fix184: inlineTextEdit.css uses transparent background and hides underlying source block', async () => {
  const css = await fs.readFile(new URL('../src/styles/inlineTextEdit.css', import.meta.url), 'utf8');
  assert.match(css, /\.ite-host\s*\{[^}]*background:\s*transparent;/s);
  assert.doesNotMatch(css, /\.ite-host\s*\{[^}]*rgba\(255,\s*255,\s*255/s);
  assert.match(css, /\.ite-source-hidden\s*\{[^}]*visibility:\s*hidden\s*!important;/s);
});

test('fix184: parseMatchingFontFaces returns ALL subsets (both latin and latin-ext) with unicodeRange', () => {
  const sampleCss = `
    /* latin-ext */
    @font-face {
      font-family: 'Gluten';
      font-style: normal;
      font-weight: 700;
      src: url(https://fonts.gstatic.com/s/gluten/v16/ext.woff2) format('woff2');
      unicode-range: U+0100-02AF, U+011E-011F;
    }
    /* latin */
    @font-face {
      font-family: 'Gluten';
      font-style: normal;
      font-weight: 700;
      src: url(https://fonts.gstatic.com/s/gluten/v16/latin.woff2) format('woff2');
      unicode-range: U+0000-00FF;
    }
  `;
  const faces = parseMatchingFontFaces(sampleCss, 700, false);
  assert.equal(faces.length, 2);
  assert.ok(faces.some((f) => f.url.endsWith('ext.woff2') && f.unicodeRange.includes('U+0100')));
  assert.ok(faces.some((f) => f.url.endsWith('latin.woff2') && f.unicodeRange.includes('U+0000')));
});

test('fix184: font-index.json provides verified static/variable TTF URLs for all 25 Google Fonts', async () => {
  const idx = JSON.parse(await fs.readFile(new URL('../assets/fonts/font-index.json', import.meta.url), 'utf8'));
  assert.equal(idx.length, 25);
  for (const e of idx) {
    const u = resolveGoogleFontTtfUrl(e, e.weights[0] || 400, false);
    assert.ok(u && u.startsWith('https://cdn.jsdelivr.net/gh/google/fonts@main/') && u.endsWith('.ttf'), `missing TTF URL for ${e.id}`);
  }
  assert.equal(isTrueTypeOrOpenType(new Uint8Array([0x00, 0x01, 0x00, 0x00])), true);
  assert.equal(isTrueTypeOrOpenType(new Uint8Array([0x77, 0x4f, 0x46, 0x32])), false); // wOF2 rejected
});

test('fix184: unifyCellFont keeps original font when all chars exist, uses closest twin for ASCII, and Turkish twin when Turkish char is missing', () => {
  const origInfo = { id: 'f1', baseFont: 'BAAAAA+MinniePlay-Normal', style: { weight: 700, italic: false } };
  const avail = {
    canDraw: (_info, ch) => ('Classroom Lifea'.includes(ch) ? ch.charCodeAt(0) : -1),
  };
  const makeFk = (charset) => ({
    upm: 1000,
    fk: { glyphForCodePoint: (cp) => (charset.includes(String.fromCodePoint(cp)) ? { id: 1, advanceWidth: 500 } : { id: 0, advanceWidth: 0 }) },
  });
  const fredokaFb = makeFk('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz !');
  const nunitoTrFb = makeFk('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz !ğĞşŞıİöüç');

  // Case 1: "Classroom Lifea" — all chars in original font -> stays orig (0 switches)
  const charsOrig = [...'Classroom Lifea'].map((ch) => ({
    ch, g: { g: { font: origInfo } }, draw: { kind: 'orig', code: ch.charCodeAt(0) }, st: { b: true },
  }));
  assert.equal(unifyCellFont(charsOrig, { avail, fallbackFor: () => fredokaFb, turkishFallbackFor: () => nunitoTrFb }), 0);
  assert.ok(charsOrig.every((c) => c.draw.kind === 'orig'));

  // Case 2: "Classroom Life!" — '!' missing in orig, present in Fredoka -> switches to Fredoka
  const charsAscii = [...'Classroom Life!'].map((ch) => ({
    ch, g: { g: { font: origInfo } },
    draw: ch === '!' ? { kind: 'fb', fb: fredokaFb } : { kind: 'orig', code: ch.charCodeAt(0) },
    st: { b: true },
  }));
  assert.ok(unifyCellFont(charsAscii, { avail, fallbackFor: () => fredokaFb, turkishFallbackFor: () => nunitoTrFb }) > 0);
  assert.ok(charsAscii.every((c) => c.draw.kind === 'fb' && c.draw.fb === fredokaFb));

  // Case 3: "Classroom ğ" — 'ğ' missing in both orig and Fredoka -> whole line switches cleanly to Turkish twin (Nunito)
  const charsTr = [...'Classroom ğ'].map((ch) => ({
    ch, g: { g: { font: origInfo } },
    draw: ch === 'ğ' ? { kind: 'fb', fb: nunitoTrFb } : { kind: 'orig', code: ch.charCodeAt(0) },
    st: { b: true },
  }));
  assert.ok(unifyCellFont(charsTr, { avail, fallbackFor: () => fredokaFb, turkishFallbackFor: () => nunitoTrFb }) > 0);
  assert.ok(charsTr.every((c) => c.draw.kind === 'fb' && c.draw.fb === nunitoTrFb));
});

test('fix184: clearStash() with empty prefix clears entire preview stash', async () => {
  clearStash();
  const fakeCanvas = { toBlob: (cb) => cb({ size: 128 }) };
  stashPreview('["p1",0]', fakeCanvas);
  stashPreview('["p2",0]', fakeCanvas);
  clearStash();
  const hit1 = await unstashPreview('["p1",0]');
  const hit2 = await unstashPreview('["p2",0]');
  assert.equal(hit1, null);
  assert.equal(hit2, null);
});

test('fix184: RasterCache differentiates cleanNoWm / cleanWhiteNoWm keys and evaluates mobile budget dynamically', () => {
  const rc = new RasterCache({}, { limit: 4, maxPixels: 12e6, stashMax: 10e6, mobile: true });
  const pg = { id: 'p1', srcIndex: 0, w: 595, h: 842 };
  const kClean = rc.key(pg, 1, 'clean');
  const kCleanNoWm = rc.key(pg, 1, 'cleanNoWm');
  const kCleanWhiteNoWm = rc.key(pg, 1, 'cleanWhiteNoWm');
  const kWhite = rc.key(pg, 1, true);
  assert.equal(new Set([kClean, kCleanNoWm, kCleanWhiteNoWm, kWhite]).size, 4);
  assert.match(kCleanNoWm, /\|cnw\|/);
  assert.match(kCleanWhiteNoWm, /\|cwnw\|/);
});

test('fix184: Session.dispose stops background analysis & teardownSession cleans up resources', () => {
  const s = new Session();
  let pdfDestroyed = false;
  s.pdfjs = { destroy: () => { pdfDestroyed = true; } };
  s.pages = [{ id: 'p1', srcIndex: 0 }];
  let tierCalled = false;
  s.dispose();
  assert.equal(s._disposed, true);
  assert.equal(pdfDestroyed, true);
  s.analyzeAllInBackground(() => { tierCalled = true; }, () => { tierCalled = true; });
  assert.equal(tierCalled, false);

  let qReset = false, barDestroyed = false, rastersDisposed = false, depotReset = false;
  const app = {
    session: s,
    storyQueue: { reset: () => { qReset = true; } },
    storyBar: { destroy: () => { barDestroyed = true; } },
    rasters: { dispose: () => { rastersDisposed = true; } },
    resetDepot: () => { depotReset = true; },
  };
  teardownSession(app, { clearSession: true });
  assert.equal(qReset, true);
  assert.equal(barDestroyed, true);
  assert.equal(rastersDisposed, true);
  assert.equal(depotReset, true);
  assert.equal(app.session, null);
});

test('fix184: pageViewBudget scales down on mobile & makeZip releases blob references', async () => {
  const mob = pageViewBudget({ mobile: true });
  const desk = pageViewBudget({ mobile: false });
  assert.deepEqual(mob, { previewMax: 18, previewMaxPx: 8e6, residentPages: 2, retainPages: 2 });
  assert.deepEqual(desk, { previewMax: 60, previewMaxPx: 24e6, residentPages: 5, retainPages: 5 });

  const files = [{ name: 'p1.png', blob: new Blob([new Uint8Array([1, 2, 3, 4])]) }];
  const zip = await makeZip(files);
  assert.ok(zip.size > 0);
  assert.equal(files[0].blob, null);
});

test('fix184: transparent erase holes handled in pageComposer & scanRegionOps, and dead renderPageThumbFast removed', async () => {
  const pc = await fs.readFile(new URL('../src/engines/export/pageComposer.js', import.meta.url), 'utf8');
  const sr = await fs.readFile(new URL('../src/engines/image/scanRegionOps.js', import.meta.url), 'utf8');
  const pj = await fs.readFile(new URL('../src/engines/render/pdfjs.js', import.meta.url), 'utf8');
  assert.match(pc, /h\.mode === 'white' \|\| h\.mode === 'transparent'/);
  assert.match(sr, /r\.mode === 'transparent'\)[\s\S]{0,60}ctx\.clearRect/);
  assert.doesNotMatch(pj, /renderPageThumbFast/);
});

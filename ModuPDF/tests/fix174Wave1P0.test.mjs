import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { buildOutput } from '../src/engines/export/exporter.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { snapshotPage } from '../src/core/history.js';
import {
  parseDiscreteValuesLut,
  parseColorMatrixAlpha,
  applyLuminosityMaskPixels,
} from '../src/engines/render/smaskFilterPolyfill.js';
import { handleSelectedTouchTap } from '../src/ui/workspace/interactionHelpers.js';

const BULTEN_PATH = 'C:/Users/Grandmaster/.gemini/antigravity/brain/a6920e78-9763-4c4e-a938-26545cc97cb7/.user_uploaded/media_1797949235920_2bfdd6c2.pdf';

test('fix174.1: parseDiscreteValuesLut & parseColorMatrixAlpha handle pdf.js matrix + discrete SVG filters', () => {
  const lut = parseDiscreteValuesLut('0 0.5 1');
  assert.ok(lut instanceof Uint8Array && lut.length === 256);
  assert.equal(lut[0], 0);
  assert.equal(lut[128], 128);
  assert.equal(lut[255], 255);

  const exactLut = parseDiscreteValuesLut(Array.from({ length: 256 }, (_, i) => (255 - i) / 255).join(' '));
  assert.equal(exactLut[0], 255);
  assert.equal(exactLut[100], 155);
  assert.equal(exactLut[255], 0);

  const mockMatrix = {
    getAttribute(name) {
      if (name === 'type') return 'matrix';
      if (name === 'values') return '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.3 0.59 0.11 0 0';
      return null;
    },
  };
  const row = parseColorMatrixAlpha(mockMatrix);
  assert.deepEqual(row, [0.3, 0.59, 0.11, 0, 0]);

  const identityMatrix = {
    getAttribute(name) {
      if (name === 'type') return 'matrix';
      if (name === 'values') return '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0';
      return null;
    },
  };
  assert.equal(parseColorMatrixAlpha(identityMatrix), null);

  // Black RGB (0,0,0,255) -> alpha 0, White RGB (255,255,255,255) -> alpha 255,
  // Semi-transparent white (255,255,255,128) -> alpha ~128, then inverted by exactLut.
  const rgba = new Uint8ClampedArray([
    0, 0, 0, 255,
    255, 255, 255, 255,
    255, 255, 255, 128,
  ]);
  applyLuminosityMaskPixels(rgba, true, null, row);
  assert.equal(rgba[3], 0);
  assert.equal(rgba[7], 255);
  assert.ok(rgba[11] >= 127 && rgba[11] <= 129, `expected ~128 got ${rgba[11]}`);

  const rgbaLut = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
  applyLuminosityMaskPixels(rgbaLut, true, exactLut, row);
  assert.equal(rgbaLut[3], 255);
  assert.equal(rgbaLut[7], 0);
});

test('fix174.2: full-page watermark block (free=true) never punches body glyphs during export', async () => {
  await loadStd14();
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  pg.drawText('Body paragraph must survive watermark removal!', { x: 60, y: 740, size: 14, font, color: rgb(0, 0, 0) });
  pg.drawText('Second untouched line on page', { x: 60, y: 700, size: 12, font, color: rgb(0.1, 0.1, 0.1) });
  const srcBytes = await doc.save();

  const fc = new FontCache(doc.context);
  const an = analyzePage(doc, 0, fc);
  const wmBlock = {
    id: 'wm1',
    x: 0, y: 0, bw: 595, bh: 842, s: 1,
    free: true, behind: true, watermark: true,
    parts: [{ dx: 0, dy: 0, dw: 595, dh: 842, sc: 1, watermark: true, src: { x: 0, y: 0, w: 595, h: 842 } }],
  };
  const page = {
    id: 'p1', srcIndex: 0, w: 595, h: 842,
    blocks: [wmBlock],
    deleted: [], erase: [], whiteBg: false, hideWatermark: true,
  };
  page.initial = snapshotPage({ ...page, hideWatermark: false });
  const session = {
    name: 'wm-test.pdf', srcBytes, pages: [page],
    analysis: () => an,
    ensurePage: (p) => p,
  };

  const outBytes = await buildOutput(session, { skipUntouchedStory: true });
  const outDoc = await PDFDocument.load(outBytes);
  const outAn = analyzePage(outDoc, 0, new FontCache(outDoc.context));
  const outText = outAn.interp.glyphs.map((g) => g.uni).join('');
  assert.ok(outText.includes('Body paragraph must survive'), `missing body text: ${outText}`);
  assert.ok(outText.includes('Second untouched line'), `missing second line: ${outText}`);
});

test('fix174.3: real 18-page PDF export with hideWatermark=true keeps body glyphs on every page', { skip: !fs.existsSync(BULTEN_PATH) }, async () => {
  await loadStd14();
  const srcBytes = new Uint8Array(fs.readFileSync(BULTEN_PATH));
  const srcDoc = await PDFDocument.load(srcBytes, { updateMetadata: false, throwOnInvalidObject: false });
  const fc = new FontCache(srcDoc.context);
  const anCache = new Map();
  const analysisOf = (i) => { if (!anCache.has(i)) anCache.set(i, analyzePage(srcDoc, i, fc)); return anCache.get(i); };

  const pages = [];
  const srcGlyphCounts = [];
  for (let i = 0; i < srcDoc.getPageCount(); i++) {
    const an = analysisOf(i);
    srcGlyphCounts.push(an.interp.glyphs.length);
    const wmBlocks = (an.blocks || []).filter((b) => b && (b.watermark || b._safeWatermark));
    const page = {
      id: `p${i + 1}`, srcIndex: i, w: an.geo.width, h: an.geo.height,
      blocks: wmBlocks.length ? structuredClone(wmBlocks) : structuredClone(an.blocks || []),
      deleted: [], erase: [], whiteBg: false, hideWatermark: true,
    };
    page.initial = snapshotPage({ ...page, hideWatermark: false });
    pages.push(page);
  }
  const session = {
    name: 'bulten.pdf', srcBytes, pages,
    analysis: analysisOf,
    ensurePage: (p) => p,
  };
  const outBytes = await buildOutput(session, { skipUntouchedStory: true });
  const outDoc = await PDFDocument.load(outBytes, { updateMetadata: false, throwOnInvalidObject: false });
  const outFc = new FontCache(outDoc.context);
  for (let i = 0; i < outDoc.getPageCount(); i++) {
    const outAn = analyzePage(outDoc, i, outFc);
    const inN = srcGlyphCounts[i];
    const outN = outAn.interp.glyphs.length;
    if (inN > 20) {
      assert.ok(outN > inN * 0.5, `page ${i + 1} lost body glyphs: in=${inN}, out=${outN}`);
    }
  }
});

test('fix174.4: handleSelectedTouchTap opens Düzenle only on double-tap of the same selected block', () => {
  const edited = [];
  const block = { id: 't1', inserted: { type: 'text', runs: [{ t: 'Merhaba' }] } };
  const page = { id: 'p1', blocks: [block] };
  const view = { page };
  const app = {
    session: { selection: { pageId: 'p1', ids: new Set(['t1']) } },
    isMobileUi: () => true,
    editArea: (pg, ids, opts) => edited.push({ pg: pg.id, ids, opts }),
  };
  const toPt = (ev) => ({ x: ev.clientX, y: ev.clientY });

  assert.equal(handleSelectedTouchTap(view, app, 't1', { clientX: 50, clientY: 60 }, toPt), false);
  assert.equal(edited.length, 0);
  assert.equal(handleSelectedTouchTap(view, app, 't1', { clientX: 52, clientY: 61 }, toPt), true);
  assert.equal(edited.length, 1);
  assert.deepEqual(edited[0].ids, ['t1']);
  // Third tap starts a fresh sequence
  assert.equal(handleSelectedTouchTap(view, app, 't1', { clientX: 52, clientY: 61 }, toPt), false);
});

test('fix174.5: mobile CSS locks chrome touch-action, blocks.css raises selection z-index, and aeContextMenu yields on mobile', () => {
  const mobCss = fs.readFileSync('src/styles/mobile.css', 'utf8');
  assert.match(mobCss, /\.m-topbar,\s*\.m-dock,\s*\.m-tabs\s*\{\s*touch-action:\s*none;\s*\}/);
  assert.match(mobCss, /\.m-tools\s*\{\s*touch-action:\s*pan-x;\s*\}/);

  const blocksCss = fs.readFileSync('src/styles/blocks.css', 'utf8');
  assert.match(blocksCss, /\.block\.selected::after\s*\{[^}]*z-index:\s*6;/);

  const ctxSrc = fs.readFileSync('src/ui/modals/ae/aeContextMenu.js', 'utf8');
  assert.match(ctxSrc, /if\s*\(isMobUi\)\s*return;/);

  const pinchSrc = fs.readFileSync('src/ui/workspace/pinchZoom.js', 'utf8');
  assert.match(pinchSrc, /window\.addEventListener\('gesturestart',\s*onGesture,\s*\{\s*capture:\s*true,\s*passive:\s*false\s*\}\)/);
  assert.match(pinchSrc, /window\.addEventListener\('touchmove',\s*onTouchPinchGuard,\s*\{\s*capture:\s*true,\s*passive:\s*false\s*\}\)/);
});

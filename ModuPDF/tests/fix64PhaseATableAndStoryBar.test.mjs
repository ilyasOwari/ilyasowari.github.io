import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  TABLE_BORDER_MODES,
  applyBorderMode,
  paletteFor,
  migrateTableStyle,
  buildTableStyleProps,
  classifyRgbToBuiltInColor,
  hasUsableOrigPalette,
  resolveAutoVectorStyle,
} from '../src/core/tableStyle.js';
import { sampleTableRasterPalette } from '../src/core/tableRasterSample.js';

function makeSolidTableRgba(w, h, { headerRgb, bodyRgb, lineRgb, drawInnerH = true, drawInnerV = true, drawOuter = true }) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const put = (x, y, rgb) => {
    const o = (y * w + x) * 4;
    rgba[o] = rgb[0]; rgba[o + 1] = rgb[1]; rgba[o + 2] = rgb[2]; rgba[o + 3] = 255;
  };
  for (let y = 0; y < h; y++) {
    const isHdr = y < h / 2;
    for (let x = 0; x < w; x++) put(x, y, isHdr ? headerRgb : bodyRgb);
  }
  if (lineRgb) {
    if (drawInnerH) {
      const my = Math.floor(h / 2);
      for (let x = 0; x < w; x++) { put(x, my, lineRgb); put(x, my + 1, lineRgb); }
    }
    if (drawInnerV) {
      const mx = Math.floor(w / 2);
      for (let y = 0; y < h; y++) { put(mx, y, lineRgb); put(mx + 1, y, lineRgb); }
    }
    if (drawOuter) {
      for (let x = 0; x < w; x++) { put(x, 0, lineRgb); put(x, 1, lineRgb); put(x, h - 1, lineRgb); put(x, h - 2, lineRgb); }
      for (let y = 0; y < h; y++) { put(0, y, lineRgb); put(1, y, lineRgb); put(w - 1, y, lineRgb); put(w - 2, y, lineRgb); }
    }
  }
  return rgba;
}

test('borderMode (cizgili / yatay / cizgisiz) overrides palette and persists via migrateTableStyle', () => {
  assert.deepEqual(TABLE_BORDER_MODES, ['cizgili', 'yatay', 'cizgisiz']);

  const none = buildTableStyleProps('ust', 'mavi', null, null, 'cizgisiz');
  assert.equal(none.borderMode, 'cizgisiz');
  assert.equal(none.innerH, false);
  assert.equal(none.innerV, false);
  assert.equal(none.outerBorder, false);
  assert.equal(none.borderWidth, 0);

  const horiz = buildTableStyleProps('ust', 'mavi', null, null, 'yatay');
  assert.equal(horiz.borderMode, 'yatay');
  assert.equal(horiz.innerH, true);
  assert.equal(horiz.innerV, false);
  assert.equal(horiz.outerBorder, false);
  assert.equal(horiz.noVertLines, true);
  assert.ok(horiz.borderWidth > 0);

  const full = buildTableStyleProps('ust', 'sari', null, null, 'cizgili');
  assert.equal(full.borderMode, 'cizgili');
  assert.equal(full.innerH, true);
  assert.equal(full.innerV, true);
  assert.equal(full.outerBorder, true);
  assert.ok(full.borderWidth >= 0.75);

  const migrated = migrateTableStyle(horiz);
  assert.equal(migrated.borderMode, 'yatay');
  assert.equal(migrated.color, 'mavi');
  assert.equal(migrated.pattern, 'ust');

  const unchanged = applyBorderMode(paletteFor('mavi'), null);
  assert.equal(unchanged.innerH, true);
  assert.equal(unchanged.innerV, true);
});

test('sampleTableRasterPalette extracts uniform cell fills and border lines from raster table', () => {
  const rgba = makeSolidTableRgba(120, 80, {
    headerRgb: [186, 214, 252],
    bodyRgb: [255, 255, 255],
    lineRgb: [100, 116, 139],
    drawInnerH: true,
    drawInnerV: true,
    drawOuter: true,
  });
  const res = sampleTableRasterPalette(rgba, 120, 80, { colFracs: [0, 0.5, 1], rowFracs: [0, 0.5, 1] });
  assert.ok(res);
  assert.equal(res.uniform, true);
  assert.equal(res.palette.innerH, true);
  assert.equal(res.palette.innerV, true);
  assert.equal(res.palette.outerBorder, true);
  assert.deepEqual(res.palette.headerBg, [186, 214, 252]);
  assert.deepEqual(res.palette.bodyBg, [255, 255, 255]);
  assert.deepEqual(res.palette.borderColor, [100, 116, 139]);
  assert.equal(res.palette.cellFills.length, 2);
  assert.equal(res.palette.cellFills[0].length, 2);
});

test('resolveAutoVectorStyle keeps usable orig, uses clean raster sample, or promotes noisy raster to built-in style', () => {
  // 1. Usable vector origPalette -> stay orig
  const vecOrig = { innerH: true, innerV: true, outerBorder: true, borderWidth: 0.75, bodyBg: [255, 255, 255], borderColor: [180, 180, 180] };
  assert.equal(hasUsableOrigPalette(vecOrig), true);
  assert.equal(resolveAutoVectorStyle(vecOrig, null).mode, 'orig');

  // 2. Empty origPalette + clean uniform raster -> rasterPalette
  const emptyOrig = { innerH: false, innerV: false, outerBorder: false, borderWidth: 0, headerBg: null, bodyBg: null };
  assert.equal(hasUsableOrigPalette(emptyOrig), false);
  const rgbaClean = makeSolidTableRgba(100, 60, { headerRgb: [182, 240, 204], bodyRgb: [255, 255, 255], lineRgb: [70, 160, 110] });
  const sampleClean = sampleTableRasterPalette(rgbaClean, 100, 60, { colFracs: [0, 0.5, 1], rowFracs: [0, 0.5, 1] });
  const r2 = resolveAutoVectorStyle(emptyOrig, sampleClean);
  assert.equal(r2.mode, 'rasterPalette');
  assert.equal(r2.palette._rasterSampled, true);

  // 3. Empty origPalette + textured/noisy blue raster -> promote to built-in 'mavi' + 'ust'
  const w = 80, h = 60;
  const noisy = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const alt = ((x + y) % 2 === 0);
      noisy[o] = alt ? 120 : 210;
      noisy[o + 1] = alt ? 165 : 230;
      noisy[o + 2] = alt ? 250 : 255;
      noisy[o + 3] = 255;
    }
  }
  const sampleNoisy = sampleTableRasterPalette(noisy, w, h, { colFracs: [0, 0.5, 1], rowFracs: [0, 0.5, 1] });
  assert.equal(sampleNoisy.uniform, false);
  const r3 = resolveAutoVectorStyle(emptyOrig, sampleNoisy);
  assert.equal(r3.mode, 'builtin');
  assert.equal(r3.color, 'mavi');
  assert.equal(r3.pattern, 'ust');

  // 4. Empty origPalette + no raster -> neutral 'renksiz' + 'sade'
  const r4 = resolveAutoVectorStyle(emptyOrig, null);
  assert.equal(r4.mode, 'builtin');
  assert.equal(r4.color, 'renksiz');
  assert.equal(r4.pattern, 'sade');

  // 5. Hue classification sanity
  assert.equal(classifyRgbToBuiltInColor([230, 80, 80]), 'kirmizi');
  assert.equal(classifyRgbToBuiltInColor([245, 200, 70]), 'sari');
  assert.equal(classifyRgbToBuiltInColor([80, 200, 120]), 'yesil');
  assert.equal(classifyRgbToBuiltInColor([80, 140, 240]), 'mavi');
  assert.equal(classifyRgbToBuiltInColor([170, 90, 230]), 'mor');
  assert.equal(classifyRgbToBuiltInColor([245, 245, 245]), 'renksiz');
});

test('partBuilder overrides origLook when borderMode is set and story-bar uses compact CSS widths', () => {
  const pb = fs.readFileSync(new URL('../src/engines/export/partBuilder.js', import.meta.url), 'utf8');
  assert.match(pb, /!tsStyle\.borderMode/);

  const css = fs.readFileSync(new URL('../src/styles/workspace.css', import.meta.url), 'utf8');
  assert.match(css, /\.story-bar\s*\{[\s\S]*width:\s*204px/);
  assert.match(css, /\.story-bar\.is-expanded\s*\{[\s\S]*width:\s*226px/);

  const sb = fs.readFileSync(new URL('../src/ui/modals/storyConvertBar.js', import.meta.url), 'utf8');
  assert.match(sb, /el\.classList\.toggle\('is-expanded',\s*expanded\)/);
});

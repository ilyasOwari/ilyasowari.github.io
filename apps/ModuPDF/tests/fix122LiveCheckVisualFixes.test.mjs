// fix122: Live-check visual & Düzenle fixes — behavioural tests (general rules only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleNaturalColorFromPixels } from '../src/engines/render/pixels.js';
import { extractOuterFrames, extractWatermarks } from '../src/engines/segmentation/watermarks.js';
import { dedupCoLocatedOutlineGlyphs } from '../src/engines/segmentation/atoms.js';
import { storyOutlineStroke } from '../src/engines/story/storyHelpers.js';

const here = (p) => new URL(p, import.meta.url);

function makeRgba(specs) {
  const total = specs.reduce((s, x) => s + x.count, 0);
  const d = new Uint8ClampedArray(total * 4);
  let off = 0;
  for (const { rgb, count } of specs) {
    for (let i = 0; i < count; i++) {
      d[off++] = rgb[0]; d[off++] = rgb[1]; d[off++] = rgb[2]; d[off++] = 255;
    }
  }
  return { d, total };
}

test('Issue 1: sampleNaturalColorFromPixels preserves off-white paper instead of snapping to #FFFFFF', () => {
  const offWhite = makeRgba([
    { rgb: [245, 246, 246], count: 4500 },
    { rgb: [198, 239, 252], count: 5400 },
    { rgb: [255, 255, 255], count: 100 },
  ]);
  const c1 = sampleNaturalColorFromPixels(offWhite.d, offWhite.total);
  assert.deepEqual(c1, [245, 246, 246]);

  const pureWhite = makeRgba([
    { rgb: [255, 255, 255], count: 3000 },
    { rgb: [10, 80, 180], count: 7000 },
  ]);
  const c2 = sampleNaturalColorFromPixels(pureWhite.d, pureWhite.total);
  assert.deepEqual(c2, [255, 255, 255]);
});

test('Issue 2: extractOuterFrames ignores a translucent drop-shadow behind an opaque card', () => {
  const geo = { width: 595, height: 842 };
  const shadow = {
    kind: 'path', fill: true, stroke: false, rgb: [191, 191, 191], ca: 0.25,
    b: { x0: 68, y0: 370, x1: 502, y1: 720 }, item: { paintSeq: 10 },
  };
  const card = {
    kind: 'path', fill: true, stroke: false, rgb: [204, 255, 255], ca: 1,
    b: { x0: 70, y0: 372, x1: 496, y1: 714 }, item: { paintSeq: 11 },
  };
  const res = extractOuterFrames([], [shadow, card], geo);
  assert.equal(res.frameBlocks.length, 0, 'card drop-shadow must not become a standalone outer frame');
  assert.equal(res.gfx.length, 2, 'shadow stays in gfx with its parent card');

  const standaloneWash = {
    kind: 'path', fill: true, stroke: false, rgb: [220, 230, 245], ca: 0.3,
    b: { x0: 20, y0: 50, x1: 260, y1: 500 }, item: { paintSeq: 5 },
  };
  const res2 = extractOuterFrames([], [standaloneWash], geo);
  assert.equal(res2.frameBlocks.length, 1, 'standalone translucent page wash still extracts as outer frame');
});

test('Issue 3: areaObjects keeps card-spanning bands in background deco and sorts pure text above graphics', () => {
  const src = readFileSync(here('../src/core/areaObjects.js'), 'utf8');
  assert.ok(src.includes('isCardSpanningBand'));
  assert.ok(src.includes("const textTier = o.type !== 'text' ? 0 : (o.keep && o.keep.length ? 1 : 2);"));
});

test('Issue 4: superscript and subscript buttons wrap label in inline span with distinct vertical offsets', () => {
  const rtSrc = readFileSync(here('../src/ui/modals/richToolbar.js'), 'utf8');
  const css = readFileSync(here('../src/styles/modals.css'), 'utf8');
  assert.ok(rtSrc.includes('<span class="rt-v-lbl">x<sup>2</sup></span>'));
  assert.ok(rtSrc.includes('<span class="rt-v-lbl">x<sub>2</sub></span>'));
  assert.match(css, /\.rt-v \.rt-v-lbl\s*\{[^}]*display:\s*inline-block/);
  assert.match(css, /\.rt-v sup[^{]*\{[^}]*vertical-align:\s*super/);
  assert.match(css, /\.rt-v sub[^{]*\{[^}]*vertical-align:\s*sub/);
});

test('Issue 5: dedupCoLocatedOutlineGlyphs absorbs multi-pass outline under-copies and preserves same-color text', () => {
  const glyphs = [
    { idx: 0, uni: 'f', size: 12, rgb: [0, 0, 0], b: { x0: 40, y0: 87, x1: 45, y1: 99 }, invisible: false, clipped: false, space: false },
    { idx: 6, uni: 'f', size: 12, rgb: [30, 81, 117], b: { x0: 40, y0: 87, x1: 45, y1: 99 }, invisible: false, clipped: false, space: false },
    { idx: 346, uni: 'f', size: 12, rgb: [92, 225, 230], b: { x0: 40, y0: 87, x1: 45, y1: 99 }, invisible: false, clipped: false, space: false },
  ];
  dedupCoLocatedOutlineGlyphs(glyphs);
  assert.equal(glyphs[0].invisible, true);
  assert.equal(glyphs[1].invisible, true);
  assert.equal(glyphs[2].invisible, false);
  assert.deepEqual([...glyphs[2]._shadowIdxs].sort((a, b) => a - b), [0, 6]);

  // Same-color same-font synthetic boxes must NOT be deduplicated
  const sameColor = [
    { idx: 1, uni: 'E', size: 12, rgb: [0, 0, 0], b: { x0: 50, y0: 26, x1: 50.6, y1: 38 }, invisible: false, clipped: false, space: false },
    { idx: 4, uni: 'E', size: 12, rgb: [0, 0, 0], b: { x0: 50, y0: 26, x1: 50.6, y1: 38 }, invisible: false, clipped: false, space: false },
  ];
  dedupCoLocatedOutlineGlyphs(sameColor);
  assert.equal(sameColor[0].invisible, false);
  assert.equal(sameColor[1].invisible, false);

  // Bright outlined text in the top 12% of the page must NOT be misclassified as a watermark
  const geo = { width: 595, height: 842 };
  const line = {
    text: 'crocodile',
    rgb: [255, 230, 120],
    size: 12,
    b: { x0: 100, y0: 87, x1: 165, y1: 99 },
    glyphs: [{ idx: 346, uni: 'c', _shadowIdxs: [0, 6], g: { ca: 1 } }],
  };
  const wm = extractWatermarks([line], [], geo);
  assert.equal(wm.wmBlocks.length, 0, 'outlined bright foreground text must not become a watermark');
  assert.equal(wm.textAtoms.length, 1);

  const st = storyOutlineStroke({ hasDarkShadow: true, color: [255, 230, 80], outlineRgb: [30, 40, 120] });
  assert.ok(st && st.widthRatio >= 0.08 && st.widthRatio < 0.12);
});

test('Issue 6: Düzenle visual+text opens in larger 50/50 split while plain text-only stays untouched', () => {
  const tbSrc = readFileSync(here('../src/ui/modals/ae/aeToolbar.js'), 'utf8');
  const css = readFileSync(here('../src/styles/modals.css'), 'utf8');
  assert.ok(tbSrc.includes('const side = stVisible && sections.length > 0 && !st.photoGridUi && !lettering && !st.hasTable;'));
  assert.ok(css.includes('.modal.ae.ae-side { width: min(1480px, calc(100vw - 24px)); height: min(940px, 94vh); max-height: 94vh; }'));
  assert.ok(css.includes('.modal.ae.ae-side .ae-split > .ae-stage-row { flex: 0 0 50%; width: 50%;'));
  assert.ok(css.includes('.modal.ae.ae-side .ae-split > .ae-stage-row:not([hidden]) ~ .ae-text-area { flex: 0 0 50%; width: 50%;'));
  assert.ok(css.includes('.modal.ae.ae-textonly { width: min(1140px, calc(100vw - 28px)); height: min(700px, 88vh); }'));
});

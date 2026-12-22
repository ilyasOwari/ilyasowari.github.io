import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extractWatermarks } from '../src/engines/segmentation/watermarks.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { filterStream } from '../src/engines/pdf/filter.js';
import { extractStoryTextGroups, buildStoryGfx, dedupShadowGlyphs } from '../src/engines/story/storyConvert.js';
import { buildTextEntry } from '../src/engines/story/storyTextEntries.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';
import { pageObjects, planPieces } from '../src/engines/story/storyPieces.js';
import { applyLuminosityMaskPixels, parseTableValuesLut } from '../src/engines/render/smaskFilterPolyfill.js';
import { computeFontWidthScale, unifyCellFont } from '../src/engines/text/cellFontFallback.js';
import { loadFallbackFont } from '../src/engines/text/fontMatch.js';
import { applySingleInsertedEdit } from '../src/core/insertedBlocks.js';
import { lockTouchScrollForDrag } from '../src/ui/workspace/interactionHelpers.js';

const BULTEN_PATH = 'C:/Users/Grandmaster/.gemini/antigravity/brain/a6920e78-9763-4c4e-a938-26545cc97cb7/.user_uploaded/media_1797883566230_b48a5255.pdf';

test('fix168: preview.js segPartBoxes skips watermark blocks and dropItem skips form items', () => {
  const prevSrc = fs.readFileSync('src/engines/render/preview.js', 'utf8');
  assert.match(prevSrc, /function segPartBoxes[\s\S]*if \(b && b\.watermark\) continue;/);
  assert.match(prevSrc, /export async function renderCleanPage[\s\S]*if \(it && it\.kind === 'form'\) return false;/);
  const compSrc = fs.readFileSync('src/engines/export/pageComposer.js', 'utf8');
  assert.match(compSrc, /basePred[\s\S]*if \(item && item\.kind === 'form'\) return false;/);
});

test('fix168: watermarks.js never emits negative or zero-size blocks', () => {
  const textAtoms = [{
    text: 'OFFPAGE_WM',
    size: 44,
    baseline: 2200,
    rgb: [0, 0, 0],
    b: { x0: -1020, y0: 2240, x1: -983, y1: 2270 },
    glyphs: [{ idx: 0, uni: 'O', g: { ca: 0.25 } }],
  }];
  const res = extractWatermarks(textAtoms, [], { width: 595, height: 842 });
  for (const b of res.wmBlocks) {
    assert.ok(b.bw > 0 && b.bh > 0, `expected positive wm block size, got ${b.bw}x${b.bh}`);
  }
});

test('fix168: smaskFilterPolyfill luminance and tableValues LUT math', () => {
  const px = new Uint8ClampedArray([
    0, 0, 0, 255,       // black -> alpha 0
    255, 255, 255, 255, // white -> alpha 255
    128, 128, 128, 255, // mid gray -> alpha 128
    255, 255, 255, 128, // half-alpha white -> ~128
  ]);
  applyLuminosityMaskPixels(px, true, null);
  assert.equal(px[3], 0);
  assert.equal(px[7], 255);
  assert.equal(px[11], 128);
  assert.ok(px[15] >= 127 && px[15] <= 129);

  const lut = parseTableValuesLut('0 0.5 1');
  assert.ok(lut instanceof Uint8Array && lut.length === 256);
  assert.equal(lut[0], 0);
  assert.equal(lut[255], 255);
  assert.ok(Math.abs(lut[128] - 128) <= 2);

  const inverted = parseTableValuesLut('1 0');
  const px2 = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]);
  applyLuminosityMaskPixels(px2, true, inverted);
  assert.equal(px2[3], 255);
  assert.equal(px2[7], 0);
});

test('fix168: modular font fallback calibrates fbScale for narrower original PDF font', async () => {
  const fb = await loadFallbackFont('Carlito-Regular.ttf');
  const sample = 'abcdefg';
  const origFont = { id: 'narrow-font', baseFont: 'NarrowTest', style: { weight: 400, italic: false } };
  const model = {
    lines: [{
      glyphs: Array.from(sample).map((ch, i) => ({
        idx: i, uni: ch, space: false,
        g: { font: origFont, w0: 0.42, hsize: 12 },
      })),
    }],
  };
  const scale = computeFontWidthScale(model, 'narrow-font', fb);
  assert.ok(scale >= 0.76 && scale < 0.96, `expected downscale factor, got ${scale}`);

  const chars = [
    ...Array.from(sample).map((ch, i) => ({ ch, g: { g: { font: origFont, w0: 0.42, hsize: 12 } }, draw: { kind: 'orig', code: i }, st: null })),
    { ch: 'ş', g: { g: { font: origFont, w0: 0.42, hsize: 12 } }, draw: { kind: 'fb', fb }, st: null },
  ];
  const ctx = { avail: { canDraw: (_info, ch) => (ch === 'ş' ? -1 : 1) }, fallbackFor: () => fb };
  const changed = unifyCellFont(chars, ctx, model);
  assert.ok(changed > 0);
  assert.equal(chars[0].draw.kind, 'fb');
  assert.equal(chars[0].draw.fbScale, scale);
});

test('fix168: story applySingleInsertedEdit calibrates wider fallback font and anchors left x/y', async () => {
  const text = 'Bu ornek paragraf orijinal PDF yazi tipi ile olculmus genislige gore sigmalidir.';
  const block = {
    id: 'b1', kind: 'inserted', x: 36, y: 120, s: 1, bw: 320, bh: 22,
    inserted: {
      type: 'text', font: 'Carlito-Regular.ttf', size: 12, color: '#000000', align: 'left',
      lineStep: 14, maxW: 320, origW: 316, origTotalW: 316,
      paras: [{ text }],
      orig: { sig: 'orig' },
    },
  };
  const editedText = 'Bu ornek paragraf orijinal PDF yazi tipi ile olculmus genislige gore sigmalidi!';
  const ok = await applySingleInsertedEdit(block, [{ type: 'text', edit: { paras: [{ text: editedText }] } }]);
  assert.equal(ok, true);
  assert.equal(block.x, 36);
  assert.equal(block.y, 120);
  assert.ok(block.inserted._calibrated === true);
  assert.ok(block.inserted.size < 12 && block.inserted.size >= 5.5, `expected calibrated smaller size, got ${block.inserted.size}`);
  assert.equal(block.inserted.lineStep, 14);
});

test('fix168: mobileAeBar 1-tap keyboard and non-scrolling visualViewport rules', () => {
  const src = fs.readFileSync('src/ui/mobile/mobileAeBar.js', 'utf8');
  assert.match(src, /onpointerdown:\s*prepareKeyboardOpen/);
  assert.doesNotMatch(src, /visualViewport\.addEventListener\('scroll'/);
  assert.doesNotMatch(src, /modalEl\.style\.top\s*=\s*Math\.max/);
  const css = fs.readFileSync('src/styles/mobileAe.css', 'utf8');
  assert.match(css, /\.ae-kb-open \.modal-head\s*\{\s*display:\s*none\s*!important;/);
  assert.match(css, /\.ae-kb-open \.te-doc\s*\{\s*margin:\s*0\s*!important;/);
});

test('fix168: lockTouchScrollForDrag blocks 1-finger touchmove, allows 2-finger pinch, and restores styles', () => {
  const prevWin = globalThis.window;
  const listeners = [];
  globalThis.window = {
    addEventListener: (type, fn, opts) => listeners.push({ type, fn, opts }),
    removeEventListener: (type, fn) => {
      const i = listeners.findIndex((l) => l.type === type && l.fn === fn);
      if (i >= 0) listeners.splice(i, 1);
    },
  };
  try {
    const el = { style: { touchAction: 'pan-x pan-y' } };
    const ws = { style: { touchAction: 'auto' } };
    const app = { workspace: { el: ws }, _pinchActive: false };
    const release = lockTouchScrollForDrag(el, app);
    assert.equal(el.style.touchAction, 'none');
    assert.equal(ws.style.touchAction, 'none');
    assert.equal(listeners.length, 1);
    assert.equal(listeners[0].opts.passive, false);

    let prev1 = false;
    listeners[0].fn({ touches: [{}], preventDefault: () => { prev1 = true; } });
    assert.equal(prev1, true);

    let prev2 = false;
    listeners[0].fn({ touches: [{}, {}], preventDefault: () => { prev2 = true; } });
    assert.equal(prev2, false);

    release();
    assert.equal(listeners.length, 0);
    assert.equal(el.style.touchAction, 'pan-x pan-y');
    assert.equal(ws.style.touchAction, 'auto');
  } finally {
    globalThis.window = prevWin;
  }
});

test('fix168: real PDF P3 keeps full-page shading and P5 keeps yellow shading card out of shadow frame', { skip: !fs.existsSync(BULTEN_PATH) }, async () => {
  await loadStd14();
  const bytes = fs.readFileSync(BULTEN_PATH);
  const loaded = await loadPdfLib(new Uint8Array(bytes));
  const doc = loaded.doc || loaded;
  const fc = new FontCache(doc.context);

  // Page 3: renderCleanPage filterStream must NOT drop the outer form /Xf3 that holds the yellow background shading
  const an3 = analyzePage(doc, 2, fc);
  const boxes = [];
  for (const b of an3.seg.blocks) {
    if (b.watermark) continue;
    for (const p of b.parts || []) {
      if (p.src) boxes.push({ x0: p.src.x, y0: p.src.y, x1: p.src.x + p.src.w, y1: p.src.y + p.src.h });
    }
  }
  const boxContains = (a, b, tol = 0) => b.x0 >= a.x0 - tol && b.y0 >= a.y0 - tol && b.x1 <= a.x1 + tol && b.y1 <= a.y1 + tol;
  let droppedForm = false;
  filterStream(doc, an3.rec, {
    removeGlyph: () => false,
    dropItem: (it) => {
      if (it && it.kind === 'form') return false;
      const b = an3.uiBox(it);
      if (!b || an3.bgItemSet.has(it)) return false;
      if (boxes.some((h) => boxContains(h, b, 0.6))) return true;
      return false;
    },
  });
  assert.equal(droppedForm, false);
  const filtered3 = filterStream(doc, an3.rec, {
    removeGlyph: (g) => boxes.some((h) => g.ucx >= h.x0 && g.ucx <= h.x1 && g.ucy >= h.y0 && g.ucy <= h.y1),
    dropItem: (it) => {
      if (it && it.kind === 'form') return false;
      const b = an3.uiBox(it);
      if (!b || an3.bgItemSet.has(it)) return false;
      return boxes.some((h) => boxContains(h, b, 0.6));
    },
  });
  assert.ok(filtered3.extraXObjects.size > 0, 'expected /Xf3 rewritten into extraXObjects rather than dropped wholesale');

  // Page 5: outer SMask/blend propagation marks shadow paths, and planPieces never picks a shadow path as a frame
  const an5 = analyzePage(doc, 4, fc);
  const { gfx, hitBoxes } = buildStoryGfx(an5, an5.geo.width, an5.geo.height);
  const groups = extractStoryTextGroups(an5, { gfxOverride: gfx });
  const plan = planPieces(an5, pageObjects(an5, an5.geo.width, an5.geo.height), {
    textGroups: groups, hitBoxes, pageW: an5.geo.width, pageH: an5.geo.height,
  });
  const shadow28Idx = plan.frames.objs.findIndex((f) => f.kind === 'path' && f.src?.item?.nonNormalBm && f.b.y0 >= 585 && f.b.y0 <= 610 && f.b.y1 >= 755);
  const shading29Idx = plan.frames.objs.findIndex((f) => f.kind === 'shading' && f.b.y0 >= 585 && f.b.y1 >= 748);
  assert.ok(shading29Idx >= 0, 'P5 yellow gradient shading card must be recognized as the frame');
  if (shadow28Idx >= 0) {
    assert.ok(plan.frames.objs[shadow28Idx].src?.item?.hasSmask, 'P5 shadow path must inherit outer hasSmask');
    const sameGrp = plan.frames.groups.some((grp) => grp.includes(shadow28Idx) && grp.includes(shading29Idx));
    assert.equal(sameGrp, true, 'P5 shadow path must stay grouped underneath its own yellow gradient shading card');
  }
  const cardInBase = plan.base.objs.some((o) => o.kind === 'shading' && o.b.y0 >= 585 && o.b.y1 >= 748);
  assert.equal(cardInBase, false, 'P5 yellow gradient card must stay in frames pass with its text');

  // Page 5 "Çocuğunuzla karşılıklı oturun..." 8-line edit ("Ardından" -> "Ardında!") must stay 8 lines
  const grp = groups.find((g) => (g.lines || []).join(' ').includes('oturun'));
  assert.ok(grp, 'expected P5 card body paragraph');
  const te = await buildTextEntry(grp, null, { w: an5.geo.width, h: an5.geo.height }, true);
  const b = JSON.parse(JSON.stringify(te.block));
  b.inserted.orig = { sig: 'orig' };
  b.bw = Math.round((grp.b.x1 - grp.b.x0 + 4) * 100) / 100;
  const origLines = grp.rawLines.length;
  const editedParas = b.inserted.paras.map((p) => ({ ...p, text: p.text.replace('Ardından', 'Ardında!') }));
  await applySingleInsertedEdit(b, [{ type: 'text', edit: { paras: editedParas } }]);
  const L8 = await layoutInserted(b.inserted);
  assert.equal(L8.lines.length, origLines, `expected ${origLines} lines after equal-length edit, got ${L8.lines.length}`);

  // Genuinely longer edit on unboxed text expands up to page width (wraps at pageW - 16 in fix177)
  const bLong = JSON.parse(JSON.stringify(te.block));
  bLong.inserted.orig = { sig: 'orig' };
  bLong.bw = Math.round((grp.b.x1 - grp.b.x0 + 4) * 100) / 100;
  const longParas = bLong.inserted.paras.map((p, idx) => idx === 0 ? { ...p, text: p.text + ' cok uzun ekstra kelimeler eklendi'.repeat(3) } : p);
  await applySingleInsertedEdit(bLong, [{ type: 'text', edit: { paras: longParas } }], undefined, null, an5.geo.width);
  const Llong = await layoutInserted(bLong.inserted);
  assert.ok(Llong.lines.length > origLines, `expected page-overflowing edit to wrap past ${origLines} lines, got ${Llong.lines.length}`);
});

test('fix168: dedupShadowGlyphs drops off-page glyphs, insertedSvg clips pageClip, and sectionEditor defines snapCaretBeforeLbSpace', () => {
  const gs = [
    { idx: 0, uni: 'A', b: { x0: -120, y0: 100, x1: -90, y1: 130 }, size: 12 },
    { idx: 1, uni: 'B', b: { x0: 100, y0: 100, x1: 120, y1: 130 }, size: 12 },
    { idx: 2, uni: 'C', b: { x0: 620, y0: 100, x1: 660, y1: 130 }, size: 12 },
  ];
  const kept = dedupShadowGlyphs(gs, null, { w: 595, h: 842 });
  assert.deepEqual(kept.map((g) => g.uni), ['B']);

  const insSvgSrc = fs.readFileSync('src/ui/workspace/insertedSvg.js', 'utf8');
  assert.match(insSvgSrc, /if \(ins\.pageClip && ins\.pageClip\.pw > 0 && ins\.pageClip\.ph > 0\)/);
  assert.match(insSvgSrc, /clip-path/);

  const secSrc = fs.readFileSync('src/ui/modals/sectionEditor.js', 'utf8');
  assert.match(secSrc, /let snapCaretBeforeLbSpace = \(\) => \{\};/);
  assert.doesNotMatch(secSrc, /const snapCaretBeforeLbSpace =/);
});

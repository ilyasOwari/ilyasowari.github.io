// fix120: FİNAL visual fixes — behavioural tests (general rules, no PDF-specific values in the engine).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { subsetPartTransparent } from '../src/model/blockState.js';
import { islandCropPlace } from '../src/engines/story/storyPixels.js';
import { outlinesUnder, dedupShadowGlyphs } from '../src/engines/story/storyConvert.js';
import { storyOutlineStroke } from '../src/engines/story/storyHelpers.js';
import { isSpreadRowChunk, spreadRowStackBlocked } from '../src/engines/segmentation/spreadRows.js';
import { containerLineRoom } from '../src/ui/modals/ae/aeContainerGrow.js';

const here = (p) => new URL(p, import.meta.url);
const FINAL = '../../final/';

test('subset (keep) diagram parts are painted transparent unless they own a bg/opaque cut', () => {
  assert.equal(subsetPartTransparent({ diagram: true, keep: [1, 2] }), true);
  assert.equal(subsetPartTransparent({ diagram: true, keep: [1], bgMode: 'fill' }), false);
  assert.equal(subsetPartTransparent({ diagram: true, keep: [1], opaqueCut: true }), false);
  assert.equal(subsetPartTransparent({ diagram: true }), false);
  assert.equal(subsetPartTransparent({ keep: [1] }), false);
  assert.equal(subsetPartTransparent(null), false);
});

test('pageView: parts overlapping other sources go transparent for every kind, not only text', () => {
  const src = readFileSync(here('../src/ui/workspace/pdfPageView.js'), 'utf8');
  assert.match(src, /overlapsOtherSrc && !part\.bgMode && !part\.opaqueCut\)/);
  assert.doesNotMatch(src, /overlapsOtherSrc && part\.kind === 'text'/);
  assert.match(src, /subsetPartTransparent\(part\)/);
});

test('islandCropPlace returns the exact page rect the device-pixel crop covers (no seam)', () => {
  const w = 1191, h = 1684, pageW = 595.28, pageH = 841.89;
  const isl = { x: 100, y: 200, w: 50, h: 40 };
  const r = islandCropPlace(isl, w, h, pageW, pageH);
  const sx = w / pageW, sy = h / pageH;
  assert.ok(r.x <= isl.x + 1e-9 && r.y <= isl.y + 1e-9, 'crop starts at or before the island');
  assert.ok(r.x + r.w >= isl.x + isl.w - 1e-9 && r.y + r.h >= isl.y + isl.h - 1e-9, 'crop covers the island');
  for (const v of [r.x * sx, r.y * sy, r.w * sx, r.h * sy]) assert.ok(Math.abs(v - Math.round(v)) < 1e-6, 'edges land on device pixels');
  // two touching islands meet exactly (no gap, no overlap)
  const a = islandCropPlace({ x: 10, y: 10, w: 30, h: 10 }, w, h, pageW, pageH);
  const b = islandCropPlace({ x: 40, y: 10, w: 30, h: 10 }, w, h, pageW, pageH);
  assert.ok(a.x + a.w >= b.x - 1e-9, 'no gap between touching islands');
  assert.ok(a.x + a.w - b.x < 2 / sx, 'overlap stays under two device pixels');
});

test('outlinesUnder: a darker copy under a lighter fill is a PDF outline, near-equal copies are not', () => {
  assert.equal(outlinesUnder({ rgb: [20, 30, 90] }, { rgb: [255, 220, 60] }), true);
  assert.equal(outlinesUnder({ rgb: [60, 60, 60] }, { rgb: [200, 200, 200] }), true);
  assert.equal(outlinesUnder({ rgb: [120, 120, 120] }, { rgb: [140, 140, 140] }), false);
  assert.equal(outlinesUnder({ rgb: [20, 20, 20], ca: 0 }, { rgb: [255, 255, 255] }), false);
  assert.equal(outlinesUnder(null, { rgb: [255, 255, 255] }), false);
});

test('storyOutlineStroke turns a detected under-copy into a text stroke of that colour', () => {
  const s = storyOutlineStroke({ hasDarkShadow: true, color: [255, 230, 80], outlineRgb: [30, 40, 120] });
  assert.ok(s && s.fromPdf && s.autoLight === false);
  assert.match(s.color, /^#[0-9a-f]{6}$/i);
  assert.ok(s.widthRatio > 0 && s.widthRatio < 0.12);
  assert.equal(storyOutlineStroke({ hasDarkShadow: false, color: [255, 230, 80], outlineRgb: [30, 40, 120] }), null);
  assert.equal(storyOutlineStroke({ hasDarkShadow: true, color: [90, 90, 90], outlineRgb: [80, 80, 80] }), null);
  assert.equal(typeof dedupShadowGlyphs, 'function');
});

const chunk = (x, y, w, h = 12) => ({ x, y, bw: w, bh: h, parts: [{ kind: 'text' }] });
test('spread word-bank rows: staggered chunks of two rows never stack, aligned columns still may', () => {
  const r1 = [chunk(40, 90, 60), chunk(130, 90, 55), chunk(210, 90, 50)];
  const r2 = [chunk(60, 110, 34), chunk(150, 110, 50), chunk(240, 110, 40)];
  const blocks = [...r1, ...r2];
  assert.equal(isSpreadRowChunk(r1[0], blocks), true);
  assert.equal(spreadRowStackBlocked(r1[0], r2[0], blocks), true);
  const col = [chunk(40, 90, 60), chunk(130, 90, 55), chunk(210, 90, 50), chunk(40, 110, 50), chunk(130, 110, 40), chunk(210, 110, 30)];
  assert.equal(spreadRowStackBlocked(col[0], col[3], col), false, 'same left edge = real column');
  const para = [chunk(40, 90, 300), chunk(40, 104, 280)];
  assert.equal(isSpreadRowChunk(para[0], para), false, 'ordinary paragraph lines are untouched');
});

test('Düzenle: one-line text in a row stripe gets room inside its container instead of wrapping', () => {
  const left = { type: 'text', _base: { src: { x: 41, y: 352, w: 42, h: 12 } }, keep: 0 };
  const right = { type: 'text', _base: { src: { x: 203.5, y: 352, w: 82, h: 11 } }, keep: 0 };
  const objs = [left, right];
  const model = { container: { x0: 30, y0: 346, x1: 290, y1: 368 }, lines: [{}], paras: [{}] };
  const rr = containerLineRoom(right, model, objs);
  assert.ok(rr.rightAnchored, 'text at the stripe end is right anchored');
  assert.ok(rr.left > 50 && rr.left < 203.5 - 83, 'grows left up to the neighbour, not into it');
  const rl = containerLineRoom(left, model, objs);
  assert.equal(rl.rightAnchored, false);
  assert.ok(rl.right > 50 && rl.right <= 203.5 - 83 - 4 + 1e-9);
  assert.equal(containerLineRoom(left, { ...model, lines: [{}, {}] }, objs), null, 'multi-line text keeps old rules');
  assert.equal(containerLineRoom(left, { ...model, badge: true }, objs), null);
  assert.equal(containerLineRoom(left, { lines: [{}] }, objs), null, 'no container → old rules');
});

async function analyze(file, pg) {
  const { loadPdfLib } = await import('../src/engines/pdf/pdfLoader.js');
  const { loadStd14 } = await import('../src/engines/pdf/std14.js');
  const { analyzePage } = await import('../src/engines/pdf/analyze.js');
  const { FontCache } = await import('../src/engines/pdf/fonts.js');
  const { doc } = await loadPdfLib(new Uint8Array(readFileSync(file)));
  const fc = new FontCache(doc.context, await loadStd14());
  return analyzePage(doc, pg - 1, fc);
}
const realPdf = (name) => { const u = here(FINAL + name); return existsSync(u) ? u : null; };
const hasVendor = existsSync(here('../vendor/pdfjs')) || existsSync(here('../vendor'));

test('real PDF (optional): word-bank rows of a worksheet stay one-line chunks', { skip: !(realPdf('8.2 Worksheet.pdf') && hasVendor) }, async () => {
  const an = await analyze(realPdf('8.2 Worksheet.pdf'), 2);
  const row = an.seg.blocks.filter((b) => b.y > 85 && b.y < 120 && b.parts.every((p) => p.kind === 'text'));
  assert.ok(row.length >= 8);
  for (const b of row) assert.ok(b.bh < 22, 'no chunk spans two word-bank rows');
});

test('real PDF (optional): QR codes are not glued to a photo through a white label patch', { skip: !(realPdf('8th Grade - Theme 1 & Theme 2.pdf') && hasVendor) }, async () => {
  const an = await analyze(realPdf('8th Grade - Theme 1 & Theme 2.pdf'), 2);
  const top = an.seg.blocks.filter((b) => b.y < 115 && b.x > 300 && b.bw < 80 && b.bh < 80);
  assert.ok(top.length >= 2, 'both QR codes are their own blocks');
  assert.ok(!an.seg.blocks.some((b) => b.y < 70 && b.bh > 150 && b.x > 300), 'no giant QR+photo island');
});

// fix119: v1.0 / ModuPDF UI name + behavioural hardening of the four fix118 risks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_VERSION } from '../src/core/version.js';
import { extractStoryTextGroups, isHangingLabelBlock, resolveVerticalTextOverlaps } from '../src/engines/story/storyConvert.js';
import { computeEdit } from '../src/engines/text/applyEdit.js';
import { softMaskedFillShowsBehind, pickBgShape } from '../src/ui/modals/ae/aeBgPick.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('fix119: app shows ModuPDF v1.0, user data keys stay pdfflow.*', () => {
  assert.equal(APP_VERSION, '1.0');
  const html = read('index.html');
  assert.ok(!/PDF Flow/.test(html), 'index.html must not say "PDF Flow"');
  assert.match(html, /ModuPDF by Owari\.bat/);
  assert.match(read('launch.mjs'), /^const VERSION = '1\.0';/m);
  assert.ok(!/PDF Flow/.test(read('launch.mjs')));
  assert.ok(!/PDF Flow/.test(read('ModuPDF by Owari.bat')));
  // the version tag is rendered as 'v' + APP_VERSION -> "v1.0" (never "vv1.0")
  assert.ok(!/^v/i.test(APP_VERSION));
  // settings / autosave storage names are unchanged so nothing saved is lost
  assert.match(read('src/core/autosave.js'), /pdfflow/);
});

// --- story label alignment -------------------------------------------------
function sg(uni, x0, y0, size = 14, w = 8) {
  return { uni, Tr: 0, size, hsize: size, ub: { x0, y0, x1: x0 + w, y1: y0 + size }, trm: [size, 0, 0, size, x0, y0], fillRgb: [29, 36, 51], font: { style: { weight: 400, italic: false } } };
}
const lineGlyphs = (text, x0, y0, size = 14, adv = 8) => Array.from(text).map((ch, i) => sg(ch, x0 + i * adv, y0, size, adv - 1));
const mkL = (text, x0, size = 12, adv = 6) => {
  const glyphs = Array.from(text).map((ch, i) => ({ uni: ch, b: { x0: x0 + i * adv, x1: x0 + i * adv + adv - 1, y0: 0, y1: size } }));
  return { text, glyphs, b: { x0, x1: x0 + text.length * adv, y0: 0, y1: size } };
};

test('fix119: a single line is never a hanging-label block', () => {
  assert.equal(isHangingLabelBlock([mkL('Reading: Unit 1', 200)], 12), false);
});

test('fix119: 2-line centred "Reading: ..." heading is not taken for a hanging label', () => {
  const l0 = mkL('Reading: The Lost City', 200);  // 22 chars -> 200..332, centre 266
  const l1 = mkL('of Atlantis', 233);             // 11 chars -> 233..299, centre 266
  assert.equal(isHangingLabelBlock([l0, l1], 12), false);
});

test('fix119: "Name: ..." with its continuation hanging under the text stays a hanging label', () => {
  const l0 = mkL('Name: Alice wrote a long answer', 60); // text after "Name: " starts at 60 + 6*6 = 96
  const l1 = mkL('continued here', 96);
  assert.equal(isHangingLabelBlock([l0, l1], 12), true);
  const l2 = mkL('and here', 96);
  assert.equal(isHangingLabelBlock([l0, l1, l2], 12), true);
  // 3 lines whose continuation lines do not share one left edge are not hanging
  assert.equal(isHangingLabelBlock([l0, mkL('continued here', 96), mkL('x', 140)], 12), false);
});

test('fix119: story conversion keeps the centred heading centred and the hanging label left', () => {
  const an = (glyphs) => ({ interp: { glyphs }, atoms: { gfx: [] }, geo: { width: 595, height: 842 } });
  // centred: line 1 is 22 glyphs at 200, line 2 is 11 glyphs centred under it
  const cen = extractStoryTextGroups(an([...lineGlyphs('Reading: The Lost City', 200, 100), ...lineGlyphs('of Atlantis', 244, 118)]));
  const cBlk = cen.find((b) => b.lines.length === 2);
  assert.ok(cBlk, 'the two centred lines form one block');
  assert.equal(cBlk.align, 'center');
  // hanging: continuation starts under the text after "Name: " (6 glyphs * 8 = 48)
  const hang = extractStoryTextGroups(an([...lineGlyphs('Name: Alice wrote a long answer', 60, 300), ...lineGlyphs('continued here', 108, 318)]));
  const hBlk = hang.find((b) => b.lines.length === 2);
  assert.ok(hBlk, 'the hanging lines form one block');
  assert.equal(hBlk.align, 'left');
});

// --- "Biçimi temizle" highlight bands --------------------------------------
function mkGlyph(idx, ch, x0, y0, size = 11) {
  const font = { id: 'F1', style: { weight: 400 }, bytesPerCode: 1 };
  return { idx, uni: ch, space: ch === ' ', b: { x0, y0, x1: x0 + size * 0.52, y1: y0 + size },
    g: { font, size, hsize: size, trm: [size, 0, 0, -size, x0, y0 + size * 0.8], fill: { op: 'rg', args: [0, 0, 0] }, fillRgb: [0, 0, 0] } };
}
function fakeFont(id, chars) {
  const map = new Set(chars);
  return { id, file: id + '.ttf', upm: 1000, fk: { glyphForCodePoint(cp) { return map.has(String.fromCodePoint(cp)) ? { id: cp, advanceWidth: 520 } : null; } } };
}
const TEXT = 'AAA BBB CCC';
function hlRun(markIdx, nhRange) {
  const glyphs = Array.from(TEXT).map((ch, i) => mkGlyph(i, ch, 100 + i * 6, 200));
  const line = { text: TEXT, baseline: 210, size: 11, left: 100, right: 166, b: { x0: 100, y0: 199, x1: 166, y1: 212 }, glyphs };
  const mark = { gi: 7, set: markIdx, fill: [1, 0.9, 0], stroke: null, lw: 0.75, origBox: { x0: 99, y0: 199, x1: 167, y1: 212 }, top: -10, bot: 2, padL: 1, padR: 1 };
  const model = { text: TEXT, origText: TEXT, charGlyph: glyphs, origCharGlyph: glyphs, refGlyph: glyphs[0], lines: [line], marks: [mark], indent: 0, align: 'left', lineEndAt: [], paraIndent: [false],
    partSrc: { x: 90, y: 185, w: 120, h: 40 }, area: { left: 100, right: 200, firstBaseline: 210, lastBaseline: 210, step: 14, paraGap: 0, top: 199, bottom: 213 } };
  const carlito = fakeFont('Carlito-Regular', Array.from('ABC '));
  const st = nhRange ? [{ a: nhRange[0], b: nhRange[1], s: { nh: 1 } }] : [];
  const res = computeEdit(model, [{ text: TEXT, marker: false, st }], {
    avail: { canDraw: () => -1 }, fallbackFor: () => carlito, anyFallback: () => carlito,
    canGrow: () => true, canGrowX: () => true, canGrowLeft: () => false, isLast: true, warnings: [],
  });
  const hl = res.marks.filter((m) => m.fill && !m.box);
  return { res, rects: hl.flatMap((m) => m.rects) };
}
const covers = (rects, x) => rects.some((r) => x >= r.x && x <= r.x + r.w);
const xOf = (i) => 100 + i * 6 + 3; // centre of character i (layout keeps the 6pt advance)
const ALL = [0, 1, 2, 4, 5, 6, 8, 9, 10];

test('fix119: clearing the whole highlighted phrase removes its highlight', () => {
  const { res, rects } = hlRun(ALL, [0, 11]);
  assert.equal(rects.length, 0);
  assert.ok(res.dropGfx.includes(7), 'the original highlight vector is dropped');
});

test('fix119: clearing one word of a highlighted phrase keeps the other words highlighted', () => {
  const { res, rects } = hlRun(ALL, [4, 7]);
  assert.ok(res.dropGfx.includes(7));
  assert.ok(rects.length >= 2, 'the band splits around the cleared word');
  for (const i of [0, 1, 2, 8, 9, 10]) assert.ok(covers(rects, xOf(i)), 'untouched char ' + i + ' keeps its highlight');
  for (const i of [4, 5, 6]) assert.ok(!covers(rects, xOf(i)), 'cleared char ' + i + ' loses its highlight');
});

test('fix119: clearing a word outside the highlight leaves the highlight whole', () => {
  const { rects } = hlRun([0, 1, 2], [8, 11]);
  for (const i of [0, 1, 2]) assert.ok(covers(rects, xOf(i)));
  assert.ok(!covers(rects, xOf(9)));
});

test('fix119: untouched highlighted text keeps its original highlight vector', () => {
  const { res, rects } = hlRun(ALL, null);
  assert.ok(!res.dropGfx.includes(7), 'nothing changed: the original band stays as drawn');
  assert.equal(rects.length, 0);
});

// --- story vertical overlap cascade ----------------------------------------
const ent = (gy0, gy1, by, bh = 20) => ({ enc: null, group: { b: { x0: 40, y0: gy0, x1: 200, y1: gy1 } }, block: { x: 40, y: by, bw: 160, bh, rot: 0 } });

test('fix119: lines with a real gap between their letters are not pushed', () => {
  // letters 15pt tall, 4pt apart; padded frames (bh 20) overlap but the letters do not
  const e = [ent(100, 115, 98), ent(119, 134, 117), ent(138, 153, 136)];
  resolveVerticalTextOverlaps(e, 842, 595);
  assert.deepEqual(e.map((x) => x.block.y), [98, 117, 136]);
});

test('fix119: a 3-line cascade shifts cleanly without lines 2 and 3 re-overlapping', () => {
  // line 2 really overlaps line 1; line 3 only touches line 2 where line 2 was before it moved
  const e = [ent(100, 115, 98), ent(110, 125, 108), ent(126, 141, 124)];
  resolveVerticalTextOverlaps(e, 842, 595);
  const shift = [98, 108, 124].map((y0, i) => e[i].block.y - y0);
  const letters = e.map((x, i) => [x.group.b.y0 + shift[i], x.group.b.y1 + shift[i]]);
  assert.ok(shift[1] > 0, 'line 2 is pushed');
  assert.ok(letters[1][0] >= letters[0][1] - 0.5, 'line 2 letters clear line 1');
  assert.ok(letters[2][0] >= letters[1][1] - 0.5, 'line 3 letters clear the moved line 2');
  assert.ok(e[2].block.y >= e[1].block.y + e[1].block.bh - 1, 'line 3 frame sits below line 2 frame');
});

// --- Düzenle box background: soft-masked fills ------------------------------
const rectCmds = (x0, y0, x1, y1) => [{ op: 'M', pts: [x0, y0] }, { op: 'L', pts: [x1, y0] }, { op: 'L', pts: [x1, y1] }, { op: 'L', pts: [x0, y1] }, { op: 'Z' }];
const pts = [{ x: 120, y: 110 }, { x: 160, y: 110 }, { x: 200, y: 110 }, { x: 120, y: 130 }, { x: 200, y: 130 }];
const PINK = [255, 105, 180];

test('fix119: thin soft-masked rim around the text is not the box background', () => {
  // frame ring: outer rect + inner hole (even-odd), the text sits in the hole
  const rim = { kind: 'path', fill: true, rgb: PINK, b: { x0: 100, y0: 95, x1: 220, y1: 145 },
    item: { hasSmask: true, op: 'f*', cmds: [...rectCmds(100, 95, 220, 145), ...rectCmds(103, 98, 217, 142)] } };
  assert.equal(softMaskedFillShowsBehind(rim, pts, null, [255, 200, 225]), false);
  // a solid soft-masked rect whose mask hides the middle: the page renders paper there
  const masked = { ...rim, item: { hasSmask: true, op: 'f', cmds: rectCmds(100, 95, 220, 145) } };
  assert.equal(softMaskedFillShowsBehind(masked, pts, null, [255, 255, 255]), false);
  // the rendered interior is some unrelated colour (e.g. a photo / other panel)
  assert.equal(softMaskedFillShowsBehind(masked, pts, null, [40, 120, 60]), false);
  // no rendered sample: cannot be verified, stays out (fix118 behaviour)
  assert.equal(softMaskedFillShowsBehind(masked, pts, null, null), false);
});

test('fix119: full-area semi-transparent panel behind the text is kept', () => {
  const panel = { kind: 'path', fill: true, rgb: PINK, b: { x0: 100, y0: 95, x1: 220, y1: 145 },
    item: { hasSmask: true, op: 'f', cmds: rectCmds(100, 95, 220, 145) } };
  // 35 % pink over white paper
  const shown = PINK.map((v) => Math.round(0.35 * v + 0.65 * 255));
  assert.equal(softMaskedFillShowsBehind(panel, pts, null, shown), true);
  assert.equal(softMaskedFillShowsBehind(panel, pts, null, PINK), true);
  // and pickBgShape then still finds it as the shape behind the words
  assert.equal(pickBgShape([panel], [panel], null, pts), panel);
});

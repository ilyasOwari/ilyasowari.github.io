// fix121: Turkish (and any) letters the edited cell's original font cannot draw
// switch that cell to the matched bundled font; export keeps letters a changed
// enclosing part leaves to an unchanged inner part. General rules only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { unifyCellFont, missingFonts } from '../src/engines/text/cellFontFallback.js';
import { deferredOwners } from '../src/engines/export/pageComposer.js';

const here = (p) => new URL(p, import.meta.url);
const PDF1 = here('../../final/1.pdf');

// a bundled-font stand-in: draws every letter except the listed ones
const fakeFb = (file, lacks = '') => ({ file, upm: 1000, fk: { glyphForCodePoint: (cp) => (lacks.includes(String.fromCodePoint(cp)) ? { id: 0 } : { id: 5, advanceWidth: 500 }) } });
const fontA = { id: 'A', baseFont: 'AAAAAA+Sub', widths: new Map(), fromUni: new Map() };
const fontB = { id: 'B', baseFont: 'BBBBBB+Other', widths: new Map(), fromUni: new Map() };
const availMissing = (missing) => ({ canDraw: (info, ch) => (missing.includes(ch) ? -1 : 1) });
const mk = (text, font, ctx, st = null) => Array.from(text).map((ch) => {
  const miss = ctx.avail.canDraw(font, ch) < 0;
  return { ch, g: { g: { font } }, st, draw: miss ? { kind: 'fb', fb: ctx.fallbackFor(font) } : { kind: 'orig', code: 1 } };
});

test('a cell whose original font misses a typed letter is drawn wholly in the bundled font', () => {
  const fb = fakeFb('LiberationSans-Regular.ttf');
  const ctx = { avail: availMissing('ŞĞ'), fallbackFor: () => fb };
  const chars = mk('dönüş ĞŞ', fontA, ctx);
  const n = unifyCellFont(chars, ctx);
  assert.ok(n > 0);
  for (const c of chars) if (c.ch.trim()) { assert.equal(c.draw.kind, 'fb'); assert.equal(c.draw.fb, fb); assert.equal(c.draw.uni, true); }
});

test('a cell whose font draws every typed letter keeps the original font', () => {
  const fb = fakeFb('LiberationSans-Regular.ttf');
  const ctx = { avail: availMissing(''), fallbackFor: () => fb };
  const chars = mk('dönüştürmek ö', fontA, ctx);
  assert.equal(unifyCellFont(chars, ctx), 0);
  assert.ok(chars.every((c) => c.draw.kind === 'orig'));
  assert.equal(missingFonts(chars, ctx.avail).size, 0);
});

test('only the font that misses a letter switches; explicit font styles are kept', () => {
  const fb = fakeFb('LiberationSans-Regular.ttf');
  const ctx = { avail: { canDraw: (info, ch) => (info === fontA && ch === 'Ş' ? -1 : 1) }, fallbackFor: () => fb };
  const chars = [...mk('aŞ', fontA, ctx), ...mk('bc', fontB, ctx), ...mk('x', fontA, ctx, { f: 'orig:A' })];
  chars[4].draw = { kind: 'orig', code: 1, info: fontA };
  unifyCellFont(chars, ctx);
  assert.equal(chars[0].draw.kind, 'fb');
  assert.equal(chars[2].draw.kind, 'orig');
  assert.equal(chars[3].draw.kind, 'orig');
  assert.equal(chars[4].draw.kind, 'orig', 'an explicit font choice wins');
});

test('no switch when the bundled font itself lacks one of the cell letters', () => {
  const fb = fakeFb('X.ttf', 'q');
  const ctx = { avail: availMissing('Ş'), fallbackFor: () => fb };
  const chars = mk('qŞ', fontA, ctx);
  assert.equal(unifyCellFont(chars, ctx), 0);
  assert.equal(chars[0].draw.kind, 'orig');
});

test('canDraw: an embedded simple font only owns codes inside its /Widths range', () => {
  const info = {
    id: 'W', baseFont: 'ABCDEF+Sans', embedded: true, isType0: false, isType3: false, programRef: null, programType: 'truetype',
    widths: new Map([[97, 500], [7, 600]]), defaultWidth: 600,
    fromUni: new Map([['a', 97], ['ö', 7], ['ü', 252]]), toUni: new Map([[97, 'a'], [7, 'ö'], [252, 'ü']]),
    encodingName: 'builtin', widthOf(c) { return this.widths.has(c) ? this.widths.get(c) : this.defaultWidth; },
  };
  const av = new FontAvailability(null);
  av.noteUsed([{ font: info, uni: 'a' }, { font: info, uni: 'ö' }, { font: info, uni: 'ü' }]);
  assert.equal(av.canDraw(info, 'a'), 97);
  assert.equal(av.canDraw(info, 'ö'), 7);
  assert.equal(av.canDraw(info, 'ü'), -1, '252 lies outside FirstChar..LastChar: a guess, not a glyph');
});

test('1.pdf: subset DejaVu fonts map ö ü ç to their real codes; missing Turkish letters are refused', { skip: !existsSync(PDF1) && 'final/1.pdf not present' }, async () => {
  const { PDFDocument } = await import('../vendor/pdf-lib.esm.min.js');
  const { analyzePage } = await import('../src/engines/pdf/analyze.js');
  const { FontCache } = await import('../src/engines/pdf/fonts.js');
  const doc = await PDFDocument.load(readFileSync(PDF1), { updateMetadata: false });
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const av = new FontAvailability(doc.context);
  const fonts = new Map();
  for (const x of an.seg.glyphs) { const f = (x.g || x).font; if (f) fonts.set(f.id, f); }
  const reg = [...fonts.values()].find((f) => /DejaVuSans$/.test(f.baseFont));
  const bold = [...fonts.values()].find((f) => /DejaVuSans-Bold$/.test(f.baseFont));
  assert.ok(reg && bold);
  for (const ch of 'öüçışğİÖ') {
    const code = av.canDraw(reg, ch);
    assert.ok(code >= 0 && code < 128, ch + ' -> real subset code, got ' + code);
    assert.equal(reg.toUni.get(code), ch);
  }
  for (const ch of 'ŞĞÜÇ') assert.equal(av.canDraw(reg, ch), -1, ch);
  for (const ch of 'öüçÖÜÇşŞğĞ') assert.equal(av.canDraw(bold, ch), -1, 'bold subset lacks ' + ch);
  assert.ok(av.canDraw(reg, 'a') >= 0 && av.canDraw(bold, 'a') >= 0);
});

test('export: an unchanged inner part keeps letters its changed enclosing box leaves to it', () => {
  const glyphs = [{ idx: 1, ucx: 50, ucy: 50 }, { idx: 2, ucx: 60, ucy: 50 }, { idx: 3, ucx: 15, ucy: 15 }];
  const an = { interp: { glyphs } };
  const box = { b: { id: 'b1' }, p: { src: { x: 10, y: 10, w: 100, h: 60 }, kind: 'box', removedG: [1, 2] } };
  const inner = { b: { id: 'b1' }, p: { src: { x: 40, y: 40, w: 40, h: 20 }, kind: 'text' } };
  const elsewhere = { b: { id: 'b2' }, p: { src: { x: 200, y: 200, w: 40, h: 20 }, kind: 'text' } };
  assert.deepEqual(deferredOwners(an, [box], [inner, elsewhere]), [inner]);
  assert.deepEqual(deferredOwners(an, [{ ...box, p: { ...box.p, removedG: [] } }], [inner]), []);
  const innerRm = { b: { id: 'b1' }, p: { ...inner.p, removedG: [1, 2] } };
  assert.deepEqual(deferredOwners(an, [box], [innerRm]), [], 'a part that also excludes the letters is not their owner');
});

test('wiring: layout unifies each paragraph; whole-cell fallback skips the Turkish capital boost', () => {
  const lay = readFileSync(here('../src/engines/text/layout.js'), 'utf8');
  assert.match(lay, /unifyCellFont\(chars, ctx(?:, model)?\)/);
  const ae = readFileSync(here('../src/engines/text/applyEdit.js'), 'utf8');
  assert.match(ae, /c\.draw\.kind === 'fb' && !c\.draw\.uni && \/\^\[İĞÜÖŞÇ\]\$\//);
  const pc = readFileSync(here('../src/engines/export/pageComposer.js'), 'utf8');
  assert.match(pc, /deferredOwners\(an, changedParts, baseParts\)/);
});

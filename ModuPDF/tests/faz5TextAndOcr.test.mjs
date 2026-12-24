import test from 'node:test';
import assert from 'node:assert/strict';
import { drawFor, layoutText, lineBoundsForY } from '../src/engines/text/layout.js';
import { computeEdit } from '../src/engines/text/applyEdit.js';
import { layoutOneLine } from '../src/engines/text/applyEditBreaks.js';
import { inlineMarks } from '../src/engines/text/textModelTables.js';
import { buildParagraphs } from '../src/engines/segmentation/cluster.js';
import { detectBlankFillPattern } from '../src/engines/ocr/ocrRegion.js';
import { reconstructLines } from '../src/engines/ocr/pageDigitize.js';

function fakeFont(id, chars) {
  const map = new Set(chars);
  return {
    id,
    file: `${id}.ttf`,
    upm: 1000,
    fk: {
      glyphForCodePoint(cp) {
        const ch = String.fromCodePoint(cp);
        return map.has(ch) ? { id: cp, advanceWidth: 520 } : null;
      },
    },
  };
}

function mkGlyph(idx, ch, x0, y0, size = 11, font = { id: 'F1', style: { weight: 400 }, bytesPerCode: 1 }) {
  return {
    idx,
    uni: ch,
    space: ch === ' ',
    b: { x0, y0, x1: x0 + size * 0.52, y1: y0 + size },
    g: {
      font,
      size,
      hsize: size,
      trm: [size, 0, 0, -size, x0, y0 + size * 0.8],
      fill: { op: 'rg', args: [0, 0, 0] },
      fillRgb: [0, 0, 0],
    },
  };
}

function mkSegLine(text, x0, y0, size = 11, fontStyle = { weight: 400, family: 'Calibri' }) {
  const glyphs = Array.from(text).map((ch, i) => mkGlyph(i, ch, x0 + i * size * 0.5, y0, size, { id: 'F1', style: fontStyle }));
  const x1 = x0 + Math.max(4, text.length * size * 0.5);
  return {
    text,
    baseline: y0 + size * 0.8,
    size,
    bold: (fontStyle.weight || 400) >= 600,
    left: x0,
    right: x1,
    b: { x0, y0, x1, y1: y0 + size },
    glyphs,
  };
}

test('Faz 5 (22.jpg): missing glyph in subset font falls back cleanly to library TTF instead of blanking', () => {
  const subsetPrimary = fakeFont('SubsetMatch', ['a', 'b']); // lacks 'ğ'
  const carlito = fakeFont('Carlito-Regular', ['a', 'b', 'ğ', 'ş', 'İ', ' ']);
  const w = mkGlyph(0, 'a', 10, 10, 11, { id: 'PDF_SUB', style: { weight: 400 } });
  const ctx = {
    avail: { canDraw: () => -1 },
    fallbackFor: () => subsetPrimary,
    anyFallback: (ch) => (carlito.fk.glyphForCodePoint(ch.codePointAt(0)) ? carlito : subsetPrimary),
  };
  const d = drawFor('ğ', w, ctx);
  assert.equal(d.kind, 'fb');
  assert.equal(d.fb, carlito, 'must pick universal Carlito TTF that actually has the glyph');
});

test('Faz 5 (10.jpg): tiny vector angle hat above text is detected as overMark and preserved on edit', () => {
  const word = 'MKL';
  const glyphs = Array.from(word).map((ch, i) => mkGlyph(10 + i, ch, 100 + i * 7, 200, 12));
  const line = {
    text: word,
    baseline: 210,
    size: 12,
    left: 100,
    right: 121,
    b: { x0: 100, y0: 199, x1: 121, y1: 212 },
    glyphs,
  };
  const hatGfx = {
    kind: 'path',
    stroke: true,
    fill: false,
    b: { x0: 105, y0: 192, x1: 115, y1: 196 }, // 10x4 tiny angle hat right above K
    item: { strokeRgb: [0, 0, 0], lw: 1 },
  };
  const analysis = { atoms: { gfx: [hatGfx] } };
  const part = { src: { x: 90, y: 185, w: 60, h: 40 } };

  const marks = inlineMarks(analysis, part, [line], null, null);
  const hatMark = marks.find((m) => m.overMark);
  assert.ok(hatMark, 'tiny vector hat above MKL should be tagged as overMark');
  assert.equal(hatMark.gi, 0);

  const carlito = fakeFont('Carlito-Regular', Array.from('ABC MKLabc'));
  const model = {
    text: word,
    origText: word,
    charGlyph: glyphs,
    origCharGlyph: glyphs,
    refGlyph: glyphs[0],
    lines: [line],
    marks,
    indent: 0,
    align: 'left',
    lineEndAt: [],
    paraIndent: [false],
    partSrc: { ...part.src },
    area: { left: 100, right: 160, firstBaseline: 210, lastBaseline: 210, step: 14, paraGap: 0, top: 199, bottom: 213 },
  };
  const res = computeEdit(model, [{ text: 'ABC', marker: false }], {
    avail: { canDraw: () => -1 },
    fallbackFor: () => carlito,
    anyFallback: () => carlito,
    canGrow: () => true,
    canGrowX: () => true,
    canGrowLeft: () => false,
    isLast: true,
    warnings: [],
  });
  assert.ok(!res.dropGfx.includes(0), 'angle hat gfx index must NOT be dropped when text is edited');
});

test('Faz 5 (5.jpg): buildParagraphs merges hyphen, lowercase & centered-axis continuations while splitting question starts', () => {
  const l1 = mkSegLine('Bugün hava çok güzel-', 60, 100, 11);
  const l2 = mkSegLine('di ve yürüyüş yaptık.', 60, 115, 11);
  const pHyphen = buildParagraphs([l1, l2]);
  assert.equal(pHyphen.length, 1, 'hyphen-ended line must merge with continuation line');

  const c1 = mkSegLine('Uzun Başlık Satırı', 100, 200, 11); // center ~ 150
  const c2 = mkSegLine('Alt Satır', 125, 215, 11); // left differs slightly, center aligned (~150)
  const pCentered = buildParagraphs([c1, c2]);
  assert.equal(pCentered.length, 1, 'centered-axis lines without divider must stay one paragraph');

  const q1 = mkSegLine('1. Birinci soru metni', 60, 300, 11);
  const q2 = mkSegLine('2. İkinci soru metni', 60, 315, 11);
  const pQuestions = buildParagraphs([q1, q2]);
  assert.equal(pQuestions.length, 2, 'question numbers (1., 2.) must start separate paragraphs');
});

test('Faz 5 (14.jpg): centered container text re-centers around container midpoint when made bold/wider', () => {
  const word = 'Merhaba';
  const carlito = fakeFont('Carlito-Regular', Array.from(word + ' '));
  const glyphs = Array.from(word).map((ch, i) => mkGlyph(i, ch, 120 + i * 6, 100, 11));
  const container = { x0: 80, y0: 90, x1: 200, y1: 120 }; // center = 140
  const model = {
    text: word,
    lines: [{ left: 119, right: 161, baseline: 109, size: 11, glyphs }],
    align: 'center',
    container,
    indent: 0,
    area: { left: 119, right: 161, firstBaseline: 109, lastBaseline: 109, step: 13, paraGap: 0, top: 99, bottom: 112 },
  };
  const chars = Array.from(word).map((ch, i) => ({
    ch, g: glyphs[i], draw: { kind: 'fb', fb: carlito, synB: true }, st: { b: 1, z: 14 }, oi: i,
  }));
  const L = layoutText(model, [{ chars, marker: false, align: 'center' }], 1);
  const ln = L.lines[0];
  const laidCenter = ln.x + ln.width / 2;
  assert.ok(Math.abs(laidCenter - 140) < 0.5, `laid center ${laidCenter} should stay at container center 140`);

  const one = layoutOneLine(model, { chars, marker: false, align: 'center' }, 1);
  assert.ok(Math.abs((one.x + one.width / 2) - 140) < 0.5, 'layoutOneLine should center inside container');
});

test('Faz 5 (12.jpg): lineBoundsForY and layoutText narrow lines beside image (L-wrap) and restore width below', () => {
  const exclusions = [{ x0: 210, y0: 95, x1: 300, y1: 122 }]; // right-side photo covering top ~2 lines
  const bTop = lineBoundsForY(50, 300, 100, 112, exclusions);
  const bBot = lineBoundsForY(50, 300, 130, 142, exclusions);
  assert.equal(bTop.right, 206, 'top line intersecting right image shrinks to x0 - pad');
  assert.equal(bBot.right, 300, 'line below image restores full right margin');

  const sample = 'Birinci ikinci ucuncu dorduncu besinci altinci yedinci sekizinci dokuzuncu';
  const carlito = fakeFont('Carlito-Regular', Array.from(sample));
  const glyphs = Array.from(sample).map((ch, i) => mkGlyph(i, ch, 50 + (i % 20) * 6, 100, 11));
  const chars = Array.from(sample).map((ch, i) => ({
    ch, g: glyphs[i], draw: { kind: 'fb', fb: carlito }, st: null, oi: i,
  }));
  const model = {
    text: sample,
    lines: [],
    align: 'left',
    indent: 0,
    exclusions,
    charGlyph: glyphs,
    area: { left: 50, right: 300, firstBaseline: 109, lastBaseline: 150, step: 14, paraGap: 0, top: 99, bottom: 155 },
  };
  const L = layoutText(model, [{ chars, marker: false }], 1);
  assert.ok(L.lines.length >= 2);
  assert.equal(L.lines[0].rightBound, 206, 'first line constrained beside image');
  assert.equal(L.lines[L.lines.length - 1].rightBound, 300, 'last line below image uses full width');
});

test('Faz 5 (13.jpg): detectBlankFillPattern catches dotted and underlined blanks and protects OCR from hallucinated words', () => {
  const W = 120, H = 24;
  const mkWhiteImg = () => ({ width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) });
  const paint = (img, x0, y0, x1, y1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 20;
    }
  };

  // Dotted fill line (8 regular small dots)
  const dotImg = mkWhiteImg();
  for (let d = 0; d < 8; d++) paint(dotImg, 10 + d * 12, 16, 13 + d * 12, 19);
  const dotRes = detectBlankFillPattern(dotImg, { x0: 6, y0: 4, x1: 110, y1: 21 });
  assert.equal(dotRes && dotRes.kind, 'dots');
  assert.equal(dotRes.text, '........');

  // Underline fill line
  const lineImg = mkWhiteImg();
  paint(lineImg, 8, 17, 108, 19);
  const lineRes = detectBlankFillPattern(lineImg, { x0: 6, y0: 4, x1: 112, y1: 21 });
  assert.equal(lineRes && lineRes.kind, 'underline');
  assert.ok(/^_+$/.test(lineRes.text));

  // Real tall letter bars (should NOT be flagged as dots)
  const textImg = mkWhiteImg();
  for (let d = 0; d < 6; d++) paint(textImg, 10 + d * 14, 5, 16 + d * 14, 19);
  assert.equal(detectBlankFillPattern(textImg, { x0: 6, y0: 4, x1: 110, y1: 21 }), null);

  // reconstructLines replaces hallucinated "sere" over dots with dots
  const lines = reconstructLines([{ text: 'sere', confidence: 72, bbox: { x0: 6, y0: 4, x1: 110, y1: 21 } }], dotImg, null, 2);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, '........');
});

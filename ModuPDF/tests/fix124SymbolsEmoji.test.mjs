import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import TR from '../src/i18n/tr.js';
import EN from '../src/i18n/en.js';
import { SYMBOL_CATEGORIES, EMOJI_CATEGORIES } from '../src/ui/modals/ae/aeSymbolEmojiPop.js';
import { hasVectorGlyph, vectorGlyphOps } from '../src/engines/text/vectorGlyphs.js';
import { isColorEmoji, emojiSpanMap, emojiAdvance, rasterizeEmojiPng } from '../src/engines/text/emojiGlyphs.js';
import { getManifest, loadFallbackFont, fallbackHas, matchFont } from '../src/engines/text/fontMatch.js';
import { unifyCellFont } from '../src/engines/text/cellFontFallback.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';
import { buildOutput } from '../src/engines/export/exporter.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { findClusters, buildTextModel } from '../src/engines/text/textModel.js';
import { computeEdit } from '../src/engines/text/applyEdit.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { Session } from '../src/core/session.js';

test('fix124: tr.js and en.js keep 1:1 i18n keys, remove replacePhoto, add symbol/emoji keys', () => {
  const trKeys = Object.keys(TR).sort();
  const enKeys = Object.keys(EN).sort();
  assert.deepEqual(trKeys, enKeys);
  assert.equal('replacePhoto' in TR, false);
  assert.equal('replacePhoto' in EN, false);
  for (const k of ['aeSymbols', 'aeEmoji', 'symCatChecks', 'symCatMath', 'symCatScience', 'symCatArrows', 'symCatCurrency', 'emojiCatFaces', 'emojiCatHands', 'emojiCatSchool', 'emojiCatAwards', 'emojiCatHearts', 'emojiCatNature']) {
    assert.ok(TR[k] && EN[k], 'missing key: ' + k);
  }
});

test('fix124: top-row Değiştir button removed from aeToolbar while floating Görseli değiştir pill remains', () => {
  const tbSrc = fs.readFileSync(new URL('../src/ui/modals/ae/aeToolbar.js', import.meta.url), 'utf8');
  const retSrc = fs.readFileSync(new URL('../src/ui/modals/ae/aeRetouch.js', import.meta.url), 'utf8');
  assert.equal(tbSrc.includes('replacePhoto'), false);
  assert.equal(tbSrc.includes('bRep'), false);
  assert.equal(tbSrc.includes('createSymbolEmojiMenus'), true);
  assert.equal(retSrc.includes('ae-pill-replace'), true);
  assert.equal(retSrc.includes('imgReplacePill'), true);
});

test('fix124: every symbol in SYMBOL_CATEGORIES is drawable via bundled font or vectorGlyphs and not treated as emoji', async () => {
  const man = await getManifest();
  const fonts = await Promise.all(man.map((m) => loadFallbackFont(m.file)));
  const uniqueChars = new Set();
  for (const cat of SYMBOL_CATEGORIES) {
    for (const item of cat.items) {
      for (const ch of Array.from(item)) uniqueChars.add(ch);
    }
  }
  assert.ok(uniqueChars.size >= 70);
  for (const ch of uniqueChars) {
    assert.equal(isColorEmoji(ch), false, 'symbol misclassified as emoji: ' + ch);
    const inFont = fonts.some((f) => fallbackHas(f, ch));
    const inVec = hasVectorGlyph(ch);
    assert.ok(inFont || inVec, 'symbol missing from both bundled fonts and vectorGlyphs: ' + ch);
    if (inVec) {
      const ops = vectorGlyphOps(ch, 10, 20, 12, { op: 'g', args: [0] }, false, '', (x, y) => [x, y], () => false, () => '0 g', (n) => String(Math.round(n * 100) / 100));
      assert.ok(ops.length > 0, 'empty vectorGlyphOps for ' + ch);
    }
  }
});

test('fix124: all curated emojis detected as color emojis and multi-code-point spans preserve Array.from indices', () => {
  const all = EMOJI_CATEGORIES.flatMap((c) => c.items);
  assert.ok(all.length >= 100, 'expected >= 100 emojis');
  for (const em of all) {
    assert.equal(isColorEmoji(em), true, 'emoji missed: ' + em);
  }
  const s = 'A ❤️ B ✏️ C 😀';
  const spans = emojiSpanMap(s);
  assert.deepEqual(spans.get(2), { emoji: '❤️', len: 2 });
  assert.deepEqual(spans.get(7), { emoji: '✏️', len: 2 });
  assert.deepEqual(spans.get(12), { emoji: '😀', len: 1 });
  assert.ok(emojiAdvance('😀') > 0.9);
  const png = rasterizeEmojiPng('😀', 64);
  assert.equal(png[0], 0x89);
  assert.equal(png[1], 0x50);
});

test('fix124: inserting an emoji into an existing PDF text cell does not kick original-font letters off their font', () => {
  const fontA = { id: 'A', baseFont: 'AAAAAA+Sub', widths: new Map(), fromUni: new Map() };
  const fakeFb = { file: 'Carlito-Regular.ttf', upm: 1000, fk: { glyphForCodePoint: () => ({ id: 5, advanceWidth: 500 }) } };
  const avail = { canDraw: (_info, ch) => (/^[a-z ]$/i.test(ch) ? 1 : -1) };
  const chars = [
    { ch: 'H', g: { g: { font: fontA } }, st: null, draw: { kind: 'orig', code: 72 } },
    { ch: 'i', g: { g: { font: fontA } }, st: null, draw: { kind: 'orig', code: 105 } },
    { ch: '❤', g: { g: { font: fontA } }, st: null, draw: { kind: 'emoji', emoji: '❤️' } },
    { ch: '\uFE0F', g: { g: { font: fontA } }, st: null, draw: { kind: 'skip' } },
  ];
  assert.equal(unifyCellFont(chars, { avail, fallbackFor: () => fakeFb }), 0);
  assert.equal(chars[0].draw.kind, 'orig');
  assert.equal(chars[1].draw.kind, 'orig');
});

test('fix124: edited PDF text and inserted text box with symbols + color emojis export cleanly with PNG XObjects', async () => {
  const srcDoc = await PDFDocument.create();
  const page = srcDoc.addPage([400, 300]);
  const helv = await srcDoc.embedFont(StandardFonts.Helvetica);
  page.drawText('Hello World', { x: 40, y: 240, size: 16, font: helv });
  const srcBytes = await srcDoc.save();

  const session = await Session.open(srcBytes, 'test.pdf');
  const pg = session.pages[0];
  session.ensurePage(pg);
  const an = session.analysis(0);
  const blk = pg.blocks.find((b) => b.parts && b.parts.length);
  assert.ok(blk, 'expected a text block');
  const part = blk.parts[0];
  const clusters = findClusters(an, part);
  assert.ok(clusters.length > 0);
  const model = buildTextModel(an, part, clusters[0]);
  const avail = session.avail;
  const man = await getManifest();
  const allFb = await Promise.all(man.map((m) => loadFallbackFont(m.file)));
  const ctx = {
    avail,
    fallbackFor: () => allFb[0],
    anyFallback: (ch) => allFb.find((f) => fallbackHas(f, ch)) || null,
  };
  const newText = 'Hello ∠ ⊥ ≅ ∈ ∉ ∪ ₺ 😀 ❤️ 🏆';
  const edit = computeEdit(model, [{ text: newText }], ctx);
  assert.ok(edit.runs.some((r) => r.font === 'emoji' && r.text === '😀'));
  assert.ok(edit.runs.some((r) => r.font === 'emoji' && r.text === '❤️'));
  assert.ok(edit.runs.some((r) => r.font === 'vec' && r.text === '∠'));
  part.edit = edit;

  const insText = 'Açı ∠90° ⊥ ₺100 🎓 ✏️';
  const laid = await layoutInserted({ type: 'text', font: 'Carlito-Regular.ttf', size: 16, paras: [{ text: insText }] });
  const insRuns = laid.lines.flatMap((l) => l.runs);
  assert.ok(insRuns.some((r) => r.kind === 'emoji' && r.text === '🎓'));
  assert.ok(insRuns.some((r) => r.kind === 'emoji' && r.text === '✏️'));
  assert.ok(insRuns.some((r) => r.kind === 'vec' && r.text === '∠'));

  pg.blocks.push({
    id: 'ins1', x: 40, y: 120, bw: 300, bh: 40, s: 1, parts: [],
    inserted: { type: 'text', font: 'Carlito-Regular.ttf', size: 16, color: [17, 24, 39], paras: [{ text: insText }] },
  });

  const outBytes = await buildOutput(session);
  assert.ok(outBytes.length > srcBytes.length);
  const outDoc = await PDFDocument.load(outBytes);
  assert.equal(outDoc.getPageCount(), 1);
  const outStr = Buffer.from(outBytes).toString('latin1');
  assert.ok(outStr.includes('/PE1'), 'expected embedded emoji XObject /PE1 in exported PDF');
});

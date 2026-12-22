import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isBadUni, makeRecoverer } from '../src/engines/pdf/glyphRecover.js';

const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const ring = (cx, cy, r) => Array.from({ length: 16 }, (_, i) => [cx + r * Math.cos(i * Math.PI / 8), cy + r * Math.sin(i * Math.PI / 8)]);
// a tiny synthetic font: x, n, u, ı, l known; codes 90.. unknown
const OUT = {
  1: [rect(20, 0, 480, 500)], // 'x' stand-in (gives the x-height)
  2: [rect(60, 0, 140, 500), rect(360, 0, 440, 500), rect(60, 420, 440, 500)], // n
  3: [rect(60, 0, 140, 500), rect(360, 0, 440, 500), rect(60, 0, 440, 80)], // u
  4: [rect(60, 0, 200, 490)], // ı
  5: [rect(60, 0, 200, 720)], // l
  90: [rect(60, 0, 200, 490), ring(130, 620, 70)], // i (ı + dot)
  91: [rect(60, 0, 140, 500), rect(360, 0, 440, 500), rect(60, 0, 440, 80), ring(150, 620, 55), ring(350, 620, 55)], // ü
  92: [rect(60, 0, 140, 500), rect(360, 0, 440, 500), rect(60, 420, 440, 500)], // duplicate of n
  93: [], // no ink (space-like)
  94: [rect(0, 0, 900, 900), ring(450, 450, 300)], // something unknown
};
function font(extra = {}) {
  return { toUni: new Map([[1, 'x'], [2, 'n'], [3, 'u'], [4, 'ı'], [5, 'l'], [90, '\u0000'], [91, ''], [92, '\uFFFD'], [93, ''], [94, '\uE001'], ...Object.entries(extra)]), fromUni: new Map([['x', 1], ['n', 2], ['u', 3], ['ı', 4], ['l', 5]]), descriptor: {} };
}
const src = { em: 1000, outline: (c) => OUT[c] || null, name: () => null };

test('bad Unicode detection', () => {
  for (const u of ['', '\u0000', '\uFFFD', '\uE000', 'a\u0001']) assert.equal(isBadUni(u), true, JSON.stringify(u));
  for (const u of ['a', ' ', 'ğ', 'İ', 'ﬀ']) assert.equal(isBadUni(u), false, u);
});

test('dotless + dot above -> i; u + two dots -> ü; exact duplicate; no ink stays', () => {
  const f = font();
  const rec = makeRecoverer(f, src);
  assert.equal(rec(90), 'i');
  assert.equal(rec(91), 'ü');
  assert.equal(rec(92), 'n');
  assert.equal(rec(93), null);
  assert.equal(rec(94), null);
  assert.ok(f.unresolved.has(94), 'unknown shape kept for OCR');
  assert.equal(f.toUni.get(90), 'i');
  assert.equal(f.fromUni.get('i'), 90, 'typed i re-encodes with the recovered glyph');
  assert.equal(f.fromUni.get('n'), 2, 'existing reverse mapping untouched');
  assert.equal(f.toUni.get(2), 'n');
});

test('glyph name wins when meaningful', () => {
  const f = font();
  const rec = makeRecoverer(f, { ...src, name: (c) => (c === 94 ? 'i.TRK' : null) });
  assert.equal(rec(94), 'i');
  assert.equal(f.recovered.get(94).how, 'name');
});

test('without a dotless glyph in the font a plain stem + dot is still i', () => {
  const f = font(); f.toUni.delete(4); f.fromUni.delete('ı');
  assert.equal(makeRecoverer(f, src)(90), 'i');
});

// real-world check on the hospital signboard (only when the fixture is present)
const SIGN = new URL('./fixtures/signboard.pdf', import.meta.url);
const SHEET = new URL('./fixtures/worksheet.pdf', import.meta.url);
async function texts(url) {
  const { loadPdfLib: loadPdf } = await import('../src/engines/pdf/pdfLoader.js');
  const { analyzePage } = await import('../src/engines/pdf/analyze.js');
  const { FontCache } = await import('../src/engines/pdf/fonts.js');
  const { doc } = await loadPdf(new Uint8Array(fs.readFileSync(url)));
  const fc = new FontCache(doc.context);
  const out = [];
  for (let i = 0; i < doc.getPageCount(); i++) out.push(...analyzePage(doc, i, fc).seg.textAtoms.map((l) => l.text));
  return out;
}
test('signboard: every U+0000 glyph is recovered as i', { skip: !fs.existsSync(SIGN) }, async () => {
  const t = await texts(SIGN);
  assert.equal(t.filter((s) => s.includes('\u0000')).length, 0);
  assert.ok(t.some((s) => s.includes('(District Health Director)')));
  assert.ok(t.some((s) => s.includes('Aile Hekimliği Polikliniği -1')));
  assert.ok(t.some((s) => s.includes('Arsin İlçe Devlet Hastanesi')));
});
test('worksheet: nothing to recover, text identical', { skip: !fs.existsSync(SHEET) }, async () => {
  const t = await texts(SHEET);
  assert.ok(t.length > 150);
  assert.equal(t.filter((s) => /[\u0000\uFFFD\uE000-\uF8FF]/.test(s)).length, 0);
});

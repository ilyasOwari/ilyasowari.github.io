import test from 'node:test';
import assert from 'node:assert/strict';
import { reconstructLines, segmentOcrLines, rebaseBoldLines } from '../src/engines/ocr/pageDigitize.js';
import { cleanNoiseTokens } from '../src/engines/ocr/pageContextFix.js';

const W = (text, x0, y0, x1, y1, confidence = 95) => ({ text, confidence, bbox: { x0, y0, x1, y1 } });

test('short pure numbers survive from ~55 % confidence, a lone digit needs 65 %', () => {
  const out = cleanNoiseTokens([W('14', 0, 0, 10, 10, 58), W('85,5', 0, 0, 20, 10, 60), W('1', 0, 0, 4, 10, 58), W('7', 0, 0, 4, 10, 70), W('xq', 0, 0, 10, 10, 40)]).map((w) => w.text);
  assert.deepEqual(out, ['14', '85,5', '7']);
});

test('a column start shared by other rows splits a line on a moderate gap', () => {
  // three table rows: name cell at x 10, status cell at x 100 (gap ~ 2 x height, no ruling)
  const words = [];
  for (const [i, y] of [0, 30, 60].entries()) {
    words.push(W(['Ali', 'Zaim', 'Melek'][i], 10, y, 60, y + 14), W('Sayfa', 100, y, 140, y + 14));
  }
  const lines = reconstructLines(words, null, null, 1);
  assert.equal(lines.length, 6, lines.map((l) => l.text).join(' / '));
  // plain prose with normal word gaps stays one line per row
  const prose = reconstructLines([W('Bir', 10, 0, 30, 14), W('iki', 36, 0, 56, 14), W('üç', 62, 0, 80, 14)], null, null, 1);
  assert.equal(prose.length, 1);
});

test('table cells of different rows do not stack into one block across a row gap', () => {
  const mk = (text, x0, y0, x1, y1) => ({ text, bbox: { x0, y0, x1, y1 }, sz: { size: 14 }, look: { ink: [0, 0, 0], dominant: [255, 255, 255] } });
  const lines = [mk('Gülüzar', 10, 0, 60, 14), mk('Yalnızca', 100, 0, 150, 14), mk('Melek', 10, 34, 50, 48), mk('Yalnızca', 100, 34, 150, 48)];
  const blocks = segmentOcrLines(lines, null, 1);
  assert.equal(blocks.length, 4);
  // two lines of one cell (normal line spacing) still join
  const cell = segmentOcrLines([mk('Rüzgar', 10, 0, 60, 14), mk('Sayfa', 100, 0, 140, 14), mk('Tozoğlu', 10, 17, 60, 31)], null, 1);
  assert.equal(cell.length, 2);
});

test('page-relative bold: blurred regular body stays regular, heavier lines turn bold; guards keep the fixed rule', () => {
  const L = (text, strokeF, size, bold) => ({ text, sz: { size }, look: { strokeF, bold } });
  const body = Array.from({ length: 9 }, (_, i) => L('düz metin satırı numara ' + i, 6, 33, i < 5)); // blur: fixed rule half bold
  const head = L('Başlık', 9, 33, true);
  const r = rebaseBoldLines([...body, head], 3.2);
  assert.equal(r.applied, true);
  assert.equal(body.filter((l) => l.look.bold).length, 0);
  assert.equal(head.look.bold, true);
  // mostly bold by the fixed rule -> untouched
  const allB = Array.from({ length: 10 }, (_, i) => L('kalın tablo hücresi ' + i, 6, 33, true));
  assert.equal(rebaseBoldLines(allB, 3.2).applied, false);
  assert.ok(allB.every((l) => l.look.bold));
  // too little text -> untouched
  assert.equal(rebaseBoldLines([L('kısa', 6, 33, true)], 3.2).applied, false);
});

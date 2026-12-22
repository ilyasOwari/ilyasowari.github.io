import test from 'node:test';
import assert from 'node:assert/strict';
import { sauvola, voteWords, unreadInkBoxes } from '../src/engines/ocr/ocrPasses.js';
import { loadTrDict, suggestTurkishWord, isKnownTurkishWord } from '../src/engines/ocr/trDict.js';
import { isSuspectWord } from '../src/engines/ocr/pageDigitize.js';

const img = (W, H, paint) => {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  paint((x, y, v) => { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; });
  return { data, width: W, height: H };
};
const W = (text, confidence, x0, y0, x1, y1) => ({ text, confidence, bbox: { x0, y0, x1, y1 } });

test('Sauvola keeps a faint stroke on a grey background black', () => {
  const im = img(60, 40, (set) => { for (let y = 0; y < 40; y++) for (let x = 0; x < 60; x++) set(x, y, 200); for (let y = 10; y < 30; y++) set(30, y, 150); });
  const b = sauvola(im, { win: 15 });
  assert.equal(b.data[(20 * 60 + 30) * 4], 0);
  assert.equal(b.data[(20 * 60 + 10) * 4], 255);
});

test('voting keeps the more confident / known reading per place and rewards agreement', () => {
  const a = [W('Sayla', 70, 0, 0, 50, 12), W('Tam', 90, 60, 0, 90, 12)];
  const b = [W('Sayfa', 72, 1, 0, 51, 12), W('Tam', 88, 61, 0, 91, 12), W('14', 80, 120, 0, 135, 12)];
  const v = voteWords([a, b]);
  assert.deepEqual(v.map((w) => w.text).sort(), ['14', 'Sayfa', 'Tam']);
  assert.equal(v.find((w) => w.text === 'Tam').voted, 2);
});

test('ink no word covers is found for a re-read; read ink is not', () => {
  const im = img(200, 60, (set) => { for (const x0 of [20, 120]) for (let y = 20; y < 40; y++) for (let x = x0; x < x0 + 4; x++) set(x, y, 0); });
  const boxes = unreadInkBoxes(im, [W('1', 90, 18, 18, 26, 42)], 2);
  assert.equal(boxes.length, 1);
  assert.ok(boxes[0].x0 >= 118 && boxes[0].x0 <= 120);
});

test('frequency dictionary: known words, conservative one-edit rescue with page context', async () => {
  const d = await loadTrDict();
  assert.ok(d.size > 100000, 'big dictionary loaded');
  assert.equal(isKnownTurkishWord('Öğrencilerin', d), true);
  assert.equal(suggestTurkishWord('labloda', d), 'tabloda');
  assert.equal(suggestTurkishWord('tabloda', d), null, 'a known word is never changed');
  assert.equal(suggestTurkishWord('Sayla', d), null, 'ambiguous without context');
  assert.equal(suggestTurkishWord('Sayla', d, new Set(['sayfa'])), 'sayfa', 'the page has "Sayfa" read confidently');
  // a known word read at 70 % is no longer queued for checking; an unknown one is
  assert.equal(isSuspectWord({ text: 'tabloda', conf: 70 }, null, d), false);
  assert.equal(isSuspectWord({ text: 'gostenimigtir', conf: 70 }, null, d), true);
});

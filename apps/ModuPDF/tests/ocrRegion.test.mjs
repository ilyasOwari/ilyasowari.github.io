// Metin tara: background decision, cleaned patch, ink colour, word runs
import test from 'node:test';
import assert from 'node:assert/strict';
import { runs, sizeFor, lineLook, toHex, mergeWords, groupWords, groupLines, sampleBg, filterIsolatedIconNoise } from '../src/engines/ocr/ocrRegion.js';

function image(W, H, bg) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = bg(x, y), i = (y * W + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; }
  return { data, width: W, height: H };
}
// "letters": vertical bars of ink inside the box
function ink(img, box, c, bar = 6) {
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) if (((x - box.x0) % (bar * 3)) < bar) { const i = (y * img.width + x) * 4; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; }
}
const box = { x0: 60, y0: 50, x1: 340, y1: 100 };

test('flat colour: cleaned without a box, patch equals the background', () => {
  const img = image(400, 160, () => [20, 52, 120]);
  ink(img, box, [255, 255, 255]);
  const L = lineLook(img, box, 60);
  assert.equal(L.flat, true);
  assert.deepEqual(L.ink, [255, 255, 255]);
  const p = L.patch, mid = ((p.h >> 1) * p.w + (p.w >> 1)) * 4;
  assert.deepEqual([...p.data.slice(mid, mid + 3)], [20, 52, 120]);
});

test('smooth gradient: still cleaned, the patch follows the gradient', () => {
  const g = (y) => [255, Math.round(214 - y * 0.45), Math.round(102 - y * 0.25)];
  const img = image(400, 160, (x, y) => g(y));
  ink(img, box, [120, 30, 20]);
  const L = lineLook(img, box, 60);
  assert.equal(L.flat, true);
  for (const yy of [0, L.patch.h - 1]) {
    const i = (yy * L.patch.w + 4) * 4, want = g(L.patch.y + yy);
    assert.ok(Math.abs(L.patch.data[i + 1] - want[1]) <= 2, `row ${yy}`);
  }
  assert.equal(toHex(L.ink), '#781e14');
});

test('busy (photo-like) background: soft-feathered blurred patch covers ink without solid edges', () => {
  let s = 7; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const img = image(400, 160, (x, y) => (((x >> 3) + (y >> 3)) % 2 ? [40 + rnd() * 160, 120 + rnd() * 80, 60 + rnd() * 90] : [60, 140, 70]));
  ink(img, box, [255, 255, 255]);
  const L = lineLook(img, box, 60);
  assert.equal(L.flat, false);
  assert.deepEqual(L.dominant, [60, 140, 70]);
  const p = L.patch;
  assert.ok(p, 'busy text is covered too');
  assert.ok(p.x < box.x0 && p.y < box.y0 && p.x + p.w > box.x1 && p.y + p.h > box.y1, 'cover = original box + margin');
  // border / corner pixels fade out smoothly
  assert.ok(p.data[3] < 255, 'top-left corner should be feathered');
  // interior pixels are opaque and free of white letter ink
  const midIdx = ((p.h >> 1) * p.w + (p.w >> 1)) * 4;
  assert.equal(p.data[midIdx + 3], 255);
  let whiteInk = 0;
  for (let i = 0; i < p.w * p.h; i++) {
    if (p.data[i * 4] > 235 && p.data[i * 4 + 1] > 235 && p.data[i * 4 + 2] > 235) whiteInk++;
  }
  assert.equal(whiteInk, 0);
});

test('low-confidence words are dropped and split the run', () => {
  const W = (text, conf, x) => ({ text, confidence: conf, bbox: { x0: x, y0: 0, x1: x + 30, y1: 20 } });
  const r = runs([W('Pazar', 95, 0), W('s@bahı', 20, 40), W('saat', 90, 80), W('9', 96, 120), W('—', 90, 150)]);
  assert.deepEqual(r.map((q) => q.text), ['Pazar', 'saat 9']);
  assert.deepEqual(r[1].bbox, { x0: 80, y0: 0, x1: 150, y1: 20 });
});

test('font size from ink height and letter shapes', () => {
  assert.ok(Math.abs(sizeFor('YAZ', 72).size - 100) < 1);         // capitals: 0.72 em
  assert.ok(Math.abs(sizeFor('gün', 70).size - 100) < 1);         // x-height + descender
});

test('two passes merged: one copy per word, fragments inside a whole word dropped', () => {
  const B = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
  const m = mergeWords([[{ text: 'Ready', confidence: 90, bbox: B(0, 0, 100, 30) }, { text: 'Revision', confidence: 91, bbox: B(300, 40, 380, 55) }],
    [{ text: 'eady', confidence: 95, bbox: B(20, 0, 100, 30) }, { text: 'Revision', confidence: 92, bbox: B(301, 40, 380, 55) }, { text: '©', confidence: 96, bbox: B(150, 0, 170, 20) }]]);
  assert.equal(m.filter((w) => /eady/.test(w.text)).length, 1);
  assert.equal(m.filter((w) => w.text === 'Revision').length, 1);
  assert.ok(!m.some((w) => w.text === '©'));
});

test('words in different places become separate items, one baseline stays together', () => {
  const W = (text, x0, y0, x1, y1) => ({ text, bbox: { x0, y0, x1, y1 } });
  const g = groupWords([W('Ready', 0, 0, 100, 30), W('to', 120, 5, 150, 35), W('Revise', 158, 5, 260, 35), W('Revision', 400, 50, 480, 62)],
    (w) => (w.bbox.x0 < 110 ? [20, 60, 160] : w.bbox.x0 < 300 ? [230, 40, 60] : [20, 60, 160]));
  assert.deepEqual(g.map((q) => q.text), ['Ready', 'to Revise', 'Revision']);
});

test('groupWords splits words with >1.28x height difference or >=35 background difference', () => {
  const W = (text, x0, y0, x1, y1) => ({ text, bbox: { x0, y0, x1, y1 } });
  // Height difference: 20px vs 28px (1.4x > 1.28x) -> separated
  const byH = groupWords([W('Big', 0, 0, 40, 28), W('small', 48, 4, 90, 24)], () => [255, 255, 255]);
  assert.deepEqual(byH.map((q) => q.text), ['Big', 'small']);
  // Background difference: [255,255,255] vs [215,255,255] (diff 40 >= 35) -> separated
  const byBg = groupWords([W('Left', 0, 0, 40, 20), W('Right', 46, 0, 90, 20)], (w) => (w.bbox.x0 < 42 ? [255, 255, 255] : [215, 255, 255]));
  assert.deepEqual(byBg.map((q) => q.text), ['Left', 'Right']);
});

test('bordered pill: sampleBg ignores border and innerFlat stays flat without painting over border', () => {
  // White pill interior [20..380, 30..130] with thick black border on [20..380, 26..30] & [130..134], outside gray [210,210,210]
  const img = image(400, 160, (x, y) => {
    if (x < 20 || x >= 380 || y < 26 || y >= 134) return [210, 210, 210];
    if (y < 30 || y >= 130) return [0, 0, 0];
    return [0, 80, 220];
  });
  const pillTextBox = { x0: 50, y0: 45, x1: 350, y1: 128 };
  ink(img, pillTextBox, [255, 255, 255]);
  const bg = sampleBg(img, pillTextBox);
  assert.ok(bg[2] > 180 && bg[0] < 30, `expected blue pill bg, got ${JSON.stringify(bg)}`);

  const L = lineLook(img, pillTextBox, 75);
  assert.equal(L.flat, true, 'solid pill next to border should remain flat');
  // Top row of patch reaches into the black border above pillTextBox; pixels outside inner ink must stay transparent (alpha=0)
  const borderY = 131 - L.patch.y;
  if (borderY >= 0 && borderY < L.patch.h) {
    const idxBorder = (borderY * L.patch.w + Math.floor(L.patch.w / 2)) * 4;
    assert.equal(L.patch.data[idxBorder + 3], 0, 'border pixel outside ink box must stay transparent');
  }
});

test('busy background: core ink+pad area is 100% opaque while outer skirt feathers cleanly', () => {
  let s = 11; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const img = image(400, 160, (x, y) => (((x >> 3) + (y >> 3)) % 2 ? [50 + rnd() * 140, 110 + rnd() * 70, 50 + rnd() * 80] : [70, 130, 80]));
  ink(img, box, [255, 255, 255]);
  const L = lineLook(img, box, 60);
  assert.equal(L.flat, false);
  const p = L.patch;
  // Pixel just outside box.x0 (by 2px, inside pad) must still be 100% opaque (no bleed-through!)
  const padPx = Math.floor(box.x0) - 2 - p.x;
  const padPy = Math.floor(box.y0) - 2 - p.y;
  assert.ok(padPx > 0 && padPy > 0, 'patch includes extra feather skirt outside pad');
  assert.equal(p.data[(padPy * p.w + padPx) * 4 + 3], 255);
  assert.ok(p.data[3] < 255, 'outer feather corner must fade');
});

test('groupLines merges same-bg same-size consecutive lines, splits on different bg, size, or border rule', () => {
  const mkItem = (text, x0, y0, x1, y1, em, bg, inkC = [20, 20, 20], bold = false) => ({
    text,
    bbox: { x0, y0, x1, y1 },
    sz: { size: em, baselineFromBottom: 0, top: 0.72 },
    look: { dominant: bg, ink: inkC, bold, flat: true, patch: { x: x0, y: y0, w: x1 - x0, h: y1 - y0, data: new Uint8ClampedArray(4) } },
  });
  // 1) Same bg + same size -> merged into 1 multi-line block
  const same = groupLines([
    mkItem('Which school club do', 50, 20, 220, 34, 14, [255, 255, 255]),
    mkItem('you join in the morning?', 50, 38, 240, 52, 14, [255, 255, 255]),
  ]);
  assert.equal(same.length, 1);
  assert.deepEqual(same[0].lines.map((l) => l.text), ['Which school club do', 'you join in the morning?']);

  // 2) Different bg or different height -> kept separate
  const diff = groupLines([
    mkItem('Başlık Satırı', 50, 20, 200, 44, 24, [0, 80, 200], [255, 255, 255], true),
    mkItem('Alt satır küçük', 50, 48, 200, 60, 12, [0, 80, 200], [255, 255, 255], true),
    mkItem('Farklı arka plan', 50, 64, 200, 76, 12, [255, 200, 0], [20, 20, 20], false),
  ]);
  assert.equal(diff.length, 3);

  // 3) Same bg + size but horizontal border line between them -> kept separate
  const imgWithRule = image(300, 100, (x, y) => (y === 40 && x >= 40 && x <= 250 ? [10, 10, 10] : [255, 255, 255]));
  const ruled = groupLines([
    mkItem('Satır 1', 50, 20, 200, 34, 14, [255, 255, 255]),
    mkItem('Satır 2', 50, 46, 200, 60, 14, [255, 255, 255]),
  ], imgWithRule);
  assert.equal(ruled.length, 2);
});

test('filterIsolatedIconNoise: drops isolated single-blob icon letters but keeps digits and word neighbors', () => {
  const W = (text, x0, y0, x1, y1, singleBlob) => ({ text, bbox: { x0, y0, x1, y1 }, singleBlob });
  const cleaned = filterIsolatedIconNoise([
    W('Q', 100, 10, 120, 30, true),
    W('1', 140, 10, 152, 30, true),
    W('a', 10, 50, 22, 68, true),
    W('book', 32, 48, 80, 68, false),
  ]);
  assert.deepEqual(cleaned.map((w) => w.text), ['1', 'a', 'book']);
});

test('groupWords: readingSort keeps same-baseline shorter words before taller right-side words', () => {
  const W = (text, x0, y0, x1, y1) => ({ text, bbox: { x0, y0, x1, y1 } });
  const items = groupWords([
    W('Revise', 215, 50, 295, 72),
    W('Ready', 16, 49, 86, 72),
    W('to', 112, 55, 140, 72),
  ], (w) => (w.bbox.x0 < 100 ? [15, 50, 150] : w.bbox.x0 < 180 ? [220, 40, 60] : [180, 40, 60]));
  assert.deepEqual(items.map((it) => it.text), ['Ready', 'to', 'Revise']);
});

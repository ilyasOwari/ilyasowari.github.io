// fix29: Kaliteli vote, signature / stamp filter, justified lines, "Bir alanı
// eski hâline döndür", photocopy background cleanup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fuseWords, foldTr } from '../src/engines/ocr/ocrFusion.js';
import { colorInkShare, inMarkUnsure } from '../src/engines/ocr/pageStructure.js';
import { reconstructLines, lineXHeight } from '../src/engines/ocr/pageDigitize.js';
import { cleanScanImage } from '../src/engines/ocr/bgClean.js';
import { restoreOriginalArea } from '../src/model/areaOps.js';

const W = (text, confidence, x0, y0, x1, y1) => ({ text, confidence, bbox: { x0, y0, x1, y1 } });
function img(w, h, bg = [255, 255, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = bg[0]; data[i * 4 + 1] = bg[1]; data[i * 4 + 2] = bg[2]; data[i * 4 + 3] = 255; }
  const rect = (x0, y0, rw, rh, c) => { for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) { const i = (y * w + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; } };
  return { width: w, height: h, data, rect };
}
const px = (im, x, y) => { const i = (y * im.width + x) * 4; return [im.data[i], im.data[i + 1], im.data[i + 2]]; };

test('fuseWords: agreement, Paddle fixes a misread letter, junk and lone weak Paddle words dropped', () => {
  const dict = new Set(['sosyal', 'hizmet', 'öğrenci']);
  const tess = [W('Sosyal', 80, 10, 10, 60, 24), W('Hizrnet', 70, 66, 10, 120, 24), W('lI', 30, 200, 10, 215, 24)];
  const padd = [W('Sosyal', 97, 11, 10, 61, 24), W('Hizmet', 96, 66, 11, 121, 24), W('xq', 60, 300, 10, 320, 24)];
  const out = fuseWords(tess, padd, dict);
  assert.deepEqual(out.map((w) => w.text).sort(), ['Hizmet', 'Sosyal']);
  const s = out.find((w) => w.text === 'Sosyal');
  assert.ok(s.agree && s.src === 'tp' && s.confidence >= 90);
  const h = out.find((w) => w.text === 'Hizmet');
  assert.equal(h.src, 'p'); assert.equal(h.bbox.x0, 66); // Tesseract's box, Paddle's text
  assert.equal(foldTr('Öğrenci'), 'ogrenci');
});

test('inMarkUnsure: coloured ink (signature / stamp) needs both engines; numbers in logo zones kept', () => {
  const im = img(200, 60);
  im.rect(10, 10, 40, 12, [30, 60, 200]); // blue pen word
  im.rect(100, 10, 30, 12, [20, 20, 20]); // black word
  assert.ok(colorInkShare(im, { x0: 10, y0: 10, x1: 50, y1: 22 }) > 0.9);
  assert.ok(colorInkShare(im, { x0: 100, y0: 10, x1: 130, y1: 22 }) < 0.1);
  const known = () => true;
  const blue = { ...W('Salı', 85, 10, 10, 50, 22) };
  assert.equal(inMarkUnsure(blue, im, { logoZones: [], banners: [] }, { fused: true, known }), true);
  assert.equal(inMarkUnsure({ ...blue, agree: true }, im, { logoZones: [], banners: [] }, { fused: true, known }), false);
  const black = W('Ünvan', 70, 100, 10, 130, 22);
  assert.equal(inMarkUnsure(black, im, { logoZones: [], banners: [] }, { fused: true, known }), false);
  const zone = { logoZones: [{ x0: 90, y0: 0, x1: 140, y1: 40 }], banners: [] };
  assert.equal(inMarkUnsure(black, im, zone, { fused: true, known }), true);
  assert.equal(inMarkUnsure(W('141', 60, 100, 10, 130, 22), im, zone, { fused: true, known }), false);
});

test('justified line stays one line; a gutter that lines up over several rows splits', () => {
  const just = [];
  let x = 20;
  for (const t of ['bir', 'bakış', 'açısıyla', 'incelenmesi', 've', 'değerlendirilmesi']) { just.push(W(t, 95, x, 40, x + t.length * 7, 54)); x += t.length * 7 + 18; }
  const one = reconstructLines(just, null, null, 1);
  assert.equal(one.length, 1);
  assert.equal(one[0].text, 'bir bakış açısıyla incelenmesi ve değerlendirilmesi');
  const cols = [];
  for (let r = 0; r < 4; r++) { const y = 80 + r * 20; cols.push(W('Adı', 95, 20, y, 45, y + 14), W('Soyadı', 95, 50, y, 95, y + 14), W('Değer', 95, 300, y, 340, y + 14), W('Kod', 95, 346, y, 370, y + 14)); }
  const ls = reconstructLines(cols, null, null, 1);
  assert.equal(ls.length, 8);
});

test('lineXHeight measures the densest ink band', () => {
  const im = img(100, 40);
  im.rect(10, 15, 60, 10, [0, 0, 0]); // x-height band
  im.rect(10, 8, 4, 7, [0, 0, 0]); // an ascender
  const xh = lineXHeight(im, { x0: 5, y0: 5, x1: 80, y1: 30 });
  assert.ok(xh >= 9 && xh <= 12, String(xh));
});

test('cleanScanImage: uneven grey paper flattened, text and i-dots kept, specks removed, photo untouched', () => {
  const w = 240, h = 160, im = img(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = 200 + Math.round(30 * x / w); const i = (y * w + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; }
  im.rect(20, 30, 60, 3, [40, 40, 40]); // text stroke
  im.rect(30, 22, 3, 3, [40, 40, 40]); // i-dot near the stroke
  im.rect(150, 20, 1, 1, [90, 90, 90]); // lone speck
  for (let y = 90; y < 150; y++) for (let x = 150; x < 230; x++) { const i = (y * w + x) * 4; const v = 90 + ((x * 7 + y * 13) % 80); im.data[i] = v; im.data[i + 1] = v - 20; im.data[i + 2] = v + 10; } // photo
  const before = px(im, 190, 120);
  const out = cleanScanImage(im, 1);
  const o = { width: out.width, height: out.height, data: out.data };
  assert.ok(Math.abs(px(o, 5, 5)[0] - px(o, 120, 5)[0]) <= 6, 'paper flattened');
  assert.ok(px(o, 120, 70)[0] >= 238, 'paper light');
  assert.ok(px(o, 40, 31)[0] <= 60, 'text kept dark');
  assert.ok(px(o, 31, 23)[0] <= 90, 'i-dot kept');
  assert.ok(px(o, 150, 20)[0] >= 230, 'speck removed');
  assert.deepEqual(px(o, 190, 120), before, 'photo untouched');
});

test('restoreOriginalArea removes the OCR blocks and their patches in the area and remembers it', () => {
  const page = {
    w: 600, h: 800, erase: [{ x: 10, y: 10, w: 50, h: 12, ocrId: 'o1' }, { x: 300, y: 300, w: 40, h: 12, ocrId: 'o2' }, { x: 0, y: 0, w: 600, h: 800, cleanBgId: 'c' }],
    deleted: [{ x: 10, y: 10, w: 50, h: 12, ocrId: 'o1' }],
    blocks: [
      { id: 'o1', kind: 'inserted', _ocrBlock: true, x: 10, y: 10, s: 1, bw: 50, bh: 12, parts: [] },
      { id: 'o2', kind: 'inserted', _ocrBlock: true, x: 300, y: 300, s: 1, bw: 40, bh: 12, parts: [] },
      { id: 'c', kind: 'inserted', _cleanBg: true, x: 0, y: 0, s: 1, bw: 600, bh: 800, parts: [] },
    ],
  };
  restoreOriginalArea(page, { x: 0, y: 0, w: 100, h: 40 });
  assert.deepEqual(page.blocks.map((b) => b.id), ['o2', 'c']);
  assert.equal(page.erase.length, 2);
  assert.equal(page.deleted.length, 0);
  assert.deepEqual(page.keepOriginal, [{ x: 0, y: 0, w: 100, h: 40 }]);
});

test('harmonizeLabelLines: a wrapped label takes one size', async () => {
  const { harmonizeLabelLines } = await import('../src/engines/ocr/pageDigitize.js');
  const mk = (text, x0, y0, y1, size, bold) => ({ text, bbox: { x0, y0, x1: x0 + text.length * 8, y1 }, sz: { size, baselineFromBottom: 2 }, look: { bold } });
  const a = mk('Birim Yetkilisi (Adı', 50, 100, 116, 12, true), b = mk('Soyadı)', 51, 120, 138, 16, false);
  const far = mk('Onay Tarihi', 50, 200, 216, 14, true);
  assert.equal(harmonizeLabelLines([a, b, far]), 1);
  assert.equal(b.sz.size, 12); assert.equal(b.look.bold, true); assert.equal(far.sz.size, 14);
});

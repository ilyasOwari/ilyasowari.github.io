// fix28: Turkish letter restoration for PaddleOCR's latin model output, the
// launch.mjs file serving rules the engine relies on, and the engine switch
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTrDict, restoreTurkishLetters } from '../src/engines/ocr/trDict.js';

const dict = await loadTrDict();
const R = (s) => restoreTurkishLetters(s, dict);

test('dotless / dotted i comes back from the dictionary', () => {
  assert.equal(R('Sinif'), 'Sınıf');
  assert.equal(R('ÜNIVERSITESI'), 'ÜNİVERSİTESİ');
  assert.equal(R('katildiginiz'), 'katıldığınız');
  assert.equal(R('puanlanmiştir'), 'puanlanmıştır');
});

test('other mark pairs when the i/ı forms alone are not a word', () => {
  assert.equal(R('ÖGRETIM'), 'ÖĞRETİM');
  assert.equal(R('çalısmalar'), 'çalışmalar');
  assert.equal(R('cocuk'), 'çocuk');
});

test('foreign accents the latin model emits are mapped to Turkish letters', () => {
  assert.equal(R('HÍZMET'), 'HİZMET');
  assert.equal(R('LÍSANS'), 'LİSANS');
  assert.equal(R('Dōnemi'), 'Dönemi');
});

test('a dropped ş (and ış / iş) is put back for common words', () => {
  assert.equal(R('gösterilmitir'), 'gösterilmiştir');
  assert.equal(R('ilemler'), 'işlemler');
  assert.equal(R('İLEMLER'), 'İŞLEMLER');
  assert.equal(R('çalmalar'), 'çalışmalar');
  assert.equal(R('görümeler'), 'görüşmeler');
});

test('correct words, names, numbers and punctuation stay as read', () => {
  for (const w of ['Ali', 'Onur', 'kasa', 'masa', 'sayfa', 'devam', 'okula', 'Sosyal', 'T.C.', '46015126960', 'EK: 6']) assert.equal(R(w), w);
  assert.equal(R('Ders Dönemi, 2. Faaliyet'), 'Ders Dönemi, 2. Faaliyet');
});

test('no dictionary: text is returned unchanged', () => {
  assert.equal(restoreTurkishLetters('Sinif', null), 'Sinif');
  assert.equal(restoreTurkishLetters('Sinif', new Map()), 'Sinif');
});

test('launch.mjs serves models with a MIME type, ETag caching and cross-origin isolation', () => {
  const src = fs.readFileSync(new URL('../launch.mjs', import.meta.url), 'utf8');
  assert.match(src, /'\.onnx': 'application\/octet-stream'/);
  assert.match(src, /Cross-Origin-Opener-Policy': 'same-origin'/);
  assert.match(src, /Cross-Origin-Embedder-Policy': 'require-corp'/);
  assert.match(src, /if-none-match/);
});

test('shipped PaddleOCR files exist where the worker looks for them', () => {
  for (const f of ['vendor/ort/ort.wasm.min.mjs', 'vendor/ort/ort-wasm-simd-threaded.mjs', 'vendor/ort/ort-wasm-simd-threaded.wasm',
    'assets/models/paddle/det_v5_mobile.onnx', 'assets/models/paddle/rec_latin_v5.onnx', 'assets/models/paddle/latin_dict.txt']) {
    assert.ok(fs.existsSync(new URL('../' + f, import.meta.url)), f);
  }
  const keys = fs.readFileSync(new URL('../assets/models/paddle/latin_dict.txt', import.meta.url), 'utf8');
  for (const c of 'çğıİöşü') assert.ok(keys.includes(c), c);
});

test('scan dialog prefs: Kaliteli by default, remembered', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const { getScanPrefs, setScanPrefs } = await import('../src/engines/ocr/paddle.js');
  assert.deepEqual(getScanPrefs(), { mode: 'quality', cleanBg: false });
  setScanPrefs({ mode: 'fast', cleanBg: true }); assert.deepEqual(getScanPrefs(), { mode: 'fast', cleanBg: true });
  setScanPrefs({ mode: 'junk' }); assert.deepEqual(getScanPrefs(), { mode: 'quality', cleanBg: false });
  delete globalThis.localStorage;
});

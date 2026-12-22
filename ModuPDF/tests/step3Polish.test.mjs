import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { groupWords } from '../src/engines/ocr/ocrRegion.js';
import { applyRetouchPixels, isRetouchIdentity, normalizeRetouch } from '../src/ui/modals/ae/aeRetouch.js';
import { applySectionBoxStyle } from '../src/ui/modals/ae/aeOcr.js';

function fakeSection({ x, y, w, h, rgb, text = 'Merhaba', lines = null }) {
  const mkCls = () => {
    const set = new Set();
    return {
      add: (...c) => c.forEach((x0) => set.add(x0)),
      remove: (...c) => c.forEach((x0) => set.delete(x0)),
      contains: (c) => set.has(c),
    };
  };
  const paper = { style: {}, classList: mkCls() };
  const el = { style: {}, classList: mkCls(), querySelectorAll: () => [] };
  const o = { id: 't1', type: 'text', x, y, w, h, dw: w, dh: h, src: { x, y, w, h }, keep: [] };
  const model = {
    paras: [{ text, runs: [{ c: '#0f172a' }] }],
    area: { left: x, top: y, right: x + w, bottom: y + h },
    lines: lines || [{ b: { x0: x + 2, y0: y + 2, x1: x + w - 2, y1: y + h - 2 } }],
  };
  const bgObj = { id: 'b1', type: 'bg', x: x - 4, y: y - 4, w: w + 8, h: h + 8, src: { x: x - 4, y: y - 4, w: w + 8, h: h + 8 }, keep: [0] };
  const an = {
    page: { w: 595, h: 842 },
    atoms: {
      gfx: [{ kind: 'path', fill: true, rgb, b: { x0: x - 4, y0: y - 4, x1: x + w + 4, y1: y + h + 4 } }],
    },
  };
  const sec = { o, ed: { el, paper }, model, rowEl: null, badge: false };
  return { sec, an, objs: [bgObj, o], paper, el };
}

test('Step 3 OCR: merges baseline-aligned short lowercase "to" with "Revise" on same colored box while separating "Ready"', () => {
  const blue = [12, 68, 168];
  const red = [239, 45, 59];
  const words = [
    { text: 'Ready', bbox: { x0: 20, y0: 28, x1: 120, y1: 65 }, bg: blue },
    { text: 'to', bbox: { x0: 148, y0: 43, x1: 182, y1: 68 }, bg: red },
    { text: 'Revise', bbox: { x0: 192, y0: 31, x1: 310, y1: 68 }, bg: red },
  ];
  const groups = groupWords(words, (w) => w.bg);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].text, 'Ready');
  assert.equal(groups[1].text, 'to Revise');
});

test('Step 3 Retouch: identity config leaves pixel buffer byte-identical and filters adjust channels accurately', () => {
  assert.equal(isRetouchIdentity(null), true);
  assert.equal(isRetouchIdentity({ brightness: 0, contrast: 0, saturation: 0, vignette: 0 }), true);
  assert.equal(normalizeRetouch({ brightness: 0, contrast: 0, saturation: 0, vignette: 0 }), null);

  const src = new Uint8ClampedArray([
    100, 150, 200, 255, 80, 120, 160, 255,
    120, 90, 60, 255, 100, 100, 100, 255,
  ]);
  const copyId = new Uint8ClampedArray(src);
  applyRetouchPixels(copyId, 2, 2, { brightness: 0, contrast: 0, saturation: 0, vignette: 0 });
  assert.deepEqual([...copyId], [...src]);

  // Brightness +40 lightens pixels
  const copyBright = new Uint8ClampedArray(src);
  applyRetouchPixels(copyBright, 2, 2, { brightness: 40, contrast: 0, saturation: 0, vignette: 0 });
  assert.ok(copyBright[0] > src[0] && copyBright[1] > src[1]);

  // Contrast +35 pushes dark darker & light lighter around 128
  const copyContrast = new Uint8ClampedArray(src);
  applyRetouchPixels(copyContrast, 2, 2, { brightness: 0, contrast: 35, saturation: 0, vignette: 0 });
  assert.ok(copyContrast[2] > src[2]); // 200 -> brighter
  assert.ok(copyContrast[4] < src[4]); // 80 -> darker

  // Saturation -100 yields exact monochrome gray (R === G === B)
  const copyMono = new Uint8ClampedArray(src);
  applyRetouchPixels(copyMono, 2, 2, { brightness: 0, contrast: 0, saturation: -100, vignette: 0 });
  assert.equal(copyMono[0], copyMono[1]);
  assert.equal(copyMono[1], copyMono[2]);

  // Vignette darkens corners more than center
  const w = 9, h = 9;
  const vigBuf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < vigBuf.length; i += 4) {
    vigBuf[i] = 200; vigBuf[i + 1] = 200; vigBuf[i + 2] = 200; vigBuf[i + 3] = 255;
  }
  applyRetouchPixels(vigBuf, w, h, { brightness: 0, contrast: 0, saturation: 0, vignette: 85 });
  const cornerIdx = 0;
  const centerIdx = (4 * w + 4) * 4;
  assert.ok(vigBuf[cornerIdx] < vigBuf[centerIdx]);
});

test('Step 3 Item 17: applySectionBoxStyle matches pastel speech bubble & dark box fills, skips white paper', () => {
  const yellow = fakeSection({ x: 80, y: 120, w: 140, h: 40, rgb: [255, 246, 205] });
  applySectionBoxStyle(yellow.sec, yellow.an, () => 1, null, yellow.objs);
  assert.equal(yellow.paper.style.backgroundColor, '#fff6cd');
  assert.equal(yellow.el.classList.contains('te-bg-dark'), false);

  const dark = fakeSection({ x: 80, y: 200, w: 140, h: 40, rgb: [30, 41, 59] });
  applySectionBoxStyle(dark.sec, dark.an, () => 1, '#ffffff', dark.objs);
  assert.equal(dark.paper.style.backgroundColor, '#1e293b');
  assert.equal(dark.el.classList.contains('te-bg-dark'), true);

  const white = fakeSection({ x: 80, y: 280, w: 140, h: 40, rgb: [255, 255, 255] });
  applySectionBoxStyle(white.sec, white.an, () => 1, null, white.objs);
  assert.equal(white.paper.style.backgroundColor, undefined);
});

test('Step 3 Items 7 & 15: shrunk editor text font-size in CSS and removed bottom aeFitInfo text', () => {
  const css = fs.readFileSync(new URL('../src/styles/modals.css', import.meta.url), 'utf8');
  assert.match(css, /\.modal\.ae\s+\.te-paper\s*\{\s*font-size:\s*15px;/);
  assert.match(css, /\.te-badge\s*\{[^}]*font-size:\s*12px;/);
  const tb = fs.readFileSync(new URL('../src/ui/modals/ae/aeToolbar.js', import.meta.url), 'utf8');
  assert.equal(tb.includes("t('aeFitInfo')"), false);
});

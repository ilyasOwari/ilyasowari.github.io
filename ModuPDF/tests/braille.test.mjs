import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { looksLikeBrailleCell, detectBraille } from '../src/engines/pdf/glyphRecover.js';
import { isDecorativeFont } from '../src/engines/segmentation/atoms.js';

const dot = (cx, cy, r = 45) => Array.from({ length: 12 }, (_, i) => [cx + r * Math.cos(i * Math.PI / 6), cy + r * Math.sin(i * Math.PI / 6)]);
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

test('2x3 dot cells are Braille, letters are not', () => {
  assert.equal(looksLikeBrailleCell([dot(150, 600)], 1000), true);
  assert.equal(looksLikeBrailleCell([dot(150, 600), dot(150, 400), dot(350, 600), dot(350, 200)], 1000), true);
  assert.equal(looksLikeBrailleCell([rect(60, 0, 140, 700)], 1000), false, 'l');
  assert.equal(looksLikeBrailleCell([rect(60, 0, 200, 490), dot(130, 620, 70)], 1000), false, 'i (stem + dot)');
  assert.equal(looksLikeBrailleCell([dot(100, 600), dot(300, 600), dot(500, 600)], 1000), false, 'three columns');
});

test('font detection by shape (no name) and by name', () => {
  const out = { 1: [dot(150, 600)], 2: [dot(150, 600), dot(150, 400)], 3: [dot(150, 600), dot(350, 600)], 4: [dot(150, 600), dot(350, 600), dot(350, 400)], 5: [dot(150, 400), dot(350, 600)] };
  const info = { baseFont: 'ABCDEF+Something', toUni: new Map([[1, 'a'], [2, 'b'], [3, 'c'], [4, 'd'], [5, 'e']]) };
  assert.equal(detectBraille(info, { em: 1000, outline: (c) => out[c] }), true);
  const letters = { 1: [rect(0, 0, 500, 500)], 2: [rect(60, 0, 140, 700)], 3: [rect(0, 0, 500, 500)], 4: [rect(0, 0, 500, 700)], 5: [rect(0, 0, 400, 500)] };
  assert.equal(detectBraille(info, { em: 1000, outline: (c) => letters[c] }), false);
  assert.equal(detectBraille({ baseFont: 'QITXOZ+BrailleTeknikTürkçe', toUni: new Map() }, null), true);
});

test('Braille runs are decorative (pictures, not editable text)', () => {
  assert.equal(isDecorativeFont({ isBraille: () => true, style: { clean: 'X', italic: false } }, 10), true);
  assert.equal(isDecorativeFont({ isBraille: () => false, style: { clean: 'Calibri', italic: false } }, 10), false);
});

const SIGN = new URL('./fixtures/signboard.pdf', import.meta.url);
test('signboard: the 65 Braille lines are decorative, nothing else', { skip: !fs.existsSync(SIGN) }, async () => {
  const { loadPdfLib } = await import('../src/engines/pdf/pdfLoader.js');
  const { analyzePage } = await import('../src/engines/pdf/analyze.js');
  const { FontCache } = await import('../src/engines/pdf/fonts.js');
  const { doc } = await loadPdfLib(new Uint8Array(fs.readFileSync(SIGN)));
  const lines = analyzePage(doc, 0, new FontCache(doc.context)).seg.textAtoms;
  const br = (l) => /Braille/.test(l.glyphs.find((x) => !x.space).g.font.baseFont);
  assert.equal(lines.filter(br).length, 65);
  assert.ok(lines.filter(br).every((l) => l.decor));
  assert.ok(lines.filter((l) => !br(l)).every((l) => !l.decor));
});

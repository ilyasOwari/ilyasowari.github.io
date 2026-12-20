// Font size in the block editor: an absolute size (pt) reaches every character
// exactly, whatever size its original glyph had.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { sizeFactor, styleSig } from '../src/engines/text/richStyle.js';
import { modelBaseSize } from '../src/engines/text/layout.js';

test('sizeFactor: z is absolute, k is relative', () => {
  assert.equal(sizeFactor({ z: 12 }, { size: 8 }), 1.5);
  assert.equal(sizeFactor({ z: 12 }, { size: 24 }), 0.5);
  assert.equal(sizeFactor({ k: 1.2 }, { size: 8 }), 1.2);
  assert.equal(sizeFactor(null, { size: 8 }), 1);
  assert.notEqual(styleSig({ z: 12 }), styleSig({ z: 14 }), 'size is part of the run signature');
});

test('two texts of different sizes set to one size come out the same size', async () => {
  const d = await PDFDocument.create();
  const page = d.addPage([400, 300]);
  const font = await d.embedFont(StandardFonts.Helvetica);
  page.drawText('Small text line', { x: 40, y: 250, size: 8, font, color: rgb(0, 0, 0) });
  page.drawText('Large text line', { x: 40, y: 150, size: 20, font, color: rgb(0, 0, 0) });
  const { doc } = await loadPdfLib(await d.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const avail = new FontAvailability(doc.context);
  const sizes = [];
  for (const [y0, y1] of [[30, 80], [110, 170]]) {
    const keepG = an.interp.glyphs.filter((g) => g.ub.y0 > y0 && g.ub.y1 < y1).map((g) => g.idx);
    const gs = keepG.map((i) => an.interp.glyphs[i].ub);
    const src = { x: 30, y: Math.min(...gs.map((b) => b.y0)) - 2, w: 300, h: 0 };
    src.h = Math.max(...gs.map((b) => b.y1)) + 2 - src.y;
    const part = { id: 'p' + y0, src, keepG, dw: src.w, dh: src.h };
    const [model] = openAllModels(an, part);
    assert.ok([8, 20].includes(Math.round(modelBaseSize(model))), 'base size read from the glyphs');
    const text = model.paras[0].text;
    const { edit } = await applyTextEdit({ an, part, model, paras: [{ text, marker: false, st: [{ a: 0, b: text.length, s: { z: 12 } }] }], avail, canGrow: () => true, canGrowX: () => true });
    for (const r of edit.runs) sizes.push(Math.abs(r.m[3]) || Math.hypot(r.m[0], r.m[1]));
  }
  assert.ok(sizes.length >= 2);
  for (const s of sizes) assert.ok(Math.abs(s - 12) < 0.05, `run size ${s} is 12 pt`);
});

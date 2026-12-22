// Word list numbers hidden outside a clipped text box: they still start the
// paragraphs, but they are not drawn, so they are not editable text (typing in
// such a paragraph must not bring the hidden "6." back as visible text).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { openAllModels } from '../src/engines/text/editSession.js';

async function listPdf(clipped) {
  const d = await PDFDocument.create();
  const page = d.addPage([400, 300]);
  const font = await d.embedFont(StandardFonts.TimesRoman);
  const items = ['First item text goes here.', 'Second item text goes here.', 'Third item text goes here.'];
  if (clipped) page.pushOperators(pushGraphicsState(), rectangle(52, 50, 300, 220), clip(), endPath());
  items.forEach((s, i) => {
    const y = 240 - i * 30;
    page.drawText(`${i + 1}.`, { x: 40, y, size: 11, font, color: rgb(0, 0, 0) });
    page.drawText(s, { x: 56, y, size: 11, font, color: rgb(0, 0, 0) });
  });
  if (clipped) page.pushOperators(popGraphicsState());
  const { doc } = await loadPdfLib(await d.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const keepG = an.interp.glyphs.map((g) => g.idx);
  const part = { id: 'p', src: { x: 30, y: 40, w: 340, h: 120 }, keepG, dw: 340, dh: 120 };
  return openAllModels(an, part);
}

test('numbers clipped away: paragraphs kept, numbers not in the text', async () => {
  const models = await listPdf(true);
  const paras = models.flatMap((m) => m.paras.map((p) => p.text));
  assert.equal(paras.length, 3, 'one paragraph per list item');
  for (const t of paras) assert.ok(!/^\d\./.test(t.trim()), `no hidden number in "${t}"`);
  const m = models.find((q) => q.lines && q.lines.length);
  assert.ok(Math.min(...m.lines.map((l) => l.left)) > 50, 'text left edge ignores the hidden numbers');
});

test('visible numbers stay real list text', async () => {
  const models = await listPdf(false);
  const text = models.map((m) => m.text).join('\n');
  for (const n of ['1.', '2.', '3.']) assert.ok(text.includes(n), `visible number ${n} kept`);
});

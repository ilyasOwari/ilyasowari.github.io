// Bold / italic in the block editor: what the editor shows is what gets drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb, setTextRenderingMode, TextRenderingMode } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { fontIsBold, glyphIsBold } from '../src/engines/text/richStyle.js';

async function fixture() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 200]);
  const reg = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const ink = rgb(0, 0, 0);
  // "Strong" in a real bold face, "Faux" with Word-style stroke bold, then plain text
  let x = 40;
  page.drawText('Strong ', { x, y: 150, size: 14, font: bold, color: ink }); x += bold.widthOfTextAtSize('Strong ', 14);
  page.pushOperators(setTextRenderingMode(TextRenderingMode.FillAndOutline));
  page.drawText('Faux', { x, y: 150, size: 14, font: reg, color: ink }); x += reg.widthOfTextAtSize('Faux', 14);
  page.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
  page.drawText(' plain words here', { x, y: 150, size: 14, font: reg, color: ink });
  return doc.save();
}

async function open() {
  const { doc } = await loadPdfLib(await fixture());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const glyphs = an.interp.glyphs;
  const xs = glyphs.map((g) => g.ub);
  const src = { x: Math.min(...xs.map((b) => b.x0)) - 1, y: Math.min(...xs.map((b) => b.y0)) - 1 };
  src.w = Math.max(...xs.map((b) => b.x1)) + 1 - src.x; src.h = Math.max(...xs.map((b) => b.y1)) + 1 - src.y;
  const part = { id: 'p', src, keepG: glyphs.map((g) => g.idx), dw: src.w, dh: src.h };
  const models = openAllModels(an, part);
  return { doc, an, part, models, avail: new FontAvailability(doc.context) };
}
const boldChars = (p) => { const on = new Array(Array.from(p.text).length).fill(0); for (const r of p.st || []) if (r.s.b) for (let i = r.a; i < r.b; i++) on[i] = 1; return Array.from(p.text).filter((c, i) => on[i]).join(''); };

test('original bold (font face and stroke bold) is written into the editor styles', async () => {
  const { an, models } = await open();
  assert.ok(an.interp.glyphs.some((g) => g.Tr === 2 && glyphIsBold(g)), 'stroke-bold glyph detected');
  assert.ok(fontIsBold({ baseFont: 'ABCDEF+TimesNewRomanPS-BoldMT' }), 'bold by name');
  assert.equal(models.map((m) => boldChars(m.paras[0])).join(''), 'StrongFaux');
});

test('turning bold off draws regular: no bold face, no stroke', async () => {
  const { an, part, models, avail } = await open();
  const runs = [];
  for (const model of models) {
    const p = { text: model.paras[0].text, marker: false }; // every style removed
    const { edit } = await applyTextEdit({ an, part, model, paras: [p], avail, canGrow: () => true, canGrowX: () => true });
    if (/Strong|Faux/.test(p.text)) assert.ok(edit.runs.length, `"${p.text}" was redrawn`);
    runs.push(...edit.runs);
  }
  for (const r of runs) {
    assert.ok(!r.synB, `run "${r.text}" has no synthetic bold`);
    if (r.font.startsWith('orig:')) {
      const info = an.interp.glyphs.find((g) => String(g.font.id) === r.font.slice(5)).font;
      assert.ok(!fontIsBold(info), `run "${r.text}" not in a bold face`);
    } else assert.ok(!/bold/i.test(r.font), `run "${r.text}" not in a bold library face (${r.font})`);
  }
});

test('stroke bold kept as bold; plain text can be made bold, the rest stays regular', async () => {
  const { an, part, models, avail } = await open();
  const isBoldRun = (r) => !!r.synB || /bold/i.test(r.font) || (r.font.startsWith('orig:') && fontIsBold(an.interp.glyphs.find((g) => 'orig:' + g.font.id === r.font)?.font));
  const out = {};
  for (const model of models) {
    const text = model.paras[0].text;
    const at = text.indexOf('plain');
    const st = (model.paras[0].st || []).concat(at >= 0 ? [{ a: at, b: at + 5, s: { b: 1 } }] : []);
    const { edit } = await applyTextEdit({ an, part, model, paras: [{ text, marker: false, st }], avail, canGrow: () => true, canGrowX: () => true });
    out[text] = edit;
  }
  const faux = out.Faux;
  const fauxKept = !faux.runs.length && an.interp.glyphs.filter((g) => g.Tr === 2).every((g) => !faux.removeGlyphs.includes(g.idx));
  assert.ok(fauxKept || faux.runs.every(isBoldRun), 'Faux stays bold (kept as drawn, or redrawn bold)');
  const pl = out['plain words here'].runs;
  assert.ok(pl.length, 'redrawn');
  // runs that belong to the word "plain" (one run, or one per letter)
  const plainRuns = pl.filter((r) => 'plain'.includes(r.text.trim()) && r.text.trim());
  assert.ok(plainRuns.length && plainRuns.every(isBoldRun), 'plain made bold');
  assert.ok(pl.filter((r) => !plainRuns.includes(r)).every((r) => !isBoldRun(r)), 'the rest stays regular');
});

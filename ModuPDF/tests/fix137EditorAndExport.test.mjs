// fix137: Tek hücre yap height, export size modal, line-less boxes are not tables,
// dot-bullet items stay separate, ordinal superscripts stay attached.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { findClusters } from '../src/engines/text/textModel.js';
import { snapMergeState, restoreMergeState } from '../src/ui/modals/ae/aeAdjacentMerge.js';
import { needsExportSizeChoice } from '../src/app/appActions.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const src = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

async function clustersOf(bytes, pi = 0) {
  await loadStd14();
  const { doc } = await loadPdfLib(bytes);
  const an = analyzePage(doc, pi, new FontCache(doc.context));
  const out = [];
  for (const b of an.seg.blocks) {
    if (b.kind === 'graphic') continue;
    for (const p of b.parts || []) {
      if (!p.src) continue;
      for (const c of findClusters(an, p)) out.push({ cell: !!c.cell, lines: (c.para?.lines || []).map((l) => l.text.trim()) });
    }
  }
  return out;
}

test('fix137.1: Tek hücre yap grows the merged area height and undo restores it', () => {
  const am = src('src/ui/modals/ae/aeAdjacentMerge.js');
  assert.match(am, /const unionBottom = a0\.top \+ plan\.bbox\.h \/ sc;/);
  assert.match(am, /bottom: unionBottom/);
  const s = { o: {}, model: { area: { left: 10, right: 80, top: 100, bottom: 112, lastBaseline: 110 } } };
  const before = snapMergeState(s);
  assert.equal(before.ab, 112);
  // simulate a stacked merge: width and height grow to the union box
  s.model.area = { ...s.model.area, right: 200, bottom: 160, lastBaseline: 158 };
  restoreMergeState(s, before);
  assert.equal(s.model.area.right, 80);
  assert.equal(s.model.area.bottom, 112);
  assert.equal(s.model.area.lastBaseline, 110);
});

test('fix137.2: export size modal only for pages larger than A3, choices Original / A3', () => {
  assert.equal(needsExportSizeChoice([{ w: 595, h: 842 }]), false); // A4
  assert.equal(needsExportSizeChoice([{ w: 612, h: 792 }]), false); // Letter
  assert.equal(needsExportSizeChoice([{ w: 612, h: 796.5 }]), false);
  assert.equal(needsExportSizeChoice([{ w: 842, h: 1191 }, { w: 1191, h: 842 }]), false); // A3 / A3 landscape
  assert.equal(needsExportSizeChoice([{ w: 595, h: 842 }, { w: 1684, h: 2384 }]), true); // oversized page
  assert.equal(needsExportSizeChoice([{ w: 595, h: 842 }], true), true); // lightweight A3 mode
  const aa = src('src/app/appActions.js');
  assert.match(aa, /needsExportSizeChoice\(s\.pages, !!s\.openedLightweightA3\)/);
  const modal = src('src/ui/modals/exportSizeModal.js');
  assert.doesNotMatch(modal, /export-size-a4/);
  assert.match(modal, /export-size-a3/);
  assert.match(modal, /export-size-original/);
});

async function twoColumnDoc() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawRectangle({ x: 80, y: 560, width: 220, height: 150, color: rgb(1, 0.8, 1), borderColor: rgb(0.8, 0.4, 0.8), borderWidth: 1 });
  ['alpha one', 'beta two', 'gamma three', 'delta four'].forEach((t, i) => page.drawText(t, { x: 100, y: 670 - i * 26, size: 13, font }));
  ['ten items', 'twenty items', 'thirty items', 'forty items'].forEach((t, i) => page.drawText(t, { x: 200, y: 670 - i * 26, size: 13, font }));
  return pdf.save();
}

test('fix137.3: side-by-side columns inside a box without interior lines are not table cells', async () => {
  const plain = await clustersOf(await twoColumnDoc());
  assert.ok(plain.length >= 2, 'columns found');
  assert.equal(plain.filter((c) => c.cell).length, 0, 'no table cells without interior lines: ' + JSON.stringify(plain));
  assert.match(src('src/engines/text/textModel.js'), /if \(!hasInteriorSeparators\(grp\)\) continue;/);
});

const REF_PDF = '/home/box/agent-data/agents/a0d7e82c-d1dd-465e-9798-64009b6eec12/attachments/3d3b8ba9a642f494ec1abebe77c715951bf824baaa217518f89bf638e196599c.pdf';
async function bulletAndOrdinalDoc() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const top = ['\u00b7 to recycle', '\u00b7 learning activities', '\u00b7 to brush', '\u00b7 to remember', '\u00b7 to mark'];
  const bot = ['\u00b7 to rest', '\u00b7 ordinal numbers', '\u00b7 a diary', '\u00b7 to count numbers', '\u00b7 to read silently'];
  const xs = [36, 128, 250, 326, 456];
  top.forEach((t, i) => page.drawText(t, { x: xs[i], y: 690, size: 12, font }));
  bot.forEach((t, i) => page.drawText(t, { x: xs[i], y: 674, size: 12, font }));
  page.drawRectangle({ x: 90, y: 520, width: 126, height: 113, color: rgb(1, 0.8, 1) });
  ['1', '2', '3', '4', '5'].forEach((n, i) => {
    const y = 600 - i * 20;
    page.drawText(n, { x: 118, y, size: 16, font });
    page.drawText(['st', 'nd', 'rd', 'th', 'th'][i], { x: 118 + font.widthOfTextAtSize(n, 16), y: y + 6, size: 9.5, font });
  });
  ['10', '20', '30', '40', '50'].forEach((n, i) => {
    const y = 600 - i * 20;
    page.drawText(n, { x: 163, y, size: 16, font });
    page.drawText('th', { x: 163 + font.widthOfTextAtSize(n, 16), y: y + 6, size: 9.5, font });
  });
  return pdf.save();
}

test('fix137.4: dot-bullet items stay separate cells; ordinal superscripts stay attached; line-less box is no table', async () => {
  const cs = await clustersOf(fs.existsSync(REF_PDF) ? new Uint8Array(fs.readFileSync(REF_PDF)) : await bulletAndOrdinalDoc());
  const bullets = cs.filter((c) => c.lines.some((l) => l.startsWith('\u00b7')));
  assert.equal(bullets.length, 10, 'bullet items split: ' + JSON.stringify(cs));
  for (const b of bullets) {
    assert.equal(b.lines.length, 1, 'no vertical bullet merge: ' + JSON.stringify(b));
    assert.equal((b.lines[0].match(/\u00b7/g) || []).length, 1, 'no horizontal bullet join: ' + JSON.stringify(b));
  }
  const flat = cs.flatMap((c) => c.lines);
  assert.ok(!flat.some((t) => /^(st|nd|rd|th)$/.test(t)), 'no detached superscripts: ' + JSON.stringify(flat));
  assert.ok(flat.some((t) => /^1st$/.test(t)) && flat.some((t) => /^10th$/.test(t)), JSON.stringify(flat));
  assert.equal(cs.filter((c) => c.cell).length, 0, 'line-less box is not a table');
});

test('fix137: tr/en key parity', () => {
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});

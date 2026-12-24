// A letter wholly outside its clip is invisible in the original: it is not an
// editable text line and the live glyph layer never draws it. Partly clipped
// letters and clipped text that shares an origin with visible text stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { dropClippedAway } from '../src/engines/render/glyphGeom.js';

async function analysed() {
  const d = await PDFDocument.create();
  const page = d.addPage([400, 300]);
  const font = await d.embedFont(StandardFonts.Helvetica);
  const draw = (t, x, y) => page.drawText(t, { x, y, size: 12, font, color: rgb(0, 0, 0) });
  page.pushOperators(pushGraphicsState(), rectangle(0, 250, 400, 40), clip(), endPath());
  draw('HEADER', 50, 265); // inside the band: visible
  draw('HIDDEN', 50, 150); // wholly outside the band: clipped away
  page.pushOperators(popGraphicsState());
  draw('BODY', 50, 100); // not clipped
  const { doc } = await loadPdfLib(await d.save());
  return analyzePage(doc, 0, new FontCache(doc.context));
}
const recsOf = (an, scale) => an.interp.glyphs.map((g) => ({ d: 'M0 0L1 0L1 1Z', m: [scale, 0, 0, -scale, (an.M[0] * g.x + an.M[2] * g.y + an.M[4]) * scale, (an.M[1] * g.x + an.M[3] * g.y + an.M[5]) * scale], fill: '#000', alpha: 1, uni: g.uni }));

test('lines whose letters are all clipped away are not text atoms', async () => {
  const an = await analysed();
  const texts = an.seg.textAtoms.map((a) => a.text);
  assert.ok(texts.includes('HEADER') && texts.includes('BODY'), 'visible lines stay');
  assert.ok(!texts.some((t) => t.includes('HIDDEN')), 'clipped line is not an atom');
});

test('live glyph records of clipped-away letters are dropped, the rest kept', async () => {
  const an = await analysed();
  const G = { recs: recsOf(an, 2), scale: 2 };
  const out = dropClippedAway(G, an);
  const left = out.recs.map((r) => r.uni).join('');
  assert.equal(left, 'HEADERBODY');
  assert.equal(dropClippedAway({ recs: [], scale: 2 }, an).recs.length, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { fitCopiedPdfPageToPortrait } from '../src/engines/pdf/normalizePageSize.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';

async function measureTopBottomGlyphs(srcW, srcH, targetW, targetH) {
  const doc = await PDFDocument.create();
  const pg = doc.addPage([srcW, srcH]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  // Top header 40 pt below top edge, bottom footer 40 pt above bottom edge
  pg.drawText('TOPHEAD', { x: 40, y: srcH - 40, size: 12, font });
  pg.drawText('BOTFOOT', { x: 40, y: 40, size: 12, font });
  const changed = fitCopiedPdfPageToPortrait(doc, pg, targetW, targetH);
  const bytes = await doc.save({ useObjectStreams: false, objectsPerTick: Infinity });
  const { doc: loaded } = await loadPdfLib(bytes);
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const glyphs = an.interp.glyphs.filter((g) => g.uni && !/^\s+$/.test(g.uni));
  const topG = glyphs.filter((g) => g.uni === 'T' || g.uni === 'H');
  const botG = glyphs.filter((g) => g.uni === 'B' || g.uni === 'F');
  return {
    changed,
    geo: an.geo,
    topY: Math.min(...topG.map((g) => g.ub.y0)),
    topX: Math.min(...topG.map((g) => g.ub.x0)),
    botY: Math.max(...botG.map((g) => g.ub.y1)),
  };
}

test('fix105.1: Taller portrait page (A4 595x842 -> 816x1056) centers horizontally with zero top shift or bottom clipping', async () => {
  const r = await measureTopBottomGlyphs(595, 842, 816, 1056);
  assert.equal(r.changed, true);
  assert.ok(Math.abs(r.geo.width - 816) < 0.5 && Math.abs(r.geo.height - 1056) < 0.5);
  const k = 1056 / 842; // ~1.254
  const expectedTx = (816 - 595 * k) / 2; // ~34.9 pt equal left/right margins
  const expectedTopY = 40 * k; // ~50 pt from top (NOT shifted down by 741 pt!)
  const expectedBotY = 1056 - 40 * k; // ~1006 pt near bottom (NOT clipped off!)
  assert.ok(Math.abs(r.topY - expectedTopY) < 15, `TOPHEAD should stay near y=${expectedTopY.toFixed(1)}, got ${r.topY.toFixed(1)}`);
  assert.ok(Math.abs(r.botY - expectedBotY) < 15, `BOTFOOT should stay near y=${expectedBotY.toFixed(1)}, got ${r.botY.toFixed(1)}`);
  assert.ok(Math.abs(r.topX - (expectedTx + 40 * k)) < 8, `horizontal margin centered at tx=${expectedTx.toFixed(1)}, got x=${r.topX.toFixed(1)}`);
});

test('fix105.2: Slightly wider portrait page (500x620 -> A4 595.28x841.89) centers vertically with equal top/bottom margins and zero clipping', async () => {
  const r = await measureTopBottomGlyphs(500, 620, 595.28, 841.89);
  assert.equal(r.changed, true);
  assert.ok(Math.abs(r.geo.width - 595.28) < 0.5 && Math.abs(r.geo.height - 841.89) < 0.5);
  const k = 595.28 / 500; // ~1.19056
  const expectedTy = (841.89 - 620 * k) / 2; // ~51.87 pt equal top/bottom margins
  const expectedTopY = expectedTy + 40 * k;
  const expectedBotY = 841.89 - expectedTy - 40 * k;
  assert.ok(Math.abs(r.topY - expectedTopY) < 15, `TOPHEAD centered vertically near y=${expectedTopY.toFixed(1)}, got ${r.topY.toFixed(1)}`);
  assert.ok(Math.abs(r.botY - expectedBotY) < 15, `BOTFOOT centered vertically near y=${expectedBotY.toFixed(1)}, got ${r.botY.toFixed(1)}`);
  assert.ok(Math.abs(r.topX - 40 * k) < 8, `left edge flush with k-scaled x=${(40 * k).toFixed(1)}, got ${r.topX.toFixed(1)}`);
});

test('fix105.3: Landscape page stays untouched', async () => {
  const r = await measureTopBottomGlyphs(842, 595, 595.28, 841.89);
  assert.equal(r.changed, false);
  assert.ok(Math.abs(r.geo.width - 842) < 0.5 && Math.abs(r.geo.height - 595) < 0.5);
});

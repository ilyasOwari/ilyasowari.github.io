import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, PDFName, PDFArray, PDFNumber } from '../vendor/pdf-lib.esm.min.js';
import { flattenFreeTextAnnots } from '../src/engines/pdf/flattenAnnots.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { dget, resolve, nameOf } from '../src/engines/pdf/pdfobj.js';

async function buildDocWithFreeText({ hidden = false, withLink = true } = {}) {
  await loadStd14().catch(() => {});
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Template Header', { x: 40, y: 800, size: 12, font });

  const ctx = doc.context;
  const formRes = ctx.obj({ Font: ctx.obj({ F0: font.ref }) });
  const apStream = ctx.flateStream('BT /F0 12 Tf 0 4 Td (Flattened Question One) Tj ET', {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, 220, 18],
    Matrix: [1, 0, 0, 1, 0, 0],
    Resources: formRes,
  });
  const apRef = ctx.register(apStream);

  const annots = PDFArray.withContext(ctx);
  const ftAnnot = ctx.obj({
    Type: 'Annot',
    Subtype: 'FreeText',
    Rect: [95, 720, 315, 738],
    F: PDFNumber.of(hidden ? 2 : 4),
    Contents: 'Flattened Question One',
    AP: ctx.obj({ N: apRef }),
  });
  annots.push(ctx.register(ftAnnot));

  if (withLink) {
    const linkAnnot = ctx.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [40, 790, 140, 810],
      A: ctx.obj({ S: 'URI', URI: 'https://example.com' }),
    });
    annots.push(ctx.register(linkAnnot));
  }
  page.node.set(PDFName.of('Annots'), annots);

  const bytes = await doc.save({ useObjectStreams: false });
  return PDFDocument.load(bytes, { updateMetadata: false });
}

test('fix86.1: flattenFreeTextAnnots flattens printable /FreeText into native editable text while preserving /Link', async () => {
  const doc = await buildDocWithFreeText({ hidden: false, withLink: true });
  // Before flatten: analyzePage does not see the FreeText annotation
  const before = analyzePage(doc, 0, new FontCache(doc.context));
  assert.equal(before.seg.textAtoms.some((l) => /Flattened Question One/.test(l.text)), false);

  const n = flattenFreeTextAnnots(doc);
  assert.equal(n, 1, 'should flatten exactly 1 FreeText annotation');

  // /Link annotation must remain intact in /Annots
  const pgNode = doc.getPage(0).node;
  const remAnnots = dget(doc.context, pgNode, 'Annots');
  assert.ok(remAnnots instanceof PDFArray && remAnnots.asArray().length === 1);
  const remSub = nameOf(dget(doc.context, resolve(doc.context, remAnnots.asArray()[0]), 'Subtype'));
  assert.equal(remSub, 'Link', '/Link annotation must be preserved');

  // Reload & analyze: flattened FreeText is now a native editable text block at the exact Rect
  const saved = await doc.save({ useObjectStreams: false });
  const doc2 = await PDFDocument.load(saved, { updateMetadata: false });
  const after = analyzePage(doc2, 0, new FontCache(doc2.context));
  const hitLine = after.seg.textAtoms.find((l) => /Flattened Question One/.test(l.text));
  assert.ok(hitLine, 'flattened FreeText text must be extracted by analyzePage');
  assert.ok(Math.abs(hitLine.b.x0 - 95) < 4, `expected x0 near 95, got ${hitLine.b.x0}`);
  const hitBlk = after.seg.blocks.find((b) => b.parts.some((p) => p.editable) && b.x >= 90 && b.y >= 95 && b.y <= 135);
  assert.ok(hitBlk, 'flattened FreeText must become a native editable block');
});

test('fix86.2: flattenFreeTextAnnots skips hidden (F=2) FreeText annotations and is a no-op on normal PDFs', async () => {
  const hiddenDoc = await buildDocWithFreeText({ hidden: true, withLink: false });
  assert.equal(flattenFreeTextAnnots(hiddenDoc), 0, 'hidden FreeText must not be flattened');

  const plainDoc = await PDFDocument.create();
  const p = plainDoc.addPage([595, 842]);
  const font = await plainDoc.embedFont(StandardFonts.Helvetica);
  p.drawText('Regular PDF text', { x: 50, y: 700, size: 12, font });
  assert.equal(flattenFreeTextAnnots(plainDoc), 0, 'normal PDF without FreeText returns 0');
});

test('fix86.3: Session.open and Session.appendPdf invoke flattenFreeTextAnnots', () => {
  const src = fs.readFileSync(new URL('../src/core/session.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ flattenFreeTextAnnots \} from '\.\.\/engines\/pdf\/flattenAnnots\.js';/);
  assert.match(src, /if \(flattenFreeTextAnnots\(doc\) > 0\)/);
  assert.match(src, /flattenFreeTextAnnots\(otherDoc\) > 0/);
});

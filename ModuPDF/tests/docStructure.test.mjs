import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFNumber, PDFHexString, PDFString } from '../vendor/pdf-lib.esm.min.js';
import { sourceContext, prepareLinks, finishStructure } from '../src/engines/export/docStructure.js';

async function makeSrc() {
  const doc = await PDFDocument.create();
  doc.setTitle('Kitap'); doc.setAuthor('Owari');
  const pages = [0, 1, 2, 3].map(() => doc.addPage([300, 400]));
  const ctx = doc.context;
  const N = (s) => PDFName.of(s);
  // link on page 0 -> page 2 (explicit), link on page 0 -> page 1 (deleted later), named dest link on page 3 -> page 2
  const l1 = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [pages[2].ref, 'XYZ', 0, 400, null] }));
  const l2 = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 0, 90, 50], A: { S: 'GoTo', D: [pages[1].ref, 'Fit'] } }));
  pages[0].node.set(N('Annots'), ctx.obj([l1, l2]));
  const l3 = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: PDFString.of('ch3') }));
  pages[3].node.set(N('Annots'), ctx.obj([l3]));
  doc.catalog.set(N('Names'), ctx.obj({ Dests: ctx.obj({ Names: [PDFString.of('ch3'), ctx.obj([pages[2].ref, 'Fit'])] }) }));
  // outline: A -> p0, B -> p1 (deleted) with child C -> p3
  const root = ctx.nextRef(), a = ctx.nextRef(), b = ctx.nextRef(), c = ctx.nextRef();
  ctx.assign(a, ctx.obj({ Title: PDFHexString.fromText('Ünite 1'), Parent: root, Next: b, Dest: [pages[0].ref, 'Fit'] }));
  ctx.assign(b, ctx.obj({ Title: PDFHexString.fromText('Ünite 2'), Parent: root, Prev: a, First: c, Last: c, Count: 1, Dest: [pages[1].ref, 'Fit'] }));
  ctx.assign(c, ctx.obj({ Title: PDFHexString.fromText('Alıştırma'), Parent: b, Dest: [pages[3].ref, 'Fit'] }));
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: a, Last: b, Count: 3 }));
  doc.catalog.set(N('Outlines'), root);
  return PDFDocument.load(await doc.save());
}

test('new-document export keeps outline, internal links and info (page 2 deleted, order 3,0,2)', async () => {
  const doc = await makeSrc();
  const indices = [3, 0, 2];
  const src = sourceContext(doc); prepareLinks(src);
  const out = await PDFDocument.create({ updateMetadata: false });
  (await out.copyPages(doc, indices)).forEach((p) => out.addPage(p));
  finishStructure(src, out, indices, 'x');
  const bytes = await out.save();
  const re = await PDFDocument.load(bytes);
  assert.equal(re.getPageCount(), 3);
  assert.equal(re.getTitle(), 'Kitap'); assert.equal(re.getAuthor(), 'Owari');
  const ctx = re.context, N = (s) => PDFName.of(s);
  const refs = re.getPages().map((p) => p.ref.toString());
  // no orphan pages dragged in by links: object count stays small
  const pageObjs = ctx.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.get(N('Type')) === N('Page'));
  assert.equal(pageObjs.length, 3, 'no extra page copies');
  // page 1 (old 0): link to old 2 -> new index 2; link to deleted old 1 removed
  const an = ctx.lookup(re.getPage(1).node.get(N('Annots')));
  assert.equal(an.size(), 1);
  const d = ctx.lookup(ctx.lookup(an.get(0)).get(N('Dest')));
  assert.equal(d.get(0).toString(), refs[2]);
  // named dest on old page 3 (new 0) -> new 2
  const an0 = ctx.lookup(re.getPage(0).node.get(N('Annots')));
  assert.equal(ctx.lookup(ctx.lookup(an0.get(0)).get(N('Dest'))).get(0).toString(), refs[2]);
  // outline: Ünite 1 -> new 1 ; Ünite 2 kept (has child) without dest; Alıştırma -> new 0
  const root = ctx.lookup(re.catalog.get(N('Outlines')));
  const i1 = ctx.lookup(root.get(N('First')));
  assert.equal(i1.lookup(N('Title')).decodeText(), 'Ünite 1');
  assert.equal(ctx.lookup(i1.get(N('Dest'))).get(0).toString(), refs[1]);
  const i2 = ctx.lookup(i1.get(N('Next')));
  assert.equal(i2.lookup(N('Title')).decodeText(), 'Ünite 2');
  assert.equal(i2.has(N('Dest')), false);
  const i3 = ctx.lookup(i2.get(N('First')));
  assert.equal(i3.lookup(N('Title')).decodeText(), 'Alıştırma');
  assert.equal(ctx.lookup(i3.get(N('Dest'))).get(0).toString(), refs[0]);
});

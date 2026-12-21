// Parked Word (docx) tests split out of tests/fileImport.test.mjs; move back to tests/ to re-enable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isImageFile, fitImageIntoA4, buildA4ImagePage, A4_W, A4_H } from '../src/engines/import/imageImport.js';
import { isDocxFile, importDocxBytesAsPages } from '../src/engines/import/docxImport.js';
import { useImageStore, ImageStore } from '../src/core/imageStore.js';
import { buildDocx } from '../src/engines/export/docxExport.js';

function makeStoredZip(entries) {
  const enc = new TextEncoder();
  const parts = [];
  const cd = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const nameB = enc.encode(name);
    const dataB = typeof content === 'string' ? enc.encode(content) : content;
    const lh = new Uint8Array(30 + nameB.length);
    const ldv = new DataView(lh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(8, 0, true); // stored
    ldv.setUint32(18, dataB.length, true);
    ldv.setUint32(22, dataB.length, true);
    ldv.setUint16(26, nameB.length, true);
    lh.set(nameB, 30);
    parts.push(lh, dataB);

    const ch = new Uint8Array(46 + nameB.length);
    const cdv = new DataView(ch.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint32(20, dataB.length, true);
    cdv.setUint32(24, dataB.length, true);
    cdv.setUint16(28, nameB.length, true);
    cdv.setUint32(42, offset, true);
    ch.set(nameB, 46);
    cd.push(ch);
    offset += lh.length + dataB.length;
  }
  const cdSize = cd.reduce((s, b) => s + b.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, offset, true);
  const total = offset + cdSize + 22;
  const out = new Uint8Array(total);
  let p = 0;
  for (const b of [...parts, ...cd, eocd]) { out.set(b, p); p += b.length; }
  return out;
}

test('importDocxBytesAsPages preserves 1:1 page breaks, <w:cols num=2> columns, and tables', async () => {
  useImageStore(new ImageStore());
  assert.equal(isDocxFile({ name: 'notes.docx', type: '' }), true);
  assert.equal(isDocxFile({ name: 'notes.pdf', type: 'application/pdf' }), false);

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:body>
      <w:p><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t>Left Column Title</w:t></w:r></w:p>
      <w:p><w:r><w:br w:type="column"/></w:r><w:r><w:t>Right Column Text</w:t></w:r></w:p>
      <w:p><w:pPr><w:sectPr><w:cols w:num="2" w:space="400"/></w:sectPr></w:pPr></w:p>
      <w:p><w:r><w:lastRenderedPageBreak/><w:t>Page Two Paragraph</w:t></w:r></w:p>
      <w:tbl>
        <w:tr><w:tc><w:p><w:r><w:t>H1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>H2</w:t></w:r></w:p></w:tc></w:tr>
        <w:tr><w:tc><w:p><w:r><w:t>C1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>C2</w:t></w:r></w:p></w:tc></w:tr>
      </w:tbl>
      <w:sectPr><w:cols w:num="1"/></w:sectPr>
    </w:body>
  </w:document>`;

  const zipBytes = makeStoredZip([
    ['word/document.xml', docXml],
    ['word/styles.xml', '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>'],
    ['word/_rels/document.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'],
  ]);

  const pages = await importDocxBytesAsPages(zipBytes);
  assert.equal(pages.length, 2, '1:1 Word page break produces 2 A4 pages');
  assert.equal(pages[0].w, A4_W);
  assert.equal(pages[0].h, A4_H);
  assert.equal(pages[0].blocks.length, 2);
  assert.ok(pages[0].blocks[0].x < 200, 'left column block x');
  assert.ok(pages[0].blocks[1].x > 290, 'right column block x');
  assert.equal(pages[1].blocks[0].inserted.paras[0].text, 'Page Two Paragraph');
  assert.equal(pages[1].blocks[1].kind, 'group', 'table imported as modular group');

  // Round-trip sanity: our own buildDocx export can also be parsed back cleanly
  const session = {
    pages: [{
      id: 'p1', w: 595, h: 842, srcIndex: null,
      blocks: [{ id: 'b1', kind: 'inserted', x: 40, y: 60, s: 1, bw: 200, bh: 24, parts: [], inserted: { type: 'text', paras: [{ text: 'Roundtrip Word' }], size: 12, font: 'Carlito-Regular.ttf', color: [29, 36, 51] } }],
    }],
    analysis: () => null,
  };
  const rtBytes = await buildDocx(session);
  const rtPages = await importDocxBytesAsPages(rtBytes);
  assert.equal(rtPages.length, 1);
  assert.equal(rtPages[0].blocks[0].inserted.paras[0].text, 'Roundtrip Word');
});

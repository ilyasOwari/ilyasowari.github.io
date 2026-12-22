// Parked Word (docx) tests split out of tests/uxFixesBatch.test.mjs; move back to tests/ to re-enable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { swapDirection, blockRect, reorderBlocksLayer } from '../src/model/blockOps.js';
import { planResize, planMultiResize, applyMultiResizePlan } from '../src/model/clamp.js';
import { step2Commands } from '../src/app/step2Commands.js';
import { segmentAlphaIslands } from '../src/engines/story/storyPixels.js';
import { buildUnifiedStoryBlocks } from '../src/engines/story/storyVisuals.js';
import { decomposeBlocks } from '../src/core/areaObjects.js';

test('Phase 1: docxZip parseXml & docxImport handle 30 xmlns attrs, w:sdt, and w:txbxContent without stalling', async () => {
  const { parseXml } = await import('../src/engines/import/docxZip.js');
  const { makeZipBytes } = await import('../src/engines/export/zipStore.js');
  const { importDocxBytesAsPages } = await import('../src/engines/import/docxImport.js');
  const xmlns = Array.from({ length: 30 }, (_, i) => `xmlns:ns${i}="http://schemas.openxmlformats.org/ns/${i}"`).join(' ');
  const docXml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ${xmlns} w15:doc.id="abc"><w:body><w:sdt><w:sdtContent><w:p><w:r><w:t>İçerik Denetimi Metni</w:t></w:r></w:p></w:sdtContent></w:sdt><w:p><w:r><w:drawing><w:txbxContent><w:p><w:r><w:t>Metin Kutusu İçeriği</w:t></w:r></w:p></w:txbxContent></w:drawing></w:r></w:p></w:body></w:document>`;
  const t0 = Date.now();
  const tree = parseXml(docXml);
  assert.ok(Date.now() - t0 < 250, 'parseXml is linear and fast');
  assert.equal(tree.children.length, 1);
  const zip = makeZipBytes([{ name: 'word/document.xml', data: new TextEncoder().encode(docXml) }]);
  const pages = await importDocxBytesAsPages(zip);
  assert.equal(pages.length, 1);
  const allText = pages[0].blocks.map((b) => (b.inserted?.paras || []).map((p) => p.text).join(' ')).join(' ');
  assert.ok(allText.includes('İçerik Denetimi Metni'));
  assert.ok(allText.includes('Metin Kutusu İçeriği'));
});

test('Audit: docxImport unwraps mc:AlternateContent Choice once without duplicating Fallback text box', async () => {
  const { importDocxBytesAsPages } = await import('../src/engines/import/docxImport.js');
  const { makeZipBytes } = await import('../src/engines/export/zipStore.js');
  const docXml = `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
      <w:body>
        <w:p>
          <w:r>
            <mc:AlternateContent>
              <mc:Choice Requires="wps">
                <w:drawing><w:txbxContent><w:p><w:r><w:t>Kutu Metni</w:t></w:r></w:p></w:txbxContent></w:drawing>
              </mc:Choice>
              <mc:Fallback>
                <w:pict><w:txbxContent><w:p><w:r><w:t>Kutu Metni</w:t></w:r></w:p></w:txbxContent></w:pict>
              </mc:Fallback>
            </mc:AlternateContent>
          </w:r>
        </w:p>
      </w:body>
    </w:document>`;
  const bytes = makeZipBytes([{ name: 'word/document.xml', data: new TextEncoder().encode(docXml) }]);
  const pages = await importDocxBytesAsPages(bytes);
  assert.equal(pages.length, 1);
  const allTxt = pages[0].blocks.map((b) => b.inserted?.paras?.map((p) => p.text).join('') || '').join('|');
  assert.equal(allTxt, 'Kutu Metni');
});

test('Feedback: importDocxBytesAsPages matches target portrait dims and keeps landscape sections landscape', async () => {
  const { importDocxBytesAsPages } = await import('../src/engines/import/docxImport.js');
  const { makeZipBytes } = await import('../src/engines/export/zipStore.js');
  const docXml = `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>Dikey Sayfa</w:t></w:r><w:pPr><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr></w:p>
        <w:p><w:r><w:t>Yatay Sayfa</w:t></w:r></w:p>
        <w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/></w:sectPr>
      </w:body>
    </w:document>`;
  const bytes = makeZipBytes([{ name: 'word/document.xml', data: new TextEncoder().encode(docXml) }]);
  const pages = await importDocxBytesAsPages(bytes, { pageW: 515, pageH: 728 });
  assert.equal(pages.length, 2);
  assert.equal(pages[0].w, 515);
  assert.equal(pages[0].h, 728);
  assert.equal(pages[1].w, 728);
  assert.equal(pages[1].h, 515);
});


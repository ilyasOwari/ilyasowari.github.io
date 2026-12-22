// Parked Word (docx) tests split out of tests/auditAndNewFixes.test.mjs; move back to tests/ to re-enable.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  punchScanOriginIfNeeded,
  cleanupTransientScanSelections,
} from '../src/engines/image/scanRegionOps.js';
import { fitBack } from '../src/model/photoOps.js';
import { resolveVerticalTextOverlaps } from '../src/engines/story/storyConvert.js';
import { canMergeLines } from '../src/engines/story/storyHelpers.js';
import { setupAeRowSync } from '../src/ui/modals/ae/aeRowSync.js';
import { reconstructLines, buildDigitizedBlocks } from '../src/engines/ocr/pageDigitize.js';
import {
  parseRels,
  extractDrawingMedia,
  parseTblGridWidths,
  readCellMeta,
} from '../src/engines/import/docxMedia.js';
import { parseXml } from '../src/engines/import/docxZip.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import { Controller } from '../src/core/controller.js';
import { imageStore, useImageStore, ImageStore, putImage } from '../src/core/imageStore.js';

test('docxMedia: resolves encoded/case-insensitive rels, grouped images, anchor, grid widths & cell meta', () => {
  const pngBytes = new Uint8Array([137, 80, 78, 71]);
  const zip = { files: new Map([['word/media/My%20Pic.PNG', pngBytes], ['word/media/My Pic.PNG', pngBytes]]) };
  const relsXml = `<Relationships><Relationship Id="rId5" Target="../word/media/My%20Pic.png"/></Relationships>`;
  const map = parseRels(relsXml, zip, 'word');
  assert.ok(map.has('rId5'));

  const drawingXml = `<w:drawing xmlns:wp="http://wp" xmlns:a="http://a" xmlns:pic="http://pic" xmlns:r="http://r">
    <wp:anchor><wp:positionH><wp:posOffset>2540000</wp:posOffset></wp:positionH><wp:positionV><wp:posOffset>1270000</wp:posOffset></wp:positionV>
      <a:graphic><a:graphicData><wpg:wgp xmlns:wpg="http://wpg">
        <pic:pic><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill><pic:spPr><a:xfrm><a:ext cx="1270000" cy="635000"/></a:xfrm></pic:spPr></pic:pic>
        <pic:pic><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill><pic:spPr><a:xfrm><a:ext cx="635000" cy="635000"/></a:xfrm></pic:spPr></pic:pic>
      </wpg:wgp></a:graphicData></a:graphic>
    </wp:anchor></w:drawing>`;
  const { images } = extractDrawingMedia(parseXml(drawingXml).children[0], map, {}, null);
  assert.equal(images.length, 2);
  assert.equal(images[0].floating, true);
  assert.equal(Math.round(images[0].anchorX), 200);

  const tblXml = `<w:tbl xmlns:w="http://w"><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="6000"/></w:tblGrid>
    <w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge w:val="restart"/><w:shd w:fill="EEF2FF"/></w:tcPr></w:tc></w:tr></w:tbl>`;
  const tblNode = parseXml(tblXml).children[0];
  const widths = parseTblGridWidths(tblNode, 2, 400);
  assert.ok(widths[1] > widths[0] * 2.5);
  const meta = readCellMeta(tblNode.children[1].children[0]);
  assert.equal(meta.gridSpan, 2);
  assert.equal(meta.vMerge, 'restart');
  assert.equal(meta.fillHex, '#EEF2FF');
});


// Parked Word (docx) tests split out of tests/bugFixes.test.mjs; move back to tests/ to re-enable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFString, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import fontkit from '../vendor/fontkit.esm.js';
import { buildDocx } from '../src/engines/export/docxExport.js';
import { readZipBytes } from '../src/engines/export/zipStore.js';
import { deleteBlocks, mergeBlocks, ungroupBlock } from '../src/model/blockOps.js';
import { splitArea, eraseArea } from '../src/model/areaOps.js';
import { cropBlock } from '../src/model/cropOps.js';
import { detach } from '../src/core/pageOps.js';
import { pageNumberFor } from '../src/model/pageNumbers.js';
import { wordFontParasForModel } from '../src/engines/text/wordFonts.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { openAllModels, buildAddedTextModel } from '../src/engines/text/editSession.js';
import { composePage } from '../src/engines/export/pageComposer.js';
import { FontEmbedder } from '../src/engines/export/fontEmbedder.js';
import { findSubBox, bindOcrEnclosure, syncOcrEnclosures, suppressUnderlyingOcrText, restoreSuppressedOcrText } from '../src/ui/modals/ae/aeOcr.js';
import { objToPart, decomposeBlocks, applyObjects } from '../src/core/areaObjects.js';
import { cascadeUpAll } from '../src/core/magnetFlow.js';
import { buildInsertedTableBlock } from '../src/ui/modals/insertTableModal.js';

const dec = new TextDecoder();

test('buildDocx: inserted text block with empty paragraph does not throw', async () => {
  const session = {
    pages: [{
      id: 'p1', srcIndex: null, w: 595, h: 842, deleted: [], erase: [],
      blocks: [{
        id: 'b1', kind: 'inserted', x: 50, y: 60, s: 1, bw: 200, bh: 60, parts: [],
        inserted: {
          type: 'text',
          paras: [{ text: 'First line' }, { text: '' }, { text: 'Third line' }],
          size: 12, font: 'Carlito-Regular.ttf', color: [0, 0, 0],
        },
      }],
    }],
  };
  const bytes = await buildDocx(session);
  const files = readZipBytes(bytes);
  const xml = dec.decode(files.get('word/document.xml'));
  assert.ok(xml.includes('First line'));
  assert.ok(xml.includes('Third line'));
});

test('wordFontParasForModel preserves paragraph checkboxes (cb)', () => {
  const model = {
    paras: [{ text: 'Madde 1', marker: false, cb: { pos: 'left', shape: 'square', bc: '#1d2433' } }],
    charGlyph: [],
    origCharGlyph: [],
    refGlyph: { g: { font: { baseFont: 'Helvetica', style: { clean: 'Helvetica' } } } },
  };
  const out = wordFontParasForModel(model);
  assert.deepEqual(out[0].cb, { pos: 'left', shape: 'square', bc: '#1d2433' });
});

test('buildDocx passes cropped glyph/atom dw & dh (not parent box dimensions) when extracting p.kind==="box" image', async () => {
  const gotParts = [];
  const fakeAn = {
    seg: { glyphs: [], textAtoms: [] }, links: [],
    atoms: { gfx: [{ kind: 'image', area: 2500, b: { x0: 100, y0: 120, x1: 150, y1: 170 } }] },
  };
  const session = {
    pages: [{
      id: 'p1', srcIndex: 0, w: 595, h: 842, deleted: [], erase: [],
      blocks: [{
        id: 'b1', kind: 'box', x: 50, y: 50, s: 1, bw: 400, bh: 500,
        parts: [{ id: 'p1', kind: 'box', src: { x: 50, y: 50, w: 400, h: 500 }, dx: 0, dy: 0, dw: 400, dh: 500, sc: 1 }],
      }],
    }],
    analysis: () => fakeAn,
  };
  await buildDocx(session, {
    extractPartImage: async (_pg, _b, cropPart) => {
      gotParts.push(cropPart);
      return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    },
  });
  assert.equal(gotParts.length, 1);
  assert.equal(gotParts[0].dw, 50);
  assert.equal(gotParts[0].dh, 50);
});


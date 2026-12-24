import test from 'node:test';
import assert from 'node:assert/strict';
import { isFlatScanPage } from '../src/engines/image/scanRegionOps.js';

test('fix106.1: Blank PDF page with zero glyphs and zero visual items is never treated as a flat scan (no stuck Paint selection pill)', () => {
  const blankSession = {
    analysis: () => ({ interp: { glyphs: [], items: [] }, atoms: { gfx: [] } }),
  };
  const blankPdfPage = { id: 'p8', srcIndex: 7, w: 595, h: 842, blocks: [] };
  assert.equal(isFlatScanPage(blankSession, blankPdfPage), false, 'blank PDF page must not trigger Paint selection toolbar');

  // Explicit user toggle to safePatch still enables Paint mode, and toggling back to modular disables it
  blankPdfPage._pageMode = 'safePatch';
  assert.equal(isFlatScanPage(blankSession, blankPdfPage), true);
  blankPdfPage._pageMode = 'modular';
  assert.equal(isFlatScanPage(blankSession, blankPdfPage), false);

  // Real scanned PDF page (0 glyphs, full-page image item) still returns true
  const scanSession = {
    analysis: () => ({ interp: { glyphs: [], items: [{ kind: 'image', bbox: { x0: 0, y0: 0, x1: 595, y1: 842 } }] }, atoms: { gfx: [] } }),
  };
  const scanPage = { id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: [] };
  assert.equal(isFlatScanPage(scanSession, scanPage), true, 'real scanned image page still activates Paint mode');
  scanPage._pageMode = 'modular';
  assert.equal(isFlatScanPage(scanSession, scanPage), false, 'turning off Image Mode explicitly hides Paint toolbar even on low-text page');
});

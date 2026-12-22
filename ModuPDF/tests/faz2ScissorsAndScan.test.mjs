import test from 'node:test';
import assert from 'node:assert/strict';
import { blockInk, snapCut } from '../src/core/cutSnap.js';
import { isFullPageScanBlock, isFlatScanPage, extractScanRegion } from '../src/engines/image/scanRegionOps.js';
import { useImageStore, ImageStore, getImage } from '../src/core/imageStore.js';
import { Controller } from '../src/core/controller.js';
import { Session } from '../src/core/session.js';

test('Faz 2: blockInk defaults to textOnly:true (ignores graphics/borders) and snapCut frees vertical axis', () => {
  const an = {
    atoms: {
      gfx: [
        { kind: 'path', b: { x0: 20, y0: 20, x1: 200, y1: 120 } },
        { kind: 'image', b: { x0: 40, y0: 40, x1: 160, y1: 100 } },
      ],
    },
    seg: {
      textAtoms: [
        { b: { x0: 30, y0: 30, x1: 180, y1: 44 }, glyphs: [{ idx: 0, uni: 'A', space: false, b: { x0: 30, y0: 30, x1: 42, y1: 44 } }] },
        { b: { x0: 30, y0: 56, x1: 180, y1: 70 }, glyphs: [{ idx: 1, uni: 'B', space: false, b: { x0: 30, y0: 56, x1: 42, y1: 70 } }] },
      ],
    },
  };
  const session = { analysis: () => an };
  const page = { id: 'p1', srcIndex: 0 };
  const blk = { id: 'b1', x: 0, y: 0, bw: 250, bh: 200, s: 1, parts: [{ src: { x: 0, y: 0, w: 250, h: 200 }, dx: 0, dy: 0, dw: 250, dh: 200, sc: 1 }] };

  const textInk = blockInk(session, page, blk);
  assert.equal(textInk.length, 2, 'gfx shapes/images ignored by default textOnly:true');

  const allInk = blockInk(session, page, blk, { textOnly: false });
  assert.ok(allInk.length > textInk.length, 'explicit textOnly:false still collects gfx');

  // Vertical cut has infinite freedom even right across text/gfx
  assert.equal(snapCut(textInk, 'v', 36, 0, 200, 0, 250), 36);

  // Horizontal cut in narrow gap [44.5 .. 55.5] snaps smoothly to midpoint (50)
  const midGap = snapCut(textInk, 'h', 48, 0, 200, 0, 200);
  assert.equal(midGap, 50);

  // Horizontal cut through a text line snaps to nearest gap midpoint
  const fromInsideLine = snapCut(textInk, 'h', 41, 0, 200, 0, 200);
  assert.equal(fromInsideLine, 50);

  // Far from any text line (wide empty/image zone) stays completely free
  assert.equal(snapCut(textInk, 'h', 150, 0, 200, 0, 200), 150);
});

test('Faz 2: isFlatScanPage and isFullPageScanBlock classify scanned vs normal text pages accurately', () => {
  const scanAn = { interp: { glyphs: [{ Tr: 0, uni: 'x' }] } };
  const normAn = { interp: { glyphs: Array.from({ length: 80 }, () => ({ Tr: 0, uni: 'a' })) } };
  const scanSess = { analysis: () => scanAn };
  const normSess = { analysis: () => normAn };

  const fullImgBlock = { id: 'b1', kind: 'inserted', x: 0, y: 0, bw: 595, bh: 842, s: 1, parts: [], inserted: { type: 'image', imgId: 'im1' } };
  const pageWithFullScan = { id: 'p1', srcIndex: 0, w: 595, h: 842, blocks: [fullImgBlock] };
  assert.equal(isFullPageScanBlock(scanSess, pageWithFullScan, fullImgBlock), true);
  assert.equal(isFlatScanPage(scanSess, pageWithFullScan), true);

  const ghostOnlyPage = { id: 'p2', srcIndex: 0, w: 595, h: 842, blocks: [{ id: 'g1', _cleanBg: true, _ghostBg: true, bw: 595, bh: 842, x: 0, y: 0, parts: [] }] };
  assert.equal(isFlatScanPage(scanSess, ghostOnlyPage), true);

  const normalTextBlock = { id: 't1', kind: 'text', x: 40, y: 60, bw: 480, bh: 200, s: 1, parts: [{ src: { x: 40, y: 60, w: 480, h: 200 }, dx: 0, dy: 0, dw: 480, dh: 200 }] };
  const normalPage = { id: 'p3', srcIndex: 0, w: 595, h: 842, blocks: [normalTextBlock] };
  assert.equal(isFullPageScanBlock(normSess, normalPage, normalTextBlock), false);
  assert.equal(isFlatScanPage(normSess, normalPage), false);
});

test('Faz 2: extractScanRegion cuts out image block, erases original under it, and supports undo', async () => {
  useImageStore(new ImageStore());
  const session = new Session();
  const page = {
    id: 'p1', srcIndex: 0, w: 595, h: 842, whiteBg: false,
    blocks: [{ id: 'bg', kind: 'inserted', x: 0, y: 0, s: 1, bw: 595, bh: 842, parts: [], free: true, _cleanBg: true, _ghostBg: true, inserted: { type: 'image', imgId: 'im0' } }],
    deleted: [], erase: [], version: 0,
  };
  session.pages = [page];
  const bus = { emit: () => {} };
  const controller = new Controller(session, bus);
  const selected = [];
  const app = {
    session,
    controller,
    select: (_pg, ids) => selected.push(...ids),
    showFloating: () => {},
  };

  const outId = await extractScanRegion(app, page, { x: 100, y: 120, w: 180, h: 90 }, {
    renderDataUrl: async () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  });

  assert.ok(outId);
  assert.deepEqual(selected, [outId]);
  const cutout = page.blocks.find((b) => b.id === outId);
  assert.ok(cutout && cutout.inserted && cutout.inserted.type === 'image');
  assert.equal(cutout.x, 100);
  assert.equal(cutout.y, 120);
  assert.equal(cutout.bw, 180);
  assert.equal(cutout.bh, 90);
  assert.equal(cutout._scanCutout, true);
  assert.ok(getImage(cutout.inserted.imgId).startsWith('data:image/png'));
  assert.equal(page.erase.length, 1);

  assert.equal(controller.undo(), true);
  assert.equal(page.blocks.some((b) => b.id === outId), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Session } from '../src/core/session.js';
import { Controller } from '../src/core/controller.js';
import { ImageStore, useImageStore } from '../src/core/imageStore.js';
import { hasBlankPageImages, applyPageMode, getEffectivePageMode } from '../src/engines/story/pageModes.js';
import { pageModeCommands } from '../src/app/pageModeCommands.js';
import { orderFreeLast } from '../src/engines/export/inserted.js';
import {
  isSafePatchBackdropImage,
  isSafePatchEmbedded,
  selectBlocksOrCutout,
  extractScanRegion,
  punchScanOriginIfNeeded,
  updateScanHoleFill,
} from '../src/engines/image/scanRegionOps.js';

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('fix62.1: Görsel Modu is disabled on empty blank pages, enabled when an image is inserted, and preserves blocks on toggle', async () => {
  useImageStore(new ImageStore());
  const session = new Session();
  const blankEmpty = { id: 'b0', srcIndex: null, w: 595, h: 842, whiteBg: true, blocks: [], deleted: [], erase: [], version: 0 };
  const imgBlk = {
    id: 'im1', kind: 'inserted', x: 80, y: 120, s: 1, bw: 240, bh: 180,
    parts: [], free: true, inserted: { type: 'image', dataUrl: TINY_PNG },
  };
  const blankWithImg = {
    id: 'b1', srcIndex: null, w: 595, h: 842, whiteBg: true,
    blocks: [imgBlk], deleted: [], erase: [], version: 0,
  };
  session.pages = [blankEmpty, blankWithImg];

  assert.equal(hasBlankPageImages(blankEmpty), false);
  assert.equal(hasBlankPageImages(blankWithImg), true);

  const fakeApp = {
    session,
    bus: { emit: () => {} },
    select: () => {},
    currentPage() { return this._cur; },
    pageModeState: pageModeCommands.pageModeState,
    async toggleImageMode(p) { return pageModeCommands.toggleImageMode.call(this, p); },
    async setPageMode(mode, p, opts) { return pageModeCommands.setPageMode.call(this, mode, p, opts); },
  };
  // Stub DOM-less toast/modal globals safely by calling applyPageMode directly too
  fakeApp._cur = blankEmpty;
  assert.deepEqual(fakeApp.pageModeState(), { enabled: false, active: false });
  assert.equal(await applyPageMode(session, blankEmpty, 'safePatch'), false);

  fakeApp._cur = blankWithImg;
  assert.deepEqual(fakeApp.pageModeState(), { enabled: true, active: false });

  assert.equal(await applyPageMode(session, blankWithImg, 'safePatch'), true);
  assert.equal(getEffectivePageMode(session, blankWithImg), 'safePatch');
  assert.equal(blankWithImg.blocks.length, 1, 'inserted image must NOT be wiped when entering safePatch');
  assert.equal(blankWithImg.blocks[0].id, 'im1');
  assert.deepEqual(fakeApp.pageModeState(), { enabled: true, active: true });

  // Leaving safePatch back to modular preserves both the image and any cutouts added in safePatch
  blankWithImg.blocks.push({ id: 'cut1', kind: 'inserted', x: 120, y: 150, s: 1, bw: 60, bh: 40, parts: [], free: true, _scanCutout: true, inserted: { type: 'image', dataUrl: TINY_PNG } });
  assert.equal(await applyPageMode(session, blankWithImg, 'modular'), true);
  assert.equal(getEffectivePageMode(session, blankWithImg), 'modular');
  assert.equal(blankWithImg.blocks.length, 2, 'exiting safePatch on blank page keeps image + cutouts');
});

test('fix62.2: blank-page safePatch marquee extracts from inserted image, punches b.erase with _scanHoleId, and updates fill', async () => {
  useImageStore(new ImageStore());
  const session = new Session();
  const imgBlk = {
    id: 'im1', kind: 'inserted', x: 100, y: 100, s: 1, bw: 260, bh: 200,
    parts: [], free: true, inserted: { type: 'image', dataUrl: TINY_PNG },
  };
  const page = {
    id: 'b1', srcIndex: null, w: 595, h: 842, whiteBg: true,
    blocks: [imgBlk], deleted: [], erase: [], version: 0, _pageMode: 'safePatch',
  };
  session.pages = [page];
  const controller = new Controller(session, { emit: () => {} });
  const app = { session, controller, select: () => {}, showFloating: () => {} };

  assert.equal(isSafePatchBackdropImage(session, page, imgBlk), true);
  // Marquee over the inserted image in safePatch triggers cutout extraction
  const pick = selectBlocksOrCutout(session, page, { x: 130, y: 130, w: 80, h: 60 });
  assert.equal(pick.mode, 'extract');

  // Extract a region from inside the inserted image
  const cutId = await extractScanRegion(app, page, { x: 130, y: 130, w: 80, h: 60 }, {
    eraseUnder: false,
    renderDataUrl: async () => TINY_PNG,
  });
  assert.ok(cutId);
  const cutBlk = page.blocks.find((b) => b.id === cutId);
  assert.equal(cutBlk._scanCutout, true);
  assert.equal(isSafePatchBackdropImage(session, page, cutBlk), false);

  // Moving the cutout punches b.erase on the underlying inserted image with _scanHoleId
  punchScanOriginIfNeeded(page, cutBlk, session, null);
  assert.equal(imgBlk.erase.length, 1);
  const holeId = imgBlk.erase[0]._scanHoleId;
  assert.ok(holeId);
  assert.equal(imgBlk.erase[0].x, 30);
  assert.equal(imgBlk.erase[0].y, 30);
  assert.equal(imgBlk.erase[0].w, 80);
  assert.equal(imgBlk.erase[0].h, 60);

  // Live fill bar update propagates into imgBlk.erase
  assert.equal(updateScanHoleFill(page, holeId, { type: 'solid', c: [240, 240, 240] }), true);
  assert.deepEqual(imgBlk.erase[0].fill, { type: 'solid', c: [240, 240, 240] });

  // Marquee over the extracted cutout selects the cutout (not extract)
  const pickCut = selectBlocksOrCutout(session, page, { x: 130, y: 130, w: 80, h: 60 });
  assert.equal(pickCut.mode, 'select');
  assert.deepEqual(pickCut.ids, [cutId]);
});

test('fix62.3: interactions.js uses isSafePatchBackdropImage on pointerdown', () => {
  const src = readFileSync(new URL('../src/ui/workspace/interactions.js', import.meta.url), 'utf8');
  assert.match(src, /isSafePatchBackdropImage\(app\.session,\s*page,\s*hitBlk\)/);
});

test('fix62.4: Görsel Modu embeds all non-cutout blocks and stacks _scanCutout on top in UI, compose, and export', async () => {
  useImageStore(new ImageStore());
  const session = new Session();
  const imgBlk = {
    id: 'im1', kind: 'inserted', x: 80, y: 100, s: 1, bw: 260, bh: 200,
    parts: [], free: true, inserted: { type: 'image', dataUrl: TINY_PNG },
  };
  const txtBlk = {
    id: 'tx1', kind: 'inserted', x: 90, y: 320, s: 1, bw: 180, bh: 40,
    parts: [], free: true, inserted: { type: 'text', paras: [{ text: 'hello' }] },
  };
  const page = {
    id: 'b1', srcIndex: null, w: 595, h: 842, whiteBg: true,
    blocks: [imgBlk, txtBlk], deleted: [], erase: [], version: 0,
  };
  session.pages = [page];

  // Enter safePatch: both existing image and text blocks become embedded & unselectable
  assert.equal(await applyPageMode(session, page, 'safePatch'), true);
  assert.equal(imgBlk._safePatchEmbedded, true);
  assert.equal(txtBlk._safePatchEmbedded, true);
  assert.equal(isSafePatchEmbedded(page, imgBlk), true);
  assert.equal(isSafePatchEmbedded(page, txtBlk), true);

  const pickEmbedded = selectBlocksOrCutout(session, page, { x: 85, y: 315, w: 190, h: 50 });
  assert.notEqual(pickEmbedded.mode, 'select', 'embedded blocks must not be selectable in Görsel Modu');

  // Cutout block is never embedded and always sorts last (on top) in orderFreeLast
  const cutout = {
    id: 'cut1', kind: 'inserted', x: 100, y: 120, s: 1, bw: 80, bh: 60,
    parts: [], free: true, _scanCutout: true, inserted: { type: 'image', dataUrl: TINY_PNG },
  };
  assert.equal(isSafePatchEmbedded(page, cutout), false);
  const ordered = orderFreeLast([cutout, txtBlk, imgBlk]);
  assert.equal(ordered[ordered.length - 1].id, 'cut1', '_scanCutout must draw on top of all other blocks on export');

  // Exit safePatch: embedded flags are cleared so blocks become movable again
  assert.equal(await applyPageMode(session, page, 'modular'), true);
  assert.equal(imgBlk._safePatchEmbedded, undefined);
  assert.equal(txtBlk._safePatchEmbedded, undefined);
  assert.equal(isSafePatchEmbedded(page, imgBlk), false);

  // UI zTier & ghost-bg wiring check in pageView.js
  const pvSrc = readFileSync(new URL('../src/ui/workspace/pdfPageView.js', import.meta.url), 'utf8');
  assert.match(pvSrc, /isSafePatchEmbedded\(this\.page,\s*b\)/);
  assert.match(pvSrc, /b\._scanCutout\s*\?\s*6/);
});

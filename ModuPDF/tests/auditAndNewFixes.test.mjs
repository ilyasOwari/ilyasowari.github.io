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
import { StoryQueue } from '../src/app/storyQueue.js';
import { Controller } from '../src/core/controller.js';
import { imageStore, useImageStore, ImageStore, putImage } from '../src/core/imageStore.js';

test('scanRegionOps: unpunched cutout punches on mutation and cleans up on deselect', () => {
  const page = {
    id: 'p1', w: 595, h: 842, erase: [], deleted: [],
    blocks: [
      { id: 'c1', _scanCutout: true, _scanOrigin: { x: 10, y: 20, w: 50, h: 40, unpunched: true }, x: 10, y: 20, bw: 50, bh: 40, parts: [] },
      { id: 'c2', _scanCutout: true, _scanOrigin: { x: 80, y: 20, w: 50, h: 40, unpunched: true }, x: 80, y: 20, bw: 50, bh: 40, parts: [] },
    ],
  };
  const state = { pushHole: () => {} };
  assert.equal(punchScanOriginIfNeeded(page, page.blocks[0], state), true);
  assert.equal(page.erase.length, 1);
  assert.equal(page.blocks[0]._scanOrigin, undefined);

  // c2 was never mutated/punched -> cleanup removes c2 when deselected
  const removed = cleanupTransientScanSelections(page, new Set(['c1']));
  assert.equal(removed, true);
  assert.equal(page.blocks.length, 1);
  assert.equal(page.blocks[0].id, 'c1');
});

test('photoOps.fitBack: does not collapse table/block to tiny scale when touching neighbor', () => {
  const neighbor = { id: 'n1', kind: 'text', x: 40, y: 40, bw: 515, bh: 40, s: 1, free: false, parts: [] };
  const tbl = { id: 't1', kind: 'group', x: 40, y: 82, bw: 500, bh: 220, s: 1, free: false, parts: [] };
  const page = { id: 'p1', w: 595, h: 842, blocks: [neighbor, tbl] };
  fitBack(page, tbl, 1);
  assert.ok(tbl.s >= 0.75, `expected scale >= 0.75, got ${tbl.s}`);
});

test('storyConvert.resolveVerticalTextOverlaps: separates same-row and stacked overlaps', () => {
  const entries = [
    { enc: null, group: { b: { x0: 40, y0: 100, x1: 180, y1: 116 } }, block: { x: 40, y: 100, bw: 140, bh: 18, rot: 0 } },
    { enc: null, group: { b: { x0: 150, y0: 101, x1: 280, y1: 117 } }, block: { x: 150, y: 101, bw: 130, bh: 18, rot: 0 } },
    { enc: null, group: { b: { x0: 40, y0: 115, x1: 180, y1: 132 } }, block: { x: 40, y: 114, bw: 140, bh: 18, rot: 0 } },
  ];
  resolveVerticalTextOverlaps(entries, 842, 595);
  assert.ok(entries[1].block.x >= entries[0].block.x + entries[0].block.bw, 'same-row blocks should not overlap horizontally');
  assert.ok(entries[2].block.y >= entries[0].block.y + entries[0].block.bh, 'lower block should be pushed below upper block');
});

test('storyHelpers.canMergeLines: does not merge lines with distinct left vector arrows', () => {
  const mkLine = (y, text) => ({ text, b: { x0: 60, y0: y, x1: 220, y1: y + 12 } });
  const A = { lines: [mkLine(100, 'First item')], size: 11, angle: 0, rgb: [0, 0, 0] };
  const B = { lines: [mkLine(116, 'Second item')], size: 11, angle: 0, rgb: [0, 0, 0] };
  const gfx = {
    paths: [
      { x0: 40, y0: 102, x1: 52, y1: 110 },
      { x0: 40, y0: 118, x1: 52, y1: 126 },
    ],
  };
  assert.equal(canMergeLines(A, B, gfx), false);
});

test('aeRowSync.adjustEnclosureAndSibs: pushes colliding text directly below even if rowGrow is 0', () => {
  const tallSib = { x: 300, y: 100, w: 100, h: 60 };
  const edited = { x: 40, y: 100, w: 160, h: 42 };
  const below = { x: 50, y: 126, w: 140, h: 18 };
  const objs = [edited, tallSib, below];
  const { adjustEnclosureAndSibs } = setupAeRowSync({
    objs, isUnit: () => false, scaleOf: () => 1, place: () => {}, render: () => {},
  });
  adjustEnclosureAndSibs(edited, 100, 20, 120);
  assert.ok(below.y >= edited.y + edited.h + 2, `expected below.y >= ${edited.y + edited.h + 2}, got ${below.y}`);
});

test('pageDigitize: splits inline A: ... B: ... speaker turns into separate lines/paragraphs', () => {
  const words = [
    { text: 'Ali:', bbox: { x0: 40, y0: 100, x1: 62, y1: 112 }, bboxPx: { x0: 40, y0: 100, x1: 62, y1: 112 }, xHeight: 8, conf: 95 },
    { text: 'Hello', bbox: { x0: 66, y0: 100, x1: 95, y1: 112 }, bboxPx: { x0: 66, y0: 100, x1: 95, y1: 112 }, xHeight: 8, conf: 95 },
    { text: 'Veli:', bbox: { x0: 104, y0: 100, x1: 132, y1: 112 }, bboxPx: { x0: 104, y0: 100, x1: 132, y1: 112 }, xHeight: 8, conf: 95 },
    { text: 'Hi!', bbox: { x0: 136, y0: 100, x1: 155, y1: 112 }, bboxPx: { x0: 136, y0: 100, x1: 155, y1: 112 }, xHeight: 8, conf: 95 },
  ];
  const img = { data: new Uint8ClampedArray(300 * 200 * 4).fill(255), width: 300, height: 200 };
  const lines = reconstructLines(words, img, null);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, 'Ali: Hello');
  assert.equal(lines[1].text, 'Veli: Hi!');

  const segBlocks = [{
    bbox: { x0: 40, y0: 100, x1: 200, y1: 130 },
    lines: lines.map((l, i) => ({
      ...l,
      bbox: { x0: 40, y0: 100 + i * 15, x1: 160, y1: 112 + i * 15 },
      words: l.words.map((w) => ({ ...w, bboxPx: w.bbox })),
      sz: { size: 12 },
      look: { ink: [0, 0, 0], dominant: [255, 255, 255], bold: false, flat: true },
    })),
  }];
  const { blocks } = buildDigitizedBlocks(segBlocks, {
    px: 1, rect: { x: 0, y: 0, w: 595, h: 842 }, dictSet: new Set(['hello', 'hi']),
  });
  assert.ok(blocks.length >= 1);
  const paraCount = blocks.reduce((n, b) => n + b.paras.length, 0);
  assert.ok(paraCount >= 2, `expected >= 2 paragraphs, got ${paraCount}`);
});

test('StoryQueue.prioritizePage & Controller._pruneImages: queue prioritization and image pruning work safely', () => {
  const pages = [
    { id: 'pg1', storyPending: true, blocks: [{ kind: 'inserted', inserted: { type: 'image', imgId: 'keep1' } }] },
    { id: 'pg2', storyPending: true, blocks: [{ kind: 'inserted', inserted: { type: 'image', imgId: 'drop2' } }] },
  ];
  const state = {
    pages,
    history: { stack: [], push(e) { this.stack.push(e); } },
    dirty: false,
    pageById: (id) => pages.find((p) => p.id === id) || null,
  };
  const q = new StoryQueue({ session: state }); // the app's real field
  q.running = true;
  q.queue = ['pg1'];
  assert.equal(q.prioritizePage('pg2'), true);
  assert.equal(q.queue[0], 'pg2');

  useImageStore(new ImageStore());
  const k1 = putImage('data:image/png;base64,AAA');
  const d2 = putImage('data:image/png;base64,BBB');
  pages[0].blocks[0].inserted.imgId = k1;
  pages[1].blocks[0].inserted.imgId = d2;

  const ctrl = new Controller(state, { emit() {} });
  assert.equal(ctrl.deletePage('pg2'), true);
  assert.ok(imageStore().get(k1));
  // d2 is still in history.before so undo works, clearing history prunes d2
  assert.ok(imageStore().get(d2));
  state.history.stack.length = 0;
  ctrl._pruneImages();
  assert.equal(imageStore().get(d2), '');
});

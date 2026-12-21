import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CROP_SHAPES, cropShapeToSvgPath } from '../src/engines/image/maskCrop.js';
import { isCropTool, captureCropTarget } from '../src/ui/workspace/cropToolbar.js';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import { blockMenuItems } from '../src/ui/workspace/contextMenu.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('CROP_SHAPES removes ellipse, keeps 8 balanced shapes with speech bubble, and circle stretches smoothly', () => {
  assert.equal(CROP_SHAPES.length, 8);
  assert.ok(!CROP_SHAPES.includes('ellipse'), 'ellipse removed from CROP_SHAPES');
  assert.ok(CROP_SHAPES.includes('circle'), 'circle kept');
  assert.ok(CROP_SHAPES.includes('speech'), 'speech bubble added as 8th shape');

  // Speech bubble produces a valid closed SVG path
  const sp = cropShapeToSvgPath('speech', { x: 10, y: 20, w: 120, h: 80 });
  assert.ok(sp.startsWith('M ') && sp.endsWith(' Z'), 'speech bubble path is valid closed SVG path');
  assert.ok(sp.includes('100'), 'speech bubble tail reaches bottom of box (20 + 80 = 100)');

  // Circle stretches into an oval when w !== h (side handle drag), while staying a perfect circle when w === h
  const oval = cropShapeToSvgPath('circle', { x: 0, y: 0, w: 200, h: 100 });
  assert.ok(oval.startsWith('M 200 50'), 'circle spans full horizontal width (rx = w/2) for oval stretch');
  assert.ok(oval.includes(' 100 100 '), 'circle spans full vertical height (ry = h/2)');

  // Legacy saved 'ellipse' still renders safely without crashing
  const legacy = cropShapeToSvgPath('ellipse', { x: 0, y: 0, w: 200, h: 100 });
  assert.equal(legacy, oval);
});

test('Ribbon and right-click contextMenu launch Classic Crop directly with no submenu', () => {
  const blocksGroup = RIBBON.find((g) => g.id === 'blocks');
  const cropBtn = blocksGroup.items.find((it) => it.icon === 'crop');
  assert.equal(cropBtn.cmd, 'tool:crop', 'Ribbon crop button triggers tool:crop directly');
  assert.ok(!cropBtn.menu, 'Ribbon crop button has no dropdown menu caret');

  const b1 = { id: 'b1', x: 10, y: 10, bw: 100, bh: 40, s: 1, parts: [] };
  const pg = { id: 'p1', w: 595, h: 842, blocks: [b1] };
  const app = {
    session: { pages: [pg], selection: { pageId: pg.id, ids: new Set(['b1']) } },
    selBlocks: () => [b1],
    cmdState: () => ({ enabled: true }),
  };
  const items = blockMenuItems(app, pg, true, { canPaste: false });
  const cropItem = items.find((x) => x && x.cmd === 'ctxCrop');
  assert.ok(cropItem, 'ctxCrop present in right-click menu');
  assert.equal(cropItem.sub, undefined, 'ctxCrop has no nested submenu');
});

test('cropToolbar preserves active block target across Classic / Freehand / Shape mode switches', () => {
  assert.equal(isCropTool('crop'), true);
  assert.equal(isCropTool('lassoCrop'), true);
  assert.equal(isCropTool('shapeCrop'), true);
  assert.equal(isCropTool('select'), false);
  assert.equal(isCropTool('split'), false);

  // Active Classic Crop target captured cleanly
  const mockApp1 = {
    workspace: { views: new Map([['p1', { page: { id: 'p1' }, crop: { st: { id: 'b7' } }, freeCrop: { st: null } }]]) },
    session: { selection: { pageId: null, ids: new Set() } },
  };
  assert.deepEqual(captureCropTarget(mockApp1), { pageId: 'p1', id: 'b7' });

  // Fallback to remembered _cropTarget when switching from Lasso -> Shape before drawing
  const mockApp2 = {
    _cropTarget: { pageId: 'p2', id: 'b3' },
    workspace: { views: new Map([['p2', { page: { id: 'p2' }, crop: { st: null }, freeCrop: { st: null } }]]) },
    session: { selection: { pageId: null, ids: new Set() } },
  };
  assert.deepEqual(captureCropTarget(mockApp2), { pageId: 'p2', id: 'b3' });

  // main.js wires showCropToolbar / hideCropToolbar cleanly
  const mainSrc = readSrc('src/main.js');
  assert.ok(mainSrc.includes('showCropToolbar(this)') && mainSrc.includes('hideCropToolbar()'));
  assert.ok(!mainSrc.includes('openCropRibbonMenu'), 'ribbon crop popover no longer invoked by main.js');
});

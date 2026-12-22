import test from 'node:test';
import assert from 'node:assert/strict';
import { BOX_SHAPES, isCustomSvgShape, buildBoxShapeCommands, shapeToSvgPath, shapeToPdfOps } from '../src/model/boxShapes.js';
import { boxOps } from '../src/engines/export/boxOps.js';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';

test('BOX_SHAPES generate valid SVG paths and PDF vector ops for all templates', async () => {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const env = { doc };
  for (const shape of BOX_SHAPES) {
    const { cmds, extras } = buildBoxShapeCommands({ x: 10, y: 20, w: 120, h: 44, r: 6 }, shape);
    const svg = shapeToSvgPath(cmds);
    const pdf = shapeToPdfOps(cmds);
    assert.ok(svg.startsWith('M ') && svg.endsWith('Z'), `${shape} SVG path closes cleanly`);
    assert.ok(pdf.includes(' m ') && pdf.endsWith(' h'), `${shape} PDF path closes cleanly`);
    if (shape === 'thought') {
      assert.equal(extras.length, 2, 'thought bubble emits 2 trailing cloud circles');
    }
    const extraGs = new Map();
    const ops = boxOps(env, extraGs, { x: 10, y: 20, w: 120, h: 44, r: 6 }, {
      shape, fc: '#ffffff', fo: 0.9, bc: '#1e293b', bw: 1.5, bo: 1,
    });
    assert.ok(ops.some((op) => op.includes(' rg ') && op.includes(' f Q')), `${shape} emits fill PDF ops`);
    assert.ok(ops.some((op) => op.includes(' RG ') && op.includes(' S Q')), `${shape} emits stroke PDF ops`);
    assert.equal(isCustomSvgShape(shape), !['sharp', 'round', 'pill'].includes(shape));
  }
});

test('speech bubble tail proportions stay bounded when height grows from 1 line to 6 lines', () => {
  const shortB = buildBoxShapeCommands({ x: 0, y: 0, w: 140, h: 24 }, 'bubble-bl');
  const tallB = buildBoxShapeCommands({ x: 0, y: 0, w: 140, h: 180 }, 'bubble-bl');
  assert.ok(shortB.viewPad.b >= 9 && shortB.viewPad.b <= 18);
  assert.ok(tallB.viewPad.b >= 12 && tallB.viewPad.b <= 18, 'tail overflow stays capped when bubble expands vertically');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { pageObjects, planPieces } from '../src/engines/story/storyPieces.js';

// fix42: a locked diagram keeps its drawing as one picture piece, but owns no
// text: its labels are live text on top like every other visible run.
test('locked diagram: inner graphics stay one piece, its labels stay live text', () => {
  const itemA = { kind: 'path', fill: true, bbox: { x0: 20, y0: 20, x1: 80, y1: 80 }, cmds: [] };
  const itemB = { kind: 'path', fill: true, bbox: { x0: 30, y0: 30, x1: 40, y1: 40 }, cmds: [] };
  const an = {
    M: [1, 0, 0, 1, 0, 0],
    geo: { width: 595, height: 842 },
    atoms: { gfx: [{ kind: 'path', fill: true, item: itemA, b: { x0: 20, y0: 20, x1: 80, y1: 80 }, area: 3600 },
      { kind: 'path', fill: true, item: itemB, b: { x0: 30, y0: 30, x1: 40, y1: 40 }, area: 100 }] },
    interp: { items: [itemA, itemB], glyphs: [] },
    seg: { blocks: [{ id: 'd', kind: 'graphic', _diagram: true, _diagramLocked: true, x: 10, y: 10, bw: 90, bh: 90,
      parts: [{ src: { x: 10, y: 10, w: 90, h: 90 }, diagram: true, keep: [0, 1], keepG: [1] }] }], textAtoms: [] },
  };
  const plan = planPieces(an, pageObjects(an, 595, 842), { pageW: 595, pageH: 842 });
  assert.equal(plan.base.groups.length, 1, 'the diagram drawing is one element');
  assert.deepEqual(plan.base.groups[0].sort(), [0, 1]);
  assert.ok(!('skipGlyphs' in plan), 'the plan owns no glyphs: diagram labels are extracted as live text');
});

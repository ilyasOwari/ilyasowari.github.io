import test from 'node:test';
import assert from 'node:assert/strict';
import { hasLaterOverlappingFill, decomposeBlocks } from '../src/core/areaObjects.js';

test('hasLaterOverlappingFill blocks splitting a backdrop band painted before an overlapping inner white panel', () => {
  const outer = { i: 16, g: { kind: 'path', fill: true, stroke: false, area: 58521, b: { x0: 36, y0: 84, x1: 279, y1: 325 } } };
  const bottomBand = { i: 17, g: { kind: 'path', fill: true, stroke: false, area: 9548, b: { x0: 35, y0: 286, x1: 279, y1: 325 } } };
  const whitePanel = { i: 18, g: { kind: 'path', fill: true, stroke: false, area: 44590, b: { x0: 52, y0: 100, x1: 264, y1: 311 } } };
  const rest = [outer, bottomBand, whitePanel];

  // bottomBand (i=17) is overlapped by later whitePanel (i=18) which stays outside insetSet
  assert.equal(hasLaterOverlappingFill(bottomBand, rest), true);
  // whitePanel (i=18) has no later overlapping fill
  assert.equal(hasLaterOverlappingFill(whitePanel, rest), false);
});

test('hasLaterOverlappingFill allows splitting a true foreground inset panel with only smaller contained details', () => {
  const outer = { i: 10, g: { kind: 'path', fill: true, stroke: false, area: 60000, b: { x0: 20, y0: 20, x1: 320, y1: 220 } } };
  const insetBox = { i: 15, g: { kind: 'path', fill: true, stroke: false, area: 14000, b: { x0: 40, y0: 130, x1: 300, y1: 184 } } };
  const innerTag = { i: 16, g: { kind: 'path', fill: true, stroke: false, area: 400, b: { x0: 48, y0: 138, x1: 88, y1: 148 } } };
  const rest = [outer, insetBox, innerTag];

  // innerTag is contained inside insetBox and moves with insetSet, so insetBox is safe to split
  assert.equal(hasLaterOverlappingFill(insetBox, rest), false);
});

test('decomposeBlocks keeps outer frame, bottom band, and overlapping later inner white panel in one paint-ordered unit', () => {
  const gfx = [];
  for (let i = 0; i < 14; i++) gfx.push({ kind: 'path', fill: false, stroke: false, area: 1, b: { x0: 0, y0: 0, x1: 1, y1: 1 } });
  gfx[14] = { kind: 'path', fill: true, stroke: false, area: 58351, b: { x0: 36, y0: 84, x1: 279, y1: 325 } };
  gfx[15] = { kind: 'path', fill: true, stroke: false, area: 58521, b: { x0: 36, y0: 84, x1: 279, y1: 325 } };
  gfx[16] = { kind: 'path', fill: true, stroke: false, area: 9548, b: { x0: 35, y0: 286, x1: 279, y1: 325 } };
  gfx[17] = { kind: 'path', fill: true, stroke: false, area: 44590, b: { x0: 52, y0: 100, x1: 264, y1: 311 } };

  const glyphs = [
    { idx: 0, uni: 'H', space: false, invisible: false, size: 11, b: { x0: 60, y0: 200, x1: 68, y1: 211 } },
    { idx: 1, uni: 'i', space: false, invisible: false, size: 11, b: { x0: 69, y0: 200, x1: 73, y1: 211 } },
    { idx: 2, uni: 'O', space: false, invisible: false, size: 11, b: { x0: 60, y0: 290, x1: 68, y1: 301 } },
    { idx: 3, uni: 'K', space: false, invisible: false, size: 11, b: { x0: 69, y0: 290, x1: 77, y1: 301 } },
  ];
  const lines = [
    { b: { x0: 60, y0: 200, x1: 73, y1: 211 }, size: 11, text: 'Hi', glyphs: [glyphs[0], glyphs[1]] },
    { b: { x0: 60, y0: 290, x1: 77, y1: 301 }, size: 11, text: 'OK', glyphs: [glyphs[2], glyphs[3]] },
  ];

  const an = { atoms: { gfx, lines, glyphs }, seg: { textAtoms: [], containers: [] }, bgItemSet: new Set(), links: [] };
  const block = {
    id: 'b1', kind: 'group', x: 35, y: 84, s: 1, bw: 244, bh: 241,
    parts: [{ kind: 'src', src: { x: 35, y: 84, w: 244, h: 241 }, dx: 0, dy: 0, dw: 244, dh: 241, sc: 1 }],
  };
  const page = { id: 'p1', srcIndex: 0, blocks: [block] };
  const session = { ensurePage() {}, analysis() { return an; } };

  const res = decomposeBlocks(session, page, ['b1']);
  const gfxObjs = res.objects.filter((o) => o.type === 'bg' || o.type === 'deco');
  assert.equal(gfxObjs.length, 1, 'bottom band must stay unified with outer frame and later inner white panel');
  assert.deepEqual(gfxObjs[0].keep, [14, 15, 16, 17]);
});

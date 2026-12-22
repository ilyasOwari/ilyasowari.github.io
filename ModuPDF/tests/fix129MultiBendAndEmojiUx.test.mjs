// fix129: multi-bend curved arrow, removal of the per-drag resize cap, standalone emoji 36 pt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';
import { createDefaultShape, fitLineShapeBlock, shapePointsInPage, quadMidpoint } from '../src/engines/shapes/shapeGeom.js';
import {
  isMultiBendArrow, curvedArrowCubics, curvedArrowShaftCubics, curvedArrowEndAngle,
  cubicsToSvgPath, curvedArrowBendHandles, insertBendAt, removeBendAt, evalCubic, catmullRomCubics,
} from '../src/engines/shapes/shapeCurve.js';
import { shapeLocalPdfOps } from '../src/engines/shapes/shapePdf.js';
import { addCurvedArrowBend, removeCurvedArrowBend } from '../src/ui/workspace/shapeBendActions.js';
import { planResize, planMultiResize } from '../src/model/clamp.js';
import { STANDALONE_EMOJI_PT, shouldStartStandaloneEmoji } from '../src/ui/modals/ae/standaloneEmojiSize.js';

const mkArrow = () => {
  const d = createDefaultShape('curvedArrow');
  return { id: 'a1', kind: 'inserted', x: 100, y: 100, s: 1, bw: d.bw, bh: d.bh, parts: [], free: true, inserted: JSON.parse(JSON.stringify(d.inserted)) };
};
const mkApp = () => ({ controller: { commit: (page, _k, fn) => fn(page) } });
const countC = (ops) => (ops.join(' ').match(/ c(?= |$)/g) || []).length;

test('fix129: legacy single-bend curved arrow stays quadratic-compatible (1 bend handle at the quadratic midpoint)', () => {
  const b = mkArrow();
  assert.equal(isMultiBendArrow(b.inserted), false);
  const hs = curvedArrowBendHandles(b.inserted, b.bw, b.bh);
  assert.equal(hs.length, 1);
  const mid = quadMidpoint(b.inserted.p1, b.inserted.cp, b.inserted.p2);
  assert.ok(Math.hypot(hs[0].x - mid.x, hs[0].y - mid.y) < 1e-9);
  const ops = shapeLocalPdfOps(b.inserted, b.bw, b.bh);
  assert.equal(countC(ops), 1, 'legacy arrow keeps one native cubic');
  assert.ok(!ops.join(' ').includes('Do'), 'no raster image XObject');
});

for (const n of [3, 15]) {
  test('fix129: multi-bend curved arrow with ' + n + ' bends -> ' + (n + 1) + ' cubic segments, SVG C + native PDF c, no raster', () => {
    const b = mkArrow();
    const bends = [];
    for (let i = 0; i < n; i++) bends.push({ x: 20 + i * (130 / n), y: i % 2 ? 60 : 14 });
    b.inserted.bends = bends;
    assert.equal(isMultiBendArrow(b.inserted), true);
    const segs = curvedArrowCubics(b.inserted, b.bw, b.bh);
    assert.equal(segs.length, n + 1);
    // spline passes through every bend waypoint
    bends.forEach((bp, i) => {
      const e = segs[i].p3;
      assert.ok(Math.hypot(e.x - bp.x, e.y - bp.y) < 1e-9, 'passes through bend ' + i);
    });
    const svg = cubicsToSvgPath(curvedArrowShaftCubics(b.inserted, b.bw, b.bh, 2));
    assert.equal((svg.match(/ C /g) || []).length >= n, true, 'SVG path uses cubic C commands');
    assert.ok(!/ Q /.test(svg));
    const ops = shapeLocalPdfOps(b.inserted, b.bw, b.bh);
    const joined = ops.join('\n');
    assert.ok(countC(ops) >= n, 'native PDF cubic c operators: ' + countC(ops));
    assert.ok(!/\bDo\b/.test(joined) && !/BI\b/.test(joined), 'zero rasterization');
    assert.equal(curvedArrowBendHandles(b.inserted, b.bw, b.bh).length, n);
  });
}

test('fix129: arrowhead follows the final segment end tangent', () => {
  const b = mkArrow();
  // last bend straight below p2 -> tangent points straight down (+90deg in y-down coords)
  b.inserted.bends = [{ x: 40, y: 20 }, { x: b.inserted.p2.x, y: b.inserted.p2.y - 30 }];
  const ang = curvedArrowEndAngle(b.inserted, b.bw, b.bh);
  assert.ok(Math.abs(ang - Math.PI / 2) < 1e-6, 'angle ' + ang);
  b.inserted.bends = [{ x: 40, y: 20 }, { x: b.inserted.p2.x - 30, y: b.inserted.p2.y }];
  const ang2 = curvedArrowEndAngle(b.inserted, b.bw, b.bh);
  assert.ok(Math.abs(ang2) < 1e-6, 'angle ' + ang2);
  const segs = catmullRomCubics([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }]);
  assert.equal(segs.length, 2);
  const m = evalCubic(segs[0], 1);
  assert.ok(Math.hypot(m.x - 10, m.y - 10) < 1e-9);
});

test('fix129: add bend (button / double-click) and remove bend down to minimum 1 (back to legacy cp)', () => {
  const page = { id: 'p', w: 595, h: 842, blocks: [] };
  const b = mkArrow();
  page.blocks.push(b);
  const app = mkApp();
  assert.equal(addCurvedArrowBend(app, page, 'a1', null), true);
  assert.equal(isMultiBendArrow(b.inserted), true, 'first add makes 2 bends');
  assert.equal(b.inserted.bends.length, 2);
  for (let i = 0; i < 4; i++) addCurvedArrowBend(app, page, 'a1', null);
  assert.equal(b.inserted.bends.length, 6);
  // block box contains all bends
  for (const q of b.inserted.bends) assert.ok(q.x >= 0 && q.y >= 0 && q.x <= b.bw && q.y <= b.bh);
  assert.equal(b.s, 1);
  const pts = shapePointsInPage(b);
  assert.equal(pts.bends.length, 6);
  // double-click on the stroke: page point on the curve
  const before = b.inserted.bends.length;
  const onCurve = { x: b.x + b.inserted.bends[0].x, y: b.y + b.inserted.bends[0].y };
  assert.equal(addCurvedArrowBend(app, page, 'a1', onCurve), true);
  assert.equal(b.inserted.bends.length, before + 1);
  // far away click is ignored
  assert.equal(addCurvedArrowBend(app, page, 'a1', { x: b.x + b.bw + 200, y: b.y + b.bh + 200 }), false);
  while (b.inserted.bends && b.inserted.bends.length > 2) removeCurvedArrowBend(app, page, 'a1', 0);
  assert.equal(removeCurvedArrowBend(app, page, 'a1', 0), true);
  assert.equal(isMultiBendArrow(b.inserted), false, 'back to single bend');
  assert.equal(b.inserted.bends, undefined);
  assert.ok(b.inserted.cp && Number.isFinite(b.inserted.cp.x));
  assert.equal(removeCurvedArrowBend(app, page, 'a1', 0), false, 'cannot go below 1 bend');
});

test('fix129: insertBendAt / removeBendAt pure helpers', () => {
  const d = createDefaultShape('curvedArrow');
  const two = insertBendAt(d.inserted, d.bw, d.bh, null);
  assert.equal(two.length, 2);
  const ins = { ...d.inserted, bends: two };
  const r = removeBendAt(ins, d.bw, d.bh, 1);
  assert.equal(r.bends, null);
  assert.ok(r.cp);
});

test('fix129: fitLineShapeBlock keeps multi bends when endpoints move', () => {
  const b = mkArrow();
  b.inserted.bends = [{ x: 50, y: 20 }, { x: 110, y: 50 }];
  fitLineShapeBlock(b, { x: 90, y: 150 }, { x: 300, y: 150 }, null, [{ x: 150, y: 110 }, { x: 220, y: 170 }]);
  assert.equal(b.inserted.bends.length, 2);
  assert.equal(b.s, 1);
  for (const q of [b.inserted.p1, b.inserted.p2, ...b.inserted.bends]) assert.ok(q.x >= 0 && q.y >= 0 && q.x <= b.bw && q.y <= b.bh);
});

const blk = (id, x, y, w, h) => ({ id, kind: 'group', x, y, s: 1, bw: w, bh: h, parts: [{ id: id + 'p', kind: 'image', dx: 0, dy: 0, dw: w, dh: h, sc: 1 }] });

test('fix129: planResize scales a 15x15 pt block more than 15x in one drag (old 6x cap removed)', () => {
  const page = { w: 595, h: 842, blocks: [blk('e', 100, 100, 15, 15)] };
  const plan = planResize(page, 'e', 25, 'se');
  assert.ok(plan.f > 15, 'factor ' + plan.f);
  assert.ok(plan.w <= 595 && plan.h <= 842);
  const big = planResize(page, 'e', 1000, 'se');
  assert.ok(big.w <= 595 + 1e-6 && big.h <= 842 + 1e-6, 'still bounded by the page');
  const src = fs.readFileSync(new URL('../src/model/clamp.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.min\(k, 6\)/.test(src) && !/Math\.min\(k, 5\)/.test(src));
});

test('fix129: planMultiResize scales tiny blocks more than 15x in one drag (old 5x cap removed)', () => {
  const page = { w: 595, h: 842, blocks: [blk('e1', 10, 10, 15, 15), blk('e2', 30, 10, 15, 15)] };
  const plan = planMultiResize(page, ['e1', 'e2'], 20, 'se');
  assert.ok(plan.f > 15, 'factor ' + plan.f);
});

test('fix129: standalone emoji in an empty text box starts at 36 pt; inline emoji keeps size', () => {
  assert.equal(STANDALONE_EMOJI_PT, 36);
  assert.equal(shouldStartStandaloneEmoji('emoji', ''), true);
  assert.equal(shouldStartStandaloneEmoji('emoji', ' \n\u00a0'), true);
  assert.equal(shouldStartStandaloneEmoji('emoji', 'Merhaba'), false);
  assert.equal(shouldStartStandaloneEmoji('emoji', '😀'), false, 'second emoji keeps size');
  assert.equal(shouldStartStandaloneEmoji('symbol', ''), false, 'symbols unchanged');
  const tb = fs.readFileSync(new URL('../src/ui/modals/ae/aeToolbar.js', import.meta.url), 'utf8');
  assert.ok(tb.includes('shouldStartStandaloneEmoji(kind,'));
  assert.ok(tb.includes('ed.applyStyle({ setSize: STANDALONE_EMOJI_PT }, ed.wholeRange())'));
});

test('fix129: i18n + Büküm / + Bend keys exist 1:1 and bend handles reuse .shape-pt-handle', () => {
  assert.equal(tr.shapeAddBend, '+ Büküm');
  assert.equal(en.shapeAddBend, '+ Bend');
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
  const svg = fs.readFileSync(new URL('../src/ui/workspace/shapeSvg.js', import.meta.url), 'utf8');
  assert.ok(svg.includes("class: 'shape-pt-handle' + (kind === 'cp' ? ' is-cp' : '')"));
  const css = fs.readFileSync(new URL('../src/styles/blocks.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.shape-pt-handle::after { content: \'\'; position: absolute; inset: -6px;'));
});

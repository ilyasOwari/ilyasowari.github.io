// Frames / rules / underlines of a stretched box are redrawn as vectors that
// follow the new geometry (never cut away, thickness and dash kept).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, pushGraphicsState, popGraphicsState, setDashPattern, setLineWidth, moveTo, lineTo, stroke, setStrokingRgbColor } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { lineOf, vecRuleIdx, sliceMaps, lineOps, vecRuleOps, partStretched } from '../src/engines/export/vecRules.js';
import { partSlices } from '../src/engines/export/partBuilder.js';

async function fixture() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  // a solid blue rule (thin filled bar), a dashed frame side and a dotted bottom line
  page.drawRectangle({ x: 40, y: 250, width: 300, height: 1, color: { type: 'RGB', red: 0.1, green: 0.2, blue: 0.4 } });
  page.pushOperators(pushGraphicsState(), setStrokingRgbColor(0.7, 0.75, 0.8), setLineWidth(0.5), setDashPattern([1.5, 0.5], 0), moveTo(40, 100), lineTo(340, 100), stroke(), moveTo(40, 100), lineTo(40, 240), stroke(), popGraphicsState());
  page.drawRectangle({ x: 60, y: 140, width: 80, height: 40, borderColor: { type: 'RGB', red: 1, green: 0, blue: 0 }, borderWidth: 1 });
  page.drawRectangle({ x: 200, y: 140, width: 80, height: 40, color: { type: 'RGB', red: 0, green: 1, blue: 0 } });
  return doc.save();
}
async function atoms() {
  const { doc } = await loadPdfLib(await fixture());
  return analyzePage(doc, 0, new FontCache(doc.context));
}

test('lines, dashed strokes and stroked rectangles are recognised; filled boxes are not', async () => {
  const an = await atoms();
  const ls = an.atoms.gfx.map((g) => lineOf(g));
  const rule = ls.find((l) => l && l.fill && l.dir === 'h');
  assert.ok(rule, 'filled rule');
  assert.ok(Math.abs(rule.t - 1) < 0.2 && rule.b - rule.a > 299);
  const dashed = ls.filter((l) => l && l.stroke && l.dash);
  assert.equal(dashed.length, 2, 'two dashed strokes');
  assert.deepEqual(dashed[0].dash.arr.map((v) => +v.toFixed(2)), [1.5, 0.5]);
  assert.ok(dashed.some((l) => l.dir === 'h') && dashed.some((l) => l.dir === 'v'));
  const frame = ls.find((l) => l && l.dir === 'r');
  assert.ok(frame && Math.abs(frame.x1 - frame.x0 - 80) < 0.6 && Math.abs(frame.y1 - frame.y0 - 40) < 0.6);
  const filled = an.atoms.gfx.findIndex((g) => g.b.x0 > 190 && g.b.x0 < 210);
  assert.equal(lineOf(an.atoms.gfx[filled]), null, 'filled box stays artwork');
});

test('only stretched object parts redraw their lines as vectors', async () => {
  const an = await atoms();
  const keep = an.atoms.gfx.map((_, i) => i);
  const src = { x: 30, y: 40, w: 330, h: 230 };
  assert.equal(partStretched({ obj: 'deco', src, keep }), false);
  assert.deepEqual(vecRuleIdx(an, { obj: 'deco', src, keep }), []);
  const grown = { obj: 'deco', src, keep, edit: { delta: 20, oldBottom: 150 } };
  assert.equal(partStretched(grown), true);
  assert.equal(vecRuleIdx(an, grown).length, 4);
});

test('lines follow the new geometry: grow with the box, keep their thickness', async () => {
  const an = await atoms();
  const keep = an.atoms.gfx.map((_, i) => i);
  const src = { x: 30, y: 40, w: 330, h: 230 };
  const part = { obj: 'deco', src, keep, edit: { delta: 20, deltaX: 30, oldBottom: 150, cutX: 200 } };
  const { mx, my } = sliceMaps(partSlices(part));
  // above the cut nothing moves; below it everything moves down by the delta
  assert.ok(Math.abs(my(50) - 50) < 0.01);
  assert.ok(Math.abs(my(250) - 270) < 0.01);
  assert.ok(Math.abs(mx(340) - 370) < 0.01);
  const ops = vecRuleOps(an, part, partSlices(part)).join('\n');
  assert.match(ops, /\[1\.5 0\.5\] 0 d/, 'dash kept');
  // the bottom dashed line (UI y = 200) moved down 20 and got 30 wider
  assert.match(ops, /40 220 m 370 220 l S Q/);
  // the blue rule (UI y 49..50) stays put, but grows to the right
  assert.match(ops, /40 49 330 1 re f Q/);
  // the red frame is crossed by the cut: it grows by the delta, same 1pt border
  assert.match(ops, /1 0 0 RG 1 w 0 J 60 120 80 60 re S Q/);
});

test('a cropped gap never swallows a line: it snaps to where the content resumes', () => {
  const { my } = sliceMaps([{ sx: 0, sw: 100, sy: 0, sh: 50, dx: 0, dy: 0 }, { sx: 0, sw: 100, sy: 70, sh: 30, dx: 0, dy: -20 }]);
  assert.equal(my(60), 50);
  assert.equal(my(99), 79);
  const L = { dir: 'h', a: 10, b: 90, c: 60, t: 1, fill: [0, 0, 0], cap: 0, dash: null };
  assert.match(lineOps(L, (v) => v, my), /10 49\.5 80 1 re f Q/);
});

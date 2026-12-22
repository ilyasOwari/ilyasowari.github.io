// fix135: "Şekiller" property bar redesign (Öneri 4) — quick colors + rainbow picker, 1-10 px stepper,
// fill only on closed shapes, scrubbable / typeable opacity, no trash button, + Büküm kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';
import { clampStrokeWidth, clampOpacity, createDefaultShape } from '../src/engines/shapes/shapeGeom.js';
import { shapeLocalPdfOps } from '../src/engines/shapes/shapePdf.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const bar = read('../src/ui/workspace/shapePropsBar.js');
const css = read('../src/styles/blocks.css');

test('fix135: stroke width cap raised from 6 to 10 px (model clamp shared by stage + PDF export)', () => {
  assert.equal(clampStrokeWidth(10), 10);
  assert.equal(clampStrokeWidth(12), 10);
  assert.equal(clampStrokeWidth(7), 7);
  assert.equal(clampStrokeWidth(0.2), 1);
  const d = createDefaultShape('rect');
  const ops10 = shapeLocalPdfOps({ ...d.inserted, strokeWidth: 10 }, d.bw, d.bh).join(' ');
  assert.match(ops10, /\b10 w\b/, 'PDF export writes a 10 w line width');
  const ops12 = shapeLocalPdfOps({ ...d.inserted, strokeWidth: 12 }, d.bw, d.bh).join(' ');
  assert.match(ops12, /\b10 w\b/, 'PDF export clamps above 10');
  for (const rel of ['../src/ui/workspace/shapeSvg.js', '../src/engines/shapes/shapePdf.js']) {
    assert.ok(read(rel).includes('clampStrokeWidth'), rel + ' uses the shared clamp');
  }
});

test('fix135: Kenarlık has 3 quick dots (black, blue, red) + rainbow custom picker', () => {
  assert.ok(bar.includes("const QUICK_STROKES = ['#000000', '#2563eb', '#dc2626'];"));
  assert.ok(bar.includes("'data-testid': 'spb-stroke-custom'"));
  assert.ok(bar.includes("'data-testid': 'spb-stroke-color'"));
  assert.ok(bar.includes("'data-testid': 'spb-stroke-none'"), 'fix136: Kenarlıksız button restored for closed shapes');
  assert.ok(bar.includes('this.strokeNoneBtn.hidden = !closed;'), 'Kenarlıksız hidden on line/arrow shapes');
  assert.ok(css.includes('conic-gradient(from 0deg, #ff3b30, #ff9500, #ffcc00, #34c759, #007aff, #af52de, #ff2d55, #ff3b30)'));
  assert.ok(css.includes('.spb .spb-dot.on, .spb .spb-wheel.on { box-shadow: 0 0 0 2px #fff, 0 0 0 4px #4f46e5; }'));
  assert.ok(bar.includes('const custom = !!stroke && !QUICK_STROKES.includes(stroke);'));
});

test('fix135: Kalınlık is a − N px + stepper with room for "10 px"', () => {
  assert.ok(bar.includes("'data-testid': 'spb-width-minus'"));
  assert.ok(bar.includes("'data-testid': 'spb-width-plus'"));
  assert.ok(bar.includes("sw + ' px'"));
  assert.ok(bar.includes('this.widthPlus.disabled = sw >= 10;'));
  assert.ok(!bar.includes('spb-wbtn'), 'old 1-6 width buttons removed');
  assert.match(css, /\.spb-wval \{[^}]*min-width: 44px;[^}]*white-space: nowrap;/);
  assert.ok(css.includes('background: #f1f5f9; border-radius: 8px;'));
});

test('fix135: Dolgu (no-fill + bucket) only on closed shapes, divider hidden with it', () => {
  assert.ok(bar.includes("'data-testid': 'spb-fill-none'"));
  assert.ok(bar.includes("'data-testid': 'spb-fill-bucket'"));
  assert.ok(bar.includes('const closed = isClosedShape(ins.shape);'));
  assert.ok(bar.includes('this.fillSep.hidden = !closed;'));
  assert.ok(bar.includes('this.fillGrp.hidden = !closed;'));
  assert.ok(css.includes('.spb-bendbtn[hidden], .spb-sep[hidden], .spb-grp[hidden] { display: none; }'));
});

test('fix135: Opaklık is droplet + % with scrub + click-to-type, no slider/chevron, single undo step', () => {
  assert.ok(bar.includes('ICON_DROP'));
  assert.ok(bar.includes("'data-testid': 'spb-opacity-val'"));
  assert.ok(!bar.includes("type: 'range'"), 'range slider removed');
  assert.ok(!/⌄|▾|spb-chev/.test(bar), 'no dropdown chevron');
  assert.ok(css.includes('cursor: ew-resize;'));
  assert.ok(bar.includes("box.addEventListener('pointermove'"));
  assert.ok(bar.includes('this.commitOpacity(s.val, s.orig);'), 'scrub commits once on pointerup');
  assert.ok(bar.includes("if (e.key === 'Enter')"));
  assert.ok(bar.includes("else if (e.key === 'Escape')"));
  assert.ok(bar.includes('onblur: () => this.finishEdit(true)'));
  assert.equal(clampOpacity(0.05), 0.1, 'opacity lower bound stays 10%');
  assert.equal(clampOpacity(1.5), 1);
});

test('fix135: no trash/delete button on the shape bar; + Büküm kept for curved arrows', () => {
  assert.ok(!/trash|delete|sil\b/i.test(bar.replace(/\/\/.*$/gm, '')), 'no delete control');
  assert.ok(bar.includes("'data-testid': 'spb-add-bend'"));
  assert.ok(bar.includes("const curved = ins.shape === 'curvedArrow';"));
  assert.ok(bar.includes('this.bendBtn.hidden = !curved;'));
});

test('fix135: pill styling + i18n 1:1 keys', () => {
  assert.ok(css.includes('.ftb:has(> .spb:not([hidden])) { border-radius: 15px; border-color: #d7dde8;'));
  assert.equal(tr.shapeStrokeColor, 'Kenarlık');
  assert.equal(en.shapeStrokeColor, 'Stroke');
  assert.equal(tr.shapeStrokeWidth, 'Kalınlık');
  assert.equal(en.shapeStrokeWidth, 'Thickness');
  for (const k of ['shapeStrokeBlack', 'shapeStrokeBlue', 'shapeStrokeRed', 'shapeCustomColor', 'shapeWidthDec', 'shapeWidthInc', 'shapeOpacityScrubTip']) {
    assert.ok(typeof tr[k] === 'string' && tr[k], 'tr ' + k);
    assert.ok(typeof en[k] === 'string' && en[k], 'en ' + k);
  }
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});

test('fix135: touched files stay <= 750 lines', () => {
  for (const rel of ['../src/ui/workspace/shapePropsBar.js', '../src/styles/blocks.css', '../src/engines/shapes/shapeGeom.js', '../src/i18n/tr.js', '../src/i18n/en.js']) {
    const n = read(rel).split(/\r?\n/).length;
    assert.ok(n <= 750, rel + ' has ' + n + ' lines');
  }
});

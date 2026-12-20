// fix45 (Adım 4): shape-based confidence gate for redrawing a frame as a vector box
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shapeConfidence, SHAPE_CONF_MIN } from '../src/engines/story/storyConfidence.js';

const rect = (x0, y0, x1, y1) => [{ op: 'M', pts: [x0, y0] }, { op: 'L', pts: [x1, y0] }, { op: 'L', pts: [x1, y1] }, { op: 'L', pts: [x0, y1] }, { op: 'Z', pts: [] }];
const ellipse = (cx, cy, rx, ry) => {
  const k = 0.5523, ox = rx * k, oy = ry * k;
  return [{ op: 'M', pts: [cx - rx, cy] },
    { op: 'C', pts: [cx - rx, cy - oy, cx - ox, cy - ry, cx, cy - ry] }, { op: 'C', pts: [cx + ox, cy - ry, cx + rx, cy - oy, cx + rx, cy] },
    { op: 'C', pts: [cx + rx, cy + oy, cx + ox, cy + ry, cx, cy + ry] }, { op: 'C', pts: [cx - ox, cy + ry, cx - rx, cy + oy, cx - rx, cy] }, { op: 'Z', pts: [] }];
};
const star = (cx, cy, R, r) => {
  const c = [];
  for (let i = 0; i < 10; i++) { const a = Math.PI * i / 5, d = i % 2 ? r : R; c.push({ op: i ? 'L' : 'M', pts: [cx + d * Math.sin(a), cy - d * Math.cos(a)] }); }
  return [...c, { op: 'Z', pts: [] }];
};
const text = { x0: 120, y0: 110, x1: 180, y1: 130 }, body = { x0: 100, y0: 100, x1: 200, y1: 140 };
const flat = { uniformRatio: 0.95 };

test('rectangle, rounded box and ellipse with flat inside and text inside are near-certain', () => {
  assert.ok(shapeConfidence({ fill: true, item: { cmds: rect(100, 100, 200, 140) } }, null, flat, text, body).score >= SHAPE_CONF_MIN);
  assert.ok(shapeConfidence({ fill: true, item: { cmds: ellipse(150, 120, 50, 20) } }, null, flat, text, body).score >= SHAPE_CONF_MIN);
  assert.ok(shapeConfidence({ fill: true, item: { isRect: true } }, null, null, text, body).score >= SHAPE_CONF_MIN);
});

test('an odd shape, an open outline, a busy inside or text sticking out keeps the original picture', () => {
  assert.ok(shapeConfidence({ fill: true, item: { cmds: star(150, 120, 50, 20) } }, null, flat, text, body).score < SHAPE_CONF_MIN, 'star');
  const open = rect(100, 100, 200, 140).slice(0, 4);
  assert.ok(shapeConfidence({ fill: false, stroke: true, item: { cmds: open } }, null, flat, text, body).score < SHAPE_CONF_MIN, 'open stroke');
  assert.ok(shapeConfidence({ fill: true, item: { cmds: rect(100, 100, 200, 140) } }, null, { uniformRatio: 0.6 }, text, body).score < SHAPE_CONF_MIN, 'busy inside');
  assert.ok(shapeConfidence({ fill: true, item: { cmds: rect(100, 100, 200, 140) } }, null, flat, { x0: 170, y0: 110, x1: 230, y1: 130 }, body).score < SHAPE_CONF_MIN, 'text half outside');
  assert.ok(shapeConfidence({ fill: true, item: {} }, null, flat, text, body).score < SHAPE_CONF_MIN, 'unknown outline');
});

test('the gate is general: no file, page or text condition in the confidence code', () => {
  const src = fs.readFileSync(new URL('../src/engines/story/storyConfidence.js', import.meta.url), 'utf8');
  assert.ok(!/belge|srcIndex|\.lines|\.text\b|pageNo/.test(src));
});

test('selection sketch outline is mid gray, ~0.9 px, 80 % and hollow', () => {
  const css = fs.readFileSync(new URL('../src/styles/blocks.css', import.meta.url), 'utf8');
  assert.match(css, /\.block\.sel-text-outline \{ opacity: 0\.8; \}/);
  assert.match(css, /fill: none !important; stroke: #5f646b !important; stroke-width: 0\.9px !important;/);
});

// fix40: rules that must agree with each other (audit findings).
import test from 'node:test';
import assert from 'node:assert/strict';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';
import { splitOversizedTextBlocks } from '../src/engines/segmentation/mergeTextRuns.js';
import { isLockedDiagram } from '../src/engines/segmentation/diagramIslands.js';
import { ungroupBlock } from '../src/model/blockOps.js';
import { filterCheckBoxTargets, isChoiceSection } from '../src/ui/modals/ae/aeCheckBox.js';

let n = 0;
const nid = (p) => `${p}${++n}`;
const geo = { width: 595, height: 842 };
// one text line atom: ink box y0..y0+h, font size sz
const line = (txt, y0, sz, h = sz * 0.95) => ({ text: txt, size: sz, baseline: y0 + h * 0.8, b: { x0: 60, y0, x1: 520, y1: y0 + h },
  glyphs: [...txt].map((c) => ({ uni: c, space: c === ' ', fillRgb: [0, 0, 0] })) });
const tallBlock = (lines) => {
  const y0 = Math.min(...lines.map((l) => l.b.y0)) - 1, y1 = Math.max(...lines.map((l) => l.b.y1)) + 1;
  return { id: nid('b'), kind: 'text', x: 58, y: y0, s: 1, bw: 464, bh: y1 - y0,
    parts: [{ id: nid('p'), src: { x: 58, y: y0, w: 464, h: y1 - y0 }, dx: 0, dy: 0, dw: 464, dh: y1 - y0, kind: 'text', editable: true, decor: false }] };
};
const runSplit = (lines) => { const blocks = [tallBlock(lines)]; splitOversizedTextBlocks(blocks, lines, [], geo, nid); return blocks.length; };

test('split of an oversized text block follows its own line rhythm (agrees with the 1.85x merge rule)', () => {
  // 14 pt text with 1.5 line spacing: every ink gap is ~11 pt. The old absolute 10 pt rule cut every line apart.
  const wide = Array.from({ length: 22 }, (_, i) => line(`Body line number ${i} of a long story text`, 60 + i * 24.3, 14));
  assert.equal(runSplit(wide), 1, 'wide line spacing is one paragraph rhythm, not 22 breaks');
  // the same text with two real paragraph breaks (an extra ~14 pt) splits exactly there
  const paras = wide.map((l, i) => { const d = (i >= 8 ? 14 : 0) + (i >= 15 ? 14 : 0); return line(l.text, l.b.y0 + d, 14); });
  assert.equal(runSplit(paras), 3);
  // 11 pt body, tight leading (~3 pt ink gap), 10 pt paragraph gaps: still split as before
  const body = []; let y = 60;
  for (let i = 0; i < 30; i++) { body.push(line(`Paragraph text ${i} goes on here`, y, 11)); y += 10.5 + 3 + ((i % 10) === 9 ? 10 : 0); }
  assert.equal(runSplit(body), 3);
});

test('_diagramLocked only ever refines _diagram; ungroup clears both', () => {
  assert.equal(isLockedDiagram({ _diagram: true, _diagramLocked: true }), true);
  assert.equal(isLockedDiagram({ _diagramLocked: true }), false);
  assert.equal(isLockedDiagram({ _diagram: true }), false);
  const b = { id: 'd1', kind: 'graphic', _diagram: true, _diagramLocked: true, x: 0, y: 0, s: 1, bw: 80, bh: 80,
    parts: [{ id: 'p1', src: { x: 0, y: 0, w: 80, h: 80 }, dx: 0, dy: 0, dw: 80, dh: 80, kind: 'graphic', diagram: true, keep: [1], keepG: [2] }] };
  const page = { blocks: [b] };
  ungroupBlock(page, 'd1');
  assert.equal(b._diagram, undefined);
  assert.equal(b._diagramLocked, undefined, 'an ungrouped diagram must not stay locked for Story mode');
});

test('UI texts no longer offer Word (.docx); only the "not supported" message names it', () => {
  for (const [name, dict] of [['tr', tr], ['en', en]]) {
    const hits = Object.entries(dict).filter(([k, v]) => typeof v === 'string' && /\bWord\b|\.docx/.test(v) && k !== 'errLegacyDoc').map(([k]) => k);
    assert.deepEqual(hits, [], `${name}: ${hits.join(', ')}`);
  }
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort(), 'tr/en keys stay 1:1');
});

test('check-box targets skip a TRUE/FALSE column section and a bold heading (editor models carry glyphs, not line.bold)', () => {
  const g = (c, bold) => ({ uni: c, space: c === ' ', g: { font: { baseFont: bold ? 'Arial-Bold' : 'Arial', style: { weight: bold ? 700 : 400 } } } });
  const mk = (text, bold, paras = 1) => ({ model: { text, paras: Array.from({ length: paras }, () => ({ text })), lines: [{ glyphs: [...text.split('\n')[0]].map((c) => g(c, bold)) }] } });
  const secs = [mk('2.Read the statements and circle', true), mk('TRUE\nTRUE\nTRUE', false, 3), mk('FALSE FALSE FALSE', false), mk('1.Alex has Maths', false, 10)];
  assert.equal(isChoiceSection(secs[1]), true);
  assert.equal(isChoiceSection(secs[2]), true);
  assert.equal(isChoiceSection(mk('True friends help', false)), false);
  const t = filterCheckBoxTargets(secs);
  assert.deepEqual(t.map((s) => s.model.text), ['1.Alex has Maths']);
});

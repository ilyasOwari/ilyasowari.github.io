import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extractGridTable } from '../src/engines/text/textModelTables.js';
import { findClusters, buildTextModel } from '../src/engines/text/textModel.js';
import { normalizeSymbolPua } from '../src/engines/pdf/fonts.js';
import { hasVectorGlyph, vectorGlyphOps } from '../src/engines/text/vectorGlyphs.js';
import { buildAddedTextModel } from '../src/engines/text/editSession.js';

function mkGlyph(idx, x0, y0, x1, y1, uni, size = 10) {
  return {
    idx,
    uni,
    space: uni === ' ',
    b: { x0, y0, x1, y1 },
    g: { font: { style: { family: 'Arial', weight: 400, italic: false }, baseFont: 'ArialMT' }, size, hsize: size, trm: [size, 0, 0, size, x0, y1] },
  };
}

function mkLine(text, x0, y0, size = 10, startIdx = 0) {
  const glyphs = [];
  const chW = size * 0.52;
  for (let i = 0; i < text.length; i++) {
    const gx0 = x0 + i * chW;
    glyphs.push(mkGlyph(startIdx + i, gx0, y0, gx0 + chW, y0 + size, text[i], size));
  }
  const x1 = x0 + Math.max(1, text.length) * chW;
  return {
    text,
    glyphs,
    size,
    left: x0,
    right: x1,
    baseline: y0 + size * 0.82,
    b: { x0, y0, x1, y1: y0 + size },
  };
}

function mkRegularRuledTableAnalysis() {
  // 4x4 ruled table like: Activities | 1---- | 2---- | 3----
  const xs = [40, 180, 225, 270, 315];
  const ys = [100, 124, 148, 172, 196];
  const gfx = [];
  for (const x of xs) gfx.push({ kind: 'path', stroke: true, b: { x0: x - 0.5, y0: ys[0], x1: x + 0.5, y1: ys[4] } });
  for (const y of ys) gfx.push({ kind: 'path', stroke: true, b: { x0: xs[0], y0: y - 0.5, x1: xs[4], y1: y + 0.5 } });

  const lines = [
    mkLine('Activities', 50, 107, 10, 0),
    mkLine('1----', 188, 107, 10, 20),
    mkLine('2----', 233, 107, 10, 30),
    mkLine('3----', 278, 107, 10, 40),
    mkLine('Watching a Comedy', 46, 131, 10, 50),
    mkLine('✓', 244, 131, 10, 80),
    mkLine('Watching a Documentary', 46, 155, 10, 90),
    mkLine('✓', 289, 155, 10, 120),
    mkLine('Watching a Horror Movie', 46, 179, 10, 130),
    mkLine('✓', 199, 179, 10, 160),
  ];
  const part = { src: { x: 36, y: 96, w: 284, h: 106 } };
  const analysis = {
    page: { w: 595, h: 842 },
    atoms: { gfx },
    seg: { textAtoms: lines, glyphs: lines.flatMap((l) => l.glyphs) },
  };
  return { analysis, part, lines };
}

test('fix83: extractGridTable emits single-span emptySlots on regular ruled table and attaches them in findClusters', () => {
  const { analysis, part, lines } = mkRegularRuledTableAnalysis();
  const grid = extractGridTable(analysis, part, lines);
  assert.equal(grid.irregular, false);
  assert.equal(grid.cells.length, 10);
  // 4x4 = 16 total cells; 10 have text -> 6 empty slots
  assert.equal(grid.emptySlots.length, 6);
  const coords = grid.emptySlots.map((s) => `${s.r},${s.c}`);
  assert.deepEqual(coords, ['1,1', '1,3', '2,1', '2,2', '3,2', '3,3']);

  const clusters = findClusters(analysis, part, lines);
  assert.ok(Array.isArray(clusters._emptyTableSlots));
  assert.equal(clusters._emptyTableSlots.length, 6);

  // Sparse grid with empty rows/cols must still be flagged irregular with no emptySlots
  const sparseLines = [lines[0], lines[1]];
  const sparseGrid = extractGridTable(analysis, part, sparseLines);
  assert.equal(sparseGrid.irregular, true);
  assert.deepEqual(sparseGrid.emptySlots, []);
});

test('fix83: buildAddedTextModel clamps narrow empty table cell width to cellRight', () => {
  const part = {
    id: 'p_empty_1_1',
    addedText: true,
    src: { x: 183, y: 129, w: 39, h: 13 },
    fontSize: 10,
    baseW: 16,
    cell: { row: 1, gridRow: 1, col: 1, n: 4, colW: 45 },
    cellRight: 222,
  };
  const m = buildAddedTextModel({ seg: { glyphs: [] } }, part);
  assert.ok(m.area.right <= 222, 'must stay within cellRight');
  assert.ok(m.area.right - m.area.left <= 20, 'narrow column cell does not inflate to 30pt minimum');
});

test('fix83: normalizeSymbolPua converts Wingdings, Wingdings 2, Symbol, ZapfDingbats & generic PUA while preserving normal Latin/Turkish', () => {
  assert.equal(normalizeSymbolPua('\uF0FC', 'ABCDEE+Wingdings-Regular'), '✓');
  assert.equal(normalizeSymbolPua('\uF0FB', 'Wingdings'), '✗');
  assert.equal(normalizeSymbolPua('\uF0FE', 'WingdingsMT'), '☑');
  assert.equal(normalizeSymbolPua('\uF0FD', 'Wingdings'), '☒');
  assert.equal(normalizeSymbolPua('\uF0A8', 'Wingdings'), '☐');
  assert.equal(normalizeSymbolPua('\uF050', 'ABCDEE+Wingdings2'), '✓');
  assert.equal(normalizeSymbolPua('\uF052', 'Wingdings 2'), '☑');
  assert.equal(normalizeSymbolPua('\uF0B7', 'SymbolMT'), '•');
  assert.equal(normalizeSymbolPua('3', 'ZapfDingbats'), '✓');
  assert.equal(normalizeSymbolPua('4', 'ZapfDingbats'), '✔');
  assert.equal(normalizeSymbolPua('\uF0FC', 'CIDFont+F4'), '✓');
  // Normal text fonts must never be altered
  assert.equal(normalizeSymbolPua('ü', 'Carlito-Regular', 0xFC), 'ü');
  assert.equal(normalizeSymbolPua('3', 'ArialMT', 0x33), '3');
  assert.equal(normalizeSymbolPua('Ğ', 'OpenSans-Bold'), 'Ğ');
});

test('fix83: vectorGlyphs supports ballot boxes ☐ ☑ ☒ in addition to ✓', () => {
  const toUser = (x, y) => [x, 842 - y];
  const fillOps = () => '0 0 0 rg';
  const fmt = (n) => n.toFixed(2);
  for (const ch of ['✓', '☐', '☑', '☒']) {
    assert.equal(hasVectorGlyph(ch), true, `hasVectorGlyph(${ch})`);
    const ops = vectorGlyphOps(ch, 100, 200, 12, { op: 'rg', args: [0, 0, 0] }, false, '', toUser, new Set(), fillOps, fmt);
    assert.ok(Array.isArray(ops) && ops.length >= 1, `vector ops emitted for ${ch}`);
  }
});

test('fix83: multi-line text inside a compact bordered container uses innerRight, clamped by obstacles, while boxless multi-line stays locked', () => {
  const l1 = mkLine('Short line one', 60, 100, 10, 0);
  const l2 = mkLine('Short line two', 60, 114, 10, 30);
  const para = {
    kind: 'text',
    lines: [l1, l2],
    size: 10,
    b: { x0: 60, y0: 100, x1: Math.max(l1.right, l2.right), y1: 124 },
  };
  const part = { src: { x: 59, y: 99, w: para.b.x1 - 58, h: 26 } };
  const baseAnalysis = {
    page: { w: 595, h: 842 },
    textRight: 520,
    atoms: { gfx: [] },
    seg: { textAtoms: [l1, l2], glyphs: [...l1.glyphs, ...l2.glyphs] },
  };

  // 1. Compact bordered container -> expands to container innerRight
  const box = { b: { x0: 50, y0: 90, x1: 280, y1: 160 } };
  const boxedModel = buildTextModel(baseAnalysis, part, { para, container: box });
  assert.ok(boxedModel.area.right > 260 && boxedModel.area.right <= 275, `expected ~270, got ${boxedModel.area.right}`);

  // 2. Same container with an obstacle text on the right -> stops before obstacle
  const obstLine = mkLine('Right Col', 210, 104, 10, 80);
  const obstAnalysis = {
    ...baseAnalysis,
    seg: { textAtoms: [l1, l2, obstLine], glyphs: [...baseAnalysis.seg.glyphs, ...obstLine.glyphs] },
  };
  const clampedModel = buildTextModel(obstAnalysis, part, { para, container: box });
  assert.ok(clampedModel.area.right <= 207.5, `must stop before obstacle at 210, got ${clampedModel.area.right}`);

  // 3. Full-page frame -> must NOT expand to page edge
  const pageFrame = { b: { x0: 10, y0: 10, x1: 585, y1: 830 } };
  const frameModel = buildTextModel(baseAnalysis, part, { para, container: pageFrame });
  assert.ok(Math.abs(frameModel.area.right - para.b.x1) < 0.5, 'full-page frame keeps maxRight');

  // 4. Boxless multi-line -> strictly preserves fix46 lock to maxRight
  const boxlessModel = buildTextModel(baseAnalysis, part, { para, container: null });
  assert.ok(Math.abs(boxlessModel.area.right - para.b.x1) < 0.5, 'boxless multi-line stays locked to maxRight');
});

test('fix83: aeTableOps skips empty addedText cells so untouched empty slots never inflate row height or column width', () => {
  const opsSrc = fs.readFileSync(new URL('../src/ui/modals/ae/aeTableOps.js', import.meta.url), 'utf8');
  assert.match(opsSrc, /const hasTypedContent = !s\.o\.addedText \|\| !!\(s\.o\.edit && s\.o\.edit\.runs && s\.o\.edit\.runs\.length\);/);
  assert.match(opsSrc, /if \(s\.o\.addedText && !\(s\.o\.edit && s\.o\.edit\.runs && s\.o\.edit\.runs\.length\)\) continue;/);
});

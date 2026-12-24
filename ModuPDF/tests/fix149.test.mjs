import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exceedsHorizontalMergeLimit } from '../src/ui/modals/ae/aeAdjacentMerge.js';
import { unifyCellFont, missingFonts } from '../src/engines/text/cellFontFallback.js';
import { lineOf, lineOps } from '../src/engines/export/vecRules.js';
import { buildTextModel } from '../src/engines/text/textModel.js';
import { pageModeCommands } from '../src/app/pageModeCommands.js';

test('fix149.1: exceedsHorizontalMergeLimit allows unlimited vertical cells and max 2 horizontally', () => {
  const col0 = Array.from({ length: 10 }, (_, i) => ({ id: 'v' + i, x: 20, y: i * 24, w: 90, h: 18 }));
  assert.equal(exceedsHorizontalMergeLimit(col0), false, '10 vertical cells in 1 column allowed');

  const twoCols = [
    { id: 'a1', x: 20, y: 0, w: 90, h: 18 },
    { id: 'b1', x: 140, y: 0, w: 90, h: 18 },
    { id: 'a2', x: 20, y: 24, w: 90, h: 18 },
    { id: 'b2', x: 140, y: 24, w: 90, h: 18 },
  ];
  assert.equal(exceedsHorizontalMergeLimit(twoCols), false, 'current + 1 horizontal neighbour allowed');

  const threeInRow = [
    { id: 'c0', x: 20, y: 0, w: 80, h: 18 },
    { id: 'c1', x: 120, y: 0, w: 80, h: 18 },
    { id: 'c2', x: 220, y: 0, w: 80, h: 18 },
  ];
  assert.equal(exceedsHorizontalMergeLimit(threeInRow), true, '3 horizontal cells in a row blocked');

  const threeDiag = [
    { id: 'd0', x: 20, y: 0, w: 60, h: 18 },
    { id: 'd1', x: 140, y: 28, w: 60, h: 18 },
    { id: 'd2', x: 260, y: 56, w: 60, h: 18 },
  ];
  assert.equal(exceedsHorizontalMergeLimit(threeDiag), true, '3 distinct horizontal columns blocked');
});

test('fix149.2: unifyCellFont also unifies natively-bold subset paragraphs when a typed glyph is missing', () => {
  const font = { id: 'fBold1', isType3: false, baseFont: 'Aptos-Black', style: { weight: 900, italic: false } };
  const avail = { canDraw: (_info, ch) => (ch === 'S' ? -1 : ch.charCodeAt(0)) };
  const fb = { file: 'Carlito-Bold.ttf', fk: { glyphForCodePoint: () => ({ id: 1 }) } };
  const mk = (ch, draw) => ({ ch, g: { g: { font } }, draw, st: { b: 1 } });
  const chars = [
    mk('S', { kind: 'fb', fb, synB: false }),
    mk('e', { kind: 'orig', code: 101 }),
    mk('l', { kind: 'orig', code: 108 }),
    mk('a', { kind: 'orig', code: 97 }),
    mk('m', { kind: 'orig', code: 109 }),
  ];
  const miss = missingFonts(chars, avail);
  assert.equal(miss.size, 1, 'bold subset missing S is detected');
  const switched = unifyCellFont(chars, { avail, fallbackFor: () => fb });
  assert.equal(switched, 4, 'e,l,a,m switch to the same fallback face as S');
  assert.ok(chars.every((c) => c.draw.kind === 'fb' && c.draw.fb === fb));
});

test('fix149.3: vecRules preserves exact CMYK fillOp and strokeOp instead of shifting to naive RGB', () => {
  const atom = {
    b: { x0: 67, y0: 386, x1: 243, y1: 413 },
    item: {
      kind: 'path',
      fill: true,
      stroke: false,
      isClip: false,
      ca: 1,
      CA: 1,
      nSub: 1,
      roundR: 4,
      fillRgb: [128, 0, 255],
      fillOp: { op: 'k', args: [0.5, 1, 0, 0], cs: null },
    },
  };
  const line = lineOf(atom);
  assert.ok(line && line.dir === 'rr');
  const ops = lineOps(line, (x) => x, (y) => y);
  assert.match(ops, /0\.5 1 0 0 k/, 'keeps exact CMYK operator instead of naive RGB');
  assert.doesNotMatch(ops, /\brg\b/);
});

test('fix149.4: textModel splits a short salutation line from a following indented paragraph', () => {
  const mkLine = (text, x0, x1, y, sz = 10) => {
    const step = (x1 - x0) / Math.max(1, text.length);
    const glyphs = Array.from(text).map((ch, idx) => ({
      idx: y * 100 + idx,
      uni: ch,
      space: ch === ' ',
      b: { x0: x0 + idx * step, y0: y - sz, x1: x0 + (idx + 1) * step, y1: y },
      g: { font: { id: 'f1', style: { weight: 400, italic: false } }, size: sz, hsize: sz, fill: { op: 'g', args: [0] } },
    }));
    return { glyphs, baseline: y, left: x0, right: x1, size: sz, text, b: { x0, y0: y - sz, x1, y1: y } };
  };
  const lines = [
    mkLine('Dear blog friends,', 104, 195, 100),
    mkLine('My name is Kerem, and I am new here. I love sharing stories about my life,', 104, 480, 114),
    mkLine('routine, and my family. I really enjoy writing posts every single week.', 88, 475, 128),
  ];
  const para = { kind: 'text', lines, size: 10, b: { x0: 88, y0: 90, x1: 480, y1: 128 } };
  const part = { src: { x: 80, y: 80, w: 420, h: 100 } };
  const an = { atoms: { gfx: [] }, seg: { glyphs: [], textAtoms: [] } };
  const model = buildTextModel(an, part, { para, container: null });
  assert.equal(model.paras.length, 2, 'salutation and indented body become 2 separate paragraphs');
  assert.equal(model.paras[0].text, 'Dear blog friends,');
  assert.equal(model.paras[0].marker, true);
  assert.equal(model.paras[1].marker, true, 'second paragraph preserves its first-line indent');
});

test('fix149.5: pageModeState marks auto-detected flat-scan pages as active so Görsel Modu can toggle off', () => {
  const page = {
    id: 'p1',
    srcIndex: 0,
    w: 595,
    h: 842,
    blocks: [{ id: 'b1', kind: 'image', x: 0, y: 0, s: 1, bw: 595, bh: 842, parts: [] }],
  };
  const session = {
    analyses: new Map(),
    analysis: () => ({ interp: { glyphs: [], items: [{ kind: 'image' }] }, atoms: { gfx: [{ kind: 'image' }] } }),
  };
  const app = { session, currentPage: () => page };
  const st = pageModeCommands.pageModeState.call(app);
  assert.equal(st.enabled, true);
  assert.equal(st.active, true, 'flat-scan page reports active Görsel Modu in ribbon');
});

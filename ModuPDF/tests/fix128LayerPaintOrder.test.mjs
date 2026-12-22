import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  overlapsExtractedPhoto,
  hasLaterUnboundGraphic,
  decomposeBlocks,
} from '../src/core/areaObjects.js';

const mkGfx = (i, kind, b, extra = {}) => ({
  i,
  used: !!extra.used,
  g: {
    kind,
    fill: extra.fill ?? (kind === 'path'),
    stroke: extra.stroke ?? false,
    area: (b.x1 - b.x0) * (b.y1 - b.y0),
    b,
    item: extra.item || {},
  },
});

test('fix128: overlapsExtractedPhoto detects card background enclosing a raster photo', () => {
  const bg = mkGfx(2, 'path', { x0: 34, y0: 116, x1: 202, y1: 236 }, { fill: true });
  const photo = mkGfx(3, 'image', { x0: 38, y0: 120, x1: 198, y1: 197 }, { fill: false, used: true });
  const separatePill = mkGfx(4, 'path', { x0: 34, y0: 250, x1: 140, y1: 274 }, { fill: true });
  const tinyIcon = mkGfx(5, 'image', { x0: 40, y0: 254, x1: 52, y1: 266 }, { fill: false }); // 144 <= 300
  const all = [bg, photo, separatePill, tinyIcon];

  assert.equal(overlapsExtractedPhoto(bg, all), true, 'card bg overlaps photo');
  assert.equal(overlapsExtractedPhoto(separatePill, all), false, 'separate pill does not overlap photo (tiny icon ignored)');
});

test('fix128: hasLaterUnboundGraphic guards against later photo or vector illustration fills', () => {
  const cardBg = mkGfx(2, 'path', { x0: 34, y0: 116, x1: 202, y1: 236 }, { fill: true });
  const photo = mkGfx(3, 'image', { x0: 38, y0: 120, x1: 198, y1: 197 }, { fill: false, used: true });
  const textBox = { x0: 98, y0: 203, x1: 138, y1: 228 };
  assert.equal(hasLaterUnboundGraphic(cardBg, [cardBg, photo], textBox), true, 'later photo blocks binding cardBg to text');

  // Vector illustration in top half of card (does not enclose bottom textBox)
  const vecIllus = mkGfx(3, 'path', { x0: 50, y0: 124, x1: 185, y1: 190 }, { fill: true });
  assert.equal(hasLaterUnboundGraphic(cardBg, [cardBg, vecIllus], textBox), true, 'later unbound vector fill blocks binding cardBg to text');

  // Self-contained speech bubble / pill: fill + later stroke (not fill) -> allowed!
  const pillFill = mkGfx(10, 'path', { x0: 80, y0: 200, x1: 160, y1: 232 }, { fill: true });
  const pillStroke = mkGfx(11, 'path', { x0: 80, y0: 200, x1: 160, y1: 232 }, { fill: false, stroke: true });
  assert.equal(hasLaterUnboundGraphic(pillFill, [pillFill, pillStroke], textBox), false, 'self-contained pill with stroke stays bindable');
});

test('fix128: decomposeBlocks keeps card background under raster photo and live text on top', () => {
  const cardBg = {
    kind: 'path', fill: true, stroke: false,
    area: 168 * 120,
    b: { x0: 34, y0: 116, x1: 202, y1: 236 },
    item: { fillRgb: [241, 235, 250] },
  };
  const photo = {
    kind: 'image', fill: false, stroke: false,
    area: 160 * 77,
    b: { x0: 38, y0: 120, x1: 198, y1: 197 },
    item: {},
  };
  const mkGlyph = (idx, uni, x0, y0, x1, y1) => ({ idx, uni, space: uni === ' ', invisible: false, b: { x0, y0, x1, y1 } });
  const line1 = {
    text: 'get up', size: 11, b: { x0: 98, y0: 203, x1: 138, y1: 214 },
    glyphs: [mkGlyph(0, 'g', 98, 203, 105, 214), mkGlyph(1, 'e', 105, 203, 112, 214), mkGlyph(2, 't', 112, 203, 118, 214)],
  };
  const line2 = {
    text: 'kalkmak', size: 9, b: { x0: 99, y0: 219, x1: 137, y1: 228 },
    glyphs: [mkGlyph(3, 'k', 99, 219, 105, 228), mkGlyph(4, 'a', 105, 219, 111, 228)],
  };
  const an = {
    atoms: { gfx: [cardBg, photo] },
    seg: { textAtoms: [line1, line2] },
    bgItemSet: new Set(),
    links: [],
  };
  const page = {
    id: 'p1', srcIndex: 0, whiteBg: false,
    blocks: [{
      id: 'b1', x: 33, y: 115, bw: 170, bh: 122, s: 1,
      parts: [{ kind: 'box', src: { x: 33, y: 115, w: 170, h: 122 }, dx: 0, dy: 0, dw: 170, dh: 122 }],
    }],
  };
  const session = {
    ensurePage() {},
    analysis() { return an; },
  };

  const dec = decomposeBlocks(session, page, ['b1']);
  assert.equal(dec.objects.length, 3, 'produces 3 distinct layers: bg, photo, text');
  assert.deepEqual(dec.objects.map((o) => o.type), ['bg', 'photo', 'text'], 'preserves exact PDF paint order: bg -> photo -> text');
  assert.deepEqual(dec.objects[0].keep, [0], 'bg owns card background graphic 0');
  assert.deepEqual(dec.objects[1].keep, [1], 'photo owns raster image graphic 1');
  assert.deepEqual(dec.objects[2].keep, [], 'text does not swallow card background graphic');
  assert.ok(dec.objects[2].keepG.length >= 5, 'text keeps its glyphs');
});

test('fix128: standalone text pill without photo still binds container to text', () => {
  const pill = {
    kind: 'path', fill: true, stroke: true,
    area: 90 * 26,
    b: { x0: 40, y0: 40, x1: 130, y1: 66 },
    item: { fillRgb: [230, 240, 255], strokeRgb: [37, 99, 235] },
  };
  const line = {
    text: 'Note', size: 11, b: { x0: 60, y0: 47, x1: 110, y1: 59 },
    glyphs: [{ idx: 0, uni: 'N', space: false, invisible: false, b: { x0: 60, y0: 47, x1: 72, y1: 59 } }],
  };
  const an = {
    atoms: { gfx: [pill] },
    seg: { textAtoms: [line] },
    bgItemSet: new Set(),
    links: [],
  };
  const page = {
    id: 'p1', srcIndex: 0, whiteBg: false,
    blocks: [{
      id: 'b1', x: 38, y: 38, bw: 94, bh: 30, s: 1,
      parts: [{ kind: 'box', src: { x: 38, y: 38, w: 94, h: 30 }, dx: 0, dy: 0, dw: 94, dh: 30 }],
    }],
  };
  const session = { ensurePage() {}, analysis() { return an; } };
  const dec = decomposeBlocks(session, page, ['b1']);
  assert.equal(dec.objects.length, 1, 'pill + text stay together as 1 object');
  assert.equal(dec.objects[0].type, 'text');
  assert.deepEqual(dec.objects[0].keep, [0], 'pill graphic bound to text');
});

test('fix128: .shape-pt-handle expands invisible click target via ::after without changing visible 11px dot', () => {
  const css = fs.readFileSync(new URL('../src/styles/blocks.css', import.meta.url), 'utf8');
  assert.match(css, /\.shape-pt-handle\s*\{[^}]*width:\s*11px;\s*height:\s*11px;/);
  assert.match(css, /\.shape-pt-handle::after\s*\{[^}]*inset:\s*-6px;[^}]*border-radius:\s*50%;/);
});

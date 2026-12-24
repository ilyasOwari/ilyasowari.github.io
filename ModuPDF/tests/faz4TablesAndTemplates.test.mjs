import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAtoms } from '../src/engines/segmentation/atoms.js';
import { extractGridTable } from '../src/engines/text/textModelTables.js';
import { isGenuinePhotoGrid } from '../src/ui/modals/ae/aePhotoGrid.js';
import { sortSectionsByRowBand } from '../src/ui/modals/areaEditorObjects.js';

function mkLine(text, x0, y0, size = 10) {
  const w = Math.max(4, text.length * size * 0.5);
  const glyphs = Array.from(text).map((ch, i) => ({
    idx: i,
    uni: ch,
    space: ch === ' ',
    b: { x0: x0 + i * size * 0.48, y0, x1: x0 + (i + 1) * size * 0.48, y1: y0 + size },
    g: { font: { style: { weight: 400 } } },
  }));
  return {
    text,
    baseline: y0 + size * 0.8,
    size,
    left: x0,
    right: x0 + w,
    b: { x0, y0, x1: x0 + w, y1: y0 + size },
    glyphs,
  };
}

test('Faz 4: buildAtoms keeps rotated glyphs together on one angled text line instead of splitting letter-by-letter', () => {
  const ang = 0.35; // ~20 deg
  const word = 'ÖĞRETMEN';
  const glyphs = Array.from(word).map((ch, i) => {
    const dx = i * 8 * Math.cos(ang);
    const dy = i * 8 * Math.sin(ang);
    const px = 120 + dx, py = 200 + dy;
    const c = 11 * Math.cos(ang), s = 11 * Math.sin(ang);
    return {
      uni: ch,
      size: 11,
      bbox: { x0: px, y0: py - 9, x1: px + 7, y1: py + 2 },
      trm: [c, s, -s, c, px, py],
      Tr: 0,
      fillRgb: [20, 20, 20],
      ca: 1,
      font: { style: { weight: 700 } },
    };
  });
  const res = buildAtoms({ glyphs, items: [] }, { width: 595, height: 842, M: [1, 0, 0, 1, 0, 0] });
  assert.equal(res.textAtoms.length, 1);
  assert.equal(res.textAtoms[0].text, 'ÖĞRETMEN');
});

test('Faz 4: extractGridTable rejects 5-column vertical stripe schema with <3 horizontal lines and diagonal geometry diagrams', () => {
  const stripeGfx = [
    { kind: 'path', stroke: true, b: { x0: 40, y0: 100, x1: 540, y1: 101 } },
    { kind: 'path', stroke: true, b: { x0: 40, y0: 130, x1: 540, y1: 131 } },
    ...Array.from({ length: 6 }, (_, i) => ({ kind: 'path', stroke: true, b: { x0: 40 + i * 100, y0: 100, x1: 41 + i * 100, y1: 280 } })),
  ];
  const stripeLines = [
    mkLine('Dil', 60, 108), mkLine('Din', 160, 108), mkLine('Tarih', 260, 108),
    mkLine('Ortak', 60, 160), mkLine('İnanç', 160, 160),
  ];
  const stripeRes = extractGridTable({ atoms: { gfx: stripeGfx } }, { src: { x: 35, y: 95, w: 510, h: 195 } }, stripeLines);
  assert.equal(stripeRes.cells.length, 0);

  // Geometry hexagon/angle diagram with diagonal strokes + short labels
  const geomGfx = [
    { kind: 'path', stroke: true, b: { x0: 60, y0: 100, x1: 260, y1: 101 } },
    { kind: 'path', stroke: true, b: { x0: 60, y0: 160, x1: 260, y1: 161 } },
    { kind: 'path', stroke: true, b: { x0: 60, y0: 220, x1: 260, y1: 221 } },
    { kind: 'path', stroke: true, b: { x0: 60, y0: 100, x1: 61, y1: 220 } },
    { kind: 'path', stroke: true, b: { x0: 160, y0: 100, x1: 161, y1: 220 } },
    { kind: 'path', stroke: true, b: { x0: 260, y0: 100, x1: 261, y1: 220 } },
    { kind: 'path', fill: false, stroke: true, b: { x0: 60, y0: 100, x1: 240, y1: 210 }, item: { nCurves: 0, cmds: [{ op: 'M', pts: [60, 100] }, { op: 'L', pts: [160, 160] }, { op: 'L', pts: [240, 210] }] } },
  ];
  const geomLines = [mkLine('A', 70, 110), mkLine('B', 170, 110), mkLine('120°', 70, 170), mkLine('6 br', 170, 170)];
  const geomRes = extractGridTable({ M: [1, 0, 0, 1, 0, 0], atoms: { gfx: geomGfx } }, { src: { x: 50, y: 90, w: 220, h: 140 } }, geomLines);
  assert.equal(geomRes.cells.length, 0);
});

test('Faz 4: extractGridTable detects colSpan + rowSpan and locks fixed column indices when middle cells are empty', () => {
  // 3 cols: x=[50, 150, 250, 350], 3 rows: y=[100, 130, 160, 190]
  // Row 0: full 3-col spanning header [50..350] (no interior vertical borders in [100..130])
  // Col 0, Row 1..2: 2-row merged cell [130..190] (no horizontal border between row 1 & 2 in col 0)
  // Row 1 Col 1 empty, Row 1 Col 2 = "R1C2" -> col index MUST stay 2 (not shift to 1)
  const gfx = [
    // Horizontal lines
    { kind: 'path', stroke: true, b: { x0: 50, y0: 100, x1: 350, y1: 101 } },
    { kind: 'path', stroke: true, b: { x0: 50, y0: 130, x1: 350, y1: 131 } },
    { kind: 'path', stroke: true, b: { x0: 150, y0: 160, x1: 350, y1: 161 } }, // missing in col 0 [50..150] -> rowSpan=2
    { kind: 'path', stroke: true, b: { x0: 50, y0: 190, x1: 350, y1: 191 } },
    // Vertical lines
    { kind: 'path', stroke: true, b: { x0: 50, y0: 100, x1: 51, y1: 190 } },
    { kind: 'path', stroke: true, b: { x0: 150, y0: 130, x1: 151, y1: 190 } }, // starts at y=130 -> row 0 spans across col 0..2
    { kind: 'path', stroke: true, b: { x0: 250, y0: 130, x1: 251, y1: 190 } },
    { kind: 'path', stroke: true, b: { x0: 350, y0: 100, x1: 351, y1: 190 } },
  ];
  const lines = [
    mkLine('TAKViM BASLIGI', 140, 110),
    mkLine('I. Dönem', 70, 152),
    mkLine('R1C2', 270, 140),
    mkLine('R2C1', 170, 170),
    mkLine('R2C2', 270, 170),
  ];
  const res = extractGridTable({ atoms: { gfx } }, { src: { x: 45, y: 95, w: 310, h: 100 } }, lines);
  assert.equal(res.cells.length, 5);
  const hdr = res.cells.find((c) => c.cell.row === 0 && c.cell.col === 0);
  const d1 = res.cells.find((c) => c.cell.row === 1 && c.cell.col === 0);
  const r1c2 = res.cells.find((c) => c.cell.row === 1 && c.cell.col === 2);
  assert.equal(hdr.cell.colSpan, 3);
  assert.equal(d1.cell.rowSpan, 2);
  assert.ok(r1c2, 'R1C2 stays fixed at col 2 despite empty col 1');
});

test('Faz 4: isGenuinePhotoGrid rejects info cards (avatar+logo / long text) and sortSectionsByRowBand keeps 3x3 flowchart row order', () => {
  const logoAndAvatar = [
    { type: 'photo', w: 32, h: 32, deleted: false },
    { type: 'photo', w: 140, h: 160, deleted: false },
  ];
  assert.equal(isGenuinePhotoGrid(logoAndAvatar, null, true), false);

  const twoCardsWithLongText = [
    { type: 'photo', w: 100, h: 100, deleted: false },
    { type: 'photo', w: 100, h: 100, deleted: false },
  ];
  const secsLong = [{ badge: false, o: { deleted: false }, model: { text: 'a'.repeat(130) } }];
  assert.equal(isGenuinePhotoGrid(twoCardsWithLongText, secsLong, true), false);

  const uniformGrid = [
    { type: 'photo', w: 110, h: 90, deleted: false },
    { type: 'photo', w: 112, h: 92, deleted: false },
    { type: 'photo', w: 108, h: 88, deleted: false },
  ];
  assert.equal(isGenuinePhotoGrid(uniformGrid, [{ badge: true, o: {}, model: { text: '1' } }], true), true);

  // 3x3 flowchart: right-top 3-line card starts 4pt higher in y than left-top 2-line card,
  // but same center-Y band -> left-top MUST stay before right-top!
  const cards = [
    { id: 'r0c2', x: 380, y: 100, _h: 48, o: {}, model: {} }, // centerY = 124
    { id: 'r0c0', x: 40, y: 106, _h: 34, o: {}, model: {} },  // centerY = 123
    { id: 'r0c1', x: 210, y: 106, _h: 34, o: {}, model: {} }, // centerY = 123
    { id: 'r1c0', x: 40, y: 200, _h: 34, o: {}, model: {} },  // centerY = 217
  ];
  sortSectionsByRowBand(cards);
  assert.deepEqual(cards.map((c) => c.id), ['r0c0', 'r0c1', 'r0c2', 'r1c0']);
});

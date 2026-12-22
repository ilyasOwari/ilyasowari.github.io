import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { extractGridTable } from '../src/engines/text/textModelTables.js';
import { cascadeRoomBelow, roomBelow } from '../src/ui/modals/ae/aeFitRoom.js';
import { fitBack } from '../src/model/photoOps.js';
import { sortSectionsByRowBand } from '../src/ui/modals/areaEditorObjects.js';
import { setupAeRowSync } from '../src/ui/modals/ae/aeRowSync.js';
import { detectSymmetricGrid } from '../src/ui/modals/ae/aeTablePromote.js';

test('fix55.1: applyTextEdit grows downward at k=1 without widening right gap when explicit new lines are added', async () => {
  await loadStd14().catch(() => null);
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  // Container box with 2 lines inside
  page.drawRectangle({ x: 80, y: 690, width: 160, height: 50, borderColor: rgb(0.2, 0.3, 0.7), borderWidth: 1, color: rgb(1, 1, 1) });
  page.drawText('Line one here', { x: 92, y: 722, size: 11, font, color: rgb(0.1, 0.1, 0.1) });
  page.drawText('Line two here', { x: 92, y: 706, size: 11, font, color: rgb(0.1, 0.1, 0.1) });

  const { doc } = await loadPdfLib(await pdf.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const avail = new FontAvailability(doc.context);
  const part = an.seg.blocks[0].parts.find((p) => openAllModels(an, p).length > 0);
  const [model] = openAllModels(an, part);

  const editedParas = [
    ...model.paras,
    { text: 'Line three added' },
    { text: 'Line four added' },
  ];
  const res = await applyTextEdit({
    an, part, model, paras: editedParas, avail,
    canGrow: (d) => d < 120, canGrowX: (dx) => dx < 80, canGrowLeft: () => false,
  });
  assert.equal(res.edit.deltaX || 0, 0, 'explicit new paragraphs must not widen right edge unnecessarily');
  assert.ok(res.edit.delta > 15, 'explicit new paragraphs grow downward cleanly');
});

test('fix55.2: cascadeRoomBelow sums free vertical gaps between blocks below R', () => {
  const T = {
    R: { x: 40, y: 100, w: 200, h: 100 },
    ctx: { ids: ['a'] },
    page: {
      h: 842,
      blocks: [
        { id: 'a', x: 40, y: 100, bw: 200, bh: 100 },
        { id: 'mid', x: 40, y: 300, bw: 200, bh: 40 },
        { id: 'footer', x: 40, y: 780, bw: 200, bh: 30 },
      ],
    },
  };
  assert.equal(roomBelow(T), 842 - 8 - 810, 'legacy roomBelow stays unchanged');
  const cascade = cascadeRoomBelow(T);
  // 842 - 8 - 200 = 634 total below; occupied = (40+1) + (30+1) = 72 -> 562pt free
  assert.ok(cascade > 500, `cascadeRoomBelow must count inter-block vertical gaps (got ${cascade})`);
});

test('fix55.3: fitBack keeps block inside its column on a 2-column page when widened', () => {
  const cols = [
    ...Array.from({ length: 4 }, (_, i) => ({ id: `L${i}`, x: 40, y: 100 + i * 110, bw: 210, bh: 40, s: 1, parts: [] })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `R${i}`, x: 325, y: 100 + i * 110, bw: 210, bh: 40, s: 1, parts: [] })),
  ];
  const target = { id: 'T', x: 330, y: 550, bw: 200, bh: 50, s: 1, parts: [{ dx: 0, dy: 0, dw: 200, dh: 50, sc: 1 }] };
  const page = { w: 595, h: 842, blocks: [...cols, target] };
  fitBack(page, target, { x: 330, y: 550, w: 150, h: 50 });
  assert.ok(target.x >= 320, `2-column right block must stay in right column (got x=${target.x})`);
});

test('fix55.4: sortSectionsByRowBand preserves column-aware reading order across multi-block groups', () => {
  const mkSec = (groupId, x, y, w = 180, h = 24) => ({
    groupId, x, y, _h: h, o: { w, h }, model: { text: groupId, lines: [], paras: [] },
  });
  const secs = [
    mkSec('gL1', 40, 120),
    mkSec('gR1', 330, 120),
    mkSec('gL2', 40, 260),
    mkSec('gR2', 330, 260),
    mkSec('gL3', 40, 400),
    mkSec('gR3', 330, 400),
    mkSec('gL4', 40, 540),
    mkSec('gR4', 330, 540),
  ];
  sortSectionsByRowBand(secs);
  assert.deepEqual(secs.map((s) => s.groupId), ['gL1', 'gL2', 'gL3', 'gL4', 'gR1', 'gR2', 'gR3', 'gR4']);
});

test('fix55.5: aeRowSync pushes table below growing stem and ignores side-column objects', () => {
  const stem = { id: 's1', type: 'text', x: 50, y: 100, w: 200, h: 60, _base: { x: 50, y: 100, w: 200, h: 40 } };
  const tblBelow = { id: 't1', type: 'text', x: 60, y: 155, w: 180, h: 30, cell: { row: 0, col: 0, n: 2 } };
  const sideCol = { id: 'r1', type: 'text', x: 330, y: 155, w: 180, h: 30 };
  const objs = [stem, tblBelow, sideCol];
  const { adjustEnclosureAndSibs } = setupAeRowSync({
    objs, isUnit: () => false, scaleOf: () => 1, place: () => {}, render: () => {},
  });
  adjustEnclosureAndSibs(stem, 100, 40, 140);
  assert.ok(tblBelow.y > 155, `table below growing stem must shift down (got y=${tblBelow.y})`);
  assert.equal(sideCol.y, 155, 'side-column object must not shift down');
});

test('fix55.6: extractGridTable prunes <8pt sliver dividers into real column count', () => {
  const gfx = [
    // Horizontal lines: y=100, 130, 160
    { kind: 'path', stroke: true, b: { x0: 50, y0: 100, x1: 250, y1: 101 } },
    { kind: 'path', stroke: true, b: { x0: 50, y0: 130, x1: 250, y1: 131 } },
    { kind: 'path', stroke: true, b: { x0: 50, y0: 160, x1: 250, y1: 161 } },
    // Vertical lines: x=50, 145, 150 (5pt phantom sliver!), 250
    { kind: 'path', stroke: true, b: { x0: 50, y0: 100, x1: 51, y1: 160 } },
    { kind: 'path', stroke: true, b: { x0: 145, y0: 100, x1: 146, y1: 160 } },
    { kind: 'path', stroke: true, b: { x0: 150, y0: 100, x1: 151, y1: 160 } },
    { kind: 'path', stroke: true, b: { x0: 250, y0: 100, x1: 251, y1: 160 } },
  ];
  const mkLine = (txt, x0, x1, y0) => ({
    text: txt, size: 10, baseline: y0 + 10,
    b: { x0, y0, x1, y1: y0 + 12 }, left: x0, right: x1,
    glyphs: [...txt].map((c, idx) => ({ uni: c, space: c === ' ', b: { x0: x0 + idx * 5, y0, x1: x0 + (idx + 1) * 5, y1: y0 + 12 } })),
  });
  const lines = [
    mkLine('Col A', 60, 110, 110), mkLine('Col B', 165, 215, 110),
    mkLine('Val 1', 60, 110, 140), mkLine('Val 2', 165, 215, 140),
  ];
  const res = extractGridTable({ atoms: { gfx } }, { src: { x: 48, y: 98, w: 204, h: 64 } }, lines);
  assert.ok(res.cells.length >= 4);
  assert.equal(res.cells[0].cell.n, 2, '5pt phantom sliver must merge so table has 2 columns');
});

test('fix55.7: detectSymmetricGrid identifies >=2x2 non-table grids and skips prose / TRUE-FALSE grids', () => {
  const mk = (txt, x, y, w = 80, h = 18) => ({
    x, y, _h: h, o: { w, h }, model: { text: txt },
  });
  const gridSecs = [
    mk('Name', 50, 100), mk('Age', 160, 100),
    mk('Alex', 50, 130), mk('12', 160, 130),
    mk('Clara', 50, 160), mk('13', 160, 160),
  ];
  const g = detectSymmetricGrid(gridSecs);
  assert.ok(g && g.cols === 2 && g.rows.length === 3);

  const tfSecs = [
    mk('TRUE', 250, 100), mk('FALSE', 340, 100),
    mk('TRUE', 250, 130), mk('FALSE', 340, 130),
  ];
  assert.equal(detectSymmetricGrid(tfSecs), null, 'TRUE/FALSE grid must not promote to table');
});

test('fix55.8: areaEditor group/cell separation, te-group-sep, and aeToolbar manual Tablo button removed (fix151)', () => {
  const aeSrc = readFileSync(new URL('../src/ui/modals/areaEditor.js', import.meta.url), 'utf8');
  assert.match(aeSrc, /te-group-sep/);
  assert.match(aeSrc, /if\s*\(T\.sections\[j\]\.model\s*&&\s*T\.sections\[j\]\.model\.cell\)\s*break/);
  const tbSrc = readFileSync(new URL('../src/ui/modals/ae/aeToolbar.js', import.meta.url), 'utf8');
  assert.doesNotMatch(tbSrc, /te-make-table/, 'fix151: buggy manual Tablo promote button removed from Düzenle');
  assert.doesNotMatch(tbSrc, /promoteGridToTable/);
  const slotsSrc = readFileSync(new URL('../src/ui/modals/ae/aeTableSlots.js', import.meta.url), 'utf8');
  assert.match(slotsSrc, /bestSpecific \|\| bestBackdrop/);
});

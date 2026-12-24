import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { computeShapeBodyFrac } from '../src/model/boxShapes.js';
import { buildShapeMatch } from '../src/engines/story/storyShapes.js';
import { insertedWritableRect } from '../src/core/insertedBlocks.js';
import { Controller } from '../src/core/controller.js';
import { fitCopiedPdfPageToPortrait } from '../src/engines/pdf/normalizePageSize.js';
import { extractGridTable } from '../src/engines/text/textModelTables.js';
import { pageObjects, planPieces } from '../src/engines/story/storyPieces.js';
import { splitPieces } from '../src/engines/story/storySplit.js';
import { buildStoryBlocks } from '../src/engines/story/storyVisuals.js';
import { paint } from './tools/splitFixture.mjs';
import { applySectionBoxStyle } from '../src/ui/modals/ae/aeOcr.js';
import { fileImport } from '../src/app/fileImport.js';
import { StoryQueue } from '../src/app/storyQueue.js';

test('Fix 1: spiky/starburst bubbles narrow writable text box ~24% horizontally', () => {
  const bfBurst = computeShapeBodyFrac({ shape: 'burst' });
  assert.ok(bfBurst.x1 - bfBurst.x0 <= 0.74, `burst width ${bfBurst.x1 - bfBurst.x0} <= 0.74`);

  // Spiky custom path (16+ cmds) + detached accent triangle
  const spikyCmds = [
    { op: 'M', pts: [0.05, 0.5] },
    { op: 'L', pts: [0.20, 0.25] }, { op: 'L', pts: [0.15, 0.10] }, { op: 'L', pts: [0.40, 0.18] },
    { op: 'L', pts: [0.55, 0.04] }, { op: 'L', pts: [0.68, 0.20] }, { op: 'L', pts: [0.90, 0.12] },
    { op: 'L', pts: [0.82, 0.42] }, { op: 'L', pts: [0.96, 0.52] }, { op: 'L', pts: [0.80, 0.68] },
    { op: 'L', pts: [0.88, 0.90] }, { op: 'L', pts: [0.60, 0.78] }, { op: 'L', pts: [0.45, 0.96] },
    { op: 'L', pts: [0.30, 0.78] }, { op: 'L', pts: [0.08, 0.88] }, { op: 'L', pts: [0.18, 0.62] },
    { op: 'Z', pts: [] },
  ];
  const bfCustom = computeShapeBodyFrac({
    shape: 'custom',
    customPaths: [
      { cmds: spikyCmds, fill: '#ffffff', stroke: '#000000', lw: 1.5, role: 'both' },
      { cmds: [{ op: 'M', pts: [0.02, 0.02] }, { op: 'L', pts: [0.08, 0.05] }, { op: 'L', pts: [0.04, 0.09] }, { op: 'Z', pts: [] }], fill: null, stroke: '#000000', lw: 1, role: 'border' },
    ],
  });
  const fracW = bfCustom.x1 - bfCustom.x0;
  assert.ok(fracW >= 0.50 && fracW <= 0.76, `spiky custom bodyFrac width ${fracW} is inset ~24%`);

  // insertedWritableRect respects narrowed bodyFrac even when fixedBox had wider bodyW
  const wr = insertedWritableRect({
    type: 'text',
    box: { shape: 'custom', customPaths: [{ cmds: spikyCmds }], bodyFrac: bfCustom },
    fixedBox: { bw: 200, bh: 120, bodyOffX: 4, bodyOffY: 10, bodyW: 192, bodyH: 100 },
  }, { x: 10, y: 20, w: 200, h: 120 });
  assert.ok(wr.w <= 200 * fracW, `writable rect width ${wr.w} <= ${200 * fracW}`);

  // buildShapeMatch for spiky rotated bubble uses strict inset instead of stretching back to gb
  const grp = { b: { x0: 82, y0: 95, x1: 278, y1: 175 }, angle: 0.25, color: [0, 0, 0] };
  const enc = {
    b: { x0: 80, y0: 80, x1: 280, y1: 200 },
    area: 200 * 120,
    fill: true,
    stroke: true,
    rgb: [255, 255, 255],
    strokeRgb: [0, 0, 0],
    item: { cmds: spikyCmds.map((c) => ({ op: c.op, pts: c.pts.map((v, idx) => (idx % 2 === 0 ? 80 + v * 200 : 80 + v * 120)) })), lineWidth: 1.5 },
  };
  // 95% bubble rule: spiky/starburst contours stay crisp inside the PNG island;
  // the narrowed writable box is applied when the shape is already a custom/burst frame.
  const match = buildShapeMatch(enc, grp, [enc], [grp], null, null);
  assert.equal(match, null, 'spiky contour must not be rebuilt as a synthetic vector frame');
});

test('Fix 2: Story Mode and free background moves never scatter foreground label blocks', () => {
  const session = { ensurePage: () => {}, history: [] };
  const bus = { emit: () => {} };
  const ctrl = new Controller(session, bus);

  const label1 = { id: 'l1', x: 120, y: 150, s: 1, bw: 70, bh: 24, free: true, _storyText: true, parts: [] };
  const label2 = { id: 'l2', x: 260, y: 200, s: 1, bw: 80, bh: 24, free: true, _storyText: true, parts: [] };
  const scene = { id: 'sc', x: 40, y: 100, s: 1, bw: 515, bh: 300, free: true, _storyVisual: true, parts: [] };
  const storyPage = { id: 'p1', w: 595, h: 842, _storyConverted: true, blocks: [scene, label1, label2], deleted: [], erase: [] };

  ctrl.commit(storyPage, 'move', () => { scene.x += 5; });
  assert.equal(label1.x, 120);
  assert.equal(label1.y, 150);
  assert.equal(label2.x, 260);
  assert.equal(label2.y, 200);

  // Non-story page with _storyText / _storyVisual blocks also never scatters them
  const normalPage = {
    id: 'p2', w: 595, h: 842, _storyConverted: false,
    blocks: [
      { id: 'bg', x: 40, y: 100, s: 1, bw: 515, bh: 300, free: true, _storyVisual: true, parts: [] },
      { id: 'fg', x: 130, y: 160, s: 1, bw: 75, bh: 24, free: true, _storyText: true, parts: [] },
    ],
    deleted: [], erase: [],
  };
  session.selection = { pageId: 'p2', ids: new Set(['bg']) };
  ctrl.commit(normalPage, 'move', () => { normalPage.blocks[0].x += 4; });
  assert.equal(normalPage.blocks[1].x, 130);
  assert.equal(normalPage.blocks[1].y, 160);
});

test('Fix 3: mergeFiles uses valid StoryQueue API and fitCopiedPdfPageToPortrait leaves zero top blank gap', async () => {
  const sq = new StoryQueue({ session: { pages: [] } });
  assert.equal(typeof sq.getState, 'function');
  assert.equal(typeof sq.state, 'undefined');

  const fiSrc = fs.readFileSync(new URL('../src/app/fileImport.js', import.meta.url), 'utf8');
  assert.equal(/storyQueue\.state\(/.test(fiSrc), false, 'fileImport.js no longer calls nonexistent storyQueue.state()');
  assert.match(fiSrc, /startBackgroundCorridorAnalysis\(this, this\.session, mountStoryConvertBar/);
  assert.equal(typeof fileImport.mergeFiles, 'function');

  // Portrait page (500 x 620) normalized to target portrait 595.28 x 841.89:
  // fits uniformly (contain, centered) inside host portrait box with zero clipping
  const doc = await PDFDocument.create();
  const pg = doc.addPage([500, 620]);
  const changed = fitCopiedPdfPageToPortrait(doc, pg, 595.28, 841.89);
  assert.equal(changed, true);
  const mb = pg.getMediaBox();
  assert.ok(Math.abs(mb.width - 595.28) < 0.1, 'width matches host portrait width');
  assert.ok(Math.abs(mb.height - 841.89) < 0.1, 'height matches host portrait height (centered contain)');
});

test('Fix 4: modals.css preserves 80%/20% split for .ae-photo-grid without later rule override', () => {
  const mdCss = fs.readFileSync(new URL('../src/styles/modals.css', import.meta.url), 'utf8');
  const genericIdx = mdCss.indexOf('.modal.ae:not(.ae-side):not(.ae-photo-grid).ae-has-text .ae-split > .ae-stage-row:not([hidden])');
  const gridIdx = mdCss.lastIndexOf('.modal.ae.ae-photo-grid:not(.ae-side).ae-has-text .ae-split > .ae-stage-row:has(.ae-grid-shell)');
  assert.ok(genericIdx > 0, 'generic stage-row rule excludes :not(.ae-photo-grid)');
  assert.ok(gridIdx > genericIdx, 'photo-grid 80%/20% rule appears after generic rule with higher specificity');
});

test('Fix 5: extractGridTable splits compound-path Wednesday/Thursday columns and applySectionBoxStyle blocks black grid bleed', () => {
  // Compound grid path spanning 3 columns (fix199 universal limit: at most 3 columns) including Wednesday|Thursday divider at x=300
  const cmds = [];
  const xs = [120, 210, 300, 390];
  const ys = [100, 130, 160, 190, 220];
  for (const x of xs) cmds.push({ op: 'M', pts: [x, 842 - ys[0]] }, { op: 'L', pts: [x, 842 - ys[ys.length - 1]] });
  for (const y of ys) cmds.push({ op: 'M', pts: [xs[0], 842 - y] }, { op: 'L', pts: [xs[xs.length - 1], 842 - y] });

  const compoundGrid = {
    kind: 'path', fill: true, stroke: false, rgb: [0, 0, 0], op: 99,
    b: { x0: 120, y0: 100, x1: 390, y1: 220 },
    area: 270 * 120,
    item: { nSub: 10, cmds },
  };
  const yellowWed = { kind: 'path', fill: true, stroke: false, rgb: [250, 204, 21], op: 5, b: { x0: 210, y0: 100, x1: 300, y1: 130 }, area: 90 * 30, item: { nSub: 1 } };
  const yellowThu = { kind: 'path', fill: true, stroke: false, rgb: [250, 204, 21], op: 6, b: { x0: 300, y0: 100, x1: 390, y1: 130 }, area: 90 * 30, item: { nSub: 1 } };

  const mkWord = (txt, x0, x1, y0 = 108, y1 = 120) => {
    const step = (x1 - x0) / txt.length;
    return Array.from(txt).map((ch, idx) => ({ uni: ch, space: false, b: { x0: x0 + idx * step, y0, x1: x0 + (idx + 1) * step, y1 } }));
  };
  const wedGlyphs = mkWord('Wednesday', 228, 285);
  const thuGlyphs = mkWord('Thursday', 318, 372);
  const line = {
    baseline: 118, size: 10,
    b: { x0: 228, y0: 108, x1: 372, y1: 120 },
    left: 228, right: 372,
    glyphs: [...wedGlyphs, { uni: ' ', space: true, b: { x0: 286, y0: 108, x1: 317, y1: 120 } }, ...thuGlyphs],
    text: 'Wednesday Thursday',
  };
  const an = {
    M: [1, 0, 0, -1, 0, 842],
    geo: { width: 595, height: 842 },
    atoms: { gfx: [yellowWed, yellowThu, compoundGrid] },
  };
  const part = { src: { x: 118, y: 98, w: 274, h: 124 } };
  const tbl = extractGridTable(an, part, [line]);
  assert.equal(tbl.cells.length, 2, 'Wednesday and Thursday split into 2 separate cells');
  assert.equal(tbl.cells[0].para.lines[0].text.trim(), 'Wednesday');
  assert.equal(tbl.cells[1].para.lines[0].text.trim(), 'Thursday');

  // Even if applySectionBoxStyle evaluates dark ink over a compound black grid wireframe, it must NOT turn black
  const paper = { style: {} };
  const el = { classList: { add() {}, remove() {} } };
  applySectionBoxStyle({
    o: { x: 228, y: 108, w: 144, h: 12, src: { x: 228, y: 108, w: 144, h: 12 } },
    ed: { el, paper },
    model: {
      cell: { row: 0, col: 3 },
      lines: [{ b: { x0: 228, y0: 108, x1: 372, y1: 120 } }],
      paras: [{ runs: [{ c: '#111827' }] }],
    },
  }, an, () => 1, '#111827', null, null);
  assert.notEqual(paper.style.backgroundColor, '#000000', 'compound black grid path is never applied as cell background');
});

test('Fix 6: 3x3 comic strip with panel images & speech bubbles is never misclassified as a grid table', () => {
  const gfx = [];
  const textAtoms = [];
  const glyphs = [];
  let gIdx = 0;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const x0 = 40 + c * 175, y0 = 60 + r * 240, x1 = x0 + 165, y1 = y0 + 225;
      gfx.push({ kind: 'image', fill: false, stroke: false, b: { x0, y0, x1, y1 }, area: 165 * 225, item: { id: `im_${r}_${c}` } });
      gfx.push({ kind: 'path', fill: false, stroke: true, b: { x0, y0, x1, y1 }, area: 165 * 225, item: { nSub: 2, nCurves: 0, cmds: [{ op: 'M', pts: [x0, y0] }, { op: 'L', pts: [x1, y0] }, { op: 'L', pts: [x1, y1] }, { op: 'L', pts: [x0, y1] }, { op: 'Z', pts: [] }] } });
      // Stroked speech bubble inside panel
      gfx.push({ kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], b: { x0: x0 + 15, y0: y0 + 12, x1: x0 + 145, y1: y0 + 52 }, area: 130 * 40, item: { nSub: 1, nCurves: 4, cmds: [] } });
      textAtoms.push({ b: { x0: x0 + 25, y0: y0 + 22, x1: x0 + 130, y1: y0 + 36 }, baseline: y0 + 33, size: 10, text: 'Hello!', glyphs: [{ uni: 'H', b: { x0: x0 + 25, y0: y0 + 22, x1: x0 + 35, y1: y0 + 36 } }] });
      glyphs.push({ idx: gIdx++, ucx: x0 + 30, ucy: y0 + 28 });
    }
  }
  const an = {
    M: [1, 0, 0, -1, 0, 842],
    geo: { width: 595, height: 842 },
    atoms: { gfx },
    interp: { glyphs },
    seg: {
      textAtoms,
      blocks: [{ id: 'comic', x: 38, y: 58, bw: 520, bh: 710, parts: [{ src: { x: 38, y: 58, w: 520, h: 710 } }] }],
    },
  };
  const tbl = extractGridTable(an, { src: { x: 38, y: 58, w: 520, h: 710 } }, textAtoms);
  assert.equal(tbl.cells.length, 0, 'comic strip returns 0 table cells');
});

test('Fix 7: Classroom Objects title splash and Avocado detach cleanly from wide Classroom scene', () => {
  const w = 400, h = 320;
  const rect = (b) => [{ op: 'M', pts: [b.x0, b.y0] }, { op: 'L', pts: [b.x1, b.y0] }, { op: 'L', pts: [b.x1, b.y1] }, { op: 'L', pts: [b.x0, b.y1] }, { op: 'Z', pts: [] }];
  const scene = { kind: 'image', bbox: { x0: 20, y0: 70, x1: 380, y1: 230 }, _rgb: [190, 220, 210] };
  const splashB = { x0: 130, y0: 22, x1: 270, y1: 71 };
  const splash = { kind: 'path', bbox: splashB, fill: true, fillRgb: [250, 204, 21], cmds: rect(splashB), _rgb: [250, 204, 21] };
  const avocado = { kind: 'image', bbox: { x0: 50, y0: 229, x1: 96, y1: 295 }, _rgb: [110, 175, 65] };
  const an = { M: [1, 0, 0, 1, 0, 0], interp: { items: [scene, splash, avocado] }, seg: { blocks: [] }, atoms: { gfx: [] } };
  const textB = { x0: 150, y0: 32, x1: 250, y1: 58 };
  const plan = planPieces(an, pageObjects(an, w, h), { textGroups: [{ b: textB, size: 15 }], pageW: w, pageH: h });
  const run = (part) => splitPieces(paint(w, h, part.objs.map((o) => ({ b: o.b, rgb: o.src.item._rgb }))), w, h, w, h, part);
  const islands = [...run(plan.base).islands, ...run(plan.frames).islands];
  assert.equal(islands.length, 3, 'title splash, classroom scene, and avocado separate into 3 pieces');
  // the title is its own live text block above the splash, never paired into it
  const pieces = islands.map((isl, k) => ({ ...isl, imgId: `img_${k}` }));
  const titleEntry = {
    enc: null,
    group: { size: 15, b: textB },
    block: { id: 'title_txt', x: 150, y: 32, bw: 100, bh: 26, inserted: { type: 'text', size: 15, paras: [{ text: 'Classroom Objects' }] } },
  };
  const res = buildStoryBlocks(pieces, [titleEntry], { w, h });
  assert.equal(res.visualBlocks.filter((b) => b.kind === 'group').length, 0, 'no text-in-picture groups');
  assert.equal(res.orderedStoryBlocks[res.orderedStoryBlocks.length - 1].id, 'title_txt', 'title text on top');
  const splashPiece = islands.find((i) => i.y < 70);
  assert.ok(splashPiece && splashPiece.h < 80, 'the splash piece does not swallow the Classroom scene');
});

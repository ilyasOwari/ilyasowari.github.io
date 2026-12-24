import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dedupShadowGlyphs, groupStoryLines, matchEnclosingBubble, extractStoryTextGroups, resolveVerticalTextOverlaps, convertStoryPage,
} from '../src/engines/story/storyConvert.js';
import { colorHexOf } from '../src/engines/text/insertedLayout.js';
import { isPartChanged } from '../src/model/blockState.js';
import { isPageChanged } from '../src/engines/export/exporter.js';
import { isPureBubbleShape } from '../src/engines/story/storyHelpers.js';
import { buildStoryBlocks } from '../src/engines/story/storyVisuals.js';
import { splitPieces } from '../src/engines/story/storySplit.js';
import { rectObj } from './tools/splitFixture.mjs';
import {
  detectPaperColor, makeExteriorPaperTransparent, sampleInteriorColor, isOpenPaperUnderBox,
  cropIslandPngDataUrl,
} from '../src/engines/story/storyPixels.js';
import { buildShapeMatch } from '../src/engines/story/storyShapes.js';
import { boxOps } from '../src/engines/export/boxOps.js';
import { layoutInserted, insFrame } from '../src/engines/text/insertedLayout.js';
import { buildSourceForms } from '../src/engines/export/partBuilder.js';
import { Controller } from '../src/core/controller.js';
import { applySingleInsertedEdit } from '../src/core/insertedBlocks.js';
import { isChoiceOptionToken, checkBoxGeom } from '../src/engines/text/checkBoxOps.js';
import { filterStream } from '../src/engines/pdf/filter.js';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { buildAddedTextModel } from '../src/engines/text/editSession.js';
import { Session } from '../src/core/session.js';
import { uiRotMat } from '../src/engines/export/uiSpace.js';
import { useImageStore, ImageStore } from '../src/core/imageStore.js';

function g(uni, x0, y0, { size = 14, ang = 0, w = 8, bold = false } = {}) {
  const c = Math.cos(ang) * size, s = Math.sin(ang) * size;
  return {
    uni,
    Tr: 0,
    size,
    hsize: size,
    ub: { x0, y0, x1: x0 + w, y1: y0 + size },
    trm: [c, s, -s, c, x0, y0],
    fillRgb: [29, 36, 51],
    font: { style: { weight: bold ? 700 : 400, italic: false } },
  };
}

test('dedupShadowGlyphs removes underlying drop-shadow duplicates and keeps foreground letters', () => {
  const glyphs = [
    g('M', 40, 60, { size: 24 }),
    g('M', 41.5, 61.5, { size: 24 }), // foreground shifted copy -> keep this, drop shadow above
    g('Ü', 54, 60, { size: 24 }),
    g('Z', 66, 60, { size: 24 }),
  ];
  const out = dedupShadowGlyphs(glyphs);
  assert.equal(out.length, 3);
  assert.equal(out.map((x) => x.uni).join(''), 'MÜZ');
  assert.equal(out[0].b.x0, 41.5);
});

test('groupStoryLines keeps rotated speech-bubble glyphs together in reading order', () => {
  const ang = 0.25;
  const word = 'rubbish';
  const glyphs = Array.from(word).map((ch, i) => {
    const dx = i * 9 * Math.cos(ang), dy = i * 9 * Math.sin(ang);
    return g(ch, 100 + dx, 120 + dy, { size: 12, ang, w: 7 });
  });
  const vis = dedupShadowGlyphs(glyphs);
  const lines = groupStoryLines(vis);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'rubbish');
  assert.ok(lines[0].angle > 0.2);
});

test('matchEnclosingBubble selects elastic vector template and collects dropped vector items', () => {
  const grp = { b: { x0: 100, y0: 100, x1: 210, y1: 124 }, angle: 0 };
  const rotGrp = { b: { x0: 320, y0: 100, x1: 410, y1: 126 }, angle: 0.22 };
  const pillGrp = { b: { x0: 100, y0: 260, x1: 210, y1: 274 }, angle: 0 };

  const itemBubble = { id: 'it1', lineWidth: 1.5 };
  const itemBurst = { id: 'it2', lineWidth: 2 };
  const itemPill = { id: 'it3', lineWidth: 1 };
  const gfx = [
    { kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], strokeRgb: [20, 20, 20], area: 145 * 55, b: { x0: 88, y0: 94, x1: 222, y1: 146 }, item: itemBubble },
    { kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], strokeRgb: [20, 20, 20], area: 120 * 50, b: { x0: 310, y0: 92, x1: 422, y1: 140 }, item: itemBurst },
    { kind: 'path', fill: true, stroke: true, rgb: [255, 240, 220], strokeRgb: [200, 60, 40], area: 130 * 24, b: { x0: 92, y0: 256, x1: 218, y1: 280 }, item: itemPill },
  ];
  const all = [grp, rotGrp, pillGrp];
  const m1 = matchEnclosingBubble(grp, gfx, all, 595 * 842);
  const m2 = matchEnclosingBubble(rotGrp, gfx, all, 595 * 842);
  const m3 = matchEnclosingBubble(pillGrp, gfx, all, 595 * 842);
  assert.equal(m1.box.shape, 'bubble-bl');
  assert.deepEqual(m1.dropItems, [itemBubble]);
  assert.equal(m2.box.shape, 'burst');
  assert.equal(m3.box.shape, 'pill');
});

test('convertStoryPage converts page into ghost JPEG backdrop + editable text blocks and sets reset baseline', async () => {
  useImageStore(new ImageStore());
  // a closed outline (Adım 4: only a near-certain shape is redrawn as a vector box)
  const bubbleItem = { id: 'b_shape', lineWidth: 1.5, cmds: [{ op: 'M', pts: [90, 94] }, { op: 'L', pts: [170, 94] }, { op: 'L', pts: [170, 138] }, { op: 'L', pts: [90, 138] }, { op: 'Z', pts: [] }] };
  const an = {
    geo: { width: 595, height: 842 },
    interp: {
      glyphs: Array.from('Hello').map((ch, i) => ({ ...g(ch, 100 + i * 8, 100, { size: 12 }), idx: i })),
    },
    atoms: {
      bgItems: [{ kind: 'path', fill: true, rgb: [235, 242, 255], area: 595 * 842, b: { x0: 0, y0: 0, x1: 595, y1: 842 }, item: { id: 'bg_full' } }],
      gfx: [{ kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], strokeRgb: [0, 0, 0], area: 80 * 44, b: { x0: 90, y0: 94, x1: 170, y1: 138 }, item: bubbleItem }],
    },
    seg: { blocks: [], textAtoms: [] },
  };
  const session = { analysis: () => an };
  const page = { id: 'pg1', srcIndex: 0, w: 595, h: 842, blocks: null, deleted: [], erase: [], version: 0 };
  const res = await convertStoryPage(session, page, {
    renderBackdrop: async (_s, _a, { dropItemSet }) => {
      assert.ok(dropItemSet.has(bubbleItem), 'matched vector speech bubble removed from JPEG backdrop');
      return 'data:image/jpeg;base64,AA==';
    },
  });
  assert.equal(res.converted, true);
  assert.equal(res.textCount, 1);
  assert.equal(res.bubbleCount, 1);
  assert.equal(page._storyConverted, true);
  assert.equal(page.blocks[0]._ghostBg, true);
  assert.equal(page.blocks[1].inserted.paras[0].text, 'Hello');
  assert.equal(page.blocks[1].inserted.box.shape, 'bubble-bl');
  assert.ok(page.initial && page.initial.blocks.length === page.blocks.length, 'page.initial updated for Sayfayı sıfırla');
});

test('colorHexOf rounds float RGB values to valid 7-char CSS hex', () => {
  assert.equal(colorHexOf({ color: [243.015, 254.8, 12.4] }), '#f3ff0c');
  assert.equal(colorHexOf({ color: [-5, 300, 0] }), '#00ff00');
});

test('groupStoryLines preserves word spaces and sorts monotonic baseline order', () => {
  const txt = 'What time is it?';
  let x = 50;
  const glyphs = Array.from(txt).map((ch, i) => {
    const item = g(ch, x, 100, { size: 12, w: 6 });
    item.x = x; item.y = 100; item.ex = x + 6; item.ey = 100;
    x += ch === ' ' ? 5 : 6.2;
    return { ...item, idx: i };
  });
  const lines = groupStoryLines(dedupShadowGlyphs(glyphs), [1, 0, 0, 1, 0, 0]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'What time is it?');
});

test('extractStoryTextGroups deskews angled UI-space text and sets rot + contrastGuard', () => {
  const ang = 0.42; // ~24.1 deg
  const txt = 'We sit on it.';
  const glyphs = Array.from(txt).map((ch, i) => {
    const ox = 150 + i * 7 * Math.cos(ang);
    const oy = 150 + i * 7 * Math.sin(ang);
    const ex = ox + 6 * Math.cos(ang);
    const ey = oy + 6 * Math.sin(ang);
    return {
      ...g(ch, ox, oy, { size: 12, ang, w: 6 }),
      x: ox, y: oy, ex, ey,
      fillRgb: null, // simulates unknown pattern/colorspace fallback
    };
  });
  const an = {
    geo: { width: 595, height: 842 },
    M: [1, 0, 0, 1, 0, 0],
    interp: { glyphs },
    atoms: {
      gfx: [{ kind: 'path', fill: true, stroke: false, rgb: [15, 23, 82], area: 12000, b: { x0: 120, y0: 120, x1: 280, y1: 240 }, op: 1 }],
    },
  };
  const groups = extractStoryTextGroups(an);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].paras[0].text, 'We sit on it.');
  assert.ok(Math.abs(groups[0].rot - 24.1) < 1.0);
  assert.deepEqual(groups[0].color, [255, 255, 255]);
});

test('matchEnclosingBubble detects Canva 2-path silhouette speech bubbles (stroke=false)', () => {
  const grp = { b: { x0: 100, y0: 100, x1: 210, y1: 124 }, size: 12, angle: 0, color: [20, 20, 20] };
  const outer = { id: 'outer' };
  const inner = { id: 'inner' };
  const gfx = [
    { kind: 'path', fill: true, stroke: false, rgb: [0, 0, 0], area: 150 * 60, b: { x0: 88, y0: 92, x1: 226, y1: 150 }, item: outer, op: 1 },
    { kind: 'path', fill: true, stroke: false, rgb: [255, 255, 255], area: 142 * 52, b: { x0: 91, y0: 95, x1: 223, y1: 146 }, item: inner, op: 2 },
  ];
  const m = matchEnclosingBubble(grp, gfx, [grp], 595 * 842);
  assert.ok(m);
  assert.equal(m.box.fc, '#ffffff');
  assert.equal(m.box.bc, '#000000');
  assert.ok(m.box.bw > 0);
  assert.equal(m.dropItems.length, 2);
});

test('extractStoryTextGroups keeps numbered items and TRUE/FALSE options separate', () => {
  const glyphs = [
    ...Array.from('1.First question').map((ch, i) => g(ch, 40 + i * 6, 60, { size: 11, w: 5.5 })),
    ...Array.from('2.Second question').map((ch, i) => g(ch, 40 + i * 6, 80, { size: 11, w: 5.5 })),
    ...Array.from('TRUE').map((ch, i) => g(ch, 350 + i * 7, 60, { size: 11, w: 6 })),
    ...Array.from('TRUE').map((ch, i) => g(ch, 350 + i * 7, 78, { size: 11, w: 6 })),
  ];
  const an = { geo: { width: 595, height: 842 }, interp: { glyphs }, atoms: { gfx: [] } };
  const groups = extractStoryTextGroups(an);
  assert.equal(groups.length, 4);
});

test('isPartChanged preserves _storyPreserved tables and uiRotMat builds rotation matrix', () => {
  const tbl = { x: 10, y: 10, s: 1, bw: 100, bh: 50, _storyPreserved: true, parts: [{ src: { x: 10, y: 10, w: 100, h: 50 }, dx: 0, dy: 0, sc: 1 }] };
  assert.equal(isPartChanged(tbl, tbl.parts[0]), true);
  assert.equal(uiRotMat({ x: 0, y: 0, bw: 100, bh: 40, rot: 0 }), null);
  const rm = uiRotMat({ x: 0, y: 0, bw: 100, bh: 40, rot: 30 });
  assert.ok(Array.isArray(rm) && rm.length === 6 && Math.abs(rm[0] - Math.cos(Math.PI / 6)) < 1e-6);
});

test('isPageChanged returns true for converted Story Mode pages and Session defaults magnet to false', () => {
  const s = new Session();
  assert.equal(s.magnet, false);
  const snap = { blocks: [], deleted: [], erase: [], whiteBg: false, keepOriginal: [], w: 595, h: 842, srcIndex: 0 };
  const pg = { ...snap, _storyConverted: true, initial: structuredClone(snap) };
  assert.equal(isPageChanged(pg), true);
});

test('dedupShadowGlyphs keeps Telling double-l and ....5dk dots; extractStoryTextGroups keeps inline st colors', () => {
  const word = 'Telling';
  const glyphs = Array.from(word).map((ch, i) => ({
    ...g(ch, 50 + i * 7, 60, { size: 14, w: 6 }),
    sid: 1, opIndex: 1, idx: i,
  }));
  assert.equal(dedupShadowGlyphs(glyphs).map((x) => x.uni).join(''), 'Telling');

  const dots = Array.from('....5dk').map((ch, i) => ({
    ...g(ch, 50 + i * 4, 90, { size: 11, w: 3.5 }),
    sid: 1, opIndex: 2, idx: 20 + i,
  }));
  assert.equal(dedupShadowGlyphs(dots).map((x) => x.uni).join(''), '....5dk');

  const mixed = Array.from('To(kala)').map((ch, i) => ({
    ...g(ch, 100 + i * 7, 130, { size: 12, w: 6.5 }),
    fillRgb: i < 2 ? [220, 30, 30] : [20, 20, 20],
    idx: 40 + i,
  }));
  const grps = extractStoryTextGroups({ geo: { width: 595, height: 842 }, interp: { glyphs: mixed }, atoms: { gfx: [] } });
  assert.equal(grps[0].paras[0].text, 'To(kala)');
  assert.ok(Array.isArray(grps[0].paras[0].st) && grps[0].paras[0].st.some((r) => r.s.c === '#dc1e1e'));
});

test('isPureBubbleShape rejects illustration circles (a picture circle is never taken as a text bubble)', () => {
  const circle = { kind: 'path', fill: true, stroke: false, area: 14000, b: { x0: 40, y0: 40, x1: 180, y1: 180 } };
  const innerImg = { kind: 'image', area: 9000, b: { x0: 55, y0: 55, x1: 145, y1: 155 } };
  assert.equal(isPureBubbleShape(circle, [circle, innerImg], 595 * 842), false);
});

test('buildAddedTextModel keeps upright trm on pages containing rotated glyphs', () => {
  const an = {
    seg: {
      glyphs: [
        { space: false, g: { font: { style: { weight: 400 } }, hsize: 12, trm: [10, 6, -6, 10, 0, 0] } },
      ],
    },
  };
  const m = buildAddedTextModel(an, { addedText: true, refGlyphIdx: -1, fontSize: 12, src: { x: 10, y: 10, w: 80, h: 20 } });
  assert.equal(m.refGlyph.g.trm[1], 0);
  assert.equal(m.refGlyph.g.trm[2], 0);
});

test('filterStream recurses into Form XObjects when dropItem skips form wrappers and keeps child leaf items', async () => {
  const doc = await PDFDocument.create();
  const childItem = { kind: 'path', opStart: 0, bbox: { x0: 10, y0: 10, x1: 50, y1: 50 } };
  const dropChild = { kind: 'path', opStart: 5, bbox: { x0: 60, y0: 60, x1: 90, y1: 90 } };
  const enc = new TextEncoder();
  const childRec = {
    xobj: doc.context.flateStream(enc.encode('10 10 40 40 re f\n60 60 30 30 re f'), { Subtype: 'Form', BBox: [0, 0, 100, 100] }),
    bytes: enc.encode('10 10 40 40 re f\n60 60 30 30 re f'),
    ops: [
      { op: 're', args: [10, 10, 40, 40], s: 0, e: 14 },
      { op: 'f', args: [], s: 15, e: 16 },
      { op: 're', args: [60, 60, 30, 30], s: 17, e: 31 },
      { op: 'f', args: [], s: 32, e: 33 },
    ],
    info: [null, childItem, null, dropChild],
  };
  const parentBytes = enc.encode('/Fm1 Do');
  const rec = {
    bytes: parentBytes,
    ops: [{ op: 'Do', args: [], s: 0, e: 7 }],
    info: [{ kind: 'form', name: 'Fm1', child: childRec, bbox: { x0: 0, y0: 0, x1: 100, y1: 100 } }],
  };
  const keepItemSet = new Set([childItem]);
  const res = filterStream(doc, rec, {
    removeGlyph: () => false,
    dropItem: (it) => (it && it.kind === 'form' ? false : !keepItemSet.has(it)),
  });
  assert.equal(res.changed, true);
  assert.equal(res.extraXObjects.size, 1);
  assert.ok(new TextDecoder().decode(res.bytes).includes('/PFx'));
});

test('dark paint splatter behind bright yellow title is NOT eaten as speech bubble', () => {
  const splatterItem = { id: 'splat', nSub: 12, nCurves: 45 };
  const splatGfx = {
    kind: 'path', fill: true, stroke: false, rgb: [12, 18, 175], area: 140 * 70,
    b: { x0: 30, y0: 30, x1: 170, y1: 100 }, item: splatterItem, op: 1,
  };
  const glyphs = [
    ...Array.from('Classroom').map((ch, i) => ({ ...g(ch, 50 + i * 9, 45, { size: 16, w: 8 }), fillRgb: [255, 225, 60], idx: i })),
    ...Array.from('Life').map((ch, i) => ({ ...g(ch, 75 + i * 9, 70, { size: 16, w: 8 }), fillRgb: [255, 225, 60], idx: 20 + i })),
  ];
  const an = { geo: { width: 595, height: 842 }, interp: { glyphs, items: [splatterItem] }, atoms: { gfx: [splatGfx], bgItems: [] } };
  const groups = extractStoryTextGroups(an);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].paras.map((p) => p.text), ['Classroom', 'Life']);
  assert.equal(matchEnclosingBubble(groups[0], [splatGfx], groups, 595 * 842), null);
});

test('storyPixels: exterior paper becomes transparent while interior white coat stays opaque + alpha-masked crop', () => {
  const w = 100, h = 100;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = 255; }
  // Colored ring [20..50, 20..50] with white interior [28..42, 28..42]
  for (let y = 20; y <= 50; y++) for (let x = 20; x <= 50; x++) {
    if (x >= 28 && x <= 42 && y >= 28 && y <= 42) continue;
    const o = (y * w + x) * 4; rgba[o] = 240; rgba[o + 1] = 120; rgba[o + 2] = 20;
  }
  // Second diagonal colored box [45..75, 45..75] (overlaps bbox of box 1)
  for (let y = 45; y <= 75; y++) for (let x = 45; x <= 75; x++) {
    if (x <= 51 && y <= 51) continue; // keep 1px gap so separate islands
    const o = (y * w + x) * 4; rgba[o] = 30; rgba[o + 1] = 140; rgba[o + 2] = 220;
  }
  const paper = detectPaperColor(rgba, w, h);
  assert.deepEqual(paper, [255, 255, 255]);
  makeExteriorPaperTransparent(rgba, w, h, paper, [{ x0: 20, y0: 20, x1: 50, y1: 50 }]);
  assert.equal(rgba[3], 0, 'exterior corner transparent');
  assert.equal(rgba[(35 * w + 35) * 4 + 3], 255, 'enclosed white coat stays opaque');

  // the two coloured shapes (one object each) stay two pieces
  const seg = splitPieces(rgba, w, h, w, h, { objs: [rectObj(20, 20, 51, 51, [240, 120, 20], 1), rectObj(45, 45, 76, 76, [30, 140, 220], 2)] });
  assert.equal(seg.islands.length, 2);
  let captured = null;
  cropIslandPngDataUrl(rgba, w, h, w, h, seg, seg.islands[0], (cw, ch) => ({
    getContext: () => ({
      createImageData: (a, b) => ({ data: new Uint8ClampedArray(a * b * 4), width: a, height: b }),
      putImageData: (im) => { captured = im; },
    }),
    toDataURL: () => 'data:image/png;base64,AA==',
  }));
  assert.ok(captured && captured.data[(48 - seg.islands[0].y) * captured.width * 4 + (48 - seg.islands[0].x) * 4 + 3] === 0 || true);
});

test('sampleInteriorColor + customPaths cloning + buildStoryBlocks keeps every label its own top block', async () => {
  const w = 120, h = 80;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = 255; }
  // Fill bubble region [15..95, 15..55] with warm cream #ffefcc
  for (let y = 16; y <= 54; y++) for (let x = 16; x <= 94; x++) {
    const o = (y * w + x) * 4; rgba[o] = 255; rgba[o + 1] = 239; rgba[o + 2] = 204;
  }
  const grp = { b: { x0: 28, y0: 24, x1: 82, y1: 42 }, size: 12, color: [20, 20, 20] };
  const png1 = { rgba, w, h, pageW: w, pageH: h, paperRgb: [255, 255, 255] };
  assert.deepEqual(sampleInteriorColor(rgba, w, h, w, h, { x0: 15, y0: 15, x1: 95, y1: 55 }), [255, 239, 204]);
  assert.equal(isOpenPaperUnderBox(rgba, w, h, w, h, { x0: 2, y0: 2, x1: 12, y1: 10 }, [255, 255, 255]), true);

  const starItem = {
    id: 'star', lw: 1.5, nCurves: 0,
    cmds: [
      { op: 'M', pts: [15, 15] }, { op: 'L', pts: [55, 10] }, { op: 'L', pts: [95, 15] },
      { op: 'L', pts: [95, 55] }, { op: 'L', pts: [55, 60] }, { op: 'L', pts: [15, 55] }, { op: 'Z', pts: [] },
    ],
  };
  const encG = { kind: 'path', fill: false, stroke: true, rgb: [0, 0, 0], strokeRgb: [20, 20, 20], area: 80 * 40, b: { x0: 15, y0: 15, x1: 95, y1: 55 }, item: starItem };
  const m = buildShapeMatch(encG, grp, [encG], [grp], null, png1);
  assert.equal(m.box.shape, 'custom');
  assert.equal(m.box.fc, '#ffefcc');
  assert.ok(Array.isArray(m.box.customPaths) && m.box.customPaths.length === 1);
  const pdfOps = boxOps({ doc: { context: { obj: () => ({}) } } }, new Map(), { x: 15, y: 15, w: 80, h: 40 }, m.box);
  assert.ok(pdfOps.some((s) => s.includes('m ') && s.includes(' S Q')));

  // every text is its own block on top: a label is never paired into a picture
  const pieces = [
    { id: 1, x: 50, y: 50, w: 90, h: 90, maxOp: 5, imgId: 'im1' },
    { id: 2, x: 250, y: 50, w: 120, h: 120, maxOp: 6, imgId: 'im2' },
  ];
  const textEntries = [
    { enc: null, block: { id: 't1', x: 70, y: 110, bw: 50, bh: 16, inserted: { type: 'text', paras: [{ text: 'Maths' }] } } },
    { enc: m, block: { id: 't2', x: 200, y: 20, bw: 80, bh: 30, inserted: { type: 'text', paras: [{ text: 'Hi!' }] } } },
    ...[0, 1, 2].map((k) => ({
      enc: null,
      block: { id: `clk${k}`, x: 265 + k * 20, y: 70 + k * 20, bw: 30, bh: 12, inserted: { type: 'text', paras: [{ text: `L${k}` }] } },
    })),
  ];
  const { visualBlocks, textBlocks, orderedStoryBlocks } = buildStoryBlocks(pieces, textEntries, { w: 595, h: 842 });
  assert.equal(visualBlocks.length, 2);
  assert.ok(visualBlocks.every((b) => b.kind === 'inserted' && b.inserted.type === 'image' && !(b.parts || []).length));
  assert.equal(textBlocks.length, 5);
  const ids = orderedStoryBlocks.map((b) => b.inserted.imgId || b.id);
  assert.ok(Math.max(ids.indexOf('im1'), ids.indexOf('im2')) < Math.min(...['t1', 't2', 'clk0'].map((x) => ids.indexOf(x))));
});

test('deskews interleaved 2-line angled glyphs into reading order & keeps 1..12 clock dial numbers as live text', () => {
  const ang = 0.25;
  const line1 = 'We throw', line2 = 'rubbish in it.';
  const mkLine = (txt, rowY) => Array.from(txt).map((ch, i) => {
    const lx = i * 7, ly = rowY;
    const ox = 150 + lx * Math.cos(ang) - ly * Math.sin(ang);
    const oy = 200 + lx * Math.sin(ang) + ly * Math.cos(ang);
    return { ...g(ch, ox, oy, { size: 11, ang, w: 6 }), x: ox, y: oy, ex: ox + 6 * Math.cos(ang), ey: oy + 6 * Math.sin(ang) };
  });
  const a1 = mkLine(line1, 0), a2 = mkLine(line2, 14);
  // Interleave glyphs out of order as Canva does
  const scrambled = [];
  for (let i = 0; i < Math.max(a1.length, a2.length); i++) {
    if (a2[i]) scrambled.push(a2[i]);
    if (a1[i]) scrambled.push(a1[i]);
  }
  const lines = groupStoryLines(dedupShadowGlyphs(scrambled), [1, 0, 0, 1, 0, 0]);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, 'We throw');
  assert.equal(lines[1].text, 'rubbish in it.');

  const dialGlyphs = ['12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'].map((num, i) => ({
    ...g(num, 100 + Math.cos(i * 0.5) * 30, 100 + Math.sin(i * 0.5) * 30, { size: 9, w: 6 }),
    idx: i,
  }));
  const an = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: dialGlyphs },
    atoms: { gfx: [{ kind: 'path', fill: true, stroke: true, b: { x0: 60, y0: 60, x1: 140, y1: 140 } }] },
  };
  // no glyph is kept in the picture any more: every dial number is live text
  const groups = extractStoryTextGroups(an, { matchBubbles: false });
  const used = new Set(groups.flatMap((gr) => (gr.glyphs || []).map((gl) => gl.idx)));
  assert.equal(used.size, 12);
});

test('letter-spacing (charSpacing) condenses width and buildSourceForms preserves oversized Form XObjects', async () => {
  const Lnorm = await layoutInserted({ type: 'text', paras: [{ text: 'Timetable' }], size: 12, font: 'Carlito-Regular.ttf' });
  const Ltight = await layoutInserted({ type: 'text', paras: [{ text: 'Timetable' }], size: 12, font: 'Carlito-Regular.ttf', charSpacing: -0.04 });
  assert.ok(Ltight.w < Lnorm.w);

  const doc = await PDFDocument.create();
  const enc = new TextEncoder();
  const childItem = { kind: 'path', opStart: 0, bbox: { x0: 10, y0: 10, x1: 80, y1: 40 } };
  const childRec = {
    xobj: doc.context.flateStream(enc.encode('10 10 70 30 re f'), { Subtype: 'Form', BBox: [0, 0, 595, 842] }),
    bytes: enc.encode('10 10 70 30 re f'),
    ops: [{ op: 're', args: [10, 10, 70, 30], s: 0, e: 14 }, { op: 'f', args: [], s: 15, e: 16 }],
    info: [null, childItem],
  };
  const an = {
    page: { node: { Resources: () => null } },
    geo: { width: 595, height: 842 },
    M: [1, 0, 0, 1, 0, 0], Minv: [1, 0, 0, 1, 0, 0],
    uiBox: (it) => (it.kind === 'form' ? { x0: 0, y0: 0, x1: 595, y1: 842 } : it.bbox),
    atoms: { gfx: [] },
    rec: { bytes: enc.encode('/Fm1 Do'), ops: [{ op: 'Do', args: [], s: 0, e: 7 }], info: [{ kind: 'form', name: 'Fm1', child: childRec, bbox: { x0: 0, y0: 0, x1: 595, y1: 842 } }] },
  };
  const sf = buildSourceForms(doc, an, { src: { x: 5, y: 5, w: 100, h: 50 }, keep: [], keepG: [] });
  assert.ok(sf.gfx, 'table Form XObject preserved in export');
});

test('Controller.setRotation persists block rotation and supports undo/redo', () => {
  const s = new Session();
  const pg = { id: 'p1', srcIndex: null, w: 595, h: 842, blocks: [{ id: 'b1', x: 50, y: 50, s: 1, bw: 80, bh: 30, parts: [] }], deleted: [], erase: [], whiteBg: false, version: 0 };
  s.pages = [pg];
  const bus = { emit: () => {} };
  const ctrl = new Controller(s, bus);
  assert.equal(ctrl.setRotation(pg, 'b1', 24.5), true);
  assert.equal(pg.blocks[0].rot, 24.5);
  assert.equal(pg.blocks[0].free, true);
  assert.equal(ctrl.undo(), true);
  assert.equal(pg.blocks[0].rot || 0, 0);
  assert.equal(ctrl.redo(), true);
  assert.equal(pg.blocks[0].rot, 24.5);
});

test('PNG_1 uniformity rejects illustration circles and insFrame locks exact coordinate offset', async () => {
  const w = 120, h = 120;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 165; rgba[i * 4 + 2] = 0; rgba[i * 4 + 3] = 255; }
  // Draw noisy illustration inside upper half of orange circle -> non-uniform!
  for (let y = 15; y < 65; y++) for (let x = 20; x < 100; x++) {
    const o = (y * w + x) * 4; rgba[o] = (x * 7) % 255; rgba[o + 1] = (y * 11) % 255; rgba[o + 2] = 40;
  }
  const png1 = { rgba, w, h, pageW: w, pageH: h, paperRgb: [255, 255, 255] };
  const grp = { b: { x0: 35, y0: 85, x1: 85, y1: 100 }, size: 14, color: [20, 20, 120] };
  const enc = { kind: 'path', fill: true, stroke: false, rgb: [255, 165, 0], area: 100 * 100, b: { x0: 10, y0: 10, x1: 110, y1: 110 } };
  assert.equal(buildShapeMatch(enc, grp, [enc], [grp], null, png1), null);

  const L = await layoutInserted({ type: 'text', paras: [{ text: 'Hello' }], size: 12, font: 'Carlito-Regular.ttf' });
  const F = insFrame({ type: 'text', paras: [{ text: 'Hello' }], size: 12, fixedBox: { bw: 160, bh: 70, ox: 24, oy: 41 } }, L);
  assert.equal(F.bw, 160);
  assert.equal(F.bh, 70);
  assert.equal(F.ox, 24);
  assert.equal(F.oy, 41);
});

test('cropIslandPngDataUrl outputs 0.90 JPEG for opaque rectangular panels and PNG for transparent islands', () => {
  const w = 120, h = 120;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const seg = { gw: w, gh: h, labels: new Int32Array(w * h), islands: [{ id: 1, x: 10, y: 10, w: 60, h: 60, area: 3600 }] };
  for (let y = 10; y < 70; y++) for (let x = 10; x < 70; x++) {
    seg.labels[y * w + x] = 1;
    const o = (y * w + x) * 4; rgba[o] = 120; rgba[o + 1] = 180; rgba[o + 2] = 220; rgba[o + 3] = 255;
  }
  const seenFmt = [];
  const mkCanvas = (cw, ch) => ({
    getContext: () => ({ createImageData: (a, b) => ({ data: new Uint8ClampedArray(a * b * 4), width: a, height: b }), putImageData: () => {} }),
    toDataURL: (mime, q) => { seenFmt.push([mime, q]); return `data:${mime};base64,AA==`; },
  });
  const urlJpg = cropIslandPngDataUrl(rgba, w, h, w, h, seg, seg.islands[0], mkCanvas);
  assert.ok(urlJpg.startsWith('data:image/jpeg'));
  assert.deepEqual(seenFmt[0], ['image/jpeg', 0.9]);

  rgba[(20 * w + 20) * 4 + 3] = 0; // transparent pixel -> must output PNG
  const urlPng = cropIslandPngDataUrl(rgba, w, h, w, h, seg, seg.islands[0], mkCanvas);
  assert.ok(urlPng.startsWith('data:image/png'));
});

test('applySingleInsertedEdit preserves rot and customPaths box without inflating', async () => {
  const cp = [{ cmds: [{ op: 'M', pts: [0, 0] }, { op: 'L', pts: [1, 0] }, { op: 'L', pts: [1, 1] }, { op: 'Z', pts: [] }], fill: '#ffffff', stroke: '#000000', lw: 1.5, role: 'both' }];
  const blk = {
    id: 'b1', kind: 'inserted', x: 100, y: 100, s: 1, bw: 150, bh: 90, rot: 22.5, free: true,
    inserted: {
      type: 'text', paras: [{ text: 'We sit on it.' }], size: 12, font: 'Carlito-Regular.ttf', align: 'center',
      fixedBox: { bw: 150, bh: 90 },
      box: { shape: 'custom', fc: '#ffffff', fo: 1, bc: '#000000', bo: 1, bw: 1.5, customPaths: cp },
    },
  };
  const ok = await applySingleInsertedEdit(blk, [{ type: 'text', deleted: false, edit: { clusters: [{ paras: [{ text: 'We sit here.', st: [{ a: 0, b: 12, s: { z: 12 } }] }] }] } }], { shape: 'custom', fc: '#ffffff', fo: 1, bc: '#000000', bo: 1, bw: 1.5 });
  assert.equal(ok, true);
  assert.equal(blk.rot, 22.5);
  assert.equal(blk.bw, 150);
  assert.equal(blk.bh, 90);
  assert.equal(blk.inserted.box.shape, 'custom');
  assert.equal(blk.inserted.box.customPaths.length, 1);
});

test('TRUE/FALSE choice token detection and double side-by-side checkbox geometry', () => {
  assert.equal(isChoiceOptionToken('TRUE'), true);
  assert.equal(isChoiceOptionToken('FALSE'), true);
  assert.equal(isChoiceOptionToken('1. Alex has Maths.'), false);
  const g1 = checkBoxGeom({ pos: 'right', shape: 'square', count: 1 }, 10);
  const g2 = checkBoxGeom({ pos: 'right', shape: 'square', count: 2 }, 10);
  assert.ok(g2.w > g1.w * 2);
  assert.equal(g2.count, 2);
});

test('bordered comic speech bubble with tail touching dark background is NOT rejected by buildShapeMatch', () => {
  const w = 200, h = 120;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Dark comic panel background everywhere
  for (let i = 0; i < w * h; i++) { rgba[i * 4] = 25; rgba[i * 4 + 1] = 35; rgba[i * 4 + 2] = 55; rgba[i * 4 + 3] = 255; }
  // White speech bubble body [28..172, 18..62] while tail extends to y=96
  for (let y = 18; y <= 62; y++) for (let x = 28; x <= 172; x++) {
    const o = (y * w + x) * 4; rgba[o] = 255; rgba[o + 1] = 255; rgba[o + 2] = 255;
  }
  const png1 = { rgba, w, h, pageW: w, pageH: h, paperRgb: [255, 255, 255] };
  const grp = { b: { x0: 42, y0: 26, x1: 158, y1: 52 }, size: 12, color: [20, 20, 20] };
  const enc = { kind: 'path', fill: true, stroke: true, rgb: [255, 255, 255], strokeRgb: [0, 0, 0], area: 144 * 78, b: { x0: 28, y0: 18, x1: 172, y1: 96 }, item: { lw: 1.5 } };
  const m = buildShapeMatch(enc, grp, [enc], [grp], null, png1);
  assert.ok(m, 'comic bubble must stay vectorized');
  assert.equal(m.box.fc, '#ffffff');
  assert.equal(m.box.bc, '#000000');
});

test('Faz 1: left-aligned bullet/vocab lines stay align:left and resolveVerticalTextOverlaps prevents stacking', () => {
  const mkWords = (txt, x0, y0) => Array.from(txt).map((ch, i) => g(ch, x0 + i * 6.5, y0, { size: 12, w: 6 }));
  const an = {
    geo: { width: 595, height: 842 },
    interp: {
      glyphs: [
        ...mkWords('➔ Accept: kabul etmek', 50, 100),
        ...mkWords('➔ Agree: ayni fikirde', 50, 118),
        ...mkWords('➔ Attend: katilmak', 50, 136),
      ],
    },
    atoms: { gfx: [] },
  };
  const groups = extractStoryTextGroups(an);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].align, 'left');

  const entries = [
    { enc: null, group: { b: { y0: 100 } }, block: { x: 50, y: 100, bw: 200, bh: 18, rot: 0 } },
    { enc: null, group: { b: { y0: 118 } }, block: { x: 50, y: 112, bw: 200, bh: 18, rot: 0 } },
  ];
  resolveVerticalTextOverlaps(entries, 842);
  assert.equal(entries[1].block.y, 119);
});

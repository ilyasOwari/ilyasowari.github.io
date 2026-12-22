import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RIBBON } from '../src/ui/ribbon/ribbonDefs.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';
import {
  SHAPE_DEFS,
  SHAPE_IDS,
  createDefaultShape,
  quadMidpoint,
  cpFromMidpoint,
  quadToCubic,
  curvedArrowTangentAngle,
  fitLineShapeBlock,
  shapePreviewIcon,
} from '../src/engines/shapes/shapeGeom.js';
import { shapeLocalPdfOps, shapePdfOps } from '../src/engines/shapes/shapePdf.js';
import { drawInsertedItems } from '../src/engines/export/inserted.js';

test('fix127: Ribbon Ekle group removes insertFlow/blankPage and uses exact Metin – Görsel – Şekil – Tablo order', () => {
  const ins = RIBBON.find((g) => g.id === 'insert');
  assert.ok(ins, 'insert group exists');
  const flat = ins.items.flatMap((it) => it.items || [it]);
  assert.equal(flat.some((x) => x.cmd === 'insertFlow'), false, 'insertFlow removed from Ribbon');
  assert.equal(flat.some((x) => x.cmd === 'blankPage'), false, 'blankPage removed from Ribbon');
  assert.deepEqual(
    flat.map((x) => x.cmd),
    ['insertText', 'insertImage', 'insertShapeMenu', 'insertTableMenu'],
  );
  assert.deepEqual(
    flat.map((x) => tr[x.label]),
    ['Metin', 'Görsel', 'Şekil', 'Tablo'],
  );
  assert.deepEqual(
    flat.map((x) => en[x.label]),
    ['Text', 'Image', 'Shape', 'Table'],
  );
  // Right-click context menu keeps optional flow inclusion
  assert.equal(tr.ctxIncludeLayout, 'Akışa dahil et');
  assert.equal(en.ctxIncludeLayout, 'Include in flow');
});

test('fix127: i18n tr.js and en.js stay strictly 1:1 with all shape & ribbon keys', () => {
  const trKeys = Object.keys(tr).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(trKeys, enKeys, 'tr and en key sets match 1:1');
  assert.equal(SHAPE_DEFS.length, 8, 'exactly 8 vector shapes');
  assert.deepEqual(SHAPE_IDS, ['line', 'arrow', 'curvedArrow', 'doubleArrow', 'rect', 'roundRect', 'ellipse', 'triangle']);
  for (const def of SHAPE_DEFS) {
    assert.ok(tr[def.labelKey], 'tr label exists for ' + def.id);
    assert.ok(en[def.labelKey], 'en label exists for ' + def.id);
    assert.ok(shapePreviewIcon(def.id).includes('<svg'), 'preview SVG exists for ' + def.id);
  }
});

test('fix127: Curved Arrow Quadratic Bezier midpoint, tangent angle, and exact Cubic elevation', () => {
  const p1 = { x: 20, y: 80 };
  const cp = { x: 100, y: 10 };
  const p2 = { x: 180, y: 80 };
  const mid = quadMidpoint(p1, cp, p2);
  assert.deepEqual(mid, { x: 100, y: 45 });
  const recovered = cpFromMidpoint(p1, mid, p2);
  assert.ok(Math.abs(recovered.x - cp.x) < 1e-9 && Math.abs(recovered.y - cp.y) < 1e-9);

  // End tangent must equal atan2(y2 - cy, x2 - cx)
  const ang = curvedArrowTangentAngle(p1, cp, p2);
  const expected = Math.atan2(p2.y - cp.y, p2.x - cp.x);
  assert.ok(Math.abs(ang - expected) < 1e-12);

  // Exact degree elevation from Quadratic to Cubic Bezier
  const { cp1, cp2 } = quadToCubic(p1, cp, p2);
  assert.ok(Math.abs(cp1.x - (p1.x + (2 / 3) * (cp.x - p1.x))) < 1e-9);
  assert.ok(Math.abs(cp1.y - (p1.y + (2 / 3) * (cp.y - p1.y))) < 1e-9);
  assert.ok(Math.abs(cp2.x - (p2.x + (2 / 3) * (cp.x - p2.x))) < 1e-9);
  assert.ok(Math.abs(cp2.y - (p2.y + (2 / 3) * (cp.y - p2.y))) < 1e-9);

  // Bending the curve refits block bbox tightly around endpoints & arc
  const spec = createDefaultShape('curvedArrow');
  const blk = { id: 'b1', x: 50, y: 60, s: 1, bw: spec.bw, bh: spec.bh, inserted: spec.inserted, free: true };
  fitLineShapeBlock(blk, { x: 100, y: 200 }, { x: 300, y: 220 }, { x: 200, y: 80 });
  assert.ok(blk.x < 100 && blk.y < 145 && blk.x + blk.bw > 300 && blk.y + blk.bh > 220);
  assert.equal(blk.s, 1);
});

test('fix127: All 8 shapes export as pure native PDF vector operators (zero PNG XObjects) with ExtGState opacity', async () => {
  const doc = { context: { obj: (o) => o } };
  const env = { doc };
  const an = { Minv: [1, 0, 0, -1, 0, 842], M: [1, 0, 0, -1, 0, 842] };
  const blocks = SHAPE_IDS.map((shape, idx) => {
    const spec = createDefaultShape(shape);
    if (shape === 'rect') {
      spec.inserted.fill = '#fef08a';
      spec.inserted.opacity = 0.45;
      spec.inserted.strokeWidth = 3;
    } else if (shape === 'ellipse') {
      spec.inserted.fill = '#bfdbfe';
      spec.inserted.stroke = '#1d4ed8';
    }
    return {
      id: 'sh_' + idx,
      kind: 'inserted',
      x: 40 + (idx % 4) * 130,
      y: 60 + Math.floor(idx / 4) * 140,
      s: 1,
      bw: spec.bw,
      bh: spec.bh,
      parts: [],
      inserted: spec.inserted,
      free: true,
    };
  });

  const xobjs = new Map();
  const extraFonts = new Map();
  const extraGs = new Map();
  const ops = await drawInsertedItems(env, an, { blocks }, xobjs, extraFonts, extraGs);
  const joined = ops.join('\n');

  assert.equal(xobjs.size, 0, 'no raster image XObjects created for vector shapes');
  assert.ok(joined.includes(' re '), 'rect uses native PDF re operator');
  assert.ok(joined.includes(' c '), 'curvedArrow / roundRect / ellipse use native PDF cubic Bezier c operator');
  assert.ok(joined.includes(' l '), 'line / arrows / triangle use native PDF l operator');
  assert.ok(joined.includes(' B Q'), 'filled+stroked shape uses native PDF B operator');
  assert.ok(extraGs.has('PFA45_45'), 'translucent shape registers ExtGState /ca 0.45 /CA 0.45');
  assert.ok(joined.includes('/PFA45_45 gs'), 'translucent shape emits ExtGState gs operator');

  // Verify each shape individually emits non-empty vector ops
  for (const b of blocks) {
    const local = shapeLocalPdfOps(b.inserted, b.bw, b.bh);
    assert.ok(local.length >= 1, 'local ops generated for ' + b.inserted.shape);
    const full = shapePdfOps(env, an, b, extraGs);
    assert.ok(full.length >= 3, 'page ops generated for ' + b.inserted.shape);
  }
});

test('fix127: Emoji popover smoothness CSS & explicit img dimensions + all modified files <= 750 lines', () => {
  const modalsCss = fs.readFileSync(new URL('../src/styles/modals.css', import.meta.url), 'utf8');
  assert.match(modalsCss, /\.ae-sym-cell\.is-emoji\s*\{[^}]*transition:\s*none;[^}]*transform:\s*none;[^}]*contain:\s*layout style paint;/);
  assert.match(modalsCss, /\.ae-sym-sec\s*\{[^}]*content-visibility:\s*auto;/);

  const popJs = fs.readFileSync(new URL('../src/ui/modals/ae/aeSymbolEmojiPop.js', import.meta.url), 'utf8');
  assert.ok((popJs.includes('width: 22') && popJs.includes('height: 22')) || popJs.includes('makeEmojiSpriteSpan(item, 22'), 'emoji grid has explicit 22x22 dimensions');
  assert.ok((popJs.includes('width: 15') && popJs.includes('height: 15')) || popJs.includes("makeEmojiSpriteSpan('😀', 15"), 'emoji button has explicit 15x15 dimensions');

  const files = [
    '../src/engines/shapes/shapeGeom.js',
    '../src/engines/shapes/shapePdf.js',
    '../src/ui/workspace/shapeSvg.js',
    '../src/ui/modals/insertShapePopover.js',
    '../src/ui/workspace/shapePropsBar.js',
    '../src/ui/workspace/shapeInteractions.js',
    '../src/ui/ribbon/ribbonDefs.js',
    '../src/app/editCommands.js',
    '../src/ui/workspace/pdfPageView.js',
    '../src/ui/workspace/interactions.js',
    '../src/ui/workspace/floatingToolbar.js',
    '../src/main.js',
    '../src/styles/blocks.css',
    '../src/styles/modals.css',
  ];
  for (const rel of files) {
    const lines = fs.readFileSync(new URL(rel, import.meta.url), 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} has ${lines} lines (>750)`);
  }
});

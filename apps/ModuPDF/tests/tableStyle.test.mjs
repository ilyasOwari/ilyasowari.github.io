import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, PDFObjectCopier, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { FontEmbedder } from '../src/engines/export/fontEmbedder.js';
import { buildSourceForms, assemblePart, partSlices } from '../src/engines/export/partBuilder.js';
import { buildAddedTextModel, applyTextEdit } from '../src/engines/text/editSession.js';
import { objToPart, decomposeBlocks } from '../src/core/areaObjects.js';
import { fitBack } from '../src/model/photoOps.js';
import { cellFill, migrateTableStyle, buildTableStyleProps, rgbToHex, hexToRgb, TABLE_COLORS, TABLE_COLOR_ORDER } from '../src/core/tableStyle.js';

const W = [255, 255, 255];

test('sade: first row colored (soluk), second row normal (white)', () => {
  const m = TABLE_COLORS.mavi;
  assert.deepEqual(cellFill('sade', 'mavi', 0, 0), m.soluk);
  assert.deepEqual(cellFill('sade', 'mavi', 1, 2), m.normal);
  assert.deepEqual(cellFill('sade', 'mavi', 2, 1), m.soluk);
});

test('ust: header row dark, then soluk / normal', () => {
  const m = TABLE_COLORS.yesil;
  assert.deepEqual(cellFill('ust', 'yesil', 0, 3), m.koyu);
  assert.deepEqual(cellFill('ust', 'yesil', 1, 0), m.soluk);
  assert.deepEqual(cellFill('ust', 'yesil', 2, 0), m.normal);
});

test('sol: first column dark, alternating soluk / normal', () => {
  const m = TABLE_COLORS.mavi;
  assert.deepEqual(cellFill('sol', 'mavi', 0, 0), m.koyu);
  assert.deepEqual(cellFill('sol', 'mavi', 3, 0), m.koyu);
  assert.deepEqual(cellFill('sol', 'mavi', 0, 1), m.soluk);
  assert.deepEqual(cellFill('sol', 'mavi', 1, 2), m.normal);
  assert.deepEqual(cellFill('sol', 'mavi', 2, 1), m.soluk);
});

test('ustSol: header row and first column dark', () => {
  const m = TABLE_COLORS.mor;
  assert.deepEqual(cellFill('ustSol', 'mor', 0, 0), m.koyu);
  assert.deepEqual(cellFill('ustSol', 'mor', 3, 0), m.koyu);
  assert.deepEqual(cellFill('ustSol', 'mor', 1, 1), m.soluk);
  assert.deepEqual(cellFill('ustSol', 'mor', 2, 2), m.normal);
});

test('renksiz is next to orijinal and ozel is last in TABLE_COLOR_ORDER', () => {
  assert.equal(TABLE_COLOR_ORDER[0], 'orijinal');
  assert.equal(TABLE_COLOR_ORDER[1], 'renksiz');
  assert.equal(TABLE_COLOR_ORDER[TABLE_COLOR_ORDER.length - 1], 'ozel');
});

test('renksiz is always white; orijinal without pattern uses the original palette', () => {
  for (const p of ['sade', 'ust', 'ustSol', null]) assert.deepEqual(cellFill(p, 'renksiz', 0, 0), W);
  const op = { headerBg: [10, 20, 30], bodyBg: [250, 250, 250], altRowBg: [240, 240, 240] };
  assert.deepEqual(cellFill(null, 'orijinal', 0, 1, op), op.headerBg);
  assert.deepEqual(cellFill(null, 'orijinal', 1, 1, op), op.altRowBg);
  assert.deepEqual(cellFill(null, 'orijinal', 2, 1, op), op.bodyBg);
});

test('ozel custom colors follow sade, ust, and ustSol patterns', () => {
  const cu = { koyu: [10, 20, 30], ilk: [40, 50, 60], ikinci: [240, 241, 242] };
  assert.deepEqual(cellFill('sade', 'ozel', 0, 0, null, cu), cu.ilk);
  assert.deepEqual(cellFill('sade', 'ozel', 1, 0, null, cu), cu.ikinci);
  assert.deepEqual(cellFill('ust', 'ozel', 0, 1, null, cu), cu.koyu);
  assert.deepEqual(cellFill('ust', 'ozel', 1, 1, null, cu), cu.ilk);
  assert.deepEqual(cellFill('ust', 'ozel', 2, 1, null, cu), cu.ikinci);
  assert.deepEqual(cellFill('sol', 'ozel', 0, 0, null, cu), cu.koyu);
  assert.deepEqual(cellFill('sol', 'ozel', 2, 0, null, cu), cu.koyu);
  assert.deepEqual(cellFill('sol', 'ozel', 0, 1, null, cu), cu.ilk);
  assert.deepEqual(cellFill('sol', 'ozel', 1, 1, null, cu), cu.ikinci);
  assert.deepEqual(cellFill('ustSol', 'ozel', 0, 0, null, cu), cu.koyu);
  assert.deepEqual(cellFill('ustSol', 'ozel', 2, 0, null, cu), cu.koyu);
  assert.deepEqual(cellFill('ustSol', 'ozel', 1, 1, null, cu), cu.ilk);
  assert.deepEqual(cellFill('ustSol', 'ozel', 2, 1, null, cu), cu.ikinci);
  const mig = migrateTableStyle({ pattern: 'ustSol', color: 'ozel', custom: cu });
  assert.deepEqual(mig, { pattern: 'ustSol', color: 'ozel', custom: cu });
  assert.equal(rgbToHex([10, 20, 30]), '#0a141e');
  assert.deepEqual(hexToRgb('#0a141e'), [10, 20, 30]);
});

test('legacy presetKey records migrate to the same look', () => {
  assert.deepEqual(migrateTableStyle({ presetKey: 'blue' }), { pattern: 'ust', color: 'mavi' });
  assert.deepEqual(migrateTableStyle({ presetKey: 'minimal' }), { pattern: 'ust', color: 'renksiz' });
  assert.deepEqual(migrateTableStyle({ presetKey: 'orig' }), { pattern: null, color: 'orijinal' });
  assert.deepEqual(migrateTableStyle(null), { pattern: null, color: 'orijinal' });
  assert.deepEqual(migrateTableStyle({ pattern: 'ustSol', color: 'kirmizi' }), { pattern: 'ustSol', color: 'kirmizi', custom: null });
  const legacy = buildTableStyleProps('ust', 'mavi', null);
  assert.deepEqual(legacy.headerBg, TABLE_COLORS.mavi.koyu);
  assert.deepEqual(legacy.altRowBg, [239, 246, 255]);
  assert.equal(legacy.headerAccent, null);
});

test('every colour yields valid RGB for every pattern', () => {
  for (const c of TABLE_COLOR_ORDER) for (const p of ['sade', 'ust', 'sol', 'ustSol', null]) {
    const f = cellFill(p, c, 1, 1, { bodyBg: W, borderColor: [200, 200, 200] });
    assert.equal(f.length, 3);
    assert.ok(f.every((v) => v >= 0 && v <= 255));
  }
});

test('buildAddedTextModel: cloned badge inside container centers align and keeps light glyph fill', () => {
  const whiteG = {
    idx: 0, space: false, uni: '3',
    b: { x0: 105, y0: 202, x1: 111, y1: 212 },
    g: { font: null, size: 10, hsize: 10, w0: 0.55, trm: [10, 0, 0, -10, 0, 0], fill: { op: 'rg', args: [1, 1, 1] }, gsName: null },
  };
  const fakeAn = { seg: { glyphs: [whiteG] } };
  const part = {
    id: 'b_clone', badge: true, addedText: true, refGlyphIdx: 0, fontSize: 10,
    src: { x: 100, y: 200, w: 16, h: 14 },
    container: { x0: 100, y0: 200, x1: 116, y1: 214 },
    badgeBaseline: 210.5,
  };
  const m = buildAddedTextModel(fakeAn, part);
  assert.equal(m.align, 'center');
  assert.deepEqual(m.refGlyph.g.fill, { op: 'rg', args: [1, 1, 1] });
  assert.ok(m.area.left > 100 && m.area.right < 116);
  assert.equal(m.area.firstBaseline, 210.5);
});

test('partBuilder: orijinal preserves original border flags unless restyled', async () => {
  const srcPdf = await PDFDocument.create();
  const page = srcPdf.addPage([400, 300]);
  page.drawRectangle({ x: 50, y: 140, width: 200, height: 60, color: rgb(0.99, 0.95, 0.78) });
  const { doc: srcDoc } = await loadPdfLib(await srcPdf.save());
  const an = analyzePage(srcDoc, 0, new FontCache(srcDoc.context));

  const basePart = {
    id: 'tbl1', obj: 'deco', src: { x: 50, y: 100, w: 200, h: 60 },
    keep: an.atoms.gfx.map((_, i) => i), keepG: [], dw: 200, dh: 60, dx: 0, dy: 0, sc: 1,
  };

  const runAssemble = async (tableSpec) => {
    const destDoc = await PDFDocument.create();
    const copier = PDFObjectCopier.for(srcDoc.context, destDoc.context);
    const part = { ...basePart, edit: { removeGlyphs: [], runs: [], delta: 0, deltaX: 0, tableSpec } };
    const srcForms = buildSourceForms(destDoc, an, part);
    const ref = await assemblePart({ doc: destDoc, an, copy: (x) => copier.copy(x), fonts: new FontEmbedder(destDoc), naturalFill: () => '1 g', whiteBg: false }, part, srcForms);
    const stream = destDoc.context.lookup(ref);
    return zlib.inflateSync(stream.contents).toString('utf8');
  };

  const borderlessOrig = {
    headerBg: [252, 242, 199], bodyBg: [252, 242, 199], altRowBg: null,
    borderColor: [203, 213, 225], borderWidth: 0, innerH: false, innerV: false,
    outerBorder: false, radius: 0, borderStyle: 'solid', noVertLines: true, headerAccent: null,
  };
  const borderlessOps = await runAssemble({
    xs: [50, 150, 250], ys: [100, 130, 160], gridMoved: true, structureEdited: true,
    pattern: null, color: 'orijinal', origPalette: borderlessOrig, ...borderlessOrig,
  });
  assert.ok(!borderlessOps.includes('/G Do'), 'yapısı değişen tablo yara bandı dahil eski kutuyu temizler');
  assert.ok(!/\bre S Q/.test(borderlessOps) && !/\bm\b.*\bl\b.*\bS Q/.test(borderlessOps), 'çizgisiz orijinal tabloda yeni çerçeve veya ızgara çizgisi çıkmamalı');

  const horizOnly = {
    headerBg: null, bodyBg: [255, 255, 255], altRowBg: null,
    borderColor: [180, 180, 180], borderWidth: 0.75, innerH: true, innerV: false,
    outerBorder: false, radius: 0, borderStyle: 'solid', noVertLines: true, headerAccent: null,
  };
  const horizOps = await runAssemble({
    xs: [50, 150, 250], ys: [100, 130, 160], gridMoved: true, structureEdited: true,
    pattern: null, color: 'orijinal', origPalette: horizOnly, ...horizOnly,
  });
  const horizMatch = horizOps.match(/q\s+[\d.\s]+RG\s+[\d.]+\s+w\s+0 J 0 j\s+([^S]+)S Q/);
  assert.ok(horizMatch, 'sadece yatay çizgili tabloda yatay çizgi çizilmeli');
  const hSegs = horizMatch[1].trim().split(/\s+l\s*/).filter(Boolean).length;
  assert.equal(hSegs, 1, 'sadece iç yatay çizgi (ys.length - 2 = 1) çizilmeli, dikey çizgi olmamalı');

  const blueStyle = buildTableStyleProps('ust', 'mavi', borderlessOrig);
  const blueOps = await runAssemble({
    xs: [50, 150, 250], ys: [100, 130, 160], gridMoved: true, structureEdited: true,
    ...blueStyle, origPalette: borderlessOrig,
  });
  assert.match(blueOps, /\bm\b.*\bl\b.*\bS Q/, 'mavi stil seçildiğinde ızgara çizgileri eklenmeli');
});

test('fitBack: centers block symmetrically with 1-finger (~51pt) side margins, and cancels rule if already beyond margins', () => {
  const page = { w: 595, h: 842, blocks: [] };
  const b = { id: 'b1', x: 147.5, y: 100, bw: 440, bh: 120, s: 1, parts: [{ dx: 0, dy: 0, dw: 440, dh: 120, sc: 1 }] };
  page.blocks.push(b);
  fitBack(page, b, { x: 147.5, y: 100, w: 300, h: 120 });
  assert.ok(b.x >= 50 && b.x <= 80, `sol tarafta ~51pt boşluk ve simetrik konum (x=${b.x})`);
  assert.ok(page.w - (b.x + b.bw * b.s) >= 50, 'sağ tarafta da en az ~51pt boşluk kalmalı');
  assert.equal(b.s, 1, 'iki yan boşluk içine sığdığı sürece ölçek küçülmemeli');

  const big = { id: 'b2', x: 120, y: 300, bw: 560, bh: 120, s: 1, parts: [{ dx: 0, dy: 0, dw: 560, dh: 120, sc: 1 }] };
  page.blocks.push(big);
  fitBack(page, big, { x: 120, y: 300, w: 350, h: 120 });
  assert.ok(Math.abs(big.x - 51) < 2, `maksimum genişlemede sol boşluk ~51pt (${big.x})`);
  assert.ok(Math.abs((page.w - (big.x + big.bw * big.s)) - 51) < 2, 'maksimum genişlemede sağ boşluk da ~51pt olmalı');
  assert.ok(big.s < 1, 'maksimum boşlukları aşınca orantılı küçülmeli');

  // Elle 1 parmak sınırının dışına taşırılmış blok: tekrar Düzenle -> Uygula yapınca zorla 51pt'ye küçültülmemeli
  const manual = { id: 'b3', x: 20, y: 500, bw: 550, bh: 100, s: 1, parts: [{ dx: 0, dy: 0, dw: 550, dh: 100, sc: 1 }] };
  page.blocks.push(manual);
  fitBack(page, manual, { x: 20, y: 500, w: 545, h: 100 });
  assert.equal(manual.s, 1, 'elle sınırı aşmış blokta 1 parmak kuralı iptal olmalı, zorla küçülmemeli');
});

test('applyTextEdit: cloned 2-digit badge widens box left (deltaLeft > 0) instead of cramping', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawText('1', { x: 104, y: 88, size: 10, font, color: rgb(1, 1, 1) });
  const { doc: loaded } = await loadPdfLib(await doc.save());
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const avail = new FontAvailability(loaded.context);
  const g0 = an.interp.glyphs.find((g) => !g.space);
  assert.ok(g0);
  const part = {
    id: 'b_clone2', badge: true, addedText: true, refGlyphIdx: g0.idx, fontSize: 10,
    src: { x: 100, y: 200, w: 12, h: 14 },
    container: { x0: 100, y0: 200, x1: 112, y1: 214 },
    badgeBaseline: 210.5,
  };
  const model = buildAddedTextModel(an, part);
  for (const label of ['11', '12', '13', '16']) {
    const { edit } = await applyTextEdit({
      an, part, model,
      paras: [{ text: label, marker: false, align: 'center' }],
      avail,
      canGrow: () => true,
      canGrowX: () => false,
      canGrowLeft: (dl) => dl <= 20,
    });
    assert.ok(edit.deltaLeft > 0.5, `2 haneli rozet ("${label}") sola genişlemeli (deltaLeft=${edit.deltaLeft})`);
    assert.ok(Number.isFinite(edit.cutLeftX), `sol genişleme "${label}" için cutLeftX içermeli`);
  }
});

test('partSlices & areaObjects: badge deltaLeft stretches dark box left cleanly and preserves badgeBaseline across reopen', () => {
  const dl = 4.2;
  const origBgSrc = { x: 100, y: 200, w: 28, h: 14 };
  const cutLeftX = 100 + 12 * 0.45;
  const bgPart = {
    obj: 'deco',
    src: { ...origBgSrc, x: origBgSrc.x - dl, w: origBgSrc.w + dl },
    edit: { deltaLeft: dl, cutLeftX },
  };
  const slices = partSlices(bgPart);
  assert.equal(slices.length, 3, 'deltaLeft rozet kutusunu 3 sütun dilimine bölmeli (sol köşe, uzayan şerit, sabit checkbox)');
  assert.equal(slices[0].dx, -dl);
  assert.equal(slices[0].kx, 1);
  assert.ok(slices[1].kx > 1, 'orta uzama şeridi yatayda genişlemeli');
  assert.equal(slices[2].dx, 0);
  assert.equal(slices[2].kx, 1, 'sağ taraftaki onay kutucuğu esnememeli');

  const textObj = {
    id: 'tb1', type: 'text', addedText: true, badge: true,
    refGlyphIdx: 0, fontSize: 10, baseW: 12,
    badgeBaseline: 210.5,
    container: { x0: 100, y0: 200, x1: 112, y1: 214 },
    src: { x: 100 - dl, y: 200, w: 12 + dl, h: 14 },
    full: { x: 100, y: 200, w: 12, h: 14 },
    keep: [], keepG: [],
    edit: { deltaLeft: dl, cutLeftX, clusters: [{ deltaLeft: dl, cutLeftX }] },
    dw: 12 + dl, dh: 14, x: 50, y: 100, w: 12 + dl, h: 14,
  };
  const part = objToPart(textObj, 40, 80);
  assert.equal(part.badgeBaseline, 210.5);
  const page = {
    w: 595, h: 842,
    blocks: [{ id: 'blk1', kind: 'group', x: 40, y: 80, bw: 40, bh: 20, s: 1, parts: [part] }],
  };
  const fakeSession = { ensurePage: () => {}, analysis: () => null };
  const dec = decomposeBlocks(fakeSession, page, ['blk1']);
  assert.equal(dec.objects.length, 1);
  assert.equal(dec.objects[0].badge, true);
  assert.equal(dec.objects[0].badgeBaseline, 210.5);
  assert.equal(dec.objects[0].edit.deltaLeft, dl);
});

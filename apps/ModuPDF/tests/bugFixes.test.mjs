import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFString, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import fontkit from '../vendor/fontkit.esm.js';
import { deleteBlocks, mergeBlocks, ungroupBlock } from '../src/model/blockOps.js';
import { splitArea, eraseArea } from '../src/model/areaOps.js';
import { cropBlock } from '../src/model/cropOps.js';
import { detach } from '../src/core/pageOps.js';
import { pageNumberFor } from '../src/model/pageNumbers.js';
import { layoutInserted } from '../src/engines/text/insertedLayout.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { openAllModels, buildAddedTextModel } from '../src/engines/text/editSession.js';
import { composePage } from '../src/engines/export/pageComposer.js';
import { FontEmbedder } from '../src/engines/export/fontEmbedder.js';
import { findSubBox, bindOcrEnclosure, syncOcrEnclosures, suppressUnderlyingOcrText, restoreSuppressedOcrText } from '../src/ui/modals/ae/aeOcr.js';
import { objToPart, decomposeBlocks, applyObjects } from '../src/core/areaObjects.js';
import { cascadeUpAll } from '../src/core/magnetFlow.js';
import { buildInsertedTableBlock } from '../src/ui/modals/insertTableModal.js';

const dec = new TextDecoder();

test('foreign and addedTable/addedText blocks never punch holes in page.deleted and preserve from', () => {
  const mkPage = () => ({ id: 'p2', srcIndex: 1, w: 595, h: 842, deleted: [], erase: [], blocks: [] });

  // 1) deleteBlocks & detach on foreign block
  const p1 = mkPage();
  const foreign = {
    id: 'bf', kind: 'text', from: 0, x: 50, y: 50, s: 1, bw: 100, bh: 40,
    parts: [{ id: 'pf1', kind: 'text', src: { x: 10, y: 20, w: 100, h: 40 }, dx: 0, dy: 0, dw: 100, dh: 40, sc: 1 }],
  };
  p1.blocks.push(foreign);
  deleteBlocks(p1, ['bf'], { compact: false });
  assert.equal(p1.deleted.length, 0);

  // 2) deleteBlocks & detach on addedTable / addedText block
  const p2 = mkPage();
  const addedTbl = {
    id: 'bt', kind: 'group', x: 100, y: 100, s: 1, bw: 200, bh: 80,
    parts: [
      { id: 'pt1', kind: 'obj', obj: 'deco', addedTable: true, src: { x: 100, y: 72, w: 200, h: 80 }, dx: 0, dy: 0, dw: 200, dh: 80, sc: 1 },
      { id: 'pt2', kind: 'obj', obj: 'text', addedText: true, src: { x: 104, y: 75, w: 90, h: 30 }, dx: 4, dy: 3, dw: 90, dh: 30, sc: 1 },
    ],
  };
  p2.blocks.push(addedTbl);
  detach(p2, [addedTbl]);
  assert.equal(p2.deleted.length, 0);
  p2.blocks.push({ ...addedTbl, from: undefined });
  deleteBlocks(p2, ['bt'], { compact: false });
  assert.equal(p2.deleted.length, 0);

  // 3) cropBlock & eraseArea on foreign block leave page.deleted empty
  const p3 = mkPage();
  p3.blocks.push({
    id: 'bc', kind: 'text', from: 0, x: 50, y: 50, s: 1, bw: 100, bh: 40,
    parts: [{ id: 'pc1', kind: 'text', src: { x: 10, y: 20, w: 100, h: 40 }, dx: 0, dy: 0, dw: 100, dh: 40, sc: 1 }],
  });
  cropBlock(p3, 'bc', { x: 60, y: 55, w: 80, h: 30 });
  assert.equal(p3.deleted.length, 0);
  eraseArea(p3, { x: 50, y: 50, w: 120, h: 60 });
  assert.equal(p3.deleted.length, 0);

  // 4) splitArea, ungroupBlock, mergeBlocks preserve `from` on foreign blocks
  const p4 = mkPage();
  p4.blocks.push({
    id: 'bs', kind: 'group', from: 0, x: 50, y: 50, s: 1, bw: 100, bh: 60,
    parts: [
      { id: 'ps1', kind: 'text', src: { x: 10, y: 20, w: 100, h: 25 }, dx: 0, dy: 0, dw: 100, dh: 25, sc: 1 },
      { id: 'ps2', kind: 'text', src: { x: 10, y: 50, w: 100, h: 25 }, dx: 0, dy: 35, dw: 100, dh: 25, sc: 1 },
    ],
  });
  const splitRes = splitArea(p4, { x: 50, y: 50, w: 100, h: 26 });
  assert.equal(splitRes.ok, true);
  assert.equal(p4.blocks.find((b) => b.id === splitRes.newIds[0]).from, 0);

  const mergedId = mergeBlocks(p4, p4.blocks.map((b) => b.id));
  assert.ok(mergedId);
  assert.equal(p4.blocks.find((b) => b.id === mergedId).from, 0);

  const ungIds = ungroupBlock(p4, mergedId);
  assert.equal(ungIds.length, 2);
  for (const uid of ungIds) assert.equal(p4.blocks.find((b) => b.id === uid).from, 0);

  // Mixing foreign (from: 0) with native (srcIndex: 1) in mergeBlocks is rejected
  p4.blocks.push({
    id: 'bn', kind: 'text', x: 200, y: 200, s: 1, bw: 80, bh: 20,
    parts: [{ id: 'pn1', kind: 'text', src: { x: 200, y: 200, w: 80, h: 20 }, dx: 0, dy: 0, dw: 80, dh: 20, sc: 1 }],
  });
  assert.equal(mergeBlocks(p4, [ungIds[0], 'bn']), null);
});

test('pageNumberFor respects start: 0', () => {
  const s = { pageNums: { on: true, pos: 'bc', start: 0, skipFirst: false, size: 11 } };
  assert.equal(pageNumberFor(s, 0), '0');
  assert.equal(pageNumberFor(s, 1), '1');
});

test('Interpreter handles CS/SCN stroke color spaces and editSession separates adjacent links', async () => {
  await loadStd14();
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('LinkA LinkB', { x: 50, y: 200, size: 12, font, color: rgb(0, 0, 1) });
  const saved = await doc.save({ useObjectStreams: false });
  const loaded = await PDFDocument.load(saved, { updateMetadata: false });
  const lp = loaded.getPage(0);
  const extraStream = loaded.context.flateStream('q /DeviceRGB CS 1 0 0 SCN 2 w 50 150 m 200 150 l S Q');
  const existingContents = lp.node.get(PDFName.of('Contents'));
  const prevRefs = existingContents && existingContents.asArray ? existingContents.asArray() : [existingContents];
  lp.node.set(PDFName.of('Contents'), loaded.context.obj([...prevRefs, loaded.context.register(extraStream)]));
  const fc = new FontCache(loaded.context);
  const an = analyzePage(loaded, 0, fc);

  const stroked = an.interp.items.find((it) => it.kind === 'path' && it.stroke);
  assert.ok(stroked, 'expected stroked path');
  assert.deepEqual(stroked.strokeRgb.map((v) => Math.round(v)), [255, 0, 0]);

  // Inject two adjacent links over "LinkA" and "LinkB" with identical blue text color
  const line = an.seg.textAtoms[0];
  const gs = line.glyphs.filter((g) => !g.space);
  const aBox = { x0: gs[0].b.x0, y0: gs[0].b.y0, x1: gs[4].b.x1, y1: gs[4].b.y1 };
  const bBox = { x0: gs[5].b.x0, y0: gs[5].b.y0, x1: gs[9].b.x1, y1: gs[9].b.y1 };
  an.links.push({ b: aBox, uri: 'https://a.example', idx: 0 });
  an.links.push({ b: bBox, uri: 'https://b.example', idx: 1 });
  const textBlock = an.seg.blocks.find((b) => (b.parts || []).some((p) => p.kind === 'text' && p.editable !== false)) || an.seg.blocks[0];
  const textPart = textBlock.parts.find((p) => p.kind === 'text' && p.editable !== false) || textBlock.parts[0];
  const models = openAllModels(an, textPart);
  const links = (models[0].paras[0].st || []).map((r) => r.s.link).filter(Boolean);
  assert.deepEqual(links, ['https://a.example', 'https://b.example']);
});

test('layoutInserted wraps long paragraph when maxW is set and keeps single long words intact', async () => {
  const ins = {
    type: 'text',
    paras: [{ text: 'Bu uzun bir form metnidir ve belirtilen genişlik içinde alt satıra akmalıdır' }],
    size: 11,
    font: 'Carlito-Regular.ttf',
    color: [29, 36, 51],
    maxW: 120,
    box: null,
  };
  const L = await layoutInserted(ins);
  assert.ok(L.lines.length >= 2, `expected multiple wrapped lines, got ${L.lines.length}`);
  assert.ok(L.w <= 120, `expected layout width <= 120, got ${L.w}`);

  const longWord = 'Muvaffakiyetsizleştiricileştiriveremeyebileceklerimizdenmişsinizcesine';
  const L2 = await layoutInserted({ ...ins, paras: [{ text: `Kısa ${longWord} son` }], maxW: 100 });
  const linesText = L2.lines.map((ln) => ln.runs.map((r) => r.text).join(''));
  assert.ok(linesText.includes(longWord), `expected single word to stay intact on its own line, got ${JSON.stringify(linesText)}`);
});

test('composePage preserves /Link annotation at new position when unedited block moves', async () => {
  await loadStd14();
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const text = 'Visit Example';
  const tw = font.widthOfTextAtSize(text, 12);
  page.drawText(text, { x: 50, y: 240, size: 12, font, color: rgb(0, 0, 1) });
  const linkAnnot = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Border: [0, 0, 0],
    Rect: [50, 238, 50 + tw, 252],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.org') },
  });
  page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(linkAnnot)]));

  const saved = await doc.save({ useObjectStreams: false });
  const loaded = await PDFDocument.load(saved, { updateMetadata: false });
  loaded.registerFontkit(fontkit);
  const fc = new FontCache(loaded.context);
  const an = analyzePage(loaded, 0, fc);
  assert.equal(an.links.length, 1);

  const blk = structuredClone(an.seg.blocks[0]);
  const dy = 100;
  blk.y += dy;
  const pageModel = {
    id: 'p1', srcIndex: 0, w: 400, h: 300,
    blocks: [blk], deleted: [], erase: [], whiteBg: false,
  };
  const fonts = new FontEmbedder(loaded);
  await composePage({
    doc: loaded,
    fonts,
    fontById: (id) => fc.byRef.get(id) || null,
    analysisOf: () => an,
    pageExtras: null,
  }, an, pageModel);

  const annots = loaded.context.lookup(loaded.getPage(0).node.get(PDFName.of('Annots')));
  assert.ok(annots instanceof PDFArray && annots.size() === 1);
  const aDict = loaded.context.lookup(annots.get(0));
  assert.ok(aDict instanceof PDFDict);
  const rect = loaded.context.lookup(aDict.get(PDFName.of('Rect')));
  const newY0 = loaded.context.lookup(rect.get(1)).asNumber();
  assert.ok(Math.abs(newY0 - (238 - dy)) < 3, `expected moved link y0 near ${238 - dy}, got ${newY0}`);
});

test('composePage replaces /Link annotation without duplicates when edited in place', async () => {
  await loadStd14();
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('OldLink', { x: 50, y: 240, size: 12, font, color: rgb(0, 0, 1) });
  const linkAnnot = doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0], Rect: [50, 238, 100, 252],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://old.example') },
  });
  page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(linkAnnot)]));
  const saved = await doc.save({ useObjectStreams: false });
  const loaded = await PDFDocument.load(saved, { updateMetadata: false });
  loaded.registerFontkit(fontkit);
  const fc = new FontCache(loaded.context);
  const an = analyzePage(loaded, 0, fc);

  const blk = structuredClone(an.seg.blocks[0]);
  const p0 = blk.parts[0];
  p0.src.x1 = p0.src.x + p0.src.w;
  p0.edit = {
    removeGlyphs: [],
    runs: [{ font: 'fb:LiberationSans-Regular.ttf', m: [12, 0, 0, -12], x: p0.src.x, y: p0.src.y + 10, w: 60, text: 'NewLink', link: 'https://new.example' }],
    delta: 0, deltaX: 0,
  };
  await composePage({
    doc: loaded, fonts: new FontEmbedder(loaded),
    fontById: (id) => fc.byRef.get(id) || null, analysisOf: () => an, pageExtras: null,
  }, an, { id: 'p1', srcIndex: 0, w: 400, h: 300, blocks: [blk], deleted: [], erase: [], whiteBg: false });

  const annots = loaded.context.lookup(loaded.getPage(0).node.get(PDFName.of('Annots')));
  assert.equal(annots.size(), 1, 'old /Link must be dropped so no duplicate /Link remains');
  const aDict = loaded.context.lookup(annots.get(0));
  const uri = loaded.context.lookup(loaded.context.lookup(aDict.get(PDFName.of('A'))).get(PDFName.of('URI'))).decodeText();
  assert.equal(uri, 'https://new.example');
});

test('aeOcr & areaObjects: sub-box binding, bidirectional sync expansion, and persistence', async () => {
  // Multi-box deco panel: left pill [50..130], right pill [140..240]
  const an = {
    atoms: {
      gfx: [
        { kind: 'path', fill: true, stroke: false, b: { x0: 45, y0: 40, x1: 245, y1: 80 }, area: 8000 },
        { kind: 'path', fill: true, stroke: false, b: { x0: 50, y0: 44, x1: 130, y1: 76 }, area: 2560 },
        { kind: 'path', fill: true, stroke: false, b: { x0: 140, y0: 44, x1: 240, y1: 76 }, area: 3200 },
      ],
    },
    seg: { glyphs: [] },
  };
  const u = {
    id: 'u1', type: 'deco', keep: [0, 1, 2], keepG: [],
    src: { x: 45, y: 40, w: 200, h: 40 }, full: { x: 45, y: 40, w: 200, h: 40 },
    dw: 200, dh: 40, x: 45, y: 40, w: 200, h: 40, edit: null, nine: null,
  };
  u._base = { ...u, src: { ...u.src }, full: { ...u.full } };
  const tLeft = {
    id: 'tL', type: 'text', addedText: true, ocr: true, ocrGroup: 'gL', ocrPatchFlat: true,
    fontSize: 20, baseW: 68, origLines: 1, lineStep: 25,
    src: { x: 56, y: 46, w: 68, h: 28 }, full: { x: 56, y: 46, w: 68, h: 28 },
    dw: 68, dh: 28, x: 56, y: 46, w: 68, h: 28, edit: null, keep: [], keepG: [],
  };
  tLeft._base = { ...tLeft, src: { ...tLeft.src }, full: { ...tLeft.full } };
  const pLeft = { id: 'pL', type: 'img', ocrPatch: true, ocrGroup: 'gL', _ocrOwner: tLeft, img: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }, x: 55, y: 46, w: 65, h: 24 };
  pLeft._base = { x: 55, y: 46, w: 65, h: 24 };
  tLeft.ocrPatchObj = pLeft; tLeft.ocrPatchObjs = [pLeft];

  const tRight = {
    id: 'tR', type: 'text', addedText: true, ocr: true, ocrGroup: 'gR', ocrPatchFlat: true,
    fontSize: 20, baseW: 80, origLines: 1, lineStep: 25,
    src: { x: 148, y: 46, w: 80, h: 28 }, full: { x: 148, y: 46, w: 80, h: 28 },
    dw: 80, dh: 28, x: 148, y: 46, w: 80, h: 28, edit: null, keep: [], keepG: [],
  };
  tRight._base = { ...tRight, src: { ...tRight.src }, full: { ...tRight.full } };
  const pRight = { id: 'pR', type: 'img', ocrPatch: true, ocrGroup: 'gR', _ocrOwner: tRight, img: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }, x: 147, y: 46, w: 78, h: 24 };
  pRight._base = { x: 147, y: 46, w: 78, h: 24 };
  tRight.ocrPatchObj = pRight; tRight.ocrPatchObjs = [pRight];

  const objs = [u, pLeft, tLeft, pRight, tRight];
  const opts = { isUnit: (x) => x.type === 'deco' || x.type === 'bg', pageLimitRight: () => 560, pageLimitLeft: () => 8, scaleOf: (o) => o.w / o.dw };
  bindOcrEnclosure(tLeft, objs, an, { x: 45, y: 40, w: 200, h: 40 }, opts);
  bindOcrEnclosure(tRight, objs, an, { x: 45, y: 40, w: 200, h: 40 }, opts);

  assert.equal(tLeft._encBox, u);
  assert.deepEqual(tLeft._encSubBox, { x0: 50, y0: 44, x1: 130, y1: 76 });
  assert.ok(tLeft._encGrowR > 300);

  const modelL = buildAddedTextModel(an, { id: 'tL', src: tLeft.src, fontSize: tLeft.fontSize, baseW: tLeft.baseW, ocr: true });
  assert.ok(Math.abs((modelL.area.right - modelL.area.left) - 65) < 3, 'model.area.right must match word width, not whole stage');
  assert.equal(modelL.sharedPanel, true);

  // Expand tLeft horizontally +40pt and vertically +20pt
  tLeft.edit = { deltaX: 40, delta: 20 };
  tLeft.w = tLeft._base.w + 40;
  tLeft.h = tLeft._base.h + 20;
  await syncOcrEnclosures({ objs, isUnit: opts.isUnit, scaleOf: opts.scaleOf, place: () => {}, render: async () => {}, renderPreview: false });
  assert.ok(u.w > 220 && u.edit && u.edit.deltaX > 20 && u.edit.cutX > 85 && u.edit.cutX < 95, 'u must slice cleanly at middle of left pill');
  assert.ok(tRight.x > tRight._base.x + 20, 'right pill OCR text must shift right declaratively');
  assert.ok(pRight.x > pRight._base.x + 20, 'right pill OCR patch must shift with its text');
  assert.equal(pLeft.x, pLeft._base.x, 'expanded pill own patch stays over original ink');

  // Verify persistence across objToPart -> decomposeBlocks
  const partT = objToPart(tLeft, 45, 40);
  const partP = objToPart(pLeft, 45, 40);
  assert.equal(partT.ocr, true);
  assert.equal(partT.ocrGroup, 'gL');
  assert.equal(partP.ocrPatch, true);
  assert.equal(partP.ocrGroup, 'gL');
  const fakePage = {
    id: 'p0', srcIndex: 0, w: 595, h: 842, deleted: [], erase: [],
    blocks: [{ id: 'b0', kind: 'group', x: 45, y: 40, s: 1, bw: 200, bh: 40, parts: [partP, partT] }],
  };
  const decOut = decomposeBlocks({ ensurePage: () => {}, analysis: () => an }, fakePage, ['b0']);
  const decPatch = decOut.objects.find((x) => x.type === 'img');
  const decText = decOut.objects.find((x) => x.type === 'text');
  assert.equal(decPatch.ocrPatch, true);
  assert.equal(decText.ocr, true);
  assert.equal(decText.ocrGroup, 'gL');
});

test('suppressUnderlyingOcrText hides overlapping PDF glyphs/letter paths and restoreSuppressedOcrText reverts cleanly', () => {
  const an = {
    seg: {
      glyphs: [
        { space: false, b: { x0: 55, y0: 48, x1: 63, y1: 60 } },
        { space: false, b: { x0: 66, y0: 48, x1: 74, y1: 60 } },
        { space: false, b: { x0: 82, y0: 48, x1: 90, y1: 60 } },
        { space: true, b: { x0: 74, y0: 48, x1: 82, y1: 60 } },
        { space: false, b: { x0: 150, y0: 48, x1: 160, y1: 60 } },
      ],
    },
    atoms: {
      gfx: [
        { kind: 'path', fill: true, rgb: [16, 48, 128], b: { x0: 45, y0: 42, x1: 135, y1: 68 } },
        { kind: 'path', fill: true, rgb: [255, 255, 255], b: { x0: 95, y0: 49, x1: 102, y1: 59 } },
      ],
    },
  };
  const ocrObj = { id: 'ocr1', type: 'text', ocr: true };
  const onlyTxt = { id: 't1', type: 'text', x: 50, y: 45, src: { x: 50, y: 45 }, keepG: [0, 1, 3], deleted: false };
  const partialTxt = { id: 't2', type: 'text', x: 50, y: 45, src: { x: 50, y: 45 }, keepG: [2, 4], deleted: false };
  const deco = { id: 'u1', type: 'deco', x: 45, y: 42, w: 90, h: 26, dw: 90, dh: 26, src: { x: 45, y: 42 }, keep: [0, 1], deleted: false };
  const objs = [ocrObj, onlyTxt, partialTxt, deco];
  const placed = [], rendered = [];

  suppressUnderlyingOcrText(ocrObj, { x: 50, y: 45, w: 65, h: 20 }, objs, an, {
    isUnit: (z) => z.type === 'deco',
    scaleOf: () => 1,
    place: (z) => placed.push(z.id),
    render: (z) => rendered.push(z.id),
  });

  assert.equal(onlyTxt.deleted, true);
  assert.deepEqual(onlyTxt.removedG, [0, 1]);
  assert.deepEqual(onlyTxt.keepG, [3]);
  assert.equal(partialTxt.deleted, false);
  assert.deepEqual(partialTxt.removedG, [2]);
  assert.deepEqual(partialTxt.keepG, [4]);
  assert.deepEqual(deco.keep, [0]);
  assert.ok(placed.includes('t1'));
  assert.ok(rendered.includes('t2') && rendered.includes('u1'));

  restoreSuppressedOcrText(ocrObj, objs, { place: (z) => placed.push(z.id), render: (z) => rendered.push(z.id) });
  assert.equal(onlyTxt.deleted, false);
  assert.deepEqual(onlyTxt.keepG, [0, 1, 3]);
  assert.deepEqual(onlyTxt.removedG, []);
  assert.deepEqual(partialTxt.keepG, [2, 4]);
  assert.deepEqual(partialTxt.removedG, []);
  assert.deepEqual(deco.keep, [0, 1]);
});

test('ocrBgHex persists through objToPart and decomposeBlocks', () => {
  const ocrText = {
    id: 'tOcr', type: 'text', addedText: true, ocr: true, ocrGroup: 'gBg', ocrBgHex: '#1a2b3c',
    x: 50, y: 45, w: 60, h: 18, dw: 60, dh: 18,
    text: 'Ready', runs: [{ text: 'Ready', font: 'Helvetica', size: 12, color: '#ffffff' }],
    model: { paras: [{ runs: [{ text: 'Ready', font: 'Helvetica', size: 12, c: '#ffffff' }] }] },
    keep: [], keepG: [], src: { x: 50, y: 45, w: 60, h: 18 }, full: { x: 50, y: 45, w: 60, h: 18 },
  };
  const part = objToPart(ocrText, 40, 40);
  assert.equal(part.ocrBgHex, '#1a2b3c');
  const fakePage = {
    id: 'p0', srcIndex: 0, w: 595, h: 842, deleted: [], erase: [],
    blocks: [{ id: 'b0', kind: 'group', x: 40, y: 40, s: 1, bw: 100, bh: 40, parts: [part] }],
  };
  const decOut = decomposeBlocks({ ensurePage: () => {}, analysis: () => ({ atoms: { gfx: [] }, seg: { glyphs: [] } }) }, fakePage, ['b0']);
  const decText = decOut.objects.find((x) => x.type === 'text');
  assert.equal(decText.ocrBgHex, '#1a2b3c');
});

test('mergeBlocks + decomposeBlocks + applyObjects preserve instext and ungroupBlock restores b.inserted', () => {
  const insBlock = {
    id: 'bins', kind: 'inserted', x: 50, y: 120, s: 1, bw: 120, bh: 24, parts: [], free: true,
    inserted: { type: 'text', paras: [{ text: 'Ek metin' }], size: 12, font: 'Carlito-Regular.ttf', color: [0, 0, 0], box: null },
  };
  const pdfBlock = {
    id: 'bpdf', kind: 'text', x: 50, y: 60, s: 1, bw: 150, bh: 30, free: true,
    parts: [{ id: 'p1', kind: 'text', src: { x: 50, y: 60, w: 150, h: 30 }, dx: 0, dy: 0, dw: 150, dh: 30, sc: 1 }],
  };
  const page = { id: 'p0', srcIndex: 0, w: 595, h: 842, deleted: [], erase: [], blocks: [pdfBlock, insBlock] };
  const fakeSess = {
    pages: [page],
    ensurePage: () => {},
    analysis: () => ({ atoms: { gfx: [] }, seg: { glyphs: [], textAtoms: [] } }),
  };

  const mergedId = mergeBlocks(page, ['bpdf', 'bins']);
  assert.ok(mergedId);
  const merged = page.blocks.find((b) => b.id === mergedId);
  assert.equal(merged.parts.length, 2);
  assert.equal(merged.parts[1].kind, 'instext');

  const ctx = decomposeBlocks(fakeSess, page, [mergedId]);
  assert.ok(!ctx.error);
  const instObj = ctx.objects.find((o) => o.addedText);
  assert.ok(instObj);
  const res = applyObjects(page, ctx, ctx.objects);
  assert.ok(res.id);
  const rebuilt = page.blocks.find((b) => b.id === res.id);
  assert.ok(rebuilt.parts.some((p) => p.addedText));

  // ungroupBlock on merged native+inserted parts restores inserted block
  const page2 = {
    id: 'p1', srcIndex: 0, w: 595, h: 842, deleted: [], erase: [],
    blocks: [{ ...pdfBlock, id: 'bpdf2' }, { ...insBlock, id: 'bins2', parts: [] }],
  };
  const m2 = mergeBlocks(page2, ['bpdf2', 'bins2']);
  const outIds = ungroupBlock(page2, m2);
  assert.equal(outIds.length, 2);
  const restored = page2.blocks.find((b) => b.inserted && b.inserted.type === 'text');
  assert.ok(restored);
  assert.equal(restored.inserted.paras[0].text, 'Ek metin');
});

test('cropBlock scales stretched/edited p.edit parts and purges outside glyphs cleanly', () => {
  const page = {
    id: 'pc', srcIndex: 0, w: 595, h: 842, deleted: [], erase: [],
    blocks: [{
      id: 'be', kind: 'text', x: 100, y: 100, s: 1, bw: 200, bh: 100,
      parts: [{
        id: 'pe', kind: 'text',
        src: { x: 100, y: 100, w: 100, h: 50 },
        dx: 0, dy: 0, dw: 200, dh: 100, sc: 1,
        edit: {
          removeGlyphs: [0, 1, 2],
          runs: [
            { text: 'Top', x: 105, y: 122, w: 30, size: 12, m: [12, 0, 0, -12, 0, 0] },
            { text: 'Bottom', x: 105, y: 195, w: 45, size: 12, m: [12, 0, 0, -12, 0, 0] },
          ],
          marks: [], dropGfx: [], dropBoxes: [], delta: 0, deltaX: 0, k: 1,
        },
      }],
    }],
  };
  const fakeSess = {
    analysis: () => ({
      seg: {
        glyphs: [
          { idx: 0, b: { x0: 102, y0: 104, x1: 120, y1: 116 } },
          { idx: 1, b: { x0: 102, y0: 140, x1: 120, y1: 148 } },
        ],
      },
    }),
  };
  // Crop strictly to top half of displayed block (y in [100, 145])
  const ok = cropBlock(page, 'be', { x: 100, y: 100, w: 200, h: 45 }, fakeSess);
  assert.equal(ok, true);
  const b = page.blocks.find((x) => x.id === 'be');
  assert.ok(b.parts[0].clip, 'stretched/edited part records page-relative clip');
  assert.equal(b.parts[0].edit.runs.length, 1);
  assert.equal(b.parts[0].edit.runs[0].text, 'Top');
});

test('splitArea splits an edited block (with p.edit) without blocking', () => {
  const page = {
    id: 'ps', srcIndex: 0, w: 595, h: 842, deleted: [], erase: [],
    blocks: [{
      id: 'bed', kind: 'text', x: 50, y: 50, s: 1, bw: 200, bh: 100,
      parts: [{
        id: 'ped', kind: 'text',
        src: { x: 50, y: 50, w: 200, h: 100 },
        dx: 0, dy: 0, dw: 200, dh: 100, sc: 1,
        edit: {
          removeGlyphs: [0, 1],
          runs: [
            { text: 'Upper line', x: 55, y: 75, w: 60, size: 12, m: [12, 0, 0, -12, 0, 0] },
            { text: 'Lower line', x: 55, y: 135, w: 60, size: 12, m: [12, 0, 0, -12, 0, 0] },
          ],
          marks: [], dropGfx: [], dropBoxes: [], delta: 0, deltaX: 0, k: 1,
        },
      }],
    }],
  };
  const res = splitArea(page, { x: 40, y: 40, w: 220, h: 55 });
  assert.equal(res.ok, true);
  assert.equal(res.newIds.length, 1);
  assert.equal(page.blocks.length, 2);
  const inside = page.blocks.find((b) => b.y < 80);
  const outside = page.blocks.find((b) => b.y >= 90);
  assert.ok(inside && outside);
  assert.ok(inside.parts[0].edit.runs.every((r) => r.text === 'Upper line'));
  assert.ok(outside.parts[0].edit.runs.every((r) => r.text === 'Lower line'));
});

test('cascadeUpAll pulls blocks on page 1 <- page 2 even when page 0 cannot pull from page 1', () => {
  const mkBlk = (id, y, bh) => ({ id, kind: 'text', x: 40, y, s: 1, bw: 200, bh, parts: [{ id: id + 'p', kind: 'text', src: { x: 40, y, w: 200, h: bh }, dx: 0, dy: 0, dw: 200, dh: bh, sc: 1 }] });
  const p0 = { id: 'pg0', srcIndex: 0, w: 595, h: 842, deleted: [], erase: [], blocks: [mkBlk('b0', 40, 740)] }; // no room left
  const p1 = { id: 'pg1', srcIndex: 1, w: 595, h: 842, deleted: [], erase: [], blocks: [mkBlk('b1', 40, 200)] }; // plenty of room
  const p2 = { id: 'pg2', srcIndex: 2, w: 595, h: 842, deleted: [], erase: [], blocks: [mkBlk('b2', 40, 80)] };
  const s = { pages: [p0, p1, p2], ensurePage: () => {} };
  const moved = cascadeUpAll(s);
  assert.equal(moved, true);
  assert.ok(p1.blocks.some((b) => b.id === 'b2'), 'b2 pulled onto pg1');
  assert.equal(p2.blocks.length, 0);
});

test('buildInsertedTableBlock works on a blank page when all pages have srcIndex: null (workDoc fallback)', () => {
  const blankPg = { id: 'blank', srcIndex: null, w: 595, h: 842, deleted: [], erase: [], blocks: [] };
  const fakeSess = {
    pages: [blankPg],
    workDoc: { getPageCount: () => 1 },
    ensurePage: () => {},
    analysis: () => ({ atoms: { gfx: [] }, seg: { glyphs: [] } }),
  };
  const tbl = buildInsertedTableBlock(fakeSess, blankPg, { cols: 3, rows: 2, pattern: 'ust', color: 'mavi' });
  assert.equal(tbl.from, 0);
  assert.ok(tbl.parts.some((p) => p.addedTable));
  blankPg.blocks.push(tbl);
  const ctx = decomposeBlocks(fakeSess, blankPg, [tbl.id]);
  assert.ok(!ctx.error);
  assert.ok(ctx.objects.length >= 2);
});

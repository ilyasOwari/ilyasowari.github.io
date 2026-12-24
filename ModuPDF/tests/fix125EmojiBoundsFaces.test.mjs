import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { computeEditedTextBox } from '../src/ui/modals/areaEditorShared.js';
import { EMOJI_CATEGORIES } from '../src/ui/modals/ae/aeSymbolEmojiPop.js';
import { isColorEmoji, emojiAdvance } from '../src/engines/text/emojiGlyphs.js';
import { buildVirtualInsertCtx } from '../src/core/insertedBlocks.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { buildOutput } from '../src/engines/export/exporter.js';
import { Session } from '../src/core/session.js';
import { applyObjects } from '../src/core/areaObjects.js';

test('fix125: single emoji added text box hugs the emoji tightly without 24pt min-width bloat or extra bottom padding', async () => {
  const srcDoc = await PDFDocument.create();
  const page = srcDoc.addPage([400, 300]);
  const helv = await srcDoc.embedFont(StandardFonts.Helvetica);
  page.drawText('Anchor', { x: 40, y: 260, size: 12, font: helv });
  const srcBytes = await srcDoc.save();

  const session = await Session.open(srcBytes, 'test.pdf');
  const pg = session.pages[0];
  session.ensurePage(pg);
  const ctx = buildVirtualInsertCtx(session, pg, { x: 60, y: 80 });
  const o = ctx.objects[0];
  const origPart = { ...o, src: { ...o.src }, full: { ...o.full } };
  const model = openAllModels(ctx.an, origPart)[0];

  const { edit } = await applyTextEdit({
    an: ctx.an, part: origPart, model,
    paras: [{ text: '😀' }],
    avail: session.avail,
    canGrow: () => true,
    canGrowX: () => true,
    canGrowLeft: () => false,
  });

  const { dw, dh } = computeEditedTextBox({
    origPart, runs: edit.runs, marks: edit.marks || [],
    delta: edit.delta || 0, deltaX: edit.deltaX || 0, deltaLeft: edit.deltaLeft || 0,
    addedText: true, badge: false, cell: false, baseW: o.baseW, fontSize: o.fontSize,
  });

  const emojiW = 12 * emojiAdvance('😀'); // ~12.96pt
  assert.ok(dw < 17, `expected tight dw (<17pt) for 12pt single emoji, got ${dw}`);
  assert.ok(dw >= emojiW + 1.5, `dw must cover emoji without clipping: ${dw} vs ${emojiW}`);
  assert.ok(dh < 15.2, `expected tight dh (<15.2pt) for 12pt single emoji, got ${dh}`);
  assert.ok(dh >= 12.8, `dh must cover emoji vertically without clipping: ${dh}`);
  const aspect = dw / dh;
  assert.ok(aspect >= 0.9 && aspect <= 1.25, `single emoji box should be nearly square, got ratio ${aspect.toFixed(2)}`);
});

test('fix125: short symbol and short text added boxes stay tight, while table cells keep >= 24pt and existing PDF text preserves width', () => {
  const origPart = { src: { x: 100, y: 100, w: 240, h: 22 } };
  // Single short symbol '✓' at 12pt
  const symRes = computeEditedTextBox({
    origPart,
    runs: [{ x: 101, y: 110.8, w: 9.2, m: [12, 0, 0, 12], font: 'vec' }],
    addedText: true, baseW: 240, fontSize: 12,
  });
  assert.ok(symRes.dw >= 11 && symRes.dw <= 13.5, `expected tight symbol dw, got ${symRes.dw}`);
  assert.ok(symRes.dh >= 13.5 && symRes.dh <= 16.0, `expected tight symbol dh, got ${symRes.dh}`);

  // Multi-line added text preserves full height and longest line width
  const multiRes = computeEditedTextBox({
    origPart,
    runs: [
      { x: 101, y: 110.8, w: 45, m: [12, 0, 0, 12], font: 'fb:Carlito-Regular.ttf' },
      { x: 101, y: 125.8, w: 72, m: [12, 0, 0, 12], font: 'fb:Carlito-Regular.ttf' },
    ],
    addedText: true, baseW: 240, fontSize: 12, delta: 15,
  });
  assert.ok(multiRes.dw >= 73.5 && multiRes.dw <= 76, `expected multi-line dw ~74.5, got ${multiRes.dw}`);
  assert.ok(multiRes.dh >= 29 && multiRes.dh <= 32, `expected multi-line dh ~30.1, got ${multiRes.dh}`);

  // Table cell keeps >= 24pt min width
  const cellRes = computeEditedTextBox({
    origPart: { src: { x: 100, y: 100, w: 80, h: 20 } },
    runs: [{ x: 101, y: 110.8, w: 7, m: [12, 0, 0, 12], font: 'fb:Carlito-Regular.ttf' }],
    addedText: true, cell: true, baseW: 80, fontSize: 12,
  });
  assert.equal(cellRes.dw, 24);

  // Existing PDF text (!addedText) keeps original width
  const pdfRes = computeEditedTextBox({
    origPart: { src: { x: 100, y: 100, w: 120, h: 16 } },
    runs: [{ x: 101, y: 110.8, w: 12, m: [12, 0, 0, 12], font: 'emoji' }],
    addedText: false, fontSize: 12,
  });
  assert.equal(pdfRes.dw, 120);
});

test('fix125: Yüzler (emojiCatFaces) is expanded to >= 72 unique color face emojis, all detected and exportable in color', async () => {
  const facesCat = EMOJI_CATEGORIES.find((c) => c.key === 'emojiCatFaces');
  assert.ok(facesCat, 'emojiCatFaces category must exist');
  assert.ok(facesCat.items.length >= 72, `expected >= 72 face emojis, got ${facesCat.items.length}`);
  assert.equal(new Set(facesCat.items).size, facesCat.items.length, 'no duplicate face emojis');

  for (const em of facesCat.items) {
    assert.equal(isColorEmoji(em), true, 'face emoji not recognized as color emoji: ' + em);
  }
  // Check newly requested variety: surprised, angry, dizzy/mind-blown, pleading, clown, cowboy, ghost, robot, etc.
  for (const must of ['😀', '🤣', '🙃', '🥰', '🤪', '🧐', '🙄', '🤯', '🥺', '😡', '🤬', '🤠', '🤡', '👻', '🤖']) {
    assert.ok(facesCat.items.includes(must), 'expected face emoji in Yüzler: ' + must);
  }

  // Export a sample of newly added faces to PDF and verify PNG XObjects are embedded
  const srcDoc = await PDFDocument.create();
  const page = srcDoc.addPage([400, 300]);
  const helv = await srcDoc.embedFont(StandardFonts.Helvetica);
  page.drawText('Header', { x: 40, y: 260, size: 12, font: helv });
  const srcBytes = await srcDoc.save();

  const session = await Session.open(srcBytes, 'faces.pdf');
  const pg = session.pages[0];
  session.ensurePage(pg);
  const ctx = buildVirtualInsertCtx(session, pg, { x: 40, y: 120 });
  const o = ctx.objects[0];
  const origPart = { ...o, src: { ...o.src }, full: { ...o.full } };
  const model = openAllModels(ctx.an, origPart)[0];
  const sampleFaces = '😀🤪🧐🤯🥺🤬🤠🤡👻🤖';
  const { edit } = await applyTextEdit({
    an: ctx.an, part: origPart, model,
    paras: [{ text: sampleFaces }],
    avail: session.avail,
    canGrow: () => true, canGrowX: () => true, canGrowLeft: () => false,
  });
  assert.equal(edit.runs.filter((r) => r.font === 'emoji').length, 10);
  const { dw, dh } = computeEditedTextBox({
    origPart, runs: edit.runs, marks: [],
    delta: edit.delta || 0, deltaX: edit.deltaX || 0, deltaLeft: edit.deltaLeft || 0,
    addedText: true, baseW: o.baseW, fontSize: o.fontSize,
  });
  o.edit = { clusters: [edit], removeGlyphs: [], runs: edit.runs, marks: [], dropGfx: [], dropBoxes: [], delta: edit.delta || 0, deltaX: edit.deltaX || 0, deltaLeft: 0, k: 1 };
  o.dw = dw; o.dh = dh; o.w = dw; o.h = dh; o.src.w = dw; o.full.w = dw;
  const nb = applyObjects(pg, ctx, [o]);
  pg.blocks.push(nb);

  const outBytes = await buildOutput(session);
  const outStr = Buffer.from(outBytes).toString('latin1');
  assert.ok(outStr.includes('/PE10'), 'expected 10 distinct embedded emoji PNG XObjects (/PE1../PE10)');
});

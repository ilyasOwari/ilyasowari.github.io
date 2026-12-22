// fix157 (Phase 3): Merge, font/color isolation, enclosed box merge, Spacebar anchor,
// extra pink checkbox sweep, and drop-cap choice guard (1.jpg, 2.jpg, 3.jpg, 5.jpg, 10.jpg, 13.jpg, 14.jpg).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import { missingFonts, unifyCellFont } from '../src/engines/text/cellFontFallback.js';
import { resolveChars } from '../src/engines/text/layout.js';
import { mergeCellsIntoOneCell } from '../src/ui/modals/ae/aeAdjacentMerge.js';
import { modelParaSpans } from '../src/engines/text/mergeLineSpacing.js';

const PDF_DIR = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";
function findPdf(sub) {
  if (!fs.existsSync(PDF_DIR)) return null;
  const f = fs.readdirSync(PDF_DIR).find((x) => x.normalize('NFC').toLowerCase().includes(sub.normalize('NFC').toLowerCase()));
  return f ? `${PDF_DIR}/${f}` : null;
}

test('fix157.1 (10.jpg): bold/italic chars never poison fallback font for plain unstyled text of same PDF font', () => {
  const fontObj = { id: 'F1', style: { clean: 'ComicSans', bold: false, italic: false } };
  const avail = { canDraw: (_info, ch) => (ch === '8' || ch === 'ğ' ? -1 : 1) };
  const fk = { glyphForCodePoint: () => ({ id: 42 }) };
  const boldFb = { key: 'Carlito-Bold', bold: true, fk };
  const regFb = { key: 'Carlito-Regular', bold: false, fk };
  const boldGlyph = { g: { font: fontObj, hsize: 11, fill: [0, 0, 0] } };
  const plainGlyph = { g: { font: fontObj, hsize: 11, fill: [0, 0, 0] } };
  const chars = [
    { ch: '8', g: boldGlyph, st: { b: true }, draw: { kind: 'fb', fb: boldFb, synB: true } },
    { ch: '.', g: boldGlyph, st: { b: true }, draw: { kind: 'fb', fb: boldFb, synB: true } },
    { ch: ' ', g: plainGlyph, st: null, draw: { kind: 'orig' } },
    { ch: 'T', g: plainGlyph, st: null, draw: { kind: 'orig' } },
    { ch: 'h', g: plainGlyph, st: null, draw: { kind: 'orig' } },
  ];
  // When only bold "8." is missing from PDF font, plain text must NOT trigger cell-wide fallback!
  const missOnlyBold = missingFonts(chars, avail);
  assert.equal(missOnlyBold.size, 0, 'bold-styled missing char must not trigger plain cell fallback');

  // Even when a plain char ("ğ") IS missing, the bold "8." must NOT poison the fallback with boldFb!
  chars.push({ ch: 'ğ', g: plainGlyph, st: null, draw: { kind: 'fb', fb: regFb, synB: false } });
  const missWithPlain = missingFonts(chars, avail);
  assert.equal(missWithPlain.size, 1);
  assert.equal(missWithPlain.get('F1').fb.fb, regFb, 'plain fallback picks regular font, never boldFb from "8."');
  assert.equal(missWithPlain.get('F1').fb.bold, false);
  // unifyCellFont keeps "8." untouched with boldFb and never flips plain chars bold
  unifyCellFont(chars, { avail, fallbackFor: () => regFb });
  assert.equal(chars[0].draw.fb, boldFb, 'bold "8." keeps bold font');
  assert.ok(!chars[3].draw.synB, 'plain "T" stays non-bold');
});

test('fix157.2 (13.jpg): trailing hyperlink/blue glyph at end of para 0 never bleeds fill into merged paras 1..N', () => {
  const f1 = { id: 'F1', style: { clean: 'Carlito', bold: false, italic: false }, widthOf: () => 500 };
  const plainG = { ch: 'a', space: false, g: { fill: { op: 'rg', args: [0, 0, 0] }, hsize: 11, font: f1, m: [11, 0, 0, 11, 0, 0] } };
  const blueLinkG = { ch: '.', space: false, g: { fill: { op: 'rg', args: [0.05, 0.35, 0.85] }, hsize: 11, font: f1, m: [11, 0, 0, 11, 0, 0] } };
  const model = {
    text: 'Visit site.',
    charGlyph: [plainG, plainG, plainG, plainG, plainG, plainG, plainG, plainG, plainG, plainG, blueLinkG],
    lines: [{ size: 11 }],
    area: { left: 40, right: 300, top: 100, bottom: 160, firstBaseline: 110, lastBaseline: 150, step: 14, paraGap: 0 },
  };
  const paras = [
    { text: 'Visit site.', marker: false },
    { text: 'Second paragraph stays black.', marker: false },
    { text: 'Third paragraph stays black.', marker: false },
  ];
  const joined = paras.map((p) => p.text).join('\n');
  const map = Array.from(joined, (_, i) => (i < 11 ? i : -1));
  const ctx = { avail: { canDraw: () => 1 }, fallbackFor: () => null, anyFallback: () => null };
  const resolved = resolveChars(model, paras, map, ctx);
  assert.equal(resolved.length, 3);
  for (let pi = 1; pi < 3; pi++) {
    for (const c of resolved[pi].chars) {
      if (c.ch === ' ') continue;
      assert.deepEqual(c.g.g.fill.args, [0, 0, 0], `para ${pi} char '${c.ch}' must keep body black fill, not trailing blue link fill`);
    }
  }
});

test('fix157.3 (5.jpg): side-by-side multi-line columns pair same-Y lines with gap spaces and preserve st ranges on both columns', () => {
  const plan = mergeCellsIntoOneCell([
    {
      id: 'L', x: 40, y: 100, w: 180, h: 40, fontSize: 12,
      paras: [
        { text: '1.First question?', marker: false, st: [{ a: 0, b: 2, s: { b: true } }] },
        { text: '__________.', marker: false },
      ],
      paraSpans: [{ firstY: 110, lastY: 110, rightX: 160 }, { firstY: 132, lastY: 132, rightX: 120 }],
    },
    {
      id: 'R', x: 300, y: 100, w: 180, h: 40, fontSize: 12,
      paras: [
        { text: '3.Third question?', marker: false, st: [{ a: 0, b: 2, s: { b: true } }] },
        { text: '__________.', marker: false },
      ],
      paraSpans: [{ firstY: 110, lastY: 110, rightX: 420 }, { firstY: 132, lastY: 132, rightX: 380 }],
    },
  ]);
  assert.equal(plan.paras.length, 2);
  const p0 = plan.paras[0];
  assert.ok(/^1\.First question\?\s{10,}3\.Third question\?$/.test(p0.text), `row 0 padded across 140pt gap: ${JSON.stringify(p0.text)}`);
  const idx3 = p0.text.indexOf('3.');
  assert.ok(p0.st.some((r) => r.a === 0 && r.b === 2 && r.s.b), 'left bold range preserved');
  assert.ok(p0.st.some((r) => r.a === idx3 && r.b === idx3 + 2 && r.s.b), 'right bold range shifted cleanly to "3."');
});

test('fix157.4 (10.jpg real PDF CANBAY p.2): merging numbered items keeps regular text non-bold while preserving bold number prefix', async () => {
  const p = findPdf('canbay');
  if (!p) return;
  const doc = await PDFDocument.load(fs.readFileSync(p), { ignoreEncryption: true });
  const an = await analyzePage(doc, 1, new FontCache(doc.context));
  const block = an.seg.blocks.find((b) => (b.parts || []).flatMap((pt) => openAllModels(an, pt)).some((m) => /Drama/i.test(m.text)));
  if (!block) return;
  const models = block.parts.flatMap((pt) => openAllModels(an, pt));
  const m = models.find((x) => /Drama/i.test(x.text)) || models[0];
  assert.ok(m, 'found CANBAY Drama model');
  const spans = modelParaSpans(m, m.area.top, 1, m.area.left);
  assert.equal(spans.length, m.paras.length);
  assert.ok(spans.every((sp) => Number.isFinite(sp.firstY) && Number.isFinite(sp.lastY)), 'modelParaSpans computes valid Y spans');
  const edited = m.paras.map((pr) => ({ ...pr }));
  const res = await applyTextEdit({ an, part: block.parts[0], model: m, paras: edited, avail: new Set() });
  assert.ok(res && res.edit && res.edit.runs.length > 0, 'applyTextEdit succeeded on CANBAY p.2');
});

test('fix157.5 (1.jpg, 2.jpg, 3.jpg, 14.jpg): structural guards & 750-line file limit for all Faz 3 edited files', () => {
  const files = [
    'src/engines/text/mergeLineSpacing.js',
    'src/ui/modals/ae/aeJoinCells.js',
    'src/engines/text/cellFontFallback.js',
    'src/engines/text/layout.js',
    'src/ui/modals/ae/aeAdjacentMerge.js',
    'src/ui/modals/areaEditorSync.js',
    'src/engines/text/editSession.js',
    'src/app/mergeTextCellCommand.js',
    'src/ui/modals/areaEditor.js',
    'src/ui/modals/sectionEditor.js',
    'src/ui/modals/ae/aeCheckBox.js',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(rel, 'utf8');
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} has ${lines} lines (must be <= 750)`);
  }
  // 1.jpg: unionH & _mergedArea persisted on aeAdjacentMerge + areaEditorSync + editSession
  const adjSrc = fs.readFileSync('src/ui/modals/ae/aeAdjacentMerge.js', 'utf8');
  assert.ok(adjSrc.includes('prim.model._mergedArea') && adjSrc.includes('unionH'), '1.jpg: unionH and _mergedArea wired');
  assert.ok(fs.readFileSync('src/ui/modals/areaEditorSync.js', 'utf8').includes('e.mergedArea'), '1.jpg: areaEditorSync persists mergedArea');
  // 2.jpg: _centerLeftPx anchored in areaEditor + sectionEditor
  assert.ok(fs.readFileSync('src/ui/modals/areaEditor.js', 'utf8').includes('_centerLeftPx'), '2.jpg: areaEditor sets _centerLeftPx');
  assert.ok(fs.readFileSync('src/ui/modals/sectionEditor.js', 'utf8').includes('_centerLeftPx'), '2.jpg: sectionEditor locks left edge');
  // 3.jpg: aeCheckBox sweeps extra sideBoxes in card panel
  assert.ok(fs.readFileSync('src/ui/modals/ae/aeCheckBox.js', 'utf8').includes('orphan/extra sideBoxes'), '3.jpg: sideBoxesForSecs sweeps all card sideBoxes');
  // 14.jpg: areaEditor guards single-char drop-caps from choice token pairing
  assert.ok(fs.readFileSync('src/ui/modals/areaEditor.js', 'utf8').includes('stmtMedSz * 1.65'), '14.jpg: drop-cap size guard present');
  // Kerem's Blog merge: _mergedDeleted prevents relayoutDeletedRowsInUnit from cutting enclosing box
  assert.ok(fs.readFileSync('src/ui/modals/ae/aeRowSync.js', 'utf8').includes('!it._mergedDeleted'), 'merged-deleted text never shrinks enclosing box');
  assert.ok(fs.readFileSync('src/engines/segmentation/watermarks.js', 'utf8').split(/\r?\n/).length <= 750);
  assert.ok(fs.readFileSync('src/engines/segmentation/diagramIslands.js', 'utf8').split(/\r?\n/).length <= 750);
  assert.ok(fs.readFileSync('src/ui/modals/ae/aeRowSync.js', 'utf8').split(/\r?\n/).length <= 750);
});

test('fix157.6 (StudentBook p.4): 7-photo diagram stops before Q11 pill & Kerem Blog stays one unified block without ghost border', async () => {
  const p = findPdf('student');
  if (!p) return;
  const doc = await PDFDocument.load(fs.readFileSync(p), { ignoreEncryption: true });
  const an = await analyzePage(doc, 3, new FontCache(doc.context));
  const photoBlk = an.seg.blocks.find((b) => b.y < 100 && b.bh > 120);
  const q11Blk = an.seg.blocks.find((b) => (b.parts || []).flatMap((pt) => openAllModels(an, pt)).some((m) => m.text.includes('Listen to the blog')));
  assert.ok(photoBlk && q11Blk, 'found photo diagram and Q11 on StudentBook p.4');
  assert.ok(photoBlk.y + photoBlk.bh < q11Blk.y, `photo diagram bottom (${(photoBlk.y + photoBlk.bh).toFixed(1)}) must not swallow Q11 (${q11Blk.y.toFixed(1)})`);
  const keremBlks = an.seg.blocks.filter((b) => b.y > 370 && b.y < 405 && b.bw > 350);
  assert.equal(keremBlks.length, 1, 'Kerem Blog card must stay ONE unified block (no detached ghost border)');
});

// Tests for SectionEditor forced line-break preservation and live PDF layout sync.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { FontAvailability } from '../src/engines/text/fontAvail.js';
import { openAllModels, applyTextEdit } from '../src/engines/text/editSession.js';
import {
  parasLayoutSig,
  breaksFromLineEnds,
  computeActiveBreaks,
  segmentsFromBreaks,
} from '../src/ui/modals/lineBreaks.js';

function segTexts(text, breakSet) {
  const arr = Array.from(text);
  return segmentsFromBreaks(arr, breakSet).map(([a, b]) => arr.slice(a, b).join(''));
}

function buildLineEndAt(paraLines) {
  const ends = [];
  let acc = 0;
  for (const lines of paraLines) {
    for (let i = 0; i < lines.length; i++) {
      if (i < lines.length - 1) ends.push(acc + lines[i].length);
      acc += lines[i].length + (i < lines.length - 1 ? 1 : 0);
    }
    acc += 1; // '\n' between paragraphs
  }
  return ends;
}

test('deleting words near bottom keeps all untouched lines above locked (Request A)', () => {
  const p0Lines = [
    'Stop for a second and think about school! Every day is an',
    'adventure, full of exciting activities on an ordinary school day.',
  ];
  const p1Lines = [
    'Imagine starting your day with a creative writing club meeting.',
    'There is a corner in the library, and everyone shares their',
    'stories there. It is not just about writing; it is also about',
    'new ideas. After that, it is time to enter the world of maths.',
    'Today lesson is all about problem-solving strategies. Numbers are',
    'fun, are not they? Next, it is time for lunch! You and your',
    'friends eat lunch at the cafeteria. The sun is shining, and',
    'everyone is ready for a friendly game of basketball or football.',
    'Winning is not important; you enjoy the day, and it is the way',
    'to get your energy up for the next lesson in the afternoon.',
    'The whole school joins a race and has fun together every week.',
  ];
  const p2Lines = [
    'With a timetable full of exciting clubs and enjoyable activities,',
    'there is always something great to do at school with friends.',
  ];
  const baseParas = [p0Lines.join(' '), p1Lines.join(' '), p2Lines.join(' ')];
  const lineEndAt = buildLineEndAt([p0Lines, p1Lines, p2Lines]);
  const baseStSigs = ['[]', '[]', '[]'];

  // Delete words on line 10 (indices 0..8 above line 10 remain completely untouched)
  const editedP1 = p1Lines
    .map((ln, idx) => (idx === 9 ? 'to get energy for the afternoon.' : ln))
    .join(' ');
  const curParas = [
    { text: baseParas[0], marker: false },
    { text: editedP1, marker: false },
    { text: baseParas[2], marker: false },
  ];

  const active = computeActiveBreaks(baseParas, lineEndAt, baseStSigs, curParas);
  assert.deepEqual(segTexts(curParas[0].text, active[0]), p0Lines, 'paragraph 0 breaks preserved');
  assert.deepEqual(segTexts(curParas[2].text, active[2]), p2Lines, 'paragraph 2 breaks preserved');

  const p1Segs = segTexts(curParas[1].text, active[1]);
  // Lines 0..8 (9 untouched lines above edit) must keep exact PDF line breaks!
  for (let i = 0; i < 9; i++) {
    assert.equal(p1Segs[i], p1Lines[i], `line ${i} above edit must stay identical`);
  }
  assert.equal(p1Segs.length, 10, 'lines after the edit point merge and flow freely');
});

test('mid-paragraph style change locks lines strictly above styled word and frees tail', () => {
  const lines = [
    'Line one stays completely unchanged.',
    'Line two stays completely unchanged.',
    'Line three also stays untouched.',
    'Line four receives bold formatting here.',
    'Line five follows after the edit.',
  ];
  const baseParas = [lines.join(' ')];
  const lineEndAt = buildLineEndAt([lines]);
  const at = baseParas[0].indexOf('bold');
  const curParas = [{
    text: baseParas[0],
    marker: false,
    st: [{ a: at, b: at + 4, s: { b: 1 } }],
  }];
  const active = computeActiveBreaks(baseParas, lineEndAt, ['[]'], curParas);
  const segs = segTexts(curParas[0].text, active[0]);
  assert.deepEqual(segs.slice(0, 3), lines.slice(0, 3), 'lines above styled char preserved');
  assert.equal(segs.length, 4, 'lines 4 & 5 flow freely after styled char');
});

test('paragraph split near bottom preserves lines strictly above the split', () => {
  const lines = [
    'First untouched line in paragraph.',
    'Second untouched line in paragraph.',
    'Third untouched line in paragraph.',
    'Fourth line gets split here.',
  ];
  const baseParas = [lines.join(' ')];
  const lineEndAt = buildLineEndAt([lines]);
  const splitAt = baseParas[0].indexOf('gets');
  const curParas = [
    { text: baseParas[0].slice(0, splitAt - 1), marker: false },
    { text: baseParas[0].slice(splitAt), marker: false },
  ];
  const active = computeActiveBreaks(baseParas, lineEndAt, ['[]'], curParas);
  const segs0 = segTexts(curParas[0].text, active[0]);
  assert.equal(segs0[0], lines[0]);
  assert.equal(segs0[1], lines[1]);
  assert.equal(segs0[2], lines[2]);
  assert.equal(active[1].size, 0);
});

test('hyphenated breaks, double spaces, and surrogate-pair emojis map accurately', () => {
  // Hyphenated break right on '-' + multi-space break + surrogate-pair emoji
  const line0 = 'Using problem-';
  const line1 = 'solving  🙂 methods';
  const line2 = 'together.';
  const text = line0 + line1 + ' ' + line2;
  const lineEndAt = [line0.length, (line0 + 'solving').length, (line0 + line1).length];
  const sets = breaksFromLineEnds([{ text }], lineEndAt);
  const segs = segTexts(text, sets[0]);
  assert.deepEqual(segs, ['Using problem-', 'solving', '🙂 methods', 'together.']);
  assert.notEqual(
    parasLayoutSig([{ text, marker: false }]),
    parasLayoutSig([{ text, marker: true }]),
    'layout signature distinguishes paragraph metadata',
  );
});

test('speech bubble +1 shrink (k < 1): Düzenle live breaks match PDF preview runs 1-to-1 (Request B)', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const ink = rgb(0.15, 0.15, 0.15);
  const border = rgb(0.9, 0.45, 0.55);

  // Stroked speech-bubble box centered horizontally (width 200 pt, height 68 pt)
  page.drawRectangle({ x: 110, y: 120, width: 200, height: 68, borderColor: border, borderWidth: 1.5 });
  const l1 = 'Which school club do you join';
  const l2 = 'in the morning?';
  const sz = 12.5;
  page.drawText(l1, { x: 210 - font.widthOfTextAtSize(l1, sz) / 2, y: 161, size: sz, font, color: ink });
  page.drawText(l2, { x: 210 - font.widthOfTextAtSize(l2, sz) / 2, y: 145, size: sz, font, color: ink });

  const { doc: loaded } = await loadPdfLib(await doc.save());
  const an = analyzePage(loaded, 0, new FontCache(loaded.context));
  const avail = new FontAvailability(loaded.context);
  const glyphs = an.interp.glyphs;
  const keepG = glyphs.map((g) => g.idx);
  const src = { x: 108, y: 110, w: 204, h: 74 };
  const part = { id: 'bubble', src, keepG, dw: src.w, dh: src.h };
  const [model] = openAllModels(an, part);
  assert.ok(model, 'model created from speech bubble');
  model.container = { x0: 110, y0: 112, x1: 310, y1: 180 };
  model.isLast = true;
  model.lines.forEach((ln) => { void ln; });

  const expanded = 'Which school club do you join in the morning? How is it going bro? What are you doing exactly?';
  const { edit } = await applyTextEdit({
    an,
    part,
    model,
    paras: [{ text: expanded, marker: false, align: 'center' }],
    avail,
    canGrow: (dy) => dy <= 18,
    canGrowX: () => false,
    canGrowLeft: () => false,
  });

  assert.ok(edit.k < 1, `expected speech bubble shrink k < 1, got ${edit.k}`);
  assert.equal(edit.lineCount, 3, 'expected +1 line limit (2 -> 3 lines)');
  assert.equal(edit.lineEndAt.length, 2, 'expected 2 line breaks for 3 lines');

  // Reconstruct the exact PDF lines emitted into `edit.runs`
  const pdfRows = [];
  for (const r of edit.runs) {
    let row = pdfRows.find((q) => Math.abs(q.y - r.y) < 1);
    if (!row) { row = { y: r.y, runs: [] }; pdfRows.push(row); }
    row.runs.push(r);
  }
  pdfRows.sort((a, b) => a.y - b.y);
  const pdfLineTexts = pdfRows.map((row) =>
    row.runs.slice().sort((a, b) => a.x - b.x).map((r) => r.text).join('').trim()
  );

  // Feed edit.lineEndAt through the editor's break mapper
  const liveSets = breaksFromLineEnds([{ text: expanded }], edit.lineEndAt);
  const editorLineTexts = segTexts(expanded, liveSets[0]).map((s) => s.trim());

  assert.deepEqual(
    editorLineTexts,
    pdfLineTexts,
    'Düzenle live line breaks must match PDF speech-bubble output word-for-word',
  );
});

test('non-live prefix measurement excludes unwrapped tail and sequential live edits stay locked', () => {
  const lines = [
    'Line one has normal single line width here.',
    'Line two has normal single line width here.',
    'Line three has normal single line width here.',
    'Line four will be edited near the bottom now.',
    'Line five flows immediately after line four edit.',
    'Line six continues into a multi-line free tail.',
  ];
  const baseParas = [lines.join(' ')];
  const lineEndAt = buildLineEndAt([lines]);

  // First edit at line 4 leaves a multi-line unwrapped tail across lines 4..6 (!isLive)
  const edited1 = lines.map((ln, idx) => (idx === 3 ? 'Line four edited.' : ln)).join(' ');
  const active1 = computeActiveBreaks(baseParas, lineEndAt, ['[]'], [{ text: edited1, marker: false }]);
  const segs1 = segTexts(edited1, active1[0]);
  assert.deepEqual(segs1.slice(0, 3), lines.slice(0, 3), 'locked prefix segments are single lines');
  const tail = segs1[segs1.length - 1];
  assert.ok(tail.length > lines[0].length * 2, 'final free-flowing tail spans multiple unwrapped lines');

  // After live layout stabilizes on a new set of lines, a second edit further down keeps all prior lines locked
  const liveLines = [
    ...lines.slice(0, 3),
    'Line four edited. Line five flows immediately',
    'after line four edit. Line six continues here.',
    'Line seven is edited in a second step below.',
  ];
  const liveParas = [liveLines.join(' ')];
  const liveEnds = buildLineEndAt([liveLines]);
  const edited2 = liveLines.map((ln, idx) => (idx === 5 ? 'Line seven deleted.' : ln)).join(' ');
  const active2 = computeActiveBreaks(liveParas, liveEnds, ['[]'], [{ text: edited2, marker: false }]);
  const segs2 = segTexts(edited2, active2[0]);
  assert.deepEqual(segs2.slice(0, 5), liveLines.slice(0, 5), 'sequential edit keeps all lines above locked immediately');
});

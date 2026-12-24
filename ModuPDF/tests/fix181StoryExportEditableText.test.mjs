import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { Session } from '../src/core/session.js';
import { buildOutput } from '../src/engines/export/exporter.js';
import { origSig } from '../src/engines/text/origText.js';
import { decodePDFRawStream, PDFRawStream } from '../vendor/pdf-lib.esm.min.js';

async function makeSamplePdfBytes(text = 'Hello Story Export') {
  const d = await PDFDocument.create({ updateMetadata: false });
  const pg = d.addPage([400, 300]);
  const f = await d.embedFont(StandardFonts.Helvetica);
  pg.drawText(text, { x: 50, y: 200, size: 16, font: f, color: rgb(0.1, 0.1, 0.1) });
  return d.save({ useObjectStreams: false });
}

function makeFakeStoryBlock(an, { x = 50, y = 84, bw = 160, bh = 24, text = 'Hello Story Export', withOrigPdf = true, moveTo = null } = {}) {
  const glyphs = (an.interp?.glyphs || []).filter((g) => g && !g.space && g.idx != null);
  const ins = {
    type: 'text',
    paras: [{ text }],
    size: 16,
    font: 'Carlito-Regular.ttf',
    color: [26, 26, 26],
    align: 'left',
    lineStep: 19,
    maxW: 0,
    charSpacing: 0,
    box: null,
  };
  ins.orig = {
    sig: origSig(ins),
    // Deliberately bogus huge outline path to prove exporter never emits origPdfOps
    runs: [{ fill: '#ff0000', rule: 'nonzero', d: 'M0 0 L10 0 L10 10 L0 10 Z M20 20 L30 20 L30 30 L20 30 Z' }],
  };
  if (withOrigPdf) {
    ins.origPdf = { srcIndex: 0, glyphs: glyphs.map((g) => g.idx), x, y, bw, bh, rot: 0 };
  }
  return {
    id: 'b-story-1',
    kind: 'inserted',
    x: moveTo ? moveTo.x : x,
    y: moveTo ? moveTo.y : y,
    s: moveTo && moveTo.s ? moveTo.s : 1,
    bw,
    bh,
    rot: 0,
    parts: [],
    free: true,
    _storyText: true,
    inserted: ins,
  };
}

function allStreamText(doc) {
  let out = '';
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const sub = obj.dict.get(doc.context.obj('Subtype'));
      if (sub && String(sub) === '/Image') continue;
      try { out += new TextDecoder('latin1').decode(decodePDFRawStream(obj).decode()) + '\n'; } catch { /* ignore */ }
    }
  }
  return out;
}

test('fix181.1: unedited Story text with origPdf exports as real editable PDF BT/ET text (original font preserved, zero dead outlines)', async () => {
  const bytes = await makeSamplePdfBytes('Original Editable Line');
  const s = await Session.open(bytes, 'test.pdf');
  const pg = s.pages[0];
  const an = s.analysis(0);
  pg._storyConverted = true;
  pg.erase = [{ x: 0, y: 0, w: pg.w, h: pg.h, storyBaseWipe: true }];
  pg.blocks = [makeFakeStoryBlock(an, { text: 'Original Editable Line', withOrigPdf: true })];
  pg.initial = { blocks: [] }; // force recomposition

  const outBytes = await buildOutput(s, { skipUntouchedStory: false });
  const outDoc = await PDFDocument.load(outBytes);
  const raw = allStreamText(outDoc);
  assert.match(raw, /\/PFT1 Do/, 'unedited Story text uses filtered original PDF Form XObject');
  assert.doesNotMatch(raw, /20 20 m 30 20 l 30 30 l 20 30 l h f/, 'dead origPdfOps vector outline must NEVER be emitted');

  const s2 = await Session.open(outBytes, 'out.pdf');
  const an2 = s2.analysis(0);
  const text = (an2.seg?.textAtoms || []).map((l) => l.text).join(' ');
  assert.ok(text.includes('Original Editable Line'), `re-opened PDF must preserve editable text, got: "${text}"`);
});

test('fix181.2: moved unedited Story text with origPdf shifts real PDF text coordinates and stays editable', async () => {
  const bytes = await makeSamplePdfBytes('Moved Story Line');
  const s = await Session.open(bytes, 'test.pdf');
  const pg = s.pages[0];
  const an = s.analysis(0);
  const origLeft = an.seg.textAtoms[0].b.x0;
  pg._storyConverted = true;
  pg.erase = [{ x: 0, y: 0, w: pg.w, h: pg.h, storyBaseWipe: true }];
  pg.blocks = [makeFakeStoryBlock(an, { text: 'Moved Story Line', withOrigPdf: true, moveTo: { x: 110, y: 84, s: 1 } })];
  pg.initial = { blocks: [] };

  const outBytes = await buildOutput(s, { skipUntouchedStory: false });
  const s2 = await Session.open(outBytes, 'out.pdf');
  const an2 = s2.analysis(0);
  assert.ok(an2.seg.textAtoms.length >= 1, 'moved text remains real textAtom');
  const newLeft = an2.seg.textAtoms[0].b.x0;
  assert.ok(Math.abs((newLeft - origLeft) - 60) < 2, `expected +60pt shift, got delta=${newLeft - origLeft}`);
  assert.ok(an2.seg.textAtoms[0].text.includes('Moved Story Line'));
});

test('fix181.3: legacy unedited Story text without origPdf falls back to embedded TrueType BT/ET text (never dead outlines)', async () => {
  const bytes = await makeSamplePdfBytes('Legacy Story Line');
  const s = await Session.open(bytes, 'test.pdf');
  const pg = s.pages[0];
  const an = s.analysis(0);
  pg._storyConverted = true;
  pg.erase = [{ x: 0, y: 0, w: pg.w, h: pg.h, storyBaseWipe: true }];
  pg.blocks = [makeFakeStoryBlock(an, { text: 'Legacy Story Line', withOrigPdf: false })];
  pg.initial = { blocks: [] };

  const outBytes = await buildOutput(s, { skipUntouchedStory: false });
  const outDoc = await PDFDocument.load(outBytes);
  const raw = allStreamText(outDoc);
  assert.doesNotMatch(raw, /20 20 m 30 20 l 30 30 l 20 30 l h f/, 'dead origPdfOps vector outline must NEVER be emitted');
  assert.match(raw, /\bBT\b/, 'legacy fallback must emit real BT/ET text');

  const s2 = await Session.open(outBytes, 'out.pdf');
  const an2 = s2.analysis(0);
  const text = (an2.seg?.textAtoms || []).map((l) => l.text).join(' ');
  assert.ok(text.includes('Legacy Story Line'), `legacy fallback must stay editable on re-open, got: "${text}"`);
});

test('fix181.4: modified files stay <= 750 lines', () => {
  for (const f of [
    'src/engines/export/insertedText.js',
    'src/engines/export/exporter.js',
    'src/engines/story/storyTextEntries.js',
  ]) {
    const n = fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
    assert.ok(n <= 750, `${f} exceeded 750 lines (${n})`);
  }
});

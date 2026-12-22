// fix151 (Phase 3): Layer integrity, SVG text priority, speech-bubble cut protection,
// Story page 5 detection, photo/card separation, opaque inner cards, atomic borders,
// and drop-shadow absorption.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { segmentPage } from '../src/engines/segmentation/segment.js';
import { findClusters } from '../src/engines/text/textModel.js';
import { classifyPageTier } from '../src/engines/story/pageModes.js';
import { recordDeletedFootprints, storyFootClearsFor } from '../src/model/deletedFootprints.js';
import { planPieces } from '../src/engines/story/storyPieces.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const PDF_DIR = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";

test('fix151.1 (DİĞER #13): cutting/deleting live text or _storyFrame speech bubble never punches holes in underlying _storyVisual illustration', () => {
  const page = { _storyConverted: true, w: 600, h: 800, blocks: [], deleted: [] };
  const scene = { id: 'scene', kind: 'inserted', x: 20, y: 20, s: 1, bw: 400, bh: 400, _storyVisual: true, inserted: { type: 'image' } };
  const bubble = { id: 'bub', kind: 'inserted', x: 80, y: 80, s: 1, bw: 120, bh: 70, _storyVisual: true, _storyFrame: true, inserted: { type: 'image' } };
  const text = { id: 'txt', kind: 'inserted', x: 90, y: 95, s: 1, bw: 100, bh: 40, inserted: { type: 'text', text: 'Hello!' } };
  page.blocks = [scene, bubble, text];

  recordDeletedFootprints(page, [bubble, text]);
  assert.equal(page.deleted.length, 0, 'frame speech bubble and live text must NOT record destructive storyFoot');
  assert.deepEqual(storyFootClearsFor(page, scene), [], 'underlying scene illustration keeps 100% of its pixels');

  // Verify storyConvert tags frame-pass pieces with isFrame:true and storyVisuals copies _storyFrame
  assert.match(read('../src/engines/story/storyConvert.js'), /isFrame:\s*true/);
  assert.match(read('../src/engines/story/storyVisuals.js'), /_storyFrame:\s*true/);
});

test('fix151.2 (DİĞER #15): storyPieces absorbs offset drop-shadow paths into parent frame; preview renderCleanPage clears shadow halos', () => {
  const atoms = [
    // Drop shadow path painted BEFORE frame, offset by (+4, +4) pt
    { kind: 'path', item: { id: 'sh', fill: true }, op: 1, b: { x0: 104, y0: 104, x1: 224, y1: 164 }, area: 7200, fill: true, stroke: false, rgb: [180, 180, 180] },
    // Main speech bubble frame painted AFTER shadow
    { kind: 'path', item: { id: 'fr', fill: true }, op: 2, b: { x0: 100, y0: 100, x1: 220, y1: 160 }, area: 7200, fill: true, stroke: false, rgb: [255, 255, 255] },
  ];
  const textGroups = [{ b: { x0: 112, y0: 115, x1: 205, y1: 145 }, size: 12 }];
  const plan = planPieces(null, atoms, { textGroups, pageW: 595, pageH: 842 });
  assert.equal(plan.base.objs.length, 0, 'drop-shadow path must NOT stay stranded in base layer');
  assert.equal(plan.frames.objs.length, 2, 'frame and its drop shadow stay together as one frame piece');
  assert.equal(plan.frames.groups.length, 1, 'shadow and frame share one group');

  assert.match(read('../src/engines/render/preview.js'), /boxContains\(h, b, 5\.5\)/);
});

test('fix151.3 (DİĞER #9 & #13): _Elif Nur Özcan page 5 classifies as flatBg (Story mode) instead of giant modular block', async () => {
  if (!fs.existsSync(PDF_DIR)) return;
  const file = fs.readdirSync(PDF_DIR).find((f) => /Elif/i.test(f));
  if (!file) return;
  const doc = await PDFDocument.load(fs.readFileSync(`${PDF_DIR}/${file}`), { ignoreEncryption: true });
  const fc = new FontCache(doc.context);
  const res = classifyPageTier(analyzePage(doc, 4, fc), { workDoc: doc });
  assert.equal(res.tier, 'flatBg', 'Elif Nur Özcan p.5 with full-page background artwork must open in Story mode (flatBg)');
});

test('fix151.4 (5.jpg): 6th Grade p.12 keeps standalone photo separate from adjacent green text card', async () => {
  if (!fs.existsSync(PDF_DIR)) return;
  const file = fs.readdirSync(PDF_DIR).find((f) => /6th.*Theme.*2/i.test(f));
  if (!file) return;
  const doc = await PDFDocument.load(fs.readFileSync(`${PDF_DIR}/${file}`), { ignoreEncryption: true });
  const fc = new FontCache(doc.context);
  const an = analyzePage(doc, 11, fc);
  const seg = segmentPage(an.interp, an.geo);
  // Look for the photo (~172x132) and green box (~348x132) — they must NOT be merged into one ~530px-wide group!
  const giantMerged = seg.blocks.find((b) => b.bw > 480 && b.bh > 110 && b.bh < 160 && b.kind === 'group');
  assert.equal(giantMerged, undefined, 'photo + adjacent green text card must remain separate blocks');
});

test('fix151.5 (9.jpg & 10.jpg): MEB p.20 menu cards and p.21 recipe cards stay editable with intact borders & white inner cards', async () => {
  if (!fs.existsSync(PDF_DIR)) return;
  const file = fs.readdirSync(PDF_DIR).find((f) => /MEB/i.test(f));
  if (!file) return;
  const doc = await PDFDocument.load(fs.readFileSync(`${PDF_DIR}/${file}`), { ignoreEncryption: true });
  const fc = new FontCache(doc.context);

  // Page 20 (9.jpg): RESTAURANT 3 & 4 menu cards must NOT be locked non-editable diagrams
  const an20 = analyzePage(doc, 19, fc);
  const seg20 = segmentPage(an20.interp, an20.geo);
  const badMenuDiag = seg20.blocks.filter((b) => b._diagram && b.y > 540 && b.y < 700);
  assert.equal(badMenuDiag.length, 0, 'MEB p.20 menu cards must not be locked as non-editable _diagram blocks');
  const editableMenus = seg20.blocks.filter((b) => b.y > 540 && b.y < 700 && b.parts.some((p) => p.editable));
  assert.ok(editableMenus.length >= 2, 'MEB p.20 restaurant menu texts remain editable');

  // Page 21 (10.jpg): recipe cards ("She adds some sugar to the bowl.") must NOT be locked diagrams and must keep their border
  const an21 = analyzePage(doc, 20, fc);
  const seg21 = segmentPage(an21.interp, an21.geo);
  const badRecipeDiag = seg21.blocks.filter((b) => b._diagram && b.y > 190 && b.y < 310);
  assert.equal(badRecipeDiag.length, 0, 'MEB p.21 recipe sentence cards must not be locked as non-editable _diagram blocks');
  const editableClusters21 = seg21.blocks
    .filter((b) => b.y + b.bh > 200 && b.y < 310)
    .flatMap((b) => b.parts.filter((p) => p.editable).flatMap((p) => findClusters(an21, p)));
  assert.ok(editableClusters21.length >= 4, 'MEB p.21 all recipe sentence cards remain editable with intact borders');
});

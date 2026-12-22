// fix155 (Phase 1): Universal geometric rules & regex cleanup:
// - Standard heavy/black fonts (Aptos-Black, etc.) are editable text, not decor (DİĞER #2)
// - Multi-curve / implicit-close rounded rectangles get roundR > 0 (6. Sınıf p.1 11.jpg, MEB p.1)
// - Overlapping opaque group parts coalesce (MEB p.21 7.jpg, 6. Sınıf p.2 12.jpg)
// - Wide white section containers stay behind as outer frames (School_Rules p.1 15.jpg)
// - Short badges inside diagrams stay attached to their squares (StudentBook p.4 4.jpg)
// - Unmatched multi-row column pairs never trigger broken half-table mode (6. Sınıf p.2 12.jpg)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { isDecorativeFont } from '../src/engines/segmentation/atoms.js';
import { findClusters } from '../src/engines/text/textModel.js';

const PDF_DIR = "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER";
function findPdf(sub) {
  if (!fs.existsSync(PDF_DIR)) return null;
  const f = fs.readdirSync(PDF_DIR).find((x) => x.normalize('NFC').toLowerCase().includes(sub.normalize('NFC').toLowerCase()));
  return f ? `${PDF_DIR}/${f}` : null;
}
async function loadAnalysis(sub, pageIndex) {
  const p = findPdf(sub);
  if (!p) return null;
  const doc = await PDFDocument.load(fs.readFileSync(p), { ignoreEncryption: true });
  return analyzePage(doc, pageIndex, new FontCache(doc.context));
}

test('fix155.1: isDecorativeFont never locks standard Black/Display fonts; keeps Braille & unmapped Type3 decor', () => {
  assert.equal(isDecorativeFont({ style: { clean: 'Aptos-Black', italic: false } }, 16), false);
  assert.equal(isDecorativeFont({ style: { clean: 'Montserrat-Heavy', italic: false } }, 24), false);
  assert.equal(isDecorativeFont({ isBraille: () => true, style: { clean: 'Braille', italic: false } }, 12), true);
  assert.equal(isDecorativeFont({ isType3: true, hasToUnicode: false }, 12), true);
  assert.equal(isDecorativeFont({ isType3: true, hasToUnicode: true }, 12), false);
});

test('fix155.2 (MEB p.1 & p.21): cover texts are editable and p.21 flowchart has zero overlapping duplicate parts', async () => {
  const an1 = await loadAnalysis('meb', 0);
  if (!an1) return;
  assert.ok(an1.seg.textAtoms.every((l) => !l.decor), 'MEB p.1 Aptos-Black lines must not be marked decor');
  const edBlocks = an1.seg.blocks.filter((b) => b.parts.some((p) => p.editable));
  assert.ok(edBlocks.length >= 5, `MEB p.1 must have editable text blocks (got ${edBlocks.length})`);

  const an21 = await loadAnalysis('meb', 20);
  const flow = an21.seg.blocks.find((b) => b.y < 120 && b.y + b.bh > 280);
  assert.ok(flow, 'MEB p.21 flowchart block present');
  assert.equal(flow.parts.length, 1, 'MEB p.21 flowchart coalesces into 1 non-overlapping part (no doubled boxes)');
  const cls = findClusters(an21, flow.parts[0]);
  assert.ok(cls.length >= 12, `MEB p.21 flowchart exposes all text boxes (got ${cls.length})`);
});

test('fix155.3 (6. Sınıf p.1 & p.2): 28 red rounded score boxes are not diagrams; p.2 keeps Mr Kaya visible and avoids broken half-table', async () => {
  const an1 = await loadAnalysis('değerlendirme', 0);
  if (!an1) return;
  const diag1 = an1.seg.blocks.filter((b) => b._diagram);
  assert.equal(diag1.length, 0, `6. Sınıf p.1 rounded score boxes must not be locked diagrams (got ${diag1.length})`);

  const an2 = await loadAnalysis('değerlendirme', 1);
  assert.equal(an2.seg.blocks.filter((b) => b._diagram).length, 0, '6. Sınıf p.2 red score boxes must not be locked diagrams');
  const row1 = an2.seg.blocks.find((b) => Math.round(b.y) === 102);
  assert.ok(row1, '6. Sınıf p.2 row 1 block found');
  assert.equal(row1.parts.length, 1, 'row 1 must be 1 clean non-overlapping part so Mr Kaya is never covered');
  const cls = findClusters(an2, row1.parts[0]);
  assert.ok(cls.some((c) => /Mr Kaya/i.test((c.para?.lines || []).map((l) => l.text).join(' '))), 'Mr Kaya line present in clusters');
  assert.equal(cls.filter((c) => c.cell).length, 0, 'unmatched 3-line bullet vs 6-row scores must not open broken half-table mode');
});

test('fix155.4 (School_Rules p.1 & StudentBook p.4): section container separates images from rules and badges stay attached', async () => {
  const anSR = await loadAnalysis('school_rules', 0);
  if (anSR) {
    const outer = anSR.seg.blocks.filter((b) => b._outerFrame);
    assert.ok(outer.length >= 1, 'School_Rules white rounded section card extracted as outer frame');
    const sec1Mega = anSR.seg.blocks.find((b) => !b._outerFrame && !b.watermark && b.y >= 135 && b.y <= 155 && b.bh > 180);
    assert.equal(sec1Mega, undefined, 'Section 1 images A..H and rules 1..8 must NOT fuse into one mega-block');
  }
  const anSB = await loadAnalysis('student', 3);
  if (anSB) {
    const orphans = anSB.seg.blocks.filter((b) => b.y >= 225 && b.y <= 245 && b.bw <= 14 && b.bh <= 20);
    assert.equal(orphans.length, 0, 'StudentBook p.4 single-letter badges e, f, g must not detach from their black squares');
  }
});

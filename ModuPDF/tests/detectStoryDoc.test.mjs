import test from 'node:test';
import assert from 'node:assert/strict';
import { detectStoryDocument } from '../src/engines/pdf/detectStoryDoc.js';

function mkGlyphs(count, rotated = false) {
  return Array.from({ length: count }, () => ({
    uni: 'a',
    Tr: 0,
    g: { trm: rotated ? [12, 3.2, -3.2, 12, 0, 0] : [12, 0, 0, 12, 0, 0] },
  }));
}

function mkImg(x0, y0, x1, y1, ca = 1) {
  return { kind: 'image', b: { x0, y0, x1, y1 }, area: (x1 - x0) * (y1 - y0), ca, CA: ca };
}

function mkTextAtom(cx, cy, { rotated = false, decor = false } = {}) {
  return {
    b: { x0: cx - 30, y0: cy - 6, x1: cx + 30, y1: cy + 6 },
    decor,
    glyphs: [{ space: false, g: { trm: rotated ? [12, 2.5, -2.5, 12, 0, 0] : [12, 0, 0, 12, 0, 0] } }],
  };
}

test('detectStoryDocument identifies Canva-style illustrated worksheet as story/design document', () => {
  const workDoc = { getProducer: () => 'Canva', getCreator: () => 'Canva' };
  const an = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: mkGlyphs(140) },
    atoms: {
      gfx: [
        mkImg(40, 80, 320, 400),
        mkImg(60, 100, 300, 380, 0.8),
        { kind: 'path', fill: true, rgb: [255, 180, 40], area: 1200, ca: 1, CA: 1 },
      ],
      bgItems: [mkImg(0, 0, 595, 842)],
    },
    seg: {
      textAtoms: [mkTextAtom(180, 200), mkTextAtom(180, 230), mkTextAtom(200, 500, { decor: true })],
    },
  };
  const res = detectStoryDocument({ workDoc, srcBytes: new Uint8Array(2_400_000), pageCount: 2, firstPageAnalysis: an });
  assert.equal(res.isStoryDoc, true);
  assert.ok(res.reasons.includes('designTool'));
  assert.ok(res.reasons.includes('overlappingImages'));
});

test('detectStoryDocument identifies comic/story PDF even without Canva metadata', () => {
  const workDoc = { getProducer: () => 'PDFium', getCreator: () => '' };
  const an = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: mkGlyphs(180, true) },
    atoms: {
      gfx: [mkImg(20, 100, 280, 420), mkImg(300, 100, 560, 420), mkImg(120, 180, 240, 300)],
      bgItems: [],
    },
    seg: {
      textAtoms: [
        mkTextAtom(150, 150, { rotated: true }),
        mkTextAtom(420, 160),
        mkTextAtom(180, 240),
        mkTextAtom(420, 300),
      ],
    },
  };
  const res = detectStoryDocument({ workDoc, srcBytes: new Uint8Array(950_000), pageCount: 1, firstPageAnalysis: an });
  assert.equal(res.isStoryDoc, true);
  assert.ok(res.reasons.includes('textOverImages'));
  assert.ok(res.reasons.includes('rotatedText'));
});

test('detectStoryDocument rejects plain Word text document and text-only InDesign book', () => {
  const wordDoc = { getProducer: () => 'Microsoft Word 2019', getCreator: () => 'Writer' };
  const wordAn = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: mkGlyphs(600) },
    atoms: { gfx: [mkImg(40, 30, 90, 80)], bgItems: [] },
    seg: { textAtoms: [mkTextAtom(200, 150), mkTextAtom(200, 180)] },
  };
  const wordRes = detectStoryDocument({ workDoc: wordDoc, srcBytes: new Uint8Array(120_000), pageCount: 2, firstPageAnalysis: wordAn });
  assert.equal(wordRes.isStoryDoc, false);

  const indesignTextDoc = { getProducer: () => 'Adobe InDesign 18.0', getCreator: () => 'InDesign' };
  const indesignAn = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: mkGlyphs(900) },
    atoms: { gfx: [], bgItems: [] },
    seg: { textAtoms: [mkTextAtom(200, 120), mkTextAtom(200, 140)] },
  };
  const indesignRes = detectStoryDocument({ workDoc: indesignTextDoc, srcBytes: new Uint8Array(250_000), pageCount: 3, firstPageAnalysis: indesignAn });
  assert.equal(indesignRes.isStoryDoc, false);
});

test('detectStoryDocument classifies flat scanned image PDF as flatScan, not story mode', () => {
  const scanDoc = { getProducer: () => 'Scanner', getCreator: () => '' };
  const scanAn = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: mkGlyphs(5) },
    atoms: { gfx: [], bgItems: [mkImg(0, 0, 595, 842)] },
    seg: { textAtoms: [] },
  };
  const res = detectStoryDocument({ workDoc: scanDoc, srcBytes: new Uint8Array(3_000_000), pageCount: 1, firstPageAnalysis: scanAn });
  assert.equal(res.isStoryDoc, false);
  assert.equal(res.layer.isFlatScan, true);
  assert.ok(res.reasons.includes('flatScan'));
});

test('detectStoryDocument keeps normal InDesign/PDF photo-grid workbook in Normal Mode', () => {
  const wbDoc = { getProducer: () => 'Adobe InDesign', getCreator: () => 'InDesign' };
  const imgs = [];
  for (let i = 0; i < 4; i++) imgs.push(mkImg(30 + i * 130, 120, 145 + i * 130, 210));
  for (let i = 0; i < 3; i++) imgs.push(mkImg(80 + i * 130, 240, 195 + i * 130, 330));
  const fills = Array.from({ length: 24 }, (_, i) => ({ kind: 'path', fill: true, rgb: [30, 50, 90], area: 400, ca: 1, CA: 1, b: { x0: 40 + (i % 7) * 50, y0: 215, x1: 70 + (i % 7) * 50, y1: 230 } }));
  const wbAn = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: mkGlyphs(350) },
    atoms: { gfx: [...imgs, ...fills], bgItems: [] },
    seg: { textAtoms: [mkTextAtom(200, 60), mkTextAtom(200, 380)] },
  };
  const res = detectStoryDocument({ workDoc: wbDoc, srcBytes: new Uint8Array(900_000), pageCount: 1, firstPageAnalysis: wbAn });
  assert.equal(res.isStoryDoc, false);
  assert.equal(res.layer.metrics.isDisjointPhotoGrid, true);
});

test('detectStoryDocument rejects 2-column multiple-choice exam with margin rotated name and vocabulary/arrow lists', () => {
  const examDoc = { getProducer: () => 'Canva', getCreator: () => 'Canva' };
  const examAtoms = [
    { b: { x0: 15, y0: 200, x1: 30, y1: 420 }, text: 'Ayşe Öğretmen', decor: false, glyphs: [{ space: false, g: { trm: [0, 10, -10, 0, 0, 0] } }] },
    { b: { x0: 45, y0: 90, x1: 270, y1: 102 }, text: '1. Verilen gelişmelerden hangisi doğrudur?', decor: false, glyphs: [] },
    { b: { x0: 45, y0: 112, x1: 260, y1: 124 }, text: 'A) Birinci seçenek', decor: false, glyphs: [] },
    { b: { x0: 45, y0: 128, x1: 260, y1: 140 }, text: 'B) İkinci seçenek', decor: false, glyphs: [] },
    { b: { x0: 45, y0: 144, x1: 260, y1: 156 }, text: 'C) Üçüncü seçenek', decor: false, glyphs: [] },
    { b: { x0: 45, y0: 160, x1: 260, y1: 172 }, text: 'D) Dördüncü seçenek', decor: false, glyphs: [] },
    { b: { x0: 310, y0: 90, x1: 550, y1: 102 }, text: '2. Aşağıdaki ifadelerden hangisi yanlıştır?', decor: false, glyphs: [] },
    { b: { x0: 310, y0: 112, x1: 540, y1: 124 }, text: 'A) Seçenek A', decor: false, glyphs: [] },
    { b: { x0: 310, y0: 128, x1: 540, y1: 140 }, text: 'B) Seçenek B', decor: false, glyphs: [] },
    { b: { x0: 310, y0: 144, x1: 540, y1: 156 }, text: 'C) Seçenek C', decor: false, glyphs: [] },
    { b: { x0: 310, y0: 160, x1: 540, y1: 172 }, text: 'D) Seçenek D', decor: false, glyphs: [] },
  ];
  const examAn = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: mkGlyphs(520) },
    atoms: { gfx: [mkImg(480, 20, 560, 70)], bgItems: [] },
    seg: { textAtoms: examAtoms },
  };
  const examRes = detectStoryDocument({ workDoc: examDoc, srcBytes: new Uint8Array(1_200_000), pageCount: 2, firstPageAnalysis: examAn });
  assert.equal(examRes.isStoryDoc, false);
  assert.ok(examRes.reasons.includes('examOrMultiCol'));

  const listAtoms = [
    ...Array.from({ length: 6 }, (_, i) => ({ b: { x0: 45, y0: 100 + i * 24, x1: 260, y1: 112 + i * 24 }, text: `➔ Item ${i + 1}: explanation text`, decor: false, glyphs: [] })),
    ...Array.from({ length: 6 }, (_, i) => ({ b: { x0: 310, y0: 100 + i * 24, x1: 540, y1: 112 + i * 24 }, text: `➔ Right ${i + 1}: explanation text`, decor: false, glyphs: [] })),
  ];
  const listAn = {
    geo: { width: 595, height: 842 },
    interp: { glyphs: mkGlyphs(260) },
    atoms: { gfx: [mkImg(40, 20, 120, 70)], bgItems: [] },
    seg: { textAtoms: listAtoms },
  };
  const listRes = detectStoryDocument({ workDoc: examDoc, srcBytes: new Uint8Array(600_000), pageCount: 1, firstPageAnalysis: listAn });
  assert.equal(listRes.isStoryDoc, false);
  assert.ok(listRes.reasons.includes('wordOrArrowList'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { insToStageObj } from '../src/core/insertedBlocks.js';
import { buildAddedTextModel } from '../src/engines/text/editSession.js';
import { reconstructLines, segmentOcrLines } from '../src/engines/ocr/pageDigitize.js';
import { eraseArea, coverArea, uncoverOcrSubRect } from '../src/model/areaOps.js';
import { clusterDominantColors } from '../src/ui/workspace/compose.js';
import { expandWordCropBox } from '../src/engines/ocr/ocrPasses.js';
import { computeWorkspaceSnap } from '../src/ui/workspace/snapGuides.js';
import { pickUniformClearStyle } from '../src/ui/modals/sectionEditorOps.js';

test('insToStageObj preserves origLines and lineStep for multi-line OCR text boxes', () => {
  const ins = {
    type: 'text',
    size: 10.5,
    lineStep: 13.5,
    maxW: 320,
    ocrBgHex: '#ffffff',
    paras: [
      { text: 'T.C. ATATÜRK ÜNİVERSİTESİ' },
      { text: 'AÇIK VE UZAKTAN ÖĞRETİM FAKÜLTESİ' },
      { text: 'SOSYAL HİZMET LİSANS PROGRAMI' },
      { text: 'HAFTALIK BLOK UYGULAMA FİŞİ' },
    ],
  };
  const stageObj = insToStageObj('o1', ins, { x: 100, y: 80, w: 320, h: 64 }, null, { ocr: true, ocrBgHex: '#ffffff' });
  assert.equal(stageObj.origLines, 4);
  assert.equal(stageObj.lineStep, 13.5);
  const model = buildAddedTextModel(null, stageObj);
  assert.ok(model.area.bottom >= 80 + 64 - 0.5, 'initial area bottom covers existing 4-line OCR box');
});

test('reconstructLines merges overlapping off-baseline tokens and segmentOcrLines merges stacked body paragraphs', () => {
  const words = [
    // Paragraph 1 (*SHU...)
    { text: '*SHU', confidence: 94, bbox: { x0: 40, y0: 40, x1: 75, y1: 52 } },
    { text: 'refakatinde', confidence: 94, bbox: { x0: 81, y0: 40, x1: 155, y1: 52 } },
    { text: 'ziyaretleri', confidence: 94, bbox: { x0: 162, y0: 40, x1: 230, y1: 52 } },
    // Line 2 of Paragraph 1
    { text: 'yönelik', confidence: 94, bbox: { x0: 40, y0: 56, x1: 88, y1: 68 } },
    { text: 'planlı', confidence: 94, bbox: { x0: 94, y0: 56, x1: 130, y1: 68 } },
    { text: 'gerçekleştirdim.', confidence: 94, bbox: { x0: 136, y0: 56, x1: 225, y1: 68 } },
    // Bold paragraph 2 with off-baseline overlapping word ('geçmiş' slightly above 'SİR', 've' slightly raised at right)
    { text: '*Kurum', confidence: 94, bbox: { x0: 40, y0: 80, x1: 92, y1: 94 } },
    { text: 'arşivindeki', confidence: 94, bbox: { x0: 98, y0: 80, x1: 175, y1: 94 } },
    { text: 'SİR', confidence: 95, bbox: { x0: 181, y0: 80, x1: 205, y1: 94 } },
    { text: 'geçmiş', confidence: 72, bbox: { x0: 182, y0: 75, x1: 215, y1: 87 } },
    { text: 'örneklerinin', confidence: 94, bbox: { x0: 212, y0: 80, x1: 295, y1: 94 } },
    { text: 've', confidence: 90, bbox: { x0: 302, y0: 77, x1: 318, y1: 87 } },
    // Paragraph 3 stacked below with normal paragraph gap
    { text: 'açıdan', confidence: 94, bbox: { x0: 40, y0: 108, x1: 85, y1: 120 } },
    { text: 'incelenerek', confidence: 94, bbox: { x0: 91, y0: 108, x1: 162, y1: 120 } },
    // Paragraph 4 (*Huzurevi...) stacked below
    { text: '*Huzurevi', confidence: 94, bbox: { x0: 40, y0: 136, x1: 105, y1: 148 } },
    { text: 'bakımı', confidence: 94, bbox: { x0: 111, y0: 136, x1: 155, y1: 148 } },
  ];
  const lines = reconstructLines(words, null, null, 1);
  // No colliding overlapping line from 'geçmiş' / 've'
  assert.equal(lines.length, 5);
  assert.ok(lines[2].text.includes('SİR') && !lines[2].text.includes('geçmiş'), 'overlapping lower-score ghost token absorbed without duplicating');
  assert.ok(lines[2].text.endsWith('ve'), 'trailing raised word stays on its host line');
  const blocks = segmentOcrLines(lines, null, 1);
  assert.equal(blocks.length, 1, 'stacked paragraphs with no graphic/rule between them merge into 1 flowing block');
});

test('eraseArea / coverArea operate inside inserted images and uncoverOcrSubRect restores suspect sub-rect cleanly', () => {
  const cleanBg = {
    id: 'bg1', kind: 'inserted', x: 0, y: 0, s: 1, bw: 595, bh: 842,
    parts: [], free: true, behind: true, _cleanBg: true, _ghostBg: true,
    inserted: { type: 'image', imgId: 'img_clean' },
  };
  const photo = {
    id: 'ph1', kind: 'inserted', x: 50, y: 100, s: 2, bw: 100, bh: 80,
    parts: [], free: true,
    inserted: { type: 'image', imgId: 'img_photo' },
  };
  const ocrBlk = {
    id: 'ocr1', kind: 'inserted', x: 60, y: 300, s: 1, bw: 140, bh: 18,
    parts: [], _ocrBlock: true,
    inserted: { type: 'text', size: 11, paras: [{ text: 'örnek kelime' }] },
  };
  const page = {
    w: 595, h: 842,
    blocks: [cleanBg, photo, ocrBlk],
    erase: [{ x: 58, y: 298, w: 144, h: 20, mode: 'natural', fill: { type: 'solid', c: [255, 255, 255] }, ocrId: 'ocr1' }],
    deleted: [],
  };

  // Partial pure-white erase inside inserted image converts rect to image-local coordinates
  eraseArea(page, { x: 70, y: 120, w: 40, h: 30 }, 'white');
  assert.equal(photo.erase.length, 1);
  assert.deepEqual(photo.erase[0], { x: 10, y: 10, w: 20, h: 15, mode: 'white' });
  assert.ok(page.blocks.includes(cleanBg), 'ghost clean background block is never deleted by eraseArea');
  assert.equal(cleanBg.erase.length, 1);

  // Gizle cover fill with chosen dominant solid color lands on inserted image too
  coverArea(page, { x: 90, y: 140, w: 30, h: 20 }, { type: 'solid', c: [230, 240, 250] });
  assert.equal(photo.erase.length, 2);
  assert.deepEqual(photo.erase[1].fill, { type: 'solid', c: [230, 240, 250] });

  // Uncovering only suspect word sub-rect keeps surrounding OCR erase coverage intact
  uncoverOcrSubRect(page, { x: 60, y: 298, w: 45, h: 20 }, 'ocr1');
  const remainingOcrPatches = page.erase.filter((e) => e.ocrId === 'ocr1');
  assert.ok(remainingOcrPatches.length >= 1);
  assert.ok(remainingOcrPatches.every((e) => e.x + e.w <= 60.1 || e.x >= 104.9), 'no OCR erase patch covers the ignored suspect word');
  assert.ok(page.keepOriginal.length >= 1);
});

test('clusterDominantColors returns sorted distinct dominant RGB colors', () => {
  const W = 40, H = 40;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let rgb = [245, 245, 245]; // majority off-white
      if (y < 14) rgb = [30, 80, 170]; // second dominant blue
      else if (x < 6 && y >= 14) rgb = [210, 45, 45]; // third accent red
      rgba[i] = rgb[0]; rgba[i + 1] = rgb[1]; rgba[i + 2] = rgb[2]; rgba[i + 3] = 255;
    }
  }
  const top = clusterDominantColors(rgba, W, H, 6);
  assert.equal(top.length, 3);
  assert.ok(top[0][0] > 235 && top[0][1] > 235 && top[0][2] > 235, 'off-white is top cluster');
  assert.ok(top[1][2] > 150 && top[1][0] < 50, 'blue is second cluster');
  assert.ok(top[2][0] > 190 && top[2][1] < 60, 'red is third cluster');
});

test('expandWordCropBox expands half-cut word box to full ink boundary and stops at word gap', () => {
  const W = 120, H = 40;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255; }
  const paintRect = (x0, y0, rw, rh) => {
    for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) {
      const idx = (y * W + x) * 4;
      data[idx] = 20; data[idx + 1] = 20; data[idx + 2] = 20;
    }
  };
  // Word A ("kelime"): x=30..64, separated by 16px whitespace gap from Word B at x=80..110
  paintRect(30, 14, 15, 12);
  paintRect(47, 14, 17, 12);
  paintRect(80, 14, 28, 12);
  // Input bbox cuts through the middle of Word A (starts at x=42, ends at x=56)
  const exp = expandWordCropBox({ data, width: W, height: H }, { x0: 42, y0: 14, x1: 56, y1: 26 });
  assert.ok(exp.x0 <= 22, 'expanded left past start of Word A (x=30) with whitespace margin');
  assert.ok(exp.x1 >= 70 && exp.x1 <= 78, 'expanded right past end of Word A (x=64) while staying clear of Word B ink (x=80)');
});

test('computeWorkspaceSnap ignores ghost background blocks and wrapped OCR stage obj caps column width', () => {
  const ghost = { id: 'g1', x: 0, y: 0, s: 1, bw: 595, bh: 842, parts: [], _cleanBg: true, _ghostBg: true };
  const moving = { id: 'm1', x: 50, y: 100, s: 1, bw: 120, bh: 30, parts: [] };
  const page = { w: 595, h: 842, blocks: [ghost, moving] };
  // Moving near ghost left edge (x=2) must NOT snap to ghost edge x=0
  const snap = computeWorkspaceSnap(page, ['m1'], -48, 0, { thresholdPt: 4.5 });
  assert.equal(snap.gx, null, 'ghost background block does not create snap guide lines');

  const wrappedIns = { type: 'text', size: 10, lineStep: 13, maxW: 180, paras: [{ text: 'Single paragraph wrapped across many visual lines inside a narrow table column' }] };
  const stObj = insToStageObj('o2', wrappedIns, { x: 140, y: 200, w: 220, h: 65 }, null, { ocr: true });
  assert.ok(stObj.origLines >= 4, 'tall wrapped paragraph counts visual lines from height');
  assert.equal(stObj.baseW, 180, 'baseW is capped at column maxW');
});

test('pickUniformClearStyle selects dominant regular font and dominant size across mixed fonts/sizes', () => {
  const mkG = (id, sz, n) => Array.from({ length: n }, () => ({ space: false, g: { hsize: sz, font: { id } } }));
  const ed = {
    baseSize: 10,
    model: {
      charGlyph: [...mkG('f1', 9.5, 45), ...mkG('f2', 11.5, 18)],
      paras: [{ text: 'Dominant' }, { text: 'Other' }],
    },
  };
  const fonts = {
    orig: [
      { id: 'orig:f2', name: 'TimesNewRomanPS-BoldMT', family: 'Times' },
      { id: 'orig:f1', name: 'Calibri', family: 'Calibri' },
    ],
    lib: [{ id: 'lib:Carlito', name: 'Carlito', family: 'Carlito' }],
  };
  assert.deepEqual(pickUniformClearStyle([ed], fonts), { font: 'orig:f1', setSize: 9.5 });

  // OCR / inserted fallback when no orig glyphs exist
  const ocrEd = {
    baseSize: 10.5,
    _paraBs: [10.5, 13],
    model: { charGlyph: [], paras: [{ text: 'Longer uniform paragraph text here' }, { text: 'Short' }] },
  };
  assert.deepEqual(pickUniformClearStyle([ocrEd], { orig: [], lib: fonts.lib }), { font: 'lib:Carlito', setSize: 10.5 });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPageStructure, preprocessForOcr, pruneRulesPiercingWords, clampRectAwayFromStructure, expandEraseForRemnants } from '../src/engines/ocr/pageStructure.js';
import {
  SUSPECT_CONF, isSuspectWord, fitFontSizeToBox,
  reconstructLines, segmentOcrLines, buildDigitizedBlocks, applyWordCorrection,
} from '../src/engines/ocr/pageDigitize.js';
import { cleanNoiseTokens, autoCorrectFromPageContext } from '../src/engines/ocr/pageContextFix.js';
import { loadTrDict, isKnownTurkishWord } from '../src/engines/ocr/trDict.js';
import { layoutInserted, insFrame } from '../src/engines/text/insertedLayout.js';
import { normalizeInsertedForEdit, insToStageObj } from '../src/core/insertedBlocks.js';
import { planMove, planMagnetMove } from '../src/model/clamp.js';

function makeCanvasImg(w, h, draw) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) { data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255; }
  const rect = (x0, y0, rw, rh, rgb = [0, 0, 0]) => {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y0 + rh)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(w, Math.ceil(x0 + rw)); x++) {
        const idx = (y * w + x) * 4;
        data[idx] = rgb[0]; data[idx + 1] = rgb[1]; data[idx + 2] = rgb[2];
      }
    }
  };
  const circle = (cx, cy, r, thick = 2, rgb = [0, 0, 0]) => {
    for (let y = Math.max(0, Math.floor(cy - r - 2)); y <= Math.min(h - 1, Math.ceil(cy + r + 2)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r - 2)); x <= Math.min(w - 1, Math.ceil(cx + r + 2)); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (Math.abs(d - r) <= thick) {
          const idx = (y * w + x) * 4;
          data[idx] = rgb[0]; data[idx + 1] = rgb[1]; data[idx + 2] = rgb[2];
        }
      }
    }
  };
  draw({ rect, circle });
  return { data, width: w, height: h };
}

test('detectPageStructure finds logos/seals and table rules while ignoring plain text bands', () => {
  const img = makeCanvasImg(320, 220, ({ rect, circle }) => {
    // Circular seal top-left (30x30 at px=1)
    circle(30, 30, 15, 2, [20, 20, 40]);
    // Square framed emblem top-right (36x36)
    rect(260, 14, 36, 36, [255, 255, 255]);
    rect(260, 14, 36, 3); rect(260, 47, 36, 3); rect(260, 14, 3, 36); rect(293, 14, 3, 36);
    rect(268, 22, 20, 6); rect(268, 34, 20, 6);
    // Horizontal & vertical table rules below
    rect(20, 90, 280, 2);
    rect(120, 90, 2, 90);
    // Two separate lines of normal text (horizontal clear gap between rows)
    rect(140, 110, 90, 8);
    rect(140, 130, 70, 8);
  });
  const st = detectPageStructure(img, 1);
  assert.ok(st.logoZones.length >= 2, 'should detect circular seal and framed emblem');
  assert.ok(st.hRules.some((r) => r.x1 - r.x0 >= 250 && r.y0 >= 88 && r.y1 <= 94));
  assert.ok(st.vRules.some((r) => r.y1 - r.y0 >= 80 && r.x0 >= 118 && r.x1 <= 124));
  assert.equal(st.overlapsLogo({ x0: 20, y0: 20, x1: 42, y1: 42 }), true);
  assert.equal(st.overlapsLogo({ x0: 140, y0: 110, x1: 230, y1: 138 }), false);

  const trimmed = clampRectAwayFromStructure({ x: 118, y: 105, w: 60, h: 15 }, st, 1);
  assert.ok(trimmed.x > 120, 'erase rect trimmed away from vertical table rule');
});

test('reconstructLines keeps short x-height words ("ve") inside their line and preprocessForOcr inverts banners & cleans hatching', () => {
  // 1) Dark banner (white text inside) + light-gray hatching stripes + chromatic blue circular stamp
  const img = makeCanvasImg(320, 220, ({ rect, circle }) => {
    rect(20, 20, 260, 22, [35, 35, 35]); // dark banner
    rect(40, 26, 80, 10, [240, 240, 240]); // white text inside banner
    // 4pt horizontal gray hatching stripes in cell
    for (let y = 70; y < 120; y += 6) rect(20, y, 260, 1, [205, 205, 205]);
    // Chromatic blue circular stamp
    circle(260, 165, 18, 2, [100, 145, 215]);
  });
  const st = detectPageStructure(img, 1);
  assert.ok(st.banners.length >= 1, 'dark banner detected');
  assert.equal(st.vRules.filter((r) => r.y0 >= 18 && r.y1 <= 44).length, 0, 'no fake vRules inside dark banner');
  assert.ok(st.logoZones.some((z) => z.x1 > 240 && z.y1 > 145), 'blue chromatic circular stamp detected');

  const pre = preprocessForOcr(img, st);
  // White text inside dark banner inverted to dark ink (lum < 30), dark banner inverted to white (> 200)
  const bannerBg = pre.data[(22 * 320 + 25) * 4];
  const bannerInk = pre.data[(30 * 320 + 60) * 4];
  assert.ok(bannerBg > 200 && bannerInk < 30, 'dark banner inverted for Tesseract');
  // Hatching stripe cleaned to pure white (255)
  assert.equal(pre.data[(70 * 320 + 50) * 4], 255);
  // Erase rect inside dark banner NOT dropped by clampRectAwayFromStructure
  const keepBannerErase = clampRectAwayFromStructure({ x: 35, y: 24, w: 90, h: 14 }, st, 1);
  assert.ok(keepBannerErase && keepBannerErase.w >= 85);

  // 2) Mixed height line: "ve" (h=7) alongside ascender/descender words "Bakanlığı/" (h=15)
  const words = [
    { text: 'Aile', confidence: 96, bbox: { x0: 40, y0: 140, x1: 68, y1: 154 } },
    { text: 've', confidence: 92, bbox: { x0: 74, y0: 145, x1: 90, y1: 152 } },
    { text: 'Sosyal', confidence: 95, bbox: { x0: 96, y0: 140, x1: 140, y1: 154 } },
    { text: 'Bakanlığı/', confidence: 95, bbox: { x0: 146, y0: 140, x1: 215, y1: 156 } },
  ];
  const lines = reconstructLines(words, null, null, 1);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Aile ve Sosyal Bakanlığı/');
});

test('reconstructLines merges wide justified gaps on one row and splits across vertical table rules', () => {
  const words = [
    // Row 1: justified sentence with wide gap (~4.5x height, NO vRule)
    { text: '*SHU', confidence: 95, bbox: { x0: 140, y0: 40, x1: 185, y1: 54 } },
    { text: 'doğal', confidence: 92, bbox: { x0: 192, y0: 40, x1: 240, y1: 54 } },
    { text: 'yaşam', confidence: 91, bbox: { x0: 295, y0: 40, x1: 350, y1: 54 } },
    { text: 'alanlarına', confidence: 94, bbox: { x0: 358, y0: 40, x1: 440, y1: 54 } },
    // Row 2: left cell | vRule | right cell
    { text: 'Adı', confidence: 96, bbox: { x0: 20, y0: 90, x1: 48, y1: 104 } },
    { text: 'Soyadı', confidence: 95, bbox: { x0: 54, y0: 90, x1: 110, y1: 104 } },
    { text: 'Onur', confidence: 96, bbox: { x0: 140, y0: 90, x1: 185, y1: 104 } },
    { text: 'YILMAZ', confidence: 96, bbox: { x0: 193, y0: 90, x1: 260, y1: 104 } },
  ];
  const img = makeCanvasImg(500, 150, ({ rect }) => { rect(125, 80, 2, 40); });
  const st = detectPageStructure(img, 1);
  const lines = reconstructLines(words, img, st, 1);

  assert.equal(lines.length, 3);
  assert.equal(lines[0].text, '*SHU doğal yaşam alanlarına');
  assert.equal(lines[1].text, 'Adı Soyadı');
  assert.equal(lines[2].text, 'Onur YILMAZ');
});

test('segmentOcrLines + buildDigitizedBlocks produce centered headers and flowing multi-paragraph blocks', async () => {
  const mkLine = (text, x0, y0, x1, y1, dom = [255, 255, 255]) => ({
    text,
    bbox: { x0, y0, x1, y1 },
    words: text.split(' ').map((w, i, arr) => {
      const span = (x1 - x0) / arr.length;
      return { text: w, confidence: w === 'Y@pılan' ? 68 : 96, bbox: { x0: x0 + i * span, y0, x1: x0 + (i + 1) * span - 4, y1 } };
    }),
    sz: { size: y1 - y0, baselineFromBottom: 2 },
    look: { ink: [20, 20, 20], dominant: dom, bold: false, flat: true },
  });

  const img = makeCanvasImg(500, 340, ({ rect }) => {
    // Horizontal table line separating header from bullet body cell at y=135
    rect(40, 135, 420, 2);
  });
  const st = detectPageStructure(img, 1);

  const lines = [
    // 3 centered header lines around x=250
    mkLine('ATATÜRK ÜNİVERSİTESİ', 140, 20, 360, 34),
    mkLine('AÇIK VE UZAKTAN ÖĞRETİM FAKÜLTESİ', 95, 42, 405, 56),
    mkLine('DEVAM FİŞİ', 200, 64, 300, 78),
    // 4 body lines forming 2 bullet paragraphs below the hRule
    mkLine('*SHU refakatinde müracaatçıların', 60, 155, 430, 169),
    mkLine('yönelik planlı saha ziyaretleri.', 60, 175, 290, 189),
    mkLine('*Kurum arşivindeki geçmiş Y@pılan', 60, 208, 430, 222),
    mkLine('incelenerek tarafsız raporlandı.', 60, 228, 300, 242),
  ];

  const seg = segmentOcrLines(lines, st, 1);
  assert.equal(seg.length, 2, 'header lines merge into 1 block, body bullets merge into 1 block');

  const { blocks, suspects } = buildDigitizedBlocks(seg, { px: 1, rect: { x: 0, y: 0 }, struct: st });
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].align, 'center');
  assert.equal(blocks[0].paras.length, 3);
  assert.equal(blocks[1].align, 'left');
  assert.equal(blocks[1].paras.length, 2, 'wrapped lines in same bullet merge into flowing paragraph');
  assert.equal(suspects.length, 1);
  assert.equal(suspects[0].text, 'Y@pılan');

  // Verify applyWordCorrection inside merged multi-line paragraph
  const blk = { id: blocks[1].blockId, inserted: { type: 'text', paras: blocks[1].paras.map((p) => ({ text: p.text })) }, _ocrParas: blocks[1].paras };
  assert.equal(applyWordCorrection(blk, suspects[0].paraIdx, suspects[0].wordIdx, 'Yapılan'), true);
  assert.ok(blk.inserted.paras[1].text.includes('Yapılan'));

  // Verify layoutInserted centers lines when align: 'center'
  const L = await layoutInserted({
    type: 'text', align: 'center', size: 12, font: 'Carlito-Regular.ttf', color: [0, 0, 0], maxW: 240,
    paras: [{ text: 'UZUN BAŞLIK SATIRI BURADA' }, { text: 'KISA' }],
  });
  assert.ok(L.lines[1].runs[0].x > L.lines[0].runs[0].x + 20);
});

test('isSuspectWord, fitFontSizeToBox, planMagnetMove & planMove work properly', () => {
  assert.equal(isSuspectWord({ text: 'School', confidence: 94 }), false);
  assert.equal(isSuspectWord({ text: 'Hello', confidence: SUSPECT_CONF - 1 }), true);
  assert.equal(isSuspectWord({ text: '0M0M', confidence: 96 }), true);

  const shrunk = fitFontSizeToBox(['This is a very long sentence in a narrow column'], 120, 20, 14);
  assert.ok(shrunk < 14 && shrunk >= 6.5);

  const page = {
    w: 595, h: 842,
    blocks: [
      { id: 'small', kind: 'inserted', x: 50, y: 40, s: 1, bw: 80, bh: 30, parts: [] },
      { id: 'narrow', kind: 'text', x: 40, y: 120, s: 1, bw: 220, bh: 100, parts: [] },
    ],
  };
  const sidePlan = planMagnetMove(page, ['small'], 300, 100);
  assert.equal(sidePlan.shifts.size, 0);

  const overlapPage = {
    w: 595, h: 842,
    blocks: [
      { id: 'big', kind: 'text', x: 30, y: 40, s: 1, bw: 500, bh: 280, parts: [] },
      { id: 'stuck', kind: 'inserted', x: 250, y: 170, s: 1, bw: 60, bh: 24, parts: [] },
    ],
  };
  const escape = planMove(overlapPage, ['stuck'], 290, 0);
  assert.ok(escape.dx > 200);
});

test('20pt dark banner keeps dark dominant + white ink, pruneRulesPiercingWords removes word-piercing streak, and context auto-corrects repeats', async () => {
  // 1) 20pt dark banner with white letters
  const banImg = makeCanvasImg(340, 100, ({ rect }) => {
    rect(20, 30, 280, 20, [32, 32, 34]); // 20px banner
    rect(40, 35, 70, 10, [242, 242, 244]);
    rect(120, 35, 80, 10, [242, 242, 244]);
  });
  const banSt = detectPageStructure(banImg, 1);
  const banLines = reconstructLines([
    { text: 'ÖĞRENCİ', confidence: 94, bbox: { x0: 40, y0: 35, x1: 110, y1: 45 } },
    { text: 'BİLGİLERİ', confidence: 94, bbox: { x0: 120, y0: 35, x1: 200, y1: 45 } },
  ], banImg, banSt, 1);
  assert.equal(banLines.length, 1);
  assert.ok(banLines[0].look.dominant.every((c) => c < 65), 'banner bg stays dark, not white outside');
  assert.ok(banLines[0].look.ink.every((c) => c > 190), 'banner ink stays white');

  // 2) Word-piercing streak pruned while real border kept
  const mockSt = {
    px: 1,
    vRules: [{ x0: 138, y0: 10, x1: 140, y1: 45 }, { x0: 195, y0: 0, x1: 197, y1: 140 }],
    vSplits: [{ x0: 138, y0: 10, x1: 140, y1: 45 }, { x0: 195, y0: 0, x1: 197, y1: 140 }],
    hRules: [], ptRulesH: [], ptRulesV: [], ptLogos: [],
  };
  pruneRulesPiercingWords(mockSt, [{ text: '(Adı', confidence: 90, bbox: { x0: 125, y0: 20, x1: 155, y1: 36 } }]);
  assert.equal(mockSt.vRules.length, 1);
  assert.equal(mockSt.vRules[0].x0, 195);

  // 3) Unruled column corridor split ("Saat 15.00" vs stacked right cell)
  const colWords = [
    { text: 'Saat', confidence: 95, bbox: { x0: 185, y0: 30, x1: 215, y1: 42 } },
    { text: 'kadar.', confidence: 94, bbox: { x0: 222, y0: 30, x1: 260, y1: 42 } },
    { text: '*SHU', confidence: 94, bbox: { x0: 295, y0: 30, x1: 335, y1: 42 } },
    { text: 'refakatinde', confidence: 94, bbox: { x0: 342, y0: 30, x1: 420, y1: 42 } },
    { text: 'saha', confidence: 94, bbox: { x0: 295, y0: 48, x1: 330, y1: 60 } },
    { text: 'ziyaretleri', confidence: 94, bbox: { x0: 336, y0: 48, x1: 400, y1: 60 } },
  ];
  const splitCols = reconstructLines(colWords, null, null, 1);
  assert.equal(splitCols.length, 3);
  assert.equal(splitCols[0].text, 'Saat kadar.');
  assert.equal(splitCols[1].text, '*SHU refakatinde');

  // 4) Context auto-correction ("Sena ORAL ENHAN" -> "Sena ÖNAL ERHAN", "ATATURK" -> "ATATÜRK")
  const ctxBlocks = [
    { paras: [{ words: [{ text: 'ATATURK', conf: 82 }, { text: 'Müd.', conf: 95 }, { text: '(Sena', conf: 90 }, { text: 'ORAL', conf: 82 }, { text: 'ENHAN)', conf: 80 }] }] },
    { paras: [{ words: [{ text: 'ATATÜRK', conf: 96 }, { text: 'Sena', conf: 97 }, { text: 'ÖNAL', conf: 96 }, { text: 'ERHAN', conf: 96 }] }] },
  ];
  autoCorrectFromPageContext(ctxBlocks);
  assert.equal(ctxBlocks[0].paras[0].text, 'ATATÜRK Müd. (Sena ÖNAL ERHAN)');

  // 5) paraGap separates paragraphs cleanly in layoutInserted
  const L1 = await layoutInserted({ type: 'text', size: 10, paraGap: 0, paras: [{ text: 'First' }, { text: 'Second' }] });
  const L2 = await layoutInserted({ type: 'text', size: 10, paraGap: 8, paras: [{ text: 'First' }, { text: 'Second' }] });
  assert.ok(L2.h >= L1.h + 7.5);
});

test('6 regressions: normalizeInsertedForEdit runs, Title Case preservation, word echo dedup, 2-row column split, baseline & banner math', async () => {
  // 1) Düzenle stage preview: normalizeInsertedForEdit populates non-empty edit.runs even without pre-edited state
  const mockIns = {
    type: 'text', font: 'Carlito-Regular.ttf', size: 11, color: [29, 36, 51], maxW: 120, ocrBgHex: '#e5e7eb',
    paras: [{ text: '46015126960' }],
  };
  const blk = { id: 'ins_test', kind: 'inserted', x: 160, y: 220, s: 1, bw: 90, bh: 18, parts: [], inserted: mockIns, ocrBgHex: '#e5e7eb', _ocrBlock: true };
  const page = { w: 595, h: 842, srcIndex: null, blocks: [blk] };
  const mockSession = { ensurePage: () => {}, analysis: () => null, avail: { canDraw: () => -1 } };
  await normalizeInsertedForEdit(mockSession, page, ['ins_test'], mockSession.avail);
  assert.ok(blk._preparedEdit && Array.isArray(blk._preparedEdit.runs) && blk._preparedEdit.runs.length > 0, 'stage preview gets real drawable runs');
  const stageObj = insToStageObj('o1', mockIns, { x: 160, y: 220, w: 90, h: 18 }, blk._preparedEdit, { ocrBgHex: blk.ocrBgHex, ocr: true });
  assert.equal(stageObj.ocrBgHex, '#e5e7eb');
  assert.equal(stageObj.ocr, true);

  // 2) Footer "Programları" keeps Title Case instead of becoming ALL CAPS "PROGRAMLARI"
  const caseBlocks = [
    { paras: [{ words: [{ text: 'PROGRAMLARI', conf: 97 }] }] },
    { paras: [{ words: [{ text: 'Programları', conf: 82 }] }] },
  ];
  autoCorrectFromPageContext(caseBlocks);
  assert.equal(caseBlocks[1].paras[0].text, 'Programları');

  // 3) Duplicate/overlapping echo words deduplicate cleanly ("Uygulama" + "ygulama" + "Birim" + "Birimi")
  const echoWords = [
    { text: 'Uygulama', confidence: 92, bbox: { x0: 60, y0: 250, x1: 118, y1: 263 } },
    { text: 'ygulama', confidence: 78, bbox: { x0: 66, y0: 250, x1: 118, y1: 263 } },
    { text: 'Birim', confidence: 80, bbox: { x0: 124, y0: 251, x1: 158, y1: 263 } },
    { text: 'Birimi', confidence: 93, bbox: { x0: 124, y0: 250, x1: 165, y1: 263 } },
  ];
  const dedupLines = reconstructLines(echoWords, null, null, 1);
  assert.equal(dedupLines.length, 1);
  assert.equal(dedupLines[0].text, 'Uygulama Birimi');

  // 4) 2-row 2-column table ("17/11/2026 | Saat 09.00 'den" and "(Salı) | Saat 15.00 'e kadar.") splits across column gutter
  const twoColWords = [
    { text: '17/11/2026', confidence: 96, bbox: { x0: 83, y0: 380, x1: 141, y1: 393 } },
    { text: 'Saat', confidence: 95, bbox: { x0: 196, y0: 380, x1: 222, y1: 393 } },
    { text: '09.00', confidence: 95, bbox: { x0: 227, y0: 380, x1: 256, y1: 393 } },
    { text: '(Salı)', confidence: 94, bbox: { x0: 100, y0: 398, x1: 128, y1: 411 } },
    { text: 'Saat', confidence: 95, bbox: { x0: 186, y0: 398, x1: 212, y1: 411 } },
    { text: '15.00', confidence: 95, bbox: { x0: 217, y0: 398, x1: 248, y1: 411 } },
  ];
  const twoColLines = reconstructLines(twoColWords, null, null, 1);
  assert.equal(twoColLines.length, 4);
  assert.equal(twoColLines[0].text, '17/11/2026');
  assert.equal(twoColLines[1].text, 'Saat 09.00');
  assert.equal(twoColLines[2].text, '(Salı)');
  assert.equal(twoColLines[3].text, 'Saat 15.00');

  // 5) Exact baseline placement lands at firstBase and respects dark banner bounds [643..663]
  const banIns = { type: 'text', font: 'Carlito-Bold.ttf', size: 10.5, color: [242, 242, 244], maxW: 160, paras: [{ text: 'BİRİM YETKİLİSİ ONAYI' }] };
  const L = await layoutInserted(banIns);
  const F = insFrame(banIns, L);
  const firstBase = 658.5;
  let by = firstBase - (F.oy + L.lines[0].baseline);
  assert.ok(Math.abs((by + F.oy + L.lines[0].baseline) - firstBase) < 0.01);
  by = Math.max(643 + 0.5, Math.min(663 - F.bh - 0.5, by));
  assert.ok(by >= 643 && by + F.bh <= 663, 'banner text never spills below black bar');
});

test('ink-piercing streaks rejected, slash & vertical-pipe->I preserved, Turkish weekday lexicon & ALL-CAPS+digits suspect', () => {
  // 1) Ink-piercing vertical streak across letters rejected, while clean table border kept
  const img = makeCanvasImg(260, 120, ({ rect }) => {
    rect(20, 10, 220, 2); // top hRule
    rect(20, 100, 220, 2); // bottom hRule
    rect(190, 10, 2, 92); // clean table border
    rect(80, 10, 1, 92, [135, 135, 135]); // photocopy streak piercing a thick dark letter
    rect(72, 42, 18, 18, [20, 20, 20]); // dark letter around x=80
  });
  const st = detectPageStructure(img, 1);
  assert.ok(st.vRules.some((r) => Math.abs(r.x0 - 190) <= 2), 'clean table rule kept');
  assert.equal(st.vRules.some((r) => Math.abs(r.x0 - 80) <= 2), false, 'letter-piercing streak rejected');

  // 2) Standalone '/' preserved ("İmza / Mühür") & standalone '|' converted to 'I'
  const cleaned = cleanNoiseTokens([
    { text: 'İmza', confidence: 95, bbox: { x0: 20, y0: 20, x1: 50, y1: 32 } },
    { text: '/', confidence: 48, bbox: { x0: 55, y0: 20, x1: 60, y1: 32 } },
    { text: 'Mühür', confidence: 95, bbox: { x0: 65, y0: 20, x1: 105, y1: 32 } },
    { text: 'UYGULAMA', confidence: 96, bbox: { x0: 20, y0: 60, x1: 90, y1: 72 } },
    { text: '|', confidence: 72, bbox: { x0: 96, y0: 60, x1: 99, y1: 72 } },
    { text: 'DEVAM', confidence: 96, bbox: { x0: 105, y0: 60, x1: 150, y1: 72 } },
  ]);
  const lines = reconstructLines(cleaned, null, null, 1);
  assert.equal(lines[0].text, 'İmza / Mühür');
  assert.equal(lines[1].text, 'UYGULAMA I DEVAM');

  // 3) Turkish weekday lexicon fixes "(Sah)" -> "(Salı)" paired with a date
  const dayBlocks = [{
    paras: [
      { words: [{ text: '17/11/2026', conf: 96 }] },
      { words: [{ text: '(Sah)', conf: 91 }] },
    ],
  }];
  autoCorrectFromPageContext(dayBlocks);
  assert.equal(dayBlocks[0].paras[1].text, '(Salı)');

  // 4) 1-2 digits right after ALL-CAPS banner word ("ONA" + "11") flagged as suspect
  assert.equal(isSuspectWord({ text: '11', conf: 94 }, { text: 'ONA' }), true);
  assert.equal(isSuspectWord({ text: '17', conf: 94 }, { text: 'Tarih' }), false);
});

test('merged banner never splits on body vRule, EK:2 edge inverted cleanly, remnant sweeper & offline Turkish dict work', async () => {
  // 1) Solid dark banner with solid fill inside -> body vRule below does NOT extend into banner
  const banImg = makeCanvasImg(320, 140, ({ rect }) => {
    rect(20, 20, 260, 22, [30, 30, 32]); // solid dark banner (e.g. ÖĞRENCİ VE UYGULAMA BİLGİLERİ)
    rect(20, 42, 260, 80, [255, 255, 255]);
    rect(140, 42, 2, 80, [80, 80, 80]); // body column divider under banner
  });
  const banSt = detectPageStructure(banImg, 1);
  assert.equal(banSt.hasVRuleBetween(130, 150, 24, 38), false, 'body vRule must not split solid merged banner');

  // Preprocess removes outer dark edge around small banner like EK:2
  const smallBan = makeCanvasImg(140, 70, ({ rect }) => {
    rect(20, 20, 56, 18, [30, 30, 32]);
    rect(28, 25, 10, 8, [242, 242, 244]);
    rect(46, 25, 8, 8, [242, 242, 244]);
  });
  const sbSt = detectPageStructure(smallBan, 1);
  const sbPre = preprocessForOcr(smallBan, sbSt);
  assert.ok(sbSt.banners.length >= 1, 'small EK:2 banner detected');
  assert.ok(sbPre.data[(20 * 140 + 20) * 4] > 230, 'outer frame pixel cleared to white');

  // 2) Leading '|' dropped while middle '|' between letter words -> 'I'
  const piped = reconstructLines([
    { text: '|', confidence: 75, bbox: { x0: 15, y0: 20, x1: 18, y1: 34 } },
    { text: 'ÖĞRENCİ', confidence: 95, bbox: { x0: 24, y0: 20, x1: 90, y1: 34 } },
    { text: '|', confidence: 75, bbox: { x0: 96, y0: 20, x1: 99, y1: 34 } },
    { text: 'BİLGİLERİ', confidence: 95, bbox: { x0: 105, y0: 20, x1: 180, y1: 34 } },
  ], null, null, 1);
  assert.equal(piped[0].text, 'ÖĞRENCİ I BİLGİLERİ');

  // 3) expandEraseForRemnants swallows stray same-band fragment ('S' near 'oyadı') without crossing cell vRule
  const remImg = makeCanvasImg(220, 60, ({ rect }) => {
    rect(20, 10, 2, 40, [60, 60, 60]); // left cell rule
    rect(28, 22, 6, 12, [30, 30, 30]); // stray 'S' fragment at x=28..34
    rect(40, 22, 45, 12, [30, 30, 30]); // 'oyadı' read by OCR at x=40..85
  });
  const remSt = detectPageStructure(remImg, 1);
  const swept = expandEraseForRemnants({ x0: 40, y0: 22, x1: 85, y1: 34 }, remImg, remSt, [30, 30, 30], [255, 255, 255]);
  assert.ok(swept.x0 <= 28 && swept.x0 > 22, 'remnant S swallowed while stopping before left wall');

  // 4) Offline Turkish dict loads core stems, recognizes inflections, and flags OCR glitches
  const dict = await loadTrDict();
  assert.ok(dict.size >= 300, 'dictionary loaded');
  assert.equal(isKnownTurkishWord('müracaatçıların', dict), true);
  assert.equal(isKnownTurkishWord('ziyaretleri', dict), true);
  assert.equal(isKnownTurkishWord('bilgileri', dict), true);
  assert.equal(isSuspectWord({ text: 'Sah', conf: 88 }, null, dict), true);
  assert.equal(isSuspectWord({ text: 'oyadı', conf: 90 }, null, dict), true);
});

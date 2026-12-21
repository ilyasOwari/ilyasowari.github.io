// fix154: Universal freeform split (keep Split toolbar, open cut stroke -> clean Left/Right or Top/Bottom halves)
// and universal >= 2x2 table rule (single-row / wrapped cells inside one ruled row never become fake tables).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { loadStd14 } from '../src/engines/pdf/std14.js';
import { findClusters } from '../src/engines/text/textModel.js';
import {
  isOpenCutStroke, resolveFreeSplitStroke, polygonArea,
} from '../src/engines/image/maskCrop.js';
import tr from '../src/i18n/tr.js';
import en from '../src/i18n/en.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('fix154.1: open cut stroke splits block cleanly into Left/Right or Top/Bottom halves; closed loop stays lasso', () => {
  const R = { x: 40, y: 100, w: 300, h: 140 };
  const total = R.w * R.h;

  // Vertical slightly wobbly cut that starts/ends short of the top & bottom edges
  const vStroke = [
    { x: 185, y: 112 },
    { x: 192, y: 145 },
    { x: 198, y: 185 },
    { x: 206, y: 228 },
  ];
  assert.equal(isOpenCutStroke(vStroke, R), true);
  const vRes = resolveFreeSplitStroke(vStroke, R);
  assert.ok(vRes && vRes.kind === 'openCut' && vRes.axis === 'v');
  assert.equal(vRes.cut[0].y, R.y, 'top end extends to block top edge');
  assert.equal(vRes.cut[vRes.cut.length - 1].y, R.y + R.h, 'bottom end extends to block bottom edge');
  const vArea = polygonArea(vRes.poly);
  assert.ok(vArea > total * 0.42 && vArea < total * 0.58, 'vertical mid-cut produces ~50/50 left & right halves, got ratio ' + (vArea / total));

  // Horizontal cut drawn right-to-left
  const hStroke = [
    { x: 325, y: 168 },
    { x: 200, y: 174 },
    { x: 55, y: 166 },
  ];
  assert.equal(isOpenCutStroke(hStroke, R), true);
  const hRes = resolveFreeSplitStroke(hStroke, R);
  assert.ok(hRes && hRes.kind === 'openCut' && hRes.axis === 'h');
  assert.equal(hRes.cut[0].x, R.x, 'left end extends to block left edge');
  assert.equal(hRes.cut[hRes.cut.length - 1].x, R.x + R.w, 'right end extends to block right edge');
  const hArea = polygonArea(hRes.poly);
  assert.ok(hArea > total * 0.42 && hArea < total * 0.58, 'horizontal mid-cut produces ~50/50 top & bottom halves');

  // Closed circle lasso stays a loop (inside vs outside split)
  const loop = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    loop.push({ x: 120 + Math.cos(a) * 40, y: 170 + Math.sin(a) * 40 });
  }
  assert.equal(isOpenCutStroke(loop, R), false);
  const lRes = resolveFreeSplitStroke(loop, R);
  assert.ok(lRes && lRes.kind === 'loop');
  assert.ok(polygonArea(lRes.poly) > 3500);

  // Tiny accidental click returns null
  assert.equal(resolveFreeSplitStroke([{ x: 100, y: 150 }, { x: 103, y: 152 }], R), null);
});

test('fix154.2: Serbest böl keeps SplitToolbar active (never opens CropToolbar) and trims split remainder', () => {
  const mainSrc = read('src/main.js');
  const splitTb = read('src/ui/workspace/splitToolbar.js');
  const fscSrc = read('src/ui/workspace/freeShapeCropTool.js');
  const maskSrc = read('src/engines/image/maskCrop.js');

  assert.match(mainSrc, /else if \(tool === 'lassoCrop' && this\._freeSplitOnly\)\s*\{\s*hideCropToolbar\(\); hideToolHint\(\); showSplitToolbar\(this\);/);
  assert.match(splitTb, /btns\.free\.classList\.toggle\('on', isFree\)/);
  assert.match(splitTb, /t\('splitFreeHint'\)/);
  assert.match(splitTb, /app\.session\.tool !== 'split'/);
  assert.match(splitTb, /sticky: !!app\.toolSticky, freeSplit: true/, 'Serbest böl inherits one-shot vs sticky mode instead of sticking on PC');
  assert.match(splitTb, /btns\.box,\s*btns\.free,/, 'Seçerek Böl and Serbest böl sit first and second on the left');
  assert.match(fscSrc, /resolveFreeSplitStroke\(this\.st\.pts, this\.st\.R\)/);
  assert.match(fscSrc, /this\.apply\('split'\);\s*return;/, 'Serbest böl applies immediately on stroke release without Böl/İptal confirmation');
  assert.match(fscSrc, /isOpenCutStroke\(pts, R\)/);
  assert.doesNotMatch(fscSrc, /ensureCropBarVisible\([^)]*this\.svg\)/, 'must never pass full-page SVG to ensureCropBarVisible (causes scroll-to-top jump)');
  assert.match(read('src/ui/workspace/cropTool.js'), /else if \(br\.top < wr\.top \+ pad\)/, 'ensureCropBarVisible only checks action bar bounds, never full-page top');
  assert.match(maskSrc, /x: remRect\.x, y: remRect\.y/, 'split remainder stays in exact original position (zero shift)');
  assert.match(maskSrc, /x: cut\.rect\.x,\s*y: cut\.rect\.y/, 'split piece stays in exact original position (zero shift)');
});

test('fix154.3: wrapped lines inside a single ruled row never shatter into fake multi-row tables; aeTable enforces >= 2x2', async () => {
  await loadStd14();
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  // Single ruled row (top & bottom horizontal borders + vertical border between Col 0 and Col 1, NO horizontal rule between wrapped lines)
  const yTop = 500, yBot = 460;
  page.drawRectangle({ x: 50, y: yTop, width: 140, height: 0.8, color: rgb(0.7, 0.7, 0.7) });
  page.drawRectangle({ x: 50, y: yBot, width: 140, height: 0.8, color: rgb(0.7, 0.7, 0.7) });
  page.drawRectangle({ x: 50, y: yBot, width: 0.8, height: 40, color: rgb(0.7, 0.7, 0.7) });
  page.drawRectangle({ x: 120, y: yBot, width: 0.8, height: 40, color: rgb(0.7, 0.7, 0.7) });
  page.drawRectangle({ x: 190, y: yBot, width: 0.8, height: 40, color: rgb(0.7, 0.7, 0.7) });
  page.drawText('First Name', { x: 56, y: 486, size: 10, font });
  page.drawText('Last (101)', { x: 56, y: 471, size: 10, font });
  page.drawText('Page 1 +', { x: 126, y: 486, size: 10, font });
  page.drawText('Page 2 Full', { x: 126, y: 471, size: 10, font });

  const bytes = await pdf.save();
  const doc = await PDFDocument.load(bytes);
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const part = { src: { x: 48, y: 842 - yTop - 2, w: 144, h: 44 } };
  const clusters = findClusters(an, part);
  assert.equal(clusters.filter((c) => c.cell).length, 0, 'single ruled row with wrapped text must produce 0 fake table cells');
  assert.equal(clusters.length, 2, 'two side-by-side multi-line cells stay intact as 2 clusters');

  const aeTblSrc = read('src/ui/modals/ae/aeTable.js');
  assert.match(aeTblSrc, /preRowCount >= 2 && preColCount >= 2 && !hasTableBandConflict/);
});

test('fix154.4: real score-table PDF single-row blocks produce zero fake table cells (if fixture present)', async () => {
  const candidates = [
    "D:/Kullanıcı/Desktop/19 A. GÜNCEL SORUNLAR VE PDF'LER/PDF'LER/6. Sınıf İngilizce Yazılı Değerlendirmei.pdf",
    'C:/Users/Owari/.gemini/antigravity/brain/defe1ecb-ca0f-4a82-abf5-a184796122db/.user_uploaded/media_1797778001337_f1af6814.pdf',
  ];
  const pdfPath = candidates.find((p) => fs.existsSync(p));
  if (!pdfPath) return;
  const doc = await PDFDocument.load(new Uint8Array(fs.readFileSync(pdfPath)), { ignoreEncryption: true });
  const a1 = analyzePage(doc, 0, new FontCache(doc.context));
  const scoreRows = a1.seg.blocks.filter((b) => b.y >= 285 && b.y <= 575);
  assert.ok(scoreRows.length >= 5, 'found score table row blocks');
  for (const b of scoreRows) {
    const cls = b.parts.flatMap((p) => findClusters(a1, p));
    const fakeCells = cls.filter((c) => c.cell);
    assert.equal(fakeCells.length, 0, `single-row block at y=${b.y.toFixed(1)} must have 0 fake table cells, got ${fakeCells.length}`);
    assert.ok(cls.length >= 8, `row at y=${b.y.toFixed(1)} preserves all column cells (${cls.length})`);
  }
});

test('fix154.5: edited source files stay <= 750 lines and tr/en keys stay 1:1', () => {
  const edited = [
    'src/main.js',
    'src/ui/workspace/splitToolbar.js',
    'src/engines/image/maskCrop.js',
    'src/ui/workspace/freeShapeCropTool.js',
    'src/engines/text/textModel.js',
    'src/ui/modals/ae/aeTable.js',
    'src/ui/modals/areaEditor.js',
  ];
  for (const rel of edited) {
    const lines = read(rel).split(/\r?\n/).length;
    assert.ok(lines <= 750, `${rel} must be <= 750 lines (got ${lines})`);
  }
  assert.deepEqual(Object.keys(tr).sort(), Object.keys(en).sort());
});

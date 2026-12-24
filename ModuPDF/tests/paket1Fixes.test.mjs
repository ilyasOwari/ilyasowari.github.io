import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } from '../vendor/pdf-lib.esm.min.js';
import { loadPdfLib } from '../src/engines/pdf/pdfLoader.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { dropClippedAway } from '../src/engines/render/glyphGeom.js';
import { isMobileDevice, detectRasterBudget, RasterCache } from '../src/ui/workspace/rasterCache.js';
import { detectDeviceBudget } from '../src/engines/story/storyScheduler.js';
import { shouldAutoResume } from '../src/app/sessionResume.js';
import { CANVA_TEXT_WIDTH_HANDLES_ENABLED, canResizeTextWidth, makeReflowClone, estimateMinWordWidth } from '../src/ui/workspace/textWidthResize.js';
import { applySingleInsertedEdit } from '../src/core/insertedBlocks.js';

test('Paket1.1: mobile RAM detection catches iOS Safari (no deviceMemory) & Android and caps RasterCache + Story budget', async () => {
  const iosEnv = { navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1' } };
  const ipadEnv = { navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 } };
  const androidEnv = { navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/128.0 Mobile Safari/537.36', deviceMemory: 8 } };
  const desktopEnv = { navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0', deviceMemory: 8, hardwareConcurrency: 12 } };

  assert.equal(isMobileDevice(iosEnv), true);
  assert.equal(isMobileDevice(ipadEnv), true);
  assert.equal(isMobileDevice(androidEnv), true);
  assert.equal(isMobileDevice(desktopEnv), false);

  const bIos = detectRasterBudget(iosEnv);
  const bDesk = detectRasterBudget(desktopEnv);
  assert.equal(bIos.mobile, true);
  assert.ok(bIos.limit <= 4 && bIos.maxPixels <= 12e6 && bIos.stashMax <= 10e6);
  assert.equal(bDesk.mobile, false);
  assert.equal(bDesk.limit, 10);

  const sIos = detectDeviceBudget(iosEnv);
  assert.notEqual(sIos.tier, 'high', 'iOS without deviceMemory must not receive desktop high 1.4GB Story tier');

  // trimOffscreen drops non-visible entries
  const rc = new RasterCache({ pages: [{ id: 'p1', w: 595, h: 842 }, { id: 'p2', w: 595, h: 842 }] }, bIos);
  rc.map.set('p1|1.000|0|0|595x842', Promise.resolve({ width: 100, height: 100 }));
  rc.map.set('p2|1.000|0|1|595x842', Promise.resolve({ width: 100, height: 100 }));
  rc.order = ['p1|1.000|0|0|595x842', 'p2|1.000|0|1|595x842'];
  rc.trimOffscreen(new Set(['p1']), { clearStash: true });
  assert.equal(rc.map.size, 1);
  assert.ok(rc.map.has('p1|1.000|0|0|595x842'));
});

test('Paket1.2: 404.html resolves both ilyasowari.com/ModuPDF and github.io/apps/ModuPDF, and sessionResume guards auto-resume', () => {
  const html = fs.readFileSync('404.html', 'utf8');
  assert.match(html, /modupdf/i);
  assert.match(html, /ilyasowari.github.io/);
  assert.ok(html.includes('/apps/ModuPDF/'));
  assert.ok(html.includes('/ModuPDF/'));

  const mkStorage = (init = {}) => {
    const m = new Map(Object.entries(init));
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  };
  const ss = mkStorage({ 'pdfflow.activeDoc': 'doc-1' });
  const saved = { docId: 'doc-1', bytes: new Uint8Array([1, 2, 3]), time: Date.now() };
  assert.equal(shouldAutoResume(saved, { sessionStorage: ss, navType: 'navigate' }), true, 'first cold open resumes active doc');
  assert.equal(shouldAutoResume(saved, { sessionStorage: mkStorage({ 'pdfflow.activeDoc': 'doc-1' }), navType: 'reload' }), false, 'fix197: explicit reload lands on Welcome');
  assert.equal(shouldAutoResume(saved, { sessionStorage: ss }), false, 'second immediate attempt prevented against crash loops');

  // Mobile tab discard (empty sessionStorage, recent localStorage activeDoc)
  const ssEmpty = mkStorage();
  const lsMobile = mkStorage({ 'pdfflow.activeDoc': JSON.stringify({ docId: 'doc-2', ts: Date.now() - 1000 }) });
  assert.equal(shouldAutoResume({ docId: 'doc-2', bytes: new Uint8Array([1]) }, { mobile: true, sessionStorage: ssEmpty, localStorage: lsMobile }), true);
});

test('Paket1.3: Canva I-bar handles enabled, commit(page, label, fn) fixed, _userMaxW preserved on edit, min word width enforced', async () => {
  assert.equal(CANVA_TEXT_WIDTH_HANDLES_ENABLED, true);
  assert.equal(canResizeTextWidth({ inserted: { type: 'text', size: 12 } }), true);

  const twr = fs.readFileSync('src/ui/workspace/textWidthResize.js', 'utf8');
  assert.ok(twr.includes("app.controller.commit(page, 'resize',"), 'commit arg order must be (page, label, fn)');
  assert.ok(!twr.includes("app.controller.commit('resize', page,"), 'reversed commit args must be gone');

  const { next } = makeReflowClone({ type: 'text', size: 12, font: 'Carlito-Regular.ttf', paras: [{ text: 'Hello world from ModuPDF' }] }, 95, 1);
  assert.equal(next.maxW, 95);
  assert.equal(next._userMaxW, true);

  const minLong = estimateMinWordWidth({ size: 12, paras: [{ text: 'Hi Supercalifragilistic' }] });
  const minShort = estimateMinWordWidth({ size: 12, paras: [{ text: 'Hi ok' }] });
  assert.ok(minLong > minShort + 60);

  // applySingleInsertedEdit preserves _userMaxW
  const origBlock = { id: 'b1', x: 10, y: 10, bw: 95, bh: 40, s: 1, inserted: next };
  const res = await applySingleInsertedEdit(origBlock, [{ type: 'text', edit: { paras: [{ text: 'Hello edited world from ModuPDF' }] } }], undefined, null, 595);
  assert.equal(res, true);
  assert.equal(origBlock.inserted.maxW, 95, 'user-resized maxW must be preserved after editing');
  assert.equal(origBlock.inserted._userMaxW, true);
});

test('Paket1.4: Universal fix prevents horizontally clipped strips from producing duplicate/overlapping text atoms and drops co-located clipped glyph records', async () => {
  // Synthetic PDF: same sentence drawn 3 times with adjacent horizontal clip windows
  const d = await PDFDocument.create();
  const page = d.addPage([500, 300]);
  const font = await d.embedFont(StandardFonts.Helvetica);
  const full = 'a. Ece: I am responsible for helping.';
  const strips = [
    [40, 140],
    [140, 210],
    [210, 360],
  ];
  for (const [x0, x1] of strips) {
    page.pushOperators(pushGraphicsState(), rectangle(x0, 190, x1 - x0, 24), clip(), endPath());
    page.drawText(full, { x: 40, y: 198, size: 12, font, color: rgb(0, 0, 0) });
    page.pushOperators(popGraphicsState());
  }
  const { doc } = await loadPdfLib(await d.save());
  const an = analyzePage(doc, 0, new FontCache(doc.context));
  const atoms = an.seg.textAtoms;
  assert.equal(atoms.filter((a) => a.glyphs.some((g) => g.clipped)).length, 0, 'no text atom may contain clipped-away glyphs');
  assert.equal(atoms.length, 1, '3 adjacent clipped strips merge into 1 clean non-overlapping line atom');
  assert.equal(atoms[0].text.trim(), full);

  // dropClippedAway must not keep 3 copies when 1 is shown and 2 are clipped at identical origin
  const scale = 2;
  const recs = an.interp.glyphs.map((g) => ({
    d: 'M0 0L4 0L4 8L0 8Z',
    m: [scale, 0, 0, -scale, (an.M[0] * g.x + an.M[2] * g.y + an.M[4]) * scale, (an.M[1] * g.x + an.M[3] * g.y + an.M[5]) * scale],
    fill: '#000',
    alpha: 1,
    uni: g.uni,
  }));
  const out = dropClippedAway({ recs, scale }, an);
  const visibleCount = an.interp.glyphs.filter((g) => {
    const c = g.clip, b = g.bbox, e = 0.05;
    return !(c && b && (b.x1 <= c.x0 + e || b.x0 >= c.x1 - e || b.y1 <= c.y0 + e || b.y0 >= c.y1 - e));
  }).length;
  assert.equal(out.recs.length, visibleCount, 'dropClippedAway keeps exact visible glyph count');
});

test('Paket1.5: pdfPagePickerModal renders directly onto 110px canvases without JPEG blob overhead and releases canvases on close', () => {
  const src = fs.readFileSync('src/ui/modals/pdfPagePickerModal.js', 'utf8');
  assert.match(src, /renderPageThumbCanvas/);
  assert.doesNotMatch(src, /renderPageThumbFast/);
  assert.match(src, /const THUMB_W = 110;/);
  assert.ok(src.includes('c.canvas.width = 0; c.canvas.height = 0;'));
});

test('Paket1.6: all touched/added source files stay <= 750 lines', () => {
  const files = [
    'src/ui/workspace/rasterCache.js',
    'src/ui/workspace/previewStash.js',
    'src/engines/story/storyScheduler.js',
    'src/app/sessionResume.js',
    'src/main.js',
    'src/ui/workspace/textWidthResize.js',
    'src/core/insertedBlocks.js',
    'src/engines/segmentation/atoms.js',
    'src/engines/render/glyphGeom.js',
    'src/ui/modals/pdfPagePickerModal.js',
    '404.html',
  ];
  for (const f of files) {
    const n = fs.readFileSync(f, 'utf8').split(/\r?\n/).length;
    assert.ok(n <= 750, `${f} exceeded 750 lines (${n})`);
  }
});

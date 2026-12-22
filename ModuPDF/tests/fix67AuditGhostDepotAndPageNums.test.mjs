import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts } from '../vendor/pdf-lib.esm.min.js';
import { Session } from '../src/core/session.js';
import { Controller } from '../src/core/controller.js';
import { EventBus } from '../src/core/eventBus.js';
import { ImageStore, useImageStore } from '../src/core/imageStore.js';
import { buildOutput } from '../src/engines/export/exporter.js';
import { depotCommands } from '../src/app/depotCommands.js';
import { classifyPageTier } from '../src/engines/story/pageModes.js';
import { defaultPageNums, pageNumberSpot, resolvePageNumMargin } from '../src/model/pageNumbers.js';
import { icon } from '../assets/icons/icons.js';

test('Ghost/invisible block audit: pageView uses per-element paintTok and classifyPageTier keeps vector words out of safePatch', () => {
  const pvSrc = fs.readFileSync(new URL('../src/ui/workspace/pdfPageView.js', import.meta.url), 'utf8');
  assert.match(pvSrc, /paintTok\s*!==\s*el\._paintTok/);
  assert.doesNotMatch(pvSrc, /if\s*\(\s*token\s*!==\s*this\.token\s*\|\|\s*!c\.isConnected\s*\)/);
  assert.match(pvSrc, /PREVIEW_MAX\s*=\s*60/);
  assert.match(pvSrc, /pickEvictKey/);
  assert.match(pvSrc, /if\s*\(!needsPrev\s*&&\s*pageG\s*&&\s*gsvg\)\s*dropIfBlank/);

  // A page with 6 readable vector words + 55% visual area must stay 'modular' (clickable blocks), NOT 'safePatch' (empty blocks)
  const glyphs = Array.from({ length: 30 }, (_, i) => ({
    uni: i % 5 === 4 ? ' ' : 'A',
    space: i % 5 === 4,
    Tr: 0,
    ub: { x0: 40 + i * 7, y0: 100, x1: 46 + i * 7, y1: 112 },
    hsize: 11,
  }));
  const an = {
    geo: { width: 595, height: 842 },
    interp: { failed: false, glyphs },
    atoms: {
      gfx: [{ kind: 'image', b: { x0: 40, y0: 200, x1: 540, y1: 780 } }],
      bgItems: [],
    },
    seg: { textAtoms: [{ text: 'AAAAA AAAAA AAAAA', decor: false }] },
  };
  const tierInfo = classifyPageTier(an);
  assert.notEqual(tierInfo.tier, 'safePatch', 'pages with real vector words must not wipe blocks via safePatch');
});

test('DEPO UI polish: monochrome SVG icon, no emoji, hidden when empty, right:34px spacing, and no black outline', () => {
  const svg = icon('depot');
  assert.match(svg, /<svg/);
  const panelSrc = fs.readFileSync(new URL('../src/ui/workspace/depotPanel.js', import.meta.url), 'utf8');
  assert.doesNotMatch(panelSrc, /📦/);
  assert.match(panelSrc, /icon\('depot'/);
  assert.match(panelSrc, /classList\.toggle\('is-empty'/);

  const cssSrc = fs.readFileSync(new URL('../src/styles/depot.css', import.meta.url), 'utf8');
  assert.match(cssSrc, /right:\s*34px/);
  assert.match(cssSrc, /\.depot-panel\.is-empty/);
  assert.match(cssSrc, /\.depot-panel button\s*\{\s*outline:\s*none;\s*\}/);
});

test('DEPO Auto-Pack supports insertPos (top / bottom) and replaceExisting with single Ctrl+Z undo and clean PDF export', async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([595, 842]);
  p1.drawText('Question One Content', { x: 50, y: 760, size: 14, font });
  const p2 = doc.addPage([595, 842]);
  p2.drawText('Question Two Content', { x: 50, y: 760, size: 14, font });
  const pdfBytes = await doc.save();

  const imgStore = new ImageStore();
  useImageStore(imgStore);
  const session = await Session.open(pdfBytes, 'exam.pdf');
  session.ensurePage(session.pages[0]);
  session.ensurePage(session.pages[1]);
  const origPageIds = session.pages.map((p) => p.id);

  const bus = new EventBus();
  const controller = new Controller(session, bus);
  const app = Object.assign({
    session,
    controller,
    currentPage: () => session.pages[0],
    select: () => {},
    workspace: { view: () => null, scrollToPage: () => {} },
  }, depotCommands);

  app.initDepot();
  app.addSelectionToDepot(session.pages[0], [session.pages[0].blocks[0].id]);
  app.addSelectionToDepot(session.pages[1], [session.pages[1].blocks[0].id]);
  assert.equal(app.depot.count(), 2);

  // 1. insertPos: 'top' -> new blank page placed BEFORE existing pages
  const resTop = await app.autoPackDepot({ insertPos: 'top', replaceExisting: false, spacing: 'normal' });
  assert.ok(resTop);
  assert.equal(session.pages.length, 3);
  assert.equal(session.pages[0].srcIndex, null);
  assert.deepEqual(session.pages.slice(1).map((p) => p.id), origPageIds);

  // Undo restores original 2 pages
  controller.undo(session.pages[0]);
  assert.deepEqual(session.pages.map((p) => p.id), origPageIds);

  // 2. replaceExisting: true -> deletes existing pages, keeps ONLY newly packed blank page, exports valid PDF, and undoes cleanly!
  const resRep = await app.autoPackDepot({ replaceExisting: true, spacing: 'tight', fitToPage: true });
  assert.ok(resRep);
  assert.equal(session.pages.length, 1);
  assert.equal(session.pages[0].srcIndex, null);
  assert.equal(session.pages[0].blocks.length, 2);

  const outBytes = await buildOutput(session);
  const outDoc = await PDFDocument.load(outBytes);
  assert.equal(outDoc.getPageCount(), 1);

  // Single Ctrl+Z brings back BOTH deleted original pages!
  controller.undo(session.pages[0]);
  assert.deepEqual(session.pages.map((p) => p.id), origPageIds);
  if (session.pdfjs) await session.pdfjs.destroy();
});

test('Page numbers support lower edge margin (down to 4pt), legacy fallback, and interactive double-click/drag badge', () => {
  const def = defaultPageNums();
  assert.equal(def.margin, 24);

  const page = { w: 595, h: 842 };
  const spotDefault = pageNumberSpot({ on: true, pos: 'bc', size: 11, margin: 24 }, page, 14);
  const spotLower = pageNumberSpot({ on: true, pos: 'bc', size: 11, margin: 8 }, page, 14);
  assert.equal(spotDefault.y, 842 - 24);
  assert.equal(spotLower.y, 842 - 8);
  assert.ok(spotLower.y > spotDefault.y, 'smaller margin moves bottom page number closer to bottom edge');

  // Legacy config without margin falls back to ~3.5% page height
  const legacyM = resolvePageNumMargin({ on: true, pos: 'bc', size: 11 }, page);
  assert.equal(legacyM, Math.round(842 * 0.035));

  const badgeSrc = fs.readFileSync(new URL('../src/ui/workspace/pageNumBadge.js', import.meta.url), 'utf8');
  assert.match(badgeSrc, /addEventListener\('dblclick'/);
  assert.match(badgeSrc, /cmd\('pageNums'\)/);
});

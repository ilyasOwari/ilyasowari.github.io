import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';
import { FontCache } from '../src/engines/pdf/fonts.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { compressPdfMaximum } from '../src/engines/export/pdfCompressMax.js';
import { findSuspectOccludedGlyphs } from '../src/engines/story/storyOcclusion.js';
import { setPdfjsWorkerPoolSize, getPdfjsWorkerPoolSize, getPdfjsBackgroundPoolSize } from '../src/engines/render/pdfjs.js';
import { setMaxConcurrentRenders, getMaxConcurrentRenders, getMaxBackgroundRenders } from '../src/engines/render/preview.js';
import { StoryQueue } from '../src/app/storyQueue.js';

const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/' +
  '2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QA' +
  'FAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwD' +
  'AQACEQMRAD8AKwA//9k=',
  'base64',
);

test('fix101.1: compressPdfMaximum strips pixel-occluded buried draft text while keeping visible foreground heading', async () => {
  const src = await PDFDocument.create();
  const font = await src.embedFont(StandardFonts.Helvetica);
  const pg = src.addPage([595, 842]);
  // 1) Buried old draft heading painted FIRST
  pg.drawText('OLD BURIED DRAFT HEADING', { x: 100, y: 740, size: 18, font, color: rgb(0, 0, 0) });
  // 2) Opaque cream pill painted OVER the buried draft
  pg.drawRectangle({ x: 80, y: 725, width: 420, height: 42, color: rgb(1, 0.98, 0.9) });
  // 3) Visible red heading painted ON TOP of the cream pill
  pg.drawText('VISIBLE NEW HEADING', { x: 110, y: 740, size: 18, font, color: rgb(0.75, 0.1, 0.1) });

  const srcBytes = await src.save({ useObjectStreams: false, objectsPerTick: Infinity });
  const res = await compressPdfMaximum(srcBytes, {
    dpi: 150,
    skipLightweight: false,
    allowLarger: true,
    renderBgJpeg: async () => new Uint8Array(TINY_JPEG),
    verifyOccludedGlyphs: (_an, suspects) => {
      // Simulate pixel-exact proof: every glyph of the buried draft under the opaque pill is occluded
      for (const g of suspects) g._occluded = true;
    },
  });

  const outDoc = await PDFDocument.load(res.bytes);
  const anOut = analyzePage(outDoc, 0, new FontCache(outDoc.context));
  const outText = anOut.interp.glyphs.map((g) => g.uni).join('');
  assert.ok(!outText.includes('OLD BURIED DRAFT'), `buried text leaked into max-compressed PDF: ${outText}`);
  assert.ok(outText.includes('VISIBLE NEW HEADING'), `visible heading missing: ${outText}`);
});

test('fix101.2: real Page 16 of ortaokulkasim2026.pdf (if present) strips buried draft heading in compressPdfMaximum', async () => {
  const realPdf = 'F:\\İndirilenler\\6af96ff2c0ddd811936690_ortaokulkasim2026.pdf';
  if (!fs.existsSync(realPdf)) return;
  const fullDoc = await PDFDocument.load(fs.readFileSync(realPdf), { ignoreEncryption: true });
  const single = await PDFDocument.create({ updateMetadata: false });
  const [p16] = await single.copyPages(fullDoc, [15]);
  single.addPage(p16);
  const p16Bytes = await single.save({ useObjectStreams: false, objectsPerTick: Infinity });

  let sawBuriedDraftSuspects = 0;
  const res = await compressPdfMaximum(p16Bytes, {
    dpi: 150,
    skipLightweight: false,
    allowLarger: true,
    renderBgJpeg: async () => new Uint8Array(TINY_JPEG),
    verifyOccludedGlyphs: (_an, suspects) => {
      // Mark buried draft heading glyphs (paintSeq < 102, underneath blue watercolor + cream pill)
      for (const g of suspects) {
        if (g.paintSeq < 102) {
          g._occluded = true;
          sawBuriedDraftSuspects++;
        }
      }
    },
  });

  assert.ok(sawBuriedDraftSuspects >= 40, `expected buried Page 16 heading suspects, got ${sawBuriedDraftSuspects}`);
  const outDoc = await PDFDocument.load(res.bytes);
  const anOut = analyzePage(outDoc, 0, new FontCache(outDoc.context));
  const outText = anOut.interp.glyphs.map((g) => g.uni).join('');
  assert.ok(!outText.includes('Sıkı Durun'), `buried draft text leaked on exported Page 16: ${outText.slice(0, 200)}`);
  assert.ok(outText.includes('ilginç bir bilgiye'), 'visible red heading must remain on exported Page 16');
  assert.ok(outText.includes('1959'), 'body text must remain on exported Page 16');
  // Verify findSuspectOccludedGlyphs actually finds the buried glyphs statically
  const anSrc = analyzePage(single, 0, new FontCache(single.context));
  const sus = findSuspectOccludedGlyphs(anSrc, anSrc.geo.width, anSrc.geo.height);
  assert.ok(sus.some((g) => g.paintSeq < 102));
});

test('fix101.3: official pdf.js PDFWorker pool, dynamic render concurrency, 1x glyph lift, and fast export invariants', async () => {
  // Pool scaling & reset through StoryQueue.enqueueAllFast()
  const app = {
    session: {
      pages: Array.from({ length: 4 }, (_, i) => ({
        id: `p${i + 1}`, srcIndex: i, _storyConverted: false, _targetTier: 'flatBg', storyPending: true, version: 0,
      })),
    },
    workspace: { currentPageId: () => 'p1' },
  };
  let peakPdfWorkers = 0, peakRenderSlots = 1; let fgPool = 0, fgSlots = 0;
  const q = new StoryQueue(app, {
    yieldMs: 0,
    autoTrickle: false,
    budget: { cores: 12, interactionPauseMs: 500 },
    convertPage: async (_s, pg) => {
      fgPool = Math.max(fgPool, getPdfjsWorkerPoolSize()); fgSlots = Math.max(fgSlots, getMaxConcurrentRenders());
      peakPdfWorkers = Math.max(peakPdfWorkers, getPdfjsBackgroundPoolSize());
      peakRenderSlots = Math.max(peakRenderSlots, getMaxBackgroundRenders());
      await new Promise((r) => setTimeout(r, 15));
      pg._storyConverted = true;
      return { converted: true };
    },
  });
  q.enqueueAllFast();
  await q.activePromise;
  assert.equal(peakPdfWorkers, 5, 'background PDFWorker lane must scale to 5 during fast mode on 12-core devices');
  assert.equal(peakRenderSlots, 5, 'background render lane must scale to 5 during fast mode on 12-core devices');
  assert.ok(fgPool === 0 || fgPool === 1, 'foreground PDFWorker lane stays isolated at 1');
  assert.ok(fgSlots === 0 || fgSlots === 2, 'foreground render lane stays isolated at 2');
  assert.equal(getPdfjsWorkerPoolSize(), 1, 'official PDFWorker pool must reset to 1 after completion');
  assert.equal(getMaxConcurrentRenders(), 2, 'preview render concurrency must reset to 2 after completion');
  setPdfjsWorkerPoolSize(1);
  setMaxConcurrentRenders(2);

  // Verify speed & cleanliness invariants in source files
  const glyphsSrc = fs.readFileSync('./src/engines/story/storyGlyphs.js', 'utf8');
  assert.match(glyphsSrc, /const SCALE = 1;/, 'storyGlyphs must capture vector glyph outlines at 1x scale');

  const expSrc = fs.readFileSync('./src/engines/export/exporter.js', 'utf8');
  assert.ok(expSrc.includes('objectsPerTick: Infinity'), 'exporter.js must bypass 50-objects-per-tick sleep');

  const cmpSrc = fs.readFileSync('./src/engines/export/pdfCompress.js', 'utf8');
  assert.ok(cmpSrc.includes('objectsPerTick: Infinity'), 'pdfCompress.js must bypass 50-objects-per-tick sleep');

  const cmpMaxSrc = fs.readFileSync('./src/engines/export/pdfCompressMax.js', 'utf8');
  assert.ok(cmpMaxSrc.includes('objectsPerTick: Infinity') && cmpMaxSrc.includes('markPixelOccludedGlyphs'));

  const actSrc = fs.readFileSync('./src/app/appActions.js', 'utf8');
  assert.ok(actSrc.includes('buildOutput(s, { skipUntouchedStory: true })'), 'save() must skip untouched Story pages');

  const compSrc = fs.readFileSync('./src/engines/export/pageComposer.js', 'utf8');
  assert.ok(compSrc.includes('isStoryWipe') && compSrc.includes('g._occluded'));
});




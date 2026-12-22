import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, PDFObjectCopier, PDFName } from '../vendor/pdf-lib.esm.min.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import { isPageChanged } from '../src/engines/export/exporter.js';
import { snapshotPage } from '../src/core/history.js';
import { convertStoryPage } from '../src/engines/story/storyConvert.js';
import { filterStream, cloneResources, addXObjects } from '../src/engines/pdf/filter.js';
import { analyzePage } from '../src/engines/pdf/analyze.js';
import { FontCache } from '../src/engines/pdf/fonts.js';

test('fix93.1: StoryQueue.pauseForExport() clears unstarted queued pages and awaits only the 1 in-flight job', async () => {
  const pages = Array.from({ length: 40 }, (_, i) => ({
    id: `p${i + 1}`, srcIndex: i, _storyConverted: false, _targetTier: 'flatBg', storyPending: true, version: 0,
  }));
  const app = { session: { pages }, workspace: { currentPageId: () => 'p1' } };
  let started = 0;
  const q = new StoryQueue(app, {
    yieldMs: 0,
    autoTrickle: false,
    convertPage: async (_s, pg) => {
      started++;
      await new Promise((r) => setTimeout(r, 25));
      pg._storyConverted = true;
      return { converted: true };
    },
  });
  q.enqueueAll();
  await new Promise((r) => setTimeout(r, 5));
  await q.pauseForExport();
  assert.equal(q.queue.length, 0, 'queued unstarted pages must be cleared before export');
  assert.ok(started <= 2, `export must not wait for all 40 pages (started=${started})`);
  assert.equal(q.cancelled, false, 'pauseForExport must not permanently cancel future navigation');
});

test('fix93.2: isPageChanged keeps default true for _storyConverted and skips untouched Story pages when skipUntouchedStory=true', () => {
  const page = {
    id: 'p1', srcIndex: 0, w: 595, h: 842, _storyConverted: true,
    blocks: [{ id: 'b1', x: 10, y: 20, bw: 100, bh: 20, kind: 'inserted' }],
    deleted: [], erase: [],
  };
  page.initial = snapshotPage(page);
  assert.equal(isPageChanged(page), true, 'default buildOutput / save must still treat _storyConverted as changed');
  assert.equal(isPageChanged(page, { skipUntouchedStory: true }), false, 'untouched Story page skipped during compressed export');
  page.blocks[0].x = 55;
  assert.equal(isPageChanged(page, { skipUntouchedStory: true }), true, 'edited Story page must still be recomposed');
});

test('fix93.3: storyConvert skips unused setImageInk(base) when paperRgb is null and keeps it when paperRgb is non-null', async () => {
  const makeSession = () => ({
    analysis: () => ({
      geo: { width: 200, height: 200 },
      M: [1, 0, 0, -1, 0, 200],
      interp: {
        glyphs: [],
        items: [
          { kind: 'image', bbox: { x0: 0, y0: 0, x1: 200, y1: 200 }, soft: true, ca: 1 },
        ],
      },
      atoms: { gfx: [], bgItems: [] },
    }),
  });
  const makeCanvas = (r, g, b, a) => ({
    width: 20, height: 20,
    getContext: () => ({
      getImageData: () => {
        const data = new Uint8ClampedArray(20 * 20 * 4);
        for (let i = 0; i < data.length; i += 4) { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a; }
        return { data };
      },
      putImageData() {},
      save() {}, restore() {}, fillRect() {},
    }),
    toDataURL: () => 'data:image/jpeg;base64,AA==',
  });

  // Case A: dark gradient / no paper border -> paperRgb === null -> setImageInk must be skipped
  let callsDark = 0;
  const pgA = { id: 'pa', srcIndex: 0, w: 200, h: 200 };
  await convertStoryPage(makeSession(), pgA, {
    renderVisualLayer: async () => { callsDark++; return makeCanvas(30, 50, 70, 255); },
  });
  assert.equal(callsDark, 1, 'only 1 renderVisualLayer call (base) when paperRgb is null (baseInk skipped, png1 skipped for 0 groups)');

  // Case B: white paper border -> paperRgb !== null -> setImageInk runs
  let callsWhite = 0;
  const pgB = { id: 'pb', srcIndex: 0, w: 200, h: 200 };
  await convertStoryPage(makeSession(), pgB, {
    renderVisualLayer: async () => { callsWhite++; return makeCanvas(255, 255, 255, 255); },
  });
  assert.equal(callsWhite, 2, 'base + baseInk must run when paperRgb is non-null');
});

test('fix93.4: shared Resources copy across 4 layers on real Page 1 (if present) avoids 4x copier overhead', async () => {
  const realPdf = 'F:\\İndirilenler\\6af96ff2c0ddd811936690_ortaokulkasim2026.pdf';
  if (!fs.existsSync(realPdf)) return;
  const srcDoc = await PDFDocument.load(fs.readFileSync(realPdf), { ignoreEncryption: true });
  const an = analyzePage(srcDoc, 0, new FontCache(srcDoc.context));
  const tmp = await PDFDocument.create({ updateMetadata: false });
  const copier = PDFObjectCopier.for(srcDoc.context, tmp.context);
  const sharedRes = copier.copy(cloneResources(srcDoc.context, an.page.node.Resources()));
  for (let k = 0; k < 4; k++) {
    const filt = filterStream(srcDoc, an.rec, { removeGlyph: () => true, dropItem: () => false });
    const pageRes = sharedRes.clone(tmp.context);
    if (filt.extraXObjects.size) addXObjects(srcDoc.context, pageRes, filt.extraXObjects);
    const pg = tmp.addPage([an.geo.width, an.geo.height]);
    pg.node.set(PDFName.of('Resources'), pageRes);
    pg.node.set(PDFName.of('Contents'), tmp.context.register(tmp.context.flateStream(filt.bytes)));
  }
  const bytes = await tmp.save({ useObjectStreams: false });
  assert.equal(tmp.getPageCount(), 4);
  assert.ok(bytes.byteLength < 10e6, `shared 4-layer doc should stay compact (~7MB), got ${(bytes.byteLength / 1e6).toFixed(2)} MB`);
});

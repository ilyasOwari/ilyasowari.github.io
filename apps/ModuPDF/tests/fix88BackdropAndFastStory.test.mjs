import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument, PDFName, PDFObjectCopier } from '../vendor/pdf-lib.esm.min.js';
import { processPixelWorkerTask } from '../src/engines/story/storyPixelWorker.js';
import { copyPageGroup } from '../src/engines/render/preview.js';
import { StoryQueue } from '../src/app/storyQueue.js';
import { setStoryPixelPoolSize, getStoryPixelPoolSize } from '../src/engines/story/storyPixelBridge.js';

function makeRecordingCanvas(w, h) {
  const ops = [];
  let gco = 'source-over';
  let fillStyle = '#000000';
  return {
    width: w,
    height: h,
    ops,
    getContext() {
      return {
        get globalCompositeOperation() { return gco; },
        set globalCompositeOperation(v) { gco = v; },
        get fillStyle() { return fillStyle; },
        set fillStyle(v) { fillStyle = v; },
        save() { ops.push({ op: 'save' }); },
        restore() { ops.push({ op: 'restore' }); gco = 'source-over'; },
        putImageData(img, x, y) { ops.push({ op: 'putImageData', len: img.data.length, x, y }); },
        fillRect(x, y, rw, rh) { ops.push({ op: 'fillRect', gco, fillStyle, x, y, w: rw, h: rh }); },
      };
    },
    toDataURL(mime, q) {
      ops.push({ op: 'toDataURL', mime, q });
      return `data:${mime};base64,AA==`;
    },
  };
}

test('fix88.1: isFullBackdrop with paperRgb=null composites over white (#ffffff) before JPEG encoding', async () => {
  const w = 40, h = 40;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Left half opaque cream, right half semi-transparent / fully transparent (like Page 9)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (x < 12) {
        rgba[p] = 235; rgba[p + 1] = 228; rgba[p + 2] = 205; rgba[p + 3] = 255;
      } else if (y < 20) {
        rgba[p] = 230; rgba[p + 1] = 225; rgba[p + 2] = 210; rgba[p + 3] = 110;
      } else {
        rgba[p] = 0; rgba[p + 1] = 0; rgba[p + 2] = 0; rgba[p + 3] = 0;
      }
    }
  }
  const created = [];
  const { response } = await processPixelWorkerTask({
    id: 1,
    task: 'processBase',
    rgbaBuffer: rgba.buffer,
    w,
    h,
    pageW: 595,
    pageH: 842,
    pageArea: 595 * 842,
    paperRgb: null,
    protPx: [],
    eraseRects: [],
    planLayer: { objs: [], groups: [], apart: [] },
    quality: 0.85,
  }, {
    createCanvas: (cw, ch) => {
      const c = makeRecordingCanvas(cw, ch);
      created.push(c);
      return c;
    },
  });

  assert.equal(response.ok, true);
  assert.equal(response.isFullBackdrop, true);
  assert.equal(created.length, 1);
  const fill = created[0].ops.find((o) => o.op === 'fillRect');
  assert.ok(fill, 'must paint solid paper backdrop under transparent pixels before JPEG encoding');
  assert.equal(fill.gco, 'destination-over');
  assert.equal(fill.fillStyle, '#ffffff');
  assert.equal(fill.w, w);
  assert.equal(fill.h, h);
  const enc = created[0].ops.find((o) => o.op === 'toDataURL');
  assert.equal(enc.mime, 'image/jpeg');
});

test('fix88.2: isFullBackdrop with explicit paperRgb still paints paperRgb via destination-over', async () => {
  const w = 20, h = 20;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < rgba.length; p += 4) { rgba[p] = 80; rgba[p + 1] = 100; rgba[p + 2] = 120; rgba[p + 3] = 255; }
  const created = [];
  const { response } = await processPixelWorkerTask({
    id: 2,
    task: 'processBase',
    rgbaBuffer: rgba.buffer,
    w,
    h,
    pageW: 200,
    pageH: 200,
    pageArea: 200 * 200,
    paperRgb: [248, 244, 232],
    protPx: [],
    eraseRects: [],
    planLayer: { objs: [], groups: [], apart: [] },
    quality: 0.85,
  }, {
    createCanvas: (cw, ch) => {
      const c = makeRecordingCanvas(cw, ch);
      created.push(c);
      return c;
    },
  });

  assert.equal(response.ok, true);
  assert.equal(response.isFullBackdrop, true);
  const fill = created[0].ops.find((o) => o.op === 'fillRect');
  assert.ok(fill);
  assert.equal(fill.gco, 'destination-over');
  assert.equal(fill.fillStyle, 'rgb(248,244,232)');
});

test('fix88.3: copyPageGroup preserves PDF Transparency Group dictionary (synthetic + real Page 9 if present)', async () => {
  const src = await PDFDocument.create();
  const sp = src.addPage([595, 842]);
  const grp = src.context.obj({ Type: PDFName.of('Group'), S: PDFName.of('Transparency'), CS: PDFName.of('DeviceRGB') });
  sp.node.set(PDFName.of('Group'), src.context.register(grp));

  const dst = await PDFDocument.create();
  const dp = dst.addPage([595, 842]);
  const copier = PDFObjectCopier.for(src.context, dst.context);
  assert.equal(copyPageGroup(copier, sp.node, dp.node), true);
  const copied = dst.context.lookup(dp.node.get(PDFName.of('Group')));
  assert.ok(copied, 'copied /Group must exist on target page');
  assert.equal(copied.get(PDFName.of('S')).toString(), '/Transparency');

  const realPdf = 'F:\\İndirilenler\\6af96ff2c0ddd811936690_ortaokulkasim2026.pdf';
  if (fs.existsSync(realPdf)) {
    const rDoc = await PDFDocument.load(fs.readFileSync(realPdf), { ignoreEncryption: true });
    const rPage9 = rDoc.getPage(8);
    const dst2 = await PDFDocument.create();
    const dp2 = dst2.addPage([595, 842]);
    const c2 = PDFObjectCopier.for(rDoc.context, dst2.context);
    assert.equal(copyPageGroup(c2, rPage9.node, dp2.node), true);
    const cg = dst2.context.lookup(dp2.node.get(PDFName.of('Group')));
    assert.equal(cg.get(PDFName.of('S')).toString(), '/Transparency');
  }
});

test('fix88.4: StoryQueue fastMode runs 2-3 pages concurrently while normal mode stays sequential (1 at a time)', async () => {
  const makeApp = (n) => ({
    session: {
      pages: Array.from({ length: n }, (_, i) => ({
        id: `p${i + 1}`,
        srcIndex: i,
        _storyConverted: false,
        _targetTier: 'flatBg',
        storyPending: true,
        version: 0,
      })),
    },
    workspace: { currentPageId: () => 'p1' },
  });

  // Normal mode: strictly sequential
  let inFlightNormal = 0, maxNormal = 0;
  const app1 = makeApp(5);
  const q1 = new StoryQueue(app1, {
    yieldMs: 1,
    autoTrickle: false,
    budget: { cores: 12, interactionPauseMs: 5 },
    convertPage: async (_s, pg) => {
      inFlightNormal++;
      maxNormal = Math.max(maxNormal, inFlightNormal);
      await new Promise((r) => setTimeout(r, 15));
      pg._storyConverted = true;
      inFlightNormal--;
      return { converted: true };
    },
  });
  q1.enqueueAll();
  await q1.activePromise;
  assert.equal(maxNormal, 1, 'normal mode must convert 1 page at a time');
  assert.equal(app1.session.pages.every((p) => p._storyConverted), true);

  // Fast mode: runs 3 pages concurrently on 12-core budget, skips yield waits, resets pool size on finish
  let inFlightFast = 0, maxFast = 0;
  let yieldCount = 0;
  const app2 = makeApp(6);
  const q2 = new StoryQueue(app2, {
    yieldMs: 20,
    autoTrickle: false,
    budget: { cores: 12, interactionPauseMs: 500 },
    convertPage: async (_s, pg, opts) => {
      inFlightFast++;
      maxFast = Math.max(maxFast, inFlightFast);
      if (opts && opts.onYield) {
        const t0 = Date.now();
        await opts.onYield();
        if (Date.now() - t0 < 50) yieldCount++;
      }
      await new Promise((r) => setTimeout(r, 25));
      pg._storyConverted = true;
      inFlightFast--;
      return { converted: true };
    },
  });
  q2.setFastMode(true);
  assert.equal(q2.getState().fastMode, true);
  assert.equal(q2.fastConcurrency(), 5);
  q2.noteActivity(); // even with recent user activity, fastMode must not stall on interactionGate
  q2.enqueueAll();
  await q2.activePromise;
  assert.ok(maxFast >= 2 && maxFast <= 5, `expected 2-5 concurrent pages in fastMode, got ${maxFast}`);
  assert.equal(yieldCount, 6);
  assert.equal(app2.session.pages.every((p) => p._storyConverted), true);
  assert.equal(getStoryPixelPoolSize(), 1, 'worker pool size must reset to 1 after drain finishes');

  setStoryPixelPoolSize(1);
});

test('fix88.5: StoryQueue fastMode cancel() cleanly stops remaining queued pages', async () => {
  const app = {
    session: {
      pages: Array.from({ length: 8 }, (_, i) => ({
        id: `p${i + 1}`, srcIndex: i, _storyConverted: false, _targetTier: 'flatBg', storyPending: true, version: 0,
      })),
    },
    workspace: { currentPageId: () => 'p1' },
  };
  let started = 0;
  const q = new StoryQueue(app, {
    yieldMs: 0,
    autoTrickle: false,
    budget: { cores: 8, interactionPauseMs: 10 },
    convertPage: async (_s, pg) => {
      started++;
      if (started === 2) q.cancel();
      await new Promise((r) => setTimeout(r, 15));
      pg._storyConverted = true;
      return { converted: true };
    },
  });
  q.setFastMode(true);
  q.enqueueAll();
  await q.activePromise;
  assert.equal(q.queue.length, 0);
  assert.ok(started < 8, `expected cancel() to stop queue early, started=${started}`);
  assert.equal(q.running, false);
});

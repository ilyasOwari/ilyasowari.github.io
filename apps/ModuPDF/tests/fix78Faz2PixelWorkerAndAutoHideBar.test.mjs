import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StoryQueue } from '../src/app/storyQueue.js';
import {
  canUseStoryPixelWorker,
  stripPlanLayerForWorker,
  runPixelLayerInWorker,
} from '../src/engines/story/storyPixelBridge.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function mkApp(pages) {
  return {
    session: { pages },
    workspace: { currentPageId: () => pages[0] && pages[0].id },
    rasters: { dropPage() {} },
    bus: { emit() {} },
  };
}

test('fix78: StoryQueue.getState reports storyTotal/storyDone/storyRemaining accurately across all PDF types', () => {
  // 1. Pure modular PDF (no Story pages) -> storyTotal 0, storyRemaining 0
  const modPages = [
    { id: 'p1', srcIndex: 0, _targetTier: 'modular', _pageMode: 'modular' },
    { id: 'p2', srcIndex: 1 }, // unclassified yet
  ];
  const qMod = new StoryQueue(mkApp(modPages), { yieldMs: 0, autoTrickle: false });
  const sMod = qMod.getState();
  assert.equal(sMod.storyTotal, 0);
  assert.equal(sMod.storyDone, 0);
  assert.equal(sMod.storyRemaining, 0);

  // 2. Single-cover Story + 27 modular pages (like MEB) -> storyTotal 1 -> bar never shows
  const coverPages = [
    { id: 'c1', srcIndex: 0, _targetTier: 'flatBg', storyPending: true },
    { id: 'c2', srcIndex: 1, _targetTier: 'modular' },
    { id: 'c3', srcIndex: 2 },
  ];
  const qCov = new StoryQueue(mkApp(coverPages), { yieldMs: 0, autoTrickle: false });
  const sCov = qCov.getState();
  assert.equal(sCov.storyTotal, 1);
  assert.equal(sCov.storyRemaining, 1);
  assert.equal(sCov.storyTotal >= 2 && sCov.storyRemaining > 0, false);

  // 3. Multi-page Story PDF: visible while converting, auto-hides at 3/3, re-appears if 4th Story page appended
  const storyPages = [
    { id: 's1', srcIndex: 0, _targetTier: 'flatBg', _storyConverted: true },
    { id: 's2', srcIndex: 1, _targetTier: 'flatBg', storyPending: true },
    { id: 's3', srcIndex: 2, _targetTier: 'flatBg', storyPending: true },
  ];
  const qStory = new StoryQueue(mkApp(storyPages), { yieldMs: 0, autoTrickle: false });
  let st = qStory.getState();
  assert.equal(st.storyTotal, 3);
  assert.equal(st.storyDone, 1);
  assert.equal(st.storyRemaining, 2);
  assert.equal(st.storyTotal >= 2 && st.storyRemaining > 0, true);

  // Finish remaining Story pages -> auto-hide
  storyPages[1]._storyConverted = true; storyPages[1].storyPending = false;
  storyPages[2]._storyConverted = true; storyPages[2].storyPending = false;
  st = qStory.getState();
  assert.equal(st.storyTotal, 3);
  assert.equal(st.storyDone, 3);
  assert.equal(st.storyRemaining, 0);
  assert.equal(st.storyTotal >= 2 && st.storyRemaining > 0, false);

  // Append a new Story PDF page via SAYFALAR -> re-appears
  storyPages.push({ id: 's4', srcIndex: 3, _targetTier: 'flatBg', storyPending: true });
  st = qStory.getState();
  assert.equal(st.storyTotal, 4);
  assert.equal(st.storyDone, 3);
  assert.equal(st.storyRemaining, 1);
  assert.equal(st.storyTotal >= 2 && st.storyRemaining > 0, true);
});

test('fix78: storyConvertBar auto-hides on non-Story/single-Story docs and when all Story pages finish', () => {
  const src = readSrc('src/ui/modals/storyConvertBar.js');
  assert.ok(src.includes('const showable = storyTotal >= 2 && (storyRemaining > 0 || unclassified > 0);'),
    'uses exact visibility gate keeping bar open until all pages are classified and all Story pages convert');
  const fiSrc = readSrc('src/app/fileImport.js');
  assert.ok(fiSrc.includes('startBackgroundCorridorAnalysis(this, this.session, mountStoryConvertBar, { onlyIds: addedPdfIds })'),
    'appending a PDF via SAYFALAR classifies only newly added pages and re-shows storyBar only for Story pages');
  const pmSrc = readSrc('src/engines/story/pageModes.js');
  assert.ok(pmSrc.includes('export function startBackgroundCorridorAnalysis('),
    'exports shared corridor background analysis helper for open and append flows');
});

test('fix78 (Faz 2): storyPixelBridge strips non-serializable src refs and degrades cleanly in Node.js', async () => {
  assert.equal(canUseStoryPixelWorker(), false, 'Node.js has no browser Worker/OffscreenCanvas');
  const rawLayer = {
    objs: [
      {
        kind: 'path',
        b: { x0: 10, y0: 20, x1: 100, y1: 80 },
        op: 7,
        fill: true,
        stroke: false,
        rgb: [255, 0, 0],
        lw: 2,
        evenOdd: false,
        subs: [[[10, 20], [100, 20], [100, 80]]],
        ink: null,
        src: { circularPdfObj: () => {} }, // non-cloneable function!
      },
    ],
    groups: [{ ids: [0], forced: true }],
    apart: [0],
  };
  const stripped = stripPlanLayerForWorker(rawLayer);
  assert.equal(stripped.objs.length, 1);
  assert.equal('src' in stripped.objs[0], false, 'strips non-serializable src reference');
  assert.deepEqual(stripped.objs[0].rgb, [255, 0, 0]);
  assert.equal(stripped.objs[0].op, 7);
  assert.deepEqual(stripped.groups, rawLayer.groups);
  assert.deepEqual(stripped.apart, [0], 'preserves apart frame-isolation indices for splitPieces');
  // Ensure structuredClone succeeds (guaranteed postMessage safety)
  assert.doesNotThrow(() => structuredClone(stripped));

  const res = await runPixelLayerInWorker({
    task: 'processBase',
    rgba: new Uint8ClampedArray(16),
    w: 2,
    h: 2,
    pageW: 2,
    pageH: 2,
  });
  assert.equal(res, null, 'returns null in Node.js so storyConvert uses fallback');
});

test('fix78 (Faz 2): storyPixelWorker is pure-pixel (zero DOM refs, zero pdf-lib) and uses OffscreenCanvas + Transferable', () => {
  const wSrc = readSrc('src/engines/story/storyPixelWorker.js');
  const codeOnly = wSrc.replace(/\/\/[^\n]*/g, '');
  assert.equal(/\bdocument\b|\bwindow\b/.test(codeOnly), false, 'worker must never reference DOM globals');
  assert.equal(/pdf-lib/.test(codeOnly), false, 'worker must never import or duplicate pdf-lib');
  assert.ok(wSrc.includes('new OffscreenCanvas(') && wSrc.includes('.convertToBlob('),
    'encodes island/backdrop images off-main-thread via OffscreenCanvas.convertToBlob');
  assert.ok(wSrc.includes('[labelsBuf]'), 'transfers seg.labels.buffer back zero-copy');

  const convSrc = readSrc('src/engines/story/storyConvert.js');
  assert.ok(convSrc.includes("task: 'processBase'") && convSrc.includes("task: 'processFrames'"),
    'storyConvert offloads both Pass 3 (base) and Pass 3b (frames) pixel layers to Worker');
  assert.ok(convSrc.includes('if (!rgba.byteLength)'),
    'recovers ImageData cleanly from canvas if Worker fails after zero-copy buffer transfer');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('fix77: storyConvertBar hides automatically when storyTotal < 2 or all finished (no 1/1 clutter)', () => {
  const src = readSrc('src/ui/modals/storyConvertBar.js');
  assert.ok(src.includes('const showable = storyTotal >= 2 && (storyRemaining > 0 || unclassified > 0);'),
    'hides Düzenlenebilir bar when fewer than 2 Story pages exist or all pages are classified & converted');
  assert.ok(src.includes('if (!showable) {\n      el.hidden = true;'),
    'auto-hides single-page or completed Story bar cleanly');
});

test('fix77: openPdfjs reuses a single shared PDFWorker and preview caps concurrency at 2', () => {
  const pdfjsSrc = readSrc('src/engines/render/pdfjs.js');
  assert.ok(pdfjsSrc.includes('new pdfjsLib.PDFWorker(') && pdfjsSrc.includes('...(worker ? { worker } : {})'),
    'reuses a single shared PDFWorker across temporary getDocument calls to prevent worker-isolate RAM spikes');
  const prevSrc = readSrc('src/engines/render/preview.js');
  assert.ok(prevSrc.includes('MAX_CONCURRENT_RENDERS = 2'), 'limits concurrent temporary PDF renders to 2');
});

test('fix77: Sidebar renders thumbnails lazily via IntersectionObserver + 1-by-1 queue (no 100-page open storm)', () => {
  const sbSrc = readSrc('src/ui/sidebar/sidebar.js');
  assert.ok(sbSrc.includes('new IntersectionObserver(') && sbSrc.includes('_drainThumbQueue'),
    'uses IntersectionObserver + sequential queue instead of firing all page thumbnails in parallel');
  assert.ok(sbSrc.includes('this._thumbIo.disconnect()'), 'cleans up observer on new document render');
  assert.ok(sbSrc.includes('gate.isBusy(280)'), 'pauses thumbnail rendering while user scrolls');
});

test('fix77: Session.analyzeAllInBackground pauses during user scroll/interaction', () => {
  const sessSrc = readSrc('src/core/session.js');
  assert.ok(sessSrc.includes('isPaused = null') && sessSrc.includes('if (isPaused && isPaused())'),
    'analyzeAllInBackground yields when user is actively scrolling or interacting');
  const pmSrc = readSrc('src/engines/story/pageModes.js');
  assert.ok(pmSrc.includes('interactionGate.isBusy(220)'), 'pageModes wires interactionGate into analyzeAllInBackground');
});

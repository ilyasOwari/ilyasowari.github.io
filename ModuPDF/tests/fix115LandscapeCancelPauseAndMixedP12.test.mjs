import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { fitCopiedPdfPageToPortrait } from '../src/engines/pdf/normalizePageSize.js';
import { detectSafePatchSignals } from '../src/engines/story/pageModes.js';
import { StoryQueue } from '../src/app/storyQueue.js';

test('fix115.1: fitCopiedPdfPageToPortrait scales oversized landscape pages (2535x1650) into host A4 landscape (842x595)', async () => {
  const doc = await PDFDocument.create();
  const hugeLand = doc.addPage([2535, 1650]);
  const changed = fitCopiedPdfPageToPortrait(doc, hugeLand, 595.28, 841.89);
  assert.equal(changed, true);
  const mb = hugeLand.getMediaBox();
  assert.equal(Math.round(mb.width), 842);
  assert.equal(Math.round(mb.height), 595);
});

test('fix115.2: detectSafePatchSignals does not lock mixed pages with >=250 real glyphs as outlinedText safePatch', () => {
  const mkG = (i) => ({ uni: 'A', Tr: 0, b: { x0: 40 + (i % 40) * 8, y0: 40 + Math.floor(i / 40) * 14, x1: 47 + (i % 40) * 8, y1: 52 + Math.floor(i / 40) * 14 } });
  const mkP = (i) => ({ kind: 'path', b: { x0: 40 + (i % 40) * 10, y0: 200 + Math.floor(i / 40) * 12, x1: 47 + (i % 40) * 10, y1: 209 + Math.floor(i / 40) * 12 } });
  const glyphs = Array.from({ length: 320 }, (_, i) => mkG(i));
  const gfx = Array.from({ length: 1200 }, (_, i) => mkP(i));
  const sig = detectSafePatchSignals({ glyphs, gfx, bgItems: [], geo: { width: 595, height: 842 } });
  assert.equal(sig.isSafePatch, false, 'pages with >=250 real glyphs stay editable (Story) instead of safePatch');
});

test('fix115.3: areaEditor cancels queued renderPartPreview work immediately when modal closes (İptal)', () => {
  const tbSrc = fs.readFileSync('src/ui/modals/ae/aeToolbar.js', 'utf8');
  const objSrc = fs.readFileSync('src/ui/modals/areaEditorObjects.js', 'utf8');
  assert.match(tbSrc, /st\.closed = true;/);
  assert.match(objSrc, /if \(T\.st && \(T\.st\.applying \|\| T\.st\.closed\)\) return;/);
});

test('fix115.4: StoryQueue.setUiPaused pauses background processing while a confirmation modal is open', async () => {
  const q = new StoryQueue({ session: { pages: [] } }, { yieldMs: 0, autoTrickle: false });
  q.setUiPaused(true);
  let resumed = false;
  const waiter = q._waitWhileUiPaused(q.sessionToken).then(() => { resumed = true; });
  await Promise.resolve();
  assert.equal(resumed, false);
  q.setUiPaused(false);
  await waiter;
  assert.equal(resumed, true);
});

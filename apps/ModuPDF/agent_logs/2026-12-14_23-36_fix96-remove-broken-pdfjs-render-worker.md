# Fix96: Remove Broken `storyRenderWorker` (Detached ArrayBuffer & DOM-less `pdf.js` Crash), Keep Safe `fix94` + `fix95` Speedups
- **Timestamp:** 2026-12-14 23:36 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** Audit and fix the catastrophic regression introduced by the previous agent's `fix95` update that broke the Story Mode architecture in the browser.
- **Root Cause:**
  1. `fix95` added `storyRenderWorker.js` + `storyRenderBridge.js` to run `pdf.js` (`pdf.min.mjs`) inside a DOM-less Web Worker with a custom `OffscreenCanvas` factory.
  2. `storyRenderBridge.js` transferred `bytes.buffer` zero-copy (`postMessage(..., [pdfBuffer])`) to the Worker, **detaching `bytes.buffer` on the main thread**.
  3. Whenever `pdf.js` inside the Worker failed in Chrome (no `document`/DOM or nested worker failure) and returned `null`, `preview.js`'s fallback `openPdfjs(bytes)` immediately crashed with `TypeError: Cannot perform %TypedArray%.prototype.slice on a detached ArrayBuffer`, causing `storyQueue.js` to catch the error and mark every Story page as `_storyNoop = true`.
- **Changes Made:**
  - Removed `src/engines/story/storyRenderWorker.js` and `src/engines/story/storyRenderBridge.js`.
  - `src/engines/render/preview.js` — Removed `storyRenderBridge` import/call so Story layer batches render reliably via the proven main-thread `pdf.js` pipeline, while **keeping** the safe 60× `objectsPerTick: Infinity` speedup on both `renderDoc` and `createStoryPageRenderer.renderBatch`.
  - `src/app/storyQueue.js` — Removed all `storyRenderBridge` references; kept `enqueueAllFast()` (zero-delay fast drain + `storyPixelWorker` pool) and `pauseForExport()`.
  - **Kept untouched:** All of `fix94` (`filter.js` `dropUnbounded` + `pdfCompressMax.js` selective `/Pattern` for Adobe Acrobat), `storyScheduler.js` faster `trickleDelayMs`, top-sticky `.page-preparing` badge (`workspace.css`), and `"Hızlı dönüştür (Yüksek RAM)"` confirmation UI (`storyConvertBar.js`).
  - Updated `tests/fix95FastRenderWorkerAndTopPreparing.test.mjs` and `tests/fix90SmaskBubbleAndMaxCompress.test.mjs`.
- **Verification & Results:**
  - `113/113` Story, Compression, Clipboard, and `fix95/96` tests passed (`0` fail).
  - `OVER700: []`, `I18N_SYNC: true (714/714)`.
- **Next / Open Items:** Ready for user verification in Chrome (`Ctrl+F5`).

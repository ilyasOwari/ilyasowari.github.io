# Fix93: Unfreeze Maximum PDF Compression & Speed Up Story Mode via Shared-Resource Batching
- **Timestamp:** 2026-12-14 22:12 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Fix `"Sıkıştırılmış PDF → Maksimum Sıkıştırma"` freezing indefinitely on `"PDF hazırlanıyor..."` (observed on 98.4 MB 48-page `ortaokulkasim2026.pdf`).
  2. Speed up Story Mode `"Hazırlanıyor…"` safely without touching any risky glyph-capture logic (`png1` reuse rejected).
- **Root Cause:**
  1. `appActions.js` (`saveCompressedPdf`, `save`, `saveImages`) awaited `this.storyQueue.activePromise`, which only resolves after **all** queued background Story pages (40+ pages) finish converting; simultaneously `saveCompressedPdf` called `buildOutput(s)` without `skipUntouchedStory`, recomposing already-converted untouched Story pages before compressing.
  2. `pdfCompressMax.js` created 48 separate temporary `PDFDocument` + `PDFObjectCopier` + `openPdfjs` instances in a tight loop, freezing the browser UI thread.
  3. `storyConvert.js` called `renderStoryLayerCanvas` 4–5 times per page, each time cloning & copying 5–7 MB of `/Resources` and opening a separate `pdf.js` document, plus running `setImageInk(base)` even when `paperRgb === null`.
- **Changes Made:**
  - `src/app/storyQueue.js` — Added `currentJobPromise` and `pauseForExport()` so exporting/compressing clears unstarted background queue items and awaits only the 1 in-flight page instead of 40+ pages.
  - `src/engines/export/exporter.js` & `src/app/appActions.js` — Added `skipUntouchedStory` option to `isPageChanged` / `buildOutput` (used by `saveCompressedPdf` after yielding 20 ms for progress UI paint); wired `pauseForExport()` into `save`, `saveImages`, and `saveCompressedPdf`.
  - `src/engines/export/pdfCompressMax.js` — Replaced per-page `tempDoc` + `openPdfjs` loop with a 2-pass single-PDF pipeline (`srcDoc` background rewrite + single `openPdfjs` + regular `yieldTick()` yields + `writeFlattenedPage` helper).
  - `src/engines/render/preview.js` & `src/engines/story/storyConvert.js` — Added `createStoryPageRenderer(session, an)` to copy `/Resources` once and render Pass 3 (`base`, `baseInk`, `frames`, `framesInk`) in one `renderBatch` (`1` `doc.save` + `1` `openPdfjs`); skipped `png1` when `groups.length === 0` and skipped unused `setImageInk(base)` when `paperRgb === null`.
  - `tests/fix93FastStoryBatchAndMaxCompressUnfreeze.test.mjs` — 4 tests covering `pauseForExport()`, `skipUntouchedStory`, `paperRgb === null` `setImageInk` skip, and shared-resource 4-layer batching on real Page 1.
- **Verification & Results:**
  - `node --test tests/fix93FastStoryBatchAndMaxCompressUnfreeze.test.mjs tests/fix90SmaskBubbleAndMaxCompress.test.mjs tests/fix87CompressedPdfExport.test.mjs tests/fix88BackdropAndFastStory.test.mjs tests/*story*.test.mjs` — `109/109` passed (`0` fail, `0` skip).
  - `OVER700: []`, `I18N_SYNC: true (712/712)`.
- **Next / Open Items:** Ready for user verification in browser on `ortaokulkasim2026.pdf` (both Story Mode speed and `Maksimum Sıkıştırma`).

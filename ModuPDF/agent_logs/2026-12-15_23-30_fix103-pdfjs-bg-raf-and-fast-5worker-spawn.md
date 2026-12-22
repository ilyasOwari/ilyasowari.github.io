# fix103 — Fix `pdf.js` Internal `requestAnimationFrame` Background Freeze & Fast Mode 1-Worker Spawn Bug

- **Timestamp:** 2026-12-15 23:30 (+03:00)
- **Session / Fix ID:** `fix103`

## 1. User Goal & Problems Solved
1. **Background Tab / `Alt+Tab` Freeze Mid-Page:** Switching Chrome tabs or focusing another application still left conversion/export stuck on the current page until returning to the tab.
2. **Fast Mode (`Hızlı dönüştür`) Felt No Faster Than Normal Mode:** Clicking **Hızlı dönüştür (Yüksek RAM)** did not deliver noticeable multi-worker speedup in real documents.

## 2. Root Causes Identified
1. **`vendor/pdfjs/pdf.min.mjs` Direct `window.requestAnimationFrame` Freeze:** Inside `pdfPage.render()`, `pdf.js`'s `InternalRenderTask._scheduleNext()` calls `window.requestAnimationFrame(...)` directly every `15 ms` of operator execution and on every image/font dependency (`X.dependency`). Updating `storyScheduler.yieldToUi()` alone did not touch `pdf.js`'s internal `window.requestAnimationFrame` calls, so `pdfPage.render()` froze mid-page whenever the tab became hidden or occluded (`Alt+Tab`), and wasted `16.7 ms` VSync frame waits per dependency even during Fast Mode / Export.
2. **Fast Mode 1-Worker Race (`enqueueAllFast` while `autoTrickle` was active):** On multi-page Story documents, `_scheduleSlowTrickle()` starts converting 1 page in the background (`this.running = true`, `workers.size = 1`, `this.queue = []`). When the user clicked **Hızlı dönüştür**, `enqueueAllFast()` called `setFastMode(true)` *before* `enqueueAll()` while `this.queue.length === 0` (so `_spawnExtraWorkers()` spawned `0` workers), and `enqueueAll()` saw `this.running === true` and never spawned workers `2..5` — running the entire 48-page document sequentially on **1 single worker**!
3. **`CaptureCanvasFactory` Global Mode-Barrier Contention + Hidden-Tab `analyzeAllInBackground`:** Temporary non-capture artwork PDFs (`createStoryPageRenderer`, `renderDoc(..., capture=false)`, `pdfCompressMax`) still attached `CaptureCanvasFactory` (`disableFontFace: true`), forcing `renderPage` into the global `enterRenderMode` mutex and stalling all 5 workers whenever any page ran `liftGroupGlyphs`. Meanwhile `Session.analyzeAllInBackground` used `requestIdleCallback`/`setTimeout(24)` even when `document.visibilityState === 'hidden'`.

## 3. Exact Files Modified
- `src/engines/story/storyScheduler.js` — Added `installBackgroundSafeRaf()` & `setTurboRafBypass()` / `resetTurboRafBypass()` (without touching `vendor/`): wraps `window.requestAnimationFrame` / `window.cancelAnimationFrame` so hidden tabs and active turbo jobs (`fastMode` / export) route `pdf.js` internal `rAF` chunks directly through zero-delay `MessageChannel`, while visible normal-mode active jobs attach a `45 ms` occlusion watchdog for `Alt+Tab`.
- `src/app/storyQueue.js` — Fixed `enqueuePages()` and `enqueueAllFast()` to invoke `this._spawnExtraWorkers()` after populating `this.queue` even when `this.running` is already `true` from `autoTrickle`; fixed `setFastMode(true)` to scale worker pools immediately and enable `setTurboRafBypass(true)`.
- `src/engines/render/pdfjs.js`, `src/engines/render/preview.js`, `src/engines/export/pdfCompressMax.js` — Added `{ plainCanvas: true }` option on `openPdfjs` for non-capture artwork renders (`disableFontFace: false`, native `DOMCanvasFactory` outside `CAP`), allowing `renderPage` to safely bypass `enterRenderMode` without touching live-capture scratch canvases.
- `src/core/session.js` — Switched `analyzeAllInBackground` scheduler to `fastYield()` when `document.visibilityState === 'hidden'`.
- `src/app/appActions.js` — Enabled `{ turbo: true }` on `withActiveJobLock` during `save`, `saveImages`, and `saveCompressedPdf`.
- `tests/fix103BackgroundPdfjsRafAndFastSpawn.test.mjs` — Added 3 regression tests covering mid-trickle `1 → 5` worker scale-up, `window.requestAnimationFrame` hidden/occluded/turbo execution, and `plainCanvas` mode-barrier bypass.

## 4. Verification & Test Results
- `node --test tests/*.test.mjs`: **629 tests — 622 passed, 0 failed, 7 skipped** (exit code `0`).
- 700-line audit: **`OVER700: []`**.
- i18n parity check: **`I18N_SYNC: true (720 / 720)`**.

## 5. Remaining Known Limitations
- Remember to hard-refresh (`Ctrl+F5`) an open browser tab after pulling module changes so ES module cache reloads the updated `storyScheduler.js` and `storyQueue.js`.

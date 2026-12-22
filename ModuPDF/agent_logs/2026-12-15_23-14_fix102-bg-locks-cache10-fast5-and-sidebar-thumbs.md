# fix102 — Background-Tab Resilience, 10-Page Raster Cache, 5-Worker Fast Mode & Instant Sidebar Thumbnails

- **Timestamp:** 2026-12-15 23:14 (+03:00)
- **Session / Fix ID:** `fix102`

## 1. User Goal & Problems Solved
1. **`rasterCache` Navigation Smoothness:** Upgrade live page raster cache from `6` to `10` pages (with proportional pixel & PNG stash limits, keeping `<= 4 GB` low-RAM devices at `6`).
2. **1 vs 5 Concurrency Split & Clear Warning:** Keep Normal Mode strictly at `1` page at a time for zero stutter on low-end PCs, scale **Hızlı dönüştür (Yüksek RAM)** up to `5` parallel workers (`PDFWorker`, `storyPixelWorker`, `preview` render slots, and `StoryQueue` drain loops) on high-core CPUs, and simplify the confirmation prompt to a single upper bound (`"%140'a kadar"` / `"up to 140%"`).
3. **Prevent Background Tab / `Alt+Tab` Freeze:** Switching Chrome tabs or focusing another application (`Alt+Tab`) stalled Story Mode conversion and PDF export/compression until returning to the tab.
4. **Blank White & Slow Sidebar (`SAYFALAR`) Previews:** Left sidebar thumbnails stayed blank white until clicked and rendered slowly one-by-one at `200 px` only for the first 4–5 visible boxes.

## 2. Root Causes Identified
- **Background Freeze:** `yieldToUi()` in `storyScheduler.js` awaited `requestAnimationFrame`, which stalls indefinitely when a tab loses visibility mid-frame or is occluded behind another maximized window on Windows (`Alt+Tab`). In hidden tabs, `setTimeout(r, 0)` in `storyScheduler.js`, `storyQueue.js`, `pdfCompressMax.js`, and `pdfCompress.js` hit Chromium's `>= 1,000 ms` background timer clamp (~6–10s artificial sleep per converted page, ~2 minutes on 48-page max-compression export), and no Web Lock (`navigator.locks`) signalled active background work.
- **Blank Sidebar Thumbnails:** `Sidebar.initialThumb` (`sidebar.js:436`) guarded `ctx.drawImage` behind `if (!(p.version > 0))`, while background Story Mode conversion increments `p.version` to `1`. As a result, `initialThumb` discarded the rendered thumbnail, left the canvas pure `#fff` white, and marked `drawn = true` forever until the user manually clicked the page. Thumbnails also rendered at `200 px` with full annotations (`annotationMode: ENABLE`) and never auto-filled offscreen items in the background.

## 3. Exact Files Modified
- `src/ui/workspace/rasterCache.js` — Added `detectRasterBudget()`: `limit: 10, maxPixels: 40e6, stashMax: 56e6` on standard/high-RAM systems (`limit: 6, maxPixels: 24e6, stashMax: 32e6` when `deviceMemory <= 4`).
- `src/engines/render/pdfjs.js` — Raised `setPdfjsWorkerPoolSize` cap from `3` to `5`; added `renderPageThumbCanvas(pdfPage, canvas, 110)` (`annotationMode: 0`, mode-barrier safe, ~3.3× fewer pixels).
- `src/engines/render/preview.js` — Raised `setMaxConcurrentRenders` dynamic cap to `5` (keeping `MAX_CONCURRENT_RENDERS = 2` default).
- `src/engines/story/storyPixelBridge.js` — Raised `setStoryPixelPoolSize` cap from `3` to `5`.
- `src/engines/story/storyScheduler.js` — Added `fastYield()` (`MessageChannel` zero-delay macrotask in browser, `unref()`-safe), added `50 ms` watchdog + `visibilitychange` wakeup to `yieldToUi()`'s `requestAnimationFrame`, and added `withActiveJobLock(name, fn)` (`navigator.locks` shared lock with single-run error propagation).
- `src/app/storyQueue.js` — Kept Normal Mode at `1` worker; updated `fastConcurrency()` up to `5` (`>= 10` cores → `5`, `>= 8` cores → `4`); wrapped `_drain()` and `convertOnDemand()` with `withActiveJobLock` and `fastYield()` when hidden.
- `src/engines/export/pdfCompressMax.js`, `src/engines/export/pdfCompress.js`, `src/app/appActions.js` — Replaced `setTimeout(..., 0)` yield ticks with `fastYield()` and wrapped `save`, `saveImages`, and `saveCompressedPdf` in `withActiveJobLock('pdfflow-export', ...)`.
- `src/ui/sidebar/sidebar.js` — Replaced `!(p.version > 0)` check with `!(it && it.snapshotted)` (set only when `view.snapshot(it.c)` actually runs), switched thumbnails to `THUMB_PX = 110` via `renderPageThumbCanvas`, prioritized visible/top-8 items immediately, and added `_scheduleBackgroundThumbs()` so offscreen sidebar pages fill automatically in the background.
- `src/i18n/tr.js`, `src/i18n/en.js` — Updated `storyBarTurboConfirm` to `"İşlem süresince RAM kullanımı %140'a kadar artabilir, devam edilsin mi?"` / `"RAM usage may increase by up to 140% during conversion. Continue?"`.
- `tests/fix102BackgroundLocksCacheAndSidebarThumbs.test.mjs` — Added 4 regression tests; updated 12-core `fastConcurrency` expectation (`3 → 5`) in `tests/fix88BackdropAndFastStory.test.mjs` and `tests/fix101ExportOcclusionAndSpeed.test.mjs`.

## 4. Verification & Test Results
- `node --test tests/*.test.mjs`: **626 tests — 619 passed, 0 failed, 7 skipped** (exit code `0`).
- 700-line audit: **`OVER700: []`**.
- i18n parity check: **`I18N_SYNC: true (720 / 720)`**.

## 5. Remaining Known Limitations
- Very long background tabs (>5–10 minutes continuously hidden) may still have CPU time mildly deprioritized by the OS/Chromium scheduler, though `MessageChannel` + `navigator.locks` eliminates the `requestAnimationFrame` freeze and 1,000 ms per-tick timer stall completely.

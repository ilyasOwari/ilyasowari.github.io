# Fix88: Universal Story Backdrop White-Paper Compositing, Page /Group Preservation & Fast Parallel Mode
- **Timestamp:** 2026-12-14 18:27 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Fix right-half black/brown darkening on semi-transparent gradient Story pages (observed on `ortaokulkasim2026.pdf` Page 9).
  2. Add an optional high-RAM fast conversion mode for strong PCs in the Story convert bar to speed up "Make all pages editable" and reduce background-tab timer throttling.
- **Root Cause:**
  1. `storyConvert.js` renders the Story artwork layer with `transparent: true`. When a full-bleed/gradient page has no uniform paper border (`detectPaperColor()` returns `null`) and contains semi-transparent shadings (`ca < 1`), soft-masked images, or open white paper areas (`alpha < 255`), `storyPixelWorker.js` and `storyConvert.js` skipped `destination-over` backdrop filling whenever `paperRgb` was `null`. Encoding that semi-transparent canvas directly to `image/jpeg` composited transparent pixels onto pure black (`rgb(0,0,0)`).
  2. `preview.js` (`renderStoryLayerCanvas`, `renderWhitePage`, `renderCleanPage`) created temporary 1-page preview PDFs without copying the source page's `/Group` (Transparency Group) dictionary.
  3. `StoryQueue._drain()` ran strictly 1 page at a time with `interactionGate` + `yieldToUi()` / `setTimeout(yieldMs)` pauses, causing heavy multi-page Story documents to crawl when converting all pages (especially under Chrome background-tab timer throttling).
- **Changes Made:**
  - `src/engines/story/storyPixelWorker.js` & `src/engines/story/storyConvert.js` — Always composite `destination-over` with `paperRgb` (if detected) or standard PDF white paper (`#ffffff`) before encoding `isFullBackdrop` to `image/jpeg`.
  - `src/engines/render/preview.js` — Added `copyPageGroup(copier, srcNode, dstNode)` and wired it into `renderStoryLayerCanvas`, `renderWhitePage`, and `renderCleanPage` so PDF `/Group` transparency dictionaries are preserved.
  - `src/engines/story/storyPixelBridge.js` — Upgraded single worker to a bounded dynamic pool (`1..3`, default `1`) via `setStoryPixelPoolSize()` / `getStoryPixelPoolSize()`, automatically terminating idle extra workers when fast mode finishes.
  - `src/app/storyQueue.js` — Added `fastMode`, `setFastMode(enabled)`, `fastConcurrency()` (`2..3` based on CPU cores), and parallel worker-loop `_drain()` skipping `interactionGate`/`yieldMs` waits in fast mode while keeping normal mode strictly sequential (`1` page at a time) and safely resetting pool size on completion/reset.
  - `src/ui/modals/storyConvertBar.js`, `src/styles/workspace.css`, `src/i18n/tr.js`, `src/i18n/en.js` — Added compact `"Hızlı mod (Yüksek RAM)"` / `"Fast mode (High RAM)"` toggle with tab-visibility hint inside the Story convert bar (`706/706` synced i18n keys).
  - `tests/fix88BackdropAndFastStory.test.mjs` — 5 unit & real-PDF regression tests covering white-paper JPEG compositing, explicit `paperRgb` compositing, `/Group` preservation (synthetic + Page 9), parallel fastMode vs sequential normal mode, and `cancel()`.
- **Verification & Results:**
  - `node --test tests/fix88BackdropAndFastStory.test.mjs tests/*story*.test.mjs` — `89/89` passed (`0` fail, `0` skip).
  - `OVER700: []`, `I18N_SYNC: true (706/706)`.
- **Next / Open Items:** Ready for user verification in browser on Page 9 of `ortaokulkasim2026.pdf` and multi-page Story conversion with Fast mode toggled.

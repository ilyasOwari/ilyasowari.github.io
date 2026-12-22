# fix182 — Mobile first-tap reliability, Canva-style side `|` text-width handles (PC + mobile), distinct `Sayfa` tab color & horizontal-scroll mobile tables

- **Timestamp:** 2026-12-23 00:28 (local time)
- **Agent / Session:** Execution agent (`fix182`)
- **User Goal:**
  1. Fix mobile first-tap misses on **`Düzenle`** and **`Döndür`** (via `Gelişmiş`).
  2. Add Canva-style vertical **`|`** handles on the left/right edges of text boxes (PC + mobile) to narrow/widen `maxW` and live-reflow lines without changing font size.
  3. Separate mobile **`Ekle`** and **`Sayfa`** tab colors so all 5 bottom tabs are visually distinct.
  4. Replace mobile `Düzenle` 2-column wrapping tables with a PC-consistent horizontal-scrolling grid (`min-width: 128px` columns).
- **Root Cause:**
  - `tiltOverlay.js` attached its `window` capture `pointerdown` outside-close listener synchronously inside `open()`, so the tap closing `Gelişmiş` could immediately dismiss rotation on touch browsers.
  - Contextual mobile bar buttons (`.m-tools.is-contextual`) inherited `touch-action: pan-x`, allowing tiny finger jitter to cancel `click`, and `editArea()` had no re-entry guard during async font/model preparation.
  - Inserted/Story text blocks had no independent width-wrap drag handles; side handles scaled the whole block proportionally.
  - Mobile `Sayfa` (`#0d9488`) sat too close in hue to `Ekle` (`#16a34a`).
  - `mobileAe.css` forced `.te-row.te-cells` into `repeat(2, minmax(0, 1fr))`, breaking row/column mental alignment on 3+ column tables.
- **Changes Made:**
  - `src/ui/workspace/tiltOverlay.js` — deferred `window` `pointerdown` close listener by 1 `requestAnimationFrame` (`this._openRaf`), cancelled on `close()`.
  - `src/app/editCommands.js` — added `_openingAreaEditor` re-entry guard around async preparation inside `editArea()`.
  - `src/ui/workspace/textWidthResize.js` — new module implementing `canResizeTextWidth(b)` and `startTextWidthResize(e, view, app, id, hd)` for live width-only reflow of unlinked inserted/Story text blocks (font size preserved, switches `editFont` & clears `orig`/`origPdf`/`paraYs`/`fixedBox` on commit, anchors right edge for `'w'`).
  - `src/ui/workspace/pdfPageView.js` — toggles `.canva-text-w` on eligible text blocks (`<= 750` lines).
  - `src/ui/workspace/interactions.js` — wired `startTextWidthResize` before proportional `startResize` (`<= 750` lines).
  - `src/styles/blocks.css` — styled `.block.canva-text-w > .handle.e / .w` as vertical white/blue pill bars with `ew-resize`.
  - `src/styles/mobile.css` — added `.m-tools.is-contextual { touch-action: manipulation; }` and kept `.handle.e / .w` visible with touch hit cushions on selected single `.canva-text-w` blocks.
  - `src/ui/mobile/mobileDefs.js` — changed `Sayfa` (`page`) tab color to `#e11d48` (rose).
  - `src/styles/mobileAe.css` — replaced 2-column wrapping override with true horizontal-scroll table grid (`width: max-content !important`, `min-width: 128px !important`).
  - Tests: updated `tests/fix163ZoomMobileUiAndAeTable.test.mjs`, added `tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs`.
- **Verification & Results:**
  - `node --test tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs tests/fix163ZoomMobileUiAndAeTable.test.mjs tests/fix175Wave2UxAndStory.test.mjs tests/fix178MobilePolishAndSnap.test.mjs` — `17/17` PASS (0 fail, 0 skipped, 573.6 ms).
  - All modified JS files verified `<= 750` lines.
  - Live browser test intentionally skipped per standing user rule.
- **Next / Open Items:**
  - User can hard-refresh (`Ctrl+F5`) to test first-tap `Düzenle`/`Döndür`, Canva `|` text-width bars, distinct `Sayfa` rose color, and smooth horizontal-scrolling mobile tables.

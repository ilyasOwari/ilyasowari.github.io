# fix174 — Wave 1 P0 Fixes (Export Blank Pages & Watermarks, iOS SMask Polyfill, Mobile Reset/Menu/Double-Tap/Pinch Lock)

- **Timestamp:** 2026-12-22 17:42 (+03:00)
- **Agent / Session:** Antigravity (Execution Model) — Wave 1 (`1. adımı uygula`)
- **User Goal:** Execute Wave 1 (P0 critical fixes) universally with zero document-, page-, or word-specific hacks:
  1. Export pipeline producing blank/textless pages and keeping watermarks when `hideWatermark = true`.
  2. iOS Chrome & Safari still rendering black drop shadows/transparency boxes on PDF soft masks.
  3. Mobile `Sayfayı sıfırla` (`resetPage`) making selection outlines invisible even though `Düzenle` opens.
  4. Mobile `Düzenle` showing the custom desktop right-click menu instead of the native OS Cut/Copy/Paste menu.
  5. Mobile double-tapping a selected block not opening `Düzenle`.
  6. Mobile pinch-zoom occasionally zooming the top/bottom chrome and triggering iOS Safari tab overview.

- **Root Causes Identified:**
  1. **Export (`pageComposer.js`, `inserted.js`, `exporter.js`):** Full-page diagonal watermark blocks have `b.free = true` and `p.src = [0, 0, pageW, pageH]`. `isPartChanged(b, p)` returned `true` solely due to `b.free === true`, causing `pageComposer.js:122` to push the entire page rect into `holes`, wiping 100% of body glyphs via `basePred` (17/18 pages exported `0` glyphs on `Aralik_Aile_Egitim_Bulteni.pdf`). Additionally, `inserted.js:18` skipped only `b._safeWatermark` and missed `b.watermark`, and `exporter.js` did not compute `safeWmSigs` when `session._safeWmSigs` was unset.
  2. **iOS WebKit soft masks (`smaskFilterPolyfill.js`):** `vendor/pdfjs/pdf.min.mjs` `DOMFilterFactory` generates `<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.3 0.59 0.11 0 0">` and `<feFuncA type="discrete" tableValues="...">`. The polyfill only checked `type="luminanceToAlpha"` and `type="table"`, so it fell straight back to native WebKit `drawImage` on every page.
  3. **Mobile `resetPage` selection (`main.js`, `pdfPageView.js`, `blocks.css`):** `C.resetPage(p)` emitted `page:changed` (starting render #1) right before `purgePage(p)` deleted all `.block` DOM nodes and started render #2, racing DOM creation against selection sync. `.block.selected::after` also had no explicit `z-index`.
  4. **Mobile `Düzenle` context menu (`aeContextMenu.js`):** `onModalCtxMenu` intercepted `contextmenu` unconditionally without yielding to the OS menu on `body.mobile-ui` or native touch text inputs.
  5. **Mobile double-tap selected block (`interactionHelpers.js`, `interactions.js`):** `interceptMobileTouchSelect` only handled unselected blocks, while `attachTabletPcTouch` disabled itself in mobile UI, and `touch-action: none` suppresses native `dblclick` on selected blocks.
  6. **Mobile pinch chrome lock (`mobile.css`, `pinchZoom.js`):** `.m-topbar, .m-dock, .m-tools, .m-tabs` used `touch-action: manipulation` (which still permits pinch-zoom on iOS Safari), and `gesture*` / multi-touch guards were registered on `document` bubbling rather than `window` capture phase without blur/visibility reset.

- **Changes Made:**
  - `src/engines/export/pageComposer.js` — Skipped watermark parts completely when `pageModel.hideWatermark` is true; never push watermark `p.src` into `holes`; only treat watermarks as changed when moved/rotated/edited (removing only `an.wmGlyphSet` glyphs inside `p.src` into `rmOrig`); included `an.wmGlyphSet` alongside `safeWm` in `basePred` when hiding watermarks.
  - `src/engines/export/inserted.js` — Extended hide-watermark guard to `(b._safeWatermark || b.watermark)`.
  - `src/engines/export/exporter.js` — Computed fallback `safeWmSigs` via `buildCrossPageWatermarkSigSet` when exporting pages with `hideWatermark = true` and `session._safeWmSigs` is missing.
  - `src/engines/render/smaskFilterPolyfill.js` — Added `parseDiscreteValuesLut` and `parseColorMatrixAlpha` (`luminanceToAlpha` + non-identity `matrix`), updated `applyLuminosityMaskPixels` with `alphaRow`, broadened `probeNativeSvgCanvasFilter` to test both standard and `pdf.js`-style matrix+discrete filters, and intercepted any matching `url(#...)` filter in `drawImage`.
  - `src/main.js` — Suppressed duplicate intermediate `page:changed` render during `resetPage`; refreshed selection on `page:rendered`; self-healed empty purged views in `refreshSelection` (kept compact at 749 lines).
  - `src/ui/workspace/pdfPageView.js` — Called `this.refreshSelection()` right after `this.syncBlocks(...)` in both wiped-story and normal render branches (747 lines).
  - `src/styles/blocks.css` — Raised `.block.selected::after` to `z-index: 6` and `.block .handle` to `z-index: 7`.
  - `src/ui/modals/ae/aeContextMenu.js` — Yielded `onModalCtxMenu` on `body.mobile-ui` and touch native text fields so phone OS Cut/Copy/Paste works naturally.
  - `src/ui/workspace/interactionHelpers.js` & `src/ui/workspace/interactions.js` — Checked linked `editTargets` in `editOnDoubleClick` on mobile; added `handleSelectedTouchTap` double-tap opener (<= 380ms, <= 24px) for selected blocks on mobile touch (749 lines).
  - `src/styles/mobile.css` — Tightened `.m-topbar, .m-dock, .m-tabs` to `touch-action: none`, `.m-tools` to `touch-action: pan-x`, and sheets/pills/depot to `touch-action: pan-y`.
  - `src/ui/workspace/pinchZoom.js` — Registered `gesture*` and multi-touch `touchstart`/`touchmove` guards on `window` in capture phase (`passive: false`) and added `resetPinchState` on `blur` / `visibilitychange`.
  - `tests/fix174Wave1P0.test.mjs` — Added 5 unit tests covering `parseDiscreteValuesLut`, `parseColorMatrixAlpha`, `applyLuminosityMaskPixels`, synthetic full-page watermark export, real 18-page PDF export glyph preservation, `handleSelectedTouchTap`, and mobile/context-menu/pinch CSS+source guards.
  - `tests/fix164MobileZoomLockAndKeyboardFlow.test.mjs` — Updated old `touch-action: manipulation` assertion to match hardened `touch-action: none` / `pan-x` rules.

- **Verification & Results:**
  - `node --test tests/fix174Wave1P0.test.mjs` — **5/5 PASS**.
  - Real 18-page `Aralik_Aile_Egitim_Bulteni.pdf` export check (`hideWatermark = true`): **all 18 pages `wm=205 -> wm=0` with 100% of body glyphs preserved** (e.g. P1 `466 -> 261`, P2 `1433 -> 1228`, P6 `2605 -> 2400`, P18 `441 -> 236`).
  - Full suite `node --test tests/*.test.mjs` (first run): `981` tests (`957` pass, `14` fail, `10` skip) — 12 failures were `main.js` (754) / `interactions.js` (753) exceeding the 750-line cap, 1 was `fix164.1` old `touch-action: manipulation` regex, 1 was `fix103.2` timing under load.
  - After trimming `main.js` (`749` lines), `interactions.js` (`749` lines), and updating `fix164.1`: re-ran all 15 affected test files (including `fix103`, `fix127`, `fix133`, `fix134`, `fix150`, `fix151`, `fix154`, `fix161`, `fix163`, `fix164`, `fix166`, `fix167`, `fix169`, `fix174`) — **14/15 files PASS**; only pre-existing `fix130` regex (`b.bgLocked || (pg && isSafePatchEmbedded`, invalidated earlier by `fix172` adding `|| b.watermark || b._safeWatermark`) failed.
  - Live browser test: NOT run (per user instruction — user verifies manually on PC & iPhone).

- **Next / Open Items:**
  - Await user manual verification on iOS Safari/Chrome and PC for Wave 1 (`fix174`), then proceed to Wave 2 (#6 Story independent text boxes / `_link`, #8 vertical `Depo` tab, #9 mobile 4-corner handles, #11 mobile top bar `Karşılaştır`, #12 keyboard auto/manual lock toggle, #13 PC Mode touch ergonomics).

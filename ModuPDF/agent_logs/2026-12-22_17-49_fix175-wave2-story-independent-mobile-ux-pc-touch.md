# fix175 — Wave 2 UX & Architecture (Story Independent Text Boxes, Left-Edge Depo Tab, 4-Corner Mobile Handles, Karşılaştır, Keyboard Lock Toggle, PC Mode Touch Ergonomics)

- **Timestamp:** 2026-12-22 17:49 (+03:00)
- **Agent / Session:** Antigravity (Execution Model) — Wave 2 (`2. adım`)
- **User Goal:** Execute Wave 2 across 6 universal UX/architecture upgrades:
  1. **#6** Stop Story Mode from auto-linking text boxes to underlying cards/tables (`Çöz` traps) and separate text by universal typographic boundaries (font family, size, color, bold, spacing); keep bubble merging strictly for curved speech bubbles.
  2. **#8** Move `Depo` out of the mobile bottom dock into a fixed narrow left-edge vertical tab directly below the collapsed Pages (`>`) handle; bottom dock shrinks from 5 tabs to 4 spacious tabs (`+ PC Modu` = 5 on wide/tablets).
  3. **#9** On mobile UI, show only 4 sleek corner selection handles (`nw, ne, sw, se`) and hide middle edge handles (`n, s, e, w`).
  4. **#11** Replace the now-redundant `[Gezinme | Düzenleme]` pill in the mobile top bar with a `Karşılaştır` (Before/After toggle & hold) button and relax top-bar icon spacing.
  5. **#12** Add a mobile `Düzenle` keyboard lock toggle (manual `inputmode="none"` vs automatic `inputmode="text"`) next to `Klavyeyi aç`, persisted in `localStorage` and mirrored in Settings.
  6. **#13** Enable touch ergonomics in PC Mode on phones/tablets (`@media (pointer: coarse)` + `pointerType === 'touch'`): tap-to-select scroll-over-unselected-blocks, horizontal ribbon swipe, 2-finger pinch-zoom guard, and selected-block double-tap to open `Düzenle` — with zero impact on desktop mouse.

- **Changes Made:**
  - `src/engines/story/storyVisuals.js` — Removed automatic `linkTextBoxes(visualBlocks, textBlocks, page)` call so Story text blocks stay independent of underlying tables/cards/shapes (kept `storyLinks.js` module intact for unit compatibility).
  - `src/engines/story/storyHelpers.js` — Added `normFontFamily` & `dominantFontFamily` (strips subset prefix + weight/style suffixes so inline bold/regular inside the same family never splits); added font-family boundary check in `canMergeLines`.
  - `src/engines/story/storyConvert.js` — Restricted `pureBubbles` secondary merge loop to genuine curved speech bubbles (`(a.item?.nCurves || 0) >= 2`).
  - `src/ui/mobile/mobileDefs.js` — Removed `depot` tab from `MOBILE_TABS` (now 4 phone tabs: `blocks`, `insert`, `pageBg`, `view`).
  - `src/ui/mobile/mobileShell.js` — Mounted fixed left-edge vertical `#mobile-edge-depot` (`m-edge-depot`) with `toggleDepot()`, live item count badge, and auto-hide while Pages sidebar is open; replaced `m-mode-pill` with `m-top-compare` (`Karşılaştır`, tap-to-toggle `< 240ms` & press-and-hold preview `>= 240ms`).
  - `src/ui/sidebar/sidebar.js` — Synced `app.mobileShell.sync()` inside `setCollapsed` so the left-edge `Depo` tab hides cleanly whenever the Pages drawer opens.
  - `src/styles/mobile.css` — Relaxed `.m-topbar` / `.m-top-btn` spacing and added `.m-top-compare`; updated `.m-tabs` to 4 cols (`has-pc-tab`: 5 cols); styled `.m-edge-depot`, vertical label & count badge; hid middle `n/s/e/w` handles and styled circular 4-corner handles under `body.mobile-ui`.
  - `src/ui/mobile/mobileMode.js` — Added `MOBILE_AUTO_KB_KEY`, `getMobileAutoKbPref`, `setMobileAutoKbPref` (defaults to `false`, manual lock).
  - `src/ui/mobile/mobileAeBar.js` & `src/styles/mobileAe.css` — Added `m-ae-kb-auto-toggle` lock button left of `Klavyeyi aç`, honoring manual/auto preference on open, touch, and keyboard close.
  - `src/ui/modals/simpleModals.js` — Added `settings-mobile-auto-kb` checkbox mirrored with `localStorage`.
  - `src/i18n/tr.js` & `src/i18n/en.js` — Added 1:1 keys: `mCompareBtn`, `mCompareTip`, `mAeAutoKbSetting`, `mAeAutoKbOn`, `mAeAutoKbOff`, `mAeAutoKbLockTip`.
  - `src/styles/blocks.css`, `src/styles/ribbon.css`, `src/ui/workspace/pinchZoom.js`, `src/ui/workspace/interactions.js`, `src/ui/workspace/interactionHelpers.js` — Enabled PC Mode touch ergonomics strictly behind `@media (pointer: coarse)` / `e.pointerType === 'touch'`: pan-over-unselected-blocks, horizontal ribbon swipe, coarse-pointer pinch guard, and selected-block touch double-tap (`_lastSelTouchEditAt` dedup guard against `attachTabletPcTouch`).
  - `tests/fix175Wave2UxAndStory.test.mjs` — Added 5 tests covering all 6 Wave 2 items, TR/EN 1:1 parity, and `<= 750` line caps across all 14 touched JS files.
  - Updated legacy assertions in `tests/fix148MobileErgonomicUi.test.mjs`, `tests/fix163ZoomMobileUiAndAeTable.test.mjs`, and `tests/fix164MobileZoomLockAndKeyboardFlow.test.mjs`.

- **Verification & Results:**
  - Targeted tests (`fix175`, `fix148`, `fix163`, `fix174`, `fix43`, `fix46`, `fix49`, `storyConvert`): **all Wave 2 checks PASS**.
  - Full suite `node --test tests/*.test.mjs`: **`986` tests — `975` pass, `1` fail (pre-existing `fix130` regex from `fix172` `|| b.watermark || b._safeWatermark`), `10` skip**. Zero Wave 2 regressions, all modified JS files `<= 750` lines, TR/EN keys strictly `1:1`.
  - Live browser test: NOT run (per user instruction — user tests manually on PC & iPhone).

- **Next / Open Items:**
  - Await user manual verification of Waves 1 & 2 (`fix174` + `fix175`) on iOS Safari/Chrome and PC/tablet.

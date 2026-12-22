# fix177 — Rule-Conflict Cleanup (Free Unboxed Story Width, Clear Stale `maxW`/`paraYs`/`_autoCharSpacing`, Mobile/PC Consistency & Dead Browse-Mode Removal)

- **Timestamp:** 2026-12-22 18:34 (+03:00)
- **Agent / Session:** Antigravity (Execution Model)
- **User Goal:** Remove the 3-layer narrow width lock on unboxed/independent Story text (so joining 2 lines stays on 1 line, while keeping `+1 line` / `×1.22` strictly for real `fixedBox` vector bubbles), clear one-way `maxW`, stale `paraYs`, and double-compressed `-0.04` auto charSpacing on edit, remove `bgLock` & duplicate `beforeAfter` from mobile tabs, rename PC `beforeAfter` to `Karşılaştır` / `Compare`, and remove dead `mobileBrowseMode` code.
- **Root Causes Identified:**
  1. `areaEditor.js` (`singleLineMaxGrowW`), `areaEditorObjects.js` (`computeMaxGrowX`), and `insertedBlocks.js` (`buildInsPreparedEdit` `maxGrowX = 0` + `fitToOrigArea` `ins.maxW = mw`) still enforced narrow `origW` wrapping on unboxed, unlinked Story text even after `fix172` disabled auto-shrink and `fix175` removed auto-`_link`.
  2. `ins.maxW` behaved as a one-way trap that prevented unboxed blocks from widening back out after edits.
  3. `applySingleInsertedEdit` did not delete stale `ins.paraYs` when text, font, size, or line spacing changed.
  4. `storyTextEntries.js` set automatic `charSpacing = -0.04` without flagging `_autoCharSpacing`, causing double compression when edited text was later calibrated in `insertedBlocks.js`.
  5. Mobile dock still kept `bgLock` (already moved to right-click/Advanced on PC) and a duplicate `beforeAfter` (already in the mobile top bar as `Karşılaştır`), while dead `mobileBrowseMode` code remained across shell, interaction helpers, and CSS.
- **Changes Made:**
  - `src/core/areaObjects.js` & `src/core/insertedBlocks.js` — Passed `linked: !!b._link` to `insToStageObj` and stamped `_freeInsText: true` on unboxed, unlinked text objects; allowed `maxGrowX = Infinity` on unboxed `buildInsPreparedEdit`; cleared stale `maxW` (capping only at `pageW - 16` when overflowing), skipped `fitToOrigArea` for unboxed unlinked text, clamped `origBlock.x` inside `pageW`, cleared stale `paraYs` on edit, and cleared automatic `_autoCharSpacing` (`-0.04`) before calibration on first edit. Real `fixedBox` vector bubbles keep `+1 line`, `×1.22` width, and shrink-to-fit unchanged.
  - `src/app/editCommands.js` — Passed `page.w || 0` as the 5th argument to `applySingleInsertedEdit`.
  - `src/ui/modals/areaEditor.js` & `src/ui/modals/areaEditorObjects.js` — Unlocked `singleLineMaxGrowW` and `computeMaxGrowX` up to page width for `_freeInsText` objects even when `lines/paras > 1`.
  - `src/engines/story/storyTextEntries.js` — Marked automatic `-0.04` tracking with `ins._autoCharSpacing = true`.
  - `src/ui/mobile/mobileDefs.js` — Removed `bgLock` from `pageBg` and duplicate `beforeAfter` from `view`.
  - `src/i18n/tr.js` & `src/i18n/en.js` — Renamed `beforeAfter` to `Karşılaştır` / `Compare` (1:1 parity preserved).
  - `src/ui/mobile/mobileShell.js`, `src/ui/workspace/interactionHelpers.js`, `src/ui/workspace/interactions.js`, `src/styles/mobile.css` — Removed dead `mobileBrowseMode` / `setBrowseMode` / `handleBrowseDblClick` / `.m-mode-pill` / `m-browse-mode` code and styles.
  - `tests/fix177RuleConflictsAndCleanup.test.mjs` — Added 4 tests covering all `fix177` rules, TR/EN 1:1 parity, and `<= 750` line caps across all 10 edited JS files.
  - Updated `tests/fix46.test.mjs`, `tests/fix148MobileErgonomicUi.test.mjs`, `tests/fix163ZoomMobileUiAndAeTable.test.mjs`, and `tests/fix168-pdf-font-mobile-fixes.test.mjs` to match the intentionally updated unboxed-width and mobile-cleanup rules.
- **Verification & Results:**
  - Full suite `node --test tests/*.test.mjs`: `995` tests — `983` pass, `2` fail (`fix130` pre-existing regex + `fix168` line 243 old narrow-`origW` assertion), `10` skip.
  - After updating `fix168` line 243 to test page-edge wrapping (`pageW = an5.geo.width`): `node --test tests/fix168-pdf-font-mobile-fixes.test.mjs tests/fix177RuleConflictsAndCleanup.test.mjs` — **`13/13 PASS`** (effective total **`984/985` active tests PASS**).
  - Live browser test: NOT run (per user instruction).
- **Next / Open Items:**
  - Await user manual testing on PC & iPhone.

# fix177c — Disable narrow live-layout mid-word wrapping inside Düzenle for unboxed free Story text (`_freeInsText`)

- **Timestamp:** 2026-12-22 19:29 (local time)
- **Agent / Session:** Execution agent (`fix177c`)
- **User Goal:** Fix the contradiction shown in the `"KASIM / 2026"` screenshots where typing `"AAAAAA"` inside `Düzenle` chopped the unboxed independent Story text mid-word into `2026A / AAAA / A` inside a narrow box, while `Uygula` rendered `"2026AAAAAA"` on a single wide line on the page.
- **Root Cause:**
  1. In `src/ui/modals/areaEditor.js` (`makeSectionEditor`), `noLiveBreaks` was only set to `isSpeechBubbleSec(s)`, which evaluates to `false` for unboxed, unlinked independent Story/inserted text (`s.o._freeInsText === true`).
  2. During live typing, `T.flushTextSync()` invoked Modular `applyTextEdit` against the narrow original `model.area`, which character-broke `"2026AAAAAA"` mid-word and sent `lineEndAt` into `SectionEditor.applyLiveLayout()`. That injected hard `.te-lb` breaks and clamped `wallPx()` to ~5 characters, overriding `_maxGrowW` inside `Düzenle` even though `Uygula` (`applySingleInsertedEdit`) renders it on one line.
  3. Because `zoomPlainText()` skips sections with `ed.noLiveBreaks === true`, enabling `noLiveBreaks` for `_freeInsText` also required handling `freeSecs` explicitly so `te-doc-plain` (full width `min(980px, 94%)`) and the display readability font boost still apply without imposing any narrow `_sharedBlockW` or `wallPx`.
- **Changes Made:**
  - `src/ui/modals/areaEditor.js` (723 lines):
    - Set `noLiveBreaks: isSpeechBubbleSec(s) || !!(s.o && s.o._freeInsText)` in `makeSectionEditor(s)`.
    - Updated `zoomPlainText()` to collect `freeSecs`, still apply `te-doc-plain` when `!hasCells`, apply display-only font size boost on `_freeInsText` editors without imposing a narrow `wallPx`, and return early if `!plainSecs.length`.
  - `tests/fix177RuleConflictsAndCleanup.test.mjs`:
    - Added `fix177c` unit test verifying `areaEditor.js` sets `noLiveBreaks` for `s.o._freeInsText`, `zoomPlainText()` preserves `te-doc-plain` via `freeSecs`, `SectionEditor.applyLiveLayout` / `wallPx` short-circuit when `noLiveBreaks` is true, and `areaEditor.js` stays `<= 750` lines.
- **Verification & Results:**
  - `node --test tests/fix177RuleConflictsAndCleanup.test.mjs tests/fix163ZoomMobileUiAndAeTable.test.mjs tests/fix168-pdf-font-mobile-fixes.test.mjs` — `18/18` PASS (0 fail, 0 skipped, 867.5 ms).
  - `src/ui/modals/areaEditor.js` line count: `723` (`<= 750`).
  - Live browser test intentionally skipped per standing user rule (*"Bana canlı test yapma, testi ben yaparım"*).
- **Next / Open Items:**
  - Ask user to hard-refresh (`Ctrl+F5`) so the browser loads both `fix177b` (`!o._freeInsText` skipping `440px` `te-compact-box`) and `fix177c` (`noLiveBreaks: true` + `te-doc-plain`), then re-verify `"KASIM / 2026"` in `Düzenle`.
  - Pre-existing unrelated `tests/fix130BackgroundLockGhostLayer.test.mjs:117` regex mismatch remains untouched.

# fix179 — Move mobile `Öncesi / Sonrası` back to `Görünüm` (fix stuck hold), unclip `Sadece Metin` banner, match `Depo` color to arrow

- **Timestamp:** 2026-12-22 21:55 (local time)
- **Agent / Session:** Execution agent (`fix179`)
- **User Goal:**
  1. Remove `Karşılaştır` from the mobile top bar, fix its stuck/glitchy mobile behavior, move it back into the `Görünüm` tab, and restore its label to **`Öncesi / Sonrası`** (2 lines on PC ribbon).
  2. Push the mobile `Sadece Metin` banner slightly lower so its top red border is no longer clipped under the top bar.
  3. Change the left-edge `Depo` label color from amber/brown to dark/black matching the `>` arrow above it.
- **Root Cause:**
  - The mobile `hold` handler lacked `setPointerCapture` and `window`-level `pointerup` / `pointercancel` / `blur` listeners, so slight finger movement or horizontal scroll caused `pointerup` to be missed and left `setBeforeAfter(true)` stuck ON; tab/Depo/mode switches also did not reset `_beforeAfterToggled`.
  - `.m-topbar` is `54px` tall (+ border), while `body.mobile-ui .text-only-banner` was positioned at `top: calc(env(safe-area-inset-top, 0px) + 52px)`, clipping the top ~3–4 px of the pill.
  - `.m-edge-depot` used amber `color: #b45309` (and amber active state), clashing with the dark slate `>` handle above it.
- **Changes Made:**
  - `src/i18n/tr.js` & `src/i18n/en.js` — `beforeAfter` restored to `'Öncesi / Sonrası'` / `'Before / After'` (wraps to 2 lines in PC ribbon via `.rb-btn[data-cmd="beforeAfter"] span { max-width: 56px; }`).
  - `src/ui/mobile/mobileDefs.js` — restored `{ cmd: 'beforeAfter', icon: 'beforeAfter', label: 'beforeAfter', hold: true }` inside `view` (`Görünüm`).
  - `src/ui/mobile/mobileShell.js` — removed top bar `compareBtn` (`m-top-compare`), added `_resetBeforeAfter()` called on `onTabClick()`, `toggleDepot()`, and mode changes in `syncViewport()`, and hardened `if (it.hold)` with `setPointerCapture`, `window` `pointerup`/`pointercancel`/`blur` listeners, and outside-tap auto-dismiss.
  - `src/styles/workspace.css` — updated `body.mobile-ui .text-only-banner` `top` from `52px` to `64px`.
  - `src/styles/mobile.css` — removed `.m-top-btn.m-top-compare`; set both `body.mobile-ui .sidebar.collapsed .sb-expand-strip` and `.m-edge-depot` to `color: #0f172a;` (active `.m-edge-depot` uses consistent blue `#eff6ff` / `#93c5fd` / `#1d4ed8`).
  - Tests updated: `tests/fix148MobileErgonomicUi.test.mjs`, `tests/fix163ZoomMobileUiAndAeTable.test.mjs`, `tests/fix175Wave2UxAndStory.test.mjs`, `tests/fix177RuleConflictsAndCleanup.test.mjs`, `tests/fix178MobilePolishAndSnap.test.mjs` (added `fix179` test).
- **Verification & Results:**
  - `node --test tests/fix178MobilePolishAndSnap.test.mjs tests/fix148MobileErgonomicUi.test.mjs tests/fix163ZoomMobileUiAndAeTable.test.mjs tests/fix175Wave2UxAndStory.test.mjs tests/fix177RuleConflictsAndCleanup.test.mjs tests/fix41S1.test.mjs` — `43/43` active tests PASS (`44` total, `1` golden skipped, `0` fail, `715.1 ms`).
  - TR/EN keys 1:1 synced; all modified JS files `<= 750` lines.
  - Live browser test intentionally skipped per standing user rule.
- **Next / Open Items:**
  - User can hard-refresh (`Ctrl+F5`) on mobile to verify the cleaner top bar, smooth non-sticking `Öncesi / Sonrası` inside `Görünüm`, unclipped `Sadece Metin` pill, and matching dark `Depo` label.

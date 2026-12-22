# fix182b — Add swipe-to-dismiss to mobile bottom sheets

- **Timestamp:** 2026-12-23 00:31 (local time)
- **Agent / Session:** Execution agent (`fix182b`)
- **User Goal:** Make all mobile bottom sheets (`Gelişmiş`, `Kaydet`, `Sayfa İşlemleri`, `Sayfa Ekle`) dismissible by swiping down from the top grab handle/header while keeping the `×` button and backdrop tap intact.
- **Root Cause:** `.m-sheet-grab` was purely visual with no pointer gesture handler attached.
- **Changes Made:**
  - `src/ui/mobile/mobileSheets.js` (`mountSheet`) — added pointer swipe-down handling on `.m-sheet-grab` and `.m-sheet-head` (`touchAction = 'none'`, ignores `.m-sheet-close` button taps), live vertical drag + soft backdrop fade, threshold close (`dy >= 65` or `dy >= 28 && vel >= 0.45 px/ms`), smooth snap-back otherwise, and clean listener/timer teardown in `activeSheet`.
  - `tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs` — added `fix182b` test and included `src/ui/mobile/mobileSheets.js` in the `<= 750` line-count check.
- **Verification & Results:**
  - `node --test tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs tests/fix148MobileErgonomicUi.test.mjs` — `17/17` PASS (0 fail, 0 skipped, 529.3 ms).
  - Live browser test intentionally skipped per standing user rule.
- **Next / Open Items:**
  - User can hard-refresh (`Ctrl+F5`) and swipe down on `Gelişmiş` / `Kaydet` / `Sayfa İşlemleri` to verify.

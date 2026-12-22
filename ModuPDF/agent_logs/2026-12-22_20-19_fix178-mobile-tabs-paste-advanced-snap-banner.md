# fix178 — Mobile UI polish: 5 balanced tabs, dynamic Paste, compact Gelişmiş + 90° snap, centered edge handles & flush Text-Only banner

- **Timestamp:** 2026-12-22 20:19 (local time)
- **Agent / Session:** Execution agent (`fix178`)
- **User Goal:**
  1. Remove duplicate `Ara` from Mobile `Görünüm` tab.
  2. Show `Yapıştır` dynamically at the leftmost position of `Blok Düzeni` only while clipboard has copied blocks (and keep it visible while clipboard remains non-empty).
  3. Split `Sayfa & Zemin` into 2 clean tabs (`Sayfa` · `Zemin`) in order `Blok Düzeni · Ekle · Sayfa · Zemin · Görünüm`, and keep `Alanı Geri Al` conditional on OCR availability on the current page.
  4. Compact `Gelişmiş` bottom sheet into a 2×2 top grid (`Kes · Kopyala` / `Ortala · Döndür`) and add universal `0° / ±90° / 180°` magnetic snap (`±4°`) on free rotation (`tiltOverlay.js`).
  5. Group mobile top bar toggles and inspect tools: `↶ · ↷ · Çoklu · Metin · Ara · Karşılaştır · Aç · Kaydet`.
  6. Center left-edge `>` (`Sayfalar`) and `Depo` handles symmetrically in the visible canvas area.
  7. Fix the vertical gap above the mobile `Sadece Metin` banner (flush below top bar) and shorten its mobile text to `"Bu modda yalnızca metinler düzenlenebilir"`.
- **Root Cause:**
  - `MOBILE_TABS` crammed 9 tools into `pageBg`, duplicated `findText` in `view`, and parked disabled `mobilePaste` at the far right of `insert`.
  - `.m-tabs` used `repeat(4, 1fr)` / `repeat(5, 1fr)` for the old 4-tab mobile dock.
  - `sidebar.collapsed` (`top: 50%; translateY(-50%)`) and `.m-edge-depot` (`top: calc(50% + 44px)`) were visually bottom-heavy in the visible canvas between the top bar and bottom dock.
  - `text-only-banner` used `position: sticky; top: 8px`, which combined with mobile workspace padding to float ~30px below the top bar; the PC string was also truncated with ellipsis on narrow phones.
  - `tiltOverlay.js` only snapped to `0°` within `1.5°`.
- **Changes Made:**
  - `src/i18n/tr.js` & `src/i18n/en.js` — added `mTabPage`, `mTabBg`, and `textOnlyBannerMobile` (1:1 synced).
  - `src/ui/mobile/mobileDefs.js` — 5 tabs (`blocks`, `insert`, `page`, `bg`, `view`); dynamic `mobilePaste` (`requireClip: true`, `primary: true`) at index 0 of `blocks`; removed `mobilePaste` from `insert`, `alignCenter` from tabs, and `findText` from `view`; `tool:restoreArea` marked `requireRestoreArea: true`.
  - `src/ui/mobile/mobileShell.js` — top bar order `undo, redo, multi, textOnly, find, compare, open, save`; `renderToolsRow` filters `requireClip` and `requireRestoreArea` (included in cache signature); `syncViewport` refreshes `syncTextOnlyBanner()`.
  - `src/ui/mobile/mobileSheets.js` — compact 2×2 top grid (`Kes · Kopyala` / `Ortala · Döndür`); removed `Yapıştır` and 4-button `-90/+90/0/Serbest` rotation block.
  - `src/ui/workspace/tiltOverlay.js` — universal `0° / ±90° / 180°` magnetic snap within `±4°` (continuous free rotation preserved beyond `±4°`).
  - `src/app/appMisc.js` — `syncTextOnlyBanner()` selects `textOnlyBannerMobile` when mobile UI is active.
  - `src/styles/mobile.css` — `.m-tabs` updated to `repeat(5, 1fr)` / `.has-pc-tab` `repeat(6, 1fr)`; left-edge `sidebar.collapsed` (`top: calc(50% - 110px); transform: none;`) and `.m-edge-depot` (`top: calc(50% - 30px); height: 68px;`) centered symmetrically.
  - `src/styles/workspace.css` — `body.mobile-ui .text-only-banner` set `position: fixed; top: calc(env(safe-area-inset-top, 0px) + 52px);` flush below the top bar.
  - Tests updated/added: `tests/fix148MobileErgonomicUi.test.mjs`, `tests/fix167NoPastePillAndPage1Click.test.mjs`, `tests/fix175Wave2UxAndStory.test.mjs`, `tests/fix177RuleConflictsAndCleanup.test.mjs`, and new `tests/fix178MobilePolishAndSnap.test.mjs`.
- **Verification & Results:**
  - `node --test tests/fix178MobilePolishAndSnap.test.mjs tests/fix148MobileErgonomicUi.test.mjs tests/fix163ZoomMobileUiAndAeTable.test.mjs tests/fix167NoPastePillAndPage1Click.test.mjs tests/fix175Wave2UxAndStory.test.mjs tests/fix177RuleConflictsAndCleanup.test.mjs` — `33/33` PASS (0 fail, 0 skipped, 453.9 ms).
  - TR/EN keys verified 1:1 identical; all modified JS files `<= 750` lines.
  - Live browser test intentionally skipped per standing user rule (*"Bana canlı test yapma, testi ben yaparım"*).
- **Next / Open Items:**
  - User can hard-refresh (`Ctrl+F5`) on mobile/narrow viewport to verify the 5-tab dock, dynamic `Yapıştır`, compact `Gelişmiş`, 90° snap, centered edge tabs, and flush `Sadece Metin` banner.

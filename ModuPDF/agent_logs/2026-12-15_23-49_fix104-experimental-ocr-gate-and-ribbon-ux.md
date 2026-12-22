# fix104 — Experimental OCR Gate in Settings, Always-Visible Ribbon Labels & Non-Selectable Ribbon Text

- **Timestamp:** 2026-12-15 23:49 (+03:00)
- **Session / Fix ID:** `fix104`

## 1. User Goal & Problems Solved
1. **Experimental OCR Gate:** Disable `"Tara"` (`scanMenu`, `scanPage`, `tool:scanArea`), `"Alanı eskiye döndür"` (`tool:restoreArea`), and `"Metin tara"` inside `Düzenle` (`ae-ocr`) by default, and expose a formal experimental opt-in toggle inside **Ayarlar** (*"Metin tarama (OCR) araçlarını etkinleştir (Deneysel)"*).
2. **Never Hide Ribbon Button Labels on Narrow Windows:** Shrinking the browser window caused the ribbon to drop button text labels completely (`c8` compaction tier). Labels must always remain visible underneath icons while horizontal scrolling (`‹` / `›`) handles narrow viewports.
3. **Non-Selectable Ribbon Text:** Dragging or clicking across ribbon buttons highlighted their labels in blue text selection.

## 2. Root Causes Identified
- OCR & restore-area commands in `main.js` and `aeToolbar.js` were unconditionally enabled without an opt-in setting.
- `Ribbon.fit()` (`src/ui/ribbon/ribbon.js`) progressively applied compaction levels up to `c8`, and `src/styles/ribbon.css` hid all button labels via `.ribbon.c8 .rb-btn span { display: none; }`.
- `.ribbon` and its child elements lacked `user-select: none; -webkit-user-select: none;`.

## 3. Exact Files Modified
- `src/engines/ocr/paddle.js` — Added `isExperimentalOcrEnabled()` (default `false`) and `setExperimentalOcrEnabled(enabled)` backed by `localStorage['pdfflow.ocrExperimental']` with in-memory fallback.
- `src/ui/modals/simpleModals.js` — Added the `"Metin tarama (OCR) araçlarını etkinleştir (Deneysel)"` toggle (`data-testid="settings-ocr-experimental"`) to `openSettings(app)`.
- `src/main.js` — Added `experimentalOcrEnabled()` / `setExperimentalOcr(v)` and gated `scanMenu`, `scanPage`, `scanCurrentModal`, `scanAllModal`, `tool:scanArea`, `tool:restoreArea`, and sticky OCR tools behind it (with informative disabled tooltip).
- `src/ui/modals/ae/aeToolbar.js` — Disabled `bOcr` (`Metin tara`) and guarded `enterOcrMode()` unless `isExperimentalOcrEnabled()` is `true`.
- `src/ui/ribbon/ribbon.js` — Stopped compaction at `c7` (`['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']`, removing only label-hiding `c8`) so full-screen 1280–1536 px monitors fit all 9 groups cleanly on one row with labels intact, falling back to horizontal scroll (`rb-scroll`) on narrower viewports; synced dynamic `st.tip` tooltip in `update()`.
- `src/styles/ribbon.css` — Removed only `.ribbon.c8` label-hiding rules (`display: none`), tuned compact `c5`/`c6`/`c7` tiers so all 9 ribbon groups fit comfortably in full-screen with labels visible, and added `user-select: none; -webkit-user-select: none;` to `.ribbon`, `.ribbon *`, `.rb-menu`, `.rb-nav` (plus non-draggable `.rb-brand img`).
- `src/i18n/tr.js`, `src/i18n/en.js` — Added `ocrExperimentalToggle` and `ocrExperimentalHint` keys in both languages (`722 / 722` synced).
- `tests/fix104ExperimentalOcrAndRibbonUx.test.mjs` — Added 2 regression tests covering experimental OCR defaults/toggle/gates, always-visible ribbon labels, and non-selectable ribbon CSS.

## 4. Verification & Test Results
- `node --test tests/*.test.mjs`: **631 tests — 624 passed, 0 failed, 7 skipped** (exit code `0`).
- i18n parity check: **`I18N_SYNC: true (722 / 722)`**.
- Line count check: `src/main.js` is `708` lines (+8 over 700, within agreed tolerance); all other modified files are well under `700`.

## 5. Remaining Known Limitations
- None for this change.

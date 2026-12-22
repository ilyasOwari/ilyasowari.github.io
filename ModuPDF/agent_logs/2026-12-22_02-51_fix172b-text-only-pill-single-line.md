# fix172b — Single-Line `Sadece Metin` Floating Pill

- **Timestamp:** 2026-12-22 02:51 (+03:00)
- **User Goal:** Make the centered `Sadece Metin` warning pill strictly single-line.
- **Root Cause:** Long copy plus `max-width: min(92%, 520px)` without `white-space: nowrap` wrapped `düzenlenebilir.` onto a second line.
- **Files Modified:**
  - `src/i18n/tr.js` & `src/i18n/en.js` — shortened `textOnlyBanner` (`'Sadece Metin modu aktif — yalnızca metinler düzenlenebilir.'` / `'Text-only mode active — only text can be edited.'`).
  - `src/styles/workspace.css` — set `.tob-pill` `max-width: min(94%, 640px)`, added `white-space: nowrap; overflow: hidden; text-overflow: ellipsis;` on `.tob-msg`, and added a compact `body.mobile-ui` pill rule.
- **Verification:** `node --test tests/fix172SplitTextFreeNoShrinkPillScroll.test.mjs tests/fix170CleanBaseCardsRibbonWm.test.mjs` — `8/8` passed, `0` failed.

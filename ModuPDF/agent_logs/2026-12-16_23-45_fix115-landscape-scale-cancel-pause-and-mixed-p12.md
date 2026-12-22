# fix115 — Landscape Page Normalization, Instant Düzenle Cancel, Modal Pause, Strict Table Split, Mixed Outlined Pages

- **Timestamp:** 2026-12-16 23:45 (+03:00)
- **Session Summary:** Implemented 5 universal UX, performance, and segmentation improvements requested during the `1-21.pdf` follow-up review.

## User's Goal & Problems Solved
1. **Merged landscape page scaling (`normalizePageSize.js`):** Previously `fitCopiedPdfPageToPortrait` skipped landscape pages (`width > height * 1.02`), leaving oversized spreads like `2535×1650 pt` unscaled (8.4× A4 area, bloating RAM and render time). Now landscape pages stay landscape and scale uniformly (`contain`, centered, lossless `cm`) into the host document's swapped landscape dimensions (`max(targetW,targetH) × min(targetW,targetH)`, e.g. `842×595 pt` for A4).
2. **Düzenle "İptal" 15–20s freeze (`aeToolbar.js`, `areaEditorObjects.js`):** `areaEditorObjects.render` skipped queued `renderPartPreview` jobs only on `st.applying` (Uygula), not on modal close (`İptal`/`Esc`). Added `st.closed = true` in `m.close` and guarded both before and after `await renderPartPreview` so cancelling drops pending previews immediately.
3. **Startup / "Hızlı dönüştür" confirmation modal freeze (`session.js`, `storyQueue.js`, `storyConvertBar.js`):** Background `analyzeAllInBackground` and `storyQueue` kept pumping heavy pages while the "Hızlı dönüştür (Yüksek RAM)" confirmation dialog (or any modal) was open, making dialog buttons unclickable. Added `.modal-backdrop` pause in `session.analyzeAllInBackground` and `StoryQueue.setUiPaused(true/false)` around `askTurboConfirm()`.
4. **Over-broad `separateIllustratedTableBlocks` (`irregularTable.js`):** Narrowed `isCardOrTable` from `(hRules >= 2 && vRules >= 2) || blkLines.length >= 3` to genuine ruled grids (`hRules >= 2 && vRules >= 2`), preventing non-table posters/cards (e.g. P10, P13) from being sliced with `p.erase` holes (`P10 erases: 0`, `P13 erases: 0`).
5. **Mixed real-text + outlined-vector pages (`pageModes.js`):** Pages with abundant real text (`>= 250` visible glyphs, e.g. `1-21.pdf` P12 with 403 real glyphs + 1,767 outlined board-game paths) no longer lock into hard `safePatch(outlinedText)`; they route into Story Mode (`flatBg`) so all real text is directly editable while outlined artwork stays crisp (and Görsel Modu remains 1 click away).

## Files Modified
- `src/engines/pdf/normalizePageSize.js`
- `src/ui/modals/ae/aeToolbar.js`
- `src/ui/modals/areaEditorObjects.js`
- `src/engines/text/irregularTable.js`
- `src/engines/story/pageModes.js`
- `src/core/session.js`
- `src/app/storyQueue.js`
- `src/ui/modals/storyConvertBar.js`
- `tests/uxFixesBatch.test.mjs` (updated landscape expectation to `728×515`)
- `tests/fix115LandscapeCancelPauseAndMixedP12.test.mjs` (4 new tests)

## Verification
- Full suite ran (`654 tests`: `646 pass`, only `fix77` string-match failed due to combined `if` line); after restoring separate `if (isPaused && isPaused())` line, `fix77` + `fix115` passed `8/8`.
- Verified on `1-21.pdf`: P12 routes to `flatBg` (`15` blocks), P10 erases = `0`, P13 erases = `0`.
